/* ==========================================================================
   ALTA INTERVIEW SYNC — Pass-and-Play (1 HP), Room 2-Tab (BroadcastChannel),
   dan Adapter Room Online Worker (aktif hanya bila Toggle Admin ON).
   ========================================================================== */
(function (global) {
    'use strict';

    const ROOM_CHANNEL_PREFIX = 'alta_interview_room_v1:';
    const API_BASE = 'https://alta-social-backend.opguwehmc.workers.dev';
    const ROOM_POLL_MS = 2600;
    const IDLE_STOP_MS = 120000;

    let tabChannel = null;
    let currentRoomCode = '';
    let currentTransport = 'none'; // 'none' | 'broadcast' | 'online'
    let pollTimer = null;
    let lastActivityAt = 0;
    let onMessageCb = null;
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

    function leaveRoom() {
        stopPolling();
        if (tabChannel) {
            try {
                tabChannel.postMessage({ type: 'PEER_LEAVE', roomCode: currentRoomCode, from: myClientId, ts: Date.now() });
                tabChannel.close();
            } catch (_) {}
            tabChannel = null;
        }
        currentRoomCode = '';
        currentTransport = 'none';
    }

    function openBroadcastRoom(rawCode, role, playerName) {
        leaveRoom();
        const code = sanitizeCode(rawCode) || randomCode4();
        currentRoomCode = code;
        currentTransport = 'broadcast';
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
                role: role || 'pelamar',
                playerName: String(playerName || 'Tamu').slice(0, 32),
                from: myClientId,
                ts: Date.now()
            });
            return { ok: true, roomCode: code, transport: 'broadcast' };
        } catch (err) {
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

    async function createOnlineRoom(playerCtx, role) {
        const cfg = global.ALTA_INTERVIEW_DATA ? global.ALTA_INTERVIEW_DATA.getConfig() : null;
        if (!cfg || !cfg.modes || !cfg.modes.onlineRoom) {
            return { ok: false, error: 'Mode Online Room sedang dinonaktifkan Admin.' };
        }
        if (!playerCtx || !playerCtx.hasServerAuth) {
            return { ok: false, error: 'Login/sinkronkan akun pemain di game utama untuk membuat Online Room.' };
        }
        try {
            const res = await fetch(`${API_BASE}/api/interview/room/create`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    accountId: playerCtx.accountId,
                    playerSecret: playerCtx.playerSecret,
                    playerName: playerCtx.playerName,
                    role: role || 'hrd'
                })
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data || !data.ok) {
                return { ok: false, error: (data && data.error) || `HTTP ${res.status}` };
            }
            leaveRoom();
            currentRoomCode = sanitizeCode(data.roomCode);
            currentTransport = 'online';
            startOnlinePolling();
            return { ok: true, roomCode: currentRoomCode, transport: 'online', room: data.room };
        } catch (_) {
            return { ok: false, error: 'Tidak bisa menghubungi server Worker.' };
        }
    }

    async function joinOnlineRoom(rawCode, playerCtx, role) {
        const cfg = global.ALTA_INTERVIEW_DATA ? global.ALTA_INTERVIEW_DATA.getConfig() : null;
        if (!cfg || !cfg.modes || !cfg.modes.onlineRoom) {
            return { ok: false, error: 'Mode Online Room sedang dinonaktifkan Admin.' };
        }
        const code = sanitizeCode(rawCode);
        if (code.length !== 4) return { ok: false, error: 'Kode Room wajib 4 karakter.' };
        if (!playerCtx || !playerCtx.hasServerAuth) {
            return { ok: false, error: 'Akun pemain belum terhubung kunci server.' };
        }
        try {
            const res = await fetch(`${API_BASE}/api/interview/room/join`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    roomCode: code,
                    accountId: playerCtx.accountId,
                    playerSecret: playerCtx.playerSecret,
                    playerName: playerCtx.playerName,
                    role: role || 'pelamar'
                })
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data || !data.ok) {
                return { ok: false, error: (data && data.error) || `HTTP ${res.status}` };
            }
            leaveRoom();
            currentRoomCode = code;
            currentTransport = 'online';
            startOnlinePolling();
            return { ok: true, roomCode: code, transport: 'online', room: data.room };
        } catch (_) {
            return { ok: false, error: 'Tidak bisa menghubungi server Worker.' };
        }
    }

    async function sendOnlineAction(playerCtx, actionType, payload) {
        if (currentTransport !== 'online' || !currentRoomCode) return { ok: false, error: 'Belum di dalam room.' };
        lastActivityAt = Date.now();
        try {
            const res = await fetch(`${API_BASE}/api/interview/room/action`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    roomCode: currentRoomCode,
                    accountId: playerCtx.accountId,
                    playerSecret: playerCtx.playerSecret,
                    actionType,
                    payload: payload || {}
                })
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data || !data.ok) {
                return { ok: false, error: (data && data.error) || `HTTP ${res.status}` };
            }
            emitLocal({ type: 'ONLINE_STATE', roomCode: currentRoomCode, room: data.room });
            return { ok: true, room: data.room };
        } catch (_) {
            return { ok: false, error: 'Gagal mengirim aksi room.' };
        }
    }

    function startOnlinePolling() {
        stopPolling();
        lastActivityAt = Date.now();
        pollTimer = setInterval(async () => {
            if (currentTransport !== 'online' || !currentRoomCode) {
                stopPolling();
                return;
            }
            if (document.visibilityState === 'hidden') return;
            if ((Date.now() - lastActivityAt) > IDLE_STOP_MS) {
                stopPolling();
                emitLocal({ type: 'ONLINE_IDLE_PAUSED', roomCode: currentRoomCode });
                return;
            }
            try {
                const res = await fetch(`${API_BASE}/api/interview/room/state?code=${encodeURIComponent(currentRoomCode)}&t=${Date.now()}`, { cache: 'no-store' });
                if (res.ok) {
                    const data = await res.json().catch(() => null);
                    if (data && data.ok && data.room) {
                        emitLocal({ type: 'ONLINE_STATE', roomCode: currentRoomCode, room: data.room });
                    }
                }
            } catch (_) {}
        }, ROOM_POLL_MS);
    }

    if (typeof global.addEventListener === 'function') {
        global.addEventListener('pagehide', leaveRoom);
        global.addEventListener('beforeunload', leaveRoom);
    }

    global.ALTA_INTERVIEW_SYNC = {
        randomCode4,
        sanitizeCode,
        setMessageHandler,
        openBroadcastRoom,
        sendBroadcast,
        createOnlineRoom,
        joinOnlineRoom,
        sendOnlineAction,
        leaveRoom,
        getState: () => ({ roomCode: currentRoomCode, transport: currentTransport, clientId: myClientId })
    };
})(window);
