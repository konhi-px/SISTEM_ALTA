/**
 * ALTA Social, Closed Economy (1:1), Dynamic Ecosystem, 5-Layer Drive Vault & Punishment Backend
 * Binding di wrangler.toml / Dashboard Workers:
 * - KV Namespace binding: ALTA_KV (atau ALTA_SOCIAL_KV / KV / ALTA_DATA)
 * - Optional Secret: ADMIN_SECRET / ADMIN_TOKEN / DRIVE_VAULT_SECRET
 */

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Master-Token, X-Admin-Token, X-Alta-Account-Id',
    'Access-Control-Expose-Headers': 'X-Alta-Catalog-Version, X-Alta-Ecosystem-Version, X-Alta-Cache',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    'Pragma': 'no-cache',
    'Expires': '0'
};

const PRESENCE_ONLINE_WINDOW_MS = 180000;
const PRESENCE_CACHE_MAX_AGE_SEC = 30;
const CATALOG_DRIVE_CONFIG_KEY = 'config:catalog_drive';
const CATALOG_EDGE_CACHE_MAX_AGE_SEC = 86400;
const CATALOG_POINTER_CACHE_MAX_AGE_SEC = 60;

// Konstanta Sistem Ekonomi Tertutup 1:1 & Ekosistem Dinamis
const UNIVERSE_TOTAL_GOLD = 10000000;
const ECONOMY_VAULT_KEY = 'economy:gold_vault';
const GOLD_MINT_DURATION_MS = 86400000; // 1 Gold = 24 jam real-time (86.400.000 ms)

const ECOSYSTEM_CONFIG_KEY = 'config:ecosystem';
const ECOSYSTEM_EDGE_CACHE_MAX_AGE_SEC = 300;

const ONLINE_USERS_CACHE_URL = 'https://internal.alta/online-users';
const ONLINE_USERS_TTL_MS = 300000; // 5 menit (0-KV)
const ONLINE_USERS_TTL_SEC = 300;

const MASTER_KEY_CONFIG_KEY = 'master:key_config';
const MASTER_SESSION_PREFIX = 'master:session:';
const MASTER_SESSION_TTL_SEC = 43200; // 12 jam
const MASTER_MAX_FAIL_ATTEMPTS = 5;
const MASTER_LOCKOUT_MS = 900000; // 15 menit anti brute-force

const TICKETS_VAULT_KEY = 'artifacts:unique_tickets';
const TICKET_EXPIRY_MS = 86400000; // 24 jam otomatis kembali ke Admin
const VALID_TICKET_TIERS = ['EMAS', 'PERAK', 'KAYU'];

const BUG_REPORTS_KEY = 'logs:bug_reports';
const PERMANENT_BAN_TIMESTAMP = 9999999999999;

const CACHEABLE_PRESENCE_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Master-Token, X-Admin-Token, X-Alta-Account-Id',
    'Access-Control-Expose-Headers': 'X-Alta-Catalog-Version, X-Alta-Ecosystem-Version, X-Alta-Cache',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': `public, max-age=${PRESENCE_CACHE_MAX_AGE_SEC}`
};

const CACHEABLE_CATALOG_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Master-Token, X-Admin-Token, X-Alta-Account-Id',
    'Access-Control-Expose-Headers': 'X-Alta-Catalog-Version, X-Alta-Ecosystem-Version, X-Alta-Cache',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': `public, max-age=${CATALOG_EDGE_CACHE_MAX_AGE_SEC}`
};

const CACHEABLE_ECOSYSTEM_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Master-Token, X-Admin-Token, X-Alta-Account-Id',
    'Access-Control-Expose-Headers': 'X-Alta-Catalog-Version, X-Alta-Ecosystem-Version, X-Alta-Cache',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': `public, max-age=${ECOSYSTEM_EDGE_CACHE_MAX_AGE_SEC}`
};

function jsonResponse(payload, status = 200, extraHeaders = null) {
    return new Response(JSON.stringify(payload), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            ...CORS_HEADERS,
            ...(extraHeaders || {})
        }
    });
}

function getKvBinding(env) {
    return (env && (env.ALTA_KV || env.ALTA_SOCIAL_KV || env.KV || env.ALTA_DATA)) || null;
}

const ADMIN_WRITE_PREFIXES = [
    'config:',
    'banlist:',
    'catalog:item:',
    'event:',
    'shop:item:',
    'economy:',
    'artifacts:',
    'logs:',
    'master:'
];

function isAdminOnlyKey(key) {
    return ADMIN_WRITE_PREFIXES.some((prefix) => String(key || '').startsWith(prefix));
}

function normalizeAccountId(raw) {
    return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
}

function isValidAccountId(id) {
    return /^ALTA-[A-Z0-9]{4,16}$/.test(id);
}

function isValidDriveFileId(id) {
    return typeof id === 'string' && /^[a-zA-Z0-9_-]{10,120}$/.test(id.trim());
}

async function kvGetJson(kv, key) {
    const raw = await kv.get(key, 'text');
    if (raw === null) return null;
    try {
        return JSON.parse(raw);
    } catch (_) {
        return raw;
    }
}

async function kvListAllKeys(kv, prefix) {
    const allKeys = [];
    let cursor = undefined;
    let guard = 0;
    do {
        const page = await kv.list({ prefix, limit: 1000, cursor });
        if (page && Array.isArray(page.keys)) {
            for (const entry of page.keys) {
                if (entry && entry.name) allKeys.push(entry.name);
            }
        }
        cursor = (page && !page.list_complete && page.cursor) ? page.cursor : undefined;
        guard++;
    } while (cursor && guard < 25);
    return allKeys;
}

async function runPool(items, concurrency, workerFn) {
    const queue = Array.isArray(items) ? items.slice() : [];
    const results = [];
    const limit = Math.max(1, Math.min(concurrency || 6, queue.length || 1));
    const runners = [];
    for (let i = 0; i < limit; i++) {
        runners.push((async () => {
            while (queue.length > 0) {
                const next = queue.shift();
                results.push(await workerFn(next));
            }
        })());
    }
    await Promise.all(runners);
    return results;
}

function canonicalStringify(value) {
    if (value === null) return 'null';
    const t = typeof value;
    if (t === 'boolean' || t === 'string') return JSON.stringify(value);
    if (t === 'number') {
        if (!Number.isFinite(value)) return 'null';
        return Object.is(value, -0) ? '0' : JSON.stringify(value);
    }
    if (t === 'undefined' || t === 'function' || t === 'symbol') return 'null';
    if (Array.isArray(value)) {
        const out = new Array(value.length);
        for (let i = 0; i < value.length; i++) {
            const v = value[i];
            out[i] = (v === undefined || typeof v === 'function' || typeof v === 'symbol') ? 'null' : canonicalStringify(v);
        }
        return '[' + out.join(',') + ']';
    }
    const keys = Object.keys(value).sort();
    const parts = [];
    for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        const v = value[k];
        if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
        parts.push(JSON.stringify(k) + ':' + canonicalStringify(v));
    }
    return '{' + parts.join(',') + '}';
}

async function sha256Hex(input) {
    const data = new TextEncoder().encode(String(input || ''));
    const digest = await crypto.subtle.digest('SHA-256', data);
    const bytes = new Uint8Array(digest);
    let hex = '';
    for (let i = 0; i < bytes.length; i++) {
        hex += bytes[i].toString(16).padStart(2, '0');
    }
    return hex;
}

function uint8ToBase64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) {
        bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin);
}

function base64ToUint8(b64) {
    const bin = atob(String(b64 || ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
        out[i] = bin.charCodeAt(i);
    }
    return out;
}

function timingSafeEqualStr(a, b) {
    const s1 = String(a || '');
    const s2 = String(b || '');
    if (s1.length !== s2.length || s1.length === 0) return false;
    let diff = 0;
    for (let i = 0; i < s1.length; i++) {
        diff |= s1.charCodeAt(i) ^ s2.charCodeAt(i);
    }
    return diff === 0;
}

function generateRandomTokenHex(byteLen = 32) {
    const arr = new Uint8Array(byteLen);
    crypto.getRandomValues(arr);
    let hex = '';
    for (let i = 0; i < arr.length; i++) {
        hex += arr[i].toString(16).padStart(2, '0');
    }
    return hex;
}

function getClientIp(request) {
    const cfIp = request.headers.get('CF-Connecting-IP');
    if (cfIp) return cfIp.trim();
    const fwd = request.headers.get('X-Forwarded-For');
    if (fwd) return fwd.split(',')[0].trim();
    return 'unknown';
}

/* ==========================================================================
   MASTER KEY SHA-256 AUTH, ANTI BRUTE-FORCE (15 MENIT) & SESI 12 JAM
   ========================================================================== */

function extractMasterTokenFromRequest(request) {
    const hdr = request.headers.get('X-Master-Token') || request.headers.get('X-Admin-Token') || '';
    if (hdr.trim()) return hdr.trim();
    const auth = request.headers.get('Authorization') || '';
    if (/^Master\s+/i.test(auth)) return auth.replace(/^Master\s+/i, '').trim();
    if (/^Bearer\s+ALTA_MS_/i.test(auth)) return auth.replace(/^Bearer\s+/i, '').trim();
    return '';
}

async function verifyMasterSessionToken(request, kv) {
    if (!kv) return null;
    const token = extractMasterTokenFromRequest(request);
    if (!token || token.length < 24) return null;
    const tokenHash = await sha256Hex(token);
    const sessionDoc = await kvGetJson(kv, `${MASTER_SESSION_PREFIX}${tokenHash}`).catch(() => null);
    if (!sessionDoc || typeof sessionDoc !== 'object') return null;
    const now = Date.now();
    if (!sessionDoc.expiresAt || now > Number(sessionDoc.expiresAt)) {
        await kv.delete(`${MASTER_SESSION_PREFIX}${tokenHash}`).catch(() => {});
        return null;
    }
    return { tokenHash, ...sessionDoc };
}

function checkStaticAdminSecret(request, env) {
    const secret = (env && (env.ADMIN_SECRET || env.ADMIN_TOKEN)) ? String(env.ADMIN_SECRET || env.ADMIN_TOKEN).trim() : '';
    if (!secret) return { configured: false, matched: false };
    const auth = request.headers.get('Authorization') || request.headers.get('X-Admin-Token') || '';
    const token = auth.replace(/^Bearer\s+/i, '').trim();
    return { configured: true, matched: timingSafeEqualStr(token, secret) };
}

function checkAdminAuthIfConfigured(request, env, key) {
    const staticAuth = checkStaticAdminSecret(request, env);
    if (!staticAuth.configured || !isAdminOnlyKey(key)) return true;
    return staticAuth.matched;
}

async function checkAdminOrMasterAuth(request, env, kv, requireStrictWhenUnconfigured = true) {
    const staticAuth = checkStaticAdminSecret(request, env);
    if (staticAuth.configured && staticAuth.matched) {
        return { ok: true, mode: 'admin_secret' };
    }
    const masterSession = await verifyMasterSessionToken(request, kv);
    if (masterSession) {
        return { ok: true, mode: 'master_session', session: masterSession };
    }
    if (!staticAuth.configured && !requireStrictWhenUnconfigured) {
        return { ok: true, mode: 'open_fallback' };
    }
    if (!staticAuth.configured) {
        const masterCfg = await kvGetJson(kv, MASTER_KEY_CONFIG_KEY).catch(() => null);
        if (!masterCfg || !masterCfg.keyHash) {
            return { ok: true, mode: 'bootstrap_grace' };
        }
    }
    return { ok: false, error: 'Otorisasi Admin atau Sesi Kunci Master (12 jam) diperlukan.' };
}

async function getMasterLockoutState(request) {
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    if (!cache) return { locked: false, attempts: 0, lockedUntil: 0, cacheKey: null };
    const ipHash = await sha256Hex(getClientIp(request));
    const cacheKey = new Request(`https://internal.alta/master-lockout/${ipHash}`, { method: 'GET' });
    const cached = await cache.match(cacheKey).catch(() => null);
    if (!cached) return { locked: false, attempts: 0, lockedUntil: 0, cacheKey };
    const doc = await cached.json().catch(() => null);
    if (!doc || typeof doc !== 'object') return { locked: false, attempts: 0, lockedUntil: 0, cacheKey };
    const now = Date.now();
    const lockedUntil = Number(doc.lockedUntil) || 0;
    return {
        locked: lockedUntil > now,
        attempts: Math.max(0, parseInt(doc.attempts, 10) || 0),
        lockedUntil,
        remainingMs: Math.max(0, lockedUntil - now),
        cacheKey
    };
}

async function setMasterLockoutState(cacheKey, attempts, lockedUntil) {
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    if (!cache || !cacheKey) return;
    if (attempts <= 0 && lockedUntil <= 0) {
        await cache.delete(cacheKey).catch(() => {});
        return;
    }
    const resp = new Response(JSON.stringify({ attempts, lockedUntil, updatedAt: Date.now() }), {
        status: 200,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'public, max-age=900'
        }
    });
    await cache.put(cacheKey, resp).catch(() => {});
}

function isValidMasterKeyFormat(rawKey) {
    const k = String(rawKey || '').trim();
    return /^ALTA-MASTER-[A-Za-z0-9_-]{6,64}$/.test(k);
}

async function createMasterSession(kv, now) {
    const rawToken = `ALTA_MS_${generateRandomTokenHex(24)}`;
    const tokenHash = await sha256Hex(rawToken);
    const expiresAt = now + (MASTER_SESSION_TTL_SEC * 1000);
    await kv.put(`${MASTER_SESSION_PREFIX}${tokenHash}`, JSON.stringify({
        createdAt: now,
        expiresAt,
        ttlSeconds: MASTER_SESSION_TTL_SEC
    }), { expirationTtl: MASTER_SESSION_TTL_SEC });
    return { sessionToken: rawToken, expiresAt, ttlSeconds: MASTER_SESSION_TTL_SEC };
}

/* ==========================================================================
   INDIKATOR PLAYER ONLINE 0-KV (caches.default 5 MENIT)
   ========================================================================== */

async function readOnlineUsersCache(now = Date.now()) {
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    if (!cache) return { users: {}, onlineCount: 0, onlineList: [], source: 'memory-fallback' };
    const req = new Request(ONLINE_USERS_CACHE_URL, { method: 'GET' });
    const cached = await cache.match(req).catch(() => null);
    if (!cached) return { users: {}, onlineCount: 0, onlineList: [], source: 'cache-miss' };
    const doc = await cached.json().catch(() => null);
    const rawUsers = (doc && doc.users && typeof doc.users === 'object') ? doc.users : {};
    const activeUsers = {};
    const onlineList = [];
    for (const [accId, entry] of Object.entries(rawUsers)) {
        if (!entry || typeof entry !== 'object') continue;
        const lastSeen = Number(entry.lastSeen) || 0;
        if (entry.online !== false && lastSeen > 0 && (now - lastSeen) <= ONLINE_USERS_TTL_MS) {
            activeUsers[accId] = entry;
            onlineList.push(entry);
        }
    }
    onlineList.sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
    return { users: activeUsers, onlineCount: onlineList.length, onlineList, source: 'edge-cache-0kv' };
}

async function writeOnlineUserPing(ctx, meta, now = Date.now()) {
    const accountId = normalizeAccountId(meta && meta.accountId);
    if (!isValidAccountId(accountId)) return null;
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    const isOnline = !(meta && meta.online === false);
    const entry = {
        accountId,
        playerName: String((meta && meta.playerName) || 'Petualang').trim().slice(0, 32) || 'Petualang',
        level: Math.max(1, Math.min(999, parseInt(meta && meta.level, 10) || 1)),
        job: String((meta && meta.job) || 'Adventurer').trim().slice(0, 32) || 'Adventurer',
        rankTier: String((meta && meta.rankTier) || 'F').trim().toUpperCase().slice(0, 8) || 'F',
        online: isOnline,
        lastSeen: isOnline ? now : 0
    };
    if (!cache) {
        return { onlineCount: isOnline ? 1 : 0, entry };
    }
    const state = await readOnlineUsersCache(now);
    if (isOnline) {
        state.users[accountId] = entry;
    } else {
        delete state.users[accountId];
    }
    const onlineList = Object.values(state.users);
    const payload = { users: state.users, updatedAt: now };
    const req = new Request(ONLINE_USERS_CACHE_URL, { method: 'GET' });
    const resp = new Response(JSON.stringify(payload), {
        status: 200,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': `public, max-age=${ONLINE_USERS_TTL_SEC}`
        }
    });
    const putP = cache.put(req, resp).catch(() => {});
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(putP);
    else await putP;
    return { onlineCount: onlineList.length, entry };
}

/* ==========================================================================
   PUSAT KONFIGURASI EKOSISTEM & RANK DINAMIS ('config:ecosystem' + EDGE CACHE)
   ========================================================================== */

function createDefaultEcosystemConfig(now = Date.now()) {
    return {
        gameVersion: '15.0.0',
        updateLogs: [],
        season: {
            number: 1,
            name: 'Season 1: Genesis',
            startedAt: now
        },
        seasonEpoch: 1,
        seasonResetConfig: {
            enabled: true,
            tierDropSteps: 1,
            minResetTier: 'F',
            statResetPercent: 0,
            resetStarsToZero: true
        },
        rankConfig: {
            tiers: [
                { id: 'F', name: 'Rank F', order: 0, starsRequired: 4, icon: '🪨', color: '#94a3b8' },
                { id: 'E', name: 'Rank E', order: 1, starsRequired: 5, icon: '🥉', color: '#cd7f32' },
                { id: 'D', name: 'Rank D', order: 2, starsRequired: 6, icon: '🛡️', color: '#38bdf8' },
                { id: 'C', name: 'Rank C', order: 3, starsRequired: 7, icon: '⚔️', color: '#34d399' },
                { id: 'B', name: 'Rank B', order: 4, starsRequired: 8, icon: '💎', color: '#a78bfa' },
                { id: 'A', name: 'Rank A', order: 5, starsRequired: 10, icon: '🔥', color: '#f97316' },
                { id: 'S', name: 'Rank S', order: 6, starsRequired: 0, icon: '👑', color: '#facc15' }
            ],
            allowDynamicTiersAboveS: true,
            shopRankGateEnabled: true,
            towerRankGateEnabled: true
        },
        events: [],
        shopAppearance: {
            title: 'PASAR // TOKO RESMI',
            accentColor: '#facc15',
            bannerText: ''
        },
        towerAppearance: {
            title: 'MENARA UJIAN ALTA',
            accentColor: '#38bdf8',
            theme: 'obsidian-gold'
        },
        tower: {
            floors: []
        },
        quiz: {
            oneWayMode: true,
            levels: []
        },
        itemsOverride: {},
        buffs: {},
        jobs: [],
        titles: [],
        worldRates: {
            expMultiplier: 1,
            dropMultiplier: 1,
            goldEventBonus: 0
        },
        ecosystemVersion: 1,
        updatedAt: now
    };
}

function stripEcosystemMeta(doc) {
    if (!doc || typeof doc !== 'object') return {};
    const copy = JSON.parse(JSON.stringify(doc));
    delete copy.integrityHash;
    delete copy.lastKnownGood;
    return copy;
}

async function computeEcosystemIntegrityHash(doc) {
    const clean = stripEcosystemMeta(doc);
    return sha256Hex(`ALTA_ECOSYSTEM_V1|${canonicalStringify(clean)}`);
}

function validateEcosystemStructure(doc) {
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
        return { ok: false, error: 'Payload config:ecosystem harus berupa objek JSON.' };
    }
    if (!doc.gameVersion || typeof doc.gameVersion !== 'string') {
        return { ok: false, error: 'gameVersion wajib diisi.' };
    }
    const epoch = Number(doc.seasonEpoch);
    if (!Number.isFinite(epoch) || epoch < 1) {
        return { ok: false, error: 'seasonEpoch minimal 1.' };
    }
    if (!doc.rankConfig || typeof doc.rankConfig !== 'object' || !Array.isArray(doc.rankConfig.tiers) || doc.rankConfig.tiers.length === 0) {
        return { ok: false, error: 'rankConfig.tiers wajib berupa array tier yang tidak kosong.' };
    }
    const seenIds = new Set();
    for (let i = 0; i < doc.rankConfig.tiers.length; i++) {
        const t = doc.rankConfig.tiers[i];
        if (!t || typeof t !== 'object' || !t.id || typeof t.id !== 'string') {
            return { ok: false, error: `Tier rank ke-${i + 1} tidak memiliki id valid.` };
        }
        const tid = String(t.id).trim().toUpperCase();
        if (seenIds.has(tid)) {
            return { ok: false, error: `Duplikasi id rank tier: ${tid}` };
        }
        seenIds.add(tid);
        if (t.starsRequired !== undefined && (!Number.isFinite(Number(t.starsRequired)) || Number(t.starsRequired) < 0)) {
            return { ok: false, error: `starsRequired tidak valid pada tier ${tid}` };
        }
    }
    if (doc.quiz !== undefined && (typeof doc.quiz !== 'object' || doc.quiz === null)) {
        return { ok: false, error: 'quiz harus berupa objek konfigurasi kuis.' };
    }
    if (doc.tower !== undefined && (typeof doc.tower !== 'object' || doc.tower === null)) {
        return { ok: false, error: 'tower harus berupa objek konfigurasi menara.' };
    }
    if (doc.events !== undefined && !Array.isArray(doc.events)) {
        return { ok: false, error: 'events harus berupa array.' };
    }
    if (doc.updateLogs !== undefined && !Array.isArray(doc.updateLogs)) {
        return { ok: false, error: 'updateLogs harus berupa array.' };
    }
    return { ok: true };
}

function getRankTierOrder(ecosystem, tierId) {
    const tiers = (ecosystem && ecosystem.rankConfig && Array.isArray(ecosystem.rankConfig.tiers))
        ? ecosystem.rankConfig.tiers
        : createDefaultEcosystemConfig().rankConfig.tiers;
    const norm = String(tierId || 'F').trim().toUpperCase();
    const idx = tiers.findIndex(t => String(t.id || '').trim().toUpperCase() === norm);
    return idx >= 0 ? idx : 0;
}

function applySeasonEpochSyncToPlayer(playerDoc, ecosystem) {
    if (!playerDoc || typeof playerDoc !== 'object' || !ecosystem) return false;
    const targetEpoch = Math.max(1, parseInt(ecosystem.seasonEpoch, 10) || 1);
    const curEpoch = Math.max(1, parseInt(playerDoc.seasonEpoch, 10) || 1);
    if (curEpoch >= targetEpoch) return false;

    const resetCfg = (ecosystem.seasonResetConfig && typeof ecosystem.seasonResetConfig === 'object')
        ? ecosystem.seasonResetConfig
        : {};
    const tiers = (ecosystem.rankConfig && Array.isArray(ecosystem.rankConfig.tiers) && ecosystem.rankConfig.tiers.length > 0)
        ? ecosystem.rankConfig.tiers
        : createDefaultEcosystemConfig().rankConfig.tiers;

    if (resetCfg.enabled !== false) {
        const dropSteps = Math.max(0, parseInt(resetCfg.tierDropSteps, 10) || 1);
        const minTierIdx = getRankTierOrder(ecosystem, resetCfg.minResetTier || 'F');
        const curTierIdx = getRankTierOrder(ecosystem, playerDoc.rankTier || 'F');
        const nextTierIdx = Math.max(minTierIdx, curTierIdx - dropSteps);
        const nextTierObj = tiers[nextTierIdx] || tiers[0];
        playerDoc.rankTier = String(nextTierObj.id || 'F').trim().toUpperCase();
        if (resetCfg.resetStarsToZero !== false) {
            playerDoc.rankStars = 0;
        }
        const statPct = Math.max(0, Math.min(90, Number(resetCfg.statResetPercent) || 0));
        if (statPct > 0 && playerDoc.saveData && playerDoc.saveData.player && playerDoc.saveData.player.alloc) {
            const alloc = playerDoc.saveData.player.alloc;
            for (const k of Object.keys(alloc)) {
                alloc[k] = Math.max(0, Math.floor((Number(alloc[k]) || 0) * ((100 - statPct) / 100)));
            }
        }
        if (playerDoc.saveData && playerDoc.saveData.player) {
            playerDoc.saveData.player.rankTier = playerDoc.rankTier;
            playerDoc.saveData.player.rankStars = playerDoc.rankStars || 0;
        }
    }
    playerDoc.seasonEpoch = targetEpoch;
    return true;
}

async function purgeEcosystemEdgeCache(request) {
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    if (!cache) return;
    const reqUrl = new URL(request.url);
    await Promise.all([
        cache.delete(new Request(`${reqUrl.origin}/api/ecosystem`, { method: 'GET' })).catch(() => false),
        cache.delete(new Request('https://internal.alta/config-ecosystem', { method: 'GET' })).catch(() => false)
    ]);
}

async function appendBugLogEntry(kv, entry) {
    try {
        const existing = (await kvGetJson(kv, BUG_REPORTS_KEY).catch(() => null)) || {};
        const logs = Array.isArray(existing.logs) ? existing.logs.slice() : [];
        logs.unshift({
            id: `BUG_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
            createdAt: Date.now(),
            status: 'open',
            ...entry
        });
        const nextDoc = {
            ...existing,
            logs: logs.slice(0, 200),
            updatedAt: Date.now()
        };
        await kv.put(BUG_REPORTS_KEY, JSON.stringify(nextDoc));
        return nextDoc;
    } catch (_) {
        return null;
    }
}

async function getValidatedEcosystem(request, ctx, kv, bypassEdgeCache = false) {
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    const internalReq = new Request('https://internal.alta/config-ecosystem', { method: 'GET' });
    if (cache && !bypassEdgeCache) {
        const cached = await cache.match(internalReq).catch(() => null);
        if (cached) {
            const doc = await cached.json().catch(() => null);
            if (doc && typeof doc === 'object' && doc.gameVersion) {
                return { ecosystem: doc, cacheHit: true, rolledBack: false };
            }
        }
    }

    const now = Date.now();
    let doc = await kvGetJson(kv, ECOSYSTEM_CONFIG_KEY).catch(() => null);
    let rolledBack = false;
    let needsSave = false;

    if (!doc || typeof doc !== 'object') {
        doc = createDefaultEcosystemConfig(now);
        doc.integrityHash = await computeEcosystemIntegrityHash(doc);
        doc.lastKnownGood = stripEcosystemMeta(doc);
        needsSave = true;
    } else {
        const structCheck = validateEcosystemStructure(doc);
        let hashValid = false;
        if (structCheck.ok && doc.integrityHash) {
            const expectedHash = await computeEcosystemIntegrityHash(doc);
            hashValid = timingSafeEqualStr(doc.integrityHash, expectedHash);
        }
        if (!structCheck.ok || !hashValid) {
            const candidateGood = (doc.lastKnownGood && typeof doc.lastKnownGood === 'object') ? doc.lastKnownGood : null;
            const goodCheck = candidateGood ? validateEcosystemStructure(candidateGood) : { ok: false };
            const restored = goodCheck.ok ? JSON.parse(JSON.stringify(candidateGood)) : createDefaultEcosystemConfig(now);
            restored.ecosystemVersion = Math.max(1, (Number(doc.ecosystemVersion) || 1) + 1);
            restored.updatedAt = now;
            restored.integrityHash = await computeEcosystemIntegrityHash(restored);
            restored.lastKnownGood = stripEcosystemMeta(restored);
            doc = restored;
            rolledBack = true;
            needsSave = true;
            await appendBugLogEntry(kv, {
                category: 'ecosystem_corruption_rollback',
                severity: 'high',
                message: `config:ecosystem terdeteksi korup (${structCheck.ok ? 'integrityHash mismatch' : structCheck.error}) dan otomatis di-rollback ke lastKnownGood.`,
                status: 'auto_healed'
            });
        }
    }

    if (needsSave) {
        await kv.put(ECOSYSTEM_CONFIG_KEY, JSON.stringify(doc));
    }

    if (cache) {
        const cacheResp = new Response(JSON.stringify(doc), {
            status: 200,
            headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Cache-Control': `public, max-age=${ECOSYSTEM_EDGE_CACHE_MAX_AGE_SEC}`
            }
        });
        const putP = cache.put(internalReq, cacheResp).catch(() => {});
        if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(putP);
        else await putP;
    }

    return { ecosystem: doc, cacheHit: false, rolledBack };
}

async function saveValidatedEcosystem(request, kv, incomingPayload, now = Date.now()) {
    const existing = await kvGetJson(kv, ECOSYSTEM_CONFIG_KEY).catch(() => null);
    const merged = {
        ...createDefaultEcosystemConfig(now),
        ...(existing && typeof existing === 'object' ? stripEcosystemMeta(existing) : {}),
        ...(incomingPayload && typeof incomingPayload === 'object' ? stripEcosystemMeta(incomingPayload) : {})
    };
    const structCheck = validateEcosystemStructure(merged);
    if (!structCheck.ok) {
        return { ok: false, error: structCheck.error };
    }

    let prevGood = null;
    if (existing && typeof existing === 'object') {
        const prevCheck = validateEcosystemStructure(existing);
        if (prevCheck.ok) {
            prevGood = stripEcosystemMeta(existing);
        } else if (existing.lastKnownGood && validateEcosystemStructure(existing.lastKnownGood).ok) {
            prevGood = existing.lastKnownGood;
        }
    }

    merged.ecosystemVersion = Math.max(1, (Number(existing && existing.ecosystemVersion) || 0) + 1);
    merged.updatedAt = now;
    merged.integrityHash = await computeEcosystemIntegrityHash(merged);
    merged.lastKnownGood = prevGood || stripEcosystemMeta(merged);

    await kv.put(ECOSYSTEM_CONFIG_KEY, JSON.stringify(merged));
    await purgeEcosystemEdgeCache(request);
    return { ok: true, ecosystem: merged };
}

/* ==========================================================================
   SISTEM EKONOMI TERTUTUP 1:1 ('economy:gold_vault'), PLAYER LEDGER & MINT 24 JAM
   ========================================================================== */

function createDefaultGoldVault(now = Date.now()) {
    return {
        universeTotalGold: UNIVERSE_TOTAL_GOLD,
        adminVaultGold: UNIVERSE_TOTAL_GOLD,
        towerPoolGold: 0,
        destroyedGold: 0,
        shopStock: {},
        shopPrices: {},
        playerLedger: {},
        mintJob: {
            active: false,
            targetAmount: 0,
            mintedCount: 0,
            startedAt: 0,
            nextCompleteAt: 0,
            lastTickAt: 0,
            durationPerGoldMs: GOLD_MINT_DURATION_MS
        },
        ledgerVersion: 1,
        updatedAt: now
    };
}

function normalizeGoldVault(raw, now = Date.now()) {
    if (!raw || typeof raw !== 'object') return createDefaultGoldVault(now);
    const mj = (raw.mintJob && typeof raw.mintJob === 'object') ? raw.mintJob : {};
    return {
        universeTotalGold: UNIVERSE_TOTAL_GOLD,
        adminVaultGold: Math.max(0, Math.floor(Number(raw.adminVaultGold) || 0)),
        towerPoolGold: Math.max(0, Math.floor(Number(raw.towerPoolGold) || 0)),
        destroyedGold: Math.max(0, Math.floor(Number(raw.destroyedGold) || 0)),
        shopStock: (raw.shopStock && typeof raw.shopStock === 'object' && !Array.isArray(raw.shopStock)) ? { ...raw.shopStock } : {},
        shopPrices: (raw.shopPrices && typeof raw.shopPrices === 'object' && !Array.isArray(raw.shopPrices)) ? { ...raw.shopPrices } : {},
        playerLedger: (raw.playerLedger && typeof raw.playerLedger === 'object' && !Array.isArray(raw.playerLedger)) ? { ...raw.playerLedger } : {},
        mintJob: {
            active: Boolean(mj.active),
            targetAmount: Math.max(0, Math.floor(Number(mj.targetAmount) || 0)),
            mintedCount: Math.max(0, Math.floor(Number(mj.mintedCount) || 0)),
            startedAt: Number(mj.startedAt) || 0,
            nextCompleteAt: Number(mj.nextCompleteAt) || 0,
            lastTickAt: Number(mj.lastTickAt) || 0,
            durationPerGoldMs: GOLD_MINT_DURATION_MS,
            completedAt: Number(mj.completedAt) || 0
        },
        ledgerVersion: Math.max(1, parseInt(raw.ledgerVersion, 10) || 1),
        updatedAt: Number(raw.updatedAt) || now
    };
}

function extractPlayerItemList(playerDoc) {
    if (!playerDoc || typeof playerDoc !== 'object') return [];
    const sd = (playerDoc.saveData && typeof playerDoc.saveData === 'object') ? playerDoc.saveData : {};
    const rawInv = Array.isArray(sd.inventory) ? sd.inventory
        : (Array.isArray(playerDoc.items) ? playerDoc.items
            : (sd.player && Array.isArray(sd.player.inventory) ? sd.player.inventory : []));
    return rawInv.map((entry, idx) => {
        if (typeof entry === 'string') {
            return { id: entry, name: entry, qty: 1, index: idx };
        }
        if (entry && typeof entry === 'object') {
            return {
                id: String(entry.id || entry.itemId || entry.code || `ITEM_${idx}`),
                name: String(entry.name || entry.title || entry.id || `Item #${idx + 1}`),
                type: String(entry.type || entry.category || 'item'),
                tier: String(entry.tier || ''),
                qty: Math.max(1, parseInt(entry.qty || entry.quantity || entry.count, 10) || 1),
                index: idx
            };
        }
        return null;
    }).filter(Boolean);
}

function ensurePlayerLedgerEntry(vault, accountId, playerDoc = null, now = Date.now()) {
    const accId = normalizeAccountId(accountId);
    if (!isValidAccountId(accId)) return null;
    if (!vault.playerLedger || typeof vault.playerLedger !== 'object') {
        vault.playerLedger = {};
    }
    const prev = (vault.playerLedger[accId] && typeof vault.playerLedger[accId] === 'object') ? vault.playerLedger[accId] : {};
    const sdPl = (playerDoc && playerDoc.saveData && playerDoc.saveData.player) ? playerDoc.saveData.player : {};
    const authGold = playerDoc ? getAuthoritativePlayerGold(playerDoc) : Math.max(0, Math.floor(Number(prev.g) || 0));
    const rankTier = String((playerDoc && playerDoc.rankTier) || sdPl.rankTier || prev.r || 'F').trim().toUpperCase();
    const rankStars = Math.max(0, parseInt((playerDoc && playerDoc.rankStars !== undefined) ? playerDoc.rankStars : (sdPl.rankStars !== undefined ? sdPl.rankStars : prev.s), 10) || 0);
    const saveVer = Math.max(1, parseInt((playerDoc && playerDoc.saveVersion) || prev.v, 10) || 1);
    const items = playerDoc ? extractPlayerItemList(playerDoc) : (Array.isArray(prev.items) ? prev.items : []);
    const suspendedUntil = playerDoc && playerDoc.suspendedUntil !== undefined
        ? (Number(playerDoc.suspendedUntil) || 0)
        : (Number(prev.suspendedUntil) || 0);
    const banReason = playerDoc && playerDoc.banReason !== undefined
        ? String(playerDoc.banReason || '')
        : String(prev.banReason || '');
    const anomaly = (playerDoc && playerDoc.anomaly !== undefined)
        ? playerDoc.anomaly
        : (prev.anomaly || null);

    const entry = {
        g: authGold,
        r: rankTier,
        s: rankStars,
        v: saveVer,
        items,
        assets: {
            playerName: String((playerDoc && playerDoc.playerName) || sdPl.name || (prev.assets && prev.assets.playerName) || accId),
            level: Math.max(1, parseInt((playerDoc && playerDoc.level) || sdPl.level || (prev.assets && prev.assets.level), 10) || 1),
            job: String((playerDoc && playerDoc.job) || sdPl.job || (prev.assets && prev.assets.job) || 'Adventurer'),
            title: String((playerDoc && playerDoc.playerTitle) || sdPl.title || (prev.assets && prev.assets.title) || ''),
            customMusicUnlocked: Boolean((playerDoc && playerDoc.permissions && playerDoc.permissions.customMusicUnlocked) || (prev.assets && prev.assets.customMusicUnlocked))
        },
        anomaly,
        suspendedUntil,
        banReason,
        updatedAt: now
    };
    vault.playerLedger[accId] = entry;
    return entry;
}

function processMintJobTick(vault, now = Date.now()) {
    if (!vault || !vault.mintJob || !vault.mintJob.active) {
        return { changed: false, newlyMinted: 0 };
    }
    const job = vault.mintJob;
    const duration = GOLD_MINT_DURATION_MS;
    job.durationPerGoldMs = duration;
    let newlyMinted = 0;

    if (vault.destroyedGold <= 0 || job.mintedCount >= job.targetAmount) {
        job.active = false;
        job.completedAt = now;
        job.lastTickAt = now;
        vault.updatedAt = now;
        return { changed: true, newlyMinted: 0 };
    }

    if (job.nextCompleteAt > 0 && now >= job.nextCompleteAt) {
        const elapsedSteps = Math.floor((now - job.nextCompleteAt) / duration) + 1;
        const remainingTarget = Math.max(0, job.targetAmount - job.mintedCount);
        const canMint = Math.max(0, Math.min(elapsedSteps, remainingTarget, vault.destroyedGold));
        if (canMint > 0) {
            job.mintedCount += canMint;
            vault.adminVaultGold += canMint;
            vault.destroyedGold -= canMint;
            job.nextCompleteAt += canMint * duration;
            newlyMinted = canMint;
            vault.ledgerVersion += 1;
            vault.updatedAt = now;
        }
    }

    job.lastTickAt = now;
    if (job.mintedCount >= job.targetAmount || vault.destroyedGold <= 0) {
        job.active = false;
        job.completedAt = now;
        vault.updatedAt = now;
        return { changed: true, newlyMinted };
    }

    return { changed: newlyMinted > 0, newlyMinted };
}

async function loadGoldVaultWithMintTick(kv, now = Date.now()) {
    const raw = await kvGetJson(kv, ECONOMY_VAULT_KEY).catch(() => null);
    const isNew = !raw || typeof raw !== 'object';
    const vault = normalizeGoldVault(raw, now);
    const tickRes = processMintJobTick(vault, now);
    if (isNew || tickRes.changed) {
        await kv.put(ECONOMY_VAULT_KEY, JSON.stringify(vault));
    }
    return { vault, tickRes };
}

function getAuthoritativePlayerGold(playerDoc) {
    if (!playerDoc || typeof playerDoc !== 'object') return 0;
    return Math.max(0, Math.floor(Number(playerDoc.gold) || 0));
}

function syncGoldIntoPlayerDoc(playerDoc, nextGold) {
    const cleanGold = Math.max(0, Math.floor(Number(nextGold) || 0));
    playerDoc.gold = cleanGold;
    if (playerDoc.saveData && typeof playerDoc.saveData === 'object') {
        if (playerDoc.saveData.player && typeof playerDoc.saveData.player === 'object') {
            playerDoc.saveData.player.gold = cleanGold;
        }
    }
    return cleanGold;
}

async function computeEconomyAudit(kv, vault) {
    const now = Date.now();
    const playerKeys = await kvListAllKeys(kv, 'player:');
    let totalPlayerGold = 0;
    const players = [];
    const anomalies = [];
    await runPool(playerKeys, 12, async (k) => {
        const doc = await kvGetJson(kv, k).catch(() => null);
        if (!doc || typeof doc !== 'object') return;
        const accId = normalizeAccountId(doc.accountId || k.slice('player:'.length));
        if (!isValidAccountId(accId)) return;
        const gold = getAuthoritativePlayerGold(doc);
        totalPlayerGold += gold;
        const ledger = ensurePlayerLedgerEntry(vault, accId, doc, now);
        const sdPl = (doc.saveData && doc.saveData.player) ? doc.saveData.player : {};
        const suspendedUntil = Number(doc.suspendedUntil) || 0;
        const isSuspended = suspendedUntil > now;
        const playerSummary = {
            accountId: accId,
            playerName: String(doc.playerName || sdPl.name || accId),
            level: Math.max(1, parseInt(doc.level || sdPl.level, 10) || 1),
            job: String(doc.job || sdPl.job || 'Adventurer'),
            playerTitle: String(doc.playerTitle || sdPl.title || ''),
            unlockedFloor: Math.max(1, parseInt(doc.unlockedFloor || sdPl.unlockedFloor, 10) || 1),
            gold,
            rankTier: String(doc.rankTier || sdPl.rankTier || 'F').toUpperCase(),
            rankStars: Math.max(0, parseInt(doc.rankStars ?? sdPl.rankStars, 10) || 0),
            seasonEpoch: Math.max(1, parseInt(doc.seasonEpoch, 10) || 1),
            quizCurrentLevel: Math.max(1, parseInt(doc.quizCurrentLevel, 10) || 1),
            saveVersion: Math.max(1, parseInt(doc.saveVersion, 10) || 1),
            items: ledger ? ledger.items : extractPlayerItemList(doc),
            anomaly: doc.anomaly || null,
            suspendedUntil,
            isSuspended,
            banReason: String(doc.banReason || ''),
            cheatFlagged: Boolean(doc.cheatFlagged),
            cheatReason: doc.cheatReason || '',
            cheatDestroyedGold: Math.max(0, parseInt(doc.cheatDestroyedGold, 10) || 0),
            permissions: {
                customMusicUnlocked: Boolean(doc.permissions && doc.permissions.customMusicUnlocked)
            },
            hasActiveKey: Boolean(doc.activeKey),
            activeKey: doc.activeKey || '',
            updatedAt: Number(doc.updatedAt) || 0
        };
        players.push(playerSummary);
        if (doc.anomaly || isSuspended || doc.cheatFlagged) {
            anomalies.push(playerSummary);
        }
    });

    const calculatedTotal = vault.adminVaultGold + vault.towerPoolGold + totalPlayerGold + vault.destroyedGold;
    const auditOk = calculatedTotal === UNIVERSE_TOTAL_GOLD;
    players.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    anomalies.sort((a, b) => {
        const ta = (a.anomaly && a.anomaly.detectedAt) || a.updatedAt || 0;
        const tb = (b.anomaly && b.anomaly.detectedAt) || b.updatedAt || 0;
        return tb - ta;
    });
    return {
        universeTotalGold: UNIVERSE_TOTAL_GOLD,
        adminVaultGold: vault.adminVaultGold,
        towerPoolGold: vault.towerPoolGold,
        totalPlayerGold,
        destroyedGold: vault.destroyedGold,
        calculatedTotal,
        discrepancy: calculatedTotal - UNIVERSE_TOTAL_GOLD,
        auditOk,
        playerCount: players.length,
        players,
        anomalies
    };
}

async function dispatchAdminVerdictLetter(kv, accountId, verdictTitle, verdictLines, now = Date.now()) {
    const cleanId = normalizeAccountId(accountId);
    if (!isValidAccountId(cleanId)) return null;
    const key = `chat:admin:${cleanId}`;
    const existing = (await kvGetJson(kv, key).catch(() => null)) || {};
    const prevMsgs = Array.isArray(existing.messages) ? existing.messages : [];
    const text = `[${verdictTitle}]\n${verdictLines.join('\n')}`.slice(0, 800);
    const msg = {
        id: makeMsgId('VRD'),
        senderRole: 'admin',
        senderId: 'ADMIN',
        senderName: '⚖️ MAHKAMAH ADMIN ALTA',
        tag: 'PUTUSAN_HUKUMAN',
        text,
        createdAt: now
    };
    const thread = {
        accountId: cleanId,
        playerName: existing.playerName || cleanId,
        playerLevel: existing.playerLevel || 1,
        playerJob: existing.playerJob || 'Adventurer',
        unreadForAdmin: Math.max(0, parseInt(existing.unreadForAdmin, 10) || 0),
        unreadForPlayer: Math.max(0, parseInt(existing.unreadForPlayer, 10) || 0) + 1,
        lastMessageAt: now,
        lastSenderRole: 'admin',
        lastPreview: text.slice(0, 100),
        messages: prevMsgs.concat([msg]).slice(-120)
    };
    await kv.put(key, JSON.stringify(thread));
    return msg;
}

async function executeCheatDestruction(kv, accountId, reason, fakeReportedGold = 0, now = Date.now()) {
    const cleanId = normalizeAccountId(accountId);
    const [{ vault }, existingPlayer] = await Promise.all([
        loadGoldVaultWithMintTick(kv, now),
        kvGetJson(kv, `player:${cleanId}`).catch(() => null)
    ]);

    const playerDoc = (existingPlayer && typeof existingPlayer === 'object')
        ? existingPlayer
        : {
            accountId: cleanId,
            playerName: cleanId,
            level: 1,
            gold: 0,
            saveVersion: 1,
            saveData: { player: { name: cleanId, level: 1, gold: 0 } },
            createdAt: now
        };

    const realGoldDestroyed = getAuthoritativePlayerGold(playerDoc);
    const fakeGoldPurged = Math.max(0, Math.floor(Number(fakeReportedGold) || 0) - realGoldDestroyed);

    vault.destroyedGold += realGoldDestroyed;
    vault.ledgerVersion += 1;
    vault.updatedAt = now;

    syncGoldIntoPlayerDoc(playerDoc, 0);
    playerDoc.cheatFlagged = true;
    playerDoc.cheatReason = String(reason || 'ANTI_CHEAT_MASTER_EXECUTION').slice(0, 120);
    playerDoc.cheatDetectedAt = now;
    playerDoc.cheatDestroyedGold = Math.max(0, parseInt(playerDoc.cheatDestroyedGold, 10) || 0) + realGoldDestroyed;
    playerDoc.saveVersion = Math.max(1, parseInt(playerDoc.saveVersion, 10) || 1) + 1;
    playerDoc.anomaly = {
        code: 'ANTI_CHEAT_AUTO_ENFORCED',
        detail: `Pelanggaran ${playerDoc.cheatReason}: ${realGoldDestroyed} Gold asli dihancurkan permanen (1:1).`,
        detectedAt: now,
        realGoldDestroyed,
        fakeGoldPurged
    };
    playerDoc.forceCloudRestore = true;
    playerDoc.updatedAt = now;
    ensurePlayerLedgerEntry(vault, cleanId, playerDoc, now);

    await Promise.all([
        kv.put(ECONOMY_VAULT_KEY, JSON.stringify(vault)),
        kv.put(`player:${cleanId}`, JSON.stringify(playerDoc)),
        appendBugLogEntry(kv, {
            category: 'anti_cheat_gold_destruction',
            severity: 'critical',
            accountId: cleanId,
            message: `Pelaku ${cleanId} terdeteksi (${playerDoc.cheatReason}). Gold asli ${realGoldDestroyed} dihancurkan permanen ke destroyedGold; Gold palsu ${fakeGoldPurged} dimusnahkan.`,
            status: 'enforced'
        })
    ]);

    return {
        accountId: cleanId,
        cheatFlagged: true,
        cheatReason: playerDoc.cheatReason,
        realGoldDestroyed,
        fakeGoldPurged,
        gold: 0,
        vault
    };
}

/* ==========================================================================
   5 LAPIS KEAMANAN GOOGLE DRIVE ('ALTA_PLAYER_VAULT.json' AES-GCM + HMAC)
   ========================================================================== */

async function deriveDriveVaultKeys(env, accountId) {
    const masterSecret = String((env && (env.DRIVE_VAULT_SECRET || env.ADMIN_SECRET || env.ADMIN_TOKEN)) || 'ALTA_SYSTEM_DRIVE_VAULT_2026_V1');
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey(
        'raw',
        enc.encode(`${masterSecret}::${normalizeAccountId(accountId)}`),
        { name: 'PBKDF2' },
        false,
        ['deriveKey']
    );
    const salt = enc.encode(`ALTA_PLAYER_VAULT_SALT_V1::${normalizeAccountId(accountId)}`);
    const [aesKey, hmacKey] = await Promise.all([
        crypto.subtle.deriveKey(
            { name: 'PBKDF2', salt, iterations: 10000, hash: 'SHA-256' },
            baseKey,
            { name: 'AES-GCM', length: 256 },
            false,
            ['encrypt', 'decrypt']
        ),
        crypto.subtle.deriveKey(
            { name: 'PBKDF2', salt, iterations: 10000, hash: 'SHA-256' },
            baseKey,
            { name: 'HMAC', hash: 'SHA-256', length: 256 },
            false,
            ['sign', 'verify']
        )
    ]);
    return { aesKey, hmacKey };
}

async function signVaultEnvelope(hmacKey, metaObj) {
    const bytes = new TextEncoder().encode(canonicalStringify(metaObj));
    const sigBuf = await crypto.subtle.sign('HMAC', hmacKey, bytes);
    const arr = new Uint8Array(sigBuf);
    let hex = '';
    for (let i = 0; i < arr.length; i++) {
        hex += arr[i].toString(16).padStart(2, '0');
    }
    return hex;
}

async function recordFiveLayerAnomaly(kv, vault, accountId, existingPlayerDoc, code, detail, extra = {}, now = Date.now()) {
    const cleanId = normalizeAccountId(accountId);
    const playerDoc = (existingPlayerDoc && typeof existingPlayerDoc === 'object')
        ? existingPlayerDoc
        : {
            accountId: cleanId,
            playerName: cleanId,
            level: 1,
            gold: 0,
            saveVersion: 1,
            saveData: { player: { name: cleanId, level: 1, gold: 0 } },
            createdAt: now
        };
    const anomalyObj = {
        code: String(code || 'FIVE_LAYER_ANOMALY'),
        detail: String(detail || 'Kejanggalan 5 Lapis Google Drive terdeteksi.'),
        detectedAt: now,
        ...extra
    };
    playerDoc.anomaly = anomalyObj;
    playerDoc.updatedAt = now;
    ensurePlayerLedgerEntry(vault, cleanId, playerDoc, now);
    vault.ledgerVersion += 1;
    vault.updatedAt = now;

    await Promise.all([
        kv.put(ECONOMY_VAULT_KEY, JSON.stringify(vault)),
        kv.put(`player:${cleanId}`, JSON.stringify(playerDoc)),
        appendBugLogEntry(kv, {
            category: 'five_layer_drive_anomaly',
            severity: 'critical',
            accountId: cleanId,
            message: `[5-LAPIS DRIVE] ${cleanId} (${anomalyObj.code}): ${anomalyObj.detail}`,
            status: 'open'
        })
    ]);
    return anomalyObj;
}

/* ==========================================================================
   BRANKAS TIKET 1:1 ('artifacts:unique_tickets') & AUTO-EXPIRY 24 JAM
   ========================================================================== */

function normalizeTicketsDoc(raw, now = Date.now()) {
    const doc = (raw && typeof raw === 'object' && Array.isArray(raw.tickets)) ? raw : { tickets: [], updatedAt: now };
    return {
        tickets: doc.tickets.filter(t => t && typeof t === 'object'),
        updatedAt: Number(doc.updatedAt) || now
    };
}

function processTicketExpirations(ticketsDoc, now = Date.now()) {
    let changed = false;
    let returnedCount = 0;
    for (const t of ticketsDoc.tickets) {
        if (t.status === 'ASSIGNED' && Number(t.expiresAt) > 0 && now >= Number(t.expiresAt)) {
            t.lastExpiredFrom = t.assignedAccountId || '';
            t.status = 'AVAILABLE';
            t.assignedAccountId = '';
            t.assignedAt = 0;
            t.expiresAt = 0;
            t.returnedToAdminAt = now;
            t.returnCount = (Number(t.returnCount) || 0) + 1;
            changed = true;
            returnedCount++;
        }
    }
    if (changed) {
        ticketsDoc.updatedAt = now;
    }
    return { changed, returnedCount };
}

async function loadTicketsWithExpirySweep(kv, now = Date.now()) {
    const raw = await kvGetJson(kv, TICKETS_VAULT_KEY).catch(() => null);
    const doc = normalizeTicketsDoc(raw, now);
    const sweep = processTicketExpirations(doc, now);
    if (sweep.changed || !raw) {
        await kv.put(TICKETS_VAULT_KEY, JSON.stringify(doc));
    }
    return { doc, sweep };
}

/* ==========================================================================
   KUNCI BUG & AUTO-HEAL SCAN ('logs:bug_reports')
   ========================================================================== */

function computePlayerHealPatch(doc, ecosystem, now = Date.now()) {
    if (!doc || typeof doc !== 'object') return null;
    const tiers = (ecosystem && ecosystem.rankConfig && Array.isArray(ecosystem.rankConfig.tiers) && ecosystem.rankConfig.tiers.length > 0)
        ? ecosystem.rankConfig.tiers
        : createDefaultEcosystemConfig().rankConfig.tiers;
    const validTierIds = new Set(tiers.map(t => String(t.id || '').trim().toUpperCase()));
    const minTierId = String(tiers[0].id || 'F').trim().toUpperCase();

    const before = {
        gold: doc.gold,
        rankTier: doc.rankTier,
        rankStars: doc.rankStars,
        level: doc.level,
        quizCurrentLevel: doc.quizCurrentLevel
    };
    const fixedFields = [];

    let cleanGold = Number(doc.gold);
    if (!Number.isFinite(cleanGold) || cleanGold < 0 || Math.floor(cleanGold) !== cleanGold) {
        cleanGold = Math.max(0, Math.floor(Number.isFinite(cleanGold) ? cleanGold : 0));
        doc.gold = cleanGold;
        fixedFields.push('gold');
    }
    if (doc.saveData && doc.saveData.player && Number(doc.saveData.player.gold) !== cleanGold) {
        doc.saveData.player.gold = cleanGold;
        fixedFields.push('saveData.player.gold');
    }

    const rawLv = Number(doc.level ?? (doc.saveData && doc.saveData.player && doc.saveData.player.level) ?? 1);
    const cleanLv = (!Number.isFinite(rawLv) || rawLv < 1) ? 1 : Math.min(9999, Math.floor(rawLv));
    if (doc.level !== cleanLv) {
        doc.level = cleanLv;
        fixedFields.push('level');
    }
    if (doc.saveData && doc.saveData.player && doc.saveData.player.level !== cleanLv) {
        doc.saveData.player.level = cleanLv;
    }

    const rawTier = String(doc.rankTier || (doc.saveData && doc.saveData.player && doc.saveData.player.rankTier) || minTierId).trim().toUpperCase();
    const cleanTier = validTierIds.has(rawTier) ? rawTier : minTierId;
    if (doc.rankTier !== cleanTier) {
        doc.rankTier = cleanTier;
        fixedFields.push('rankTier');
    }
    const rawStars = Number(doc.rankStars ?? (doc.saveData && doc.saveData.player && doc.saveData.player.rankStars) ?? 0);
    let cleanStars = (!Number.isFinite(rawStars) || rawStars < 0) ? 0 : Math.floor(rawStars);
    const tierObj = tiers.find(t => String(t.id || '').trim().toUpperCase() === cleanTier);
    if (tierObj && Number(tierObj.starsRequired) > 0 && cleanStars >= Number(tierObj.starsRequired)) {
        let idx = tiers.findIndex(t => String(t.id || '').trim().toUpperCase() === cleanTier);
        let curTier = cleanTier;
        while (idx >= 0 && idx < tiers.length - 1) {
            const reqStars = Number(tiers[idx].starsRequired) || 0;
            if (reqStars > 0 && cleanStars >= reqStars) {
                cleanStars -= reqStars;
                idx++;
                curTier = String(tiers[idx].id || curTier).trim().toUpperCase();
            } else {
                break;
            }
        }
        doc.rankTier = curTier;
        fixedFields.push('rankTier_promotion');
    }
    if (doc.rankStars !== cleanStars) {
        doc.rankStars = cleanStars;
        fixedFields.push('rankStars');
    }
    if (doc.saveData && doc.saveData.player) {
        doc.saveData.player.rankTier = doc.rankTier;
        doc.saveData.player.rankStars = doc.rankStars;
    }

    const rawQuizLv = Number(doc.quizCurrentLevel || 1);
    const cleanQuizLv = (!Number.isFinite(rawQuizLv) || rawQuizLv < 1) ? 1 : Math.floor(rawQuizLv);
    if (doc.quizCurrentLevel !== cleanQuizLv) {
        doc.quizCurrentLevel = cleanQuizLv;
        fixedFields.push('quizCurrentLevel');
    }
    if (!Array.isArray(doc.solvedQuizIds)) {
        doc.solvedQuizIds = [];
        fixedFields.push('solvedQuizIds');
    }
    if (!doc.permissions || typeof doc.permissions !== 'object') {
        doc.permissions = { customMusicUnlocked: false };
        fixedFields.push('permissions');
    } else if (typeof doc.permissions.customMusicUnlocked !== 'boolean') {
        doc.permissions.customMusicUnlocked = Boolean(doc.permissions.customMusicUnlocked);
        fixedFields.push('permissions.customMusicUnlocked');
    }

    if (fixedFields.length === 0) return null;
    doc.updatedAt = now;
    return {
        accountId: normalizeAccountId(doc.accountId),
        fixedFields,
        before,
        after: {
            gold: doc.gold,
            rankTier: doc.rankTier,
            rankStars: doc.rankStars,
            level: doc.level,
            quizCurrentLevel: doc.quizCurrentLevel
        },
        appliedAt: now
    };
}

/* ==========================================================================
   GOOGLE DRIVE KATALOG BRIDGE + PRESENCE + CHAT HELPERS
   ========================================================================== */

async function getCatalogDrivePointerCached(request, ctx, kv, bypassCache = false) {
    if (!kv) return null;
    const reqUrl = new URL(request.url);
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    const ptrCacheReq = new Request(`${reqUrl.origin}/__internal/catalog_drive_ptr`, { method: 'GET' });

    if (!bypassCache && cache) {
        const cachedPtr = await cache.match(ptrCacheReq).catch(() => null);
        if (cachedPtr) {
            try {
                const parsed = await cachedPtr.json();
                if (parsed && typeof parsed === 'object') return parsed.pointer || null;
            } catch (_) {}
        }
    }

    const doc = await kvGetJson(kv, CATALOG_DRIVE_CONFIG_KEY).catch(() => null);
    const pointer = (doc && typeof doc === 'object' && isValidDriveFileId(String(doc.driveFileId || '')))
        ? {
            driveFileId: String(doc.driveFileId).trim(),
            catalogVersion: Number(doc.catalogVersion) || Number(doc.updatedAt) || 1,
            updatedAt: Number(doc.updatedAt) || Number(doc.catalogVersion) || Date.now(),
            fileName: String(doc.fileName || 'ALTA_MASTER_CATALOG.json')
        }
        : null;

    if (cache) {
        const ptrResp = new Response(JSON.stringify({ pointer }), {
            status: 200,
            headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Cache-Control': `public, max-age=${CATALOG_POINTER_CACHE_MAX_AGE_SEC}`
            }
        });
        const putP = cache.put(ptrCacheReq, ptrResp).catch(() => {});
        if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(putP);
        else await putP;
    }
    return pointer;
}

async function purgeCatalogEdgeCaches(request, extraVersion = '') {
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    if (!cache) return false;
    const reqUrl = new URL(request.url);
    const targets = [
        `${reqUrl.origin}/api/catalog`,
        `${reqUrl.origin}/__internal/catalog_drive_ptr`
    ];
    if (extraVersion) {
        targets.push(`${reqUrl.origin}/api/catalog?v=${encodeURIComponent(String(extraVersion))}`);
    }
    await Promise.all(targets.map((u) => cache.delete(new Request(u, { method: 'GET' })).catch(() => false)));
    return true;
}

async function fetchCatalogJsonFromDrive(fileId) {
    if (!isValidDriveFileId(fileId)) {
        throw new Error('ID File Google Drive katalog tidak valid.');
    }
    const cleanId = encodeURIComponent(fileId.trim());
    const candidateUrls = [
        `https://drive.google.com/uc?export=download&id=${cleanId}`,
        `https://drive.usercontent.google.com/download?id=${cleanId}&export=download&confirm=t`
    ];

    let lastErr = 'Gagal mengunduh katalog dari Google Drive.';
    for (const targetUrl of candidateUrls) {
        try {
            const resp = await fetch(targetUrl, {
                method: 'GET',
                redirect: 'follow',
                headers: {
                    'Accept': 'application/json, text/plain;q=0.9, */*;q=0.8',
                    'User-Agent': 'ALTA-Worker-Catalog-Proxy/1.0'
                }
            });
            if (!resp.ok) {
                lastErr = `Google Drive HTTP ${resp.status}`;
                continue;
            }
            const text = await resp.text();
            const trimmed = String(text || '').trim();
            if (!trimmed || trimmed.startsWith('<')) {
                lastErr = 'Google Drive mengembalikan halaman non-JSON (pastikan akses link file publik "Siapa saja yang memiliki link").';
                continue;
            }
            const parsed = JSON.parse(trimmed);
            if (Array.isArray(parsed)) {
                return { format: 'ALTA_MASTER_CATALOG_V1', items: parsed, limitedShop: [] };
            }
            if (parsed && typeof parsed === 'object' && Array.isArray(parsed.items)) {
                return parsed;
            }
            lastErr = 'Struktur ALTA_MASTER_CATALOG.json tidak memiliki array items.';
        } catch (err) {
            lastErr = (err && err.message) ? err.message : String(err);
        }
    }
    throw new Error(lastErr);
}

async function handleGetDriveCatalog(request, ctx, kv) {
    const reqUrl = new URL(request.url);
    const forceRefresh = reqUrl.searchParams.get('refresh') === '1';
    const ptr = await getCatalogDrivePointerCached(request, ctx, kv, forceRefresh);
    if (!ptr || !isValidDriveFileId(ptr.driveFileId)) {
        return jsonResponse({
            ok: false,
            configured: false,
            catalogVersion: 0,
            items: [],
            limitedShop: [],
            error: 'Katalog Google Drive belum dikonfigurasi oleh Admin.'
        }, 404);
    }

    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    const cacheReq = new Request(`${reqUrl.origin}/api/catalog`, { method: 'GET' });
    if (cache && !forceRefresh) {
        const cachedResp = await cache.match(cacheReq).catch(() => null);
        if (cachedResp) {
            const cachedVer = Number(cachedResp.headers.get('X-Alta-Catalog-Version') || 0);
            if (!ptr.catalogVersion || cachedVer === ptr.catalogVersion) {
                const headers = new Headers(cachedResp.headers);
                Object.entries(CACHEABLE_CATALOG_HEADERS).forEach(([k, v]) => headers.set(k, v));
                headers.set('Content-Type', 'application/json; charset=utf-8');
                headers.set('X-Alta-Cache', 'HIT');
                headers.set('X-Alta-Catalog-Version', String(ptr.catalogVersion));
                return new Response(cachedResp.body, { status: cachedResp.status, headers });
            }
        }
    }

    const driveCatalog = await fetchCatalogJsonFromDrive(ptr.driveFileId);
    const effectiveVer = Number(ptr.catalogVersion) || Number(driveCatalog.catalogVersion) || Date.now();
    const payload = {
        ok: true,
        configured: true,
        source: 'google-drive-edge',
        driveFileId: ptr.driveFileId,
        catalogVersion: effectiveVer,
        updatedAt: Number(driveCatalog.updatedAt) || Number(ptr.updatedAt) || effectiveVer,
        items: Array.isArray(driveCatalog.items) ? driveCatalog.items : [],
        limitedShop: Array.isArray(driveCatalog.limitedShop) ? driveCatalog.limitedShop : []
    };

    const resp = new Response(JSON.stringify(payload), {
        status: 200,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            ...CACHEABLE_CATALOG_HEADERS,
            'X-Alta-Cache': 'MISS',
            'X-Alta-Catalog-Version': String(effectiveVer)
        }
    });

    if (cache) {
        const putP = cache.put(cacheReq, resp.clone()).catch(() => {});
        if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(putP);
        else await putP;
    }
    return resp;
}

function computePresenceOnline(pres, now) {
    if (!pres || typeof pres !== 'object') return false;
    if (pres.online === false) return false;
    const lastSeen = Number(pres.lastSeen) || 0;
    return lastSeen > 0 && (now - lastSeen) <= PRESENCE_ONLINE_WINDOW_MS;
}

function computeAdminProfile(rawDoc, now) {
    const doc = (rawDoc && typeof rawDoc === 'object') ? rawDoc : {};
    const adminName = String(doc.adminName || 'Admin ALTA').trim().slice(0, 36) || 'Admin ALTA';
    const adminTitle = String(doc.adminTitle || 'Game Master').trim().slice(0, 40) || 'Game Master';
    const mode = ['auto', 'online', 'offline'].includes(doc.mode) ? doc.mode : 'auto';
    const lastSeen = Number(doc.lastSeen) || 0;
    let online = false;
    if (mode === 'online') online = true;
    else if (mode === 'offline') online = false;
    else online = lastSeen > 0 && (now - lastSeen) <= PRESENCE_ONLINE_WINDOW_MS;
    return {
        adminName,
        adminTitle,
        mode,
        lastSeen,
        online,
        updatedAt: Number(doc.updatedAt) || lastSeen || 0
    };
}

function makeMsgId(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
}

function buildFriendThreadKey(a, b) {
    const pair = [normalizeAccountId(a), normalizeAccountId(b)].sort();
    return { key: `chat:friend:${pair[0]}:${pair[1]}`, threadId: `${pair[0]}:${pair[1]}`, participants: pair };
}

async function touchPresencePiggyback(kv, meta, now) {
    if (!meta || typeof meta !== 'object') return false;
    const accountId = normalizeAccountId(meta.accountId);
    if (!isValidAccountId(accountId)) return false;
    const hasFullMeta = Boolean(meta.playerName && meta.level !== undefined && meta.job);
    const existing = hasFullMeta ? null : await kvGetJson(kv, `presence:${accountId}`).catch(() => null);
    const prev = (existing && typeof existing === 'object') ? existing : {};
    const payload = {
        accountId,
        playerName: String(meta.playerName || prev.playerName || 'Petualang').trim().slice(0, 32) || 'Petualang',
        level: Math.max(1, Math.min(999, parseInt(meta.level !== undefined ? meta.level : prev.level, 10) || 1)),
        job: String(meta.job || prev.job || 'Adventurer').trim().slice(0, 32) || 'Adventurer',
        unlockedFloor: Math.max(1, Math.min(999, parseInt(meta.unlockedFloor !== undefined ? meta.unlockedFloor : prev.unlockedFloor, 10) || 1)),
        inRoom: meta.inRoom !== undefined ? Boolean(meta.inRoom) : Boolean(prev.inRoom),
        roomId: meta.roomId !== undefined ? String(meta.roomId || '').trim().slice(0, 24) : String(prev.roomId || ''),
        online: true,
        lastSeen: now
    };
    await kv.put(`presence:${accountId}`, JSON.stringify(payload), { expirationTtl: 86400 });
    return true;
}

function extractPiggybackFromSet(key, body, val) {
    if (body && body.skipPresencePiggyback === true) return null;
    if (body && body.presence && typeof body.presence === 'object') {
        const acc = normalizeAccountId(body.presence.accountId);
        if (isValidAccountId(acc)) return { ...body.presence, accountId: acc };
    }
    if (key.startsWith('player:')) {
        const acc = normalizeAccountId(key.slice('player:'.length));
        if (isValidAccountId(acc) && val && typeof val === 'object') {
            const sd = (val.saveData && val.saveData.player) ? val.saveData.player : {};
            return {
                accountId: acc,
                playerName: val.playerName || sd.name || '',
                level: val.level || sd.level,
                job: val.job || sd.job || '',
                unlockedFloor: val.unlockedFloor || sd.unlockedFloor
            };
        }
    }
    if (key.startsWith('friends:')) {
        const acc = normalizeAccountId(key.slice('friends:'.length));
        if (isValidAccountId(acc)) return { accountId: acc };
    }
    return null;
}

async function handleBatchPresenceRead(request, ctx, kv, rawIdsInput) {
    const ids = Array.from(new Set(
        (Array.isArray(rawIdsInput) ? rawIdsInput : String(rawIdsInput || '').split(','))
            .map(normalizeAccountId)
            .filter(isValidAccountId)
    )).sort().slice(0, 60);

    const reqUrl = new URL(request.url);
    const cacheUrl = new URL(reqUrl.origin + '/presence');
    cacheUrl.searchParams.set('ids', ids.join(','));
    const cacheKey = new Request(cacheUrl.toString(), { method: 'GET' });
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;

    if (cache && ids.length > 0) {
        const cachedResp = await cache.match(cacheKey).catch(() => null);
        if (cachedResp) {
            const headers = new Headers(cachedResp.headers);
            Object.entries(CACHEABLE_PRESENCE_HEADERS).forEach(([k, v]) => headers.set(k, v));
            headers.set('Content-Type', 'application/json; charset=utf-8');
            headers.set('X-Alta-Cache', 'HIT');
            return new Response(cachedResp.body, { status: cachedResp.status, headers });
        }
    }

    const now = Date.now();
    const presence = {};
    await Promise.all(ids.map(async (id) => {
        const pres = await kvGetJson(kv, `presence:${id}`).catch(() => null);
        let pDoc = null;
        if (!pres || typeof pres !== 'object' || !pres.playerName) {
            pDoc = await kvGetJson(kv, `player:${id}`).catch(() => null);
        }
        const sd = (pDoc && pDoc.saveData && pDoc.saveData.player) ? pDoc.saveData.player : {};
        const pName = (pres && pres.playerName) || (pDoc && pDoc.playerName) || sd.name || '';
        const pLevel = (pres && pres.level) || (pDoc && pDoc.level) || sd.level || 1;
        const pJob = (pres && pres.job) || (pDoc && pDoc.job) || sd.job || '';
        const pFloor = (pres && pres.unlockedFloor) || (pDoc && pDoc.unlockedFloor) || sd.unlockedFloor || 1;
        if (pres && typeof pres === 'object') {
            presence[id] = {
                ...pres,
                accountId: id,
                playerName: pName || id,
                level: Math.max(1, parseInt(pLevel, 10) || 1),
                job: pJob || 'Adventurer',
                unlockedFloor: Math.max(1, parseInt(pFloor, 10) || 1),
                isOnlineNow: computePresenceOnline(pres, now)
            };
        } else if (pDoc && typeof pDoc === 'object') {
            presence[id] = {
                accountId: id,
                playerName: pName || id,
                level: Math.max(1, parseInt(pLevel, 10) || 1),
                job: pJob || 'Adventurer',
                unlockedFloor: Math.max(1, parseInt(pFloor, 10) || 1),
                inRoom: false,
                roomId: '',
                online: false,
                isOnlineNow: false,
                lastSeen: Number(pDoc.updatedAt) || 0
            };
        }
    }));

    const responseBody = JSON.stringify({
        ok: true,
        presence,
        cached: false,
        cacheTtlSeconds: PRESENCE_CACHE_MAX_AGE_SEC,
        serverTime: now
    });
    const resp = new Response(responseBody, {
        status: 200,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            ...CACHEABLE_PRESENCE_HEADERS,
            'X-Alta-Cache': 'MISS'
        }
    });

    if (cache && ids.length > 0) {
        const putPromise = cache.put(cacheKey, resp.clone()).catch(() => {});
        if (ctx && typeof ctx.waitUntil === 'function') {
            ctx.waitUntil(putPromise);
        } else {
            await putPromise;
        }
    }
    return resp;
}

/* ==========================================================================
   MAIN WORKER FETCH HANDLER
   ========================================================================== */

export default {
    async fetch(request, env, ctx) {
        if (request.method === 'OPTIONS') {
            return new Response(null, { status: 204, headers: CORS_HEADERS });
        }

        const url = new URL(request.url);
        const path = url.pathname.replace(/\/+$/, '') || '/';
        const kv = getKvBinding(env);

        if (request.method === 'HEAD') {
            return new Response(null, {
                status: kv ? 200 : 503,
                headers: CORS_HEADERS
            });
        }

        if (path === '/status' || path === '/') {
            const [ptr, onlineState] = await Promise.all([
                kv ? getCatalogDrivePointerCached(request, ctx, kv).catch(() => null) : null,
                readOnlineUsersCache(Date.now()).catch(() => ({ onlineCount: 0 }))
            ]);
            const catVer = ptr ? (Number(ptr.catalogVersion) || 0) : 0;
            return jsonResponse({
                ok: Boolean(kv),
                service: 'alta-social-backend',
                online: Boolean(kv),
                kvBound: Boolean(kv),
                onlineCount: onlineState.onlineCount || 0,
                universeTotalGold: UNIVERSE_TOTAL_GOLD,
                catalogVersion: catVer,
                timestamp: Date.now()
            }, kv ? 200 : 503, catVer ? { 'X-Alta-Catalog-Version': String(catVer) } : null);
        }

        if (!kv) {
            return jsonResponse({
                ok: false,
                error: 'KV Namespace belum terikat (bind ALTA_KV di Cloudflare Worker).'
            }, 500);
        }

        try {
            // ---------- INDIKATOR PLAYER ONLINE 0-KV (caches.default 5 MENIT) ----------
            if (path === '/api/online/ping' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                if (!isValidAccountId(accId)) {
                    return jsonResponse({ ok: false, error: 'Format accountId tidak valid.' }, 400);
                }
                const now = Date.now();
                const res = await writeOnlineUserPing(ctx, { ...body, accountId: accId }, now);
                return jsonResponse({
                    ok: true,
                    zeroKv: true,
                    onlineCount: res ? res.onlineCount : 0,
                    entry: res ? res.entry : null,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/online/count' && request.method === 'GET') {
                const now = Date.now();
                const state = await readOnlineUsersCache(now);
                return jsonResponse({
                    ok: true,
                    zeroKv: true,
                    onlineCount: state.onlineCount,
                    users: state.onlineList,
                    serverTime: now
                }, 200);
            }

            // ---------- KEAMANAN KUNCI MASTER (SHA-256 + 15 MENIT LOCKOUT + SESI 12 JAM) ----------
            if (path === '/api/master/status' && request.method === 'GET') {
                const now = Date.now();
                const [cfg, session, lockout] = await Promise.all([
                    kvGetJson(kv, MASTER_KEY_CONFIG_KEY).catch(() => null),
                    verifyMasterSessionToken(request, kv),
                    getMasterLockoutState(request)
                ]);
                return jsonResponse({
                    ok: true,
                    configured: Boolean(cfg && cfg.keyHash),
                    version: Number(cfg && cfg.version) || 0,
                    updatedAt: Number(cfg && cfg.updatedAt) || 0,
                    sessionValid: Boolean(session),
                    sessionExpiresAt: session ? Number(session.expiresAt) : 0,
                    locked: lockout.locked,
                    remainingLockoutMs: lockout.remainingMs || 0,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/master/setup' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const newKey = String((body && (body.masterKey || body.key)) || '').trim();
                if (!isValidMasterKeyFormat(newKey)) {
                    return jsonResponse({ ok: false, error: 'Format Kunci Master wajib ALTA-MASTER-XXXXXX (minimal 18 karakter).' }, 400);
                }
                const existing = await kvGetJson(kv, MASTER_KEY_CONFIG_KEY).catch(() => null);
                if (existing && existing.keyHash) {
                    return jsonResponse({ ok: false, error: 'Kunci Master sudah terdaftar. Gunakan /api/master/unlock atau /api/master/rotate.' }, 409);
                }
                const now = Date.now();
                const keyHash = await sha256Hex(newKey);
                const doc = { keyHash, algorithm: 'SHA-256', version: 1, createdAt: now, updatedAt: now };
                await kv.put(MASTER_KEY_CONFIG_KEY, JSON.stringify(doc));
                const session = await createMasterSession(kv, now);
                return jsonResponse({
                    ok: true,
                    configured: true,
                    version: 1,
                    ...session,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/master/unlock' && request.method === 'POST') {
                const lockout = await getMasterLockoutState(request);
                if (lockout.locked) {
                    return jsonResponse({
                        ok: false,
                        locked: true,
                        remainingLockoutMs: lockout.remainingMs,
                        retryAfterSeconds: Math.ceil(lockout.remainingMs / 1000),
                        error: 'Terlalu banyak percobaan gagal (5x). Kunci Master dikunci sementara selama 15 menit.'
                    }, 429);
                }
                const body = await request.json().catch(() => null);
                const candidate = String((body && (body.masterKey || body.key)) || '').trim();
                const cfg = await kvGetJson(kv, MASTER_KEY_CONFIG_KEY).catch(() => null);
                if (!cfg || !cfg.keyHash) {
                    return jsonResponse({ ok: false, configured: false, error: 'Kunci Master belum dikonfigurasi. Lakukan setup awal terlebih dahulu.' }, 404);
                }
                const candidateHash = await sha256Hex(candidate);
                const now = Date.now();
                if (!candidate || !timingSafeEqualStr(candidateHash, cfg.keyHash)) {
                    const nextAttempts = lockout.attempts + 1;
                    const lockedUntil = nextAttempts >= MASTER_MAX_FAIL_ATTEMPTS ? (now + MASTER_LOCKOUT_MS) : 0;
                    await setMasterLockoutState(lockout.cacheKey, nextAttempts, lockedUntil);
                    return jsonResponse({
                        ok: false,
                        attemptsRemaining: Math.max(0, MASTER_MAX_FAIL_ATTEMPTS - nextAttempts),
                        locked: lockedUntil > 0,
                        remainingLockoutMs: lockedUntil > 0 ? MASTER_LOCKOUT_MS : 0,
                        error: lockedUntil > 0
                            ? '5x percobaan salah. Kunci Master diblokir 15 menit.'
                            : `Kunci Master salah. Sisa percobaan: ${Math.max(0, MASTER_MAX_FAIL_ATTEMPTS - nextAttempts)}.`
                    }, lockedUntil > 0 ? 429 : 401);
                }
                await setMasterLockoutState(lockout.cacheKey, 0, 0);
                const session = await createMasterSession(kv, now);
                return jsonResponse({
                    ok: true,
                    unlocked: true,
                    version: Number(cfg.version) || 1,
                    ...session,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/master/rotate' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const curKey = String((body && body.currentMasterKey) || '').trim();
                const newKey = String((body && (body.newMasterKey || body.masterKey)) || '').trim();
                if (!isValidMasterKeyFormat(newKey)) {
                    return jsonResponse({ ok: false, error: 'Format Kunci Master baru wajib ALTA-MASTER-XXXXXX.' }, 400);
                }
                const cfg = await kvGetJson(kv, MASTER_KEY_CONFIG_KEY).catch(() => null);
                const session = await verifyMasterSessionToken(request, kv);
                const staticAuth = checkStaticAdminSecret(request, env);
                let authorized = Boolean(session || (staticAuth.configured && staticAuth.matched));
                if (!authorized && cfg && cfg.keyHash && curKey) {
                    const curHash = await sha256Hex(curKey);
                    authorized = timingSafeEqualStr(curHash, cfg.keyHash);
                }
                if (!authorized) {
                    return jsonResponse({ ok: false, error: 'Sesi Kunci Master atau Kunci Master lama wajib valid untuk rotasi.' }, 401);
                }
                const now = Date.now();
                const nextHash = await sha256Hex(newKey);
                const nextVersion = Math.max(1, (Number(cfg && cfg.version) || 0) + 1);
                await kv.put(MASTER_KEY_CONFIG_KEY, JSON.stringify({
                    keyHash: nextHash,
                    algorithm: 'SHA-256',
                    version: nextVersion,
                    createdAt: (cfg && cfg.createdAt) || now,
                    updatedAt: now
                }));
                if (session && session.tokenHash) {
                    await kv.delete(`${MASTER_SESSION_PREFIX}${session.tokenHash}`).catch(() => {});
                }
                const freshSession = await createMasterSession(kv, now);
                return jsonResponse({
                    ok: true,
                    rotated: true,
                    version: nextVersion,
                    ...freshSession,
                    serverTime: now
                }, 200);
            }

            // ---------- STATUS PEMAIN, SUSPEND & PUTUSAN ADMIN ----------
            if (path === '/api/player/status' && request.method === 'GET') {
                const accId = normalizeAccountId(url.searchParams.get('accountId'));
                if (!isValidAccountId(accId)) {
                    return jsonResponse({ ok: false, error: 'Parameter accountId tidak valid.' }, 400);
                }
                const now = Date.now();
                const [{ vault }, playerDoc] = await Promise.all([
                    loadGoldVaultWithMintTick(kv, now),
                    kvGetJson(kv, `player:${accId}`).catch(() => null)
                ]);
                const ledger = (vault.playerLedger && vault.playerLedger[accId]) || null;
                const suspendedUntil = Number((playerDoc && playerDoc.suspendedUntil) || (ledger && ledger.suspendedUntil) || 0);
                const isSuspended = suspendedUntil > now;
                return jsonResponse({
                    ok: true,
                    accountId: accId,
                    exists: Boolean(playerDoc),
                    gold: playerDoc ? getAuthoritativePlayerGold(playerDoc) : (ledger ? ledger.g : 0),
                    rankTier: (playerDoc && playerDoc.rankTier) || (ledger && ledger.r) || 'F',
                    rankStars: Number((playerDoc && playerDoc.rankStars) ?? (ledger && ledger.s) ?? 0),
                    saveVersion: Number((playerDoc && playerDoc.saveVersion) || (ledger && ledger.v) || 1),
                    suspendedUntil,
                    isSuspended,
                    banReason: String((playerDoc && playerDoc.banReason) || (ledger && ledger.banReason) || ''),
                    anomaly: (playerDoc && playerDoc.anomaly) || (ledger && ledger.anomaly) || null,
                    pendingVerdictNotice: (playerDoc && playerDoc.pendingVerdictNotice) || null,
                    permissions: (playerDoc && playerDoc.permissions) || { customMusicUnlocked: false },
                    serverTime: now
                }, 200);
            }

            if (path === '/api/player/ack-verdict' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                if (!isValidAccountId(accId)) {
                    return jsonResponse({ ok: false, error: 'accountId tidak valid.' }, 400);
                }
                const playerDoc = await kvGetJson(kv, `player:${accId}`).catch(() => null);
                if (playerDoc && typeof playerDoc === 'object') {
                    delete playerDoc.pendingVerdictNotice;
                    playerDoc.updatedAt = Date.now();
                    await kv.put(`player:${accId}`, JSON.stringify(playerDoc));
                }
                return jsonResponse({ ok: true, acknowledged: true, serverTime: Date.now() }, 200);
            }

            // ---------- 5 LAPIS KEAMANAN GOOGLE DRIVE (/pack-save & /restore-save) ----------
            if (path === '/api/player/pack-save' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                if (!isValidAccountId(accId)) {
                    return jsonResponse({ ok: false, error: 'Format accountId tidak valid.' }, 400);
                }
                const saveData = (body && body.saveData && typeof body.saveData === 'object') ? body.saveData : null;
                if (!saveData) {
                    return jsonResponse({ ok: false, error: 'saveData wajib berupa objek.' }, 400);
                }

                const now = Date.now();
                const [{ vault }, existingPlayer] = await Promise.all([
                    loadGoldVaultWithMintTick(kv, now),
                    kvGetJson(kv, `player:${accId}`).catch(() => null)
                ]);

                const playerDoc = (existingPlayer && typeof existingPlayer === 'object')
                    ? existingPlayer
                    : {
                        accountId: accId,
                        playerName: String((saveData.player && saveData.player.name) || accId).slice(0, 32),
                        level: Math.max(1, parseInt(saveData.player && saveData.player.level, 10) || 1),
                        gold: 0,
                        rankTier: String((saveData.player && saveData.player.rankTier) || 'F').toUpperCase(),
                        rankStars: Math.max(0, parseInt(saveData.player && saveData.player.rankStars, 10) || 0),
                        saveVersion: 1,
                        permissions: { customMusicUnlocked: false },
                        saveData,
                        createdAt: now
                    };

                if (Number(playerDoc.suspendedUntil) > now) {
                    return jsonResponse({
                        ok: false,
                        suspended: true,
                        suspendedUntil: Number(playerDoc.suspendedUntil),
                        banReason: playerDoc.banReason || 'Akun sedang dinonaktifkan sementara oleh Admin.',
                        error: 'Akun dinonaktifkan sementara oleh Admin.'
                    }, 403);
                }

                const ledger = ensurePlayerLedgerEntry(vault, accId, playerDoc, now);
                const incomingGold = Math.floor(Number((saveData.player && saveData.player.gold) !== undefined ? saveData.player.gold : 0) || 0);

                // Lapis 5 Pre-Pack Audit: Cegah pencadangan saldo palsu ke Google Drive
                if (incomingGold > ledger.g) {
                    const anomaly = await recordFiveLayerAnomaly(
                        kv,
                        vault,
                        accId,
                        playerDoc,
                        'L5_PACK_GOLD_EXCESS',
                        `Percobaan backup Drive dengan Gold (${incomingGold}) melebihi playerLedger server (${ledger.g}).`,
                        { clientGold: incomingGold, serverGold: ledger.g },
                        now
                    );
                    return jsonResponse({ ok: false, anomalyDetected: true, anomaly, error: anomaly.detail }, 403);
                }

                // Sinkronkan saldo & izin otoritatif server ke dalam save sebelum disegel
                const sealedSave = JSON.parse(JSON.stringify(saveData));
                if (!sealedSave.player || typeof sealedSave.player !== 'object') sealedSave.player = {};
                sealedSave.player.gold = ledger.g;
                sealedSave.player.rankTier = playerDoc.rankTier || ledger.r || 'F';
                sealedSave.player.rankStars = Number(playerDoc.rankStars ?? ledger.s ?? 0);
                sealedSave.permissions = {
                    ...(sealedSave.permissions || {}),
                    customMusicUnlocked: Boolean(playerDoc.permissions && playerDoc.permissions.customMusicUnlocked)
                };

                const rawEmail = String((body && body.googleEmail) || '').trim().toLowerCase();
                const driveEmailHash = body && body.driveEmailHash
                    ? String(body.driveEmailHash).trim().toLowerCase()
                    : (rawEmail ? await sha256Hex(`ALTA_DRIVE_EMAIL::${rawEmail}`) : (playerDoc.driveEmailHash || ''));

                if (playerDoc.driveEmailHash && driveEmailHash && !timingSafeEqualStr(playerDoc.driveEmailHash, driveEmailHash)) {
                    const anomaly = await recordFiveLayerAnomaly(
                        kv,
                        vault,
                        accId,
                        playerDoc,
                        'L4_DRIVE_EMAIL_MISMATCH',
                        'Akun Google Drive berbeda dari email Google yang pertama kali terikat pada ID pemain ini.',
                        { expectedHashPrefix: playerDoc.driveEmailHash.slice(0, 12), gotHashPrefix: driveEmailHash.slice(0, 12) },
                        now
                    );
                    return jsonResponse({ ok: false, anomalyDetected: true, anomaly, error: anomaly.detail }, 403);
                }

                const nextVersion = Math.max(1, (Number(ledger.v) || Number(playerDoc.saveVersion) || 1) + 1);
                const { aesKey, hmacKey } = await deriveDriveVaultKeys(env, accId);

                // Lapis 1: Enkripsi AES-GCM 256-bit
                const iv = new Uint8Array(12);
                crypto.getRandomValues(iv);
                const plainBytes = new TextEncoder().encode(canonicalStringify(sealedSave));
                const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, plainBytes);
                const ivB64 = uint8ToBase64(iv);
                const cipherB64 = uint8ToBase64(new Uint8Array(cipherBuf));

                const ledgerDigest = await sha256Hex(canonicalStringify({
                    g: ledger.g,
                    r: sealedSave.player.rankTier,
                    s: sealedSave.player.rankStars,
                    v: nextVersion,
                    vip: sealedSave.permissions.customMusicUnlocked
                }));

                const envelopeCore = {
                    format: 'ALTA_PLAYER_VAULT_5L_V1',
                    accountId: accId,
                    driveEmailHash: driveEmailHash || '',
                    saveVersion: nextVersion,
                    packedAt: now,
                    ledgerDigest,
                    iv: ivB64,
                    ciphertext: cipherB64
                };

                // Lapis 2: Segel Kriptografi HMAC-SHA256
                const hmacSignature = await signVaultEnvelope(hmacKey, envelopeCore);
                const envelope = {
                    ...envelopeCore,
                    hmac: hmacSignature
                };

                playerDoc.saveData = sealedSave;
                playerDoc.saveVersion = nextVersion;
                if (driveEmailHash) playerDoc.driveEmailHash = driveEmailHash;
                playerDoc.lastDriveBackupAt = now;
                playerDoc.updatedAt = now;
                ensurePlayerLedgerEntry(vault, accId, playerDoc, now);
                vault.ledgerVersion += 1;
                vault.updatedAt = now;

                await Promise.all([
                    kv.put(ECONOMY_VAULT_KEY, JSON.stringify(vault)),
                    kv.put(`player:${accId}`, JSON.stringify(playerDoc))
                ]);

                return jsonResponse({
                    ok: true,
                    packed: true,
                    fileName: 'ALTA_PLAYER_VAULT.json',
                    accountId: accId,
                    saveVersion: nextVersion,
                    envelope,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/player/restore-save' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                if (!isValidAccountId(accId)) {
                    return jsonResponse({ ok: false, error: 'Format accountId tidak valid.' }, 400);
                }
                const envelope = (body && body.envelope && typeof body.envelope === 'object') ? body.envelope : null;
                if (!envelope || !envelope.iv || !envelope.ciphertext || !envelope.hmac) {
                    return jsonResponse({ ok: false, error: 'Format file ALTA_PLAYER_VAULT.json tidak valid atau rusak.' }, 400);
                }

                const now = Date.now();
                const [{ vault }, existingPlayer] = await Promise.all([
                    loadGoldVaultWithMintTick(kv, now),
                    kvGetJson(kv, `player:${accId}`).catch(() => null)
                ]);
                const ledger = existingPlayer ? ensurePlayerLedgerEntry(vault, accId, existingPlayer, now) : ((vault.playerLedger && vault.playerLedger[accId]) || null);

                // LAPIS 4: Verifikasi Ikatan Identitas (accountId + Hash Email Google)
                const envAccId = normalizeAccountId(envelope.accountId);
                if (envAccId !== accId) {
                    const anomaly = await recordFiveLayerAnomaly(
                        kv,
                        vault,
                        accId,
                        existingPlayer,
                        'L4_ACCOUNT_ID_MISMATCH',
                        `File backup Google Drive milik ${envAccId || 'UNKNOWN'} dicoba dipulihkan ke akun ${accId}.`,
                        { envelopeAccountId: envAccId, targetAccountId: accId },
                        now
                    );
                    return jsonResponse({ ok: false, anomalyDetected: true, layer: 4, anomaly, error: anomaly.detail }, 403);
                }

                const rawEmail = String((body && body.googleEmail) || '').trim().toLowerCase();
                const callerEmailHash = body && body.driveEmailHash
                    ? String(body.driveEmailHash).trim().toLowerCase()
                    : (rawEmail ? await sha256Hex(`ALTA_DRIVE_EMAIL::${rawEmail}`) : '');
                const boundHash = (existingPlayer && existingPlayer.driveEmailHash) || envelope.driveEmailHash || '';
                if (boundHash && callerEmailHash && !timingSafeEqualStr(boundHash, callerEmailHash)) {
                    const anomaly = await recordFiveLayerAnomaly(
                        kv,
                        vault,
                        accId,
                        existingPlayer,
                        'L4_GOOGLE_EMAIL_MISMATCH',
                        'Hash email Google Drive pemulih tidak cocok dengan pemilik sah file save.',
                        { boundHashPrefix: boundHash.slice(0, 12) },
                        now
                    );
                    return jsonResponse({ ok: false, anomalyDetected: true, layer: 4, anomaly, error: anomaly.detail }, 403);
                }

                // LAPIS 2: Verifikasi Tanda Tangan HMAC-SHA256
                const { aesKey, hmacKey } = await deriveDriveVaultKeys(env, accId);
                const envelopeCore = {
                    format: envelope.format || 'ALTA_PLAYER_VAULT_5L_V1',
                    accountId: envAccId,
                    driveEmailHash: envelope.driveEmailHash || '',
                    saveVersion: Number(envelope.saveVersion) || 1,
                    packedAt: Number(envelope.packedAt) || 0,
                    ledgerDigest: String(envelope.ledgerDigest || ''),
                    iv: String(envelope.iv),
                    ciphertext: String(envelope.ciphertext)
                };
                const expectedHmac = await signVaultEnvelope(hmacKey, envelopeCore);
                if (!timingSafeEqualStr(String(envelope.hmac), expectedHmac)) {
                    const anomaly = await recordFiveLayerAnomaly(
                        kv,
                        vault,
                        accId,
                        existingPlayer,
                        'L2_HMAC_SIGNATURE_INVALID',
                        'Segel HMAC-SHA256 file ALTA_PLAYER_VAULT.json tidak cocok (file telah diedit/dimodifikasi secara manual).',
                        { saveVersion: envelopeCore.saveVersion },
                        now
                    );
                    return jsonResponse({ ok: false, anomalyDetected: true, layer: 2, anomaly, error: anomaly.detail }, 403);
                }

                // LAPIS 1: Dekripsi AES-GCM 256-bit
                let decryptedSave = null;
                try {
                    const ivBytes = base64ToUint8(envelopeCore.iv);
                    const cipherBytes = base64ToUint8(envelopeCore.ciphertext);
                    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivBytes }, aesKey, cipherBytes);
                    const plainStr = new TextDecoder().decode(plainBuf);
                    decryptedSave = JSON.parse(plainStr);
                } catch (_) {
                    const anomaly = await recordFiveLayerAnomaly(
                        kv,
                        vault,
                        accId,
                        existingPlayer,
                        'L1_AES_GCM_DECRYPT_FAILED',
                        'Dekripsi AES-GCM 256-bit gagal: ciphertext atau tag autentikasi file Drive rusak.',
                        { saveVersion: envelopeCore.saveVersion },
                        now
                    );
                    return jsonResponse({ ok: false, anomalyDetected: true, layer: 1, anomaly, error: anomaly.detail }, 403);
                }

                // LAPIS 3: Anti-Rollback saveVersion
                const serverVersion = Math.max(1, Number((ledger && ledger.v) || (existingPlayer && existingPlayer.saveVersion) || 1));
                const envelopeVersion = Math.max(1, parseInt(envelopeCore.saveVersion, 10) || 1);
                if (existingPlayer && envelopeVersion < serverVersion) {
                    const anomaly = await recordFiveLayerAnomaly(
                        kv,
                        vault,
                        accId,
                        existingPlayer,
                        'L3_ROLLBACK_VERSION_DETECTED',
                        `Percobaan rollback save terdeteksi: versi file Drive (v${envelopeVersion}) lebih lama dari server (v${serverVersion}).`,
                        { driveVersion: envelopeVersion, serverVersion },
                        now
                    );
                    return jsonResponse({ ok: false, anomalyDetected: true, layer: 3, anomaly, error: anomaly.detail }, 403);
                }

                // LAPIS 5: Audit Silang 1:1 dengan playerLedger Server
                const driveGold = Math.max(0, Math.floor(Number((decryptedSave.player && decryptedSave.player.gold) || 0) || 0));
                const serverAuthGold = ledger ? Number(ledger.g) : (existingPlayer ? getAuthoritativePlayerGold(existingPlayer) : 0);
                if ((existingPlayer || ledger) && driveGold > serverAuthGold) {
                    const anomaly = await recordFiveLayerAnomaly(
                        kv,
                        vault,
                        accId,
                        existingPlayer,
                        'L5_LEDGER_BALANCE_MISMATCH',
                        `Saldo Gold di file Drive (${driveGold}) melebihi saldo sah playerLedger server (${serverAuthGold}).`,
                        { driveGold, serverGold: serverAuthGold },
                        now
                    );
                    return jsonResponse({ ok: false, anomalyDetected: true, layer: 5, anomaly, error: anomaly.detail }, 403);
                }

                // Lolos semua 5 lapis: sinkronkan dengan otoritas server terkini
                const restoredPlayerDoc = (existingPlayer && typeof existingPlayer === 'object')
                    ? existingPlayer
                    : {
                        accountId: accId,
                        playerName: String((decryptedSave.player && decryptedSave.player.name) || accId).slice(0, 32),
                        level: Math.max(1, parseInt(decryptedSave.player && decryptedSave.player.level, 10) || 1),
                        gold: serverAuthGold,
                        rankTier: String((decryptedSave.player && decryptedSave.player.rankTier) || 'F').toUpperCase(),
                        rankStars: Math.max(0, parseInt(decryptedSave.player && decryptedSave.player.rankStars, 10) || 0),
                        permissions: { customMusicUnlocked: false },
                        createdAt: now
                    };

                if (!decryptedSave.player || typeof decryptedSave.player !== 'object') decryptedSave.player = {};
                decryptedSave.player.gold = serverAuthGold;
                decryptedSave.player.rankTier = restoredPlayerDoc.rankTier || decryptedSave.player.rankTier || 'F';
                decryptedSave.player.rankStars = Number(restoredPlayerDoc.rankStars ?? decryptedSave.player.rankStars ?? 0);
                if (restoredPlayerDoc.playerTitle !== undefined) {
                    decryptedSave.player.title = restoredPlayerDoc.playerTitle;
                }
                if (restoredPlayerDoc.job !== undefined) {
                    decryptedSave.player.job = restoredPlayerDoc.job;
                }
                decryptedSave.permissions = {
                    ...(decryptedSave.permissions || {}),
                    customMusicUnlocked: Boolean(restoredPlayerDoc.permissions && restoredPlayerDoc.permissions.customMusicUnlocked)
                };

                restoredPlayerDoc.saveData = decryptedSave;
                restoredPlayerDoc.saveVersion = Math.max(serverVersion, envelopeVersion);
                if (boundHash || callerEmailHash) {
                    restoredPlayerDoc.driveEmailHash = boundHash || callerEmailHash;
                }
                restoredPlayerDoc.updatedAt = now;
                ensurePlayerLedgerEntry(vault, accId, restoredPlayerDoc, now);
                vault.updatedAt = now;

                await Promise.all([
                    kv.put(ECONOMY_VAULT_KEY, JSON.stringify(vault)),
                    kv.put(`player:${accId}`, JSON.stringify(restoredPlayerDoc))
                ]);

                const suspendedUntil = Number(restoredPlayerDoc.suspendedUntil) || 0;
                return jsonResponse({
                    ok: true,
                    restored: true,
                    fiveLayersVerified: true,
                    accountId: accId,
                    saveVersion: restoredPlayerDoc.saveVersion,
                    saveData: decryptedSave,
                    suspendedUntil,
                    isSuspended: suspendedUntil > now,
                    banReason: restoredPlayerDoc.banReason || '',
                    pendingVerdictNotice: restoredPlayerDoc.pendingVerdictNotice || null,
                    serverTime: now
                }, 200);
            }

            // ---------- MODUL ⚖️ HUKUMAN ADMIN (/api/admin/anomalies & /api/admin/punish) ----------
            if (path === '/api/admin/anomalies' && request.method === 'GET') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
                const now = Date.now();
                const { vault } = await loadGoldVaultWithMintTick(kv, now);
                const audit = await computeEconomyAudit(kv, vault);
                return jsonResponse({
                    ok: true,
                    anomalies: audit.anomalies,
                    players: audit.players,
                    shopStock: vault.shopStock,
                    destroyedGold: vault.destroyedGold,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/admin/punish' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
                const body = await request.json().catch(() => null);
                const targetId = normalizeAccountId(body && (body.targetUserId || body.accountId));
                if (!isValidAccountId(targetId)) {
                    return jsonResponse({ ok: false, error: 'targetUserId pemain wajib valid (ALTA-XXXX).' }, 400);
                }

                const now = Date.now();
                const [{ vault }, existingPlayer, { doc: ticketsDoc }, { ecosystem }] = await Promise.all([
                    loadGoldVaultWithMintTick(kv, now),
                    kvGetJson(kv, `player:${targetId}`).catch(() => null),
                    loadTicketsWithExpirySweep(kv, now),
                    getValidatedEcosystem(request, ctx, kv)
                ]);

                if (!existingPlayer || typeof existingPlayer !== 'object') {
                    return jsonResponse({ ok: false, error: `Akun ${targetId} tidak ditemukan di database KV.` }, 404);
                }

                const playerDoc = JSON.parse(JSON.stringify(existingPlayer));
                if (!playerDoc.saveData || typeof playerDoc.saveData !== 'object') {
                    playerDoc.saveData = { player: { name: playerDoc.playerName || targetId, level: playerDoc.level || 1, gold: playerDoc.gold || 0 } };
                }
                if (!playerDoc.saveData.player || typeof playerDoc.saveData.player !== 'object') {
                    playerDoc.saveData.player = { name: playerDoc.playerName || targetId, level: playerDoc.level || 1, gold: playerDoc.gold || 0 };
                }

                const reason = String((body && body.reason) || 'Pelanggaran Peraturan Ekosistem ALTA').trim().slice(0, 240);
                const verdictLines = [`Alasan: ${reason}`];
                let ticketsChanged = false;

                // 1. Aksi Forgive / Ampuni Anomali / Cabut Suspend Lebih Awal
                if (body && (body.forgive === true || body.action === 'forgive')) {
                    playerDoc.anomaly = null;
                    playerDoc.cheatFlagged = false;
                    playerDoc.cheatReason = '';
                    if (body.liftSuspend !== false) {
                        playerDoc.suspendedUntil = 0;
                        playerDoc.banReason = '';
                    }
                    verdictLines.push('• Status Anomali dibersihkan & pembekuan akun dicabut oleh Admin.');
                }

                // 2. Aksi Suspend Sementara / Permanen
                if (body && body.suspend && typeof body.suspend === 'object' && body.suspend.enabled !== false) {
                    const preset = String(body.suspend.duration || body.suspend.preset || '').trim().toLowerCase();
                    let durationMs = 0;
                    let durationLabel = '';
                    if (preset === 'permanent' || preset === 'permanen') {
                        playerDoc.suspendedUntil = PERMANENT_BAN_TIMESTAMP;
                        durationLabel = 'PERMANEN';
                    } else if (preset === '1h' || preset === '1 jam') {
                        durationMs = 3600000;
                        durationLabel = '1 Jam';
                    } else if (preset === '24h' || preset === '24 jam' || preset === '1d') {
                        durationMs = 86400000;
                        durationLabel = '24 Jam';
                    } else if (preset === '3d' || preset === '3 hari') {
                        durationMs = 3 * 86400000;
                        durationLabel = '3 Hari';
                    } else if (preset === '7d' || preset === '7 hari') {
                        durationMs = 7 * 86400000;
                        durationLabel = '7 Hari';
                    } else if (preset === '30d' || preset === '30 hari') {
                        durationMs = 30 * 86400000;
                        durationLabel = '30 Hari';
                    } else {
                        const customHours = Math.max(0, Number(body.suspend.customHours || body.suspend.hours) || 0);
                        if (customHours > 0) {
                            durationMs = Math.round(customHours * 3600000);
                            durationLabel = `${customHours} Jam`;
                        }
                    }
                    if (durationMs > 0) {
                        playerDoc.suspendedUntil = now + durationMs;
                    }
                    if (playerDoc.suspendedUntil > now) {
                        playerDoc.banReason = reason;
                        verdictLines.push(`• Akun dinonaktifkan (${durationLabel || 'Sementara'}).`);
                    }
                }

                // 3. Aksi Tarik Item (Kembalikan ke Stok Toko 1:1 vs Musnahkan)
                if (body && body.seizeItems && typeof body.seizeItems === 'object' && body.seizeItems.enabled !== false) {
                    const seizeAll = Boolean(body.seizeItems.seizeAll);
                    const targetItemIds = new Set(
                        (Array.isArray(body.seizeItems.itemIds) ? body.seizeItems.itemIds : [])
                            .map(x => String(x || '').trim())
                            .filter(Boolean)
                    );
                    const returnToShop = Boolean(body.seizeItems.returnToShopStock);

                    const applyInventoryFilter = (arr) => {
                        if (!Array.isArray(arr)) return { kept: [], seized: [] };
                        const kept = [];
                        const seized = [];
                        for (let i = 0; i < arr.length; i++) {
                            const entry = arr[i];
                            const itemId = typeof entry === 'string'
                                ? entry
                                : String((entry && (entry.id || entry.itemId || entry.code)) || `ITEM_${i}`);
                            const qty = (entry && typeof entry === 'object') ? Math.max(1, parseInt(entry.qty || entry.quantity || entry.count, 10) || 1) : 1;
                            if (seizeAll || targetItemIds.has(itemId)) {
                                seized.push({ itemId, qty, entry });
                            } else {
                                kept.push(entry);
                            }
                        }
                        return { kept, seized };
                    };

                    let totalSeizedList = [];
                    if (Array.isArray(playerDoc.saveData.inventory)) {
                        const res = applyInventoryFilter(playerDoc.saveData.inventory);
                        playerDoc.saveData.inventory = res.kept;
                        totalSeizedList = totalSeizedList.concat(res.seized);
                    }
                    if (Array.isArray(playerDoc.saveData.player.inventory)) {
                        const res = applyInventoryFilter(playerDoc.saveData.player.inventory);
                        playerDoc.saveData.player.inventory = res.kept;
                        if (totalSeizedList.length === 0) totalSeizedList = res.seized;
                    }
                    if (Array.isArray(playerDoc.items)) {
                        const res = applyInventoryFilter(playerDoc.items);
                        playerDoc.items = res.kept;
                        if (totalSeizedList.length === 0) totalSeizedList = res.seized;
                    }

                    if (totalSeizedList.length > 0) {
                        for (const s of totalSeizedList) {
                            if (returnToShop) {
                                vault.shopStock[s.itemId] = Math.max(0, Math.floor(Number(vault.shopStock[s.itemId]) || 0)) + s.qty;
                            }
                        }
                        verdictLines.push(
                            `• ${totalSeizedList.length} jenis item ditarik (${returnToShop ? 'dikembalikan ke Stok Toko 1:1' : 'dimusnahkan permanen'}).`
                        );
                    }
                }

                // 4. Aksi Cabut Aset (Hancurkan Gold 1:1, Tiket 1:1, Rank, Title, Job, Stat, VIP Musik)
                if (body && body.revokeAssets && typeof body.revokeAssets === 'object') {
                    const ra = body.revokeAssets;

                    // 4a. Hancurkan Gold -> destroyedGold (1:1)
                    if (ra.destroyGold && typeof ra.destroyGold === 'object' && ra.destroyGold.enabled !== false) {
                        const curGold = getAuthoritativePlayerGold(playerDoc);
                        const gMode = String(ra.destroyGold.mode || 'percent').toLowerCase();
                        const gVal = Math.max(0, Number(ra.destroyGold.value) || 0);
                        let burnAmount = 0;
                        if (gMode === 'all' || (gMode === 'percent' && gVal >= 100)) {
                            burnAmount = curGold;
                        } else if (gMode === 'percent') {
                            burnAmount = Math.min(curGold, Math.floor(curGold * (Math.min(100, gVal) / 100)));
                        } else {
                            burnAmount = Math.min(curGold, Math.floor(gVal));
                        }
                        if (burnAmount > 0) {
                            syncGoldIntoPlayerDoc(playerDoc, curGold - burnAmount);
                            vault.destroyedGold += burnAmount;
                            verdictLines.push(`• ${burnAmount.toLocaleString('id-ID')} Gold disita & dihancurkan ke Brankas Musnah (1:1).`);
                        }
                    }

                    // 4b. Cabut Tiket 1:1 (EMAS / PERAK / KAYU) -> kembalikan ke brankas Admin
                    if (ra.revokeTickets) {
                        const reqTicketIds = Array.isArray(ra.ticketIds) ? new Set(ra.ticketIds.map(String)) : null;
                        let revokedTktCount = 0;
                        for (const t of ticketsDoc.tickets) {
                            const ownedByTarget = normalizeAccountId(t.assignedAccountId) === targetId || normalizeAccountId(t.redeemedBy) === targetId;
                            if (!ownedByTarget) continue;
                            if (reqTicketIds && reqTicketIds.size > 0 && !reqTicketIds.has(t.ticketId) && !reqTicketIds.has(t.code)) continue;
                            t.status = 'AVAILABLE';
                            t.assignedAccountId = '';
                            t.assignedAt = 0;
                            t.expiresAt = 0;
                            t.redeemedAt = 0;
                            t.redeemedBy = '';
                            t.returnedToAdminAt = now;
                            revokedTktCount++;
                            ticketsChanged = true;
                        }
                        if (revokedTktCount > 0) {
                            ticketsDoc.updatedAt = now;
                            verdictLines.push(`• ${revokedTktCount} Tiket 1:1 ditarik kembali ke Brankas Admin.`);
                        }
                    }

                    // 4c. Turunkan Rank
                    if (ra.demoteRank) {
                        const tiers = (ecosystem && ecosystem.rankConfig && Array.isArray(ecosystem.rankConfig.tiers))
                            ? ecosystem.rankConfig.tiers
                            : createDefaultEcosystemConfig().rankConfig.tiers;
                        const targetRank = ra.targetRankTier ? String(ra.targetRankTier).trim().toUpperCase() : '';
                        if (targetRank && tiers.some(t => String(t.id).toUpperCase() === targetRank)) {
                            playerDoc.rankTier = targetRank;
                        } else {
                            const curIdx = getRankTierOrder(ecosystem, playerDoc.rankTier || 'F');
                            const nextIdx = Math.max(0, curIdx - 1);
                            playerDoc.rankTier = String((tiers[nextIdx] && tiers[nextIdx].id) || 'F').toUpperCase();
                        }
                        playerDoc.rankStars = 0;
                        playerDoc.saveData.player.rankTier = playerDoc.rankTier;
                        playerDoc.saveData.player.rankStars = 0;
                        verdictLines.push(`• Rank diturunkan menjadi Rank ${playerDoc.rankTier} (0 Bintang).`);
                    }

                    // 4d. Cabut Title & Reset Job
                    if (ra.revokeTitle) {
                        playerDoc.playerTitle = '';
                        playerDoc.saveData.player.title = '';
                        verdictLines.push('• Gelar (Title) dicabut.');
                    }
                    if (ra.resetJob) {
                        playerDoc.job = 'Adventurer';
                        playerDoc.saveData.player.job = 'Adventurer';
                        verdictLines.push('• Profesi (Job) di-reset ke Adventurer.');
                    }

                    // 4e. Pangkas Stat / Level
                    if (ra.nerfStats) {
                        const nerfPct = Math.max(10, Math.min(90, Number(ra.nerfPercent) || 50));
                        const keepRatio = (100 - nerfPct) / 100;
                        const curLv = Math.max(1, parseInt(playerDoc.level || playerDoc.saveData.player.level, 10) || 1);
                        const nextLv = Math.max(1, Math.floor(curLv * keepRatio));
                        playerDoc.level = nextLv;
                        playerDoc.saveData.player.level = nextLv;
                        if (playerDoc.saveData.player.alloc && typeof playerDoc.saveData.player.alloc === 'object') {
                            for (const k of Object.keys(playerDoc.saveData.player.alloc)) {
                                playerDoc.saveData.player.alloc[k] = Math.max(0, Math.floor((Number(playerDoc.saveData.player.alloc[k]) || 0) * keepRatio));
                            }
                        }
                        verdictLines.push(`• Level & Stat dipangkas ${nerfPct}% (Level sekarang: ${nextLv}).`);
                    }

                    // 4f. Cabut Izin VIP Musik MP3
                    if (ra.revokeMusicVip) {
                        playerDoc.permissions = {
                            ...(playerDoc.permissions || {}),
                            customMusicUnlocked: false,
                            updatedAt: now
                        };
                        playerDoc.saveData.permissions = {
                            ...(playerDoc.saveData.permissions || {}),
                            customMusicUnlocked: false
                        };
                        verdictLines.push('• Akses VIP Musik MP3 kustom dicabut.');
                    }
                }

                // Bersihkan flag anomali setelah vonis dieksekusi (kecuali memang baru ditandai)
                if (body && body.clearAnomalyAfterVerdict !== false && !(body.forgive === true)) {
                    playerDoc.anomaly = null;
                }

                // Wajib naikkan saveVersion + 1 agar save lama tidak bisa menimpa vonis
                const nextSaveVersion = Math.max(1, parseInt(playerDoc.saveVersion, 10) || 1) + 1;
                playerDoc.saveVersion = nextSaveVersion;
                playerDoc.forceCloudRestore = true;
                playerDoc.updatedAt = now;

                const verdictNotice = {
                    id: makeMsgId('VRD'),
                    title: '⚖️ PUTUSAN HUKUMAN ADMIN',
                    reason,
                    lines: verdictLines,
                    suspendedUntil: Number(playerDoc.suspendedUntil) || 0,
                    saveVersion: nextSaveVersion,
                    issuedAt: now
                };
                playerDoc.pendingVerdictNotice = verdictNotice;

                ensurePlayerLedgerEntry(vault, targetId, playerDoc, now);
                vault.ledgerVersion += 1;
                vault.updatedAt = now;

                const writes = [
                    kv.put(ECONOMY_VAULT_KEY, JSON.stringify(vault)),
                    kv.put(`player:${targetId}`, JSON.stringify(playerDoc)),
                    dispatchAdminVerdictLetter(kv, targetId, '⚖️ SURAT PUTUSAN HUKUMAN ADMIN', verdictLines, now),
                    appendBugLogEntry(kv, {
                        category: 'admin_punishment_verdict',
                        severity: 'high',
                        accountId: targetId,
                        message: `Vonis dijatuhkan ke ${targetId}: ${verdictLines.join(' | ')}`,
                        status: 'enforced'
                    })
                ];
                if (ticketsChanged) {
                    writes.push(kv.put(TICKETS_VAULT_KEY, JSON.stringify(ticketsDoc)));
                }
                await Promise.all(writes);

                return jsonResponse({
                    ok: true,
                    executed: true,
                    targetUserId: targetId,
                    saveVersion: nextSaveVersion,
                    verdictNotice,
                    player: {
                        accountId: targetId,
                        gold: getAuthoritativePlayerGold(playerDoc),
                        rankTier: playerDoc.rankTier,
                        rankStars: playerDoc.rankStars,
                        level: playerDoc.level,
                        job: playerDoc.job,
                        playerTitle: playerDoc.playerTitle || '',
                        suspendedUntil: Number(playerDoc.suspendedUntil) || 0,
                        permissions: playerDoc.permissions
                    },
                    vault,
                    serverTime: now
                }, 200);
            }

            // ---------- PUSAT KONFIGURASI EKOSISTEM & RANK DINAMIS ('config:ecosystem') ----------
            if (path === '/api/ecosystem' && request.method === 'GET') {
                const bypass = url.searchParams.get('refresh') === '1';
                const { ecosystem, cacheHit, rolledBack } = await getValidatedEcosystem(request, ctx, kv, bypass);
                const ecoVer = Number(ecosystem.ecosystemVersion) || 1;
                return new Response(JSON.stringify({
                    ok: true,
                    ecosystem,
                    rolledBack,
                    serverTime: Date.now()
                }), {
                    status: 200,
                    headers: {
                        'Content-Type': 'application/json; charset=utf-8',
                        ...CACHEABLE_ECOSYSTEM_HEADERS,
                        'X-Alta-Cache': cacheHit ? 'HIT' : 'MISS',
                        'X-Alta-Ecosystem-Version': String(ecoVer)
                    }
                });
            }

            if (path === '/api/ecosystem/save' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
                const body = await request.json().catch(() => null);
                const payload = (body && body.ecosystem && typeof body.ecosystem === 'object') ? body.ecosystem : body;
                const saved = await saveValidatedEcosystem(request, kv, payload, Date.now());
                if (!saved.ok) {
                    return jsonResponse({ ok: false, error: saved.error }, 400);
                }
                return jsonResponse({
                    ok: true,
                    saved: true,
                    ecosystem: saved.ecosystem,
                    serverTime: Date.now()
                }, 200, { 'X-Alta-Ecosystem-Version': String(saved.ecosystem.ecosystemVersion) });
            }

            if (path === '/api/quiz/reset-progress' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
                const body = await request.json().catch(() => ({}));
                const targetId = normalizeAccountId(body && body.accountId);
                const now = Date.now();
                const keys = isValidAccountId(targetId) ? [`player:${targetId}`] : await kvListAllKeys(kv, 'player:');
                let resetCount = 0;
                await runPool(keys, 10, async (k) => {
                    const pDoc = await kvGetJson(kv, k).catch(() => null);
                    if (!pDoc || typeof pDoc !== 'object') return;
                    pDoc.quizCurrentLevel = 1;
                    pDoc.solvedQuizIds = [];
                    pDoc.updatedAt = now;
                    resetCount++;
                    await kv.put(k, JSON.stringify(pDoc));
                });
                return jsonResponse({ ok: true, resetCount, serverTime: now }, 200);
            }

            // ---------- EKONOMI TERTUTUP 1:1, TOKO ATOMIK, MENARA/KUIS & MESIN MINT 24 JAM ----------
            if (path === '/api/economy/status' && request.method === 'GET') {
                const now = Date.now();
                const { vault, tickRes } = await loadGoldVaultWithMintTick(kv, now);
                return jsonResponse({
                    ok: true,
                    vault,
                    newlyMinted: tickRes.newlyMinted,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/economy/audit' && request.method === 'GET') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
                const now = Date.now();
                const { vault, tickRes } = await loadGoldVaultWithMintTick(kv, now);
                const audit = await computeEconomyAudit(kv, vault);
                return jsonResponse({
                    ok: true,
                    vault,
                    newlyMinted: tickRes.newlyMinted,
                    audit,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/economy/allocate-tower' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
                const body = await request.json().catch(() => null);
                const amount = Math.floor(Number(body && body.amount) || 0);
                if (!Number.isFinite(amount) || amount <= 0) {
                    return jsonResponse({ ok: false, error: 'Nominal alokasi Tower Pool harus > 0 Gold.' }, 400);
                }
                const now = Date.now();
                const { vault } = await loadGoldVaultWithMintTick(kv, now);
                if (vault.adminVaultGold < amount) {
                    return jsonResponse({ ok: false, error: `Saldo Brankas Admin tidak mencukupi (tersedia ${vault.adminVaultGold} Gold).` }, 400);
                }
                vault.adminVaultGold -= amount;
                vault.towerPoolGold += amount;
                vault.ledgerVersion += 1;
                vault.updatedAt = now;
                await kv.put(ECONOMY_VAULT_KEY, JSON.stringify(vault));
                return jsonResponse({ ok: true, allocated: amount, vault, serverTime: now }, 200);
            }

            if (path === '/api/economy/stock' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
                const body = await request.json().catch(() => null);
                const itemId = String((body && body.itemId) || '').trim();
                const stockVal = Math.max(0, Math.floor(Number(body && body.stock) || 0));
                if (!itemId) {
                    return jsonResponse({ ok: false, error: 'itemId wajib diisi.' }, 400);
                }
                const now = Date.now();
                const { vault } = await loadGoldVaultWithMintTick(kv, now);
                vault.shopStock[itemId] = stockVal;
                if (body && body.price !== undefined && Number(body.price) >= 0) {
                    vault.shopPrices[itemId] = Math.floor(Number(body.price));
                }
                vault.ledgerVersion += 1;
                vault.updatedAt = now;
                await kv.put(ECONOMY_VAULT_KEY, JSON.stringify(vault));
                return jsonResponse({ ok: true, itemId, stock: stockVal, vault, serverTime: now }, 200);
            }

            if (path === '/api/economy/grant' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                const amount = Math.floor(Number(body && body.amount) || 0);
                if (!isValidAccountId(accId) || !Number.isFinite(amount) || amount <= 0) {
                    return jsonResponse({ ok: false, error: 'accountId atau nominal grant Gold tidak valid.' }, 400);
                }
                const now = Date.now();
                const [{ vault }, existingPlayer] = await Promise.all([
                    loadGoldVaultWithMintTick(kv, now),
                    kvGetJson(kv, `player:${accId}`).catch(() => null)
                ]);
                if (vault.adminVaultGold < amount) {
                    return jsonResponse({ ok: false, error: `Brankas Admin hanya memiliki ${vault.adminVaultGold} Gold.` }, 400);
                }
                const playerDoc = (existingPlayer && typeof existingPlayer === 'object')
                    ? existingPlayer
                    : { accountId: accId, playerName: accId, level: 1, gold: 0, saveVersion: 1, saveData: { player: { name: accId, level: 1, gold: 0 } } };
                vault.adminVaultGold -= amount;
                const nextGold = syncGoldIntoPlayerDoc(playerDoc, getAuthoritativePlayerGold(playerDoc) + amount);
                playerDoc.updatedAt = now;
                ensurePlayerLedgerEntry(vault, accId, playerDoc, now);
                vault.ledgerVersion += 1;
                vault.updatedAt = now;
                await Promise.all([
                    kv.put(ECONOMY_VAULT_KEY, JSON.stringify(vault)),
                    kv.put(`player:${accId}`, JSON.stringify(playerDoc))
                ]);
                return jsonResponse({ ok: true, accountId: accId, granted: amount, gold: nextGold, vault, serverTime: now }, 200);
            }

            if (path === '/api/economy/shop-buy' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                const itemId = String((body && body.itemId) || '').trim();
                const qty = Math.max(1, Math.min(99, parseInt(body && body.quantity, 10) || 1));
                if (!isValidAccountId(accId) || !itemId) {
                    return jsonResponse({ ok: false, error: 'accountId dan itemId wajib valid.' }, 400);
                }

                const now = Date.now();
                const [{ vault }, playerDoc, { ecosystem }, legacyShopItem] = await Promise.all([
                    loadGoldVaultWithMintTick(kv, now),
                    kvGetJson(kv, `player:${accId}`).catch(() => null),
                    getValidatedEcosystem(request, ctx, kv),
                    kvGetJson(kv, `shop:item:${itemId}`).catch(() => null)
                ]);

                if (!playerDoc || typeof playerDoc !== 'object') {
                    return jsonResponse({ ok: false, error: 'Akun pemain belum terdaftar di server.' }, 404);
                }
                if (Number(playerDoc.suspendedUntil) > now) {
                    return jsonResponse({ ok: false, suspended: true, error: 'Akun dinonaktifkan sementara oleh Admin.' }, 403);
                }
                if (playerDoc.cheatFlagged) {
                    return jsonResponse({ ok: false, cheatFlagged: true, error: 'Akun ditandai anti-cheat.' }, 403);
                }

                const curStock = Math.max(0, Math.floor(Number(vault.shopStock[itemId]) || 0));
                if (curStock <= 0 || curStock < qty) {
                    return jsonResponse({ ok: false, error: `Stok toko untuk ${itemId} habis (tersisa ${curStock}).` }, 409);
                }

                const itemOverride = (ecosystem.itemsOverride && ecosystem.itemsOverride[itemId]) || null;
                const unitPrice = Math.floor(Number(
                    (itemOverride && itemOverride.price !== undefined) ? itemOverride.price
                        : (legacyShopItem && legacyShopItem.price !== undefined) ? legacyShopItem.price
                            : (vault.shopPrices && vault.shopPrices[itemId] !== undefined) ? vault.shopPrices[itemId]
                                : (body && body.price)
                ) || 0);
                if (unitPrice <= 0) {
                    return jsonResponse({ ok: false, error: 'Harga item toko tidak valid.' }, 400);
                }
                if (body && body.clientPrice !== undefined && Math.floor(Number(body.clientPrice)) < unitPrice) {
                    const punished = await executeCheatDestruction(kv, accId, `SHOP_PRICE_EXPLOIT:${itemId}`, 0, now);
                    return jsonResponse({ ok: false, cheatDetected: true, ...punished, error: 'Eksploitasi harga Toko terdeteksi! Gold asli dihancurkan.' }, 403);
                }

                const reqRank = (itemOverride && itemOverride.requiredRank) || (legacyShopItem && legacyShopItem.requiredRank) || '';
                if (ecosystem.rankConfig && ecosystem.rankConfig.shopRankGateEnabled !== false && reqRank) {
                    const pRank = String(playerDoc.rankTier || (playerDoc.saveData && playerDoc.saveData.player && playerDoc.saveData.player.rankTier) || 'F').toUpperCase();
                    if (getRankTierOrder(ecosystem, pRank) < getRankTierOrder(ecosystem, reqRank)) {
                        return jsonResponse({ ok: false, error: `Rank ${reqRank} diperlukan untuk membeli item ini (Rank Anda: ${pRank}).` }, 403);
                    }
                }

                const totalCost = unitPrice * qty;
                const playerGold = getAuthoritativePlayerGold(playerDoc);
                if (playerGold < totalCost) {
                    return jsonResponse({ ok: false, error: `Gold tidak cukup (butuh ${totalCost}, saldo ${playerGold}).` }, 400);
                }

                vault.shopStock[itemId] = curStock - qty;
                vault.adminVaultGold += totalCost;
                const nextPlayerGold = syncGoldIntoPlayerDoc(playerDoc, playerGold - totalCost);
                playerDoc.updatedAt = now;
                ensurePlayerLedgerEntry(vault, accId, playerDoc, now);
                vault.ledgerVersion += 1;
                vault.updatedAt = now;

                const writes = [
                    kv.put(ECONOMY_VAULT_KEY, JSON.stringify(vault)),
                    kv.put(`player:${accId}`, JSON.stringify(playerDoc))
                ];
                if (legacyShopItem && typeof legacyShopItem === 'object') {
                    writes.push(kv.put(`shop:item:${itemId}`, JSON.stringify({ ...legacyShopItem, stock: vault.shopStock[itemId], updatedAt: now })));
                }
                await Promise.all(writes);

                return jsonResponse({
                    ok: true,
                    purchased: true,
                    accountId: accId,
                    itemId,
                    quantity: qty,
                    totalCost,
                    remainingStock: vault.shopStock[itemId],
                    gold: nextPlayerGold,
                    vault,
                    serverTime: now
                }, 200);
            }

            if ((path === '/api/economy/claim-reward' || path === '/api/tower/claim' || path === '/api/quiz/claim') && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                if (!isValidAccountId(accId)) {
                    return jsonResponse({ ok: false, error: 'Format accountId tidak valid.' }, 400);
                }
                const source = path === '/api/tower/claim' ? 'tower'
                    : path === '/api/quiz/claim' ? 'quiz'
                        : (String((body && body.source) || 'tower').toLowerCase() === 'quiz' ? 'quiz' : 'tower');

                const now = Date.now();
                const [{ vault }, existingPlayer, { ecosystem }] = await Promise.all([
                    loadGoldVaultWithMintTick(kv, now),
                    kvGetJson(kv, `player:${accId}`).catch(() => null),
                    getValidatedEcosystem(request, ctx, kv)
                ]);

                const playerDoc = (existingPlayer && typeof existingPlayer === 'object')
                    ? existingPlayer
                    : { accountId: accId, playerName: accId, level: 1, gold: 0, rankTier: 'F', rankStars: 0, quizCurrentLevel: 1, solvedQuizIds: [], saveVersion: 1, saveData: { player: { name: accId, level: 1, gold: 0 } } };

                if (Number(playerDoc.suspendedUntil) > now) {
                    return jsonResponse({ ok: false, suspended: true, error: 'Akun dinonaktifkan sementara oleh Admin.' }, 403);
                }
                if (playerDoc.cheatFlagged) {
                    return jsonResponse({ ok: false, cheatFlagged: true, gold: 0, error: 'Akun ditandai anti-cheat, klaim Gold ditolak.' }, 403);
                }

                applySeasonEpochSyncToPlayer(playerDoc, ecosystem);

                let intendedGold = 0;
                let expReward = 0;
                let starReward = 0;

                if (source === 'quiz') {
                    const quizId = String((body && body.quizId) || '').trim();
                    const reqLevel = Math.max(1, parseInt(body && body.quizLevel, 10) || 1);
                    const curQuizLv = Math.max(1, parseInt(playerDoc.quizCurrentLevel, 10) || 1);
                    const solved = Array.isArray(playerDoc.solvedQuizIds) ? playerDoc.solvedQuizIds : [];

                    if (!quizId) {
                        return jsonResponse({ ok: false, error: 'quizId wajib diisi.' }, 400);
                    }
                    if (solved.includes(quizId) || reqLevel < curQuizLv) {
                        return jsonResponse({ ok: false, oneWayBlocked: true, error: 'Kuis bersifat satu arah dan level ini sudah diselesaikan.' }, 409);
                    }
                    if (reqLevel > curQuizLv) {
                        const punished = await executeCheatDestruction(kv, accId, `QUIZ_LEVEL_SKIP:${reqLevel}>${curQuizLv}`, Number(body && body.claimedGold) || 0, now);
                        return jsonResponse({ ok: false, cheatDetected: true, ...punished, error: 'Pemalsuan progres level Kuis terdeteksi!' }, 403);
                    }

                    const quizLevels = (ecosystem.quiz && Array.isArray(ecosystem.quiz.levels)) ? ecosystem.quiz.levels : [];
                    const quizCfg = quizLevels.find(q => String(q && (q.id || q.quizId) || '') === quizId || Number(q && q.level) === reqLevel) || null;
                    intendedGold = quizCfg ? Math.max(0, Math.floor(Number(quizCfg.rewardGold) || 0)) : Math.max(0, Math.min(500, Math.floor(Number(body && body.rewardGold) || 0)));
                    expReward = quizCfg ? Math.max(0, Math.floor(Number(quizCfg.rewardExp) || 0)) : Math.max(0, Math.floor(Number(body && body.expReward) || 0));
                    starReward = quizCfg ? Math.max(0, Math.floor(Number(quizCfg.starReward) || 1)) : Math.max(0, Math.floor(Number(body && body.starReward) || 1));

                    if (body && body.claimedGold !== undefined && Math.floor(Number(body.claimedGold)) > intendedGold) {
                        const punished = await executeCheatDestruction(kv, accId, `QUIZ_GOLD_FORGERY:${quizId}`, Number(body.claimedGold), now);
                        return jsonResponse({ ok: false, cheatDetected: true, ...punished, error: 'Pemalsuan hadiah Gold Kuis terdeteksi!' }, 403);
                    }

                    playerDoc.solvedQuizIds = solved.concat([quizId]).slice(-500);
                    playerDoc.quizCurrentLevel = curQuizLv + 1;
                } else {
                    const floor = Math.max(1, parseInt(body && body.floor, 10) || 1);
                    const towerFloors = (ecosystem.tower && Array.isArray(ecosystem.tower.floors)) ? ecosystem.tower.floors : [];
                    const floorCfg = towerFloors.find(f => Number(f && f.floor) === floor) || null;

                    if (ecosystem.rankConfig && ecosystem.rankConfig.towerRankGateEnabled !== false && floorCfg && floorCfg.requiredRank) {
                        const pRank = String(playerDoc.rankTier || 'F').toUpperCase();
                        if (getRankTierOrder(ecosystem, pRank) < getRankTierOrder(ecosystem, floorCfg.requiredRank)) {
                            return jsonResponse({ ok: false, error: `Rank ${floorCfg.requiredRank} diperlukan untuk lantai ${floor}.` }, 403);
                        }
                    }

                    intendedGold = floorCfg ? Math.max(0, Math.floor(Number(floorCfg.rewardGold) || 0)) : Math.max(0, Math.min(1000, Math.floor(Number(body && body.rewardGold) || 0)));
                    expReward = floorCfg ? Math.max(0, Math.floor(Number(floorCfg.rewardExp) || 0)) : Math.max(0, Math.floor(Number(body && body.expReward) || 0));
                    starReward = floorCfg ? Math.max(0, Math.floor(Number(floorCfg.starReward) || 1)) : Math.max(0, Math.floor(Number(body && body.starReward) || 1));

                    if (body && body.claimedGold !== undefined && Math.floor(Number(body.claimedGold)) > intendedGold) {
                        const punished = await executeCheatDestruction(kv, accId, `TOWER_GOLD_FORGERY:F${floor}`, Number(body.claimedGold), now);
                        return jsonResponse({ ok: false, cheatDetected: true, ...punished, error: 'Pemalsuan klaim Gold Menara terdeteksi!' }, 403);
                    }
                }

                const actualGold = (vault.towerPoolGold > 0 && intendedGold > 0)
                    ? Math.min(vault.towerPoolGold, intendedGold)
                    : 0;
                if (actualGold > 0) {
                    vault.towerPoolGold -= actualGold;
                    vault.ledgerVersion += 1;
                    vault.updatedAt = now;
                }

                const nextPlayerGold = syncGoldIntoPlayerDoc(playerDoc, getAuthoritativePlayerGold(playerDoc) + actualGold);
                playerDoc.rankStars = Math.max(0, parseInt(playerDoc.rankStars, 10) || 0) + starReward;
                computePlayerHealPatch(playerDoc, ecosystem, now);
                playerDoc.updatedAt = now;
                ensurePlayerLedgerEntry(vault, accId, playerDoc, now);

                await Promise.all([
                    kv.put(`player:${accId}`, JSON.stringify(playerDoc)),
                    kv.put(ECONOMY_VAULT_KEY, JSON.stringify(vault))
                ]);

                return jsonResponse({
                    ok: true,
                    source,
                    accountId: accId,
                    awardedGold: actualGold,
                    poolDepleted: vault.towerPoolGold <= 0,
                    awardedExp: expReward,
                    awardedStars: starReward,
                    gold: nextPlayerGold,
                    rankTier: playerDoc.rankTier || 'F',
                    rankStars: playerDoc.rankStars || 0,
                    quizCurrentLevel: playerDoc.quizCurrentLevel || 1,
                    towerPoolGold: vault.towerPoolGold,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/economy/punish' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                if (!isValidAccountId(accId)) {
                    return jsonResponse({ ok: false, error: 'accountId pelaku tidak valid.' }, 400);
                }
                const res = await executeCheatDestruction(
                    kv,
                    accId,
                    String((body && body.reason) || 'MASTER_KEY_PUNISH'),
                    Number(body && body.fakeGold) || 0,
                    Date.now()
                );
                return jsonResponse({ ok: true, punished: true, ...res, serverTime: Date.now() }, 200);
            }

            if (path === '/api/economy/mint/start' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
                const body = await request.json().catch(() => ({}));
                const now = Date.now();
                const { vault } = await loadGoldVaultWithMintTick(kv, now);
                if (vault.destroyedGold <= 0) {
                    return jsonResponse({ ok: false, error: 'Mesin Buat Gold hanya aktif jika destroyedGold > 0.' }, 400);
                }
                if (vault.mintJob && vault.mintJob.active) {
                    return jsonResponse({ ok: false, error: 'Mesin Buat Gold sudah berjalan.' }, 409);
                }
                const reqTarget = Math.floor(Number(body && body.targetAmount) || vault.destroyedGold);
                const targetAmount = Math.max(1, Math.min(vault.destroyedGold, reqTarget));
                vault.mintJob = {
                    active: true,
                    targetAmount,
                    mintedCount: 0,
                    startedAt: now,
                    nextCompleteAt: now + GOLD_MINT_DURATION_MS,
                    lastTickAt: now,
                    durationPerGoldMs: GOLD_MINT_DURATION_MS,
                    completedAt: 0
                };
                vault.ledgerVersion += 1;
                vault.updatedAt = now;
                await kv.put(ECONOMY_VAULT_KEY, JSON.stringify(vault));
                return jsonResponse({ ok: true, started: true, mintJob: vault.mintJob, vault, serverTime: now }, 200);
            }

            if (path === '/api/economy/mint/stop' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
                const now = Date.now();
                const { vault } = await loadGoldVaultWithMintTick(kv, now);
                vault.mintJob.active = false;
                vault.mintJob.lastTickAt = now;
                vault.updatedAt = now;
                await kv.put(ECONOMY_VAULT_KEY, JSON.stringify(vault));
                return jsonResponse({ ok: true, stopped: true, mintJob: vault.mintJob, vault, serverTime: now }, 200);
            }

            // ---------- KUNCI BUG & BUG AI ('logs:bug_reports') ----------
            if (path === '/api/bugs/list' && request.method === 'GET') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
                const doc = (await kvGetJson(kv, BUG_REPORTS_KEY).catch(() => null)) || { logs: [], autoHealHistory: [] };
                return jsonResponse({ ok: true, bugReports: doc, serverTime: Date.now() }, 200);
            }

            if (path === '/api/bugs/report' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const message = String((body && body.message) || '').trim().slice(0, 600);
                if (!message) {
                    return jsonResponse({ ok: false, error: 'Pesan laporan bug wajib diisi.' }, 400);
                }
                const accId = normalizeAccountId(body && body.accountId);
                const updated = await appendBugLogEntry(kv, {
                    accountId: isValidAccountId(accId) ? accId : '',
                    category: String((body && body.category) || 'player_bug_report').slice(0, 48),
                    severity: String((body && body.severity) || 'medium').slice(0, 24),
                    message,
                    context: (body && body.context && typeof body.context === 'object') ? body.context : null
                });
                return jsonResponse({ ok: true, saved: true, bugReports: updated, serverTime: Date.now() }, 200);
            }

            if (path === '/api/bugs/scan' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
                const now = Date.now();
                const [{ ecosystem }, { vault }, playerKeys, bugDocRaw] = await Promise.all([
                    getValidatedEcosystem(request, ctx, kv),
                    loadGoldVaultWithMintTick(kv, now),
                    kvListAllKeys(kv, 'player:'),
                    kvGetJson(kv, BUG_REPORTS_KEY).catch(() => null)
                ]);

                const patches = [];
                let scannedCount = 0;
                await runPool(playerKeys, 10, async (k) => {
                    const pDoc = await kvGetJson(kv, k).catch(() => null);
                    if (!pDoc || typeof pDoc !== 'object') return;
                    scannedCount++;
                    const epochChanged = applySeasonEpochSyncToPlayer(pDoc, ecosystem);
                    const patch = computePlayerHealPatch(pDoc, ecosystem, now);
                    if (patch || epochChanged) {
                        if (patch) patches.push(patch);
                        await kv.put(k, JSON.stringify(pDoc));
                    }
                });

                const audit = await computeEconomyAudit(kv, vault);
                const bugDoc = (bugDocRaw && typeof bugDocRaw === 'object') ? bugDocRaw : { logs: [], autoHealHistory: [] };
                const prevPatches = Array.isArray(bugDoc.autoHealHistory) ? bugDoc.autoHealHistory : [];
                const nextBugDoc = {
                    logs: Array.isArray(bugDoc.logs) ? bugDoc.logs : [],
                    autoHealHistory: patches.concat(prevPatches).slice(0, 100),
                    lastScanAt: now,
                    lastScanSummary: {
                        scannedAccounts: scannedCount,
                        healedAccounts: patches.length,
                        economyAuditOk: audit.auditOk,
                        economyDiscrepancy: audit.discrepancy
                    },
                    updatedAt: now
                };
                await kv.put(BUG_REPORTS_KEY, JSON.stringify(nextBugDoc));
                return jsonResponse({
                    ok: true,
                    scannedAccounts: scannedCount,
                    healedCount: patches.length,
                    autoHealPatches: patches,
                    economyAudit: audit,
                    bugReports: nextBugDoc,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/bugs/heal' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
                const body = await request.json().catch(() => ({}));
                const now = Date.now();
                const accId = normalizeAccountId(body && body.accountId);
                let appliedPatch = null;

                if (isValidAccountId(accId)) {
                    const [{ ecosystem }, pDoc] = await Promise.all([
                        getValidatedEcosystem(request, ctx, kv),
                        kvGetJson(kv, `player:${accId}`).catch(() => null)
                    ]);
                    if (pDoc && typeof pDoc === 'object') {
                        applySeasonEpochSyncToPlayer(pDoc, ecosystem);
                        appliedPatch = computePlayerHealPatch(pDoc, ecosystem, now);
                        await kv.put(`player:${accId}`, JSON.stringify(pDoc));
                    }
                }

                const bugId = String((body && body.bugId) || '').trim();
                const bugDoc = (await kvGetJson(kv, BUG_REPORTS_KEY).catch(() => null)) || { logs: [], autoHealHistory: [] };
                if (bugId && Array.isArray(bugDoc.logs)) {
                    bugDoc.logs = bugDoc.logs.map(l => (l && l.id === bugId) ? { ...l, status: 'resolved', resolvedAt: now } : l);
                }
                if (appliedPatch) {
                    bugDoc.autoHealHistory = [appliedPatch].concat(Array.isArray(bugDoc.autoHealHistory) ? bugDoc.autoHealHistory : []).slice(0, 100);
                }
                bugDoc.updatedAt = now;
                await kv.put(BUG_REPORTS_KEY, JSON.stringify(bugDoc));
                return jsonResponse({ ok: true, appliedPatch, bugReports: bugDoc, serverTime: now }, 200);
            }

            // ---------- BRANKAS TIKET 1:1 ('artifacts:unique_tickets' - EMAS/PERAK/KAYU) ----------
            if (path === '/api/tickets/list' && request.method === 'GET') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
                const now = Date.now();
                const { doc, sweep } = await loadTicketsWithExpirySweep(kv, now);
                return jsonResponse({
                    ok: true,
                    tickets: doc.tickets,
                    expiredReturnedCount: sweep.returnedCount,
                    updatedAt: doc.updatedAt,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/tickets/create' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
                const body = await request.json().catch(() => null);
                const tier = String((body && body.tier) || 'KAYU').trim().toUpperCase();
                if (!VALID_TICKET_TIERS.includes(tier)) {
                    return jsonResponse({ ok: false, error: 'Tier tiket wajib EMAS, PERAK, atau KAYU.' }, 400);
                }
                const now = Date.now();
                const { doc } = await loadTicketsWithExpirySweep(kv, now);
                const assignedId = normalizeAccountId(body && body.assignedAccountId);
                const hasAssignee = isValidAccountId(assignedId);

                const ticket = {
                    ticketId: makeMsgId('TKT'),
                    tier,
                    code: `ALTA-${tier}-${generateRandomTokenHex(4).toUpperCase()}`,
                    status: hasAssignee ? 'ASSIGNED' : 'AVAILABLE',
                    assignedAccountId: hasAssignee ? assignedId : '',
                    rewardType: String((body && body.rewardType) || 'item').slice(0, 32),
                    rewardData: (body && body.rewardData && typeof body.rewardData === 'object') ? body.rewardData : {},
                    createdAt: now,
                    assignedAt: hasAssignee ? now : 0,
                    expiresAt: hasAssignee ? (now + TICKET_EXPIRY_MS) : 0,
                    redeemedAt: 0,
                    returnedToAdminAt: 0,
                    returnCount: 0
                };
                doc.tickets.unshift(ticket);
                doc.updatedAt = now;
                await kv.put(TICKETS_VAULT_KEY, JSON.stringify(doc));
                return jsonResponse({ ok: true, created: true, ticket, serverTime: now }, 200);
            }

            if (path === '/api/tickets/assign' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
                const body = await request.json().catch(() => null);
                const ticketId = String((body && body.ticketId) || '').trim();
                const assignedId = normalizeAccountId(body && body.assignedAccountId);
                if (!ticketId || !isValidAccountId(assignedId)) {
                    return jsonResponse({ ok: false, error: 'ticketId dan assignedAccountId wajib valid.' }, 400);
                }
                const now = Date.now();
                const { doc } = await loadTicketsWithExpirySweep(kv, now);
                const ticket = doc.tickets.find(t => t.ticketId === ticketId || t.code === ticketId);
                if (!ticket) {
                    return jsonResponse({ ok: false, error: 'Tiket tidak ditemukan.' }, 404);
                }
                if (ticket.status === 'REDEEMED') {
                    return jsonResponse({ ok: false, error: 'Tiket sudah diklaim.' }, 409);
                }
                ticket.status = 'ASSIGNED';
                ticket.assignedAccountId = assignedId;
                ticket.assignedAt = now;
                ticket.expiresAt = now + TICKET_EXPIRY_MS;
                doc.updatedAt = now;
                await kv.put(TICKETS_VAULT_KEY, JSON.stringify(doc));
                return jsonResponse({ ok: true, assigned: true, ticket, serverTime: now }, 200);
            }

            if (path === '/api/tickets/redeem' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                const playerKey = String((body && body.playerKey) || '').trim();
                const codeOrId = String((body && (body.code || body.ticketId)) || '').trim();
                if (!isValidAccountId(accId) || !playerKey || !codeOrId) {
                    return jsonResponse({ ok: false, error: 'accountId, playerKey (ALTA-KEY), dan kode tiket wajib diisi.' }, 400);
                }

                const now = Date.now();
                const [{ doc }, pkeyDoc, playerDoc, { vault }] = await Promise.all([
                    loadTicketsWithExpirySweep(kv, now),
                    kvGetJson(kv, `pkey:${playerKey}`).catch(() => null),
                    kvGetJson(kv, `player:${accId}`).catch(() => null),
                    loadGoldVaultWithMintTick(kv, now)
                ]);

                if (!pkeyDoc || typeof pkeyDoc !== 'object' || pkeyDoc.active === false || normalizeAccountId(pkeyDoc.accountId) !== accId) {
                    return jsonResponse({ ok: false, error: 'Kunci ALTA-KEY tidak valid atau tidak cocok dengan ID akun.' }, 403);
                }
                if (playerDoc && playerDoc.activeKey && playerDoc.activeKey !== playerKey) {
                    return jsonResponse({ ok: false, error: 'Kunci ALTA-KEY bukan kunci aktif akun ini.' }, 403);
                }
                if (playerDoc && Number(playerDoc.suspendedUntil) > now) {
                    return jsonResponse({ ok: false, suspended: true, error: 'Akun dinonaktifkan sementara oleh Admin.' }, 403);
                }
                if (playerDoc && playerDoc.cheatFlagged) {
                    return jsonResponse({ ok: false, cheatFlagged: true, error: 'Akun ditandai anti-cheat.' }, 403);
                }

                const ticket = doc.tickets.find(t => t.code === codeOrId || t.ticketId === codeOrId);
                if (!ticket) {
                    return jsonResponse({ ok: false, error: 'Tiket tidak ditemukan.' }, 404);
                }
                if (ticket.status === 'REDEEMED') {
                    return jsonResponse({ ok: false, error: 'Tiket 1:1 ini sudah pernah diklaim.' }, 409);
                }
                if (ticket.status !== 'ASSIGNED' || normalizeAccountId(ticket.assignedAccountId) !== accId) {
                    return jsonResponse({ ok: false, error: 'Tiket sudah kedaluwarsa (24 jam) atau dikunci untuk ID pemain lain.' }, 403);
                }

                ticket.status = 'REDEEMED';
                ticket.redeemedAt = now;
                ticket.redeemedBy = accId;
                doc.updatedAt = now;

                const rewardGold = Math.max(0, Math.floor(Number(ticket.rewardData && ticket.rewardData.gold) || 0));
                const targetPlayer = (playerDoc && typeof playerDoc === 'object')
                    ? playerDoc
                    : { accountId: accId, playerName: accId, level: 1, gold: 0, activeKey: playerKey, saveVersion: 1, saveData: { player: { name: accId, level: 1, gold: 0 } } };

                let grantedGold = 0;
                if (rewardGold > 0 && vault.adminVaultGold >= rewardGold) {
                    vault.adminVaultGold -= rewardGold;
                    grantedGold = rewardGold;
                    syncGoldIntoPlayerDoc(targetPlayer, getAuthoritativePlayerGold(targetPlayer) + grantedGold);
                }
                if (ticket.rewardType === 'vip_music' || (ticket.rewardData && ticket.rewardData.customMusicUnlocked === true)) {
                    targetPlayer.permissions = { ...(targetPlayer.permissions || {}), customMusicUnlocked: true, updatedAt: now };
                }
                targetPlayer.updatedAt = now;
                ensurePlayerLedgerEntry(vault, accId, targetPlayer, now);
                vault.ledgerVersion += 1;
                vault.updatedAt = now;

                await Promise.all([
                    kv.put(TICKETS_VAULT_KEY, JSON.stringify(doc)),
                    kv.put(`player:${accId}`, JSON.stringify(targetPlayer)),
                    kv.put(ECONOMY_VAULT_KEY, JSON.stringify(vault))
                ]);

                return jsonResponse({
                    ok: true,
                    redeemed: true,
                    ticket,
                    grantedGold,
                    gold: getAuthoritativePlayerGold(targetPlayer),
                    permissions: targetPlayer.permissions || { customMusicUnlocked: false },
                    serverTime: now
                }, 200);
            }

            // ---------- SAKELAR IZIN VIP MUSIK MP3 ('permissions.customMusicUnlocked') ----------
            if (path === '/api/permissions/music' && request.method === 'GET') {
                const accId = normalizeAccountId(url.searchParams.get('accountId'));
                if (!isValidAccountId(accId)) {
                    return jsonResponse({ ok: false, error: 'Parameter accountId tidak valid.' }, 400);
                }
                const playerDoc = await kvGetJson(kv, `player:${accId}`).catch(() => null);
                const unlocked = Boolean(playerDoc && playerDoc.permissions && playerDoc.permissions.customMusicUnlocked);
                return jsonResponse({
                    ok: true,
                    accountId: accId,
                    customMusicUnlocked: unlocked,
                    serverTime: Date.now()
                }, 200);
            }

            if (path === '/api/permissions/music' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                if (!isValidAccountId(accId)) {
                    return jsonResponse({ ok: false, error: 'accountId wajib valid.' }, 400);
                }
                const unlocked = Boolean(body && body.customMusicUnlocked);
                const now = Date.now();
                const [{ vault }, existing] = await Promise.all([
                    loadGoldVaultWithMintTick(kv, now),
                    kvGetJson(kv, `player:${accId}`).catch(() => null)
                ]);
                if (!existing || typeof existing !== 'object') {
                    return jsonResponse({ ok: false, error: `Akun ${accId} belum terdaftar di KV.` }, 404);
                }
                existing.permissions = {
                    ...(existing.permissions && typeof existing.permissions === 'object' ? existing.permissions : {}),
                    customMusicUnlocked: unlocked,
                    updatedAt: now
                };
                if (existing.saveData && typeof existing.saveData === 'object') {
                    existing.saveData.permissions = { ...(existing.saveData.permissions || {}), customMusicUnlocked: unlocked };
                }
                existing.updatedAt = now;
                ensurePlayerLedgerEntry(vault, accId, existing, now);
                vault.updatedAt = now;
                await Promise.all([
                    kv.put(`player:${accId}`, JSON.stringify(existing)),
                    kv.put(ECONOMY_VAULT_KEY, JSON.stringify(vault))
                ]);
                return jsonResponse({
                    ok: true,
                    accountId: accId,
                    customMusicUnlocked: unlocked,
                    permissions: existing.permissions,
                    serverTime: now
                }, 200);
            }

            // ---------- ENDPOINT GABUNGAN ADMIN BOOTSTRAP (1 REQUEST PARALEL) ----------
            if (path === '/api/admin/bootstrap' && request.method === 'GET') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, false);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);

                const now = Date.now();
                const [
                    onlineState,
                    vaultRes,
                    ecoRes,
                    ticketsRes,
                    bugDocRaw,
                    masterCfg,
                    masterSession
                ] = await Promise.all([
                    readOnlineUsersCache(now),
                    loadGoldVaultWithMintTick(kv, now),
                    getValidatedEcosystem(request, ctx, kv),
                    loadTicketsWithExpirySweep(kv, now),
                    kvGetJson(kv, BUG_REPORTS_KEY).catch(() => null),
                    kvGetJson(kv, MASTER_KEY_CONFIG_KEY).catch(() => null),
                    verifyMasterSessionToken(request, kv)
                ]);

                const audit = await computeEconomyAudit(kv, vaultRes.vault);
                const bugDoc = (bugDocRaw && typeof bugDocRaw === 'object') ? bugDocRaw : { logs: [], autoHealHistory: [] };
                const bugLogs = Array.isArray(bugDoc.logs) ? bugDoc.logs : [];

                return jsonResponse({
                    ok: true,
                    serverStatus: {
                        online: true,
                        kvBound: true,
                        serverTime: now
                    },
                    onlineCount: onlineState.onlineCount,
                    onlineUsers: onlineState.onlineList,
                    economy: {
                        vault: vaultRes.vault,
                        newlyMinted: vaultRes.tickRes.newlyMinted,
                        audit: {
                            universeTotalGold: audit.universeTotalGold,
                            adminVaultGold: audit.adminVaultGold,
                            towerPoolGold: audit.towerPoolGold,
                            totalPlayerGold: audit.totalPlayerGold,
                            destroyedGold: audit.destroyedGold,
                            calculatedTotal: audit.calculatedTotal,
                            discrepancy: audit.discrepancy,
                            auditOk: audit.auditOk
                        }
                    },
                    ecosystem: ecoRes.ecosystem,
                    ecosystemRolledBack: ecoRes.rolledBack,
                    ticketsVault: {
                        tickets: ticketsRes.doc.tickets,
                        expiredReturnedCount: ticketsRes.sweep.returnedCount,
                        updatedAt: ticketsRes.doc.updatedAt
                    },
                    bugSummary: {
                        totalReports: bugLogs.length,
                        openCount: bugLogs.filter(l => l && l.status === 'open').length,
                        lastScanAt: Number(bugDoc.lastScanAt) || 0,
                        lastScanSummary: bugDoc.lastScanSummary || null,
                        recentLogs: bugLogs.slice(0, 20)
                    },
                    masterStatus: {
                        configured: Boolean(masterCfg && masterCfg.keyHash),
                        version: Number(masterCfg && masterCfg.version) || 0,
                        sessionValid: Boolean(masterSession),
                        sessionExpiresAt: masterSession ? Number(masterSession.expiresAt) : 0
                    },
                    players: audit.players,
                    anomalies: audit.anomalies,
                    playerCount: audit.playerCount,
                    serverTime: now
                }, 200);
            }

            // ---------- KATALOG DRIVE EDGE CACHE ----------
            if (path === '/api/catalog' && request.method === 'GET') {
                return await handleGetDriveCatalog(request, ctx, kv);
            }

            if (path === '/api/catalog/purge' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, false);
                if (!checkAdminAuthIfConfigured(request, env, CATALOG_DRIVE_CONFIG_KEY) && auth.mode !== 'master_session') {
                    return jsonResponse({ ok: false, error: 'Unauthorized catalog cache purge.' }, 401);
                }
                const body = await request.json().catch(() => ({}));
                await purgeCatalogEdgeCaches(request, body && body.catalogVersion ? String(body.catalogVersion) : '');
                return jsonResponse({ ok: true, purged: true, timestamp: Date.now() }, 200);
            }

            // ---------- GENERIC KV ROUTES (/get, /list, /set, /delete & /api/kv/*) ----------
            if ((path === '/get' || path === '/api/kv/get') && request.method === 'GET') {
                const key = String(url.searchParams.get('key') || '').trim();
                if (!key) {
                    return jsonResponse({ ok: false, error: 'Parameter key wajib diisi.' }, 400);
                }
                if (key === MASTER_KEY_CONFIG_KEY || key.startsWith(MASTER_SESSION_PREFIX)) {
                    return jsonResponse({ ok: false, error: 'Key keamanan Master tidak dapat dibaca langsung.' }, 403);
                }
                if (key === ECOSYSTEM_CONFIG_KEY) {
                    const { ecosystem } = await getValidatedEcosystem(request, ctx, kv);
                    return jsonResponse({ ok: true, key, found: true, value: ecosystem }, 200, { 'X-Alta-Ecosystem-Version': String(ecosystem.ecosystemVersion || 1) });
                }
                const raw = await kv.get(key, 'text');
                let extraHeaders = null;
                let extraCatVer = undefined;
                if (key === 'config:release') {
                    const ptr = await getCatalogDrivePointerCached(request, ctx, kv).catch(() => null);
                    extraCatVer = ptr ? (Number(ptr.catalogVersion) || 0) : 0;
                    if (extraCatVer) extraHeaders = { 'X-Alta-Catalog-Version': String(extraCatVer) };
                }
                if (raw === null) {
                    return jsonResponse({ ok: true, key, found: false, value: null, ...(extraCatVer !== undefined ? { catalogVersion: extraCatVer } : {}) }, 200, extraHeaders);
                }
                let parsed = raw;
                try {
                    parsed = JSON.parse(raw);
                } catch (_) {
                    parsed = raw;
                }
                return jsonResponse({ ok: true, key, found: true, value: parsed, ...(extraCatVer !== undefined ? { catalogVersion: extraCatVer } : {}) }, 200, extraHeaders);
            }

            if ((path === '/list' || path === '/api/kv/list') && request.method === 'GET') {
                const prefix = String(url.searchParams.get('prefix') || '');
                if (prefix.startsWith('master:')) {
                    return jsonResponse({ ok: false, error: 'Prefix master tidak dapat didaftar.' }, 403);
                }
                const allKeys = await kvListAllKeys(kv, prefix);
                return jsonResponse({
                    ok: true,
                    prefix,
                    count: allKeys.length,
                    keys: allKeys.filter(k => !k.startsWith('master:'))
                }, 200);
            }

            if ((path === '/set' || path === '/api/kv/set') && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const key = body && body.key ? String(body.key).trim() : '';
                if (!key) {
                    return jsonResponse({ ok: false, error: 'Body JSON wajib berisi key.' }, 400);
                }
                if (key === MASTER_KEY_CONFIG_KEY || key.startsWith(MASTER_SESSION_PREFIX)) {
                    return jsonResponse({ ok: false, error: 'Gunakan endpoint /api/master/* untuk mengelola Kunci Master.' }, 403);
                }

                const staticAuth = checkStaticAdminSecret(request, env);
                const masterSession = await verifyMasterSessionToken(request, kv);
                const isAdminCaller = Boolean((staticAuth.configured && staticAuth.matched) || masterSession);

                if (isAdminOnlyKey(key)) {
                    if (staticAuth.configured && !isAdminCaller) {
                        return jsonResponse({ ok: false, error: 'Unauthorized admin write.' }, 401);
                    }
                    if (!staticAuth.configured && (key === ECONOMY_VAULT_KEY || key === ECOSYSTEM_CONFIG_KEY || key === TICKETS_VAULT_KEY)) {
                        const masterCfg = await kvGetJson(kv, MASTER_KEY_CONFIG_KEY).catch(() => null);
                        if (masterCfg && masterCfg.keyHash && !masterSession) {
                            return jsonResponse({ ok: false, error: 'Sesi Kunci Master diperlukan untuk menulis key sistem ini.' }, 401);
                        }
                    }
                }

                const val = body.value;
                if (key === CATALOG_DRIVE_CONFIG_KEY && val && typeof val === 'object' && val.driveFileId && !isValidDriveFileId(String(val.driveFileId))) {
                    return jsonResponse({ ok: false, error: 'Format driveFileId Google Drive tidak valid.' }, 400);
                }

                if (key === ECOSYSTEM_CONFIG_KEY) {
                    const savedEco = await saveValidatedEcosystem(request, kv, val, Date.now());
                    if (!savedEco.ok) {
                        return jsonResponse({ ok: false, error: savedEco.error }, 400);
                    }
                    return jsonResponse({ ok: true, key, saved: true, ecosystem: savedEco.ecosystem, updatedAt: savedEco.ecosystem.updatedAt }, 200);
                }

                const now = Date.now();
                let nextVal = val;

                if (key.startsWith('player:') && nextVal && typeof nextVal === 'object' && !isAdminCaller) {
                    const accId = normalizeAccountId(key.slice('player:'.length));
                    if (isValidAccountId(accId)) {
                        const [{ vault }, existingPlayer] = await Promise.all([
                            loadGoldVaultWithMintTick(kv, now),
                            kvGetJson(kv, key).catch(() => null)
                        ]);
                        if (existingPlayer && Number(existingPlayer.suspendedUntil) > now) {
                            return jsonResponse({
                                ok: false,
                                suspended: true,
                                suspendedUntil: Number(existingPlayer.suspendedUntil),
                                banReason: existingPlayer.banReason || 'Akun dinonaktifkan sementara oleh Admin.',
                                error: 'Akun dinonaktifkan sementara oleh Admin.'
                            }, 403);
                        }
                        const authGold = getAuthoritativePlayerGold(existingPlayer);
                        const incomingTopGold = Math.floor(Number(nextVal.gold !== undefined ? nextVal.gold : (nextVal.saveData && nextVal.saveData.player ? nextVal.saveData.player.gold : 0)) || 0);
                        const incomingSaveGold = Math.floor(Number((nextVal.saveData && nextVal.saveData.player && nextVal.saveData.player.gold !== undefined) ? nextVal.saveData.player.gold : incomingTopGold) || 0);
                        const reportedGold = Math.max(incomingTopGold, incomingSaveGold);

                        if (reportedGold > authGold) {
                            const punished = await executeCheatDestruction(kv, accId, `LOCALSTORAGE_GOLD_TAMPER:${reportedGold}>${authGold}`, reportedGold, now);
                            return jsonResponse({
                                ok: false,
                                cheatDetected: true,
                                ...punished,
                                error: 'Manipulasi Gold terdeteksi! Gold palsu dimusnahkan dan 100% Gold asli dihancurkan permanen.'
                            }, 403);
                        }

                        nextVal = JSON.parse(JSON.stringify(nextVal));
                        syncGoldIntoPlayerDoc(nextVal, authGold);
                        if (existingPlayer) {
                            nextVal.saveVersion = Math.max(1, parseInt(existingPlayer.saveVersion, 10) || 1);
                            if (existingPlayer.rankTier) nextVal.rankTier = existingPlayer.rankTier;
                            if (existingPlayer.rankStars !== undefined) nextVal.rankStars = existingPlayer.rankStars;
                            if (existingPlayer.suspendedUntil) nextVal.suspendedUntil = existingPlayer.suspendedUntil;
                            if (existingPlayer.banReason) nextVal.banReason = existingPlayer.banReason;
                            if (existingPlayer.pendingVerdictNotice) nextVal.pendingVerdictNotice = existingPlayer.pendingVerdictNotice;
                            if (existingPlayer.anomaly) nextVal.anomaly = existingPlayer.anomaly;
                            if (existingPlayer.cheatFlagged) {
                                nextVal.cheatFlagged = true;
                                syncGoldIntoPlayerDoc(nextVal, 0);
                            }
                            if (existingPlayer.permissions) {
                                nextVal.permissions = existingPlayer.permissions;
                            }
                        }
                        ensurePlayerLedgerEntry(vault, accId, nextVal, now);
                        vault.updatedAt = now;
                        await kv.put(ECONOMY_VAULT_KEY, JSON.stringify(vault));
                    }
                }

                const serialized = typeof nextVal === 'string' ? nextVal : JSON.stringify(nextVal === undefined ? null : nextVal);
                const putOpts = {};
                if (key.startsWith('presence:')) {
                    putOpts.expirationTtl = 86400;
                } else if (Number.isFinite(Number(body.expirationTtl)) && Number(body.expirationTtl) >= 60) {
                    putOpts.expirationTtl = Math.floor(Number(body.expirationTtl));
                }

                const piggyMeta = extractPiggybackFromSet(key, body, nextVal);
                const writeTasks = [kv.put(key, serialized, putOpts)];
                if (piggyMeta) {
                    writeTasks.push(touchPresencePiggyback(kv, piggyMeta, now));
                    writeTasks.push(writeOnlineUserPing(ctx, piggyMeta, now));
                }
                await Promise.all(writeTasks);
                if (key === CATALOG_DRIVE_CONFIG_KEY) {
                    await purgeCatalogEdgeCaches(request, nextVal && nextVal.catalogVersion ? String(nextVal.catalogVersion) : '');
                }
                return jsonResponse({ ok: true, key, saved: true, piggybackUpdated: Boolean(piggyMeta), updatedAt: now }, 200);
            }

            if ((path === '/delete' || path === '/api/kv/delete') && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const key = body && body.key ? String(body.key).trim() : '';
                if (!key) {
                    return jsonResponse({ ok: false, error: 'Body JSON wajib berisi key.' }, 400);
                }
                if (key === MASTER_KEY_CONFIG_KEY || key.startsWith(MASTER_SESSION_PREFIX)) {
                    return jsonResponse({ ok: false, error: 'Key keamanan Master tidak dapat dihapus langsung.' }, 403);
                }
                const masterSession = await verifyMasterSessionToken(request, kv);
                if (!checkAdminAuthIfConfigured(request, env, key) && !masterSession) {
                    return jsonResponse({ ok: false, error: 'Unauthorized admin delete.' }, 401);
                }
                await kv.delete(key);
                if (key === CATALOG_DRIVE_CONFIG_KEY) {
                    await purgeCatalogEdgeCaches(request);
                }
                if (key === ECOSYSTEM_CONFIG_KEY) {
                    await purgeEcosystemEdgeCache(request);
                }
                return jsonResponse({ ok: true, key, deleted: true }, 200);
            }

            // ---------- REAL-TIME PRESENCE HEARTBEAT ----------
            if (path === '/presence/heartbeat' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accountId = normalizeAccountId(body && body.accountId);
                if (!isValidAccountId(accountId)) {
                    return jsonResponse({ ok: false, error: 'Format accountId tidak valid.' }, 400);
                }
                const now = Date.now();
                const isOnline = !(body && body.online === false);
                const payload = {
                    accountId,
                    playerName: String((body && body.playerName) || 'Petualang').trim().slice(0, 32) || 'Petualang',
                    level: Math.max(1, Math.min(999, parseInt(body && body.level, 10) || 1)),
                    job: String((body && body.job) || 'Adventurer').trim().slice(0, 32) || 'Adventurer',
                    unlockedFloor: Math.max(1, Math.min(999, parseInt(body && body.unlockedFloor, 10) || 1)),
                    inRoom: isOnline ? Boolean(body && body.inRoom) : false,
                    roomId: isOnline ? String((body && body.roomId) || '').trim().slice(0, 24) : '',
                    online: isOnline,
                    lastSeen: isOnline ? now : Math.max(0, Number(body && body.lastSeen) || (now - PRESENCE_ONLINE_WINDOW_MS - 1000))
                };
                const [, ptr, onlinePing] = await Promise.all([
                    kv.put(`presence:${accountId}`, JSON.stringify(payload), { expirationTtl: 86400 }),
                    getCatalogDrivePointerCached(request, ctx, kv).catch(() => null),
                    writeOnlineUserPing(ctx, { ...payload, rankTier: body && body.rankTier }, now).catch(() => null)
                ]);
                const catVer = ptr ? (Number(ptr.catalogVersion) || 0) : 0;
                return jsonResponse({
                    ok: true,
                    presence: payload,
                    onlineCount: onlinePing ? onlinePing.onlineCount : 0,
                    catalogVersion: catVer,
                    serverTime: now
                }, 200, catVer ? { 'X-Alta-Catalog-Version': String(catVer) } : null);
            }

            if (path === '/presence' && request.method === 'GET') {
                return handleBatchPresenceRead(request, ctx, kv, url.searchParams.get('ids') || '');
            }

            if (path === '/presence/batch' && request.method === 'POST') {
                const body = await request.json().catch(() => ({}));
                const list = Array.isArray(body && body.friendIds)
                    ? body.friendIds
                    : (Array.isArray(body && body.ids) ? body.ids : []);
                return handleBatchPresenceRead(request, ctx, kv, list);
            }

            // ---------- ADMIN PROFILE & PRESENCE ----------
            if (path === '/admin/presence' && request.method === 'GET') {
                const now = Date.now();
                const [doc, ptr] = await Promise.all([
                    kvGetJson(kv, 'config:admin_profile').catch(() => null),
                    getCatalogDrivePointerCached(request, ctx, kv).catch(() => null)
                ]);
                const profile = computeAdminProfile(doc, now);
                const catVer = ptr ? (Number(ptr.catalogVersion) || 0) : 0;
                return jsonResponse({
                    ok: true,
                    profile,
                    catalogVersion: catVer,
                    serverTime: now
                }, 200, catVer ? { 'X-Alta-Catalog-Version': String(catVer) } : null);
            }

            if (path === '/admin/presence' && request.method === 'POST') {
                const masterSession = await verifyMasterSessionToken(request, kv);
                if (!checkAdminAuthIfConfigured(request, env, 'config:admin_profile') && !masterSession) {
                    return jsonResponse({ ok: false, error: 'Unauthorized admin write.' }, 401);
                }
                const body = await request.json().catch(() => ({}));
                const now = Date.now();
                const existing = (await kvGetJson(kv, 'config:admin_profile').catch(() => null)) || {};
                const nextMode = ['auto', 'online', 'offline'].includes(body.mode)
                    ? body.mode
                    : (['auto', 'online', 'offline'].includes(existing.mode) ? existing.mode : 'auto');
                const nextDoc = {
                    adminName: String((body.adminName !== undefined ? body.adminName : existing.adminName) || 'Admin ALTA').trim().slice(0, 36) || 'Admin ALTA',
                    adminTitle: String((body.adminTitle !== undefined ? body.adminTitle : existing.adminTitle) || 'Game Master').trim().slice(0, 40) || 'Game Master',
                    mode: nextMode,
                    lastSeen: body.online === false ? Math.max(0, now - PRESENCE_ONLINE_WINDOW_MS - 1000) : now,
                    updatedAt: now
                };
                await kv.put('config:admin_profile', JSON.stringify(nextDoc));
                return jsonResponse({ ok: true, profile: computeAdminProfile(nextDoc, now), serverTime: now }, 200);
            }

            // ---------- 1:1 FRIEND CHAT ----------
            if (path === '/chat/friend/send' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const fromId = normalizeAccountId(body && body.fromId);
                const toId = normalizeAccountId(body && body.toId);
                const text = String((body && body.text) || '').trim().slice(0, 500);
                if (!isValidAccountId(fromId) || !isValidAccountId(toId) || fromId === toId) {
                    return jsonResponse({ ok: false, error: 'ID pengirim/penerima tidak valid.' }, 400);
                }
                if (!text) {
                    return jsonResponse({ ok: false, error: 'Pesan tidak boleh kosong.' }, 400);
                }

                const now = Date.now();
                const { key, threadId, participants } = buildFriendThreadKey(fromId, toId);
                const existing = (await kvGetJson(kv, key).catch(() => null)) || {};
                const prevMsgs = Array.isArray(existing.messages) ? existing.messages : [];
                const msg = {
                    id: makeMsgId('FC'),
                    fromId,
                    fromName: String((body && body.fromName) || fromId).trim().slice(0, 32) || fromId,
                    fromLevel: Math.max(1, parseInt(body && body.fromLevel, 10) || 1),
                    text,
                    kind: String((body && body.kind) || 'text').trim().slice(0, 24) || 'text',
                    roomId: String((body && body.roomId) || '').trim().slice(0, 24),
                    createdAt: now
                };
                const nextMsgs = prevMsgs.concat([msg]).slice(-100);
                const unreadBy = { ...(existing.unreadBy && typeof existing.unreadBy === 'object' ? existing.unreadBy : {}) };
                unreadBy[toId] = Math.max(0, parseInt(unreadBy[toId], 10) || 0) + 1;
                unreadBy[fromId] = 0;

                const lastReadAt = { ...(existing.lastReadAt && typeof existing.lastReadAt === 'object' ? existing.lastReadAt : {}) };
                lastReadAt[fromId] = now;

                const thread = {
                    threadId,
                    participants,
                    lastMessageAt: now,
                    lastPreview: text.slice(0, 90),
                    unreadBy,
                    lastReadAt,
                    messages: nextMsgs
                };
                await Promise.all([
                    kv.put(key, JSON.stringify(thread)),
                    touchPresencePiggyback(kv, {
                        accountId: fromId,
                        playerName: msg.fromName,
                        level: msg.fromLevel,
                        job: body && body.fromJob,
                        unlockedFloor: body && body.unlockedFloor,
                        inRoom: body && body.inRoom !== undefined ? Boolean(body.inRoom) : undefined,
                        roomId: msg.roomId || undefined
                    }, now)
                ]);
                return jsonResponse({ ok: true, threadId, message: msg, thread, piggybackUpdated: true, serverTime: now }, 200);
            }

            if (path === '/chat/friend/history' && request.method === 'GET') {
                const a = normalizeAccountId(url.searchParams.get('a'));
                const b = normalizeAccountId(url.searchParams.get('b'));
                const viewer = normalizeAccountId(url.searchParams.get('viewer'));
                const markRead = url.searchParams.get('markRead') !== '0';
                if (!isValidAccountId(a) || !isValidAccountId(b) || a === b) {
                    return jsonResponse({ ok: false, error: 'Parameter a & b tidak valid.' }, 400);
                }
                const now = Date.now();
                const { key, threadId, participants } = buildFriendThreadKey(a, b);
                const existing = (await kvGetJson(kv, key).catch(() => null)) || {
                    threadId,
                    participants,
                    lastMessageAt: 0,
                    lastPreview: '',
                    unreadBy: {},
                    lastReadAt: {},
                    messages: []
                };
                if (markRead && viewer && participants.includes(viewer)) {
                    const curUnread = existing.unreadBy && Number(existing.unreadBy[viewer]) || 0;
                    if (curUnread > 0) {
                        existing.unreadBy = { ...(existing.unreadBy || {}), [viewer]: 0 };
                        existing.lastReadAt = { ...(existing.lastReadAt || {}), [viewer]: now };
                        await kv.put(key, JSON.stringify(existing));
                    }
                }
                return jsonResponse({
                    ok: true,
                    threadId,
                    messages: Array.isArray(existing.messages) ? existing.messages : [],
                    unreadBy: existing.unreadBy || {},
                    serverTime: now
                }, 200);
            }

            if (path === '/chat/friend/unread' && request.method === 'GET') {
                const accountId = normalizeAccountId(url.searchParams.get('accountId'));
                if (!isValidAccountId(accountId)) {
                    return jsonResponse({ ok: false, error: 'Parameter accountId tidak valid.' }, 400);
                }
                const now = Date.now();
                const keys = await kvListAllKeys(kv, 'chat:friend:');
                const mine = keys.filter(k => k.includes(`:${accountId}`));
                const byFriend = {};
                let totalUnread = 0;
                await Promise.all(mine.map(async (k) => {
                    const doc = await kvGetJson(kv, k).catch(() => null);
                    if (!doc || typeof doc !== 'object') return;
                    const count = Math.max(0, parseInt(doc.unreadBy && doc.unreadBy[accountId], 10) || 0);
                    if (count > 0 && Array.isArray(doc.participants)) {
                        const other = doc.participants.find(p => normalizeAccountId(p) !== accountId);
                        if (other) {
                            byFriend[other] = count;
                            totalUnread += count;
                        }
                    }
                }));
                return jsonResponse({ ok: true, totalUnread, byFriend, serverTime: now }, 200);
            }

            // ---------- 2-WAY PLAYER <-> ADMIN CHAT ----------
            if (path === '/chat/admin/send' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accountId = normalizeAccountId(body && body.accountId);
                const senderRole = (body && body.senderRole === 'admin') ? 'admin' : 'player';
                const masterSession = senderRole === 'admin' ? await verifyMasterSessionToken(request, kv) : null;
                if (senderRole === 'admin' && !checkAdminAuthIfConfigured(request, env, 'config:admin_chat') && !masterSession) {
                    return jsonResponse({ ok: false, error: 'Unauthorized admin chat send.' }, 401);
                }
                if (!isValidAccountId(accountId)) {
                    return jsonResponse({ ok: false, error: 'accountId pemain tidak valid.' }, 400);
                }
                const text = String((body && body.text) || '').trim().slice(0, 800);
                if (!text) {
                    return jsonResponse({ ok: false, error: 'Pesan tidak boleh kosong.' }, 400);
                }

                const now = Date.now();
                const key = `chat:admin:${accountId}`;
                const existing = (await kvGetJson(kv, key).catch(() => null)) || {};
                const prevMsgs = Array.isArray(existing.messages) ? existing.messages : [];
                const playerName = String((body && (body.playerName || (senderRole === 'player' ? body.senderName : ''))) || existing.playerName || accountId).trim().slice(0, 32) || accountId;
                const playerLevel = Math.max(1, parseInt((body && body.playerLevel) || existing.playerLevel, 10) || 1);
                const playerJob = String((body && body.playerJob) || existing.playerJob || 'Adventurer').trim().slice(0, 32) || 'Adventurer';

                let senderName = String((body && body.senderName) || '').trim().slice(0, 36);
                if (!senderName) {
                    if (senderRole === 'admin') {
                        const prof = computeAdminProfile(await kvGetJson(kv, 'config:admin_profile').catch(() => null), now);
                        senderName = prof.adminName;
                    } else {
                        senderName = playerName;
                    }
                }

                const msg = {
                    id: makeMsgId('AC'),
                    senderRole,
                    senderId: senderRole === 'admin' ? 'ADMIN' : accountId,
                    senderName,
                    playerLevel,
                    tag: String((body && body.tag) || '').trim().slice(0, 32),
                    text,
                    createdAt: now
                };
                const nextMsgs = prevMsgs.concat([msg]).slice(-120);
                const thread = {
                    accountId,
                    playerName,
                    playerLevel,
                    playerJob,
                    unreadForAdmin: senderRole === 'player'
                        ? (Math.max(0, parseInt(existing.unreadForAdmin, 10) || 0) + 1)
                        : 0,
                    unreadForPlayer: senderRole === 'admin'
                        ? (Math.max(0, parseInt(existing.unreadForPlayer, 10) || 0) + 1)
                        : 0,
                    lastMessageAt: now,
                    lastSenderRole: senderRole,
                    lastPreview: text.slice(0, 100),
                    messages: nextMsgs
                };
                const chatWrites = [kv.put(key, JSON.stringify(thread))];
                if (senderRole === 'player') {
                    chatWrites.push(touchPresencePiggyback(kv, {
                        accountId,
                        playerName,
                        level: playerLevel,
                        job: playerJob
                    }, now));
                }
                await Promise.all(chatWrites);
                return jsonResponse({ ok: true, thread, message: msg, piggybackUpdated: senderRole === 'player', serverTime: now }, 200);
            }

            if (path === '/chat/admin/history' && request.method === 'GET') {
                const accountId = normalizeAccountId(url.searchParams.get('accountId'));
                const viewer = url.searchParams.get('viewer') === 'admin' ? 'admin' : 'player';
                const masterSession = viewer === 'admin' ? await verifyMasterSessionToken(request, kv) : null;
                if (viewer === 'admin' && !checkAdminAuthIfConfigured(request, env, 'config:admin_chat') && !masterSession) {
                    return jsonResponse({ ok: false, error: 'Unauthorized admin chat read.' }, 401);
                }
                if (!isValidAccountId(accountId)) {
                    return jsonResponse({ ok: false, error: 'Parameter accountId tidak valid.' }, 400);
                }
                const markRead = url.searchParams.get('markRead') !== '0';
                const now = Date.now();
                const key = `chat:admin:${accountId}`;
                const [existingRaw, ptr] = await Promise.all([
                    kvGetJson(kv, key).catch(() => null),
                    getCatalogDrivePointerCached(request, ctx, kv).catch(() => null)
                ]);
                const existing = existingRaw || {
                    accountId,
                    playerName: accountId,
                    playerLevel: 1,
                    playerJob: 'Adventurer',
                    unreadForAdmin: 0,
                    unreadForPlayer: 0,
                    lastMessageAt: 0,
                    lastPreview: '',
                    messages: []
                };
                if (markRead) {
                    if (viewer === 'player' && Number(existing.unreadForPlayer) > 0) {
                        existing.unreadForPlayer = 0;
                        await kv.put(key, JSON.stringify(existing));
                    } else if (viewer === 'admin' && Number(existing.unreadForAdmin) > 0) {
                        existing.unreadForAdmin = 0;
                        await kv.put(key, JSON.stringify(existing));
                    }
                }
                const catVer = ptr ? (Number(ptr.catalogVersion) || 0) : 0;
                return jsonResponse({
                    ok: true,
                    thread: existing,
                    messages: Array.isArray(existing.messages) ? existing.messages : [],
                    unreadForPlayer: Math.max(0, parseInt(existing.unreadForPlayer, 10) || 0),
                    unreadForAdmin: Math.max(0, parseInt(existing.unreadForAdmin, 10) || 0),
                    catalogVersion: catVer,
                    serverTime: now
                }, 200, catVer ? { 'X-Alta-Catalog-Version': String(catVer) } : null);
            }

            if (path === '/chat/admin/threads' && request.method === 'GET') {
                const masterSession = await verifyMasterSessionToken(request, kv);
                if (!checkAdminAuthIfConfigured(request, env, 'config:admin_chat') && !masterSession) {
                    return jsonResponse({ ok: false, error: 'Unauthorized admin inbox.' }, 401);
                }
                const now = Date.now();
                const keys = await kvListAllKeys(kv, 'chat:admin:');
                const threads = [];
                let totalUnread = 0;
                await Promise.all(keys.map(async (k) => {
                    const doc = await kvGetJson(kv, k).catch(() => null);
                    if (!doc || typeof doc !== 'object') return;
                    const accId = normalizeAccountId(doc.accountId || k.slice('chat:admin:'.length));
                    if (!isValidAccountId(accId)) return;
                    const pres = await kvGetJson(kv, `presence:${accId}`).catch(() => null);
                    const unread = Math.max(0, parseInt(doc.unreadForAdmin, 10) || 0);
                    totalUnread += unread;
                    const msgs = Array.isArray(doc.messages) ? doc.messages : [];
                    threads.push({
                        accountId: accId,
                        playerName: (pres && pres.playerName) || doc.playerName || accId,
                        playerLevel: Math.max(1, parseInt((pres && pres.level) || doc.playerLevel, 10) || 1),
                        playerJob: (pres && pres.job) || doc.playerJob || 'Adventurer',
                        isOnlineNow: computePresenceOnline(pres, now),
                        lastSeen: Number(pres && pres.lastSeen) || 0,
                        unreadForAdmin: unread,
                        lastMessageAt: Number(doc.lastMessageAt) || 0,
                        lastSenderRole: doc.lastSenderRole || 'player',
                        lastPreview: doc.lastPreview || '',
                        messageCount: msgs.length
                    });
                }));
                threads.sort((a, b) => (b.lastMessageAt || 0) - (a.lastMessageAt || 0));
                return jsonResponse({ ok: true, totalUnread, threads, serverTime: now }, 200);
            }

            return jsonResponse({ ok: false, error: 'Endpoint tidak ditemukan.' }, 404);
        } catch (err) {
            return jsonResponse({
                ok: false,
                error: (err && err.message) ? err.message : 'Internal Worker Error'
            }, 500);
        }
    }
};
