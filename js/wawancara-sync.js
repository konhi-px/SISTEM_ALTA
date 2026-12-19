/* ==========================================================================
   ALTA INTERVIEW SYNC v2.9.0 — Pass-and-Play (1 HP), Room 2-Tab (BroadcastChannel),
   dan PvP Online Lintas HP (Worker TTL 20 menit, token tamu 0-Gold, hemat kuota).
   ========================================================================== */
(function (global) {
    'use strict';

    const ROOM_CHANNEL_PREFIX = 'alta_interview_room_v1:';
    const API_BASE = 'https://alta-social-backend.opguwehmc.workers.dev';
    const ROOM_POLL_MS = 2800;
    const IDLE_STOP_MS = 180000;

    let tabChannel = null;
    let currentRoomCode = '';
    let currentTransport = 'none'; // 'none' | 'broadcast' | 'online'
    let currentGuestToken = '';
    let currentMyRole = '';
    let currentSubMode = 'hrd_vs_applicant';
    let lastRoomStatus = 'waiting';
    let pollTimer = null;
    let lastActivityAt = 0;
    let onMessageCb = null;
    let visBound = false;
    let myClientId = `CL_${Math.random().toString(36).slice(2, 8).toUpperCase()}`;

    function randomCode4() {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        let out = '';
        for (let i = 0; i < 4; i++) {
            out += chars[Math.floor(Math.random() * chars.length)];
        }
        return out;
    }

    function sanitizeCode(raw) {
        return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    }

    function setMessageHandler(fn) {
        onMessageCb = typeof fn === 'function' ? fn : null;
    }

    function emitLocal(msg) {
        if (onMessageCb) {
            try { onMessageCb(msg); } catch (_) {}
        }
    }

    function stopPolling() {
        if (pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
        }
    }

    function buildAuthFields(playerCtx) {
        const p = playerCtx || {};
        if (p.hasServerAuth && p.accountId && p.playerSecret) {
            return {
                accountId: p.accountId,
                playerSecret: p.playerSecret,
                playerName: String(p.playerName || 'Pemain').slice(0, 20)
            };
        }
        return {
            guestToken: currentGuestToken || '',
            playerName: String(p.playerName || 'Tamu Lokal').slice(0, 20)
        };
    }

    async function leaveRoom(playerCtx) {
        const prevTransport = currentTransport;
        const prevCode = currentRoomCode;
        const prevGuest = currentGuestToken;
        stopPolling();
        if (tabChannel) {
            try {
                tabChannel.postMessage({ type: 'PEER_LEAVE', roomCode: prevCode, from: myClientId, ts: Date.now() });
                tabChannel.close();
            } catch (_) {}
            tabChannel = null;
        }
        currentRoomCode = '';
        currentTransport = 'none';
        currentGuestToken = '';
        currentMyRole = '';
        lastRoomStatus = 'waiting';

        if (prevTransport === 'online' && prevCode) {
            const payload = Object.assign(
                { roomCode: prevCode },
                playerCtx && playerCtx.hasServerAuth
                    ? { accountId: playerCtx.accountId, playerSecret: playerCtx.playerSecret }
                    : { guestToken: prevGuest }
            );
            try {
                await fetch(`${API_BASE}/api/interview/room/leave`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                    keepalive: true
                });
            } catch (_) {}
        }
    }

    function openBroadcastRoom(rawCode, role, playerName) {
        leaveRoom();
        const code = sanitizeCode(rawCode) || randomCode4();
        currentRoomCode = code;
        currentTransport = 'broadcast';
        currentMyRole = role || 'pelamar';
        lastActivityAt = Date.now();
        if (typeof BroadcastChannel !== 'function') {
            return { ok: false, error: 'Browser tidak mendukung Room 2-Tab (BroadcastChannel).' };
        }
        try {
            tabChannel = new BroadcastChannel(ROOM_CHANNEL_PREFIX + code);
            tabChannel.onmessage = (ev) => {
                const msg = ev && ev.data;
                if (!msg || typeof msg !== 'object' || msg.from === myClientId) return;
                lastActivityAt = Date.now();
                emitLocal(msg);
            };
            tabChannel.postMessage({
                type: 'PEER_JOIN',
                roomCode: code,
                role: currentMyRole,
                playerName: String(playerName || 'Tamu').slice(0, 20),
                from: myClientId,
                ts: Date.now()
            });
            return { ok: true, roomCode: code, transport: 'broadcast' };
        } catch (_) {
            return { ok: false, error: 'Gagal membuka Room 2-Tab.' };
        }
    }

    function sendBroadcast(type, payload) {
        if (currentTransport !== 'broadcast' || !tabChannel) return false;
        lastActivityAt = Date.now();
        try {
            tabChannel.postMessage({
                type,
                roomCode: currentRoomCode,
                from: myClientId,
                payload: payload || {},
                ts: Date.now()
            });
            return true;
        } catch (_) {
            return false;
        }
    }

    async function listPublicRooms() {
        try {
            const res = await fetch(`${API_BASE}/api/interview/room/list?t=${Date.now()}`, { cache: 'no-store' });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data || !data.ok) {
                return { ok: false, rooms: [], error: (data && data.error) || `HTTP ${res.status}` };
            }
            return { ok: true, rooms: Array.isArray(data.rooms) ? data.rooms.slice(0, 10) : [] };
        } catch (_) {
            return { ok: false, rooms: [], error: 'Tidak bisa memuat daftar room publik.' };
        }
    }

    async function createOnlineRoom(playerCtx, opts) {
        const o = (typeof opts === 'string') ? { role: opts } : (opts || {});
        const cfg = global.ALTA_INTERVIEW_DATA ? global.ALTA_INTERVIEW_DATA.getConfig() : null;
        if (cfg && cfg.modes && cfg.modes.onlineRoom === false) {
            return { ok: false, error: 'Mode PvP Online sedang dinonaktifkan Admin.' };
        }
        try {
            const bodyObj = Object.assign(buildAuthFields(playerCtx), {
                role: o.role || 'hrd',
                subMode: o.subMode === 'duel_2p' ? 'duel_2p' : 'hrd_vs_applicant',
                isPublic: o.isPublic !== false
            });
            const res = await fetch(`${API_BASE}/api/interview/room/create`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(bodyObj)
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data || !data.ok) {
                return { ok: false, error: (data && data.error) || `HTTP ${res.status}` };
            }
            await leaveRoom();
            currentRoomCode = sanitizeCode(data.roomCode);
            currentTransport = 'online';
            currentGuestToken = String(data.guestToken || '');
            currentMyRole = o.role || 'hrd';
            currentSubMode = bodyObj.subMode;
            lastRoomStatus = (data.room && data.room.status) || 'waiting';
            bindVisibilityGuard();
            startOnlinePolling();
            return { ok: true, roomCode: currentRoomCode, transport: 'online', room: data.room, guestToken: currentGuestToken };
        } catch (_) {
            return { ok: false, error: 'Tidak bisa menghubungi server Worker.' };
        }
    }

    async function joinOnlineRoom(rawCode, playerCtx, role) {
        const cfg = global.ALTA_INTERVIEW_DATA ? global.ALTA_INTERVIEW_DATA.getConfig() : null;
        if (cfg && cfg.modes && cfg.modes.onlineRoom === false) {
            return { ok: false, error: 'Mode PvP Online sedang dinonaktifkan Admin.' };
        }
        const code = sanitizeCode(rawCode);
        if (code.length !== 4) return { ok: false, error: 'Kode Room wajib 4 karakter.' };
        try {
            const bodyObj = Object.assign(buildAuthFields(playerCtx), {
                roomCode: code,
                role: role || 'pelamar'
            });
            const res = await fetch(`${API_BASE}/api/interview/room/join`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(bodyObj)
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data || !data.ok) {
                return { ok: false, error: (data && data.error) || `HTTP ${res.status}` };
            }
            await leaveRoom();
            currentRoomCode = code;
            currentTransport = 'online';
            currentGuestToken = String(data.guestToken || '');
            currentMyRole = data.assignedRole || role || 'pelamar';
            currentSubMode = (data.room && data.room.subMode) || 'hrd_vs_applicant';
            lastRoomStatus = (data.room && data.room.status) || 'active';
            bindVisibilityGuard();
            startOnlinePolling();
            return { ok: true, roomCode: code, transport: 'online', room: data.room, assignedRole: currentMyRole };
        } catch (_) {
            return { ok: false, error: 'Tidak bisa menghubungi server Worker.' };
        }
    }

    async function sendOnlineAction(playerCtx, actionType, payload) {
        if (currentTransport !== 'online' || !currentRoomCode) return { ok: false, error: 'Belum di dalam room.' };
        lastActivityAt = Date.now();
        try {
            const bodyObj = Object.assign(buildAuthFields(playerCtx), {
                roomCode: currentRoomCode,
                actionType,
                payload: payload || {}
            });
            const res = await fetch(`${API_BASE}/api/interview/room/action`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(bodyObj)
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data || !data.ok) {
                return { ok: false, status: res.status, code: data && data.code, error: (data && data.error) || `HTTP ${res.status}` };
            }
            if (data.room) {
                lastRoomStatus = data.room.status || lastRoomStatus;
                emitLocal({ type: 'ONLINE_STATE', roomCode: currentRoomCode, room: data.room });
                if (data.room.status === 'finished') {
                    stopPolling();
                }
            }
            return { ok: true, room: data.room };
        } catch (_) {
            return { ok: false, error: 'Gagal mengirim aksi room.' };
        }
    }

    function bindVisibilityGuard() {
        if (visBound || typeof document === 'undefined') return;
        visBound = true;
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') {
                stopPolling();
            } else if (currentTransport === 'online' && currentRoomCode && lastRoomStatus !== 'finished') {
                pollRoomStateOnce();
                startOnlinePolling();
            }
        });
    }

    async function pollRoomStateOnce() {
        if (currentTransport !== 'online' || !currentRoomCode) {
            stopPolling();
            return;
        }
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
            stopPolling();
            return;
        }
        if ((Date.now() - lastActivityAt) > IDLE_STOP_MS) {
            stopPolling();
            emitLocal({ type: 'ONLINE_IDLE_PAUSED', roomCode: currentRoomCode });
            return;
        }
        try {
            const res = await fetch(`${API_BASE}/api/interview/room/state?code=${encodeURIComponent(currentRoomCode)}&t=${Date.now()}`, { cache: 'no-store' });
            if (res.status === 404) {
                stopPolling();
                emitLocal({ type: 'ONLINE_EXPIRED', roomCode: currentRoomCode });
                return;
            }
            if (res.ok) {
                const data = await res.json().catch(() => null);
                if (data && data.ok && data.room) {
                    lastRoomStatus = data.room.status || lastRoomStatus;
                    emitLocal({ type: 'ONLINE_STATE', roomCode: currentRoomCode, room: data.room });
                    if (data.room.status === 'finished') {
                        stopPolling();
                    }
                }
            }
        } catch (_) {}
    }

    function startOnlinePolling() {
        stopPolling();
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        lastActivityAt = Date.now();
        pollTimer = setInterval(pollRoomStateOnce, ROOM_POLL_MS);
    }

    if (typeof global.addEventListener === 'function') {
        global.addEventListener('pagehide', () => { stopPolling(); });
        global.addEventListener('beforeunload', () => { stopPolling(); });
    }

    global.ALTA_INTERVIEW_SYNC = {
        randomCode4,
        sanitizeCode,
        setMessageHandler,
        openBroadcastRoom,
        sendBroadcast,
        listPublicRooms,
        createOnlineRoom,
        joinOnlineRoom,
        sendOnlineAction,
        leaveRoom,
        stopPolling,
        getState: () => ({
            roomCode: currentRoomCode,
            transport: currentTransport,
            clientId: myClientId,
            myRole: currentMyRole,
            subMode: currentSubMode,
            isGuest: Boolean(currentGuestToken),
            status: lastRoomStatus
        })
    };
})(window);
