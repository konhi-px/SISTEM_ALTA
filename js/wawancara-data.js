/* ==========================================================================
   ALTA INTERVIEW DATA — Hybrid Config Loader, Merger, Sanitasi & Isolasi Akun
   Classic script (non-module), relative paths only.
   ========================================================================== */
(function (global) {
    'use strict';

    const API_BASE = 'https://alta-social-backend.opguwehmc.workers.dev';
    const BASELINE_URL = './interview-config.json';
    const CONFIG_SYNC_CHANNEL = 'alta_config_sync';
    const SAVE_KEY = 'SISTEM_ALTA_CANON_V6';
    const PLAYER_KEY_STORAGE = 'ALTA_PLAYER_KEY';
    const GALLERY_PREFIX = 'ALTA_INTERVIEW_GALLERY_V1:';
    const STATS_LOCAL_PREFIX = 'ALTA_INTERVIEW_STATS_V1:';
    const FOCUS_DEBOUNCE_MS = 12000;

    const DEFAULT_FALLBACK = {
        schemaVersion: 1,
        configVersion: 1,
        liveVersion: 1,
        enabled: true,
        maintenanceMessage: 'Ruang Wawancara ALTA sedang ditutup sementara.',
        modes: {
            soloApplicant: true,
            soloHrd: true,
            passAndPlay: true,
            duelAi: true,
            onlineRoom: false
        },
        aiMode: 'smart_local',
        roastLevel: 'komedi',
        persona: {
            hrdName: 'HRD ALTA',
            department: 'DIVISI REKRUTMEN ALTA',
            defaultMood: 'judes'
        },
        timers: {
            hrdTurnSeconds: 25,
            submitCooldownSeconds: 3
        },
        economy: {
            entryFeeGold: 0,
            rewardAcceptedGold: 0,
            rewardInternGold: 0,
            rewardSourceWallet: 'vault',
            dailyRewardLimit: 3
        },
        audio: {
            ttsEnabledDefault: true
        },
        blockedWords: [],
        titles: [],
        roastRules: [],
        rainQuotes: ['Minimal payungnya estetik...'],
        npcApplicants: [],
        chaosEvents: [
            { id: 'orang_dalam', name: 'Orang Dalam', icon: '✨', defaultDurationSec: 180, acceptChanceBoost: 45, bannerText: 'EVENT ORANG DALAM AKTIF!', theme: 'gold' },
            { id: 'party', name: 'Party Kantor', icon: '🎉', defaultDurationSec: 180, acceptChanceBoost: 25, bannerText: 'PARTY KANTOR AKTIF!', theme: 'party' },
            { id: 'kebakaran', name: 'Kebakaran', icon: '🔥', defaultDurationSec: 120, acceptChanceBoost: -10, bannerText: 'KEBAKARAN! HRD PANIK!', theme: 'fire' },
            { id: 'ceo_lewat', name: 'CEO Lewat', icon: '👔', defaultDurationSec: 120, acceptChanceBoost: 15, bannerText: 'CEO SEDANG LEWAT!', theme: 'ceo' },
            { id: 'meteor', name: 'Meteor', icon: '☄️', defaultDurationSec: 120, acceptChanceBoost: 5, bannerText: 'HUJAN METEOR!', theme: 'meteor' }
        ],
        activeChaosEvent: null
    };

    let baseline = deepClone(DEFAULT_FALLBACK);
    let liveOverride = null;
    let merged = deepClone(DEFAULT_FALLBACK);
    let lastLiveFetchAt = 0;
    let lastFocusFetchAt = 0;
    let inflightLive = null;
    const listeners = [];
    let syncChannel = null;

    function deepClone(obj) {
        try { return JSON.parse(JSON.stringify(obj)); } catch (_) { return obj; }
    }

    function clampInt(val, min, max, fallback) {
        const n = parseInt(val, 10);
        if (!Number.isFinite(n)) return fallback;
        return Math.max(min, Math.min(max, n));
    }

    function cleanText(raw, maxLen) {
        const limit = maxLen || 240;
        const s = String(raw == null ? '' : raw)
            .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
        return s.slice(0, limit);
    }

    function maskBlockedWords(text, words) {
        const safe = cleanText(text, 280);
        const list = Array.isArray(words) ? words : (merged.blockedWords || []);
        if (!safe || !list.length) return { text: safe, flagged: false, hits: [] };
        let out = safe;
        const hits = [];
        for (let i = 0; i < list.length; i++) {
            const w = String(list[i] || '').trim().toLowerCase();
            if (!w || w.length < 2) continue;
            const esc = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const rx = new RegExp(`\\b${esc}\\b`, 'gi');
            if (rx.test(out)) {
                hits.push(w);
                out = out.replace(rx, '*'.repeat(Math.min(6, w.length)));
            }
        }
        return { text: out, flagged: hits.length > 0, hits };
    }

    function mergeConfigDeterministic(baseRaw, liveRaw) {
        const b = Object.assign({}, deepClone(DEFAULT_FALLBACK), deepClone(baseRaw || {}));
        const l = (liveRaw && typeof liveRaw === 'object') ? liveRaw : null;

        const out = {
            schemaVersion: clampInt(b.schemaVersion, 1, 99, 1),
            configVersion: clampInt(b.configVersion, 1, 999999, 1),
            liveVersion: l ? clampInt(l.liveVersion, 1, 9999999, 1) : 1,
            updatedAt: (l && Number(l.updatedAt)) || Number(b.updatedAt) || Date.now(),
            enabled: (l && l.enabled !== undefined) ? Boolean(l.enabled) : (b.enabled !== false),
            maintenanceMessage: cleanText((l && l.maintenanceMessage) || b.maintenanceMessage || DEFAULT_FALLBACK.maintenanceMessage, 180),
            modes: Object.assign({}, DEFAULT_FALLBACK.modes, b.modes || {}, (l && l.modes) || {}),
            aiMode: ((l && l.aiMode) || b.aiMode) === 'hybrid_llm' ? 'hybrid_llm' : 'smart_local',
            roastLevel: ['santai', 'komedi', 'pedas'].includes(String((l && l.roastLevel) || b.roastLevel || '').toLowerCase())
                ? String((l && l.roastLevel) || b.roastLevel).toLowerCase()
                : 'komedi',
            persona: Object.assign({}, DEFAULT_FALLBACK.persona, b.persona || {}, (l && l.persona) || {}),
            timers: Object.assign({}, DEFAULT_FALLBACK.timers, b.timers || {}, (l && l.timers) || {}),
            economy: Object.assign({}, DEFAULT_FALLBACK.economy, b.economy || {}, (l && l.economy) || {}),
            audio: Object.assign({}, DEFAULT_FALLBACK.audio, b.audio || {}, (l && l.audio) || {}),
            blockedWords: Array.isArray(l && l.blockedWords)
                ? l.blockedWords.map(w => cleanText(w, 32).toLowerCase()).filter(Boolean)
                : (Array.isArray(b.blockedWords) ? b.blockedWords.slice() : []),
            titles: Array.isArray(l && l.titles) && l.titles.length
                ? l.titles.map(t => Object.assign({}, t))
                : (Array.isArray(b.titles) ? b.titles.map(t => Object.assign({}, t)) : []),
            roastRules: Array.isArray(l && l.roastRules) && l.roastRules.length
                ? l.roastRules.map(r => Object.assign({}, r))
                : (Array.isArray(b.roastRules) ? b.roastRules.map(r => Object.assign({}, r)) : []),
            rainQuotes: Array.isArray(l && l.rainQuotes) && l.rainQuotes.length
                ? l.rainQuotes.slice()
                : (Array.isArray(b.rainQuotes) ? b.rainQuotes.slice() : DEFAULT_FALLBACK.rainQuotes.slice()),
            npcApplicants: Array.isArray(l && l.npcApplicants) && l.npcApplicants.length
                ? l.npcApplicants.map(n => Object.assign({}, n))
                : (Array.isArray(b.npcApplicants) ? b.npcApplicants.map(n => Object.assign({}, n)) : []),
            chaosEvents: Array.isArray(b.chaosEvents) && b.chaosEvents.length
                ? b.chaosEvents.map(c => Object.assign({}, c))
                : deepClone(DEFAULT_FALLBACK.chaosEvents),
            activeChaosEvent: null
        };

        out.persona.hrdName = cleanText(out.persona.hrdName || 'HRD ALTA', 36);
        out.persona.department = cleanText(out.persona.department || 'DIVISI REKRUTMEN ALTA', 48);
        const validMoods = ['ramah', 'curiga', 'judes', 'panik', 'ngantuk', 'ceo'];
        out.persona.defaultMood = validMoods.includes(String(out.persona.defaultMood).toLowerCase())
            ? String(out.persona.defaultMood).toLowerCase()
            : 'judes';

        out.timers.hrdTurnSeconds = clampInt(out.timers.hrdTurnSeconds, 10, 60, 25);
        out.timers.submitCooldownSeconds = clampInt(out.timers.submitCooldownSeconds, 1, 30, 3);

        out.economy.entryFeeGold = clampInt(out.economy.entryFeeGold, 0, 500000, 0);
        out.economy.rewardAcceptedGold = clampInt(out.economy.rewardAcceptedGold, 0, 500000, 0);
        out.economy.rewardInternGold = clampInt(out.economy.rewardInternGold, 0, 500000, 0);
        out.economy.rewardSourceWallet = (out.economy.rewardSourceWallet === 'tower_quiz' || out.economy.rewardSourceWallet === 'quiz' || out.economy.rewardSourceWallet === 'tower')
            ? out.economy.rewardSourceWallet
            : 'vault';
        out.economy.dailyRewardLimit = clampInt(out.economy.dailyRewardLimit, 0, 50, 3);

        Object.keys(DEFAULT_FALLBACK.modes).forEach(k => {
            out.modes[k] = Boolean(out.modes[k]);
        });
        out.audio.ttsEnabledDefault = out.audio.ttsEnabledDefault !== false;

        if (l && l.activeChaosEvent && typeof l.activeChaosEvent === 'object') {
            const ev = l.activeChaosEvent;
            const exp = Number(ev.expiresAt) || 0;
            if (ev.id && exp > Date.now()) {
                out.activeChaosEvent = {
                    id: cleanText(ev.id, 32),
                    name: cleanText(ev.name || ev.id, 40),
                    icon: cleanText(ev.icon || '⚡', 8),
                    bannerText: cleanText(ev.bannerText || '', 160),
                    theme: cleanText(ev.theme || ev.id, 24),
                    acceptChanceBoost: clampInt(ev.acceptChanceBoost, -50, 80, 0),
                    startedAt: Number(ev.startedAt) || Date.now(),
                    expiresAt: exp
                };
            }
        }

        return out;
    }

    function notifyListeners(reason) {
        for (let i = 0; i < listeners.length; i++) {
            try { listeners[i](merged, reason || 'update'); } catch (_) {}
        }
    }

    async function loadBaseline() {
        try {
            const res = await fetch(`${BASELINE_URL}?t=${Date.now()}`, { cache: 'no-store' });
            if (res.ok) {
                const json = await res.json();
                if (json && typeof json === 'object') {
                    baseline = json;
                    merged = mergeConfigDeterministic(baseline, liveOverride);
                    notifyListeners('baseline');
                }
            }
        } catch (_) {}
        return baseline;
    }

    async function loadLiveOverride(opts) {
        const force = Boolean(opts && opts.force);
        const now = Date.now();
        if (!force && inflightLive) return inflightLive;
        if (!force && lastLiveFetchAt > 0 && (now - lastLiveFetchAt) < 1500) return merged;

        inflightLive = (async () => {
            try {
                const res = await fetch(`${API_BASE}/api/interview/live?t=${now}`, { cache: 'no-store' });
                if (res.ok) {
                    const data = await res.json().catch(() => null);
                    if (data && data.ok) {
                        if (data.baseline && typeof data.baseline === 'object') {
                            baseline = data.baseline;
                        }
                        if (data.live && typeof data.live === 'object') {
                            liveOverride = data.live;
                        }
                        merged = mergeConfigDeterministic(baseline, liveOverride);
                        lastLiveFetchAt = Date.now();
                        notifyListeners((opts && opts.reason) || 'live');
                    }
                }
            } catch (_) {
                // Tetap gunakan baseline statis saat offline
            } finally {
                inflightLive = null;
            }
            return merged;
        })();

        return inflightLive;
    }

    async function init() {
        await loadBaseline();
        await loadLiveOverride({ force: true, reason: 'init' });
        attachSyncListeners();
        return merged;
    }

    function handlePingVersion(remoteVersion) {
        const v = clampInt(remoteVersion, 1, 9999999, 0);
        if (v > 0 && v !== (merged.liveVersion || 1)) {
            loadLiveOverride({ force: true, reason: 'ping_version' });
        }
    }

    function attachSyncListeners() {
        if (!syncChannel && typeof BroadcastChannel === 'function') {
            try {
                syncChannel = new BroadcastChannel(CONFIG_SYNC_CHANNEL);
                syncChannel.onmessage = (ev) => {
                    const msg = ev && ev.data;
                    if (!msg || typeof msg !== 'object') return;
                    if (msg.type === 'INTERVIEW_CONFIG_UPDATED' || msg.type === 'INTERVIEW_CHAOS_UPDATED') {
                        loadLiveOverride({ force: true, reason: msg.type });
                    }
                };
            } catch (_) {}
        }

        if (typeof document !== 'undefined' && !global.__altaInterviewFocusBound) {
            global.__altaInterviewFocusBound = true;
            const onWake = () => {
                if (document.visibilityState === 'hidden') return;
                const now = Date.now();
                if ((now - lastFocusFetchAt) < FOCUS_DEBOUNCE_MS) return;
                lastFocusFetchAt = now;
                loadLiveOverride({ force: true, reason: 'focus' });
            };
            document.addEventListener('visibilitychange', onWake);
            window.addEventListener('focus', onWake);
        }
    }

    function getActiveChaosEvent() {
        const ev = merged.activeChaosEvent;
        if (!ev) return null;
        if (Number(ev.expiresAt) <= Date.now()) {
            merged.activeChaosEvent = null;
            return null;
        }
        return ev;
    }

    function readLocalPlayerContext() {
        let saveObj = null;
        try {
            const raw = global.localStorage && global.localStorage.getItem(SAVE_KEY);
            if (raw) saveObj = JSON.parse(raw);
        } catch (_) {}
        const p = (saveObj && saveObj.player && typeof saveObj.player === 'object') ? saveObj.player : {};
        const accountId = cleanText(p.accountId || '', 24).toUpperCase();
        const playerSecret = (() => {
            try {
                return cleanText(global.localStorage && global.localStorage.getItem(PLAYER_KEY_STORAGE) || '', 48).toUpperCase();
            } catch (_) { return ''; }
        })();
        return {
            accountId: /^ALTA-[A-Z0-9]{4,12}$/.test(accountId) ? accountId : '',
            playerName: cleanText(p.name || 'Pelamar Tamu', 32) || 'Pelamar Tamu',
            playerAvatar: cleanText(p.avatar || '🧑', 8) || '🧑',
            playerJob: cleanText(p.job || 'Petualang', 32) || 'Petualang',
            playerRank: cleanText(p.rankTier || 'F', 8) || 'F',
            gold: Math.max(0, Math.floor(Number(p.gold) || 0)),
            hasServerAuth: Boolean(/^ALTA-[A-Z0-9]{4,12}$/.test(accountId) && playerSecret),
            playerSecret,
            rawSave: saveObj
        };
    }

    function updateLocalGoldMirrored(newGold) {
        if (!Number.isFinite(Number(newGold))) return;
        try {
            const raw = global.localStorage && global.localStorage.getItem(SAVE_KEY);
            if (!raw) return;
            const saveObj = JSON.parse(raw);
            if (saveObj && saveObj.player && typeof saveObj.player === 'object') {
                saveObj.player.gold = Math.max(0, Math.floor(Number(newGold)));
                global.localStorage.setItem(SAVE_KEY, JSON.stringify(saveObj));
            }
        } catch (_) {}
    }

    function getGalleryKey(accountId) {
        const id = accountId && /^ALTA-[A-Z0-9]{4,12}$/.test(accountId) ? accountId : 'GUEST_LOCAL';
        return `${GALLERY_PREFIX}${id}`;
    }

    function getUnlockedTitles(accountId) {
        try {
            const raw = global.localStorage && global.localStorage.getItem(getGalleryKey(accountId));
            const arr = raw ? JSON.parse(raw) : [];
            return Array.isArray(arr) ? Array.from(new Set(arr.map(x => cleanText(x, 64)).filter(Boolean))) : [];
        } catch (_) {
            return [];
        }
    }

    function unlockTitleLocal(accountId, titleId) {
        const tid = cleanText(titleId, 64);
        if (!tid) return getUnlockedTitles(accountId);
        const list = getUnlockedTitles(accountId);
        if (!list.includes(tid)) {
            list.push(tid);
            try {
                if (global.localStorage) {
                    global.localStorage.setItem(getGalleryKey(accountId), JSON.stringify(list));
                }
            } catch (_) {}
        }
        return list;
    }

    function mergeUnlockedTitlesFromServer(accountId, serverList) {
        if (!Array.isArray(serverList)) return getUnlockedTitles(accountId);
        const set = new Set(getUnlockedTitles(accountId));
        serverList.forEach(t => {
            const tid = cleanText(t, 64);
            if (tid) set.add(tid);
        });
        const mergedList = Array.from(set);
        try {
            if (global.localStorage) {
                global.localStorage.setItem(getGalleryKey(accountId), JSON.stringify(mergedList));
            }
        } catch (_) {}
        return mergedList;
    }

    function getLocalStats(accountId) {
        const id = accountId && /^ALTA-[A-Z0-9]{4,12}$/.test(accountId) ? accountId : 'GUEST_LOCAL';
        try {
            const raw = global.localStorage && global.localStorage.getItem(`${STATS_LOCAL_PREFIX}${id}`);
            const obj = raw ? JSON.parse(raw) : null;
            if (obj && typeof obj === 'object') {
                return {
                    DITERIMA: Math.max(0, parseInt(obj.DITERIMA, 10) || 0),
                    DITOLAK: Math.max(0, parseInt(obj.DITOLAK, 10) || 0),
                    MAGANG: Math.max(0, parseInt(obj.MAGANG, 10) || 0),
                    DIUSIR: Math.max(0, parseInt(obj.DIUSIR, 10) || 0)
                };
            }
        } catch (_) {}
        return { DITERIMA: 0, DITOLAK: 0, MAGANG: 0, DIUSIR: 0 };
    }

    function recordLocalStat(accountId, verdict) {
        const id = accountId && /^ALTA-[A-Z0-9]{4,12}$/.test(accountId) ? accountId : 'GUEST_LOCAL';
        const stats = getLocalStats(id);
        if (stats[verdict] !== undefined) stats[verdict] += 1;
        try {
            if (global.localStorage) {
                global.localStorage.setItem(`${STATS_LOCAL_PREFIX}${id}`, JSON.stringify(stats));
            }
        } catch (_) {}
        return stats;
    }

    function onConfigChange(fn) {
        if (typeof fn === 'function') listeners.push(fn);
    }

    function getConfig() {
        return merged;
    }

    global.ALTA_INTERVIEW_DATA = {
        API_BASE,
        init,
        loadBaseline,
        loadLiveOverride,
        handlePingVersion,
        getConfig,
        getActiveChaosEvent,
        onConfigChange,
        cleanText,
        maskBlockedWords,
        readLocalPlayerContext,
        updateLocalGoldMirrored,
        getUnlockedTitles,
        unlockTitleLocal,
        mergeUnlockedTitlesFromServer,
        getLocalStats,
        recordLocalStat
    };
})(window);
