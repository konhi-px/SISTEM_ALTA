(function (globalScope) {
    'use strict';

    const WORKER_BASE_URL = 'https://alta-social-backend.opguwehmc.workers.dev';
    const REQUEST_TIMEOUT_MS = 10000;
    const ROOM_POLL_INTERVAL_MS = 1000;
    const BACKGROUND_INBOX_INTERVAL_MS = 8000;
    const PRESENCE_ONLINE_MS = 45000;
    const PREFS_STORAGE_KEY = 'ALTA_KV_SOCIAL_PREFS_V1';
    const CLAIMED_TX_STORAGE_PREFIX = 'ALTA_SOCIAL_CLAIMED_TX_V1_';
    const ACTIVE_ROOM_SESSION_KEY = 'ALTA_SOCIAL_ACTIVE_ROOM_V1';

    const SCREEN_META = {
        goldreq: { id: 'goldreq', label: 'Teman & Gold 1:1', icon: '🤝', subtitle: 'Daftar Teman & Transfer Gold 1:1' },
        room: { id: 'room', label: 'Room Live & Mabar', icon: '🚪', subtitle: 'Undangan mabar & sinkronisasi 1 detik' },
        market: { id: 'market', label: 'Marketplace 1:1', icon: '🏛️', subtitle: 'Jual beli item antar pemain 1:1' },
        shop: { id: 'shop', label: 'Toko Terbatas', icon: '🛒', subtitle: 'Stok global terbatas real-time' },
        events: { id: 'events', label: 'Event Live', icon: '📣', subtitle: 'Daftar event dunia ALTA' }
    };

    const state = {
        initialized: false,
        modalOpen: false,
        menuOpen: false,
        inlineContainerId: '',
        activeScreen: 'goldreq',
        goldReqSubTab: 'incoming', // 'incoming' | 'send' | 'friends'
        marketSubTab: 'browse',    // 'browse' | 'sell'
        loading: false,
        busyAction: false,
        inboxSyncing: false,
        lastError: '',
        backendStatus: null,
        showEndedEvents: false,
        shopItems: [],
        friends: [],
        presenceMap: {},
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
        roomPollTimer: null,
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
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;
        try {
            let fullUrl = `${WORKER_BASE_URL}${path}`;
            if (method === 'GET' || method === 'HEAD') {
                fullUrl += (fullUrl.includes('?') ? '&' : '?') + `t=${Date.now()}`;
            }
            const resp = await fetch(fullUrl, {
                method,
                headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
                body: opts.body ? JSON.stringify(opts.body) : undefined,
                cache: 'no-store',
                signal: controller ? controller.signal : undefined
            });
            const text = await resp.text();
            let json = null;
            try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
            if (!resp.ok || (json && json.ok === false)) {
                const rawMsg = (json && (json.error || json.message)) || `HTTP ${resp.status}`;
                const msgStr = typeof rawMsg === 'string' ? rawMsg : JSON.stringify(rawMsg);
                if (msgStr.includes('10000') || /authentication error/i.test(msgStr)) {
                    throw new Error('Backend Cloudflare Worker gagal menulis ke KV (Authentication error 10000). Periksa izin KV Write pada token Worker.');
                }
                throw new Error(msgStr);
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
        return kvFetch('/set', {
            method: 'POST',
            body: { key: String(key), value }
        });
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
        const heartbeatSec = Number.isFinite(heartbeatRaw) ? Math.max(8, Math.min(120, heartbeatRaw)) : 20;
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
        if (state.modalOpen || isInlineHostActive()) {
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
        if (!ws || typeof ws !== 'object') return { claimedTxIds: [] };
        if (!ws.altaSocial || typeof ws.altaSocial !== 'object') {
            ws.altaSocial = { claimedTxIds: [], updatedAt: Date.now() };
        }
        if (!Array.isArray(ws.altaSocial.claimedTxIds)) {
            ws.altaSocial.claimedTxIds = [];
        }
        return ws.altaSocial;
    }

    function readClaimedStorageSet(accountId) {
        const out = new Set();
        try {
            if (globalScope.localStorage && accountId) {
                const raw = globalScope.localStorage.getItem(CLAIMED_TX_STORAGE_PREFIX + accountId);
                if (raw) {
                    const arr = JSON.parse(raw);
                    if (Array.isArray(arr)) arr.forEach(x => { if (x) out.add(String(x)); });
                }
            }
        } catch (e) {}
        const ws = getWorldState();
        if (ws && ws.altaSocial && Array.isArray(ws.altaSocial.claimedTxIds)) {
            ws.altaSocial.claimedTxIds.forEach(x => { if (x) out.add(String(x)); });
        }
        return out;
    }

    function isTxClaimed(accountId, txId) {
        if (!txId) return false;
        return readClaimedStorageSet(accountId).has(String(txId));
    }

    function markTxClaimed(accountId, txId) {
        if (!txId) return;
        const cleanTx = String(txId);
        const ws = getWorldState();
        if (ws) {
            const meta = ensureSocialMetaOnState(ws);
            if (!meta.claimedTxIds.includes(cleanTx)) {
                meta.claimedTxIds.push(cleanTx);
                if (meta.claimedTxIds.length > 250) {
                    meta.claimedTxIds = meta.claimedTxIds.slice(-250);
                }
            }
            meta.updatedAt = Date.now();
        }
        try {
            if (globalScope.localStorage && accountId) {
                const set = readClaimedStorageSet(accountId);
                set.add(cleanTx);
                const list = Array.from(set).slice(-250);
                globalScope.localStorage.setItem(CLAIMED_TX_STORAGE_PREFIX + accountId, JSON.stringify(list));
            }
        } catch (e) {}
    }

    function refreshGameViews() {
        try { if (typeof globalScope.renderStatic === 'function') globalScope.renderStatic(); } catch (e) {}
        try { if (typeof globalScope.renderCharsExtra === 'function') globalScope.renderCharsExtra(); } catch (e) {}
        try { if (typeof globalScope.renderTokoView === 'function') globalScope.renderTokoView(); } catch (e) {}
        try { if (typeof globalScope.renderShowroomHudOnly === 'function') globalScope.renderShowroomHudOnly(); } catch (e) {}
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
        const saveRes = await sealAndSaveStrict('gold', reason || `Debit 1:1 (-${amt} Gold)`);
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
        const saveRes = await sealAndSaveStrict('gold', reason || `Kredit 1:1 (+${amt} Gold)`);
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
        await sealAndSaveStrict('gold', reason || `Refund 1:1 (+${amt} Gold)`);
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

        if (kind === 'material' && ['elemShards', 'appraisalLock', 'couponScraps', 'craftedCoupons'].includes(itemData.nativeKey)) {
            if (!c.materials || typeof c.materials !== 'object') {
                c.materials = { elemShards: 0, appraisalLock: 0, couponScraps: 0, craftedCoupons: 0 };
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
            { key: 'appraisalLock', name: 'Katalis Kunci Appraisal', icon: '🔑', desc: 'Mengunci kategori stat Appraisal' },
            { key: 'couponScraps', name: 'Serpihan Kupon Emas', icon: '🎫', desc: 'Bahan perakitan Kupon Emas' },
            { key: 'craftedCoupons', name: 'Kupon Emas Rakitan', icon: '🎟️', desc: '1x pembelian gratis di Toko' }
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

                const creditRes = await creditGoldExact(amount, `Inbox 1:1 (${val.kind || 'TRANSFER'} • ${txId})`);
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
                safeLog(`[SOSIAL 1:1] ${desc}`);
            }

            state.inboxEntries = remaining;
            if (claimedCount > 0) {
                safeSfx('unlock');
                safeToast(`🪙 Klaim otomatis 1:1 berhasil: +${formatNumber(claimedGold)} Gold!`);
                updateBadgeIndicators();
                if (state.modalOpen) renderPortalBody();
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

    async function buyLimitedShopItem(itemKey) {
        if (state.busyAction) return;
        const snap = getPlayerSnapshot();
        if (!snap.ready) return safeToast('Save karakter belum siap.', true);
        if (snap.locked) return safeToast('Akun sedang terkunci.', true);

        state.busyAction = true;
        renderPortalBody();
        try {
            const latest = await kvGet(itemKey);
            if (!latest || typeof latest !== 'object' || latest.active === false) {
                safeToast('Item tidak tersedia atau sudah dihapus.', true);
                await loadLimitedShop();
                return;
            }
            const curStock = Math.max(0, parseInt(latest.stock, 10) || 0);
            const price = Math.max(0, Math.floor(Number(latest.price) || 0));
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

            // Deduct Gold 1:1 strictly
            const debit = await debitGoldExact(price, `Beli Toko Terbatas: ${latest.name || latest.id}`);
            if (!debit.ok) {
                safeSfx('error');
                safeToast(debit.message, true);
                return;
            }

            // Decrement KV global stock permanently
            const nextStock = Math.max(0, curStock - 1);
            const nextPayload = { ...latest, stock: nextStock, updatedAt: Date.now() };
            try {
                await kvSet(itemKey, nextPayload);
            } catch (kvErr) {
                await refundGoldExact(price, 'Rollback gagal update stok Toko Terbatas');
                safeSfx('error');
                safeToast('Gagal memperbarui stok server. Gold dikembalikan 1:1.', true);
                return;
            }

            // Grant item to player & seal item pillar
            const granted = grantItemToPlayer(latest, 1);
            await sealAndSaveStrict('item', `Item Toko Terbatas: ${latest.name || latest.id}`);
            safeSfx('unlock');
            safeLog(`[TOKO TERBATAS] Membeli ${latest.name} (-${formatNumber(price)} Gold). Sisa stok global: ${nextStock}.`);
            safeToast(`✓ ${granted.label || latest.name} dibeli! (-${formatNumber(price)} Gold)`);
            await loadLimitedShop();
        } catch (err) {
            safeToast((err && err.message) || 'Terjadi kesalahan saat membeli item.', true);
        } finally {
            state.busyAction = false;
            renderPortal();
        }
    }

    // B. TEMAN, PRESENCE ONLINE & MINTA GOLD 1:1
    function getPresenceBadgeMeta(accountId) {
        const aid = normalizeAccountId(accountId);
        const p = aid && state.presenceMap ? state.presenceMap[aid] : null;
        if (!p || !p.lastSeen) {
            return { online: false, status: 'OFFLINE', dot: '⚫', label: 'Offline', color: '#94a3b8' };
        }
        const age = Math.max(0, Date.now() - (Number(p.lastSeen) || 0));
        if (age <= PRESENCE_ONLINE_MS) {
            if (p.inRoom) {
                return { online: true, status: 'IN_ROOM', dot: '🟡', label: p.roomId ? `Room ${p.roomId}` : 'Dalam Room', color: '#fcd34d' };
            }
            return { online: true, status: 'ONLINE', dot: '🟢', label: 'Online', color: '#34d399' };
        }
        return { online: false, status: 'OFFLINE', dot: '⚫', label: `Offline · ${formatTimeAgo(p.lastSeen)}`, color: '#94a3b8' };
    }

    async function fetchPresenceMap(accountIds) {
        const unique = Array.from(new Set((Array.isArray(accountIds) ? accountIds : []).map(normalizeAccountId).filter(isValidTargetAccountId)));
        if (unique.length === 0) return {};
        const keys = unique.map(id => `presence:${id}`);
        const entries = await kvGetMany(keys, 5);
        for (let i = 0; i < entries.length; i++) {
            const e = entries[i];
            const id = unique[i];
            if (e && e.value && typeof e.value === 'object') {
                state.presenceMap[id] = e.value;
            }
        }
        return state.presenceMap;
    }

    async function publishPresenceHeartbeat(force) {
        const snap = getPlayerSnapshot();
        const pol = getSocialPolicy();
        if (!snap.ready || snap.locked || !pol.enabled) return false;
        const now = Date.now();
        const minMs = Math.max(8000, (pol.heartbeat_interval_seconds || 20) * 1000 - 2000);
        if (!force && (now - state.lastHeartbeatAt) < minMs) return false;
        state.lastHeartbeatAt = now;
        const ws = getWorldState();
        const p = ws && ws.player ? ws.player : {};
        try {
            const payload = {
                accountId: snap.accountId,
                playerName: snap.name,
                level: snap.level,
                job: snap.job,
                unlockedFloor: Math.max(1, Number(p.unlockedFloor) || 1),
                inRoom: Boolean(state.activeRoomId),
                roomId: state.activeRoomId || '',
                lastSeen: now
            };
            await kvSet(`presence:${snap.accountId}`, payload);
            state.presenceMap[snap.accountId] = payload;
            return true;
        } catch (e) {
            return false;
        }
    }

    function stopPresenceHeartbeat() {
        if (state.heartbeatTimer) {
            clearInterval(state.heartbeatTimer);
            state.heartbeatTimer = null;
        }
    }

    function startPresenceHeartbeat() {
        stopPresenceHeartbeat();
        const pol = getSocialPolicy();
        const ms = Math.max(8000, (pol.heartbeat_interval_seconds || 20) * 1000);
        state.heartbeatTimer = setInterval(() => {
            if (typeof document !== 'undefined' && document.hidden) return;
            publishPresenceHeartbeat(false);
        }, ms);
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
                    name: String(pDoc.playerName || sd.name || targetId).trim().slice(0, 32),
                    level: Number(pDoc.level || sd.level) || 1,
                    job: String(sd.job || (presDoc && presDoc.job) || 'Adventurer'),
                    unlockedFloor: Number(sd.unlockedFloor || (presDoc && presDoc.unlockedFloor)) || 1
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

    async function loadFriendsList() {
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
            if (state.friends.length > 0) {
                await fetchPresenceMap(state.friends.map(f => f.id)).catch(() => {});
            }
        } catch (e) {
            state.friends = state.friends || [];
        }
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
        if (state.busyAction) return;
        const pol = getSocialPolicy();
        if (!pol.enabled) return safeToast('Fitur Sosial sedang dinonaktifkan Admin.', true);
        if (!pol.friend_requests_enabled) return safeToast('Permintaan Gold 1:1 sedang dinonaktifkan oleh Admin.', true);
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

            // 1. Deduct sender gold 1:1
            const debit = await debitGoldExact(amount, `Kirim Gold 1:1 ke ${requesterId}`);
            if (!debit.ok) {
                safeSfx('error');
                safeToast(debit.message, true);
                return;
            }

            // 2. Write exact 1:1 gold credit to requester's inbox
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
                safeToast('Gagal mengirim ke server. Gold dikembalikan 1:1.', true);
                return;
            }

            // 3. Delete request key
            try { await kvDelete(reqKey); } catch (e) {}
            safeSfx('unlock');
            safeLog(`[MINTA GOLD 1:1] ${snap.name} mengirim ${formatNumber(amount)} Gold ke ${req.fromName || requesterId}.`);
            safeToast(`✓ Terkirim ${formatNumber(amount)} Gold (1:1) ke ${req.fromName || requesterId}!`);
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

            // 1. Deduct buyer gold 1:1 strictly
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
                safeToast('Gagal mengunci pembelian di server. Gold dikembalikan 1:1.', true);
                return;
            }

            // 3. Deliver Gold 1:1 to seller's inbox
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
                safeToast('Gagal mengirim pembayaran ke penjual. Transaksi dibatalkan 1:1.', true);
                return;
            }

            // 4. Grant item to buyer & seal vault
            const granted = grantItemToPlayer(listing, listing.qty || 1);
            await sealAndSaveStrict('item', `Terima Item Marketplace: ${listing.name}`);
            safeSfx('unlock');
            safeLog(`[MARKETPLACE 1:1] Membeli ${listing.name} dari ${listing.sellerName || sellerId} (-${formatNumber(price)} Gold).`);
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
        const silent = Boolean(opts && opts.silent);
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
                await Promise.all([loadGoldRequests(), loadFriendsList()]);
            } else if (screenId === 'market') {
                await syncAndClaimInbox(false);
                await loadMarketplace();
            } else if (screenId === 'room') {
                await Promise.all([loadRoomInvites(), loadFriendsList()]);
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
            renderPortal();
        }
    }

    function updateBadgeIndicators() {
        const reqCount = (state.goldRequests ? state.goldRequests.length : 0) + (state.roomInvites ? state.roomInvites.length : 0);
        const badgeEls = document.querySelectorAll('[data-alta-kv-badge]');
        badgeEls.forEach(el => {
            if (reqCount > 0) {
                el.textContent = String(reqCount);
                el.classList.remove('hidden');
            } else {
                el.classList.add('hidden');
            }
        });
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
                        <div class="akv-title" id="akv-hdr-title">🛒 Toko Terbatas</div>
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

        const navOrder = ['shop', 'goldreq', 'market', 'room', 'events'];
        const navHtml = navOrder.map(k => {
            const m = SCREEN_META[k];
            const active = state.activeScreen === k ? ' is-active' : '';
            const extra = k === 'goldreq' ? reqBadge : '';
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
        if (state.shopItems.length === 0) {
            body.innerHTML = `
                <div class="akv-card akv-empty">
                    <div>Belum ada item di Toko Terbatas saat ini.</div>
                    <button type="button" id="akv-shop-refresh" class="akv-btn" style="margin-top:8px;">🔄 Muat Ulang</button>
                </div>
            `;
            const refBtn = document.getElementById('akv-shop-refresh');
            if (refBtn) refBtn.addEventListener('click', () => loadScreenData('shop'));
            return;
        }
        const snap = getPlayerSnapshot();
        body.innerHTML = state.shopItems.map(item => {
            const stock = Math.max(0, parseInt(item.stock, 10) || 0);
            const price = Math.max(0, Math.floor(Number(item.price) || 0));
            const soldOut = stock <= 0;
            const cantAfford = snap.gold < price;
            const disabled = state.busyAction || soldOut || cantAfford;
            const btnLabel = soldOut ? 'Habis' : (cantAfford ? 'Gold Kurang' : `Beli • ${formatNumber(price)} 🪙`);
            return `
                <div class="akv-card">
                    <div class="akv-row-between">
                        <div style="font-weight:800;font-size:13px;color:#fef3c7;">${escapeHtml(item.icon || '🎁')} ${escapeHtml(item.name || item.id)}</div>
                        <span class="akv-num" style="font-size:11px;font-weight:700;color:${soldOut ? '#fda4af' : '#6ee7b7'};">Stok: ${formatNumber(stock)}</span>
                    </div>
                    ${item.description ? `<div style="font-size:11px;color:#cbd5e1;line-height:1.45;">${escapeHtml(item.description)}</div>` : ''}
                    <div class="akv-row-between" style="padding-top:4px;">
                        <span style="font-size:11px;color:#94a3b8;">${escapeHtml(item.category || 'ITEM')}${item.rarity ? ` · ${escapeHtml(item.rarity)}` : ''}</span>
                        <button type="button" class="akv-btn ${soldOut ? '' : 'akv-btn-gold'}" data-buy-shop="${escapeHtml(item.key)}" ${disabled ? 'disabled' : ''}>${btnLabel}</button>
                    </div>
                </div>
            `;
        }).join('');

        body.querySelectorAll('[data-buy-shop]').forEach(btn => {
            btn.addEventListener('click', () => {
                buyLimitedShopItem(btn.getAttribute('data-buy-shop'));
            });
        });
    }

    function renderGoldReqScreen(body) {
        const snap = getPlayerSnapshot();
        const pol = getSocialPolicy();
        const segHtml = `
            <div class="akv-seg" style="grid-template-columns:1fr 1fr 1fr;">
                <button type="button" id="akv-gr-tab-in" class="akv-seg-btn ${state.goldReqSubTab === 'incoming' ? 'is-active' : ''}">Masuk (${state.goldRequests.length})</button>
                <button type="button" id="akv-gr-tab-send" class="akv-seg-btn ${state.goldReqSubTab === 'send' ? 'is-active' : ''}">Minta Gold</button>
                <button type="button" id="akv-gr-tab-friends" class="akv-seg-btn ${state.goldReqSubTab === 'friends' ? 'is-active' : ''}">Teman (${state.friends.length})</button>
            </div>
        `;

        const disabledBanner = !pol.friend_requests_enabled
            ? `<div class="akv-card" style="border-color:rgba(244,63,94,0.45);color:#fecdd3;font-size:11px;">⛔ Permintaan Pertemanan &amp; Gold 1:1 sedang dinonaktifkan oleh Admin.</div>`
            : '';

        if (state.goldReqSubTab === 'friends') {
            const friendRows = state.friends.length === 0
                ? `<div class="akv-card akv-empty">Belum ada teman tersimpan. Tambahkan ID Teman (ALTA-XXXXXX) di bawah.</div>`
                : state.friends.map(f => {
                    const pres = getPresenceBadgeMeta(f.id);
                    return `
                    <div class="akv-card">
                        <div class="akv-row-between">
                            <div style="min-width:0;">
                                <div style="font-size:13px;font-weight:800;color:#fef3c7;">${escapeHtml(f.name || f.id)}</div>
                                <div style="font-size:11px;color:#94a3b8;">${escapeHtml(f.id)} · <span style="color:${pres.color};font-weight:700;">${pres.dot} ${escapeHtml(pres.label)}</span></div>
                            </div>
                            <div style="display:flex;gap:6px;flex-wrap:wrap;">
                                <button type="button" class="akv-btn akv-btn-cyan" style="min-height:36px;padding:6px 10px;" data-friend-askgold="${escapeHtml(f.id)}" ${!pol.friend_requests_enabled ? 'disabled' : ''}>🪙 Minta Gold</button>
                                <button type="button" class="akv-btn akv-btn-rose" style="min-height:36px;padding:6px 10px;" data-friend-del="${escapeHtml(f.id)}" ${state.busyAction ? 'disabled' : ''}>Hapus</button>
                            </div>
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
                            <div>Lv.${pv.level} · ${escapeHtml(pv.job)} · Lantai ${pv.unlockedFloor} · <span style="color:${pvPres.color};font-weight:700;">${pvPres.dot} ${escapeHtml(pvPres.label)}</span></div>
                        </div>`;
                    })()
                    : `<div style="padding:8px 10px;border-radius:8px;background:#020617;border:1px solid rgba(251,191,36,0.35);font-size:11px;color:#fcd34d;">ID ${escapeHtml(pv.id)} belum tercatat aktif di server KV (masih bisa ditambahkan jika benar).</div>`)
                : '';

            body.innerHTML = segHtml + disabledBanner + `
                <div class="akv-card">
                    <div class="akv-row-between">
                        <span style="font-size:12px;font-weight:800;color:#67e8f9;">Tambah Teman ALTA</span>
                        <span style="font-size:11px;color:#94a3b8;">${state.friends.length}/${pol.max_friends}</span>
                    </div>
                    <div>
                        <label class="akv-label" for="akv-add-friend-id">ID Akun Teman</label>
                        <div style="display:flex;gap:6px;">
                            <input id="akv-add-friend-id" type="text" class="akv-input" placeholder="ALTA-XXXXXX" autocomplete="off" style="flex:1;" value="${pv && pv.id ? escapeHtml(pv.id) : ''}">
                            <button type="button" id="akv-btn-lookup-friend" class="akv-btn akv-btn-cyan" style="min-height:38px;padding:6px 10px;white-space:nowrap;" ${state.busyAction ? 'disabled' : ''}>🔍 Cek</button>
                        </div>
                    </div>
                    ${lookupHtml}
                    <div>
                        <label class="akv-label" for="akv-add-friend-name">Nama Panggilan (Opsional)</label>
                        <input id="akv-add-friend-name" type="text" maxlength="32" class="akv-input" placeholder="Otomatis dari server jika kosong" value="${pv && pv.found ? escapeHtml(pv.name) : ''}">
                    </div>
                    <button type="button" id="akv-btn-add-friend" class="akv-btn akv-btn-gold" ${state.busyAction || !pol.friend_requests_enabled ? 'disabled' : ''}>➕ Tambah Teman</button>
                </div>
            ` + friendRows;
        } else if (state.goldReqSubTab === 'send') {
            const friendQuickChips = state.friends.length > 0
                ? `<div style="display:flex;gap:6px;flex-wrap:wrap;padding-top:2px;">
                    ${state.friends.slice(0, 8).map(f => `<button type="button" class="akv-btn" style="min-height:32px;padding:4px 8px;font-size:11px;" data-pick-friend="${escapeHtml(f.id)}">${escapeHtml(f.name)} (${escapeHtml(f.id)})</button>`).join('')}
                   </div>`
                : '';
            body.innerHTML = segHtml + disabledBanner + `
                <div class="akv-card">
                    <div style="font-size:12px;font-weight:800;color:#67e8f9;">Minta Gold 1:1 ke Teman</div>
                    <div style="font-size:11px;color:#94a3b8;">ID Anda: <strong style="color:#fcd34d;">${escapeHtml(snap.accountId)}</strong></div>
                    ${friendQuickChips}
                    <div>
                        <label class="akv-label" for="akv-req-friend-id">ID Teman Tujuan</label>
                        <input id="akv-req-friend-id" type="text" class="akv-input" placeholder="ALTA-XXXXXX" autocomplete="off">
                    </div>
                    <div>
                        <label class="akv-label" for="akv-req-amount">Nominal Gold (1:1)</label>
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
                                <button type="button" class="akv-btn akv-btn-emerald" data-accept-req="${escapeHtml(req.key)}" ${canSend ? '' : 'disabled'}>${snap.gold < amt ? 'Gold Kurang' : 'Kirim 1:1'}</button>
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

            body.innerHTML = segHtml + disabledBanner + reqCards + notesHtml;
        }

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
                        <div style="font-size:12px;font-weight:800;color:#fcd34d;">Pasang Item ke Marketplace (1:1)</div>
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
                                    : `<button type="button" class="akv-btn akv-btn-emerald" data-buy-market="${escapeHtml(item.key)}" ${canBuy ? '' : 'disabled'}>${snap.gold < price ? 'Gold Kurang' : 'Beli 1:1'}</button>`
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

    function renderEventsScreen(body) {
        const list = state.showEndedEvents
            ? state.events
            : state.events.filter(ev => ev.active !== false);

        if (list.length === 0) {
            body.innerHTML = `
                <div class="akv-card akv-empty">
                    <div>${state.showEndedEvents ? 'Belum ada Event dari server.' : 'Tidak ada Event aktif saat ini.'}</div>
                    <button type="button" id="akv-ev-refresh" class="akv-btn" style="margin-top:8px;">🔄 Muat Ulang</button>
                </div>
            `;
            const r = document.getElementById('akv-ev-refresh');
            if (r) r.addEventListener('click', () => loadScreenData('events'));
            return;
        }

        body.innerHTML = list.map(ev => {
            const isActive = ev.active !== false;
            return `
                <div class="akv-card" style="border-color:${isActive ? 'rgba(52,211,153,0.45)' : 'rgba(148,163,184,0.22)'};">
                    <div class="akv-row-between">
                        <div style="font-size:13px;font-weight:800;color:${isActive ? '#fef3c7' : '#cbd5e1'};">${escapeHtml(ev.title || ev.id)}</div>
                        <span style="font-size:11px;font-weight:800;color:${isActive ? '#34d399' : '#94a3b8'};">${isActive ? 'AKTIF' : 'SELESAI'}</span>
                    </div>
                    ${ev.description ? `<div style="font-size:12px;color:#e2e8f0;line-height:1.45;">${escapeHtml(ev.description)}</div>` : ''}
                    ${ev.rewardText ? `<div style="font-size:11px;color:#fcd34d;">Hadiah: ${escapeHtml(ev.rewardText)}</div>` : ''}
                    <div style="font-size:10px;color:#94a3b8;">Diperbarui: ${formatTimeAgo(ev.updatedAt || ev.createdAt)}</div>
                </div>
            `;
        }).join('');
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
        if (state.loading && !(state.activeScreen === 'room' && state.activeRoom)) {
            body.innerHTML = '<div class="akv-card akv-empty">Memuat data dari Cloudflare Workers...</div>';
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
        if (!SCREEN_META[screenId]) return;
        state.activeScreen = screenId;
        state.menuOpen = false;
        savePrefs();
        if (screenId !== 'room') stopRoomPolling();
        renderPortal();
        loadScreenData(screenId);
    }

    function mountInline(containerId, screenId) {
        ensureStylesInjected();
        state.inlineContainerId = String(containerId || '');
        if (screenId && SCREEN_META[screenId]) {
            state.activeScreen = screenId;
            savePrefs();
        }
        init();
        renderPortalBody();
        syncAndClaimInbox(false).then(() => loadScreenData(state.activeScreen));
    }

    function openPortal(screenId) {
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

    function init() {
        if (state.initialized) return;
        state.initialized = true;
        loadPrefs();

        setTimeout(() => {
            syncAndClaimInbox(false);
            loadGoldRequests().catch(() => {});
            loadRoomInvites().catch(() => {});
            publishPresenceHeartbeat(true);
        }, 900);

        startPresenceHeartbeat();

        if (!state.inboxPollTimer) {
            state.inboxPollTimer = setInterval(() => {
                if (typeof document !== 'undefined' && document.hidden) return;
                syncAndClaimInbox(false);
                loadGoldRequests().catch(() => {});
                loadRoomInvites().catch(() => {});
                if ((state.modalOpen || isInlineHostActive()) && !state.busyAction && !state.loading) {
                    if (state.activeScreen !== 'room' || !state.activeRoomId) {
                        loadScreenData(state.activeScreen, { silent: true }).catch(() => {});
                    }
                }
            }, BACKGROUND_INBOX_INTERVAL_MS);
        }

        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', () => {
                if (!document.hidden) {
                    syncAndClaimInbox(false);
                    publishPresenceHeartbeat(false);
                    if ((state.modalOpen || isInlineHostActive()) && state.activeScreen === 'room' && state.activeRoomId) {
                        pollActiveRoomOnce(false);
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
    }

    const AltaSocial = {
        WORKER_BASE_URL,
        init,
        mountInline,
        open: openPortal,
        close: closePortal,
        switchScreen,
        setSocialConfig,
        getSocialPolicy,
        syncInbox: syncAndClaimInbox,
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
            loadFriendsList,
            loadRoomInvites,
            lookupFriendPreview,
            publishPresenceHeartbeat,
            fetchPresenceMap
        }
    };

    globalScope.AltaSocial = AltaSocial;
})(typeof window !== 'undefined' ? window : globalThis);
