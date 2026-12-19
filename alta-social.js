(function (globalScope) {
    'use strict';

    const WORKER_BASE_URL = 'https://alta-social-backend.opguwehmc.workers.dev';
    const REQUEST_TIMEOUT_MS = 10000;
    const ROOM_POLL_INTERVAL_MS = 1000;
    const CHAT_POLL_INTERVAL_MS = 3500;
    const BACKGROUND_INBOX_INTERVAL_MS = 20000;
    const PRESENCE_HEARTBEAT_MS = 90000;
    const PRESENCE_ONLINE_MS = 180000;
    const PRESENCE_FETCH_COOLDOWN_MS = 18000;
    const PIGGYBACK_MIN_GAP_MS = 10000;
    const PREFS_STORAGE_KEY = 'ALTA_KV_SOCIAL_PREFS_V1';
    const CLAIMED_TX_STORAGE_PREFIX = 'ALTA_SOCIAL_CLAIMED_TX_V1_';
    const ADMIN_GIFT_CLAIMED_STORAGE_PREFIX = 'ALTA_ADMIN_GIFT_CLAIMED_V1_';
    const ADMIN_BUFF_ACT_STORAGE_PREFIX = 'ALTA_ADMIN_BUFF_ACT_V1_';
    const ADMIN_BUFF_NOTIF_STORAGE_PREFIX = 'ALTA_ADMIN_BUFF_NOTIF_V1_';
    const ADMIN_SYNC_MIN_GAP_MS = 8000;
    const ADMIN_FOREGROUND_POLL_MS = 30000;
    const ACTIVE_ROOM_SESSION_KEY = 'ALTA_SOCIAL_ACTIVE_ROOM_V1';

    const SCREEN_META = {
        goldreq: { id: 'goldreq', label: 'Teman & Gold', icon: '🤝', subtitle: 'Daftar Teman, Chat & Kirim Gold' },
        adminchat: { id: 'adminchat', label: 'Chat Admin', icon: '💬', subtitle: 'Pesan Langsung 2-Arah ke Admin ALTA' },
        room: { id: 'room', label: 'Room Live & Mabar', icon: '🚪', subtitle: 'Undangan mabar & sinkronisasi real-time' },
        market: { id: 'market', label: 'Marketplace', icon: '🏛️', subtitle: 'Jual beli item antar pemain' },
        shop: { id: 'shop', label: 'Pasar Resmi', icon: '🛒', subtitle: 'Disatukan di tab Pasar -> Toko' },
        events: { id: 'events', label: 'Pesan & Event', icon: '✉️', subtitle: 'Pesan Live Server, Balance 24 Jam WITA & Event' }
    };

    const state = {
        initialized: false,
        modalOpen: false,
        menuOpen: false,
        inlineContainerId: '',
        activeScreen: 'goldreq',
        goldReqSubTab: 'friends', // 'friends' | 'incoming' | 'send'
        marketSubTab: 'browse',   // 'browse' | 'sell'
        loading: false,
        busyAction: false,
        inboxSyncing: false,
        adminSyncing: false,
        lastAdminSyncAt: 0,
        adminSyncTimer: null,
        lastError: '',
        backendStatus: null,
        showEndedEvents: false,
        shopItems: [],
        friends: [],
        presenceMap: {},
        presenceFetchedAtById: {},
        lastFriendsPresenceFetchAt: 0,
        friendLookupPreview: null,
        goldRequests: [],
        roomInvites: [],
        inboxEntries: [],
        marketListings: [],
        availableRooms: [],
        activeRoomId: '',
        activeRoom: null,
        activeRoomDigest: '',
        events: [],
        recentTxNotes: [],
        adminProfile: {
            adminName: 'Admin ALTA',
            adminTitle: 'Game Master',
            mode: 'auto',
            lastSeen: 0,
            online: false
        },
        activeChatFriendId: '',
        friendChatMessages: [],
        friendChatDigest: '',
        lastChatDigest: '',
        friendUnreadMap: {},
        adminChatMessages: [],
        adminChatDigest: '',
        lastAdminChatDigest: '',
        adminUnreadCount: 0,
        adminChatTag: '',
        drafts: Object.create(null),
        lastPolicySignature: '',
        chatSending: false,
        roomPollTimer: null,
        chatPollTimer: null,
        inboxPollTimer: null,
        heartbeatTimer: null,
        lastHeartbeatAt: 0,
        lastClaimBroadcastAt: 0,
        lastInviteSentAt: 0,
        socialConfig: null,
        socialBan: null
    };

    function escapeHtml(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function safeToast(msg, isError) {
        try {
            if (typeof globalScope.showToast === 'function') {
                globalScope.showToast(msg, Boolean(isError));
                return;
            }
        } catch (e) {}
    }

    function safeLog(msg) {
        try {
            if (typeof globalScope.addLog === 'function') {
                globalScope.addLog(msg, 'system');
            }
        } catch (e) {}
    }

    function safeSfx(kind) {
        try {
            if (typeof globalScope.ALTA_SFX !== 'undefined' && globalScope.ALTA_SFX) {
                if (typeof globalScope.ALTA_SFX.playUi === 'function') {
                    globalScope.ALTA_SFX.playUi(kind || 'click');
                }
            }
        } catch (e) {}
    }

    function formatNumber(n) {
        const num = Math.max(0, Math.floor(Number(n) || 0));
        return num.toLocaleString('id-ID');
    }

    function formatTimeAgo(ts) {
        const t = Number(ts) || 0;
        if (!t) return '-';
        const diffSec = Math.max(0, Math.floor((Date.now() - t) / 1000));
        if (diffSec < 60) return `${diffSec}d lalu`;
        if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m lalu`;
        if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}j lalu`;
        return new Date(t).toLocaleDateString('id-ID');
    }

    function generateShortId(prefix) {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        let code = '';
        if (globalScope.crypto && typeof globalScope.crypto.getRandomValues === 'function') {
            const arr = new Uint8Array(6);
            globalScope.crypto.getRandomValues(arr);
            for (let i = 0; i < arr.length; i++) code += chars[arr[i] % chars.length];
        } else {
            for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
        }
        const tsPart = Date.now().toString(36).toUpperCase().slice(-4);
        return `${prefix}-${tsPart}${code}`;
    }

    function generateRoomCode() {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        let out = '';
        if (globalScope.crypto && typeof globalScope.crypto.getRandomValues === 'function') {
            const arr = new Uint8Array(6);
            globalScope.crypto.getRandomValues(arr);
            for (let i = 0; i < arr.length; i++) out += chars[arr[i] % chars.length];
        } else {
            for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
        }
        return `RM-${out}`;
    }

    function normalizeAccountId(raw) {
        return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    }

    function isValidTargetAccountId(id) {
        return /^ALTA-[A-Z0-9]{4,16}$/.test(id);
    }

    function loadPrefs() {
        try {
            const raw = globalScope.localStorage ? globalScope.localStorage.getItem(PREFS_STORAGE_KEY) : null;
            if (!raw) return;
            const obj = JSON.parse(raw);
            if (obj && typeof obj === 'object') {
                state.showEndedEvents = Boolean(obj.showEndedEvents);
                if (obj.activeScreen && SCREEN_META[obj.activeScreen]) {
                    state.activeScreen = obj.activeScreen;
                }
            }
        } catch (e) {}
    }

    function savePrefs() {
        try {
            if (!globalScope.localStorage) return;
            globalScope.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify({
                showEndedEvents: state.showEndedEvents,
                activeScreen: state.activeScreen
            }));
        } catch (e) {}
    }

    function saveActiveRoomSession(roomId) {
        try {
            if (!globalScope.sessionStorage) return;
            if (roomId) globalScope.sessionStorage.setItem(ACTIVE_ROOM_SESSION_KEY, roomId);
            else globalScope.sessionStorage.removeItem(ACTIVE_ROOM_SESSION_KEY);
        } catch (e) {}
    }

    function loadActiveRoomSession() {
        try {
            if (!globalScope.sessionStorage) return '';
            return String(globalScope.sessionStorage.getItem(ACTIVE_ROOM_SESSION_KEY) || '').trim().toUpperCase();
        } catch (e) {
            return '';
        }
    }

    // ---------- WORKER KV CLIENT ----------
    async function kvFetch(path, options) {
        const opts = options || {};
        const method = String(opts.method || 'GET').toUpperCase();
        const allowCache = Boolean(opts.allowCache);
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;
        try {
            let fullUrl = `${WORKER_BASE_URL}${path}`;
            if ((method === 'GET' || method === 'HEAD') && !allowCache) {
                fullUrl += (fullUrl.includes('?') ? '&' : '?') + `t=${Date.now()}`;
            }
            const reqHeaders = {};
            if (opts.body) reqHeaders['Content-Type'] = 'application/json';
            try {
                if (globalScope.ALTA_ACCOUNT && typeof globalScope.ALTA_ACCOUNT.getAuthHeaders === 'function') {
                    Object.assign(reqHeaders, globalScope.ALTA_ACCOUNT.getAuthHeaders());
                }
            } catch (e) {}
            const resp = await fetch(fullUrl, {
                method,
                headers: Object.keys(reqHeaders).length ? reqHeaders : undefined,
                body: opts.body ? JSON.stringify(opts.body) : undefined,
                cache: allowCache ? 'default' : 'no-store',
                keepalive: Boolean(opts.keepalive),
                signal: controller ? controller.signal : undefined
            });
            const text = await resp.text();
            let json = null;
            try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
            if (!resp.ok || (json && json.ok === false)) {
                const rawMsg = (json && (json.error || json.message)) || `HTTP ${resp.status}`;
                const msgStr = typeof rawMsg === 'string' ? rawMsg : JSON.stringify(rawMsg);
                if (msgStr.includes('10000') || /authentication error/i.test(msgStr)) {
                    const authErr = new Error('Backend Cloudflare Worker gagal menulis ke KV (Authentication error 10000). Periksa izin KV Write pada token Worker.');
                    authErr.status = resp.status;
                    throw authErr;
                }
                const errObj = new Error(msgStr);
                errObj.status = resp.status;
                throw errObj;
            }
            return json;
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    async function kvStatus() {
        return kvFetch('/status', { method: 'GET' });
    }

    async function kvGet(key) {
        const res = await kvFetch(`/get?key=${encodeURIComponent(String(key))}`, { method: 'GET' });
        if (!res) return null;
        if (Object.prototype.hasOwnProperty.call(res, 'value')) return res.value;
        return res;
    }

    async function kvSet(key, value) {
        const keyStr = String(key);
        const snap = getPlayerSnapshot();
        const now = Date.now();
        const lastWrite = Math.max(state.lastHeartbeatAt || 0, Number(globalScope.__ALTA_LAST_PRESENCE_WRITE_AT || 0));
        const canPiggyback = !keyStr.startsWith('presence:') && snap.ready && !snap.locked && (now - lastWrite) >= PIGGYBACK_MIN_GAP_MS;
        const body = { key: keyStr, value };
        if (canPiggyback) {
            body.presence = buildPresencePayload(false);
        } else {
            body.skipPresencePiggyback = true;
        }
        const res = await kvFetch('/set', {
            method: 'POST',
            body
        });
        if (canPiggyback) {
            markPresencePiggybackWritten(body.presence);
        }
        return res;
    }

    async function kvDelete(key) {
        return kvFetch('/delete', {
            method: 'POST',
            body: { key: String(key) }
        });
    }

    async function kvList(prefix) {
        const res = await kvFetch(`/list?prefix=${encodeURIComponent(String(prefix || ''))}`, { method: 'GET' });
        const rawKeys = (res && Array.isArray(res.keys)) ? res.keys : [];
        return rawKeys
            .map(entry => (typeof entry === 'string' ? entry : (entry && entry.name ? String(entry.name) : '')))
            .filter(Boolean);
    }

    async function kvGetMany(keys, concurrency) {
        const list = Array.isArray(keys) ? keys : [];
        const limit = Math.max(1, Math.min(8, concurrency || 5));
        const results = new Array(list.length);
        let cursor = 0;

        async function worker() {
            while (cursor < list.length) {
                const idx = cursor++;
                const k = list[idx];
                try {
                    const val = await kvGet(k);
                    results[idx] = { key: k, value: val };
                } catch (e) {
                    results[idx] = { key: k, value: null, error: e };
                }
            }
        }

        const runners = [];
        for (let i = 0; i < Math.min(limit, list.length); i++) {
            runners.push(worker());
        }
        await Promise.all(runners);
        return results;
    }

    // ---------- SAVE-COMPATIBLE GAME STATE BRIDGE & VAULT SEALING ----------
    function getWorldState() {
        try {
            if (typeof globalScope.getAltaSocialHostBridge === 'function') {
                const bridged = globalScope.getAltaSocialHostBridge();
                if (bridged && bridged.worldState) return bridged.worldState;
            }
            if (typeof worldState !== 'undefined' && worldState) return worldState;
        } catch (e) {}
        return null;
    }

    function getHostBridge() {
        if (typeof globalScope.getAltaSocialHostBridge === 'function') {
            return globalScope.getAltaSocialHostBridge();
        }
        return null;
    }

    function getGoldCap() {
        const br = getHostBridge();
        if (br && Number.isFinite(br.GOLD_CAP)) return br.GOLD_CAP;
        try {
            if (typeof GOLD_CAP !== 'undefined' && Number.isFinite(GOLD_CAP)) return GOLD_CAP;
        } catch (e) {}
        return 999999;
    }

    function getPotionCap() {
        const br = getHostBridge();
        if (br && Number.isFinite(br.POTION_CAP)) return br.POTION_CAP;
        try {
            if (typeof POTION_CAP !== 'undefined' && Number.isFinite(POTION_CAP)) return POTION_CAP;
        } catch (e) {}
        return 99;
    }

    function getSocialPolicy() {
        let cfg = state.socialConfig;
        if (!cfg && globalScope.ALTA_SOCIAL_CONFIG && typeof globalScope.ALTA_SOCIAL_CONFIG.getPolicy === 'function') {
            cfg = globalScope.ALTA_SOCIAL_CONFIG.getPolicy();
        }
        const ss = (cfg && cfg.social_system && typeof cfg.social_system === 'object')
            ? cfg.social_system
            : (cfg && typeof cfg === 'object' ? cfg : {});
        const maxLobbyRaw = parseInt(ss.max_lobby_size, 10);
        const maxLobby = Number.isFinite(maxLobbyRaw) ? Math.max(2, Math.min(4, maxLobbyRaw)) : 4;
        const maxFriendsRaw = parseInt(ss.max_friends, 10);
        const maxFriends = Number.isFinite(maxFriendsRaw) && maxFriendsRaw > 0 ? Math.min(200, maxFriendsRaw) : 50;
        const inviteTtlRaw = parseInt(ss.invite_ttl_seconds, 10);
        const inviteTtl = Number.isFinite(inviteTtlRaw) && inviteTtlRaw >= 15 ? inviteTtlRaw : 120;
        const inviteCdRaw = parseInt(ss.invite_cooldown_seconds, 10);
        const inviteCd = Number.isFinite(inviteCdRaw) && inviteCdRaw >= 3 ? inviteCdRaw : 15;
        let versionAllowed = true;
        if (globalScope.ALTA_SOCIAL_CONFIG && typeof globalScope.ALTA_SOCIAL_CONFIG.isVersionAllowed === 'function') {
            versionAllowed = globalScope.ALTA_SOCIAL_CONFIG.isVersionAllowed();
        }
        let socialBan = state.socialBan;
        if (!socialBan && globalScope.ALTA_SOCIAL_CONFIG && typeof globalScope.ALTA_SOCIAL_CONFIG.getBanInfo === 'function') {
            socialBan = globalScope.ALTA_SOCIAL_CONFIG.getBanInfo();
        }
        const heartbeatRaw = parseInt(ss.heartbeat_interval_seconds, 10);
        const heartbeatSec = Number.isFinite(heartbeatRaw) ? Math.max(90, Math.min(120, heartbeatRaw)) : 90;
        const isSocialBanned = Boolean(socialBan && (
            socialBan.social_ban ||
            socialBan.mode === 'BAN' ||
            socialBan.mode === 'FREEZE' ||
            socialBan.mode === 'SOCIAL_BAN' ||
            socialBan.mode === 'DEDUCT' ||
            socialBan.mode === 'WIPE_ALL'
        ));
        return {
            enabled: ss.enabled !== false && versionAllowed,
            rawEnabled: ss.enabled !== false,
            versionAllowed,
            friend_requests_enabled: ss.friend_requests_enabled !== false,
            invite_enabled: ss.invite_enabled !== false,
            lobby_creation_enabled: ss.lobby_creation_enabled !== false,
            max_friends: maxFriends,
            max_lobby_size: maxLobby,
            invite_ttl_seconds: inviteTtl,
            invite_cooldown_seconds: inviteCd,
            heartbeat_interval_seconds: heartbeatSec,
            min_client_version: String(ss.min_client_version || '15.0.0').trim(),
            isSocialBanned,
            banReason: (socialBan && socialBan.reason) ? String(socialBan.reason) : ''
        };
    }

    function setSocialConfig(cfg, banInfo) {
        if (cfg && typeof cfg === 'object') state.socialConfig = cfg;
        if (banInfo !== undefined) state.socialBan = banInfo;
        const nextPol = getSocialPolicy();
        const nextSig = JSON.stringify({
            e: nextPol.enabled,
            v: nextPol.versionAllowed,
            fr: nextPol.friend_requests_enabled,
            inv: nextPol.invite_enabled,
            lob: nextPol.lobby_creation_enabled,
            ban: nextPol.isSocialBanned,
            br: nextPol.banReason,
            min: nextPol.min_client_version
        });
        const changed = nextSig !== state.lastPolicySignature;
        state.lastPolicySignature = nextSig;
        if (!changed) return;
        if (state.modalOpen || isInlineHostActive()) {
            const inActiveChat = state.activeScreen === 'adminchat' || (state.activeScreen === 'goldreq' && Boolean(state.activeChatFriendId));
            if (inActiveChat && nextPol.enabled && !nextPol.isSocialBanned && isChatInputLocked()) {
                updateChatViewIncremental(false);
                return;
            }
            renderPortal();
        }
    }

    function isInlineHostActive() {
        if (!state.inlineContainerId || typeof document === 'undefined') return false;
        const el = document.getElementById(state.inlineContainerId);
        if (!el) return false;
        const view = document.getElementById('view-friends');
        if (view && view.classList.contains('hidden')) return false;
        return true;
    }

    function getPlayerSnapshot() {
        const ws = getWorldState();
        const p = ws && ws.player ? ws.player : null;
        let accId = ws && ws.accountId ? normalizeAccountId(ws.accountId) : '';
        if (!accId && typeof globalScope.ensureSyncAccountId === 'function') {
            try { accId = normalizeAccountId(globalScope.ensureSyncAccountId()); } catch (e) {}
        }
        const pol = getSocialPolicy();
        const bridgeLocked = typeof globalScope.isAccountLockedNow === 'function'
            ? Boolean(globalScope.isAccountLockedNow())
            : false;
        return {
            ready: Boolean(ws && p && accId),
            accountId: accId || 'ALTA-GUEST',
            name: (p && p.name) ? String(p.name) : 'Petualang',
            gold: p ? Math.max(0, Math.floor(Number(p.gold) || 0)) : 0,
            level: p ? Math.max(1, parseInt(p.level, 10) || 1) : 1,
            job: (p && p.job) ? String(p.job) : 'Adventurer',
            locked: bridgeLocked || pol.isSocialBanned
        };
    }

    function ensureSocialMetaOnState(ws) {
        if (!ws || typeof ws !== 'object') {
            return { claimedTxIds: [], claimedGiftIds: [], claimedBuffActionIds: [], notifiedAdminBuffIds: [] };
        }
        if (!ws.altaSocial || typeof ws.altaSocial !== 'object') {
            ws.altaSocial = {
                claimedTxIds: [],
                claimedGiftIds: [],
                claimedBuffActionIds: [],
                notifiedAdminBuffIds: [],
                updatedAt: Date.now()
            };
        }
        if (!Array.isArray(ws.altaSocial.claimedTxIds)) ws.altaSocial.claimedTxIds = [];
        if (!Array.isArray(ws.altaSocial.claimedGiftIds)) ws.altaSocial.claimedGiftIds = [];
        if (!Array.isArray(ws.altaSocial.claimedBuffActionIds)) ws.altaSocial.claimedBuffActionIds = [];
        if (!Array.isArray(ws.altaSocial.notifiedAdminBuffIds)) ws.altaSocial.notifiedAdminBuffIds = [];
        return ws.altaSocial;
    }

    function readScopedLedgerSet(storagePrefix, metaField, accountId) {
        const out = new Set();
        try {
            if (globalScope.localStorage && accountId) {
                const raw = globalScope.localStorage.getItem(storagePrefix + accountId);
                if (raw) {
                    const arr = JSON.parse(raw);
                    if (Array.isArray(arr)) arr.forEach(x => { if (x) out.add(String(x)); });
                }
            }
        } catch (e) {}
        const ws = getWorldState();
        if (ws && ws.altaSocial && Array.isArray(ws.altaSocial[metaField])) {
            ws.altaSocial[metaField].forEach(x => { if (x) out.add(String(x)); });
        }
        return out;
    }

    function markScopedLedgerId(storagePrefix, metaField, accountId, entryId) {
        if (!entryId) return;
        const clean = String(entryId);
        const ws = getWorldState();
        if (ws) {
            const meta = ensureSocialMetaOnState(ws);
            if (!meta[metaField].includes(clean)) {
                meta[metaField].push(clean);
                if (meta[metaField].length > 250) {
                    meta[metaField] = meta[metaField].slice(-250);
                }
            }
            meta.updatedAt = Date.now();
        }
        try {
            if (globalScope.localStorage && accountId) {
                const set = readScopedLedgerSet(storagePrefix, metaField, accountId);
                set.add(clean);
                const list = Array.from(set).slice(-250);
                globalScope.localStorage.setItem(storagePrefix + accountId, JSON.stringify(list));
            }
        } catch (e) {}
    }

    function readClaimedStorageSet(accountId) {
        return readScopedLedgerSet(CLAIMED_TX_STORAGE_PREFIX, 'claimedTxIds', accountId);
    }

    function isTxClaimed(accountId, txId) {
        if (!txId) return false;
        return readClaimedStorageSet(accountId).has(String(txId));
    }

    function markTxClaimed(accountId, txId) {
        markScopedLedgerId(CLAIMED_TX_STORAGE_PREFIX, 'claimedTxIds', accountId, txId);
    }

    function refreshGameViews() {
        try { if (typeof globalScope.renderStatic === 'function') globalScope.renderStatic(); } catch (e) {}
        try { if (typeof globalScope.renderCharsExtra === 'function') globalScope.renderCharsExtra(); } catch (e) {}
        try { if (typeof globalScope.renderTokoView === 'function') globalScope.renderTokoView(); } catch (e) {}
        try { if (typeof globalScope.renderShowroomHudOnly === 'function') globalScope.renderShowroomHudOnly(); } catch (e) {}
        try { if (typeof globalScope.renderShowroomView === 'function') globalScope.renderShowroomView(); } catch (e) {}
        try { if (typeof globalScope.updateRealtimeVitals === 'function') globalScope.updateRealtimeVitals(); } catch (e) {}
    }

    async function sealAndSaveStrict(pillar, reason) {
        const ws = getWorldState();
        if (!ws || !ws.player) return { ok: false, reason: 'Save game belum siap.' };
        const br = getHostBridge();
        if (br && typeof br.markUserTouched === 'function') {
            br.markUserTouched();
        }
        try {
            if (typeof globalScope.flushSaveStrict === 'function') {
                const res = globalScope.flushSaveStrict({
                    userAction: true,
                    pillar: pillar || 'gold',
                    reason: reason || 'Transaksi Sosial ALTA'
                });
                if (res && res.sealPromise) {
                    await res.sealPromise;
                }
                refreshGameViews();
                return res || { ok: true };
            }
            if (typeof globalScope.ALTA_VAULT !== 'undefined' && globalScope.ALTA_VAULT && typeof globalScope.ALTA_VAULT.sealCommit === 'function') {
                await globalScope.ALTA_VAULT.sealCommit(pillar || 'gold', reason || 'Transaksi Sosial ALTA', { forceOverwrite: true, forceBackup: true });
                refreshGameViews();
                return { ok: true };
            }
            if (typeof globalScope.flushSave === 'function') {
                globalScope.flushSave({ userAction: true, forceOverwrite: true });
                refreshGameViews();
                return { ok: true };
            }
        } catch (e) {
            return { ok: false, reason: (e && e.message) || 'Gagal menyimpan state.' };
        }
        return { ok: true };
    }

    async function debitGoldExact(amount, reason) {
        const ws = getWorldState();
        if (!ws || !ws.player) return { ok: false, message: 'Data pemain belum siap.' };
        const snap = getPlayerSnapshot();
        if (snap.locked) return { ok: false, message: 'Akun sedang terkunci/dibekukan.' };
        const amt = Math.floor(Number(amount));
        if (!Number.isSafeInteger(amt) || amt <= 0) {
            return { ok: false, message: 'Nominal Gold tidak valid.' };
        }
        const curGold = Math.max(0, Math.floor(Number(ws.player.gold) || 0));
        if (curGold < amt) {
            return { ok: false, message: `Gold kurang! Dibutuhkan ${formatNumber(amt)} Gold.` };
        }
        ws.player.gold = curGold - amt;
        const saveRes = await sealAndSaveStrict('gold', reason || `Debit (-${amt} Gold)`);
        if (!saveRes || !saveRes.ok) {
            ws.player.gold = curGold;
            return { ok: false, message: (saveRes && saveRes.reason) || 'Gagal mengunci transaksi Gold.' };
        }
        return { ok: true, amount: amt, newGold: ws.player.gold };
    }

    async function creditGoldExact(amount, reason) {
        const ws = getWorldState();
        if (!ws || !ws.player) return { ok: false, message: 'Data pemain belum siap.' };
        const amt = Math.floor(Number(amount));
        if (!Number.isSafeInteger(amt) || amt <= 0) {
            return { ok: false, message: 'Nominal Gold masuk tidak valid.' };
        }
        const curGold = Math.max(0, Math.floor(Number(ws.player.gold) || 0));
        const cap = getGoldCap();
        if (curGold + amt > cap) {
            return {
                ok: false,
                capFull: true,
                message: `Batas Gold (${formatNumber(cap)}) penuh! Belanjakan sebagian Gold untuk menerima +${formatNumber(amt)} Gold.`
            };
        }
        ws.player.gold = curGold + amt;
        const saveRes = await sealAndSaveStrict('gold', reason || `Kredit (+${amt} Gold)`);
        if (!saveRes || !saveRes.ok) {
            ws.player.gold = curGold;
            return { ok: false, message: (saveRes && saveRes.reason) || 'Gagal menyimpan Gold masuk.' };
        }
        return { ok: true, amount: amt, newGold: ws.player.gold };
    }

    async function refundGoldExact(amount, reason) {
        const ws = getWorldState();
        if (!ws || !ws.player) return false;
        const amt = Math.floor(Number(amount));
        if (!Number.isSafeInteger(amt) || amt <= 0) return false;
        const curGold = Math.max(0, Math.floor(Number(ws.player.gold) || 0));
        ws.player.gold = Math.min(getGoldCap(), curGold + amt);
        await sealAndSaveStrict('gold', reason || `Pengembalian (+${amt} Gold)`);
        return true;
    }

    // ---------- INVENTORY BRIDGE (SHOP GRANTS + MARKETPLACE ESCROW) ----------
    function getCatalogPools() {
        const br = getHostBridge();
        return {
            ITEM_CATALOG: (br && Array.isArray(br.ITEM_CATALOG)) ? br.ITEM_CATALOG : [],
            EXCLUSIVE_SCROLL_CATALOG: (br && Array.isArray(br.EXCLUSIVE_SCROLL_CATALOG)) ? br.EXCLUSIVE_SCROLL_CATALOG : []
        };
    }

    function grantItemToPlayer(itemData, qtyArg) {
        const ws = getWorldState();
        if (!ws || !ws.player || !itemData) return { ok: false, message: 'State belum siap.' };
        const c = ws.player;
        const qty = Math.max(1, parseInt(qtyArg || itemData.qty, 10) || 1);
        const itemId = String(itemData.itemId || itemData.id || '').trim();
        const itemName = String(itemData.name || itemId || 'Item ALTA').trim();
        const kind = String(itemData.nativeKind || '').toLowerCase();
        const { ITEM_CATALOG, EXCLUSIVE_SCROLL_CATALOG } = getCatalogPools();

        if (kind === 'potion' || ['hp', 'mp', 'o2', 'elixir'].includes(itemId.toLowerCase())) {
            const pKey = (itemData.nativeKey || itemId).toLowerCase();
            if (!c.potions || typeof c.potions !== 'object') c.potions = { hp: 0, mp: 0, o2: 0, elixir: 0 };
            c.potions[pKey] = Math.min(getPotionCap(), Math.max(0, parseInt(c.potions[pKey], 10) || 0) + qty);
            return { ok: true, label: `${itemName} x${qty}` };
        }

        const scrollMatch = EXCLUSIVE_SCROLL_CATALOG.find(sc => sc.id === itemId || sc.id === itemData.nativeKey);
        if (kind === 'scroll' || scrollMatch) {
            const sId = scrollMatch ? scrollMatch.id : String(itemData.nativeKey || itemId);
            if (!c.consumables || typeof c.consumables !== 'object') c.consumables = {};
            c.consumables[sId] = Math.min(99, Math.max(0, parseInt(c.consumables[sId], 10) || 0) + qty);
            return { ok: true, label: `${itemName} x${qty}` };
        }

        if (kind === 'material' && ['elemShards', 'appraisalLock'].includes(itemData.nativeKey)) {
            if (!c.materials || typeof c.materials !== 'object') {
                c.materials = { elemShards: 0, appraisalLock: 0 };
            }
            const mKey = itemData.nativeKey;
            const mCap = mKey === 'elemShards' ? 999 : 99;
            c.materials[mKey] = Math.min(mCap, Math.max(0, parseInt(c.materials[mKey], 10) || 0) + qty);
            return { ok: true, label: `${itemName} x${qty}` };
        }

        if (kind === 'sealed' || itemId === 'sealed') {
            c.sealed = Math.max(0, (parseInt(c.sealed, 10) || 0) + qty);
            return { ok: true, label: `Artefak Tersegel x${qty}` };
        }

        const eqMatch = ITEM_CATALOG.find(it => it.id === itemId || it.id === itemData.nativeKey);
        if (kind === 'equip' || eqMatch) {
            const eq = eqMatch || { id: itemId, name: itemName };
            if (!Array.isArray(c.items)) c.items = [];
            let remaining = qty;
            if (!c.items.includes(eq.id)) {
                c.items.push(eq.id);
                remaining -= 1;
            }
            if (remaining > 0) {
                if (!Array.isArray(c.customInventory)) c.customInventory = [];
                const ex = c.customInventory.find(x => x && String(x.id).toLowerCase() === eq.id.toLowerCase());
                if (ex) ex.qty = Math.min(999999, (parseInt(ex.qty, 10) || 0) + remaining);
                else c.customInventory.push({ id: eq.id, name: `${eq.name} (Cadangan)`, qty: remaining });
            }
            return { ok: true, label: `${eq.name} x${qty}` };
        }

        const hasDynamicEffect = itemData.effectType && String(itemData.effectType).toUpperCase() !== 'NONE';
        if ((kind === 'dynamic' || hasDynamicEffect || itemData.category === 'POTION' || itemData.category === 'SKILL')
            && typeof globalScope.grantDynamicCatalogEntryToState === 'function') {
            const dynRes = globalScope.grantDynamicCatalogEntryToState({
                id: itemId,
                category: itemData.category || 'ITEM',
                name: itemName,
                icon: itemData.icon || '📦',
                rarity: itemData.rarity || 'RARE',
                effectType: itemData.effectType || 'NONE',
                effectValue: Number(itemData.effectValue) || 0,
                activeDurationSec: Math.max(0, Number(itemData.activeDurationSec) || 0),
                cooldownSec: Math.max(0, Number(itemData.cooldownSec) || 0),
                description: itemData.description || ''
            }, qty);
            if (dynRes && dynRes.ok) {
                return { ok: true, label: itemData.category === 'SKILL' ? `Skill ${itemName}` : `${itemName} x${qty}` };
            }
        }

        if (!Array.isArray(c.customInventory)) c.customInventory = [];
        const existing = c.customInventory.find(x => x && String(x.id).toLowerCase() === itemId.toLowerCase());
        if (existing) {
            existing.qty = Math.min(999999, (parseInt(existing.qty, 10) || 0) + qty);
            if (!existing.name && itemName) existing.name = itemName;
        } else {
            c.customInventory.push({
                id: itemId,
                name: itemName,
                qty: Math.min(999999, qty)
            });
        }
        return { ok: true, label: `${itemName} x${qty}` };
    }

    function collectSellableInventory() {
        const ws = getWorldState();
        if (!ws || !ws.player) return [];
        const c = ws.player;
        const { ITEM_CATALOG, EXCLUSIVE_SCROLL_CATALOG } = getCatalogPools();
        const list = [];

        // 1. Custom inventory items (including spare equipment copies & custom limited shop items)
        if (Array.isArray(c.customInventory)) {
            c.customInventory.forEach(ci => {
                const q = Math.max(0, parseInt(ci && ci.qty, 10) || 0);
                if (!ci || !ci.id || q <= 0) return;
                list.push({
                    uid: `custom:${ci.id}`,
                    nativeKind: 'custom',
                    nativeKey: String(ci.id),
                    itemId: String(ci.id),
                    name: String(ci.name || ci.id),
                    icon: '📦',
                    qtyAvailable: q,
                    category: 'ITEM',
                    description: 'Item Koleksi / Inventori'
                });
            });
        }

        // 2. Dynamic catalog consumables / items
        if (ws.dynamicCatalog && Array.isArray(ws.dynamicCatalog.items)) {
            ws.dynamicCatalog.items.forEach(di => {
                const q = Math.max(0, parseInt(di && di.qty, 10) || 0);
                if (!di || !di.id || q <= 0) return;
                list.push({
                    uid: `dyn:${di.id}`,
                    nativeKind: 'dynamic',
                    nativeKey: String(di.id),
                    itemId: String(di.id),
                    name: String(di.name || di.id),
                    icon: di.icon || '✨',
                    rarity: di.rarity || 'RARE',
                    effectType: di.effectType || 'NONE',
                    effectValue: Number(di.effectValue) || 0,
                    activeDurationSec: Number(di.activeDurationSec) || 0,
                    cooldownSec: Number(di.cooldownSec) || 0,
                    qtyAvailable: q,
                    category: di.category || 'ITEM',
                    description: di.description || 'Item Katalog ALTA'
                });
            });
        }

        // 3. Potions
        const pots = c.potions || {};
        const potMeta = [
            { key: 'hp', name: 'Potion HP', icon: '❤️', desc: 'Memulihkan HP di Menara' },
            { key: 'mp', name: 'Potion MP', icon: '💧', desc: 'Memulihkan MP di Menara' },
            { key: 'o2', name: 'Potion O2', icon: '🫧', desc: 'Perlindungan Zona Hampa Oksigen' },
            { key: 'elixir', name: 'Elixir Pemurni', icon: '🧪', desc: 'Memulihkan HP & MP secara penuh' }
        ];
        potMeta.forEach(pm => {
            const q = Math.max(0, parseInt(pots[pm.key], 10) || 0);
            if (q > 0) {
                list.push({
                    uid: `potion:${pm.key}`,
                    nativeKind: 'potion',
                    nativeKey: pm.key,
                    itemId: pm.key,
                    name: pm.name,
                    icon: pm.icon,
                    qtyAvailable: q,
                    category: 'POTION',
                    description: pm.desc
                });
            }
        });

        // 4. Scrolls
        if (c.consumables && typeof c.consumables === 'object') {
            EXCLUSIVE_SCROLL_CATALOG.forEach(sc => {
                const q = Math.max(0, parseInt(c.consumables[sc.id], 10) || 0);
                if (q > 0) {
                    list.push({
                        uid: `scroll:${sc.id}`,
                        nativeKind: 'scroll',
                        nativeKey: sc.id,
                        itemId: sc.id,
                        name: sc.name,
                        icon: sc.icon || '📜',
                        qtyAvailable: q,
                        category: 'ITEM',
                        description: sc.desc || 'Gulungan Eksklusif'
                    });
                }
            });
        }

        // 5. Materials & Sealed Artifacts
        const mats = c.materials || {};
        const matMeta = [
            { key: 'elemShards', name: 'Serpihan Elemen Murni', icon: '💎', desc: 'Ubah elemen bawaan secara instan' },
            { key: 'appraisalLock', name: 'Katalis Kunci Appraisal', icon: '🔑', desc: 'Mengunci kategori stat Appraisal' }
        ];
        matMeta.forEach(mm => {
            const q = Math.max(0, parseInt(mats[mm.key], 10) || 0);
            if (q > 0) {
                list.push({
                    uid: `mat:${mm.key}`,
                    nativeKind: 'material',
                    nativeKey: mm.key,
                    itemId: mm.key,
                    name: mm.name,
                    icon: mm.icon,
                    qtyAvailable: q,
                    category: 'ITEM',
                    description: mm.desc
                });
            }
        });

        const sealedCount = Math.max(0, parseInt(c.sealed, 10) || 0);
        if (sealedCount > 0) {
            list.push({
                uid: 'sealed:sealed',
                nativeKind: 'sealed',
                nativeKey: 'sealed',
                itemId: 'sealed',
                name: 'Artefak Tersegel',
                icon: '📦',
                qtyAvailable: sealedCount,
                category: 'ITEM',
                description: 'Artefak misterius siap appraisal'
            });
        }

        // 6. Equipment (exclude currently equipped slots for safety, or mark clearly)
        if (Array.isArray(c.items)) {
            c.items.forEach(eqId => {
                const isEquipped = c.equip && (c.equip.weapon === eqId || c.equip.artifact === eqId);
                if (isEquipped) return; // Require unequipping first before selling on marketplace
                const cat = ITEM_CATALOG.find(it => it.id === eqId);
                if (!cat) return;
                list.push({
                    uid: `equip:${cat.id}`,
                    nativeKind: 'equip',
                    nativeKey: cat.id,
                    itemId: cat.id,
                    name: cat.name,
                    icon: cat.slot === 'weapon' ? '⚔️' : '🧿',
                    qtyAvailable: 1,
                    category: 'ITEM',
                    description: cat.desc || 'Perlengkapan ALTA'
                });
            });
        }

        return list;
    }

    function escrowRemoveItemForListing(sellEntry) {
        const ws = getWorldState();
        if (!ws || !ws.player || !sellEntry) return { ok: false, message: 'Item tidak valid.' };
        const c = ws.player;
        const kind = sellEntry.nativeKind;
        const key = sellEntry.nativeKey;

        if (kind === 'potion') {
            const cur = Math.max(0, parseInt(c.potions && c.potions[key], 10) || 0);
            if (cur < 1) return { ok: false, message: 'Stok potion tidak cukup.' };
            c.potions[key] = cur - 1;
            return { ok: true };
        }
        if (kind === 'scroll') {
            const cur = Math.max(0, parseInt(c.consumables && c.consumables[key], 10) || 0);
            if (cur < 1) return { ok: false, message: 'Stok gulungan tidak cukup.' };
            if (cur - 1 <= 0) delete c.consumables[key];
            else c.consumables[key] = cur - 1;
            return { ok: true };
        }
        if (kind === 'material') {
            const cur = Math.max(0, parseInt(c.materials && c.materials[key], 10) || 0);
            if (cur < 1) return { ok: false, message: 'Stok material tidak cukup.' };
            c.materials[key] = cur - 1;
            return { ok: true };
        }
        if (kind === 'sealed') {
            const cur = Math.max(0, parseInt(c.sealed, 10) || 0);
            if (cur < 1) return { ok: false, message: 'Stok artefak tersegel kosong.' };
            c.sealed = cur - 1;
            return { ok: true };
        }
        if (kind === 'equip') {
            if (!Array.isArray(c.items) || !c.items.includes(key)) {
                return { ok: false, message: 'Item perlengkapan tidak ditemukan.' };
            }
            if (c.equip && (c.equip.weapon === key || c.equip.artifact === key)) {
                return { ok: false, message: 'Lepas perlengkapan terlebih dahulu sebelum dijual.' };
            }
            c.items = c.items.filter(id => id !== key);
            if (c.fused && c.fused[key]) delete c.fused[key];
            if (c.aetherMutations && c.aetherMutations[key]) delete c.aetherMutations[key];
            if (Array.isArray(c.buildPresets)) {
                c.buildPresets = c.buildPresets.map(pr => (pr && typeof pr === 'object') ? {
                    ...pr,
                    weapon: pr.weapon === key ? null : pr.weapon,
                    artifact: pr.artifact === key ? null : pr.artifact
                } : pr);
            }
            return { ok: true };
        }
        if (kind === 'dynamic') {
            if (!ws.dynamicCatalog || !Array.isArray(ws.dynamicCatalog.items)) {
                return { ok: false, message: 'Item katalog tidak ditemukan.' };
            }
            const idx = ws.dynamicCatalog.items.findIndex(x => x && String(x.id) === String(key));
            if (idx < 0) return { ok: false, message: 'Item katalog tidak ditemukan.' };
            const cur = Math.max(0, parseInt(ws.dynamicCatalog.items[idx].qty, 10) || 0);
            if (cur < 1) return { ok: false, message: 'Stok item habis.' };
            if (cur - 1 <= 0) ws.dynamicCatalog.items.splice(idx, 1);
            else ws.dynamicCatalog.items[idx].qty = cur - 1;
            return { ok: true };
        }
        if (kind === 'custom') {
            if (!Array.isArray(c.customInventory)) return { ok: false, message: 'Item tidak ditemukan.' };
            const idx = c.customInventory.findIndex(x => x && String(x.id) === String(key));
            if (idx < 0) return { ok: false, message: 'Item tidak ditemukan.' };
            const cur = Math.max(0, parseInt(c.customInventory[idx].qty, 10) || 0);
            if (cur < 1) return { ok: false, message: 'Stok item habis.' };
            if (cur - 1 <= 0) c.customInventory.splice(idx, 1);
            else c.customInventory[idx].qty = cur - 1;
            return { ok: true };
        }
        return { ok: false, message: 'Jenis item tidak didukung.' };
    }

    // ---------- FEATURE LOGIC ----------

    // INBOX AUTO-CLAIM (1:1 Strict Conservation)
    async function syncAndClaimInbox(showSummaryToast) {
        if (state.inboxSyncing) return { claimedCount: 0, claimedGold: 0 };
        const snap = getPlayerSnapshot();
        if (!snap.ready || snap.locked) return { claimedCount: 0, claimedGold: 0 };

        state.inboxSyncing = true;
        let claimedCount = 0;
        let claimedGold = 0;
        let capBlocked = false;

        try {
            const prefix = `inbox:${snap.accountId}:`;
            const keys = await kvList(prefix);
            if (keys.length === 0) {
                state.inboxEntries = [];
                return { claimedCount: 0, claimedGold: 0 };
            }
            const items = await kvGetMany(keys, 4);
            const remaining = [];

            for (let i = 0; i < items.length; i++) {
                const rec = items[i];
                const val = rec && rec.value;
                if (!val || typeof val !== 'object') {
                    // Clean orphan null key if needed
                    continue;
                }
                const txId = String(val.txId || rec.key.slice(prefix.length));
                const toId = normalizeAccountId(val.toId || snap.accountId);
                const amount = Math.floor(Number(val.amount) || 0);

                if (toId !== snap.accountId || !Number.isSafeInteger(amount) || amount <= 0) {
                    continue;
                }
                if (isTxClaimed(snap.accountId, txId)) {
                    // Already claimed safely in local ledger; delete stale KV key
                    try { await kvDelete(rec.key); } catch (e) {}
                    continue;
                }

                // Delete KV inbox entry first to guarantee atomic single consumption before crediting
                try {
                    await kvDelete(rec.key);
                } catch (delErr) {
                    remaining.push({ key: rec.key, ...val });
                    continue;
                }

                const creditRes = await creditGoldExact(amount, `Inbox (${val.kind || 'TRANSFER'} • ${txId})`);
                if (!creditRes.ok) {
                    // Restore inbox entry if Gold cap prevented claim
                    try { await kvSet(rec.key, val); } catch (e) {}
                    remaining.push({ key: rec.key, ...val });
                    if (creditRes.capFull) {
                        capBlocked = true;
                        safeToast(creditRes.message, true);
                    }
                    continue;
                }

                markTxClaimed(snap.accountId, txId);
                await sealAndSaveStrict('gold', `Klaim Inbox ${txId}`);
                claimedCount += 1;
                claimedGold += amount;
                const desc = val.kind === 'MARKET_SALE'
                    ? `+${formatNumber(amount)} Gold hasil penjualan "${val.itemName || 'Item'}" ke ${val.fromName || val.fromId}`
                    : `+${formatNumber(amount)} Gold dikirim oleh ${val.fromName || val.fromId}`;
                state.recentTxNotes.unshift({ text: desc, at: Date.now() });
                if (state.recentTxNotes.length > 12) state.recentTxNotes.length = 12;
                safeLog(`[SOSIAL] ${desc}`);
            }

            state.inboxEntries = remaining;
            if (claimedCount > 0) {
                safeSfx('unlock');
                safeToast(`🪙 Klaim otomatis berhasil: +${formatNumber(claimedGold)} Gold!`);
                updateBadgeIndicators();
                if (state.modalOpen && !isChatInputLocked()) renderPortalBody();
            } else if (showSummaryToast && !capBlocked) {
                safeToast('Tidak ada Gold baru di inbox.');
            }
            return { claimedCount, claimedGold };
        } catch (e) {
            return { claimedCount, claimedGold, error: e && e.message };
        } finally {
            state.inboxSyncing = false;
        }
    }

    function applyAdminGiftToPlayer(doc) {
        const ws = getWorldState();
        if (!ws || !ws.player || !doc) return { ok: false, parts: [] };
        const br = getHostBridge() || {};
        const c = ws.player;
        const parts = [];
        let deltaGold = 0;
        let deltaRp = 0;

        const goldAmt = Math.max(0, Math.floor(Number(doc.gold) || 0));
        if (goldAmt > 0) {
            const goldCap = getGoldCap();
            const prevGold = Math.max(0, Math.floor(Number(c.gold) || 0));
            c.gold = Math.min(goldCap, prevGold + goldAmt);
            deltaGold = Math.max(0, c.gold - prevGold);
            parts.push(`🪙 +${formatNumber(goldAmt)} Gold ALTA`);
        }

        const kasAmt = Math.max(0, Math.round(Number(doc.goldVault ?? doc.kasRp ?? doc.rp ?? 0) || 0));
        if (kasAmt > 0) {
            if (!ws.showroom || typeof ws.showroom !== 'object') {
                ws.showroom = typeof globalScope.createDefaultShowroomState === 'function'
                    ? globalScope.createDefaultShowroomState(Date.now(), c.highestFloor || 1)
                    : { kasRp: 0, slotMobilMax: 4, slotMotorMax: 4, garasi: [], mekanikAktif: [] };
            }
            ws.showroom.kasRp = Math.max(0, Math.round(Number(ws.showroom.kasRp) || 0) + kasAmt);
            deltaRp = kasAmt;
            parts.push(`🏦 +Rp ${formatNumber(kasAmt)} Kas Showroom`);
        }

        const ensureMats = () => {
            if (!c.materials || typeof c.materials !== 'object') {
                c.materials = { elemShards: 0, appraisalLock: 0 };
            }
        };
        const ensureSr = () => {
            if (!ws.showroom || typeof ws.showroom !== 'object') {
                ws.showroom = typeof globalScope.createDefaultShowroomState === 'function'
                    ? globalScope.createDefaultShowroomState(Date.now(), c.highestFloor || 1)
                    : { kasRp: 0, slotMobilMax: 4, slotMotorMax: 4, garasi: [], mekanikAktif: [], reputasiXp: 0 };
            }
            if (!Array.isArray(ws.showroom.garasi)) ws.showroom.garasi = [];
            if (!Array.isArray(ws.showroom.mekanikAktif)) ws.showroom.mekanikAktif = [];
            return ws.showroom;
        };

        const giftEntries = [];
        if (Array.isArray(doc.items) && doc.items.length > 0) {
            doc.items.forEach(entry => {
                if (entry && String(entry.itemId || entry.itemCode || entry.id || '').trim()) {
                    giftEntries.push(entry);
                }
            });
        } else {
            const legacyId = String(doc.itemId || doc.itemCode || '').trim();
            if (legacyId && legacyId.toUpperCase() !== 'NONE') {
                giftEntries.push({
                    itemId: legacyId,
                    itemName: doc.itemName || legacyId,
                    itemIcon: doc.itemIcon || '📦',
                    itemCategory: doc.itemCategory || 'ITEM',
                    itemRarity: doc.itemRarity || 'RARE',
                    effectType: doc.effectType || 'NONE',
                    effectValue: Number(doc.effectValue) || 0,
                    activeDurationSec: Number(doc.activeDurationSec) || 0,
                    cooldownSec: Number(doc.cooldownSec) || 0,
                    itemDescription: doc.itemDescription || '',
                    qty: Math.max(1, Math.floor(Number(doc.itemQty) || 1))
                });
            }
        }

        for (let gi = 0; gi < giftEntries.length; gi++) {
            const entry = giftEntries[gi];
            const rawItemId = String(entry.itemId || entry.itemCode || entry.id || '').trim();
            const itemQty = Math.max(1, Math.floor(Number(entry.qty || entry.itemQty) || 1));
            if (!rawItemId || rawItemId.toUpperCase() === 'NONE') continue;
            const upId = rawItemId.toUpperCase();
            const entryName = String(entry.itemName || entry.name || rawItemId);
            const entryIcon = String(entry.itemIcon || entry.icon || '📦');

            if (upId === 'SLOT_MOBIL') {
                const sr = ensureSr();
                sr.slotMobilMax = Math.min(30, Math.max(4, (parseInt(sr.slotMobilMax, 10) || 4) + itemQty));
                parts.push(`🚗 +${itemQty} Slot Garasi Mobil`);
            } else if (upId === 'SLOT_MOTOR') {
                const sr = ensureSr();
                sr.slotMotorMax = Math.min(30, Math.max(4, (parseInt(sr.slotMotorMax, 10) || 4) + itemQty));
                parts.push(`🏍️ +${itemQty} Slot Garasi Motor`);
            } else if (upId === 'POIN_WARISAN') {
                c.legacyMarks = Math.max(0, (parseInt(c.legacyMarks, 10) || 0) + itemQty);
                parts.push(`👑 +${formatNumber(itemQty)} Poin Warisan`);
            } else if (upId === 'SP_POINT') {
                c.sp = Math.max(0, (parseInt(c.sp, 10) || 0) + itemQty);
                parts.push(`✨ +${formatNumber(itemQty)} Stat Point (SP)`);
            } else if (upId === 'EXP_POINT') {
                if (typeof br.grantExp === 'function') br.grantExp(c, itemQty);
                else c.exp = Math.max(0, (Number(c.exp) || 0) + itemQty);
                parts.push(`📈 +${formatNumber(itemQty)} EXP`);
            } else if (upId === 'REPUTASI_SR') {
                const sr = ensureSr();
                sr.reputasiXp = Math.max(0, Math.round((Number(sr.reputasiXp) || 0) + itemQty));
                parts.push(`⭐ +${formatNumber(itemQty)} Reputasi Showroom`);
            } else if (upId === 'O2_TURNS') {
                c.o2Turns = Math.min(999, Math.max(0, (parseInt(c.o2Turns, 10) || 0) + itemQty));
                parts.push(`🫧 +${formatNumber(itemQty)} Turn Oksigen Menara`);
            } else if (upId === 'SCROLL_PETIR' || upId === 'SCROLL_BADAI_PETIR') {
                if (!c.consumables || typeof c.consumables !== 'object') c.consumables = {};
                c.consumables.scroll_badai_petir = Math.min(99, Math.max(0, parseInt(c.consumables.scroll_badai_petir, 10) || 0) + itemQty);
                parts.push(`📜 +${itemQty}x Sihir Scroll - Badai Petir`);
            } else if (upId === 'COSMETIC_AURORA' || upId === 'COSMETIC_ABYSS') {
                const cosId = upId === 'COSMETIC_AURORA' ? 'cosmetic_aurora' : 'cosmetic_abyss';
                const cosLabel = cosId === 'cosmetic_aurora' ? '🌌 Aura Bingkai Aurora' : '🕳️ Aura Bingkai Abyss';
                if (!Array.isArray(c.legacyOwned)) c.legacyOwned = [];
                if (!c.legacyOwned.includes(cosId)) c.legacyOwned.push(cosId);
                if (!c.activeCosmetic) c.activeCosmetic = cosId;
                parts.push(cosLabel);
            } else if (upId === 'SEALED') {
                c.sealed = Math.max(0, (parseInt(c.sealed, 10) || 0) + itemQty);
                parts.push(`📦 Artefak Tersegel ×${itemQty}`);
            } else if (['ELEMSHARDS', 'APPRAISALLOCK'].includes(upId)) {
                ensureMats();
                const matKeyMap = {
                    ELEMSHARDS: ['elemShards', '💎 Serpihan Elemen Murni', 999],
                    APPRAISALLOCK: ['appraisalLock', '🔑 Katalis Kunci Appraisal', 99]
                };
                const [mKey, mLabel, mCap] = matKeyMap[upId];
                c.materials[mKey] = Math.min(mCap, Math.max(0, parseInt(c.materials[mKey], 10) || 0) + itemQty);
                parts.push(`${mLabel} ×${itemQty}`);
            } else if (upId.startsWith('TITLE:')) {
                const tId = rawItemId.slice(6).trim().toLowerCase();
                const titlesPool = Array.isArray(br.TITLE_CATALOG) ? br.TITLE_CATALOG : [];
                const tObj = titlesPool.find(x => String(x.id).toLowerCase() === tId);
                if (tObj) {
                    if (!Array.isArray(c.titles)) c.titles = [];
                    if (!c.titles.includes(tObj.id)) c.titles.push(tObj.id);
                    parts.push(`🏆 Gelar: ${tObj.name}`);
                }
            } else if (upId.startsWith('VEH:')) {
                const vKey = rawItemId.slice(4).trim();
                const srCatalog = Array.isArray(br.SHOWROOM_VEHICLE_CATALOG) ? br.SHOWROOM_VEHICLE_CATALOG : [];
                const tpl = srCatalog.find(v => String(v.key).toLowerCase() === vKey.toLowerCase());
                if (tpl && typeof br.createShowroomUnitFromTemplate === 'function') {
                    const sr = ensureSr();
                    const countAdded = Math.min(10, itemQty);
                    const sameTypeCount = sr.garasi.filter(u => u && u.jenis === tpl.jenis).length;
                    const maxSlotKey = tpl.jenis === 'mobil' ? 'slotMobilMax' : 'slotMotorMax';
                    const curMax = parseInt(sr[maxSlotKey], 10) || 4;
                    if (sameTypeCount + countAdded > curMax) {
                        sr[maxSlotKey] = Math.min(30, sameTypeCount + countAdded);
                    }
                    for (let u = 0; u < countAdded; u++) {
                        const unit = br.createShowroomUnitFromTemplate(tpl, { nowMs: Date.now() + u, forceGood: true });
                        if (unit) sr.garasi.push(unit);
                    }
                    parts.push(`${tpl.jenis === 'mobil' ? '🚗' : '🏍️'} ${tpl.name} ×${countAdded}`);
                }
            } else if (upId.startsWith('MEK:')) {
                const mId = rawItemId.slice(4).trim();
                const mekPool = Array.isArray(br.SHOWROOM_MECHANICS_CATALOG) ? br.SHOWROOM_MECHANICS_CATALOG : [];
                const mek = mekPool.find(m => String(m.id).toLowerCase() === mId.toLowerCase());
                if (mek) {
                    const sr = ensureSr();
                    if (!sr.mekanikAktif.includes(mek.id)) sr.mekanikAktif.push(mek.id);
                    parts.push(`🔧 Mekanik: ${mek.name}`);
                }
            } else if (upId.startsWith('BUFF:')) {
                const rawBuffKey = rawItemId.slice(5).trim();
                if (!Array.isArray(ws.adminBuffs)) ws.adminBuffs = [];
                const baseDur = Math.max(60, Number(entry.activeDurationSec) || 600);
                const durTotal = baseDur * itemQty;
                const nowB = Date.now();
                const gftBuffId = 'GFTBUF_' + nowB.toString(36).toUpperCase() + '_' + gi + '_' + Math.random().toString(36).slice(2, 5).toUpperCase();
                ws.adminBuffs.push({
                    buffId: gftBuffId,
                    buffType: rawBuffKey.toUpperCase(),
                    buffLabel: entryName.replace(/^Buff:\s*/i, ''),
                    icon: entryIcon || '⚡',
                    title: entryName.replace(/^Buff:\s*/i, ''),
                    value: Math.max(1, Number(entry.effectValue) || 100),
                    durationSec: durTotal,
                    targetId: String(doc.targetId || 'ALL').toUpperCase(),
                    createdAt: nowB,
                    expiresAt: nowB + (durTotal * 1000)
                });
                parts.push(`${entryIcon} ${entryName} (${Math.round(durTotal / 60)}m)`);
            } else if (upId.startsWith('PRESET:') || upId.startsWith('BOSS:') || upId.startsWith('JOB:')) {
                let skObj = null;
                if (upId.startsWith('PRESET:')) {
                    const pName = rawItemId.slice(7).trim();
                    const pool = Array.isArray(br.PRESET_SKILLS) ? br.PRESET_SKILLS : [];
                    skObj = pool.find(p => p.name.toLowerCase() === pName.toLowerCase()) || null;
                } else if (upId.startsWith('BOSS:')) {
                    const flNum = parseInt(rawItemId.slice(5).replace(/[^0-9]/g, ''), 10) || 0;
                    const pool = Array.isArray(br.BOSS_AWAKENED_SKILLS) ? br.BOSS_AWAKENED_SKILLS : [];
                    skObj = pool.find(b => b.floor === flNum) || null;
                } else if (upId.startsWith('JOB:')) {
                    const jName = rawItemId.slice(4).trim();
                    const map = (br.JOB_SKILLS && typeof br.JOB_SKILLS === 'object') ? br.JOB_SKILLS : {};
                    const foundKey = Object.keys(map).find(k => k.toLowerCase() === jName.toLowerCase());
                    if (foundKey) {
                        const js = map[foundKey];
                        skObj = {
                            name: js.name,
                            tier: `Job ${foundKey}`,
                            type: 'Aktif',
                            effectKind: 'dmg_phys',
                            mp: js.mp || 45,
                            cdSec: js.cd || 3,
                            desc: `Skill eksklusif Job ${foundKey}: ${js.name}`
                        };
                    }
                }
                if (skObj) {
                    if (!Array.isArray(c.skills)) c.skills = [];
                    const already = c.skills.some(s => s && (String(s.catalogId || '').toLowerCase() === rawItemId.toLowerCase() || s.name === skObj.name));
                    if (!already) {
                        c.skills.push({
                            id: Date.now() + gi + Math.floor(Math.random() * 100000),
                            catalogId: rawItemId,
                            name: skObj.name,
                            icon: entryIcon || '⚡',
                            tier: skObj.tier || 'Skill',
                            type: skObj.type || 'Aktif',
                            effectKind: skObj.effectKind || 'dmg_phys',
                            mp: skObj.type === 'Aktif' ? (Number(skObj.mp) || 20) : 0,
                            cdSec: Number(skObj.cdSec) || 0,
                            passiveStat: skObj.passiveStat || 'atk',
                            passiveVal: Number(skObj.passiveVal) || 5,
                            desc: skObj.desc || entry.itemDescription || `Skill Hadiah Admin: ${skObj.name}`
                        });
                        parts.push(`${entryIcon} Skill ${skObj.name}`);
                    } else {
                        if (!Array.isArray(c.customInventory)) c.customInventory = [];
                        const ex = c.customInventory.find(x => x && String(x.id).toLowerCase() === rawItemId.toLowerCase());
                        if (ex) ex.qty = Math.min(999999, (parseInt(ex.qty, 10) || 0) + itemQty);
                        else c.customInventory.push({ id: rawItemId, name: `${skObj.name} (Scroll Skill)`, qty: itemQty });
                        parts.push(`${entryIcon} ${skObj.name} ×${itemQty}`);
                    }
                }
            } else {
                const skillList = (typeof globalScope.ALTA_KV_CATALOG !== 'undefined' && typeof globalScope.ALTA_KV_CATALOG.getSkills === 'function')
                    ? globalScope.ALTA_KV_CATALOG.getSkills()
                    : (typeof globalScope.SKILL_CATALOG !== 'undefined' && Array.isArray(globalScope.SKILL_CATALOG) ? globalScope.SKILL_CATALOG : []);
                const skMatch = skillList.find(sk => String(sk.id || '').toLowerCase() === rawItemId.toLowerCase());
                const isSkillCat = String(entry.itemCategory || '').toUpperCase() === 'SKILL' || Boolean(skMatch);

                if (isSkillCat) {
                    if (!Array.isArray(c.skills)) c.skills = [];
                    const targetName = (skMatch && skMatch.name) || entryName;
                    const alreadyOwned = skMatch && typeof br.hasCatalogSkill === 'function'
                        ? br.hasCatalogSkill(c, skMatch)
                        : c.skills.some(s => s && (String(s.catalogId || '').toLowerCase() === rawItemId.toLowerCase() || s.name === targetName));
                    if (!alreadyOwned) {
                        if (skMatch && typeof br.addCatalogSkill === 'function') {
                            br.addCatalogSkill(c, skMatch);
                        } else {
                            c.skills.push({
                                id: Date.now() + gi + Math.floor(Math.random() * 100000),
                                catalogId: rawItemId,
                                name: String(targetName),
                                icon: entryIcon || '⚡',
                                tier: 'Admin Gift',
                                type: String(entry.effectType || '').toLowerCase() === 'passive' ? 'Pasif' : 'Aktif',
                                effectKind: String(entry.effectType || 'dmg_phys'),
                                mp: 12,
                                desc: entry.itemDescription || 'Skill Hadiah Admin ALTA'
                            });
                        }
                        parts.push(`${entryIcon || '⚡'} Skill ${targetName}`);
                    } else {
                        if (!Array.isArray(c.customInventory)) c.customInventory = [];
                        const ex = c.customInventory.find(x => x && String(x.id).toLowerCase() === rawItemId.toLowerCase());
                        if (ex) ex.qty = Math.min(999999, (parseInt(ex.qty, 10) || 0) + itemQty);
                        else c.customInventory.push({ id: rawItemId, name: `${targetName} (Scroll Skill)`, qty: itemQty });
                        parts.push(`${entryIcon || '⚡'} ${targetName} ×${itemQty}`);
                    }
                } else {
                    const grantRes = grantItemToPlayer({
                        itemId: rawItemId,
                        id: rawItemId,
                        name: entryName,
                        icon: entryIcon,
                        category: entry.itemCategory || 'ITEM',
                        rarity: entry.itemRarity || 'RARE',
                        effectType: entry.effectType || 'NONE',
                        effectValue: Number(entry.effectValue) || 0,
                        activeDurationSec: Number(entry.activeDurationSec) || 0,
                        cooldownSec: Number(entry.cooldownSec) || 0,
                        description: entry.itemDescription || ''
                    }, itemQty);
                    parts.push(`${entryIcon} ${(grantRes && grantRes.label) ? grantRes.label : (entryName + ' ×' + itemQty)}`);
                }
            }
        }

        if (deltaRp > 0 || deltaGold > 0) {
            try {
                if (typeof globalScope.logShowroomTx === 'function') {
                    globalScope.logShowroomTx('hadiah', `Hadiah Admin: ${parts.join(', ')}`, deltaRp, deltaGold);
                }
            } catch (e) {}
        }
        return { ok: parts.length > 0, parts };
    }

    function applyInstantAssistAction(doc) {
        const ws = getWorldState();
        if (!ws || !ws.player || !doc) return { ok: false, summary: '' };
        const c = ws.player;
        const action = String(doc.action || '').toUpperCase();
        const st = typeof globalScope.computeStats === 'function' ? globalScope.computeStats(c) : { maxHp: 100, maxMp: 50 };

        if (action === 'FULL_HEAL') {
            c.hp = st.maxHp;
            c.mp = st.maxMp;
            c.debuffs = [];
            c.exhausted = false;
            if (typeof globalScope.wasDungeonSealed !== 'undefined') globalScope.wasDungeonSealed = false;
            return {
                ok: true,
                icon: doc.icon || '💖',
                title: 'Full Heal dari Admin ALTA!',
                message: 'Admin ALTA memulihkan seluruh kondisimu secara instan di tengah petualangan!',
                highlights: [
                    `❤️ HP penuh 100% (${formatNumber(st.maxHp)}/${formatNumber(st.maxHp)})`,
                    `💧 MP penuh 100% (${formatNumber(st.maxMp)}/${formatNumber(st.maxMp)})`,
                    '✨ Semua debuff & kelelahan dihapus'
                ]
            };
        }
        if (action === 'FULL_ENERGY') {
            c.hp = st.maxHp;
            c.mp = st.maxMp;
            c.debuffs = [];
            c.exhausted = false;
            c.o2Turns = Math.max(parseInt(c.o2Turns, 10) || 0, 5);
            if (ws.bantuan && typeof ws.bantuan === 'object') ws.bantuan.cooldowns = {};
            if (ws.batuan && typeof ws.batuan === 'object') ws.batuan.cooldowns = {};
            if (ws.activeBattle && typeof ws.activeBattle === 'object') ws.activeBattle.skillCds = {};
            if (typeof globalScope.wasDungeonSealed !== 'undefined') globalScope.wasDungeonSealed = false;
            return {
                ok: true,
                icon: doc.icon || '⚡',
                title: 'Energi Menara Dipulihkan Penuh!',
                message: 'Seluruh energi bertarung, cadangan oksigen, dan cooldown bantuan/skill telah di-reset oleh Admin.',
                highlights: [
                    '❤️ HP & 💧 MP 100% Penuh',
                    '🫧 Cadangan O2 aktif & Kelelahan dihapus',
                    '❄️ Semua Cooldown Skill & Bantuan di-reset'
                ]
            };
        }
        if (action === 'INSTANT_REVIVE') {
            c.hp = st.maxHp;
            c.mp = st.maxMp;
            c.debuffs = [];
            c.exhausted = false;
            if (typeof globalScope.wasDungeonSealed !== 'undefined') globalScope.wasDungeonSealed = false;
            return {
                ok: true,
                icon: doc.icon || '👼',
                title: 'Karakter Dibangkitkan (Instant Revive)!',
                message: 'Admin ALTA mengangkat kembali karaktermu dengan vitalitas sempurna dan membuka segel Menara.',
                highlights: [
                    '👼 Kebangkitan Penuh — Segel Menara terbuka',
                    `❤️ HP ${formatNumber(st.maxHp)} & 💧 MP ${formatNumber(st.maxMp)} Penuh`,
                    '🛡️ Status Kelelahan & Debuff dibersihkan'
                ]
            };
        }
        return { ok: false, summary: '' };
    }

    function normalizeTimedAdminBuffEntry(doc, keyFallback) {
        if (!doc || typeof doc !== 'object') return null;
        if (doc.kind === 'INSTANT') return null;
        if (doc.active === false) return null;
        const expiresAt = Number(doc.expiresAt) || 0;
        if (expiresAt <= Date.now()) return null;
        const buffId = String(doc.buffId || keyFallback || '').trim();
        const buffType = String(doc.buffType || '').trim().toUpperCase();
        if (!buffId || !buffType) return null;
        return {
            buffId,
            buffType,
            buffLabel: String(doc.buffLabel || doc.title || buffType),
            icon: String(doc.icon || '⚡'),
            title: String(doc.title || doc.buffLabel || buffType),
            value: Math.max(0, Number(doc.value) || 0),
            durationSec: Math.max(0, Number(doc.durationSec) || 0),
            targetId: String(doc.targetId || 'ALL').toUpperCase(),
            createdAt: Number(doc.createdAt) || Date.now(),
            expiresAt
        };
    }

    async function syncAdminGiftsAndBuffs(opts = {}) {
        const force = Boolean(opts && opts.force);
        if (state.adminSyncing) return { gifts: 0, buffsUpdated: false };
        const snap = getPlayerSnapshot();
        if (!snap.ready || snap.locked) return { gifts: 0, buffsUpdated: false };
        const nowMs = Date.now();
        if (!force && (nowMs - state.lastAdminSyncAt) < ADMIN_SYNC_MIN_GAP_MS) {
            return { gifts: 0, buffsUpdated: false, skipped: true };
        }

        state.adminSyncing = true;
        state.lastAdminSyncAt = nowMs;
        let giftsClaimedNow = 0;
        let instantDoneNow = 0;
        let timedChanged = false;

        try {
            const [ownGiftKeys, allGiftKeys, ownBuffKeys, allBuffKeys] = await Promise.all([
                kvList(`gift:${snap.accountId}:`).catch(() => []),
                kvList('gift:ALL:').catch(() => []),
                kvList(`buff:${snap.accountId}:`).catch(() => []),
                kvList('buff:ALL:').catch(() => [])
            ]);

            const allGiftListKeys = Array.from(new Set([...ownGiftKeys, ...allGiftKeys]));
            const allBuffListKeys = Array.from(new Set([...ownBuffKeys, ...allBuffKeys]));

            const [giftRecords, buffRecords] = await Promise.all([
                allGiftListKeys.length ? kvGetMany(allGiftListKeys, 4) : Promise.resolve([]),
                allBuffListKeys.length ? kvGetMany(allBuffListKeys, 4) : Promise.resolve([])
            ]);

            const claimedGiftsSet = readScopedLedgerSet(ADMIN_GIFT_CLAIMED_STORAGE_PREFIX, 'claimedGiftIds', snap.accountId);
            for (let i = 0; i < giftRecords.length; i++) {
                const rec = giftRecords[i];
                const val = rec && rec.value;
                if (!val || typeof val !== 'object') continue;
                const isAll = String(val.targetId || '').toUpperCase() === 'ALL' || rec.key.startsWith('gift:ALL:');
                const giftId = String(val.giftId || rec.key.split(':').slice(2).join(':')).trim();
                if (!giftId) continue;
                if (claimedGiftsSet.has(giftId)) continue;
                if (!isAll && val.claimed === true) {
                    markScopedLedgerId(ADMIN_GIFT_CLAIMED_STORAGE_PREFIX, 'claimedGiftIds', snap.accountId, giftId);
                    claimedGiftsSet.add(giftId);
                    continue;
                }

                const applied = applyAdminGiftToPlayer(val);
                if (!applied.ok) continue;

                markScopedLedgerId(ADMIN_GIFT_CLAIMED_STORAGE_PREFIX, 'claimedGiftIds', snap.accountId, giftId);
                claimedGiftsSet.add(giftId);
                giftsClaimedNow += 1;

                try {
                    if (isAll) {
                        await kvSet(`giftclaim:${giftId}:${snap.accountId}`, {
                            giftId,
                            accountId: snap.accountId,
                            playerName: snap.name || 'Petualang',
                            claimedAt: Date.now()
                        });
                    } else {
                        await kvSet(rec.key, {
                            ...val,
                            claimed: true,
                            claimedAt: Date.now(),
                            claimedBy: snap.accountId,
                            updatedAt: Date.now()
                        });
                    }
                } catch (e) {}

                safeLog(`[HADIAH ADMIN] ${val.title || 'Hadiah Admin'}: ${applied.parts.join(', ')}`);
                if (typeof globalScope.showAdminBigNotify === 'function') {
                    globalScope.showAdminBigNotify({
                        badge: '🎁 HADIAH DARI ADMIN ALTA',
                        icon: '🎁',
                        title: val.title || 'Hadiah Spesial dari Admin!',
                        message: val.message || 'Hadiah telah langsung masuk ke akunmu.',
                        highlights: applied.parts,
                        tone: 'gold'
                    });
                }
            }

            const claimedBuffActs = readScopedLedgerSet(ADMIN_BUFF_ACT_STORAGE_PREFIX, 'claimedBuffActionIds', snap.accountId);
            const notifiedBuffs = readScopedLedgerSet(ADMIN_BUFF_NOTIF_STORAGE_PREFIX, 'notifiedAdminBuffIds', snap.accountId);
            const activeTimedMap = new Map();

            for (let i = 0; i < buffRecords.length; i++) {
                const rec = buffRecords[i];
                const val = rec && rec.value;
                if (!val || typeof val !== 'object') continue;
                const isAll = String(val.targetId || '').toUpperCase() === 'ALL' || rec.key.startsWith('buff:ALL:');
                const buffId = String(val.buffId || rec.key.split(':').slice(2).join(':')).trim();
                if (!buffId) continue;

                if (val.kind === 'INSTANT') {
                    if (claimedBuffActs.has(buffId)) continue;
                    if (!isAll && val.executed === true) {
                        markScopedLedgerId(ADMIN_BUFF_ACT_STORAGE_PREFIX, 'claimedBuffActionIds', snap.accountId, buffId);
                        claimedBuffActs.add(buffId);
                        continue;
                    }
                    const res = applyInstantAssistAction(val);
                    if (!res.ok) continue;
                    markScopedLedgerId(ADMIN_BUFF_ACT_STORAGE_PREFIX, 'claimedBuffActionIds', snap.accountId, buffId);
                    claimedBuffActs.add(buffId);
                    instantDoneNow += 1;

                    if (!isAll) {
                        try {
                            await kvSet(rec.key, {
                                ...val,
                                executed: true,
                                executedAt: Date.now(),
                                executedBy: snap.accountId,
                                updatedAt: Date.now()
                            });
                        } catch (e) {}
                    }

                    safeLog(`[BANTUAN ADMIN] ${res.title}`);
                    if (typeof globalScope.showAdminBigNotify === 'function') {
                        globalScope.showAdminBigNotify({
                            badge: '⚡ BANTUAN INSTAN ADMIN ALTA',
                            icon: res.icon,
                            title: res.title,
                            message: res.message,
                            highlights: res.highlights,
                            tone: 'emerald'
                        });
                    }
                } else {
                    const normalized = normalizeTimedAdminBuffEntry(val, buffId);
                    if (normalized) {
                        activeTimedMap.set(normalized.buffId, normalized);
                    }
                }
            }

            const nextTimedList = Array.from(activeTimedMap.values())
                .sort((a, b) => a.createdAt - b.createdAt);

            const ws = getWorldState();
            if (ws) {
                const prevList = Array.isArray(ws.adminBuffs) ? ws.adminBuffs : [];
                const nowMergeMs = Date.now();
                prevList.forEach(gb => {
                    if (gb && String(gb.buffId || '').startsWith('GFTBUF_') && gb.active !== false && Number(gb.expiresAt) > nowMergeMs) {
                        if (!activeTimedMap.has(gb.buffId)) {
                            activeTimedMap.set(gb.buffId, gb);
                        }
                    }
                });
                const mergedTimedList = Array.from(activeTimedMap.values())
                    .sort((a, b) => a.createdAt - b.createdAt);
                const prevSig = prevList
                    .filter(x => x && Number(x.expiresAt) > nowMergeMs)
                    .map(x => `${x.buffId}:${x.buffType}:${x.value}:${x.expiresAt}`)
                    .sort()
                    .join('|');
                const nextSig = mergedTimedList
                    .map(x => `${x.buffId}:${x.buffType}:${x.value}:${x.expiresAt}`)
                    .sort()
                    .join('|');

                if (prevSig !== nextSig || prevList.length !== mergedTimedList.length) {
                    ws.adminBuffs = mergedTimedList;
                    timedChanged = true;
                }

                nextTimedList.forEach(nb => {
                    if (!notifiedBuffs.has(nb.buffId)) {
                        markScopedLedgerId(ADMIN_BUFF_NOTIF_STORAGE_PREFIX, 'notifiedAdminBuffIds', snap.accountId, nb.buffId);
                        notifiedBuffs.add(nb.buffId);
                        const remSec = Math.max(1, Math.ceil((nb.expiresAt - Date.now()) / 1000));
                        const remText = typeof globalScope.formatAdminBuffRemaining === 'function'
                            ? globalScope.formatAdminBuffRemaining(remSec)
                            : `${remSec} dtk`;
                        const effText = nb.buffType === 'INVULNERABLE'
                            ? 'Kebal 100% Damage & Debuff'
                            : `+${nb.value}% ${nb.buffLabel}`;
                        safeLog(`[BUFF ADMIN] ${nb.title} (${effText}, Durasi ${remText})`);
                        if (typeof globalScope.showAdminBigNotify === 'function') {
                            globalScope.showAdminBigNotify({
                                badge: '⚡ BUFF LIVE DARI ADMIN ALTA',
                                icon: nb.icon || '⚡',
                                title: nb.title || nb.buffLabel,
                                message: 'Buff spesial dari Admin telah aktif secara real-time di karaktermu!',
                                highlights: [
                                    `✨ Efek: ${effText}`,
                                    `⏱️ Sisa Durasi: ${remText}`
                                ],
                                tone: 'cyan'
                            });
                        }
                    }
                });
            }

            if (giftsClaimedNow > 0 || instantDoneNow > 0 || timedChanged) {
                if (typeof globalScope.userTouchedState !== 'undefined') globalScope.userTouchedState = true;
                try {
                    await sealAndSaveStrict(
                        giftsClaimedNow > 0 ? 'all' : 'state',
                        giftsClaimedNow > 0 ? 'Klaim Hadiah Admin' : 'Sinkronisasi Buff Admin'
                    );
                } catch (e) {
                    if (typeof globalScope.saveState === 'function') globalScope.saveState();
                }
                if (giftsClaimedNow > 0 && typeof globalScope.ALTA_CLOUD_KEY !== 'undefined' && typeof globalScope.ALTA_CLOUD_KEY.markUrgent === 'function') {
                    globalScope.ALTA_CLOUD_KEY.markUrgent('admin_gift');
                }
                refreshGameViews();
            }

            return { gifts: giftsClaimedNow, instant: instantDoneNow, buffsUpdated: timedChanged };
        } catch (e) {
            return { gifts: giftsClaimedNow, buffsUpdated: timedChanged, error: e && e.message };
        } finally {
            state.adminSyncing = false;
        }
    }

    // A. TOKO TERBATAS
    async function loadLimitedShop() {
        const keys = await kvList('shop:item:');
        if (keys.length === 0) {
            state.shopItems = [];
            return;
        }
        const entries = await kvGetMany(keys, 5);
        state.shopItems = entries
            .filter(e => e && e.value && typeof e.value === 'object')
            .map(e => ({ key: e.key, ...e.value }))
            .filter(item => item.active !== false)
            .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
    }

    function isNetworkOnline() {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
        if (globalScope.ALTA_NETWORK && typeof globalScope.ALTA_NETWORK.isOnline === 'function') {
            return globalScope.ALTA_NETWORK.isOnline();
        }
        return true;
    }

    async function buyLimitedShopItem(itemKey) {
        if (!isNetworkOnline()) {
            safeSfx('error');
            return safeToast('🔴 Mode Offline: Pembelian Pasar Resmi membutuhkan koneksi internet.', true);
        }
        if (state.busyAction) return;
        const snap = getPlayerSnapshot();
        if (!snap.ready) return safeToast('Save karakter belum siap.', true);
        if (snap.locked) return safeToast('Akun sedang terkunci.', true);

        state.busyAction = true;
        renderPortalBody();
        try {
            const cleanKey = String(itemKey || '').trim();
            const rawId = cleanKey.replace(/^shop:item:/, '').trim();
            let latest = (Array.isArray(state.shopItems) ? state.shopItems : []).find(
                it => it && (String(it.key || '') === cleanKey || String(it.id || '') === rawId)
            ) || null;
            if (!latest && cleanKey) {
                latest = await kvGet(cleanKey).catch(() => null);
            }
            if (!latest || typeof latest !== 'object' || latest.active === false) {
                safeToast('Item tidak tersedia atau sudah dihapus.', true);
                await loadLimitedShop();
                return;
            }
            const itemId = String(latest.id || rawId || '').trim();
            const curStock = Math.max(0, parseInt(latest.stock, 10) || 0);
            const price = Math.max(0, Math.floor(Number(latest.price) || 0));
            if (!itemId) {
                safeToast('ID item toko tidak valid.', true);
                return;
            }
            if (curStock <= 0) {
                safeToast('Stok global item ini sudah habis!', true);
                await loadLimitedShop();
                return;
            }
            if (!Number.isSafeInteger(price) || price <= 0) {
                safeToast('Harga item tidak valid.', true);
                return;
            }
            if (snap.gold < price) {
                safeSfx('error');
                safeToast(`Gold kurang! Butuh ${formatNumber(price)} Gold.`, true);
                return;
            }

            const txId = generateShortId('SHOPTX');
            let buyRes = null;
            if (globalScope.ALTA_ECOSYSTEM && typeof globalScope.ALTA_ECOSYSTEM.buyFromOfficialShop === 'function') {
                buyRes = await globalScope.ALTA_ECOSYSTEM.buyFromOfficialShop({
                    itemId,
                    quantity: 1,
                    fallbackPrice: price,
                    txId
                });
            } else {
                const ws = getWorldState();
                if (globalScope.ALTA_CLOUD_KEY && typeof globalScope.ALTA_CLOUD_KEY.uploadSaveToKv === 'function') {
                    await globalScope.ALTA_CLOUD_KEY.uploadSaveToKv({ immediate: true, forceKv: true, economyMutation: true }).catch(() => {});
                }
                const res = await fetch(`${WORKER_BASE_URL}/api/economy/shop-buy`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        accountId: snap.accountId,
                        itemId,
                        qty: 1,
                        quantity: 1,
                        price,
                        clientPrice: price,
                        txId
                    })
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok || !data.ok) {
                    buyRes = { ok: false, error: (data && data.error) || `Gagal membeli (${res.status}).` };
                } else {
                    if (ws && ws.player) {
                        ws.player.gold = Math.max(0, Math.floor(Number(data.gold) || 0));
                        if (Number.isFinite(Number(data.stateRevision))) {
                            ws.stateRevision = Math.max(parseInt(ws.stateRevision, 10) || 0, Math.floor(Number(data.stateRevision)));
                        } else {
                            ws.stateRevision = (parseInt(ws.stateRevision, 10) || 0) + 1;
                        }
                        if (ws.player.stats && Number.isFinite(Number(data.goldSpent))) {
                            ws.player.stats.goldSpent = Math.max(0, Math.floor(Number(data.goldSpent)));
                        }
                    }
                    buyRes = { ok: true, txId, goldSpentUpdated: Boolean(data.goldSpent !== undefined), data };
                }
            }

            if (!buyRes || !buyRes.ok) {
                safeSfx('error');
                safeToast((buyRes && buyRes.error) || 'Pembelian item gagal diverifikasi server.', true);
                await loadLimitedShop();
                return;
            }

            const ws = getWorldState();
            const granted = grantItemToPlayer(latest, 1);
            if (ws && ws.player) {
                if (!ws.player.stats || typeof ws.player.stats !== 'object') {
                    ws.player.stats = { uniqueKills: 0, goldSpent: 0 };
                }
                if (!buyRes.goldSpentUpdated) {
                    ws.player.stats.goldSpent = Math.max(0, (Number(ws.player.stats.goldSpent) || 0) + price);
                }
            }

            await sealAndSaveStrict('all', `Item Toko Resmi: ${latest.name || itemId}`);
            if (globalScope.ALTA_CLOUD_KEY && typeof globalScope.ALTA_CLOUD_KEY.uploadSaveToKv === 'function') {
                await globalScope.ALTA_CLOUD_KEY.uploadSaveToKv({ immediate: true, economyMutation: true }).catch(() => {});
            }

            const remStock = (buyRes.data && Number.isFinite(Number(buyRes.data.remainingStock)))
                ? Math.max(0, Math.floor(Number(buyRes.data.remainingStock)))
                : Math.max(0, curStock - 1);
            safeSfx('unlock');
            safeLog(`[TOKO RESMI] Membeli ${latest.name || itemId} (-${formatNumber(price)} Gold). Sisa stok global: ${remStock}.`);
            safeToast(`✓ ${(granted && granted.label) || latest.name || itemId} dibeli! (-${formatNumber(price)} Gold)`);
            await loadLimitedShop();
        } catch (err) {
            safeToast((err && err.message) || 'Terjadi kesalahan saat membeli item.', true);
        } finally {
            state.busyAction = false;
            renderPortal();
        }
    }

    // B. TEMAN, PRESENCE ONLINE REAL-TIME, ADMIN PROFILE & CHAT 1:1
    function getAvatarInitials(name, fallbackId) {
        const clean = String(name || fallbackId || 'AL').trim();
        const words = clean.split(/\s+/).filter(Boolean);
        if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
        return clean.slice(0, 2).toUpperCase();
    }

    function formatClockTime(ts) {
        const t = Number(ts) || 0;
        if (!t) return '';
        try {
            return new Date(t).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
        } catch (e) {
            return '';
        }
    }

    function getFriendThreadPair(a, b) {
        return [normalizeAccountId(a), normalizeAccountId(b)].sort();
    }

    function getFriendChatKvKey(a, b) {
        const pair = getFriendThreadPair(a, b);
        return `chat:friend:${pair[0]}:${pair[1]}`;
    }

    function getPresenceBadgeMeta(accountId) {
        const aid = normalizeAccountId(accountId);
        const p = aid && state.presenceMap ? state.presenceMap[aid] : null;
        const lastSeen = Number(p && p.lastSeen) || 0;
        if (!p || !lastSeen) {
            return { online: false, status: 'OFFLINE', dotColor: '#64748b', label: 'Offline', color: '#94a3b8' };
        }
        if (p.online === false) {
            return { online: false, status: 'OFFLINE', dotColor: '#64748b', label: `Offline · ${formatTimeAgo(lastSeen)}`, color: '#94a3b8' };
        }
        const age = Math.max(0, Date.now() - lastSeen);
        if (age <= PRESENCE_ONLINE_MS) {
            if (p.inRoom) {
                return { online: true, status: 'IN_ROOM', dotColor: '#fbbf24', label: p.roomId ? `Online · Room ${p.roomId}` : 'Online · Dalam Room', color: '#fcd34d' };
            }
            return { online: true, status: 'ONLINE', dotColor: '#22c55e', label: 'Online', color: '#34d399' };
        }
        return { online: false, status: 'OFFLINE', dotColor: '#64748b', label: `Offline · ${formatTimeAgo(lastSeen)}`, color: '#94a3b8' };
    }

    function getAdminPresenceMeta() {
        const prof = state.adminProfile || {};
        const mode = ['auto', 'online', 'offline'].includes(prof.mode) ? prof.mode : 'auto';
        const lastSeen = Number(prof.lastSeen) || 0;
        let online = false;
        if (mode === 'online') online = true;
        else if (mode === 'offline') online = false;
        else online = Boolean(prof.online) || (lastSeen > 0 && (Date.now() - lastSeen) <= PRESENCE_ONLINE_MS);
        return {
            adminName: String(prof.adminName || 'Admin ALTA').trim() || 'Admin ALTA',
            adminTitle: String(prof.adminTitle || 'Game Master').trim() || 'Game Master',
            online,
            dotColor: online ? '#22c55e' : '#64748b',
            color: online ? '#34d399' : '#94a3b8',
            label: online ? 'Admin Online' : (lastSeen ? `Offline · ${formatTimeAgo(lastSeen)}` : 'Offline')
        };
    }

    function getFriendLiveMeta(friendObj) {
        const fid = normalizeAccountId(friendObj && friendObj.id);
        const pres = fid && state.presenceMap ? state.presenceMap[fid] : null;
        const name = String((pres && pres.playerName) || (friendObj && friendObj.name) || fid).trim().slice(0, 32) || fid;
        const level = Math.max(1, parseInt((pres && pres.level) || (friendObj && friendObj.level), 10) || 1);
        const job = String((pres && pres.job) || (friendObj && friendObj.job) || 'Adventurer').trim().slice(0, 32) || 'Adventurer';
        const unlockedFloor = Math.max(1, parseInt((pres && pres.unlockedFloor) || (friendObj && friendObj.unlockedFloor), 10) || 1);
        const presMeta = getPresenceBadgeMeta(fid);
        return { id: fid, name, level, job, unlockedFloor, presMeta };
    }

    async function loadAdminProfile() {
        try {
            const res = await kvFetch('/admin/presence', { method: 'GET' });
            if (res && res.profile && typeof res.profile === 'object') {
                state.adminProfile = res.profile;
                return state.adminProfile;
            }
        } catch (err) {
            if (err && err.status !== 404) return state.adminProfile;
        }
        try {
            const doc = await kvGet('config:admin_profile');
            if (doc && typeof doc === 'object') {
                const mode = ['auto', 'online', 'offline'].includes(doc.mode) ? doc.mode : 'auto';
                const lastSeen = Number(doc.lastSeen) || 0;
                const online = mode === 'online' ? true : (mode === 'offline' ? false : (lastSeen > 0 && (Date.now() - lastSeen) <= PRESENCE_ONLINE_MS));
                state.adminProfile = {
                    adminName: String(doc.adminName || 'Admin ALTA').trim() || 'Admin ALTA',
                    adminTitle: String(doc.adminTitle || 'Game Master').trim() || 'Game Master',
                    mode,
                    lastSeen,
                    online
                };
            }
        } catch (e) {}
        return state.adminProfile;
    }

    function isPresenceFetchContextAllowed(opts) {
        if (typeof document !== 'undefined' && document.hidden) return false;
        if (opts && (opts.onDemand || opts.force)) {
            return Boolean(state.modalOpen || isInlineHostActive() || state.activeScreen === 'goldreq' || state.activeScreen === 'room');
        }
        return Boolean(state.modalOpen || isInlineHostActive());
    }

    async function fetchPresenceMap(accountIds, opts) {
        const unique = Array.from(new Set((Array.isArray(accountIds) ? accountIds : []).map(normalizeAccountId).filter(isValidTargetAccountId)))
            .sort()
            .slice(0, 60);
        if (unique.length === 0) return state.presenceMap;
        if (!isPresenceFetchContextAllowed(opts)) return state.presenceMap;

        const now = Date.now();
        const allFresh = unique.every(id => (now - (Number(state.presenceFetchedAtById[id]) || 0)) < PRESENCE_FETCH_COOLDOWN_MS);
        if (allFresh) {
            return state.presenceMap;
        }

        try {
            const res = await kvFetch(`/presence?ids=${encodeURIComponent(unique.join(','))}`, {
                method: 'GET',
                allowCache: true
            });
            if (res && res.presence && typeof res.presence === 'object') {
                const stampedAt = Date.now();
                for (let i = 0; i < unique.length; i++) {
                    const id = unique[i];
                    state.presenceFetchedAtById[id] = stampedAt;
                    if (res.presence[id]) state.presenceMap[id] = res.presence[id];
                }
                state.lastFriendsPresenceFetchAt = stampedAt;
                return state.presenceMap;
            }
        } catch (err) {
            if (err && err.status !== 404) return state.presenceMap;
        }

        const presKeys = unique.map(id => `presence:${id}`);
        const playerKeys = unique.map(id => `player:${id}`);
        const [presEntries, playerEntries] = await Promise.all([
            kvGetMany(presKeys, 5),
            kvGetMany(playerKeys, 5).catch(() => [])
        ]);
        const fallbackAt = Date.now();
        for (let i = 0; i < unique.length; i++) {
            const id = unique[i];
            state.presenceFetchedAtById[id] = fallbackAt;
            const presVal = presEntries[i] && presEntries[i].value && typeof presEntries[i].value === 'object' ? presEntries[i].value : null;
            const pVal = playerEntries[i] && playerEntries[i].value && typeof playerEntries[i].value === 'object' ? playerEntries[i].value : null;
            const sd = (pVal && pVal.saveData && pVal.saveData.player) ? pVal.saveData.player : {};
            if (presVal || pVal) {
                state.presenceMap[id] = {
                    ...(presVal || {}),
                    accountId: id,
                    playerName: (presVal && presVal.playerName) || (pVal && pVal.playerName) || sd.name || id,
                    level: Math.max(1, parseInt((presVal && presVal.level) || (pVal && pVal.level) || sd.level, 10) || 1),
                    job: (presVal && presVal.job) || (pVal && pVal.job) || sd.job || 'Adventurer',
                    unlockedFloor: Math.max(1, parseInt((presVal && presVal.unlockedFloor) || (pVal && pVal.unlockedFloor) || sd.unlockedFloor, 10) || 1),
                    lastSeen: Number(presVal && presVal.lastSeen) || Number(pVal && pVal.updatedAt) || 0,
                    online: presVal ? (presVal.online !== false) : false
                };
            }
        }
        state.lastFriendsPresenceFetchAt = fallbackAt;
        return state.presenceMap;
    }

    function buildPresencePayload(isOfflineBeacon) {
        const snap = getPlayerSnapshot();
        const now = Date.now();
        const ws = getWorldState();
        const p = ws && ws.player ? ws.player : {};
        return {
            accountId: snap.accountId,
            playerName: snap.name,
            level: snap.level,
            job: snap.job,
            unlockedFloor: Math.max(1, Number(p.unlockedFloor) || 1),
            inRoom: isOfflineBeacon ? false : Boolean(state.activeRoomId),
            roomId: isOfflineBeacon ? '' : (state.activeRoomId || ''),
            online: !isOfflineBeacon,
            lastSeen: isOfflineBeacon ? (now - PRESENCE_ONLINE_MS - 1000) : now
        };
    }

    function getHeartbeatIntervalMs() {
        const pol = getSocialPolicy();
        const cfgMs = (Number(pol.heartbeat_interval_seconds) || 90) * 1000;
        return Math.max(90000, Math.min(120000, cfgMs));
    }

    function stopPresenceHeartbeat() {
        if (state.heartbeatTimer) {
            clearTimeout(state.heartbeatTimer);
            state.heartbeatTimer = null;
        }
    }

    function resetPresenceHeartbeatTimer(alsoTouchTimestamp) {
        if (alsoTouchTimestamp) {
            const now = Date.now();
            state.lastHeartbeatAt = now;
            globalScope.__ALTA_LAST_PRESENCE_WRITE_AT = now;
        }
        stopPresenceHeartbeat();
        if (typeof document !== 'undefined' && document.hidden) return;
        const ms = getHeartbeatIntervalMs();
        state.heartbeatTimer = setTimeout(() => {
            state.heartbeatTimer = null;
            if (typeof document !== 'undefined' && document.hidden) return;
            publishPresenceHeartbeat(false).finally(() => {
                if (typeof document === 'undefined' || !document.hidden) {
                    resetPresenceHeartbeatTimer(false);
                }
            });
        }, ms);
    }

    function markPresencePiggybackWritten(presenceObj) {
        const snap = getPlayerSnapshot();
        const now = Date.now();
        state.lastHeartbeatAt = now;
        globalScope.__ALTA_LAST_PRESENCE_WRITE_AT = now;
        if (snap.ready && presenceObj && typeof presenceObj === 'object') {
            state.presenceMap[snap.accountId] = { ...presenceObj, lastSeen: now, online: true };
        }
        resetPresenceHeartbeatTimer(false);
    }

    function startPresenceHeartbeat() {
        resetPresenceHeartbeatTimer(false);
    }

    async function publishPresenceHeartbeat(force, explicitOnline) {
        const snap = getPlayerSnapshot();
        const pol = getSocialPolicy();
        if (!snap.ready || snap.locked || !pol.enabled) return false;
        if (typeof document !== 'undefined' && document.hidden && explicitOnline !== false) return false;
        const now = Date.now();
        const isOfflineBeacon = explicitOnline === false;
        const minMs = Math.max(60000, getHeartbeatIntervalMs() - 5000);
        if (!force && !isOfflineBeacon && (now - state.lastHeartbeatAt) < minMs) return false;
        state.lastHeartbeatAt = now;
        globalScope.__ALTA_LAST_PRESENCE_WRITE_AT = now;
        const payload = buildPresencePayload(isOfflineBeacon);
        try {
            const res = await kvFetch('/presence/heartbeat', {
                method: 'POST',
                body: payload,
                keepalive: isOfflineBeacon
            });
            if (res && res.presence) {
                state.presenceMap[snap.accountId] = res.presence;
            } else {
                state.presenceMap[snap.accountId] = payload;
            }
            if (res && res.pvaRecruitment && globalScope.ALTA_PT_CLIENT && typeof globalScope.ALTA_PT_CLIENT.handleRecruitmentSignal === 'function') {
                globalScope.ALTA_PT_CLIENT.handleRecruitmentSignal(res.pvaRecruitment);
            }
            resetPresenceHeartbeatTimer(false);
            return true;
        } catch (err) {
            if (err && err.status === 404) {
                try {
                    await kvFetch('/set', {
                        method: 'POST',
                        body: { key: `presence:${snap.accountId}`, value: payload, skipPresencePiggyback: true },
                        keepalive: isOfflineBeacon
                    });
                    state.presenceMap[snap.accountId] = payload;
                    resetPresenceHeartbeatTimer(false);
                    return true;
                } catch (e2) {}
            }
            return false;
        }
    }

    async function lookupFriendPreview(targetIdRaw) {
        const targetId = normalizeAccountId(targetIdRaw);
        if (!isValidTargetAccountId(targetId)) {
            safeSfx('error');
            return safeToast('Format ID Teman harus seperti ALTA-XXXXXX.', true);
        }
        state.busyAction = true;
        renderPortalBody();
        try {
            const [pDoc, presDoc] = await Promise.all([
                kvGet(`player:${targetId}`).catch(() => null),
                kvGet(`presence:${targetId}`).catch(() => null)
            ]);
            if (presDoc && typeof presDoc === 'object') {
                state.presenceMap[targetId] = presDoc;
            }
            if (pDoc && typeof pDoc === 'object') {
                const sd = pDoc.saveData && pDoc.saveData.player ? pDoc.saveData.player : {};
                state.friendLookupPreview = {
                    found: true,
                    id: targetId,
                    name: String((presDoc && presDoc.playerName) || pDoc.playerName || sd.name || targetId).trim().slice(0, 32),
                    level: Number((presDoc && presDoc.level) || pDoc.level || sd.level) || 1,
                    job: String((presDoc && presDoc.job) || sd.job || pDoc.job || 'Adventurer'),
                    unlockedFloor: Number((presDoc && presDoc.unlockedFloor) || sd.unlockedFloor || pDoc.unlockedFloor) || 1
                };
            } else if (presDoc && typeof presDoc === 'object') {
                state.friendLookupPreview = {
                    found: true,
                    id: targetId,
                    name: String(presDoc.playerName || targetId).trim().slice(0, 32),
                    level: Number(presDoc.level) || 1,
                    job: String(presDoc.job || 'Adventurer'),
                    unlockedFloor: Number(presDoc.unlockedFloor) || 1
                };
            } else {
                state.friendLookupPreview = { found: false, id: targetId };
            }
        } catch (e) {
            state.friendLookupPreview = { found: false, id: targetId };
        } finally {
            state.busyAction = false;
            renderPortalBody();
        }
    }

    async function loadUnreadSocialSummary() {
        const snap = getPlayerSnapshot();
        if (!snap.ready) {
            state.friendUnreadMap = {};
            state.adminUnreadCount = 0;
            updateBadgeIndicators();
            return;
        }
        try {
            const [frRes, admRes] = await Promise.all([
                kvFetch(`/chat/friend/unread?accountId=${encodeURIComponent(snap.accountId)}`, { method: 'GET' }).catch(async (err) => {
                    if (!err || err.status !== 404) return null;
                    const keys = await kvList('chat:friend:').catch(() => []);
                    const mine = keys.filter(k => k.includes(`:${snap.accountId}`));
                    const entries = await kvGetMany(mine, 5);
                    const byFriend = {};
                    entries.forEach(e => {
                        const doc = e && e.value;
                        if (!doc || typeof doc !== 'object') return;
                        const c = Math.max(0, parseInt(doc.unreadBy && doc.unreadBy[snap.accountId], 10) || 0);
                        if (c > 0 && Array.isArray(doc.participants)) {
                            const other = doc.participants.find(p => normalizeAccountId(p) !== snap.accountId);
                            if (other) byFriend[other] = c;
                        }
                    });
                    return { ok: true, byFriend };
                }),
                kvFetch(`/chat/admin/history?accountId=${encodeURIComponent(snap.accountId)}&viewer=player&markRead=0`, { method: 'GET' }).catch(async (err) => {
                    if (!err || err.status !== 404) return null;
                    const doc = await kvGet(`chat:admin:${snap.accountId}`).catch(() => null);
                    return doc ? { ok: true, unreadForPlayer: Number(doc.unreadForPlayer) || 0 } : null;
                })
            ]);
            if (frRes && frRes.byFriend && typeof frRes.byFriend === 'object') {
                state.friendUnreadMap = frRes.byFriend;
            }
            if (admRes && typeof admRes.unreadForPlayer === 'number') {
                state.adminUnreadCount = Math.max(0, admRes.unreadForPlayer);
            }
            updateBadgeIndicators();
        } catch (e) {}
    }

    async function loadFriendsList(opts) {
        const snap = getPlayerSnapshot();
        if (!snap.ready) {
            state.friends = [];
            return;
        }
        try {
            const doc = await kvGet(`friends:${snap.accountId}`);
            const list = (doc && Array.isArray(doc.friends)) ? doc.friends : [];
            state.friends = list
                .filter(f => f && isValidTargetAccountId(normalizeAccountId(f.id)))
                .map(f => ({
                    id: normalizeAccountId(f.id),
                    name: String(f.name || f.id).trim().slice(0, 32),
                    addedAt: Number(f.addedAt) || Date.now()
                }));
            const tasks = [loadAdminProfile(), loadUnreadSocialSummary()];
            const shouldFetchPresence = Boolean(
                state.friends.length > 0 && ((opts && opts.onDemand) || state.modalOpen || isInlineHostActive())
            );
            if (shouldFetchPresence) {
                tasks.push(fetchPresenceMap(state.friends.map(f => f.id), { onDemand: Boolean(opts && opts.onDemand) }));
            }
            await Promise.all(tasks).catch(() => {});
        } catch (e) {
            state.friends = state.friends || [];
        }
    }

    async function loadFriendChatHistory(friendIdRaw, opts) {
        const snap = getPlayerSnapshot();
        const friendId = normalizeAccountId(friendIdRaw);
        if (!snap.ready || !isValidTargetAccountId(friendId)) return [];
        const silent = Boolean(opts && opts.silent);
        const markRead = !(opts && opts.markRead === false);
        let msgs = null;
        try {
            const res = await kvFetch(`/chat/friend/history?a=${encodeURIComponent(snap.accountId)}&b=${encodeURIComponent(friendId)}&viewer=${encodeURIComponent(snap.accountId)}&markRead=${markRead ? '1' : '0'}`, { method: 'GET' });
            if (res && Array.isArray(res.messages)) {
                msgs = res.messages;
            }
        } catch (err) {
            if (err && err.status === 404) {
                const kvKey = getFriendChatKvKey(snap.accountId, friendId);
                const doc = await kvGet(kvKey).catch(() => null);
                msgs = (doc && Array.isArray(doc.messages)) ? doc.messages : [];
                if (doc && markRead && doc.unreadBy && Number(doc.unreadBy[snap.accountId]) > 0) {
                    const nextDoc = { ...doc, unreadBy: { ...(doc.unreadBy || {}), [snap.accountId]: 0 } };
                    kvSet(kvKey, nextDoc).catch(() => {});
                }
            } else if (!silent) {
                throw err;
            }
        }
        if (Array.isArray(msgs)) {
            state.friendChatMessages = msgs;
            if (markRead && state.friendUnreadMap && state.friendUnreadMap[friendId]) {
                delete state.friendUnreadMap[friendId];
                updateBadgeIndicators();
            }
        }
        return state.friendChatMessages;
    }

    async function sendFriendChatMessage(friendIdRaw, textRaw, kind, roomIdOpt) {
        if (!isNetworkOnline()) return safeToast('🔴 Mode Offline: Chat Teman membutuhkan koneksi internet.', true);
        const snap = getPlayerSnapshot();
        const pol = getSocialPolicy();
        if (!pol.enabled) return safeToast('Fitur Sosial sedang dinonaktifkan Admin.', true);
        if (!snap.ready || snap.locked) return safeToast('Akun tidak siap / terkunci.', true);
        const friendId = normalizeAccountId(friendIdRaw);
        const text = String(textRaw || '').trim().slice(0, 500);
        if (!isValidTargetAccountId(friendId)) return safeToast('ID teman tidak valid.', true);
        if (!text) return;
        if (state.chatSending) return;

        state.chatSending = true;
        try {
            const ws = getWorldState();
            const p = ws && ws.player ? ws.player : {};
            const body = {
                fromId: snap.accountId,
                toId: friendId,
                fromName: snap.name,
                fromLevel: snap.level,
                fromJob: snap.job,
                unlockedFloor: Math.max(1, Number(p.unlockedFloor) || 1),
                inRoom: Boolean(state.activeRoomId),
                text,
                kind: kind || 'text',
                roomId: roomIdOpt || ''
            };
            let sentRes = null;
            try {
                sentRes = await kvFetch('/chat/friend/send', { method: 'POST', body });
            } catch (err) {
                if (!err || err.status !== 404) throw err;
                const kvKey = getFriendChatKvKey(snap.accountId, friendId);
                const pair = getFriendThreadPair(snap.accountId, friendId);
                const existing = (await kvGet(kvKey).catch(() => null)) || {};
                const prevMsgs = Array.isArray(existing.messages) ? existing.messages : [];
                const now = Date.now();
                const msg = {
                    id: generateShortId('FC'),
                    fromId: snap.accountId,
                    fromName: snap.name,
                    fromLevel: snap.level,
                    text,
                    kind: kind || 'text',
                    roomId: roomIdOpt || '',
                    createdAt: now
                };
                const unreadBy = { ...(existing.unreadBy || {}) };
                unreadBy[friendId] = Math.max(0, parseInt(unreadBy[friendId], 10) || 0) + 1;
                unreadBy[snap.accountId] = 0;
                const thread = {
                    threadId: `${pair[0]}:${pair[1]}`,
                    participants: pair,
                    lastMessageAt: now,
                    lastPreview: text.slice(0, 90),
                    unreadBy,
                    messages: prevMsgs.concat([msg]).slice(-100)
                };
                await kvSet(kvKey, thread);
                sentRes = { ok: true, thread };
            }
            markPresencePiggybackWritten(buildPresencePayload(false));
            if (sentRes && sentRes.thread && Array.isArray(sentRes.thread.messages)) {
                state.friendChatMessages = sentRes.thread.messages;
            } else {
                await loadFriendChatHistory(friendId, { silent: true });
            }
            safeSfx('click');
            updateChatViewIncremental(true);
            return true;
        } catch (err) {
            safeSfx('error');
            safeToast((err && err.message) || 'Gagal mengirim pesan.', true);
            return false;
        } finally {
            state.chatSending = false;
        }
    }

    async function loadAdminChatHistory(opts) {
        const snap = getPlayerSnapshot();
        if (!snap.ready) return [];
        const silent = Boolean(opts && opts.silent);
        const markRead = !(opts && opts.markRead === false);
        let msgs = null;
        try {
            const res = await kvFetch(`/chat/admin/history?accountId=${encodeURIComponent(snap.accountId)}&viewer=player&markRead=${markRead ? '1' : '0'}`, { method: 'GET' });
            if (res && Array.isArray(res.messages)) {
                msgs = res.messages;
                if (markRead) state.adminUnreadCount = 0;
            }
        } catch (err) {
            if (err && err.status === 404) {
                const kvKey = `chat:admin:${snap.accountId}`;
                const doc = await kvGet(kvKey).catch(() => null);
                msgs = (doc && Array.isArray(doc.messages)) ? doc.messages : [];
                if (doc && markRead && Number(doc.unreadForPlayer) > 0) {
                    kvSet(kvKey, { ...doc, unreadForPlayer: 0 }).catch(() => {});
                    state.adminUnreadCount = 0;
                }
            } else if (!silent) {
                throw err;
            }
        }
        if (Array.isArray(msgs)) {
            state.adminChatMessages = msgs;
            updateBadgeIndicators();
        }
        return state.adminChatMessages;
    }

    async function sendAdminChatMessage(textRaw, tagOpt) {
        if (!isNetworkOnline()) return safeToast('🔴 Mode Offline: Chat Admin membutuhkan koneksi internet.', true);
        const snap = getPlayerSnapshot();
        const pol = getSocialPolicy();
        if (!pol.enabled) return safeToast('Fitur Sosial sedang dinonaktifkan Admin.', true);
        if (!snap.ready || snap.locked) return safeToast('Akun tidak siap / terkunci.', true);
        const text = String(textRaw || '').trim().slice(0, 800);
        if (!text) return;
        if (state.chatSending) return;

        const tag = String(tagOpt || state.adminChatTag || '').trim().slice(0, 32);
        state.chatSending = true;
        try {
            const body = {
                accountId: snap.accountId,
                senderRole: 'player',
                senderId: snap.accountId,
                senderName: snap.name,
                playerName: snap.name,
                playerLevel: snap.level,
                playerJob: snap.job,
                tag,
                text
            };
            let res = null;
            try {
                res = await kvFetch('/chat/admin/send', { method: 'POST', body });
            } catch (err) {
                if (!err || err.status !== 404) throw err;
                const kvKey = `chat:admin:${snap.accountId}`;
                const existing = (await kvGet(kvKey).catch(() => null)) || {};
                const prevMsgs = Array.isArray(existing.messages) ? existing.messages : [];
                const now = Date.now();
                const msg = {
                    id: generateShortId('AC'),
                    senderRole: 'player',
                    senderId: snap.accountId,
                    senderName: snap.name,
                    playerLevel: snap.level,
                    tag,
                    text,
                    createdAt: now
                };
                const thread = {
                    accountId: snap.accountId,
                    playerName: snap.name,
                    playerLevel: snap.level,
                    playerJob: snap.job,
                    unreadForAdmin: Math.max(0, parseInt(existing.unreadForAdmin, 10) || 0) + 1,
                    unreadForPlayer: 0,
                    lastMessageAt: now,
                    lastSenderRole: 'player',
                    lastPreview: text.slice(0, 100),
                    messages: prevMsgs.concat([msg]).slice(-120)
                };
                await kvSet(kvKey, thread);
                res = { ok: true, thread };
            }
            markPresencePiggybackWritten(buildPresencePayload(false));
            if (res && res.thread && Array.isArray(res.thread.messages)) {
                state.adminChatMessages = res.thread.messages;
            } else {
                await loadAdminChatHistory({ silent: true });
            }
            state.adminChatTag = '';
            safeSfx('click');
            updateChatViewIncremental(true);
            return true;
        } catch (err) {
            safeSfx('error');
            safeToast((err && err.message) || 'Gagal mengirim pesan ke Admin.', true);
            return false;
        } finally {
            state.chatSending = false;
        }
    }

    function stopChatPolling() {
        if (state.chatPollTimer) {
            clearInterval(state.chatPollTimer);
            state.chatPollTimer = null;
        }
    }

    function startChatPolling() {
        stopChatPolling();
        if (typeof document !== 'undefined' && document.hidden) return;
        if (!(state.modalOpen || isInlineHostActive())) return;
        const inFriendChat = state.activeScreen === 'goldreq' && Boolean(state.activeChatFriendId);
        const inAdminChat = state.activeScreen === 'adminchat';
        if (!inFriendChat && !inAdminChat) return;
        state.chatPollTimer = setInterval(() => {
            if (!(state.modalOpen || isInlineHostActive())) return;
            if (typeof document !== 'undefined' && document.hidden) return;
            pollActiveChatOnce();
        }, CHAT_POLL_INTERVAL_MS);
    }

    async function pollActiveChatOnce() {
        try {
            if (state.activeScreen === 'adminchat') {
                await Promise.all([
                    loadAdminProfile(),
                    loadAdminChatHistory({ silent: true })
                ]);
                updateChatViewIncremental(false);
            } else if (state.activeScreen === 'goldreq' && state.activeChatFriendId) {
                await loadFriendChatHistory(state.activeChatFriendId, { silent: true });
                updateChatViewIncremental(false);
            }
        } catch (e) {}
    }

    async function addFriendById(targetIdRaw, aliasRaw) {
        if (state.busyAction) return;
        const pol = getSocialPolicy();
        if (!pol.enabled) return safeToast('Fitur Sosial sedang dinonaktifkan Admin.', true);
        if (!pol.friend_requests_enabled) return safeToast('Permintaan Pertemanan & Gold dinonaktifkan Admin.', true);
        const snap = getPlayerSnapshot();
        if (!snap.ready) return safeToast('Save karakter belum siap.', true);
        if (snap.locked) return safeToast('Akun sedang terkunci atau dibekukan sosial.', true);

        const targetId = normalizeAccountId(targetIdRaw);
        if (!isValidTargetAccountId(targetId)) {
            safeSfx('error');
            return safeToast('Format ID Teman harus seperti ALTA-XXXXXX.', true);
        }
        if (targetId === snap.accountId) {
            safeSfx('error');
            return safeToast('Tidak dapat menambahkan ID Anda sendiri.', true);
        }
        if (state.friends.some(f => f.id === targetId)) {
            return safeToast(`${targetId} sudah ada di daftar teman.`, true);
        }
        if (state.friends.length >= pol.max_friends) {
            safeSfx('error');
            return safeToast(`Batas maksimal teman (${pol.max_friends}) tercapai.`, true);
        }

        state.busyAction = true;
        renderPortalBody();
        try {
            let resolvedName = String(aliasRaw || '').trim().slice(0, 32);
            if (!resolvedName) {
                try {
                    const pDoc = await kvGet(`player:${targetId}`);
                    if (pDoc && pDoc.playerName) resolvedName = String(pDoc.playerName).trim().slice(0, 32);
                } catch (e) {}
            }
            const nextList = [{ id: targetId, name: resolvedName || targetId, addedAt: Date.now() }, ...state.friends].slice(0, pol.max_friends);
            await kvSet(`friends:${snap.accountId}`, {
                accountId: snap.accountId,
                friends: nextList,
                updatedAt: Date.now()
            });
            state.friends = nextList;
            safeSfx('unlock');
            safeToast(`✓ ${resolvedName || targetId} ditambahkan ke daftar teman!`);
        } catch (err) {
            safeSfx('error');
            safeToast((err && err.message) || 'Gagal menambah teman.', true);
        } finally {
            state.busyAction = false;
            renderPortal();
        }
    }

    async function removeFriendById(targetIdRaw) {
        if (state.busyAction) return;
        const snap = getPlayerSnapshot();
        if (!snap.ready) return;
        const targetId = normalizeAccountId(targetIdRaw);
        state.busyAction = true;
        renderPortalBody();
        try {
            const nextList = state.friends.filter(f => f.id !== targetId);
            await kvSet(`friends:${snap.accountId}`, {
                accountId: snap.accountId,
                friends: nextList,
                updatedAt: Date.now()
            });
            state.friends = nextList;
            safeSfx('click');
            safeToast(`Teman ${targetId} dihapus dari daftar.`);
        } catch (err) {
            safeToast((err && err.message) || 'Gagal menghapus teman.', true);
        } finally {
            state.busyAction = false;
            renderPortal();
        }
    }

    async function loadGoldRequests() {
        const snap = getPlayerSnapshot();
        if (!snap.ready) {
            state.goldRequests = [];
            return;
        }
        const prefix = `goldreq:${snap.accountId}:`;
        const keys = await kvList(prefix);
        if (keys.length === 0) {
            state.goldRequests = [];
            updateBadgeIndicators();
            return;
        }
        const entries = await kvGetMany(keys, 5);
        state.goldRequests = entries
            .filter(e => e && e.value && typeof e.value === 'object')
            .map(e => ({ key: e.key, ...e.value }))
            .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
        updateBadgeIndicators();
    }

    async function sendGoldRequest(targetIdRaw, amountRaw, noteRaw) {
        if (!isNetworkOnline()) return safeToast('🔴 Mode Offline: Kirim/Minta Gold membutuhkan koneksi internet.', true);
        if (state.busyAction) return;
        const pol = getSocialPolicy();
        if (!pol.enabled) return safeToast('Fitur Sosial sedang dinonaktifkan Admin.', true);
        if (!pol.friend_requests_enabled) return safeToast('Permintaan Gold sedang dinonaktifkan oleh Admin.', true);
        const snap = getPlayerSnapshot();
        if (!snap.ready) return safeToast('Save karakter belum siap.', true);
        if (snap.locked) return safeToast('Akun sedang terkunci atau dibekukan sosial.', true);
        const targetId = normalizeAccountId(targetIdRaw);
        const amount = Math.floor(Number(amountRaw) || 0);
        const note = String(noteRaw || '').trim().slice(0, 80);

        if (!isValidTargetAccountId(targetId)) {
            safeSfx('error');
            return safeToast('Format ID Teman harus seperti ALTA-XXXXXX.', true);
        }
        if (targetId === snap.accountId) {
            safeSfx('error');
            return safeToast('Tidak bisa meminta Gold ke ID Anda sendiri.', true);
        }
        if (!Number.isSafeInteger(amount) || amount <= 0 || amount > getGoldCap()) {
            safeSfx('error');
            return safeToast(`Nominal harus 1 – ${formatNumber(getGoldCap())} Gold.`, true);
        }

        state.busyAction = true;
        renderPortalBody();
        try {
            const reqId = generateShortId('GR');
            const key = `goldreq:${targetId}:${reqId}`;
            await kvSet(key, {
                reqId,
                fromId: snap.accountId,
                fromName: snap.name,
                toId: targetId,
                amount,
                note,
                createdAt: Date.now()
            });
            safeSfx('unlock');
            safeToast(`✓ Permintaan ${formatNumber(amount)} Gold terkirim ke ${targetId}.`);
            state.goldReqSubTab = 'incoming';
        } catch (err) {
            safeSfx('error');
            safeToast((err && err.message) || 'Gagal mengirim permintaan Gold.', true);
        } finally {
            state.busyAction = false;
            renderPortal();
        }
    }

    async function acceptGoldRequest(reqKey) {
        if (state.busyAction) return;
        const snap = getPlayerSnapshot();
        if (!snap.ready || snap.locked) return safeToast('Akun tidak siap / terkunci.', true);

        state.busyAction = true;
        renderPortalBody();
        try {
            const req = await kvGet(reqKey);
            if (!req || typeof req !== 'object') {
                safeToast('Permintaan ini sudah tidak berlaku.', true);
                await loadGoldRequests();
                return;
            }
            const requesterId = normalizeAccountId(req.fromId);
            const amount = Math.floor(Number(req.amount) || 0);
            if (!isValidTargetAccountId(requesterId) || requesterId === snap.accountId || !Number.isSafeInteger(amount) || amount <= 0) {
                safeToast('Data permintaan tidak valid.', true);
                return;
            }
            if (snap.gold < amount) {
                safeSfx('error');
                safeToast(`Gold Anda tidak cukup! Butuh ${formatNumber(amount)} Gold.`, true);
                return;
            }

            // 1. Potong Gold pengirim
            const debit = await debitGoldExact(amount, `Kirim Gold ke ${requesterId}`);
            if (!debit.ok) {
                safeSfx('error');
                safeToast(debit.message, true);
                return;
            }

            // 2. Kirim saldo ke inbox penerima
            const txId = generateShortId('TX');
            const inboxKey = `inbox:${requesterId}:${txId}`;
            try {
                await kvSet(inboxKey, {
                    txId,
                    kind: 'FRIEND_GOLD',
                    fromId: snap.accountId,
                    fromName: snap.name,
                    toId: requesterId,
                    amount,
                    note: req.note || '',
                    createdAt: Date.now()
                });
            } catch (kvErr) {
                await refundGoldExact(amount, 'Rollback gagal tulis inbox teman');
                safeSfx('error');
                safeToast('Gagal mengirim ke server. Gold dikembalikan utuh.', true);
                return;
            }

            // 3. Delete request key
            try { await kvDelete(reqKey); } catch (e) {}
            safeSfx('unlock');
            safeLog(`[KIRIM GOLD] ${snap.name} mengirim ${formatNumber(amount)} Gold ke ${req.fromName || requesterId}.`);
            safeToast(`✓ Terkirim ${formatNumber(amount)} Gold ke ${req.fromName || requesterId}!`);
            await loadGoldRequests();
        } catch (err) {
            safeToast((err && err.message) || 'Gagal memproses pengiriman Gold.', true);
        } finally {
            state.busyAction = false;
            renderPortal();
        }
    }

    async function rejectGoldRequest(reqKey) {
        if (state.busyAction) return;
        state.busyAction = true;
        try {
            await kvDelete(reqKey);
            safeSfx('click');
            safeToast('Permintaan Gold ditolak.');
            await loadGoldRequests();
        } catch (err) {
            safeToast((err && err.message) || 'Gagal menolak permintaan.', true);
        } finally {
            state.busyAction = false;
            renderPortal();
        }
    }

    // C. MARKETPLACE ANTAR PEMAIN
    async function loadMarketplace() {
        const keys = await kvList('market:');
        if (keys.length === 0) {
            state.marketListings = [];
            return;
        }
        const entries = await kvGetMany(keys, 5);
        state.marketListings = entries
            .filter(e => e && e.value && typeof e.value === 'object')
            .map(e => ({ key: e.key, ...e.value }))
            .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
    }

    async function createMarketListing(sellUid, priceRaw) {
        if (!isNetworkOnline()) return safeToast('🔴 Mode Offline: Marketplace membutuhkan koneksi internet.', true);
        if (state.busyAction) return;
        const snap = getPlayerSnapshot();
        if (!snap.ready || snap.locked) return safeToast('Akun tidak siap / terkunci.', true);

        const price = Math.floor(Number(priceRaw) || 0);
        if (!Number.isSafeInteger(price) || price <= 0 || price > getGoldCap()) {
            safeSfx('error');
            return safeToast(`Harga harus 1 – ${formatNumber(getGoldCap())} Gold.`, true);
        }

        const inventory = collectSellableInventory();
        const item = inventory.find(x => x.uid === sellUid);
        if (!item) {
            safeSfx('error');
            return safeToast('Item tidak ditemukan di inventori Anda.', true);
        }

        state.busyAction = true;
        renderPortalBody();
        try {
            // Escrow: deduct 1 unit from seller inventory before publishing
            const rem = escrowRemoveItemForListing(item);
            if (!rem.ok) {
                safeSfx('error');
                safeToast(rem.message, true);
                return;
            }
            const saveRes = await sealAndSaveStrict('item', `Escrow Marketplace: ${item.name}`);
            if (!saveRes || !saveRes.ok) {
                grantItemToPlayer(item, 1);
                safeToast('Gagal menyimpan status escrow item.', true);
                return;
            }

            const listingId = generateShortId('MK');
            const key = `market:${listingId}`;
            const payload = {
                listingId,
                sellerId: snap.accountId,
                sellerName: snap.name,
                price,
                itemId: item.itemId,
                name: item.name,
                icon: item.icon || '📦',
                category: item.category || 'ITEM',
                rarity: item.rarity || '',
                effectType: item.effectType || 'NONE',
                effectValue: Number(item.effectValue) || 0,
                activeDurationSec: Number(item.activeDurationSec) || 0,
                cooldownSec: Number(item.cooldownSec) || 0,
                description: item.description || '',
                nativeKind: item.nativeKind,
                nativeKey: item.nativeKey,
                qty: 1,
                createdAt: Date.now()
            };

            try {
                await kvSet(key, payload);
            } catch (kvErr) {
                grantItemToPlayer(item, 1);
                await sealAndSaveStrict('item', `Rollback Escrow Marketplace: ${item.name}`);
                safeSfx('error');
                safeToast('Gagal mengunggah listing ke Marketplace. Item dikembalikan ke inventori.', true);
                return;
            }

            safeSfx('unlock');
            safeLog(`[MARKETPLACE] ${snap.name} memasang ${item.name} seharga ${formatNumber(price)} Gold.`);
            safeToast(`✓ ${item.name} dipasang di Marketplace (${formatNumber(price)} Gold)!`);
            state.marketSubTab = 'browse';
            await loadMarketplace();
        } catch (err) {
            safeToast((err && err.message) || 'Gagal memasang item.', true);
        } finally {
            state.busyAction = false;
            renderPortal();
        }
    }

    async function cancelMarketListing(listingKey) {
        if (state.busyAction) return;
        const snap = getPlayerSnapshot();
        if (!snap.ready) return;

        state.busyAction = true;
        renderPortalBody();
        try {
            const listing = await kvGet(listingKey);
            if (!listing || typeof listing !== 'object') {
                safeToast('Listing sudah terjual atau dibatalkan.', true);
                await loadMarketplace();
                return;
            }
            if (normalizeAccountId(listing.sellerId) !== snap.accountId) {
                safeToast('Anda hanya dapat membatalkan listing milik sendiri.', true);
                return;
            }
            await kvDelete(listingKey);
            grantItemToPlayer(listing, listing.qty || 1);
            await sealAndSaveStrict('item', `Batal Listing Marketplace: ${listing.name}`);
            safeSfx('click');
            safeToast(`✓ Listing dibatalkan. ${listing.name} dikembalikan ke inventori.`);
            await loadMarketplace();
        } catch (err) {
            safeToast((err && err.message) || 'Gagal membatalkan listing.', true);
        } finally {
            state.busyAction = false;
            renderPortal();
        }
    }

    async function buyMarketListing(listingKey) {
        if (!isNetworkOnline()) return safeToast('🔴 Mode Offline: Pembelian Marketplace membutuhkan koneksi internet.', true);
        if (state.busyAction) return;
        const snap = getPlayerSnapshot();
        if (!snap.ready || snap.locked) return safeToast('Akun tidak siap / terkunci.', true);

        state.busyAction = true;
        renderPortalBody();
        try {
            const listing = await kvGet(listingKey);
            if (!listing || typeof listing !== 'object') {
                safeToast('Listing sudah dibeli pemain lain atau dibatalkan.', true);
                await loadMarketplace();
                return;
            }
            const sellerId = normalizeAccountId(listing.sellerId);
            if (sellerId === snap.accountId) {
                safeToast('Tidak bisa membeli item milik sendiri.', true);
                return;
            }
            const price = Math.floor(Number(listing.price) || 0);
            if (!Number.isSafeInteger(price) || price <= 0) {
                safeToast('Harga listing tidak valid.', true);
                return;
            }
            if (snap.gold < price) {
                safeSfx('error');
                safeToast(`Gold kurang! Butuh ${formatNumber(price)} Gold.`, true);
                return;
            }

            // 1. Potong Gold pembeli
            const debit = await debitGoldExact(price, `Beli Marketplace: ${listing.name}`);
            if (!debit.ok) {
                safeSfx('error');
                safeToast(debit.message, true);
                return;
            }

            // 2. Delete listing immediately to prevent double purchase
            try {
                await kvDelete(listingKey);
            } catch (delErr) {
                await refundGoldExact(price, 'Rollback gagal hapus listing Marketplace');
                safeSfx('error');
                safeToast('Gagal mengunci pembelian di server. Gold dikembalikan utuh.', true);
                return;
            }

            // 3. Kirim Gold ke inbox penjual
            const txId = generateShortId('MKTX');
            const inboxKey = `inbox:${sellerId}:${txId}`;
            try {
                await kvSet(inboxKey, {
                    txId,
                    kind: 'MARKET_SALE',
                    fromId: snap.accountId,
                    fromName: snap.name,
                    toId: sellerId,
                    amount: price,
                    itemName: listing.name || listing.itemId,
                    listingId: listing.listingId || listingKey,
                    createdAt: Date.now()
                });
            } catch (inbErr) {
                // Restore listing and refund buyer if seller inbox write failed
                try { await kvSet(listingKey, listing); } catch (e) {}
                await refundGoldExact(price, 'Rollback gagal kirim Gold penjual');
                safeSfx('error');
                safeToast('Gagal mengirim pembayaran ke penjual. Transaksi dibatalkan.', true);
                return;
            }

            // 4. Grant item to buyer & seal vault
            const granted = grantItemToPlayer(listing, listing.qty || 1);
            await sealAndSaveStrict('item', `Terima Item Marketplace: ${listing.name}`);
            safeSfx('unlock');
            safeLog(`[MARKETPLACE] Membeli ${listing.name} dari ${listing.sellerName || sellerId} (-${formatNumber(price)} Gold).`);
            safeToast(`✓ ${granted.label || listing.name} dibeli! (-${formatNumber(price)} Gold)`);
            await loadMarketplace();
        } catch (err) {
            safeToast((err && err.message) || 'Terjadi kesalahan saat membeli di Marketplace.', true);
        } finally {
            state.busyAction = false;
            renderPortal();
        }
    }

    // D. LIVE INVITATION ROOM & UNDANGAN MABAR (1-SECOND POLLING)
    async function loadRoomInvites() {
        const snap = getPlayerSnapshot();
        if (!snap.ready) {
            state.roomInvites = [];
            updateBadgeIndicators();
            return;
        }
        const prefix = `invite:${snap.accountId}:`;
        const keys = await kvList(prefix);
        if (keys.length === 0) {
            state.roomInvites = [];
            updateBadgeIndicators();
            return;
        }
        const entries = await kvGetMany(keys, 5);
        const now = Date.now();
        const pol = getSocialPolicy();
        const defaultTtlMs = pol.invite_ttl_seconds * 1000;
        const valid = [];
        for (let i = 0; i < entries.length; i++) {
            const e = entries[i];
            if (!e || !e.value || typeof e.value !== 'object') continue;
            const v = e.value;
            const expAt = Number(v.expiresAt) || ((Number(v.createdAt) || 0) + defaultTtlMs);
            if (expAt <= now) {
                try { kvDelete(e.key).catch(() => {}); } catch (err) {}
                continue;
            }
            valid.push({ key: e.key, ...v, expiresAt: expAt });
        }
        state.roomInvites = valid.sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
        updateBadgeIndicators();
    }

    async function sendRoomInvite(targetIdRaw) {
        if (state.busyAction) return;
        const pol = getSocialPolicy();
        if (!pol.enabled) return safeToast('Fitur Sosial sedang dinonaktifkan Admin.', true);
        if (!pol.invite_enabled) return safeToast('Undangan Room Live sedang dinonaktifkan oleh Admin.', true);
        const snap = getPlayerSnapshot();
        if (!snap.ready || snap.locked) return safeToast('Akun tidak siap / terkunci.', true);
        if (!state.activeRoom || !state.activeRoomId) {
            return safeToast('Buat atau gabung ke Room terlebih dahulu untuk mengundang teman.', true);
        }
        const targetId = normalizeAccountId(targetIdRaw);
        if (!isValidTargetAccountId(targetId)) {
            safeSfx('error');
            return safeToast('Format ID Teman harus seperti ALTA-XXXXXX.', true);
        }
        if (targetId === snap.accountId) {
            return safeToast('Tidak dapat mengundang ID Anda sendiri.', true);
        }
        const now = Date.now();
        const cdMs = pol.invite_cooldown_seconds * 1000;
        const remCd = Math.ceil((state.lastInviteSentAt + cdMs - now) / 1000);
        if (remCd > 0) {
            return safeToast(`Tunggu ${remCd} detik sebelum mengirim undangan lagi.`, true);
        }

        state.busyAction = true;
        renderPortalBody();
        try {
            const invId = generateShortId('INV');
            const expiresAt = now + pol.invite_ttl_seconds * 1000;
            await kvSet(`invite:${targetId}:${invId}`, {
                inviteId: invId,
                roomId: state.activeRoomId,
                roomTitle: state.activeRoom.title || state.activeRoomId,
                fromId: snap.accountId,
                fromName: snap.name,
                toId: targetId,
                createdAt: now,
                expiresAt
            });
            state.lastInviteSentAt = now;
            safeSfx('unlock');
            safeToast(`✓ Undangan Room ${state.activeRoomId} dikirim ke ${targetId}!`);
        } catch (err) {
            safeSfx('error');
            safeToast((err && err.message) || 'Gagal mengirim undangan Room.', true);
        } finally {
            state.busyAction = false;
            renderPortalBody();
        }
    }

    async function dismissRoomInvite(invKey) {
        if (!invKey) return;
        try {
            await kvDelete(invKey);
            state.roomInvites = state.roomInvites.filter(x => x.key !== invKey);
            updateBadgeIndicators();
            renderPortalBody();
        } catch (e) {}
    }

    async function loadRoomList() {
        const keys = await kvList('room:');
        if (keys.length === 0) {
            state.availableRooms = [];
            return;
        }
        const entries = await kvGetMany(keys.slice(-20), 5);
        const now = Date.now();
        state.availableRooms = entries
            .filter(e => e && e.value && typeof e.value === 'object')
            .map(e => ({ key: e.key, ...e.value }))
            .filter(r => String(r.status || '').trim().toUpperCase() !== 'CLOSED' && (now - (Number(r.updatedAt) || Number(r.createdAt) || now)) < 6 * 3600 * 1000)
            .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
    }

    function stopRoomPolling() {
        if (state.roomPollTimer) {
            clearInterval(state.roomPollTimer);
            state.roomPollTimer = null;
        }
    }

    function startRoomPolling() {
        stopRoomPolling();
        if (!state.activeRoomId) return;
        state.roomPollTimer = setInterval(() => {
            if (!(state.modalOpen || isInlineHostActive()) || state.activeScreen !== 'room' || !state.activeRoomId) return;
            if (typeof document !== 'undefined' && document.hidden) return;
            pollActiveRoomOnce(false);
        }, ROOM_POLL_INTERVAL_MS);
    }

    async function pollActiveRoomOnce(forceRender) {
        if (!state.activeRoomId) return;
        try {
            const room = await kvGet(`room:${state.activeRoomId}`);
            const roomStatusUpper = room && room.status ? String(room.status).trim().toUpperCase() : '';
            if (!room || typeof room !== 'object' || roomStatusUpper === 'CLOSED') {
                const closedReason = room && room.closedReason ? String(room.closedReason).trim() : '';
                state.activeRoom = null;
                state.activeRoomId = '';
                state.activeRoomDigest = '';
                saveActiveRoomSession('');
                stopRoomPolling();
                safeToast(closedReason ? `Room ditutup Admin: ${closedReason}` : 'Room telah ditutup oleh Host/Admin.', true);
                await loadRoomList();
                renderPortalBody();
                return;
            }
            const digest = JSON.stringify(room);
            if (forceRender || digest !== state.activeRoomDigest) {
                state.activeRoom = room;
                state.activeRoomDigest = digest;
                if (Array.isArray(room.members) && room.members.length > 0) {
                    fetchPresenceMap(room.members.map(m => m.id)).then(() => {
                        if ((state.modalOpen || isInlineHostActive()) && state.activeScreen === 'room') {
                            renderPortalBody();
                        }
                    }).catch(() => {});
                }
                if ((state.modalOpen || isInlineHostActive()) && state.activeScreen === 'room') {
                    renderPortalBody();
                }
            }
        } catch (e) {}
    }

    async function createLiveRoom(titleRaw, maxPlayersRaw) {
        if (state.busyAction) return;
        const pol = getSocialPolicy();
        if (!pol.enabled) return safeToast('Fitur Sosial sedang dinonaktifkan Admin.', true);
        if (!pol.lobby_creation_enabled) return safeToast('Pembuatan Room baru sedang dinonaktifkan oleh Admin.', true);
        const snap = getPlayerSnapshot();
        if (!snap.ready) return safeToast('Save karakter belum siap.', true);
        if (snap.locked) return safeToast('Akun sedang terkunci atau dibekukan sosial.', true);

        const title = String(titleRaw || '').trim().slice(0, 40) || `Room ${snap.name}`;
        const maxPlayers = Math.max(2, Math.min(pol.max_lobby_size, parseInt(maxPlayersRaw, 10) || pol.max_lobby_size));
        const roomId = generateRoomCode();
        const now = Date.now();
        const payload = {
            roomId,
            title,
            hostId: snap.accountId,
            hostName: snap.name,
            status: 'WAITING',
            maxPlayers,
            members: [
                {
                    id: snap.accountId,
                    name: snap.name,
                    level: snap.level,
                    job: snap.job,
                    ready: true,
                    joinedAt: now
                }
            ],
            createdAt: now,
            updatedAt: now
        };

        state.busyAction = true;
        renderPortalBody();
        try {
            await kvSet(`room:${roomId}`, payload);
            state.activeRoomId = roomId;
            state.activeRoom = payload;
            state.activeRoomDigest = JSON.stringify(payload);
            saveActiveRoomSession(roomId);
            startRoomPolling();
            safeSfx('unlock');
            safeToast(`✓ Room ${roomId} dibuat!`);
        } catch (err) {
            safeSfx('error');
            safeToast((err && err.message) || 'Gagal membuat Room.', true);
        } finally {
            state.busyAction = false;
            renderPortal();
        }
    }

    async function joinLiveRoom(roomIdRaw, invKey) {
        if (state.busyAction) return;
        const pol = getSocialPolicy();
        if (!pol.enabled) return safeToast('Fitur Sosial sedang dinonaktifkan Admin.', true);
        if (!pol.invite_enabled && invKey) return safeToast('Undangan Room sedang dinonaktifkan Admin.', true);
        const snap = getPlayerSnapshot();
        if (!snap.ready) return safeToast('Save karakter belum siap.', true);
        if (snap.locked) return safeToast('Akun sedang terkunci atau dibekukan sosial.', true);
        const roomId = String(roomIdRaw || '').trim().toUpperCase().replace(/^ROOM:/, '');
        if (!roomId) return safeToast('Masukkan kode Room tujuan.', true);

        state.busyAction = true;
        renderPortalBody();
        try {
            const room = await kvGet(`room:${roomId}`);
            if (!room || typeof room !== 'object') {
                safeSfx('error');
                return safeToast(`Room ${roomId} tidak ditemukan.`, true);
            }
            const roomStatusUpper = String(room.status || '').trim().toUpperCase();
            if (roomStatusUpper === 'CLOSED') {
                safeSfx('error');
                return safeToast(room.closedReason ? `Room ditutup: ${room.closedReason}` : 'Room ini sudah ditutup.', true);
            }
            const members = Array.isArray(room.members) ? room.members.slice() : [];
            const existingIdx = members.findIndex(m => normalizeAccountId(m.id) === snap.accountId);
            if (existingIdx < 0) {
                if (roomStatusUpper !== 'WAITING') {
                    safeSfx('error');
                    return safeToast('Room sudah dimulai.', true);
                }
                const maxP = Math.max(2, Math.min(pol.max_lobby_size, parseInt(room.maxPlayers, 10) || pol.max_lobby_size));
                if (members.length >= maxP) {
                    safeSfx('error');
                    return safeToast('Room sudah penuh.', true);
                }
                members.push({
                    id: snap.accountId,
                    name: snap.name,
                    level: snap.level,
                    job: snap.job,
                    ready: false,
                    joinedAt: Date.now()
                });
            } else {
                members[existingIdx] = {
                    ...members[existingIdx],
                    name: snap.name,
                    level: snap.level,
                    job: snap.job
                };
            }
            const nextRoom = { ...room, members, updatedAt: Date.now() };
            await kvSet(`room:${roomId}`, nextRoom);
            if (invKey) {
                try { await kvDelete(invKey); } catch (e) {}
                state.roomInvites = state.roomInvites.filter(x => x.key !== invKey);
                updateBadgeIndicators();
            }
            state.activeRoomId = roomId;
            state.activeRoom = nextRoom;
            state.activeRoomDigest = JSON.stringify(nextRoom);
            saveActiveRoomSession(roomId);
            startRoomPolling();
            safeSfx('unlock');
            safeToast(`✓ Bergabung ke Room ${roomId}!`);
        } catch (err) {
            safeToast((err && err.message) || 'Gagal bergabung ke Room.', true);
        } finally {
            state.busyAction = false;
            renderPortal();
        }
    }

    async function toggleRoomReady() {
        if (!state.activeRoomId || state.busyAction) return;
        const snap = getPlayerSnapshot();
        state.busyAction = true;
        try {
            const room = await kvGet(`room:${state.activeRoomId}`);
            if (!room || !Array.isArray(room.members)) return;
            const members = room.members.map(m => {
                if (normalizeAccountId(m.id) === snap.accountId) {
                    return { ...m, ready: !m.ready };
                }
                return m;
            });
            const next = { ...room, members, updatedAt: Date.now() };
            await kvSet(`room:${state.activeRoomId}`, next);
            state.activeRoom = next;
            state.activeRoomDigest = JSON.stringify(next);
            safeSfx('click');
        } catch (err) {
            safeToast((err && err.message) || 'Gagal memperbarui status siap.', true);
        } finally {
            state.busyAction = false;
            renderPortalBody();
        }
    }

    async function startLiveRoom() {
        if (!state.activeRoomId || state.busyAction) return;
        const snap = getPlayerSnapshot();
        state.busyAction = true;
        try {
            const room = await kvGet(`room:${state.activeRoomId}`);
            if (!room || normalizeAccountId(room.hostId) !== snap.accountId) {
                return safeToast('Hanya Host yang dapat memulai Room.', true);
            }
            const next = { ...room, status: 'STARTED', startedAt: Date.now(), updatedAt: Date.now() };
            await kvSet(`room:${state.activeRoomId}`, next);
            state.activeRoom = next;
            state.activeRoomDigest = JSON.stringify(next);
            safeSfx('unlock');
            safeToast('⚔️ Room dimulai! Semua anggota tersinkronisasi.');
        } catch (err) {
            safeToast((err && err.message) || 'Gagal memulai Room.', true);
        } finally {
            state.busyAction = false;
            renderPortalBody();
        }
    }

    async function leaveLiveRoom() {
        if (!state.activeRoomId || state.busyAction) return;
        const snap = getPlayerSnapshot();
        const roomId = state.activeRoomId;
        state.busyAction = true;
        stopRoomPolling();
        try {
            const room = await kvGet(`room:${roomId}`);
            if (room && Array.isArray(room.members)) {
                const remaining = room.members.filter(m => normalizeAccountId(m.id) !== snap.accountId);
                if (remaining.length === 0 || normalizeAccountId(room.hostId) === snap.accountId) {
                    if (remaining.length === 0) {
                        await kvDelete(`room:${roomId}`);
                    } else {
                        const newHost = remaining[0];
                        await kvSet(`room:${roomId}`, {
                            ...room,
                            hostId: newHost.id,
                            hostName: newHost.name,
                            members: remaining,
                            updatedAt: Date.now()
                        });
                    }
                } else {
                    await kvSet(`room:${roomId}`, {
                        ...room,
                        members: remaining,
                        updatedAt: Date.now()
                    });
                }
            }
        } catch (e) {}
        state.activeRoomId = '';
        state.activeRoom = null;
        state.activeRoomDigest = '';
        saveActiveRoomSession('');
        state.busyAction = false;
        await loadRoomList();
        renderPortal();
    }

    // E. EVENT LIVE
    async function loadLiveEvents() {
        const keys = await kvList('event:');
        if (keys.length === 0) {
            state.events = [];
            return;
        }
        const entries = await kvGetMany(keys, 5);
        state.events = entries
            .filter(e => e && e.value && typeof e.value === 'object')
            .map(e => ({ key: e.key, ...e.value }))
            .sort((a, b) => {
                const aAct = a.active !== false ? 1 : 0;
                const bAct = b.active !== false ? 1 : 0;
                if (aAct !== bAct) return bAct - aAct;
                return (Number(b.updatedAt) || Number(b.createdAt) || 0) - (Number(a.updatedAt) || Number(a.createdAt) || 0);
            });
    }

    // ---------- SCREEN LOADER ----------
    async function loadScreenData(screenId, opts) {
        const forceStatus = opts && opts.withStatus;
        const inChatScreen = (screenId === 'adminchat') || (screenId === 'goldreq' && Boolean(state.activeChatFriendId));
        const chatProtected = inChatScreen || isChatInputLocked();
        const silent = Boolean((opts && opts.silent) || chatProtected);
        if (!silent) {
            state.loading = true;
            state.lastError = '';
            renderPortalBody();
        }
        try {
            if (forceStatus) {
                state.backendStatus = await kvStatus();
            }
            if (screenId === 'shop') {
                await loadLimitedShop();
            } else if (screenId === 'goldreq') {
                await syncAndClaimInbox(false);
                await Promise.all([loadGoldRequests(), loadFriendsList({ onDemand: true })]);
                if (state.activeChatFriendId) {
                    await Promise.all([
                        fetchPresenceMap([state.activeChatFriendId], { onDemand: true }),
                        loadFriendChatHistory(state.activeChatFriendId, { silent: true })
                    ]);
                    startChatPolling();
                }
            } else if (screenId === 'adminchat') {
                await Promise.all([loadAdminProfile(), loadAdminChatHistory({ silent: true })]);
                startChatPolling();
            } else if (screenId === 'market') {
                await syncAndClaimInbox(false);
                await loadMarketplace();
            } else if (screenId === 'room') {
                await Promise.all([loadRoomInvites(), loadFriendsList({ onDemand: true })]);
                const savedRoom = state.activeRoomId || loadActiveRoomSession();
                if (savedRoom) {
                    state.activeRoomId = savedRoom;
                    await pollActiveRoomOnce(!silent);
                    if (state.activeRoomId) startRoomPolling();
                } else {
                    await loadRoomList();
                }
            } else if (screenId === 'events') {
                await loadLiveEvents();
            }
            state.lastError = '';
        } catch (err) {
            if (!silent) {
                state.lastError = (err && err.message) || 'Tidak dapat terhubung ke server Cloudflare Workers.';
            }
        } finally {
            if (!silent) {
                state.loading = false;
            }
            if (inChatScreen) {
                if (state.modalOpen) {
                    renderPortalHeader();
                    renderPortalMenu();
                }
                updateBadgeIndicators();
                updateChatViewIncremental(false);
            } else if (!isChatInputLocked()) {
                renderPortal();
            }
        }
    }

    function updateBadgeIndicators() {
        const goldReqCount = state.goldRequests ? state.goldRequests.length : 0;
        const roomInvCount = state.roomInvites ? state.roomInvites.length : 0;
        const friendUnreadTotal = Object.values(state.friendUnreadMap || {}).reduce((acc, v) => acc + Math.max(0, parseInt(v, 10) || 0), 0);
        const adminUnread = Math.max(0, parseInt(state.adminUnreadCount, 10) || 0);
        const totalBadge = goldReqCount + roomInvCount + friendUnreadTotal + adminUnread;
        const badgeEls = document.querySelectorAll('[data-alta-kv-badge]');
        badgeEls.forEach(el => {
            if (totalBadge > 0) {
                el.textContent = String(totalBadge);
                el.classList.remove('hidden');
            } else {
                el.classList.add('hidden');
            }
        });
        const grSubBadge = document.getElementById('fr-badge-goldreq');
        if (grSubBadge) {
            const grTotal = goldReqCount + friendUnreadTotal;
            if (grTotal > 0) {
                grSubBadge.textContent = String(grTotal);
                grSubBadge.classList.remove('hidden');
            } else {
                grSubBadge.classList.add('hidden');
            }
        }
        const admSubBadge = document.getElementById('fr-badge-adminchat');
        if (admSubBadge) {
            if (adminUnread > 0) {
                admSubBadge.textContent = String(adminUnread);
                admSubBadge.classList.remove('hidden');
            } else {
                admSubBadge.classList.add('hidden');
            }
        }
    }

    // ---------- STYLES & DOM SHELL ----------
    function ensureStylesInjected() {
        if (document.getElementById('alta-kv-portal-styles')) return;
        const style = document.createElement('style');
        style.id = 'alta-kv-portal-styles';
        style.textContent = `
            #alta-kv-portal {
                position: fixed;
                inset: 0;
                z-index: 65;
                background: rgba(2, 6, 16, 0.88);
                backdrop-filter: blur(8px);
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 12px;
                font-family: 'JetBrains Mono', ui-monospace, monospace;
            }
            #alta-kv-portal.hidden {
                display: none !important;
            }
            .akv-shell {
                position: relative;
                width: 100%;
                max-width: 520px;
                max-height: 92dvh;
                background: linear-gradient(175deg, #0b1120 0%, #070b14 100%);
                border: 1px solid rgba(245, 197, 66, 0.45);
                border-radius: 14px;
                box-shadow: 0 24px 60px rgba(0, 0, 0, 0.78), 0 0 28px rgba(34, 211, 238, 0.12);
                display: flex;
                flex-direction: column;
                overflow: hidden;
                color: #f1f5f9;
            }
            .akv-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                padding: 12px 14px;
                border-bottom: 1px solid rgba(148, 163, 184, 0.18);
                background: rgba(15, 23, 42, 0.72);
                flex-shrink: 0;
            }
            .akv-title-wrap {
                min-width: 0;
                flex: 1;
            }
            .akv-title {
                font-size: 14px;
                font-weight: 800;
                color: #fef3c7;
                letter-spacing: 0.04em;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .akv-sub {
                font-size: 11px;
                color: #94a3b8;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .akv-header-actions {
                display: flex;
                align-items: center;
                gap: 6px;
                flex-shrink: 0;
            }
            .akv-gold-readout {
                font-size: 12px;
                font-weight: 800;
                color: #fcd34d;
                background: rgba(69, 26, 3, 0.75);
                border: 1px solid rgba(251, 191, 36, 0.48);
                border-radius: 8px;
                padding: 6px 9px;
                font-variant-numeric: tabular-nums;
                white-space: nowrap;
            }
            .akv-icon-btn {
                min-width: 44px;
                min-height: 44px;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                border-radius: 10px;
                border: 1px solid rgba(148, 163, 184, 0.28);
                background: rgba(15, 23, 42, 0.9);
                color: #e2e8f0;
                font-size: 17px;
                cursor: pointer;
                position: relative;
                touch-action: manipulation;
                transition: background 0.15s ease, border-color 0.15s ease;
            }
            .akv-icon-btn:hover {
                border-color: rgba(251, 191, 36, 0.65);
                background: rgba(30, 41, 59, 0.95);
            }
            .akv-gear-dot {
                position: absolute;
                top: 6px;
                right: 6px;
                width: 8px;
                height: 8px;
                border-radius: 999px;
                background: #f59e0b;
                border: 1px solid #090d16;
            }
            .akv-menu-popover {
                position: absolute;
                top: 64px;
                right: 12px;
                width: min(300px, calc(100% - 24px));
                max-height: calc(92dvh - 82px);
                overflow-y: auto;
                background: #0f172a;
                border: 1px solid rgba(251, 191, 36, 0.55);
                border-radius: 12px;
                box-shadow: 0 20px 44px rgba(0, 0, 0, 0.85);
                padding: 8px;
                z-index: 20;
            }
            .akv-menu-popover.hidden {
                display: none !important;
            }
            .akv-menu-section {
                font-size: 10px;
                font-weight: 800;
                color: #94a3b8;
                letter-spacing: 0.1em;
                text-transform: uppercase;
                padding: 6px 8px 4px;
            }
            .akv-menu-item {
                width: 100%;
                min-height: 44px;
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                padding: 8px 10px;
                border-radius: 8px;
                border: 1px solid transparent;
                background: transparent;
                color: #e2e8f0;
                font-size: 12px;
                font-weight: 700;
                text-align: left;
                cursor: pointer;
                touch-action: manipulation;
            }
            .akv-menu-item:hover {
                background: rgba(30, 41, 59, 0.85);
            }
            .akv-menu-item.is-active {
                background: rgba(245, 158, 11, 0.16);
                border-color: rgba(251, 191, 36, 0.55);
                color: #fef3c7;
            }
            .akv-menu-sep {
                height: 1px;
                background: rgba(148, 163, 184, 0.16);
                margin: 6px 4px;
            }
            .akv-body {
                padding: 14px;
                overflow-y: auto;
                flex: 1;
                display: flex;
                flex-direction: column;
                gap: 12px;
            }
            .akv-card {
                background: rgba(15, 23, 42, 0.82);
                border: 1px solid rgba(148, 163, 184, 0.22);
                border-radius: 10px;
                padding: 12px;
                display: flex;
                flex-direction: column;
                gap: 8px;
            }
            .akv-seg {
                display: grid;
                grid-template-columns: 1fr 1fr;
                gap: 6px;
                background: rgba(2, 6, 23, 0.85);
                padding: 4px;
                border-radius: 10px;
                border: 1px solid rgba(148, 163, 184, 0.18);
            }
            .akv-seg-btn {
                min-height: 44px;
                border-radius: 8px;
                font-size: 12px;
                font-weight: 700;
                color: #94a3b8;
                background: transparent;
                border: 1px solid transparent;
                cursor: pointer;
            }
            .akv-seg-btn.is-active {
                background: rgba(245, 158, 11, 0.2);
                border-color: rgba(251, 191, 36, 0.55);
                color: #fef3c7;
            }
            .akv-input, .akv-select {
                width: 100%;
                min-height: 44px;
                background: #020617;
                border: 1px solid rgba(148, 163, 184, 0.3);
                border-radius: 8px;
                padding: 10px 12px;
                color: #f8fafc;
                font-size: 13px;
                outline: none;
            }
            .akv-input:focus, .akv-select:focus {
                border-color: #22d3ee;
            }
            .akv-btn {
                min-height: 44px;
                padding: 10px 14px;
                border-radius: 8px;
                font-size: 12px;
                font-weight: 800;
                cursor: pointer;
                border: 1px solid rgba(148, 163, 184, 0.32);
                background: rgba(30, 41, 59, 0.9);
                color: #f1f5f9;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                gap: 6px;
                touch-action: manipulation;
            }
            .akv-btn:disabled {
                opacity: 0.45;
                cursor: not-allowed;
            }
            .akv-btn-gold {
                background: linear-gradient(135deg, #d97706 0%, #b45309 100%);
                border-color: #fbbf24;
                color: #fffbeb;
            }
            .akv-btn-emerald {
                background: rgba(6, 78, 59, 0.85);
                border-color: rgba(52, 211, 153, 0.6);
                color: #d1fae5;
            }
            .akv-btn-rose {
                background: rgba(136, 19, 55, 0.65);
                border-color: rgba(251, 113, 133, 0.55);
                color: #ffe4e6;
            }
            .akv-btn-cyan {
                background: rgba(8, 51, 68, 0.85);
                border-color: rgba(34, 211, 238, 0.55);
                color: #cffafe;
            }
            .akv-row-between {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
            }
            .akv-empty {
                text-align: center;
                padding: 24px 12px;
                color: #94a3b8;
                font-size: 12px;
            }
            .akv-num {
                font-variant-numeric: tabular-nums;
            }
            .akv-label {
                font-size: 11px;
                font-weight: 700;
                color: #94a3b8;
                margin-bottom: 4px;
                display: block;
            }
            .akv-admin-card {
                background: linear-gradient(135deg, rgba(15, 23, 42, 0.96) 0%, rgba(28, 25, 23, 0.94) 100%);
                border: 1px solid rgba(251, 191, 36, 0.48);
                border-radius: 12px;
                padding: 12px;
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 10px;
            }
            .akv-friend-card {
                background: linear-gradient(160deg, rgba(11, 20, 38, 0.94) 0%, rgba(7, 13, 25, 0.98) 100%);
                border: 1px solid rgba(34, 211, 238, 0.25);
                border-radius: 12px;
                padding: 12px;
                display: flex;
                flex-direction: column;
                gap: 10px;
                transition: border-color 0.16s ease;
            }
            .akv-friend-card.is-online {
                border-color: rgba(52, 211, 153, 0.42);
            }
            .akv-avatar {
                width: 42px;
                height: 42px;
                border-radius: 11px;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                font-weight: 900;
                font-size: 13px;
                letter-spacing: 0.04em;
                flex-shrink: 0;
                position: relative;
                background: linear-gradient(145deg, rgba(14, 116, 144, 0.45), rgba(15, 23, 42, 0.95));
                border: 1px solid rgba(34, 211, 238, 0.45);
                color: #cffafe;
            }
            .akv-avatar.is-admin {
                background: linear-gradient(145deg, rgba(180, 83, 9, 0.55), rgba(30, 27, 20, 0.95));
                border-color: rgba(251, 191, 36, 0.65);
                color: #fef3c7;
            }
            .akv-status-dot {
                display: inline-block;
                width: 8px;
                height: 8px;
                border-radius: 999px;
                flex-shrink: 0;
            }
            .akv-avatar-dot {
                position: absolute;
                right: -3px;
                bottom: -3px;
                width: 11px;
                height: 11px;
                border-radius: 999px;
                border: 2px solid #070d19;
            }
            .akv-friend-actions {
                display: grid;
                grid-template-columns: 1fr 1fr auto;
                gap: 6px;
            }
            @media (max-width: 360px) {
                .akv-friend-actions {
                    grid-template-columns: 1fr 1fr;
                }
            }
            .akv-chat-shell {
                background: rgba(8, 14, 28, 0.94);
                border: 1px solid rgba(34, 211, 238, 0.3);
                border-radius: 12px;
                overflow: hidden;
                display: flex;
                flex-direction: column;
            }
            .akv-chat-head {
                padding: 10px 12px;
                background: rgba(15, 23, 42, 0.88);
                border-bottom: 1px solid rgba(148, 163, 184, 0.18);
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
            }
            .akv-chat-scroll {
                height: 290px;
                max-height: 48dvh;
                overflow-y: auto;
                padding: 12px;
                display: flex;
                flex-direction: column;
                gap: 8px;
                background: rgba(2, 6, 23, 0.65);
            }
            .akv-msg-row {
                display: flex;
                flex-direction: column;
                max-width: 84%;
            }
            .akv-msg-row.is-me {
                align-self: flex-end;
                align-items: flex-end;
            }
            .akv-msg-row.is-other {
                align-self: flex-start;
                align-items: flex-start;
            }
            .akv-msg-bubble {
                padding: 8px 11px;
                border-radius: 11px;
                font-size: 12px;
                line-height: 1.45;
                word-break: break-word;
            }
            .akv-msg-row.is-me .akv-msg-bubble {
                background: rgba(8, 51, 68, 0.92);
                border: 1px solid rgba(34, 211, 238, 0.45);
                color: #ecfeff;
                border-bottom-right-radius: 3px;
            }
            .akv-msg-row.is-other .akv-msg-bubble {
                background: rgba(30, 41, 59, 0.92);
                border: 1px solid rgba(148, 163, 184, 0.28);
                color: #f1f5f9;
                border-bottom-left-radius: 3px;
            }
            .akv-msg-row.is-admin-msg .akv-msg-bubble {
                background: rgba(69, 26, 3, 0.85);
                border: 1px solid rgba(251, 191, 36, 0.52);
                color: #fef3c7;
                border-bottom-left-radius: 3px;
            }
            .akv-msg-meta {
                font-size: 10px;
                color: #94a3b8;
                margin-top: 2px;
                font-variant-numeric: tabular-nums;
            }
            .akv-chat-chips {
                display: flex;
                flex-wrap: wrap;
                gap: 6px;
                padding: 8px 10px;
                border-top: 1px solid rgba(148, 163, 184, 0.14);
                background: rgba(15, 23, 42, 0.55);
            }
            .akv-chip-btn {
                min-height: 32px;
                padding: 4px 10px;
                border-radius: 8px;
                font-size: 11px;
                font-weight: 700;
                border: 1px solid rgba(34, 211, 238, 0.35);
                background: rgba(8, 51, 68, 0.55);
                color: #cffafe;
                cursor: pointer;
            }
            .akv-chip-btn.is-selected {
                border-color: #fbbf24;
                background: rgba(180, 83, 9, 0.45);
                color: #fef3c7;
            }
            .akv-chat-compose {
                display: flex;
                gap: 8px;
                padding: 10px;
                border-top: 1px solid rgba(148, 163, 184, 0.18);
                background: rgba(15, 23, 42, 0.9);
            }
        `;
        document.head.appendChild(style);
    }

    function ensureModalMounted() {
        ensureStylesInjected();
        let root = document.getElementById('alta-kv-portal');
        if (root) return root;

        root = document.createElement('div');
        root.id = 'alta-kv-portal';
        root.className = 'hidden';
        root.setAttribute('role', 'dialog');
        root.setAttribute('aria-modal', 'true');
        root.innerHTML = `
            <div class="akv-shell" id="akv-shell">
                <header class="akv-header">
                    <div class="akv-title-wrap">
                        <div class="akv-title" id="akv-hdr-title">🤝 Sosial ALTA</div>
                        <div class="akv-sub" id="akv-hdr-sub">ID: -</div>
                    </div>
                    <div class="akv-header-actions">
                        <div class="akv-gold-readout" id="akv-hdr-gold">🪙 0</div>
                        <button type="button" id="akv-btn-gear" class="akv-icon-btn" aria-label="Menu dan Pengaturan" aria-expanded="false" title="Menu & Pengaturan">
                            <span>⚙️</span>
                            <span class="akv-gear-dot hidden" data-alta-kv-badge></span>
                        </button>
                        <button type="button" id="akv-btn-close" class="akv-icon-btn" aria-label="Tutup" title="Tutup">✕</button>
                    </div>
                </header>
                <nav id="akv-menu-popover" class="akv-menu-popover hidden" aria-label="Navigasi Fitur & Pengaturan"></nav>
                <div id="akv-body" class="akv-body"></div>
            </div>
        `;
        document.body.appendChild(root);

        root.addEventListener('click', (e) => {
            if (e.target === root) closePortal();
        });
        document.getElementById('akv-btn-close').addEventListener('click', () => closePortal());
        document.getElementById('akv-btn-gear').addEventListener('click', (e) => {
            e.stopPropagation();
            state.menuOpen = !state.menuOpen;
            renderPortalMenu();
        });
        document.getElementById('akv-shell').addEventListener('click', (e) => {
            const pop = document.getElementById('akv-menu-popover');
            const gear = document.getElementById('akv-btn-gear');
            if (state.menuOpen && pop && !pop.contains(e.target) && gear && !gear.contains(e.target)) {
                state.menuOpen = false;
                renderPortalMenu();
            }
        });
        return root;
    }

    // ---------- RENDERING ----------
    function renderPortalHeader() {
        const meta = SCREEN_META[state.activeScreen] || SCREEN_META.shop;
        const snap = getPlayerSnapshot();
        const titleEl = document.getElementById('akv-hdr-title');
        const subEl = document.getElementById('akv-hdr-sub');
        const goldEl = document.getElementById('akv-hdr-gold');
        if (titleEl) titleEl.textContent = `${meta.icon} ${meta.label}`;
        if (subEl) subEl.textContent = `${snap.name} • ${snap.accountId}`;
        if (goldEl) goldEl.textContent = `🪙 ${formatNumber(snap.gold)}`;
        updateBadgeIndicators();
    }

    function renderPortalMenu() {
        const pop = document.getElementById('akv-menu-popover');
        const gear = document.getElementById('akv-btn-gear');
        if (!pop || !gear) return;
        gear.setAttribute('aria-expanded', state.menuOpen ? 'true' : 'false');
        if (!state.menuOpen) {
            pop.classList.add('hidden');
            return;
        }
        pop.classList.remove('hidden');
        const snap = getPlayerSnapshot();
        const reqBadge = state.goldRequests.length > 0
            ? `<span style="background:#f59e0b;color:#090d16;border-radius:999px;padding:1px 7px;font-size:10px;font-weight:900;">${state.goldRequests.length}</span>`
            : '';
        const admBadge = state.adminUnreadCount > 0
            ? `<span style="background:#f59e0b;color:#090d16;border-radius:999px;padding:1px 7px;font-size:10px;font-weight:900;">${state.adminUnreadCount}</span>`
            : '';

        const navOrder = ['goldreq', 'adminchat', 'market', 'room', 'events'];
        const navHtml = navOrder.map(k => {
            const m = SCREEN_META[k];
            const active = state.activeScreen === k ? ' is-active' : '';
            const extra = k === 'goldreq' ? reqBadge : (k === 'adminchat' ? admBadge : '');
            return `<button type="button" class="akv-menu-item${active}" data-akv-nav="${k}">
                <span>${m.icon} ${escapeHtml(m.label)}</span>
                ${extra}
            </button>`;
        }).join('');

        const connTxt = state.backendStatus && state.backendStatus.connected
            ? '<span style="color:#34d399;font-size:11px;">Online</span>'
            : '<span style="color:#94a3b8;font-size:11px;">Cek</span>';

        pop.innerHTML = `
            <div class="akv-menu-section">Pilih Fitur (1 Layar)</div>
            ${navHtml}
            <div class="akv-menu-sep"></div>
            <div class="akv-menu-section">Pengaturan Sekunder</div>
            <button type="button" class="akv-menu-item" data-akv-action="sync">
                <span>🔄 Segarkan &amp; Klaim Inbox</span>
            </button>
            <button type="button" class="akv-menu-item" data-akv-action="status">
                <span>📡 Status Server Workers</span>
                ${connTxt}
            </button>
            <button type="button" class="akv-menu-item" data-akv-action="copyid">
                <span>📋 Salin ID (${escapeHtml(snap.accountId)})</span>
            </button>
            <button type="button" class="akv-menu-item" data-akv-action="toggle-ended">
                <span>👁️ Event Selesai: ${state.showEndedEvents ? 'Tampil' : 'Sembunyi'}</span>
            </button>
        `;

        pop.querySelectorAll('[data-akv-nav]').forEach(btn => {
            btn.addEventListener('click', () => {
                const target = btn.getAttribute('data-akv-nav');
                switchScreen(target);
            });
        });
        pop.querySelectorAll('[data-akv-action]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const act = btn.getAttribute('data-akv-action');
                state.menuOpen = false;
                renderPortalMenu();
                if (act === 'sync') {
                    await syncAndClaimInbox(true);
                    await loadScreenData(state.activeScreen);
                } else if (act === 'status') {
                    try {
                        const st = await kvStatus();
                        state.backendStatus = st;
                        safeToast(st && st.connected ? '✓ Cloudflare Workers terhubung!' : 'Server merespons tanpa status aktif.', !(st && st.connected));
                    } catch (e) {
                        safeToast('Gagal menghubungi Cloudflare Workers.', true);
                    }
                    renderPortalMenu();
                } else if (act === 'copyid') {
                    try {
                        await navigator.clipboard.writeText(snap.accountId);
                        safeToast(`✓ ID ${snap.accountId} disalin!`);
                    } catch (e) {
                        safeToast(`ID Akun Anda: ${snap.accountId}`);
                    }
                } else if (act === 'toggle-ended') {
                    state.showEndedEvents = !state.showEndedEvents;
                    savePrefs();
                    renderPortalBody();
                }
            });
        });
    }

    function renderShopScreen(body) {
        body.innerHTML = `
            <div class="akv-card akv-empty" style="gap:10px;">
                <div style="font-size:13px;font-weight:800;color:#fde68a;">🛒 Toko Resmi Kini Terpadu di Pasar &rarr; Toko</div>
                <div style="font-size:11px;color:#cbd5e1;">Semua item katalog resmi dan item terbatas kini ditampilkan langsung dalam satu etalase di Pasar &rarr; Toko.</div>
                <button type="button" id="akv-go-main-toko" class="akv-btn akv-btn-gold">🛒 Buka Pasar &rarr; Toko</button>
            </div>
        `;
        const goBtn = document.getElementById('akv-go-main-toko');
        if (goBtn) {
            goBtn.addEventListener('click', () => {
                closePortal();
                if (typeof globalScope.selectScreenFromDropdown === 'function') {
                    globalScope.selectScreenFromDropdown('menara:toko:shop');
                } else if (typeof globalScope.switchView === 'function') {
                    globalScope.switchView('toko');
                }
            });
        }
        return;
    }

    function __unusedShopTail() {}

    function buildAdminSummaryCardHtml() {
        const adm = getAdminPresenceMeta();
        const unread = Math.max(0, parseInt(state.adminUnreadCount, 10) || 0);
        const unreadBadge = unread > 0
            ? `<span style="background:#f59e0b;color:#090d16;border-radius:999px;padding:1px 6px;font-size:10px;font-weight:900;">${unread}</span>`
            : '';
        return `
            <div class="akv-admin-card">
                <div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1;">
                    <div class="akv-avatar is-admin">
                        <span>GM</span>
                        <span class="akv-avatar-dot" style="background:${adm.dotColor};${adm.online ? 'box-shadow:0 0 8px #22c55e;' : ''}"></span>
                    </div>
                    <div style="min-width:0;">
                        <div style="font-size:13px;font-weight:800;color:#fef3c7;word-break:break-word;">${escapeHtml(adm.adminName)}</div>
                        <div style="font-size:11px;color:#cbd5e1;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                            <span>${escapeHtml(adm.adminTitle)}</span>
                            <span aria-hidden="true">·</span>
                            <span style="display:inline-flex;align-items:center;gap:4px;color:${adm.color};font-weight:700;">
                                <span class="akv-status-dot" style="background:${adm.dotColor};${adm.online ? 'box-shadow:0 0 6px #22c55e;' : ''}"></span>
                                ${escapeHtml(adm.label)}
                            </span>
                        </div>
                    </div>
                </div>
                <button type="button" id="akv-btn-open-adminchat" class="akv-btn akv-btn-gold" style="min-height:42px;padding:8px 12px;flex-shrink:0;">
                    <span>💬 Chat Admin</span>${unreadBadge}
                </button>
            </div>
        `;
    }

    function renderMessagesHtml(msgs, myId, isAdminThread) {
        if (!Array.isArray(msgs) || msgs.length === 0) {
            return `<div class="akv-empty" style="margin:auto;">${isAdminThread ? 'Belum ada pesan dengan Admin. Pilih tag di bawah atau tulis pesan Anda.' : 'Belum ada riwayat chat. Kirim sapaan pertama ke teman Anda!'}</div>`;
        }
        return msgs.map(m => {
            const isMe = isAdminThread
                ? (m.senderRole !== 'admin')
                : (normalizeAccountId(m.fromId) === myId);
            const rowClass = isMe ? 'is-me' : (isAdminThread ? 'is-other is-admin-msg' : 'is-other');
            const senderLbl = isMe
                ? 'Anda'
                : escapeHtml(m.senderName || m.fromName || (isAdminThread ? getAdminPresenceMeta().adminName : m.fromId || 'Teman'));
            const tagPrefix = (isAdminThread && m.tag)
                ? `<div style="font-size:10px;font-weight:800;color:#fbbf24;margin-bottom:2px;">[${escapeHtml(m.tag)}]</div>`
                : '';
            return `
                <div class="akv-msg-row ${rowClass}">
                    <div class="akv-msg-bubble">
                        ${tagPrefix}
                        <div>${escapeHtml(m.text || '')}</div>
                    </div>
                    <div class="akv-msg-meta">${senderLbl} · ${escapeHtml(formatClockTime(m.createdAt) || formatTimeAgo(m.createdAt))}</div>
                </div>
            `;
        }).join('');
    }

    function getActiveChatKey() {
        if (state.activeScreen === 'adminchat') return 'admin';
        if (state.activeScreen === 'goldreq' && state.activeChatFriendId) return state.activeChatFriendId;
        return '';
    }

    function getChatContainers(targetBody) {
        if (targetBody) return [targetBody];
        const list = [];
        if (typeof document === 'undefined') return list;
        const modalBody = document.getElementById('akv-body');
        if (modalBody && state.modalOpen) list.push(modalBody);
        if (state.inlineContainerId) {
            const inlineBody = document.getElementById(state.inlineContainerId);
            if (inlineBody && !list.includes(inlineBody)) list.push(inlineBody);
        }
        return list;
    }

    function saveActiveChatDraft(targetBody) {
        const containers = getChatContainers(targetBody);
        containers.forEach(root => {
            if (!root || typeof root.querySelector !== 'function') return;
            const shell = root.querySelector('[data-chat-shell]');
            const shellKey = shell ? String(shell.getAttribute('data-chat-shell') || '') : getActiveChatKey();
            if (!shellKey) return;
            const inp = (shell || root).querySelector('[data-chat-input="1"], #akv-chat-input');
            if (inp && typeof inp.value === 'string') {
                state.drafts[shellKey] = inp.value;
            }
        });
    }

    function isChatInputLocked(targetBody) {
        const doc = typeof document !== 'undefined' ? document : null;
        const activeEl = doc ? doc.activeElement : null;
        const activeKey = getActiveChatKey();
        const containers = getChatContainers(targetBody);
        for (let i = 0; i < containers.length; i++) {
            const root = containers[i];
            if (!root || typeof root.querySelector !== 'function') continue;
            const shell = root.querySelector('[data-chat-shell]');
            if (!shell) continue;
            const shellKey = String(shell.getAttribute('data-chat-shell') || '');
            if (!shellKey) continue;
            if (shellKey !== activeKey) continue;
            const inp = shell.querySelector('[data-chat-input="1"], #akv-chat-input');
            if (!inp) continue;
            if (activeEl && activeEl === inp) return true;
            if (String(inp.value || '').trim() !== '') return true;
            if (String(state.drafts[shellKey] || '').trim() !== '') return true;
        }
        return false;
    }

    function isMatchingChatShellMounted(body) {
        if (!body || typeof body.querySelector !== 'function') return false;
        const chatKey = getActiveChatKey();
        if (!chatKey) return false;
        const shell = body.querySelector('[data-chat-shell]');
        if (!shell) return false;
        if (shell.getAttribute('data-chat-shell') !== chatKey) return false;
        const msgId = chatKey === 'admin' ? '#adminChatMessages' : '#friendChatMessages';
        return Boolean(shell.querySelector(msgId) && shell.querySelector('[data-chat-input="1"], #akv-chat-input'));
    }

    function getChatMessageDigest(msgs) {
        const list = Array.isArray(msgs) ? msgs : [];
        const last = list.length > 0 ? list[list.length - 1] : null;
        const lastToken = last ? String(last.id || last.createdAt || '') : 'empty';
        return list.length + ':' + lastToken;
    }

    function updateChatViewIncremental(forceScrollBottom, targetBody) {
        const snap = getPlayerSnapshot();
        const isAdminThread = state.activeScreen === 'adminchat';
        const msgs = isAdminThread ? state.adminChatMessages : state.friendChatMessages;
        const digest = getChatMessageDigest(msgs);
        const containers = getChatContainers(targetBody);

        containers.forEach(root => {
            if (!root || typeof root.querySelector !== 'function') return;
            const msgBox = root.querySelector(isAdminThread ? '#adminChatMessages' : '#friendChatMessages');
            if (!msgBox) return;

            const currentDomDigest = msgBox.getAttribute('data-chat-digest') || '';
            const prevScrollTop = msgBox.scrollTop;
            const prevScrollDiff = msgBox.scrollHeight - prevScrollTop - msgBox.clientHeight;
            const wasNearBottom = forceScrollBottom === true || prevScrollDiff <= 56;

            if (digest !== currentDomDigest) {
                msgBox.innerHTML = renderMessagesHtml(msgs, snap.accountId, isAdminThread);
                msgBox.setAttribute('data-chat-digest', digest);
                if (isAdminThread) state.lastAdminChatDigest = digest;
                else state.lastChatDigest = digest;
                if (forceScrollBottom === true || wasNearBottom) {
                    msgBox.scrollTop = msgBox.scrollHeight;
                } else {
                    msgBox.scrollTop = prevScrollTop;
                }
            } else if (forceScrollBottom === true) {
                msgBox.scrollTop = msgBox.scrollHeight;
            }

            const statusEl = root.querySelector('#akv-chat-status-line');
            if (statusEl) {
                if (isAdminThread) {
                    const adm = getAdminPresenceMeta();
                    statusEl.innerHTML = `<span class="akv-status-dot" style="background:${adm.dotColor};${adm.online ? 'box-shadow:0 0 6px #22c55e;' : ''}"></span> <span style="color:${adm.color};font-weight:700;">${escapeHtml(adm.label)}</span> · ${escapeHtml(adm.adminTitle)}`;
                    const nameEl = root.querySelector('#akv-chat-peer-name');
                    if (nameEl) nameEl.textContent = adm.adminName;
                } else if (state.activeChatFriendId) {
                    const fObj = state.friends.find(x => x.id === state.activeChatFriendId) || { id: state.activeChatFriendId };
                    const fm = getFriendLiveMeta(fObj);
                    statusEl.innerHTML = `<span class="akv-status-dot" style="background:${fm.presMeta.dotColor};${fm.presMeta.online ? 'box-shadow:0 0 6px #22c55e;' : ''}"></span> <span style="color:${fm.presMeta.color};font-weight:700;">${escapeHtml(fm.presMeta.label)}</span> · Lv.${fm.level} ${escapeHtml(fm.job)} · ${escapeHtml(fm.id)}`;
                    const nameEl = root.querySelector('#akv-chat-peer-name');
                    if (nameEl) nameEl.textContent = fm.name;
                }
            }
        });
    }

    function renderFriendChatRoom(body) {
        const snap = getPlayerSnapshot();
        const friendObj = state.friends.find(x => x.id === state.activeChatFriendId) || { id: state.activeChatFriendId, name: state.activeChatFriendId };
        const fm = getFriendLiveMeta(friendObj);
        const shellKey = fm.id;

        if (isMatchingChatShellMounted(body)) {
            updateChatViewIncremental(false, body);
            return;
        }

        const msgHtml = renderMessagesHtml(state.friendChatMessages, snap.accountId, false);
        const digest = getChatMessageDigest(state.friendChatMessages);
        state.lastChatDigest = digest;

        body.innerHTML = `
            <div class="akv-chat-shell" data-chat-shell="${escapeHtml(shellKey)}">
                <div class="akv-chat-head">
                    <div style="display:flex;align-items:center;gap:9px;min-width:0;flex:1;">
                        <button type="button" id="akv-chat-back" class="akv-btn" style="min-height:40px;min-width:40px;padding:6px 10px;">←</button>
                        <div class="akv-avatar" style="width:38px;height:38px;">
                            <span>${escapeHtml(getAvatarInitials(fm.name, fm.id))}</span>
                            <span class="akv-avatar-dot" style="background:${fm.presMeta.dotColor};"></span>
                        </div>
                        <div style="min-width:0;">
                            <div id="akv-chat-peer-name" style="font-size:13px;font-weight:800;color:#fef3c7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(fm.name)}</div>
                            <div id="akv-chat-status-line" style="font-size:11px;color:#94a3b8;display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                                <span class="akv-status-dot" style="background:${fm.presMeta.dotColor};${fm.presMeta.online ? 'box-shadow:0 0 6px #22c55e;' : ''}"></span>
                                <span style="color:${fm.presMeta.color};font-weight:700;">${escapeHtml(fm.presMeta.label)}</span>
                                <span>· Lv.${fm.level} ${escapeHtml(fm.job)} · ${escapeHtml(fm.id)}</span>
                            </div>
                        </div>
                    </div>
                </div>
                <div id="friendChatMessages" class="akv-chat-scroll" data-chat-digest="${escapeHtml(digest)}">${msgHtml}</div>
                <div class="akv-chat-chips">
                    <button type="button" class="akv-chip-btn" data-fchat-quick="invite">[Ajak Mabar Room]</button>
                    <button type="button" class="akv-chip-btn" data-fchat-quick="gold">[Minta Gold]</button>
                    <button type="button" class="akv-chip-btn" data-fchat-quick="halo">[Halo!]</button>
                </div>
                <div class="akv-chat-compose">
                    <input id="akv-chat-input" data-chat-input="1" type="text" maxlength="500" class="akv-input" style="flex:1;min-height:44px;font-size:14px;" placeholder="Tulis pesan ke ${escapeHtml(fm.name)}..." autocomplete="off">
                    <button type="button" id="akv-chat-send" class="akv-btn akv-btn-gold" style="min-height:44px;padding:8px 14px;">Kirim</button>
                </div>
            </div>
        `;

        const msgBox = body.querySelector('#friendChatMessages');
        if (msgBox) msgBox.scrollTop = msgBox.scrollHeight;

        const inp = body.querySelector('#akv-chat-input');
        const sendBtn = body.querySelector('#akv-chat-send');
        if (inp) {
            const savedDraft = String(state.drafts[shellKey] || '');
            if (savedDraft) inp.value = savedDraft;
            inp.addEventListener('input', () => {
                state.drafts[shellKey] = inp.value;
            });
        }

        const backBtn = body.querySelector('#akv-chat-back');
        if (backBtn) {
            backBtn.addEventListener('click', () => {
                saveActiveChatDraft(body);
                state.activeChatFriendId = '';
                stopChatPolling();
                renderPortalBody();
            });
        }

        const handleSend = async () => {
            if (!inp || state.chatSending) return;
            const val = inp.value.trim();
            if (!val) return;
            state.drafts[shellKey] = inp.value;
            if (sendBtn) sendBtn.disabled = true;
            const sentOk = await sendFriendChatMessage(fm.id, val, 'text');
            if (sendBtn) sendBtn.disabled = false;
            if (sentOk) {
                inp.value = '';
                delete state.drafts[shellKey];
            }
        };
        if (sendBtn) sendBtn.addEventListener('click', handleSend);
        if (inp) {
            inp.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                }
            });
        }

        body.querySelectorAll('[data-fchat-quick]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const mode = btn.getAttribute('data-fchat-quick');
                if (mode === 'halo') {
                    await sendFriendChatMessage(fm.id, `Halo ${fm.name}! Ayo lanjut petualangan di Menara ALTA!`, 'text');
                } else if (mode === 'invite') {
                    const rCode = state.activeRoomId || '';
                    const msgTxt = rCode
                        ? `Ayo mabar bareng di Room Live [${rCode}]!`
                        : 'Ayo mabar Room Live bareng sekarang! Buka tab Room Live ya.';
                    await sendFriendChatMessage(fm.id, msgTxt, 'room_invite', rCode);
                } else if (mode === 'gold') {
                    saveActiveChatDraft(body);
                    state.activeChatFriendId = '';
                    stopChatPolling();
                    state.goldReqSubTab = 'send';
                    renderPortalBody();
                    const reqInp = document.getElementById('akv-req-friend-id');
                    if (reqInp) reqInp.value = fm.id;
                }
            });
        });
    }

    function renderAdminChatScreen(body) {
        const snap = getPlayerSnapshot();
        const adm = getAdminPresenceMeta();

        if (isMatchingChatShellMounted(body)) {
            body.querySelectorAll('[data-adm-tag]').forEach(b => {
                b.classList.toggle('is-selected', b.getAttribute('data-adm-tag') === state.adminChatTag);
            });
            const inpEl = body.querySelector('#akv-chat-input');
            if (inpEl) {
                inpEl.placeholder = state.adminChatTag ? `Tulis detail ${state.adminChatTag}...` : 'Tulis pesan ke Admin ALTA...';
            }
            updateChatViewIncremental(false, body);
            return;
        }

        const msgHtml = renderMessagesHtml(state.adminChatMessages, snap.accountId, true);
        const digest = getChatMessageDigest(state.adminChatMessages);
        state.lastAdminChatDigest = digest;

        const tags = ['Request Item', 'Request Skill', 'Request Gold', 'Lapor Bug'];
        body.innerHTML = `
            <div class="akv-chat-shell" data-chat-shell="admin">
                <div class="akv-chat-head">
                    <div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1;">
                        <div class="akv-avatar is-admin" style="width:40px;height:40px;">
                            <span>GM</span>
                            <span class="akv-avatar-dot" style="background:${adm.dotColor};${adm.online ? 'box-shadow:0 0 8px #22c55e;' : ''}"></span>
                        </div>
                        <div style="min-width:0;">
                            <div id="akv-chat-peer-name" style="font-size:13px;font-weight:800;color:#fef3c7;">${escapeHtml(adm.adminName)}</div>
                            <div id="akv-chat-status-line" style="font-size:11px;color:#94a3b8;display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                                <span class="akv-status-dot" style="background:${adm.dotColor};${adm.online ? 'box-shadow:0 0 6px #22c55e;' : ''}"></span>
                                <span style="color:${adm.color};font-weight:700;">${escapeHtml(adm.label)}</span>
                                <span>· ${escapeHtml(adm.adminTitle)}</span>
                            </div>
                        </div>
                    </div>
                    <button type="button" id="akv-admchat-refresh" class="akv-btn" style="min-height:40px;min-width:40px;padding:6px 10px;">🔄</button>
                </div>
                <div style="padding:7px 12px;background:rgba(15,23,42,0.7);border-bottom:1px solid rgba(148,163,184,0.14);font-size:11px;color:#cbd5e1;">
                    Info terlampir otomatis: <strong style="color:#fcd34d;">${escapeHtml(snap.name)}</strong> (${escapeHtml(snap.accountId)} · Lv.${snap.level} ${escapeHtml(snap.job)})
                </div>
                <div id="adminChatMessages" class="akv-chat-scroll" data-chat-digest="${escapeHtml(digest)}">${msgHtml}</div>
                <div class="akv-chat-chips">
                    ${tags.map(t => `<button type="button" class="akv-chip-btn ${state.adminChatTag === t ? 'is-selected' : ''}" data-adm-tag="${escapeHtml(t)}">[${escapeHtml(t)}]</button>`).join('')}
                </div>
                <div class="akv-chat-compose">
                    <input id="akv-chat-input" data-chat-input="1" type="text" maxlength="800" class="akv-input" style="flex:1;min-height:44px;font-size:14px;" placeholder="${state.adminChatTag ? `Tulis detail ${escapeHtml(state.adminChatTag)}...` : 'Tulis pesan ke Admin ALTA...'}" autocomplete="off">
                    <button type="button" id="akv-chat-send" class="akv-btn akv-btn-gold" style="min-height:44px;padding:8px 14px;">Kirim</button>
                </div>
            </div>
        `;

        const msgBox = body.querySelector('#adminChatMessages');
        if (msgBox) msgBox.scrollTop = msgBox.scrollHeight;

        const refBtn = body.querySelector('#akv-admchat-refresh');
        if (refBtn) refBtn.addEventListener('click', () => pollActiveChatOnce());

        const inp = body.querySelector('#akv-chat-input');
        const sendBtn = body.querySelector('#akv-chat-send');
        if (inp) {
            const savedDraft = String(state.drafts.admin || '');
            if (savedDraft) inp.value = savedDraft;
            inp.addEventListener('input', () => {
                state.drafts.admin = inp.value;
            });
        }

        body.querySelectorAll('[data-adm-tag]').forEach(btn => {
            btn.addEventListener('click', () => {
                const tag = btn.getAttribute('data-adm-tag');
                state.adminChatTag = (state.adminChatTag === tag) ? '' : tag;
                body.querySelectorAll('[data-adm-tag]').forEach(b => b.classList.toggle('is-selected', b.getAttribute('data-adm-tag') === state.adminChatTag));
                const inpEl = body.querySelector('#akv-chat-input');
                if (inpEl) {
                    inpEl.placeholder = state.adminChatTag ? `Tulis detail ${state.adminChatTag}...` : 'Tulis pesan ke Admin ALTA...';
                    inpEl.focus();
                }
            });
        });

        const handleSend = async () => {
            if (!inp || state.chatSending) return;
            const val = inp.value.trim();
            if (!val) return;
            state.drafts.admin = inp.value;
            if (sendBtn) sendBtn.disabled = true;
            const sentOk = await sendAdminChatMessage(val, state.adminChatTag);
            if (sendBtn) sendBtn.disabled = false;
            if (sentOk) {
                inp.value = '';
                delete state.drafts.admin;
                body.querySelectorAll('[data-adm-tag]').forEach(b => b.classList.remove('is-selected'));
                inp.placeholder = 'Tulis pesan ke Admin ALTA...';
            }
        };
        if (sendBtn) sendBtn.addEventListener('click', handleSend);
        if (inp) {
            inp.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                }
            });
        }
    }

    async function openFriendChat(friendIdRaw) {
        const friendId = normalizeAccountId(friendIdRaw);
        if (!isValidTargetAccountId(friendId)) return;
        saveActiveChatDraft();
        state.activeScreen = 'goldreq';
        state.activeChatFriendId = friendId;
        state.friendChatMessages = [];
        state.lastChatDigest = '';
        renderPortalBody();
        try {
            await Promise.all([
                fetchPresenceMap([friendId], { onDemand: true }),
                loadFriendChatHistory(friendId, { silent: false })
            ]);
        } catch (e) {}
        if (state.activeScreen === 'goldreq' && state.activeChatFriendId === friendId) {
            if (isMatchingChatShellMounted(document.getElementById(state.inlineContainerId || '')) || isMatchingChatShellMounted(document.getElementById('akv-body'))) {
                updateChatViewIncremental(true);
            } else {
                renderPortalBody();
            }
            startChatPolling();
        }
    }

    function openAdminChat() {
        saveActiveChatDraft();
        if (state.inlineContainerId && typeof globalScope.setFriendsSubTab === 'function') {
            globalScope.setFriendsSubTab('adminchat');
            return;
        }
        switchScreen('adminchat');
    }

    function renderGoldReqScreen(body) {
        if (state.activeChatFriendId) {
            renderFriendChatRoom(body);
            return;
        }
        const snap = getPlayerSnapshot();
        const pol = getSocialPolicy();
        const adminCardHtml = buildAdminSummaryCardHtml();
        const segHtml = `
            <div class="akv-seg" style="grid-template-columns:1fr 1fr 1fr;">
                <button type="button" id="akv-gr-tab-friends" class="akv-seg-btn ${state.goldReqSubTab === 'friends' ? 'is-active' : ''}">Teman (${state.friends.length})</button>
                <button type="button" id="akv-gr-tab-in" class="akv-seg-btn ${state.goldReqSubTab === 'incoming' ? 'is-active' : ''}">Masuk (${state.goldRequests.length})</button>
                <button type="button" id="akv-gr-tab-send" class="akv-seg-btn ${state.goldReqSubTab === 'send' ? 'is-active' : ''}">Minta Gold</button>
            </div>
        `;

        const disabledBanner = !pol.friend_requests_enabled
            ? `<div class="akv-card" style="border-color:rgba(244,63,94,0.45);color:#fecdd3;font-size:11px;">⛔ Permintaan Pertemanan &amp; Gold sedang dinonaktifkan oleh Admin.</div>`
            : '';

        if (state.goldReqSubTab === 'friends') {
            const friendRows = state.friends.length === 0
                ? `<div class="akv-card akv-empty">Belum ada teman tersimpan. Tambahkan ID Teman (ALTA-XXXXXX) di bawah.</div>`
                : state.friends.map(f => {
                    const fm = getFriendLiveMeta(f);
                    const pres = fm.presMeta;
                    const unread = Math.max(0, parseInt((state.friendUnreadMap && state.friendUnreadMap[fm.id]) || 0, 10) || 0);
                    const chatBadge = unread > 0
                        ? `<span style="background:#f59e0b;color:#090d16;border-radius:999px;padding:1px 6px;font-size:10px;font-weight:900;">${unread}</span>`
                        : '';
                    return `
                    <div class="akv-friend-card ${pres.online ? 'is-online' : ''}">
                        <div style="display:flex;align-items:center;gap:10px;min-width:0;">
                            <div class="akv-avatar">
                                <span>${escapeHtml(getAvatarInitials(fm.name, fm.id))}</span>
                                <span class="akv-avatar-dot" style="background:${pres.dotColor};${pres.online ? 'box-shadow:0 0 8px #22c55e;' : ''}"></span>
                            </div>
                            <div style="min-width:0;flex:1;">
                                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
                                    <span style="font-size:14px;font-weight:800;color:#fef3c7;word-break:break-word;">${escapeHtml(fm.name)}</span>
                                    <span style="font-size:11px;font-weight:700;color:#67e8f9;font-variant-numeric:tabular-nums;">Lv.${fm.level} · ${escapeHtml(fm.job)}</span>
                                </div>
                                <div style="font-size:11px;color:#94a3b8;display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:2px;">
                                    <span>${escapeHtml(fm.id)}</span>
                                    <span aria-hidden="true">·</span>
                                    <span style="display:inline-flex;align-items:center;gap:4px;color:${pres.color};font-weight:700;">
                                        <span class="akv-status-dot" style="background:${pres.dotColor};${pres.online ? 'box-shadow:0 0 6px #22c55e;' : ''}"></span>
                                        ${escapeHtml(pres.label)}
                                    </span>
                                </div>
                            </div>
                        </div>
                        <div class="akv-friend-actions">
                            <button type="button" class="akv-btn akv-btn-emerald" style="min-height:42px;padding:6px 10px;" data-friend-chat="${escapeHtml(fm.id)}">💬 Chat${chatBadge}</button>
                            <button type="button" class="akv-btn akv-btn-cyan" style="min-height:42px;padding:6px 10px;" data-friend-askgold="${escapeHtml(fm.id)}" ${!pol.friend_requests_enabled ? 'disabled' : ''}>🪙 Minta Gold</button>
                            <button type="button" class="akv-btn akv-btn-rose" style="min-height:42px;padding:6px 12px;" data-friend-del="${escapeHtml(fm.id)}" ${state.busyAction ? 'disabled' : ''}>Hapus</button>
                        </div>
                    </div>
                `;
                }).join('');

            const pv = state.friendLookupPreview;
            const lookupHtml = pv
                ? (pv.found
                    ? (() => {
                        const pvPres = getPresenceBadgeMeta(pv.id);
                        return `<div style="padding:8px 10px;border-radius:8px;background:#020617;border:1px solid rgba(52,211,153,0.45);font-size:11px;color:#e2e8f0;">
                            <div style="font-weight:800;color:#6ee7b7;">${escapeHtml(pv.name)} (${escapeHtml(pv.id)})</div>
                            <div>Lv.${pv.level} · ${escapeHtml(pv.job)} · Lantai ${pv.unlockedFloor} · <span style="display:inline-flex;align-items:center;gap:4px;color:${pvPres.color};font-weight:700;"><span class="akv-status-dot" style="background:${pvPres.dotColor};"></span>${escapeHtml(pvPres.label)}</span></div>
                        </div>`;
                    })()
                    : `<div style="padding:8px 10px;border-radius:8px;background:#020617;border:1px solid rgba(251,191,36,0.35);font-size:11px;color:#fcd34d;">ID ${escapeHtml(pv.id)} belum tercatat aktif di server ALTA (masih bisa ditambahkan jika benar).</div>`)
                : '';

            body.innerHTML = adminCardHtml + segHtml + disabledBanner + friendRows + `
                <div class="akv-card">
                    <div class="akv-row-between">
                        <span style="font-size:12px;font-weight:800;color:#67e8f9;">Tambah Teman ALTA</span>
                        <span class="akv-num" style="font-size:11px;color:#94a3b8;">${state.friends.length}/${pol.max_friends}</span>
                    </div>
                    <div>
                        <label class="akv-label" for="akv-add-friend-id">ID Akun Teman</label>
                        <div style="display:flex;gap:6px;">
                            <input id="akv-add-friend-id" type="text" class="akv-input" placeholder="ALTA-XXXXXX" autocomplete="off" style="flex:1;" value="${pv && pv.id ? escapeHtml(pv.id) : ''}">
                            <button type="button" id="akv-btn-lookup-friend" class="akv-btn akv-btn-cyan" style="min-height:44px;padding:6px 12px;white-space:nowrap;" ${state.busyAction ? 'disabled' : ''}>🔍 Cek</button>
                        </div>
                    </div>
                    ${lookupHtml}
                    <div>
                        <label class="akv-label" for="akv-add-friend-name">Nama Panggilan (Opsional)</label>
                        <input id="akv-add-friend-name" type="text" maxlength="32" class="akv-input" placeholder="Otomatis dari server jika kosong" value="${pv && pv.found ? escapeHtml(pv.name) : ''}">
                    </div>
                    <button type="button" id="akv-btn-add-friend" class="akv-btn akv-btn-gold" ${state.busyAction || !pol.friend_requests_enabled ? 'disabled' : ''}>➕ Tambah Teman</button>
                </div>
            `;
        } else if (state.goldReqSubTab === 'send') {
            const friendQuickChips = state.friends.length > 0
                ? `<div style="display:flex;gap:6px;flex-wrap:wrap;padding-top:2px;">
                    ${state.friends.slice(0, 8).map(f => {
                        const fm = getFriendLiveMeta(f);
                        return `<button type="button" class="akv-btn" style="min-height:36px;padding:4px 10px;font-size:11px;" data-pick-friend="${escapeHtml(fm.id)}">${escapeHtml(fm.name)} (${escapeHtml(fm.id)})</button>`;
                    }).join('')}
                   </div>`
                : '';
            body.innerHTML = adminCardHtml + segHtml + disabledBanner + `
                <div class="akv-card">
                    <div style="font-size:12px;font-weight:800;color:#67e8f9;">Minta Gold ke Teman</div>
                    <div style="font-size:11px;color:#94a3b8;">ID Anda: <strong style="color:#fcd34d;">${escapeHtml(snap.accountId)}</strong></div>
                    ${friendQuickChips}
                    <div>
                        <label class="akv-label" for="akv-req-friend-id">ID Teman Tujuan</label>
                        <input id="akv-req-friend-id" type="text" class="akv-input" placeholder="ALTA-XXXXXX" autocomplete="off">
                    </div>
                    <div>
                        <label class="akv-label" for="akv-req-amount">Nominal Gold</label>
                        <input id="akv-req-amount" type="number" min="1" max="${getGoldCap()}" class="akv-input" placeholder="Contoh: 150">
                    </div>
                    <div>
                        <label class="akv-label" for="akv-req-note">Catatan (Opsional)</label>
                        <input id="akv-req-note" type="text" maxlength="80" class="akv-input" placeholder="Beli potion menara">
                    </div>
                    <button type="button" id="akv-btn-send-goldreq" class="akv-btn akv-btn-gold" ${state.busyAction || !pol.friend_requests_enabled ? 'disabled' : ''}>Kirim Permintaan Gold</button>
                </div>
            `;
        } else {
            const reqCards = state.goldRequests.length === 0
                ? `<div class="akv-card akv-empty">Belum ada permintaan Gold masuk untuk ${escapeHtml(snap.accountId)}.</div>`
                : state.goldRequests.map(req => {
                    const amt = Math.floor(Number(req.amount) || 0);
                    const canSend = snap.gold >= amt && !state.busyAction;
                    return `
                        <div class="akv-card">
                            <div class="akv-row-between">
                                <div>
                                    <div style="font-size:13px;font-weight:800;color:#f8fafc;">${escapeHtml(req.fromName || 'Teman')}</div>
                                    <div style="font-size:11px;color:#94a3b8;">${escapeHtml(req.fromId)} · ${formatTimeAgo(req.createdAt)}</div>
                                </div>
                                <div class="akv-num" style="font-size:14px;font-weight:900;color:#fcd34d;">🪙 ${formatNumber(amt)}</div>
                            </div>
                            ${req.note ? `<div style="font-size:11px;color:#cbd5e1;">"${escapeHtml(req.note)}"</div>` : ''}
                            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;padding-top:4px;">
                                <button type="button" class="akv-btn akv-btn-emerald" data-accept-req="${escapeHtml(req.key)}" ${canSend ? '' : 'disabled'}>${snap.gold < amt ? 'Gold Kurang' : 'Kirim Gold'}</button>
                                <button type="button" class="akv-btn akv-btn-rose" data-reject-req="${escapeHtml(req.key)}" ${state.busyAction ? 'disabled' : ''}>Tolak</button>
                            </div>
                        </div>
                    `;
                }).join('');

            const notesHtml = state.recentTxNotes.length > 0
                ? `<div class="akv-card">
                        <div style="font-size:11px;font-weight:800;color:#6ee7b7;">Riwayat Klaim Inbox Terbaru</div>
                        ${state.recentTxNotes.slice(0, 4).map(n => `<div style="font-size:11px;color:#cbd5e1;">• ${escapeHtml(n.text)}</div>`).join('')}
                   </div>`
                : '';

            body.innerHTML = adminCardHtml + segHtml + disabledBanner + reqCards + notesHtml;
        }

        const openAdmBtn = document.getElementById('akv-btn-open-adminchat');
        if (openAdmBtn) openAdmBtn.addEventListener('click', () => openAdminChat());

        const tabIn = document.getElementById('akv-gr-tab-in');
        const tabSend = document.getElementById('akv-gr-tab-send');
        const tabFriends = document.getElementById('akv-gr-tab-friends');
        if (tabIn) tabIn.addEventListener('click', () => { state.goldReqSubTab = 'incoming'; renderPortalBody(); });
        if (tabSend) tabSend.addEventListener('click', () => { state.goldReqSubTab = 'send'; renderPortalBody(); });
        if (tabFriends) tabFriends.addEventListener('click', () => { state.goldReqSubTab = 'friends'; renderPortalBody(); });

        const lookupFriendBtn = document.getElementById('akv-btn-lookup-friend');
        if (lookupFriendBtn) {
            lookupFriendBtn.addEventListener('click', () => {
                const fid = (document.getElementById('akv-add-friend-id') || {}).value;
                lookupFriendPreview(fid);
            });
        }

        const addFriendBtn = document.getElementById('akv-btn-add-friend');
        if (addFriendBtn) {
            addFriendBtn.addEventListener('click', () => {
                const fid = (document.getElementById('akv-add-friend-id') || {}).value;
                const fname = (document.getElementById('akv-add-friend-name') || {}).value;
                state.friendLookupPreview = null;
                addFriendById(fid, fname);
            });
        }
        body.querySelectorAll('[data-friend-chat]').forEach(b => {
            b.addEventListener('click', () => openFriendChat(b.getAttribute('data-friend-chat')));
        });
        body.querySelectorAll('[data-friend-del]').forEach(b => {
            b.addEventListener('click', () => removeFriendById(b.getAttribute('data-friend-del')));
        });
        body.querySelectorAll('[data-friend-askgold]').forEach(b => {
            b.addEventListener('click', () => {
                const fid = b.getAttribute('data-friend-askgold');
                state.goldReqSubTab = 'send';
                renderPortalBody();
                const inp = document.getElementById('akv-req-friend-id');
                if (inp) inp.value = fid;
            });
        });
        body.querySelectorAll('[data-pick-friend]').forEach(b => {
            b.addEventListener('click', () => {
                const inp = document.getElementById('akv-req-friend-id');
                if (inp) inp.value = b.getAttribute('data-pick-friend') || '';
            });
        });

        const sendBtn = document.getElementById('akv-btn-send-goldreq');
        if (sendBtn) {
            sendBtn.addEventListener('click', () => {
                const fid = (document.getElementById('akv-req-friend-id') || {}).value;
                const amt = (document.getElementById('akv-req-amount') || {}).value;
                const note = (document.getElementById('akv-req-note') || {}).value;
                sendGoldRequest(fid, amt, note);
            });
        }

        body.querySelectorAll('[data-accept-req]').forEach(b => {
            b.addEventListener('click', () => acceptGoldRequest(b.getAttribute('data-accept-req')));
        });
        body.querySelectorAll('[data-reject-req]').forEach(b => {
            b.addEventListener('click', () => rejectGoldRequest(b.getAttribute('data-reject-req')));
        });
    }

    function renderMarketScreen(body) {
        const snap = getPlayerSnapshot();
        const segHtml = `
            <div class="akv-seg">
                <button type="button" id="akv-mk-tab-browse" class="akv-seg-btn ${state.marketSubTab === 'browse' ? 'is-active' : ''}">Bursa (${state.marketListings.length})</button>
                <button type="button" id="akv-mk-tab-sell" class="akv-seg-btn ${state.marketSubTab === 'sell' ? 'is-active' : ''}">Jual Item</button>
            </div>
        `;

        if (state.marketSubTab === 'sell') {
            const sellable = collectSellableInventory();
            if (sellable.length === 0) {
                body.innerHTML = segHtml + `
                    <div class="akv-card akv-empty">
                        Tidak ada item yang siap dijual saat ini (perlengkapan terpasang harus dilepas terlebih dahulu).
                    </div>
                `;
            } else {
                const options = sellable.map(it =>
                    `<option value="${escapeHtml(it.uid)}">${escapeHtml(it.icon)} ${escapeHtml(it.name)} (Stok: ${it.qtyAvailable})</option>`
                ).join('');
                body.innerHTML = segHtml + `
                    <div class="akv-card">
                        <div style="font-size:12px;font-weight:800;color:#fcd34d;">Pasang Item ke Marketplace</div>
                        <div style="font-size:11px;color:#94a3b8;">Item akan dititipkan di bursa hingga terjual atau Anda batalkan.</div>
                        <div>
                            <label class="akv-label" for="akv-mk-sell-item">Pilih Item dari Inventori</label>
                            <select id="akv-mk-sell-item" class="akv-select">${options}</select>
                        </div>
                        <div>
                            <label class="akv-label" for="akv-mk-sell-price">Harga Jual (Gold)</label>
                            <input id="akv-mk-sell-price" type="number" min="1" max="${getGoldCap()}" class="akv-input" placeholder="Contoh: 300">
                        </div>
                        <button type="button" id="akv-btn-mk-list" class="akv-btn akv-btn-gold" ${state.busyAction ? 'disabled' : ''}>Pasang ke Marketplace</button>
                    </div>
                `;
            }
        } else {
            if (state.marketListings.length === 0) {
                body.innerHTML = segHtml + `
                    <div class="akv-card akv-empty">
                        <div>Belum ada item dijual di Marketplace.</div>
                        <button type="button" id="akv-mk-refresh" class="akv-btn" style="margin-top:8px;">🔄 Muat Ulang</button>
                    </div>
                `;
            } else {
                body.innerHTML = segHtml + state.marketListings.map(item => {
                    const isMine = normalizeAccountId(item.sellerId) === snap.accountId;
                    const price = Math.max(1, Math.floor(Number(item.price) || 0));
                    const canBuy = !isMine && snap.gold >= price && !state.busyAction;
                    return `
                        <div class="akv-card">
                            <div class="akv-row-between">
                                <div style="font-size:13px;font-weight:800;color:#f8fafc;">${escapeHtml(item.icon || '📦')} ${escapeHtml(item.name || item.itemId)}</div>
                                <div class="akv-num" style="font-size:13px;font-weight:900;color:#fcd34d;">🪙 ${formatNumber(price)}</div>
                            </div>
                            <div style="font-size:11px;color:#94a3b8;">Penjual: ${escapeHtml(item.sellerName || item.sellerId)}${isMine ? ' (Anda)' : ''} · ${formatTimeAgo(item.createdAt)}</div>
                            ${item.description ? `<div style="font-size:11px;color:#cbd5e1;">${escapeHtml(item.description)}</div>` : ''}
                            <div style="padding-top:4px;display:flex;justify-content:flex-end;">
                                ${isMine
                                    ? `<button type="button" class="akv-btn akv-btn-rose" data-cancel-market="${escapeHtml(item.key)}" ${state.busyAction ? 'disabled' : ''}>Batalkan &amp; Tarik Item</button>`
                                    : `<button type="button" class="akv-btn akv-btn-emerald" data-buy-market="${escapeHtml(item.key)}" ${canBuy ? '' : 'disabled'}>${snap.gold < price ? 'Gold Kurang' : 'Beli Sekarang'}</button>`
                                }
                            </div>
                        </div>
                    `;
                }).join('');
            }
        }

        const tabBrowse = document.getElementById('akv-mk-tab-browse');
        const tabSell = document.getElementById('akv-mk-tab-sell');
        if (tabBrowse) tabBrowse.addEventListener('click', () => { state.marketSubTab = 'browse'; renderPortalBody(); });
        if (tabSell) tabSell.addEventListener('click', () => { state.marketSubTab = 'sell'; renderPortalBody(); });

        const listBtn = document.getElementById('akv-btn-mk-list');
        if (listBtn) {
            listBtn.addEventListener('click', () => {
                const uid = (document.getElementById('akv-mk-sell-item') || {}).value;
                const price = (document.getElementById('akv-mk-sell-price') || {}).value;
                createMarketListing(uid, price);
            });
        }
        const refBtn = document.getElementById('akv-mk-refresh');
        if (refBtn) refBtn.addEventListener('click', () => loadScreenData('market'));

        body.querySelectorAll('[data-buy-market]').forEach(b => {
            b.addEventListener('click', () => buyMarketListing(b.getAttribute('data-buy-market')));
        });
        body.querySelectorAll('[data-cancel-market]').forEach(b => {
            b.addEventListener('click', () => cancelMarketListing(b.getAttribute('data-cancel-market')));
        });
    }

    function renderRoomScreen(body) {
        const snap = getPlayerSnapshot();
        const pol = getSocialPolicy();
        const room = state.activeRoom;

        if (room && state.activeRoomId) {
            const members = Array.isArray(room.members) ? room.members : [];
            const isHost = normalizeAccountId(room.hostId) === snap.accountId;
            const me = members.find(m => normalizeAccountId(m.id) === snap.accountId);
            const statusColor = room.status === 'STARTED' ? '#34d399' : '#67e8f9';
            const friendInviteBtns = pol.invite_enabled && state.friends.length > 0
                ? `<div style="display:flex;gap:6px;flex-wrap:wrap;padding-top:4px;">
                    ${state.friends.slice(0, 6).map(f => `<button type="button" class="akv-btn akv-btn-cyan" style="min-height:32px;padding:4px 8px;font-size:11px;" data-invite-friend="${escapeHtml(f.id)}" ${state.busyAction ? 'disabled' : ''}>📨 Undang ${escapeHtml(f.name)}</button>`).join('')}
                   </div>`
                : '';

            body.innerHTML = `
                <div class="akv-card">
                    <div class="akv-row-between">
                        <div>
                            <div style="font-size:14px;font-weight:800;color:#fef3c7;">${escapeHtml(room.title || room.roomId)}</div>
                            <div style="font-size:11px;color:#94a3b8;">Kode: <strong style="color:#67e8f9;">${escapeHtml(room.roomId)}</strong> · Sync 1s Aktif</div>
                        </div>
                        <span style="font-size:11px;font-weight:800;color:${statusColor};">${escapeHtml(room.status || 'WAITING')}</span>
                    </div>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;">
                        <button type="button" id="akv-room-copy" class="akv-btn akv-btn-cyan" style="flex:1;">📋 Salin Kode</button>
                        <button type="button" id="akv-room-ready" class="akv-btn" style="flex:1;" ${room.status !== 'WAITING' || state.busyAction ? 'disabled' : ''}>${me && me.ready ? 'Batal Siap' : 'Konfirmasi Siap'}</button>
                    </div>
                </div>
                <div class="akv-card">
                    <div style="font-size:12px;font-weight:800;color:#67e8f9;">Undang Teman Mabar</div>
                    ${pol.invite_enabled
                        ? `<div style="display:flex;gap:8px;">
                                <input id="akv-invite-target-inp" type="text" class="akv-input" placeholder="ID Teman (ALTA-XXXXXX)" style="flex:1;" autocomplete="off">
                                <button type="button" id="akv-btn-send-invite" class="akv-btn akv-btn-cyan" ${state.busyAction ? 'disabled' : ''}>Undang</button>
                           </div>${friendInviteBtns}`
                        : `<div style="font-size:11px;color:#fda4af;">⛔ Undangan Room Live sedang dinonaktifkan Admin.</div>`
                    }
                </div>
                <div class="akv-card">
                    <div class="akv-row-between">
                        <span style="font-size:12px;font-weight:800;color:#cbd5e1;">Anggota Room (${members.length}/${room.maxPlayers || pol.max_lobby_size})</span>
                    </div>
                    ${members.map(m => {
                        const hostTag = normalizeAccountId(m.id) === normalizeAccountId(room.hostId) ? ' · HOST' : '';
                        const mPres = getPresenceBadgeMeta(m.id);
                        return `
                            <div class="akv-row-between" style="padding:8px 10px;border-radius:8px;background:#020617;border:1px solid rgba(148,163,184,0.16);">
                                <div style="min-width:0;">
                                    <div style="font-size:12px;font-weight:700;color:#f8fafc;">${mPres.dot} ${escapeHtml(m.name)}${hostTag}</div>
                                    <div style="font-size:11px;color:#94a3b8;">${escapeHtml(m.id)} · Lv.${m.level || 1} ${escapeHtml(m.job || '')}</div>
                                </div>
                                <span style="font-size:11px;font-weight:800;color:${m.ready ? '#34d399' : '#94a3b8'};">${m.ready ? 'SIAP' : 'MENUNGGU'}</span>
                            </div>
                        `;
                    }).join('')}
                    <div style="display:grid;grid-template-columns:${isHost ? '1fr 1fr' : '1fr'};gap:8px;padding-top:4px;">
                        ${isHost ? `<button type="button" id="akv-room-start" class="akv-btn akv-btn-emerald" ${room.status !== 'WAITING' || state.busyAction ? 'disabled' : ''}>Mulai Room</button>` : ''}
                        <button type="button" id="akv-room-leave" class="akv-btn akv-btn-rose" ${state.busyAction ? 'disabled' : ''}>Keluar Room</button>
                    </div>
                </div>
            `;

            const copyBtn = document.getElementById('akv-room-copy');
            if (copyBtn) {
                copyBtn.addEventListener('click', async () => {
                    try {
                        await navigator.clipboard.writeText(room.roomId);
                        safeToast(`✓ Kode Room ${room.roomId} disalin!`);
                    } catch (e) {
                        safeToast(`Kode Room: ${room.roomId}`);
                    }
                });
            }
            const sendInvBtn = document.getElementById('akv-btn-send-invite');
            if (sendInvBtn) {
                sendInvBtn.addEventListener('click', () => {
                    sendRoomInvite((document.getElementById('akv-invite-target-inp') || {}).value);
                });
            }
            body.querySelectorAll('[data-invite-friend]').forEach(b => {
                b.addEventListener('click', () => sendRoomInvite(b.getAttribute('data-invite-friend')));
            });
            const readyBtn = document.getElementById('akv-room-ready');
            if (readyBtn) readyBtn.addEventListener('click', () => toggleRoomReady());
            const startBtn = document.getElementById('akv-room-start');
            if (startBtn) startBtn.addEventListener('click', () => startLiveRoom());
            const leaveBtn = document.getElementById('akv-room-leave');
            if (leaveBtn) leaveBtn.addEventListener('click', () => leaveLiveRoom());
            return;
        }

        const invitesHtml = state.roomInvites.length > 0
            ? `<div class="akv-card" style="border-color:rgba(34,211,238,0.55);">
                <div style="font-size:12px;font-weight:800;color:#67e8f9;">📨 Undangan Mabar Masuk (${state.roomInvites.length})</div>
                ${state.roomInvites.map(inv => {
                    const secLeft = Math.max(0, Math.ceil(((Number(inv.expiresAt) || 0) - Date.now()) / 1000));
                    return `
                        <div class="akv-row-between" style="padding:8px 10px;border-radius:8px;background:#020617;border:1px solid rgba(34,211,238,0.25);">
                            <div style="min-width:0;">
                                <div style="font-size:12px;font-weight:700;color:#fef3c7;">${escapeHtml(inv.roomTitle || inv.roomId)}</div>
                                <div style="font-size:11px;color:#94a3b8;">Dari ${escapeHtml(inv.fromName || inv.fromId)} · Kode ${escapeHtml(inv.roomId)} · ${secLeft}d</div>
                            </div>
                            <div style="display:flex;gap:6px;">
                                <button type="button" class="akv-btn akv-btn-emerald" style="min-height:36px;padding:6px 10px;" data-accept-inv-room="${escapeHtml(inv.roomId)}" data-accept-inv-key="${escapeHtml(inv.key)}" ${state.busyAction || !pol.invite_enabled ? 'disabled' : ''}>Gabung</button>
                                <button type="button" class="akv-btn akv-btn-rose" style="min-height:36px;padding:6px 10px;" data-dismiss-inv="${escapeHtml(inv.key)}">Tolak</button>
                            </div>
                        </div>
                    `;
                }).join('')}
               </div>`
            : '';

        const maxOptions = [2, 3, 4].filter(n => n <= pol.max_lobby_size).map(n =>
            `<option value="${n}" ${n === pol.max_lobby_size ? 'selected' : ''}>${n} Pemain</option>`
        ).join('');

        const roomsListHtml = state.availableRooms.length === 0
            ? '<div style="font-size:11px;color:#94a3b8;">Belum ada room terbuka saat ini.</div>'
            : state.availableRooms.map(r => {
                const memCount = Array.isArray(r.members) ? r.members.length : 0;
                const maxP = Math.min(pol.max_lobby_size, r.maxPlayers || pol.max_lobby_size);
                return `
                    <div class="akv-row-between" style="padding:8px 10px;border-radius:8px;background:#020617;border:1px solid rgba(148,163,184,0.16);">
                        <div style="min-width:0;">
                            <div style="font-size:12px;font-weight:700;color:#f8fafc;">${escapeHtml(r.title || r.roomId)}</div>
                            <div style="font-size:11px;color:#94a3b8;">${escapeHtml(r.roomId)} · ${memCount}/${maxP} · ${escapeHtml(r.status || 'WAITING')}</div>
                        </div>
                        <button type="button" class="akv-btn akv-btn-cyan" data-join-room="${escapeHtml(r.roomId)}" ${state.busyAction ? 'disabled' : ''}>Gabung</button>
                    </div>
                `;
            }).join('');

        body.innerHTML = invitesHtml + `
            <div class="akv-card">
                <div style="font-size:12px;font-weight:800;color:#67e8f9;">Gabung Room via Kode Undangan</div>
                <div style="display:flex;gap:8px;">
                    <input id="akv-room-code-inp" type="text" class="akv-input" placeholder="RM-XXXXXX" style="flex:1;" autocomplete="off">
                    <button type="button" id="akv-btn-join-room" class="akv-btn akv-btn-cyan" ${state.busyAction ? 'disabled' : ''}>Gabung</button>
                </div>
            </div>
            <div class="akv-card">
                <div style="font-size:12px;font-weight:800;color:#fcd34d;">Buat Room Baru (Maks ${pol.max_lobby_size} Pemain)</div>
                ${pol.lobby_creation_enabled
                    ? `<input id="akv-room-title-inp" type="text" maxlength="40" class="akv-input" placeholder="Nama Room (mis. Menara Co-op)">
                       <div style="display:flex;gap:8px;align-items:center;">
                           <select id="akv-room-max-inp" class="akv-select" style="flex:1;">${maxOptions}</select>
                           <button type="button" id="akv-btn-create-room" class="akv-btn akv-btn-gold" ${state.busyAction ? 'disabled' : ''}>Buat Room</button>
                       </div>`
                    : `<div style="font-size:11px;color:#fda4af;">⛔ Pembuatan Room baru sedang dinonaktifkan oleh Admin.</div>`
                }
            </div>
            <div class="akv-card">
                <div class="akv-row-between">
                    <span style="font-size:12px;font-weight:800;color:#cbd5e1;">Room Aktif</span>
                    <button type="button" id="akv-room-refresh" class="akv-btn" style="min-height:36px;padding:6px 10px;">🔄</button>
                </div>
                ${roomsListHtml}
            </div>
        `;

        body.querySelectorAll('[data-accept-inv-room]').forEach(b => {
            b.addEventListener('click', () => {
                joinLiveRoom(b.getAttribute('data-accept-inv-room'), b.getAttribute('data-accept-inv-key'));
            });
        });
        body.querySelectorAll('[data-dismiss-inv]').forEach(b => {
            b.addEventListener('click', () => dismissRoomInvite(b.getAttribute('data-dismiss-inv')));
        });

        const joinBtn = document.getElementById('akv-btn-join-room');
        if (joinBtn) {
            joinBtn.addEventListener('click', () => {
                joinLiveRoom((document.getElementById('akv-room-code-inp') || {}).value);
            });
        }
        const createBtn = document.getElementById('akv-btn-create-room');
        if (createBtn) {
            createBtn.addEventListener('click', () => {
                const title = (document.getElementById('akv-room-title-inp') || {}).value;
                const maxP = (document.getElementById('akv-room-max-inp') || {}).value;
                createLiveRoom(title, maxP);
            });
        }
        const refBtn = document.getElementById('akv-room-refresh');
        if (refBtn) refBtn.addEventListener('click', () => loadScreenData('room'));

        body.querySelectorAll('[data-join-room]').forEach(b => {
            b.addEventListener('click', () => joinLiveRoom(b.getAttribute('data-join-room')));
        });
    }

    function formatWitaShort(ts) {
        const ms = Number(ts) || Date.now();
        try {
            return new Intl.DateTimeFormat('id-ID', {
                timeZone: 'Asia/Makassar',
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false
            }).format(new Date(ms)) + ' WITA';
        } catch (e) {
            return formatTimeAgo(ms);
        }
    }

    function renderEventsScreen(body) {
        const now = Date.now();
        const eco = (globalScope.ALTA_ECOSYSTEM && typeof globalScope.ALTA_ECOSYSTEM.getEcosystem === 'function')
            ? globalScope.ALTA_ECOSYSTEM.getEcosystem()
            : null;
        const liveMsgs = (eco && Array.isArray(eco.liveMessages))
            ? eco.liveMessages.filter(m => m && m.active !== false && m.status !== 'draft' && (!m.expiresAt || Number(m.expiresAt) > now))
            : [];
        const liveFeed = (eco && Array.isArray(eco.liveBalanceFeed))
            ? eco.liveBalanceFeed.filter(f => f && Number(f.expiresAt) > now).slice(0, 20)
            : [];
        const list = state.showEndedEvents
            ? state.events
            : state.events.filter(ev => ev.active !== false);

        const sections = [];

        if (liveMsgs.length > 0) {
            sections.push(`
                <div class="akv-card" style="border-color:rgba(34,211,238,0.45);">
                    <div class="akv-row-between" style="margin-bottom:6px;">
                        <div style="font-size:12px;font-weight:900;color:#67e8f9;letter-spacing:0.06em;">✉️ PESAN LIVE SERVER</div>
                        <button type="button" onclick="if(typeof openEventModal==='function')openEventModal();" class="akv-btn" style="padding:3px 8px;font-size:10px;">Buka Modal</button>
                    </div>
                    ${liveMsgs.map(m => `
                        <div style="border:1px solid ${escapeHtml(m.accentColor || '#22d3ee')}66;background:rgba(2,6,23,0.75);border-radius:8px;padding:8px;margin-top:6px;">
                            <div class="akv-row-between">
                                <div style="font-size:12px;font-weight:800;color:#fef3c7;">${escapeHtml(m.title)}</div>
                                <span style="font-size:10px;color:#34d399;font-weight:800;">AKTIF</span>
                            </div>
                            <div style="font-size:11px;color:#e2e8f0;margin-top:4px;line-height:1.4;">${escapeHtml(m.message)}</div>
                            <div style="font-size:10px;color:#94a3b8;margin-top:4px;">${escapeHtml(m.witaCreatedAt || formatWitaShort(m.createdAt))}</div>
                        </div>
                    `).join('')}
                </div>
            `);
        }

        if (liveFeed.length > 0) {
            sections.push(`
                <div class="akv-card" style="border-color:rgba(245,158,11,0.45);">
                    <div style="font-size:12px;font-weight:900;color:#fcd34d;letter-spacing:0.06em;margin-bottom:6px;">⚡ LIVE BALANCE FEED (24 JAM WITA)</div>
                    ${liveFeed.map(f => {
                        const isNerf = f.trend === 'NERF';
                        const badgeColor = isNerf ? '#fda4af' : '#6ee7b7';
                        return `
                            <div style="border-top:1px solid rgba(148,163,184,0.16);padding:6px 0;">
                                <div class="akv-row-between">
                                    <span style="font-size:11px;font-weight:800;color:#f8fafc;">${escapeHtml(f.targetName || f.targetId)}</span>
                                    <span style="font-size:10px;font-weight:900;color:${badgeColor};">${escapeHtml(f.badge || (isNerf ? '(NERFF↓)' : '(BUFF↑)'))}</span>
                                </div>
                                ${f.summary ? `<div style="font-size:11px;color:#cbd5e1;margin-top:2px;">${escapeHtml(f.summary)}</div>` : ''}
                                <div style="font-size:10px;color:#94a3b8;margin-top:2px;">${escapeHtml(f.witaTime || formatWitaShort(f.createdAt))}</div>
                            </div>
                        `;
                    }).join('')}
                </div>
            `);
        }

        if (list.length > 0) {
            sections.push(list.map(ev => {
                const isActive = ev.active !== false;
                return `
                    <div class="akv-card" style="border-color:${isActive ? 'rgba(52,211,153,0.45)' : 'rgba(148,163,184,0.22)'};">
                        <div class="akv-row-between">
                            <div style="font-size:13px;font-weight:800;color:${isActive ? '#fef3c7' : '#cbd5e1'};">${escapeHtml(ev.title || ev.id)}</div>
                            <span style="font-size:11px;font-weight:800;color:${isActive ? '#34d399' : '#94a3b8'};">${isActive ? 'AKTIF' : 'SELESAI'}</span>
                        </div>
                        ${ev.description ? `<div style="font-size:12px;color:#e2e8f0;line-height:1.45;">${escapeHtml(ev.description)}</div>` : ''}
                        ${ev.rewardText ? `<div style="font-size:11px;color:#fcd34d;">Hadiah: ${escapeHtml(ev.rewardText)}</div>` : ''}
                        <div style="font-size:10px;color:#94a3b8;">Diperbarui: ${formatWitaShort(ev.updatedAt || ev.createdAt)}</div>
                    </div>
                `;
            }).join(''));
        }

        if (sections.length === 0) {
            body.innerHTML = `
                <div class="akv-card akv-empty">
                    <div>${state.showEndedEvents ? 'Belum ada Pesan & Event dari server.' : 'Tidak ada Pesan atau Event aktif saat ini.'}</div>
                    <button type="button" id="akv-ev-refresh" class="akv-btn" style="margin-top:8px;">🔄 Muat Ulang</button>
                </div>
            `;
            const r = document.getElementById('akv-ev-refresh');
            if (r) r.addEventListener('click', async () => {
                if (globalScope.ALTA_ECOSYSTEM && typeof globalScope.ALTA_ECOSYSTEM.fetchEcosystem === 'function') {
                    await globalScope.ALTA_ECOSYSTEM.fetchEcosystem({ force: true }).catch(() => {});
                }
                loadScreenData('events');
            });
            return;
        }

        body.innerHTML = sections.join('');
    }

    function renderScreenInto(body) {
        if (!body) return;
        const pol = getSocialPolicy();
        if (!pol.enabled) {
            body.innerHTML = `<div class="akv-card akv-empty">${
                !pol.versionAllowed
                    ? `Versi klien belum memenuhi syarat minimum server (${escapeHtml(pol.min_client_version)}).`
                    : 'Fitur Sosial & Kill-Switch sedang dinonaktifkan oleh Admin.'
            }</div>`;
            return;
        }
        if (pol.isSocialBanned) {
            body.innerHTML = `<div class="akv-card" style="border-color:rgba(244,63,94,0.55);">
                <div style="font-size:12px;font-weight:800;color:#fda4af;">Akses Sosial Dibekukan Admin</div>
                <div style="font-size:11px;color:#fecdd3;">${escapeHtml(pol.banReason || 'Akun Anda dibatasi dari fitur sosial.')}</div>
            </div>`;
            return;
        }
        if (isMatchingChatShellMounted(body)) {
            updateChatViewIncremental(false, body);
            return;
        }
        if (isChatInputLocked(body)) {
            return;
        }
        if (state.loading && !getActiveChatKey() && !(state.activeScreen === 'room' && state.activeRoom)) {
            body.innerHTML = '<div class="akv-card akv-empty">Memuat data dari Cloudflare Workers...</div>';
            return;
        }
        if (!isNetworkOnline()) {
            body.innerHTML = `
                <div class="akv-card" style="border-color:rgba(244,63,94,0.55);">
                    <div style="font-size:12px;font-weight:800;color:#fda4af;">🔴 MODE OFFLINE — FITUR ONLINE TERKUNCI</div>
                    <div style="font-size:11px;color:#fecdd3;">Pasar Resmi, Marketplace, Kirim Gold, dan Chat membutuhkan koneksi internet. Mode lokal (Status, Perlengkapan, Skill, Latih, Menara, &amp; Kuis) tetap aktif!</div>
                    <button type="button" class="akv-btn akv-btn-gold" data-akv-retry>Coba Cek Koneksi</button>
                </div>
            `;
            const retry = body.querySelector('[data-akv-retry]');
            if (retry) retry.addEventListener('click', () => {
                if (globalScope.ALTA_NETWORK && typeof globalScope.ALTA_NETWORK.checkNow === 'function') {
                    globalScope.ALTA_NETWORK.checkNow().then(() => loadScreenData(state.activeScreen));
                } else {
                    loadScreenData(state.activeScreen);
                }
            });
            return;
        }
        if (state.lastError) {
            body.innerHTML = `
                <div class="akv-card" style="border-color:rgba(244,63,94,0.55);">
                    <div style="font-size:12px;font-weight:800;color:#fda4af;">Koneksi Server Bermasalah</div>
                    <div style="font-size:11px;color:#fecdd3;">${escapeHtml(state.lastError)}</div>
                    <button type="button" class="akv-btn akv-btn-gold" data-akv-retry>Coba Lagi</button>
                </div>
            `;
            const retry = body.querySelector('[data-akv-retry]');
            if (retry) retry.addEventListener('click', () => loadScreenData(state.activeScreen));
            return;
        }

        if (state.activeScreen === 'shop') renderShopScreen(body);
        else if (state.activeScreen === 'goldreq') renderGoldReqScreen(body);
        else if (state.activeScreen === 'adminchat') renderAdminChatScreen(body);
        else if (state.activeScreen === 'market') renderMarketScreen(body);
        else if (state.activeScreen === 'room') renderRoomScreen(body);
        else if (state.activeScreen === 'events') renderEventsScreen(body);
    }

    function renderPortalBody() {
        const modalBody = document.getElementById('akv-body');
        if (modalBody && state.modalOpen) {
            renderPortalHeader();
            renderScreenInto(modalBody);
        }
        if (state.inlineContainerId) {
            const inlineBody = document.getElementById(state.inlineContainerId);
            if (inlineBody) {
                ensureStylesInjected();
                renderScreenInto(inlineBody);
            }
        }
        updateBadgeIndicators();
    }

    function renderPortal() {
        if (state.modalOpen) {
            renderPortalHeader();
            renderPortalMenu();
        }
        renderPortalBody();
    }

    // ---------- PUBLIC NAVIGATION ----------
    function switchScreen(screenId) {
        if (screenId === 'shop') {
            closePortal();
            if (typeof globalScope.selectScreenFromDropdown === 'function') {
                globalScope.selectScreenFromDropdown('menara:toko:shop');
            } else if (typeof globalScope.switchView === 'function') {
                globalScope.switchView('toko');
            }
            return;
        }
        if (!SCREEN_META[screenId]) return;
        saveActiveChatDraft();
        state.activeScreen = screenId;
        if (screenId !== 'goldreq') state.activeChatFriendId = '';
        state.menuOpen = false;
        savePrefs();
        if (screenId !== 'room') stopRoomPolling();
        if (screenId !== 'adminchat' && !(screenId === 'goldreq' && state.activeChatFriendId)) stopChatPolling();
        renderPortal();
        loadScreenData(screenId);
    }

    function mountInline(containerId, screenId) {
        ensureStylesInjected();
        saveActiveChatDraft();
        state.inlineContainerId = String(containerId || '');
        if (screenId && SCREEN_META[screenId]) {
            if (state.activeScreen !== screenId) state.activeChatFriendId = '';
            state.activeScreen = screenId;
            savePrefs();
        }
        if (state.activeScreen !== 'adminchat' && !(state.activeScreen === 'goldreq' && state.activeChatFriendId)) {
            stopChatPolling();
        }
        init();
        renderPortalBody();
        syncAndClaimInbox(false).then(() => loadScreenData(state.activeScreen));
    }

    function openPortal(screenId) {
        if (screenId === 'shop') {
            switchScreen('shop');
            return;
        }
        ensureModalMounted();
        const root = document.getElementById('alta-kv-portal');
        if (screenId && SCREEN_META[screenId]) {
            state.activeScreen = screenId;
            savePrefs();
        }
        state.modalOpen = true;
        state.menuOpen = false;
        if (root) root.classList.remove('hidden');
        safeSfx('click');
        renderPortal();
        syncAndClaimInbox(false).then(() => loadScreenData(state.activeScreen));
    }

    function closePortal() {
        const root = document.getElementById('alta-kv-portal');
        state.modalOpen = false;
        state.menuOpen = false;
        if (!isInlineHostActive() || state.activeScreen !== 'room') {
            stopRoomPolling();
        }
        if (root) root.classList.add('hidden');
        safeSfx('click');
    }

    function pauseSocialActivity() {
        stopChatPolling();
        stopRoomPolling();
    }

    function init() {
        if (state.initialized) return;
        state.initialized = true;
        loadPrefs();

        setTimeout(() => {
            if (typeof document !== 'undefined' && document.hidden) return;
            syncAndClaimInbox(false);
            syncAdminGiftsAndBuffs({ force: true }).catch(() => {});
            loadGoldRequests().catch(() => {});
            loadRoomInvites().catch(() => {});
            loadUnreadSocialSummary().catch(() => {});
            loadAdminProfile().catch(() => {});
            publishPresenceHeartbeat(true);
        }, 900);

        if (typeof document === 'undefined' || !document.hidden) {
            startPresenceHeartbeat();
        }

        if (!state.inboxPollTimer) {
            state.inboxPollTimer = setInterval(() => {
                if (typeof document !== 'undefined' && document.hidden) return;
                if (!(state.modalOpen || isInlineHostActive())) return;
                syncAndClaimInbox(false);
                loadGoldRequests().catch(() => {});
                loadRoomInvites().catch(() => {});
                loadUnreadSocialSummary().catch(() => {});
            }, BACKGROUND_INBOX_INTERVAL_MS);
        }

        if (!state.adminSyncTimer) {
            state.adminSyncTimer = setInterval(() => {
                if (typeof document !== 'undefined' && document.hidden) return;
                syncAdminGiftsAndBuffs({ force: false }).catch(() => {});
            }, ADMIN_FOREGROUND_POLL_MS);
        }

        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', () => {
                if (document.hidden) {
                    stopPresenceHeartbeat();
                    stopChatPolling();
                    stopRoomPolling();
                    return;
                }
                resetPresenceHeartbeatTimer(false);
                if ((Date.now() - state.lastHeartbeatAt) > 60000) {
                    publishPresenceHeartbeat(true, true);
                }
                syncAdminGiftsAndBuffs({ force: false }).catch(() => {});
                if (state.modalOpen || isInlineHostActive()) {
                    syncAndClaimInbox(false);
                    loadUnreadSocialSummary().catch(() => {});
                    if (state.activeScreen === 'room' && state.activeRoomId) {
                        pollActiveRoomOnce(false);
                        startRoomPolling();
                    }
                    if (state.activeScreen === 'adminchat' || (state.activeScreen === 'goldreq' && state.activeChatFriendId)) {
                        pollActiveChatOnce();
                        startChatPolling();
                    }
                }
            });
            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && state.modalOpen) {
                    if (state.menuOpen) {
                        state.menuOpen = false;
                        renderPortalMenu();
                    } else {
                        closePortal();
                    }
                }
            });
        }
        if (typeof globalScope !== 'undefined' && typeof globalScope.addEventListener === 'function') {
            globalScope.addEventListener('focus', () => {
                if (typeof document !== 'undefined' && document.hidden) return;
                resetPresenceHeartbeatTimer(false);
                if ((Date.now() - state.lastHeartbeatAt) > 60000) {
                    publishPresenceHeartbeat(true, true);
                }
            });
        }
    }

    const AltaSocial = {
        WORKER_BASE_URL,
        init,
        mountInline,
        open: openPortal,
        close: closePortal,
        switchScreen,
        openFriendChat,
        openAdminChat,
        setSocialConfig,
        getSocialPolicy,
        syncInbox: syncAndClaimInbox,
        syncAdminGiftsAndBuffs,
        resetHeartbeatTimer: resetPresenceHeartbeatTimer,
        pauseSocialActivity,
        kv: {
            status: kvStatus,
            get: kvGet,
            set: kvSet,
            delete: kvDelete,
            list: kvList
        },
        _internal: {
            debitGoldExact,
            creditGoldExact,
            grantItemToPlayer,
            collectSellableInventory,
            escrowRemoveItemForListing,
            isTxClaimed,
            markTxClaimed,
            syncAdminGiftsAndBuffs,
            loadFriendsList,
            loadRoomInvites,
            lookupFriendPreview,
            publishPresenceHeartbeat,
            resetPresenceHeartbeatTimer,
            fetchPresenceMap,
            loadAdminProfile,
            loadFriendChatHistory,
            sendFriendChatMessage,
            loadAdminChatHistory,
            sendAdminChatMessage
        }
    };

    globalScope.AltaSocial = AltaSocial;
})(typeof window !== 'undefined' ? window : globalThis);
