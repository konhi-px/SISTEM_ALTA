/**
 * ALTA Hybrid Backend — 0-KV Architecture (79% GitHub JSON + 20% Google Drive + 1% Stateless Server & Edge Cache)
 * Zero Cloudflare KV runtime calls (0 kv.get / kv.put / kv.delete / kv.list).
 */

const PERMANENT_GDRIVE_CLIENT_ID = '429974197115-is5k4938r57f62jkut29h38suis35lvv.apps.googleusercontent.com';
const GITHUB_RAW_BASE = 'https://raw.githubusercontent.com/konhi-px/SISTEM_ALTA/main';
const GITHUB_API_CONTENTS_BASE = 'https://api.github.com/repos/konhi-px/SISTEM_ALTA/contents';
const HYBRID_CACHE_PREFIX = 'https://internal.alta/hybrid-state/';
const HYBRID_MEM_STORE = new Map();
const HYBRID_CACHE_TTL_SEC = 86400;

const GITHUB_FILE_KEY_MAP = {
    'config:ecosystem': 'ecosystem.json',
    'economy:gold_vault': 'economy_ledger.json',
    'chain:ledger': 'chain_ledger.json',
    'config:release': 'release.json',
    'banlist:global': 'banlist.json',
    'gifts:global': 'gifts.json',
    'catalog:repo': 'catalog.json'
};

const ALLOWED_ADMIN_ORIGINS = new Set([
    'https://konhi-px.github.io',
    'https://localhost',
    'capacitor://localhost',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:5173',
    'http://127.0.0.1:5173'
]);

function getAllowedCorsOrigin(request) {
    if (!request || !request.headers) return '';
    const rawOrigin = String(request.headers.get('Origin') || '').trim();
    if (!rawOrigin || rawOrigin === 'null') return '';
    if (ALLOWED_ADMIN_ORIGINS.has(rawOrigin)) return rawOrigin;
    return '';
}

function isAdminEndpointPath(pathname) {
    const p = String(pathname || '').replace(/\/+$/, '') || '/';
    return (
        p.startsWith('/api/master') ||
        p.startsWith('/api/admin') ||
        p.startsWith('/api/chain') ||
        p.startsWith('/api/economy') ||
        p.startsWith('/api/account') ||
        p.startsWith('/api/player') ||
        p.startsWith('/api/pvp/room/') ||
        p.startsWith('/api/arena/') ||
        p.startsWith('/api/quiz/') ||
        p.startsWith('/api/tower/') ||
        p.startsWith('/api/bugs') ||
        p.startsWith('/api/tickets') ||
        p.startsWith('/api/events') ||
        p.startsWith('/api/online/ping') ||
        p.startsWith('/api/ecosystem/save') ||
        p.startsWith('/api/catalog/purge') ||
        p.startsWith('/api/catalog/empty') ||
        p.startsWith('/api/github') ||
        p.startsWith('/api/permissions') ||
        p.startsWith('/presence') ||
        p.startsWith('/chat/') ||
        p.startsWith('/admin/') ||
        p === '/system/version' ||
        p === '/api/system/version' ||
        p === '/set' ||
        p === '/delete' ||
        p === '/get' ||
        p === '/list'
    );
}

function getCorsHeaders(request = null, extra = null) {
    const allowedOrigin = getAllowedCorsOrigin(request);
    let reqPath = '/';
    try {
        if (request && request.url) reqPath = new URL(request.url).pathname;
    } catch (_) {}
    const adminRoute = isAdminEndpointPath(reqPath);
    const corsOrigin = allowedOrigin || (adminRoute ? 'https://konhi-px.github.io' : '*');
    const base = {
        'Access-Control-Allow-Origin': corsOrigin,
        'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Master-Token, X-Alta-Master-Token, X-Alta-Master-Key, X-Alta-Session, X-Admin-Key, X-Alta-Tx-Id, X-Vault-Key, X-Alta-Account-Id, X-Alta-Player-Secret, X-GitHub-Token, X-Drive-Ledger-Id',
        'Access-Control-Expose-Headers': 'X-Alta-Catalog-Version, X-Alta-Ecosystem-Version, X-Alta-Cache, X-Alta-Zero-KV, X-Alta-Session-Expires',
        'Access-Control-Max-Age': '86400',
        'Cache-Control': 'no-store, no-cache, private, max-age=0',
        'Pragma': 'no-cache',
        'Expires': '0',
        'Vary': 'Origin, Authorization, Cookie',
        'X-Alta-Zero-KV': 'true'
    };
    if (allowedOrigin || adminRoute) {
        base['Access-Control-Allow-Credentials'] = 'true';
    }
    return extra ? { ...base, ...extra } : base;
}

const CORS_HEADERS = getCorsHeaders(null);

const PRESENCE_ONLINE_WINDOW_MS = 180000;
const PRESENCE_CACHE_MAX_AGE_SEC = 30;
const CATALOG_DRIVE_CONFIG_KEY = 'config:catalog_drive';
const GOOGLE_DRIVE_CONFIG_KEY = 'config:google_drive';
const CATALOG_EDGE_CACHE_MAX_AGE_SEC = 86400;
const CATALOG_POINTER_CACHE_MAX_AGE_SEC = 60;

// Konstanta Sistem Ekonomi Tertutup & Ekosistem Dinamis
const UNIVERSE_TOTAL_GOLD = 10000000;
const ECONOMY_VAULT_KEY = 'economy:gold_vault';
const CHAIN_LEDGER_KEY = 'chain:ledger';
const PLAYERS_INDEX_KEY = 'index:players';
const ARENA_INDEX_KEY = 'index:arena_rooms';
const ARENA_ROOM_PREFIX = 'arena:room:';
const GOLD_MINT_DURATION_MS = 86400000; // 1 Gold = 24 jam real-time (86.400.000 ms)

const ECOSYSTEM_CONFIG_KEY = 'config:ecosystem';
const ECOSYSTEM_EDGE_CACHE_MAX_AGE_SEC = 300;
const SYSTEM_VERSION_KEY = 'system:version';
const SYSTEM_VERSION_EDGE_CACHE_URL = 'https://internal.alta/system-version-edge';
const SYSTEM_VERSION_REGEX = /^v?\d+\.\d+\.\d+(-[a-zA-Z0-9.]+)?$/;

const ONLINE_USERS_CACHE_URL = 'https://internal.alta/online-users';
const ONLINE_USERS_TTL_MS = 300000; // 5 menit (0-KV)
const ONLINE_USERS_TTL_SEC = 300;

const MASTER_KEY_CONFIG_KEY = 'master:key_config';
const MASTER_KEYFILE_CONFIG_KEY = 'master:keyfile_config';
const MASTER_WEBAUTHN_CONFIG_KEY = 'master:webauthn_config';
const MASTER_SESSION_PREFIX = 'master:session:';
const MASTER_SESSION_COOKIE_NAME = 'alta_master_session';
const MASTER_SESSION_TTL_SEC = 7200; // 2 jam real-time
const MASTER_MAX_FAIL_ATTEMPTS = 5;
const MASTER_LOCKOUT_MS = 900000; // 15 menit anti brute-force
const MAX_HTML_VFX_BYTES = 24576; // 24 KB max HTML VFX plugin

const TICKETS_VAULT_KEY = 'artifacts:unique_tickets';
const TICKET_EXPIRY_MS = 86400000; // 24 jam otomatis kembali ke Admin
const VALID_TICKET_TIERS = ['EMAS', 'PERAK', 'KAYU'];

const BUG_REPORTS_KEY = 'logs:bug_reports';
const PUNISHMENT_AUDIT_KEY = 'punishment:audit';
const CHEAT_INCIDENTS_KEY = 'cheat:incidents';
const DEFAULT_GLB_ALLOWED_HOSTS = ['raw.githubusercontent.com', 'cdn.jsdelivr.net'];
const MAX_GLB_FILE_SIZE_MB = 5;

const CACHEABLE_PRESENCE_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Master-Token, X-Alta-Master-Token, X-Alta-Master-Key, X-Alta-Session, X-Admin-Key, X-Alta-Tx-Id, X-Vault-Key, X-Alta-Account-Id, X-GitHub-Token, X-Drive-Ledger-Id',
    'Access-Control-Expose-Headers': 'X-Alta-Catalog-Version, X-Alta-Ecosystem-Version, X-Alta-Cache, X-Alta-Zero-KV',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': `public, max-age=${PRESENCE_CACHE_MAX_AGE_SEC}`,
    'X-Alta-Zero-KV': 'true'
};

const CACHEABLE_CATALOG_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Master-Token, X-Alta-Master-Token, X-Alta-Master-Key, X-Alta-Session, X-Admin-Key, X-Alta-Tx-Id, X-Vault-Key, X-Alta-Account-Id, X-GitHub-Token, X-Drive-Ledger-Id',
    'Access-Control-Expose-Headers': 'X-Alta-Catalog-Version, X-Alta-Ecosystem-Version, X-Alta-Cache, X-Alta-Zero-KV',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': `public, max-age=${CATALOG_EDGE_CACHE_MAX_AGE_SEC}`,
    'X-Alta-Zero-KV': 'true'
};

const CACHEABLE_ECOSYSTEM_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Master-Token, X-Alta-Master-Token, X-Alta-Master-Key, X-Alta-Session, X-Admin-Key, X-Alta-Tx-Id, X-Vault-Key, X-Alta-Account-Id, X-GitHub-Token, X-Drive-Ledger-Id',
    'Access-Control-Expose-Headers': 'X-Alta-Catalog-Version, X-Alta-Ecosystem-Version, X-Alta-Cache, X-Alta-Zero-KV',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': `public, max-age=${ECOSYSTEM_EDGE_CACHE_MAX_AGE_SEC}`,
    'X-Alta-Zero-KV': 'true'
};

function buildJsonResponse(payload, status = 200, extraHeaders = null, request = null) {
    return new Response(JSON.stringify(payload), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            ...getCorsHeaders(request),
            ...(extraHeaders || {})
        }
    });
}

function jsonResponse(payload, status = 200, extraHeaders = null, request = null) {
    return buildJsonResponse(payload, status, extraHeaders, request);
}

async function fetchGithubRawJson(fileName) {
    const clean = String(fileName || '').replace(/^\/+/, '');
    if (!clean) return null;
    try {
        const resp = await fetch(`${GITHUB_RAW_BASE}/${clean}?t=${Math.floor(Date.now() / 60000)}`, {
            method: 'GET',
            headers: { 'Accept': 'application/json', 'User-Agent': 'ALTA-Hybrid-Worker/2.0' }
        });
        if (!resp.ok) return null;
        const txt = await resp.text();
        if (!txt || txt.trim().startsWith('<')) return null;
        return JSON.parse(txt);
    } catch (_) {
        return null;
    }
}

async function pushGithubFileIfAuthorized(fileName, contentObj, env, request) {
    const token = String((request && request.headers.get('X-GitHub-Token')) || (env && env.GITHUB_TOKEN) || '').trim();
    if (!token || !fileName) return { ok: false, skipped: true };
    const apiUrl = `${GITHUB_API_CONTENTS_BASE}/${String(fileName).replace(/^\/+/, '')}`;
    const headers = {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'ALTA-Hybrid-Worker/2.0'
    };
    try {
        let sha = undefined;
        const headResp = await fetch(apiUrl, { method: 'GET', headers });
        if (headResp.ok) {
            const meta = await headResp.json().catch(() => null);
            if (meta && meta.sha) sha = meta.sha;
        }
        const jsonStr = typeof contentObj === 'string' ? contentObj : JSON.stringify(contentObj, null, 2);
        const bytes = new TextEncoder().encode(jsonStr);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        const b64 = btoa(bin);
        const putResp = await fetch(apiUrl, {
            method: 'PUT',
            headers,
            body: JSON.stringify({
                message: `[ALTA Hybrid Sync] Update ${fileName} (${formatWitaDateTime(Date.now())})`,
                content: b64,
                ...(sha ? { sha } : {}),
                branch: 'main'
            })
        });
        return { ok: putResp.ok, status: putResp.status, fileName };
    } catch (err) {
        return { ok: false, error: err && err.message ? err.message : String(err) };
    }
}

function getHybridCacheReq(key) {
    return new Request(`${HYBRID_CACHE_PREFIX}${encodeURIComponent(String(key || ''))}`, { method: 'GET' });
}

function createHybridEdgeStore(request, env, ctx) {
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    const now = Date.now();

    return {
        isZeroKv: true,
        async getItem(key, type = 'text') {
            const k = String(key || '').trim();
            if (!k) return null;
            if (k === GOOGLE_DRIVE_CONFIG_KEY) {
                const existingMem = HYBRID_MEM_STORE.get(k);
                if (existingMem && existingMem.value) {
                    return type === 'text' ? existingMem.value : JSON.parse(existingMem.value);
                }
                const defDrive = JSON.stringify({
                    clientId: PERMANENT_GDRIVE_CLIENT_ID,
                    permanent: true,
                    updatedAt: now
                });
                return type === 'text' ? defDrive : JSON.parse(defDrive);
            }

            const memEntry = HYBRID_MEM_STORE.get(k);
            if (memEntry) {
                if (memEntry.expiresAt > 0 && Date.now() > memEntry.expiresAt) {
                    HYBRID_MEM_STORE.delete(k);
                } else {
                    if (type === 'text') return memEntry.value;
                    try { return JSON.parse(memEntry.value); } catch (_) { return memEntry.value; }
                }
            }

            if (cache) {
                const cached = await cache.match(getHybridCacheReq(k)).catch(() => null);
                if (cached) {
                    const txt = await cached.text().catch(() => null);
                    if (txt !== null) {
                        HYBRID_MEM_STORE.set(k, { value: txt, expiresAt: 0 });
                        if (type === 'text') return txt;
                        try { return JSON.parse(txt); } catch (_) { return txt; }
                    }
                }
            }

            const ghFile = GITHUB_FILE_KEY_MAP[k];
            if (ghFile) {
                const ghData = await fetchGithubRawJson(ghFile);
                if (ghData !== null) {
                    let enriched = ghData;
                    if (k === ECOSYSTEM_CONFIG_KEY && enriched && typeof enriched === 'object') {
                        const [quizRepo, towerRepo, eventsRepo] = await Promise.all([
                            fetchGithubRawJson('quiz.json'),
                            fetchGithubRawJson('tower_config.json'),
                            fetchGithubRawJson('events.json')
                        ]);
                        if (quizRepo && Array.isArray(quizRepo.levels) && (!enriched.quiz || !Array.isArray(enriched.quiz.levels) || enriched.quiz.levels.length === 0)) {
                            enriched.quiz = { ...(enriched.quiz || {}), ...quizRepo };
                        }
                        if (towerRepo && typeof towerRepo === 'object' && (!enriched.tower || !Array.isArray(enriched.tower.floors) || enriched.tower.floors.length === 0)) {
                            enriched.tower = { ...(enriched.tower || {}), ...towerRepo };
                        }
                        if (eventsRepo && Array.isArray(eventsRepo.events) && (!Array.isArray(enriched.events) || enriched.events.length === 0)) {
                            enriched.events = eventsRepo.events;
                        }
                        // Hitung ulang integrityHash secara atomik setelah penggabungan quiz/tower/events agar tidak memicu false integrityHash mismatch
                        enriched.integrityHash = await computeEcosystemIntegrityHash(enriched);
                        enriched.lastKnownGood = stripEcosystemMeta(enriched);
                    }
                    const serialized = JSON.stringify(enriched);
                    HYBRID_MEM_STORE.set(k, { value: serialized, expiresAt: 0 });
                    if (cache) {
                        const putP = cache.put(getHybridCacheReq(k), new Response(serialized, {
                            status: 200,
                            headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': `public, max-age=${HYBRID_CACHE_TTL_SEC}` }
                        })).catch(() => {});
                        if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(putP);
                    }
                    return type === 'text' ? serialized : enriched;
                }
            }

            return null;
        },

        async setItem(key, value, opts = {}) {
            const k = String(key || '').trim();
            if (!k) return false;
            const serialized = typeof value === 'string' ? value : JSON.stringify(value === undefined ? null : value);
            const ttlSec = (opts && Number.isFinite(Number(opts.expirationTtl)) && Number(opts.expirationTtl) >= 1)
                ? Math.floor(Number(opts.expirationTtl))
                : HYBRID_CACHE_TTL_SEC;
            const expiresAt = (opts && opts.expirationTtl) ? (Date.now() + ttlSec * 1000) : 0;
            HYBRID_MEM_STORE.set(k, { value: serialized, expiresAt });

            if (cache) {
                const putP = cache.put(getHybridCacheReq(k), new Response(serialized, {
                    status: 200,
                    headers: {
                        'Content-Type': 'application/json; charset=utf-8',
                        'Cache-Control': `public, max-age=${ttlSec}`
                    }
                })).catch(() => {});
                const mustAwaitEdgePut = k.startsWith('player:') || k === ECONOMY_VAULT_KEY || k === PLAYERS_INDEX_KEY || k === CHAIN_LEDGER_KEY;
                if (ctx && typeof ctx.waitUntil === 'function' && !mustAwaitEdgePut) ctx.waitUntil(putP);
                else await putP;
            }

            if (k.startsWith('player:') && !(opts && opts.skipIndexUpdate)) {
                const acc = normalizeAccountId(k.slice('player:'.length));
                if (isValidAccountId(acc)) {
                    await registerKeyInIndex(this, PLAYERS_INDEX_KEY, k).catch(() => {});
                }
            } else if (k.startsWith(ARENA_ROOM_PREFIX) && !(opts && opts.skipIndexUpdate)) {
                await registerKeyInIndex(this, ARENA_INDEX_KEY, k).catch(() => {});
            }

            const ghFile = GITHUB_FILE_KEY_MAP[k];
            if (ghFile && !(opts && opts.skipGithubPush)) {
                let parsedObj = serialized;
                try { parsedObj = JSON.parse(serialized); } catch (_) {}
                const pushP = pushGithubFileIfAuthorized(ghFile, parsedObj, env, request).catch(() => {});
                if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(pushP);
            }
            return true;
        },

        async removeItem(key) {
            const k = String(key || '').trim();
            if (!k) return false;
            HYBRID_MEM_STORE.delete(k);
            if (cache) {
                await cache.delete(getHybridCacheReq(k)).catch(() => false);
            }
            if (k.startsWith('player:')) {
                await unregisterKeyFromIndex(this, PLAYERS_INDEX_KEY, k).catch(() => {});
            } else if (k.startsWith(ARENA_ROOM_PREFIX)) {
                await unregisterKeyFromIndex(this, ARENA_INDEX_KEY, k).catch(() => {});
            }
            return true;
        },

        async listKeys(prefix = '') {
            const p = String(prefix || '');
            const set = new Set();
            const nowTs = Date.now();
            for (const [k, entry] of HYBRID_MEM_STORE.entries()) {
                if (entry && entry.expiresAt > 0 && nowTs > entry.expiresAt) {
                    HYBRID_MEM_STORE.delete(k);
                    continue;
                }
                if (!p || k.startsWith(p)) set.add(k);
            }
            if (p === 'player:' || p === '') {
                const pIdx = await this.getItem(PLAYERS_INDEX_KEY, 'json').catch(() => null);
                const list = (pIdx && Array.isArray(pIdx.keys)) ? pIdx.keys : [];
                list.forEach(k => { if (typeof k === 'string' && (!p || k.startsWith(p))) set.add(k); });
            }
            if (p === ARENA_ROOM_PREFIX || p === '') {
                const aIdx = await this.getItem(ARENA_INDEX_KEY, 'json').catch(() => null);
                const list = (aIdx && Array.isArray(aIdx.keys)) ? aIdx.keys : [];
                list.forEach(k => { if (typeof k === 'string' && (!p || k.startsWith(p))) set.add(k); });
            }
            return Array.from(set).sort();
        }
    };
}

async function registerKeyInIndex(store, indexKey, entryKey) {
    if (!store || !indexKey || !entryKey) return;
    const raw = await store.getItem(indexKey, 'text').catch(() => null);
    let doc = null;
    try { doc = raw ? JSON.parse(raw) : null; } catch (_) {}
    const list = (doc && Array.isArray(doc.keys)) ? doc.keys.slice() : [];
    if (list.includes(entryKey)) return;
    list.push(entryKey);
    await store.setItem(indexKey, JSON.stringify({ keys: list.slice(-2000), updatedAt: Date.now() }), { skipIndexUpdate: true });
}

async function unregisterKeyFromIndex(store, indexKey, entryKey) {
    if (!store || !indexKey || !entryKey) return;
    const raw = await store.getItem(indexKey, 'text').catch(() => null);
    let doc = null;
    try { doc = raw ? JSON.parse(raw) : null; } catch (_) {}
    const list = (doc && Array.isArray(doc.keys)) ? doc.keys : [];
    if (!list.includes(entryKey)) return;
    const filtered = list.filter(x => x !== entryKey);
    await store.setItem(indexKey, JSON.stringify({ keys: filtered, updatedAt: Date.now() }), { skipIndexUpdate: true });
}

async function purgeHybridEdgeKeys(request, keys = []) {
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    if (!cache) return;
    const reqUrl = new URL(request.url);
    const ops = [];
    for (const key of keys) {
        if (!key) continue;
        // JANGAN hapus getHybridCacheReq(key) di sini karena caches.default adalah penyimpanan persisten 0-KV
        // (penghapusan nyata dilakukan lewat kv.removeItem(key), sedangkan setItem sudah menimpa isi terbaru).
        ops.push(cache.delete(new Request(`${reqUrl.origin}/get?key=${encodeURIComponent(key)}`, { method: 'GET' })).catch(() => false));
    }
    await Promise.all(ops);
}

function getKvBinding(env, request, ctx) {
    return createHybridEdgeStore(request, env, ctx);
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
    'master:',
    'punishment:',
    'cheat:',
    'backup:',
    'chain:'
];

function isAdminOnlyKey(key) {
    return ADMIN_WRITE_PREFIXES.some((prefix) => String(key || '').startsWith(prefix));
}

function normalizeAccountId(raw) {
    return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
}

const LEGACY_TEMPLATE_ACCOUNT_ID = 'ALTA-TN7XK9';
const ALLOWED_STARTER_JOBS = ['Warrior', 'Mage', 'Archer', 'Assassin', 'Tank', 'Cleric'];
const ACCOUNT_ID_CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function isValidAccountId(id) {
    return /^ALTA-[A-Z0-9]{4,16}$/.test(id);
}

function isLegacyTemplateAccountId(id) {
    return normalizeAccountId(id) === LEGACY_TEMPLATE_ACCOUNT_ID;
}

function isValidPlayerSecret(secret) {
    if (typeof secret !== 'string') return false;
    const s = secret.trim();
    return s.length >= 43 && s.length <= 256 && /^[A-Za-z0-9\-_]+$/.test(s);
}

function generateCryptoRandomBase64Url(byteLen = 32) {
    const arr = new Uint8Array(Math.max(32, byteLen));
    crypto.getRandomValues(arr);
    let bin = '';
    for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function generateCryptoHex(byteLen = 16) {
    const arr = new Uint8Array(Math.max(16, byteLen));
    crypto.getRandomValues(arr);
    let hex = '';
    for (let i = 0; i < arr.length; i++) hex += arr[i].toString(16).padStart(2, '0');
    return hex;
}

function generateUniqueAccountIdCandidate() {
    const arr = new Uint8Array(6);
    crypto.getRandomValues(arr);
    let suffix = '';
    for (let i = 0; i < 6; i++) suffix += ACCOUNT_ID_CHARSET[arr[i] % ACCOUNT_ID_CHARSET.length];
    return `ALTA-${suffix}`;
}

async function hashPlayerSecret(secret, saltHex) {
    return await sha256Hex(`ALTA_PLAYER_SECRET_V1|${String(saltHex || '')}|${String(secret || '').trim()}`);
}

function sanitizePlayerDocForClient(doc) {
    if (!doc || typeof doc !== 'object') return doc;
    const copy = JSON.parse(JSON.stringify(doc));
    delete copy.secretHash;
    delete copy.secretSalt;
    if (copy.saveData && typeof copy.saveData === 'object') {
        delete copy.saveData.playerSecret;
        delete copy.saveData.secretHash;
        delete copy.saveData.secretSalt;
    }
    return copy;
}

function extractPlayerSecretFromRequest(request, body = null, url = null) {
    try {
        if (request && request.headers) {
            const direct = String(request.headers.get('X-Alta-Player-Secret') || '').trim();
            if (direct) return direct;
            const authHdr = String(request.headers.get('Authorization') || '').trim();
            if (/^Bearer\s+/i.test(authHdr)) {
                const token = authHdr.replace(/^Bearer\s+/i, '').trim();
                // Hindari salah baca token sesi master Admin (ALTA_MS_*)
                if (token && !token.startsWith('ALTA_MS_')) return token;
            }
        }
    } catch (_) {}
    if (body && typeof body === 'object' && typeof body.playerSecret === 'string' && body.playerSecret.trim()) {
        return body.playerSecret.trim();
    }
    if (url && url.searchParams) {
        const qp = String(url.searchParams.get('playerSecret') || '').trim();
        if (qp) return qp;
    }
    return '';
}

async function verifyPlayerAuth(kv, env, request, targetAccountId, body = null, url = null, opts = {}) {
    const accId = normalizeAccountId(targetAccountId);
    if (!isValidAccountId(accId) || isLegacyTemplateAccountId(accId)) {
        return { ok: false, status: 403, error: 'ID Akun tidak valid atau merupakan akun template yang telah dihapus.' };
    }
    // Izinkan Admin/Master terverifikasi bila route memperbolehkan
    if (!opts.disallowAdmin) {
        const staticAuth = checkStaticAdminSecret(request, env);
        const masterSession = await verifyMasterSessionToken(request, kv, env);
        if ((staticAuth.configured && staticAuth.matched) || (masterSession && !masterSession.expired)) {
            const adminDoc = await kvGetJson(kv, `player:${accId}`).catch(() => null);
            return { ok: true, accountId: accId, playerDoc: adminDoc, isAdmin: true };
        }
    }
    const secret = extractPlayerSecretFromRequest(request, body, url);
    if (!secret) {
        return { ok: false, status: 401, code: 'AUTH_REQUIRED', error: 'Token rahasia akun (playerSecret) diperlukan.' };
    }
    if (!isValidPlayerSecret(secret)) {
        return { ok: false, status: 401, code: 'INVALID_SECRET_FORMAT', error: 'Format token rahasia akun tidak valid.' };
    }
    const playerDoc = await kvGetJson(kv, `player:${accId}`).catch(() => null);
    if (!playerDoc || typeof playerDoc !== 'object') {
        return { ok: false, status: 401, code: 'ACCOUNT_NOT_FOUND', error: 'Akun belum terdaftar. Silakan buat akun baru terlebih dahulu.' };
    }
    if (!playerDoc.secretHash || !playerDoc.secretSalt) {
        return { ok: false, status: 401, code: 'LEGACY_ACCOUNT_BLOCKED', error: 'Akun lama tanpa token terverifikasi tidak dapat diakses. Silakan buat akun baru.' };
    }
    const computed = await hashPlayerSecret(secret, playerDoc.secretSalt);
    if (!timingSafeEqualStr(computed, String(playerDoc.secretHash))) {
        return { ok: false, status: 403, code: 'SECRET_MISMATCH', error: 'Token rahasia akun tidak cocok dengan ID ini.' };
    }
    return { ok: true, accountId: accId, playerDoc, isAdmin: false };
}

async function purgeLegacyTemplateAccount(kv, ctx, env, now = Date.now()) {
    const id = LEGACY_TEMPLATE_ACCOUNT_ID;
    let removedCount = 0;
    let returnedGold = 0;

    // 1. Cek & hapus player:ALTA-TN7XK9 (kembalikan gold bila ada agar total kas 10M tetap utuh, tanpa mencetak)
    const oldPlayer = await kvGetJson(kv, `player:${id}`).catch(() => null);
    if (oldPlayer && typeof oldPlayer === 'object') {
        returnedGold = getAuthoritativePlayerGold(oldPlayer);
        if (oldPlayer.activeKey) {
            await kv.removeItem(`pkey:${oldPlayer.activeKey}`).catch(() => {});
        }
        await kv.removeItem(`player:${id}`).catch(() => {});
        removedCount++;
    } else {
        await kv.removeItem(`player:${id}`).catch(() => {});
    }
    await kv.removeItem(`presence:${id}`).catch(() => {});
    await kv.removeItem(`chat:admin:${id}`).catch(() => {});

    // 2. Bersihkan index:players
    const idxRaw = await kvGetJson(kv, PLAYERS_INDEX_KEY).catch(() => null);
    if (idxRaw && Array.isArray(idxRaw.keys)) {
        const cleanedKeys = idxRaw.keys.filter(k => String(k || '').trim().toUpperCase() !== `PLAYER:${id}`);
        if (cleanedKeys.length !== idxRaw.keys.length) {
            await kv.setItem(PLAYERS_INDEX_KEY, JSON.stringify({ keys: cleanedKeys, updatedAt: now }), { skipIndexUpdate: true });
            removedCount++;
        }
    }

    // 3. Bersihkan online-users cache
    await writeOnlineUserPing(ctx, { accountId: id, online: false }, now).catch(() => {});

    // 4. Bersihkan catatan/flag anti-cheat, hukuman & bug log terkait ALTA-TN7XK9
    for (const logKey of [CHEAT_INCIDENTS_KEY, PUNISHMENT_AUDIT_KEY, BUG_REPORTS_KEY]) {
        const doc = await kvGetJson(kv, logKey).catch(() => null);
        if (!doc || typeof doc !== 'object') continue;
        let changed = false;
        if (Array.isArray(doc.incidents)) {
            const f = doc.incidents.filter(x => normalizeAccountId(x && (x.accountId || x.targetId)) !== id);
            if (f.length !== doc.incidents.length) { doc.incidents = f; changed = true; }
        }
        if (Array.isArray(doc.entries)) {
            const f = doc.entries.filter(x => normalizeAccountId(x && (x.accountId || x.targetId)) !== id);
            if (f.length !== doc.entries.length) { doc.entries = f; changed = true; }
        }
        if (Array.isArray(doc.logs)) {
            const f = doc.logs.filter(x => normalizeAccountId(x && x.accountId) !== id && !String((x && x.message) || '').toUpperCase().includes(id));
            if (f.length !== doc.logs.length) { doc.logs = f; changed = true; }
        }
        if (Array.isArray(doc.reports)) {
            const f = doc.reports.filter(x => normalizeAccountId(x && x.accountId) !== id && !String((x && x.message) || '').toUpperCase().includes(id));
            if (f.length !== doc.reports.length) { doc.reports = f; changed = true; }
        }
        if (changed) {
            await kv.setItem(logKey, JSON.stringify(doc)).catch(() => {});
            removedCount++;
        }
    }

    // 5. Bersihkan blok ALTA-TN7XK9 dari chain:ledger (tetap pertahankan blok Genesis!)
    const chainDoc = await kvGetJson(kv, CHAIN_LEDGER_KEY).catch(() => null);
    if (chainDoc && typeof chainDoc === 'object' && Array.isArray(chainDoc.blocks)) {
        const filteredBlocks = chainDoc.blocks.filter((b, idx) => {
            if (idx === 0 || (b && b.actionType === 'GENESIS_LEDGER')) return true;
            const summary = String((b && b.publicSummary) || '').toUpperCase();
            const actor = String((b && b.actor) || '').toUpperCase();
            return !summary.includes(id) && actor !== id;
        });
        if (filteredBlocks.length !== chainDoc.blocks.length) {
            chainDoc.blocks = filteredBlocks;
            chainDoc.updatedAt = now;
            chainDoc.updatedAtWita = formatWitaDateTime(now);
            await kv.setItem(CHAIN_LEDGER_KEY, JSON.stringify(chainDoc), { skipGithubPush: true });
            removedCount++;
        }
    }

    // 6. Re-seal economy:gold_vault agar Hash Match tetap MATCH dengan total 10.000.000 G (drift 0 G)
    const { vault } = await loadGoldVaultWithMintTick(kv, now);
    if (returnedGold > 0) {
        vault.adminVaultGold += returnedGold;
    }
    const prevHash = String(vault.recordedHash || '').trim();
    await sealVaultHash(kv, vault);
    if (returnedGold > 0 || prevHash !== vault.recordedHash) {
        vault.ledgerVersion = Math.max(1, parseInt(vault.ledgerVersion, 10) || 1) + (returnedGold > 0 ? 1 : 0);
        vault.updatedAt = now;
        await kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault), { skipGithubPush: true });
    }
    return { purged: true, removedCount, returnedGold, recordedHash: vault.recordedHash };
}

function isValidDriveFileId(id) {
    return typeof id === 'string' && /^[a-zA-Z0-9_-]{10,120}$/.test(id.trim());
}

async function kvGetJson(store, key) {
    if (!store) return null;
    const raw = await store.getItem(key, 'text');
    if (raw === null) return null;
    if (typeof raw !== 'string') return raw;
    try {
        return JSON.parse(raw);
    } catch (_) {
        return raw;
    }
}

async function kvListAllKeys(store, prefix) {
    if (!store) return [];
    return await store.listKeys(prefix);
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

const WITA_TIMEZONE = 'Asia/Makassar';
const FEED_TTL_MS = 86400000; // 24 jam WITA

function clampNumber(val, min, max, fallback = 0) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
}

function sanitizePlainText(raw, maxLen = 200, fallback = '') {
    const s = String(raw === undefined || raw === null ? '' : raw)
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
        .replace(/[<>]/g, (c) => (c === '<' ? '‹' : '›'))
        .trim()
        .slice(0, maxLen);
    return s || fallback;
}

function isValidHexColor(raw) {
    return /^#[0-9A-Fa-f]{6}$/.test(String(raw || '').trim());
}

function sanitizeHexColor(raw, fallback = '#facc15') {
    const c = String(raw || '').trim();
    return isValidHexColor(c) ? c.toLowerCase() : fallback;
}

function sanitizeGlbAllowedHosts(rawHosts) {
    const list = Array.isArray(rawHosts)
        ? rawHosts
        : (typeof rawHosts === 'string' ? rawHosts.split(/[\s,;]+/) : []);
    const cleaned = [];
    const seen = new Set();
    list.forEach(item => {
        const h = String(item || '').trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0].replace(/[^a-z0-9.-]/g, '');
        if (!h || h.length < 4 || !h.includes('.') || seen.has(h)) return;
        seen.add(h);
        cleaned.push(h);
    });
    return cleaned.length > 0 ? cleaned.slice(0, 20) : DEFAULT_GLB_ALLOWED_HOSTS.slice();
}

function validateGlbModelUrl(rawUrl, allowedHosts = DEFAULT_GLB_ALLOWED_HOSTS, declaredSizeMb = 0, maxSizeMb = MAX_GLB_FILE_SIZE_MB) {
    const str = String(rawUrl || '').trim();
    if (!str) return { ok: true, url: '', sizeMb: 0 };
    let parsed;
    try {
        parsed = new URL(str);
    } catch (_) {
        return { ok: false, error: 'URL model .glb tidak valid.', url: '' };
    }
    if (parsed.protocol !== 'https:') {
        return { ok: false, error: 'URL model .glb wajib menggunakan HTTPS.', url: '' };
    }
    if (parsed.username || parsed.password) {
        return { ok: false, error: 'URL model .glb tidak boleh berisi kredensial.', url: '' };
    }
    const host = String(parsed.hostname || '').toLowerCase();
    const allow = Array.isArray(allowedHosts) && allowedHosts.length ? allowedHosts : DEFAULT_GLB_ALLOWED_HOSTS;
    const hostOk = allow.some(a => {
        const cleanA = String(a || '').toLowerCase().trim();
        return cleanA && (host === cleanA || host.endsWith('.' + cleanA));
    });
    if (!hostOk) {
        return { ok: false, error: `Host "${host}" tidak masuk allowlist Admin (${allow.join(', ')}).`, url: '' };
    }
    if (!parsed.pathname.toLowerCase().endsWith('.glb')) {
        return { ok: false, error: 'File 3D custom wajib berekstensi .glb.', url: '' };
    }
    const sizeLimit = clampNumber(maxSizeMb, 1, MAX_GLB_FILE_SIZE_MB, MAX_GLB_FILE_SIZE_MB);
    const sizeMb = Math.max(0, Number(declaredSizeMb) || 0);
    if (sizeMb > sizeLimit) {
        return { ok: false, error: `Ukuran file .glb melebihi batas maksimal ${sizeLimit} MB.`, url: '' };
    }
    return { ok: true, url: parsed.toString().slice(0, 400), host, sizeMb: Number(sizeMb.toFixed(2)) };
}

function formatWitaDateTime(ts = Date.now()) {
    const t = Number(ts) || Date.now();
    try {
        return new Intl.DateTimeFormat('id-ID', {
            timeZone: WITA_TIMEZONE,
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false
        }).format(new Date(t)) + ' WITA';
    } catch (_) {
        const d = new Date(t + 8 * 3600000);
        const pad = (n) => String(n).padStart(2, '0');
        return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} WITA`;
    }
}

function formatWitaDate(ts = Date.now()) {
    const t = Number(ts) || Date.now();
    try {
        return new Intl.DateTimeFormat('id-ID', {
            timeZone: WITA_TIMEZONE,
            day: '2-digit',
            month: 'short',
            year: 'numeric'
        }).format(new Date(t)) + ' WITA';
    } catch (_) {
        const d = new Date(t + 8 * 3600000);
        const pad = (n) => String(n).padStart(2, '0');
        return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} WITA`;
    }
}

function getWitaHour(ts = Date.now()) {
    const t = Number(ts) || Date.now();
    try {
        const parts = new Intl.DateTimeFormat('en-US', {
            timeZone: WITA_TIMEZONE,
            hour: '2-digit',
            hour12: false
        }).formatToParts(new Date(t));
        const h = parts.find(p => p.type === 'hour');
        const val = h ? parseInt(h.value, 10) : 0;
        return Number.isFinite(val) ? (val % 24) : 0;
    } catch (_) {
        return new Date(t + 8 * 3600000).getUTCHours();
    }
}

function pruneAndNormalizeFeedList(rawList, now = Date.now()) {
    if (!Array.isArray(rawList)) return [];
    const out = [];
    const seen = new Set();
    for (const item of rawList) {
        if (!item || typeof item !== 'object') continue;
        const createdAt = Math.max(0, Math.floor(Number(item.createdAt) || now));
        const expiresAt = Math.max(createdAt + 60000, Math.floor(Number(item.expiresAt) || (createdAt + FEED_TTL_MS)));
        if (expiresAt <= now || (now - createdAt) >= FEED_TTL_MS) continue;
        const id = sanitizePlainText(item.id || `FEED_${createdAt.toString(36)}`, 64);
        if (seen.has(id)) continue;
        seen.add(id);
        const deltas = Array.isArray(item.deltas) ? item.deltas.slice(0, 12).map(d => {
            if (!d || typeof d !== 'object') return null;
            const oldNum = Number(d.oldVal);
            const newNum = Number(d.newVal);
            let trend = String(d.trend || '').toUpperCase();
            if (!['BUFF', 'NERFF', 'INFO'].includes(trend)) {
                if (Number.isFinite(oldNum) && Number.isFinite(newNum) && oldNum !== newNum) {
                    const inv = Boolean(d.inverseBetter);
                    trend = inv ? (newNum < oldNum ? 'BUFF' : 'NERFF') : (newNum > oldNum ? 'BUFF' : 'NERFF');
                } else {
                    trend = 'INFO';
                }
            }
            return {
                label: sanitizePlainText(d.label || 'Perubahan', 60),
                oldVal: d.oldVal !== undefined ? sanitizePlainText(String(d.oldVal), 32) : '',
                newVal: d.newVal !== undefined ? sanitizePlainText(String(d.newVal), 32) : '',
                deltaText: sanitizePlainText(d.deltaText || '', 48),
                trend
            };
        }).filter(Boolean) : [];
        out.push({
            id,
            category: sanitizePlainText(item.category || 'BALANCE', 24).toUpperCase(),
            title: sanitizePlainText(item.title || 'Pembaruan Sistem', 100),
            message: sanitizePlainText(item.message || '', 360),
            deltas,
            createdAt,
            expiresAt,
            witaTime: sanitizePlainText(item.witaTime || formatWitaDateTime(createdAt), 40)
        });
        if (out.length >= 50) break;
    }
    return out;
}

/* ==========================================================================
   STATELESS HMAC MASTER KEY AUTH, ANTI BRUTE-FORCE (15 MENIT) & SESI 12 JAM
   0-KV: Tidak menyimpan token sesi ke KV! Diverifikasi kriptografis.
   ========================================================================== */

function b64UrlEncodeBytes(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function b64UrlDecodeBytes(str) {
    const clean = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
    const pad = clean.length % 4 === 0 ? '' : '='.repeat(4 - (clean.length % 4));
    const bin = atob(clean + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
}

function getStatelessSigningSeed(env) {
    return String(
        (env && (env.ADMIN_SECRET || env.ADMIN_TOKEN || env.MASTER_KEY_SEED))
        || 'ALTA_STATELESS_MASTER_V16_VAULT_V18'
    ).trim();
}

async function hmacSha256Hex(secret, message) {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
        'raw',
        enc.encode(String(secret || '')),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
    );
    const sig = await crypto.subtle.sign('HMAC', key, enc.encode(String(message || '')));
    const bytes = new Uint8Array(sig);
    let hex = '';
    for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
    return hex;
}

async function deriveChainAesKey(secretSeed) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`ALTA_CHAIN_V16|${String(secretSeed || 'ALTA_DEFAULT_V18')}`));
    return await crypto.subtle.importKey('raw', digest, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function encryptChainPayload(plainObj, secretSeed) {
    const key = await deriveChainAesKey(secretSeed);
    const iv = new Uint8Array(12);
    crypto.getRandomValues(iv);
    const pt = new TextEncoder().encode(JSON.stringify(plainObj || {}));
    const ctBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, pt);
    return {
        alg: 'AES-256-GCM',
        ivB64u: b64UrlEncodeBytes(iv),
        ctB64u: b64UrlEncodeBytes(new Uint8Array(ctBuf))
    };
}

async function decryptChainPayload(encryptedObj, secretSeed) {
    if (!encryptedObj || !encryptedObj.ivB64u || !encryptedObj.ctB64u) {
        throw new Error('Payload terenkripsi blok tidak lengkap.');
    }
    const key = await deriveChainAesKey(secretSeed);
    const iv = b64UrlDecodeBytes(encryptedObj.ivB64u);
    const ct = b64UrlDecodeBytes(encryptedObj.ctB64u);
    const ptBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
    return JSON.parse(new TextDecoder().decode(ptBuf));
}

function parseRequestCookies(request) {
    const raw = (request && request.headers && request.headers.get('Cookie')) || '';
    const map = Object.create(null);
    if (!raw) return map;
    raw.split(';').forEach(part => {
        const eqIdx = part.indexOf('=');
        if (eqIdx <= 0) return;
        const k = part.slice(0, eqIdx).trim();
        const v = part.slice(eqIdx + 1).trim();
        if (k) {
            try { map[k] = decodeURIComponent(v); } catch (_) { map[k] = v; }
        }
    });
    return map;
}

function buildMasterSessionCookie(token, maxAgeSec = MASTER_SESSION_TTL_SEC) {
    const sec = Math.max(0, Math.floor(Number(maxAgeSec) || 0));
    return `${MASTER_SESSION_COOKIE_NAME}=${encodeURIComponent(String(token || ''))}; Max-Age=${sec}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned`;
}

function clearMasterSessionCookie() {
    return `${MASTER_SESSION_COOKIE_NAME}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=None; Partitioned`;
}

function validateAdminMutationOrigin(request) {
    if (!request || request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS') {
        return { ok: true };
    }
    const rawOrigin = String(request.headers.get('Origin') || '').trim();
    if (!rawOrigin) {
        // Izinkan tool CLI/server-to-server yang tidak mengirim Origin (bukan browser cross-origin)
        return { ok: true };
    }
    if (ALLOWED_ADMIN_ORIGINS.has(rawOrigin)) {
        return { ok: true };
    }
    return { ok: false, error: `Origin "${rawOrigin}" ditolak untuk permintaan terautentikasi cookie.` };
}

function extractMasterTokenFromRequest(request) {
    const cookies = parseRequestCookies(request);
    if (cookies[MASTER_SESSION_COOKIE_NAME] && String(cookies[MASTER_SESSION_COOKIE_NAME]).trim()) {
        return { token: String(cookies[MASTER_SESSION_COOKIE_NAME]).trim(), viaCookie: true };
    }
    const hdr = request.headers.get('X-Master-Token') || request.headers.get('X-Alta-Master-Token') || request.headers.get('X-Alta-Session') || '';
    if (hdr.trim()) return { token: hdr.trim(), viaCookie: false };
    const auth = request.headers.get('Authorization') || '';
    if (/^Master\s+/i.test(auth)) return { token: auth.replace(/^Master\s+/i, '').trim(), viaCookie: false };
    if (/^Bearer\s+ALTA_MS_/i.test(auth)) return { token: auth.replace(/^Bearer\s+/i, '').trim(), viaCookie: false };
    return { token: '', viaCookie: false };
}

async function verifyMasterSessionToken(request, envOrStore, maybeEnv) {
    const extracted = extractMasterTokenFromRequest(request);
    const token = extracted.token;
    if (!token || !token.startsWith('ALTA_MS_')) return null;
    const rawPart = token.slice('ALTA_MS_'.length);
    const dotIdx = rawPart.indexOf('.');
    if (dotIdx <= 0) return null;
    const payloadB64u = rawPart.slice(0, dotIdx);
    const sigHex = rawPart.slice(dotIdx + 1);
    const envObj = maybeEnv || (envOrStore && typeof envOrStore.getItem !== 'function' ? envOrStore : null);
    const seed = getStatelessSigningSeed(envObj);
    const expectedSig = await hmacSha256Hex(seed, payloadB64u);
    if (!timingSafeEqualStr(sigHex, expectedSig)) return null;
    try {
        const doc = JSON.parse(new TextDecoder().decode(b64UrlDecodeBytes(payloadB64u)));
        if (!doc || !doc.exp || Date.now() > Number(doc.exp)) {
            return { expired: true, viaCookie: extracted.viaCookie, expiresAt: Number(doc && doc.exp) || 0 };
        }
        return {
            tokenHash: await sha256Hex(token),
            createdAt: doc.iat,
            expiresAt: doc.exp,
            version: doc.v || 1,
            layer: doc.layer || 'master_key',
            ttlSeconds: MASTER_SESSION_TTL_SEC,
            viaCookie: extracted.viaCookie
        };
    } catch (_) {
        return null;
    }
}

function derEcdsaToP1363(derBytes) {
    if (!derBytes || derBytes.length === 64) return derBytes;
    if (derBytes[0] !== 0x30) return derBytes;
    let offset = 2;
    if (derBytes[1] & 0x80) {
        offset = 2 + (derBytes[1] & 0x7f);
    }
    if (derBytes[offset] !== 0x02) throw new Error('Format ASN.1 DER r tidak valid.');
    const rLen = derBytes[offset + 1];
    const rBytes = derBytes.slice(offset + 2, offset + 2 + rLen);
    offset = offset + 2 + rLen;
    if (derBytes[offset] !== 0x02) throw new Error('Format ASN.1 DER s tidak valid.');
    const sLen = derBytes[offset + 1];
    const sBytes = derBytes.slice(offset + 2, offset + 2 + sLen);

    const out = new Uint8Array(64);
    const rClean = rBytes.length > 32 ? rBytes.slice(rBytes.length - 32) : rBytes;
    const sClean = sBytes.length > 32 ? sBytes.slice(sBytes.length - 32) : sBytes;
    out.set(rClean, 32 - rClean.length);
    out.set(sClean, 64 - sClean.length);
    return out;
}

function checkStaticAdminSecret(request, env) {
    const secret = (env && (env.ADMIN_SECRET || env.ADMIN_TOKEN)) ? String(env.ADMIN_SECRET || env.ADMIN_TOKEN).trim() : '';
    if (!secret) return { configured: false, matched: false };
    const auth = request.headers.get('Authorization') || '';
    const token = auth.replace(/^Bearer\s+/i, '').trim();
    return { configured: true, matched: timingSafeEqualStr(token, secret) };
}

function checkAdminAuthIfConfigured(request, env, key) {
    const staticAuth = checkStaticAdminSecret(request, env);
    if (!staticAuth.configured || !isAdminOnlyKey(key)) return true;
    return staticAuth.matched;
}

async function checkAdminOrMasterAuth(request, env, kv, requireStrictWhenUnconfigured = true) {
    const originCheck = validateAdminMutationOrigin(request);
    if (!originCheck.ok) {
        return { ok: false, status: 403, error: originCheck.error };
    }
    const staticAuth = checkStaticAdminSecret(request, env);
    if (staticAuth.configured && staticAuth.matched) {
        return { ok: true, mode: 'admin_secret' };
    }
    const masterSession = await verifyMasterSessionToken(request, kv, env);
    if (masterSession && !masterSession.expired) {
        return { ok: true, mode: 'master_session', session: masterSession };
    }
    const clearCookie = Boolean(masterSession && masterSession.expired);
    if (clearCookie) {
        return {
            ok: false,
            status: 401,
            clearCookie: true,
            error: 'Sesi Admin (2 jam) telah kedaluwarsa. Silakan login ulang.'
        };
    }
    if (!staticAuth.configured && !requireStrictWhenUnconfigured) {
        return { ok: true, mode: 'open_fallback', clearCookie };
    }
    if (!staticAuth.configured) {
        const masterCfg = await kvGetJson(kv, MASTER_KEY_CONFIG_KEY).catch(() => null);
        if (!masterCfg || !masterCfg.keyHash) {
            return requireStrictWhenUnconfigured
                ? { ok: false, clearCookie, error: 'Kunci Master atau ADMIN_SECRET belum disiapkan.' }
                : { ok: true, mode: 'bootstrap_grace', clearCookie };
        }
    }
    return {
        ok: false,
        clearCookie,
        error: clearCookie
            ? 'Sesi Admin (2 jam) telah kedaluwarsa. Silakan login ulang.'
            : 'Otorisasi Admin atau Sesi Kunci Master (2 jam) diperlukan.'
    };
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

async function createMasterSession(kv, now = Date.now(), env = null, version = 1, layer = 'master_key') {
    const expiresAt = now + (MASTER_SESSION_TTL_SEC * 1000);
    const payloadObj = { v: version, layer, iat: now, exp: expiresAt, jti: generateRandomTokenHex(8) };
    const payloadB64u = b64UrlEncodeBytes(new TextEncoder().encode(JSON.stringify(payloadObj)));
    const seed = getStatelessSigningSeed(env);
    const sigHex = await hmacSha256Hex(seed, payloadB64u);
    const rawToken = `ALTA_MS_${payloadB64u}.${sigHex}`;
    return { sessionToken: rawToken, expiresAt, ttlSeconds: MASTER_SESSION_TTL_SEC, layer };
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
        if (isLegacyTemplateAccountId(accId)) continue;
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
    if (isLegacyTemplateAccountId(accountId) && !(meta && meta.online === false)) return null;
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
        timezone: WITA_TIMEZONE,
        gameVersion: '15.0.0',
        updateLogs: [],
        liveBalanceFeed: [],
        season: {
            number: 2,
            name: 'Season 2',
            startedAt: now
        },
        seasonEpoch: 1,
        seasonResetConfig: {
            enabled: true,
            tierDropSteps: 1,
            minResetTier: 'F',
            statResetPercent: 0,
            resetStarsToZero: true,
            levelDropSteps: 0,
            minResetLevel: 1,
            resetExpToZero: false,
            titleResetMode: 'keep',
            jobResetMode: 'keep',
            hpMpResetPercent: 100,
            statEqualizePct: 0,
            goldTaxPercent: 0
        },
        seasonAuditLogs: [],
        gameCustomization: {
            allowNameChange: true,
            allowAgeChange: true,
            allowTitleChange: true,
            allowAvatarChange: true,
            allowJobChange: true,
            canonSingleJobLock: true,
            nameFeeGold: 0,
            ageFeeGold: 0,
            titleFeeGold: 0,
            avatarFeeGold: 0,
            jobFeeGold: 0
        },
        skinsCatalog: [],
        themeConfig: {
            presetId: 'alta_classic',
            bgMain: '#090704',
            cardBg: '#0c121e',
            accent1: '#f5c542',
            accent2: '#38bdf8',
            textMain: '#f3ecd8',
            glowColor: '#f5c542',
            borderRadius: 12,
            glowIntensity: 1,
            fontFamily: 'Rajdhani',
            headerTitle: 'SISTEM - ALTA',
            headerSubtitle: 'Jendela Jiwa & Statistik Karakter'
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
            activeTowerId: 'main',
            towers: [
                {
                    id: 'main',
                    name: 'Menara Ujian ALTA',
                    subtitle: 'Taklukkan 100 Lantai dengan strategi elemen.',
                    maxFloors: 100,
                    theme: 'obsidian-gold',
                    accentColor: '#38bdf8',
                    autoAttackMinHpPct: 35,
                    open: true
                }
            ],
            floors: [],
            towerAuditLogs: []
        },
        pvpConfig: {
            enabled: true,
            modeTitle: 'Arena Duel ALTA',
            openHourWita: 0,
            closeHourWita: 24,
            allowPotions: true,
            allowBuffs: true,
            allowSkins: true,
            equalizeStats: false,
            minDurationSec: 900,
            maxWagerGold: 50000,
            taxPercent: 5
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
        vitalConfig: {
            hpRegenAmount: 1,
            hpRegenIntervalSec: 35,
            mpBaseRatePerSec: 0.40,
            mpExhaustRatePerSec: 0.04,
            criticalRegenMultiplier: 1.0,
            exhaustedRegenMultiplier: 1.0
        },
        spConfig: {
            spTier1Gain: 1,
            spTier2Gain: 2,
            spTier3Gain: 3,
            spTier4Gain: 5,
            uniqueJobBonusSp: 1,
            milestoneEveryLevels: 0,
            milestoneBonusSp: 0
        },
        glbAllowedHosts: DEFAULT_GLB_ALLOWED_HOSTS.slice(),
        glbMaxSizeMb: MAX_GLB_FILE_SIZE_MB,
        ecosystemVersion: 1,
        updatedAt: now,
        updatedAtWita: formatWitaDateTime(now)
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
    if (doc.liveBalanceFeed !== undefined && !Array.isArray(doc.liveBalanceFeed)) {
        return { ok: false, error: 'liveBalanceFeed harus berupa array.' };
    }
    return { ok: true };
}

function sanitizeEcosystemUpdateLogs(rawLogs, now = Date.now()) {
    if (!Array.isArray(rawLogs)) return [];
    const allowedTags = ['MAJOR', 'BALANCE', 'FIX', 'EVENT', 'SEASON', 'INFO'];
    return rawLogs.slice(0, 40).map((entry, idx) => {
        if (!entry || typeof entry !== 'object') return null;
        const ver = sanitizePlainText(String(entry.version || '15.0.0').replace(/^v/i, ''), 32, '15.0.0');
        const rawTag = String(entry.tag || 'MAJOR').trim().toUpperCase();
        const tag = allowedTags.includes(rawTag) ? rawTag : 'INFO';
        const releasedAt = Math.max(0, Math.floor(Number(entry.releasedAt) || now));
        const bullets = Array.isArray(entry.bullets)
            ? entry.bullets.slice(0, 20).map(b => sanitizePlainText(b, 240)).filter(Boolean)
            : [];
        const note = sanitizePlainText(entry.note || bullets[0] || '', 300);
        const title = sanitizePlainText(entry.title || note || `Pembaruan v${ver}`, 120);
        return {
            id: sanitizePlainText(entry.id || `LOG_${releasedAt.toString(36)}_${idx}`, 64),
            version: ver,
            tag,
            title,
            bullets,
            note,
            witaDate: sanitizePlainText(entry.witaDate || formatWitaDate(releasedAt), 40),
            releasedAt
        };
    }).filter(Boolean);
}

function sanitizeEcosystemLiveEvents(rawEvents, now = Date.now()) {
    if (!Array.isArray(rawEvents)) return [];
    const validTargets = ['all_stats', 'atk', 'def', 'agi', 'int', 'vit', 'luk', 'exp_rate', 'drop_rate', 'skill_mp_cost', 'crit_rate'];
    return rawEvents.slice(0, 30).map((ev, idx) => {
        if (!ev || typeof ev !== 'object') return null;
        const id = sanitizePlainText(ev.id || `EVT_${now.toString(36)}_${idx}`, 64).toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
        const modRaw = (ev.modifier && typeof ev.modifier === 'object') ? ev.modifier : null;
        let modifier = null;
        if (modRaw && validTargets.includes(String(modRaw.targetType || '').trim())) {
            const targetType = String(modRaw.targetType).trim();
            const deltaPct = clampNumber(modRaw.deltaPct, -75, 200, 0);
            const oldVal = sanitizePlainText(modRaw.oldVal !== undefined ? String(modRaw.oldVal) : '100%', 32);
            const newVal = sanitizePlainText(modRaw.newVal !== undefined ? String(modRaw.newVal) : `${100 + deltaPct}%`, 32);
            const isInverse = targetType === 'skill_mp_cost';
            const trend = deltaPct === 0 ? 'INFO' : (isInverse ? (deltaPct < 0 ? 'BUFF' : 'NERFF') : (deltaPct > 0 ? 'BUFF' : 'NERFF'));
            modifier = {
                targetType,
                targetName: sanitizePlainText(modRaw.targetName || targetType.toUpperCase(), 64),
                deltaPct,
                oldVal,
                newVal,
                trend
            };
        }
        return {
            id,
            title: sanitizePlainText(ev.title || 'Event Live ALTA', 100),
            message: sanitizePlainText(ev.message || ev.description || '', 500),
            description: sanitizePlainText(ev.description || ev.message || '', 500),
            rewardText: sanitizePlainText(ev.rewardText || '', 160),
            rewardGold: Math.max(0, Math.min(100000, Math.floor(Number(ev.rewardGold) || 0))),
            rewardItemId: sanitizePlainText(ev.rewardItemId || '', 64),
            rewardBuffId: sanitizePlainText(ev.rewardBuffId || '', 64),
            startAt: Math.max(0, Math.floor(Number(ev.startAt) || 0)),
            endAt: Math.max(0, Math.floor(Number(ev.endAt) || 0)),
            active: ev.active !== false,
            modifier,
            updatedAt: Math.max(0, Math.floor(Number(ev.updatedAt) || now)),
            witaUpdated: sanitizePlainText(ev.witaUpdated || formatWitaDateTime(now), 40)
        };
    }).filter(Boolean);
}

const CANON_EXCLUSIVE_JOBS = ['Hero', 'Raja Iblis', 'Saint'];
const BUILTIN_STANDARD_JOBS = ['Adventurer', 'Warrior', 'Knight', 'Mage', 'Archer', 'Assassin', 'Healer', 'Blacksmith'];
const STAT_FIELD_KEYS = ['atk', 'def', 'agi', 'int', 'vit', 'luk'];

function sanitizeGameCustomization(raw) {
    const src = (raw && typeof raw === 'object') ? raw : {};
    return {
        allowNameChange: src.allowNameChange !== false,
        allowAgeChange: src.allowAgeChange !== false,
        allowTitleChange: src.allowTitleChange !== false,
        allowAvatarChange: src.allowAvatarChange !== false,
        allowJobChange: src.allowJobChange !== false,
        canonSingleJobLock: src.canonSingleJobLock !== false,
        nameFeeGold: Math.floor(clampNumber(src.nameFeeGold, 0, 1000000, 0)),
        ageFeeGold: Math.floor(clampNumber(src.ageFeeGold, 0, 1000000, 0)),
        titleFeeGold: Math.floor(clampNumber(src.titleFeeGold, 0, 1000000, 0)),
        avatarFeeGold: Math.floor(clampNumber(src.avatarFeeGold, 0, 1000000, 0)),
        jobFeeGold: Math.floor(clampNumber(src.jobFeeGold, 0, 1000000, 0))
    };
}

function sanitizeSkinsCatalog(rawSkins, now = Date.now(), allowedHosts = DEFAULT_GLB_ALLOWED_HOSTS, maxGlbMb = MAX_GLB_FILE_SIZE_MB) {
    if (!Array.isArray(rawSkins)) return [];
    const allowedTiers = ['Normal', 'Langka', 'Epik', 'Legendaris', 'Mitos'];
    const buffKeys = ['atkPct', 'defPct', 'agiPct', 'intPct', 'vitPct', 'lukPct', 'hpPct', 'mpPct', 'critPct'];
    return rawSkins.slice(0, 60).map((sk, idx) => {
        if (!sk || typeof sk !== 'object') return null;
        const id = sanitizePlainText(sk.id || `SKIN_${now.toString(36)}_${idx}`, 48).toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
        if (!id) return null;
        const rawBuffs = (sk.buffs && typeof sk.buffs === 'object') ? sk.buffs : {};
        const buffs = {};
        buffKeys.forEach(bk => {
            buffs[bk] = Math.round(clampNumber(rawBuffs[bk], -50, 100, 0));
        });
        const releaseAt = Math.max(0, Math.floor(Number(sk.releaseAt) || 0));
        const rawTier = sanitizePlainText(sk.tier || 'Epik', 20);
        const glbCheck = validateGlbModelUrl(sk.modelGlbUrl || sk.glbUrl || '', allowedHosts, sk.glbSizeMb || 0, maxGlbMb);
        return {
            id,
            name: sanitizePlainText(sk.name || `Skin ${id}`, 48),
            icon: sanitizePlainText(sk.icon || '✨', 12) || '✨',
            tier: allowedTiers.includes(rawTier) ? rawTier : 'Epik',
            desc: sanitizePlainText(sk.desc || '', 180),
            priceGold: Math.floor(clampNumber(sk.priceGold, 0, 5000000, 0)),
            active: sk.active !== false,
            releaseAt,
            witaRelease: releaseAt > 0 ? formatWitaDateTime(releaseAt) : 'Langsung',
            accentColor: sanitizeHexColor(sk.accentColor, '#f5c542'),
            modelGlbUrl: glbCheck.ok ? glbCheck.url : '',
            glbSizeMb: glbCheck.ok ? glbCheck.sizeMb : 0,
            buffs
        };
    }).filter(Boolean);
}

function sanitizeThemeConfig(raw) {
    const src = (raw && typeof raw === 'object') ? raw : {};
    const allowedFonts = ['Rajdhani', 'Orbitron', 'JetBrains Mono', 'Plus Jakarta Sans'];
    const rawFont = sanitizePlainText(src.fontFamily || 'Rajdhani', 40);
    return {
        presetId: sanitizePlainText(src.presetId || 'alta_classic', 32),
        bgMain: sanitizeHexColor(src.bgMain, '#090704'),
        cardBg: sanitizeHexColor(src.cardBg, '#0c121e'),
        accent1: sanitizeHexColor(src.accent1, '#f5c542'),
        accent2: sanitizeHexColor(src.accent2, '#38bdf8'),
        textMain: sanitizeHexColor(src.textMain, '#f3ecd8'),
        glowColor: sanitizeHexColor(src.glowColor, '#f5c542'),
        borderRadius: Math.floor(clampNumber(src.borderRadius, 4, 24, 12)),
        glowIntensity: Number(clampNumber(src.glowIntensity, 0, 2, 1).toFixed(2)),
        fontFamily: allowedFonts.includes(rawFont) ? rawFont : 'Rajdhani',
        headerTitle: sanitizePlainText(src.headerTitle || 'SISTEM - ALTA', 48, 'SISTEM - ALTA'),
        headerSubtitle: sanitizePlainText(src.headerSubtitle || 'Jendela Jiwa & Statistik Karakter', 96, 'Jendela Jiwa & Statistik Karakter')
    };
}

function sanitizeWorldJobsList(rawJobs) {
    if (!Array.isArray(rawJobs)) return [];
    return rawJobs.slice(0, 30).map((j, idx) => {
        if (!j || typeof j !== 'object') return null;
        const name = sanitizePlainText(j.name || j.id || `JobKustom${idx + 1}`, 36);
        if (!name || CANON_EXCLUSIVE_JOBS.includes(name)) return null;
        const rawBase = (j.base && typeof j.base === 'object') ? j.base : {};
        const rawGrowth = (j.growth && typeof j.growth === 'object') ? j.growth : {};
        const base = {};
        const growth = {};
        STAT_FIELD_KEYS.forEach(k => {
            base[k] = Math.floor(clampNumber(rawBase[k], 1, 60, 10));
            growth[k] = Math.floor(clampNumber(rawGrowth[k], 0, 12, 2));
        });
        return {
            id: sanitizePlainText(j.id || name, 36),
            name,
            role: sanitizePlainText(j.role || 'Job Dunia ALTA', 80),
            passiveDesc: sanitizePlainText(j.passiveDesc || '', 160),
            base,
            growth
        };
    }).filter(Boolean);
}

function sanitizeWorldTitlesList(rawTitles) {
    if (!Array.isArray(rawTitles)) return [];
    return rawTitles.slice(0, 40).map((t, idx) => {
        if (!t || typeof t !== 'object') return null;
        const id = sanitizePlainText(t.id || `custom_t_${idx + 1}`, 40).replace(/[^A-Za-z0-9_-]/g, '_');
        if (!id) return null;
        const rawStats = (t.stats && typeof t.stats === 'object') ? t.stats : {};
        const stats = {};
        STAT_FIELD_KEYS.forEach(k => {
            const v = Math.floor(clampNumber(rawStats[k], 0, 500, 0));
            if (v > 0) stats[k] = v;
        });
        return {
            id,
            name: sanitizePlainText(t.name || id, 48),
            desc: sanitizePlainText(t.desc || 'Gelar Dunia ALTA', 140),
            stats
        };
    }).filter(Boolean);
}

function sanitizeWorldBuffsMap(rawBuffs) {
    if (!rawBuffs || typeof rawBuffs !== 'object' || Array.isArray(rawBuffs)) return {};
    const out = {};
    const validStats = ['all_stats', 'atk', 'def', 'agi', 'int', 'vit', 'luk', 'hp', 'mp', 'crit', 'exp', 'drop'];
    Object.keys(rawBuffs).slice(0, 40).forEach(rawKey => {
        const k = sanitizePlainText(rawKey, 48).replace(/[^A-Za-z0-9_:-]/g, '_');
        const b = rawBuffs[rawKey];
        if (!k || !b || typeof b !== 'object') return;
        const st = sanitizePlainText(b.stat || 'all_stats', 20).toLowerCase();
        out[k] = {
            name: sanitizePlainText(b.name || k, 48),
            desc: sanitizePlainText(b.desc || '', 160),
            stat: validStats.includes(st) ? st : 'all_stats',
            value: Math.round(clampNumber(b.value, -50, 100, 0)),
            durationSec: Math.floor(clampNumber(b.durationSec, 10, 86400, 300)),
            active: b.active !== false
        };
    });
    return out;
}

function sanitizeSeasonResetConfig(raw) {
    const src = (raw && typeof raw === 'object') ? raw : {};
    const titleMode = ['keep', 'reset_default'].includes(src.titleResetMode) ? src.titleResetMode : 'keep';
    const jobMode = ['keep', 'reset_warrior', 'reset_all_except_canon'].includes(src.jobResetMode) ? src.jobResetMode : 'keep';
    return {
        enabled: src.enabled !== false,
        tierDropSteps: Math.floor(clampNumber(src.tierDropSteps, 0, 10, 1)),
        minResetTier: sanitizePlainText(String(src.minResetTier || 'F').toUpperCase(), 8, 'F'),
        statResetPercent: Math.round(clampNumber(src.statResetPercent, 0, 90, 0)),
        resetStarsToZero: src.resetStarsToZero !== false,
        levelDropSteps: Math.floor(clampNumber(src.levelDropSteps, 0, 120, 0)),
        minResetLevel: Math.floor(clampNumber(src.minResetLevel, 1, 120, 1)),
        resetExpToZero: Boolean(src.resetExpToZero),
        titleResetMode: titleMode,
        jobResetMode: jobMode,
        hpMpResetPercent: Math.floor(clampNumber(src.hpMpResetPercent, 10, 100, 100)),
        statEqualizePct: Math.round(clampNumber(src.statEqualizePct, 0, 100, 0)),
        goldTaxPercent: Math.round(clampNumber(src.goldTaxPercent, 0, 90, 0))
    };
}

function sanitizeTowerFloorConfig(raw, now = Date.now(), allowedHosts = DEFAULT_GLB_ALLOWED_HOSTS, maxGlbMb = MAX_GLB_FILE_SIZE_MB) {
    if (!raw || typeof raw !== 'object') return null;
    const floor = Math.floor(clampNumber(raw.floor, 1, 300, 1));
    const validTempers = ['auto', 'predator', 'berserker', 'tactician', 'guardian'];
    const validTerrains = ['auto', 'normal', 'hampa', 'distorsi', 'abyss'];
    const rawPool = Array.isArray(raw.monsterPool)
        ? raw.monsterPool
        : (typeof raw.monsterPool === 'string' ? raw.monsterPool.split(',').map(s => s.trim()).filter(Boolean) : []);
    const monsterPool = rawPool.slice(0, 8).map(item => {
        if (typeof item === 'string') return sanitizePlainText(item, 48);
        if (item && typeof item === 'object') return sanitizePlainText(item.name || item.id || '', 48);
        return '';
    }).filter(Boolean);
    const tRaw = sanitizePlainText(raw.aiTemperament || 'auto', 24).toLowerCase();
    const terRaw = sanitizePlainText(raw.terrainOverride || 'auto', 24).toLowerCase();
    const glbCheck = validateGlbModelUrl(raw.monsterGlbUrl || raw.glbUrl || '', allowedHosts, raw.glbSizeMb || 0, maxGlbMb);
    return {
        towerId: sanitizePlainText(raw.towerId || 'main', 32).replace(/[^A-Za-z0-9_-]/g, '_') || 'main',
        floor,
        level: Math.floor(clampNumber(raw.level, 1, 500, floor)),
        requiredRank: sanitizePlainText(String(raw.requiredRank || '').toUpperCase(), 8),
        customName: sanitizePlainText(raw.customName || '', 64),
        monsterName: sanitizePlainText(raw.monsterName || `Penjaga Lantai ${floor}`, 64),
        wavesCount: Math.floor(clampNumber(raw.wavesCount, 1, 50, 35)),
        monsterPool,
        aiTemperament: validTempers.includes(tRaw) ? tRaw : 'auto',
        terrainOverride: validTerrains.includes(terRaw) ? terRaw : 'auto',
        hpRegenModPct: Math.round(clampNumber(raw.hpRegenModPct, -100, 200, 0)),
        mpRegenModPct: Math.round(clampNumber(raw.mpRegenModPct, -100, 200, 0)),
        autoAttackMinHpPct: Math.floor(clampNumber(raw.autoAttackMinHpPct, 10, 90, 35)),
        hp: Math.floor(clampNumber(raw.hp, 10, 50000000, 300)),
        atk: Math.floor(clampNumber(raw.atk, 1, 1000000, 25)),
        def: Math.floor(clampNumber(raw.def, 0, 1000000, 10)),
        rewardGold: Math.floor(clampNumber(raw.rewardGold, 0, 100000, 10)),
        rewardExp: Math.floor(clampNumber(raw.rewardExp, 0, 1000000, 120)),
        starReward: Math.floor(clampNumber(raw.starReward, 0, 25, 1)),
        bonusDropItemId: sanitizePlainText(raw.bonusDropItemId || '', 64),
        bonusTicketAmount: Math.floor(clampNumber(raw.bonusTicketAmount, 0, 10, 0)),
        monsterGlbUrl: glbCheck.ok ? glbCheck.url : '',
        glbSizeMb: glbCheck.ok ? glbCheck.sizeMb : 0,
        isBoss: Boolean(raw.isBoss),
        updatedAt: Math.max(0, Math.floor(Number(raw.updatedAt) || now))
    };
}

function sanitizeTowerConfig(raw, now = Date.now(), allowedHosts = DEFAULT_GLB_ALLOWED_HOSTS, maxGlbMb = MAX_GLB_FILE_SIZE_MB) {
    const src = (raw && typeof raw === 'object') ? raw : {};
    const rawTowers = Array.isArray(src.towers) && src.towers.length > 0
        ? src.towers
        : createDefaultEcosystemConfig(now).tower.towers;
    const towers = [];
    const seenTowerIds = new Set();
    rawTowers.slice(0, 10).forEach((t, idx) => {
        if (!t || typeof t !== 'object') return;
        const id = sanitizePlainText(t.id || (idx === 0 ? 'main' : `tower_${idx + 1}`), 32).replace(/[^A-Za-z0-9_-]/g, '_') || 'main';
        if (seenTowerIds.has(id)) return;
        seenTowerIds.add(id);
        towers.push({
            id,
            name: sanitizePlainText(t.name || 'Menara Ujian ALTA', 64),
            subtitle: sanitizePlainText(t.subtitle || '', 140),
            maxFloors: Math.floor(clampNumber(t.maxFloors, 1, 300, 100)),
            theme: sanitizePlainText(t.theme || 'obsidian-gold', 32),
            accentColor: sanitizeHexColor(t.accentColor, '#38bdf8'),
            autoAttackMinHpPct: Math.floor(clampNumber(t.autoAttackMinHpPct, 10, 90, 35)),
            open: t.open !== false
        });
    });
    if (!towers.length) {
        towers.push(...createDefaultEcosystemConfig(now).tower.towers);
    }
    const activeTowerId = seenTowerIds.has(String(src.activeTowerId || 'main')) ? String(src.activeTowerId) : towers[0].id;
    const rawFloors = Array.isArray(src.floors) ? src.floors : [];
    const floorsMap = new Map();
    rawFloors.slice(0, 400).forEach(rf => {
        const sf = sanitizeTowerFloorConfig(rf, now, allowedHosts, maxGlbMb);
        if (!sf) return;
        floorsMap.set(`${sf.towerId}:${sf.floor}`, sf);
    });
    const floors = Array.from(floorsMap.values()).sort((a, b) => (a.towerId.localeCompare(b.towerId)) || (a.floor - b.floor));
    const towerAuditLogs = Array.isArray(src.towerAuditLogs) ? src.towerAuditLogs.slice(0, 30) : [];
    return { activeTowerId, towers, floors, towerAuditLogs };
}

function sanitizeVitalConfig(raw) {
    const src = (raw && typeof raw === 'object') ? raw : {};
    return {
        hpRegenAmount: Math.floor(clampNumber(src.hpRegenAmount, 0, 500, 1)),
        hpRegenIntervalSec: Math.floor(clampNumber(src.hpRegenIntervalSec, 5, 300, 35)),
        mpBaseRatePerSec: Number(clampNumber(src.mpBaseRatePerSec, 0.01, 50, 0.40).toFixed(2)),
        mpExhaustRatePerSec: Number(clampNumber(src.mpExhaustRatePerSec, 0.01, 10, 0.04).toFixed(2)),
        criticalRegenMultiplier: Number(clampNumber(src.criticalRegenMultiplier, 0.1, 5.0, 1.0).toFixed(2)),
        exhaustedRegenMultiplier: Number(clampNumber(src.exhaustedRegenMultiplier, 0.1, 5.0, 1.0).toFixed(2))
    };
}

function sanitizeSpConfig(raw) {
    const src = (raw && typeof raw === 'object') ? raw : {};
    return {
        spTier1Gain: Math.floor(clampNumber(src.spTier1Gain, 0, 20, 1)),
        spTier2Gain: Math.floor(clampNumber(src.spTier2Gain, 0, 20, 2)),
        spTier3Gain: Math.floor(clampNumber(src.spTier3Gain, 0, 20, 3)),
        spTier4Gain: Math.floor(clampNumber(src.spTier4Gain, 0, 30, 5)),
        uniqueJobBonusSp: Math.floor(clampNumber(src.uniqueJobBonusSp, 0, 10, 1)),
        milestoneEveryLevels: Math.floor(clampNumber(src.milestoneEveryLevels, 0, 50, 0)),
        milestoneBonusSp: Math.floor(clampNumber(src.milestoneBonusSp, 0, 20, 0))
    };
}

function sanitizePvpConfig(raw) {
    const src = (raw && typeof raw === 'object') ? raw : {};
    const openHourWita = Math.floor(clampNumber(src.openHourWita, 0, 23, 0));
    const closeHourWita = Math.floor(clampNumber(src.closeHourWita, 1, 24, 24));
    return {
        enabled: src.enabled !== false,
        modeTitle: sanitizePlainText(src.modeTitle || 'Arena Duel ALTA', 64, 'Arena Duel ALTA'),
        openHourWita,
        closeHourWita,
        allowPotions: src.allowPotions !== false,
        allowBuffs: src.allowBuffs !== false,
        allowSkins: src.allowSkins !== false,
        equalizeStats: Boolean(src.equalizeStats),
        minDurationSec: Math.floor(clampNumber(src.minDurationSec, 900, 3600, 900)), // Mutlak min 900s (15 menit)
        maxWagerGold: Math.floor(clampNumber(src.maxWagerGold, 0, 1000000, 50000)),
        taxPercent: Math.round(clampNumber(src.taxPercent, 0, 30, 5))
    };
}

function isPvpWindowOpenWita(pvpCfg, now = Date.now()) {
    const cfg = sanitizePvpConfig(pvpCfg);
    if (!cfg.enabled) return { open: false, reason: 'Mode PvP sedang dinonaktifkan Admin.' };
    const h = getWitaHour(now);
    const o = cfg.openHourWita;
    const c = cfg.closeHourWita;
    if (o === 0 && c === 24) return { open: true, hourWita: h };
    const inRange = o < c ? (h >= o && h < c) : (h >= o || h < c);
    if (!inRange) {
        return { open: false, hourWita: h, reason: `Arena PvP buka pukul ${String(o).padStart(2, '0')}:00–${String(c).padStart(2, '0')}:00 WITA.` };
    }
    return { open: true, hourWita: h };
}

function buildTowerBulkChanges(ecosystem, body = {}, now = Date.now()) {
    const tower = sanitizeTowerConfig(ecosystem.tower, now);
    const towerId = sanitizePlainText(body.towerId || tower.activeTowerId || 'main', 32).replace(/[^A-Za-z0-9_-]/g, '_') || 'main';
    const fromFloor = Math.floor(clampNumber(body.fromFloor, 1, 300, 1));
    const toFloor = Math.floor(clampNumber(body.toFloor, fromFloor, Math.min(300, fromFloor + 99), fromFloor));
    const p = (body.patch && typeof body.patch === 'object') ? body.patch : {};

    const hpMult = clampNumber(p.hpMult, 0.1, 10, 1);
    const atkMult = clampNumber(p.atkMult, 0.1, 10, 1);
    const defMult = clampNumber(p.defMult, 0.1, 10, 1);
    const rewardExpMult = clampNumber(p.rewardExpMult, 0.1, 10, 1);
    const rewardGoldSet = (p.rewardGoldSet !== undefined && p.rewardGoldSet !== '' && p.rewardGoldSet !== null)
        ? Math.floor(clampNumber(p.rewardGoldSet, 0, 100000, 0))
        : null;
    const rewardGoldDelta = Math.floor(clampNumber(p.rewardGoldDelta, -50000, 50000, 0));
    const starRewardSet = (p.starReward !== undefined && p.starReward !== '' && p.starReward !== null)
        ? Math.floor(clampNumber(p.starReward, 0, 25, 1))
        : null;
    const requiredRankSet = (p.requiredRank !== undefined && String(p.requiredRank).trim() !== '__KEEP__')
        ? sanitizePlainText(String(p.requiredRank).toUpperCase(), 8)
        : null;
    const aiTemperamentSet = (p.aiTemperament && String(p.aiTemperament) !== '__KEEP__')
        ? String(p.aiTemperament).toLowerCase()
        : null;
    const terrainSet = (p.terrainOverride && String(p.terrainOverride) !== '__KEEP__')
        ? String(p.terrainOverride).toLowerCase()
        : null;
    const hpRegenModPct = (p.hpRegenModPct !== undefined && p.hpRegenModPct !== '' && p.hpRegenModPct !== null)
        ? Math.round(clampNumber(p.hpRegenModPct, -100, 200, 0))
        : null;
    const mpRegenModPct = (p.mpRegenModPct !== undefined && p.mpRegenModPct !== '' && p.mpRegenModPct !== null)
        ? Math.round(clampNumber(p.mpRegenModPct, -100, 200, 0))
        : null;
    const autoAttackMinHpPct = (p.autoAttackMinHpPct !== undefined && p.autoAttackMinHpPct !== '' && p.autoAttackMinHpPct !== null)
        ? Math.floor(clampNumber(p.autoAttackMinHpPct, 10, 90, 35))
        : null;
    const wavesCountSet = (p.wavesCount !== undefined && p.wavesCount !== '' && p.wavesCount !== null)
        ? Math.floor(clampNumber(p.wavesCount, 1, 50, 35))
        : null;

    const existingMap = new Map();
    tower.floors.forEach(fl => existingMap.set(`${fl.towerId}:${fl.floor}`, fl));

    const samples = [];
    let buffSignals = 0;
    let nerffSignals = 0;
    let totalGoldBefore = 0;
    let totalGoldAfter = 0;

    for (let f = fromFloor; f <= toFloor; f++) {
        const key = `${towerId}:${f}`;
        const prev = existingMap.get(key) || sanitizeTowerFloorConfig({
            towerId,
            floor: f,
            level: f,
            monsterName: `Penjaga Lantai ${f}`,
            hp: Math.round(34 + f * 22 + Math.pow(f, 1.28) * 3.5),
            atk: Math.round(16 + f * 3.2),
            def: Math.round(4 + f * 2.1),
            rewardGold: Math.round(50 + f * 25),
            rewardExp: Math.round(f * 35),
            starReward: f % 10 === 0 ? 2 : 1,
            wavesCount: 35,
            isBoss: f % 10 === 0
        }, now);

        const nextRaw = { ...prev, updatedAt: now };
        nextRaw.hp = Math.max(10, Math.round(prev.hp * hpMult));
        nextRaw.atk = Math.max(1, Math.round(prev.atk * atkMult));
        nextRaw.def = Math.max(0, Math.round(prev.def * defMult));
        nextRaw.rewardExp = Math.max(0, Math.round(prev.rewardExp * rewardExpMult));
        if (rewardGoldSet !== null) nextRaw.rewardGold = rewardGoldSet;
        else if (rewardGoldDelta !== 0) nextRaw.rewardGold = Math.max(0, prev.rewardGold + rewardGoldDelta);
        if (starRewardSet !== null) nextRaw.starReward = starRewardSet;
        if (requiredRankSet !== null) nextRaw.requiredRank = requiredRankSet;
        if (aiTemperamentSet) nextRaw.aiTemperament = aiTemperamentSet;
        if (terrainSet) nextRaw.terrainOverride = terrainSet;
        if (hpRegenModPct !== null) nextRaw.hpRegenModPct = hpRegenModPct;
        if (mpRegenModPct !== null) nextRaw.mpRegenModPct = mpRegenModPct;
        if (autoAttackMinHpPct !== null) nextRaw.autoAttackMinHpPct = autoAttackMinHpPct;
        if (wavesCountSet !== null) nextRaw.wavesCount = wavesCountSet;

        const next = sanitizeTowerFloorConfig(nextRaw, now);
        existingMap.set(key, next);
        totalGoldBefore += prev.rewardGold;
        totalGoldAfter += next.rewardGold;

        if (next.rewardGold > prev.rewardGold || next.rewardExp > prev.rewardExp || next.hp < prev.hp || next.atk < prev.atk) buffSignals++;
        if (next.rewardGold < prev.rewardGold || next.rewardExp < prev.rewardExp || next.hp > prev.hp || next.atk > prev.atk) nerffSignals++;

        if (samples.length < 6) {
            samples.push({
                floor: f,
                before: { hp: prev.hp, atk: prev.atk, def: prev.def, rewardGold: prev.rewardGold, rewardExp: prev.rewardExp, wavesCount: prev.wavesCount },
                after: { hp: next.hp, atk: next.atk, def: next.def, rewardGold: next.rewardGold, rewardExp: next.rewardExp, wavesCount: next.wavesCount }
            });
        }
    }

    const nextFloors = Array.from(existingMap.values()).sort((a, b) => (a.towerId.localeCompare(b.towerId)) || (a.floor - b.floor));
    const affectedCount = (toFloor - fromFloor) + 1;
    const deltas = [];
    if (hpMult !== 1) deltas.push({ label: `HP Monster Lt.${fromFloor}-${toFloor}`, trend: hpMult < 1 ? 'BUFF' : 'NERFF', deltaText: `x${hpMult}`, oldVal: '1.0x', newVal: `${hpMult}x` });
    if (atkMult !== 1) deltas.push({ label: `ATK Monster Lt.${fromFloor}-${toFloor}`, trend: atkMult < 1 ? 'BUFF' : 'NERFF', deltaText: `x${atkMult}`, oldVal: '1.0x', newVal: `${atkMult}x` });
    if (rewardGoldSet !== null || rewardGoldDelta !== 0) {
        const diff = totalGoldAfter - totalGoldBefore;
        deltas.push({ label: `Hadiah Gold Lt.${fromFloor}-${toFloor}`, trend: diff >= 0 ? 'BUFF' : 'NERFF', deltaText: `${diff >= 0 ? '+' : ''}${diff}`, oldVal: totalGoldBefore, newVal: totalGoldAfter });
    }
    if (rewardExpMult !== 1) deltas.push({ label: `Hadiah EXP Lt.${fromFloor}-${toFloor}`, trend: rewardExpMult >= 1 ? 'BUFF' : 'NERFF', deltaText: `x${rewardExpMult}`, oldVal: '1.0x', newVal: `${rewardExpMult}x` });
    if (!deltas.length) deltas.push({ label: `Konfigurasi Menara Lt.${fromFloor}-${toFloor}`, trend: buffSignals >= nerffSignals ? 'BUFF' : 'INFO', deltaText: `${affectedCount} Lantai`, oldVal: '-', newVal: 'Diperbarui' });

    return {
        towerId,
        fromFloor,
        toFloor,
        affectedCount,
        totalGoldBefore,
        totalGoldAfter,
        samples,
        deltas,
        nextTower: {
            ...tower,
            floors: nextFloors
        }
    };
}

async function settlePvpRoomEscrow(kv, room, winnerAccountId, reason, ecosystem, now = Date.now()) {
    if (!room || typeof room !== 'object' || room.settled) {
        return { ok: false, error: 'Room PvP sudah diselesaikan sebelumnya.' };
    }
    const { vault } = await loadGoldVaultWithMintTick(kv, now);
    const pot = Math.max(0, Math.floor(Number(room.escrowGold) || 0));
    const pvpCfg = sanitizePvpConfig(ecosystem && ecosystem.pvpConfig);
    const hostId = normalizeAccountId(room.hostId);
    const guestId = normalizeAccountId(room.guestId);
    const winId = winnerAccountId ? normalizeAccountId(winnerAccountId) : '';

    const writes = [];
    let taxCollected = 0;
    let payoutGold = 0;

    if (pot > 0) {
        if (winId && (winId === hostId || winId === guestId)) {
            taxCollected = Math.floor((pot * pvpCfg.taxPercent) / 100);
            payoutGold = Math.max(0, pot - taxCollected);
            if (taxCollected > 0) {
                vault.adminVaultGold += taxCollected;
                vault.ledgerVersion += 1;
                vault.updatedAt = now;
                writes.push(kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault)));
            }
            const winnerDoc = await kvGetJson(kv, `player:${winId}`).catch(() => null);
            if (winnerDoc && typeof winnerDoc === 'object') {
                syncGoldIntoPlayerDoc(winnerDoc, getAuthoritativePlayerGold(winnerDoc) + payoutGold);
                winnerDoc.updatedAt = now;
                writes.push(kv.setItem(`player:${winId}`, JSON.stringify(winnerDoc)));
            } else {
                // Fallback agar 1:1 10M invariant tidak pernah bocor jika doc tidak ada
                vault.adminVaultGold += payoutGold;
                vault.ledgerVersion += 1;
                writes.push(kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault)));
                payoutGold = 0;
            }
        } else {
            // Refund 1:1 (draw / cancel / admin force-refund)
            const hostShare = guestId ? Math.floor(pot / 2) : pot;
            const guestShare = pot - hostShare;
            const [hostDoc, guestDoc] = await Promise.all([
                isValidAccountId(hostId) ? kvGetJson(kv, `player:${hostId}`).catch(() => null) : null,
                (guestId && isValidAccountId(guestId) && guestShare > 0) ? kvGetJson(kv, `player:${guestId}`).catch(() => null) : null
            ]);
            let unreturned = 0;
            if (hostDoc && hostShare > 0) {
                syncGoldIntoPlayerDoc(hostDoc, getAuthoritativePlayerGold(hostDoc) + hostShare);
                hostDoc.updatedAt = now;
                writes.push(kv.setItem(`player:${hostId}`, JSON.stringify(hostDoc)));
            } else {
                unreturned += hostShare;
            }
            if (guestDoc && guestShare > 0) {
                syncGoldIntoPlayerDoc(guestDoc, getAuthoritativePlayerGold(guestDoc) + guestShare);
                guestDoc.updatedAt = now;
                writes.push(kv.setItem(`player:${guestId}`, JSON.stringify(guestDoc)));
            } else {
                unreturned += guestShare;
            }
            if (unreturned > 0) {
                vault.adminVaultGold += unreturned;
                vault.ledgerVersion += 1;
                writes.push(kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault)));
            }
        }
    }

    room.escrowGold = 0;
    room.settled = true;
    room.status = 'FINISHED';
    room.winnerId = winId || '';
    room.settleReason = sanitizePlainText(reason || 'Pertandingan selesai', 120);
    room.taxCollected = taxCollected;
    room.payoutGold = payoutGold;
    room.finishedAt = now;
    room.updatedAt = now;
    writes.push(kv.setItem(`pvp:room:${room.roomId}`, JSON.stringify(room), { expirationTtl: 86400 }));
    await Promise.all(writes);
    return { ok: true, room, vault, taxCollected, payoutGold };
}

function getRankTierOrder(ecosystem, tierId) {
    const tiers = (ecosystem && ecosystem.rankConfig && Array.isArray(ecosystem.rankConfig.tiers))
        ? ecosystem.rankConfig.tiers
        : createDefaultEcosystemConfig().rankConfig.tiers;
    const norm = String(tierId || 'F').trim().toUpperCase();
    const idx = tiers.findIndex(t => String(t.id || '').trim().toUpperCase() === norm);
    return idx >= 0 ? idx : 0;
}

function applySeasonEpochSyncToPlayer(playerDoc, ecosystem, options = {}) {
    if (!playerDoc || typeof playerDoc !== 'object' || !ecosystem) return { changed: false, taxCollected: 0 };
    const targetEpoch = Math.max(1, parseInt(ecosystem.seasonEpoch, 10) || 1);
    const curEpoch = Math.max(1, parseInt(playerDoc.seasonEpoch, 10) || 1);
    if (curEpoch >= targetEpoch) return { changed: false, taxCollected: 0 };

    const resetCfg = sanitizeSeasonResetConfig(ecosystem.seasonResetConfig);
    const tiers = (ecosystem.rankConfig && Array.isArray(ecosystem.rankConfig.tiers) && ecosystem.rankConfig.tiers.length > 0)
        ? ecosystem.rankConfig.tiers
        : createDefaultEcosystemConfig().rankConfig.tiers;

    let taxCollected = 0;
    const pSave = (playerDoc.saveData && playerDoc.saveData.player && typeof playerDoc.saveData.player === 'object')
        ? playerDoc.saveData.player
        : null;

    if (resetCfg.enabled !== false) {
        const dropSteps = resetCfg.tierDropSteps;
        const minTierIdx = getRankTierOrder(ecosystem, resetCfg.minResetTier || 'F');
        const curTierIdx = getRankTierOrder(ecosystem, playerDoc.rankTier || 'F');
        const nextTierIdx = Math.max(minTierIdx, curTierIdx - dropSteps);
        const nextTierObj = tiers[nextTierIdx] || tiers[0];
        playerDoc.rankTier = String(nextTierObj.id || 'F').trim().toUpperCase();
        if (resetCfg.resetStarsToZero !== false) {
            playerDoc.rankStars = 0;
        }

        // Level drop & EXP reset
        const curLv = Math.max(1, parseInt(playerDoc.level || (pSave && pSave.level) || 1, 10) || 1);
        if (resetCfg.levelDropSteps > 0) {
            const nextLv = Math.max(resetCfg.minResetLevel, curLv - resetCfg.levelDropSteps);
            playerDoc.level = nextLv;
            if (pSave) pSave.level = nextLv;
        }
        if (resetCfg.resetExpToZero && pSave) {
            pSave.exp = 0;
        }

        // Stat Alloc reduction + Equalize %
        const alloc = pSave && pSave.alloc && typeof pSave.alloc === 'object' ? pSave.alloc : null;
        if (alloc) {
            if (resetCfg.statResetPercent > 0) {
                for (const k of Object.keys(alloc)) {
                    alloc[k] = Math.max(0, Math.floor((Number(alloc[k]) || 0) * ((100 - resetCfg.statResetPercent) / 100)));
                }
            }
            if (resetCfg.statEqualizePct > 0) {
                const meanAlloc = Math.max(0, Number(options.meanAlloc) || 0);
                const eqFrac = resetCfg.statEqualizePct / 100;
                for (const k of Object.keys(alloc)) {
                    const curV = Math.max(0, Number(alloc[k]) || 0);
                    if (meanAlloc > 0) {
                        alloc[k] = Math.max(0, Math.round(curV + (meanAlloc - curV) * eqFrac));
                    } else {
                        const avgPlayer = STAT_FIELD_KEYS.reduce((s, sk) => s + (Number(alloc[sk]) || 0), 0) / STAT_FIELD_KEYS.length;
                        alloc[k] = Math.max(0, Math.round(curV + (avgPlayer - curV) * eqFrac));
                    }
                }
            }
        }

        // Title & Job reset modes
        if (resetCfg.titleResetMode === 'reset_default' && pSave) {
            pSave.title = 'Petualang ALTA';
            pSave.titles = [];
        }
        const curJob = String(playerDoc.job || (pSave && pSave.job) || 'Warrior');
        if (resetCfg.jobResetMode === 'reset_warrior') {
            playerDoc.job = 'Warrior';
            if (pSave) pSave.job = 'Warrior';
        } else if (resetCfg.jobResetMode === 'reset_all_except_canon' && !CANON_EXCLUSIVE_JOBS.includes(curJob)) {
            playerDoc.job = 'Warrior';
            if (pSave) pSave.job = 'Warrior';
        }

        // Gold Tax 1:1 -> hanya dipotong saat bulk server execution (allowGoldTax === true)
        if (options.allowGoldTax === true && resetCfg.goldTaxPercent > 0 && Number(playerDoc.seasonTaxedEpoch || 0) < targetEpoch) {
            const curGold = getAuthoritativePlayerGold(playerDoc);
            taxCollected = Math.max(0, Math.floor(curGold * (resetCfg.goldTaxPercent / 100)));
            if (taxCollected > 0) {
                syncGoldIntoPlayerDoc(playerDoc, curGold - taxCollected);
            }
            playerDoc.seasonTaxedEpoch = targetEpoch;
        }

        if (pSave) {
            pSave.rankTier = playerDoc.rankTier;
            pSave.rankStars = playerDoc.rankStars || 0;
            pSave.seasonHpMpResetPercent = resetCfg.hpMpResetPercent;
        }
    }
    playerDoc.seasonEpoch = targetEpoch;
    return { changed: true, taxCollected };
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

function validateHtmlVfxCode(rawHtml) {
    if (rawHtml === undefined || rawHtml === null || rawHtml === '') {
        return { ok: true, html: '', byteLength: 0 };
    }
    const str = String(rawHtml);
    const byteLen = new TextEncoder().encode(str).length;
    if (byteLen > MAX_HTML_VFX_BYTES) {
        return {
            ok: false,
            error: `Kode HTML VFX terlalu besar (${byteLen} byte). Batas maksimum mutlak adalah ${MAX_HTML_VFX_BYTES} byte (24 KB).`,
            byteLength: byteLen
        };
    }
    const dangerousPatterns = [
        { re: /\b(?:window|globalThis|self)\s*\.\s*(?:top|parent|opener|frameElement)\b/i, reason: 'Akses ke frame induk (window.top/parent/opener) dilarang.' },
        { re: /\bparent\s*\.\s*(?:document|window|location|postMessage)\b/i, reason: 'Akses parent.document/location dilarang.' },
        { re: /\btop\s*\.\s*(?:document|window|location)\b/i, reason: 'Akses top.location/document dilarang.' },
        { re: /\bdocument\s*\.\s*cookie\b/i, reason: 'Akses document.cookie dilarang di plugin VFX.' },
        { re: /\b(?:localStorage|sessionStorage|indexedDB)\b/i, reason: 'Akses storage browser dilarang di plugin VFX.' },
        { re: /allow-same-origin/i, reason: 'Atribut allow-same-origin tidak diizinkan.' },
        { re: /<meta[^>]+http-equiv\s*=\s*["']?refresh/i, reason: 'Meta refresh tidak diizinkan di plugin VFX.' }
    ];
    for (const rule of dangerousPatterns) {
        if (rule.re.test(str)) {
            return { ok: false, error: `HTML VFX ditolak demi keamanan sandbox: ${rule.reason}`, byteLength: byteLen };
        }
    }
    return { ok: true, html: str, byteLength: byteLen };
}

function validateCombatActionServer(actor, action = {}, context = {}) {
    if (!actor || typeof actor !== 'object') {
        return { ok: false, code: 'NO_ACTOR', reason: 'Data petarung tidak valid.' };
    }
    const hp = Math.max(0, Number(actor.hp) || 0);
    if (hp <= 0 || actor.eliminated) {
        return { ok: false, code: 'ACTOR_DEFEATED', reason: 'Karakter sudah tumbang / tereliminasi.' };
    }
    if (actor.stunnedUntil && Number(actor.stunnedUntil) > (context.now || Date.now())) {
        return { ok: false, code: 'ACTOR_STUNNED', reason: 'Karakter sedang terkena Stun / Beku dan tidak dapat beraksi.' };
    }
    const now = context.now || Date.now();
    if (actor.lastActionAt && (now - Number(actor.lastActionAt)) < (context.minIntervalMs || 250)) {
        return { ok: false, code: 'RATE_LIMITED', reason: 'Aksi terlalu cepat (CombatGuard Rate Limit).' };
    }
    const kind = String(action.action || 'attack').toLowerCase();
    const mp = Math.max(0, Number(actor.mp) || 0);
    const mpCost = Math.max(0, Number(action.mpCost) || (kind === 'skill' ? 25 : (kind === 'artifact' ? 35 : 0)));
    if (mpCost > 0 && mp < mpCost) {
        return { ok: false, code: 'INSUFFICIENT_MP', reason: `MP tidak cukup (butuh ${mpCost}, sisa ${mp}).` };
    }
    if (kind === 'skill' && action.skillId && Array.isArray(context.ownedSkillIds)) {
        if (!context.ownedSkillIds.includes(String(action.skillId))) {
            return { ok: false, code: 'SKILL_NOT_OWNED', reason: `Skill ${action.skillId} tidak dimiliki akun.` };
        }
    }
    if (kind === 'artifact' && action.artifactId && Array.isArray(context.ownedArtifactIds)) {
        if (!context.ownedArtifactIds.includes(String(action.artifactId))) {
            return { ok: false, code: 'ARTIFACT_NOT_OWNED', reason: `Artefak ${action.artifactId} tidak dimiliki akun.` };
        }
    }
    if (action.cooldownKey && actor.cooldowns && Number(actor.cooldowns[action.cooldownKey]) > now) {
        const remSec = Math.ceil((Number(actor.cooldowns[action.cooldownKey]) - now) / 1000);
        return { ok: false, code: 'ON_COOLDOWN', reason: `Skill/Artefak masih cooldown (${remSec} detik lagi).` };
    }
    return { ok: true };
}

function makeBugFingerprint(entry) {
    const acc = normalizeAccountId(entry && entry.accountId) || 'ANON';
    const cat = sanitizePlainText((entry && entry.category) || 'general', 48).toLowerCase();
    const msg = sanitizePlainText((entry && entry.message) || '', 300).toLowerCase().replace(/\s+/g, ' ');
    return `${acc}|${cat}|${msg}`;
}

async function appendBugLogEntry(kv, entry) {
    try {
        const now = Date.now();
        const existing = (await kvGetJson(kv, BUG_REPORTS_KEY).catch(() => null)) || {};
        const logs = Array.isArray(existing.logs) ? existing.logs.slice() : [];
        const normAcc = isValidAccountId(normalizeAccountId(entry && entry.accountId)) ? normalizeAccountId(entry && entry.accountId) : '';
        const cleanCat = sanitizePlainText((entry && entry.category) || 'player_bug_report', 48);
        const cleanMsg = sanitizePlainText((entry && entry.message) || '', 600);
        const fp = makeBugFingerprint({ accountId: normAcc, category: cleanCat, message: cleanMsg });

        const recentLogs = Array.isArray(entry && entry.recentLogs)
            ? entry.recentLogs.slice(-20).map(l => sanitizePlainText(l, 220)).filter(Boolean)
            : (entry && entry.context && Array.isArray(entry.context.recentLogs)
                ? entry.context.recentLogs.slice(-20).map(l => sanitizePlainText(l, 220)).filter(Boolean)
                : []);
        const userAgent = sanitizePlainText((entry && entry.userAgent) || (entry && entry.context && entry.context.userAgent) || '', 240);
        const rawDiag = (entry && entry.diagSnapshot && typeof entry.diagSnapshot === 'object')
            ? { ...entry.diagSnapshot }
            : ((entry && entry.context && entry.context.diagSnapshot && typeof entry.context.diagSnapshot === 'object') ? { ...entry.context.diagSnapshot } : {});
        if (!rawDiag.uiVersion || rawDiag.uiVersion === '-') {
            const sysVer = await loadCanonicalSystemVersion(null, null, kv).catch(() => null);
            rawDiag.uiVersion = (sysVer && normalizeSystemVersionCode(sysVer.version)) ? normalizeSystemVersionCode(sysVer.version) : 'v2.5.5';
        }
        if (!rawDiag.chainProtocol || rawDiag.chainProtocol === '-') {
            rawDiag.chainProtocol = 'ALTA_CHAIN_V17';
        }
        const diagSnapshot = rawDiag;

        // Auto-dedup: jika sudah ada bug terbuka dengan accountId + category + message sama, naikkan badge xN
        const matchIdx = logs.findIndex(l => l && (l.status || 'open') === 'open' && makeBugFingerprint(l) === fp);
        if (matchIdx >= 0) {
            const target = { ...logs[matchIdx] };
            target.count = Math.max(1, parseInt(target.count, 10) || 1) + 1;
            target.lastSeenAt = now;
            target.lastWitaTime = formatWitaDateTime(now);
            if (userAgent) target.userAgent = userAgent;
            if (recentLogs.length) target.recentLogs = recentLogs;
            target.diagSnapshot = { ...(target.diagSnapshot && typeof target.diagSnapshot === 'object' ? target.diagSnapshot : {}), ...diagSnapshot };
            if (entry && entry.context) target.context = entry.context;
            logs[matchIdx] = target;
            // Pindahkan ke paling atas agar terlihat Admin
            if (matchIdx > 0) {
                logs.splice(matchIdx, 1);
                logs.unshift(target);
            }
            const nextDoc = { ...existing, logs: logs.slice(0, 200), updatedAt: now };
            await kv.setItem(BUG_REPORTS_KEY, JSON.stringify(nextDoc));
            return nextDoc;
        }

        logs.unshift({
            id: `BUG_${now.toString(36)}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
            createdAt: now,
            lastSeenAt: now,
            witaTime: formatWitaDateTime(now),
            lastWitaTime: formatWitaDateTime(now),
            status: sanitizePlainText((entry && entry.status) || 'open', 24) || 'open',
            count: 1,
            accountId: normAcc,
            category: cleanCat,
            severity: sanitizePlainText((entry && entry.severity) || 'medium', 24),
            message: cleanMsg,
            userAgent,
            recentLogs,
            diagSnapshot,
            context: (entry && entry.context && typeof entry.context === 'object') ? entry.context : null
        });
        const nextDoc = {
            ...existing,
            logs: logs.slice(0, 200),
            updatedAt: now
        };
        await kv.setItem(BUG_REPORTS_KEY, JSON.stringify(nextDoc));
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
                if (Array.isArray(doc.liveBalanceFeed)) {
                    doc.liveBalanceFeed = pruneAndNormalizeFeedList(doc.liveBalanceFeed, Date.now());
                }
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
            // Auto-rollback ke lastKnownGood jika tersedia dan valid
            const candidateGood = (doc.lastKnownGood && typeof doc.lastKnownGood === 'object') ? doc.lastKnownGood : null;
            const goodCheck = candidateGood ? validateEcosystemStructure(candidateGood) : { ok: false };
            const restored = goodCheck.ok ? JSON.parse(JSON.stringify(candidateGood)) : createDefaultEcosystemConfig(now);
            restored.ecosystemVersion = Math.max(1, (Number(doc.ecosystemVersion) || 1) + 1);
            restored.updatedAt = now;
            restored.updatedAtWita = formatWitaDateTime(now);
            restored.integrityHash = await computeEcosystemIntegrityHash(restored);
            restored.lastKnownGood = stripEcosystemMeta(restored);
            doc = restored;
            rolledBack = true;
            needsSave = true;
            await appendBugLogEntry(kv, {
                category: 'ecosystem_corruption_rollback',
                severity: 'high',
                message: `config:ecosystem terdeteksi korup (${structCheck.ok ? 'integrityHash mismatch' : structCheck.error}) dan otomatis di-rollback ke lastKnownGood.`,
                status: 'auto_healed',
                diagSnapshot: { chainProtocol: 'ALTA_CHAIN_V17', hashStatus: 'MISMATCH' }
            });
        }
    }

    if (needsSave) {
        await kv.setItem(ECOSYSTEM_CONFIG_KEY, JSON.stringify(doc));
    }

    if (Array.isArray(doc.liveBalanceFeed)) {
        doc.liveBalanceFeed = pruneAndNormalizeFeedList(doc.liveBalanceFeed, now);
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
    const cleanIncoming = (incomingPayload && typeof incomingPayload === 'object') ? stripEcosystemMeta(incomingPayload) : {};
    const appendFeed = Array.isArray(cleanIncoming.appendFeedEntries) ? cleanIncoming.appendFeedEntries : [];
    delete cleanIncoming.appendFeedEntries;

    const merged = {
        ...createDefaultEcosystemConfig(now),
        ...(existing && typeof existing === 'object' ? stripEcosystemMeta(existing) : {}),
        ...cleanIncoming
    };

    merged.timezone = WITA_TIMEZONE;
    merged.gameVersion = sanitizePlainText(String(merged.gameVersion || '15.0.0').replace(/^v/i, ''), 32, '15.0.0');
    merged.glbAllowedHosts = sanitizeGlbAllowedHosts(merged.glbAllowedHosts);
    merged.glbMaxSizeMb = Math.floor(clampNumber(merged.glbMaxSizeMb, 1, MAX_GLB_FILE_SIZE_MB, MAX_GLB_FILE_SIZE_MB));
    merged.updateLogs = sanitizeEcosystemUpdateLogs(merged.updateLogs, now);
    merged.events = sanitizeEcosystemLiveEvents(merged.events, now);
    merged.seasonResetConfig = sanitizeSeasonResetConfig(merged.seasonResetConfig);
    merged.gameCustomization = sanitizeGameCustomization(merged.gameCustomization);
    merged.skinsCatalog = sanitizeSkinsCatalog(merged.skinsCatalog, now, merged.glbAllowedHosts, merged.glbMaxSizeMb);
    merged.themeConfig = sanitizeThemeConfig(merged.themeConfig);
    merged.jobs = sanitizeWorldJobsList(merged.jobs);
    merged.titles = sanitizeWorldTitlesList(merged.titles);
    merged.buffs = sanitizeWorldBuffsMap(merged.buffs);
    merged.tower = sanitizeTowerConfig(merged.tower, now, merged.glbAllowedHosts, merged.glbMaxSizeMb);
    merged.pvpConfig = sanitizePvpConfig(merged.pvpConfig);
    merged.vitalConfig = sanitizeVitalConfig(merged.vitalConfig);
    merged.spConfig = sanitizeSpConfig(merged.spConfig);
    if (!Array.isArray(merged.seasonAuditLogs)) merged.seasonAuditLogs = [];
    merged.seasonAuditLogs = merged.seasonAuditLogs.slice(0, 30);

    if (merged.shopAppearance && typeof merged.shopAppearance === 'object') {
        merged.shopAppearance = {
            ...merged.shopAppearance,
            title: sanitizePlainText(merged.shopAppearance.title || 'PASAR // TOKO RESMI', 64),
            subtitle: sanitizePlainText(merged.shopAppearance.subtitle || '', 120),
            bannerText: sanitizePlainText(merged.shopAppearance.bannerText || '', 180),
            accentColor: sanitizeHexColor(merged.shopAppearance.accentColor, '#facc15')
        };
    }
    if (merged.towerAppearance && typeof merged.towerAppearance === 'object') {
        merged.towerAppearance = {
            ...merged.towerAppearance,
            title: sanitizePlainText(merged.towerAppearance.title || 'MENARA UJIAN ALTA', 64),
            subtitle: sanitizePlainText(merged.towerAppearance.subtitle || '', 140),
            accentColor: sanitizeHexColor(merged.towerAppearance.accentColor, '#38bdf8')
        };
    }
    if (merged.worldRates && typeof merged.worldRates === 'object') {
        merged.worldRates = {
            expMultiplier: Number(clampNumber(merged.worldRates.expMultiplier, 0.1, 5.0, 1).toFixed(2)),
            dropMultiplier: Number(clampNumber(merged.worldRates.dropMultiplier, 0.1, 5.0, 1).toFixed(2)),
            goldEventBonus: Math.floor(clampNumber(merged.worldRates.goldEventBonus, 0, 200, 0))
        };
    }

    if (merged.itemsOverride && typeof merged.itemsOverride === 'object') {
        for (const [ovKey, ovVal] of Object.entries(merged.itemsOverride)) {
            if (ovVal && typeof ovVal === 'object' && ovVal.htmlVfx) {
                const vfxCheck = validateHtmlVfxCode(ovVal.htmlVfx);
                if (!vfxCheck.ok) {
                    return { ok: false, error: `Item "${ovKey}": ${vfxCheck.error}` };
                }
                ovVal.htmlVfx = vfxCheck.html;
            }
        }
    }

    const combinedFeed = appendFeed.concat(Array.isArray(merged.liveBalanceFeed) ? merged.liveBalanceFeed : []);
    merged.liveBalanceFeed = pruneAndNormalizeFeedList(combinedFeed, now);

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
    merged.updatedAtWita = formatWitaDateTime(now);
    merged.integrityHash = await computeEcosystemIntegrityHash(merged);
    merged.lastKnownGood = stripEcosystemMeta(merged);

    await kv.setItem(ECOSYSTEM_CONFIG_KEY, JSON.stringify(merged));
    await purgeEcosystemEdgeCache(request);
    return { ok: true, ecosystem: merged };
}

/* ==========================================================================
   SATU SUMBER KEBENARAN VERSI SISTEM/UI ('system:version' · 0-KV)
   ========================================================================== */

function normalizeSystemVersionCode(raw) {
    const clean = String(raw || '').trim();
    if (!clean || clean.length > 24 || !SYSTEM_VERSION_REGEX.test(clean)) return '';
    return (clean[0] === 'v' || clean[0] === 'V') ? `v${clean.slice(1)}` : `v${clean}`;
}

function getWitaCompactDate(tsMs = Date.now()) {
    const wita = new Date(Number(tsMs) + 8 * 3600 * 1000);
    const y = wita.getUTCFullYear();
    const m = String(wita.getUTCMonth() + 1).padStart(2, '0');
    const d = String(wita.getUTCDate()).padStart(2, '0');
    return `${y}${m}${d}`;
}

function buildNextSystemBuildId(prevBuildId = '', now = Date.now()) {
    const today = getWitaCompactDate(now);
    const m = String(prevBuildId || '').trim().match(/^(\d{8})-(\d+)$/);
    if (m && m[1] === today) {
        return `${today}-${Math.max(1, parseInt(m[2], 10) + 1)}`;
    }
    return `${today}-1`;
}

function sanitizeSystemVersionDoc(raw, fallbackTs = 1797601200000) {
    const obj = (raw && typeof raw === 'object') ? raw : {};
    const ver = normalizeSystemVersionCode(obj.version || obj.uiVersion) || 'v2.5.4';
    const updatedAt = Math.max(0, Number(obj.updatedAt) || 0) || fallbackTs;
    const buildId = String(obj.buildId || '').trim().slice(0, 32) || `${getWitaCompactDate(updatedAt)}-1`;
    const note = String(obj.note || '').trim().slice(0, 160);
    return {
        version: ver,
        buildId,
        note,
        forceReload: Boolean(obj.forceReload),
        updatedAt,
        updatedAtWita: formatWitaDateTime(updatedAt)
    };
}

async function purgeSystemVersionEdgeCache() {
    HYBRID_MEM_STORE.delete(SYSTEM_VERSION_KEY);
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    if (!cache) return;
    await Promise.all([
        cache.delete(getHybridCacheReq(SYSTEM_VERSION_KEY)).catch(() => false),
        cache.delete(new Request(SYSTEM_VERSION_EDGE_CACHE_URL, { method: 'GET' })).catch(() => false)
    ]);
}

async function loadCanonicalSystemVersion(request, ctx, kv, bypassEdge = false) {
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    let stored = await kvGetJson(kv, SYSTEM_VERSION_KEY).catch(() => null);
    if ((!stored || typeof stored !== 'object' || !stored.version) && cache && !bypassEdge) {
        const cachedResp = await cache.match(new Request(SYSTEM_VERSION_EDGE_CACHE_URL, { method: 'GET' })).catch(() => null);
        if (cachedResp) {
            stored = await cachedResp.json().catch(() => null);
        }
    }
    if (stored && typeof stored === 'object' && normalizeSystemVersionCode(stored.version)) {
        return sanitizeSystemVersionDoc(stored);
    }

    // Seed awal dari ui-version.json statis HANYA jika backend belum punya data (tidak pernah menimpa backend yg lebih baru)
    const staticUi = await fetchGithubRawJson('ui-version.json').catch(() => null);
    if (staticUi && typeof staticUi === 'object' && normalizeSystemVersionCode(staticUi.version || staticUi.uiVersion)) {
        const seeded = sanitizeSystemVersionDoc({
            version: staticUi.version || staticUi.uiVersion,
            buildId: staticUi.buildId || `${getWitaCompactDate(Number(staticUi.updatedAt) || 1797601200000)}-1`,
            note: staticUi.note || '',
            forceReload: false,
            updatedAt: Number(staticUi.updatedAt) || 1797601200000
        });
        return seeded;
    }

    return sanitizeSystemVersionDoc({
        version: 'v2.5.4',
        buildId: '20261218-1',
        note: '',
        forceReload: false,
        updatedAt: 1797601200000
    });
}

async function saveCanonicalSystemVersion(kv, payload, now = Date.now()) {
    const rawVer = payload && (payload.version !== undefined ? payload.version : payload.uiVersion);
    const normalizedVer = normalizeSystemVersionCode(rawVer);
    if (!normalizedVer) {
        return { ok: false, error: 'Format versi tidak valid. Gunakan format semver mis. v2.5.4 (maks 16–24 karakter).' };
    }
    if (normalizedVer.length > 24) {
        return { ok: false, error: 'Nomor versi terlalu panjang.' };
    }

    const prev = await kvGetJson(kv, SYSTEM_VERSION_KEY).catch(() => null);
    const prevUpdatedAt = (prev && Number(prev.updatedAt)) ? Number(prev.updatedAt) : 0;
    const nextUpdatedAt = Math.max(now, prevUpdatedAt + 1);
    const customBuildId = String((payload && payload.buildId) || '').trim().replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 32);
    const nextBuildId = customBuildId || buildNextSystemBuildId(prev && prev.buildId, nextUpdatedAt);

    const nextDoc = {
        version: normalizedVer,
        buildId: nextBuildId,
        note: String((payload && payload.note) || '').trim().slice(0, 160),
        forceReload: Boolean(payload && payload.forceReload),
        updatedAt: nextUpdatedAt,
        updatedAtWita: formatWitaDateTime(nextUpdatedAt)
    };

    await purgeSystemVersionEdgeCache();
    await kv.setItem(SYSTEM_VERSION_KEY, JSON.stringify(nextDoc));
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    if (cache) {
        await cache.put(
            new Request(SYSTEM_VERSION_EDGE_CACHE_URL, { method: 'GET' }),
            new Response(JSON.stringify(nextDoc), {
                status: 200,
                headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=86400' }
            })
        ).catch(() => {});
    }
    return { ok: true, systemVersion: nextDoc };
}

/* ==========================================================================
   SISTEM EKONOMI TERTUTUP 1:1 ('economy:gold_vault') & MESIN MINT 24 JAM
   ========================================================================== */

function createDefaultGoldVault(now = Date.now()) {
    return {
        format: 'ALTA_ECONOMY_LEDGER_V17',
        universeTotalGold: UNIVERSE_TOTAL_GOLD,
        adminVaultGold: UNIVERSE_TOTAL_GOLD,
        towerPoolGold: 0,
        quizPoolGold: 0,
        destroyedGold: 0,
        pendingClaimsGold: 0,
        reconciliationArchiveGold: 0,
        shopStock: {},
        shopPrices: {},
        processedTxIds: [],
        recordedHash: '',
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
        format: 'ALTA_ECONOMY_LEDGER_V17',
        universeTotalGold: UNIVERSE_TOTAL_GOLD,
        adminVaultGold: Math.max(0, Math.floor(Number(raw.adminVaultGold) || 0)),
        towerPoolGold: Math.max(0, Math.floor(Number(raw.towerPoolGold) || 0)),
        quizPoolGold: Math.max(0, Math.floor(Number(raw.quizPoolGold) || 0)),
        destroyedGold: Math.max(0, Math.floor(Number(raw.destroyedGold) || 0)),
        pendingClaimsGold: Math.max(0, Math.floor(Number(raw.pendingClaimsGold) || 0)),
        reconciliationArchiveGold: Math.max(0, Math.floor(Number(raw.reconciliationArchiveGold) || 0)),
        shopStock: (raw.shopStock && typeof raw.shopStock === 'object' && !Array.isArray(raw.shopStock)) ? { ...raw.shopStock } : {},
        shopPrices: (raw.shopPrices && typeof raw.shopPrices === 'object' && !Array.isArray(raw.shopPrices)) ? { ...raw.shopPrices } : {},
        processedTxIds: Array.isArray(raw.processedTxIds) ? raw.processedTxIds.slice(-400) : [],
        recordedHash: typeof raw.recordedHash === 'string' ? raw.recordedHash : '',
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

async function computeVaultBucketsHash(vault, totalPlayerGold = 0, totalPvpEscrowGold = 0) {
    const payload = {
        universeTotalGold: UNIVERSE_TOTAL_GOLD,
        adminVaultGold: Math.max(0, Math.floor(Number(vault && vault.adminVaultGold) || 0)),
        towerPoolGold: Math.max(0, Math.floor(Number(vault && vault.towerPoolGold) || 0)),
        quizPoolGold: Math.max(0, Math.floor(Number(vault && vault.quizPoolGold) || 0)),
        totalPlayerGold: Math.max(0, Math.floor(Number(totalPlayerGold) || 0)),
        destroyedGold: Math.max(0, Math.floor(Number(vault && vault.destroyedGold) || 0)),
        pendingClaimsGold: Math.max(0, Math.floor(Number(vault && vault.pendingClaimsGold) || 0)),
        totalPvpEscrowGold: Math.max(0, Math.floor(Number(totalPvpEscrowGold) || 0)),
        reconciliationArchiveGold: Math.max(0, Math.floor(Number(vault && vault.reconciliationArchiveGold) || 0)),
        ledgerVersion: Math.max(1, parseInt(vault && vault.ledgerVersion, 10) || 1)
    };
    return await sha256Hex(`ALTA_VAULT_HASH_V17|${canonicalStringify(payload)}`);
}

async function sealVaultHash(kv, vault) {
    const [playerKeys, pvpKeys, arenaKeys] = await Promise.all([
        kvListAllKeys(kv, 'player:'),
        kvListAllKeys(kv, 'pvp:room:'),
        kvListAllKeys(kv, ARENA_ROOM_PREFIX)
    ]);
    let pGold = 0;
    let escGold = 0;
    await runPool(playerKeys, 12, async (k) => {
        const readRes = await readPlayerDocWithDiagnostics(kv, k, [k]);
        if (!readRes.ok) return;
        const goldRes = parseStrictPlayerGoldForAudit(readRes.doc);
        if (goldRes.ok) pGold += goldRes.gold;
    });
    await runPool(pvpKeys.concat(arenaKeys), 10, async (rk) => {
        const r = await kvGetJson(kv, rk).catch(() => null);
        if (r && typeof r === 'object' && !r.settled) {
            escGold += Math.max(0, Math.floor(Number(r.escrowGold) || 0));
        }
    });
    vault.recordedHash = await computeVaultBucketsHash(vault, pGold, escGold);
    return { totalPlayerGold: pGold, totalPvpEscrowGold: escGold, recordedHash: vault.recordedHash };
}

function hasProcessedTx(vault, txId) {
    if (!txId || !vault || !Array.isArray(vault.processedTxIds)) return false;
    return vault.processedTxIds.some(entry => (typeof entry === 'string' ? entry === txId : (entry && entry.txId === txId)));
}

function recordProcessedTx(vault, txId, meta = {}) {
    if (!txId || !vault) return;
    if (!Array.isArray(vault.processedTxIds)) vault.processedTxIds = [];
    vault.processedTxIds.push({ txId: String(txId).slice(0, 80), ts: Date.now(), ...meta });
    if (vault.processedTxIds.length > 400) {
        vault.processedTxIds = vault.processedTxIds.slice(-400);
    }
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
        await kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault));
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

function truncateAuditReason(val, maxLen = 96) {
    const clean = String(val === undefined || val === null ? '' : val).replace(/\s+/g, ' ').trim();
    return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

function unwrapPlayerDocForAudit(parsed) {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return parsed;
    const hasCoreFields =
        parsed.accountId !== undefined ||
        parsed.playerId !== undefined ||
        parsed.id !== undefined ||
        parsed.gold !== undefined ||
        (parsed.saveData && typeof parsed.saveData === 'object');
    if (hasCoreFields) return parsed;
    for (const wrapperKey of ['account', 'data', 'save']) {
        const inner = parsed[wrapperKey];
        if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
            if (
                inner.accountId !== undefined ||
                inner.playerId !== undefined ||
                inner.id !== undefined ||
                inner.gold !== undefined ||
                (inner.saveData && typeof inner.saveData === 'object')
            ) {
                return inner;
            }
        }
    }
    return parsed;
}

function parseStrictPlayerGoldForAudit(doc) {
    if (!doc || typeof doc !== 'object') {
        return { ok: false, code: 'INVALID_TYPE', reason: 'objek akun bukan JSON object' };
    }
    const sdPl = (doc.saveData && typeof doc.saveData === 'object' && doc.saveData.player && typeof doc.saveData.player === 'object')
        ? doc.saveData.player
        : null;
    const rawGold = doc.gold !== undefined && doc.gold !== null && doc.gold !== ''
        ? doc.gold
        : (sdPl && sdPl.gold !== undefined && sdPl.gold !== null && sdPl.gold !== '' ? sdPl.gold : 0);
    if (typeof rawGold === 'number') {
        if (!Number.isFinite(rawGold) || rawGold < 0) {
            return { ok: false, code: 'INVALID_GOLD', reason: `INVALID_GOLD: nilai tidak valid (${String(rawGold)})` };
        }
        return { ok: true, gold: Math.floor(rawGold) };
    }
    if (typeof rawGold === 'string') {
        const trimmed = rawGold.trim();
        if (!trimmed) return { ok: true, gold: 0 };
        const numeric = Number(trimmed);
        if (Number.isFinite(numeric) && numeric >= 0) {
            return { ok: true, gold: Math.floor(numeric) };
        }
        return { ok: false, code: 'INVALID_GOLD', reason: `INVALID_GOLD: string tidak valid ("${truncateAuditReason(trimmed, 24)}")` };
    }
    return { ok: false, code: 'INVALID_GOLD', reason: `INVALID_GOLD: tipe tidak valid (${typeof rawGold})` };
}

async function readPlayerDocWithDiagnostics(kv, canonicalKey, candidateKeys) {
    const tries = [];
    const seen = new Set();
    const pushTry = (k) => {
        const clean = String(k || '').trim();
        if (!clean || seen.has(clean)) return;
        seen.add(clean);
        tries.push(clean);
    };
    pushTry(canonicalKey);
    if (Array.isArray(candidateKeys)) candidateKeys.forEach(pushTry);
    const suffix = canonicalKey.startsWith('player:') ? canonicalKey.slice('player:'.length) : canonicalKey;
    const normId = normalizeAccountId(suffix);
    if (normId) {
        pushTry(`player:${normId}`);
        pushTry(`player:${normId.toLowerCase()}`);
    }

    let lastErr = null;
    let chosenKey = canonicalKey;
    let raw = null;
    for (const k of tries) {
        try {
            const val = await kv.getItem(k, 'text');
            if (val !== null && val !== undefined && val !== '') {
                raw = val;
                chosenKey = k;
                break;
            }
        } catch (err) {
            lastErr = err;
            chosenKey = k;
        }
    }
    if (raw === null || raw === undefined || raw === '') {
        if (lastErr) {
            return {
                ok: false,
                key: chosenKey,
                code: 'READ_ERROR',
                reason: `${lastErr.name || 'Error'}: ${truncateAuditReason(lastErr.message || String(lastErr), 64)}`
            };
        }
        return { ok: false, key: canonicalKey, code: 'KEY_NOT_FOUND', reason: 'KEY_NOT_FOUND (kosong di RAM & Edge Cache)' };
    }

    let parsed = raw;
    if (typeof parsed === 'string') {
        try {
            parsed = JSON.parse(parsed);
        } catch (err) {
            return {
                ok: false,
                key: chosenKey,
                code: 'BAD_JSON',
                reason: `BAD_JSON: ${truncateAuditReason(err && err.message ? err.message : String(err), 64)}`
            };
        }
        if (typeof parsed === 'string') {
            try {
                parsed = JSON.parse(parsed);
            } catch (err) {
                return {
                    ok: false,
                    key: chosenKey,
                    code: 'BAD_JSON',
                    reason: `BAD_JSON(double-encoded): ${truncateAuditReason(err && err.message ? err.message : String(err), 48)}`
                };
            }
        }
    }

    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        const typeLabel = parsed === null ? 'null' : (Array.isArray(parsed) ? 'array' : typeof parsed);
        return { ok: false, key: chosenKey, code: 'INVALID_TYPE', reason: `INVALID_TYPE:${typeLabel}` };
    }

    const doc = unwrapPlayerDocForAudit(parsed);
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
        return { ok: false, key: chosenKey, code: 'INVALID_TYPE', reason: 'INVALID_TYPE:unwrapped_non_object' };
    }
    return { ok: true, key: chosenKey, doc };
}

async function computeEconomyAudit(kv, vault) {
    let chainReadError = '';
    const [playerKeys, pvpKeys, arenaKeys, onlineState, playersIndexDoc, chainLedgerDoc] = await Promise.all([
        kvListAllKeys(kv, 'player:').catch(() => []),
        kvListAllKeys(kv, 'pvp:room:').catch(() => []),
        kvListAllKeys(kv, ARENA_ROOM_PREFIX).catch(() => []),
        readOnlineUsersCache(Date.now()).catch(() => ({ users: {} })),
        kvGetJson(kv, PLAYERS_INDEX_KEY).catch(() => null),
        kv.getItem(CHAIN_LEDGER_KEY, 'text')
            .then((txt) => {
                if (txt === null || txt === undefined || txt === '') return null;
                if (typeof txt !== 'string') return txt;
                return JSON.parse(txt);
            })
            .catch((err) => {
                chainReadError = `CHAIN_PARSE_ERROR: ${truncateAuditReason(err && err.message ? err.message : String(err), 48)}`;
                return null;
            })
    ]);
    const indexKeys = (playersIndexDoc && Array.isArray(playersIndexDoc.keys))
        ? playersIndexDoc.keys.filter(k => typeof k === 'string' && /^player:/i.test(k.trim()))
        : [];
    const onlineIds = (onlineState && onlineState.users && typeof onlineState.users === 'object')
        ? Object.keys(onlineState.users).map(normalizeAccountId).filter(isValidAccountId)
        : [];

    const canonicalKeyCandidates = new Map();
    const registerCandidateKey = (rawKey) => {
        const clean = String(rawKey || '').trim();
        if (!clean || !/^player:/i.test(clean)) return;
        const suffix = clean.slice('player:'.length);
        const normId = normalizeAccountId(suffix);
        const canonical = normId ? `player:${normId}` : `player:${suffix}`;
        if (!canonicalKeyCandidates.has(canonical)) canonicalKeyCandidates.set(canonical, []);
        const list = canonicalKeyCandidates.get(canonical);
        if (!list.includes(clean)) list.push(clean);
    };
    playerKeys.forEach(registerCandidateKey);
    indexKeys.forEach(registerCandidateKey);
    onlineIds.forEach(accId => registerCandidateKey(`player:${accId}`));

    const expectedKeys = Array.from(canonicalKeyCandidates.keys());
    const failedKeys = [];
    const failedReads = [];
    const recordFailedRead = (key, code, reason) => {
        missingPlayerReads++;
        if (failedKeys.length < 25) failedKeys.push(key);
        if (failedReads.length < 25) {
            failedReads.push({
                key: String(key || ''),
                code: String(code || 'READ_ERROR'),
                reason: truncateAuditReason(reason || code || 'READ_ERROR', 96)
            });
        }
    };

    let totalPlayerGold = 0;
    let totalPvpEscrowGold = 0;
    let activePvpRooms = 0;
    let missingPlayerReads = 0;
    const players = [];
    await runPool(expectedKeys, 12, async (k) => {
        try {
            const readRes = await readPlayerDocWithDiagnostics(kv, k, canonicalKeyCandidates.get(k));
            if (!readRes.ok) {
                recordFailedRead(readRes.key || k, readRes.code, readRes.reason);
                return;
            }
            const doc = readRes.doc;
            const rawAccId = doc.accountId || doc.playerId || doc.id || k.slice('player:'.length);
            const accId = normalizeAccountId(rawAccId);
            if (!isValidAccountId(accId)) {
                recordFailedRead(readRes.key || k, 'INVALID_ACCOUNT_ID', `INVALID_ACCOUNT_ID:${truncateAuditReason(rawAccId || 'kosong', 32)}`);
                return;
            }
            const goldRes = parseStrictPlayerGoldForAudit(doc);
            if (!goldRes.ok) {
                recordFailedRead(readRes.key || k, goldRes.code, goldRes.reason);
                return;
            }
            const gold = goldRes.gold;
            totalPlayerGold += gold;
            const sdPl = (doc.saveData && typeof doc.saveData === 'object' && doc.saveData.player && typeof doc.saveData.player === 'object')
                ? doc.saveData.player
                : {};
            players.push({
                accountId: accId,
                playerName: String(doc.playerName || sdPl.name || accId),
                level: Math.max(1, parseInt(doc.level || sdPl.level, 10) || 1),
                job: String(doc.job || sdPl.job || 'Adventurer'),
                unlockedFloor: Math.max(1, parseInt(doc.unlockedFloor || sdPl.unlockedFloor, 10) || 1),
                gold,
                rankTier: String(doc.rankTier || sdPl.rankTier || 'F').toUpperCase(),
                rankStars: Math.max(0, parseInt(doc.rankStars ?? sdPl.rankStars, 10) || 0),
                seasonEpoch: Math.max(1, parseInt(doc.seasonEpoch, 10) || 1),
                quizCurrentLevel: Math.max(1, parseInt(doc.quizCurrentLevel, 10) || 1),
                stateRevision: Math.max(0, parseInt(doc.stateRevision, 10) || 0),
                cheatFlagged: Boolean(doc.cheatFlagged),
                cheatReason: doc.cheatReason || '',
                cheatDestroyedGold: Math.max(0, parseInt(doc.cheatDestroyedGold, 10) || 0),
                suspendedUntil: Math.max(0, Number(doc.suspendedUntil) || 0),
                punishmentRevision: Math.max(0, parseInt(doc.punishmentRevision, 10) || 0),
                permissions: {
                    customMusicUnlocked: Boolean(doc.permissions && doc.permissions.customMusicUnlocked)
                },
                hasActiveKey: Boolean(doc.activeKey),
                activeKey: doc.activeKey || '',
                updatedAt: Number(doc.updatedAt) || 0
            });
        } catch (err) {
            recordFailedRead(k, 'READ_ERROR', `${(err && err.name) || 'Error'}: ${truncateAuditReason(err && err.message ? err.message : String(err), 64)}`);
        }
    });

    await runPool(pvpKeys.concat(arenaKeys), 10, async (pk) => {
        const rDoc = await kvGetJson(kv, pk).catch(() => null);
        if (!rDoc || typeof rDoc !== 'object' || rDoc.settled) return;
        const esc = Math.max(0, Math.floor(Number(rDoc.escrowGold) || 0));
        if (esc > 0) totalPvpEscrowGold += esc;
        if (rDoc.status === 'WAITING' || rDoc.status === 'ACTIVE') activePvpRooms++;
    });

    const quizPoolGold = Math.max(0, Math.floor(Number(vault.quizPoolGold) || 0));
    const pendingClaimsGold = Math.max(0, Math.floor(Number(vault.pendingClaimsGold) || 0));
    const reconciliationArchiveGold = Math.max(0, Math.floor(Number(vault.reconciliationArchiveGold) || 0));
    const adminVaultGold = Math.max(0, Math.floor(Number(vault.adminVaultGold) || 0));
    const towerPoolGold = Math.max(0, Math.floor(Number(vault.towerPoolGold) || 0));
    const destroyedGold = Math.max(0, Math.floor(Number(vault.destroyedGold) || 0));

    const calculatedTotal =
        adminVaultGold +
        towerPoolGold +
        quizPoolGold +
        totalPlayerGold +
        destroyedGold +
        pendingClaimsGold +
        totalPvpEscrowGold +
        reconciliationArchiveGold;

    const discrepancy = calculatedTotal - UNIVERSE_TOTAL_GOLD;
    const expectedPlayers = expectedKeys.length;
    const loadedPlayers = players.length;
    const rawChainFormat = (chainLedgerDoc && typeof chainLedgerDoc === 'object' && chainLedgerDoc.format)
        ? String(chainLedgerDoc.format).trim()
        : '';
    const isSupportedChainFormat = !rawChainFormat || rawChainFormat === 'ALTA_CHAIN_V17' || rawChainFormat === 'ALTA_CHAIN_V16' || rawChainFormat === 'ALTA_CHAIN_V15';
    const chainFormat = rawChainFormat || 'ALTA_CHAIN_V17';
    if (!isSupportedChainFormat && !chainReadError) {
        chainReadError = `CHAIN_MISMATCH: format tidak dikenal (${truncateAuditReason(rawChainFormat, 24)})`;
    }
    const chainBlocksCount = (chainLedgerDoc && Array.isArray(chainLedgerDoc.blocks))
        ? chainLedgerDoc.blocks.length
        : 0;
    const chainNote = chainReadError ? `${chainFormat}(${chainBlocksCount} blok; ${chainReadError})` : `${chainFormat}(${chainBlocksCount} blok)`;
    const sourceSummary = `mem=${playerKeys.length}, index=${indexKeys.length}, online=${onlineIds.length}, chain=${chainNote}`;
    const failedReasons = failedReads.map(f => `${f.key} => ${f.reason}`);

    // Guard ERROR_LOAD_LEDGER: 0 akun terdaftar (termuat 0/0, gagal baca 0, index 0) SAH apabila Brankas utuh 10.000.000 G.
    // ERROR_LOAD_LEDGER aktif jika gagal baca > 0, ada selisih jumlah antara index dan akun terbaca, atau Brankas < 10M tanpa akun terbaca.
    const vaultImpliesCirculatingPlayerGold = adminVaultGold < UNIVERSE_TOTAL_GOLD && discrepancy < 0 && loadedPlayers === 0;
    const hasIndexCountMismatch = indexKeys.length > 0 && loadedPlayers !== indexKeys.length;
    const auditError = (vaultImpliesCirculatingPlayerGold || missingPlayerReads > 0 || hasIndexCountMismatch)
        ? 'ERROR_LOAD_LEDGER'
        : '';

    const computedHash = await computeVaultBucketsHash(vault, totalPlayerGold, totalPvpEscrowGold);
    const recordedHash = String(vault.recordedHash || '').trim();
    const diffFields = [];
    if (discrepancy !== 0) {
        diffFields.push(`Selisih total 8-kantong: ${discrepancy > 0 ? '+' : ''}${discrepancy.toLocaleString('id-ID')} Gold`);
    }
    const reasonSummary = failedReasons.slice(0, 3).join(' | ');
    if (auditError) {
        diffFields.push(`ERROR_LOAD_LEDGER: termuat ${loadedPlayers}/${expectedPlayers} akun (gagal baca: ${missingPlayerReads}; ${reasonSummary ? `alasan: ${reasonSummary}; ` : ''}${sourceSummary})`);
    } else if (missingPlayerReads > 0) {
        diffFields.push(`Peringatan: ${missingPlayerReads} key pemain gagal dibaca (${loadedPlayers}/${expectedPlayers} termuat; ${reasonSummary ? `alasan: ${reasonSummary}; ` : ''}${sourceSummary})`);
    }
    let hashMatch = 'MATCH';
    if (!recordedHash) {
        hashMatch = 'MISMATCH';
        diffFields.push('recordedHash belum disegel (butuh sinkronisasi/rekonsiliasi v17)');
    } else if (!timingSafeEqualStr(recordedHash, computedHash)) {
        hashMatch = 'MISMATCH';
        diffFields.push('recordedHash !== computedHash (ada perubahan saldo/kantong di luar jalur tersegel)');
    }

    const auditOk = !auditError && discrepancy === 0;
    players.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return {
        universeTotalGold: UNIVERSE_TOTAL_GOLD,
        adminVaultGold,
        towerPoolGold,
        quizPoolGold,
        totalPlayerGold,
        destroyedGold,
        pendingClaimsGold,
        totalPvpEscrowGold,
        reconciliationArchiveGold,
        activePvpRooms,
        calculatedTotal,
        discrepancy,
        auditOk,
        auditError,
        ledgerLoadComplete: !auditError && missingPlayerReads === 0,
        loadedPlayers,
        expectedPlayers,
        missingPlayerReads,
        indexCount: indexKeys.length,
        onlineCount: onlineIds.length,
        failedKeys,
        failedReads,
        failedReasons,
        chainFormat,
        chainBlocksCount,
        chainReadError,
        sourceSummary,
        recordedHash,
        computedHash,
        hashMatch,
        diffFields,
        buckets: {
            brankasAdmin: adminVaultGold,
            menara: towerPoolGold,
            kuis: quizPoolGold,
            player: totalPlayerGold,
            musnah: destroyedGold,
            pendingKlaim: pendingClaimsGold,
            escrow: totalPvpEscrowGold,
            arsipRekonsiliasi: reconciliationArchiveGold
        },
        playerCount: loadedPlayers,
        players
    };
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
            saveData: { player: { name: cleanId, level: 1, gold: 0 } },
            createdAt: now
        };

    const realGoldDestroyed = getAuthoritativePlayerGold(playerDoc);
    const fakeGoldPurged = Math.max(0, Math.floor(Number(fakeReportedGold) || 0) - realGoldDestroyed);

    // 100% Gold asli pelaku dihancurkan permanen ke destroyedGold (TIDAK kembali ke adminVaultGold)
    vault.destroyedGold += realGoldDestroyed;
    vault.ledgerVersion += 1;
    vault.updatedAt = now;

    syncGoldIntoPlayerDoc(playerDoc, 0);
    playerDoc.cheatFlagged = true;
    playerDoc.cheatReason = String(reason || 'ANTI_CHEAT_MASTER_EXECUTION').slice(0, 120);
    playerDoc.cheatDetectedAt = now;
    playerDoc.cheatDestroyedGold = Math.max(0, parseInt(playerDoc.cheatDestroyedGold, 10) || 0) + realGoldDestroyed;
    playerDoc.forceCloudRestore = true;
    playerDoc.updatedAt = now;

    await Promise.all([
        kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault)),
        kv.setItem(`player:${cleanId}`, JSON.stringify(playerDoc)),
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

// Tahap 1 Anti-Cheat: CATAT insiden untuk tinjauan Admin di ⚖️ HUKUMAN (TIDAK auto-ban/auto-reset/musnah 100% Gold)
async function recordCheatIncident(kv, accountId, reason, reportedGold = 0, authGold = 0, now = Date.now()) {
    const cleanId = normalizeAccountId(accountId);
    const cleanReason = sanitizePlainText(reason || 'GOLD_SYNC_DISCREPANCY', 140);
    const rGold = Math.max(0, Math.floor(Number(reportedGold) || 0));
    const aGold = Math.max(0, Math.floor(Number(authGold) || 0));
    const incDoc = (await kvGetJson(kv, CHEAT_INCIDENTS_KEY).catch(() => null)) || { incidents: [], updatedAt: now };
    const list = Array.isArray(incDoc.incidents) ? incDoc.incidents : [];
    const entry = {
        incidentId: `INC_${now.toString(36).toUpperCase()}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        accountId: cleanId,
        reason: cleanReason,
        reportedGold: rGold,
        authGold: aGold,
        deltaGold: rGold - aGold,
        status: 'OPEN',
        createdAt: now,
        witaTime: formatWitaDateTime(now)
    };
    const nextDoc = {
        incidents: [entry].concat(list).slice(0, 120),
        updatedAt: now
    };
    await Promise.all([
        kv.setItem(CHEAT_INCIDENTS_KEY, JSON.stringify(nextDoc)),
        appendBugLogEntry(kv, {
            category: 'anti_cheat_incident_review',
            severity: 'medium',
            accountId: cleanId,
            message: `[Tahap 1 Anti-Cheat] Anomali terdeteksi pada ${cleanId}: ${cleanReason} (klaim=${rGold}, server=${aGold}). Menunggu putusan Admin di menu Hukuman.`,
            status: 'open'
        })
    ]);
    return entry;
}

function sanitizePunishmentPayload(raw = {}) {
    const src = (raw && typeof raw === 'object') ? raw : {};
    const seizeGoldAmount = Math.max(0, Math.floor(clampNumber(src.seizeGoldAmount, 0, UNIVERSE_TOTAL_GOLD, 0)));
    const seizeGoldTarget = src.seizeGoldTarget === 'destroyed' ? 'destroyed' : 'vault';
    const rawItems = Array.isArray(src.seizeItemIds)
        ? src.seizeItemIds
        : (typeof src.seizeItemIds === 'string' ? src.seizeItemIds.split(',').map(s => s.trim()).filter(Boolean) : []);
    const seizeItemIds = rawItems.slice(0, 20).map(s => sanitizePlainText(s, 64)).filter(Boolean);
    const seizeItemTarget = src.seizeItemTarget === 'shop_stock' ? 'shop_stock' : 'destroy';
    const rawDebuff = (src.timedDebuff && typeof src.timedDebuff === 'object') ? src.timedDebuff : {};
    const validStats = ['all_stats', 'atk', 'def', 'agi', 'int', 'vit', 'luk'];
    const debuffStat = sanitizePlainText(rawDebuff.stat || 'all_stats', 20).toLowerCase();
    const debuffPct = Math.round(clampNumber(rawDebuff.valuePct, -90, 100, 0));
    const debuffMins = Math.floor(clampNumber(rawDebuff.durationMinutes, 0, 43200, 0));
    const timedDebuff = (debuffPct !== 0 && debuffMins > 0) ? {
        label: sanitizePlainText(rawDebuff.label || (debuffPct < 0 ? 'Segel Penalti Admin' : 'Berkah Koreksi Admin'), 48),
        stat: validStats.includes(debuffStat) ? debuffStat : 'all_stats',
        valuePct: debuffPct,
        durationMinutes: debuffMins
    } : null;

    return {
        reason: sanitizePlainText(src.reason || 'Putusan Disiplin Admin ALTA', 180, 'Putusan Disiplin Admin ALTA'),
        seizeGoldAmount,
        seizeGoldTarget,
        seizeItemIds,
        seizeItemTarget,
        timedDebuff,
        revokeTickets: Boolean(src.revokeTickets),
        demoteRankTier: sanitizePlainText(String(src.demoteRankTier || '').toUpperCase(), 8),
        deductStars: Math.floor(clampNumber(src.deductStars, 0, 100, 0)),
        revokeTitles: Boolean(src.revokeTitles),
        resetJobToAdventurer: Boolean(src.resetJobToAdventurer),
        trimSpPercent: Math.round(clampNumber(src.trimSpPercent, 0, 100, 0)),
        revokeMusicVip: Boolean(src.revokeMusicVip),
        suspendMinutes: Math.floor(clampNumber(src.suspendMinutes, 0, 43200, 0)),
        clearCheatFlag: Boolean(src.clearCheatFlag),
        announceFeed: Boolean(src.announceFeed)
    };
}

function buildPunishmentDryRunPlan(playerDoc, vault, ecosystem, ticketsDoc, rawInput, now = Date.now()) {
    const params = sanitizePunishmentPayload(rawInput);
    const pGold = getAuthoritativePlayerGold(playerDoc);
    const seizedGold = Math.min(pGold, params.seizeGoldAmount);
    const goldAfter = Math.max(0, pGold - seizedGold);
    const sdPl = (playerDoc.saveData && playerDoc.saveData.player) ? playerDoc.saveData.player : {};

    const curTier = String(playerDoc.rankTier || sdPl.rankTier || 'F').toUpperCase();
    const curStars = Math.max(0, parseInt(playerDoc.rankStars ?? sdPl.rankStars, 10) || 0);
    const tiers = (ecosystem && ecosystem.rankConfig && Array.isArray(ecosystem.rankConfig.tiers))
        ? ecosystem.rankConfig.tiers
        : createDefaultEcosystemConfig().rankConfig.tiers;
    const validTierIds = new Set(tiers.map(t => String(t.id || '').trim().toUpperCase()));
    const targetRank = (params.demoteRankTier && validTierIds.has(params.demoteRankTier)) ? params.demoteRankTier : curTier;
    const starsAfter = Math.max(0, curStars - params.deductStars);

    const curJob = String(playerDoc.job || sdPl.job || 'Adventurer');
    const jobAfter = params.resetJobToAdventurer ? 'Adventurer' : curJob;

    const curTitle = String(sdPl.title || 'Petualang ALTA');
    const curTitles = Array.isArray(sdPl.titles) ? sdPl.titles.slice() : [];
    const titleAfter = params.revokeTitles ? 'Petualang ALTA' : curTitle;
    const titlesAfter = params.revokeTitles ? [] : curTitles;

    const curSp = Math.max(0, parseInt(sdPl.sp ?? sdPl.statPoints ?? playerDoc.sp, 10) || 0);
    const spRemoved = params.trimSpPercent > 0 ? Math.floor(curSp * (params.trimSpPercent / 100)) : 0;
    const spAfter = Math.max(0, curSp - spRemoved);

    const invArr = Array.isArray(sdPl.customInventory)
        ? sdPl.customInventory.concat(Array.isArray(sdPl.items) ? sdPl.items : [])
        : (Array.isArray(sdPl.items) ? sdPl.items : (Array.isArray(sdPl.inventory) ? sdPl.inventory : []));
    const matchedItems = [];
    if (params.seizeItemIds.length > 0 && Array.isArray(invArr)) {
        const wantSet = new Set(params.seizeItemIds.map(s => s.toLowerCase()));
        invArr.forEach(it => {
            if (!it) return;
            const idStr = typeof it === 'string' ? it : String(it.id || it.itemId || it.name || '');
            if (idStr && (wantSet.has(idStr.toLowerCase()) || wantSet.has(String(it.name || '').toLowerCase()))) {
                matchedItems.push(idStr);
            }
        });
    }

    const accId = normalizeAccountId(playerDoc.accountId);
    const activeTickets = (ticketsDoc && Array.isArray(ticketsDoc.tickets))
        ? ticketsDoc.tickets.filter(t => t && t.status === 'ASSIGNED' && normalizeAccountId(t.assignedAccountId) === accId)
        : [];
    const revokedTicketIds = params.revokeTickets ? activeTickets.map(t => t.ticketId) : [];

    const musicBefore = Boolean(playerDoc.permissions && playerDoc.permissions.customMusicUnlocked);
    const musicAfter = params.revokeMusicVip ? false : musicBefore;
    const suspendedUntilAfter = params.suspendMinutes > 0
        ? (now + params.suspendMinutes * 60000)
        : Math.max(0, Number(playerDoc.suspendedUntil) || 0);

    const sanctionsList = [];
    if (seizedGold > 0) {
        sanctionsList.push(`Sita ${seizedGold.toLocaleString('id-ID')} Gold → ${params.seizeGoldTarget === 'destroyed' ? 'Gold Musnah' : 'Brankas Admin'}`);
    }
    if (matchedItems.length > 0) {
        sanctionsList.push(`Sita ${matchedItems.length} item (${matchedItems.slice(0, 3).join(', ')}) → ${params.seizeItemTarget === 'shop_stock' ? 'Stok Toko' : 'Dimusnahkan'}`);
    }
    if (params.timedDebuff) {
        sanctionsList.push(`${params.timedDebuff.label}: ${params.timedDebuff.valuePct > 0 ? '+' : ''}${params.timedDebuff.valuePct}% ${params.timedDebuff.stat} (${params.timedDebuff.durationMinutes} mnt)`);
    }
    if (revokedTicketIds.length > 0) sanctionsList.push(`Tarik ${revokedTicketIds.length} Tiket Unik kembali ke Admin`);
    if (targetRank !== curTier || starsAfter !== curStars) sanctionsList.push(`Rank ${curTier} (${curStars}⭐) → ${targetRank} (${starsAfter}⭐)`);
    if (params.revokeTitles) sanctionsList.push(`Cabut Title Kustom`);
    if (params.resetJobToAdventurer && curJob !== 'Adventurer') sanctionsList.push(`Reset Job ${curJob} → Adventurer`);
    if (spRemoved > 0) sanctionsList.push(`Pangkas SP ${params.trimSpPercent}% (-${spRemoved} SP)`);
    if (params.revokeMusicVip && musicBefore) sanctionsList.push(`Cabut Izin VIP Musik MP3`);
    if (params.suspendMinutes > 0) sanctionsList.push(`Skorsing ${params.suspendMinutes} menit (s.d. ${formatWitaDateTime(suspendedUntilAfter)})`);
    if (params.clearCheatFlag && playerDoc.cheatFlagged) sanctionsList.push(`Bersihkan Flag Anti-Cheat`);

    return {
        params,
        accountId: accId,
        playerName: String(playerDoc.playerName || sdPl.name || accId),
        before: {
            gold: pGold,
            rankTier: curTier,
            rankStars: curStars,
            job: curJob,
            title: curTitle,
            titlesCount: curTitles.length,
            sp: curSp,
            inventoryCount: Array.isArray(invArr) ? invArr.length : 0,
            assignedTicketsCount: activeTickets.length,
            customMusicUnlocked: musicBefore,
            suspendedUntil: Number(playerDoc.suspendedUntil) || 0,
            adminVaultGold: vault.adminVaultGold,
            destroyedGold: vault.destroyedGold
        },
        after: {
            gold: goldAfter,
            seizedGold,
            rankTier: targetRank,
            rankStars: starsAfter,
            job: jobAfter,
            title: titleAfter,
            titlesCount: titlesAfter.length,
            sp: spAfter,
            spRemoved,
            seizedItems: matchedItems,
            revokedTicketIds,
            customMusicUnlocked: musicAfter,
            suspendedUntil: suspendedUntilAfter,
            suspendedUntilWita: suspendedUntilAfter > now ? formatWitaDateTime(suspendedUntilAfter) : '',
            adminVaultGold: params.seizeGoldTarget === 'vault' ? (vault.adminVaultGold + seizedGold) : vault.adminVaultGold,
            destroyedGold: params.seizeGoldTarget === 'destroyed' ? (vault.destroyedGold + seizedGold) : vault.destroyedGold
        },
        sanctionsList,
        witaTime: formatWitaDateTime(now)
    };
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
        await kv.setItem(TICKETS_VAULT_KEY, JSON.stringify(doc));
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

    // Normalisasi Gold korup (negatif / NaN / non-finite / tidak sinkron dengan saveData)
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

    // Normalisasi Level korup
    const rawLv = Number(doc.level ?? (doc.saveData && doc.saveData.player && doc.saveData.player.level) ?? 1);
    const cleanLv = (!Number.isFinite(rawLv) || rawLv < 1) ? 1 : Math.min(9999, Math.floor(rawLv));
    if (doc.level !== cleanLv) {
        doc.level = cleanLv;
        fixedFields.push('level');
    }
    if (doc.saveData && doc.saveData.player && doc.saveData.player.level !== cleanLv) {
        doc.saveData.player.level = cleanLv;
    }

    // Normalisasi Rank & Bintang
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
        // Promosi otomatis jika bintang menumpuk atau clamp jika di puncak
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

    // Normalisasi quizCurrentLevel, permissions, stateRevision (Auto-Heal v15.0.0 migration, tanpa hapus Gold/localStorage)
    if (!Number.isFinite(Number(doc.stateRevision))) {
        doc.stateRevision = 1;
        fixedFields.push('stateRevision(v15.0.0->v2.4)');
    }
    if (doc.saveData && doc.saveData.player && !Number.isFinite(Number(doc.saveData.player.goldSpent))) {
        doc.saveData.player.goldSpent = Math.max(0, Number(doc.saveData.player.stats && doc.saveData.player.stats.goldSpent) || 0);
        fixedFields.push('goldSpent');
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
        rule: 'AUTO_HEAL_V15_MIGRATION',
        fixedFields,
        before,
        after: {
            gold: doc.gold,
            rankTier: doc.rankTier,
            rankStars: doc.rankStars,
            level: doc.level,
            quizCurrentLevel: doc.quizCurrentLevel,
            stateRevision: doc.stateRevision
        },
        appliedAt: now
    };
}

/* ==========================================================================
   GOOGLE DRIVE KATALOG BRIDGE + PRESENCE + CHAT HELPERS (EXISTING PRESERVED)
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

/* ==========================================================================
   BLOCKCHAIN "RATA KANAN" V17 (AES-256-GCM + HMAC-SHA256 + BACKWARD COMPAT V16)
   ========================================================================== */

async function computeChainStateRoot(vault, ecosystem) {
    const summary = {
        v: vault ? vault.ledgerVersion : 1,
        a: vault ? vault.adminVaultGold : UNIVERSE_TOTAL_GOLD,
        t: vault ? vault.towerPoolGold : 0,
        q: vault ? (vault.quizPoolGold || 0) : 0,
        d: vault ? vault.destroyedGold : 0,
        pc: vault ? (vault.pendingClaimsGold || 0) : 0,
        ra: vault ? (vault.reconciliationArchiveGold || 0) : 0,
        e: ecosystem ? ecosystem.ecosystemVersion : 1,
        s: ecosystem ? ecosystem.seasonEpoch : 1
    };
    return await sha256Hex(`ALTA_STATE_ROOT_V17|${canonicalStringify(summary)}`);
}

async function loadChainLedger(store, now = Date.now()) {
    const raw = await kvGetJson(store, CHAIN_LEDGER_KEY).catch(() => null);
    if (raw && typeof raw === 'object' && Array.isArray(raw.blocks) && raw.blocks.length > 0) {
        return raw;
    }
    const genHash = await sha256Hex(`ALTA_CHAIN_GENESIS_V17|0`);
    return {
        format: 'ALTA_CHAIN_V17',
        zeroLeakPublic: true,
        timezone: WITA_TIMEZONE,
        chainLength: 1,
        updatedAt: now,
        updatedAtWita: formatWitaDateTime(now),
        blocks: [{
            index: 0,
            timestampMs: now,
            witaTimestamp: formatWitaDateTime(now),
            actionType: 'GENESIS',
            prevHash: '0'.repeat(64),
            stateRoot: '0'.repeat(64),
            hash: genHash,
            hmacSignature: '',
            encryptedPayload: null,
            publicSummary: {
                index: 0,
                witaTimestamp: formatWitaDateTime(now),
                actionType: 'GENESIS',
                prevHash: '0'.repeat(64),
                stateRoot: '0'.repeat(64),
                hash: genHash,
                status: 'TERSEGEL'
            }
        }]
    };
}

async function appendChainBlock(store, env, actionType, sensitiveDetails, vault, ecosystem, now = Date.now()) {
    const ledger = await loadChainLedger(store, now);
    const blocks = Array.isArray(ledger.blocks) ? ledger.blocks.slice() : [];
    const lastBlock = blocks[blocks.length - 1] || { index: -1, hash: '0'.repeat(64) };
    const nextIndex = (Number(lastBlock.index) || 0) + 1;
    const prevHash = String(lastBlock.hash || '0'.repeat(64));
    const witaTimestamp = formatWitaDateTime(now);
    const stateRoot = await computeChainStateRoot(vault, ecosystem);
    const seed = getStatelessSigningSeed(env);
    const txId = (sensitiveDetails && sensitiveDetails.txId) ? sanitizePlainText(sensitiveDetails.txId, 80) : '';
    const encryptedPayload = await encryptChainPayload({
        chainFormat: 'ALTA_CHAIN_V17',
        actionType: sanitizePlainText(actionType || 'AUDIT', 48),
        txId,
        witaTimestamp,
        timestampMs: now,
        details: sensitiveDetails || {}
    }, seed);
    const blockCore = `V17|${nextIndex}|${now}|${actionType}|${prevHash}|${stateRoot}|${encryptedPayload.ivB64u}.${encryptedPayload.ctB64u}`;
    const hash = await sha256Hex(blockCore);
    const hmacSignature = await hmacSha256Hex(seed, hash);
    const block = {
        index: nextIndex,
        chainFormat: 'ALTA_CHAIN_V17',
        timestampMs: now,
        witaTimestamp,
        actionType: sanitizePlainText(actionType || 'AUDIT', 48),
        txId,
        prevHash,
        stateRoot,
        hash,
        hmacSignature,
        encryptedPayload,
        publicSummary: {
            index: nextIndex,
            chainFormat: 'ALTA_CHAIN_V17',
            witaTimestamp,
            actionType: sanitizePlainText(actionType || 'AUDIT', 48),
            txId,
            prevHash,
            stateRoot,
            hash,
            status: 'TERSEGEL'
        }
    };
    const nextBlocks = blocks.concat([block]).slice(-250);
    const nextLedger = {
        format: 'ALTA_CHAIN_V17',
        compatibleFormats: ['ALTA_CHAIN_V16', 'ALTA_CHAIN_V17'],
        zeroLeakPublic: true,
        timezone: WITA_TIMEZONE,
        chainLength: nextBlocks.length,
        updatedAt: now,
        updatedAtWita: witaTimestamp,
        blocks: nextBlocks
    };
    await store.setItem(CHAIN_LEDGER_KEY, JSON.stringify(nextLedger));
    return { block, ledger: nextLedger };
}

function toZeroLeakPublicLedger(ledger) {
    const blocks = Array.isArray(ledger && ledger.blocks) ? ledger.blocks : [];
    return {
        format: (ledger && ledger.format) === 'ALTA_CHAIN_V16' ? 'ALTA_CHAIN_V17' : ((ledger && ledger.format) || 'ALTA_CHAIN_V17'),
        compatibleFormats: ['ALTA_CHAIN_V16', 'ALTA_CHAIN_V17'],
        zeroLeakPublic: true,
        timezone: WITA_TIMEZONE,
        chainLength: blocks.length,
        updatedAt: Number(ledger && ledger.updatedAt) || Date.now(),
        updatedAtWita: (ledger && ledger.updatedAtWita) || formatWitaDateTime(Date.now()),
        blocks: blocks.map(b => (b && b.publicSummary && typeof b.publicSummary === 'object' && !Array.isArray(b.publicSummary)) ? { ...b.publicSummary } : {
            index: Number(b && b.index) || 0,
            chainFormat: (b && b.chainFormat) || 'ALTA_CHAIN_V17',
            witaTimestamp: (b && b.witaTimestamp) || '-',
            actionType: (b && b.actionType) || 'AUDIT',
            txId: (b && b.txId) || '',
            prevHash: (b && b.prevHash) || '',
            stateRoot: (b && b.stateRoot) || '',
            hash: (b && b.hash) || '',
            publicSummary: (b && typeof b.publicSummary === 'string') ? b.publicSummary : '',
            status: 'TERSEGEL'
        })
    };
}

async function handleGetDriveCatalog(request, ctx, kv) {
    const reqUrl = new URL(request.url);
    const forceRefresh = reqUrl.searchParams.get('refresh') === '1';
    const allowedOrigin = getAllowedCorsOrigin(request);
    const catalogCorsHeaders = allowedOrigin
        ? {
            ...CACHEABLE_CATALOG_HEADERS,
            'Access-Control-Allow-Origin': allowedOrigin,
            'Access-Control-Allow-Credentials': 'true',
            'Vary': 'Origin'
        }
        : CACHEABLE_CATALOG_HEADERS;
    const { ecosystem } = await getValidatedEcosystem(request, ctx, kv, forceRefresh).catch(() => ({ ecosystem: null }));
    if (ecosystem && ecosystem.catalogMeta && ecosystem.catalogMeta.antiRespawnAll === true) {
        const emptyVer = Number(ecosystem.catalogMeta.catalogVersion) || Date.now();
        return jsonResponse({
            ok: true,
            configured: true,
            source: 'anti-respawn-empty',
            antiRespawnAll: true,
            catalogVersion: emptyVer,
            updatedAt: Number(ecosystem.catalogMeta.emptiedAt) || emptyVer,
            items: [],
            limitedShop: []
        }, 200, { 'X-Alta-Catalog-Version': String(emptyVer) }, request);
    }

    const ptr = await getCatalogDrivePointerCached(request, ctx, kv, forceRefresh);
    if (!ptr || !isValidDriveFileId(ptr.driveFileId)) {
        const repoCat = await kvGetJson(kv, 'catalog:repo').catch(() => null);
        if (repoCat && typeof repoCat === 'object') {
            const items = Array.isArray(repoCat) ? repoCat : (Array.isArray(repoCat.items) ? repoCat.items : []);
            const limitedShop = (!Array.isArray(repoCat) && Array.isArray(repoCat.limitedShop)) ? repoCat.limitedShop : [];
            const ver = Number(repoCat.catalogVersion || repoCat.updatedAt) || 1;
            return jsonResponse({
                ok: true,
                configured: true,
                source: 'github-repo-fallback',
                catalogVersion: ver,
                updatedAt: Number(repoCat.updatedAt) || ver,
                items,
                limitedShop
            }, 200, { 'X-Alta-Catalog-Version': String(ver) }, request);
        }
        return jsonResponse({
            ok: true,
            configured: false,
            source: 'empty-fallback',
            catalogVersion: 0,
            items: [],
            limitedShop: []
        }, 200, null, request);
    }

    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    const cacheReq = new Request(`${reqUrl.origin}/api/catalog`, { method: 'GET' });
    if (cache && !forceRefresh) {
        const cachedResp = await cache.match(cacheReq).catch(() => null);
        if (cachedResp) {
            const cachedVer = Number(cachedResp.headers.get('X-Alta-Catalog-Version') || 0);
            if (!ptr.catalogVersion || cachedVer === ptr.catalogVersion) {
                const headers = new Headers(cachedResp.headers);
                Object.entries(catalogCorsHeaders).forEach(([k, v]) => headers.set(k, v));
                headers.set('Content-Type', 'application/json; charset=utf-8');
                headers.set('X-Alta-Cache', 'HIT');
                headers.set('X-Alta-Catalog-Version', String(ptr.catalogVersion));
                return new Response(cachedResp.body, { status: cachedResp.status, headers });
            }
        }
    }

    const driveCatalog = await fetchCatalogJsonFromDrive(ptr.driveFileId);
    const effectiveVer = Number(ptr.catalogVersion) || Number(driveCatalog.catalogVersion) || Date.now();
    const isDriveEmpty = Boolean(driveCatalog.antiRespawnAll === true);
    const payload = {
        ok: true,
        configured: true,
        source: 'google-drive-edge',
        driveFileId: ptr.driveFileId,
        antiRespawnAll: isDriveEmpty,
        catalogVersion: effectiveVer,
        updatedAt: Number(driveCatalog.updatedAt) || Number(ptr.updatedAt) || effectiveVer,
        items: isDriveEmpty ? [] : (Array.isArray(driveCatalog.items) ? driveCatalog.items : []),
        limitedShop: isDriveEmpty ? [] : (Array.isArray(driveCatalog.limitedShop) ? driveCatalog.limitedShop : [])
    };

    const resp = new Response(JSON.stringify(payload), {
        status: 200,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            ...catalogCorsHeaders,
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
    await kv.setItem(`presence:${accountId}`, JSON.stringify(payload), { expirationTtl: 86400 });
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
            return new Response(null, { status: 204, headers: getCorsHeaders(request) });
        }

        const reqCorsHeaders = getCorsHeaders(request);
        const jsonResponse = (payload, status = 200, extraHeaders = null) => {
            const headers = {
                'Content-Type': 'application/json; charset=utf-8',
                ...reqCorsHeaders,
                ...(extraHeaders || {})
            };
            return new Response(JSON.stringify(payload), { status, headers });
        };
        const denyAuth = (auth) => jsonResponse(
            {
                ok: false,
                error: (auth && auth.error) || 'Otorisasi Admin diperlukan.',
                ...(auth && auth.clearCookie ? { sessionExpired: true } : {})
            },
            (auth && auth.status) || 401,
            (auth && auth.clearCookie) ? { 'Set-Cookie': clearMasterSessionCookie() } : null
        );

        try {
            const url = new URL(request.url);
            const path = url.pathname.replace(/\/+$/, '') || '/';
            const kv = getKvBinding(env, request, ctx);

            if (request.method === 'HEAD') {
                return new Response(null, {
                    status: 200,
                    headers: reqCorsHeaders
                });
            }

            if (path === '/status' || path === '/') {
                const [ptr, onlineState, sysVer] = await Promise.all([
                    getCatalogDrivePointerCached(request, ctx, kv).catch(() => null),
                    readOnlineUsersCache(Date.now()).catch(() => ({ onlineCount: 0 })),
                    loadCanonicalSystemVersion(request, ctx, kv).catch(() => sanitizeSystemVersionDoc(null))
                ]);
                const catVer = ptr ? (Number(ptr.catalogVersion) || 0) : 0;
                return jsonResponse({
                    ok: true,
                    service: 'alta-hybrid-backend',
                    storageMode: 'hybrid-github-drive-edge-0kv',
                    online: true,
                    zeroKv: true,
                    kvReads: 0,
                    kvWrites: 0,
                    kvBound: false,
                    defaultDriveClientId: PERMANENT_GDRIVE_CLIENT_ID,
                    onlineCount: onlineState.onlineCount || 0,
                    catalogVersion: catVer,
                    systemVersion: sysVer,
                    timestamp: Date.now()
                }, 200, catVer ? { 'X-Alta-Catalog-Version': String(catVer) } : null);
            }

            if ((path === '/system/version' || path === '/api/system/version') && request.method === 'GET') {
                const now = Date.now();
                const sysVer = await loadCanonicalSystemVersion(request, ctx, kv, true);
                return jsonResponse({
                    ok: true,
                    zeroKv: true,
                    ...sysVer,
                    serverTime: now
                }, 200);
            }

            if ((path === '/admin/system/version' || path === '/api/admin/system/version') && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const body = await request.json().catch(() => null);
                if (!body || typeof body !== 'object') {
                    return jsonResponse({ ok: false, error: 'Payload JSON versi sistem wajib valid.' }, 400);
                }
                const saved = await saveCanonicalSystemVersion(kv, body, Date.now());
                if (!saved.ok) {
                    return jsonResponse({ ok: false, error: saved.error }, 400);
                }
                return jsonResponse({
                    ok: true,
                    zeroKv: true,
                    saved: true,
                    ...saved.systemVersion,
                    systemVersion: saved.systemVersion,
                    serverTime: Date.now()
                }, 200);
            }
            // ---------- PENDAFTARAN, VERIFIKASI & ISOLASI AKUN UNIK PER-USER (playerId + playerSecret) ----------
            if (path === '/api/account/register' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const rawName = sanitizePlainText((body && body.name) || '', 24);
                if (!rawName || rawName.length < 2) {
                    return jsonResponse({ ok: false, error: 'Nama karakter minimal 2 karakter.' }, 400);
                }
                const rawJob = sanitizePlainText((body && body.job) || 'Warrior', 24);
                const job = ALLOWED_STARTER_JOBS.find(j => j.toLowerCase() === rawJob.toLowerCase()) || '';
                if (!job) {
                    return jsonResponse({ ok: false, error: `Job awal tidak valid. Pilih: ${ALLOWED_STARTER_JOBS.join(', ')}.` }, 400);
                }
                const allowedElements = ['Api', 'Air', 'Tanah', 'Angin', 'Petir', 'Es', 'Cahaya', 'Gelap'];
                const rawEl = sanitizePlainText((body && body.element) || 'Api', 16);
                const element = allowedElements.find(e => e.toLowerCase() === rawEl.toLowerCase()) || 'Api';

                // Pastikan anti-tabrakan ID unik (ALTA-XXXXXX) menggunakan crypto.getRandomValues
                let accId = '';
                const preferred = normalizeAccountId(body && body.preferredAccountId);
                if (preferred && isValidAccountId(preferred) && !isLegacyTemplateAccountId(preferred)) {
                    const exists = await kvGetJson(kv, `player:${preferred}`).catch(() => null);
                    if (!exists) accId = preferred;
                }
                for (let attempt = 0; !accId && attempt < 16; attempt++) {
                    const cand = generateUniqueAccountIdCandidate();
                    if (isLegacyTemplateAccountId(cand)) continue;
                    const exists = await kvGetJson(kv, `player:${cand}`).catch(() => null);
                    if (!exists) accId = cand;
                }
                if (!accId) {
                    return jsonResponse({ ok: false, error: 'Gagal membuat ID akun unik, silakan coba lagi.' }, 503);
                }

                // Token rahasia minimal 32 byte; server hanya menyimpan hash + salt
                const providedSecret = (body && typeof body.playerSecret === 'string') ? body.playerSecret.trim() : '';
                const usingProvidedSecret = isValidPlayerSecret(providedSecret);
                const plainSecret = usingProvidedSecret ? providedSecret : generateCryptoRandomBase64Url(32);
                const secretSalt = generateCryptoHex(16);
                const secretHash = await hashPlayerSecret(plainSecret, secretSalt);
                const now = Date.now();

                const cleanStarterSave = (body && body.starterSaveData && typeof body.starterSaveData === 'object')
                    ? JSON.parse(JSON.stringify(body.starterSaveData))
                    : {};
                if (!cleanStarterSave.player || typeof cleanStarterSave.player !== 'object') cleanStarterSave.player = {};
                cleanStarterSave.accountId = accId;
                cleanStarterSave.quizCurrentLevel = 1;
                cleanStarterSave.solvedQuizIds = [];
                cleanStarterSave.cheatFlagged = false;
                cleanStarterSave.stateRevision = 1;
                cleanStarterSave.player.name = rawName;
                cleanStarterSave.player.job = job;
                cleanStarterSave.player.element = element;
                cleanStarterSave.player.level = 1;
                cleanStarterSave.player.exp = 0;
                cleanStarterSave.player.gold = 0;
                cleanStarterSave.player.rankTier = 'F';
                cleanStarterSave.player.rankStars = 0;
                cleanStarterSave.player.unlockedFloor = 1;
                cleanStarterSave.player.highestFloor = 1;
                delete cleanStarterSave.playerSecret;
                delete cleanStarterSave.secretHash;
                delete cleanStarterSave.secretSalt;

                const playerDoc = {
                    accountId: accId,
                    playerName: rawName,
                    job,
                    element,
                    level: 1,
                    gold: 0,
                    rankTier: 'F',
                    rankStars: 0,
                    unlockedFloor: 1,
                    seasonEpoch: 1,
                    quizCurrentLevel: 1,
                    solvedQuizIds: [],
                    cheatFlagged: false,
                    stateRevision: 1,
                    secretSalt,
                    secretHash,
                    permissions: { customMusicUnlocked: false },
                    saveData: cleanStarterSave,
                    createdAt: now,
                    updatedAt: now
                };

                await kv.setItem(`player:${accId}`, JSON.stringify(playerDoc));
                await writeOnlineUserPing(ctx, { accountId: accId, playerName: rawName, level: 1, job, rankTier: 'F', online: true }, now).catch(() => {});
                await purgeHybridEdgeKeys(request, [`player:${accId}`]);

                // Perbarui segel ekonomi (saldo 0 G tidak mengubah total 10.000.000 G)
                const { vault } = await loadGoldVaultWithMintTick(kv, now);
                await sealVaultHash(kv, vault);
                await kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault), { skipGithubPush: true });

                return jsonResponse({
                    ok: true,
                    registered: true,
                    accountId: accId,
                    ...(usingProvidedSecret ? {} : { playerSecret: plainSecret }),
                    player: sanitizePlayerDocForClient(playerDoc),
                    serverTime: now
                }, 201);
            }

            if (path === '/api/account/verify' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId((body && (body.accountId || body.playerId)) || '');
                const pAuth = await verifyPlayerAuth(kv, env, request, accId, body, url, { disallowAdmin: true });
                if (!pAuth.ok) {
                    return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
                }
                const now = Date.now();
                await writeOnlineUserPing(ctx, {
                    accountId: accId,
                    playerName: pAuth.playerDoc.playerName || accId,
                    level: pAuth.playerDoc.level || 1,
                    job: pAuth.playerDoc.job || 'Warrior',
                    rankTier: pAuth.playerDoc.rankTier || 'F',
                    online: true
                }, now).catch(() => {});
                return jsonResponse({
                    ok: true,
                    verified: true,
                    accountId: accId,
                    player: sanitizePlayerDocForClient(pAuth.playerDoc),
                    serverTime: now
                }, 200);
            }

            if (path === '/api/account/profile' && request.method === 'GET') {
                const accId = normalizeAccountId(url.searchParams.get('accountId') || request.headers.get('X-Alta-Account-Id') || '');
                const pAuth = await verifyPlayerAuth(kv, env, request, accId, null, url);
                if (!pAuth.ok) {
                    return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
                }
                if (!pAuth.playerDoc) {
                    return jsonResponse({ ok: false, error: 'Akun tidak ditemukan.' }, 404);
                }
                return jsonResponse({
                    ok: true,
                    accountId: accId,
                    player: sanitizePlayerDocForClient(pAuth.playerDoc),
                    serverTime: Date.now()
                }, 200);
            }

            if (path === '/api/account/sync' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId((body && (body.accountId || body.playerId)) || request.headers.get('X-Alta-Account-Id') || '');
                const pAuth = await verifyPlayerAuth(kv, env, request, accId, body, url);
                if (!pAuth.ok) {
                    return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
                }
                const existing = pAuth.playerDoc;
                if (!existing) {
                    return jsonResponse({ ok: false, error: 'Akun tidak ditemukan.' }, 404);
                }
                const now = Date.now();
                const authGold = getAuthoritativePlayerGold(existing);
                const nextDoc = JSON.parse(JSON.stringify(existing));
                if (body && body.saveData && typeof body.saveData === 'object') {
                    const sd = JSON.parse(JSON.stringify(body.saveData));
                    delete sd.playerSecret;
                    delete sd.secretHash;
                    delete sd.secretSalt;
                    sd.accountId = accId;
                    nextDoc.saveData = sd;
                    if (sd.player && typeof sd.player === 'object') {
                        if (sd.player.name) nextDoc.playerName = sanitizePlainText(sd.player.name, 24) || nextDoc.playerName;
                        if (sd.player.job) nextDoc.job = sanitizePlainText(sd.player.job, 24) || nextDoc.job;
                        if (Number.isFinite(Number(sd.player.level))) nextDoc.level = Math.max(1, Math.min(120, parseInt(sd.player.level, 10) || 1));
                        if (Number.isFinite(Number(sd.player.unlockedFloor))) nextDoc.unlockedFloor = Math.max(1, parseInt(sd.player.unlockedFloor, 10) || 1);
                    }
                }
                syncGoldIntoPlayerDoc(nextDoc, authGold);
                nextDoc.secretSalt = existing.secretSalt;
                nextDoc.secretHash = existing.secretHash;
                nextDoc.cheatFlagged = Boolean(existing.cheatFlagged);
                nextDoc.permissions = existing.permissions || { customMusicUnlocked: false };
                nextDoc.stateRevision = Math.max(parseInt(existing.stateRevision, 10) || 0, parseInt(body && body.stateRevision, 10) || 0);
                nextDoc.updatedAt = now;
                await kv.setItem(`player:${accId}`, JSON.stringify(nextDoc));
                await purgeHybridEdgeKeys(request, [`player:${accId}`]);
                return jsonResponse({
                    ok: true,
                    synced: true,
                    accountId: accId,
                    gold: authGold,
                    player: sanitizePlayerDocForClient(nextDoc),
                    serverTime: now
                }, 200);
            }

            if (path === '/api/admin/purge-template' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const now = Date.now();
                const purgeRes = await purgeLegacyTemplateAccount(kv, ctx, env, now);
                const { vault } = await loadGoldVaultWithMintTick(kv, now);
                const afterAudit = await computeEconomyAudit(kv, vault);
                return jsonResponse({
                    ok: true,
                    ...purgeRes,
                    vault,
                    audit: afterAudit,
                    serverTime: now
                }, 200);
            }

            // ---------- INDIKATOR PLAYER ONLINE 0-KV (caches.default 5 MENIT) ----------
            if (path === '/api/online/ping' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                const pAuth = await verifyPlayerAuth(kv, env, request, accId, body, url);
                if (!pAuth.ok) {
                    return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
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

            if ((path === '/api/online/count' || path === '/online-count') && request.method === 'GET') {
                const now = Date.now();
                const [state, sysVer] = await Promise.all([
                    readOnlineUsersCache(now),
                    loadCanonicalSystemVersion(request, ctx, kv).catch(() => sanitizeSystemVersionDoc(null))
                ]);
                return jsonResponse({
                    ok: true,
                    zeroKv: true,
                    onlineCount: state.onlineCount,
                    users: state.onlineList,
                    systemVersion: sysVer,
                    serverTime: now
                }, 200);
            }

            // ---------- KEAMANAN KUNCI MASTER 3 LAPIS (0-KV + COOKIE 2 JAM HttpOnly;Secure;SameSite=None) ----------
            if (path === '/api/master/status' && request.method === 'GET') {
                const now = Date.now();
                const [cfg, keyfileCfg, webauthnCfg, session, lockout] = await Promise.all([
                    kvGetJson(kv, MASTER_KEY_CONFIG_KEY).catch(() => null),
                    kvGetJson(kv, MASTER_KEYFILE_CONFIG_KEY).catch(() => null),
                    kvGetJson(kv, MASTER_WEBAUTHN_CONFIG_KEY).catch(() => null),
                    verifyMasterSessionToken(request, kv, env),
                    getMasterLockoutState(request)
                ]);
                const isValid = Boolean(session && !session.expired);
                const extraHeaders = (session && session.expired) ? { 'Set-Cookie': clearMasterSessionCookie() } : null;
                return jsonResponse({
                    ok: true,
                    zeroKv: true,
                    configured: Boolean(cfg && cfg.keyHash),
                    keyfileConfigured: Boolean(keyfileCfg && keyfileCfg.secretHash),
                    webauthnConfigured: Boolean(webauthnCfg && webauthnCfg.credentialIdB64u && webauthnCfg.publicKeySpkiB64u),
                    version: Number(cfg && cfg.version) || 0,
                    updatedAt: Number(cfg && cfg.updatedAt) || 0,
                    sessionValid: isValid,
                    sessionExpired: Boolean(session && session.expired),
                    sessionExpiresAt: isValid ? Number(session.expiresAt) : 0,
                    sessionTtlSeconds: MASTER_SESSION_TTL_SEC,
                    authLayer: isValid ? (session.layer || 'master_key') : '',
                    locked: lockout.locked,
                    remainingLockoutMs: lockout.remainingMs || 0,
                    serverTime: now
                }, 200, extraHeaders);
            }

            if (path === '/api/master/logout' && request.method === 'POST') {
                const originCheck = validateAdminMutationOrigin(request);
                if (!originCheck.ok) return jsonResponse({ ok: false, error: originCheck.error }, 403);
                return jsonResponse({
                    ok: true,
                    loggedOut: true,
                    serverTime: Date.now()
                }, 200, { 'Set-Cookie': clearMasterSessionCookie() });
            }

            if (path === '/api/master/setup' && request.method === 'POST') {
                const originCheck = validateAdminMutationOrigin(request);
                if (!originCheck.ok) return jsonResponse({ ok: false, error: originCheck.error }, 403);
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
                await kv.setItem(MASTER_KEY_CONFIG_KEY, JSON.stringify(doc));
                const session = await createMasterSession(kv, now, env, 1, 'master_key');
                return jsonResponse({
                    ok: true,
                    zeroKv: true,
                    configured: true,
                    version: 1,
                    ...session,
                    serverTime: now
                }, 200, { 'Set-Cookie': buildMasterSessionCookie(session.sessionToken, MASTER_SESSION_TTL_SEC) });
            }

            if (path === '/api/master/unlock' && request.method === 'POST') {
                const originCheck = validateAdminMutationOrigin(request);
                if (!originCheck.ok) return jsonResponse({ ok: false, error: originCheck.error }, 403);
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
                let cfg = await kvGetJson(kv, MASTER_KEY_CONFIG_KEY).catch(() => null);
                const now = Date.now();
                if (!cfg || !cfg.keyHash) {
                    if (isValidMasterKeyFormat(candidate)) {
                        cfg = { keyHash: await sha256Hex(candidate), algorithm: 'SHA-256', version: 1, createdAt: now, updatedAt: now };
                        await kv.setItem(MASTER_KEY_CONFIG_KEY, JSON.stringify(cfg));
                    } else {
                        return jsonResponse({ ok: false, configured: false, error: 'Kunci Master belum dikonfigurasi. Lakukan setup awal terlebih dahulu.' }, 404);
                    }
                }
                const candidateHash = await sha256Hex(candidate);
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
                const session = await createMasterSession(kv, now, env, Number(cfg.version) || 1, 'master_key');
                return jsonResponse({
                    ok: true,
                    zeroKv: true,
                    unlocked: true,
                    version: Number(cfg.version) || 1,
                    ...session,
                    serverTime: now
                }, 200, { 'Set-Cookie': buildMasterSessionCookie(session.sessionToken, MASTER_SESSION_TTL_SEC) });
            }

            if (path === '/api/master/rotate' && request.method === 'POST') {
                const originCheck = validateAdminMutationOrigin(request);
                if (!originCheck.ok) return jsonResponse({ ok: false, error: originCheck.error }, 403);
                const body = await request.json().catch(() => null);
                const curKey = String((body && body.currentMasterKey) || '').trim();
                const newKey = String((body && (body.newMasterKey || body.masterKey)) || '').trim();
                if (!isValidMasterKeyFormat(newKey)) {
                    return jsonResponse({ ok: false, error: 'Format Kunci Master baru wajib ALTA-MASTER-XXXXXX.' }, 400);
                }
                const cfg = await kvGetJson(kv, MASTER_KEY_CONFIG_KEY).catch(() => null);
                const session = await verifyMasterSessionToken(request, kv, env);
                const staticAuth = checkStaticAdminSecret(request, env);
                let authorized = Boolean((session && !session.expired) || (staticAuth.configured && staticAuth.matched));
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
                await kv.setItem(MASTER_KEY_CONFIG_KEY, JSON.stringify({
                    keyHash: nextHash,
                    algorithm: 'SHA-256',
                    version: nextVersion,
                    createdAt: (cfg && cfg.createdAt) || now,
                    updatedAt: now
                }));
                const freshSession = await createMasterSession(kv, now, env, nextVersion, 'master_key');
                return jsonResponse({
                    ok: true,
                    zeroKv: true,
                    rotated: true,
                    version: nextVersion,
                    ...freshSession,
                    serverTime: now
                }, 200, { 'Set-Cookie': buildMasterSessionCookie(freshSession.sessionToken, MASTER_SESSION_TTL_SEC) });
            }

            // Lapis 2: File Kunci .alta-key (PBKDF2 + AES-256-GCM verifikasi 0-KV)
            if (path === '/api/master/keyfile/register' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const body = await request.json().catch(() => null);
                const keyId = sanitizePlainText((body && body.keyId) || '', 64);
                const proofHex = String((body && body.proofHex) || '').trim();
                if (!keyId || !/^[a-fA-F0-9]{32,128}$/.test(proofHex)) {
                    return jsonResponse({ ok: false, error: 'keyId dan proofHex SHA-256 file .alta-key tidak valid.' }, 400);
                }
                const now = Date.now();
                const secretHash = await sha256Hex(`${keyId}|${proofHex}`);
                await kv.setItem(MASTER_KEYFILE_CONFIG_KEY, JSON.stringify({
                    keyId,
                    secretHash,
                    algorithm: 'PBKDF2-SHA256+AES-256-GCM',
                    createdAt: now,
                    updatedAt: now
                }));
                return jsonResponse({ ok: true, keyfileConfigured: true, keyId, serverTime: now }, 200);
            }

            if (path === '/api/master/keyfile/verify' && request.method === 'POST') {
                const originCheck = validateAdminMutationOrigin(request);
                if (!originCheck.ok) return jsonResponse({ ok: false, error: originCheck.error }, 403);
                const lockout = await getMasterLockoutState(request);
                if (lockout.locked) {
                    return jsonResponse({
                        ok: false,
                        locked: true,
                        remainingLockoutMs: lockout.remainingMs,
                        error: 'Terlalu banyak percobaan gagal (5x). Terkunci 15 menit.'
                    }, 429);
                }
                const body = await request.json().catch(() => null);
                const keyId = sanitizePlainText((body && body.keyId) || '', 64);
                const proofHex = String((body && body.proofHex) || '').trim();
                const kfCfg = await kvGetJson(kv, MASTER_KEYFILE_CONFIG_KEY).catch(() => null);
                if (!kfCfg || !kfCfg.secretHash) {
                    return jsonResponse({ ok: false, error: 'File Kunci .alta-key belum didaftarkan di server.' }, 404);
                }
                const now = Date.now();
                const candidateHash = await sha256Hex(`${keyId}|${proofHex}`);
                if (!keyId || keyId !== kfCfg.keyId || !timingSafeEqualStr(candidateHash, kfCfg.secretHash)) {
                    const nextAttempts = lockout.attempts + 1;
                    const lockedUntil = nextAttempts >= MASTER_MAX_FAIL_ATTEMPTS ? (now + MASTER_LOCKOUT_MS) : 0;
                    await setMasterLockoutState(lockout.cacheKey, nextAttempts, lockedUntil);
                    return jsonResponse({
                        ok: false,
                        attemptsRemaining: Math.max(0, MASTER_MAX_FAIL_ATTEMPTS - nextAttempts),
                        error: 'File Kunci .alta-key atau passphrase dekripsi tidak cocok.'
                    }, lockedUntil > 0 ? 429 : 401);
                }
                await setMasterLockoutState(lockout.cacheKey, 0, 0);
                const masterCfg = await kvGetJson(kv, MASTER_KEY_CONFIG_KEY).catch(() => null);
                const session = await createMasterSession(kv, now, env, Number(masterCfg && masterCfg.version) || 1, 'keyfile_pbkdf2');
                return jsonResponse({
                    ok: true,
                    zeroKv: true,
                    unlocked: true,
                    authLayer: 'keyfile_pbkdf2',
                    ...session,
                    serverTime: now
                }, 200, { 'Set-Cookie': buildMasterSessionCookie(session.sessionToken, MASTER_SESSION_TTL_SEC) });
            }

            // Lapis 3: WebAuthn ES256 (ECDSA P-256 Public Key Only di Server, 0-KV)
            if (path === '/api/master/webauthn/options' && request.method === 'POST') {
                const originCheck = validateAdminMutationOrigin(request);
                if (!originCheck.ok) return jsonResponse({ ok: false, error: originCheck.error }, 403);
                const now = Date.now();
                const challengeB64u = b64UrlEncodeBytes(crypto.getRandomValues(new Uint8Array(32)));
                const challengePayload = { ch: challengeB64u, iat: now, exp: now + 300000 };
                const challengePayloadB64u = b64UrlEncodeBytes(new TextEncoder().encode(JSON.stringify(challengePayload)));
                const challengeSig = await hmacSha256Hex(getStatelessSigningSeed(env), `WEBAUTHN|${challengePayloadB64u}`);
                const waCfg = await kvGetJson(kv, MASTER_WEBAUTHN_CONFIG_KEY).catch(() => null);
                return jsonResponse({
                    ok: true,
                    challengeB64u,
                    challengeToken: `${challengePayloadB64u}.${challengeSig}`,
                    registeredCredentialId: (waCfg && waCfg.credentialIdB64u) || '',
                    serverTime: now
                }, 200);
            }

            if (path === '/api/master/webauthn/register' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const body = await request.json().catch(() => null);
                const credentialIdB64u = String((body && body.credentialIdB64u) || '').trim();
                const publicKeySpkiB64u = String((body && body.publicKeySpkiB64u) || '').trim();
                const label = sanitizePlainText((body && body.label) || 'Biometrik Admin', 64);
                if (!credentialIdB64u || !publicKeySpkiB64u) {
                    return jsonResponse({ ok: false, error: 'credentialIdB64u dan publicKeySpkiB64u wajib diisi.' }, 400);
                }
                // Validasi bahwa kunci publik valid ECDSA P-256 ES256 (HANYA public key yang disimpan)
                try {
                    const spkiBytes = b64UrlDecodeBytes(publicKeySpkiB64u);
                    await crypto.subtle.importKey('spki', spkiBytes, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
                } catch (_) {
                    return jsonResponse({ ok: false, error: 'Kunci publik WebAuthn bukan format SPKI ECDSA P-256 (ES256) yang valid.' }, 400);
                }
                const now = Date.now();
                await kv.setItem(MASTER_WEBAUTHN_CONFIG_KEY, JSON.stringify({
                    credentialIdB64u,
                    publicKeySpkiB64u,
                    algorithm: 'ES256',
                    label,
                    createdAt: now,
                    updatedAt: now
                }));
                return jsonResponse({ ok: true, webauthnConfigured: true, credentialIdB64u, label, serverTime: now }, 200);
            }

            if (path === '/api/master/webauthn/verify' && request.method === 'POST') {
                const originCheck = validateAdminMutationOrigin(request);
                if (!originCheck.ok) return jsonResponse({ ok: false, error: originCheck.error }, 403);
                const lockout = await getMasterLockoutState(request);
                if (lockout.locked) {
                    return jsonResponse({ ok: false, locked: true, remainingLockoutMs: lockout.remainingMs, error: 'Terkunci 15 menit.' }, 429);
                }
                const body = await request.json().catch(() => null);
                const waCfg = await kvGetJson(kv, MASTER_WEBAUTHN_CONFIG_KEY).catch(() => null);
                if (!waCfg || !waCfg.credentialIdB64u || !waCfg.publicKeySpkiB64u) {
                    return jsonResponse({ ok: false, error: 'Passkey / Biometrik WebAuthn belum didaftarkan di server.' }, 404);
                }
                const chToken = String((body && body.challengeToken) || '').trim();
                const dotIdx = chToken.indexOf('.');
                if (dotIdx <= 0) return jsonResponse({ ok: false, error: 'challengeToken WebAuthn tidak valid.' }, 400);
                const chPayloadB64u = chToken.slice(0, dotIdx);
                const chSig = chToken.slice(dotIdx + 1);
                const expectedChSig = await hmacSha256Hex(getStatelessSigningSeed(env), `WEBAUTHN|${chPayloadB64u}`);
                if (!timingSafeEqualStr(chSig, expectedChSig)) {
                    return jsonResponse({ ok: false, error: 'Tantangan WebAuthn gagal verifikasi HMAC.' }, 401);
                }
                const chDoc = JSON.parse(new TextDecoder().decode(b64UrlDecodeBytes(chPayloadB64u)));
                const now = Date.now();
                if (!chDoc || !chDoc.ch || now > Number(chDoc.exp)) {
                    return jsonResponse({ ok: false, error: 'Tantangan WebAuthn sudah kedaluwarsa.' }, 401);
                }

                const credId = String((body && body.credentialIdB64u) || '').trim();
                const authDataB64u = String((body && body.authenticatorDataB64u) || '').trim();
                const clientDataB64u = String((body && body.clientDataJSONB64u) || '').trim();
                const sigB64u = String((body && body.signatureB64u) || '').trim();
                if (credId !== waCfg.credentialIdB64u || !authDataB64u || !clientDataB64u || !sigB64u) {
                    return jsonResponse({ ok: false, error: 'Kredensial atau tanda tangan WebAuthn tidak lengkap.' }, 401);
                }

                let verified = false;
                try {
                    const clientDataBytes = b64UrlDecodeBytes(clientDataB64u);
                    const clientDataJson = JSON.parse(new TextDecoder().decode(clientDataBytes));
                    if (clientDataJson.type === 'webauthn.get' && clientDataJson.challenge === chDoc.ch) {
                        const authDataBytes = b64UrlDecodeBytes(authDataB64u);
                        const upFlag = (authDataBytes[32] & 0x01) !== 0;
                        if (upFlag) {
                            const clientHash = new Uint8Array(await crypto.subtle.digest('SHA-256', clientDataBytes));
                            const signedBuf = new Uint8Array(authDataBytes.length + clientHash.length);
                            signedBuf.set(authDataBytes, 0);
                            signedBuf.set(clientHash, authDataBytes.length);
                            const rawSig = derEcdsaToP1363(b64UrlDecodeBytes(sigB64u));
                            const pubKey = await crypto.subtle.importKey(
                                'spki',
                                b64UrlDecodeBytes(waCfg.publicKeySpkiB64u),
                                { name: 'ECDSA', namedCurve: 'P-256' },
                                false,
                                ['verify']
                            );
                            verified = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pubKey, rawSig, signedBuf);
                        }
                    }
                } catch (_) {
                    verified = false;
                }

                if (!verified) {
                    const nextAttempts = lockout.attempts + 1;
                    const lockedUntil = nextAttempts >= MASTER_MAX_FAIL_ATTEMPTS ? (now + MASTER_LOCKOUT_MS) : 0;
                    await setMasterLockoutState(lockout.cacheKey, nextAttempts, lockedUntil);
                    return jsonResponse({
                        ok: false,
                        attemptsRemaining: Math.max(0, MASTER_MAX_FAIL_ATTEMPTS - nextAttempts),
                        error: 'Verifikasi tanda tangan WebAuthn ES256 gagal.'
                    }, lockedUntil > 0 ? 429 : 401);
                }

                await setMasterLockoutState(lockout.cacheKey, 0, 0);
                const masterCfg = await kvGetJson(kv, MASTER_KEY_CONFIG_KEY).catch(() => null);
                const session = await createMasterSession(kv, now, env, Number(masterCfg && masterCfg.version) || 1, 'webauthn_es256');
                return jsonResponse({
                    ok: true,
                    zeroKv: true,
                    unlocked: true,
                    authLayer: 'webauthn_es256',
                    ...session,
                    serverTime: now
                }, 200, { 'Set-Cookie': buildMasterSessionCookie(session.sessionToken, MASTER_SESSION_TTL_SEC) });
            }

            // ---------- PUSAT KONFIGURASI EKOSISTEM & RANK DINAMIS ('config:ecosystem') ----------
            if (path === '/api/ecosystem' && request.method === 'GET') {
                const bypass = url.searchParams.get('refresh') === '1';
                const [{ ecosystem, cacheHit, rolledBack }, sysVer] = await Promise.all([
                    getValidatedEcosystem(request, ctx, kv, bypass),
                    loadCanonicalSystemVersion(request, ctx, kv).catch(() => sanitizeSystemVersionDoc(null))
                ]);
                const ecoVer = Number(ecosystem.ecosystemVersion) || 1;
                const allowedOrigin = getAllowedCorsOrigin(request);
                const ecoCors = allowedOrigin
                    ? {
                        ...CACHEABLE_ECOSYSTEM_HEADERS,
                        'Access-Control-Allow-Origin': allowedOrigin,
                        'Access-Control-Allow-Credentials': 'true',
                        'Vary': 'Origin'
                    }
                    : CACHEABLE_ECOSYSTEM_HEADERS;
                return new Response(JSON.stringify({
                    ok: true,
                    ecosystem,
                    systemVersion: sysVer,
                    rolledBack,
                    serverTime: Date.now()
                }), {
                    status: 200,
                    headers: {
                        'Content-Type': 'application/json; charset=utf-8',
                        ...ecoCors,
                        'X-Alta-Cache': cacheHit ? 'HIT' : 'MISS',
                        'X-Alta-Ecosystem-Version': String(ecoVer)
                    }
                });
            }

            if (path === '/api/ecosystem/save' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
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

            // ---------- EVENT & PESAN LIVE SERVER (WITA + MODIFIER + HADIAH 1:1) ----------
            if (path === '/api/events/publish' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const body = await request.json().catch(() => null);
                if (!body || typeof body !== 'object') {
                    return jsonResponse({ ok: false, error: 'Payload event wajib valid.' }, 400);
                }
                const now = Date.now();
                const action = String(body.action || 'save').toLowerCase();
                const rawId = String(body.id || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
                const evId = rawId || `EVT_${now.toString(36).toUpperCase()}`;

                const { ecosystem } = await getValidatedEcosystem(request, ctx, kv, true);
                const prevEvents = Array.isArray(ecosystem.events) ? ecosystem.events.slice() : [];

                if (action === 'delete') {
                    const nextEvents = prevEvents.filter(e => e && e.id !== evId);
                    await kv.removeItem(`event:${evId}`).catch(() => {});
                    const saved = await saveValidatedEcosystem(request, kv, { events: nextEvents }, now);
                    return jsonResponse({ ok: true, deleted: true, id: evId, ecosystem: saved.ecosystem, serverTime: now }, 200);
                }

                if (action === 'toggle') {
                    const existingIdx = prevEvents.findIndex(e => e && e.id === evId);
                    const legacyEv = await kvGetJson(kv, `event:${evId}`).catch(() => null);
                    const curEv = existingIdx >= 0 ? prevEvents[existingIdx] : legacyEv;
                    if (!curEv) return jsonResponse({ ok: false, error: 'Event tidak ditemukan.' }, 404);
                    const nextActive = body.active !== undefined ? Boolean(body.active) : !(curEv.active !== false);
                    const updatedEv = { ...curEv, id: evId, active: nextActive, updatedAt: now, witaUpdated: formatWitaDateTime(now) };
                    const nextEvents = existingIdx >= 0
                        ? prevEvents.map((e, i) => (i === existingIdx ? updatedEv : e))
                        : [updatedEv].concat(prevEvents);
                    const feedEntries = [{
                        id: `FEED_EVT_${evId}_${now.toString(36)}`,
                        category: 'EVENT',
                        title: `${nextActive ? 'Event Live Aktif' : 'Event Dinonaktifkan'}: ${updatedEv.title}`,
                        message: updatedEv.message || updatedEv.description || '-',
                        deltas: updatedEv.modifier ? [{
                            label: updatedEv.modifier.targetName || updatedEv.modifier.targetType,
                            oldVal: updatedEv.modifier.oldVal,
                            newVal: updatedEv.modifier.newVal,
                            trend: nextActive ? updatedEv.modifier.trend : 'INFO'
                        }] : [],
                        createdAt: now,
                        expiresAt: now + FEED_TTL_MS,
                        witaTime: formatWitaDateTime(now)
                    }];
                    const [, saved] = await Promise.all([
                        kv.setItem(`event:${evId}`, JSON.stringify(updatedEv)),
                        saveValidatedEcosystem(request, kv, { events: nextEvents, appendFeedEntries: feedEntries }, now)
                    ]);
                    return jsonResponse({ ok: true, event: updatedEv, ecosystem: saved.ecosystem, serverTime: now }, 200);
                }

                const title = sanitizePlainText(body.title || '', 100);
                if (!title) return jsonResponse({ ok: false, error: 'Judul event wajib diisi.' }, 400);
                const message = sanitizePlainText(body.message || body.description || '', 500);
                const rewardText = sanitizePlainText(body.rewardText || '', 160);
                const rewardGold = Math.max(0, Math.min(100000, Math.floor(Number(body.rewardGold) || 0)));
                const reserveSlots = Math.max(0, Math.min(500, Math.floor(Number(body.reserveSlots) || 0)));
                const rewardItemId = sanitizePlainText(body.rewardItemId || '', 64);
                const rewardBuffId = sanitizePlainText(body.rewardBuffId || '', 64);
                const startAt = Math.max(0, Math.floor(Number(body.startAt) || 0));
                const endAt = Math.max(0, Math.floor(Number(body.endAt) || 0));
                const active = body.active !== false;

                // Opsional: reservasi anggaran Gold hadiah 1:1 dari Brankas Admin -> Kas Menara & Kuis
                let fundedPoolGold = 0;
                if (rewardGold > 0 && reserveSlots > 0) {
                    const reserveNeed = rewardGold * reserveSlots;
                    const { vault } = await loadGoldVaultWithMintTick(kv, now);
                    if (vault.adminVaultGold < reserveNeed) {
                        return jsonResponse({
                            ok: false,
                            error: `Brankas Admin hanya memiliki ${vault.adminVaultGold} Gold (butuh ${reserveNeed} Gold untuk cadangan hadiah).`
                        }, 400);
                    }
                    vault.adminVaultGold -= reserveNeed;
                    vault.towerPoolGold += reserveNeed;
                    vault.ledgerVersion += 1;
                    vault.updatedAt = now;
                    await kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault));
                    fundedPoolGold = reserveNeed;
                }

                const sanitizedArr = sanitizeEcosystemLiveEvents([{
                    id: evId,
                    title,
                    message,
                    description: message,
                    rewardText,
                    rewardGold,
                    rewardItemId,
                    rewardBuffId,
                    startAt,
                    endAt,
                    active,
                    modifier: body.modifier || null,
                    updatedAt: now,
                    witaUpdated: formatWitaDateTime(now)
                }], now);
                const evDoc = sanitizedArr[0];
                const idx = prevEvents.findIndex(e => e && e.id === evId);
                const nextEvents = idx >= 0
                    ? prevEvents.map((e, i) => (i === idx ? evDoc : e))
                    : [evDoc].concat(prevEvents);

                const feedDeltas = [];
                if (evDoc.modifier) {
                    feedDeltas.push({
                        label: evDoc.modifier.targetName || evDoc.modifier.targetType,
                        oldVal: evDoc.modifier.oldVal,
                        newVal: evDoc.modifier.newVal,
                        deltaText: `${evDoc.modifier.deltaPct >= 0 ? '+' : ''}${evDoc.modifier.deltaPct}%`,
                        trend: evDoc.modifier.trend
                    });
                }
                const feedEntry = (body.announceToFeed !== false) ? [{
                    id: `FEED_EVT_${evId}_${now.toString(36)}`,
                    category: 'EVENT',
                    title: `${active ? '📣 Event Live' : 'Event Diperbarui'}: ${evDoc.title}`,
                    message: evDoc.message || evDoc.rewardText || 'Pengaturan Event Live Server diperbarui.',
                    deltas: feedDeltas,
                    createdAt: now,
                    expiresAt: now + FEED_TTL_MS,
                    witaTime: formatWitaDateTime(now)
                }] : [];

                const [, saved] = await Promise.all([
                    kv.setItem(`event:${evId}`, JSON.stringify(evDoc)),
                    saveValidatedEcosystem(request, kv, { events: nextEvents, appendFeedEntries: feedEntry }, now)
                ]);
                return jsonResponse({
                    ok: true,
                    event: evDoc,
                    fundedPoolGold,
                    ecosystem: saved.ecosystem,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/events/claim' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                const evId = sanitizePlainText(body && body.eventId, 64).toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
                if (!isValidAccountId(accId) || !evId) {
                    return jsonResponse({ ok: false, error: 'accountId dan eventId wajib valid.' }, 400);
                }
                const pAuth = await verifyPlayerAuth(kv, env, request, accId, body, url);
                if (!pAuth.ok) {
                    return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
                }
                const now = Date.now();
                const [{ ecosystem }, { vault }] = await Promise.all([
                    getValidatedEcosystem(request, ctx, kv),
                    loadGoldVaultWithMintTick(kv, now)
                ]);
                const playerDoc = pAuth.playerDoc;
                if (!playerDoc || typeof playerDoc !== 'object') {
                    return jsonResponse({ ok: false, error: 'Akun pemain belum terdaftar di server.' }, 404);
                }
                if (playerDoc.cheatFlagged) {
                    return jsonResponse({ ok: false, cheatFlagged: true, error: 'Akun ditandai anti-cheat.' }, 403);
                }
                const ev = (Array.isArray(ecosystem.events) ? ecosystem.events : []).find(e => e && e.id === evId);
                if (!ev || ev.active === false) {
                    return jsonResponse({ ok: false, error: 'Event sudah berakhir atau tidak aktif.' }, 404);
                }
                if (ev.startAt && now < ev.startAt) {
                    return jsonResponse({ ok: false, error: 'Event belum dimulai (Waktu Bali WITA).' }, 400);
                }
                if (ev.endAt && now > ev.endAt) {
                    return jsonResponse({ ok: false, error: 'Periode event telah berakhir (Waktu Bali WITA).' }, 400);
                }
                const claimed = Array.isArray(playerDoc.claimedEventIds) ? playerDoc.claimedEventIds : [];
                if (claimed.includes(evId)) {
                    return jsonResponse({ ok: false, alreadyClaimed: true, error: 'Hadiah event ini sudah diklaim sebelumnya.' }, 409);
                }
                const wantGold = Math.max(0, Math.floor(Number(ev.rewardGold) || 0));
                const awardedGold = (wantGold > 0 && vault.towerPoolGold > 0) ? Math.min(vault.towerPoolGold, wantGold) : 0;
                if (awardedGold > 0) {
                    vault.towerPoolGold -= awardedGold;
                    vault.ledgerVersion += 1;
                    vault.updatedAt = now;
                }
                const nextGold = syncGoldIntoPlayerDoc(playerDoc, getAuthoritativePlayerGold(playerDoc) + awardedGold);
                playerDoc.claimedEventIds = claimed.concat([evId]).slice(-200);
                playerDoc.updatedAt = now;
                const writes = [kv.setItem(`player:${accId}`, JSON.stringify(playerDoc))];
                if (awardedGold > 0) writes.push(kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault)));
                await Promise.all(writes);
                return jsonResponse({
                    ok: true,
                    claimed: true,
                    eventId: evId,
                    awardedGold,
                    rewardItemId: ev.rewardItemId || '',
                    rewardBuffId: ev.rewardBuffId || '',
                    gold: nextGold,
                    claimedEventIds: playerDoc.claimedEventIds,
                    towerPoolGold: vault.towerPoolGold,
                    serverTime: now
                }, 200);
            }

            // ---------- EKONOMI TERTUTUP 1:1, TOKO ATOMIK, MENARA/KUIS & MESIN MINT 24 JAM ----------
            if ((path === '/api/economy/status' || path === '/economy/vault') && request.method === 'GET') {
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
                if (!auth.ok) return denyAuth(auth);
                const now = Date.now();
                const hasLegacyInMem = HYBRID_MEM_STORE.has(`player:${LEGACY_TEMPLATE_ACCOUNT_ID}`);
                if (hasLegacyInMem) {
                    await purgeLegacyTemplateAccount(kv, ctx, env, now).catch(() => null);
                }
                const { vault, tickRes } = await loadGoldVaultWithMintTick(kv, now);
                const audit = await computeEconomyAudit(kv, vault);
                return jsonResponse({
                    ok: true,
                    zeroKv: true,
                    vault,
                    newlyMinted: tickRes.newlyMinted,
                    audit,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/economy/reconcile' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status || 401, auth.clearCookie ? { 'Set-Cookie': clearMasterSessionCookie() } : null);
                const now = Date.now();
                const { vault } = await loadGoldVaultWithMintTick(kv, now);
                const beforeAudit = await computeEconomyAudit(kv, vault);
                if (beforeAudit.auditError === 'ERROR_LOAD_LEDGER') {
                    const reasonDetail = Array.isArray(beforeAudit.failedReasons) && beforeAudit.failedReasons.length > 0
                        ? ` · alasan: ${beforeAudit.failedReasons.slice(0, 3).join(' | ')}`
                        : (beforeAudit.chainReadError ? ` · alasan: ${beforeAudit.chainReadError}` : '');
                    return jsonResponse({
                        ok: false,
                        auditError: 'ERROR_LOAD_LEDGER',
                        failedStep: 'compute_economy_audit',
                        loadedPlayers: beforeAudit.loadedPlayers,
                        expectedPlayers: beforeAudit.expectedPlayers,
                        missingPlayerReads: beforeAudit.missingPlayerReads,
                        indexCount: beforeAudit.indexCount,
                        onlineCount: beforeAudit.onlineCount,
                        failedKeys: beforeAudit.failedKeys,
                        failedReads: beforeAudit.failedReads,
                        failedReasons: beforeAudit.failedReasons,
                        chainFormat: beforeAudit.chainFormat,
                        chainBlocksCount: beforeAudit.chainBlocksCount,
                        chainReadError: beforeAudit.chainReadError || '',
                        sourceSummary: beforeAudit.sourceSummary,
                        error: `ERROR_LOAD_LEDGER: Daftar akun pemain belum termuat penuh (${beforeAudit.loadedPlayers}/${beforeAudit.expectedPlayers} akun, gagal baca: ${beforeAudit.missingPlayerReads}${reasonDetail}), rekonsiliasi dibatalkan demi mencegah kehilangan saldo.`
                    }, 409);
                }
                const disc = Number(beforeAudit.discrepancy) || 0;
                if (disc !== 0) {
                    if (disc > 0) {
                        let rem = disc;
                        const cutVault = Math.min(vault.adminVaultGold, rem);
                        vault.adminVaultGold -= cutVault;
                        rem -= cutVault;
                        if (rem > 0) {
                            const cutPool = Math.min(vault.towerPoolGold, rem);
                            vault.towerPoolGold -= cutPool;
                            rem -= cutPool;
                        }
                        if (rem > 0) {
                            vault.destroyedGold = Math.max(0, vault.destroyedGold - rem);
                        }
                    } else {
                        vault.adminVaultGold += Math.abs(disc);
                    }
                    if (!Array.isArray(vault.reconciliationLogs)) vault.reconciliationLogs = [];
                    vault.reconciliationLogs.unshift({
                        id: `REC_${now.toString(36).toUpperCase()}`,
                        deltaAdjusted: -disc,
                        previousDiscrepancy: disc,
                        witaTime: formatWitaDateTime(now),
                        reconciledAt: now
                    });
                    vault.reconciliationLogs = vault.reconciliationLogs.slice(0, 30);
                }
                vault.ledgerVersion += 1;
                vault.updatedAt = now;
                await sealVaultHash(kv, vault);
                await kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault));
                await purgeHybridEdgeKeys(request, [ECONOMY_VAULT_KEY]);
                const afterAudit = await computeEconomyAudit(kv, vault);
                const { ecosystem } = await getValidatedEcosystem(request, ctx, kv).catch(() => ({ ecosystem: null }));
                const sealed = await appendChainBlock(kv, env, 'RECONCILE_AUDIT', { previousDiscrepancy: disc, afterDiscrepancy: afterAudit.discrepancy, hashMatch: afterAudit.hashMatch }, vault, ecosystem, now).catch(() => null);
                return jsonResponse({
                    ok: true,
                    reconciled: true,
                    deltaAdjusted: -disc,
                    vault,
                    audit: afterAudit,
                    chainBlock: sealed ? sealed.block.publicSummary : null,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/economy/allocate-tower' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const body = await request.json().catch(() => null);
                const amount = Math.floor(Number(body && body.amount) || 0);
                const targetPool = String((body && body.targetPool) || 'tower').toLowerCase() === 'quiz' ? 'quizPoolGold' : 'towerPoolGold';
                if (!Number.isFinite(amount) || amount <= 0) {
                    return jsonResponse({ ok: false, error: 'Nominal alokasi Pool harus > 0 Gold.' }, 400);
                }
                const now = Date.now();
                const { vault } = await loadGoldVaultWithMintTick(kv, now);
                if (vault.adminVaultGold < amount) {
                    return jsonResponse({ ok: false, error: `Saldo Brankas Admin tidak mencukupi (tersedia ${vault.adminVaultGold} Gold).` }, 400);
                }
                vault.adminVaultGold -= amount;
                vault[targetPool] = Math.max(0, Math.floor(Number(vault[targetPool]) || 0)) + amount;
                vault.ledgerVersion += 1;
                vault.updatedAt = now;
                await sealVaultHash(kv, vault);
                await kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault));
                await purgeHybridEdgeKeys(request, [ECONOMY_VAULT_KEY]);
                return jsonResponse({ ok: true, allocated: amount, targetPool, vault, serverTime: now }, 200);
            }

            if (path === '/api/economy/stock' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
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
                await sealVaultHash(kv, vault);
                await kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault));
                await purgeHybridEdgeKeys(request, [ECONOMY_VAULT_KEY, `shop:item:${itemId}`]);
                return jsonResponse({ ok: true, itemId, stock: stockVal, vault, serverTime: now }, 200);
            }

            if (path === '/api/economy/grant' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                const amount = Math.floor(Number(body && body.amount) || 0);
                const txId = sanitizePlainText((body && body.txId) || '', 80);
                if (!isValidAccountId(accId) || !Number.isFinite(amount) || amount <= 0) {
                    return jsonResponse({ ok: false, error: 'accountId atau nominal grant Gold tidak valid.' }, 400);
                }
                const now = Date.now();
                const [{ vault }, existingPlayer, { ecosystem }] = await Promise.all([
                    loadGoldVaultWithMintTick(kv, now),
                    kvGetJson(kv, `player:${accId}`).catch(() => null),
                    getValidatedEcosystem(request, ctx, kv).catch(() => ({ ecosystem: null }))
                ]);
                if (txId && hasProcessedTx(vault, txId)) {
                    return jsonResponse({ ok: true, idempotentReplay: true, txId, accountId: accId, gold: getAuthoritativePlayerGold(existingPlayer), vault, serverTime: now }, 200);
                }
                if (vault.adminVaultGold < amount) {
                    return jsonResponse({ ok: false, error: `Brankas Admin hanya memiliki ${vault.adminVaultGold} Gold.` }, 400);
                }
                const playerDoc = (existingPlayer && typeof existingPlayer === 'object')
                    ? existingPlayer
                    : { accountId: accId, playerName: accId, level: 1, gold: 0, stateRevision: 1, saveData: { player: { name: accId, level: 1, gold: 0 } } };
                vault.adminVaultGold -= amount;
                vault.ledgerVersion += 1;
                vault.updatedAt = now;
                if (txId) recordProcessedTx(vault, txId, { action: 'GRANT', accId, amount });
                const nextGold = syncGoldIntoPlayerDoc(playerDoc, getAuthoritativePlayerGold(playerDoc) + amount);
                playerDoc.stateRevision = Math.max(0, parseInt(playerDoc.stateRevision, 10) || 0) + 1;
                playerDoc.updatedAt = now;
                await kv.setItem(`player:${accId}`, JSON.stringify(playerDoc));
                await sealVaultHash(kv, vault);
                await kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault));
                await purgeHybridEdgeKeys(request, [ECONOMY_VAULT_KEY, `player:${accId}`]);
                const sealed = await appendChainBlock(kv, env, 'ADMIN_GRANT_GOLD', { txId, accountId: accId, amount, stateRevision: playerDoc.stateRevision }, vault, ecosystem, now).catch(() => null);
                return jsonResponse({ ok: true, accountId: accId, granted: amount, gold: nextGold, stateRevision: playerDoc.stateRevision, vault, chainBlock: sealed ? sealed.block.publicSummary : null, serverTime: now }, 200);
            }

            if ((path === '/api/economy/shop-buy' || path === '/economy/shop/buy') && request.method === 'POST') {
                if (env && env.SHOP_DO && typeof env.SHOP_DO.idFromName === 'function') {
                    const doStub = env.SHOP_DO.get(env.SHOP_DO.idFromName('ALTA_GLOBAL_SHOP'));
                    return doStub.fetch(request);
                }

                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                const itemId = String((body && body.itemId) || '').trim();
                const qty = Math.max(1, Math.min(99, parseInt((body && (body.qty ?? body.quantity)) || 1, 10) || 1));
                const txId = sanitizePlainText((body && body.txId) || '', 80);
                if (!isValidAccountId(accId) || !itemId) {
                    return jsonResponse({ ok: false, error: 'accountId dan itemId wajib valid.' }, 400);
                }
                const pAuth = await verifyPlayerAuth(kv, env, request, accId, body, url);
                if (!pAuth.ok) {
                    return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
                }

                const MAX_CAS_RETRIES = 3;
                for (let attempt = 0; attempt < MAX_CAS_RETRIES; attempt++) {
                    const now = Date.now();
                    const [{ vault }, playerDoc, { ecosystem }, legacyShopItem, repoCatalog] = await Promise.all([
                        loadGoldVaultWithMintTick(kv, now),
                        kvGetJson(kv, `player:${accId}`).catch(() => null),
                        getValidatedEcosystem(request, ctx, kv),
                        kvGetJson(kv, `shop:item:${itemId}`).catch(() => null),
                        kvGetJson(kv, 'catalog:repo').catch(() => null)
                    ]);

                    if (!playerDoc || typeof playerDoc !== 'object') {
                        return jsonResponse({ ok: false, error: 'Akun pemain belum terdaftar di server.' }, 404);
                    }
                    if (playerDoc.cheatFlagged) {
                        return jsonResponse({ ok: false, cheatFlagged: true, error: 'Akun ditandai anti-cheat.' }, 403);
                    }
                    if (txId && hasProcessedTx(vault, txId)) {
                        const sdPlReplay = (playerDoc.saveData && playerDoc.saveData.player) || {};
                        return jsonResponse({
                            ok: true,
                            purchased: true,
                            idempotentReplay: true,
                            txId,
                            accountId: accId,
                            itemId,
                            quantity: qty,
                            gold: getAuthoritativePlayerGold(playerDoc),
                            goldSpent: Math.max(0, Number(sdPlReplay.goldSpent) || 0),
                            stateRevision: Math.max(0, parseInt(playerDoc.stateRevision, 10) || 0),
                            remainingStock: Math.max(0, Math.floor(Number(vault.shopStock[itemId]) || 0)),
                            vault,
                            serverTime: now
                        }, 200);
                    }

                    const expectedVersion = Number(vault.ledgerVersion) || 0;
                    const curStock = Math.max(0, Math.floor(Number(vault.shopStock[itemId]) || 0));
                    if (curStock <= 0 || curStock < qty) {
                        return jsonResponse({ ok: false, error: `Stok toko untuk ${itemId} habis (tersisa ${curStock}).`, vault }, 409);
                    }

                    const itemOverride = (ecosystem.itemsOverride && ecosystem.itemsOverride[itemId]) || null;
                    if (itemOverride && (itemOverride.active === false || itemOverride.deleted === true)) {
                        return jsonResponse({ ok: false, error: `Item ${itemId} sedang tidak dijual atau telah dihapus.` }, 404);
                    }
                    const repoItems = repoCatalog && Array.isArray(repoCatalog.items) ? repoCatalog.items : [];
                    const repoLimited = repoCatalog && Array.isArray(repoCatalog.limitedShop) ? repoCatalog.limitedShop : [];
                    const repoMatch = repoItems.find(x => x && x.id === itemId) || repoLimited.find(x => x && x.id === itemId) || null;
                    const itemMeta = { ...(repoMatch || {}), ...(legacyShopItem || {}), ...(itemOverride || {}), id: itemId };

                    const unitPrice = Math.floor(Number(
                        (itemOverride && itemOverride.price !== undefined) ? itemOverride.price
                            : (legacyShopItem && legacyShopItem.price !== undefined) ? legacyShopItem.price
                                : (vault.shopPrices && vault.shopPrices[itemId] !== undefined) ? vault.shopPrices[itemId]
                                    : (repoMatch && repoMatch.price !== undefined) ? repoMatch.price
                                        : (body && body.price)
                    ) || 0);
                    if (unitPrice <= 0) {
                        return jsonResponse({ ok: false, error: 'Harga item toko tidak valid.' }, 400);
                    }
                    if (body && body.clientPrice !== undefined && Math.floor(Number(body.clientPrice)) < unitPrice) {
                        await recordCheatIncident(kv, accId, `SHOP_PRICE_EXPLOIT:${itemId}(client=${body.clientPrice}<server=${unitPrice})`, 0, getAuthoritativePlayerGold(playerDoc), now);
                        return jsonResponse({ ok: false, cheatIncidentLogged: true, error: 'Harga item tidak cocok dengan server. Insiden dicatat untuk tinjauan Admin.' }, 403);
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

                    const freshCheckVault = await kvGetJson(kv, ECONOMY_VAULT_KEY).catch(() => null);
                    if (freshCheckVault && Number(freshCheckVault.ledgerVersion) !== expectedVersion) {
                        continue;
                    }

                    // 1:1 Double-Entry & Grant Item/Skill/Consumable ke saveData server-side
                    vault.shopStock[itemId] = curStock - qty;
                    vault.adminVaultGold += totalCost;
                    vault.ledgerVersion = expectedVersion + 1;
                    vault.updatedAt = now;
                    if (txId) recordProcessedTx(vault, txId, { action: 'SHOP_BUY', accId, itemId, qty, totalCost });

                    const nextPlayerGold = syncGoldIntoPlayerDoc(playerDoc, playerGold - totalCost);
                    if (!playerDoc.saveData || typeof playerDoc.saveData !== 'object') playerDoc.saveData = {};
                    if (!playerDoc.saveData.player || typeof playerDoc.saveData.player !== 'object') playerDoc.saveData.player = {};
                    const pl = playerDoc.saveData.player;
                    pl.goldSpent = Math.max(0, Number(pl.goldSpent) || 0) + totalCost;
                    if (pl.stats && typeof pl.stats === 'object') {
                        pl.stats.goldSpent = pl.goldSpent;
                    }
                    const catUpper = String(itemMeta.category || (body && body.category) || 'ITEM').toUpperCase();
                    if (catUpper === 'SKILL') {
                        if (!Array.isArray(pl.skills)) pl.skills = [];
                        if (!pl.skills.includes(itemId)) pl.skills.push(itemId);
                    } else if (catUpper === 'POTION' || catUpper === 'CONSUMABLE') {
                        if (!pl.consumables || typeof pl.consumables !== 'object') pl.consumables = {};
                        pl.consumables[itemId] = Math.max(0, parseInt(pl.consumables[itemId], 10) || 0) + qty;
                        if (!Array.isArray(pl.items)) pl.items = [];
                        for (let q = 0; q < qty; q++) pl.items.push(itemId);
                    } else {
                        if (!Array.isArray(pl.items)) pl.items = [];
                        for (let q = 0; q < qty; q++) pl.items.push(itemId);
                    }

                    playerDoc.stateRevision = Math.max(0, parseInt(playerDoc.stateRevision, 10) || 0) + 1;
                    playerDoc.updatedAt = now;

                    await kv.setItem(`player:${accId}`, JSON.stringify(playerDoc));
                    await sealVaultHash(kv, vault);
                    const extraWrites = [kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault))];
                    if (legacyShopItem && typeof legacyShopItem === 'object') {
                        extraWrites.push(kv.setItem(`shop:item:${itemId}`, JSON.stringify({ ...legacyShopItem, stock: vault.shopStock[itemId], updatedAt: now })));
                    }
                    await Promise.all(extraWrites);
                    await purgeHybridEdgeKeys(request, [ECONOMY_VAULT_KEY, `player:${accId}`, `shop:item:${itemId}`]);

                    const sealed = await appendChainBlock(kv, env, 'SHOP_BUY', {
                        txId,
                        accountId: accId,
                        itemId,
                        quantity: qty,
                        unitPrice,
                        totalCost,
                        stateRevision: playerDoc.stateRevision
                    }, vault, ecosystem, now).catch(() => null);

                    return jsonResponse({
                        ok: true,
                        purchased: true,
                        txId,
                        accountId: accId,
                        itemId,
                        grantedItem: itemMeta,
                        category: catUpper,
                        quantity: qty,
                        unitPrice,
                        totalCost,
                        remainingStock: vault.shopStock[itemId],
                        gold: nextPlayerGold,
                        goldSpent: pl.goldSpent,
                        stateRevision: playerDoc.stateRevision,
                        vault,
                        chainBlock: sealed ? sealed.block.publicSummary : null,
                        casAttempt: attempt + 1,
                        serverTime: now
                    }, 200);
                }
                return jsonResponse({
                    ok: false,
                    retryable: true,
                    error: 'Konflik transaksi serentak di Toko (CAS retry habis). Silakan coba klik beli lagi.'
                }, 409);
            }

            if (path === '/api/economy/shop-delete' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const body = await request.json().catch(() => null);
                const itemId = sanitizePlainText((body && body.itemId) || '', 80);
                if (!itemId) {
                    return jsonResponse({ ok: false, error: 'itemId wajib diisi untuk penghapusan permanen.' }, 400);
                }
                const now = Date.now();
                const [{ vault }, { ecosystem }] = await Promise.all([
                    loadGoldVaultWithMintTick(kv, now),
                    getValidatedEcosystem(request, ctx, kv)
                ]);
                delete vault.shopStock[itemId];
                delete vault.shopPrices[itemId];
                vault.ledgerVersion += 1;
                vault.updatedAt = now;

                const nextOverrides = { ...(ecosystem.itemsOverride || {}) };
                delete nextOverrides[itemId];

                const [savedEco] = await Promise.all([
                    saveValidatedEcosystem(request, kv, { itemsOverride: nextOverrides }, now),
                    kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault)),
                    kv.removeItem(`shop:item:${itemId}`).catch(() => {})
                ]);

                return jsonResponse({
                    ok: true,
                    deleted: true,
                    itemId,
                    vault,
                    ecosystem: savedEco && savedEco.ecosystem,
                    serverTime: now
                }, 200);
            }

            if ((path === '/api/economy/claim-reward' || path === '/api/tower/claim' || path === '/api/quiz/claim') && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                if (!isValidAccountId(accId)) {
                    return jsonResponse({ ok: false, error: 'Format accountId tidak valid.' }, 400);
                }
                const pAuth = await verifyPlayerAuth(kv, env, request, accId, body, url);
                if (!pAuth.ok) {
                    return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
                }
                const source = path === '/api/tower/claim' ? 'tower'
                    : path === '/api/quiz/claim' ? 'quiz'
                        : (String((body && body.source) || 'tower').toLowerCase() === 'quiz' ? 'quiz' : 'tower');

                const now = Date.now();
                const [{ vault }, { ecosystem }] = await Promise.all([
                    loadGoldVaultWithMintTick(kv, now),
                    getValidatedEcosystem(request, ctx, kv)
                ]);
                const playerDoc = pAuth.playerDoc;
                if (!playerDoc || typeof playerDoc !== 'object') {
                    return jsonResponse({ ok: false, error: 'Akun belum terdaftar di server.' }, 401);
                }

                if (playerDoc.cheatFlagged) {
                    return jsonResponse({ ok: false, cheatFlagged: true, gold: 0, error: 'Akun ditandai anti-cheat, klaim Gold ditolak.' }, 403);
                }

                const seasonSyncRes = applySeasonEpochSyncToPlayer(playerDoc, ecosystem);
                if (seasonSyncRes && seasonSyncRes.changed) {
                    playerDoc.updatedAt = now;
                }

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
                        await recordCheatIncident(kv, accId, `QUIZ_LEVEL_SKIP:${reqLevel}>${curQuizLv}`, Number(body && body.claimedGold) || 0, getAuthoritativePlayerGold(playerDoc), now);
                        return jsonResponse({ ok: false, cheatIncidentLogged: true, error: 'Progres level Kuis tidak sinkron dengan server. Insiden dicatat untuk tinjauan Admin.' }, 403);
                    }

                    const quizLevels = (ecosystem.quiz && Array.isArray(ecosystem.quiz.levels)) ? ecosystem.quiz.levels : [];
                    const quizCfg = quizLevels.find(q => String(q && (q.id || q.quizId) || '') === quizId || Number(q && q.level) === reqLevel) || null;
                    intendedGold = quizCfg ? Math.max(0, Math.floor(Number(quizCfg.rewardGold) || 0)) : Math.max(0, Math.min(500, Math.floor(Number(body && body.rewardGold) || 0)));
                    expReward = quizCfg ? Math.max(0, Math.floor(Number(quizCfg.rewardExp) || 0)) : Math.max(0, Math.floor(Number(body && body.expReward) || 0));
                    starReward = quizCfg ? Math.max(0, Math.floor(Number(quizCfg.starReward) || 1)) : Math.max(0, Math.floor(Number(body && body.starReward) || 1));

                    if (body && body.claimedGold !== undefined && Math.floor(Number(body.claimedGold)) > intendedGold) {
                        await recordCheatIncident(kv, accId, `QUIZ_GOLD_FORGERY:${quizId}(${body.claimedGold}>${intendedGold})`, Number(body.claimedGold), getAuthoritativePlayerGold(playerDoc), now);
                        return jsonResponse({ ok: false, cheatIncidentLogged: true, error: 'Nominal klaim hadiah Kuis melebihi konfigurasi server.' }, 403);
                    }

                    playerDoc.solvedQuizIds = solved.concat([quizId]).slice(-500);
                    playerDoc.quizCurrentLevel = curQuizLv + 1;
                } else {
                    const floor = Math.max(1, parseInt(body && body.floor, 10) || 1);
                    const reqTowerId = sanitizePlainText((body && body.towerId) || (ecosystem.tower && ecosystem.tower.activeTowerId) || 'main', 32);
                    const towerFloors = (ecosystem.tower && Array.isArray(ecosystem.tower.floors)) ? ecosystem.tower.floors : [];
                    const floorCfg = towerFloors.find(f => Number(f && f.floor) === floor && (String(f.towerId || 'main') === reqTowerId))
                        || towerFloors.find(f => Number(f && f.floor) === floor)
                        || null;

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
                        await recordCheatIncident(kv, accId, `TOWER_GOLD_FORGERY:F${floor}(${body.claimedGold}>${intendedGold})`, Number(body.claimedGold), getAuthoritativePlayerGold(playerDoc), now);
                        return jsonResponse({ ok: false, cheatIncidentLogged: true, error: 'Nominal klaim hadiah Menara melebihi konfigurasi server.' }, 403);
                    }
                }

                // Potong langsung dari towerPoolGold; jika <= 0 maka tetap dapat EXP & Bintang dengan 0 Gold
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
                playerDoc.stateRevision = Math.max(0, parseInt(playerDoc.stateRevision, 10) || 0) + 1;
                playerDoc.updatedAt = now;

                await kv.setItem(`player:${accId}`, JSON.stringify(playerDoc));
                if (actualGold > 0) {
                    await sealVaultHash(kv, vault);
                    await kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault));
                }
                await purgeHybridEdgeKeys(request, [ECONOMY_VAULT_KEY, `player:${accId}`]);

                return jsonResponse({
                    ok: true,
                    source,
                    accountId: accId,
                    awardedGold: actualGold,
                    poolDepleted: vault.towerPoolGold <= 0,
                    awardedExp: expReward,
                    awardedStars: starReward,
                    gold: nextPlayerGold,
                    stateRevision: playerDoc.stateRevision,
                    rankTier: playerDoc.rankTier || 'F',
                    rankStars: playerDoc.rankStars || 0,
                    quizCurrentLevel: playerDoc.quizCurrentLevel || 1,
                    towerPoolGold: vault.towerPoolGold,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/economy/punish' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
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

            // ---------- MODUL ⚖️ HUKUMAN BERTINGKAT (LOOKUP, DRY-RUN PREVIEW, EXECUTE + SNAPSHOT, PARDON/UNDO, AUDIT) ----------
            if (path === '/api/admin/punish/lookup' && request.method === 'GET') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const accId = normalizeAccountId(url.searchParams.get('accountId'));
                if (!isValidAccountId(accId)) {
                    return jsonResponse({ ok: false, error: 'Format accountId tidak valid (contoh: ALTA-XXXXXX).' }, 400);
                }
                const now = Date.now();
                const [playerDoc, ticketsRes, incDoc] = await Promise.all([
                    kvGetJson(kv, `player:${accId}`).catch(() => null),
                    loadTicketsWithExpirySweep(kv, now),
                    kvGetJson(kv, CHEAT_INCIDENTS_KEY).catch(() => null)
                ]);
                if (!playerDoc || typeof playerDoc !== 'object') {
                    return jsonResponse({ ok: false, error: `Akun ${accId} belum terdaftar di server.` }, 404);
                }
                const sdPl = (playerDoc.saveData && playerDoc.saveData.player) ? playerDoc.saveData.player : {};
                const invArr = Array.isArray(sdPl.customInventory)
                    ? sdPl.customInventory.concat(Array.isArray(sdPl.items) ? sdPl.items : [])
                    : (Array.isArray(sdPl.items) ? sdPl.items : (Array.isArray(sdPl.inventory) ? sdPl.inventory : []));
                const assignedTickets = ticketsRes.doc.tickets.filter(t => t && t.status === 'ASSIGNED' && normalizeAccountId(t.assignedAccountId) === accId);
                const incidents = (incDoc && Array.isArray(incDoc.incidents) ? incDoc.incidents : []).filter(i => i && normalizeAccountId(i.accountId) === accId);
                return jsonResponse({
                    ok: true,
                    player: {
                        accountId: accId,
                        playerName: String(playerDoc.playerName || sdPl.name || accId),
                        gold: getAuthoritativePlayerGold(playerDoc),
                        level: Math.max(1, parseInt(playerDoc.level || sdPl.level, 10) || 1),
                        job: String(playerDoc.job || sdPl.job || 'Adventurer'),
                        rankTier: String(playerDoc.rankTier || sdPl.rankTier || 'F').toUpperCase(),
                        rankStars: Math.max(0, parseInt(playerDoc.rankStars ?? sdPl.rankStars, 10) || 0),
                        title: String(sdPl.title || 'Petualang ALTA'),
                        titlesCount: Array.isArray(sdPl.titles) ? sdPl.titles.length : 0,
                        sp: Math.max(0, parseInt(sdPl.sp ?? sdPl.statPoints ?? playerDoc.sp, 10) || 0),
                        inventoryItems: invArr.slice(0, 40).map(it => typeof it === 'string' ? it : String((it && (it.id || it.itemId || it.name)) || '')).filter(Boolean),
                        assignedTicketsCount: assignedTickets.length,
                        customMusicUnlocked: Boolean(playerDoc.permissions && playerDoc.permissions.customMusicUnlocked),
                        suspendedUntil: Math.max(0, Number(playerDoc.suspendedUntil) || 0),
                        suspendedUntilWita: (Number(playerDoc.suspendedUntil) || 0) > now ? formatWitaDateTime(playerDoc.suspendedUntil) : '',
                        adminDebuffs: Array.isArray(playerDoc.adminDebuffs) ? playerDoc.adminDebuffs.filter(d => d && (!d.expiresAt || d.expiresAt > now)) : [],
                        cheatFlagged: Boolean(playerDoc.cheatFlagged),
                        cheatReason: playerDoc.cheatReason || '',
                        punishmentRevision: Math.max(0, parseInt(playerDoc.punishmentRevision, 10) || 0),
                        lastPunishmentNotice: playerDoc.lastPunishmentNotice || null
                    },
                    incidents,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/admin/punish/audit' && request.method === 'GET') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const now = Date.now();
                const [auditDoc, incDoc] = await Promise.all([
                    kvGetJson(kv, PUNISHMENT_AUDIT_KEY).catch(() => null),
                    kvGetJson(kv, CHEAT_INCIDENTS_KEY).catch(() => null)
                ]);
                return jsonResponse({
                    ok: true,
                    cases: (auditDoc && Array.isArray(auditDoc.cases)) ? auditDoc.cases : [],
                    incidents: (incDoc && Array.isArray(incDoc.incidents)) ? incDoc.incidents : [],
                    witaTime: formatWitaDateTime(now),
                    serverTime: now
                }, 200);
            }

            if (path === '/api/admin/punish/preview' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                if (!isValidAccountId(accId)) {
                    return jsonResponse({ ok: false, error: 'accountId target wajib valid.' }, 400);
                }
                const now = Date.now();
                const [playerDoc, { vault }, { ecosystem }, { doc: ticketsDoc }] = await Promise.all([
                    kvGetJson(kv, `player:${accId}`).catch(() => null),
                    loadGoldVaultWithMintTick(kv, now),
                    getValidatedEcosystem(request, ctx, kv),
                    loadTicketsWithExpirySweep(kv, now)
                ]);
                if (!playerDoc || typeof playerDoc !== 'object') {
                    return jsonResponse({ ok: false, error: `Akun ${accId} tidak ditemukan di server.` }, 404);
                }
                const plan = buildPunishmentDryRunPlan(playerDoc, vault, ecosystem, ticketsDoc, body || {}, now);
                return jsonResponse({ ok: true, dryRun: true, plan, serverTime: now }, 200);
            }

            if (path === '/api/admin/punish/execute' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const body = await request.json().catch(() => null);
                if (String((body && body.confirmText) || '').trim().toUpperCase() !== 'EKSEKUSI HUKUMAN') {
                    return jsonResponse({ ok: false, error: 'Konfirmasi ketik wajib persis "EKSEKUSI HUKUMAN".' }, 400);
                }
                const accId = normalizeAccountId(body && body.accountId);
                if (!isValidAccountId(accId)) {
                    return jsonResponse({ ok: false, error: 'accountId target wajib valid.' }, 400);
                }
                const now = Date.now();
                const [playerDoc, { vault }, { ecosystem }, { doc: ticketsDoc }, auditRaw, incRaw] = await Promise.all([
                    kvGetJson(kv, `player:${accId}`).catch(() => null),
                    loadGoldVaultWithMintTick(kv, now),
                    getValidatedEcosystem(request, ctx, kv),
                    loadTicketsWithExpirySweep(kv, now),
                    kvGetJson(kv, PUNISHMENT_AUDIT_KEY).catch(() => null),
                    kvGetJson(kv, CHEAT_INCIDENTS_KEY).catch(() => null)
                ]);
                if (!playerDoc || typeof playerDoc !== 'object') {
                    return jsonResponse({ ok: false, error: `Akun ${accId} tidak ditemukan di server.` }, 404);
                }
                const plan = buildPunishmentDryRunPlan(playerDoc, vault, ecosystem, ticketsDoc, body || {}, now);
                if (!plan.sanctionsList.length) {
                    return jsonResponse({ ok: false, error: 'Pilih minimal satu sanksi sebelum mengeksekusi hukuman.' }, 400);
                }

                const caseId = `PUN_${now.toString(36).toUpperCase()}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
                const backupKey = `backup:punish_${caseId}`;
                const sdPl = (playerDoc.saveData && playerDoc.saveData.player && typeof playerDoc.saveData.player === 'object')
                    ? playerDoc.saveData.player
                    : {};
                if (!playerDoc.saveData || typeof playerDoc.saveData !== 'object') playerDoc.saveData = {};
                playerDoc.saveData.player = sdPl;

                const invSource = Array.isArray(sdPl.inventory) ? sdPl.inventory : (Array.isArray(sdPl.items) ? sdPl.items : []);
                const snapshot = {
                    caseId,
                    accountId: accId,
                    createdAt: now,
                    witaTime: formatWitaDateTime(now),
                    seizedGold: plan.after.seizedGold,
                    seizeGoldTarget: plan.params.seizeGoldTarget,
                    seizeItemTarget: plan.params.seizeItemTarget,
                    seizedItemEntries: [],
                    revokedTicketIds: plan.after.revokedTicketIds.slice(),
                    playerBefore: {
                        gold: getAuthoritativePlayerGold(playerDoc),
                        rankTier: String(playerDoc.rankTier || sdPl.rankTier || 'F').toUpperCase(),
                        rankStars: Math.max(0, parseInt(playerDoc.rankStars ?? sdPl.rankStars, 10) || 0),
                        job: String(playerDoc.job || sdPl.job || 'Adventurer'),
                        title: String(sdPl.title || 'Petualang ALTA'),
                        titles: Array.isArray(sdPl.titles) ? JSON.parse(JSON.stringify(sdPl.titles)) : [],
                        sp: Math.max(0, parseInt(sdPl.sp ?? sdPl.statPoints ?? playerDoc.sp, 10) || 0),
                        customMusicUnlocked: Boolean(playerDoc.permissions && playerDoc.permissions.customMusicUnlocked),
                        suspendedUntil: Math.max(0, Number(playerDoc.suspendedUntil) || 0),
                        cheatFlagged: Boolean(playerDoc.cheatFlagged),
                        cheatReason: String(playerDoc.cheatReason || '')
                    }
                };

                const writes = [];
                // 1. Sita Gold 1:1 (Vault atau Destroyed)
                if (plan.after.seizedGold > 0) {
                    syncGoldIntoPlayerDoc(playerDoc, plan.after.gold);
                    if (plan.params.seizeGoldTarget === 'destroyed') {
                        vault.destroyedGold += plan.after.seizedGold;
                    } else {
                        vault.adminVaultGold += plan.after.seizedGold;
                    }
                    vault.ledgerVersion += 1;
                    vault.updatedAt = now;
                }

                // 2. Sita Item dari customInventory / items / inventory (ke shop_stock atau musnahkan)
                if (plan.after.seizedItems.length > 0) {
                    const wantCounts = {};
                    plan.after.seizedItems.forEach(k => { wantCounts[k.toLowerCase()] = (wantCounts[k.toLowerCase()] || 0) + 1; });
                    const filterBucket = (arr, bucketName) => {
                        if (!Array.isArray(arr) || arr.length === 0) return arr;
                        const kept = [];
                        arr.forEach(it => {
                            const keyA = typeof it === 'string' ? it.toLowerCase() : String((it && (it.id || it.itemId)) || '').toLowerCase();
                            const keyB = typeof it === 'object' && it && it.name ? String(it.name).toLowerCase() : '';
                            const matchKey = (keyA && wantCounts[keyA] > 0) ? keyA : ((keyB && wantCounts[keyB] > 0) ? keyB : '');
                            if (matchKey) {
                                wantCounts[matchKey] -= 1;
                                snapshot.seizedItemEntries.push({ bucket: bucketName, item: JSON.parse(JSON.stringify(it)) });
                                if (plan.params.seizeItemTarget === 'shop_stock') {
                                    const stockId = typeof it === 'string' ? it : String((it && (it.id || it.itemId || it.name)) || '');
                                    if (stockId) {
                                        vault.shopStock[stockId] = Math.max(0, Math.floor(Number(vault.shopStock[stockId]) || 0)) + 1;
                                        vault.ledgerVersion += 1;
                                        vault.updatedAt = now;
                                    }
                                }
                            } else {
                                kept.push(it);
                            }
                        });
                        return kept;
                    };
                    if (Array.isArray(sdPl.customInventory)) sdPl.customInventory = filterBucket(sdPl.customInventory, 'customInventory');
                    if (Array.isArray(sdPl.items)) sdPl.items = filterBucket(sdPl.items, 'items');
                    if (Array.isArray(sdPl.inventory)) sdPl.inventory = filterBucket(sdPl.inventory, 'inventory');
                }

                // 3. Timed Debuff / Buff Kustom
                if (plan.params.timedDebuff) {
                    const curDebuffs = Array.isArray(playerDoc.adminDebuffs)
                        ? playerDoc.adminDebuffs.filter(d => d && (!d.expiresAt || d.expiresAt > now))
                        : [];
                    const expAt = now + (plan.params.timedDebuff.durationMinutes * 60000);
                    curDebuffs.push({
                        id: `DEB_${caseId}`,
                        caseId,
                        label: plan.params.timedDebuff.label,
                        stat: plan.params.timedDebuff.stat,
                        valuePct: plan.params.timedDebuff.valuePct,
                        createdAt: now,
                        expiresAt: expAt,
                        witaExpiresAt: formatWitaDateTime(expAt)
                    });
                    playerDoc.adminDebuffs = curDebuffs.slice(-20);
                    sdPl.adminDebuffs = playerDoc.adminDebuffs;
                }

                // 4. Tarik Tiket Unik kembali ke Admin
                if (plan.after.revokedTicketIds.length > 0 && Array.isArray(ticketsDoc.tickets)) {
                    const rSet = new Set(plan.after.revokedTicketIds);
                    ticketsDoc.tickets.forEach(t => {
                        if (t && rSet.has(t.ticketId)) {
                            t.lastExpiredFrom = accId;
                            t.status = 'AVAILABLE';
                            t.assignedAccountId = '';
                            t.assignedAt = 0;
                            t.expiresAt = 0;
                            t.returnedToAdminAt = now;
                        }
                    });
                    ticketsDoc.updatedAt = now;
                    writes.push(kv.setItem(TICKETS_VAULT_KEY, JSON.stringify(ticketsDoc)));
                }

                // 5. Rank, Stars, Titles, Job, SP, Music VIP, Skorsing, Clear Flag
                playerDoc.rankTier = plan.after.rankTier;
                playerDoc.rankStars = plan.after.rankStars;
                sdPl.rankTier = plan.after.rankTier;
                sdPl.rankStars = plan.after.rankStars;
                playerDoc.job = plan.after.job;
                sdPl.job = plan.after.job;
                if (plan.params.revokeTitles) {
                    sdPl.title = 'Petualang ALTA';
                    sdPl.titles = [];
                }
                if (plan.after.spRemoved > 0) {
                    if (sdPl.sp !== undefined) sdPl.sp = plan.after.sp;
                    if (sdPl.statPoints !== undefined) sdPl.statPoints = plan.after.sp;
                    playerDoc.sp = plan.after.sp;
                }
                if (plan.params.revokeMusicVip) {
                    playerDoc.permissions = { ...(playerDoc.permissions || {}), customMusicUnlocked: false, updatedAt: now };
                    if (playerDoc.saveData) playerDoc.saveData.permissions = { ...(playerDoc.saveData.permissions || {}), customMusicUnlocked: false };
                }
                if (plan.params.suspendMinutes > 0) {
                    playerDoc.suspendedUntil = plan.after.suspendedUntil;
                    playerDoc.suspendedUntilWita = plan.after.suspendedUntilWita;
                }
                if (plan.params.clearCheatFlag) {
                    playerDoc.cheatFlagged = false;
                    playerDoc.cheatReason = '';
                }

                const notice = {
                    caseId,
                    type: 'SANCTION',
                    reason: plan.params.reason,
                    sanctionsList: plan.sanctionsList,
                    summaryText: plan.sanctionsList.join(' • '),
                    suspendedUntil: Number(playerDoc.suspendedUntil) || 0,
                    suspendedUntilWita: playerDoc.suspendedUntilWita || '',
                    createdAt: now,
                    witaTime: formatWitaDateTime(now),
                    active: true
                };
                playerDoc.punishmentRevision = Math.max(0, parseInt(playerDoc.punishmentRevision, 10) || 0) + 1;
                playerDoc.lastPunishmentNotice = notice;
                playerDoc.updatedAt = now;

                const auditDoc = (auditRaw && typeof auditRaw === 'object' && Array.isArray(auditRaw.cases)) ? auditRaw : { cases: [], updatedAt: now };
                const auditCase = {
                    caseId,
                    accountId: accId,
                    playerName: plan.playerName,
                    reason: plan.params.reason,
                    sanctionsList: plan.sanctionsList,
                    seizedGold: plan.after.seizedGold,
                    seizeGoldTarget: plan.params.seizeGoldTarget,
                    backupKey,
                    status: 'ACTIVE',
                    createdAt: now,
                    witaTime: formatWitaDateTime(now),
                    pardonedAt: 0
                };
                auditDoc.cases = [auditCase].concat(auditDoc.cases).slice(0, 100);
                auditDoc.updatedAt = now;

                if (incRaw && Array.isArray(incRaw.incidents)) {
                    let incChanged = false;
                    incRaw.incidents.forEach(inc => {
                        if (inc && normalizeAccountId(inc.accountId) === accId && inc.status === 'OPEN') {
                            inc.status = 'ENFORCED';
                            inc.caseId = caseId;
                            inc.resolvedAt = now;
                            incChanged = true;
                        }
                    });
                    if (incChanged) {
                        incRaw.updatedAt = now;
                        writes.push(kv.setItem(CHEAT_INCIDENTS_KEY, JSON.stringify(incRaw)));
                    }
                }

                writes.push(kv.setItem(backupKey, JSON.stringify(snapshot), { expirationTtl: 86400 * 60 }));
                writes.push(kv.setItem(`player:${accId}`, JSON.stringify(playerDoc)));
                writes.push(kv.setItem(PUNISHMENT_AUDIT_KEY, JSON.stringify(auditDoc)));
                if (plan.after.seizedGold > 0 || (plan.after.seizedItems.length > 0 && plan.params.seizeItemTarget === 'shop_stock')) {
                    writes.push(kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault)));
                }
                await Promise.all(writes);

                if (plan.params.announceFeed) {
                    await saveValidatedEcosystem(request, kv, {
                        appendFeedEntries: [{
                            id: `FEED_PUN_${caseId}`,
                            category: 'PUNISHMENT',
                            title: `⚖️ Putusan Admin: ${plan.playerName}`,
                            message: `${plan.params.reason} (${plan.sanctionsList.slice(0, 3).join('; ')})`,
                            deltas: [{ label: 'Sanksi Disiplin', trend: 'NERFF', deltaText: `${plan.sanctionsList.length} Tindakan`, oldVal: '-', newVal: 'Aktif' }],
                            createdAt: now,
                            expiresAt: now + FEED_TTL_MS,
                            witaTime: formatWitaDateTime(now)
                        }]
                    }, now).catch(() => null);
                }

                return jsonResponse({
                    ok: true,
                    executed: true,
                    caseId,
                    backupKey,
                    auditCase,
                    notice,
                    vault,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/admin/punish/pardon' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const body = await request.json().catch(() => null);
                const caseId = sanitizePlainText(body && body.caseId, 64);
                if (!caseId) {
                    return jsonResponse({ ok: false, error: 'caseId wajib diisi untuk Pardon/Undo.' }, 400);
                }
                const now = Date.now();
                const backupKey = `backup:punish_${caseId}`;
                const [snapshot, auditRaw] = await Promise.all([
                    kvGetJson(kv, backupKey).catch(() => null),
                    kvGetJson(kv, PUNISHMENT_AUDIT_KEY).catch(() => null)
                ]);
                if (!snapshot || typeof snapshot !== 'object' || !snapshot.accountId) {
                    return jsonResponse({ ok: false, error: `Snapshot ${backupKey} tidak ditemukan atau sudah kedaluwarsa.` }, 404);
                }
                const accId = normalizeAccountId(snapshot.accountId);
                const [playerDoc, { vault }] = await Promise.all([
                    kvGetJson(kv, `player:${accId}`).catch(() => null),
                    loadGoldVaultWithMintTick(kv, now)
                ]);
                if (!playerDoc || typeof playerDoc !== 'object') {
                    return jsonResponse({ ok: false, error: `Akun ${accId} tidak ditemukan.` }, 404);
                }

                const writes = [];
                let goldRestored = 0;
                const wantRestore = Math.max(0, Math.floor(Number(snapshot.seizedGold) || 0));
                if (wantRestore > 0) {
                    if (snapshot.seizeGoldTarget === 'destroyed') {
                        goldRestored = Math.min(wantRestore, vault.destroyedGold);
                        vault.destroyedGold -= goldRestored;
                    } else {
                        goldRestored = Math.min(wantRestore, vault.adminVaultGold);
                        vault.adminVaultGold -= goldRestored;
                    }
                    if (goldRestored > 0) {
                        syncGoldIntoPlayerDoc(playerDoc, getAuthoritativePlayerGold(playerDoc) + goldRestored);
                        vault.ledgerVersion += 1;
                        vault.updatedAt = now;
                        writes.push(kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault)));
                    }
                }

                const pb = snapshot.playerBefore || {};
                const sdPl = (playerDoc.saveData && playerDoc.saveData.player && typeof playerDoc.saveData.player === 'object')
                    ? playerDoc.saveData.player
                    : {};
                if (!playerDoc.saveData || typeof playerDoc.saveData !== 'object') playerDoc.saveData = {};
                playerDoc.saveData.player = sdPl;

                if (pb.rankTier) {
                    playerDoc.rankTier = pb.rankTier;
                    sdPl.rankTier = pb.rankTier;
                }
                if (pb.rankStars !== undefined) {
                    playerDoc.rankStars = Math.max(0, parseInt(pb.rankStars, 10) || 0);
                    sdPl.rankStars = playerDoc.rankStars;
                }
                if (pb.job) {
                    playerDoc.job = pb.job;
                    sdPl.job = pb.job;
                }
                if (pb.title) sdPl.title = pb.title;
                if (Array.isArray(pb.titles)) sdPl.titles = pb.titles;
                if (pb.sp !== undefined) {
                    if (sdPl.sp !== undefined) sdPl.sp = pb.sp;
                    if (sdPl.statPoints !== undefined) sdPl.statPoints = pb.sp;
                    playerDoc.sp = pb.sp;
                }
                if (Array.isArray(snapshot.seizedItemEntries) && snapshot.seizedItemEntries.length > 0) {
                    snapshot.seizedItemEntries.forEach(entry => {
                        if (entry && typeof entry === 'object' && entry.bucket && entry.item !== undefined) {
                            if (entry.bucket === 'customInventory') {
                                if (!Array.isArray(sdPl.customInventory)) sdPl.customInventory = [];
                                sdPl.customInventory.push(entry.item);
                            } else if (entry.bucket === 'items') {
                                if (!Array.isArray(sdPl.items)) sdPl.items = [];
                                sdPl.items.push(entry.item);
                            } else {
                                if (!Array.isArray(sdPl.inventory)) sdPl.inventory = [];
                                sdPl.inventory.push(entry.item);
                            }
                        } else {
                            if (Array.isArray(sdPl.inventory)) sdPl.inventory.push(entry);
                            else {
                                if (!Array.isArray(sdPl.items)) sdPl.items = [];
                                sdPl.items.push(entry);
                            }
                        }
                    });
                }
                if (pb.customMusicUnlocked !== undefined) {
                    playerDoc.permissions = { ...(playerDoc.permissions || {}), customMusicUnlocked: Boolean(pb.customMusicUnlocked), updatedAt: now };
                    if (playerDoc.saveData) playerDoc.saveData.permissions = { ...(playerDoc.saveData.permissions || {}), customMusicUnlocked: Boolean(pb.customMusicUnlocked) };
                }
                playerDoc.suspendedUntil = Math.max(0, Number(pb.suspendedUntil) || 0);
                playerDoc.suspendedUntilWita = playerDoc.suspendedUntil > now ? formatWitaDateTime(playerDoc.suspendedUntil) : '';
                playerDoc.cheatFlagged = false;
                playerDoc.cheatReason = '';
                if (Array.isArray(playerDoc.adminDebuffs)) {
                    playerDoc.adminDebuffs = playerDoc.adminDebuffs.filter(d => d && d.caseId !== caseId);
                    sdPl.adminDebuffs = playerDoc.adminDebuffs;
                }
                playerDoc.punishmentRevision = Math.max(0, parseInt(playerDoc.punishmentRevision, 10) || 0) + 1;
                playerDoc.lastPunishmentNotice = {
                    caseId,
                    type: 'PARDON',
                    reason: `Pemulihan / Pardon Kasus ${caseId}`,
                    sanctionsList: [`Hukuman ${caseId} dicabut (Gold dikembalikan: ${goldRestored.toLocaleString('id-ID')})`],
                    summaryText: `Hukuman ${caseId} telah dicabut oleh Admin (1-Klik Undo).`,
                    createdAt: now,
                    witaTime: formatWitaDateTime(now),
                    active: true
                };
                playerDoc.updatedAt = now;
                writes.push(kv.setItem(`player:${accId}`, JSON.stringify(playerDoc)));

                const auditDoc = (auditRaw && typeof auditRaw === 'object' && Array.isArray(auditRaw.cases)) ? auditRaw : { cases: [], updatedAt: now };
                auditDoc.cases = auditDoc.cases.map(c => (c && c.caseId === caseId)
                    ? { ...c, status: 'PARDONED', pardonedAt: now, pardonedAtWita: formatWitaDateTime(now), goldRestored }
                    : c);
                auditDoc.updatedAt = now;
                writes.push(kv.setItem(PUNISHMENT_AUDIT_KEY, JSON.stringify(auditDoc)));

                await Promise.all(writes);
                return jsonResponse({
                    ok: true,
                    pardoned: true,
                    caseId,
                    accountId: accId,
                    goldRestored,
                    gold: getAuthoritativePlayerGold(playerDoc),
                    vault,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/admin/glb/validate' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, false);
                if (!auth.ok) return denyAuth(auth);
                const body = await request.json().catch(() => null);
                const { ecosystem } = await getValidatedEcosystem(request, ctx, kv);
                const res = validateGlbModelUrl(
                    body && (body.url || body.modelGlbUrl),
                    ecosystem.glbAllowedHosts || DEFAULT_GLB_ALLOWED_HOSTS,
                    body && body.sizeMb,
                    ecosystem.glbMaxSizeMb || MAX_GLB_FILE_SIZE_MB
                );
                return jsonResponse({ ok: res.ok, ...res, allowedHosts: ecosystem.glbAllowedHosts, maxSizeMb: ecosystem.glbMaxSizeMb }, res.ok ? 200 : 400);
            }

            if (path === '/api/economy/mint/start' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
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
                await kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault));
                return jsonResponse({ ok: true, started: true, mintJob: vault.mintJob, vault, serverTime: now }, 200);
            }

            if (path === '/api/economy/mint/stop' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const now = Date.now();
                const { vault } = await loadGoldVaultWithMintTick(kv, now);
                vault.mintJob.active = false;
                vault.mintJob.lastTickAt = now;
                vault.updatedAt = now;
                await kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault));
                return jsonResponse({ ok: true, stopped: true, mintJob: vault.mintJob, vault, serverTime: now }, 200);
            }

            // ---------- KUSTOMISASI KARAKTER 1:1 & SKIN STUDIO ----------
            if (path === '/api/economy/customize' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                const field = String((body && body.field) || '').trim().toLowerCase();
                const allowedFields = {
                    name: { toggle: 'allowNameChange', fee: 'nameFeeGold', maxLen: 28 },
                    age: { toggle: 'allowAgeChange', fee: 'ageFeeGold', maxLen: 24 },
                    title: { toggle: 'allowTitleChange', fee: 'titleFeeGold', maxLen: 40 },
                    avatar: { toggle: 'allowAvatarChange', fee: 'avatarFeeGold', maxLen: 16 },
                    job: { toggle: 'allowJobChange', fee: 'jobFeeGold', maxLen: 36 }
                };
                if (!isValidAccountId(accId) || !allowedFields[field]) {
                    return jsonResponse({ ok: false, error: 'accountId atau field kustomisasi tidak valid.' }, 400);
                }
                const now = Date.now();
                const [{ ecosystem }, { vault }, playerDoc] = await Promise.all([
                    getValidatedEcosystem(request, ctx, kv),
                    loadGoldVaultWithMintTick(kv, now),
                    kvGetJson(kv, `player:${accId}`).catch(() => null)
                ]);
                if (!playerDoc || typeof playerDoc !== 'object') {
                    return jsonResponse({ ok: false, error: 'Akun pemain belum terdaftar di server.' }, 404);
                }
                if (playerDoc.cheatFlagged) {
                    return jsonResponse({ ok: false, cheatFlagged: true, error: 'Akun ditandai anti-cheat.' }, 403);
                }
                const custCfg = sanitizeGameCustomization(ecosystem.gameCustomization);
                const meta = allowedFields[field];
                if (!custCfg[meta.toggle]) {
                    return jsonResponse({ ok: false, error: `Fitur ubah ${field.toUpperCase()} sedang dinonaktifkan oleh Admin.` }, 403);
                }
                const cleanVal = sanitizePlainText(body && body.value, meta.maxLen);
                if (!cleanVal) {
                    return jsonResponse({ ok: false, error: `Nilai ${field} tidak boleh kosong.` }, 400);
                }
                if (field === 'job') {
                    const customJobNames = (Array.isArray(ecosystem.jobs) ? ecosystem.jobs : []).map(j => String(j.name || j.id || ''));
                    const validJobPool = BUILTIN_STANDARD_JOBS.concat(CANON_EXCLUSIVE_JOBS).concat(customJobNames);
                    if (!validJobPool.includes(cleanVal)) {
                        return jsonResponse({ ok: false, error: `Job "${cleanVal}" tidak terdaftar di ekosistem ALTA.` }, 400);
                    }
                    const currentJob = String(playerDoc.job || (playerDoc.saveData && playerDoc.saveData.player && playerDoc.saveData.player.job) || 'Warrior');
                    if (custCfg.canonSingleJobLock) {
                        if (CANON_EXCLUSIVE_JOBS.includes(cleanVal) && currentJob !== cleanVal) {
                            return jsonResponse({ ok: false, error: `Job Tunggal Dunia (${cleanVal}) terkunci oleh Hukum Canon ALTA.` }, 403);
                        }
                        if (CANON_EXCLUSIVE_JOBS.includes(currentJob) && cleanVal !== currentJob) {
                            return jsonResponse({ ok: false, error: `Pemegang Job Tunggal Dunia (${currentJob}) terkunci oleh Hukum Canon.` }, 403);
                        }
                    }
                }

                const feeGold = Math.max(0, Math.floor(Number(custCfg[meta.fee]) || 0));
                const playerGold = getAuthoritativePlayerGold(playerDoc);
                if (playerGold < feeGold) {
                    return jsonResponse({ ok: false, error: `Gold tidak cukup untuk ubah ${field} (biaya ${feeGold} Gold, saldo ${playerGold}).` }, 400);
                }

                const nextGold = syncGoldIntoPlayerDoc(playerDoc, playerGold - feeGold);
                if (feeGold > 0) {
                    vault.adminVaultGold += feeGold;
                    vault.ledgerVersion += 1;
                    vault.updatedAt = now;
                }
                if (!playerDoc.saveData || typeof playerDoc.saveData !== 'object') playerDoc.saveData = {};
                if (!playerDoc.saveData.player || typeof playerDoc.saveData.player !== 'object') playerDoc.saveData.player = {};
                playerDoc.saveData.player[field] = cleanVal;
                if (field === 'name') playerDoc.playerName = cleanVal;
                if (field === 'job') playerDoc.job = cleanVal;
                playerDoc.updatedAt = now;

                const writes = [kv.setItem(`player:${accId}`, JSON.stringify(playerDoc))];
                if (feeGold > 0) writes.push(kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault)));
                await Promise.all(writes);
                return jsonResponse({
                    ok: true,
                    field,
                    value: cleanVal,
                    feeGold,
                    gold: nextGold,
                    vault,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/economy/skin-buy' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                const skinId = sanitizePlainText(body && body.skinId, 48).toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
                const action = String((body && body.action) || 'buy').toLowerCase();
                if (!isValidAccountId(accId) || (!skinId && action !== 'unequip')) {
                    return jsonResponse({ ok: false, error: 'accountId dan skinId wajib valid.' }, 400);
                }
                const pAuth = await verifyPlayerAuth(kv, env, request, accId, body, url);
                if (!pAuth.ok) {
                    return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
                }
                const now = Date.now();
                const [{ ecosystem }, { vault }, playerDoc] = await Promise.all([
                    getValidatedEcosystem(request, ctx, kv),
                    loadGoldVaultWithMintTick(kv, now),
                    kvGetJson(kv, `player:${accId}`).catch(() => null)
                ]);
                if (!playerDoc || typeof playerDoc !== 'object') {
                    return jsonResponse({ ok: false, error: 'Akun pemain belum terdaftar di server.' }, 404);
                }
                if (playerDoc.cheatFlagged) {
                    return jsonResponse({ ok: false, cheatFlagged: true, error: 'Akun ditandai anti-cheat.' }, 403);
                }
                if (!playerDoc.saveData || typeof playerDoc.saveData !== 'object') playerDoc.saveData = {};
                if (!playerDoc.saveData.player || typeof playerDoc.saveData.player !== 'object') playerDoc.saveData.player = {};
                const unlocked = Array.isArray(playerDoc.unlockedSkins)
                    ? playerDoc.unlockedSkins.slice()
                    : (Array.isArray(playerDoc.saveData.player.unlockedSkins) ? playerDoc.saveData.player.unlockedSkins.slice() : []);

                if (action === 'unequip') {
                    playerDoc.activeSkinId = '';
                    playerDoc.saveData.player.activeSkinId = '';
                    playerDoc.updatedAt = now;
                    await kv.setItem(`player:${accId}`, JSON.stringify(playerDoc));
                    return jsonResponse({ ok: true, activeSkinId: '', unlockedSkins: unlocked, gold: getAuthoritativePlayerGold(playerDoc), serverTime: now }, 200);
                }

                const skins = Array.isArray(ecosystem.skinsCatalog) ? ecosystem.skinsCatalog : [];
                const skin = skins.find(s => s && s.id === skinId);
                if (!skin) {
                    return jsonResponse({ ok: false, error: 'Skin tidak ditemukan di katalog.' }, 404);
                }
                if (skin.active === false) {
                    return jsonResponse({ ok: false, error: 'Skin ini sedang dinonaktifkan oleh Admin.' }, 403);
                }
                if (skin.releaseAt && now < Number(skin.releaseAt)) {
                    return jsonResponse({ ok: false, error: `Skin baru rilis pada ${formatWitaDateTime(skin.releaseAt)}.` }, 403);
                }

                let feePaid = 0;
                if (!unlocked.includes(skinId)) {
                    if (action === 'equip' && skin.priceGold > 0) {
                        return jsonResponse({ ok: false, error: 'Anda harus membeli skin ini terlebih dahulu.' }, 400);
                    }
                    feePaid = Math.max(0, Math.floor(Number(skin.priceGold) || 0));
                    const pGold = getAuthoritativePlayerGold(playerDoc);
                    if (pGold < feePaid) {
                        return jsonResponse({ ok: false, error: `Gold tidak cukup untuk membeli skin (${feePaid} Gold, saldo ${pGold}).` }, 400);
                    }
                    if (feePaid > 0) {
                        syncGoldIntoPlayerDoc(playerDoc, pGold - feePaid);
                        vault.adminVaultGold += feePaid;
                        vault.ledgerVersion += 1;
                        vault.updatedAt = now;
                    }
                    unlocked.push(skinId);
                }

                playerDoc.unlockedSkins = Array.from(new Set(unlocked));
                playerDoc.activeSkinId = skinId;
                playerDoc.saveData.player.unlockedSkins = playerDoc.unlockedSkins;
                playerDoc.saveData.player.activeSkinId = skinId;
                playerDoc.updatedAt = now;

                const writes = [kv.setItem(`player:${accId}`, JSON.stringify(playerDoc))];
                if (feePaid > 0) writes.push(kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault)));
                await Promise.all(writes);
                return jsonResponse({
                    ok: true,
                    skinId,
                    feePaid,
                    activeSkinId: skinId,
                    unlockedSkins: playerDoc.unlockedSkins,
                    gold: getAuthoritativePlayerGold(playerDoc),
                    vault,
                    serverTime: now
                }, 200);
            }

            // ---------- CUSTOM-NERF SEASON RESET (DRY-RUN PREVIEW + SNAPSHOT + TAX 1:1) ----------
            if (path === '/api/admin/season-reset/preview' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const body = await request.json().catch(() => ({}));
                const now = Date.now();
                const [{ ecosystem }, { vault }, playerKeys] = await Promise.all([
                    getValidatedEcosystem(request, ctx, kv, true),
                    loadGoldVaultWithMintTick(kv, now),
                    kvListAllKeys(kv, 'player:')
                ]);
                const nextEpoch = Math.max((Number(ecosystem.seasonEpoch) || 1) + 1, parseInt(body && body.targetEpoch, 10) || ((Number(ecosystem.seasonEpoch) || 1) + 1));
                const cfg = sanitizeSeasonResetConfig((body && body.seasonResetConfig) || ecosystem.seasonResetConfig);
                const previewEco = { ...ecosystem, seasonEpoch: nextEpoch, seasonResetConfig: cfg };

                let affectedPlayers = 0;
                let totalGoldBefore = 0;
                let totalGoldTaxCollected = 0;
                let sumLvBefore = 0;
                let sumLvAfter = 0;
                let rankDropsCount = 0;
                let allocSum = 0;
                let allocCount = 0;
                const docs = [];

                await runPool(playerKeys, 10, async (k) => {
                    const pDoc = await kvGetJson(kv, k).catch(() => null);
                    if (!pDoc || typeof pDoc !== 'object') return;
                    docs.push(pDoc);
                    const alloc = pDoc.saveData && pDoc.saveData.player && pDoc.saveData.player.alloc;
                    if (alloc && typeof alloc === 'object') {
                        STAT_FIELD_KEYS.forEach(sk => { allocSum += Math.max(0, Number(alloc[sk]) || 0); allocCount++; });
                    }
                });
                const meanAlloc = allocCount > 0 ? Math.round(allocSum / allocCount) : 0;

                docs.forEach(orig => {
                    const clone = JSON.parse(JSON.stringify(orig));
                    const curEpoch = Math.max(1, parseInt(clone.seasonEpoch, 10) || 1);
                    const pGold = getAuthoritativePlayerGold(clone);
                    totalGoldBefore += pGold;
                    const lvBefore = Math.max(1, parseInt(clone.level || (clone.saveData && clone.saveData.player && clone.saveData.player.level) || 1, 10) || 1);
                    const tierBefore = String(clone.rankTier || 'F').toUpperCase();
                    if (curEpoch < nextEpoch) {
                        affectedPlayers++;
                        sumLvBefore += lvBefore;
                        const res = applySeasonEpochSyncToPlayer(clone, previewEco, { allowGoldTax: true, meanAlloc });
                        totalGoldTaxCollected += res.taxCollected || 0;
                        const lvAfter = Math.max(1, parseInt(clone.level || (clone.saveData && clone.saveData.player && clone.saveData.player.level) || 1, 10) || 1);
                        sumLvAfter += lvAfter;
                        if (String(clone.rankTier || 'F').toUpperCase() !== tierBefore) rankDropsCount++;
                    }
                });

                return jsonResponse({
                    ok: true,
                    dryRun: true,
                    targetEpoch: nextEpoch,
                    affectedPlayers,
                    totalAccounts: docs.length,
                    totalGoldBefore,
                    totalGoldTaxCollected,
                    projectedAdminVaultGold: vault.adminVaultGold + totalGoldTaxCollected,
                    avgLevelBefore: affectedPlayers ? Number((sumLvBefore / affectedPlayers).toFixed(1)) : 0,
                    avgLevelAfter: affectedPlayers ? Number((sumLvAfter / affectedPlayers).toFixed(1)) : 0,
                    rankDropsCount,
                    meanAlloc,
                    configUsed: cfg,
                    witaTime: formatWitaDateTime(now),
                    serverTime: now
                }, 200);
            }

            if (path === '/api/admin/season-reset/execute' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const body = await request.json().catch(() => ({}));
                if (String((body && body.confirmText) || '').trim().toUpperCase() !== 'RESET SEASON') {
                    return jsonResponse({ ok: false, error: 'Konfirmasi ketik wajib persis "RESET SEASON".' }, 400);
                }
                const now = Date.now();
                const [{ ecosystem }, { vault }, playerKeys] = await Promise.all([
                    getValidatedEcosystem(request, ctx, kv, true),
                    loadGoldVaultWithMintTick(kv, now),
                    kvListAllKeys(kv, 'player:')
                ]);

                const nextEpoch = Math.max(1, (Number(ecosystem.seasonEpoch) || 1) + 1);
                const nextSeasonNum = Math.max(1, parseInt(body && body.seasonNumber, 10) || ((Number(ecosystem.season && ecosystem.season.number) || 1) + 1));
                const nextSeasonName = sanitizePlainText((body && body.seasonName) || `Season ${nextSeasonNum}`, 64, `Season ${nextSeasonNum}`);
                const cfg = sanitizeSeasonResetConfig((body && body.seasonResetConfig) || ecosystem.seasonResetConfig);

                const loadedPlayers = [];
                let allocSum = 0;
                let allocCount = 0;
                await runPool(playerKeys, 10, async (k) => {
                    const pDoc = await kvGetJson(kv, k).catch(() => null);
                    if (!pDoc || typeof pDoc !== 'object') return;
                    loadedPlayers.push({ key: k, doc: pDoc });
                    const alloc = pDoc.saveData && pDoc.saveData.player && pDoc.saveData.player.alloc;
                    if (alloc && typeof alloc === 'object') {
                        STAT_FIELD_KEYS.forEach(sk => { allocSum += Math.max(0, Number(alloc[sk]) || 0); allocCount++; });
                    }
                });
                const meanAlloc = allocCount > 0 ? Math.round(allocSum / allocCount) : 0;

                // Simpan snapshot cadangan sebelum eksekusi reset
                const backupKey = `backup:season_${nextEpoch}`;
                const compactSnapshot = {
                    epochTarget: nextEpoch,
                    createdAt: now,
                    witaTime: formatWitaDateTime(now),
                    vaultBefore: {
                        adminVaultGold: vault.adminVaultGold,
                        towerPoolGold: vault.towerPoolGold,
                        destroyedGold: vault.destroyedGold
                    },
                    players: loadedPlayers.map(({ doc }) => ({
                        accountId: doc.accountId || '',
                        level: doc.level || (doc.saveData && doc.saveData.player && doc.saveData.player.level) || 1,
                        rankTier: doc.rankTier || 'F',
                        rankStars: doc.rankStars || 0,
                        gold: getAuthoritativePlayerGold(doc),
                        job: doc.job || (doc.saveData && doc.saveData.player && doc.saveData.player.job) || 'Warrior',
                        seasonEpoch: doc.seasonEpoch || 1
                    }))
                };
                await kv.setItem(backupKey, JSON.stringify(compactSnapshot));

                const nextEcoDraft = {
                    ...ecosystem,
                    season: { number: nextSeasonNum, name: nextSeasonName, startedAt: now },
                    seasonEpoch: nextEpoch,
                    seasonResetConfig: cfg
                };

                let affectedCount = 0;
                let totalGoldTaxCollected = 0;
                await runPool(loadedPlayers, 10, async ({ key, doc }) => {
                    const res = applySeasonEpochSyncToPlayer(doc, nextEcoDraft, { allowGoldTax: true, meanAlloc });
                    if (res.changed) {
                        affectedCount++;
                        totalGoldTaxCollected += res.taxCollected || 0;
                        doc.updatedAt = now;
                        await kv.setItem(key, JSON.stringify(doc));
                    }
                });

                if (totalGoldTaxCollected > 0) {
                    vault.adminVaultGold += totalGoldTaxCollected;
                    vault.ledgerVersion += 1;
                    vault.updatedAt = now;
                    await kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault));
                }

                const auditEntry = {
                    id: `SEASON_AUDIT_${nextEpoch}_${now.toString(36).toUpperCase()}`,
                    epoch: nextEpoch,
                    seasonNumber: nextSeasonNum,
                    seasonName: nextSeasonName,
                    affectedPlayers: affectedCount,
                    goldTaxCollected: totalGoldTaxCollected,
                    backupKey,
                    witaTime: formatWitaDateTime(now),
                    executedAt: now,
                    configUsed: cfg
                };
                const prevAudit = Array.isArray(ecosystem.seasonAuditLogs) ? ecosystem.seasonAuditLogs : [];
                const feedDeltas = [];
                if (cfg.tierDropSteps > 0) feedDeltas.push({ label: 'Penurunan Rank', trend: 'NERFF', deltaText: `-${cfg.tierDropSteps} Tier`, oldVal: 'Tier Lama', newVal: `Min ${cfg.minResetTier}` });
                if (cfg.levelDropSteps > 0) feedDeltas.push({ label: 'Level Reset', trend: 'NERFF', deltaText: `-${cfg.levelDropSteps} Lv`, oldVal: 'Lv Lama', newVal: `Min Lv.${cfg.minResetLevel}` });
                if (cfg.goldTaxPercent > 0) feedDeltas.push({ label: 'Pajak Gold Season ALTA', trend: 'NERFF', deltaText: `-${cfg.goldTaxPercent}%`, oldVal: '100%', newVal: `${100 - cfg.goldTaxPercent}%` });
                if (cfg.hpMpResetPercent >= 100) feedDeltas.push({ label: 'Pemulihan Awal Season', trend: 'BUFF', deltaText: '100% HP/MP', oldVal: '-', newVal: '100%' });

                const savedEco = await saveValidatedEcosystem(request, kv, {
                    season: nextEcoDraft.season,
                    seasonEpoch: nextEpoch,
                    seasonResetConfig: cfg,
                    seasonAuditLogs: [auditEntry].concat(prevAudit).slice(0, 30),
                    appendFeedEntries: [{
                        id: `FEED_SEASON_${nextEpoch}_${now.toString(36)}`,
                        category: 'SEASON',
                        title: `🏆 ${nextSeasonName} (Epoch ${nextEpoch}) Dimulai!`,
                        message: `Reset custom berlaku untuk ${affectedCount} akun (Pajak kas terkumpul: ${totalGoldTaxCollected} Gold).`,
                        deltas: feedDeltas,
                        createdAt: now,
                        expiresAt: now + FEED_TTL_MS,
                        witaTime: formatWitaDateTime(now)
                    }]
                }, now);

                return jsonResponse({
                    ok: true,
                    executed: true,
                    epoch: nextEpoch,
                    affectedPlayers: affectedCount,
                    totalGoldTaxCollected,
                    backupKey,
                    auditEntry,
                    vault,
                    ecosystem: savedEco.ecosystem,
                    serverTime: now
                }, 200);
            }

            // ---------- KELOLA MENARA: BULK FLOOR RANGE EDITOR (PREVIEW, SNAPSHOT, KONFIRMASI, AUDIT) ----------
            if (path === '/api/admin/tower/bulk-preview' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const body = await request.json().catch(() => ({}));
                const now = Date.now();
                const { ecosystem } = await getValidatedEcosystem(request, ctx, kv, true);
                const diff = buildTowerBulkChanges(ecosystem, body || {}, now);
                return jsonResponse({
                    ok: true,
                    preview: true,
                    towerId: diff.towerId,
                    fromFloor: diff.fromFloor,
                    toFloor: diff.toFloor,
                    affectedCount: diff.affectedCount,
                    totalGoldBefore: diff.totalGoldBefore,
                    totalGoldAfter: diff.totalGoldAfter,
                    samples: diff.samples,
                    deltas: diff.deltas,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/admin/tower/bulk-execute' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const body = await request.json().catch(() => ({}));
                if (String((body && body.confirmText) || '').trim().toUpperCase() !== 'UBAH MENARA MASSAL') {
                    return jsonResponse({ ok: false, error: 'Konfirmasi ketik wajib persis "UBAH MENARA MASSAL".' }, 400);
                }
                const now = Date.now();
                const { ecosystem } = await getValidatedEcosystem(request, ctx, kv, true);
                const diff = buildTowerBulkChanges(ecosystem, body || {}, now);

                const backupKey = `backup:tower_${now}`;
                await kv.setItem(backupKey, JSON.stringify({
                    createdAt: now,
                    createdAtWita: formatWitaDateTime(now),
                    towerId: diff.towerId,
                    fromFloor: diff.fromFloor,
                    toFloor: diff.toFloor,
                    tower: ecosystem.tower
                }), { expirationTtl: 86400 * 30 });

                const auditEntry = {
                    id: `TWAUD_${now.toString(36)}`,
                    towerId: diff.towerId,
                    fromFloor: diff.fromFloor,
                    toFloor: diff.toFloor,
                    affectedCount: diff.affectedCount,
                    totalGoldBefore: diff.totalGoldBefore,
                    totalGoldAfter: diff.totalGoldAfter,
                    backupKey,
                    witaTime: formatWitaDateTime(now),
                    executedAt: now
                };
                const prevAudit = Array.isArray(ecosystem.tower && ecosystem.tower.towerAuditLogs) ? ecosystem.tower.towerAuditLogs : [];
                diff.nextTower.towerAuditLogs = [auditEntry].concat(prevAudit).slice(0, 30);

                const savedEco = await saveValidatedEcosystem(request, kv, {
                    tower: diff.nextTower,
                    appendFeedEntries: [{
                        id: `FEED_TOWER_${now.toString(36)}`,
                        category: 'TOWER',
                        title: `🏰 Penyesuaian Menara Lt.${diff.fromFloor}–${diff.toFloor}`,
                        message: `${diff.affectedCount} lantai pada menara "${diff.towerId}" diperbarui oleh Admin.`,
                        deltas: diff.deltas,
                        createdAt: now,
                        expiresAt: now + FEED_TTL_MS,
                        witaTime: formatWitaDateTime(now)
                    }]
                }, now);

                return jsonResponse({
                    ok: true,
                    executed: true,
                    backupKey,
                    auditEntry,
                    ecosystem: savedEco.ecosystem,
                    serverTime: now
                }, 200);
            }

            // ---------- EDITOR SP, STAT & VITAL PER AKUN (SIGNED 1-TIME CLAIM BLOCKCHAIN V16) ----------
            if (path === '/api/admin/player/vital-sp' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                if (!isValidAccountId(accId)) {
                    return jsonResponse({ ok: false, error: 'Format accountId target wajib ALTA-XXXXXX.' }, 400);
                }

                const modeRaw = String((body && body.mode) || 'apply').trim().toLowerCase();
                const mode = ['apply', 'reset_sp', 'full_vital'].includes(modeRaw) ? modeRaw : 'apply';
                const spSet = (body && body.spSet !== undefined && body.spSet !== null && body.spSet !== '')
                    ? Math.floor(clampNumber(body.spSet, 0, 99999, 0))
                    : null;
                const spDelta = (body && body.spDelta !== undefined && body.spDelta !== null && body.spDelta !== '')
                    ? Math.floor(clampNumber(body.spDelta, -9999, 99999, 0))
                    : 0;
                const rawAlloc = (body && body.allocPatch && typeof body.allocPatch === 'object') ? body.allocPatch : {};
                const allocPatch = {};
                STAT_FIELD_KEYS.forEach(k => {
                    if (rawAlloc[k] !== undefined && rawAlloc[k] !== null && rawAlloc[k] !== '') {
                        allocPatch[k] = Math.floor(clampNumber(rawAlloc[k], 0, 99999, 0));
                    }
                });
                const allocMode = (body && body.allocMode === 'set') ? 'set' : 'delta';
                const fullVital = mode === 'full_vital' ? true : Boolean(body && body.fullVital);
                const clearExhausted = fullVital || Boolean(body && body.clearExhausted);
                const reason = sanitizePlainText((body && body.reason) || `Penyesuaian Admin (${mode})`, 140);
                const now = Date.now();

                const [{ vault }, { ecosystem }, existingDoc] = await Promise.all([
                    loadGoldVaultWithMintTick(kv, now),
                    getValidatedEcosystem(request, ctx, kv),
                    kvGetJson(kv, `player:${accId}`).catch(() => null)
                ]);

                const playerDoc = (existingDoc && typeof existingDoc === 'object')
                    ? existingDoc
                    : {
                        accountId: accId,
                        playerName: accId,
                        level: 1,
                        gold: 0,
                        pendingVitalSpClaims: [],
                        claimedVitalSpIds: [],
                        saveData: { player: { name: accId, level: 1, gold: 0, sp: 0, alloc: { atk: 0, def: 0, agi: 0, int: 0, vit: 0, luk: 0 } } }
                    };

                const claimId = `VSP_${now.toString(36).toUpperCase()}_${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
                const corePayload = {
                    claimId,
                    accountId: accId,
                    mode,
                    spSet,
                    spDelta,
                    allocMode,
                    allocPatch,
                    fullVital,
                    clearExhausted,
                    issuedAt: now
                };
                const canonicalSignStr = `ALTA_VITAL_SP_V16|${canonicalStringify(corePayload)}`;
                const hmacSignature = await hmacSha256Hex(getStatelessSigningSeed(env), canonicalSignStr);
                const claim = {
                    ...corePayload,
                    reason,
                    witaTimestamp: formatWitaDateTime(now),
                    hmacSignature
                };

                const pending = Array.isArray(playerDoc.pendingVitalSpClaims) ? playerDoc.pendingVitalSpClaims.slice() : [];
                pending.push(claim);
                playerDoc.pendingVitalSpClaims = pending.slice(-25);
                playerDoc.updatedAt = now;

                const [, sealed] = await Promise.all([
                    kv.setItem(`player:${accId}`, JSON.stringify(playerDoc)),
                    appendChainBlock(kv, env, 'ADMIN_VITAL_SP_ISSUE', {
                        accountId: accId,
                        claimId,
                        mode,
                        spSet,
                        spDelta,
                        allocMode,
                        allocPatch,
                        fullVital,
                        clearExhausted,
                        reason
                    }, vault, ecosystem, now)
                ]);

                return jsonResponse({
                    ok: true,
                    accountId: accId,
                    claim,
                    pendingCount: playerDoc.pendingVitalSpClaims.length,
                    chainBlock: sealed ? sealed.block.publicSummary : null,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/player/vital-sp/pending' && request.method === 'GET') {
                const accId = normalizeAccountId(url.searchParams.get('accountId'));
                if (!isValidAccountId(accId)) {
                    return jsonResponse({ ok: false, error: 'accountId wajib valid (ALTA-XXXXXX).' }, 400);
                }
                const pAuth = await verifyPlayerAuth(kv, env, request, accId, null, url);
                if (!pAuth.ok) {
                    return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
                }
                const now = Date.now();
                const playerDoc = pAuth.playerDoc;
                const pendingClaims = (playerDoc && Array.isArray(playerDoc.pendingVitalSpClaims))
                    ? playerDoc.pendingVitalSpClaims.filter(c => c && c.claimId && c.hmacSignature)
                    : [];
                const claimedIds = (playerDoc && Array.isArray(playerDoc.claimedVitalSpIds))
                    ? playerDoc.claimedVitalSpIds.slice(-50)
                    : [];
                return jsonResponse({
                    ok: true,
                    accountId: accId,
                    pendingClaims,
                    claimedIds,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/player/vital-sp/claim' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                const claimId = sanitizePlainText((body && body.claimId) || '', 64);
                const clientSig = sanitizePlainText((body && body.hmacSignature) || '', 128);
                if (!isValidAccountId(accId) || !claimId) {
                    return jsonResponse({ ok: false, error: 'accountId dan claimId wajib diisi.' }, 400);
                }
                const pAuth = await verifyPlayerAuth(kv, env, request, accId, body, url);
                if (!pAuth.ok) {
                    return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
                }
                const now = Date.now();
                const [{ vault }, { ecosystem }, playerDoc] = await Promise.all([
                    loadGoldVaultWithMintTick(kv, now),
                    getValidatedEcosystem(request, ctx, kv),
                    kvGetJson(kv, `player:${accId}`).catch(() => null)
                ]);
                if (!playerDoc || typeof playerDoc !== 'object') {
                    return jsonResponse({ ok: false, error: 'Akun tidak ditemukan.' }, 404);
                }
                const claimedIds = Array.isArray(playerDoc.claimedVitalSpIds) ? playerDoc.claimedVitalSpIds : [];
                if (claimedIds.includes(claimId)) {
                    return jsonResponse({ ok: false, alreadyClaimed: true, error: 'Klaim Vital/SP ini sudah pernah dipakai (1-kali klaim).' }, 409);
                }
                const pending = Array.isArray(playerDoc.pendingVitalSpClaims) ? playerDoc.pendingVitalSpClaims : [];
                const idx = pending.findIndex(c => c && c.claimId === claimId);
                if (idx < 0) {
                    return jsonResponse({ ok: false, error: 'Klaim Vital/SP tidak ditemukan atau sudah kedaluwarsa.' }, 404);
                }
                const claim = pending[idx];
                const corePayload = {
                    claimId: claim.claimId,
                    accountId: accId,
                    mode: claim.mode,
                    spSet: claim.spSet ?? null,
                    spDelta: Number(claim.spDelta) || 0,
                    allocMode: claim.allocMode || 'delta',
                    allocPatch: claim.allocPatch || {},
                    fullVital: Boolean(claim.fullVital),
                    clearExhausted: Boolean(claim.clearExhausted),
                    issuedAt: Number(claim.issuedAt) || 0
                };
                const expectedSig = await hmacSha256Hex(getStatelessSigningSeed(env), `ALTA_VITAL_SP_V16|${canonicalStringify(corePayload)}`);
                if (!claim.hmacSignature || !timingSafeEqualStr(expectedSig, claim.hmacSignature)) {
                    return jsonResponse({ ok: false, error: 'Tanda tangan kriptografi HMAC-SHA256 klaim tidak valid.' }, 403);
                }
                if (clientSig && !timingSafeEqualStr(expectedSig, clientSig)) {
                    return jsonResponse({ ok: false, error: 'Mismatch tanda tangan HMAC klaim dari klien.' }, 403);
                }

                // Terapkan juga ke snapshot server bila ada
                if (!playerDoc.saveData || typeof playerDoc.saveData !== 'object') playerDoc.saveData = {};
                if (!playerDoc.saveData.player || typeof playerDoc.saveData.player !== 'object') playerDoc.saveData.player = {};
                const pl = playerDoc.saveData.player;
                if (!pl.alloc || typeof pl.alloc !== 'object') pl.alloc = { atk: 0, def: 0, agi: 0, int: 0, vit: 0, luk: 0 };
                if (claim.mode === 'reset_sp') {
                    let refunded = 0;
                    STAT_FIELD_KEYS.forEach(k => { refunded += Math.max(0, Math.floor(Number(pl.alloc[k]) || 0)); pl.alloc[k] = 0; });
                    pl.sp = Math.max(0, Math.floor(Number(pl.sp) || 0) + refunded);
                }
                if (claim.spSet !== null && claim.spSet !== undefined) {
                    pl.sp = Math.max(0, Math.floor(Number(claim.spSet) || 0));
                } else if (claim.spDelta) {
                    pl.sp = Math.max(0, Math.floor((Number(pl.sp) || 0) + Number(claim.spDelta)));
                }
                if (claim.allocPatch && typeof claim.allocPatch === 'object') {
                    STAT_FIELD_KEYS.forEach(k => {
                        if (claim.allocPatch[k] !== undefined) {
                            pl.alloc[k] = claim.allocMode === 'set'
                                ? Math.max(0, Math.floor(Number(claim.allocPatch[k]) || 0))
                                : Math.max(0, Math.floor((Number(pl.alloc[k]) || 0) + Number(claim.allocPatch[k])));
                        }
                    });
                }
                if (claim.fullVital || claim.clearExhausted) {
                    pl.exhausted = false;
                }
                if (claim.fullVital) {
                    computePlayerHealPatch(playerDoc, ecosystem, now);
                }

                playerDoc.pendingVitalSpClaims = pending.filter((_, i) => i !== idx);
                playerDoc.claimedVitalSpIds = claimedIds.concat([claimId]).slice(-100);
                playerDoc.updatedAt = now;

                const [, sealed] = await Promise.all([
                    kv.setItem(`player:${accId}`, JSON.stringify(playerDoc)),
                    appendChainBlock(kv, env, 'ADMIN_VITAL_SP_CLAIMED', {
                        accountId: accId,
                        claimId,
                        mode: claim.mode,
                        claimedAtWita: formatWitaDateTime(now)
                    }, vault, ecosystem, now)
                ]);

                return jsonResponse({
                    ok: true,
                    accountId: accId,
                    applied: claim,
                    chainBlock: sealed ? sealed.block.publicSummary : null,
                    serverTime: now
                }, 200);
            }

            // ---------- REAL-TIME PVP + ADMIN CUSTOM PVP MODE (ESCROW 1:1 & MIN 15 MENIT) ----------
            if (path === '/api/pvp/rooms' && request.method === 'GET') {
                const now = Date.now();
                const [{ ecosystem }, roomKeys] = await Promise.all([
                    getValidatedEcosystem(request, ctx, kv),
                    kvListAllKeys(kv, 'pvp:room:')
                ]);
                const pvpCfg = sanitizePvpConfig(ecosystem.pvpConfig);
                const winOpen = isPvpWindowOpenWita(pvpCfg, now);
                const rooms = [];
                await runPool(roomKeys.slice(-40), 10, async (rk) => {
                    const r = await kvGetJson(kv, rk).catch(() => null);
                    if (!r || typeof r !== 'object') return;
                    if (r.status === 'ACTIVE' && r.endsAt && now >= Number(r.endsAt) && !r.settled) {
                        const hPct = (Number(r.hostHp) || 0) / Math.max(1, Number(r.hostMaxHp) || 1);
                        const gPct = (Number(r.guestHp) || 0) / Math.max(1, Number(r.guestMaxHp) || 1);
                        const winId = Math.abs(hPct - gPct) < 0.001 ? '' : (hPct > gPct ? r.hostId : r.guestId);
                        await settlePvpRoomEscrow(kv, r, winId, 'Waktu duel 15 menit berakhir (WITA).', ecosystem, now);
                    }
                    rooms.push(r);
                });
                rooms.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
                return jsonResponse({
                    ok: true,
                    pvpConfig: pvpCfg,
                    windowOpen: winOpen.open,
                    windowReason: winOpen.reason || '',
                    witaTime: formatWitaDateTime(now),
                    rooms,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/pvp/room/create' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                if (!isValidAccountId(accId)) {
                    return jsonResponse({ ok: false, error: 'accountId wajib valid.' }, 400);
                }
                const pAuth = await verifyPlayerAuth(kv, env, request, accId, body, url);
                if (!pAuth.ok) {
                    return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
                }
                const now = Date.now();
                const [{ ecosystem }, playerDoc] = await Promise.all([
                    getValidatedEcosystem(request, ctx, kv),
                    kvGetJson(kv, `player:${accId}`).catch(() => null)
                ]);
                if (!playerDoc || typeof playerDoc !== 'object') {
                    return jsonResponse({ ok: false, error: 'Akun belum terdaftar di server.' }, 404);
                }
                if (playerDoc.cheatFlagged || playerDoc.suspendedUntil > now) {
                    return jsonResponse({ ok: false, error: 'Akun tidak diizinkan mengikuti PvP saat ini.' }, 403);
                }
                const pvpCfg = sanitizePvpConfig(ecosystem.pvpConfig);
                const winOpen = isPvpWindowOpenWita(pvpCfg, now);
                if (!winOpen.open) {
                    return jsonResponse({ ok: false, error: winOpen.reason }, 403);
                }
                const wagerGold = Math.floor(clampNumber(body && body.wagerGold, 0, pvpCfg.maxWagerGold, 0));
                const durationSec = Math.floor(clampNumber(body && body.durationSec, Math.max(900, pvpCfg.minDurationSec), 3600, Math.max(900, pvpCfg.minDurationSec)));
                const hostGold = getAuthoritativePlayerGold(playerDoc);
                if (hostGold < wagerGold) {
                    return jsonResponse({ ok: false, error: `Gold taruhan kurang (butuh ${wagerGold}, saldo ${hostGold}).` }, 400);
                }

                const sdPl = (playerDoc.saveData && playerDoc.saveData.player) ? playerDoc.saveData.player : {};
                const hostStats = (body && body.combatStats && typeof body.combatStats === 'object') ? body.combatStats : {};
                const hostMaxHp = pvpCfg.equalizeStats ? 1200 : Math.floor(clampNumber(hostStats.maxHp, 100, 500000, 400));
                const hostMaxMp = pvpCfg.equalizeStats ? 300 : Math.floor(clampNumber(hostStats.maxMp, 50, 100000, 120));
                const hostAtk = pvpCfg.equalizeStats ? 95 : Math.floor(clampNumber(hostStats.atk, 10, 100000, 45));
                const hostDef = pvpCfg.equalizeStats ? 55 : Math.floor(clampNumber(hostStats.def, 0, 100000, 25));

                let nextHostGold = hostGold;
                if (wagerGold > 0) {
                    nextHostGold = syncGoldIntoPlayerDoc(playerDoc, hostGold - wagerGold);
                    playerDoc.updatedAt = now;
                    await kv.setItem(`player:${accId}`, JSON.stringify(playerDoc));
                }

                const roomId = `PVP_${Date.now().toString(36).toUpperCase().slice(-5)}${Math.floor(Math.random() * 90 + 10)}`;
                const room = {
                    roomId,
                    title: sanitizePlainText((body && body.title) || `Duel ${playerDoc.playerName || sdPl.name || accId}`, 48),
                    status: 'WAITING',
                    settled: false,
                    hostId: accId,
                    hostName: sanitizePlainText(playerDoc.playerName || sdPl.name || accId, 32),
                    hostLevel: Math.max(1, parseInt(playerDoc.level || sdPl.level, 10) || 1),
                    hostRank: String(playerDoc.rankTier || 'F').toUpperCase(),
                    hostSkinId: pvpCfg.allowSkins ? sanitizePlainText(sdPl.activeSkinId || '', 48) : '',
                    hostHp: hostMaxHp,
                    hostMaxHp,
                    hostMp: hostMaxMp,
                    hostMaxMp,
                    hostAtk,
                    hostDef,
                    hostDefending: false,
                    hostPotionsLeft: pvpCfg.allowPotions ? 3 : 0,
                    guestId: '',
                    guestName: '',
                    guestLevel: 1,
                    guestRank: 'F',
                    guestSkinId: '',
                    guestHp: 0,
                    guestMaxHp: 0,
                    guestMp: 0,
                    guestMaxMp: 0,
                    guestAtk: 0,
                    guestDef: 0,
                    guestDefending: false,
                    guestPotionsLeft: 0,
                    wagerGold,
                    escrowGold: wagerGold,
                    durationSec,
                    rulesSnapshot: pvpCfg,
                    turnAccountId: accId,
                    turnNumber: 1,
                    logs: [`[${formatWitaDateTime(now)}] ${sanitizePlainText(playerDoc.playerName || accId, 24)} membuka Arena Duel (Taruhan: ${wagerGold} Gold, Durasi: ${Math.round(durationSec / 60)} Menit).`],
                    createdAt: now,
                    createdAtWita: formatWitaDateTime(now),
                    startedAt: 0,
                    endsAt: 0,
                    updatedAt: now
                };
                await kv.setItem(`pvp:room:${roomId}`, JSON.stringify(room), { expirationTtl: 86400 });
                return jsonResponse({ ok: true, room, gold: nextHostGold, serverTime: now }, 200);
            }

            if (path === '/api/pvp/room/join' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                const roomId = sanitizePlainText((body && body.roomId) || '', 32);
                if (!isValidAccountId(accId) || !roomId) {
                    return jsonResponse({ ok: false, error: 'accountId dan roomId wajib valid.' }, 400);
                }
                const pAuth = await verifyPlayerAuth(kv, env, request, accId, body, url);
                if (!pAuth.ok) {
                    return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
                }
                const now = Date.now();
                const [{ ecosystem }, room, guestDoc] = await Promise.all([
                    getValidatedEcosystem(request, ctx, kv),
                    kvGetJson(kv, `pvp:room:${roomId}`).catch(() => null),
                    kvGetJson(kv, `player:${accId}`).catch(() => null)
                ]);
                if (!room || typeof room !== 'object') {
                    return jsonResponse({ ok: false, error: 'Room PvP tidak ditemukan.' }, 404);
                }
                if (room.status !== 'WAITING' || room.guestId) {
                    return jsonResponse({ ok: false, error: 'Room PvP sudah penuh atau selesai.' }, 409);
                }
                if (normalizeAccountId(room.hostId) === accId) {
                    return jsonResponse({ ok: false, error: 'Tidak bisa melawan diri sendiri.' }, 400);
                }
                if (!guestDoc || typeof guestDoc !== 'object' || guestDoc.cheatFlagged || guestDoc.suspendedUntil > now) {
                    return jsonResponse({ ok: false, error: 'Akun penantang tidak valid atau terkunci.' }, 403);
                }
                const pvpCfg = sanitizePvpConfig(ecosystem.pvpConfig);
                const wagerGold = Math.max(0, Math.floor(Number(room.wagerGold) || 0));
                const guestGold = getAuthoritativePlayerGold(guestDoc);
                if (guestGold < wagerGold) {
                    return jsonResponse({ ok: false, error: `Gold taruhan tidak cukup (butuh ${wagerGold}, saldo ${guestGold}).` }, 400);
                }

                let nextGuestGold = guestGold;
                if (wagerGold > 0) {
                    nextGuestGold = syncGoldIntoPlayerDoc(guestDoc, guestGold - wagerGold);
                    guestDoc.updatedAt = now;
                    await kv.setItem(`player:${accId}`, JSON.stringify(guestDoc));
                }

                const sdPl = (guestDoc.saveData && guestDoc.saveData.player) ? guestDoc.saveData.player : {};
                const gStats = (body && body.combatStats && typeof body.combatStats === 'object') ? body.combatStats : {};
                const eq = Boolean((room.rulesSnapshot && room.rulesSnapshot.equalizeStats) ?? pvpCfg.equalizeStats);
                const gMaxHp = eq ? 1200 : Math.floor(clampNumber(gStats.maxHp, 100, 500000, 400));
                const gMaxMp = eq ? 300 : Math.floor(clampNumber(gStats.maxMp, 50, 100000, 120));
                const gAtk = eq ? 95 : Math.floor(clampNumber(gStats.atk, 10, 100000, 45));
                const gDef = eq ? 55 : Math.floor(clampNumber(gStats.def, 0, 100000, 25));

                const durMs = Math.max(900, Math.floor(Number(room.durationSec) || 900)) * 1000;
                room.guestId = accId;
                room.guestName = sanitizePlainText(guestDoc.playerName || sdPl.name || accId, 32);
                room.guestLevel = Math.max(1, parseInt(guestDoc.level || sdPl.level, 10) || 1);
                room.guestRank = String(guestDoc.rankTier || 'F').toUpperCase();
                room.guestSkinId = pvpCfg.allowSkins ? sanitizePlainText(sdPl.activeSkinId || '', 48) : '';
                room.guestHp = gMaxHp;
                room.guestMaxHp = gMaxHp;
                room.guestMp = gMaxMp;
                room.guestMaxMp = gMaxMp;
                room.guestAtk = gAtk;
                room.guestDef = gDef;
                room.guestDefending = false;
                room.guestPotionsLeft = pvpCfg.allowPotions ? 3 : 0;
                room.escrowGold = (Number(room.escrowGold) || 0) + wagerGold;
                room.status = 'ACTIVE';
                room.startedAt = now;
                room.endsAt = now + durMs;
                room.turnAccountId = room.hostId;
                room.updatedAt = now;
                room.logs = (Array.isArray(room.logs) ? room.logs : []).concat([
                    `⚔️ ${room.guestName} bergabung! Total Pot Escrow: ${room.escrowGold} Gold. Giliran pertama: ${room.hostName}.`
                ]).slice(-40);

                await kv.setItem(`pvp:room:${roomId}`, JSON.stringify(room), { expirationTtl: 86400 });
                return jsonResponse({ ok: true, room, gold: nextGuestGold, serverTime: now }, 200);
            }

            if (path === '/api/pvp/room/action' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                const roomId = sanitizePlainText((body && body.roomId) || '', 32);
                const action = String((body && body.action) || 'attack').toLowerCase();
                if (!isValidAccountId(accId) || !roomId) {
                    return jsonResponse({ ok: false, error: 'accountId dan roomId wajib valid.' }, 400);
                }
                const pAuth = await verifyPlayerAuth(kv, env, request, accId, body, url);
                if (!pAuth.ok) {
                    return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
                }
                const now = Date.now();
                const [{ ecosystem }, room] = await Promise.all([
                    getValidatedEcosystem(request, ctx, kv),
                    kvGetJson(kv, `pvp:room:${roomId}`).catch(() => null)
                ]);
                if (!room || typeof room !== 'object') {
                    return jsonResponse({ ok: false, error: 'Room PvP tidak ditemukan.' }, 404);
                }
                if (room.status !== 'ACTIVE' || room.settled) {
                    return jsonResponse({ ok: false, error: 'Pertandingan PvP tidak aktif.' }, 409);
                }
                const isHost = accId === normalizeAccountId(room.hostId);
                const isGuest = accId === normalizeAccountId(room.guestId);
                if (!isHost && !isGuest) {
                    return jsonResponse({ ok: false, error: 'Anda bukan peserta duel ini.' }, 403);
                }

                if (room.endsAt && now >= Number(room.endsAt)) {
                    const hPct = room.hostHp / Math.max(1, room.hostMaxHp);
                    const gPct = room.guestHp / Math.max(1, room.guestMaxHp);
                    const winId = Math.abs(hPct - gPct) < 0.001 ? '' : (hPct > gPct ? room.hostId : room.guestId);
                    const settled = await settlePvpRoomEscrow(kv, room, winId, 'Waktu duel habis.', ecosystem, now);
                    return jsonResponse({ ok: true, settled: true, ...settled, serverTime: now }, 200);
                }

                if (action === 'surrender') {
                    const winId = isHost ? room.guestId : room.hostId;
                    room.logs = (room.logs || []).concat([`🏳️ ${(isHost ? room.hostName : room.guestName)} menyerah!`]).slice(-40);
                    const settled = await settlePvpRoomEscrow(kv, room, winId, 'Lawan menyerah.', ecosystem, now);
                    return jsonResponse({ ok: true, settled: true, ...settled, serverTime: now }, 200);
                }

                if (normalizeAccountId(room.turnAccountId) !== accId) {
                    return jsonResponse({ ok: false, error: 'Belum giliran Anda.' }, 409);
                }

                const actorName = isHost ? room.hostName : room.guestName;
                const oppName = isHost ? room.guestName : room.hostName;
                const aAtk = isHost ? room.hostAtk : room.guestAtk;
                const dDef = isHost ? room.guestDef : room.hostDef;
                const oppDefending = isHost ? room.guestDefending : room.hostDefending;
                const rules = room.rulesSnapshot || sanitizePvpConfig(ecosystem.pvpConfig);

                if (isHost) room.hostDefending = false;
                else room.guestDefending = false;

                let logLine = '';
                if (action === 'defend') {
                    if (isHost) {
                        room.hostDefending = true;
                        room.hostMp = Math.min(room.hostMaxMp, room.hostMp + Math.max(12, Math.round(room.hostMaxMp * 0.12)));
                    } else {
                        room.guestDefending = true;
                        room.guestMp = Math.min(room.guestMaxMp, room.guestMp + Math.max(12, Math.round(room.guestMaxMp * 0.12)));
                    }
                    logLine = `🛡️ ${actorName} memasang kuda-kuda bertahan & memulihkan MP.`;
                } else if (action === 'potion') {
                    if (!rules.allowPotions) {
                        return jsonResponse({ ok: false, error: 'Potion dilarang pada mode PvP ini.' }, 400);
                    }
                    const potsLeft = isHost ? room.hostPotionsLeft : room.guestPotionsLeft;
                    if (potsLeft <= 0) {
                        return jsonResponse({ ok: false, error: 'Jatah Potion duel sudah habis.' }, 400);
                    }
                    if (isHost) {
                        room.hostPotionsLeft -= 1;
                        const heal = Math.max(30, Math.round(room.hostMaxHp * 0.30));
                        room.hostHp = Math.min(room.hostMaxHp, room.hostHp + heal);
                        logLine = `🧪 ${actorName} meminum Potion (+${heal} HP, sisa ${room.hostPotionsLeft}).`;
                    } else {
                        room.guestPotionsLeft -= 1;
                        const heal = Math.max(30, Math.round(room.guestMaxHp * 0.30));
                        room.guestHp = Math.min(room.guestMaxHp, room.guestHp + heal);
                        logLine = `🧪 ${actorName} meminum Potion (+${heal} HP, sisa ${room.guestPotionsLeft}).`;
                    }
                } else if (action === 'skill') {
                    const curMp = isHost ? room.hostMp : room.guestMp;
                    const cost = 25;
                    if (curMp < cost) {
                        return jsonResponse({ ok: false, error: `MP kurang untuk Skill Duel (butuh ${cost} MP).` }, 400);
                    }
                    if (isHost) room.hostMp -= cost;
                    else room.guestMp -= cost;
                    const rawDmg = Math.max(12, Math.round((aAtk * 1.55 - dDef * 0.35) * (oppDefending ? 0.55 : 1)));
                    if (isHost) {
                        room.guestHp = Math.max(0, room.guestHp - rawDmg);
                        room.guestDefending = false;
                    } else {
                        room.hostHp = Math.max(0, room.hostHp - rawDmg);
                        room.hostDefending = false;
                    }
                    logLine = `⚡ ${actorName} melepaskan Skill Duel ke ${oppName} (-${rawDmg} HP)!`;
                } else {
                    const rawDmg = Math.max(6, Math.round((aAtk * 1.0 - dDef * 0.45) * (oppDefending ? 0.50 : 1)));
                    if (isHost) {
                        room.guestHp = Math.max(0, room.guestHp - rawDmg);
                        room.guestDefending = false;
                    } else {
                        room.hostHp = Math.max(0, room.hostHp - rawDmg);
                        room.hostDefending = false;
                    }
                    logLine = `⚔️ ${actorName} menyerang ${oppName} (-${rawDmg} HP).`;
                }

                room.logs = (room.logs || []).concat([logLine]).slice(-40);
                room.turnNumber = (Number(room.turnNumber) || 1) + 1;
                room.updatedAt = now;

                if (room.hostHp <= 0 || room.guestHp <= 0) {
                    const winId = room.guestHp <= 0 ? room.hostId : room.guestId;
                    const settled = await settlePvpRoomEscrow(kv, room, winId, 'KO dalam Arena Duel!', ecosystem, now);
                    return jsonResponse({ ok: true, settled: true, ...settled, serverTime: now }, 200);
                }

                room.turnAccountId = isHost ? room.guestId : room.hostId;
                await kv.setItem(`pvp:room:${roomId}`, JSON.stringify(room), { expirationTtl: 86400 });
                return jsonResponse({ ok: true, settled: false, room, serverTime: now }, 200);
            }

            if (path === '/api/pvp/room/settle' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const roomId = sanitizePlainText((body && body.roomId) || '', 32);
                const accId = normalizeAccountId(body && body.accountId);
                const mode = String((body && body.mode) || 'auto').toLowerCase();
                if (!roomId) {
                    return jsonResponse({ ok: false, error: 'roomId wajib diisi.' }, 400);
                }
                const now = Date.now();
                const [{ ecosystem }, room] = await Promise.all([
                    getValidatedEcosystem(request, ctx, kv),
                    kvGetJson(kv, `pvp:room:${roomId}`).catch(() => null)
                ]);
                if (!room || typeof room !== 'object') {
                    return jsonResponse({ ok: false, error: 'Room PvP tidak ditemukan.' }, 404);
                }
                if (room.settled) {
                    return jsonResponse({ ok: true, alreadySettled: true, room, serverTime: now }, 200);
                }

                if (mode === 'admin_refund') {
                    const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                    if (!auth.ok) return denyAuth(auth);
                    const settled = await settlePvpRoomEscrow(kv, room, '', 'Ditutup & Refund oleh Admin.', ecosystem, now);
                    return jsonResponse({ ok: true, settled: true, ...settled, serverTime: now }, 200);
                }

                if (room.status === 'WAITING' && accId && accId === normalizeAccountId(room.hostId)) {
                    const pAuth = await verifyPlayerAuth(kv, env, request, accId, body, url);
                    if (!pAuth.ok) {
                        return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
                    }
                    const settled = await settlePvpRoomEscrow(kv, room, '', 'Host membatalkan antrean PvP (Refund).', ecosystem, now);
                    return jsonResponse({ ok: true, settled: true, ...settled, serverTime: now }, 200);
                }

                if (room.status === 'ACTIVE' && room.endsAt && now >= Number(room.endsAt)) {
                    const hPct = room.hostHp / Math.max(1, room.hostMaxHp);
                    const gPct = room.guestHp / Math.max(1, room.guestMaxHp);
                    const winId = Math.abs(hPct - gPct) < 0.001 ? '' : (hPct > gPct ? room.hostId : room.guestId);
                    const settled = await settlePvpRoomEscrow(kv, room, winId, 'Waktu duel berakhir.', ecosystem, now);
                    return jsonResponse({ ok: true, settled: true, ...settled, serverTime: now }, 200);
                }

                return jsonResponse({ ok: false, error: 'Pertandingan PvP masih berlangsung.' }, 409);
            }

            // ---------- KUNCI BUG & BUG AI V2 ('logs:bug_reports') ----------
            if (path === '/api/bugs/list' && request.method === 'GET') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const doc = (await kvGetJson(kv, BUG_REPORTS_KEY).catch(() => null)) || { logs: [], autoHealHistory: [] };
                return jsonResponse({ ok: true, bugReports: doc, serverTime: Date.now() }, 200);
            }

            if (path === '/api/bugs/report' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const message = sanitizePlainText(body && body.message, 600);
                if (!message) {
                    return jsonResponse({ ok: false, error: 'Pesan laporan bug wajib diisi.' }, 400);
                }
                const accId = normalizeAccountId(body && body.accountId);
                const category = sanitizePlainText((body && body.category) || 'player_bug_report', 48);
                const severity = sanitizePlainText((body && body.severity) || 'medium', 24);
                const now = Date.now();
                const updated = await appendBugLogEntry(kv, {
                    accountId: isValidAccountId(accId) ? accId : '',
                    category,
                    severity,
                    message,
                    userAgent: body && body.userAgent,
                    recentLogs: body && body.recentLogs,
                    diagSnapshot: body && body.diagSnapshot,
                    context: (body && body.context && typeof body.context === 'object') ? body.context : null
                });
                return jsonResponse({ ok: true, saved: true, bugReports: updated, serverTime: now }, 200);
            }

            if (path === '/api/bugs/merge-duplicates' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const now = Date.now();
                const doc = (await kvGetJson(kv, BUG_REPORTS_KEY).catch(() => null)) || { logs: [], autoHealHistory: [] };
                const logs = Array.isArray(doc.logs) ? doc.logs : [];
                const mergedMap = new Map();
                let mergedCount = 0;
                for (const item of logs) {
                    if (!item || typeof item !== 'object') continue;
                    const fp = `${item.status || 'open'}|${makeBugFingerprint(item)}`;
                    if (!mergedMap.has(fp)) {
                        mergedMap.set(fp, { ...item, count: Math.max(1, parseInt(item.count, 10) || 1) });
                    } else {
                        const prev = mergedMap.get(fp);
                        prev.count += Math.max(1, parseInt(item.count, 10) || 1);
                        if ((Number(item.lastSeenAt || item.createdAt) || 0) > (Number(prev.lastSeenAt || prev.createdAt) || 0)) {
                            prev.lastSeenAt = Number(item.lastSeenAt || item.createdAt) || now;
                            prev.lastWitaTime = item.lastWitaTime || item.witaTime || formatWitaDateTime(now);
                            if (item.diagSnapshot) prev.diagSnapshot = item.diagSnapshot;
                            if (Array.isArray(item.recentLogs) && item.recentLogs.length) prev.recentLogs = item.recentLogs;
                        }
                        mergedCount++;
                    }
                }
                const nextDoc = { ...doc, logs: Array.from(mergedMap.values()).slice(0, 200), updatedAt: now };
                await kv.setItem(BUG_REPORTS_KEY, JSON.stringify(nextDoc));
                return jsonResponse({ ok: true, mergedCount, bugReports: nextDoc, serverTime: now }, 200);
            }

            if (path === '/api/bugs/clear-resolved' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const now = Date.now();
                const doc = (await kvGetJson(kv, BUG_REPORTS_KEY).catch(() => null)) || { logs: [], autoHealHistory: [] };
                const prevLogs = Array.isArray(doc.logs) ? doc.logs : [];
                const keptLogs = prevLogs.filter(l => l && l.status !== 'resolved' && l.status !== 'auto_healed');
                const clearedCount = prevLogs.length - keptLogs.length;
                const nextDoc = { ...doc, logs: keptLogs, updatedAt: now };
                await kv.setItem(BUG_REPORTS_KEY, JSON.stringify(nextDoc));
                return jsonResponse({ ok: true, clearedCount, bugReports: nextDoc, serverTime: now }, 200);
            }

            if (path === '/api/bugs/scan' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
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
                    const epochSyncRes = applySeasonEpochSyncToPlayer(pDoc, ecosystem);
                    const epochChanged = Boolean(epochSyncRes && epochSyncRes.changed);
                    const patch = computePlayerHealPatch(pDoc, ecosystem, now);
                    if (patch || epochChanged) {
                        if (patch) patches.push(patch);
                        await kv.setItem(k, JSON.stringify(pDoc));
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
                        economyDiscrepancy: audit.discrepancy,
                        hashMatch: audit.hashMatch
                    },
                    updatedAt: now
                };
                await kv.setItem(BUG_REPORTS_KEY, JSON.stringify(nextBugDoc));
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
                if (!auth.ok) return denyAuth(auth);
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
                        await kv.setItem(`player:${accId}`, JSON.stringify(pDoc));
                    }
                }

                const bugId = String((body && body.bugId) || '').trim();
                const bugDoc = (await kvGetJson(kv, BUG_REPORTS_KEY).catch(() => null)) || { logs: [], autoHealHistory: [] };
                if (bugId && Array.isArray(bugDoc.logs)) {
                    bugDoc.logs = bugDoc.logs.map(l => (l && l.id === bugId) ? { ...l, status: 'resolved', resolvedAt: now, resolvedAtWita: formatWitaDateTime(now) } : l);
                }
                if (appliedPatch) {
                    bugDoc.autoHealHistory = [appliedPatch].concat(Array.isArray(bugDoc.autoHealHistory) ? bugDoc.autoHealHistory : []).slice(0, 100);
                }
                bugDoc.updatedAt = now;
                await kv.setItem(BUG_REPORTS_KEY, JSON.stringify(bugDoc));
                return jsonResponse({ ok: true, appliedPatch, bugReports: bugDoc, serverTime: now }, 200);
            }

            // ---------- MODE BATTLE ROYALE HYBRID: ALTA SURVIVAL ARENA (10-16 SLOT, BADAI ALTA, ESCROW 1:1) ----------
            if (path === '/api/arena/lobby' && request.method === 'GET') {
                const now = Date.now();
                const [{ ecosystem }, roomKeys] = await Promise.all([
                    getValidatedEcosystem(request, ctx, kv),
                    kvListAllKeys(kv, ARENA_ROOM_PREFIX)
                ]);
                const rooms = [];
                await runPool(roomKeys.slice(-20), 8, async (rk) => {
                    const r = await kvGetJson(kv, rk).catch(() => null);
                    if (r && typeof r === 'object') rooms.push(r);
                });
                rooms.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
                return jsonResponse({
                    ok: true,
                    rooms,
                    pvpConfig: sanitizePvpConfig(ecosystem.pvpConfig),
                    witaTime: formatWitaDateTime(now),
                    serverTime: now
                }, 200);
            }

            if (path === '/api/arena/join' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                if (!isValidAccountId(accId)) {
                    return jsonResponse({ ok: false, error: 'accountId wajib valid.' }, 400);
                }
                const pAuth = await verifyPlayerAuth(kv, env, request, accId, body, url);
                if (!pAuth.ok) {
                    return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
                }
                const now = Date.now();
                const txId = sanitizePlainText((body && body.txId) || '', 80);
                const [{ ecosystem }, { vault }, playerDoc, playerKeys] = await Promise.all([
                    getValidatedEcosystem(request, ctx, kv),
                    loadGoldVaultWithMintTick(kv, now),
                    kvGetJson(kv, `player:${accId}`).catch(() => null),
                    kvListAllKeys(kv, 'player:')
                ]);
                if (!playerDoc || typeof playerDoc !== 'object') {
                    return jsonResponse({ ok: false, error: 'Akun belum terdaftar di server.' }, 404);
                }
                if (playerDoc.cheatFlagged || playerDoc.suspendedUntil > now) {
                    return jsonResponse({ ok: false, error: 'Akun tidak diizinkan memasuki Survival Arena.' }, 403);
                }

                const entryFeeGold = Math.max(0, Math.min(50000, Math.floor(Number(body && body.entryFeeGold) || 0)));
                const targetSlots = Math.max(10, Math.min(16, parseInt(body && body.slots, 10) || 12));
                const pGold = getAuthoritativePlayerGold(playerDoc);
                if (entryFeeGold > 0 && pGold < entryFeeGold) {
                    return jsonResponse({ ok: false, error: `Tiket Survival Arena butuh ${entryFeeGold} Gold (saldo ${pGold}).` }, 400);
                }
                if (txId && hasProcessedTx(vault, txId)) {
                    return jsonResponse({ ok: false, error: 'Transaksi tiket Survival Arena sudah diproses sebelumnya.' }, 409);
                }

                let nextGold = pGold;
                if (entryFeeGold > 0) {
                    nextGold = syncGoldIntoPlayerDoc(playerDoc, pGold - entryFeeGold);
                    playerDoc.stateRevision = Math.max(0, parseInt(playerDoc.stateRevision, 10) || 0) + 1;
                    playerDoc.updatedAt = now;
                    recordProcessedTx(vault, txId || `ARENA_JOIN_${accId}_${now}`, { action: 'ARENA_ESCROW_IN', accId, entryFeeGold });
                    await kv.setItem(`player:${accId}`, JSON.stringify(playerDoc));
                }

                const sdPl = (playerDoc.saveData && playerDoc.saveData.player) || {};
                const pStats = (body && body.combatStats && typeof body.combatStats === 'object') ? body.combatStats : {};
                const pMaxHp = Math.floor(clampNumber(pStats.maxHp, 150, 500000, 480));
                const pMaxMp = Math.floor(clampNumber(pStats.maxMp, 60, 100000, 150));
                const pAtk = Math.floor(clampNumber(pStats.atk, 15, 100000, 52));
                const pDef = Math.floor(clampNumber(pStats.def, 0, 100000, 26));

                const combatants = [{
                    id: accId,
                    name: sanitizePlainText(playerDoc.playerName || sdPl.name || accId, 32),
                    kind: 'PLAYER',
                    level: Math.max(1, parseInt(playerDoc.level || sdPl.level, 10) || 1),
                    rankTier: String(playerDoc.rankTier || 'F').toUpperCase(),
                    hp: pMaxHp,
                    maxHp: pMaxHp,
                    mp: pMaxMp,
                    maxMp: pMaxMp,
                    atk: pAtk,
                    def: pDef,
                    eliminated: false,
                    kills: 0,
                    cooldowns: {},
                    lastActionAt: 0
                }];

                // Auto-fill Hybrid: Ghost offline snapshots dari player lain + Bot AI (0 minting Gold!)
                let ghostAdded = 0;
                for (const pk of playerKeys) {
                    if (combatants.length >= targetSlots || ghostAdded >= 4) break;
                    const gId = normalizeAccountId(pk.slice('player:'.length));
                    if (!gId || gId === accId) continue;
                    const gDoc = await kvGetJson(kv, pk).catch(() => null);
                    if (!gDoc || typeof gDoc !== 'object') continue;
                    const gSd = (gDoc.saveData && gDoc.saveData.player) || {};
                    const gLv = Math.max(1, parseInt(gDoc.level || gSd.level, 10) || 1);
                    const gHp = Math.max(220, Math.round(pMaxHp * (0.82 + Math.random() * 0.25)));
                    combatants.push({
                        id: `GHOST_${gId}`,
                        originAccountId: gId,
                        name: `[Ghost] ${sanitizePlainText(gDoc.playerName || gSd.name || gId, 24)}`,
                        kind: 'GHOST',
                        level: gLv,
                        rankTier: String(gDoc.rankTier || 'F').toUpperCase(),
                        hp: gHp,
                        maxHp: gHp,
                        mp: 120,
                        maxMp: 120,
                        atk: Math.max(18, Math.round(pAtk * (0.82 + Math.random() * 0.22))),
                        def: Math.max(8, Math.round(pDef * (0.80 + Math.random() * 0.25))),
                        eliminated: false,
                        kills: 0
                    });
                    ghostAdded++;
                }

                const botArchetypes = [
                    'Shadow Blade', 'Arcane Warden', 'Iron Vanguard', 'Crimson Archer',
                    'Frost Sentinel', 'Gale Assassin', 'Solar Paladin', 'Abyssal Duelist',
                    'Chrono Mage', 'Storm Breaker', 'Obsidian Knight', 'Emerald Monk',
                    'Silver Ranger', 'Phantom Striker', 'Starlight Cleric'
                ];
                let botIdx = 0;
                while (combatants.length < targetSlots) {
                    const bName = botArchetypes[botIdx % botArchetypes.length];
                    const scale = 0.78 + ((botIdx % 5) * 0.08);
                    const bHp = Math.max(200, Math.round(pMaxHp * scale));
                    combatants.push({
                        id: `BOT_${botIdx + 1}`,
                        name: `[Bot] ${bName}`,
                        kind: 'BOT',
                        level: Math.max(1, combatants[0].level + (botIdx % 3) - 1),
                        rankTier: combatants[0].rankTier,
                        hp: bHp,
                        maxHp: bHp,
                        mp: 100,
                        maxMp: 100,
                        atk: Math.max(16, Math.round(pAtk * scale)),
                        def: Math.max(6, Math.round(pDef * scale)),
                        eliminated: false,
                        kills: 0
                    });
                    botIdx++;
                }

                const roomId = `ARENA_${now.toString(36).toUpperCase().slice(-5)}${Math.floor(Math.random() * 90 + 10)}`;
                const room = {
                    roomId,
                    mode: 'SURVIVAL_HYBRID',
                    status: 'ACTIVE',
                    settled: false,
                    hostId: accId,
                    realPlayerCount: 1,
                    hasBotOrGhost: true,
                    escrowGold: entryFeeGold,
                    entryFeeGold,
                    round: 1,
                    safeZoneRadiusPct: 100,
                    stormDamagePct: 0,
                    combatants,
                    winnerId: '',
                    winnerName: '',
                    logs: [`[${formatWitaDateTime(now)}] 🌪️ ALTA Survival Arena dimulai (${combatants.length} Petarung Hybrid, Zona Aman 100%).`],
                    createdAt: now,
                    updatedAt: now
                };

                await kv.setItem(`${ARENA_ROOM_PREFIX}${roomId}`, JSON.stringify(room), { expirationTtl: 86400 });
                let chainBlock = null;
                if (entryFeeGold > 0) {
                    await sealVaultHash(kv, vault);
                    await kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault));
                    const sealed = await appendChainBlock(kv, env, 'ARENA_ESCROW_LOCK', { txId, roomId, accountId: accId, escrowGold: entryFeeGold }, vault, ecosystem, now).catch(() => null);
                    chainBlock = sealed ? sealed.block.publicSummary : null;
                }
                await purgeHybridEdgeKeys(request, [`player:${accId}`, ECONOMY_VAULT_KEY]);

                return jsonResponse({
                    ok: true,
                    room,
                    gold: nextGold,
                    stateRevision: playerDoc.stateRevision || 1,
                    chainBlock,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/arena/action' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                const roomId = sanitizePlainText((body && body.roomId) || '', 32);
                const action = String((body && body.action) || 'attack').toLowerCase();
                if (!isValidAccountId(accId) || !roomId) {
                    return jsonResponse({ ok: false, error: 'accountId dan roomId wajib valid.' }, 400);
                }
                const pAuth = await verifyPlayerAuth(kv, env, request, accId, body, url);
                if (!pAuth.ok) {
                    return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
                }
                const now = Date.now();
                const [{ ecosystem }, { vault }, room, playerDoc] = await Promise.all([
                    getValidatedEcosystem(request, ctx, kv),
                    loadGoldVaultWithMintTick(kv, now),
                    kvGetJson(kv, `${ARENA_ROOM_PREFIX}${roomId}`).catch(() => null),
                    kvGetJson(kv, `player:${accId}`).catch(() => null)
                ]);
                if (!room || typeof room !== 'object') {
                    return jsonResponse({ ok: false, error: 'Room Survival Arena tidak ditemukan.' }, 404);
                }
                if (room.settled || room.status !== 'ACTIVE') {
                    return jsonResponse({ ok: true, settled: true, room, serverTime: now }, 200);
                }
                const actor = (room.combatants || []).find(c => c && c.id === accId);
                if (!actor) {
                    return jsonResponse({ ok: false, error: 'Anda bukan peserta Survival Arena ini.' }, 403);
                }

                const ownedSkills = (playerDoc && playerDoc.saveData && playerDoc.saveData.player && Array.isArray(playerDoc.saveData.player.skills))
                    ? playerDoc.saveData.player.skills : undefined;
                const guard = validateCombatActionServer(actor, {
                    action,
                    skillId: body && body.skillId,
                    artifactId: body && body.artifactId,
                    mpCost: action === 'skill' ? 25 : (action === 'artifact' ? 35 : 0),
                    cooldownKey: action === 'skill' ? (body && body.skillId ? `skill:${body.skillId}` : 'skill') : ''
                }, { now, ownedSkillIds: ownedSkills, minIntervalMs: 180 });
                if (!guard.ok) {
                    return jsonResponse({ ok: false, combatGuardBlocked: true, code: guard.code, error: guard.reason }, 403);
                }

                const aliveBefore = room.combatants.filter(c => c && !c.eliminated && c.hp > 0);
                const opponents = aliveBefore.filter(c => c.id !== accId);
                if (opponents.length === 0) {
                    room.settled = true;
                    room.status = 'FINISHED';
                    room.winnerId = accId;
                    room.winnerName = actor.name;
                    await kv.setItem(`${ARENA_ROOM_PREFIX}${roomId}`, JSON.stringify(room), { expirationTtl: 86400 });
                    return jsonResponse({ ok: true, settled: true, room, serverTime: now }, 200);
                }

                const requestedTargetId = String((body && body.targetId) || '').trim();
                const target = (requestedTargetId && opponents.find(c => c.id === requestedTargetId || normalizeAccountId(c.id) === normalizeAccountId(requestedTargetId))) || opponents[0];
                const roundLogs = [];
                let playerDamage = 0;
                actor.lastActionAt = now;
                if (action === 'defend') {
                    actor.mp = Math.min(actor.maxMp, actor.mp + Math.max(15, Math.round(actor.maxMp * 0.16)));
                    actor.hp = Math.min(actor.maxHp, actor.hp + Math.round(actor.maxHp * 0.08));
                    roundLogs.push(`🛡️ [Ronde ${room.round}] ${actor.name} bertahan di zona aman (+MP & +HP).`);
                } else {
                    const mult = action === 'skill' ? 1.65 : (action === 'artifact' ? 1.9 : 1.0);
                    const mpCost = action === 'skill' ? 25 : (action === 'artifact' ? 35 : 0);
                    actor.mp = Math.max(0, actor.mp - mpCost);
                    if (action === 'skill') {
                        if (!actor.cooldowns) actor.cooldowns = {};
                        actor.cooldowns[body && body.skillId ? `skill:${body.skillId}` : 'skill'] = now + 2000;
                    }
                    playerDamage = Math.max(14, Math.round((actor.atk * mult - target.def * 0.35) * (0.92 + Math.random() * 0.16)));
                    target.hp = Math.max(0, target.hp - playerDamage);
                    roundLogs.push(`⚔️ [Ronde ${room.round}] ${actor.name} (${action.toUpperCase()}) menyerang ${target.name} (-${playerDamage} HP)!`);
                    if (target.hp <= 0) {
                        target.eliminated = true;
                        actor.kills = (actor.kills || 0) + 1;
                        roundLogs.push(`💀 ${target.name} tereliminasi oleh ${actor.name}!`);
                    }
                }

                // Target membalas jika masih hidup
                if (!target.eliminated && target.hp > 0) {
                    const defFactor = action === 'defend' ? 0.5 : 1.0;
                    const retDmg = Math.max(6, Math.round((target.atk * 0.9 - actor.def * 0.45) * defFactor));
                    actor.hp = Math.max(0, actor.hp - retDmg);
                    roundLogs.push(`⚡ ${target.name} membalas ke ${actor.name} (-${retDmg} HP).`);
                    if (actor.hp <= 0) {
                        actor.eliminated = true;
                        target.kills = (target.kills || 0) + 1;
                        roundLogs.push(`💀 ${actor.name} gugur melawan ${target.name}!`);
                    }
                }

                // Simulasi duel Bot/Ghost di latar belakang secara ringkas (teks-only log)
                const otherAlive = room.combatants.filter(c => c && !c.eliminated && c.hp > 0 && c.id !== accId && c.id !== target.id);
                let bgEliminated = 0;
                for (let i = 0; i + 1 < otherAlive.length; i += 2) {
                    const a = otherAlive[i];
                    const b = otherAlive[i + 1];
                    const d1 = Math.max(12, Math.round(a.atk * 1.1 - b.def * 0.35));
                    const d2 = Math.max(10, Math.round(b.atk * 1.05 - a.def * 0.35));
                    b.hp = Math.max(0, b.hp - d1);
                    if (b.hp <= 0) {
                        b.eliminated = true;
                        a.kills = (a.kills || 0) + 1;
                        bgEliminated++;
                    } else {
                        a.hp = Math.max(0, a.hp - d2);
                        if (a.hp <= 0) {
                            a.eliminated = true;
                            b.kills = (b.kills || 0) + 1;
                            bgEliminated++;
                        }
                    }
                }
                if (bgEliminated > 0) {
                    roundLogs.push(`📡 Duel Sektor Lain: ${bgEliminated} petarung AI/Ghost tereliminasi di ronde ${room.round}.`);
                }

                // Badai ALTA: zona menyempit & memberi damage eskalasi
                room.round += 1;
                const radiusTable = [100, 80, 60, 40, 22, 10, 5];
                const stormDmgTable = [0, 8, 14, 22, 32, 42, 55];
                const rIdx = Math.min(radiusTable.length - 1, room.round - 1);
                room.safeZoneRadiusPct = radiusTable[rIdx];
                room.stormDamagePct = stormDmgTable[rIdx];
                let stormKills = 0;
                if (room.stormDamagePct > 0) {
                    for (const c of room.combatants) {
                        if (!c || c.eliminated || c.hp <= 0) continue;
                        // Pemain yang bertahan mengurangi separuh damage badai
                        const sFactor = (c.id === accId && action === 'defend') ? 0.5 : (c.kind === 'PLAYER' ? 0.65 : 1.0);
                        const sDmg = Math.max(5, Math.round(c.maxHp * (room.stormDamagePct / 100) * sFactor));
                        c.hp = Math.max(0, c.hp - sDmg);
                        if (c.hp <= 0) {
                            c.eliminated = true;
                            stormKills++;
                        }
                    }
                    roundLogs.push(`🌪️ Badai ALTA menyusut (Zona Aman ${room.safeZoneRadiusPct}%, ${room.stormDamagePct}% HP/ronde${stormKills ? `, ${stormKills} gugur di luar zona` : ''}).`);
                }

                const survivors = room.combatants.filter(c => c && !c.eliminated && c.hp > 0);
                let rewardSummary = null;
                let chainBlock = null;
                if (survivors.length <= 1 || actor.eliminated) {
                    room.settled = true;
                    room.status = 'FINISHED';
                    const winner = survivors[0] || (actor.eliminated ? target : actor);
                    room.winnerId = winner ? winner.id : '';
                    room.winnerName = winner ? winner.name : '';

                    const playerWon = Boolean(winner && winner.id === accId && !actor.eliminated);
                    const pvpCfg = sanitizePvpConfig(ecosystem.pvpConfig);
                    let payoutGold = 0;
                    let taxCollected = 0;
                    const pot = Math.max(0, Math.floor(Number(room.escrowGold) || 0));

                    if (pot > 0 && playerDoc) {
                        if (playerWon) {
                            taxCollected = Math.floor((pot * pvpCfg.taxPercent) / 100);
                            payoutGold = Math.max(0, pot - taxCollected);
                            if (taxCollected > 0) {
                                vault.adminVaultGold += taxCollected;
                                vault.ledgerVersion += 1;
                                vault.updatedAt = now;
                            }
                            syncGoldIntoPlayerDoc(playerDoc, getAuthoritativePlayerGold(playerDoc) + payoutGold);
                        } else {
                            // Jika kalah melawan Bot/Ghost, escrow tiket masuk kembali ke Brankas 1:1 (tanpa bocor)
                            vault.adminVaultGold += pot;
                            vault.ledgerVersion += 1;
                            vault.updatedAt = now;
                        }
                        room.escrowGold = 0;
                    }

                    // Hadiah Rank F-S (tanpa mencetak Gold melawan Bot/Ghost!)
                    let starDelta = playerWon ? 2 : -1;
                    if (playerDoc) {
                        const curStars = Math.max(0, parseInt(playerDoc.rankStars, 10) || 0);
                        playerDoc.rankStars = Math.max(0, curStars + starDelta);
                        computePlayerHealPatch(playerDoc, ecosystem, now);
                        playerDoc.stateRevision = Math.max(0, parseInt(playerDoc.stateRevision, 10) || 0) + 1;
                        playerDoc.updatedAt = now;
                        await kv.setItem(`player:${accId}`, JSON.stringify(playerDoc));
                    }
                    if (pot > 0) {
                        await sealVaultHash(kv, vault);
                        await kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault));
                        const sealed = await appendChainBlock(kv, env, 'ARENA_SETTLE', { roomId, winnerId: room.winnerId, payoutGold, taxCollected }, vault, ecosystem, now).catch(() => null);
                        chainBlock = sealed ? sealed.block.publicSummary : null;
                    }
                    await purgeHybridEdgeKeys(request, [`player:${accId}`, ECONOMY_VAULT_KEY]);
                    rewardSummary = {
                        playerWon,
                        payoutGold,
                        taxCollected,
                        starDelta,
                        gold: playerDoc ? getAuthoritativePlayerGold(playerDoc) : 0,
                        rankTier: (playerDoc && playerDoc.rankTier) || 'F',
                        rankStars: (playerDoc && playerDoc.rankStars) || 0,
                        stateRevision: (playerDoc && playerDoc.stateRevision) || 1
                    };
                    roundLogs.push(playerWon
                        ? `👑 SURVIVOR TERAKHIR: ${actor.name} menjuarai ALTA Survival Arena (+2 ⭐${payoutGold ? `, +${payoutGold} Gold Escrow` : ', 0 Gold cetak vs Bot/Ghost'})!`
                        : `🏁 ${actor.name} tersingkir. Pemenang Arena: ${room.winnerName || 'Survivor'}.`);
                }

                room.logs = (Array.isArray(room.logs) ? room.logs : []).concat(roundLogs).slice(-60);
                room.updatedAt = now;
                await kv.setItem(`${ARENA_ROOM_PREFIX}${roomId}`, JSON.stringify(room), { expirationTtl: 86400 });

                return jsonResponse({
                    ok: true,
                    settled: room.settled,
                    isFinal3: survivors.length <= 3,
                    survivorsCount: survivors.length,
                    room,
                    roundLogs,
                    rewardSummary,
                    chainBlock,
                    serverTime: now
                }, 200);
            }

            // ---------- BRANKAS TIKET 1:1 ('artifacts:unique_tickets' - EMAS/PERAK/KAYU) ----------
            if (path === '/api/tickets/list' && request.method === 'GET') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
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
                if (!auth.ok) return denyAuth(auth);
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
                await kv.setItem(TICKETS_VAULT_KEY, JSON.stringify(doc));
                return jsonResponse({ ok: true, created: true, ticket, serverTime: now }, 200);
            }

            if (path === '/api/tickets/assign' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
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
                await kv.setItem(TICKETS_VAULT_KEY, JSON.stringify(doc));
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

                // Validasi Kunci 1:1 ALTA-KEY pemain
                if (!pkeyDoc || typeof pkeyDoc !== 'object' || pkeyDoc.active === false || normalizeAccountId(pkeyDoc.accountId) !== accId) {
                    return jsonResponse({ ok: false, error: 'Kunci ALTA-KEY tidak valid atau tidak cocok dengan ID akun.' }, 403);
                }
                if (playerDoc && playerDoc.activeKey && playerDoc.activeKey !== playerKey) {
                    return jsonResponse({ ok: false, error: 'Kunci ALTA-KEY bukan kunci aktif akun ini.' }, 403);
                }
                if (playerDoc && playerDoc.cheatFlagged) {
                    return jsonResponse({ ok: false, cheatFlagged: true, error: 'Akun ditandai anti-cheat.' }, 403);
                }

                const ticket = doc.tickets.find(t => t.code === codeOrId || t.ticketId === codeOrId);
                if (!ticket) {
                    return jsonResponse({ ok: false, error: 'Tiket tidak ditemukan.' }, 404);
                }
                if (ticket.status === 'REDEEMED') {
                    return jsonResponse({ ok: false, error: 'Tiket Unik ini sudah pernah diklaim.' }, 409);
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
                    : { accountId: accId, playerName: accId, level: 1, gold: 0, activeKey: playerKey, saveData: { player: { name: accId, level: 1, gold: 0 } } };

                let grantedGold = 0;
                if (rewardGold > 0 && vault.adminVaultGold >= rewardGold) {
                    vault.adminVaultGold -= rewardGold;
                    vault.ledgerVersion += 1;
                    vault.updatedAt = now;
                    grantedGold = rewardGold;
                    syncGoldIntoPlayerDoc(targetPlayer, getAuthoritativePlayerGold(targetPlayer) + grantedGold);
                }
                if (ticket.rewardType === 'vip_music' || (ticket.rewardData && ticket.rewardData.customMusicUnlocked === true)) {
                    targetPlayer.permissions = { ...(targetPlayer.permissions || {}), customMusicUnlocked: true, updatedAt: now };
                }
                targetPlayer.updatedAt = now;

                const writes = [
                    kv.setItem(TICKETS_VAULT_KEY, JSON.stringify(doc)),
                    kv.setItem(`player:${accId}`, JSON.stringify(targetPlayer))
                ];
                if (grantedGold > 0) writes.push(kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault)));
                await Promise.all(writes);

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
                const pAuth = await verifyPlayerAuth(kv, env, request, accId, null, url);
                if (!pAuth.ok) {
                    return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
                }
                const playerDoc = pAuth.playerDoc;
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
                if (!auth.ok) return denyAuth(auth);
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                if (!isValidAccountId(accId)) {
                    return jsonResponse({ ok: false, error: 'accountId wajib valid.' }, 400);
                }
                const unlocked = Boolean(body && body.customMusicUnlocked);
                const now = Date.now();
                const existing = await kvGetJson(kv, `player:${accId}`).catch(() => null);
                if (!existing || typeof existing !== 'object') {
                    return jsonResponse({ ok: false, error: `Akun ${accId} belum terdaftar di server.` }, 404);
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
                await kv.setItem(`player:${accId}`, JSON.stringify(existing));
                return jsonResponse({
                    ok: true,
                    accountId: accId,
                    customMusicUnlocked: unlocked,
                    permissions: existing.permissions,
                    serverTime: now
                }, 200);
            }

            // ---------- HAPUS AKUN SINGLE & MASSAL (GOLD 1:1 KEMBALI KE BRANKAS ADMIN + CHAIN V17) ----------
            if (path === '/api/admin/player/delete' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && body.accountId);
                if (!isValidAccountId(accId)) {
                    return jsonResponse({ ok: false, error: 'accountId wajib valid (ALTA-XXXXXX).' }, 400);
                }
                const now = Date.now();
                const [playerDoc, { vault }, { ecosystem }] = await Promise.all([
                    kvGetJson(kv, `player:${accId}`).catch(() => null),
                    loadGoldVaultWithMintTick(kv, now),
                    getValidatedEcosystem(request, ctx, kv).catch(() => ({ ecosystem: null }))
                ]);
                if (!playerDoc || typeof playerDoc !== 'object') {
                    return jsonResponse({ ok: false, error: `Akun ${accId} tidak ditemukan.` }, 404);
                }
                const returnedGold = getAuthoritativePlayerGold(playerDoc);
                vault.adminVaultGold += returnedGold;
                vault.ledgerVersion += 1;
                vault.updatedAt = now;
                if (playerDoc.activeKey) {
                    await kv.removeItem(`pkey:${playerDoc.activeKey}`).catch(() => {});
                }
                await Promise.all([
                    kv.removeItem(`player:${accId}`),
                    kv.removeItem(`presence:${accId}`)
                ]);
                await sealVaultHash(kv, vault);
                await kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault));
                await purgeHybridEdgeKeys(request, [ECONOMY_VAULT_KEY, `player:${accId}`, `presence:${accId}`]);
                const sealed = await appendChainBlock(kv, env, 'PLAYER_DELETE_RETURN_VAULT', { accountId: accId, returnedGold }, vault, ecosystem, now).catch(() => null);
                return jsonResponse({ ok: true, deleted: true, accountId: accId, returnedGold, vault, chainBlock: sealed ? sealed.block.publicSummary : null, serverTime: now }, 200);
            }

            if (path === '/api/admin/players/bulk-delete' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const body = await request.json().catch(() => null);
                if (String((body && body.confirmText) || '').trim().toUpperCase() !== 'HAPUS AKUN') {
                    return jsonResponse({ ok: false, error: 'Konfirmasi ketik wajib persis "HAPUS AKUN".' }, 400);
                }
                const rawIds = Array.isArray(body && body.accountIds) ? body.accountIds : [];
                const accIds = Array.from(new Set(rawIds.map(normalizeAccountId).filter(isValidAccountId))).slice(0, 100);
                if (!accIds.length) {
                    return jsonResponse({ ok: false, error: 'Pilih minimal satu accountId valid untuk dihapus.' }, 400);
                }
                const now = Date.now();
                const [{ vault }, { ecosystem }] = await Promise.all([
                    loadGoldVaultWithMintTick(kv, now),
                    getValidatedEcosystem(request, ctx, kv).catch(() => ({ ecosystem: null }))
                ]);
                let totalReturnedGold = 0;
                const deletedIds = [];
                for (const accId of accIds) {
                    const pDoc = await kvGetJson(kv, `player:${accId}`).catch(() => null);
                    if (!pDoc || typeof pDoc !== 'object') continue;
                    totalReturnedGold += getAuthoritativePlayerGold(pDoc);
                    if (pDoc.activeKey) await kv.removeItem(`pkey:${pDoc.activeKey}`).catch(() => {});
                    await Promise.all([
                        kv.removeItem(`player:${accId}`),
                        kv.removeItem(`presence:${accId}`)
                    ]);
                    deletedIds.push(accId);
                }
                vault.adminVaultGold += totalReturnedGold;
                vault.ledgerVersion += 1;
                vault.updatedAt = now;
                await sealVaultHash(kv, vault);
                await kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault));
                await purgeHybridEdgeKeys(request, [ECONOMY_VAULT_KEY].concat(deletedIds.map(id => `player:${id}`)));
                const sealed = await appendChainBlock(kv, env, 'PLAYER_BULK_DELETE_RETURN_VAULT', { deletedIds, deletedCount: deletedIds.length, totalReturnedGold }, vault, ecosystem, now).catch(() => null);
                return jsonResponse({ ok: true, deletedCount: deletedIds.length, deletedIds, totalReturnedGold, vault, chainBlock: sealed ? sealed.block.publicSummary : null, serverTime: now }, 200);
            }

            // ---------- ENDPOINT GABUNGAN ADMIN BOOTSTRAP (1 REQUEST PARALEL) ----------
            if (path === '/api/admin/bootstrap' && request.method === 'GET') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, false);
                if (!auth.ok) return denyAuth(auth);

                const now = Date.now();
                if (HYBRID_MEM_STORE.has(`player:${LEGACY_TEMPLATE_ACCOUNT_ID}`)) {
                    await purgeLegacyTemplateAccount(kv, ctx, env, now).catch(() => null);
                }
                const [
                    onlineState,
                    vaultRes,
                    ecoRes,
                    ticketsRes,
                    bugDocRaw,
                    masterCfg,
                    keyfileCfg,
                    webauthnCfg,
                    masterSession,
                    sysVer
                ] = await Promise.all([
                    readOnlineUsersCache(now),
                    loadGoldVaultWithMintTick(kv, now),
                    getValidatedEcosystem(request, ctx, kv),
                    loadTicketsWithExpirySweep(kv, now),
                    kvGetJson(kv, BUG_REPORTS_KEY).catch(() => null),
                    kvGetJson(kv, MASTER_KEY_CONFIG_KEY).catch(() => null),
                    kvGetJson(kv, MASTER_KEYFILE_CONFIG_KEY).catch(() => null),
                    kvGetJson(kv, MASTER_WEBAUTHN_CONFIG_KEY).catch(() => null),
                    verifyMasterSessionToken(request, kv, env),
                    loadCanonicalSystemVersion(request, ctx, kv).catch(() => sanitizeSystemVersionDoc(null))
                ]);

                const audit = await computeEconomyAudit(kv, vaultRes.vault);
                const bugDoc = (bugDocRaw && typeof bugDocRaw === 'object') ? bugDocRaw : { logs: [], autoHealHistory: [] };
                const bugLogs = Array.isArray(bugDoc.logs) ? bugDoc.logs : [];
                const sessionOk = Boolean(masterSession && !masterSession.expired);

                return jsonResponse({
                    ok: true,
                    zeroKv: true,
                    serverStatus: {
                        online: true,
                        zeroKv: true,
                        kvBound: false,
                        storageMode: 'hybrid-github-drive-edge-0kv',
                        serverTime: now
                    },
                    systemVersion: sysVer,
                    onlineCount: onlineState.onlineCount,
                    onlineUsers: onlineState.onlineList,
                    economy: {
                        vault: vaultRes.vault,
                        newlyMinted: vaultRes.tickRes.newlyMinted,
                        audit: {
                            universeTotalGold: audit.universeTotalGold,
                            adminVaultGold: audit.adminVaultGold,
                            towerPoolGold: audit.towerPoolGold,
                            quizPoolGold: audit.quizPoolGold,
                            totalPlayerGold: audit.totalPlayerGold,
                            destroyedGold: audit.destroyedGold,
                            pendingClaimsGold: audit.pendingClaimsGold,
                            totalPvpEscrowGold: audit.totalPvpEscrowGold,
                            reconciliationArchiveGold: audit.reconciliationArchiveGold,
                            calculatedTotal: audit.calculatedTotal,
                            discrepancy: audit.discrepancy,
                            auditOk: audit.auditOk,
                            auditError: audit.auditError,
                            ledgerLoadComplete: audit.ledgerLoadComplete,
                            loadedPlayers: audit.loadedPlayers,
                            expectedPlayers: audit.expectedPlayers,
                            missingPlayerReads: audit.missingPlayerReads,
                            indexCount: audit.indexCount,
                            onlineCount: audit.onlineCount,
                            failedKeys: audit.failedKeys,
                            failedReads: audit.failedReads,
                            failedReasons: audit.failedReasons,
                            chainFormat: audit.chainFormat,
                            chainBlocksCount: audit.chainBlocksCount,
                            chainReadError: audit.chainReadError || '',
                            sourceSummary: audit.sourceSummary,
                            recordedHash: audit.recordedHash,
                            computedHash: audit.computedHash,
                            hashMatch: audit.hashMatch,
                            diffFields: audit.diffFields,
                            buckets: audit.buckets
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
                        keyfileConfigured: Boolean(keyfileCfg && keyfileCfg.secretHash),
                        webauthnConfigured: Boolean(webauthnCfg && webauthnCfg.credentialIdB64u && webauthnCfg.publicKeySpkiB64u),
                        version: Number(masterCfg && masterCfg.version) || 0,
                        sessionValid: sessionOk,
                        sessionExpiresAt: sessionOk ? Number(masterSession.expiresAt) : 0,
                        sessionTtlSeconds: MASTER_SESSION_TTL_SEC
                    },
                    players: audit.players,
                    playerCount: audit.playerCount,
                    serverTime: now
                }, 200);
            }

            // ---------- KATALOG DRIVE EDGE CACHE + ANTI-RESPAWN EMPTY + CHAIN V16 + GITHUB SYNC ----------
            if ((path === '/api/catalog' || path === '/catalog/edge-cache') && request.method === 'GET') {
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

            if (path === '/api/catalog/empty' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const body = await request.json().catch(() => ({}));
                if (String((body && body.confirmText) || '').trim().toUpperCase() !== 'KOSONGKAN') {
                    return jsonResponse({ ok: false, error: 'Konfirmasi ketik wajib persis "KOSONGKAN".' }, 400);
                }
                const now = Date.now();
                const [{ vault }, { ecosystem }] = await Promise.all([
                    loadGoldVaultWithMintTick(kv, now),
                    getValidatedEcosystem(request, ctx, kv, true)
                ]);
                const prevItemsCount = Object.keys(vault.shopStock || {}).length;
                vault.shopStock = {};
                vault.shopPrices = {};
                vault.ledgerVersion += 1;
                vault.updatedAt = now;
                await kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault));

                const nextEco = await saveValidatedEcosystem(request, kv, {
                    itemsOverride: {},
                    catalogMeta: {
                        emptiedAt: now,
                        emptiedAtWita: formatWitaDateTime(now),
                        antiRespawnAll: true,
                        catalogVersion: now
                    }
                }, now);
                await kv.setItem('catalog:repo', JSON.stringify({
                    format: 'ALTA_MASTER_CATALOG_V1',
                    antiRespawnAll: true,
                    catalogVersion: now,
                    updatedAt: now,
                    items: [],
                    limitedShop: []
                }));
                await purgeCatalogEdgeCaches(request, String(now));
                const sealed = await appendChainBlock(kv, env, 'CATALOG_EMPTY_ANTI_RESPAWN', {
                    prevStockCount: prevItemsCount,
                    emptiedAtWita: formatWitaDateTime(now)
                }, vault, nextEco.ecosystem || ecosystem, now).catch(() => null);

                return jsonResponse({
                    ok: true,
                    emptied: true,
                    antiRespawnAll: true,
                    catalogVersion: now,
                    vault,
                    ecosystem: nextEco.ecosystem || ecosystem,
                    chainBlock: sealed ? sealed.block.publicSummary : null,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/chain/ledger' && request.method === 'GET') {
                const now = Date.now();
                const ledger = await loadChainLedger(kv, now);
                const wantsFull = url.searchParams.get('full') === '1';
                if (wantsFull) {
                    const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                    if (!auth.ok) return denyAuth(auth);
                    return jsonResponse({ ok: true, zeroLeakPublic: true, ledger, serverTime: now }, 200);
                }
                return jsonResponse({ ok: true, zeroLeakPublic: true, ledger: toZeroLeakPublicLedger(ledger), serverTime: now }, 200);
            }

            if (path === '/api/chain/seal' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const body = await request.json().catch(() => ({}));
                const now = Date.now();
                const [{ vault }, { ecosystem }] = await Promise.all([
                    loadGoldVaultWithMintTick(kv, now),
                    getValidatedEcosystem(request, ctx, kv)
                ]);
                const res = await appendChainBlock(
                    kv,
                    env,
                    String((body && body.actionType) || 'ADMIN_SEAL'),
                    (body && body.details) || {},
                    vault,
                    ecosystem,
                    now
                );
                return jsonResponse({ ok: true, block: res.block, ledger: res.ledger, serverTime: now }, 200);
            }

            if (path === '/api/chain/decrypt' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const body = await request.json().catch(() => ({}));
                const now = Date.now();
                const ledger = await loadChainLedger(kv, now);
                const targetIdx = body && body.index !== undefined ? Number(body.index) : -1;
                const block = (targetIdx >= 0)
                    ? ledger.blocks.find(b => Number(b.index) === targetIdx)
                    : ledger.blocks.find(b => b.hash === String((body && body.hash) || ''));
                if (!block) return jsonResponse({ ok: false, error: 'Blok Chain tidak ditemukan.' }, 404);
                const seed = getStatelessSigningSeed(env);
                if (!block.encryptedPayload) {
                    return jsonResponse({ ok: true, index: block.index, actionType: block.actionType, decrypted: { message: 'Genesis / Blok tanpa payload terenkripsi' }, hmacValid: true }, 200);
                }
                const expectedHmac = await hmacSha256Hex(seed, block.hash);
                const hmacValid = block.hmacSignature ? timingSafeEqualStr(expectedHmac, block.hmacSignature) : false;
                const decrypted = await decryptChainPayload(block.encryptedPayload, seed);
                return jsonResponse({ ok: true, index: block.index, hash: block.hash, hmacValid, decrypted, serverTime: now }, 200);
            }

            if (path === '/api/chain/verify' && request.method === 'GET') {
                const now = Date.now();
                const ledger = await loadChainLedger(kv, now);
                const blocks = Array.isArray(ledger.blocks) ? ledger.blocks : [];
                let intact = true;
                let brokenIndex = -1;
                for (let i = 1; i < blocks.length; i++) {
                    if (String(blocks[i].prevHash || '') !== String(blocks[i - 1].hash || '')) {
                        intact = false;
                        brokenIndex = Number(blocks[i].index);
                        break;
                    }
                }
                return jsonResponse({ ok: true, intact, brokenIndex, totalBlocks: blocks.length, serverTime: now }, 200);
            }

            if (path === '/api/github/push' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return denyAuth(auth);
                const body = await request.json().catch(() => null);
                const fileName = sanitizePlainText((body && body.fileName) || '', 80);
                if (!fileName || !/^[a-zA-Z0-9_.-]+\.json$/.test(fileName)) {
                    return jsonResponse({ ok: false, error: 'Nama file JSON GitHub tidak valid.' }, 400);
                }
                const pushRes = await pushGithubFileIfAuthorized(fileName, body.content, env, request);
                return jsonResponse({ ok: Boolean(pushRes && pushRes.ok), ...pushRes, serverTime: Date.now() }, pushRes.ok ? 200 : 400);
            }

            // ---------- GENERIC KV ROUTES (/get, /list, /set, /delete) ----------
            if (path === '/get' && request.method === 'GET') {
                const key = String(url.searchParams.get('key') || '').trim();
                if (!key) {
                    return jsonResponse({ ok: false, error: 'Parameter key wajib diisi.' }, 400);
                }
                if (key === MASTER_KEY_CONFIG_KEY || key.startsWith(MASTER_SESSION_PREFIX)) {
                    return jsonResponse({ ok: false, error: 'Key keamanan Master tidak dapat dibaca langsung.' }, 403);
                }
                if (key.startsWith('pkey:')) {
                    const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                    if (!auth.ok) return denyAuth(auth);
                }
                if (key.startsWith('player:') || key.startsWith('save:') || key.startsWith('account:') || key.startsWith('backup:') || key.startsWith('recovery:') || key.startsWith('inbox:') || key.startsWith('chat:admin:')) {
                    let keyOwnerId = '';
                    if (key.startsWith('player:')) keyOwnerId = key.slice('player:'.length);
                    else if (key.startsWith('save:')) keyOwnerId = key.slice('save:'.length);
                    else if (key.startsWith('account:')) keyOwnerId = key.slice('account:'.length);
                    else if (key.startsWith('backup:')) keyOwnerId = key.slice('backup:'.length);
                    else if (key.startsWith('recovery:')) keyOwnerId = key.slice('recovery:'.length);
                    else if (key.startsWith('inbox:')) keyOwnerId = key.slice('inbox:'.length).split(':')[0];
                    else keyOwnerId = key.slice('chat:admin:'.length);
                    const pAuth = await verifyPlayerAuth(kv, env, request, keyOwnerId, null, url);
                    if (!pAuth.ok) {
                        return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
                    }
                }
                if (key === ECOSYSTEM_CONFIG_KEY) {
                    const { ecosystem } = await getValidatedEcosystem(request, ctx, kv);
                    return jsonResponse({ ok: true, key, found: true, value: ecosystem }, 200, { 'X-Alta-Ecosystem-Version': String(ecosystem.ecosystemVersion || 1) });
                }
                const raw = await kv.getItem(key, 'text');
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
                if (key.startsWith('player:') && parsed && typeof parsed === 'object') {
                    parsed = sanitizePlayerDocForClient(parsed);
                }
                return jsonResponse({ ok: true, key, found: true, value: parsed, ...(extraCatVer !== undefined ? { catalogVersion: extraCatVer } : {}) }, 200, extraHeaders);
            }

            if (path === '/list' && request.method === 'GET') {
                const prefix = String(url.searchParams.get('prefix') || '');
                if (prefix.startsWith('master:')) {
                    return jsonResponse({ ok: false, error: 'Prefix master tidak dapat didaftar.' }, 403);
                }
                if (prefix.startsWith('player:') || prefix.startsWith('save:') || prefix.startsWith('account:') || prefix.startsWith('backup:') || prefix.startsWith('recovery:') || prefix.startsWith('pkey:') || prefix.startsWith('chat:')) {
                    const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                    if (!auth.ok) return denyAuth(auth);
                } else if (prefix.startsWith('inbox:')) {
                    const ownerId = prefix.slice('inbox:'.length).split(':')[0];
                    const pAuth = await verifyPlayerAuth(kv, env, request, ownerId, null, url);
                    if (!pAuth.ok) {
                        return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
                    }
                }
                const allKeys = await kvListAllKeys(kv, prefix);
                return jsonResponse({
                    ok: true,
                    prefix,
                    count: allKeys.length,
                    keys: allKeys.filter(k => !k.startsWith('master:'))
                }, 200);
            }

            if (path === '/set' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const key = body && body.key ? String(body.key).trim() : '';
                if (!key) {
                    return jsonResponse({ ok: false, error: 'Body JSON wajib berisi key.' }, 400);
                }
                if (key === MASTER_KEY_CONFIG_KEY || key.startsWith(MASTER_SESSION_PREFIX)) {
                    return jsonResponse({ ok: false, error: 'Gunakan endpoint /api/master/* untuk mengelola Kunci Master.' }, 403);
                }

                const staticAuth = checkStaticAdminSecret(request, env);
                const masterSession = await verifyMasterSessionToken(request, kv, env);
                const isAdminCaller = Boolean((staticAuth.configured && staticAuth.matched) || (masterSession && !masterSession.expired));

                if (isAdminOnlyKey(key)) {
                    const originCheck = validateAdminMutationOrigin(request);
                    if (!originCheck.ok) return jsonResponse({ ok: false, error: originCheck.error }, 403);
                    if (masterSession && masterSession.expired && !(staticAuth.configured && staticAuth.matched)) {
                        return denyAuth({ ok: false, status: 401, clearCookie: true, error: 'Sesi Admin (2 jam) telah kedaluwarsa. Silakan login ulang.' });
                    }
                    if (staticAuth.configured && !isAdminCaller) {
                        return jsonResponse({ ok: false, error: 'Unauthorized admin write.' }, 401);
                    }
                    if (!staticAuth.configured && !isAdminCaller) {
                        const masterCfg = await kvGetJson(kv, MASTER_KEY_CONFIG_KEY).catch(() => null);
                        if (masterCfg && masterCfg.keyHash) {
                            return jsonResponse({ ok: false, error: 'Sesi Kunci Master diperlukan untuk menulis key sistem ini.' }, 401);
                        }
                    }
                }

                const val = body.value;
                if ((key.startsWith('catalog:item:') || key.startsWith('shop:item:')) && val && typeof val === 'object' && val.htmlVfx) {
                    const vfxCheck = validateHtmlVfxCode(val.htmlVfx);
                    if (!vfxCheck.ok) {
                        return jsonResponse({ ok: false, error: vfxCheck.error }, 400);
                    }
                    val.htmlVfx = vfxCheck.html;
                }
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
                let authGoldForResp = undefined;
                let goldClampedForResp = false;

                if (key.startsWith('player:') && nextVal && typeof nextVal === 'object' && !isAdminCaller) {
                    const accId = normalizeAccountId(key.slice('player:'.length));
                    if (!isValidAccountId(accId) || isLegacyTemplateAccountId(accId)) {
                        return jsonResponse({ ok: false, error: 'ID Akun tidak valid atau telah dihapus.' }, 403);
                    }
                    const pAuth = await verifyPlayerAuth(kv, env, request, accId, body, url, { disallowAdmin: true });
                    if (!pAuth.ok) {
                        return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
                    }
                    const existingPlayer = pAuth.playerDoc;
                    const authGold = getAuthoritativePlayerGold(existingPlayer);
                    authGoldForResp = authGold;
                    const existingRev = Math.max(0, parseInt(existingPlayer && existingPlayer.stateRevision, 10) || 0);
                    const incomingRev = Math.max(0, parseInt(nextVal.stateRevision, 10) || 0);
                    const incomingTopGold = Math.floor(Number(nextVal.gold !== undefined ? nextVal.gold : (nextVal.saveData && nextVal.saveData.player ? nextVal.saveData.player.gold : 0)) || 0);
                    const incomingSaveGold = Math.floor(Number((nextVal.saveData && nextVal.saveData.player && nextVal.saveData.player.gold !== undefined) ? nextVal.saveData.player.gold : incomingTopGold) || 0);
                    const reportedGold = Math.max(incomingTopGold, incomingSaveGold);

                    if (reportedGold > authGold) {
                        goldClampedForResp = true;
                        await recordCheatIncident(kv, accId, `LOCALSTORAGE_GOLD_CLAMP:${reportedGold}>${authGold}`, reportedGold, authGold, now);
                    }

                    nextVal = JSON.parse(JSON.stringify(nextVal));
                    delete nextVal.playerSecret;
                    syncGoldIntoPlayerDoc(nextVal, authGold);
                    nextVal.stateRevision = Math.max(existingRev, incomingRev);
                    if (existingPlayer && typeof existingPlayer === 'object') {
                        // Wajib pertahankan hash/salt autentikasi milik server
                        if (existingPlayer.secretSalt) nextVal.secretSalt = existingPlayer.secretSalt;
                        if (existingPlayer.secretHash) nextVal.secretHash = existingPlayer.secretHash;
                        if (existingPlayer.cheatFlagged) {
                            nextVal.cheatFlagged = true;
                            nextVal.cheatReason = existingPlayer.cheatReason || '';
                        }
                        if (existingPlayer.permissions) {
                            nextVal.permissions = existingPlayer.permissions;
                        }
                        if (Number(existingPlayer.suspendedUntil) > 0) {
                            nextVal.suspendedUntil = existingPlayer.suspendedUntil;
                            nextVal.suspendedUntilWita = existingPlayer.suspendedUntilWita || '';
                        }
                        if (Array.isArray(existingPlayer.adminDebuffs)) {
                            nextVal.adminDebuffs = existingPlayer.adminDebuffs.filter(d => d && (!d.expiresAt || d.expiresAt > now));
                        }
                        if (existingPlayer.lastPunishmentNotice) {
                            nextVal.lastPunishmentNotice = existingPlayer.lastPunishmentNotice;
                        }
                        if (existingPlayer.punishmentRevision !== undefined) {
                            nextVal.punishmentRevision = existingPlayer.punishmentRevision;
                        }
                        // Pertahankan item pembelian toko server-authoritative jika stateRevision klien lebih tua
                        if (incomingRev < existingRev && existingPlayer.saveData && existingPlayer.saveData.player && nextVal.saveData && nextVal.saveData.player) {
                            if (Array.isArray(existingPlayer.saveData.player.items)) nextVal.saveData.player.items = existingPlayer.saveData.player.items;
                            if (Array.isArray(existingPlayer.saveData.player.skills)) nextVal.saveData.player.skills = existingPlayer.saveData.player.skills;
                            if (existingPlayer.saveData.player.consumables) nextVal.saveData.player.consumables = existingPlayer.saveData.player.consumables;
                            nextVal.saveData.player.goldSpent = existingPlayer.saveData.player.goldSpent;
                        }
                    }
                } else if (key.startsWith('presence:') && !isAdminCaller) {
                    const pAccId = normalizeAccountId(key.slice('presence:'.length));
                    const pAuth = await verifyPlayerAuth(kv, env, request, pAccId, body, url, { disallowAdmin: true });
                    if (!pAuth.ok) {
                        return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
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
                const writeTasks = [kv.setItem(key, serialized, putOpts)];
                if (piggyMeta) {
                    writeTasks.push(touchPresencePiggyback(kv, piggyMeta, now));
                    writeTasks.push(writeOnlineUserPing(ctx, piggyMeta, now));
                }
                await Promise.all(writeTasks);
                if (key.startsWith('player:') || key === ECONOMY_VAULT_KEY) {
                    await purgeHybridEdgeKeys(request, [key, ECONOMY_VAULT_KEY]);
                }
                if (key === CATALOG_DRIVE_CONFIG_KEY) {
                    await purgeCatalogEdgeCaches(request, nextVal && nextVal.catalogVersion ? String(nextVal.catalogVersion) : '');
                }
                return jsonResponse({
                    ok: true,
                    key,
                    saved: true,
                    piggybackUpdated: Boolean(piggyMeta),
                    ...(authGoldForResp !== undefined ? { gold: authGoldForResp, authoritativeGold: authGoldForResp, goldClamped: goldClampedForResp } : {}),
                    updatedAt: now
                }, 200);
            }

            if (path === '/delete' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const key = body && body.key ? String(body.key).trim() : '';
                if (!key) {
                    return jsonResponse({ ok: false, error: 'Body JSON wajib berisi key.' }, 400);
                }
                if (key === MASTER_KEY_CONFIG_KEY || key.startsWith(MASTER_SESSION_PREFIX)) {
                    return jsonResponse({ ok: false, error: 'Key keamanan Master tidak dapat dihapus langsung.' }, 403);
                }
                const auth = await checkAdminOrMasterAuth(request, env, kv, false);
                if (!auth.ok) return denyAuth(auth);
                await kv.removeItem(key);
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
                const pAuth = await verifyPlayerAuth(kv, env, request, accountId, body, url);
                if (!pAuth.ok) {
                    return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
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
                    kv.setItem(`presence:${accountId}`, JSON.stringify(payload), { expirationTtl: 86400 }),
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
                const auth = await checkAdminOrMasterAuth(request, env, kv, false);
                if (!auth.ok) return denyAuth(auth);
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
                await kv.setItem('config:admin_profile', JSON.stringify(nextDoc));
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
                const pAuth = await verifyPlayerAuth(kv, env, request, fromId, body, url);
                if (!pAuth.ok) {
                    return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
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
                    kv.setItem(key, JSON.stringify(thread)),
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
                const pAuth = await verifyPlayerAuth(kv, env, request, viewer || a, null, url);
                if (!pAuth.ok) {
                    return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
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
                        await kv.setItem(key, JSON.stringify(existing));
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
                const pAuth = await verifyPlayerAuth(kv, env, request, accountId, null, url);
                if (!pAuth.ok) {
                    return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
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
                if (senderRole === 'admin') {
                    const auth = await checkAdminOrMasterAuth(request, env, kv, false);
                    if (!auth.ok) return denyAuth(auth);
                } else {
                    const pAuth = await verifyPlayerAuth(kv, env, request, accountId, body, url, { disallowAdmin: true });
                    if (!pAuth.ok) {
                        return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
                    }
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
                const chatWrites = [kv.setItem(key, JSON.stringify(thread))];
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
                if (viewer === 'admin') {
                    const auth = await checkAdminOrMasterAuth(request, env, kv, false);
                    if (!auth.ok) return denyAuth(auth);
                } else {
                    const pAuth = await verifyPlayerAuth(kv, env, request, accountId, null, url, { disallowAdmin: true });
                    if (!pAuth.ok) {
                        return jsonResponse({ ok: false, code: pAuth.code || 'UNAUTHORIZED', error: pAuth.error }, pAuth.status || 401);
                    }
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
                        await kv.setItem(key, JSON.stringify(existing));
                    } else if (viewer === 'admin' && Number(existing.unreadForAdmin) > 0) {
                        existing.unreadForAdmin = 0;
                        await kv.setItem(key, JSON.stringify(existing));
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
                const auth = await checkAdminOrMasterAuth(request, env, kv, false);
                if (!auth.ok) return denyAuth(auth);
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
