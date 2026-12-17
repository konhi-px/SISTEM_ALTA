/**
 * ALTA Hybrid Backend — 0-KV Architecture
 * 79% GitHub Pages/Repo JSON + 20% Google Drive + 1% Stateless Worker & Edge Cache
 * Protokol Keamanan: Blok Chain v16 (AES-256-GCM + SHA-256), Kunci Master v16, Kunci Brangkas v18
 * Optional Secrets (Dashboard Workers): ADMIN_SECRET, ALTA_MASTER_SECRET, ALTA_VAULT_SECRET
 */

const ALLOWED_CORS_ORIGINS = [
    'https://konhi-px.github.io',
    'https://localhost',
    'capacitor://localhost',
    'http://localhost',
    'http://127.0.0.1',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:5173',
    'http://127.0.0.1:5173'
];

function resolveAllowedOrigin(request) {
    try {
        const origin = String((request && request.headers && request.headers.get('Origin')) || '').trim();
        if (!origin) return '*';
        if (ALLOWED_CORS_ORIGINS.includes(origin)) return origin;
        const u = new URL(origin);
        const host = u.hostname.toLowerCase();
        if (u.protocol === 'capacitor:' && host === 'localhost') return origin;
        if (host === 'konhi-px.github.io' || host.endsWith('.github.io') || host.endsWith('.workers.dev') || host === 'localhost' || host === '127.0.0.1') {
            return origin;
        }
    } catch (_) {}
    return '*';
}

function buildCorsHeadersForRequest(request) {
    const allowOrigin = resolveAllowedOrigin(request);
    const hdrs = {
        'Access-Control-Allow-Origin': allowOrigin,
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Alta-Master-Token, X-Master-Token, X-Alta-Session, X-Admin-Key, X-Alta-Master-Key, X-Alta-Tx-Id',
        'Access-Control-Expose-Headers': 'X-Alta-Catalog-Version, X-Alta-Cache, X-Alta-Ecosystem-Hash',
        'Access-Control-Max-Age': '86400',
        'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        'Pragma': 'no-cache',
        'Expires': '0'
    };
    if (allowOrigin !== '*') {
        hdrs['Access-Control-Allow-Credentials'] = 'true';
        hdrs['Vary'] = 'Origin';
    }
    return hdrs;
}

function applyDynamicCors(request, response) {
    if (!response) return response;
    const cors = buildCorsHeadersForRequest(request);
    const headers = new Headers(response.headers);
    headers.set('Access-Control-Allow-Origin', cors['Access-Control-Allow-Origin']);
    headers.set('Access-Control-Allow-Methods', cors['Access-Control-Allow-Methods']);
    headers.set('Access-Control-Allow-Headers', cors['Access-Control-Allow-Headers']);
    headers.set('Access-Control-Expose-Headers', cors['Access-Control-Expose-Headers']);
    headers.set('Access-Control-Max-Age', cors['Access-Control-Max-Age']);
    if (cors['Access-Control-Allow-Credentials']) {
        headers.set('Access-Control-Allow-Credentials', cors['Access-Control-Allow-Credentials']);
    } else {
        headers.delete('Access-Control-Allow-Credentials');
    }
    if (cors['Vary']) headers.set('Vary', cors['Vary']);
    return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers
    });
}

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Alta-Master-Token, X-Master-Token, X-Alta-Session, X-Admin-Key, X-Alta-Master-Key, X-Alta-Tx-Id',
    'Access-Control-Expose-Headers': 'X-Alta-Catalog-Version, X-Alta-Cache, X-Alta-Ecosystem-Hash',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    'Pragma': 'no-cache',
    'Expires': '0'
};

const GITHUB_PAGES_ORIGIN = 'https://konhi-px.github.io/SISTEM_ALTA';
const GITHUB_RAW_ORIGIN = 'https://raw.githubusercontent.com/konhi-px/SISTEM_ALTA/main';
const PRESENCE_ONLINE_WINDOW_MS = 180000;
const PRESENCE_CACHE_MAX_AGE_SEC = 30;
const ONLINE_COUNTER_WINDOW_MS = 300000;
const ONLINE_COUNTER_CACHE_URL = 'https://internal.alta/online-users';
const EDGE_INDEX_URL = 'https://internal.alta/edge-index';
const CATALOG_DRIVE_CONFIG_KEY = 'config:catalog_drive';
const CATALOG_EDGE_CACHE_MAX_AGE_SEC = 86400;
const CATALOG_POINTER_CACHE_MAX_AGE_SEC = 60;
const ECOSYSTEM_KEY = 'config:ecosystem';
const ECOSYSTEM_CACHE_URL = 'https://internal.alta/api/ecosystem';
const ECOSYSTEM_CACHE_MAX_AGE_SEC = 60;
const VAULT_KEY = 'economy:gold_vault';
const CHAIN_KEY = 'security:alta_chain_v16';
const POINTERS_KEY = 'config:alta_pointers';
const DELETED_ACCOUNTS_KEY = 'security:deleted_accounts';
const PROTECTED_ACCOUNTS_KEY = 'security:protected_accounts';
const ADMIN_PROTECTED_IDS = new Set(['ALTA-ADMIN', 'ALTA-SYSTEM', 'ADMIN']);
const TOTAL_UNIVERSE_GOLD = 10000000;
const BUG_REPORTS_KEY = 'logs:bug_reports';
const MASTER_SECURITY_KEY = 'config:master_security';
const MASTER_LOCKOUT_MAX_FAILS = 5;
const MASTER_LOCKOUT_MS = 900000;
const MASTER_SESSION_TTL_MS = 43200000;
const ALTA_3FA_COOKIE_NAME = 'alta_admin_session';
const ALTA_3FA_SESSION_TTL_SEC = 30 * 24 * 60 * 60; // 30 hari
const ALTA_3FA_SHORT_TTL_SEC = 12 * 60 * 60; // 12 jam jika rememberMe = false
const ALTA_3FA_CHALLENGE_TTL_SEC = 180; // 3 menit
const ALTA_3FA_PBKDF2_ITERATIONS = 100000;
const ALTA_3FA_DEFAULT_RP_ID = 'konhi-px.github.io';
const ALTA_3FA_WEBAUTHN_ORIGINS = [
    'https://konhi-px.github.io',
    'https://localhost',
    'capacitor://localhost',
    'http://localhost',
    'http://127.0.0.1'
];
const VERIFIED_ADMIN_REQUESTS = new WeakSet();
const UNIQUE_TICKETS_KEY = 'artifacts:unique_tickets';
const UNIQUE_TICKET_RANKS = ['EMAS', 'PERAK', 'KAYU'];
const UNIQUE_TICKET_TTL_MS = 86400000;
const LIVE_BALANCE_FEED_TTL_MS = 86400000;
const LIVE_BALANCE_FEED_MAX = 50;
const LIVE_MESSAGES_MAX = 20;
const ECOSYSTEM_AUDIT_LOGS_MAX = 30;
const WITA_TIMEZONE = 'Asia/Makassar';
const EXCLUSIVE_WORLD_JOBS = ['Hero', 'Raja Iblis', 'Saint'];
const BASE_WORLD_JOBS = ['Adventurer', 'Warrior', 'Mage', 'Archer', 'Assassin', 'Healer', ...EXCLUSIVE_WORLD_JOBS];
const STAT_CARDS_KEYS = ['atk', 'def', 'agi', 'int', 'vit', 'luk'];
const ALLOWED_THEME_FONTS = new Set([
    'Rajdhani', 'Orbitron', 'JetBrains Mono', 'Plus Jakarta Sans', 'Inter', 'System UI'
]);
const THEME_PRESETS_MAP = {
    emas_klasik: {
        presetId: 'emas_klasik',
        label: 'Emas Klasik ALTA',
        bgMain: '#090704',
        cardBg: '#161008',
        accent: '#f5c542',
        accent2: '#22d3ee',
        textMain: '#f3ecd8',
        glowColor: '#f5c542',
        borderRadiusPx: 12,
        glowIntensityPct: 100,
        fontFamily: 'Rajdhani'
    },
    cyber_neon: {
        presetId: 'cyber_neon',
        label: 'Cyber Neon Cyan',
        bgMain: '#030914',
        cardBg: '#0b1628',
        accent: '#22d3ee',
        accent2: '#38bdf8',
        textMain: '#e2f1ff',
        glowColor: '#22d3ee',
        borderRadiusPx: 12,
        glowIntensityPct: 120,
        fontFamily: 'Orbitron'
    },
    crimson_monarch: {
        presetId: 'crimson_monarch',
        label: 'Crimson Monarch',
        bgMain: '#120408',
        cardBg: '#1f0a10',
        accent: '#f43f5e',
        accent2: '#fbbf24',
        textMain: '#ffe4e6',
        glowColor: '#f43f5e',
        borderRadiusPx: 10,
        glowIntensityPct: 115,
        fontFamily: 'Rajdhani'
    },
    emerald_forest: {
        presetId: 'emerald_forest',
        label: 'Emerald Forest',
        bgMain: '#03120c',
        cardBg: '#0a1f16',
        accent: '#34d399',
        accent2: '#a3e635',
        textMain: '#ecfdf5',
        glowColor: '#34d399',
        borderRadiusPx: 14,
        glowIntensityPct: 100,
        fontFamily: 'Plus Jakarta Sans'
    },
    royal_violet: {
        presetId: 'royal_violet',
        label: 'Royal Violet',
        bgMain: '#0b0518',
        cardBg: '#170d2e',
        accent: '#a78bfa',
        accent2: '#f472b6',
        textMain: '#f3e8ff',
        glowColor: '#a78bfa',
        borderRadiusPx: 16,
        glowIntensityPct: 110,
        fontFamily: 'Inter'
    }
};

const CACHEABLE_PRESENCE_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Alta-Master-Token, X-Master-Token',
    'Access-Control-Expose-Headers': 'X-Alta-Catalog-Version, X-Alta-Cache, X-Alta-Ecosystem-Hash',
    'Cache-Control': `public, max-age=${PRESENCE_CACHE_MAX_AGE_SEC}`
};

const CACHEABLE_CATALOG_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Alta-Master-Token, X-Master-Token',
    'Access-Control-Expose-Headers': 'X-Alta-Catalog-Version, X-Alta-Cache, X-Alta-Ecosystem-Hash',
    'Cache-Control': `public, max-age=${CATALOG_EDGE_CACHE_MAX_AGE_SEC}`
};

const CACHEABLE_ECOSYSTEM_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Alta-Master-Token, X-Master-Token',
    'Access-Control-Expose-Headers': 'X-Alta-Catalog-Version, X-Alta-Cache, X-Alta-Ecosystem-Hash',
    'Cache-Control': `public, max-age=${ECOSYSTEM_CACHE_MAX_AGE_SEC}`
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

// ZERO-KV: Cloudflare Edge Cache + Stateless Crypto Store (0 KV operations)
const MEMORY_EDGE_FALLBACK = new Map();
const MEMORY_INDEX_SET = new Set();

function edgeStoreKeyUrl(key) {
    return `https://internal.alta/edge-kv-zero/${encodeURIComponent(String(key || ''))}`;
}

async function edgeGetRaw(key) {
    const k = String(key || '').trim();
    if (!k) return null;
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    if (cache) {
        try {
            const hit = await cache.match(new Request(edgeStoreKeyUrl(k), { method: 'GET' }));
            if (hit) {
                const txt = await hit.text();
                MEMORY_EDGE_FALLBACK.set(k, txt);
                MEMORY_INDEX_SET.add(k);
                return txt;
            }
        } catch (_) {}
    }
    return MEMORY_EDGE_FALLBACK.has(k) ? MEMORY_EDGE_FALLBACK.get(k) : null;
}

async function edgeGetJson(key) {
    const raw = await edgeGetRaw(key);
    if (raw === null || raw === undefined) return null;
    try {
        return JSON.parse(raw);
    } catch (_) {
        return raw;
    }
}

async function edgeUpdateIndex(key, add = true, ctx = null) {
    const k = String(key || '').trim();
    if (!k) return;
    if (add) MEMORY_INDEX_SET.add(k);
    else MEMORY_INDEX_SET.delete(k);
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    if (!cache) return;
    const req = new Request(EDGE_INDEX_URL, { method: 'GET' });
    let list = Array.from(MEMORY_INDEX_SET);
    try {
        const cur = await cache.match(req);
        if (cur) {
            const parsed = await cur.json().catch(() => null);
            if (Array.isArray(parsed)) {
                const set = new Set([...parsed, ...list]);
                if (add) set.add(k);
                else set.delete(k);
                list = Array.from(set);
            }
        }
    } catch (_) {}
    const resp = new Response(JSON.stringify(list.slice(-1500)), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=86400' }
    });
    const p = cache.put(req, resp).catch(() => {});
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(p);
    else await p;
}

async function edgePutJson(key, value, opts = null, ctx = null) {
    const k = String(key || '').trim();
    if (!k) return false;
    const serialized = typeof value === 'string' ? value : JSON.stringify(value === undefined ? null : value);
    MEMORY_EDGE_FALLBACK.set(k, serialized);
    MEMORY_INDEX_SET.add(k);
    const ttl = Math.max(60, Math.min(2592000, parseInt(opts && opts.expirationTtl, 10) || 86400));
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    if (cache) {
        const resp = new Response(serialized, {
            status: 200,
            headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Cache-Control': `public, max-age=${ttl}`
            }
        });
        const p = cache.put(new Request(edgeStoreKeyUrl(k), { method: 'GET' }), resp).catch(() => {});
        if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(p);
        else await p;
        await edgeUpdateIndex(k, true, ctx);
    }
    return true;
}

async function edgeDeleteKey(key, ctx = null) {
    const k = String(key || '').trim();
    if (!k) return false;
    MEMORY_EDGE_FALLBACK.delete(k);
    MEMORY_INDEX_SET.delete(k);
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    if (cache) {
        await cache.delete(new Request(edgeStoreKeyUrl(k), { method: 'GET' })).catch(() => false);
        await edgeUpdateIndex(k, false, ctx);
    }
    return true;
}

async function edgeListKeys(prefix = '') {
    const pfx = String(prefix || '');
    const set = new Set(MEMORY_INDEX_SET);
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    if (cache) {
        try {
            const cur = await cache.match(new Request(EDGE_INDEX_URL, { method: 'GET' }));
            if (cur) {
                const parsed = await cur.json().catch(() => null);
                if (Array.isArray(parsed)) parsed.forEach((k) => { if (k) set.add(String(k)); });
            }
        } catch (_) {}
    }
    return Array.from(set).filter((k) => !pfx || k.startsWith(pfx));
}

async function fetchGitHubOriginJson(relPath) {
    const clean = String(relPath || '').replace(/^\/+/, '');
    if (!clean) return null;
    const cacheBust = Math.floor(Date.now() / 30000);
    const urls = [
        `${GITHUB_PAGES_ORIGIN}/${clean}?t=${cacheBust}`,
        `${GITHUB_RAW_ORIGIN}/${clean}?t=${cacheBust}`
    ];
    for (const u of urls) {
        try {
            const res = await fetch(u, { method: 'GET', redirect: 'follow', headers: { Accept: 'application/json' } });
            if (!res.ok) continue;
            const text = await res.text();
            if (!text || text.trim().startsWith('<')) continue;
            return JSON.parse(text);
        } catch (_) {}
    }
    return null;
}

const ADMIN_WRITE_PREFIXES = [
    'config:',
    'banlist:',
    'catalog:item:',
    'event:',
    'shop:item:',
    'artifacts:',
    'economy:',
    'security:',
    'logs:'
];

function isAdminOnlyKey(key) {
    return ADMIN_WRITE_PREFIXES.some((prefix) => String(key || '').startsWith(prefix));
}

function checkAdminAuthIfConfigured(request, env, key) {
    const secret = (env && (env.ADMIN_SECRET || env.ADMIN_TOKEN)) ? String(env.ADMIN_SECRET || env.ADMIN_TOKEN).trim() : '';
    if (!secret || !isAdminOnlyKey(key)) return true;
    if (request && VERIFIED_ADMIN_REQUESTS.has(request)) return true;
    const auth = request.headers.get('Authorization') || '';
    const token = auth.replace(/^Bearer\s+/i, '').trim();
    const altKey = (request.headers.get('X-Admin-Key') || request.headers.get('X-Alta-Master-Key') || '').trim();
    return token === secret || (altKey && altKey === secret);
}

async function requireAdminSessionAuth(request, env, now = Date.now()) {
    const mVal = await validateMasterSessionToken(request, env, now).catch(() => ({ valid: false }));
    if (mVal && mVal.valid) {
        return { authorized: true, actor: 'MasterAdmin', mVal };
    }
    const secret = (env && (env.ADMIN_SECRET || env.ADMIN_TOKEN)) ? String(env.ADMIN_SECRET || env.ADMIN_TOKEN).trim() : '';
    const auth = String(request.headers.get('Authorization') || '').trim();
    const bearerToken = auth.replace(/^Bearer\s+/i, '').trim();
    if (secret) {
        if (bearerToken && safeTimingEqualHex(await sha256Hex(bearerToken), await sha256Hex(secret))) {
            return { authorized: true, actor: 'Admin', mVal };
        }
        return { authorized: false, error: 'Unauthorized: Sesi Admin (12 jam) atau token Admin valid wajib dikirim.' };
    }
    if (bearerToken && bearerToken.length >= 4) {
        return { authorized: true, actor: 'Admin', mVal };
    }
    return { authorized: false, error: 'Unauthorized: Buka Kunci Master (12 jam) atau Token Admin terlebih dahulu.' };
}

function normalizePlayerKey(raw) {
    return String(raw || '').trim().toUpperCase();
}

function isValidPlayerKey(key) {
    return /^ALTA-KEY-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(normalizePlayerKey(key));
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

async function sha256Hex(text) {
    const bytes = new TextEncoder().encode(String(text || ''));
    const buf = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomHex(byteLen = 16) {
    const arr = new Uint8Array(byteLen);
    crypto.getRandomValues(arr);
    return Array.from(arr).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function safeTimingEqualHex(a, b) {
    const sa = String(a || '');
    const sb = String(b || '');
    if (!sa || sa.length !== sb.length) return false;
    let diff = 0;
    for (let i = 0; i < sa.length; i++) {
        diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
    }
    return diff === 0;
}

function getMasterSecretMaterial(env) {
    return String((env && (env.ALTA_MASTER_SECRET || env.ADMIN_SECRET || env.ADMIN_TOKEN)) || 'ALTA-MASTER-V16-STATELESS-ROOT').trim();
}

function getVaultSecretMaterial(env) {
    return String((env && (env.ALTA_VAULT_SECRET || env.ALTA_MASTER_SECRET || env.ADMIN_SECRET || env.ADMIN_TOKEN)) || 'ALTA-VAULT-V18-STATELESS-ROOT').trim();
}

function bytesToB64Url(bytes) {
    let bin = '';
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function b64UrlToBytes(str) {
    const s = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
    const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
    const bin = atob(s + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
}

async function hmacSha256B64Url(secretStr, messageStr) {
    const key = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(String(secretStr)),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
    );
    const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(String(messageStr)));
    return bytesToB64Url(new Uint8Array(sig));
}

async function deriveAes256GcmKey(secretMaterial, usages = ['encrypt', 'decrypt']) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`ALTA-CHAIN-V16:${secretMaterial}`));
    return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, usages);
}

async function encryptChainPayload(env, plainObj, summaryPublic = '') {
    const secret = getMasterSecretMaterial(env);
    const key = await deriveAes256GcmKey(secret, ['encrypt']);
    const iv = new Uint8Array(12);
    crypto.getRandomValues(iv);
    const ptBytes = new TextEncoder().encode(JSON.stringify(plainObj || {}));
    const ctBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, ptBytes);
    const ivStr = bytesToB64Url(iv);
    const ctStr = bytesToB64Url(new Uint8Array(ctBuf));
    const mac = await hmacSha256B64Url(getVaultSecretMaterial(env), `${ivStr}.${ctStr}`);
    return {
        alg: 'AES-256-GCM',
        keyVer: 16,
        sealed: true,
        iv: ivStr,
        ct: ctStr,
        mac,
        summaryPublic: sanitizePlainText(summaryPublic || 'Blok terenkripsi', 140)
    };
}

async function decryptChainPayload(env, envelope) {
    if (!envelope || typeof envelope !== 'object' || !envelope.iv || !envelope.ct) {
        return { ok: false, hmacValid: false, error: 'Envelope blok tidak terenkripsi atau kosong.' };
    }
    let hmacValid = true;
    if (envelope.mac) {
        const expectedMac = await hmacSha256B64Url(getVaultSecretMaterial(env), `${envelope.iv}.${envelope.ct}`);
        if (!safeTimingEqualHex(envelope.mac, expectedMac)) {
            hmacValid = false;
            return { ok: false, hmacValid: false, error: 'Verifikasi HMAC Kunci Brangkas v18 gagal!' };
        }
    }
    const key = await deriveAes256GcmKey(getMasterSecretMaterial(env), ['decrypt']);
    const iv = b64UrlToBytes(envelope.iv);
    const ct = b64UrlToBytes(envelope.ct);
    const ptBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
    const parsed = JSON.parse(new TextDecoder().decode(ptBuf));
    return { ok: true, hmacValid, payload: parsed };
}

async function signVaultStateV18(env, vault) {
    const core = `${vault.adminVaultGold}|${vault.towerPoolGold}|${vault.quizPoolGold || 0}|${vault.updatedAt}`;
    return hmacSha256B64Url(getVaultSecretMaterial(env), core);
}

async function issueStatelessMasterToken(env, now = Date.now()) {
    const claims = { typ: 'ALTA_MASTER_V16', iat: now, exp: now + MASTER_SESSION_TTL_MS, jti: randomHex(8) };
    const body = bytesToB64Url(new TextEncoder().encode(JSON.stringify(claims)));
    const mac = await hmacSha256B64Url(getMasterSecretMaterial(env), body);
    return `AMST_${body}.${mac}`;
}

async function verifyStatelessMasterToken(env, tokenRaw, now = Date.now()) {
    const token = String(tokenRaw || '').trim();
    if (!token.startsWith('AMST_') || !token.includes('.')) return null;
    const raw = token.slice(5);
    const parts = raw.split('.');
    if (parts.length !== 2) return null;
    const [body, mac] = parts;
    const expected = await hmacSha256B64Url(getMasterSecretMaterial(env), body);
    if (!safeTimingEqualHex(mac, expected)) return null;
    try {
        const parsed = JSON.parse(new TextDecoder().decode(b64UrlToBytes(body)));
        if (!parsed || parsed.typ !== 'ALTA_MASTER_V16' || Number(parsed.exp) <= now) return null;
        return parsed;
    } catch (_) {
        return null;
    }
}

function normalizeChainBlockEntry(b, fallbackIdx = 0) {
    const src = (b && typeof b === 'object') ? b : {};
    const index = Number.isInteger(Number(src.index)) ? Number(src.index) : fallbackIdx;
    const ts = Number(src.ts || src.timestamp || src.createdAt) || Date.now();
    const wita = String(src.wita || src.witaTime || src.witaTimestamp || formatWitaTimestamp(ts));
    const action = sanitizePlainText(src.action || src.actionType || src.type || 'SEAL', 48).toUpperCase() || 'SEAL';
    const actor = sanitizePlainText(src.actor || 'SYSTEM_ALTA', 36) || 'SYSTEM_ALTA';
    const envObj = (src.encryptedEnvelope && typeof src.encryptedEnvelope === 'object')
        ? src.encryptedEnvelope
        : ((src.encryptedPayload && typeof src.encryptedPayload === 'object') ? src.encryptedPayload : null);
    const summaryPublic = sanitizePlainText(
        src.summaryPublic || src.publicSummary || (envObj && envObj.summaryPublic) || 'Blok terenkripsi ALTA Chain v16',
        160
    );
    const sealed = Boolean((envObj && (envObj.sealed || (envObj.iv && envObj.ct))) || src.sealed || src.hmacSignature);
    return {
        index,
        ts,
        timestamp: ts,
        createdAt: ts,
        wita,
        witaTime: wita,
        witaTimestamp: wita,
        action,
        actionType: action,
        type: action,
        protocol: String(src.protocol || 'v16'),
        actor,
        prevHash: String(src.prevHash || '0'.repeat(64)),
        stateRoot: String(src.stateRoot || ''),
        hash: String(src.hash || ''),
        sealed,
        summaryPublic,
        publicSummary: summaryPublic,
        ...(envObj ? { encryptedEnvelope: envObj } : {})
    };
}

function buildPublicChainLedgerView(chain) {
    const c = (chain && typeof chain === 'object') ? chain : {};
    const blocks = (Array.isArray(c.blocks) ? c.blocks : []).map((raw, idx) => {
        const b = normalizeChainBlockEntry(raw, idx);
        return {
            index: b.index,
            ts: b.ts,
            timestamp: b.timestamp,
            createdAt: b.createdAt,
            wita: b.wita,
            witaTime: b.witaTime,
            witaTimestamp: b.witaTimestamp,
            action: b.action,
            actionType: b.actionType,
            type: b.type,
            protocol: b.protocol,
            actor: b.actor,
            prevHash: b.prevHash,
            stateRoot: b.stateRoot,
            hash: b.hash,
            sealed: b.sealed,
            summaryPublic: b.summaryPublic,
            publicSummary: b.publicSummary
        };
    });
    const last = blocks.length ? blocks[blocks.length - 1] : null;
    const updatedAt = Number(c.updatedAt) || (last && last.ts) || Date.now();
    const updatedWita = String(c.updatedWita || c.updatedAtWita || (last && last.wita) || formatWitaTimestamp(updatedAt));
    return {
        format: String(c.format || 'ALTA_CHAIN_V16'),
        version: Number(c.version) || 16,
        keyVersion: Number(c.keyVersion) || 16,
        vaultKeyVersion: Number(c.vaultKeyVersion) || 18,
        timezone: WITA_TIMEZONE,
        encryption: 'AES-256-GCM',
        macAlgorithm: 'HMAC-SHA256',
        algorithm: String(c.algorithm || 'SHA-256 + AES-256-GCM + HMAC-SHA256'),
        zeroLeakPublic: true,
        headIndex: Number.isInteger(Number(c.headIndex)) ? Number(c.headIndex) : (last ? last.index : 0),
        headHash: String(c.headHash || (last && last.hash) || ''),
        stateRoot: String(c.stateRoot || (last && last.stateRoot) || ''),
        updatedAt,
        updatedWita,
        updatedAtWita: updatedWita,
        blocks
    };
}

async function loadChainDoc(env) {
    let doc = await edgeGetJson(CHAIN_KEY).catch(() => null);
    if (!doc || !Array.isArray(doc.blocks)) {
        const ghLedger = await fetchGitHubOriginJson('chain_ledger.json').catch(() => null);
        const ghLegacy = (!ghLedger || !Array.isArray(ghLedger.blocks))
            ? await fetchGitHubOriginJson('data/alta-chain.json').catch(() => null)
            : null;
        const gh = (ghLedger && Array.isArray(ghLedger.blocks)) ? ghLedger : ghLegacy;
        if (gh && Array.isArray(gh.blocks)) {
            doc = gh;
            await edgePutJson(CHAIN_KEY, doc).catch(() => {});
        }
    }
    if (!doc || !Array.isArray(doc.blocks)) {
        const now = Date.now();
        const wita = formatWitaTimestamp(now);
        doc = {
            format: 'ALTA_CHAIN_V16',
            version: 16,
            keyVersion: 16,
            vaultKeyVersion: 18,
            timezone: WITA_TIMEZONE,
            encryption: 'AES-256-GCM',
            macAlgorithm: 'HMAC-SHA256',
            algorithm: 'SHA-256 + AES-256-GCM + HMAC-SHA256',
            zeroLeakPublic: true,
            headIndex: 0,
            headHash: 'ALTA-CHAIN-V16-GENESIS-7F9A3C2E8B4D1056',
            stateRoot: 'ALTA-ROOT-V16-94E2C1B8A70F5531',
            updatedAt: now,
            updatedWita: wita,
            updatedAtWita: wita,
            blocks: [{
                index: 0,
                ts: now,
                timestamp: now,
                createdAt: now,
                wita,
                witaTime: wita,
                witaTimestamp: wita,
                action: 'GENESIS_V16_HYBRID',
                actionType: 'GENESIS_V16_HYBRID',
                protocol: 'v16',
                actor: 'SYSTEM_ALTA',
                prevHash: '0'.repeat(64),
                stateRoot: 'ALTA-ROOT-V16-94E2C1B8A70F5531',
                hash: 'ALTA-CHAIN-V16-GENESIS-7F9A3C2E8B4D1056',
                sealed: true,
                summaryPublic: 'Genesis Blok Chain v16 (Zero-Leak Public Payload)',
                encryptedEnvelope: { alg: 'AES-256-GCM', keyVer: 16, sealed: true, summaryPublic: 'Genesis Blok Chain v16' }
            }]
        };
    }
    const blocks = doc.blocks.map((b, idx) => normalizeChainBlockEntry(b, idx));
    const last = blocks.length ? blocks[blocks.length - 1] : null;
    const updatedAt = Number(doc.updatedAt) || (last && last.ts) || Date.now();
    const updatedWita = String(doc.updatedWita || doc.updatedAtWita || (last && last.wita) || formatWitaTimestamp(updatedAt));
    return {
        format: String(doc.format || 'ALTA_CHAIN_V16'),
        version: Number(doc.version) || 16,
        keyVersion: Number(doc.keyVersion) || 16,
        vaultKeyVersion: Number(doc.vaultKeyVersion) || 18,
        timezone: WITA_TIMEZONE,
        encryption: 'AES-256-GCM',
        macAlgorithm: 'HMAC-SHA256',
        algorithm: String(doc.algorithm || 'SHA-256 + AES-256-GCM + HMAC-SHA256'),
        zeroLeakPublic: true,
        headIndex: Number.isInteger(Number(doc.headIndex)) ? Number(doc.headIndex) : (last ? last.index : 0),
        headHash: String(doc.headHash || (last && last.hash) || ''),
        stateRoot: String(doc.stateRoot || (last && last.stateRoot) || ''),
        updatedAt,
        updatedWita,
        updatedAtWita: updatedWita,
        blocks
    };
}

async function appendChainBlock(env, { action = 'STATE_UPDATE', actionType = '', actor = 'Admin', summaryPublic = '', secretPayload = {}, stateRootSource = null } = {}, ctx = null) {
    const now = Date.now();
    const wita = formatWitaTimestamp(now);
    const chain = await loadChainDoc(env);
    const blocks = Array.isArray(chain.blocks) ? chain.blocks.slice(-49) : [];
    const prevBlock = blocks.length ? blocks[blocks.length - 1] : null;
    const prevHash = prevBlock ? String(prevBlock.hash || '0'.repeat(64)) : '0'.repeat(64);
    const index = prevBlock ? ((Number.isInteger(Number(prevBlock.index)) ? Number(prevBlock.index) : blocks.length) + 1) : 0;
    const cleanAction = sanitizePlainText(actionType || action || 'ADMIN_ACTION', 48).toUpperCase() || 'ADMIN_ACTION';
    const stateRoot = (await sha256Hex(JSON.stringify(stateRootSource || secretPayload || { now }))).toUpperCase().slice(0, 32);
    const cleanSummary = sanitizePlainText(summaryPublic || `Segel Blok #${index} (${cleanAction})`, 160);
    const encryptedEnvelope = await encryptChainPayload(env, secretPayload, cleanSummary);
    const hash = (await sha256Hex(`ALTA_V16|${index}|${now}|${cleanAction}|${prevHash}|${stateRoot}|${encryptedEnvelope.mac || ''}`)).toUpperCase();
    const block = {
        index,
        ts: now,
        timestamp: now,
        createdAt: now,
        wita,
        witaTime: wita,
        witaTimestamp: wita,
        action: cleanAction,
        actionType: cleanAction,
        type: cleanAction,
        protocol: 'v16',
        actor: sanitizePlainText(actor, 36) || 'Admin',
        prevHash,
        stateRoot: `ALTA-ROOT-${stateRoot}`,
        hash,
        sealed: true,
        summaryPublic: cleanSummary,
        publicSummary: cleanSummary,
        encryptedEnvelope
    };
    const nextChain = {
        format: 'ALTA_CHAIN_V16',
        version: 16,
        keyVersion: 16,
        vaultKeyVersion: 18,
        timezone: WITA_TIMEZONE,
        encryption: 'AES-256-GCM',
        macAlgorithm: 'HMAC-SHA256',
        algorithm: 'SHA-256 + AES-256-GCM + HMAC-SHA256',
        zeroLeakPublic: true,
        headIndex: block.index,
        headHash: block.hash,
        stateRoot: block.stateRoot,
        updatedAt: now,
        updatedWita: block.wita,
        updatedAtWita: block.wita,
        blocks: blocks.concat([block]).slice(-50)
    };
    await edgePutJson(CHAIN_KEY, nextChain, { expirationTtl: 2592000 }, ctx);
    return { chain: nextChain, block };
}

/* ==========================================================================
   BALI WITA (ASIA/MAKASSAR, UTC+8), VALIDASI SERVER & ENGINE DIFF BALANCE
   ========================================================================== */
function getWitaDateStr(ms = Date.now()) {
    const t = Number(ms) || Date.now();
    try {
        const parts = new Intl.DateTimeFormat('en-CA', {
            timeZone: WITA_TIMEZONE,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).formatToParts(new Date(t));
        const map = Object.create(null);
        parts.forEach((p) => { map[p.type] = p.value; });
        if (map.year && map.month && map.day) {
            return `${map.year}-${map.month}-${map.day}`;
        }
    } catch (_) {}
    const d = new Date(t + (8 * 3600000));
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

function formatWitaTimestamp(ms = Date.now()) {
    const t = Number(ms) || Date.now();
    try {
        const parts = new Intl.DateTimeFormat('id-ID', {
            timeZone: WITA_TIMEZONE,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false
        }).formatToParts(new Date(t));
        const map = Object.create(null);
        parts.forEach((p) => { map[p.type] = p.value; });
        if (map.day && map.month && map.year && map.hour && map.minute) {
            return `${map.day}/${map.month}/${map.year} ${map.hour}:${map.minute} WITA`;
        }
    } catch (_) {}
    const d = new Date(t + (8 * 3600000));
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const yy = d.getUTCFullYear();
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mi = String(d.getUTCMinutes()).padStart(2, '0');
    return `${dd}/${mm}/${yy} ${hh}:${mi} WITA`;
}

function escapeHtmlServer(raw) {
    return String(raw == null ? '' : raw)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function sanitizePlainText(raw, maxLen = 200) {
    return String(raw == null ? '' : raw)
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
        .replace(/[<>]/g, '')
        .trim()
        .slice(0, Math.max(1, maxLen));
}

function clampNumber(val, min, max, fallback = 0) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
}

function normalizeHexColor(raw, fallback = '#22d3ee') {
    const s = String(raw || '').trim();
    return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toLowerCase() : fallback;
}

const BALANCE_LOWER_IS_BUFF_FIELDS = new Set([
    'cooldownsec', 'cdsec', 'cooldowndeltasec', 'mpcost', 'mpcostpct', 'mp', 'price'
]);

const BALANCE_FIELD_LABELS = {
    atk: 'ATK',
    def: 'DEF',
    agi: 'AGI',
    int: 'INT',
    vit: 'VIT',
    luk: 'LUK',
    hp: 'HP',
    mp: 'Biaya MP',
    mpCost: 'Biaya MP',
    mpCostPct: 'Biaya MP (%)',
    maxHp: 'Max HP',
    maxMp: 'Max MP',
    maxHpPct: 'Max HP (%)',
    maxMpPct: 'Max MP (%)',
    atkPct: 'ATK (%)',
    defPct: 'DEF (%)',
    agiPct: 'AGI (%)',
    intPct: 'INT (%)',
    vitPct: 'VIT (%)',
    lukPct: 'LUK (%)',
    skillDmgPct: 'Damage Skill (%)',
    effectValue: 'Nilai Efek',
    activeDurationSec: 'Durasi Aktif (dtk)',
    durationSec: 'Durasi (dtk)',
    cooldownSec: 'Cooldown (dtk)',
    cdSec: 'Cooldown (dtk)',
    cooldownDeltaSec: 'Cooldown (dtk)',
    price: 'Harga Gold',
    expMult: 'EXP Mult',
    goldMult: 'Gold Mult',
    dropMult: 'Drop Mult',
    bonusStatPct: 'Bonus Stat (%)',
    critRateBonus: 'Crit Rate (%)',
    critDmgBonus: 'Crit DMG (%)'
};

function classifyBalanceFieldDelta(fieldKey, oldVal, newVal) {
    const k = String(fieldKey || '').trim();
    const lowerIsBuff = BALANCE_LOWER_IS_BUFF_FIELDS.has(k.toLowerCase());
    const diff = Number(newVal) - Number(oldVal);
    if (!Number.isFinite(diff) || diff === 0) return null;
    const isBuff = lowerIsBuff ? (diff < 0) : (diff > 0);
    return {
        field: k,
        label: BALANCE_FIELD_LABELS[k] || k,
        oldVal: Math.round(Number(oldVal) * 100) / 100,
        newVal: Math.round(Number(newVal) * 100) / 100,
        delta: Math.round(diff * 100) / 100,
        trend: isBuff ? 'BUFF' : 'NERF',
        badge: isBuff ? '(BUFF↑)' : '(NERFF↓)'
    };
}

function computeBalanceDiff({ category = 'ITEM', targetId = '', targetName = '', before = null, after = null, modifiers = null } = {}) {
    const changes = [];
    if (Array.isArray(modifiers) && modifiers.length > 0) {
        modifiers.forEach((m) => {
            if (!m || typeof m !== 'object') return;
            const statKey = sanitizePlainText(m.statKey || 'atkPct', 32);
            const val = clampNumber(m.value, -500, 1000, 0);
            const cdDelta = clampNumber(m.cooldownDeltaSec, -120, 300, 0);
            if (val !== 0) {
                const c = classifyBalanceFieldDelta(statKey, 0, val);
                if (c) changes.push(c);
            }
            if (cdDelta !== 0) {
                const cCd = classifyBalanceFieldDelta('cooldownDeltaSec', 0, cdDelta);
                if (cCd) changes.push(cCd);
            }
        });
    } else if (before && after && typeof before === 'object' && typeof after === 'object') {
        const inspectKeys = ['effectValue', 'activeDurationSec', 'cooldownSec', 'cdSec', 'mp', 'price', 'expMult', 'goldMult', 'dropMult'];
        inspectKeys.forEach((k) => {
            if (before[k] !== undefined || after[k] !== undefined) {
                const ov = Number(before[k]);
                const nv = Number(after[k]);
                if (Number.isFinite(ov) && Number.isFinite(nv) && ov !== nv) {
                    const c = classifyBalanceFieldDelta(k, ov, nv);
                    if (c) changes.push(c);
                }
            }
        });
        const bStats = (before.stats && typeof before.stats === 'object') ? before.stats : {};
        const aStats = (after.stats && typeof after.stats === 'object') ? after.stats : {};
        const statKeys = new Set([...Object.keys(bStats), ...Object.keys(aStats)]);
        statKeys.forEach((sk) => {
            const ov = Number(bStats[sk] || 0);
            const nv = Number(aStats[sk] || 0);
            if (Number.isFinite(ov) && Number.isFinite(nv) && ov !== nv) {
                const c = classifyBalanceFieldDelta(sk, ov, nv);
                if (c) changes.push(c);
            }
        });
    }

    const buffCount = changes.filter((c) => c.trend === 'BUFF').length;
    const nerfCount = changes.filter((c) => c.trend === 'NERF').length;
    const trend = nerfCount > buffCount ? 'NERF' : 'BUFF';
    const badge = trend === 'NERF' ? '(NERFF↓)' : '(BUFF↑)';
    const cleanName = sanitizePlainText(targetName || targetId || 'Sistem ALTA', 64);
    const summaryParts = changes.slice(0, 4).map((c) => `${c.label}: ${c.oldVal} → ${c.newVal} ${c.badge}`);
    return {
        category: sanitizePlainText(category || 'ITEM', 24).toUpperCase(),
        targetId: sanitizePlainText(targetId || '', 64),
        targetName: cleanName,
        trend,
        badge,
        changes,
        summary: summaryParts.length ? `${cleanName} (${summaryParts.join(' · ')})` : `${cleanName} ${badge}`
    };
}

function normalizeLiveModifiers(rawList) {
    if (!Array.isArray(rawList)) return [];
    const allowedTargets = new Set(['skill', 'item', 'job', 'all']);
    const allowedStats = new Set([
        'atkPct', 'defPct', 'agiPct', 'intPct', 'vitPct', 'lukPct',
        'maxHpPct', 'maxMpPct', 'skillDmgPct', 'mpCostPct',
        'expMult', 'goldMult', 'dropMult', 'cooldownDeltaSec'
    ]);
    return rawList.slice(0, 12).filter((m) => m && typeof m === 'object').map((m, idx) => {
        const targetType = allowedTargets.has(String(m.targetType || '').toLowerCase())
            ? String(m.targetType).toLowerCase()
            : 'skill';
        const statKey = allowedStats.has(String(m.statKey || '')) ? String(m.statKey) : 'atkPct';
        const mode = m.mode === 'flat' ? 'flat' : 'pct';
        const value = clampNumber(m.value, -200, 500, 0);
        const cooldownDeltaSec = clampNumber(m.cooldownDeltaSec, -60, 120, 0);
        const diff = computeBalanceDiff({ modifiers: [{ statKey, value, cooldownDeltaSec }] });
        return {
            id: sanitizePlainText(m.id || `MOD_${idx + 1}`, 40),
            targetType,
            targetId: sanitizePlainText(m.targetId || 'ALL', 64) || 'ALL',
            targetName: sanitizePlainText(m.targetName || m.targetId || 'Semua Target', 64) || 'Semua Target',
            statKey,
            mode,
            value,
            cooldownDeltaSec,
            trend: diff.trend,
            badge: diff.badge
        };
    }).filter((m) => m.value !== 0 || m.cooldownDeltaSec !== 0);
}

/* ==========================================================================
   0-KV ONLINE PLAYER COUNTER (caches.default, TTL 5 Menit)
   ========================================================================== */
async function touchOnlineCache(ctx, accountId, now = Date.now()) {
    const cleanId = normalizeAccountId(accountId);
    if (!isValidAccountId(cleanId)) return 0;
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    if (!cache) return 1;
    const req = new Request(ONLINE_COUNTER_CACHE_URL, { method: 'GET' });
    let users = {};
    try {
        const cached = await cache.match(req);
        if (cached) {
            const parsed = await cached.json().catch(() => null);
            if (parsed && typeof parsed.users === 'object' && parsed.users) {
                users = { ...parsed.users };
            }
        }
    } catch (_) {}
    const cutoff = now - ONLINE_COUNTER_WINDOW_MS;
    const pruned = {};
    Object.keys(users).forEach((uid) => {
        const ts = Number(users[uid]) || 0;
        if (ts >= cutoff) pruned[uid] = ts;
    });
    pruned[cleanId] = now;
    const count = Object.keys(pruned).length;
    const resp = new Response(JSON.stringify({ users: pruned, updatedAt: now }), {
        status: 200,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'public, max-age=300'
        }
    });
    const putP = cache.put(req, resp).catch(() => {});
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(putP);
    else await putP;
    return count;
}

async function getOnlinePlayerCount(now = Date.now()) {
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    if (!cache) return 0;
    try {
        const cached = await cache.match(new Request(ONLINE_COUNTER_CACHE_URL, { method: 'GET' }));
        if (!cached) return 0;
        const parsed = await cached.json().catch(() => null);
        const users = (parsed && typeof parsed.users === 'object' && parsed.users) ? parsed.users : {};
        const cutoff = now - ONLINE_COUNTER_WINDOW_MS;
        let count = 0;
        Object.keys(users).forEach((uid) => {
            if ((Number(users[uid]) || 0) >= cutoff) count++;
        });
        return count;
    } catch (_) {
        return 0;
    }
}

/* ==========================================================================
   MASTER KEY SECURITY (SHA-256 HASH ONLY + 15M LOCKOUT VIA CACHE API)
   ========================================================================== */
async function getMasterClientIpHash(request) {
    const ip = request.headers.get('CF-Connecting-IP')
        || request.headers.get('X-Forwarded-For')
        || 'unknown-ip';
    return sha256Hex(`ALTA-IP:${String(ip).split(',')[0].trim()}`);
}

async function getMasterLockoutState(request, now = Date.now()) {
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    if (!cache) return { fails: 0, lockedUntil: 0 };
    const ipHash = await getMasterClientIpHash(request);
    const req = new Request(`https://internal.alta/master-lockout/${ipHash}`, { method: 'GET' });
    const cached = await cache.match(req).catch(() => null);
    if (!cached) return { fails: 0, lockedUntil: 0, req };
    const data = await cached.json().catch(() => ({}));
    const lockedUntil = Number(data.lockedUntil) || 0;
    const fails = (lockedUntil > 0 && now >= lockedUntil) ? 0 : Math.max(0, parseInt(data.fails, 10) || 0);
    return { fails, lockedUntil: lockedUntil > now ? lockedUntil : 0, req };
}

async function setMasterLockoutState(request, state) {
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    if (!cache) return;
    const ipHash = await getMasterClientIpHash(request);
    const req = new Request(`https://internal.alta/master-lockout/${ipHash}`, { method: 'GET' });
    const resp = new Response(JSON.stringify(state), {
        status: 200,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'public, max-age=900'
        }
    });
    await cache.put(req, resp).catch(() => {});
}

/* ==========================================================================
   UNIFIED 3-LAYER ADMIN AUTH (Master Key + .alta-key PBKDF2/AES + WebAuthn)
   Arsitektur 0-KV / Stateless + Cookie HttpOnly 30 Hari + Bearer Fallback
   ========================================================================== */
function getAlta3FAEpoch(env) {
    return String((env && env.ALTA_3FA_EPOCH) || '1').trim() || '1';
}

function getAlta3FARpId(env, request) {
    const configured = String((env && env.ALTA_WEBAUTHN_RP_ID) || ALTA_3FA_DEFAULT_RP_ID).trim();
    const origin = (request && request.headers && request.headers.get('Origin')) || '';
    if (origin) {
        try {
            const host = new URL(origin).hostname.toLowerCase();
            if (host === 'localhost' || host === '127.0.0.1') return host;
            if (host === configured.toLowerCase()) return configured;
        } catch (_) {}
    }
    return configured;
}

function isAlta3FAOriginAllowed(origin, env) {
    if (!origin) return false;
    let parsed;
    try {
        parsed = new URL(origin);
    } catch (_) {
        return false;
    }
    const extra = String((env && env.ALLOWED_ORIGINS) || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    const list = [...ALTA_3FA_WEBAUTHN_ORIGINS, ...extra];
    for (const allowed of list) {
        if (origin === allowed) return true;
        try {
            const aUrl = new URL(allowed);
            if (
                (aUrl.hostname === 'localhost' || aUrl.hostname === '127.0.0.1')
                && parsed.hostname === aUrl.hostname
                && parsed.protocol === aUrl.protocol
            ) {
                return true;
            }
        } catch (_) {}
    }
    return false;
}

function parseAltaCookies(cookieHeader) {
    const out = {};
    if (!cookieHeader) return out;
    for (const part of String(cookieHeader).split(';')) {
        const idx = part.indexOf('=');
        if (idx === -1) continue;
        const k = part.slice(0, idx).trim();
        const v = part.slice(idx + 1).trim();
        if (k) {
            try { out[k] = decodeURIComponent(v); } catch (_) { out[k] = v; }
        }
    }
    return out;
}

function buildAlta3FASessionCookie(token, maxAgeSec) {
    return [
        `${ALTA_3FA_COOKIE_NAME}=${encodeURIComponent(token)}`,
        'Path=/',
        'HttpOnly',
        'Secure',
        'SameSite=None',
        `Max-Age=${Math.max(0, Math.floor(Number(maxAgeSec) || 0))}`
    ].join('; ');
}

function clearAlta3FASessionCookie() {
    return `${ALTA_3FA_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=0`;
}

function randomAltaB64Url(byteLen = 32) {
    const arr = new Uint8Array(byteLen);
    crypto.getRandomValues(arr);
    return bytesToB64Url(arr);
}

async function sha256B64UrlAlta(str) {
    const bytes = typeof str === 'string' ? new TextEncoder().encode(str) : str;
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return bytesToB64Url(new Uint8Array(digest));
}

async function deriveAlta3FAAesKey(secretMaterial, domainLabel) {
    const mat = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(`ALTA-3FA-AES:${domainLabel}:${secretMaterial}`)
    );
    return crypto.subtle.importKey('raw', mat, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function aesEncryptAlta3FAJson(env, domainLabel, obj) {
    const key = await deriveAlta3FAAesKey(getMasterSecretMaterial(env), domainLabel);
    const iv = new Uint8Array(12);
    crypto.getRandomValues(iv);
    const ct = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        new TextEncoder().encode(JSON.stringify(obj))
    );
    return `${bytesToB64Url(iv)}.${bytesToB64Url(new Uint8Array(ct))}`;
}

async function aesDecryptAlta3FAJson(env, domainLabel, sealedStr) {
    const parts = String(sealedStr || '').split('.');
    if (parts.length !== 2) return null;
    try {
        const key = await deriveAlta3FAAesKey(getMasterSecretMaterial(env), domainLabel);
        const iv = b64UrlToBytes(parts[0]);
        const ct = b64UrlToBytes(parts[1]);
        const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
        return JSON.parse(new TextDecoder().decode(pt));
    } catch (_) {
        return null;
    }
}

async function pbkdf2Alta3FAHash(secretStr, saltB64Url, pepper) {
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey(
        'raw',
        enc.encode(`${pepper}:${secretStr}`),
        { name: 'PBKDF2' },
        false,
        ['deriveBits']
    );
    const bits = await crypto.subtle.deriveBits(
        {
            name: 'PBKDF2',
            salt: b64UrlToBytes(saltB64Url),
            iterations: ALTA_3FA_PBKDF2_ITERATIONS,
            hash: 'SHA-256'
        },
        baseKey,
        256
    );
    return bytesToB64Url(new Uint8Array(bits));
}

async function signAlta3FACompactToken(env, prefix, domainLabel, payloadObj) {
    const body = bytesToB64Url(new TextEncoder().encode(JSON.stringify(payloadObj)));
    const mac = await hmacSha256B64Url(`${domainLabel}:${getMasterSecretMaterial(env)}`, body);
    return `${prefix}${body}.${mac}`;
}

async function verifyAlta3FACompactToken(env, prefix, domainLabel, tokenRaw, now = Date.now()) {
    const token = String(tokenRaw || '').trim();
    if (!token.startsWith(prefix)) return null;
    const raw = token.slice(prefix.length);
    const parts = raw.split('.');
    if (parts.length !== 2) return null;
    const [body, mac] = parts;
    const expected = await hmacSha256B64Url(`${domainLabel}:${getMasterSecretMaterial(env)}`, body);
    if (!safeTimingEqualHex(mac, expected)) return null;
    try {
        const parsed = JSON.parse(new TextDecoder().decode(b64UrlToBytes(body)));
        if (!parsed || (parsed.exp && Number(parsed.exp) <= now)) return null;
        return parsed;
    } catch (_) {
        return null;
    }
}

async function issueAlta3FASessionToken(env, { label = 'admin-device', mode = '3fa', rememberMe = true }, now = Date.now()) {
    const ttlSec = rememberMe ? ALTA_3FA_SESSION_TTL_SEC : ALTA_3FA_SHORT_TTL_SEC;
    const exp = now + (ttlSec * 1000);
    const claims = {
        typ: 'ALTA_3FA_V2',
        role: 'alta-master-admin',
        label: String(label || 'admin-device').slice(0, 48),
        mode: String(mode || '3fa'),
        epoch: getAlta3FAEpoch(env),
        jti: randomHex(8),
        iat: now,
        exp
    };
    const token = await signAlta3FACompactToken(env, 'A3FA_', 'session-v2', claims);
    return { token, expiresAt: exp, ttlSeconds: ttlSec, claims };
}

async function verifyAlta3FASessionToken(env, tokenRaw, now = Date.now()) {
    const parsed = await verifyAlta3FACompactToken(env, 'A3FA_', 'session-v2', tokenRaw, now);
    if (!parsed || parsed.typ !== 'ALTA_3FA_V2' || parsed.role !== 'alta-master-admin') return null;
    if (String(parsed.epoch || '') !== getAlta3FAEpoch(env)) return null;
    return parsed;
}

async function issueAlta3FAChallenge(env, rpId, now = Date.now()) {
    const challenge = randomAltaB64Url(32);
    const challengeToken = await signAlta3FACompactToken(env, 'ACHA_', 'webauthn-chal-v2', {
        c: challenge,
        rp: rpId,
        iat: now,
        exp: now + (ALTA_3FA_CHALLENGE_TTL_SEC * 1000)
    });
    return { challenge, challengeToken, expiresIn: ALTA_3FA_CHALLENGE_TTL_SEC, rpId };
}

function derSignatureToP1363Alta(derBytes) {
    let offset = 0;
    if (derBytes[offset++] !== 0x30) throw new Error('Signature DER bukan SEQUENCE');
    let seqLen = derBytes[offset++];
    if (seqLen & 0x80) offset += (seqLen & 0x7f);
    if (derBytes[offset++] !== 0x02) throw new Error('DER r bukan INTEGER');
    const rLen = derBytes[offset++];
    let r = derBytes.subarray(offset, offset + rLen);
    offset += rLen;
    if (derBytes[offset++] !== 0x02) throw new Error('DER s bukan INTEGER');
    const sLen = derBytes[offset++];
    let s = derBytes.subarray(offset, offset + sLen);
    while (r.length > 32 && r[0] === 0) r = r.subarray(1);
    while (s.length > 32 && s[0] === 0) s = s.subarray(1);
    if (r.length > 32 || s.length > 32) throw new Error('Panjang r/s melebihi 32 byte');
    const out = new Uint8Array(64);
    out.set(r, 32 - r.length);
    out.set(s, 64 - s.length);
    return out;
}

async function verifyAlta3FAWebAuthnAssertion({ assertion, publicKeySpkiB64Url, expectedChallenge, expectedRpId, env }) {
    if (!assertion || !assertion.clientDataJSON || !assertion.authenticatorData || !assertion.signature) {
        return { ok: false, error: 'Payload webauthnAssertion tidak lengkap.' };
    }
    let clientDataBytes;
    let authDataBytes;
    let sigBytes;
    try {
        clientDataBytes = b64UrlToBytes(assertion.clientDataJSON);
        authDataBytes = b64UrlToBytes(assertion.authenticatorData);
        sigBytes = b64UrlToBytes(assertion.signature);
    } catch (_) {
        return { ok: false, error: 'Encoding base64url webauthnAssertion invalid.' };
    }
    let clientData;
    try {
        clientData = JSON.parse(new TextDecoder().decode(clientDataBytes));
    } catch (_) {
        return { ok: false, error: 'clientDataJSON tidak valid.' };
    }
    if (clientData.type !== 'webauthn.get') {
        return { ok: false, error: 'Tipe WebAuthn bukan webauthn.get.' };
    }
    if (clientData.challenge !== expectedChallenge) {
        return { ok: false, error: 'Challenge WebAuthn tidak cocok atau kedaluwarsa.' };
    }
    if (!isAlta3FAOriginAllowed(clientData.origin, env)) {
        return { ok: false, error: `Origin WebAuthn tidak diizinkan: ${clientData.origin}` };
    }
    if (authDataBytes.length < 37) {
        return { ok: false, error: 'authenticatorData terlalu pendek.' };
    }
    const rpIdHash = authDataBytes.subarray(0, 32);
    const expectedRpHash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(expectedRpId)));
    for (let i = 0; i < 32; i++) {
        if (rpIdHash[i] !== expectedRpHash[i]) {
            return { ok: false, error: 'RP ID hash pada sidik jari tidak cocok.' };
        }
    }
    const flags = authDataBytes[32];
    if ((flags & 0x01) === 0) return { ok: false, error: 'Flag User Presence (UP) tidak aktif.' };
    if ((flags & 0x04) === 0) return { ok: false, error: 'Flag User Verification (biometrik/UV) tidak aktif.' };

    const clientDataHash = new Uint8Array(await crypto.subtle.digest('SHA-256', clientDataBytes));
    const signedData = new Uint8Array(authDataBytes.length + clientDataHash.length);
    signedData.set(authDataBytes, 0);
    signedData.set(clientDataHash, authDataBytes.length);
    try {
        const pubKey = await crypto.subtle.importKey(
            'spki',
            b64UrlToBytes(publicKeySpkiB64Url),
            { name: 'ECDSA', namedCurve: 'P-256' },
            false,
            ['verify']
        );
        const valid = await crypto.subtle.verify(
            { name: 'ECDSA', hash: 'SHA-256' },
            pubKey,
            derSignatureToP1363Alta(sigBytes),
            signedData
        );
        if (!valid) return { ok: false, error: 'Signature biometrik WebAuthn tidak valid.' };
        return { ok: true, origin: clientData.origin };
    } catch (err) {
        return { ok: false, error: `Gagal memverifikasi public key ES256: ${(err && err.message) || err}` };
    }
}

async function verifyAlta3FAMasterKey(env, rawKey) {
    const key = String(rawKey || '').trim();
    const adminSecret = String((env && (env.ADMIN_SECRET || env.ADMIN_TOKEN)) || '').trim();
    const envMaster = String((env && env.ALTA_MASTER_SECRET) || '').trim();
    const sec = await edgeGetJson(MASTER_SECURITY_KEY).catch(() => null);
    const hasEdgeMaster = Boolean(sec && sec.hash && sec.salt);
    const configured = Boolean(adminSecret || envMaster || hasEdgeMaster);
    if (!configured) {
        return { ok: false, configured: false, error: 'Master Key belum diset (isi ADMIN_SECRET / ALTA_MASTER_SECRET di Cloudflare atau setup Master Key).' };
    }
    if (!key) {
        return { ok: false, configured: true, error: 'Lapis 1 gagal: Master Key wajib diisi.' };
    }
    const candidateSha = await sha256Hex(key);
    let matched = false;
    if (adminSecret && safeTimingEqualHex(candidateSha, await sha256Hex(adminSecret))) matched = true;
    if (!matched && envMaster && safeTimingEqualHex(candidateSha, await sha256Hex(envMaster))) matched = true;
    if (!matched && hasEdgeMaster) {
        const salted = await sha256Hex(`${sec.salt}:${key}`);
        if (safeTimingEqualHex(salted, sec.hash)) matched = true;
    }
    return { ok: matched, configured: true, sec, error: matched ? '' : 'Lapis 1 gagal: Master Key salah.' };
}

function extractAltaSessionCandidates(request) {
    const out = [];
    const seen = new Set();
    const push = (token, source) => {
        const t = String(token || '').trim();
        if (t && t.length >= 24 && !seen.has(t)) {
            seen.add(t);
            out.push({ token: t, source });
        }
    };
    push(request.headers.get('X-Alta-Master-Token'), 'x-alta-master-token');
    push(request.headers.get('X-Master-Token'), 'x-master-token');
    push(request.headers.get('X-Alta-Session'), 'x-alta-session');
    try {
        push(new URL(request.url).searchParams.get('masterToken'), 'query');
    } catch (_) {}
    const authHeader = String(request.headers.get('Authorization') || '').trim();
    if (/^Bearer\s+/i.test(authHeader)) {
        const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
        if (bearer.startsWith('A3FA_') || bearer.startsWith('AMST_')) {
            push(bearer, 'bearer');
        }
    }
    const cookies = parseAltaCookies(request.headers.get('Cookie') || '');
    if (cookies[ALTA_3FA_COOKIE_NAME]) {
        push(cookies[ALTA_3FA_COOKIE_NAME], 'cookie');
    }
    return out;
}

function requestHasPotentialAdminSession(request) {
    if (!request || !request.headers) return false;
    if (request.headers.get('X-Alta-Master-Token') || request.headers.get('X-Master-Token') || request.headers.get('X-Alta-Session')) {
        return true;
    }
    const auth = String(request.headers.get('Authorization') || '');
    if (/^Bearer\s+(A3FA_|AMST_)/i.test(auth)) return true;
    const cookie = String(request.headers.get('Cookie') || '');
    if (cookie.includes(`${ALTA_3FA_COOKIE_NAME}=`)) return true;
    try {
        if (new URL(request.url).searchParams.has('masterToken')) return true;
    } catch (_) {}
    return false;
}

async function validateMasterSessionToken(request, env, now = Date.now()) {
    const candidates = extractAltaSessionCandidates(request);
    if (!candidates.length) return { valid: false, reason: 'missing' };

    for (const c of candidates) {
        if (c.token.startsWith('A3FA_')) {
            const claims3fa = await verifyAlta3FASessionToken(env, c.token, now).catch(() => null);
            if (claims3fa) {
                return {
                    valid: true,
                    stateless: true,
                    via: c.source,
                    is3FA: true,
                    session: claims3fa,
                    expiresAt: Number(claims3fa.exp) || (now + (ALTA_3FA_SESSION_TTL_SEC * 1000))
                };
            }
            continue;
        }
        const stateless = await verifyStatelessMasterToken(env, c.token, now).catch(() => null);
        if (stateless) {
            return {
                valid: true,
                stateless: true,
                via: c.source,
                is3FA: false,
                session: stateless,
                expiresAt: Number(stateless.exp) || (now + MASTER_SESSION_TTL_MS)
            };
        }
    }

    const sec = await edgeGetJson(MASTER_SECURITY_KEY).catch(() => null);
    if (!sec || typeof sec !== 'object' || !Array.isArray(sec.sessions)) {
        return { valid: false, reason: 'expired_or_invalid' };
    }
    for (const c of candidates) {
        const tokenHash = await sha256Hex(c.token);
        const match = sec.sessions.find((s) => s && safeTimingEqualHex(s.tokenHash, tokenHash) && Number(s.expiresAt) > now);
        if (match) {
            return { valid: true, via: c.source, is3FA: false, session: match, sec, tokenHash, expiresAt: Number(match.expiresAt) || 0 };
        }
    }
    return { valid: false, reason: 'expired_or_invalid' };
}

/* ==========================================================================
   UNIQUE TICKETS EKSKLUSIF + AUTO-RECALL 24 JAM (0 KV)
   ========================================================================== */
function buildDefaultUniqueTickets() {
    return {
        EMAS: { rank: 'EMAS', holderId: null, holderName: 'Admin ALTA', lockedToId: null, assignedAt: null, expiresAt: null, lastUsedBy: null, useCount: 0 },
        PERAK: { rank: 'PERAK', holderId: null, holderName: 'Admin ALTA', lockedToId: null, assignedAt: null, expiresAt: null, lastUsedBy: null, useCount: 0 },
        KAYU: { rank: 'KAYU', holderId: null, holderName: 'Admin ALTA', lockedToId: null, assignedAt: null, expiresAt: null, lastUsedBy: null, useCount: 0 }
    };
}

function normalizeUniqueTicketsDoc(raw, now = Date.now()) {
    const def = buildDefaultUniqueTickets();
    const src = (raw && typeof raw === 'object') ? raw : {};
    let changed = false;
    const autoExpiredList = [];

    UNIQUE_TICKET_RANKS.forEach((rank) => {
        const entry = (src[rank] && typeof src[rank] === 'object') ? src[rank] : {};
        const hId = entry.holderId ? normalizeAccountId(entry.holderId) : '';
        const lId = entry.lockedToId ? normalizeAccountId(entry.lockedToId) : '';
        const validLock = Boolean(hId && lId && hId === lId && isValidAccountId(hId));
        const assignedAt = (Number(entry.assignedAt) > 0 && validLock) ? Number(entry.assignedAt) : null;
        let expiresAt = null;
        if (validLock) {
            if (Number(entry.expiresAt) > 0) {
                expiresAt = Number(entry.expiresAt);
            } else if (assignedAt) {
                expiresAt = assignedAt + UNIQUE_TICKET_TTL_MS;
                changed = true;
            } else {
                expiresAt = now + UNIQUE_TICKET_TTL_MS;
                changed = true;
            }
        }

        if (validLock && expiresAt && now >= expiresAt) {
            changed = true;
            autoExpiredList.push({ rank, fromId: hId, fromName: entry.holderName || hId });
            def[rank] = {
                rank,
                holderId: null,
                holderName: 'Admin ALTA',
                lockedToId: null,
                assignedAt: null,
                expiresAt: null,
                autoExpiredAt: now,
                autoExpiredFrom: hId,
                lastUsedBy: entry.lastUsedBy ? normalizeAccountId(entry.lastUsedBy) : null,
                ...(entry.lastUsedByName ? { lastUsedByName: String(entry.lastUsedByName).trim().slice(0, 48) } : {}),
                ...(Number(entry.lastUsedAt) > 0 ? { lastUsedAt: Number(entry.lastUsedAt) } : {}),
                useCount: Math.max(0, parseInt(entry.useCount, 10) || 0)
            };
            return;
        }

        def[rank] = {
            rank,
            holderId: validLock ? hId : null,
            holderName: validLock ? (String(entry.holderName || hId).trim().slice(0, 48) || hId) : 'Admin ALTA',
            lockedToId: validLock ? lId : null,
            assignedAt: validLock ? (assignedAt || now) : null,
            expiresAt: validLock ? expiresAt : null,
            lastUsedBy: entry.lastUsedBy ? normalizeAccountId(entry.lastUsedBy) : null,
            ...(entry.lastUsedByName ? { lastUsedByName: String(entry.lastUsedByName).trim().slice(0, 48) } : {}),
            ...(Number(entry.lastUsedAt) > 0 ? { lastUsedAt: Number(entry.lastUsedAt) } : {}),
            ...(Number(entry.autoExpiredAt) > 0 ? { autoExpiredAt: Number(entry.autoExpiredAt) } : {}),
            ...(entry.autoExpiredFrom ? { autoExpiredFrom: normalizeAccountId(entry.autoExpiredFrom) } : {}),
            useCount: Math.max(0, parseInt(entry.useCount, 10) || 0)
        };
    });

    return { tickets: def, changed, autoExpiredList };
}

async function getUniqueTicketsWithSweep(now = Date.now(), ctx = null) {
    let raw = await edgeGetJson(UNIQUE_TICKETS_KEY).catch(() => null);
    if (!raw || typeof raw !== 'object') {
        const ghEco = await fetchGitHubOriginJson('data/alta-ecosystem.json').catch(() => null);
        if (ghEco && ghEco.uniqueTickets && typeof ghEco.uniqueTickets === 'object') {
            raw = ghEco.uniqueTickets;
        }
    }
    const { tickets, changed, autoExpiredList } = normalizeUniqueTicketsDoc(raw, now);
    if (changed || !raw) {
        await edgePutJson(UNIQUE_TICKETS_KEY, tickets, { expirationTtl: 86400 }, ctx).catch(() => {});
    }
    return { tickets, expiredChanged: changed, autoExpiredList };
}

/* ==========================================================================
   SISTEM RANK DINAMIS & EKOSISTEM UNIFIED (0 KV: GitHub + Drive + Edge)
   ========================================================================== */
function getDefaultRankTiers() {
    return [
        { id: 'F', code: 'F', name: 'Perintis Pemula', icon: '🪨', color: '#94a3b8', order: 1, starsRequired: 4, bonusStatPct: 0, seasonResetTo: 'F', status: 'active' },
        { id: 'E', code: 'E', name: 'Penjelajah Besi', icon: '🛡️', color: '#cbd5e1', order: 2, starsRequired: 5, bonusStatPct: 5, seasonResetTo: 'F', status: 'active' },
        { id: 'D', code: 'D', name: 'Kesatria Perunggu', icon: '⚔️', color: '#34d399', order: 3, starsRequired: 6, bonusStatPct: 12, seasonResetTo: 'E', status: 'active' },
        { id: 'C', code: 'C', name: 'Ahli Perak', icon: '💠', color: '#38bdf8', order: 4, starsRequired: 7, bonusStatPct: 20, seasonResetTo: 'D', status: 'active' },
        { id: 'B', code: 'B', name: 'Komandan Emas', icon: '🔶', color: '#f59e0b', order: 5, starsRequired: 8, bonusStatPct: 30, seasonResetTo: 'D', status: 'active' },
        { id: 'A', code: 'A', name: 'Legenda Kristal', icon: '💎', color: '#c084fc', order: 6, starsRequired: 10, bonusStatPct: 42, seasonResetTo: 'C', status: 'active' },
        { id: 'S', code: 'S', name: 'Kaisar Agung', icon: '👑', color: '#fbbf24', order: 7, starsRequired: 0, bonusStatPct: 60, seasonResetTo: 'C', status: 'active' }
    ];
}

function getDefaultEcosystem(now = Date.now()) {
    return {
        gameVersion: 'v15.0.0',
        updateLogs: [
            {
                id: 'LOG_INIT',
                version: 'v15.0.0',
                tag: 'fitur',
                date: getWitaDateStr(now),
                title: 'Rank Dinamis, Pasar Terpadu & Game Kuis ALTA',
                items: [
                    'Sistem Rank Dinamis (F → E → D → C → B → A → S + Bintang Menara) & Reset Season berbasis Rank.',
                    'Sinkronisasi Toko Resmi, Kas Menara & Stok Item terpantau langsung.',
                    'Mode Game Kuis Berjenjang Mandiri (KUIS ALTA) dengan hadiah Gold dari Kas Menara.',
                    'Brankas Tiket Eksklusif dengan auto-recall 24 jam, Blok Chain v16 & Kunci Bug otomatis.'
                ],
                updatedAt: now
            }
        ],
        season: 1,
        seasonName: 'Season 1: Kebangkitan Menara',
        seasonEpoch: 1,
        quizEpoch: 1,
        seasonResetConfig: normalizeSeasonResetConfig(null, now),
        gameCustomization: getDefaultGameCustomization(now),
        rankConfig: {
            tiers: getDefaultRankTiers()
        },
        events: [],
        liveMessages: [],
        liveBalanceFeed: [],
        auditLogs: [],
        shopAppearance: {
            title: 'PASAR & PERDAGANGAN ALTA',
            subtitle: 'Pasar Resmi Dunia ALTA Terkendali Admin',
            promoBanner: '',
            accentTheme: 'cyan',
            layout: '2-col',
            isOpen: true
        },
        towerAppearance: {
            title: 'MENARA UJIAN ALTA',
            subtitle: 'Taklukkan Lantai, Kumpulkan Bintang Rank & Hadiah Menara',
            loreBanner: '',
            accentTheme: 'cyan',
            cardStyle: 'tactical',
            isOpen: true
        },
        tower: {
            floors: []
        },
        quiz: {
            questions: [
                {
                    id: 'QZ_1',
                    quizLevel: 1,
                    requiredRank: 'F',
                    question: 'Apa warna Tier Rank awal bagi petualang baru di Sistem ALTA?',
                    options: ['Rank F', 'Rank C', 'Rank A', 'Rank S'],
                    correctIndex: 0,
                    goldReward: 150,
                    status: 'active'
                },
                {
                    id: 'QZ_2',
                    quizLevel: 2,
                    requiredRank: 'F',
                    question: 'Elemen apa yang berlawanan langsung dengan Api di Dunia ALTA?',
                    options: ['Tanah', 'Air', 'Petir', 'Cahaya'],
                    correctIndex: 1,
                    goldReward: 250,
                    status: 'active'
                },
                {
                    id: 'QZ_3',
                    quizLevel: 3,
                    requiredRank: 'F',
                    question: 'Berapa jumlah tier Rank standar Menara ALTA dari terendah hingga tertinggi (F sampai S)?',
                    options: ['5 Rank', '6 Rank', '7 Rank', '8 Rank'],
                    correctIndex: 2,
                    goldReward: 350,
                    status: 'active'
                }
            ]
        },
        itemsOverride: {},
        buffs: [],
        jobs: [],
        titles: [],
        worldRates: { expMult: 1, goldMult: 1, dropMult: 1 },
        integrityHash: '',
        lastKnownGood: null,
        updatedAt: now
    };
}

function normalizeRankTiers(rawTiers) {
    const base = Array.isArray(rawTiers) && rawTiers.length > 0 ? rawTiers : getDefaultRankTiers();
    const cleaned = [];
    const seenCodes = new Set();
    base.forEach((t, idx) => {
        if (!t || typeof t !== 'object') return;
        const code = String(t.code || t.id || '').trim().toUpperCase().replace(/[^A-Z0-9+_-]/g, '').slice(0, 12);
        if (!code || seenCodes.has(code)) return;
        seenCodes.add(code);
        cleaned.push({
            id: code,
            code,
            name: String(t.name || `Rank ${code}`).trim().slice(0, 40) || `Rank ${code}`,
            icon: String(t.icon || '🎖️').trim().slice(0, 12) || '🎖️',
            color: /^#[0-9a-fA-F]{3,8}$/.test(String(t.color || '').trim()) ? String(t.color).trim() : '#38bdf8',
            order: Math.max(1, parseInt(t.order, 10) || (idx + 1)),
            starsRequired: Math.max(0, Math.min(99, parseInt(t.starsRequired, 10) || 0)),
            bonusStatPct: Math.max(0, Math.min(500, Number(t.bonusStatPct) || 0)),
            seasonResetTo: String(t.seasonResetTo || code).trim().toUpperCase().slice(0, 12) || code,
            status: t.status === 'draft' ? 'draft' : (t.status === 'disabled' ? 'disabled' : 'active')
        });
    });
    if (cleaned.length === 0) return getDefaultRankTiers();
    cleaned.sort((a, b) => a.order - b.order);
    cleaned.forEach((t, idx) => { t.order = idx + 1; });
    return cleaned;
}

function getDefaultGameCustomization(now = Date.now()) {
    const defTheme = THEME_PRESETS_MAP.emas_klasik;
    return {
        toggles: {
            name: false,
            age: false,
            title: false,
            avatar: true,
            job: false
        },
        costs: {
            name: 0,
            age: 0,
            title: 0,
            avatar: 0,
            job: 0
        },
        skins: [],
        theme: {
            presetId: defTheme.presetId,
            bgMain: defTheme.bgMain,
            cardBg: defTheme.cardBg,
            accent: defTheme.accent,
            accent2: defTheme.accent2,
            textMain: defTheme.textMain,
            glowColor: defTheme.glowColor,
            borderRadiusPx: defTheme.borderRadiusPx,
            glowIntensityPct: defTheme.glowIntensityPct,
            fontFamily: defTheme.fontFamily,
            headerTitle: 'SISTEM - ALTA',
            headerSubtitle: 'Jendela Jiwa & Statistik Karakter'
        },
        updatedAt: now
    };
}

function normalizeSkinBuffs(rawBuffs) {
    const b = (rawBuffs && typeof rawBuffs === 'object') ? rawBuffs : {};
    return {
        atkPct: Math.round(clampNumber(b.atkPct, -50, 100, 0) * 10) / 10,
        defPct: Math.round(clampNumber(b.defPct, -50, 100, 0) * 10) / 10,
        agiPct: Math.round(clampNumber(b.agiPct, -50, 100, 0) * 10) / 10,
        intPct: Math.round(clampNumber(b.intPct, -50, 100, 0) * 10) / 10,
        vitPct: Math.round(clampNumber(b.vitPct, -50, 100, 0) * 10) / 10,
        lukPct: Math.round(clampNumber(b.lukPct, -50, 100, 0) * 10) / 10,
        maxHpPct: Math.round(clampNumber(b.maxHpPct, -50, 100, 0) * 10) / 10,
        maxMpPct: Math.round(clampNumber(b.maxMpPct, -50, 100, 0) * 10) / 10,
        critRateBonus: Math.round(clampNumber(b.critRateBonus, -20, 30, 0) * 10) / 10,
        expMultBonus: Math.round(clampNumber(b.expMultBonus, -50, 200, 0) * 10) / 10,
        goldMultBonus: Math.round(clampNumber(b.goldMultBonus, -50, 200, 0) * 10) / 10
    };
}

function normalizeGameCustomization(raw, now = Date.now()) {
    const def = getDefaultGameCustomization(now);
    const src = (raw && typeof raw === 'object') ? raw : {};
    const tg = (src.toggles && typeof src.toggles === 'object') ? src.toggles : {};
    const cs = (src.costs && typeof src.costs === 'object') ? src.costs : {};
    const th = (src.theme && typeof src.theme === 'object') ? src.theme : {};
    const rawSkins = Array.isArray(src.skins) ? src.skins : [];

    const seenSkinIds = new Set();
    const skins = [];
    rawSkins.slice(0, 50).forEach((s, idx) => {
        if (!s || typeof s !== 'object') return;
        const cleanId = sanitizePlainText(s.id || `SKIN_${idx + 1}`, 40).toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
        if (!cleanId || seenSkinIds.has(cleanId)) return;
        seenSkinIds.add(cleanId);
        const name = sanitizePlainText(s.name || `Skin ${idx + 1}`, 48) || `Skin ${idx + 1}`;
        const relAt = Number(s.releasedAt) || now;
        skins.push({
            id: cleanId,
            name,
            icon: sanitizePlainText(s.icon || '🎭', 12) || '🎭',
            badge: sanitizePlainText(s.badge || '', 24),
            accentColor: normalizeHexColor(s.accentColor, '#f5c542'),
            priceGold: Math.floor(clampNumber(s.priceGold, 0, TOTAL_UNIVERSE_GOLD, 0)),
            requiredRank: String(s.requiredRank || '').trim().toUpperCase().replace(/[^A-Z0-9+_-]/g, '').slice(0, 12),
            description: sanitizePlainText(s.description || '', 180),
            buffs: normalizeSkinBuffs(s.buffs),
            status: s.status === 'draft' ? 'draft' : (s.status === 'disabled' ? 'disabled' : 'active'),
            releasedAt: relAt,
            witaReleasedAt: sanitizePlainText(s.witaReleasedAt || formatWitaTimestamp(relAt), 40)
        });
    });

    const presetKey = THEME_PRESETS_MAP[String(th.presetId || '')] ? String(th.presetId) : 'custom';
    const rawFont = String(th.fontFamily || def.theme.fontFamily).trim();

    return {
        toggles: {
            name: tg.name === true,
            age: tg.age === true,
            title: tg.title === true,
            avatar: tg.avatar !== false,
            job: tg.job === true
        },
        costs: {
            name: Math.floor(clampNumber(cs.name, 0, TOTAL_UNIVERSE_GOLD, 0)),
            age: Math.floor(clampNumber(cs.age, 0, TOTAL_UNIVERSE_GOLD, 0)),
            title: Math.floor(clampNumber(cs.title, 0, TOTAL_UNIVERSE_GOLD, 0)),
            avatar: Math.floor(clampNumber(cs.avatar, 0, TOTAL_UNIVERSE_GOLD, 0)),
            job: Math.floor(clampNumber(cs.job, 0, TOTAL_UNIVERSE_GOLD, 0))
        },
        skins,
        theme: {
            presetId: presetKey,
            bgMain: normalizeHexColor(th.bgMain, def.theme.bgMain),
            cardBg: normalizeHexColor(th.cardBg, def.theme.cardBg),
            accent: normalizeHexColor(th.accent, def.theme.accent),
            accent2: normalizeHexColor(th.accent2, def.theme.accent2),
            textMain: normalizeHexColor(th.textMain, def.theme.textMain),
            glowColor: normalizeHexColor(th.glowColor, def.theme.glowColor),
            borderRadiusPx: Math.round(clampNumber(th.borderRadiusPx, 0, 28, def.theme.borderRadiusPx)),
            glowIntensityPct: Math.round(clampNumber(th.glowIntensityPct, 0, 200, def.theme.glowIntensityPct)),
            fontFamily: ALLOWED_THEME_FONTS.has(rawFont) ? rawFont : def.theme.fontFamily,
            headerTitle: sanitizePlainText(th.headerTitle || def.theme.headerTitle, 42) || def.theme.headerTitle,
            headerSubtitle: sanitizePlainText(th.headerSubtitle || def.theme.headerSubtitle, 80) || def.theme.headerSubtitle
        },
        updatedAt: Number(src.updatedAt) || now
    };
}

function normalizeCustomJobs(rawJobs) {
    if (!Array.isArray(rawJobs)) return [];
    const seen = new Set();
    const out = [];
    rawJobs.slice(0, 40).forEach((j, idx) => {
        if (!j || typeof j !== 'object') return;
        const name = sanitizePlainText(j.name || j.id || `Job_${idx + 1}`, 32);
        if (!name || EXCLUSIVE_WORLD_JOBS.some((ex) => ex.toLowerCase() === name.toLowerCase())) return;
        const id = sanitizePlainText(j.id || name.toUpperCase().replace(/[^A-Z0-9_-]/g, '_'), 40);
        if (!id || seen.has(name.toLowerCase())) return;
        seen.add(name.toLowerCase());
        const bSrc = (j.base && typeof j.base === 'object') ? j.base : {};
        const gSrc = (j.growth && typeof j.growth === 'object') ? j.growth : {};
        const base = {};
        const growth = {};
        STAT_CARDS_KEYS.forEach((k) => {
            base[k] = Math.round(clampNumber(bSrc[k], 1, 50, 5));
            growth[k] = Math.round(clampNumber(gSrc[k], 0, 20, 2) * 10) / 10;
        });
        out.push({
            id,
            name,
            icon: sanitizePlainText(j.icon || '⚔️', 10) || '⚔️',
            role: sanitizePlainText(j.role || 'Petualang Kustom', 64) || 'Petualang Kustom',
            desc: sanitizePlainText(j.desc || '', 160),
            base,
            growth,
            buffs: normalizeSkinBuffs(j.buffs),
            status: j.status === 'draft' ? 'draft' : (j.status === 'disabled' ? 'disabled' : 'active')
        });
    });
    return out;
}

function normalizeCustomTitles(rawTitles) {
    if (!Array.isArray(rawTitles)) return [];
    const seen = new Set();
    const out = [];
    rawTitles.slice(0, 40).forEach((t, idx) => {
        if (!t || typeof t !== 'object') return;
        const id = sanitizePlainText(t.id || `TTL_${idx + 1}`, 40).toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
        const name = sanitizePlainText(t.name || `Gelar ${idx + 1}`, 48);
        if (!id || !name || seen.has(id)) return;
        seen.add(id);
        const sSrc = (t.stats && typeof t.stats === 'object') ? t.stats : {};
        const stats = {};
        STAT_CARDS_KEYS.forEach((k) => {
            stats[k] = Math.round(clampNumber(sSrc[k], -50, 200, 0));
        });
        out.push({
            id,
            name,
            desc: sanitizePlainText(t.desc || '', 160),
            stats,
            buffs: normalizeSkinBuffs(t.buffs),
            status: t.status === 'draft' ? 'draft' : (t.status === 'disabled' ? 'disabled' : 'active')
        });
    });
    return out;
}

function normalizeWorldBuffs(rawBuffs) {
    if (!Array.isArray(rawBuffs)) return [];
    const seen = new Set();
    const out = [];
    rawBuffs.slice(0, 80).forEach((b, idx) => {
        if (!b || typeof b !== 'object') return;
        const id = sanitizePlainText(b.id || `WBUFF_${idx + 1}`, 40).toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
        const name = sanitizePlainText(b.name || b.title || `Buff Dunia ${idx + 1}`, 48);
        if (!id || !name || seen.has(id)) return;
        seen.add(id);
        const bf = normalizeSkinBuffs(b.buffs || b);
        const dropMultBonus = Math.round(clampNumber((b.buffs && b.buffs.dropMultBonus !== undefined) ? b.buffs.dropMultBonus : b.dropMultBonus, -50, 200, 0) * 10) / 10;
        out.push({
            id,
            name,
            icon: sanitizePlainText(b.icon || '⚡', 10) || '⚡',
            desc: sanitizePlainText(b.desc || '', 180),
            buffs: { ...bf, dropMultBonus },
            active: b.active !== false,
            status: b.status === 'draft' ? 'draft' : (b.status === 'disabled' ? 'disabled' : 'active')
        });
    });
    return out;
}

function normalizeSeasonResetConfig(raw, now = Date.now()) {
    const sr = (raw && typeof raw === 'object') ? raw : {};
    const legacyDrop = Math.round(clampNumber(sr.statDropPct, 0, 95, 40));
    const rawMap = (sr.statDropPctMap && typeof sr.statDropPctMap === 'object') ? sr.statDropPctMap : {};
    const statDropPctMap = {};
    STAT_CARDS_KEYS.forEach((k) => {
        statDropPctMap[k] = Math.round(clampNumber(rawMap[k] !== undefined ? rawMap[k] : legacyDrop, 0, 95, legacyDrop));
    });
    const avgStatDrop = Math.round(STAT_CARDS_KEYS.reduce((s, k) => s + statDropPctMap[k], 0) / STAT_CARDS_KEYS.length);
    const starsMode = ['zero', 'keep', 'pct'].includes(sr.starsMode) ? sr.starsMode : 'zero';
    const levelMode = ['full_lv1', 'gradual', 'keep'].includes(sr.levelMode)
        ? sr.levelMode
        : (sr.statResetMode === 'full_lv1' ? 'full_lv1' : 'gradual');
    const expMode = ['zero', 'keep', 'pct'].includes(sr.expMode) ? sr.expMode : 'zero';
    const executedEpochs = Array.isArray(sr.executedEpochs)
        ? Array.from(new Set(sr.executedEpochs.map((n) => Math.max(1, parseInt(n, 10) || 0)).filter((n) => n > 0))).slice(-100)
        : [];
    return {
        rankEnabled: sr.rankEnabled !== false,
        rankDropSteps: Math.round(clampNumber(sr.rankDropSteps, 0, 10, sr.rankResetMode === 'hard' ? 10 : 1)),
        minRankFloor: String(sr.minRankFloor || 'F').trim().toUpperCase().replace(/[^A-Z0-9+_-]/g, '').slice(0, 12) || 'F',
        rankResetMode: sr.rankResetMode === 'hard' ? 'hard' : 'soft',
        starsEnabled: sr.starsEnabled !== false,
        starsMode,
        starsDropPct: Math.round(clampNumber(sr.starsDropPct, 0, 100, starsMode === 'zero' ? 100 : 50)),
        levelEnabled: sr.levelEnabled !== false,
        levelMode,
        levelDropPct: Math.round(clampNumber(sr.levelDropPct !== undefined ? sr.levelDropPct : legacyDrop, 0, 95, legacyDrop)),
        expEnabled: sr.expEnabled !== false,
        expMode,
        expDropPct: Math.round(clampNumber(sr.expDropPct, 0, 100, expMode === 'zero' ? 100 : 50)),
        titleJobEnabled: sr.titleJobEnabled === true,
        resetTitle: sr.resetTitle === true,
        resetCustomTitles: sr.resetCustomTitles === true,
        resetNonExclusiveJob: sr.resetNonExclusiveJob === true,
        hpMpEnabled: sr.hpMpEnabled === true,
        maxHpNerfPct: Math.round(clampNumber(sr.maxHpNerfPct, 0, 80, 0)),
        maxMpNerfPct: Math.round(clampNumber(sr.maxMpNerfPct, 0, 80, 0)),
        statsEnabled: sr.statsEnabled !== false,
        statResetMode: levelMode === 'full_lv1' ? 'full_lv1' : (sr.statResetMode === 'keep' ? 'keep' : 'gradual'),
        statDropPct: avgStatDrop,
        statDropPctMap,
        goldTaxEnabled: sr.goldTaxEnabled === true,
        goldTaxPct: Math.round(clampNumber(sr.goldTaxPct, 0, 90, 0)),
        executedEpochs,
        lastResetAt: Number(sr.lastResetAt) || 0,
        lastNote: sanitizePlainText(sr.lastNote || 'Awal Season 1', 160) || 'Awal Season 1'
    };
}

function computeNormalizedTierResetCode(tiers, curCode, cfg) {
    const activeTiers = (Array.isArray(tiers) ? tiers : []).filter((t) => t && t.status !== 'disabled');
    if (!activeTiers.length) return 'F';
    const curIdx = activeTiers.findIndex((t) => t.code === String(curCode || '').toUpperCase());
    const idx = curIdx >= 0 ? curIdx : 0;
    const floorIdxRaw = activeTiers.findIndex((t) => t.code === String((cfg && cfg.minRankFloor) || '').toUpperCase());
    const floorIdx = floorIdxRaw >= 0 ? floorIdxRaw : 0;
    if (!cfg || cfg.rankEnabled === false) return activeTiers[idx].code;
    if (cfg.rankResetMode === 'hard' && (cfg.rankDropSteps || 0) >= 10) {
        return activeTiers[floorIdx].code;
    }
    const steps = Math.max(0, parseInt(cfg.rankDropSteps, 10) || 0);
    if (steps === 0 && activeTiers[idx].seasonResetTo) {
        const mappedIdx = activeTiers.findIndex((t) => t.code === activeTiers[idx].seasonResetTo);
        if (mappedIdx >= 0) return activeTiers[Math.max(floorIdx, mappedIdx)].code;
    }
    const targetIdx = Math.max(floorIdx, idx - steps);
    return (activeTiers[targetIdx] || activeTiers[floorIdx] || activeTiers[0]).code;
}

function normalizeEcosystemDoc(raw, now = Date.now()) {
    const def = getDefaultEcosystem(now);
    const src = (raw && typeof raw === 'object') ? raw : {};
    const rankTiers = normalizeRankTiers(src.rankConfig && src.rankConfig.tiers);
    const sa = (src.shopAppearance && typeof src.shopAppearance === 'object') ? src.shopAppearance : {};
    const ta = (src.towerAppearance && typeof src.towerAppearance === 'object') ? src.towerAppearance : {};
    const sr = (src.seasonResetConfig && typeof src.seasonResetConfig === 'object') ? src.seasonResetConfig : {};
    const wr = (src.worldRates && typeof src.worldRates === 'object') ? src.worldRates : {};
    const rawFloors = (src.tower && Array.isArray(src.tower.floors)) ? src.tower.floors : [];
    const rawQuestions = (src.quiz && Array.isArray(src.quiz.questions)) ? src.quiz.questions : def.quiz.questions;

    const floors = rawFloors
        .filter((f) => f && typeof f === 'object')
        .map((f) => ({
            floor: Math.max(1, Math.min(200, parseInt(f.floor, 10) || 1)),
            requiredRank: String(f.requiredRank || '').trim().toUpperCase().slice(0, 12),
            monsterName: String(f.monsterName || '').trim().slice(0, 48),
            monsterIcon: String(f.monsterIcon || '👾').trim().slice(0, 12) || '👾',
            element: String(f.element || '').trim().slice(0, 24),
            monsterLevel: Math.max(0, Math.min(999, parseInt(f.monsterLevel, 10) || 0)),
            hp: Math.max(0, parseInt(f.hp, 10) || 0),
            atk: Math.max(0, parseInt(f.atk, 10) || 0),
            def: Math.max(0, parseInt(f.def, 10) || 0),
            hpMult: Math.max(0.1, Math.min(50, Number(f.hpMult) || 1)),
            atkMult: Math.max(0.1, Math.min(50, Number(f.atkMult) || 1)),
            defMult: Math.max(0.1, Math.min(50, Number(f.defMult) || 1)),
            expReward: Math.max(0, parseInt(f.expReward, 10) || 0),
            goldReward: Math.max(0, parseInt(f.goldReward, 10) || 0),
            desc: String(f.desc || '').trim().slice(0, 200),
            isBoss: Boolean(f.isBoss),
            status: f.status === 'draft' ? 'draft' : (f.status === 'disabled' ? 'disabled' : 'active')
        }))
        .sort((a, b) => a.floor - b.floor);

    const questions = rawQuestions
        .filter((q) => q && typeof q === 'object' && String(q.question || '').trim())
        .map((q, idx) => {
            const opts = Array.isArray(q.options) ? q.options.slice(0, 4).map((o) => String(o || '').trim().slice(0, 120)) : [];
            while (opts.length < 4) opts.push('-');
            return {
                id: String(q.id || `QZ_${idx + 1}`).trim().slice(0, 40),
                quizLevel: Math.max(1, parseInt(q.quizLevel, 10) || (idx + 1)),
                requiredRank: String(q.requiredRank || 'F').trim().toUpperCase().slice(0, 12) || 'F',
                question: String(q.question || '').trim().slice(0, 320),
                options: opts,
                correctIndex: Math.max(0, Math.min(3, parseInt(q.correctIndex, 10) || 0)),
                goldReward: Math.max(0, parseInt(q.goldReward, 10) || 0),
                status: q.status === 'draft' ? 'draft' : (q.status === 'disabled' ? 'disabled' : 'active')
            };
        })
        .sort((a, b) => a.quizLevel - b.quizLevel);

    const events = Array.isArray(src.events)
        ? src.events.filter((e) => e && typeof e === 'object').map((e, i) => ({
            id: String(e.id || `EV_${i + 1}`).trim().slice(0, 48),
            title: String(e.title || 'Event Server').trim().slice(0, 80),
            desc: String(e.desc || '').trim().slice(0, 400),
            expMult: Math.max(1, Math.min(20, Number(e.expMult) || 1)),
            goldMult: Math.max(1, Math.min(20, Number(e.goldMult) || 1)),
            shopDiscountPct: Math.max(0, Math.min(90, Number(e.shopDiscountPct) || 0)),
            active: e.active !== false,
            status: e.status === 'draft' ? 'draft' : 'active',
            startAt: Number(e.startAt) || 0,
            endAt: Number(e.endAt) || 0
        }))
        : [];

    const allowedTags = new Set(['fitur', 'balance', 'perbaikan', 'event', 'sistem']);
    const updateLogs = Array.isArray(src.updateLogs) && src.updateLogs.length > 0
        ? src.updateLogs.slice(0, 25).map((u, idx) => {
            const rawTag = String((u && u.tag) || 'fitur').trim().toLowerCase();
            return {
                id: sanitizePlainText((u && u.id) || `LOG_${idx + 1}`, 40),
                version: sanitizePlainText((u && u.version) || src.gameVersion || 'v15.0.0', 24),
                tag: allowedTags.has(rawTag) ? rawTag : 'fitur',
                date: sanitizePlainText((u && u.date) || getWitaDateStr(now), 24) || getWitaDateStr(now),
                title: sanitizePlainText((u && u.title) || 'Pembaruan Sistem', 90) || 'Pembaruan Sistem',
                items: Array.isArray(u && u.items)
                    ? u.items.slice(0, 20).map((s) => sanitizePlainText(s, 220)).filter(Boolean)
                    : [],
                updatedAt: Number(u && u.updatedAt) || now
            };
        })
        : def.updateLogs;

    const liveMessages = Array.isArray(src.liveMessages)
        ? src.liveMessages.slice(0, LIVE_MESSAGES_MAX).filter((m) => m && typeof m === 'object').map((m, i) => {
            const createdAt = Number(m.createdAt) || now;
            const expiresAt = Number(m.expiresAt) || 0;
            const isExpired = expiresAt > 0 && now >= expiresAt;
            const rw = (m.reward && typeof m.reward === 'object') ? m.reward : {};
            const goldAmount = Math.floor(clampNumber(rw.goldAmount, 0, 1000000, 0));
            const maxClaims = Math.floor(clampNumber(rw.maxClaims, 1, 5000, 100));
            const claimed = Array.isArray(rw.claimedAccountIds)
                ? Array.from(new Set(rw.claimedAccountIds.map((x) => normalizeAccountId(x)).filter(isValidAccountId))).slice(0, maxClaims)
                : [];
            return {
                id: sanitizePlainText(m.id || `MSG_${i + 1}`, 48) || `MSG_${i + 1}`,
                title: sanitizePlainText(m.title || 'Pesan Server ALTA', 80) || 'Pesan Server ALTA',
                message: sanitizePlainText(m.message || '', 600),
                level: ['info', 'buff', 'event', 'warning'].includes(m.level) ? m.level : 'info',
                accentColor: normalizeHexColor(m.accentColor, '#22d3ee'),
                active: isExpired ? false : (m.active !== false),
                status: m.status === 'draft' ? 'draft' : 'active',
                createdAt,
                updatedAt: Number(m.updatedAt) || createdAt,
                expiresAt,
                witaCreatedAt: sanitizePlainText(m.witaCreatedAt || formatWitaTimestamp(createdAt), 40),
                witaExpiresAt: expiresAt > 0 ? formatWitaTimestamp(expiresAt) : '',
                modifiers: normalizeLiveModifiers(m.modifiers),
                reward: {
                    enabled: Boolean(rw.enabled && goldAmount > 0),
                    sourcePool: rw.sourcePool === 'adminVaultGold' ? 'adminVaultGold' : 'towerPoolGold',
                    goldAmount,
                    maxClaims,
                    claimedAccountIds: claimed
                },
                rewardText: sanitizePlainText(m.rewardText || '', 120)
            };
        }).sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))
        : [];

    const liveBalanceFeed = Array.isArray(src.liveBalanceFeed)
        ? src.liveBalanceFeed
            .filter((f) => f && typeof f === 'object' && Number(f.expiresAt) > now)
            .map((f, idx) => {
                const createdAt = Number(f.createdAt) || now;
                const expiresAt = Number(f.expiresAt) || (createdAt + LIVE_BALANCE_FEED_TTL_MS);
                const trend = f.trend === 'NERF' ? 'NERF' : 'BUFF';
                const badge = trend === 'NERF' ? '(NERFF↓)' : '(BUFF↑)';
                const changes = Array.isArray(f.changes)
                    ? f.changes.slice(0, 8).map((c) => ({
                        field: sanitizePlainText(c && c.field, 32),
                        label: sanitizePlainText(c && c.label, 48),
                        oldVal: Number(c && c.oldVal) || 0,
                        newVal: Number(c && c.newVal) || 0,
                        delta: Number(c && c.delta) || 0,
                        trend: (c && c.trend === 'NERF') ? 'NERF' : 'BUFF',
                        badge: (c && c.trend === 'NERF') ? '(NERFF↓)' : '(BUFF↑)'
                    }))
                    : [];
                return {
                    id: sanitizePlainText(f.id || `BAL_${idx + 1}`, 48),
                    createdAt,
                    expiresAt,
                    witaTime: sanitizePlainText(f.witaTime || formatWitaTimestamp(createdAt), 40),
                    category: sanitizePlainText(f.category || 'ITEM', 24).toUpperCase(),
                    targetId: sanitizePlainText(f.targetId || '', 64),
                    targetName: sanitizePlainText(f.targetName || f.targetId || 'Item', 64),
                    trend,
                    badge,
                    summary: sanitizePlainText(f.summary || '', 240),
                    changes,
                    source: sanitizePlainText(f.source || 'admin', 32)
                };
            })
            .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0))
            .slice(0, LIVE_BALANCE_FEED_MAX)
        : [];

    const auditLogs = Array.isArray(src.auditLogs)
        ? src.auditLogs.slice(0, ECOSYSTEM_AUDIT_LOGS_MAX).filter((a) => a && typeof a === 'object').map((a) => ({
            id: sanitizePlainText(a.id || makeMsgId('AUD'), 48),
            at: Number(a.at) || now,
            witaTime: sanitizePlainText(a.witaTime || formatWitaTimestamp(a.at || now), 40),
            action: sanitizePlainText(a.action || 'UPDATE', 40),
            actor: sanitizePlainText(a.actor || 'Admin', 40),
            summary: sanitizePlainText(a.summary || '', 200),
            snapshotAvailable: Boolean(a.snapshotAvailable)
        }))
        : [];

    return {
        gameVersion: sanitizePlainText(src.gameVersion || def.gameVersion, 24) || def.gameVersion,
        updateLogs,
        season: Math.max(1, parseInt(src.season, 10) || 1),
        seasonName: sanitizePlainText(src.seasonName || `Season ${Math.max(1, parseInt(src.season, 10) || 1)}`, 64),
        seasonEpoch: Math.max(1, parseInt(src.seasonEpoch, 10) || 1),
        quizEpoch: Math.max(1, parseInt(src.quizEpoch, 10) || 1),
        seasonResetConfig: normalizeSeasonResetConfig(sr, now),
        gameCustomization: normalizeGameCustomization(src.gameCustomization, now),
        rankConfig: { tiers: rankTiers },
        events,
        liveMessages,
        liveBalanceFeed,
        auditLogs,
        shopAppearance: {
            title: sanitizePlainText(sa.title || def.shopAppearance.title, 64) || def.shopAppearance.title,
            subtitle: sanitizePlainText(sa.subtitle || def.shopAppearance.subtitle, 100),
            promoBanner: sanitizePlainText(sa.promoBanner || '', 160),
            accentTheme: ['cyan', 'amber', 'emerald', 'crimson', 'violet'].includes(sa.accentTheme) ? sa.accentTheme : 'cyan',
            layout: sa.layout === 'wide' ? 'wide' : '2-col',
            isOpen: sa.isOpen !== false
        },
        towerAppearance: {
            title: sanitizePlainText(ta.title || def.towerAppearance.title, 64) || def.towerAppearance.title,
            subtitle: sanitizePlainText(ta.subtitle || def.towerAppearance.subtitle, 100),
            loreBanner: sanitizePlainText(ta.loreBanner || '', 160),
            accentTheme: ['cyan', 'amber', 'emerald', 'crimson', 'violet'].includes(ta.accentTheme) ? ta.accentTheme : 'cyan',
            cardStyle: ['tactical', 'compact', 'mythic'].includes(ta.cardStyle) ? ta.cardStyle : 'tactical',
            isOpen: ta.isOpen !== false
        },
        tower: { floors },
        quiz: { questions },
        itemsOverride: (src.itemsOverride && typeof src.itemsOverride === 'object' && !Array.isArray(src.itemsOverride)) ? src.itemsOverride : {},
        buffs: normalizeWorldBuffs(src.buffs),
        jobs: normalizeCustomJobs(src.jobs),
        titles: normalizeCustomTitles(src.titles),
        worldRates: {
            expMult: Math.round(clampNumber(wr.expMult, 0.1, 5, 1) * 100) / 100,
            goldMult: Math.round(clampNumber(wr.goldMult, 0.1, 5, 1) * 100) / 100,
            dropMult: Math.round(clampNumber(wr.dropMult, 0.1, 5, 1) * 100) / 100
        },
        integrityHash: String(src.integrityHash || ''),
        integrityDiff: Array.isArray(src.integrityDiff) ? src.integrityDiff.slice(0, 40) : [],
        integrityDiag: (src.integrityDiag && typeof src.integrityDiag === 'object') ? src.integrityDiag : null,
        lastKnownGood: (src.lastKnownGood && typeof src.lastKnownGood === 'object') ? src.lastKnownGood : null,
        updatedAt: Number(src.updatedAt) || now
    };
}

function validateEcosystemInvariants(eco) {
    const errors = [];
    const tiers = eco && eco.rankConfig && Array.isArray(eco.rankConfig.tiers) ? eco.rankConfig.tiers : [];
    if (tiers.length === 0) errors.push('Daftar Rank tidak boleh kosong.');
    const codes = new Set();
    tiers.forEach((t) => {
        if (!t.code) errors.push('Terdapat tier Rank tanpa kode.');
        if (codes.has(t.code)) errors.push(`Kode Rank duplikat: ${t.code}`);
        codes.add(t.code);
    });
    tiers.forEach((t) => {
        if (t.seasonResetTo && !codes.has(t.seasonResetTo)) {
            errors.push(`seasonResetTo pada Rank ${t.code} merujuk ke kode tidak dikenal: ${t.seasonResetTo}`);
        }
    });
    const floors = eco && eco.tower && Array.isArray(eco.tower.floors) ? eco.tower.floors : [];
    const seenFloors = new Set();
    floors.forEach((f) => {
        if (seenFloors.has(f.floor)) errors.push(`Lantai Menara duplikat: ${f.floor}`);
        seenFloors.add(f.floor);
        if (f.requiredRank && !codes.has(f.requiredRank)) {
            errors.push(`Lantai ${f.floor} merujuk requiredRank tidak dikenal: ${f.requiredRank}`);
        }
    });
    const questions = eco && eco.quiz && Array.isArray(eco.quiz.questions) ? eco.quiz.questions : [];
    const seenLevels = new Set();
    questions.forEach((q) => {
        if (!q.question) errors.push(`Soal Kuis Lv.${q.quizLevel} kosong.`);
        if (q.requiredRank && !codes.has(q.requiredRank)) {
            errors.push(`Soal Kuis Lv.${q.quizLevel} merujuk requiredRank tidak dikenal: ${q.requiredRank}`);
        }
        if (q.status === 'active') {
            if (seenLevels.has(q.quizLevel)) errors.push(`Level Kuis aktif duplikat: Lv.${q.quizLevel}`);
            seenLevels.add(q.quizLevel);
        }
    });
    Object.keys(eco.itemsOverride || {}).forEach((id) => {
        const ov = eco.itemsOverride[id];
        if (ov && ov.requiredRank && !codes.has(String(ov.requiredRank).toUpperCase())) {
            errors.push(`Item ${id} merujuk requiredRank tidak dikenal: ${ov.requiredRank}`);
        }
    });
    const skins = (eco && eco.gameCustomization && Array.isArray(eco.gameCustomization.skins)) ? eco.gameCustomization.skins : [];
    skins.forEach((sk) => {
        if (sk.requiredRank && !codes.has(String(sk.requiredRank).toUpperCase())) {
            errors.push(`Skin ${sk.name} merujuk requiredRank tidak dikenal: ${sk.requiredRank}`);
        }
    });
    const srFloor = eco && eco.seasonResetConfig && eco.seasonResetConfig.minRankFloor;
    if (srFloor && !codes.has(String(srFloor).toUpperCase())) {
        errors.push(`Batas bawah Rank Season (${srFloor}) tidak ditemukan pada daftar Rank.`);
    }
    const jobs = (eco && Array.isArray(eco.jobs)) ? eco.jobs : [];
    jobs.forEach((jb) => {
        if (EXCLUSIVE_WORLD_JOBS.some((ex) => ex.toLowerCase() === String(jb.name || '').toLowerCase())) {
            errors.push(`Job ${jb.name} adalah Job Tunggal Dunia dan tidak dapat ditimpa oleh Job Kustom.`);
        }
    });
    return errors;
}

function canonicalSortValue(value) {
    if (value === null || value === undefined) return value;
    if (Array.isArray(value)) return value.map(canonicalSortValue);
    if (typeof value === 'object') {
        const out = {};
        Object.keys(value).sort().forEach((k) => {
            if (value[k] !== undefined) out[k] = canonicalSortValue(value[k]);
        });
        return out;
    }
    return value;
}

function canonicalStringify(value) {
    return JSON.stringify(canonicalSortValue(value));
}

function cleanEcosystemForHash(eco) {
    const clean = (eco && typeof eco === 'object') ? { ...eco } : {};
    delete clean.lastKnownGood;
    delete clean.integrityHash;
    delete clean.integrityDiff;
    delete clean.integrityDiag;
    delete clean.auditLogs;
    return clean;
}

function computeObjectDiff(prevObj, nextObj, prefix = '', out = [], maxItems = 40) {
    if (out.length >= maxItems) return out;
    if (prevObj === nextObj) return out;
    const prevIsObj = prevObj && typeof prevObj === 'object';
    const nextIsObj = nextObj && typeof nextObj === 'object';
    if (!prevIsObj || !nextIsObj || Array.isArray(prevObj) !== Array.isArray(nextObj)) {
        if (canonicalStringify(prevObj) !== canonicalStringify(nextObj)) {
            out.push({
                path: prefix || '(root)',
                before: String(prevObj === undefined ? '—' : (typeof prevObj === 'object' ? JSON.stringify(prevObj).slice(0, 90) : prevObj)),
                after: String(nextObj === undefined ? '—' : (typeof nextObj === 'object' ? JSON.stringify(nextObj).slice(0, 90) : nextObj))
            });
        }
        return out;
    }
    if (Array.isArray(prevObj) && Array.isArray(nextObj)) {
        if (prevObj.length !== nextObj.length || canonicalStringify(prevObj) !== canonicalStringify(nextObj)) {
            out.push({
                path: prefix || '(array)',
                before: `[len=${prevObj.length}]`,
                after: `[len=${nextObj.length}]`
            });
        }
        return out;
    }
    const keys = Array.from(new Set([...Object.keys(prevObj), ...Object.keys(nextObj)])).sort();
    for (const k of keys) {
        if (k === 'lastKnownGood' || k === 'integrityHash' || k === 'integrityDiff' || k === 'integrityDiag' || k === 'auditLogs') continue;
        const p = prefix ? `${prefix}.${k}` : k;
        computeObjectDiff(prevObj[k], nextObj[k], p, out, maxItems);
        if (out.length >= maxItems) break;
    }
    return out;
}

function filterEcosystemPublicView(eco, now = Date.now()) {
    const clone = JSON.parse(JSON.stringify(eco));
    delete clone.lastKnownGood;
    delete clone.auditLogs;
    delete clone.integrityDiff;
    delete clone.integrityDiag;
    clone.rankConfig.tiers = (clone.rankConfig.tiers || []).filter((t) => t.status === 'active');
    clone.events = (clone.events || []).filter((e) => e.status !== 'draft');
    clone.liveMessages = (clone.liveMessages || []).filter((m) => m && m.status !== 'draft' && (!m.expiresAt || Number(m.expiresAt) > now));
    clone.liveBalanceFeed = (clone.liveBalanceFeed || []).filter((f) => f && Number(f.expiresAt) > now).slice(0, LIVE_BALANCE_FEED_MAX);
    clone.tower.floors = (clone.tower.floors || []).filter((f) => f.status === 'active');
    clone.quiz.questions = (clone.quiz.questions || []).filter((q) => q.status === 'active');
    clone.buffs = (clone.buffs || []).filter((b) => b && b.status === 'active' && b.active !== false);
    clone.jobs = (clone.jobs || []).filter((j) => j && j.status === 'active');
    clone.titles = (clone.titles || []).filter((t) => t && t.status === 'active');
    if (clone.gameCustomization && Array.isArray(clone.gameCustomization.skins)) {
        clone.gameCustomization.skins = clone.gameCustomization.skins.filter((s) => s && s.status === 'active');
    }
    const cleanOverrides = {};
    Object.keys(clone.itemsOverride || {}).forEach((k) => {
        const ov = clone.itemsOverride[k];
        if (ov && ov.status !== 'draft') cleanOverrides[k] = ov;
    });
    clone.itemsOverride = cleanOverrides;
    return clone;
}

async function computeEcosystemHash(eco) {
    return sha256Hex(canonicalStringify(cleanEcosystemForHash(eco)));
}

async function purgeEcosystemEdgeCache() {
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    if (!cache) return false;
    await cache.delete(new Request(ECOSYSTEM_CACHE_URL, { method: 'GET' })).catch(() => false);
    return true;
}

async function loadNormalizedEcosystem(ctx = null) {
    const now = Date.now();
    let raw = await edgeGetJson(ECOSYSTEM_KEY).catch(() => null);
    if (!raw || typeof raw !== 'object') {
        const ghRoot = await fetchGitHubOriginJson('ecosystem.json').catch(() => null);
        const ghData = (!ghRoot || typeof ghRoot !== 'object')
            ? await fetchGitHubOriginJson('data/alta-ecosystem.json').catch(() => null)
            : null;
        const gh = (ghRoot && typeof ghRoot === 'object') ? ghRoot : ghData;
        if (gh && typeof gh === 'object') {
            raw = gh;
            await edgePutJson(ECOSYSTEM_KEY, gh, { expirationTtl: 86400 }, ctx).catch(() => {});
        }
    }
    const normalized = normalizeEcosystemDoc(raw, now);
    const computedHash = await computeEcosystemHash(normalized);
    const recordedHash = String((raw && raw.integrityHash) || normalized.integrityHash || '').trim();
    const rawHash = (raw && typeof raw === 'object') ? await computeEcosystemHash(raw) : '';
    const matchesNormalized = Boolean(recordedHash && safeTimingEqualHex(recordedHash, computedHash));
    const matchesRaw = Boolean(recordedHash && rawHash && safeTimingEqualHex(recordedHash, rawHash));
    if (recordedHash && !matchesNormalized && !matchesRaw) {
        const diffFields = (normalized.lastKnownGood && typeof normalized.lastKnownGood === 'object')
            ? computeObjectDiff(cleanEcosystemForHash(normalized.lastKnownGood), cleanEcosystemForHash(normalized), '', [], 40)
            : [{ path: 'integrityHash', before: recordedHash.slice(0, 16) + '…', after: computedHash.slice(0, 16) + '…' }];
        normalized.integrityDiff = diffFields;
        normalized.integrityDiag = {
            status: 'MISMATCH_OBSERVED',
            autoRollbackPrevented: true,
            recordedHash,
            computedHash,
            detectedAt: now,
            witaTime: formatWitaTimestamp(now),
            diffCount: diffFields.length,
            changedFields: diffFields
        };
    } else {
        normalized.integrityHash = computedHash;
        normalized.integrityDiag = {
            status: 'OK',
            autoRollbackPrevented: false,
            recordedHash: recordedHash || computedHash,
            computedHash,
            detectedAt: now,
            witaTime: formatWitaTimestamp(now),
            diffCount: 0,
            changedFields: []
        };
    }
    return normalized;
}

/* ==========================================================================
   CLOSED VAULT STATE (`economy:gold_vault` — 0 KV, INTERNAL ACCOUNTING + DOUBLE-ENTRY)
   ========================================================================== */
function buildDefaultVault(now = Date.now()) {
    return {
        totalUniverseGold: TOTAL_UNIVERSE_GOLD,
        adminVaultGold: TOTAL_UNIVERSE_GOLD,
        towerPoolGold: 0,
        quizPoolGold: 0,
        destroyedGold: 0,
        unreconciledArchiveGold: 0,
        totalPvpEscrowGold: 0,
        shopStock: {},
        logs: [],
        mutationLogs: [],
        recentTxIds: [],
        reconciledAt: now,
        lastDelta: 0,
        vaultSigV18: '',
        updatedAt: now
    };
}

async function loadNormalizedVault(ctx = null, now = Date.now()) {
    let raw = await edgeGetJson(VAULT_KEY).catch(() => null);
    if (!raw || typeof raw !== 'object') {
        const ghRoot = await fetchGitHubOriginJson('economy_ledger.json').catch(() => null);
        const ghData = (!ghRoot || typeof ghRoot !== 'object')
            ? await fetchGitHubOriginJson('data/alta-vault.json').catch(() => null)
            : null;
        const gh = (ghRoot && typeof ghRoot === 'object') ? ghRoot : ghData;
        if (gh && typeof gh === 'object') {
            raw = gh;
            await edgePutJson(VAULT_KEY, gh, { expirationTtl: 86400 }, ctx).catch(() => {});
        }
    }
    return normalizeVaultDoc(raw, now);
}

function normalizeVaultDoc(raw, now = Date.now()) {
    const def = buildDefaultVault(now);
    const src = (raw && typeof raw === 'object') ? raw : {};
    const stock = {};
    if (src.shopStock && typeof src.shopStock === 'object' && !Array.isArray(src.shopStock)) {
        Object.keys(src.shopStock).forEach((k) => {
            const cleanId = String(k || '').trim().slice(0, 80);
            if (!cleanId) return;
            const qty = Math.max(0, Math.floor(Number(src.shopStock[k]) || 0));
            stock[cleanId] = qty;
        });
    }
    const adminVaultGold = Math.max(0, Math.min(TOTAL_UNIVERSE_GOLD, Math.floor(
        src.adminVaultGold !== undefined ? Number(src.adminVaultGold) : def.adminVaultGold
    ) || 0));
    const towerPoolGold = Math.max(0, Math.min(TOTAL_UNIVERSE_GOLD, Math.floor(
        src.towerPoolGold !== undefined ? Number(src.towerPoolGold) : def.towerPoolGold
    ) || 0));
    const quizPoolGold = Math.max(0, Math.min(TOTAL_UNIVERSE_GOLD, Math.floor(
        src.quizPoolGold !== undefined ? Number(src.quizPoolGold) : 0
    ) || 0));
    const destroyedGold = Math.max(0, Math.min(TOTAL_UNIVERSE_GOLD, Math.floor(Number(src.destroyedGold) || 0)));
    const unreconciledArchiveGold = Math.max(0, Math.min(TOTAL_UNIVERSE_GOLD, Math.floor(Number(src.unreconciledArchiveGold) || 0)));
    const totalPvpEscrowGold = Math.max(0, Math.min(TOTAL_UNIVERSE_GOLD, Math.floor(Number(src.totalPvpEscrowGold) || 0)));
    const mutationLogs = Array.isArray(src.mutationLogs)
        ? src.mutationLogs.slice(0, 100).filter((m) => m && typeof m === 'object')
        : [];
    const recentTxIds = Array.isArray(src.recentTxIds)
        ? src.recentTxIds.slice(0, 250).filter((x) => x && typeof x === 'object' && x.txId)
        : [];
    return {
        totalUniverseGold: TOTAL_UNIVERSE_GOLD,
        adminVaultGold,
        towerPoolGold,
        quizPoolGold,
        destroyedGold,
        unreconciledArchiveGold,
        totalPvpEscrowGold,
        shopStock: stock,
        logs: Array.isArray(src.logs) ? src.logs.slice(0, 80) : [],
        mutationLogs,
        recentTxIds,
        reconciledAt: Number(src.reconciledAt) || 0,
        lastDelta: Number(src.lastDelta) || 0,
        vaultSigV18: String(src.vaultSigV18 || ''),
        updatedAt: Number(src.updatedAt) || now
    };
}

function pushVaultLog(vault, entry) {
    if (!Array.isArray(vault.logs)) vault.logs = [];
    const now = Date.now();
    vault.logs.unshift({
        id: makeMsgId('TX'),
        at: now,
        witaTime: formatWitaTimestamp(now),
        ...entry
    });
    vault.logs = vault.logs.slice(0, 80);
}

function extractRequestTxId(request, body = null) {
    const raw = (body && body.txId)
        || (request && request.headers && request.headers.get('X-Alta-Tx-Id'))
        || '';
    return sanitizePlainText(String(raw || ''), 64).replace(/[^A-Za-z0-9_-]/g, '');
}

function findProcessedTxEntry(vault, txId) {
    if (!txId || !vault || !Array.isArray(vault.recentTxIds)) return null;
    return vault.recentTxIds.find((x) => x && x.txId === txId) || null;
}

function recordDoubleEntryMutation(vault, {
    txId = '',
    type = 'MUTATION',
    source = 'system',
    destination = 'system',
    amount = 0,
    actor = 'System',
    accountId = '',
    note = '',
    status = 'OK',
    anomaly = false,
    beforeSum = TOTAL_UNIVERSE_GOLD,
    afterSum = TOTAL_UNIVERSE_GOLD
} = {}, now = Date.now()) {
    if (!Array.isArray(vault.mutationLogs)) vault.mutationLogs = [];
    if (!Array.isArray(vault.recentTxIds)) vault.recentTxIds = [];
    const cleanTxId = sanitizePlainText(txId || makeMsgId('TXID'), 64);
    const cleanAmount = Math.max(0, Math.floor(Number(amount) || 0));
    const entry = {
        id: makeMsgId('MUT'),
        txId: cleanTxId,
        at: now,
        witaTime: formatWitaTimestamp(now),
        type: sanitizePlainText(type, 40).toUpperCase(),
        source: sanitizePlainText(source, 48),
        destination: sanitizePlainText(destination, 48),
        amount: cleanAmount,
        actor: sanitizePlainText(actor, 40) || 'System',
        accountId: accountId ? normalizeAccountId(accountId) : '',
        status: ['OK', 'REJECTED', 'ANOMALY'].includes(status) ? status : 'OK',
        anomaly: Boolean(anomaly),
        beforeSum: Math.floor(Number(beforeSum) || 0),
        afterSum: Math.floor(Number(afterSum) || 0),
        note: sanitizePlainText(note, 220)
    };
    vault.mutationLogs.unshift(entry);
    vault.mutationLogs = vault.mutationLogs.slice(0, 100);
    if (txId && status === 'OK') {
        vault.recentTxIds.unshift({
            txId: cleanTxId,
            type: entry.type,
            amount: cleanAmount,
            at: now,
            summary: entry.note
        });
        vault.recentTxIds = vault.recentTxIds.slice(0, 250);
    }
    pushVaultLog(vault, {
        txId: cleanTxId,
        type: entry.type,
        source: entry.source,
        destination: entry.destination,
        accountId: entry.accountId,
        amount: cleanAmount,
        status: entry.status,
        anomaly: entry.anomaly,
        witaTime: entry.witaTime,
        note: entry.note
    });
    return entry;
}

/* ==========================================================================
   DELETED ACCOUNT TOMBSTONE & PROTECTED ACCOUNTS STORE (0 KV)
   ========================================================================== */
async function loadDeletedAccountsDoc() {
    const raw = await edgeGetJson(DELETED_ACCOUNTS_KEY).catch(() => null);
    const src = (raw && typeof raw === 'object') ? raw : {};
    const accounts = (src.accounts && typeof src.accounts === 'object' && !Array.isArray(src.accounts)) ? src.accounts : {};
    const archives = (src.archives && typeof src.archives === 'object' && !Array.isArray(src.archives)) ? src.archives : {};
    return {
        accounts,
        archives,
        updatedAt: Number(src.updatedAt) || 0
    };
}

async function saveDeletedAccountsDoc(doc, ctx = null) {
    const clean = {
        accounts: (doc && doc.accounts && typeof doc.accounts === 'object') ? doc.accounts : {},
        archives: (doc && doc.archives && typeof doc.archives === 'object') ? doc.archives : {},
        updatedAt: Date.now()
    };
    await edgePutJson(DELETED_ACCOUNTS_KEY, clean, { expirationTtl: 2592000 }, ctx);
    return clean;
}

async function isAccountDeletedTombstone(accountId) {
    const cleanId = normalizeAccountId(accountId);
    if (!isValidAccountId(cleanId)) return null;
    const doc = await loadDeletedAccountsDoc();
    return (doc.accounts && doc.accounts[cleanId]) ? doc.accounts[cleanId] : null;
}

function buildDeletedAccountResponse(accountId, tombstone) {
    return jsonResponse({
        ok: false,
        code: 'ACCOUNT_DELETED',
        deleted: true,
        accountId,
        deletedAt: Number(tombstone && tombstone.deletedAt) || 0,
        witaDeletedAt: String((tombstone && tombstone.witaDeletedAt) || ''),
        reason: String((tombstone && tombstone.reason) || 'Dihapus oleh Admin'),
        error: `Akun ${accountId} telah dihapus permanen oleh Admin (${(tombstone && tombstone.witaDeletedAt) || 'waktu tidak tercatat'}). Silakan buat karakter baru untuk bermain.`
    }, 410);
}

async function loadProtectedAccountsSet() {
    const raw = await edgeGetJson(PROTECTED_ACCOUNTS_KEY).catch(() => null);
    const set = new Set(ADMIN_PROTECTED_IDS);
    if (Array.isArray(raw)) {
        raw.forEach((id) => {
            const c = normalizeAccountId(id);
            if (isValidAccountId(c)) set.add(c);
        });
    } else if (raw && Array.isArray(raw.ids)) {
        raw.ids.forEach((id) => {
            const c = normalizeAccountId(id);
            if (isValidAccountId(c)) set.add(c);
        });
    }
    return set;
}

async function saveProtectedAccountsSet(set, ctx = null) {
    const customIds = Array.from(set).filter((id) => !ADMIN_PROTECTED_IDS.has(id));
    await edgePutJson(PROTECTED_ACCOUNTS_KEY, { ids: customIds, updatedAt: Date.now() }, { expirationTtl: 2592000 }, ctx);
}

async function computeTotalPlayerGold(now = Date.now()) {
    const [playerKeys, deletedDoc, protectedSet] = await Promise.all([
        edgeListKeys('player:'),
        loadDeletedAccountsDoc(),
        loadProtectedAccountsSet()
    ]);
    let totalPlayerGold = 0;
    const players = [];
    const nameCounts = Object.create(null);

    await Promise.all(playerKeys.map(async (k) => {
        const doc = await edgeGetJson(k).catch(() => null);
        if (!doc || typeof doc !== 'object') return;
        const accId = normalizeAccountId(doc.accountId || k.slice('player:'.length));
        if (!isValidAccountId(accId)) return;
        if (deletedDoc.accounts && deletedDoc.accounts[accId]) return;
        const presDoc = await edgeGetJson(`presence:${accId}`).catch(() => null);
        const sd = (doc.saveData && typeof doc.saveData === 'object') ? doc.saveData : {};
        const pl = (sd.player && typeof sd.player === 'object') ? sd.player : {};
        const gold = Math.max(0, Math.floor(Number(doc.gold !== undefined ? doc.gold : pl.gold) || 0));
        totalPlayerGold += gold;
        const pName = String(doc.playerName || pl.name || accId).trim().slice(0, 36) || accId;
        const nameNorm = pName.toLowerCase();
        nameCounts[nameNorm] = (nameCounts[nameNorm] || 0) + 1;

        const rawLastActive = Number(
            doc.lastActiveAt
            || doc.lastLoginAt
            || (presDoc && presDoc.lastSeen)
            || doc.updatedAt
            || sd.savedAt
            || 0
        ) || 0;
        const isOnline = computePresenceOnline(presDoc, now);
        const inactiveDays = rawLastActive > 0 ? Math.max(0, Math.floor((now - rawLastActive) / 86400000)) : null;
        const isProtected = Boolean(doc.isProtected || protectedSet.has(accId) || ADMIN_PROTECTED_IDS.has(accId));
        const isAdmin = Boolean(doc.isAdmin || doc.role === 'admin' || ADMIN_PROTECTED_IDS.has(accId));
        const level = Math.max(1, parseInt(doc.level !== undefined ? doc.level : pl.level, 10) || 1);

        players.push({
            accountId: accId,
            playerName: pName,
            level,
            gold,
            unlockedFloor: Math.max(1, parseInt(doc.unlockedFloor !== undefined ? doc.unlockedFloor : pl.unlockedFloor, 10) || 1),
            job: String(doc.job || pl.job || 'Adventurer').trim().slice(0, 32) || 'Adventurer',
            rankCode: String(doc.rankCode || pl.rankCode || 'F').trim().toUpperCase(),
            rankStars: Math.max(0, parseInt(doc.rankStars !== undefined ? doc.rankStars : pl.rankStars, 10) || 0),
            activeKey: String(doc.activeKey || '').trim().toUpperCase(),
            itemsCount: Array.isArray(pl.items) ? pl.items.length : 0,
            skillsCount: Array.isArray(pl.skills) ? pl.skills.length : 0,
            createdAt: Number(doc.createdAt || sd.createdAt || 0),
            updatedAt: Number(doc.updatedAt || sd.savedAt || 0),
            lastLoginAt: Number(doc.lastLoginAt || rawLastActive) || null,
            lastLoginWita: rawLastActive > 0 ? formatWitaTimestamp(Number(doc.lastLoginAt || rawLastActive)) : 'Belum tercatat',
            lastActiveAt: rawLastActive > 0 ? rawLastActive : null,
            lastActiveWita: rawLastActive > 0 ? formatWitaTimestamp(rawLastActive) : 'Belum tercatat',
            inactiveDays,
            isOnline,
            isProtected,
            isAdmin
        });
    }));

    players.forEach((p) => {
        const nameDup = (nameCounts[String(p.playerName || '').toLowerCase()] || 0) > 1;
        p.isDuplicateName = nameDup;
        p.isLv1OrDuplicate = (p.level <= 1) || nameDup;
    });

    players.sort((a, b) => (b.lastActiveAt || b.updatedAt || 0) - (a.lastActiveAt || a.updatedAt || 0));
    return { totalPlayerGold, players, deletedAccounts: deletedDoc.accounts };
}

async function computeMultiPostEconomyAudit(ctx = null, now = Date.now(), vaultOverride = null) {
    const [vault, playerAudit, giftKeys, inboxKeys, marketKeys, pvpKeys] = await Promise.all([
        vaultOverride ? Promise.resolve(vaultOverride) : loadNormalizedVault(ctx, now),
        computeTotalPlayerGold(now).catch(() => ({ totalPlayerGold: 0, players: [], deletedAccounts: {} })),
        edgeListKeys('gift:').catch(() => []),
        edgeListKeys('inbox:').catch(() => []),
        edgeListKeys('market:').catch(() => []),
        edgeListKeys('pvp:').catch(() => [])
    ]);

    let pendingClaimGold = 0;
    let pendingGiftCount = 0;
    await Promise.all([
        ...giftKeys.map(async (k) => {
            const g = await edgeGetJson(k).catch(() => null);
            if (!g || typeof g !== 'object') return;
            if (g.claimed === true || g.status === 'claimed') return;
            const targetId = String(g.targetId || (k.split(':')[1] || '')).toUpperCase();
            if (targetId === 'ALL' && g.deductedFromVault !== true) return;
            const gold = Math.max(0, Math.floor(Number(g.gold) || 0));
            if (gold > 0) {
                pendingClaimGold += gold;
                pendingGiftCount++;
            }
        }),
        ...inboxKeys.map(async (k) => {
            const m = await edgeGetJson(k).catch(() => null);
            if (!m || typeof m !== 'object') return;
            if (m.claimed === true || m.status === 'claimed') return;
            const gold = Math.max(0, Math.floor(Number(m.gold || m.rewardGold) || 0));
            if (gold > 0) {
                pendingClaimGold += gold;
                pendingGiftCount++;
            }
        })
    ]);

    let escrowGold = Math.max(0, Math.floor(Number(vault.totalPvpEscrowGold) || 0));
    let escrowCount = 0;
    await Promise.all([
        ...marketKeys.map(async (k) => {
            const m = await edgeGetJson(k).catch(() => null);
            if (!m || typeof m !== 'object') return;
            if (m.status === 'cancelled' || m.status === 'completed') return;
            const g = Math.max(0, Math.floor(Number(m.escrowGold || m.lockedGold) || 0));
            if (g > 0) {
                escrowGold += g;
                escrowCount++;
            }
        }),
        ...pvpKeys.map(async (k) => {
            const p = await edgeGetJson(k).catch(() => null);
            if (!p || typeof p !== 'object') return;
            if (p.status === 'settled' || p.status === 'cancelled') return;
            const g = Math.max(0, Math.floor(Number(p.escrowGold || p.betGold) || 0));
            if (g > 0) {
                escrowGold += g;
                escrowCount++;
            }
        })
    ]);

    const adminVaultGold = Math.max(0, Math.floor(Number(vault.adminVaultGold) || 0));
    const towerPoolGold = Math.max(0, Math.floor(Number(vault.towerPoolGold) || 0));
    const quizPoolGold = Math.max(0, Math.floor(Number(vault.quizPoolGold) || 0));
    const totalPlayerGold = Math.max(0, Math.floor(Number(playerAudit.totalPlayerGold) || 0));
    const destroyedGold = Math.max(0, Math.floor(Number(vault.destroyedGold) || 0));
    const unreconciledArchiveGold = Math.max(0, Math.floor(Number(vault.unreconciledArchiveGold) || 0));

    const accountedSum = adminVaultGold + towerPoolGold + quizPoolGold + totalPlayerGold + destroyedGold + pendingClaimGold + escrowGold + unreconciledArchiveGold;
    const drift = accountedSum - TOTAL_UNIVERSE_GOLD;
    const universeDelta = TOTAL_UNIVERSE_GOLD - accountedSum;
    const isBalanced = drift === 0;

    return {
        totalUniverseGold: TOTAL_UNIVERSE_GOLD,
        accountedSum,
        drift,
        universeDelta,
        isBalanced,
        statusLabel: isBalanced ? 'SEIMBANG' : 'SELISIH',
        posts: {
            adminVaultGold,
            towerPoolGold,
            quizPoolGold,
            towerAndQuizPoolGold: towerPoolGold + quizPoolGold,
            totalPlayerGold,
            destroyedGold,
            pendingClaimGold,
            escrowGold,
            unreconciledArchiveGold
        },
        counts: {
            activePlayers: playerAudit.players.length,
            pendingGifts: pendingGiftCount,
            escrowItems: escrowCount,
            deletedAccounts: Object.keys(playerAudit.deletedAccounts || {}).length
        },
        players: playerAudit.players,
        vault,
        witaNow: formatWitaTimestamp(now),
        serverTime: now
    };
}

function analyzeEconomyDriftForensics(audit, eco, bugs = []) {
    const p = (audit && audit.posts) ? audit.posts : {};
    const vault = (audit && audit.vault) ? audit.vault : {};
    const drift = Number(audit && audit.drift) || 0;
    const mutLogs = Array.isArray(vault.mutationLogs) ? vault.mutationLogs : [];
    const legacyLogs = Array.isArray(vault.logs) ? vault.logs : [];
    const anomalyMutations = mutLogs.filter((m) => m && (m.anomaly || m.status === 'ANOMALY' || m.status === 'REJECTED'));
    const claimAndRewardLogs = legacyLogs.filter((l) => l && /^(REWARD_|LIVE_MESSAGE_CLAIM|ADMIN_GIFT_GOLD|SKIN_CUSTOMIZE|CHAR_CUSTOMIZE|SEASON_TAX_VAULT|RECONCILE_VAULT)/.test(String(l.type || '')));

    const suspects = [];
    if (drift !== 0) {
        suspects.push({
            code: 'DESYNC_REWARD_OR_THROTTLED_SYNC',
            severity: 'tinggi',
            title: 'Reward Menara/Kuis/Pesan Live terpotong di Server sebelum Save Player tersinkron penuh',
            detail: `Endpoint /economy/reward & /live-message/claim memotong Kas Menara/Brankas seketika, sedangkan sync /set player:<id> memakai throttle 4 jam dan TTL edge cache 24 jam. Jika pemain menerima hadiah ${Math.abs(drift).toLocaleString('id-ID')} Gold lalu offline/TTL cache habis sebelum sync, saldo tersimpan di localStorage pemain tetapi belum terakumulasi di computeTotalPlayerGold().`
        });
        suspects.push({
            code: 'UNTRACKED_POS_LEGACY_FORMULA',
            severity: 'sedang',
            title: 'Rumus Audit Lama (v15.1.9) Mengabaikan Pos Terpisah (Quiz/Pending Gift/Escrow/Musnah)',
            detail: `Rumus lama hanya menjumlahkan adminVaultGold + towerPoolGold + totalPlayerGold (contoh snapshot Season 1 Epoch 2: 890.089 + 9.098.700 + 10.245 + 0 = 9.999.034 vs 10.000.000 → selisih -966 Gold). Saat ini: Brankas=${Number(p.adminVaultGold || 0).toLocaleString('id-ID')}, Menara=${Number(p.towerPoolGold || 0).toLocaleString('id-ID')}, Kuis=${Number(p.quizPoolGold || 0).toLocaleString('id-ID')}, Player=${Number(p.totalPlayerGold || 0).toLocaleString('id-ID')}, PendingClaim=${Number(p.pendingClaimGold || 0).toLocaleString('id-ID')}, Escrow=${Number(p.escrowGold || 0).toLocaleString('id-ID')}, Musnah=${Number(p.destroyedGold || 0).toLocaleString('id-ID')}.`
        });
        if (anomalyMutations.length > 0) {
            suspects.push({
                code: 'ANOMALY_MUTATION_DETECTED',
                severity: 'tinggi',
                title: `Terdeteksi ${anomalyMutations.length} Catatan Mutasi Anomali / Gagal`,
                detail: anomalyMutations.slice(0, 3).map((m) => `[${m.witaTime}] ${m.type}: ${m.note}`).join(' | ')
            });
        }
        suspects.push({
            code: 'LEGACY_SINGLE_ENTRY_NO_TXID',
            severity: 'info',
            title: 'Mutasi Historis Pra-Double-Entry (Tanpa Idempotency txId)',
            detail: `Tercatat ${claimAndRewardLogs.length} mutasi legacy & ${mutLogs.length} mutasi double-entry. Pembulatan pajak/hadiah atau race-condition sebelum Engine Double-Entry v16 dapat menyisakan delta kecil seperti ${drift >= 0 ? '+' : ''}${drift} Gold.`
        });
    }

    return {
        readOnly: true,
        autoCorrectionDisabled: true,
        drift,
        absDrift: Math.abs(drift),
        statusLabel: drift === 0 ? 'SEIMBANG' : 'SELISIH',
        season: (eco && eco.season) || 1,
        seasonEpoch: (eco && eco.seasonEpoch) || 1,
        gameVersion: (eco && eco.gameVersion) || 'v15.1.9',
        accountedSum: Number(audit && audit.accountedSum) || 0,
        totalUniverseGold: TOTAL_UNIVERSE_GOLD,
        anomalyCount: anomalyMutations.length,
        recentRelatedMutCount: claimAndRewardLogs.length,
        suspects,
        recommendation: drift === 0
            ? 'Kas semesta seimbang 10.000.000 Gold. Tombol rekonsiliasi terkunci aman.'
            : `Ditemukan selisih ${drift >= 0 ? '+' : ''}${drift.toLocaleString('id-ID')} Gold. Jangan suntik manual otomatis; verifikasi laporan Bug/Sync pemain atau gunakan modal "Rekonsiliasi Selisih Kas" untuk mencatat selisih secara resmi ke Blockchain v16.`
    };
}

/* ==========================================================================
   GOOGLE DRIVE & GITHUB HYBRID CATALOG HELPERS (0 KV)
   ========================================================================== */
async function getCatalogDrivePointerCached(request, ctx, bypassCache = false) {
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

    let doc = await edgeGetJson(CATALOG_DRIVE_CONFIG_KEY).catch(() => null);
    if (!doc || !doc.driveFileId) {
        const ptrGh = await fetchGitHubOriginJson('data/alta-pointers.json').catch(() => null);
        if (ptrGh && ptrGh.drive && isValidDriveFileId(String(ptrGh.drive.catalogFileId || ''))) {
            doc = {
                driveFileId: String(ptrGh.drive.catalogFileId).trim(),
                catalogVersion: Number(ptrGh.version) || Number(ptrGh.updatedAt) || 1,
                updatedAt: Number(ptrGh.updatedAt) || Date.now(),
                fileName: String(ptrGh.drive.catalogFileName || 'ALTA_MASTER_CATALOG.json')
            };
        }
    }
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

async function handleGetDriveCatalog(request, ctx) {
    const reqUrl = new URL(request.url);
    const forceRefresh = reqUrl.searchParams.get('refresh') === '1';
    const ptr = await getCatalogDrivePointerCached(request, ctx, forceRefresh);

    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    const cacheReq = new Request(`${reqUrl.origin}/api/catalog`, { method: 'GET' });
    if (cache && !forceRefresh) {
        const cachedResp = await cache.match(cacheReq).catch(() => null);
        if (cachedResp) {
            const cachedVer = Number(cachedResp.headers.get('X-Alta-Catalog-Version') || 0);
            if (!ptr || !ptr.catalogVersion || cachedVer === ptr.catalogVersion) {
                const headers = new Headers(cachedResp.headers);
                Object.entries(CACHEABLE_CATALOG_HEADERS).forEach(([k, v]) => headers.set(k, v));
                headers.set('Content-Type', 'application/json; charset=utf-8');
                headers.set('X-Alta-Cache', 'HIT');
                if (ptr && ptr.catalogVersion) headers.set('X-Alta-Catalog-Version', String(ptr.catalogVersion));
                return new Response(cachedResp.body, { status: cachedResp.status, headers });
            }
        }
    }

    let rawCatalog = null;
    let source = 'edge-store';
    const edgeCatalog = await edgeGetJson('config:master_catalog').catch(() => null);
    if (edgeCatalog && typeof edgeCatalog === 'object' && Array.isArray(edgeCatalog.items)) {
        rawCatalog = edgeCatalog;
    }
    if ((!rawCatalog || forceRefresh) && ptr && isValidDriveFileId(ptr.driveFileId)) {
        try {
            rawCatalog = await fetchCatalogJsonFromDrive(ptr.driveFileId);
            source = 'google-drive-edge';
        } catch (_) {}
    }
    if (!rawCatalog) {
        const ghCat = await fetchGitHubOriginJson('catalog.json').catch(() => null);
        if (ghCat && typeof ghCat === 'object' && Array.isArray(ghCat.items)) {
            rawCatalog = ghCat;
            source = 'github-origin';
        }
    }
    if (!rawCatalog) {
        rawCatalog = { format: 'ALTA_MASTER_CATALOG_V1', antiRespawnAll: false, items: [], limitedShop: [] };
        source = 'empty-default';
    }

    const effectiveVer = Number(ptr && ptr.catalogVersion) || Number(rawCatalog.catalogVersion) || Number(rawCatalog.version) || Date.now();
    const payload = {
        ok: true,
        configured: true,
        source,
        driveFileId: (ptr && ptr.driveFileId) || '',
        catalogVersion: effectiveVer,
        antiRespawnAll: Boolean(rawCatalog.antiRespawnAll),
        updatedAt: Number(rawCatalog.updatedAt) || Number(ptr && ptr.updatedAt) || effectiveVer,
        items: Array.isArray(rawCatalog.items) ? rawCatalog.items : [],
        limitedShop: Array.isArray(rawCatalog.limitedShop) ? rawCatalog.limitedShop : []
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

async function touchPresencePiggyback(meta, now, ctx = null) {
    if (!meta || typeof meta !== 'object') return false;
    const accountId = normalizeAccountId(meta.accountId);
    if (!isValidAccountId(accountId)) return false;
    const hasFullMeta = Boolean(meta.playerName && meta.level !== undefined && meta.job);
    const existing = hasFullMeta ? null : await edgeGetJson(`presence:${accountId}`).catch(() => null);
    const prev = (existing && typeof existing === 'object') ? existing : {};
    const payload = {
        accountId,
        playerName: String(meta.playerName || prev.playerName || 'Petualang').trim().slice(0, 32) || 'Petualang',
        level: Math.max(1, Math.min(999, parseInt(meta.level !== undefined ? meta.level : prev.level, 10) || 1)),
        job: String(meta.job || prev.job || 'Adventurer').trim().slice(0, 32) || 'Adventurer',
        unlockedFloor: Math.max(1, Math.min(999, parseInt(meta.unlockedFloor !== undefined ? meta.unlockedFloor : prev.unlockedFloor, 10) || 1)),
        rankCode: String(meta.rankCode || prev.rankCode || 'F').trim().toUpperCase().slice(0, 12),
        rankStars: Math.max(0, parseInt(meta.rankStars !== undefined ? meta.rankStars : prev.rankStars, 10) || 0),
        inRoom: meta.inRoom !== undefined ? Boolean(meta.inRoom) : Boolean(prev.inRoom),
        roomId: meta.roomId !== undefined ? String(meta.roomId || '').trim().slice(0, 24) : String(prev.roomId || ''),
        online: true,
        lastSeen: now
    };
    await edgePutJson(`presence:${accountId}`, payload, { expirationTtl: 86400 }, ctx);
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
                unlockedFloor: val.unlockedFloor || sd.unlockedFloor,
                rankCode: val.rankCode || sd.rankCode || 'F',
                rankStars: val.rankStars !== undefined ? val.rankStars : (sd.rankStars || 0)
            };
        }
    }
    if (key.startsWith('friends:')) {
        const acc = normalizeAccountId(key.slice('friends:'.length));
        if (isValidAccountId(acc)) return { accountId: acc };
    }
    return null;
}

async function handleBatchPresenceRead(request, ctx, rawIdsInput) {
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
        const pres = await edgeGetJson(`presence:${id}`).catch(() => null);
        let pDoc = null;
        if (!pres || typeof pres !== 'object' || !pres.playerName) {
            pDoc = await edgeGetJson(`player:${id}`).catch(() => null);
        }
        const sd = (pDoc && pDoc.saveData && pDoc.saveData.player) ? pDoc.saveData.player : {};
        const pName = (pres && pres.playerName) || (pDoc && pDoc.playerName) || sd.name || '';
        const pLevel = (pres && pres.level) || (pDoc && pDoc.level) || sd.level || 1;
        const pJob = (pres && pres.job) || (pDoc && pDoc.job) || sd.job || '';
        const pFloor = (pres && pres.unlockedFloor) || (pDoc && pDoc.unlockedFloor) || sd.unlockedFloor || 1;
        const pRank = (pres && pres.rankCode) || (pDoc && pDoc.rankCode) || sd.rankCode || 'F';
        const pStars = (pres && pres.rankStars !== undefined) ? pres.rankStars : ((pDoc && pDoc.rankStars !== undefined) ? pDoc.rankStars : (sd.rankStars || 0));
        if (pres && typeof pres === 'object') {
            presence[id] = {
                ...pres,
                accountId: id,
                playerName: pName || id,
                level: Math.max(1, parseInt(pLevel, 10) || 1),
                job: pJob || 'Adventurer',
                unlockedFloor: Math.max(1, parseInt(pFloor, 10) || 1),
                rankCode: String(pRank || 'F').toUpperCase(),
                rankStars: Math.max(0, parseInt(pStars, 10) || 0),
                isOnlineNow: computePresenceOnline(pres, now)
            };
        } else if (pDoc && typeof pDoc === 'object') {
            presence[id] = {
                accountId: id,
                playerName: pName || id,
                level: Math.max(1, parseInt(pLevel, 10) || 1),
                job: pJob || 'Adventurer',
                unlockedFloor: Math.max(1, parseInt(pFloor, 10) || 1),
                rankCode: String(pRank || 'F').toUpperCase(),
                rankStars: Math.max(0, parseInt(pStars, 10) || 0),
                inRoom: false,
                roomId: '',
                online: false,
                isOnlineNow: false,
                lastSeen: Number(pDoc.updatedAt) || 0
            };
        }
    }));

    const onlineCount = await getOnlinePlayerCount(now);
    const responseBody = JSON.stringify({
        ok: true,
        presence,
        onlineCount,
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
        if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(putPromise);
        else await putPromise;
    }
    return resp;
}

export default {
    async fetch(request, env, ctx) {
        const resp = await handleWorkerRequest(request, env, ctx);
        return applyDynamicCors(request, resp);
    }
};

async function handleWorkerRequest(request, env, ctx) {
        if (request.method === 'OPTIONS') {
            return new Response(null, { status: 204, headers: buildCorsHeadersForRequest(request) });
        }

        const url = new URL(request.url);
        const path = url.pathname.replace(/\/+$/, '') || '/';

        if (request.method === 'HEAD') {
            return new Response(null, {
                status: 200,
                headers: buildCorsHeadersForRequest(request)
            });
        }

        if (requestHasPotentialAdminSession(request)) {
            const preAuth = await validateMasterSessionToken(request, env, Date.now()).catch(() => ({ valid: false }));
            if (preAuth && preAuth.valid) VERIFIED_ADMIN_REQUESTS.add(request);
        }

        if (path === '/status' || path === '/') {
            const now = Date.now();
            const [ptr, onlineCount, eco, vault, masterSec, chain] = await Promise.all([
                getCatalogDrivePointerCached(request, ctx).catch(() => null),
                getOnlinePlayerCount(now),
                loadNormalizedEcosystem(ctx).catch(() => normalizeEcosystemDoc(null, now)),
                loadNormalizedVault(ctx, now).catch(() => buildDefaultVault(now)),
                edgeGetJson(MASTER_SECURITY_KEY).catch(() => null),
                loadChainDoc(env).catch(() => null)
            ]);
            const catVer = ptr ? (Number(ptr.catalogVersion) || 0) : 0;
            return jsonResponse({
                ok: true,
                service: 'alta-hybrid-backend',
                online: true,
                kvOps: 0,
                architecture: 'HYBRID_ZERO_KV',
                onlineCount,
                catalogVersion: catVer,
                gameVersion: eco.gameVersion,
                season: eco.season,
                seasonEpoch: eco.seasonEpoch,
                quizEpoch: eco.quizEpoch,
                vaultSummary: {
                    adminVaultGold: vault.adminVaultGold,
                    towerPoolGold: vault.towerPoolGold
                },
                chainHead: chain ? { headIndex: chain.headIndex, headHash: chain.headHash, version: chain.version } : null,
                masterKeyConfigured: Boolean(masterSec && masterSec.hash),
                timestamp: now
            }, 200, catVer ? { 'X-Alta-Catalog-Version': String(catVer) } : null);
        }

        if (path === '/online-count' && request.method === 'GET') {
            const now = Date.now();
            const onlineCount = await getOnlinePlayerCount(now);
            return jsonResponse({
                ok: true,
                onlineCount,
                windowMs: ONLINE_COUNTER_WINDOW_MS,
                serverTime: now
            }, 200);
        }

        try {
            if (path === '/api/pointers' && request.method === 'GET') {
                const [edgePtr, ghPtr] = await Promise.all([
                    edgeGetJson(POINTERS_KEY).catch(() => null),
                    fetchGitHubOriginJson('data/alta-pointers.json').catch(() => null)
                ]);
                return jsonResponse({
                    ok: true,
                    kvOps: 0,
                    pointers: edgePtr || ghPtr || {},
                    serverTime: Date.now()
                }, 200);
            }

            if ((path === '/api/chain/status' || path === '/api/chain/ledger') && request.method === 'GET') {
                const now = Date.now();
                const wantFull = url.searchParams.get('full') === '1';
                if (wantFull) {
                    const mVal = await validateMasterSessionToken(request, env, now);
                    if (!checkAdminAuthIfConfigured(request, env, 'security:chain') && !mVal.valid) {
                        return jsonResponse({ ok: false, error: 'Unauthorized: buka Kunci Master / Admin terlebih dahulu untuk akses ledger lengkap.' }, 401);
                    }
                }
                const chain = await loadChainDoc(env);
                const publicLedger = buildPublicChainLedgerView(chain);
                return jsonResponse({
                    ok: true,
                    kvOps: 0,
                    zeroLeakPublic: true,
                    format: publicLedger.format,
                    version: publicLedger.version,
                    algorithm: publicLedger.algorithm,
                    headIndex: publicLedger.headIndex,
                    headHash: publicLedger.headHash,
                    stateRoot: publicLedger.stateRoot,
                    updatedAt: publicLedger.updatedAt,
                    updatedWita: publicLedger.updatedWita,
                    updatedAtWita: publicLedger.updatedAtWita,
                    blocks: publicLedger.blocks,
                    ledger: publicLedger
                }, 200);
            }

            if (path === '/api/chain/verify' && (request.method === 'GET' || request.method === 'POST')) {
                const chain = await loadChainDoc(env);
                const blocks = Array.isArray(chain.blocks) ? chain.blocks : [];
                let valid = blocks.length > 0;
                const brokenAt = [];
                for (let i = 1; i < blocks.length; i++) {
                    if (String(blocks[i].prevHash || '') !== String(blocks[i - 1].hash || '')) {
                        valid = false;
                        brokenAt.push(blocks[i].index);
                    }
                }
                return jsonResponse({
                    ok: true,
                    kvOps: 0,
                    valid,
                    intact: valid,
                    blockCount: blocks.length,
                    totalBlocks: blocks.length,
                    brokenAt,
                    brokenIndex: brokenAt.length ? brokenAt[0] : null,
                    headIndex: chain.headIndex,
                    headHash: chain.headHash,
                    updatedAtWita: chain.updatedAtWita || chain.updatedWita
                }, 200);
            }

            if ((path === '/api/chain/append' || path === '/api/chain/seal') && request.method === 'POST') {
                const now = Date.now();
                const mVal = await validateMasterSessionToken(request, env, now);
                if (!checkAdminAuthIfConfigured(request, env, 'security:chain') && !mVal.valid) {
                    return jsonResponse({ ok: false, error: 'Unauthorized Blok Chain seal/append. Gunakan sesi 12 jam Admin atau token otorisasi.' }, 401);
                }
                const body = await request.json().catch(() => ({}));
                const actionName = (body && (body.action || body.actionType)) || 'ADMIN_ACTION';
                const detailsObj = (body && (body.secretPayload || body.details)) || { note: (body && body.summaryPublic) || 'commit', ts: now };
                const summaryText = (body && body.summaryPublic) || (detailsObj && detailsObj.note) || `Segel Blok Chain v16 (${sanitizePlainText(actionName, 36)})`;
                const { chain, block } = await appendChainBlock(env, {
                    action: actionName,
                    actionType: actionName,
                    actor: mVal.valid ? 'MasterAdmin' : 'Admin',
                    summaryPublic: summaryText,
                    secretPayload: detailsObj,
                    stateRootSource: (body && body.stateRootSource) || detailsObj || { ts: now }
                }, ctx);
                const publicLedger = buildPublicChainLedgerView(chain);
                const publicBlock = publicLedger.blocks[publicLedger.blocks.length - 1] || block;
                return jsonResponse({
                    ok: true,
                    kvOps: 0,
                    block: publicBlock,
                    chain: publicLedger,
                    ledger: publicLedger,
                    serverTime: now
                }, 200);
            }

            if (path === '/api/chain/decrypt' && request.method === 'POST') {
                const now = Date.now();
                const mVal = await validateMasterSessionToken(request, env, now);
                if (!checkAdminAuthIfConfigured(request, env, 'security:chain') && !mVal.valid) {
                    return jsonResponse({ ok: false, error: 'Dekripsi Blok Chain v16 memerlukan otorisasi Admin / Kunci Master.' }, 401);
                }
                const body = await request.json().catch(() => ({}));
                const chain = await loadChainDoc(env);
                const parsedIdx = Number(body && body.index);
                const targetIdx = (body && body.index !== undefined && body.index !== null && Number.isInteger(parsedIdx))
                    ? parsedIdx
                    : chain.headIndex;
                const block = (chain.blocks || []).find((b) => Number(b.index) === targetIdx) || (chain.blocks || []).slice(-1)[0];
                if (!block) return jsonResponse({ ok: false, error: 'Blok tidak ditemukan.' }, 404);
                const isGenesisNoCipher = (!block.encryptedEnvelope || !block.encryptedEnvelope.iv || !block.encryptedEnvelope.ct)
                    && (block.index === 0 || String(block.action || '').startsWith('GENESIS'));
                if (isGenesisNoCipher) {
                    const genesisPayload = {
                        genesis: true,
                        index: block.index,
                        action: block.action,
                        wita: block.wita,
                        summaryPublic: block.summaryPublic || 'Genesis Blok Chain v16'
                    };
                    return jsonResponse({
                        ok: true,
                        index: block.index,
                        hash: block.hash,
                        hmacValid: true,
                        payload: genesisPayload,
                        decrypted: genesisPayload,
                        error: ''
                    }, 200);
                }
                const dec = await decryptChainPayload(env, block.encryptedEnvelope);
                return jsonResponse({
                    ok: dec.ok,
                    index: block.index,
                    hash: block.hash,
                    hmacValid: dec.hmacValid !== false,
                    payload: dec.payload || null,
                    decrypted: dec.payload || null,
                    error: dec.error || ''
                }, dec.ok ? 200 : 400);
            }

            if (path === '/api/catalog' && request.method === 'GET') {
                return await handleGetDriveCatalog(request, ctx);
            }

            if (path === '/api/catalog/purge' && request.method === 'POST') {
                if (!checkAdminAuthIfConfigured(request, env, CATALOG_DRIVE_CONFIG_KEY)) {
                    return jsonResponse({ ok: false, error: 'Unauthorized catalog cache purge.' }, 401);
                }
                const body = await request.json().catch(() => ({}));
                if (body && body.catalog && typeof body.catalog === 'object') {
                    await edgePutJson('config:master_catalog', body.catalog, { expirationTtl: 86400 }, ctx);
                }
                await purgeCatalogEdgeCaches(request, body && body.catalogVersion ? String(body.catalogVersion) : '');
                return jsonResponse({ ok: true, purged: true, timestamp: Date.now() }, 200);
            }

            /* ================================================================
               UNIFIED ECOSYSTEM ENDPOINTS (`/api/ecosystem`, Save, Rollback, Season, Quiz Reset)
               ================================================================ */
            if (path === '/api/ecosystem' && request.method === 'GET') {
                const now = Date.now();
                const reqIncludeDrafts = url.searchParams.get('includeDrafts') === '1';
                const forceRefresh = url.searchParams.get('refresh') === '1';
                let allowDrafts = false;
                if (reqIncludeDrafts) {
                    const mVal = await validateMasterSessionToken(request, env, now);
                    const hasAdminBearer = Boolean(env && (env.ADMIN_SECRET || env.ADMIN_TOKEN)) && checkAdminAuthIfConfigured(request, env, ECOSYSTEM_KEY);
                    const openAdmin = !(env && (env.ADMIN_SECRET || env.ADMIN_TOKEN));
                    allowDrafts = Boolean(mVal.valid || hasAdminBearer || openAdmin);
                }

                const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
                const cacheReq = new Request(ECOSYSTEM_CACHE_URL, { method: 'GET' });
                if (cache && !forceRefresh && !allowDrafts) {
                    const cachedResp = await cache.match(cacheReq).catch(() => null);
                    if (cachedResp) {
                        const headers = new Headers(cachedResp.headers);
                        Object.entries(CACHEABLE_ECOSYSTEM_HEADERS).forEach(([k, v]) => headers.set(k, v));
                        headers.set('Content-Type', 'application/json; charset=utf-8');
                        headers.set('X-Alta-Cache', 'HIT');
                        return new Response(cachedResp.body, { status: cachedResp.status, headers });
                    }
                }

                const [eco, vault, onlineCount] = await Promise.all([
                    loadNormalizedEcosystem(ctx),
                    loadNormalizedVault(ctx, now),
                    getOnlinePlayerCount(now)
                ]);
                const viewEco = allowDrafts ? eco : filterEcosystemPublicView(eco, now);
                const respObj = {
                    ok: true,
                    ecosystem: viewEco,
                    shopStock: vault.shopStock,
                    towerPoolGold: vault.towerPoolGold,
                    adminVaultGold: allowDrafts ? vault.adminVaultGold : undefined,
                    onlineCount,
                    includesDrafts: allowDrafts,
                    witaNow: formatWitaTimestamp(now),
                    serverTime: now
                };

                if (allowDrafts) {
                    return jsonResponse(respObj, 200, eco.integrityHash ? { 'X-Alta-Ecosystem-Hash': eco.integrityHash } : null);
                }

                const resp = new Response(JSON.stringify(respObj), {
                    status: 200,
                    headers: {
                        'Content-Type': 'application/json; charset=utf-8',
                        ...CACHEABLE_ECOSYSTEM_HEADERS,
                        'X-Alta-Cache': 'MISS',
                        ...(eco.integrityHash ? { 'X-Alta-Ecosystem-Hash': eco.integrityHash } : {})
                    }
                });
                if (cache) {
                    const putP = cache.put(cacheReq, resp.clone()).catch(() => {});
                    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(putP);
                    else await putP;
                }
                return resp;
            }

            if (path === '/admin/ecosystem/save' && request.method === 'POST') {
                const now = Date.now();
                const mVal = await validateMasterSessionToken(request, env, now);
                if (!checkAdminAuthIfConfigured(request, env, ECOSYSTEM_KEY) && !mVal.valid) {
                    return jsonResponse({ ok: false, error: 'Unauthorized ecosystem write.' }, 401);
                }
                const body = await request.json().catch(() => null);
                const incoming = (body && body.ecosystem && typeof body.ecosystem === 'object') ? body.ecosystem : body;
                if (!incoming || typeof incoming !== 'object') {
                    return jsonResponse({ ok: false, error: 'Payload ecosystem tidak valid.' }, 400);
                }

                const current = await loadNormalizedEcosystem(ctx);
                if (body && body.isBulk) {
                    if (body.confirmedBulk !== true || String(body.confirmPhrase || '').trim().toUpperCase() !== 'KONFIRMASI') {
                        return jsonResponse({ ok: false, error: 'Perubahan massal wajib preview/dry-run dan ketik KONFIRMASI.' }, 400);
                    }
                }

                const nextEco = normalizeEcosystemDoc({
                    ...current,
                    ...incoming,
                    updatedAt: now
                }, now);

                const errors = validateEcosystemInvariants(nextEco);
                if (errors.length > 0) {
                    return jsonResponse({ ok: false, error: errors[0], errors }, 400);
                }

                // Auto-log worldRates & skin buffs diff into 24h liveBalanceFeed
                const wrDiff = computeBalanceDiff({
                    category: 'WORLD_RATE',
                    targetId: 'worldRates',
                    targetName: 'Rate Dunia ALTA',
                    before: current.worldRates,
                    after: nextEco.worldRates
                });
                if (wrDiff.changes.length > 0) {
                    nextEco.liveBalanceFeed.unshift({
                        id: makeMsgId('BAL'),
                        createdAt: now,
                        expiresAt: now + LIVE_BALANCE_FEED_TTL_MS,
                        witaTime: formatWitaTimestamp(now),
                        ...wrDiff,
                        source: 'ecosystem'
                    });
                }
                const prevSkins = (current.gameCustomization && Array.isArray(current.gameCustomization.skins)) ? current.gameCustomization.skins : [];
                const nextSkins = (nextEco.gameCustomization && Array.isArray(nextEco.gameCustomization.skins)) ? nextEco.gameCustomization.skins : [];
                nextSkins.forEach((ns) => {
                    const ps = prevSkins.find((x) => x.id === ns.id);
                    if (!ps) {
                        const modStats = Object.entries(ns.buffs || {})
                            .filter(([, v]) => Number(v) !== 0)
                            .map(([k, v]) => ({ statKey: k, value: Number(v) }));
                        if (modStats.length > 0 && ns.status === 'active') {
                            const sDiff = computeBalanceDiff({
                                category: 'SKIN',
                                targetId: ns.id,
                                targetName: `Skin ${ns.name}`,
                                modifiers: modStats
                            });
                            nextEco.liveBalanceFeed.unshift({
                                id: makeMsgId('BAL'),
                                createdAt: now,
                                expiresAt: now + LIVE_BALANCE_FEED_TTL_MS,
                                witaTime: formatWitaTimestamp(now),
                                ...sDiff,
                                source: 'skin_release'
                            });
                        }
                        return;
                    }
                    const sDiff = computeBalanceDiff({
                        category: 'SKIN',
                        targetId: ns.id,
                        targetName: `Skin ${ns.name}`,
                        before: { stats: ps.buffs || {}, price: ps.priceGold || 0 },
                        after: { stats: ns.buffs || {}, price: ns.priceGold || 0 }
                    });
                    if (sDiff.changes.length > 0) {
                        nextEco.liveBalanceFeed.unshift({
                            id: makeMsgId('BAL'),
                            createdAt: now,
                            expiresAt: now + LIVE_BALANCE_FEED_TTL_MS,
                            witaTime: formatWitaTimestamp(now),
                            ...sDiff,
                            source: 'skin_editor'
                        });
                    }
                });
                const prevBuffs = Array.isArray(current.buffs) ? current.buffs : [];
                const nextBuffs = Array.isArray(nextEco.buffs) ? nextEco.buffs : [];
                nextBuffs.forEach((nb) => {
                    const pb = prevBuffs.find((x) => x.id === nb.id);
                    if (!pb) return;
                    const bDiff = computeBalanceDiff({
                        category: 'BUFF',
                        targetId: nb.id,
                        targetName: nb.name,
                        before: { stats: pb.buffs || {} },
                        after: { stats: nb.buffs || {} }
                    });
                    if (bDiff.changes.length > 0) {
                        nextEco.liveBalanceFeed.unshift({
                            id: makeMsgId('BAL'),
                            createdAt: now,
                            expiresAt: now + LIVE_BALANCE_FEED_TTL_MS,
                            witaTime: formatWitaTimestamp(now),
                            ...bDiff,
                            source: 'world_buff'
                        });
                    }
                });
                nextEco.liveBalanceFeed = nextEco.liveBalanceFeed.slice(0, LIVE_BALANCE_FEED_MAX);

                const snapshotPrev = { ...current };
                delete snapshotPrev.lastKnownGood;
                nextEco.lastKnownGood = snapshotPrev;

                const auditSummary = sanitizePlainText(
                    (body && body.auditNote) || `Simpan ekosistem (${nextEco.gameVersion || 'v15.0.0'})`,
                    200
                );
                nextEco.auditLogs = [{
                    id: makeMsgId('AUD'),
                    at: now,
                    witaTime: formatWitaTimestamp(now),
                    action: (body && body.isBulk) ? 'BULK_ECOSYSTEM_SAVE' : 'ECOSYSTEM_SAVE',
                    actor: mVal.valid ? 'MasterTester' : 'Admin',
                    summary: auditSummary,
                    snapshotAvailable: true
                }].concat(Array.isArray(nextEco.auditLogs) ? nextEco.auditLogs : []).slice(0, ECOSYSTEM_AUDIT_LOGS_MAX);

                nextEco.integrityHash = await computeEcosystemHash(nextEco);

                await edgePutJson(ECOSYSTEM_KEY, nextEco, { expirationTtl: 86400 }, ctx);
                await purgeEcosystemEdgeCache();
                await appendChainBlock(env, {
                    action: (body && body.isBulk) ? 'BULK_ECOSYSTEM_SAVE' : 'ECOSYSTEM_SAVE',
                    actor: mVal.valid ? 'MasterAdmin' : 'Admin',
                    summaryPublic: auditSummary,
                    secretPayload: { gameVersion: nextEco.gameVersion, season: nextEco.season, integrityHash: nextEco.integrityHash },
                    stateRootSource: { ecoHash: nextEco.integrityHash, updatedAt: now }
                }, ctx);
                return jsonResponse({ ok: true, ecosystem: nextEco, serverTime: now }, 200);
            }

            if (path === '/admin/live-message/save' && request.method === 'POST') {
                const now = Date.now();
                const mVal = await validateMasterSessionToken(request, env, now);
                if (!checkAdminAuthIfConfigured(request, env, ECOSYSTEM_KEY) && !mVal.valid) {
                    return jsonResponse({ ok: false, error: 'Unauthorized live-message write.' }, 401);
                }
                const body = await request.json().catch(() => null);
                if (!body || typeof body !== 'object') {
                    return jsonResponse({ ok: false, error: 'Payload live-message tidak valid.' }, 400);
                }
                const action = String(body.action || 'save').toLowerCase();
                const current = await loadNormalizedEcosystem(ctx);
                const list = Array.isArray(current.liveMessages) ? current.liveMessages.slice() : [];
                const feed = Array.isArray(current.liveBalanceFeed) ? current.liveBalanceFeed.slice() : [];

                const snapshotPrev = { ...current };
                delete snapshotPrev.lastKnownGood;
                let nextMessages = list;
                let nextFeed = feed;
                let auditSummary = '';
                let savedMsg = null;

                if (action === 'purge_feed') {
                    nextFeed = [];
                    auditSummary = 'Admin membersihkan daftar Live Balance Feed 24 jam.';
                } else if (action === 'delete') {
                    const msgId = sanitizePlainText(body.id || '', 48);
                    nextMessages = list.filter((m) => m.id !== msgId);
                    auditSummary = `Menghapus Pesan Live Server [${msgId}]`;
                } else if (action === 'toggle') {
                    const msgId = sanitizePlainText(body.id || '', 48);
                    const idx = list.findIndex((m) => m.id === msgId);
                    if (idx < 0) return jsonResponse({ ok: false, error: 'Pesan live tidak ditemukan.' }, 404);
                    const nextActive = typeof body.active === 'boolean' ? body.active : !list[idx].active;
                    list[idx] = { ...list[idx], active: nextActive, updatedAt: now };
                    savedMsg = list[idx];
                    auditSummary = `${nextActive ? 'Mengaktifkan' : 'Mematikan'} Pesan Live "${savedMsg.title}"`;
                } else {
                    const rawMsg = (body.message && typeof body.message === 'object') ? body.message : body;
                    const title = sanitizePlainText(rawMsg.title || '', 80);
                    const textBody = sanitizePlainText(rawMsg.message || '', 600);
                    if (!title || !textBody) {
                        return jsonResponse({ ok: false, error: 'Judul dan isi Pesan Live Server wajib diisi.' }, 400);
                    }
                    const durationHours = Math.floor(clampNumber(rawMsg.durationHours !== undefined ? rawMsg.durationHours : 24, 1, 720, 24));
                    const modifiers = normalizeLiveModifiers(rawMsg.modifiers);
                    const isBulkChange = modifiers.length > 1 || modifiers.some((m) => m.targetType === 'all' || m.targetId === 'ALL');
                    if (isBulkChange && rawMsg.active !== false) {
                        if (body.confirmedBulk !== true || String(body.confirmPhrase || '').trim().toUpperCase() !== 'KONFIRMASI') {
                            return jsonResponse({ ok: false, error: 'Modifier massal/global wajib preview & konfirmasi ketik KONFIRMASI.' }, 400);
                        }
                    }

                    const rw = (rawMsg.reward && typeof rawMsg.reward === 'object') ? rawMsg.reward : {};
                    const rwEnabled = Boolean(rw.enabled && Number(rw.goldAmount) > 0);
                    const sourcePool = rw.sourcePool === 'adminVaultGold' ? 'adminVaultGold' : 'towerPoolGold';
                    const goldAmount = Math.floor(clampNumber(rw.goldAmount, 0, 1000000, 0));
                    const maxClaims = Math.floor(clampNumber(rw.maxClaims, 1, 5000, 100));

                    if (rwEnabled) {
                        const vault = await loadNormalizedVault(ctx, now);
                        const poolBal = sourcePool === 'adminVaultGold' ? vault.adminVaultGold : vault.towerPoolGold;
                        if (poolBal < goldAmount) {
                            return jsonResponse({
                                ok: false,
                                error: `Saldo ${sourcePool === 'adminVaultGold' ? 'Brankas Admin' : 'Kas Menara'} (${poolBal.toLocaleString('id-ID')} Gold) tidak mencukupi untuk hadiah ${goldAmount.toLocaleString('id-ID')} Gold/pemain.`
                            }, 409);
                        }
                    }

                    const rawId = sanitizePlainText(rawMsg.id || '', 48).toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
                    const msgId = rawId || makeMsgId('MSG');
                    const existIdx = list.findIndex((m) => m.id === msgId);
                    const existingClaimed = existIdx >= 0 && list[existIdx].reward && Array.isArray(list[existIdx].reward.claimedAccountIds)
                        ? list[existIdx].reward.claimedAccountIds
                        : [];
                    const expiresAt = rawMsg.expiresAt > now ? Number(rawMsg.expiresAt) : (now + durationHours * 3600000);

                    savedMsg = {
                        id: msgId,
                        title,
                        message: textBody,
                        level: ['info', 'buff', 'event', 'warning'].includes(rawMsg.level) ? rawMsg.level : 'info',
                        accentColor: normalizeHexColor(rawMsg.accentColor, '#22d3ee'),
                        active: rawMsg.active !== false,
                        status: rawMsg.status === 'draft' ? 'draft' : 'active',
                        createdAt: existIdx >= 0 ? list[existIdx].createdAt : now,
                        updatedAt: now,
                        expiresAt,
                        witaCreatedAt: existIdx >= 0 ? list[existIdx].witaCreatedAt : formatWitaTimestamp(now),
                        witaExpiresAt: formatWitaTimestamp(expiresAt),
                        modifiers,
                        reward: {
                            enabled: rwEnabled,
                            sourcePool,
                            goldAmount: rwEnabled ? goldAmount : 0,
                            maxClaims,
                            claimedAccountIds: existingClaimed
                        },
                        rewardText: sanitizePlainText(rawMsg.rewardText || (rwEnabled ? `+${goldAmount.toLocaleString('id-ID')} Gold` : ''), 120)
                    };

                    if (existIdx >= 0) {
                        nextMessages[existIdx] = savedMsg;
                    } else {
                        nextMessages.unshift(savedMsg);
                    }
                    nextMessages = nextMessages.slice(0, LIVE_MESSAGES_MAX);

                    if (savedMsg.active && savedMsg.status === 'active' && modifiers.length > 0) {
                        modifiers.forEach((mod) => {
                            const diff = computeBalanceDiff({
                                category: mod.targetType,
                                targetId: mod.targetId,
                                targetName: `${mod.targetName} (${title})`,
                                modifiers: [mod]
                            });
                            nextFeed.unshift({
                                id: makeMsgId('BAL'),
                                createdAt: now,
                                expiresAt: now + LIVE_BALANCE_FEED_TTL_MS,
                                witaTime: formatWitaTimestamp(now),
                                ...diff,
                                source: 'live_message'
                            });
                        });
                    }
                    auditSummary = `Terbitkan Pesan Live "${title}" (${modifiers.length} modifier, durasi ${durationHours} jam WITA)`;
                }

                const nextEco = normalizeEcosystemDoc({
                    ...current,
                    liveMessages: nextMessages,
                    liveBalanceFeed: nextFeed.slice(0, LIVE_BALANCE_FEED_MAX),
                    lastKnownGood: snapshotPrev,
                    auditLogs: [{
                        id: makeMsgId('AUD'),
                        at: now,
                        witaTime: formatWitaTimestamp(now),
                        action: `LIVE_MSG_${action.toUpperCase()}`,
                        actor: mVal.valid ? 'MasterTester' : 'Admin',
                        summary: auditSummary,
                        snapshotAvailable: true
                    }].concat(Array.isArray(current.auditLogs) ? current.auditLogs : []).slice(0, ECOSYSTEM_AUDIT_LOGS_MAX),
                    updatedAt: now
                }, now);

                nextEco.integrityHash = await computeEcosystemHash(nextEco);
                await edgePutJson(ECOSYSTEM_KEY, nextEco, { expirationTtl: 86400 }, ctx);
                await purgeEcosystemEdgeCache();
                return jsonResponse({ ok: true, savedMessage: savedMsg, ecosystem: nextEco, serverTime: now }, 200);
            }

            if (path === '/admin/balance/record' && request.method === 'POST') {
                const now = Date.now();
                const mVal = await validateMasterSessionToken(request, env, now);
                if (!checkAdminAuthIfConfigured(request, env, ECOSYSTEM_KEY) && !mVal.valid) {
                    return jsonResponse({ ok: false, error: 'Unauthorized balance feed write.' }, 401);
                }
                const body = await request.json().catch(() => null);
                if (!body || typeof body !== 'object') {
                    return jsonResponse({ ok: false, error: 'Payload balance diff tidak valid.' }, 400);
                }
                const diff = computeBalanceDiff({
                    category: body.category || 'ITEM',
                    targetId: body.targetId || '',
                    targetName: body.targetName || body.targetId || 'Item ALTA',
                    before: body.before || null,
                    after: body.after || null,
                    modifiers: Array.isArray(body.modifiers) ? body.modifiers : null
                });
                if (!diff.changes.length) {
                    return jsonResponse({ ok: true, skipped: true, reason: 'Tidak ada perubahan angka balance.', serverTime: now }, 200);
                }

                const current = await loadNormalizedEcosystem(ctx);
                const snapshotPrev = { ...current };
                delete snapshotPrev.lastKnownGood;
                const entry = {
                    id: makeMsgId('BAL'),
                    createdAt: now,
                    expiresAt: now + LIVE_BALANCE_FEED_TTL_MS,
                    witaTime: formatWitaTimestamp(now),
                    ...diff,
                    source: sanitizePlainText(body.source || 'admin_editor', 32)
                };
                const nextEco = normalizeEcosystemDoc({
                    ...current,
                    liveBalanceFeed: [entry].concat(Array.isArray(current.liveBalanceFeed) ? current.liveBalanceFeed : []).slice(0, LIVE_BALANCE_FEED_MAX),
                    lastKnownGood: snapshotPrev,
                    auditLogs: [{
                        id: makeMsgId('AUD'),
                        at: now,
                        witaTime: formatWitaTimestamp(now),
                        action: `BALANCE_${diff.trend}`,
                        actor: mVal.valid ? 'MasterTester' : 'Admin',
                        summary: diff.summary,
                        snapshotAvailable: true
                    }].concat(Array.isArray(current.auditLogs) ? current.auditLogs : []).slice(0, ECOSYSTEM_AUDIT_LOGS_MAX),
                    updatedAt: now
                }, now);
                nextEco.integrityHash = await computeEcosystemHash(nextEco);
                await edgePutJson(ECOSYSTEM_KEY, nextEco, { expirationTtl: 86400 }, ctx);
                await purgeEcosystemEdgeCache();
                return jsonResponse({ ok: true, entry, ecosystem: nextEco, serverTime: now }, 200);
            }

            if (path === '/live-message/claim' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accountId = normalizeAccountId(body && body.accountId);
                const messageId = sanitizePlainText(body && body.messageId, 48);
                if (!isValidAccountId(accountId) || !messageId) {
                    return jsonResponse({ ok: false, error: 'accountId dan messageId wajib valid.' }, 400);
                }
                const tombstone = await isAccountDeletedTombstone(accountId);
                if (tombstone) return buildDeletedAccountResponse(accountId, tombstone);
                const now = Date.now();
                const reqTxId = extractRequestTxId(request, body);
                const [eco, vault] = await Promise.all([
                    loadNormalizedEcosystem(ctx),
                    loadNormalizedVault(ctx, now)
                ]);
                if (reqTxId) {
                    const prevTx = findProcessedTxEntry(vault, reqTxId);
                    if (prevTx) {
                        return jsonResponse({
                            ok: true,
                            idempotentReplay: true,
                            txId: reqTxId,
                            accountId,
                            messageId,
                            awardedGold: prevTx.amount || 0,
                            towerPoolGold: vault.towerPoolGold,
                            ecosystem: filterEcosystemPublicView(eco, now),
                            serverTime: now
                        }, 200);
                    }
                }
                const idx = (eco.liveMessages || []).findIndex((m) => m.id === messageId);
                if (idx < 0) {
                    return jsonResponse({ ok: false, error: 'Pesan / Event live tidak ditemukan.' }, 404);
                }
                const msg = eco.liveMessages[idx];
                if (!msg.active || msg.status !== 'active' || (msg.expiresAt > 0 && now >= msg.expiresAt)) {
                    return jsonResponse({ ok: false, error: 'Pesan / Event ini sudah berakhir atau nonaktif.' }, 410);
                }
                const rw = msg.reward || {};
                if (!rw.enabled || (Number(rw.goldAmount) || 0) <= 0) {
                    return jsonResponse({ ok: false, error: 'Pesan ini tidak memiliki hadiah Gold untuk diklaim.' }, 400);
                }
                const claimed = Array.isArray(rw.claimedAccountIds) ? rw.claimedAccountIds : [];
                if (claimed.includes(accountId)) {
                    return jsonResponse({ ok: false, alreadyClaimed: true, error: 'Kamu sudah mengklaim hadiah Pesan ini.' }, 409);
                }
                if (claimed.length >= (Number(rw.maxClaims) || 100)) {
                    return jsonResponse({ ok: false, error: 'Kuota klaim hadiah Pesan ini sudah habis.' }, 409);
                }

                const poolKey = rw.sourcePool === 'adminVaultGold' ? 'adminVaultGold' : 'towerPoolGold';
                const poolBal = Math.max(0, Number(vault[poolKey]) || 0);
                const goldAmt = Math.floor(Number(rw.goldAmount) || 0);
                if (poolBal < goldAmt) {
                    return jsonResponse({
                        ok: false,
                        poolEmpty: true,
                        error: `Saldo ${poolKey === 'adminVaultGold' ? 'Brankas Admin' : 'Kas Menara'} saat ini tidak mencukupi (${poolBal.toLocaleString('id-ID')} Gold).`
                    }, 409);
                }

                vault[poolKey] = poolBal - goldAmt;
                vault.updatedAt = now;
                vault.vaultSigV18 = await signVaultStateV18(env, vault);
                recordDoubleEntryMutation(vault, {
                    txId: reqTxId || `MSGCLAIM_${messageId}_${accountId}`,
                    type: 'LIVE_MESSAGE_CLAIM',
                    source: poolKey,
                    destination: `player:${accountId}`,
                    amount: goldAmt,
                    actor: accountId,
                    accountId,
                    note: `${accountId} klaim +${goldAmt.toLocaleString('id-ID')} Gold dari Pesan "${msg.title}" (${poolKey === 'adminVaultGold' ? 'Brankas Admin' : 'Kas Menara'})`
                }, now);

                msg.reward.claimedAccountIds = claimed.concat([accountId]);
                eco.liveMessages[idx] = msg;
                eco.updatedAt = now;
                eco.integrityHash = await computeEcosystemHash(eco);

                await Promise.all([
                    edgePutJson(VAULT_KEY, vault, { expirationTtl: 86400 }, ctx),
                    edgePutJson(ECOSYSTEM_KEY, eco, { expirationTtl: 86400 }, ctx),
                    touchOnlineCache(ctx, accountId, now)
                ]);
                await purgeEcosystemEdgeCache();
                return jsonResponse({
                    ok: true,
                    accountId,
                    messageId,
                    awardedGold: goldAmt,
                    sourcePool: poolKey,
                    towerPoolGold: vault.towerPoolGold,
                    ecosystem: filterEcosystemPublicView(eco, now),
                    serverTime: now
                }, 200);
            }

            if (path === '/admin/ecosystem/rollback' && request.method === 'POST') {
                const now = Date.now();
                const mVal = await validateMasterSessionToken(request, env, now);
                if (!checkAdminAuthIfConfigured(request, env, ECOSYSTEM_KEY) && !mVal.valid) {
                    return jsonResponse({ ok: false, error: 'Unauthorized ecosystem rollback.' }, 401);
                }
                const current = await loadNormalizedEcosystem(ctx);
                if (!current.lastKnownGood || typeof current.lastKnownGood !== 'object') {
                    return jsonResponse({ ok: false, error: 'Belum ada snapshot Last-Known-Good untuk di-rollback.' }, 404);
                }
                const restored = normalizeEcosystemDoc({ ...current.lastKnownGood, updatedAt: now }, now);
                restored.integrityHash = await computeEcosystemHash(restored);
                await edgePutJson(ECOSYSTEM_KEY, restored, { expirationTtl: 86400 }, ctx);
                await purgeEcosystemEdgeCache();
                await appendChainBlock(env, {
                    action: 'ECOSYSTEM_ROLLBACK',
                    actor: mVal.valid ? 'MasterAdmin' : 'Admin',
                    summaryPublic: 'Rollback ekosistem ke snapshot Last-Known-Good',
                    secretPayload: { gameVersion: restored.gameVersion, integrityHash: restored.integrityHash }
                }, ctx);
                return jsonResponse({ ok: true, rolledBack: true, ecosystem: restored, serverTime: now }, 200);
            }

            if (path === '/admin/ecosystem/season-preview' && request.method === 'POST') {
                const now = Date.now();
                const mVal = await validateMasterSessionToken(request, env, now);
                if (!checkAdminAuthIfConfigured(request, env, ECOSYSTEM_KEY) && !mVal.valid) {
                    return jsonResponse({ ok: false, error: 'Unauthorized season preview.' }, 401);
                }
                const body = await request.json().catch(() => ({}));
                const [current, playerKeys] = await Promise.all([
                    loadNormalizedEcosystem(ctx),
                    edgeListKeys('player:')
                ]);
                const cfg = normalizeSeasonResetConfig(
                    (body && body.seasonResetConfig && typeof body.seasonResetConfig === 'object')
                        ? body.seasonResetConfig
                        : body,
                    now
                );
                const valErr = validateEcosystemInvariants({ ...current, seasonResetConfig: cfg });
                if (valErr.length > 0) {
                    return jsonResponse({ ok: false, error: valErr[0], errors: valErr }, 400);
                }

                let affectedPlayers = 0;
                let totalPlayerGoldBefore = 0;
                let totalGoldTaxed = 0;
                const samplePlayers = [];

                await Promise.all(playerKeys.map(async (k) => {
                    const doc = await edgeGetJson(k).catch(() => null);
                    if (!doc || typeof doc !== 'object') return;
                    const accId = normalizeAccountId(doc.accountId || k.slice('player:'.length));
                    if (!isValidAccountId(accId)) return;
                    affectedPlayers++;
                    const sd = (doc.saveData && doc.saveData.player) ? doc.saveData.player : {};
                    const gold = Math.max(0, Math.floor(Number(doc.gold !== undefined ? doc.gold : sd.gold) || 0));
                    const tax = (cfg.goldTaxEnabled && cfg.goldTaxPct > 0)
                        ? Math.floor((gold * cfg.goldTaxPct) / 100)
                        : 0;
                    totalPlayerGoldBefore += gold;
                    totalGoldTaxed += tax;
                    if (samplePlayers.length < 8) {
                        const curRank = String(doc.rankCode || sd.rankCode || 'F').trim().toUpperCase();
                        const nextRank = computeNormalizedTierResetCode(current.rankConfig.tiers, curRank, cfg);
                        samplePlayers.push({
                            accountId: accId,
                            playerName: sanitizePlainText(doc.playerName || sd.name || accId, 32),
                            curRank,
                            nextRank,
                            levelBefore: Math.max(1, parseInt(doc.level !== undefined ? doc.level : sd.level, 10) || 1),
                            goldBefore: gold,
                            goldTax: tax
                        });
                    }
                }));

                return jsonResponse({
                    ok: true,
                    currentSeason: current.season,
                    currentEpoch: current.seasonEpoch,
                    nextSeason: current.season + 1,
                    nextEpoch: current.seasonEpoch + 1,
                    affectedPlayers,
                    totalPlayerGoldBefore,
                    totalGoldTaxed,
                    config: cfg,
                    samplePlayers,
                    witaNow: formatWitaTimestamp(now),
                    serverTime: now
                }, 200);
            }

            if (path === '/admin/ecosystem/season-reset' && request.method === 'POST') {
                if (!checkAdminAuthIfConfigured(request, env, ECOSYSTEM_KEY)) {
                    return jsonResponse({ ok: false, error: 'Unauthorized season reset.' }, 401);
                }
                const now = Date.now();
                const body = await request.json().catch(() => ({}));
                if (String(body.confirmPhrase || '').trim().toUpperCase() !== 'KONFIRMASI') {
                    return jsonResponse({
                        ok: false,
                        error: 'Eksekusi Season Baru wajib Pratinjau Dry-Run dan konfirmasi ketik KONFIRMASI.'
                    }, 400);
                }

                const [current, vault, playerKeys] = await Promise.all([
                    loadNormalizedEcosystem(ctx),
                    loadNormalizedVault(ctx, now),
                    edgeListKeys('player:')
                ]);

                const expectedEpoch = parseInt(body.expectedSeasonEpoch, 10) || 0;
                const executedList = (current.seasonResetConfig && Array.isArray(current.seasonResetConfig.executedEpochs))
                    ? current.seasonResetConfig.executedEpochs
                    : [];
                if (expectedEpoch > 0 && expectedEpoch !== current.seasonEpoch) {
                    return jsonResponse({
                        ok: false,
                        duplicateEpoch: true,
                        error: `Epoch Season sudah berubah (diharapkan #${expectedEpoch}, server #${current.seasonEpoch}). Muat ulang sebelum eksekusi.`
                    }, 409);
                }
                if (executedList.includes(current.seasonEpoch)) {
                    return jsonResponse({
                        ok: false,
                        duplicateEpoch: true,
                        error: `Season Epoch #${current.seasonEpoch} sudah dieksekusi sebelumnya (proteksi idempoten).`
                    }, 409);
                }

                const rawCfg = (body.seasonResetConfig && typeof body.seasonResetConfig === 'object')
                    ? body.seasonResetConfig
                    : body;
                const cfg = normalizeSeasonResetConfig({
                    ...rawCfg,
                    executedEpochs: executedList.concat([current.seasonEpoch]),
                    lastResetAt: now
                }, now);

                const valErr = validateEcosystemInvariants({ ...current, seasonResetConfig: cfg });
                if (valErr.length > 0) {
                    return jsonResponse({ ok: false, error: valErr[0], errors: valErr }, 400);
                }

                let affectedPlayers = 0;
                let totalGoldTaxed = 0;
                const playerWrites = [];

                if (cfg.goldTaxEnabled && cfg.goldTaxPct > 0) {
                    await Promise.all(playerKeys.map(async (k) => {
                        const doc = await edgeGetJson(k).catch(() => null);
                        if (!doc || typeof doc !== 'object') return;
                        const accId = normalizeAccountId(doc.accountId || k.slice('player:'.length));
                        if (!isValidAccountId(accId)) return;
                        affectedPlayers++;
                        const sd = (doc.saveData && doc.saveData.player) ? doc.saveData.player : {};
                        const curGold = Math.max(0, Math.floor(Number(doc.gold !== undefined ? doc.gold : sd.gold) || 0));
                        const tax = Math.floor((curGold * cfg.goldTaxPct) / 100);
                        if (tax > 0) {
                            const afterGold = Math.max(0, curGold - tax);
                            totalGoldTaxed += tax;
                            doc.gold = afterGold;
                            doc.updatedAt = now;
                            if (doc.saveData && doc.saveData.player) {
                                doc.saveData.player.gold = afterGold;
                            }
                            playerWrites.push(edgePutJson(k, doc, { expirationTtl: 86400 }, ctx));
                        }
                    }));
                    if (totalGoldTaxed > 0) {
                        vault.adminVaultGold = Math.min(TOTAL_UNIVERSE_GOLD, vault.adminVaultGold + totalGoldTaxed);
                        vault.updatedAt = now;
                        vault.vaultSigV18 = await signVaultStateV18(env, vault);
                        recordDoubleEntryMutation(vault, {
                            txId: `SEASON_TAX_${current.seasonEpoch}`,
                            type: 'SEASON_TAX_VAULT',
                            source: 'players_season_tax',
                            destination: 'adminVaultGold',
                            amount: totalGoldTaxed,
                            actor: 'Admin',
                            note: `Pajak Season ${current.season + 1} (${cfg.goldTaxPct}% dari ${affectedPlayers} akun): +${totalGoldTaxed.toLocaleString('id-ID')} Gold → Brankas Admin`
                        }, now);
                    }
                } else {
                    affectedPlayers = playerKeys.length;
                }

                const snapshotPrev = { ...current };
                delete snapshotPrev.lastKnownGood;

                const nextSeason = current.season + 1;
                const nextSeasonName = sanitizePlainText(
                    body.seasonName || `Season ${nextSeason}: Era Baru Menara`,
                    64
                ) || `Season ${nextSeason}: Era Baru Menara`;
                cfg.lastNote = sanitizePlainText(
                    body.note || `Reset Season ${nextSeason} (${formatWitaTimestamp(now)}) · Pajak ${cfg.goldTaxEnabled ? cfg.goldTaxPct : 0}%`,
                    160
                );

                const nextEco = normalizeEcosystemDoc({
                    ...current,
                    season: nextSeason,
                    seasonName: nextSeasonName,
                    seasonEpoch: current.seasonEpoch + 1,
                    seasonResetConfig: cfg,
                    lastKnownGood: snapshotPrev,
                    auditLogs: [{
                        id: makeMsgId('AUD'),
                        at: now,
                        witaTime: formatWitaTimestamp(now),
                        action: 'SEASON_RESET',
                        actor: 'Admin',
                        summary: `Mulai ${nextSeasonName} (Epoch #${current.seasonEpoch + 1}) · ${affectedPlayers} akun · Pajak +${totalGoldTaxed.toLocaleString('id-ID')} G`,
                        snapshotAvailable: true
                    }].concat(Array.isArray(current.auditLogs) ? current.auditLogs : []).slice(0, ECOSYSTEM_AUDIT_LOGS_MAX),
                    updatedAt: now
                }, now);
                nextEco.integrityHash = await computeEcosystemHash(nextEco);

                const persistTasks = [edgePutJson(ECOSYSTEM_KEY, nextEco, { expirationTtl: 86400 }, ctx), ...playerWrites];
                if (totalGoldTaxed > 0) persistTasks.push(edgePutJson(VAULT_KEY, vault, { expirationTtl: 86400 }, ctx));
                await Promise.all(persistTasks);
                await purgeEcosystemEdgeCache();
                await appendChainBlock(env, {
                    action: 'SEASON_RESET',
                    actor: 'Admin',
                    summaryPublic: `Reset ${nextSeasonName} (Epoch #${nextEco.seasonEpoch})`,
                    secretPayload: { nextSeason, seasonEpoch: nextEco.seasonEpoch, totalGoldTaxed }
                }, ctx);
                return jsonResponse({
                    ok: true,
                    ecosystem: nextEco,
                    vault,
                    affectedPlayers,
                    totalGoldTaxed,
                    witaNow: formatWitaTimestamp(now),
                    serverTime: now
                }, 200);
            }

            if (path === '/player/customize' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accountId = normalizeAccountId(body && body.accountId);
                const playerKey = normalizePlayerKey(body && body.playerKey);
                if (!isValidAccountId(accountId)) {
                    return jsonResponse({ ok: false, error: 'accountId tidak valid.' }, 400);
                }
                const tombstone = await isAccountDeletedTombstone(accountId);
                if (tombstone) return buildDeletedAccountResponse(accountId, tombstone);
                const now = Date.now();
                const reqTxId = extractRequestTxId(request, body);
                const action = String((body && body.action) || 'update_profile').trim().toLowerCase();
                const isSandbox = body && body.sandboxTest === true;
                let sandboxValid = false;
                if (isSandbox) {
                    const mVal = await validateMasterSessionToken(request, env, now);
                    sandboxValid = Boolean(mVal.valid);
                }

                const [eco, vault, playerDoc, pkeyDoc] = await Promise.all([
                    loadNormalizedEcosystem(ctx),
                    loadNormalizedVault(ctx, now),
                    edgeGetJson(`player:${accountId}`).catch(() => null),
                    isValidPlayerKey(playerKey) ? edgeGetJson(`pkey:${playerKey}`).catch(() => null) : Promise.resolve(null)
                ]);
                if (!sandboxValid && reqTxId && findProcessedTxEntry(vault, reqTxId)) {
                    const curPl = (playerDoc && playerDoc.saveData && playerDoc.saveData.player) ? playerDoc.saveData.player : {};
                    return jsonResponse({
                        ok: true,
                        idempotentReplay: true,
                        txId: reqTxId,
                        accountId,
                        chargedGold: 0,
                        newGold: playerDoc ? playerDoc.gold : undefined,
                        activeSkinId: (playerDoc && playerDoc.activeSkinId) || curPl.activeSkinId || null,
                        ownedSkins: (playerDoc && playerDoc.ownedSkins) || curPl.ownedSkins || [],
                        serverTime: now
                    }, 200);
                }

                const gc = eco.gameCustomization || getDefaultGameCustomization(now);
                const toggles = gc.toggles || {};
                const costs = gc.costs || {};
                const playerLocked = Boolean((body && body.playerLocked) || (playerDoc && playerDoc.saveData && playerDoc.saveData.locked));
                const fields = (body && body.fields && typeof body.fields === 'object') ? body.fields : {};
                const curPlayerSave = (playerDoc && playerDoc.saveData && playerDoc.saveData.player) ? playerDoc.saveData.player : {};
                const currentJob = sanitizePlainText(
                    (body && body.currentJob) || (playerDoc && playerDoc.job) || curPlayerSave.job || 'Warrior',
                    32
                );
                const ownedSkins = Array.isArray(playerDoc && playerDoc.ownedSkins)
                    ? playerDoc.ownedSkins.slice()
                    : (Array.isArray(curPlayerSave.ownedSkins) ? curPlayerSave.ownedSkins.slice() : []);

                let totalCost = 0;
                const appliedFields = {};
                let targetSkin = null;

                if (action === 'unlock_skin' || action === 'equip_skin' || fields.skinId !== undefined || fields.avatar !== undefined) {
                    const reqSkinId = sanitizePlainText(
                        (body && body.skinId) || fields.skinId || fields.avatar || '',
                        40
                    ).toUpperCase().replace(/[^A-Z0-9_-]/g, '_');

                    if (reqSkinId && reqSkinId !== 'DEFAULT') {
                        targetSkin = (gc.skins || []).find((s) => s.id === reqSkinId);
                        if (!targetSkin || (targetSkin.status === 'disabled') || (targetSkin.status === 'draft' && !sandboxValid)) {
                            return jsonResponse({ ok: false, error: 'Skin / Avatar tidak ditemukan atau nonaktif.' }, 404);
                        }
                        if (targetSkin.requiredRank) {
                            const curRank = String((body && body.playerRankCode) || (playerDoc && playerDoc.rankCode) || curPlayerSave.rankCode || 'F').toUpperCase();
                            const tiers = (eco.rankConfig && eco.rankConfig.tiers) || [];
                            const reqIdx = tiers.findIndex((t) => t.code === targetSkin.requiredRank);
                            const curIdx = tiers.findIndex((t) => t.code === curRank);
                            if (reqIdx >= 0 && curIdx < reqIdx) {
                                return jsonResponse({ ok: false, error: `Skin ini membutuhkan minimal Rank ${targetSkin.requiredRank}.` }, 403);
                            }
                        }
                        if (playerLocked && toggles.avatar === false) {
                            return jsonResponse({ ok: false, error: 'Admin sedang menutup fitur ganti Avatar / Skin.' }, 403);
                        }
                        const alreadyOwned = ownedSkins.includes(targetSkin.id);
                        if (!alreadyOwned) {
                            totalCost += Math.max(0, Math.floor(Number(targetSkin.priceGold) || 0));
                            ownedSkins.push(targetSkin.id);
                        } else if (action === 'equip_skin' || fields.skinId !== undefined) {
                            totalCost += Math.max(0, Math.floor(Number(costs.avatar) || 0));
                        }
                        appliedFields.activeSkinId = targetSkin.id;
                    } else if (reqSkinId === 'DEFAULT') {
                        if (playerLocked && toggles.avatar === false) {
                            return jsonResponse({ ok: false, error: 'Admin sedang menutup fitur ganti Avatar / Skin.' }, 403);
                        }
                        appliedFields.activeSkinId = null;
                    }
                }

                if (fields.name !== undefined) {
                    if (playerLocked && !toggles.name) {
                        return jsonResponse({ ok: false, error: 'Ubah Nama setelah Kunci Permanen belum diizinkan oleh Admin.' }, 403);
                    }
                    const cleanName = sanitizePlainText(fields.name, 28);
                    if (!cleanName) return jsonResponse({ ok: false, error: 'Nama karakter tidak boleh kosong.' }, 400);
                    appliedFields.name = cleanName;
                    totalCost += Math.max(0, Math.floor(Number(costs.name) || 0));
                }

                if (fields.age !== undefined) {
                    if (playerLocked && !toggles.age) {
                        return jsonResponse({ ok: false, error: 'Ubah Umur setelah Kunci Permanen belum diizinkan oleh Admin.' }, 403);
                    }
                    const cleanAge = sanitizePlainText(fields.age, 24);
                    if (!cleanAge) return jsonResponse({ ok: false, error: 'Umur karakter tidak boleh kosong.' }, 400);
                    appliedFields.age = cleanAge;
                    totalCost += Math.max(0, Math.floor(Number(costs.age) || 0));
                }

                if (fields.title !== undefined) {
                    if (playerLocked && !toggles.title) {
                        return jsonResponse({ ok: false, error: 'Ubah Titel setelah Kunci Permanen belum diizinkan oleh Admin.' }, 403);
                    }
                    const cleanTitle = sanitizePlainText(fields.title, 40) || 'Petualang ALTA';
                    appliedFields.title = cleanTitle;
                    totalCost += Math.max(0, Math.floor(Number(costs.title) || 0));
                }

                if (fields.job !== undefined) {
                    if (playerLocked && !toggles.job) {
                        return jsonResponse({ ok: false, error: 'Ganti Job setelah Kunci Permanen belum diizinkan oleh Admin.' }, 403);
                    }
                    const cleanJob = sanitizePlainText(fields.job, 32);
                    const allowedCustomJobs = (eco.jobs || []).filter((j) => j.status === 'active').map((j) => j.name);
                    if (!cleanJob || (!BASE_WORLD_JOBS.includes(cleanJob) && !allowedCustomJobs.includes(cleanJob))) {
                        return jsonResponse({ ok: false, error: 'Job tujuan tidak valid atau tidak aktif.' }, 400);
                    }
                    if (cleanJob !== currentJob) {
                        if (EXCLUSIVE_WORLD_JOBS.includes(currentJob)) {
                            return jsonResponse({
                                ok: false,
                                error: `Pemegang Job Tunggal Dunia (${currentJob}) tidak dapat mengganti Job via kustomisasi.`
                            }, 403);
                        }
                        if (EXCLUSIVE_WORLD_JOBS.includes(cleanJob)) {
                            return jsonResponse({
                                ok: false,
                                error: `Job Tunggal Dunia (${cleanJob}) tidak dapat dipilih lewat Ganti Job.`
                            }, 403);
                        }
                        appliedFields.job = cleanJob;
                        totalCost += Math.max(0, Math.floor(Number(costs.job) || 0));
                    }
                }

                if (Object.keys(appliedFields).length === 0) {
                    return jsonResponse({ ok: false, error: 'Tidak ada perubahan kustomisasi untuk disimpan.' }, 400);
                }

                if (sandboxValid) {
                    return jsonResponse({
                        ok: true,
                        sandboxSimulated: true,
                        chargedGold: 0,
                        appliedFields,
                        ownedSkins,
                        activeSkinId: appliedFields.activeSkinId !== undefined ? appliedFields.activeSkinId : (curPlayerSave.activeSkinId || null),
                        serverTime: now
                    }, 200);
                }

                let serverGoldAfter = null;
                if (totalCost > 0) {
                    if (!isValidPlayerKey(playerKey)) {
                        return jsonResponse({ ok: false, error: 'Kunci Player (ALTA-KEY) wajib valid untuk transaksi kustomisasi Gold.' }, 403);
                    }
                    const clientGold = Math.max(0, Math.floor(Number(body && body.playerGold) || 0));
                    const curGold = playerDoc && typeof playerDoc === 'object'
                        ? Math.max(0, Math.floor(Number(playerDoc.gold !== undefined ? playerDoc.gold : curPlayerSave.gold) || 0))
                        : clientGold;
                    if (playerDoc && playerDoc.activeKey && normalizePlayerKey(playerDoc.activeKey) !== playerKey) {
                        return jsonResponse({ ok: false, error: 'Kunci Player tidak cocok dengan kunci aktif server.' }, 403);
                    }
                    if (pkeyDoc && (pkeyDoc.active === false || normalizeAccountId(pkeyDoc.accountId) !== accountId)) {
                        return jsonResponse({ ok: false, error: 'Kunci Player tidak aktif atau bukan milik akun ini.' }, 403);
                    }
                    if (curGold < totalCost) {
                        return jsonResponse({
                            ok: false,
                            insufficientGold: true,
                            requiredGold: totalCost,
                            serverGold: curGold,
                            error: `Gold (${curGold.toLocaleString('id-ID')} G) kurang dari biaya server ${totalCost.toLocaleString('id-ID')} G.`
                        }, 409);
                    }
                    serverGoldAfter = curGold - totalCost;
                    if (playerDoc && typeof playerDoc === 'object') {
                        playerDoc.gold = serverGoldAfter;
                        if (playerDoc.saveData && playerDoc.saveData.player) {
                            playerDoc.saveData.player.gold = serverGoldAfter;
                        }
                    }
                    vault.adminVaultGold = Math.min(TOTAL_UNIVERSE_GOLD, vault.adminVaultGold + totalCost);
                    vault.updatedAt = now;
                    vault.vaultSigV18 = await signVaultStateV18(env, vault);
                    recordDoubleEntryMutation(vault, {
                        txId: reqTxId || makeMsgId('CUST'),
                        type: targetSkin ? 'SKIN_CUSTOMIZE' : 'CHAR_CUSTOMIZE',
                        source: `player:${accountId}`,
                        destination: 'adminVaultGold',
                        amount: totalCost,
                        actor: accountId,
                        accountId,
                        note: `${accountId} bayar ${totalCost.toLocaleString('id-ID')} Gold untuk kustomisasi (${Object.keys(appliedFields).join(', ')}) → Brankas Admin`
                    }, now);
                }

                if (playerDoc && typeof playerDoc === 'object') {
                    if (appliedFields.name) {
                        playerDoc.playerName = appliedFields.name;
                        if (playerDoc.saveData && playerDoc.saveData.player) playerDoc.saveData.player.name = appliedFields.name;
                    }
                    if (appliedFields.age && playerDoc.saveData && playerDoc.saveData.player) {
                        playerDoc.saveData.player.age = appliedFields.age;
                    }
                    if (appliedFields.title && playerDoc.saveData && playerDoc.saveData.player) {
                        playerDoc.saveData.player.title = appliedFields.title;
                    }
                    if (appliedFields.job) {
                        playerDoc.job = appliedFields.job;
                        if (playerDoc.saveData && playerDoc.saveData.player) playerDoc.saveData.player.job = appliedFields.job;
                    }
                    if (appliedFields.activeSkinId !== undefined) {
                        playerDoc.activeSkinId = appliedFields.activeSkinId;
                        playerDoc.ownedSkins = ownedSkins;
                        if (playerDoc.saveData && playerDoc.saveData.player) {
                            playerDoc.saveData.player.activeSkinId = appliedFields.activeSkinId;
                            playerDoc.saveData.player.ownedSkins = ownedSkins;
                        }
                    }
                    playerDoc.lastActiveAt = now;
                    playerDoc.updatedAt = now;
                }

                const writeTasks = [touchOnlineCache(ctx, accountId, now)];
                if (playerDoc && typeof playerDoc === 'object') writeTasks.push(edgePutJson(`player:${accountId}`, playerDoc, { expirationTtl: 86400 }, ctx));
                if (totalCost > 0) writeTasks.push(edgePutJson(VAULT_KEY, vault, { expirationTtl: 86400 }, ctx));
                await Promise.all(writeTasks);

                return jsonResponse({
                    ok: true,
                    accountId,
                    chargedGold: totalCost,
                    newGold: serverGoldAfter,
                    adminVaultGold: totalCost > 0 ? vault.adminVaultGold : undefined,
                    appliedFields,
                    ownedSkins,
                    activeSkinId: appliedFields.activeSkinId !== undefined ? appliedFields.activeSkinId : (curPlayerSave.activeSkinId || null),
                    witaNow: formatWitaTimestamp(now),
                    serverTime: now
                }, 200);
            }

            if (path === '/admin/quiz/reset' && request.method === 'POST') {
                if (!checkAdminAuthIfConfigured(request, env, ECOSYSTEM_KEY)) {
                    return jsonResponse({ ok: false, error: 'Unauthorized quiz reset.' }, 401);
                }
                const now = Date.now();
                const current = await loadNormalizedEcosystem(ctx);
                const nextEco = normalizeEcosystemDoc({
                    ...current,
                    quizEpoch: current.quizEpoch + 1,
                    updatedAt: now
                }, now);
                nextEco.integrityHash = await computeEcosystemHash(nextEco);
                await edgePutJson(ECOSYSTEM_KEY, nextEco, { expirationTtl: 86400 }, ctx);
                await purgeEcosystemEdgeCache();
                return jsonResponse({ ok: true, quizEpoch: nextEco.quizEpoch, ecosystem: nextEco, serverTime: now }, 200);
            }

            /* ================================================================
               CLOSED VAULT & MULTI-POS AUDIT ENDPOINTS (`economy:gold_vault` — 0 KV)
               ================================================================ */
            if (path === '/economy/vault' && request.method === 'GET') {
                const now = Date.now();
                const [audit, eco, bugsRaw] = await Promise.all([
                    computeMultiPostEconomyAudit(ctx, now),
                    loadNormalizedEcosystem(ctx).catch(() => null),
                    edgeGetJson(BUG_REPORTS_KEY).catch(() => [])
                ]);
                const driftForensics = analyzeEconomyDriftForensics(audit, eco, Array.isArray(bugsRaw) ? bugsRaw : []);
                return jsonResponse({
                    ok: true,
                    vault: audit.vault,
                    totalUniverseGold: audit.totalUniverseGold,
                    totalPlayerGold: audit.posts.totalPlayerGold,
                    accountedSum: audit.accountedSum,
                    drift: audit.drift,
                    universeDelta: audit.universeDelta,
                    isBalanced: audit.isBalanced,
                    statusLabel: audit.statusLabel,
                    posts: audit.posts,
                    counts: audit.counts,
                    driftForensics,
                    ecosystemDiag: eco ? (eco.integrityDiag || null) : null,
                    playerCount: audit.counts.activePlayers,
                    witaNow: audit.witaNow,
                    serverTime: now
                }, 200);
            }

            if ((path === '/api/admin/audit' || path === '/api/audit/detail') && request.method === 'GET') {
                const now = Date.now();
                const authCheck = await requireAdminSessionAuth(request, env, now);
                if (!authCheck.authorized) {
                    return jsonResponse({ ok: false, error: authCheck.error }, 401);
                }
                const onlyAnomaly = url.searchParams.get('anomaly') === '1';
                const mutLimit = Math.max(10, Math.min(100, parseInt(url.searchParams.get('limit'), 10) || 50));
                const [audit, eco, bugsRaw, deletedDoc] = await Promise.all([
                    computeMultiPostEconomyAudit(ctx, now),
                    loadNormalizedEcosystem(ctx).catch(() => null),
                    edgeGetJson(BUG_REPORTS_KEY).catch(() => []),
                    loadDeletedAccountsDoc()
                ]);
                const driftForensics = analyzeEconomyDriftForensics(audit, eco, Array.isArray(bugsRaw) ? bugsRaw : []);
                const allMut = Array.isArray(audit.vault.mutationLogs) && audit.vault.mutationLogs.length > 0
                    ? audit.vault.mutationLogs
                    : (Array.isArray(audit.vault.logs) ? audit.vault.logs : []);
                const mutations = (onlyAnomaly ? allMut.filter((m) => m && (m.anomaly || m.status === 'ANOMALY' || m.status === 'REJECTED')) : allMut).slice(0, mutLimit);
                return jsonResponse({
                    ok: true,
                    totalUniverseGold: audit.totalUniverseGold,
                    accountedSum: audit.accountedSum,
                    drift: audit.drift,
                    universeDelta: audit.universeDelta,
                    isBalanced: audit.isBalanced,
                    statusLabel: audit.statusLabel,
                    posts: audit.posts,
                    counts: audit.counts,
                    vault: audit.vault,
                    mutations,
                    driftForensics,
                    ecosystemDiag: eco ? (eco.integrityDiag || null) : null,
                    integrityDiff: eco ? (eco.integrityDiff || []) : [],
                    deletedAccountsCount: Object.keys(deletedDoc.accounts || {}).length,
                    players: audit.players,
                    witaNow: audit.witaNow,
                    serverTime: now
                }, 200);
            }

            if ((path === '/admin/economy/reconcile' || path === '/api/admin/audit/reconcile') && request.method === 'POST') {
                const now = Date.now();
                const authCheck = await requireAdminSessionAuth(request, env, now);
                if (!authCheck.authorized) {
                    return jsonResponse({ ok: false, error: authCheck.error }, 401);
                }
                const body = await request.json().catch(() => ({}));
                const target = String((body && body.target) || '').trim().toLowerCase();
                const reason = sanitizePlainText(body && (body.reason || body.note), 200);
                const confirmText = String((body && (body.confirmText || body.confirmPhrase)) || '').trim().toUpperCase();

                if (!['admin_vault', 'destroyed_gold', 'rollback_lkg'].includes(target)) {
                    return jsonResponse({
                        ok: false,
                        error: 'Target rekonsiliasi wajib dipilih: admin_vault, destroyed_gold, atau rollback_lkg.'
                    }, 400);
                }
                if (!reason || reason.length < 4) {
                    return jsonResponse({ ok: false, error: 'Alasan audit rekonsiliasi wajib diisi (min. 4 karakter).' }, 400);
                }
                if (confirmText !== 'KONFIRMASI' && confirmText !== 'REKONSILIASI') {
                    return jsonResponse({
                        ok: false,
                        error: 'Konfirmasi ketik wajib diisi ("KONFIRMASI" atau "REKONSILIASI").'
                    }, 400);
                }

                const [audit, eco] = await Promise.all([
                    computeMultiPostEconomyAudit(ctx, now),
                    loadNormalizedEcosystem(ctx)
                ]);

                if (audit.drift === 0) {
                    return jsonResponse({
                        ok: false,
                        driftZero: true,
                        error: 'Audit kas sudah SEIMBANG (selisih = 0 Gold). Endpoint rekonsiliasi terkunci.'
                    }, 400);
                }

                const vault = audit.vault;
                const beforeSum = audit.accountedSum;
                const driftBefore = audit.drift; // accountedSum - 10,000,000 (e.g. -966)
                const neededDelta = -driftBefore; // +966 needed to bring sum to 10,000,000
                let chainSummary = '';

                if (target === 'rollback_lkg') {
                    if (!eco.lastKnownGood || typeof eco.lastKnownGood !== 'object') {
                        return jsonResponse({ ok: false, error: 'Snapshot Last-Known-Good ekosistem tidak tersedia untuk rollback.' }, 404);
                    }
                    const restored = normalizeEcosystemDoc({ ...eco.lastKnownGood, updatedAt: now }, now);
                    restored.integrityHash = await computeEcosystemHash(restored);
                    await edgePutJson(ECOSYSTEM_KEY, restored, { expirationTtl: 86400 }, ctx);
                    await purgeEcosystemEdgeCache();
                    chainSummary = `Rekonsiliasi target Rollback LKG: ${reason}`;
                } else if (target === 'destroyed_gold') {
                    const nextDestroyed = vault.destroyedGold + neededDelta;
                    if (nextDestroyed < 0 || nextDestroyed > TOTAL_UNIVERSE_GOLD) {
                        return jsonResponse({
                            ok: false,
                            error: `Pos Gold Musnah tidak dapat bernilai negatif (${nextDestroyed.toLocaleString('id-ID')} G).`
                        }, 409);
                    }
                    vault.destroyedGold = nextDestroyed;
                    chainSummary = `Rekonsiliasi selisih ${driftBefore >= 0 ? '+' : ''}${driftBefore} G → Pos Gold Musnah (${reason})`;
                } else {
                    const nextAdminVault = vault.adminVaultGold + neededDelta;
                    if (nextAdminVault < 0 || nextAdminVault > TOTAL_UNIVERSE_GOLD) {
                        return jsonResponse({
                            ok: false,
                            error: `Brankas Admin tidak dapat menampung penyesuaian (${nextAdminVault.toLocaleString('id-ID')} G).`
                        }, 409);
                    }
                    vault.adminVaultGold = nextAdminVault;
                    chainSummary = `Rekonsiliasi selisih ${driftBefore >= 0 ? '+' : ''}${driftBefore} G → Brankas Admin (${reason})`;
                }

                vault.reconciledAt = now;
                vault.lastDelta = driftBefore;
                vault.updatedAt = now;
                vault.vaultSigV18 = await signVaultStateV18(env, vault);
                recordDoubleEntryMutation(vault, {
                    txId: extractRequestTxId(request, body) || makeMsgId('RECON'),
                    type: 'RECONCILE_VAULT',
                    source: target === 'admin_vault' ? 'audit_reconcile_delta' : (target === 'destroyed_gold' ? 'audit_reconcile_destroyed' : 'ecosystem_rollback_lkg'),
                    destination: target,
                    amount: Math.abs(neededDelta),
                    actor: authCheck.actor,
                    note: `${chainSummary} | Selisih awal: ${driftBefore >= 0 ? '+' : ''}${driftBefore.toLocaleString('id-ID')} G`
                }, now);

                await edgePutJson(VAULT_KEY, vault, { expirationTtl: 86400 }, ctx);
                await purgeEcosystemEdgeCache();
                const afterAudit = await computeMultiPostEconomyAudit(ctx, now, vault);
                const { block } = await appendChainBlock(env, {
                    action: 'VAULT_RECONCILE',
                    actor: authCheck.actor,
                    summaryPublic: chainSummary,
                    secretPayload: {
                        target,
                        reason,
                        driftBefore,
                        driftAfter: afterAudit.drift,
                        beforeSum,
                        afterSum: afterAudit.accountedSum,
                        posts: afterAudit.posts,
                        vaultSigV18: vault.vaultSigV18
                    }
                }, ctx);

                return jsonResponse({
                    ok: true,
                    target,
                    reason,
                    vault,
                    totalPlayerGold: afterAudit.posts.totalPlayerGold,
                    deltaResolved: -driftBefore,
                    driftBefore,
                    driftAfter: afterAudit.drift,
                    isBalanced: afterAudit.isBalanced,
                    statusLabel: afterAudit.statusLabel,
                    accountedSum: afterAudit.accountedSum,
                    posts: afterAudit.posts,
                    chainBlock: { index: block.index, hash: block.hash, wita: block.wita },
                    witaNow: formatWitaTimestamp(now),
                    serverTime: now
                }, 200);
            }

            if (path === '/economy/restock-tower' && request.method === 'POST') {
                const now = Date.now();
                const authCheck = await requireAdminSessionAuth(request, env, now);
                if (!authCheck.authorized && !checkAdminAuthIfConfigured(request, env, VAULT_KEY)) {
                    return jsonResponse({ ok: false, error: 'Unauthorized tower restock.' }, 401);
                }
                const body = await request.json().catch(() => null);
                const amount = Math.max(0, Math.floor(Number(body && body.amount) || 0));
                const targetPool = (body && body.targetPool === 'quizPoolGold') ? 'quizPoolGold' : 'towerPoolGold';
                if (amount <= 0) {
                    return jsonResponse({ ok: false, error: 'Nominal isi Kas Menara/Kuis harus lebih dari 0 Gold.' }, 400);
                }
                const reqTxId = extractRequestTxId(request, body);
                const vault = await loadNormalizedVault(ctx, now);
                if (reqTxId && findProcessedTxEntry(vault, reqTxId)) {
                    return jsonResponse({ ok: true, idempotentReplay: true, txId: reqTxId, vault, serverTime: now }, 200);
                }
                if (vault.adminVaultGold < amount) {
                    return jsonResponse({
                        ok: false,
                        error: `Brankas Khusus Admin hanya memiliki ${vault.adminVaultGold.toLocaleString('id-ID')} Gold (kurang untuk mengirim ${amount.toLocaleString('id-ID')} Gold).`
                    }, 409);
                }
                vault.adminVaultGold -= amount;
                vault[targetPool] += amount;
                vault.updatedAt = now;
                vault.vaultSigV18 = await signVaultStateV18(env, vault);
                recordDoubleEntryMutation(vault, {
                    txId: reqTxId || makeMsgId('RSTK'),
                    type: targetPool === 'quizPoolGold' ? 'RESTOCK_QUIZ' : 'RESTOCK_TOWER',
                    source: 'adminVaultGold',
                    destination: targetPool,
                    amount,
                    actor: authCheck.actor || 'Admin',
                    note: `Admin mengisi ${targetPool === 'quizPoolGold' ? 'Kas Kuis' : 'Kas Menara/Kuis'} +${amount.toLocaleString('id-ID')} Gold dari Brankas Khusus`
                }, now);
                await edgePutJson(VAULT_KEY, vault, { expirationTtl: 86400 }, ctx);
                await purgeEcosystemEdgeCache();
                return jsonResponse({ ok: true, vault, targetPool, serverTime: now }, 200);
            }

            if (path === '/economy/withdraw-tower' && request.method === 'POST') {
                const now = Date.now();
                const authCheck = await requireAdminSessionAuth(request, env, now);
                if (!authCheck.authorized && !checkAdminAuthIfConfigured(request, env, VAULT_KEY)) {
                    return jsonResponse({ ok: false, error: 'Unauthorized tower withdraw.' }, 401);
                }
                const body = await request.json().catch(() => null);
                const amount = Math.max(0, Math.floor(Number(body && body.amount) || 0));
                const sourcePool = (body && body.sourcePool === 'quizPoolGold') ? 'quizPoolGold' : 'towerPoolGold';
                if (amount <= 0) {
                    return jsonResponse({ ok: false, error: 'Nominal tarik Kas Menara/Kuis harus > 0.' }, 400);
                }
                const reqTxId = extractRequestTxId(request, body);
                const vault = await loadNormalizedVault(ctx, now);
                if (reqTxId && findProcessedTxEntry(vault, reqTxId)) {
                    return jsonResponse({ ok: true, idempotentReplay: true, txId: reqTxId, vault, serverTime: now }, 200);
                }
                const moved = Math.min(vault[sourcePool], amount);
                if (moved <= 0) {
                    return jsonResponse({ ok: false, error: `${sourcePool === 'quizPoolGold' ? 'Kas Kuis' : 'Kas Menara'} sudah kosong (0 Gold).` }, 409);
                }
                vault[sourcePool] -= moved;
                vault.adminVaultGold += moved;
                vault.updatedAt = now;
                vault.vaultSigV18 = await signVaultStateV18(env, vault);
                recordDoubleEntryMutation(vault, {
                    txId: reqTxId || makeMsgId('WDRW'),
                    type: sourcePool === 'quizPoolGold' ? 'WITHDRAW_QUIZ' : 'WITHDRAW_TOWER',
                    source: sourcePool,
                    destination: 'adminVaultGold',
                    amount: moved,
                    actor: authCheck.actor || 'Admin',
                    note: `Admin menarik ${moved.toLocaleString('id-ID')} Gold dari ${sourcePool === 'quizPoolGold' ? 'Kas Kuis' : 'Kas Menara'} kembali ke Brankas Khusus`
                }, now);
                await edgePutJson(VAULT_KEY, vault, { expirationTtl: 86400 }, ctx);
                await purgeEcosystemEdgeCache();
                return jsonResponse({ ok: true, moved, sourcePool, vault, serverTime: now }, 200);
            }

            if (path === '/economy/restock-shop' && request.method === 'POST') {
                if (!checkAdminAuthIfConfigured(request, env, VAULT_KEY)) {
                    return jsonResponse({ ok: false, error: 'Unauthorized shop stock update.' }, 401);
                }
                const body = await request.json().catch(() => null);
                const itemId = String((body && body.itemId) || '').trim().slice(0, 80);
                if (!itemId) {
                    return jsonResponse({ ok: false, error: 'itemId wajib diisi.' }, 400);
                }
                const mode = (body && body.mode === 'set') ? 'set' : 'add';
                const qty = Math.floor(Number(body && body.qty) || 0);
                const now = Date.now();
                const vault = await loadNormalizedVault(ctx, now);
                const cur = Math.max(0, parseInt(vault.shopStock[itemId], 10) || 0);
                const nextQty = mode === 'set' ? Math.max(0, qty) : Math.max(0, cur + qty);
                vault.shopStock[itemId] = nextQty;
                vault.updatedAt = now;
                vault.vaultSigV18 = await signVaultStateV18(env, vault);
                pushVaultLog(vault, {
                    type: 'RESTOCK_SHOP',
                    itemId,
                    qty: nextQty,
                    note: `Stok Toko [${itemId}] ${mode === 'set' ? 'diatur menjadi' : 'diubah dari ' + cur + ' menjadi'} ${nextQty}`
                });
                await edgePutJson(VAULT_KEY, vault, { expirationTtl: 86400 }, ctx);
                await purgeEcosystemEdgeCache();
                return jsonResponse({ ok: true, itemId, stock: nextQty, vault, serverTime: now }, 200);
            }

            if (path === '/economy/buy' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accountId = normalizeAccountId(body && body.accountId);
                const itemId = String((body && body.itemId) || '').trim().slice(0, 80);
                const qty = Math.max(1, Math.min(99, parseInt(body && body.qty, 10) || 1));
                const pricePaid = Math.max(0, Math.floor(Number(body && body.pricePaid) || 0));
                const playerRankCode = String((body && body.playerRankCode) || 'F').trim().toUpperCase();
                if (!isValidAccountId(accountId) || !itemId) {
                    return jsonResponse({ ok: false, error: 'accountId dan itemId wajib valid.' }, 400);
                }
                const tombstone = await isAccountDeletedTombstone(accountId);
                if (tombstone) return buildDeletedAccountResponse(accountId, tombstone);
                const now = Date.now();
                const reqTxId = extractRequestTxId(request, body);
                if (body && body.sandboxTest === true) {
                    const mVal = await validateMasterSessionToken(request, env, now);
                    if (mVal.valid) {
                        await touchOnlineCache(ctx, accountId, now);
                        return jsonResponse({ ok: true, sandboxSimulated: true, itemId, qty, serverTime: now }, 200);
                    }
                }

                const [vault, eco] = await Promise.all([
                    loadNormalizedVault(ctx, now),
                    loadNormalizedEcosystem(ctx)
                ]);
                if (reqTxId && findProcessedTxEntry(vault, reqTxId)) {
                    return jsonResponse({
                        ok: true,
                        idempotentReplay: true,
                        txId: reqTxId,
                        itemId,
                        qty,
                        remainingStock: vault.shopStock[itemId] || 0,
                        vault,
                        serverTime: now
                    }, 200);
                }
                const ov = (eco.itemsOverride && eco.itemsOverride[itemId]) ? eco.itemsOverride[itemId] : null;
                if (ov && ov.status === 'draft') {
                    return jsonResponse({ ok: false, error: 'Item ini masih berstatus Draft.' }, 403);
                }
                if (ov && ov.requiredRank) {
                    const tiers = eco.rankConfig.tiers || [];
                    const reqIdx = tiers.findIndex((t) => t.code === String(ov.requiredRank).toUpperCase());
                    const curIdx = tiers.findIndex((t) => t.code === playerRankCode);
                    if (reqIdx >= 0 && (curIdx < 0 || curIdx < reqIdx)) {
                        return jsonResponse({ ok: false, error: `Terkunci! Butuh Rank ${ov.requiredRank}.` }, 403);
                    }
                }

                const curStock = Math.max(0, parseInt(vault.shopStock[itemId], 10) || 0);
                if (curStock < qty) {
                    return jsonResponse({
                        ok: false,
                        outOfStock: true,
                        itemId,
                        stock: curStock,
                        error: curStock <= 0
                            ? 'Stok item ini di Toko sudah habis (0).'
                            : `Stok tersisa ${curStock}, tidak cukup untuk membeli ×${qty}.`
                    }, 409);
                }

                vault.shopStock[itemId] = Math.max(0, curStock - qty);
                if (pricePaid > 0) {
                    vault.adminVaultGold = Math.min(TOTAL_UNIVERSE_GOLD, vault.adminVaultGold + pricePaid);
                }
                vault.updatedAt = now;
                vault.vaultSigV18 = await signVaultStateV18(env, vault);
                recordDoubleEntryMutation(vault, {
                    txId: reqTxId || makeMsgId('BUY'),
                    type: 'SHOP_BUY',
                    source: `player:${accountId}`,
                    destination: 'adminVaultGold',
                    amount: pricePaid,
                    actor: accountId,
                    accountId,
                    note: `${accountId} beli ${itemId} ×${qty} (+${pricePaid.toLocaleString('id-ID')} Gold → Brankas Admin)`
                }, now);
                await Promise.all([
                    edgePutJson(VAULT_KEY, vault, { expirationTtl: 86400 }, ctx),
                    touchOnlineCache(ctx, accountId, now)
                ]);
                await purgeEcosystemEdgeCache();
                return jsonResponse({
                    ok: true,
                    itemId,
                    qty,
                    remainingStock: vault.shopStock[itemId],
                    vault,
                    serverTime: now
                }, 200);
            }

            if (path === '/economy/reward' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accountId = normalizeAccountId(body && body.accountId);
                const source = String((body && body.source) || 'tower').trim().slice(0, 24) || 'tower';
                const requestedGold = Math.max(0, Math.floor(Number(body && body.requestedGold) || 0));
                if (!isValidAccountId(accountId)) {
                    return jsonResponse({ ok: false, error: 'accountId tidak valid.' }, 400);
                }
                const tombstone = await isAccountDeletedTombstone(accountId);
                if (tombstone) return buildDeletedAccountResponse(accountId, tombstone);
                const now = Date.now();
                const reqTxId = extractRequestTxId(request, body);
                const vault = await loadNormalizedVault(ctx, now);
                if (reqTxId) {
                    const prevTx = findProcessedTxEntry(vault, reqTxId);
                    if (prevTx) {
                        return jsonResponse({
                            ok: true,
                            idempotentReplay: true,
                            txId: reqTxId,
                            accountId,
                            source,
                            requestedGold,
                            awardedGold: prevTx.amount || 0,
                            poolEmpty: vault.towerPoolGold <= 0 && vault.quizPoolGold <= 0,
                            towerPoolGold: vault.towerPoolGold,
                            quizPoolGold: vault.quizPoolGold,
                            vault,
                            serverTime: now
                        }, 200);
                    }
                }
                const poolKey = (source.toLowerCase() === 'quiz' && vault.quizPoolGold > 0) ? 'quizPoolGold' : 'towerPoolGold';
                const available = Math.max(0, vault[poolKey]);
                const awardedGold = Math.min(requestedGold, available);
                if (awardedGold > 0) {
                    vault[poolKey] = available - awardedGold;
                    vault.updatedAt = now;
                    vault.vaultSigV18 = await signVaultStateV18(env, vault);
                    recordDoubleEntryMutation(vault, {
                        txId: reqTxId || makeMsgId('RWD'),
                        type: `REWARD_${source.toUpperCase()}`,
                        source: poolKey,
                        destination: `player:${accountId}`,
                        amount: awardedGold,
                        actor: accountId,
                        accountId,
                        note: `${accountId} klaim ${awardedGold.toLocaleString('id-ID')} Gold dari ${source} (Sisa ${poolKey}: ${vault[poolKey].toLocaleString('id-ID')})`
                    }, now);
                    await edgePutJson(VAULT_KEY, vault, { expirationTtl: 86400 }, ctx);
                    await purgeEcosystemEdgeCache();
                }
                await touchOnlineCache(ctx, accountId, now);
                return jsonResponse({
                    ok: true,
                    accountId,
                    source,
                    sourcePool: poolKey,
                    requestedGold,
                    awardedGold,
                    poolEmpty: vault.towerPoolGold <= 0 && vault.quizPoolGold <= 0,
                    towerPoolGold: vault.towerPoolGold,
                    quizPoolGold: vault.quizPoolGold,
                    vault,
                    serverTime: now
                }, 200);
            }

            if (path === '/admin/gift/send' && request.method === 'POST') {
                if (!checkAdminAuthIfConfigured(request, env, VAULT_KEY)) {
                    return jsonResponse({ ok: false, error: 'Unauthorized gift dispatch.' }, 401);
                }
                const body = await request.json().catch(() => null);
                const targetId = String((body && body.targetId) || '').trim().toUpperCase();
                const gift = (body && body.gift && typeof body.gift === 'object') ? body.gift : null;
                if (!targetId || !gift || !gift.id) {
                    return jsonResponse({ ok: false, error: 'targetId dan payload gift wajib valid.' }, 400);
                }
                if (targetId !== 'ALL' && !isValidAccountId(targetId)) {
                    return jsonResponse({ ok: false, error: 'targetId harus ALL atau ALTA-XXXXXX.' }, 400);
                }
                if (targetId !== 'ALL') {
                    const tombstone = await isAccountDeletedTombstone(targetId);
                    if (tombstone) return buildDeletedAccountResponse(targetId, tombstone);
                }
                const now = Date.now();
                const goldEach = Math.max(0, Math.floor(Number(gift.gold) || 0));
                const deductFromVault = body.deductFromVault !== false && goldEach > 0 && targetId !== 'ALL';
                const vault = await loadNormalizedVault(ctx, now);
                if (deductFromVault) {
                    if (vault.adminVaultGold < goldEach) {
                        return jsonResponse({
                            ok: false,
                            error: `Saldo Brankas Admin (${vault.adminVaultGold.toLocaleString('id-ID')} Gold) tidak mencukupi untuk hadiah ${goldEach.toLocaleString('id-ID')} Gold.`
                        }, 409);
                    }
                    vault.adminVaultGold -= goldEach;
                    vault.updatedAt = now;
                    vault.vaultSigV18 = await signVaultStateV18(env, vault);
                    recordDoubleEntryMutation(vault, {
                        txId: `GIFT_${targetId}_${String(gift.id).trim()}`,
                        type: 'ADMIN_GIFT_GOLD',
                        source: 'adminVaultGold',
                        destination: `gift:${targetId}`,
                        amount: goldEach,
                        actor: 'Admin',
                        accountId: targetId,
                        note: `Hadiah Admin ke ${targetId}: -${goldEach.toLocaleString('id-ID')} Gold dari Brankas Admin`
                    }, now);
                    await edgePutJson(VAULT_KEY, vault, { expirationTtl: 86400 }, ctx);
                }
                const giftKey = `gift:${targetId}:${String(gift.id).trim()}`;
                await edgePutJson(giftKey, {
                    ...gift,
                    targetId,
                    deductedFromVault: deductFromVault,
                    claimed: false,
                    status: 'pending',
                    createdAt: gift.createdAt || now
                }, { expirationTtl: 604800 }, ctx);
                return jsonResponse({ ok: true, key: giftKey, gift, vault, serverTime: now }, 200);
            }

            /* ================================================================
               KELOLA & HAPUS AKUN USER AMAN (SINGLE / MASSAL + DRY-RUN + TOMBSTONE)
               ================================================================ */
            if ((path === '/api/admin/players' || path === '/api/admin/players/list') && (request.method === 'GET' || request.method === 'POST')) {
                const now = Date.now();
                const authCheck = await requireAdminSessionAuth(request, env, now);
                if (!authCheck.authorized) {
                    return jsonResponse({ ok: false, error: authCheck.error }, 401);
                }
                const body = request.method === 'POST' ? (await request.json().catch(() => ({}))) : {};
                const search = sanitizePlainText((url.searchParams.get('search') || body.search || ''), 60).toLowerCase();
                const inactiveDaysMin = Number(url.searchParams.get('inactiveDays') !== null ? url.searchParams.get('inactiveDays') : (body.inactiveDays ?? 0)) || 0;
                const statusFilter = String(url.searchParams.get('status') || body.status || 'all').trim().toLowerCase();
                const lv1OrDupOnly = (url.searchParams.get('lv1OrDuplicate') === '1') || Boolean(body.lv1OrDuplicate);
                const includeUnknownLastActive = (url.searchParams.get('includeUnknown') === '1') || Boolean(body.includeUnknown);

                const [playerAudit, deletedDoc, protectedSet] = await Promise.all([
                    computeTotalPlayerGold(now),
                    loadDeletedAccountsDoc(),
                    loadProtectedAccountsSet()
                ]);
                let filtered = playerAudit.players.slice();
                if (search) {
                    filtered = filtered.filter((p) =>
                        String(p.accountId || '').toLowerCase().includes(search)
                        || String(p.playerName || '').toLowerCase().includes(search)
                        || String(p.job || '').toLowerCase().includes(search)
                    );
                }
                if (inactiveDaysMin > 0) {
                    filtered = filtered.filter((p) => {
                        if (p.inactiveDays === null) return includeUnknownLastActive;
                        return p.inactiveDays >= inactiveDaysMin;
                    });
                }
                if (statusFilter === 'online') filtered = filtered.filter((p) => p.isOnline);
                else if (statusFilter === 'offline') filtered = filtered.filter((p) => !p.isOnline);
                else if (statusFilter === 'protected') filtered = filtered.filter((p) => p.isProtected || p.isAdmin);
                else if (statusFilter === 'lv1_dup' || lv1OrDupOnly) filtered = filtered.filter((p) => p.isLv1OrDuplicate);

                const deletedArchives = Object.values(deletedDoc.accounts || {}).sort((a, b) => (Number(b.deletedAt) || 0) - (Number(a.deletedAt) || 0));
                return jsonResponse({
                    ok: true,
                    totalActive: playerAudit.players.length,
                    matchedCount: filtered.length,
                    totalPlayerGold: playerAudit.totalPlayerGold,
                    matchedGold: filtered.reduce((s, p) => s + (Number(p.gold) || 0), 0),
                    players: filtered,
                    deletedArchives,
                    protectedIds: Array.from(protectedSet),
                    witaNow: formatWitaTimestamp(now),
                    serverTime: now
                }, 200);
            }

            if (path === '/api/admin/players/protect' && request.method === 'POST') {
                const now = Date.now();
                const authCheck = await requireAdminSessionAuth(request, env, now);
                if (!authCheck.authorized) {
                    return jsonResponse({ ok: false, error: authCheck.error }, 401);
                }
                const body = await request.json().catch(() => null);
                const accountId = normalizeAccountId(body && body.accountId);
                if (!isValidAccountId(accountId)) {
                    return jsonResponse({ ok: false, error: 'accountId tidak valid.' }, 400);
                }
                const nextProtected = body && typeof body.isProtected === 'boolean' ? body.isProtected : true;
                const [protectedSet, playerDoc] = await Promise.all([
                    loadProtectedAccountsSet(),
                    edgeGetJson(`player:${accountId}`).catch(() => null)
                ]);
                if (ADMIN_PROTECTED_IDS.has(accountId) && !nextProtected) {
                    return jsonResponse({ ok: false, error: `Akun sistem/admin ${accountId} dilindungi permanen.` }, 403);
                }
                if (nextProtected) protectedSet.add(accountId);
                else protectedSet.delete(accountId);
                const writes = [saveProtectedAccountsSet(protectedSet, ctx)];
                if (playerDoc && typeof playerDoc === 'object') {
                    playerDoc.isProtected = nextProtected;
                    playerDoc.updatedAt = now;
                    writes.push(edgePutJson(`player:${accountId}`, playerDoc, { expirationTtl: 86400 }, ctx));
                }
                await Promise.all(writes);
                return jsonResponse({
                    ok: true,
                    accountId,
                    isProtected: nextProtected,
                    protectedIds: Array.from(protectedSet),
                    serverTime: now
                }, 200);
            }

            if (path === '/api/admin/players/backup' && request.method === 'GET') {
                const now = Date.now();
                const authCheck = await requireAdminSessionAuth(request, env, now);
                if (!authCheck.authorized) {
                    return jsonResponse({ ok: false, error: authCheck.error }, 401);
                }
                const accountId = normalizeAccountId(url.searchParams.get('accountId'));
                if (!isValidAccountId(accountId)) {
                    return jsonResponse({ ok: false, error: 'Parameter accountId tidak valid.' }, 400);
                }
                const [deletedDoc, playerDoc, presDoc, chatDoc, friendsDoc] = await Promise.all([
                    loadDeletedAccountsDoc(),
                    edgeGetJson(`player:${accountId}`).catch(() => null),
                    edgeGetJson(`presence:${accountId}`).catch(() => null),
                    edgeGetJson(`chat:admin:${accountId}`).catch(() => null),
                    edgeGetJson(`friends:${accountId}`).catch(() => null)
                ]);
                if (deletedDoc.archives && deletedDoc.archives[accountId]) {
                    return jsonResponse({ ok: true, source: 'deleted_archive', backup: deletedDoc.archives[accountId], serverTime: now }, 200);
                }
                if (!playerDoc) {
                    return jsonResponse({ ok: false, error: `Data maupun arsip backup untuk ${accountId} tidak ditemukan.` }, 404);
                }
                return jsonResponse({
                    ok: true,
                    source: 'active_account',
                    backup: {
                        format: 'ALTA_PLAYER_BACKUP_V1',
                        exportedAt: now,
                        witaExportedAt: formatWitaTimestamp(now),
                        accountId,
                        playerDoc,
                        presenceDoc: presDoc,
                        chatDoc,
                        friendsDoc
                    },
                    serverTime: now
                }, 200);
            }

            if (path === '/api/admin/players/delete' && request.method === 'POST') {
                const now = Date.now();
                const authCheck = await requireAdminSessionAuth(request, env, now);
                if (!authCheck.authorized) {
                    return jsonResponse({ ok: false, error: authCheck.error }, 401);
                }
                const body = await request.json().catch(() => null);
                const rawList = Array.isArray(body && body.accountIds)
                    ? body.accountIds
                    : ((body && body.accountId) ? [body.accountId] : []);
                const targets = Array.from(new Set(rawList.map(normalizeAccountId).filter(isValidAccountId))).slice(0, 100);
                if (targets.length === 0) {
                    return jsonResponse({ ok: false, error: 'Pilih minimal 1 accountId pemain yang valid.' }, 400);
                }
                const dryRun = Boolean(body && body.dryRun);
                const goldDestination = ['admin_vault', 'tower_quiz_pool', 'destroyed_gold'].includes(String((body && body.goldDestination) || 'admin_vault'))
                    ? String((body && body.goldDestination) || 'admin_vault')
                    : 'admin_vault';
                const returnLimitedItems = body && body.returnLimitedItems !== undefined ? Boolean(body.returnLimitedItems) : true;
                const reason = sanitizePlainText((body && body.reason) || 'Pembersihan akun tidak aktif oleh Admin', 180);
                const confirmText = String((body && (body.confirmText || body.confirmPhrase)) || '').trim().toUpperCase();

                if (!dryRun) {
                    const validConfirm = targets.length > 1
                        ? confirmText === 'HAPUS MASSAL'
                        : (confirmText === 'HAPUS AKUN' || confirmText === 'HAPUS MASSAL');
                    if (!validConfirm) {
                        return jsonResponse({
                            ok: false,
                            error: targets.length > 1
                                ? 'Hapus massal wajib Pratinjau Dry-Run dan ketik konfirmasi: HAPUS MASSAL'
                                : 'Hapus akun wajib Pratinjau Dry-Run dan ketik konfirmasi: HAPUS AKUN'
                        }, 400);
                    }
                }

                const [vault, eco, deletedDoc, protectedSet, allGiftKeys, allInboxKeys, ticketRes] = await Promise.all([
                    loadNormalizedVault(ctx, now),
                    loadNormalizedEcosystem(ctx),
                    loadDeletedAccountsDoc(),
                    loadProtectedAccountsSet(),
                    edgeListKeys('gift:').catch(() => []),
                    edgeListKeys('inbox:').catch(() => []),
                    getUniqueTicketsWithSweep(now, ctx)
                ]);

                const eligible = [];
                const blocked = [];
                let totalGoldToSweep = 0;
                let totalPendingGiftGoldToSweep = 0;
                const limitedStockReturns = Object.create(null);

                for (const accId of targets) {
                    if (deletedDoc.accounts && deletedDoc.accounts[accId]) {
                        blocked.push({ accountId: accId, reason: 'Sudah dihapus sebelumnya (tombstone aktif).' });
                        continue;
                    }
                    const [playerDoc, presDoc] = await Promise.all([
                        edgeGetJson(`player:${accId}`).catch(() => null),
                        edgeGetJson(`presence:${accId}`).catch(() => null)
                    ]);
                    const isOnline = computePresenceOnline(presDoc, now);
                    const isProtected = Boolean((playerDoc && playerDoc.isProtected) || protectedSet.has(accId) || ADMIN_PROTECTED_IDS.has(accId));
                    const isAdmin = Boolean((playerDoc && (playerDoc.isAdmin || playerDoc.role === 'admin')) || ADMIN_PROTECTED_IDS.has(accId));

                    if (isAdmin) {
                        blocked.push({ accountId: accId, playerName: (playerDoc && playerDoc.playerName) || accId, reason: 'Ditolak: Akun berstatus Admin.' });
                        continue;
                    }
                    if (isProtected) {
                        blocked.push({ accountId: accId, playerName: (playerDoc && playerDoc.playerName) || accId, reason: 'Ditolak: Akun berstatus Dilindungi (isProtected).' });
                        continue;
                    }
                    if (isOnline) {
                        blocked.push({ accountId: accId, playerName: (playerDoc && playerDoc.playerName) || accId, reason: 'Ditolak: Pemain sedang ONLINE saat ini.' });
                        continue;
                    }
                    if (!playerDoc || typeof playerDoc !== 'object') {
                        blocked.push({ accountId: accId, reason: 'Data save cloud pemain tidak ditemukan.' });
                        continue;
                    }

                    const sd = (playerDoc.saveData && typeof playerDoc.saveData === 'object') ? playerDoc.saveData : {};
                    const pl = (sd.player && typeof sd.player === 'object') ? sd.player : {};
                    const gold = Math.max(0, Math.floor(Number(playerDoc.gold !== undefined ? playerDoc.gold : pl.gold) || 0));
                    const pName = sanitizePlainText(playerDoc.playerName || pl.name || accId, 40) || accId;
                    const level = Math.max(1, parseInt(playerDoc.level !== undefined ? playerDoc.level : pl.level, 10) || 1);
                    const accGifts = allGiftKeys.filter((k) => k.startsWith(`gift:${accId}:`));
                    const accInbox = allInboxKeys.filter((k) => k.startsWith(`inbox:${accId}`));
                    let pendingGold = 0;
                    const giftSnapshots = [];
                    for (const gk of accGifts) {
                        const gd = await edgeGetJson(gk).catch(() => null);
                        if (gd && typeof gd === 'object') {
                            giftSnapshots.push({ key: gk, data: gd });
                            if (!gd.claimed && gd.status !== 'claimed' && Number(gd.gold) > 0) {
                                pendingGold += Math.max(0, Math.floor(Number(gd.gold) || 0));
                            }
                        }
                    }

                    const itemList = Array.isArray(pl.items) ? pl.items : [];
                    const accLimitedItems = [];
                    if (returnLimitedItems) {
                        itemList.forEach((rawIt) => {
                            const itemId = typeof rawIt === 'string' ? rawIt : (rawIt && rawIt.id ? String(rawIt.id) : '');
                            if (!itemId) return;
                            if (Object.prototype.hasOwnProperty.call(vault.shopStock, itemId)) {
                                limitedStockReturns[itemId] = (limitedStockReturns[itemId] || 0) + 1;
                                accLimitedItems.push(itemId);
                            }
                        });
                    }

                    totalGoldToSweep += gold;
                    totalPendingGiftGoldToSweep += pendingGold;
                    eligible.push({
                        accountId: accId,
                        playerName: pName,
                        level,
                        gold,
                        pendingGold,
                        totalSweptForAccount: gold + pendingGold,
                        activeKey: String(playerDoc.activeKey || '').trim().toUpperCase(),
                        lastActiveAt: Number(playerDoc.lastActiveAt || playerDoc.lastLoginAt || playerDoc.updatedAt || 0) || null,
                        lastActiveWita: (playerDoc.lastActiveAt || playerDoc.updatedAt) ? formatWitaTimestamp(Number(playerDoc.lastActiveAt || playerDoc.updatedAt)) : 'Belum tercatat',
                        limitedItemsReturned: accLimitedItems,
                        _docs: { playerDoc, presDoc, giftSnapshots, accInboxKeys: accInbox }
                    });
                }

                if (dryRun) {
                    return jsonResponse({
                        ok: true,
                        dryRun: true,
                        requestedCount: targets.length,
                        eligibleCount: eligible.length,
                        blockedCount: blocked.length,
                        goldDestination,
                        returnLimitedItems,
                        totalPlayerGoldToSweep: totalGoldToSweep,
                        totalPendingGiftGoldToSweep,
                        totalGoldCombined: totalGoldToSweep + totalPendingGiftGoldToSweep,
                        limitedStockReturns,
                        eligible: eligible.map(({ _docs, ...rest }) => rest),
                        blocked,
                        witaNow: formatWitaTimestamp(now),
                        serverTime: now
                    }, 200);
                }

                if (eligible.length === 0) {
                    return jsonResponse({
                        ok: false,
                        error: blocked.length ? blocked[0].reason : 'Tidak ada akun yang memenuhi syarat untuk dihapus.',
                        blocked
                    }, 403);
                }

                const totalCombinedSweep = totalGoldToSweep + totalPendingGiftGoldToSweep;
                const destKey = goldDestination === 'tower_quiz_pool'
                    ? 'towerPoolGold'
                    : (goldDestination === 'destroyed_gold' ? 'destroyedGold' : 'adminVaultGold');
                if (totalCombinedSweep > 0) {
                    vault[destKey] = Math.min(TOTAL_UNIVERSE_GOLD, Math.max(0, Number(vault[destKey]) || 0) + totalCombinedSweep);
                }
                Object.keys(limitedStockReturns).forEach((itemId) => {
                    vault.shopStock[itemId] = Math.max(0, parseInt(vault.shopStock[itemId], 10) || 0) + limitedStockReturns[itemId];
                });

                const tickets = ticketRes.tickets;
                let ticketsModified = false;
                const backups = [];
                const deleteOps = [];

                for (const item of eligible) {
                    const accId = item.accountId;
                    const { playerDoc, presDoc, giftSnapshots, accInboxKeys } = item._docs;
                    const [chatDoc, friendsDoc] = await Promise.all([
                        edgeGetJson(`chat:admin:${accId}`).catch(() => null),
                        edgeGetJson(`friends:${accId}`).catch(() => null)
                    ]);
                    const snapshot = {
                        format: 'ALTA_DELETED_ACCOUNT_BACKUP_V1',
                        deletedAt: now,
                        witaDeletedAt: formatWitaTimestamp(now),
                        deletedBy: authCheck.actor,
                        reason,
                        goldDestination,
                        goldSwept: item.totalSweptForAccount,
                        accountId: accId,
                        playerName: item.playerName,
                        level: item.level,
                        playerDoc,
                        presenceDoc: presDoc,
                        chatDoc,
                        friendsDoc,
                        pendingGifts: giftSnapshots
                    };
                    backups.push(snapshot);
                    deletedDoc.accounts[accId] = {
                        accountId: accId,
                        playerName: item.playerName,
                        level: item.level,
                        goldSwept: item.totalSweptForAccount,
                        goldDestination,
                        deletedAt: now,
                        witaDeletedAt: formatWitaTimestamp(now),
                        deletedBy: authCheck.actor,
                        reason
                    };
                    deletedDoc.archives[accId] = snapshot;

                    deleteOps.push(edgeDeleteKey(`player:${accId}`, ctx));
                    deleteOps.push(edgeDeleteKey(`presence:${accId}`, ctx));
                    deleteOps.push(edgeDeleteKey(`friends:${accId}`, ctx));
                    deleteOps.push(edgeDeleteKey(`chat:admin:${accId}`, ctx));
                    if (isValidPlayerKey(item.activeKey)) {
                        deleteOps.push(edgeDeleteKey(`pkey:${item.activeKey}`, ctx));
                    }
                    giftSnapshots.forEach((g) => deleteOps.push(edgeDeleteKey(g.key, ctx)));
                    accInboxKeys.forEach((ik) => deleteOps.push(edgeDeleteKey(ik, ctx)));

                    UNIQUE_TICKET_RANKS.forEach((rk) => {
                        if (tickets[rk] && tickets[rk].holderId === accId) {
                            tickets[rk] = {
                                ...tickets[rk],
                                holderId: null,
                                holderName: 'Admin ALTA',
                                lockedToId: null,
                                assignedAt: null,
                                expiresAt: null
                            };
                            ticketsModified = true;
                        }
                    });
                }

                // Cap stored backup archives to latest 80 to keep Edge JSON compact while tombstones stay permanently
                const archiveKeys = Object.keys(deletedDoc.archives);
                if (archiveKeys.length > 80) {
                    archiveKeys
                        .sort((a, b) => (Number(deletedDoc.archives[a].deletedAt) || 0) - (Number(deletedDoc.archives[b].deletedAt) || 0))
                        .slice(0, archiveKeys.length - 80)
                        .forEach((oldKey) => { delete deletedDoc.archives[oldKey]; });
                }

                vault.updatedAt = now;
                vault.vaultSigV18 = await signVaultStateV18(env, vault);
                recordDoubleEntryMutation(vault, {
                    txId: extractRequestTxId(request, body) || makeMsgId('DELACC'),
                    type: eligible.length > 1 ? 'BULK_DELETE_ACCOUNTS' : 'DELETE_ACCOUNT',
                    source: `deleted_players(${eligible.map((e) => e.accountId).join(',').slice(0, 36)})`,
                    destination: destKey,
                    amount: totalCombinedSweep,
                    actor: authCheck.actor,
                    accountId: eligible.length === 1 ? eligible[0].accountId : '',
                    note: `Hapus ${eligible.length} akun · ${totalCombinedSweep.toLocaleString('id-ID')} G → ${destKey} · ${reason}`
                }, now);

                const writes = [
                    ...deleteOps,
                    saveDeletedAccountsDoc(deletedDoc, ctx),
                    edgePutJson(VAULT_KEY, vault, { expirationTtl: 86400 }, ctx)
                ];
                if (ticketsModified) {
                    writes.push(edgePutJson(UNIQUE_TICKETS_KEY, tickets, { expirationTtl: 86400 }, ctx));
                }
                await Promise.all(writes);
                await purgeEcosystemEdgeCache();

                const { block } = await appendChainBlock(env, {
                    action: eligible.length > 1 ? 'BULK_DELETE_ACCOUNTS' : 'DELETE_ACCOUNT',
                    actor: authCheck.actor,
                    summaryPublic: `Hapus ${eligible.length} akun user · Sweep ${totalCombinedSweep.toLocaleString('id-ID')} G → ${goldDestination}`,
                    secretPayload: {
                        deletedAccountIds: eligible.map((e) => e.accountId),
                        goldDestination,
                        totalGoldSwept: totalCombinedSweep,
                        limitedStockReturns,
                        reason,
                        vaultSigV18: vault.vaultSigV18
                    }
                }, ctx);

                return jsonResponse({
                    ok: true,
                    deletedCount: eligible.length,
                    blockedCount: blocked.length,
                    deleted: eligible.map(({ _docs, ...rest }) => rest),
                    blocked,
                    goldDestination,
                    totalGoldSwept: totalCombinedSweep,
                    limitedStockReturns,
                    backups,
                    vault,
                    chainBlock: { index: block.index, hash: block.hash, wita: block.wita },
                    witaNow: formatWitaTimestamp(now),
                    serverTime: now
                }, 200);
            }

            if (path === '/admin/player/adjust-rank' && request.method === 'POST') {
                if (!checkAdminAuthIfConfigured(request, env, 'config:rank')) {
                    return jsonResponse({ ok: false, error: 'Unauthorized rank adjust.' }, 401);
                }
                const body = await request.json().catch(() => null);
                const accountId = normalizeAccountId(body && body.accountId);
                if (!isValidAccountId(accountId)) {
                    return jsonResponse({ ok: false, error: 'accountId tidak valid.' }, 400);
                }
                const rankCode = String((body && body.rankCode) || 'F').trim().toUpperCase().slice(0, 12);
                const rankStars = Math.max(0, Math.min(99, parseInt(body && body.rankStars, 10) || 0));
                const now = Date.now();
                const eco = await loadNormalizedEcosystem(ctx);
                const tier = eco.rankConfig.tiers.find((t) => t.code === rankCode);
                if (!tier) {
                    return jsonResponse({ ok: false, error: `Rank ${rankCode} tidak ditemukan di ekosistem.` }, 400);
                }
                const pKey = `player:${accountId}`;
                const pDoc = (await edgeGetJson(pKey).catch(() => null)) || { accountId };
                const patch = {
                    patchId: makeMsgId('RP'),
                    rankCode: tier.code,
                    rankStars,
                    patchedAt: now
                };
                pDoc.rankCode = tier.code;
                pDoc.rankStars = rankStars;
                pDoc.rankPatch = patch;
                pDoc.updatedAt = now;
                if (pDoc.saveData && pDoc.saveData.player) {
                    pDoc.saveData.player.rankCode = tier.code;
                    pDoc.saveData.player.rankStars = rankStars;
                }
                await edgePutJson(pKey, pDoc, { expirationTtl: 86400 }, ctx);
                return jsonResponse({ ok: true, accountId, rankCode: tier.code, rankStars, rankPatch: patch, serverTime: now }, 200);
            }

            /* ================================================================
               MASTER KEY AUTHENTICATION (SHA-256 + STATELESS HMAC V16 + 15M LOCKOUT)
               ================================================================ */
            if ((path === '/admin/master/status' || path === '/api/master/status') && request.method === 'GET') {
                const now = Date.now();
                const [sec, sesVal, lock] = await Promise.all([
                    edgeGetJson(MASTER_SECURITY_KEY).catch(() => null),
                    validateMasterSessionToken(request, env, now),
                    getMasterLockoutState(request, now)
                ]);
                const hasEnvSecret = Boolean(env && env.ALTA_MASTER_SECRET);
                const remainingLockoutMs = lock.lockedUntil > now ? (lock.lockedUntil - now) : 0;
                return jsonResponse({
                    ok: true,
                    kvOps: 0,
                    configured: Boolean((sec && sec.hash && sec.salt) || hasEnvSecret),
                    version: (sec && Number(sec.version)) || 1,
                    updatedAt: (sec && Number(sec.updatedAt)) || 0,
                    sessionValid: Boolean(sesVal && sesVal.valid),
                    sessionExpiresAt: (sesVal && sesVal.valid) ? (Number(sesVal.expiresAt) || (now + MASTER_SESSION_TTL_MS)) : 0,
                    locked: remainingLockoutMs > 0,
                    remainingLockoutMs,
                    serverTime: now
                }, 200);
            }

            if ((path === '/admin/master/setup' || path === '/api/master/setup') && request.method === 'POST') {
                if (!checkAdminAuthIfConfigured(request, env, MASTER_SECURITY_KEY)) {
                    return jsonResponse({ ok: false, error: 'Unauthorized Master Key setup.' }, 401);
                }
                const body = await request.json().catch(() => null);
                const rawKey = String((body && body.masterKey) || '').trim();
                if (rawKey.length < 8) {
                    return jsonResponse({ ok: false, error: 'Kunci Master minimal 8 karakter (disarankan ALTA-MASTER-XXXX).' }, 400);
                }
                const now = Date.now();
                const existing = await edgeGetJson(MASTER_SECURITY_KEY).catch(() => null);
                if (existing && existing.hash && !body.confirmOverwrite) {
                    return jsonResponse({ ok: false, error: 'Kunci Master sudah terpasang. Gunakan fitur Rotasi / Konfirmasi Timpa.' }, 409);
                }
                const salt = randomHex(16);
                const hash = await sha256Hex(`${salt}:${rawKey}`);
                const version = ((existing && Number(existing.version)) || 0) + 1;
                const secDoc = {
                    algo: 'SHA-256',
                    version,
                    salt,
                    hash,
                    sessions: [],
                    createdAt: (existing && existing.createdAt) || now,
                    updatedAt: now
                };
                await edgePutJson(MASTER_SECURITY_KEY, secDoc, { expirationTtl: 2592000 }, ctx);
                const sessionToken = await issueStatelessMasterToken(env, now);
                const expiresAt = now + MASTER_SESSION_TTL_MS;
                return jsonResponse({
                    ok: true,
                    configured: true,
                    version,
                    masterSessionToken: sessionToken,
                    sessionToken,
                    expiresAt,
                    updatedAt: now
                }, 200);
            }

            if ((path === '/admin/master/verify' || path === '/api/master/verify' || path === '/api/master/unlock') && request.method === 'POST') {
                const now = Date.now();
                const lock = await getMasterLockoutState(request, now);
                if (lock.lockedUntil > now) {
                    const retryAfterSec = Math.max(1, Math.ceil((lock.lockedUntil - now) / 1000));
                    return jsonResponse({
                        ok: false,
                        locked: true,
                        lockedOut: true,
                        remainingLockoutMs: lock.lockedUntil - now,
                        retryAfterSec,
                        error: `Terlalu banyak percobaan salah. Terkunci selama ${Math.ceil(retryAfterSec / 60)} menit.`
                    }, 429);
                }
                const body = await request.json().catch(() => null);
                const rawKey = String((body && body.masterKey) || '').trim();
                const sec = await edgeGetJson(MASTER_SECURITY_KEY).catch(() => null);
                const envSecret = (env && env.ALTA_MASTER_SECRET) ? String(env.ALTA_MASTER_SECRET).trim() : '';
                if ((!sec || !sec.hash || !sec.salt) && !envSecret) {
                    return jsonResponse({ ok: false, notConfigured: true, error: 'Kunci Master belum diatur di panel Admin.' }, 404);
                }
                let matched = false;
                if (sec && sec.hash && sec.salt) {
                    const candidateHash = await sha256Hex(`${sec.salt}:${rawKey}`);
                    matched = safeTimingEqualHex(candidateHash, sec.hash);
                }
                if (!matched && envSecret) {
                    matched = safeTimingEqualHex(await sha256Hex(rawKey), await sha256Hex(envSecret));
                }
                if (!matched) {
                    const nextFails = lock.fails + 1;
                    const lockedUntil = nextFails >= MASTER_LOCKOUT_MAX_FAILS ? (now + MASTER_LOCKOUT_MS) : 0;
                    await setMasterLockoutState(request, { fails: nextFails, lockedUntil });
                    const remaining = Math.max(0, MASTER_LOCKOUT_MAX_FAILS - nextFails);
                    return jsonResponse({
                        ok: false,
                        locked: Boolean(lockedUntil),
                        lockedOut: Boolean(lockedUntil),
                        remainingLockoutMs: lockedUntil ? (lockedUntil - now) : 0,
                        remainingAttempts: remaining,
                        error: lockedUntil
                            ? 'Kunci Master salah 5x! Akses terkunci 15 menit.'
                            : `Kunci Master salah. Sisa percobaan: ${remaining}x.`
                    }, lockedUntil ? 429 : 403);
                }

                await setMasterLockoutState(request, { fails: 0, lockedUntil: 0 });
                const sessionToken = await issueStatelessMasterToken(env, now);
                const expiresAt = now + MASTER_SESSION_TTL_MS;
                return jsonResponse({
                    ok: true,
                    version: (sec && Number(sec.version)) || 1,
                    masterSessionToken: sessionToken,
                    sessionToken,
                    expiresAt,
                    serverTime: now
                }, 200);
            }

            if ((path === '/admin/master/rotate' || path === '/api/master/rotate') && request.method === 'POST') {
                const now = Date.now();
                const mVal = await validateMasterSessionToken(request, env, now);
                if (!checkAdminAuthIfConfigured(request, env, MASTER_SECURITY_KEY) && !mVal.valid) {
                    return jsonResponse({ ok: false, error: 'Unauthorized Master Key rotation.' }, 401);
                }
                const body = await request.json().catch(() => null);
                const rawKey = String((body && body.newMasterKey) || '').trim();
                const curKey = String((body && body.currentMasterKey) || '').trim();
                if (rawKey.length < 8) {
                    return jsonResponse({ ok: false, error: 'Kunci Master baru minimal 8 karakter.' }, 400);
                }
                const existing = await edgeGetJson(MASTER_SECURITY_KEY).catch(() => null);
                if (curKey && existing && existing.hash && existing.salt) {
                    const curHash = await sha256Hex(`${existing.salt}:${curKey}`);
                    if (!safeTimingEqualHex(curHash, existing.hash)) {
                        return jsonResponse({ ok: false, error: 'Kunci Master lama tidak cocok.' }, 403);
                    }
                }
                const salt = randomHex(16);
                const hash = await sha256Hex(`${salt}:${rawKey}`);
                const version = ((existing && Number(existing.version)) || 1) + 1;
                const secDoc = {
                    algo: 'SHA-256',
                    version,
                    salt,
                    hash,
                    sessions: [],
                    createdAt: (existing && existing.createdAt) || now,
                    updatedAt: now
                };
                await edgePutJson(MASTER_SECURITY_KEY, secDoc, { expirationTtl: 2592000 }, ctx);
                const sessionToken = await issueStatelessMasterToken(env, now);
                const expiresAt = now + MASTER_SESSION_TTL_MS;
                return jsonResponse({
                    ok: true,
                    rotated: true,
                    version,
                    masterSessionToken: sessionToken,
                    sessionToken,
                    expiresAt,
                    updatedAt: now
                }, 200);
            }

            if ((path === '/admin/master/logout' || path === '/api/master/logout') && request.method === 'POST') {
                const now = Date.now();
                const mVal = await validateMasterSessionToken(request, env, now);
                if (mVal.valid && mVal.sec && mVal.tokenHash) {
                    mVal.sec.sessions = (mVal.sec.sessions || []).filter((s) => s && !safeTimingEqualHex(s.tokenHash, mVal.tokenHash));
                    await edgePutJson(MASTER_SECURITY_KEY, mVal.sec, { expirationTtl: 2592000 }, ctx);
                }
                return jsonResponse({ ok: true, loggedOut: true, serverTime: now }, 200, {
                    'Set-Cookie': clearAlta3FASessionCookie()
                });
            }

            /* ================================================================
               UNIFIED 3-LAYER ADMIN AUTH ROUTES (/admin/master/3fa/*)
               Layer 1: Master Key (ADMIN_SECRET / ALTA_MASTER_SECRET / Edge Hash)
               Layer 2: File .alta-key (PBKDF2-SHA256 + AES-256-GCM Seal)
               Layer 3: Sidik Jari Perangkat (WebAuthn ES256 / ID-Bound Fallback)
               ================================================================ */
            if ((path === '/admin/master/3fa/status' || path === '/api/master/3fa/status') && (request.method === 'GET' || request.method === 'POST')) {
                const now = Date.now();
                const rpId = getAlta3FARpId(env, request);
                const [sec, sesVal, lock, chal] = await Promise.all([
                    edgeGetJson(MASTER_SECURITY_KEY).catch(() => null),
                    validateMasterSessionToken(request, env, now),
                    getMasterLockoutState(request, now),
                    issueAlta3FAChallenge(env, rpId, now)
                ]);
                const configured = Boolean(
                    (env && (env.ADMIN_SECRET || env.ADMIN_TOKEN || env.ALTA_MASTER_SECRET))
                    || (sec && sec.hash && sec.salt)
                );
                const remainingLockoutMs = lock.lockedUntil > now ? (lock.lockedUntil - now) : 0;
                return jsonResponse({
                    ok: true,
                    kvOps: 0,
                    stateless: true,
                    configured,
                    pinnedInEnv: Boolean(env && env.ALTA_3FA_KEY_HASH && env.ALTA_3FA_KEY_SALT && env.ALTA_3FA_FP_HASH),
                    epoch: getAlta3FAEpoch(env),
                    rpId,
                    hasValidSession: Boolean(sesVal && sesVal.valid),
                    sessionValid: Boolean(sesVal && sesVal.valid),
                    sessionVia: (sesVal && sesVal.valid) ? (sesVal.via || 'token') : null,
                    session: (sesVal && sesVal.valid) ? {
                        label: (sesVal.session && sesVal.session.label) || 'Admin',
                        mode: (sesVal.session && sesVal.session.mode) || (sesVal.is3FA ? '3fa' : 'master-v16'),
                        is3FA: Boolean(sesVal.is3FA),
                        epoch: (sesVal.session && sesVal.session.epoch) || getAlta3FAEpoch(env),
                        iat: (sesVal.session && sesVal.session.iat) || 0,
                        exp: Number(sesVal.expiresAt) || 0
                    } : null,
                    locked: remainingLockoutMs > 0,
                    remainingLockoutMs,
                    challenge: chal.challenge,
                    challengeToken: chal.challengeToken,
                    challengeExpiresIn: chal.expiresIn,
                    layers: {
                        masterKey: configured ? 'active' : 'not_configured',
                        keyFile: 'pbkdf2-sha256 + aes-256-gcm-seal',
                        fingerprint: 'webauthn-es256 (id-bound fallback)'
                    },
                    serverTime: now
                }, 200);
            }

            if ((path === '/admin/master/3fa/setup' || path === '/api/master/3fa/setup') && request.method === 'POST') {
                const now = Date.now();
                const lock = await getMasterLockoutState(request, now);
                if (lock.lockedUntil > now) {
                    const retryAfterSec = Math.max(1, Math.ceil((lock.lockedUntil - now) / 1000));
                    return jsonResponse({
                        ok: false,
                        locked: true,
                        remainingLockoutMs: lock.lockedUntil - now,
                        retryAfterSec,
                        error: `Terlalu banyak percobaan salah. Tunggu ${Math.ceil(retryAfterSec / 60)} menit.`
                    }, 429);
                }
                const body = await request.json().catch(() => null);
                if (!body || typeof body !== 'object') {
                    return jsonResponse({ ok: false, error: 'Body JSON tidak valid.' }, 400);
                }
                const rawMasterKey = String(
                    body.masterKey || request.headers.get('X-Admin-Key') || request.headers.get('X-Alta-Master-Key') || ''
                ).trim();
                const mkCheck = await verifyAlta3FAMasterKey(env, rawMasterKey);
                if (!mkCheck.configured) {
                    return jsonResponse({ ok: false, notConfigured: true, error: mkCheck.error }, 404);
                }
                if (!mkCheck.ok) {
                    const nextFails = lock.fails + 1;
                    const lockedUntil = nextFails >= MASTER_LOCKOUT_MAX_FAILS ? (now + MASTER_LOCKOUT_MS) : 0;
                    await setMasterLockoutState(request, { fails: nextFails, lockedUntil });
                    return jsonResponse({
                        ok: false,
                        layer: 1,
                        locked: Boolean(lockedUntil),
                        error: lockedUntil ? 'Master Key salah 5x! Terkunci 15 menit.' : mkCheck.error
                    }, lockedUntil ? 429 : 401);
                }

                let keyFileSecret = String(body.keyFileSecret || '').trim();
                if (!keyFileSecret && body.autoGenerate !== false) {
                    keyFileSecret = randomAltaB64Url(32);
                }
                if (keyFileSecret.length < 16) {
                    return jsonResponse({ ok: false, layer: 2, error: 'keyFileSecret minimal 16 karakter.' }, 400);
                }
                const fingerprintId = String(body.fingerprintId || '').trim();
                if (fingerprintId.length < 8) {
                    return jsonResponse({ ok: false, layer: 3, error: 'fingerprintId (WebAuthn credential ID) wajib diisi.' }, 400);
                }

                const publicKeySpki = body.publicKeySpki ? String(body.publicKeySpki).trim() : null;
                const label = String(body.label || 'HP-Android-Utama').trim().slice(0, 48);
                const rpId = getAlta3FARpId(env, request);
                const pepper = getVaultSecretMaterial(env);
                const epoch = getAlta3FAEpoch(env);
                const salt = randomAltaB64Url(16);
                const keyHash = await pbkdf2Alta3FAHash(keyFileSecret, salt, pepper);
                const fpHash = await sha256B64UrlAlta(`${pepper}:${fingerprintId}`);
                const createdAt = new Date(now).toISOString();

                const serverSeal = await aesEncryptAlta3FAJson(env, 'alta-key-seal-v2', {
                    v: 2,
                    epoch,
                    rpId,
                    label,
                    salt,
                    keyHash,
                    fpHash,
                    publicKeySpki,
                    createdAt
                });

                const keyFile = {
                    format: 'ALTA_KEY_V2',
                    system: 'SISTEM_ALTA',
                    label,
                    rpId,
                    epoch,
                    createdAt,
                    credentialId: fingerprintId,
                    keyFileSecret,
                    kdf: { algo: 'PBKDF2-SHA256', iterations: ALTA_3FA_PBKDF2_ITERATIONS, salt },
                    hasEs256Key: Boolean(publicKeySpki),
                    serverSeal
                };

                await setMasterLockoutState(request, { fails: 0, lockedUntil: 0 });
                const rememberMe = body.rememberMe !== false;
                let sessionInfo = null;
                const extraHeaders = {};
                if (body.autoLogin !== false) {
                    const mode = publicKeySpki ? '3fa-webauthn-es256' : '3fa-id-bound';
                    sessionInfo = await issueAlta3FASessionToken(env, { label, mode, rememberMe }, now);
                    extraHeaders['Set-Cookie'] = buildAlta3FASessionCookie(sessionInfo.token, sessionInfo.ttlSeconds);
                }

                return jsonResponse({
                    ok: true,
                    kvOps: 0,
                    message: 'Setup 3 lapis berhasil. Simpan file sistem-alta-admin.alta-key di tempat aman!',
                    keyFileName: 'sistem-alta-admin.alta-key',
                    keyFile,
                    verificationMode: publicKeySpki ? 'webauthn-es256' : 'id-bound',
                    sessionToken: sessionInfo ? sessionInfo.token : null,
                    masterSessionToken: sessionInfo ? sessionInfo.token : null,
                    expiresAt: sessionInfo ? sessionInfo.expiresAt : null,
                    ttlSeconds: sessionInfo ? sessionInfo.ttlSeconds : null,
                    serverTime: now
                }, 200, extraHeaders);
            }

            if ((path === '/admin/master/3fa/verify' || path === '/api/master/3fa/verify') && request.method === 'POST') {
                const now = Date.now();
                const lock = await getMasterLockoutState(request, now);
                if (lock.lockedUntil > now) {
                    const retryAfterSec = Math.max(1, Math.ceil((lock.lockedUntil - now) / 1000));
                    return jsonResponse({
                        ok: false,
                        locked: true,
                        lockedOut: true,
                        remainingLockoutMs: lock.lockedUntil - now,
                        retryAfterSec,
                        error: `Terlalu banyak percobaan salah. Terkunci selama ${Math.ceil(retryAfterSec / 60)} menit.`
                    }, 429);
                }
                const body = await request.json().catch(() => null);
                if (!body || typeof body !== 'object') {
                    return jsonResponse({ ok: false, error: 'Body JSON tidak valid.' }, 400);
                }

                const keyFileObj = (body.keyFile && typeof body.keyFile === 'object') ? body.keyFile : null;
                const rawMasterKey = String(
                    body.masterKey || request.headers.get('X-Admin-Key') || request.headers.get('X-Alta-Master-Key') || ''
                ).trim();
                const keyFileSecret = String(body.keyFileSecret || (keyFileObj && keyFileObj.keyFileSecret) || '').trim();
                const serverSeal = String(body.serverSeal || (keyFileObj && keyFileObj.serverSeal) || '').trim();
                const fingerprintId = String(body.fingerprintId || (body.webauthnAssertion && body.webauthnAssertion.id) || '').trim();
                const rememberMe = body.rememberMe !== false;

                const registerFail = async (layer, msg, status = 401) => {
                    const nextFails = lock.fails + 1;
                    const lockedUntil = nextFails >= MASTER_LOCKOUT_MAX_FAILS ? (now + MASTER_LOCKOUT_MS) : 0;
                    await setMasterLockoutState(request, { fails: nextFails, lockedUntil });
                    const remaining = Math.max(0, MASTER_LOCKOUT_MAX_FAILS - nextFails);
                    return jsonResponse({
                        ok: false,
                        layer,
                        locked: Boolean(lockedUntil),
                        remainingAttempts: remaining,
                        error: lockedUntil ? 'Percobaan gagal 5x! Akses terkunci 15 menit.' : `${msg} (sisa ${remaining}x)`
                    }, lockedUntil ? 429 : status);
                };

                // Lapis 1: Master Key
                const mkCheck = await verifyAlta3FAMasterKey(env, rawMasterKey);
                if (!mkCheck.configured) {
                    return jsonResponse({ ok: false, notConfigured: true, error: mkCheck.error }, 404);
                }
                if (!mkCheck.ok) {
                    return registerFail(1, mkCheck.error, 401);
                }

                // Lapis 2: File Kunci .alta-key (PBKDF2-SHA256 + AES-256-GCM Seal)
                let sealData = null;
                if (serverSeal) {
                    sealData = await aesDecryptAlta3FAJson(env, 'alta-key-seal-v2', serverSeal);
                    if (!sealData || sealData.v !== 2) {
                        return registerFail(2, 'Lapis 2 gagal: segel file .alta-key tidak sah atau dimodifikasi.', 401);
                    }
                    if (String(sealData.epoch || '') !== getAlta3FAEpoch(env)) {
                        return jsonResponse({ ok: false, layer: 2, error: 'File .alta-key ini sudah dicabut (epoch lama). Setup ulang.' }, 401);
                    }
                } else if (env && env.ALTA_3FA_KEY_HASH && env.ALTA_3FA_KEY_SALT && env.ALTA_3FA_FP_HASH) {
                    sealData = {
                        v: 2,
                        epoch: getAlta3FAEpoch(env),
                        rpId: getAlta3FARpId(env, request),
                        label: 'env-pinned-admin',
                        salt: String(env.ALTA_3FA_KEY_SALT),
                        keyHash: String(env.ALTA_3FA_KEY_HASH),
                        fpHash: String(env.ALTA_3FA_FP_HASH),
                        publicKeySpki: env.ALTA_3FA_PUBLIC_KEY_SPKI ? String(env.ALTA_3FA_PUBLIC_KEY_SPKI) : null
                    };
                } else {
                    return jsonResponse({ ok: false, layer: 2, error: 'Lapis 2 gagal: pilih file .alta-key yang valid.' }, 400);
                }

                if (keyFileSecret.length < 16) {
                    return registerFail(2, 'Lapis 2 gagal: keyFileSecret kosong atau terlalu pendek.', 401);
                }
                const pepper = getVaultSecretMaterial(env);
                const derivedKeyHash = await pbkdf2Alta3FAHash(keyFileSecret, sealData.salt, pepper);
                if (!safeTimingEqualHex(derivedKeyHash, sealData.keyHash)) {
                    return registerFail(2, 'Lapis 2 gagal: isi kunci .alta-key tidak cocok.', 401);
                }

                // Lapis 3: Sidik Jari Perangkat (WebAuthn ES256 / ID-Bound)
                if (!fingerprintId) {
                    return registerFail(3, 'Lapis 3 gagal: fingerprintId tidak dikirim.', 401);
                }
                const fpHash = await sha256B64UrlAlta(`${pepper}:${fingerprintId}`);
                if (!safeTimingEqualHex(fpHash, sealData.fpHash)) {
                    return registerFail(3, 'Lapis 3 gagal: sidik jari tidak cocok dengan file .alta-key.', 401);
                }

                let verificationMode = 'id-bound';
                if (sealData.publicKeySpki) {
                    const chalData = await verifyAlta3FACompactToken(env, 'ACHA_', 'webauthn-chal-v2', body.challengeToken, now);
                    if (!chalData || !chalData.c || !chalData.rp) {
                        return jsonResponse({ ok: false, layer: 3, error: 'Challenge WebAuthn kedaluwarsa. Muat ulang lalu coba lagi.' }, 401);
                    }
                    const waCheck = await verifyAlta3FAWebAuthnAssertion({
                        assertion: body.webauthnAssertion,
                        publicKeySpkiB64Url: sealData.publicKeySpki,
                        expectedChallenge: chalData.c,
                        expectedRpId: sealData.rpId || chalData.rp,
                        env
                    });
                    if (!waCheck.ok) {
                        return registerFail(3, `Lapis 3 gagal: ${waCheck.error}`, 401);
                    }
                    verificationMode = 'webauthn-es256';
                }

                // Lolos semua 3 lapis — reset lockout & terbitkan sesi 30 hari
                await setMasterLockoutState(request, { fails: 0, lockedUntil: 0 });
                const sessionInfo = await issueAlta3FASessionToken(env, {
                    label: sealData.label || 'Admin',
                    mode: verificationMode,
                    rememberMe
                }, now);

                return jsonResponse({
                    ok: true,
                    kvOps: 0,
                    message: 'Login 3 lapis sukses!',
                    verificationMode,
                    layersPassed: ['masterKey', 'keyFile', 'fingerprint'],
                    label: sealData.label || 'Admin',
                    rememberMe,
                    sessionToken: sessionInfo.token,
                    masterSessionToken: sessionInfo.token,
                    expiresAt: sessionInfo.expiresAt,
                    ttlSeconds: sessionInfo.ttlSeconds,
                    serverTime: now
                }, 200, {
                    'Set-Cookie': buildAlta3FASessionCookie(sessionInfo.token, sessionInfo.ttlSeconds)
                });
            }

            if ((path === '/admin/master/3fa/logout' || path === '/api/master/3fa/logout') && request.method === 'POST') {
                return jsonResponse({ ok: true, loggedOut: true, serverTime: Date.now() }, 200, {
                    'Set-Cookie': clearAlta3FASessionCookie()
                });
            }

            /* ================================================================
               BUG REPORT, KUNCI BUG AUTO-HEAL & BUG AI (`logs:bug_reports` — 0 KV)
               ================================================================ */
            if (path === '/bugs/report' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accountId = normalizeAccountId(body && body.accountId);
                const message = String((body && body.message) || '').trim().slice(0, 1200);
                if (!isValidAccountId(accountId) || !message) {
                    return jsonResponse({ ok: false, error: 'accountId dan deskripsi bug wajib diisi.' }, 400);
                }
                const tombstone = await isAccountDeletedTombstone(accountId);
                if (tombstone) return buildDeletedAccountResponse(accountId, tombstone);
                const now = Date.now();
                let existing = await edgeGetJson(BUG_REPORTS_KEY).catch(() => null);
                if (!Array.isArray(existing)) {
                    const ghBugs = await fetchGitHubOriginJson('data/alta-bugs.json').catch(() => null);
                    existing = (ghBugs && Array.isArray(ghBugs.bugs)) ? ghBugs.bugs : [];
                }
                const list = Array.isArray(existing) ? existing.slice(0, 99) : [];
                const diag = (body && body.diagnostics && typeof body.diagnostics === 'object') ? body.diagnostics : {};
                const report = {
                    id: makeMsgId('BUG'),
                    accountId,
                    playerName: String((body && body.playerName) || accountId).trim().slice(0, 40) || accountId,
                    category: String((body && body.category) || 'Bug Sistem').trim().slice(0, 40),
                    message,
                    diagnostics: {
                        rankCode: String(diag.rankCode || 'F').toUpperCase(),
                        rankIcon: String(diag.rankIcon || '🪨'),
                        stars: Math.max(0, parseInt(diag.stars, 10) || 0),
                        level: Math.max(1, parseInt(diag.level, 10) || 1),
                        unlockedFloor: Math.max(1, parseInt(diag.unlockedFloor, 10) || 1),
                        gold: Math.max(0, Math.floor(Number(diag.gold) || 0)),
                        hp: Number(diag.hp) || 0,
                        mp: Number(diag.mp) || 0,
                        clientVersion: String(diag.clientVersion || 'v15.0.0').slice(0, 24),
                        recentLogs: Array.isArray(diag.recentLogs) ? diag.recentLogs.slice(0, 15).map((x) => String(x || '').slice(0, 180)) : [],
                        userAgent: String(diag.userAgent || '').slice(0, 160)
                    },
                    status: 'open',
                    resolution: '',
                    aiDiagnosticText: '',
                    createdAt: now,
                    updatedAt: now
                };
                const nextList = [report].concat(list).slice(0, 100);
                await Promise.all([
                    edgePutJson(BUG_REPORTS_KEY, nextList, { expirationTtl: 604800 }, ctx),
                    touchOnlineCache(ctx, accountId, now)
                ]);
                return jsonResponse({ ok: true, report, serverTime: now }, 200);
            }

            if (path === '/admin/bugs/list' && request.method === 'GET') {
                if (!checkAdminAuthIfConfigured(request, env, BUG_REPORTS_KEY)) {
                    return jsonResponse({ ok: false, error: 'Unauthorized bug list read.' }, 401);
                }
                let list = await edgeGetJson(BUG_REPORTS_KEY).catch(() => null);
                if (!Array.isArray(list)) {
                    const ghBugs = await fetchGitHubOriginJson('data/alta-bugs.json').catch(() => null);
                    list = (ghBugs && Array.isArray(ghBugs.bugs)) ? ghBugs.bugs : [];
                }
                const bugs = Array.isArray(list) ? list : [];
                const summary = {
                    total: bugs.length,
                    open: bugs.filter((b) => b && b.status === 'open').length,
                    resolved: bugs.filter((b) => b && b.status === 'resolved').length,
                    notBug: bugs.filter((b) => b && b.status === 'not_bug').length,
                    bugAi: bugs.filter((b) => b && b.status === 'bug_ai').length
                };
                return jsonResponse({ ok: true, bugs, summary, serverTime: Date.now() }, 200);
            }

            if (path === '/admin/bugs/auto-heal' && request.method === 'POST') {
                if (!checkAdminAuthIfConfigured(request, env, BUG_REPORTS_KEY)) {
                    return jsonResponse({ ok: false, error: 'Unauthorized bug auto-heal.' }, 401);
                }
                const body = await request.json().catch(() => ({}));
                const targetBugId = String((body && body.bugId) || 'ALL').trim();
                const now = Date.now();
                const [listRaw, eco, vault] = await Promise.all([
                    edgeGetJson(BUG_REPORTS_KEY).catch(() => null),
                    loadNormalizedEcosystem(ctx),
                    loadNormalizedVault(ctx, now)
                ]);
                const bugs = Array.isArray(listRaw) ? listRaw.slice() : [];
                const tiers = eco.rankConfig.tiers || [];
                const firstTier = tiers[0] || { code: 'F', starsRequired: 4 };

                let healedCount = 0;
                let notBugCount = 0;
                let bugAiCount = 0;

                for (let i = 0; i < bugs.length; i++) {
                    const bug = bugs[i];
                    if (!bug || (targetBugId !== 'ALL' && bug.id !== targetBugId)) continue;
                    if (targetBugId === 'ALL' && bug.status !== 'open') continue;

                    const accId = normalizeAccountId(bug.accountId);
                    const pKey = `player:${accId}`;
                    const pDoc = isValidAccountId(accId) ? await edgeGetJson(pKey).catch(() => null) : null;
                    const sd = (pDoc && pDoc.saveData && pDoc.saveData.player) ? pDoc.saveData.player : {};
                    const diag = bug.diagnostics || {};
                    const msgLower = String(bug.message || '').toLowerCase();

                    const healPatch = {};
                    const healedFields = [];
                    const curRank = String((pDoc && pDoc.rankCode) || sd.rankCode || diag.rankCode || 'F').toUpperCase();
                    const foundTier = tiers.find((t) => t.code === curRank);
                    if (!foundTier) {
                        healPatch.rankCode = firstTier.code;
                        healPatch.rankStars = 0;
                        healedFields.push(`Rank rusak "${curRank}" dipulihkan ke ${firstTier.code} (0⭐)`);
                    } else {
                        const curStars = Math.max(0, parseInt((pDoc && pDoc.rankStars !== undefined) ? pDoc.rankStars : (sd.rankStars !== undefined ? sd.rankStars : diag.stars), 10) || 0);
                        const maxStars = foundTier.starsRequired > 0 ? foundTier.starsRequired : 99;
                        if (curStars > maxStars) {
                            healPatch.rankStars = maxStars;
                            healedFields.push(`Bintang Rank ${curRank} (${curStars}⭐) dikalibrasi ke batas ${maxStars}⭐`);
                        }
                    }
                    const curFloor = parseInt((pDoc && pDoc.unlockedFloor) || sd.unlockedFloor || diag.unlockedFloor, 10) || 1;
                    if (curFloor < 1 || curFloor > 100) {
                        healPatch.unlockedFloor = Math.max(1, Math.min(100, curFloor));
                        healedFields.push(`Lantai terbuka (${curFloor}) dipulihkan ke ${healPatch.unlockedFloor}`);
                    }
                    const curGold = Number((pDoc && pDoc.gold !== undefined) ? pDoc.gold : (sd.gold !== undefined ? sd.gold : diag.gold));
                    if (!Number.isFinite(curGold) || curGold < 0 || curGold > TOTAL_UNIVERSE_GOLD) {
                        healPatch.gold = Math.max(0, Math.min(TOTAL_UNIVERSE_GOLD, Math.floor(curGold) || 0));
                        healedFields.push(`Gold tidak wajar dikalibrasi ke ${healPatch.gold}`);
                    }
                    const curHp = Number(sd.hp !== undefined ? sd.hp : diag.hp);
                    if (Number.isFinite(curHp) && curHp < 0) {
                        healPatch.hp = 1;
                        healedFields.push('HP negatif dipulihkan ke 1');
                    }

                    if (healedFields.length > 0 && pDoc && typeof pDoc === 'object') {
                        const patchObj = {
                            patchId: makeMsgId('HEAL'),
                            bugId: bug.id,
                            ...healPatch,
                            reason: healedFields.join('; '),
                            patchedAt: now
                        };
                        pDoc.autoHealPatch = patchObj;
                        if (healPatch.rankCode) pDoc.rankCode = healPatch.rankCode;
                        if (healPatch.rankStars !== undefined) pDoc.rankStars = healPatch.rankStars;
                        if (healPatch.unlockedFloor !== undefined) pDoc.unlockedFloor = healPatch.unlockedFloor;
                        if (healPatch.gold !== undefined) pDoc.gold = healPatch.gold;
                        pDoc.updatedAt = now;
                        await edgePutJson(pKey, pDoc, { expirationTtl: 86400 }, ctx);
                        bugs[i] = {
                            ...bug,
                            status: 'resolved',
                            resolution: 'auto_healed',
                            healedFields,
                            updatedAt: now
                        };
                        healedCount++;
                        continue;
                    }

                    const isNonBugText = /(fitur|request|saran|tambah|diskon|minta|hadiah|ganti nama|lupa|gimana|cara|bagaimana)/i.test(msgLower)
                        && !/(error|bug|crash|macet|stuck|freeze|hilang|kosong|putih|blank|gagal|rusak|minus|nan|undefined|null)/i.test(msgLower);
                    if (isNonBugText) {
                        bugs[i] = {
                            ...bug,
                            status: 'not_bug',
                            resolution: 'Klasifikasi Otomatis: Pertanyaan / Request User (Bukan Bug Sistem)',
                            updatedAt: now
                        };
                        notBugCount++;
                        continue;
                    }

                    const diagTxt = [
                        '=== ALTA BUG AI DIAGNOSTIC EXPORT (.TXT) ===',
                        `Bug ID         : ${bug.id}`,
                        `Waktu Laporan  : ${formatWitaTimestamp(bug.createdAt || now)}`,
                        `Akun Pelapor   : ${bug.playerName} (${bug.accountId})`,
                        `Kategori       : ${bug.category}`,
                        `Client Version : ${diag.clientVersion || eco.gameVersion}`,
                        `Rank & Stars   : ${diag.rankIcon || '🪨'} Rank ${diag.rankCode || 'F'} (${diag.stars || 0}⭐)`,
                        `Level / Lantai : Lv.${diag.level || 1} / Lantai ${diag.unlockedFloor || 1}`,
                        `Gold Player    : ${Number(diag.gold || 0).toLocaleString('id-ID')} Gold`,
                        `Kas Menara     : ${vault.towerPoolGold.toLocaleString('id-ID')} Gold`,
                        `Brankas Admin  : ${vault.adminVaultGold.toLocaleString('id-ID')} Gold`,
                        `User-Agent     : ${diag.userAgent || '-'}`,
                        '',
                        '--- DESKRIPSI MASALAH USER ---',
                        bug.message,
                        '',
                        '--- LOG TERAKHIR GAME ---',
                        ...(Array.isArray(diag.recentLogs) && diag.recentLogs.length ? diag.recentLogs : ['(tidak ada log terlampir)']),
                        '',
                        '--- INSTRUKSI ANALISIS AI ---',
                        'Analisa akar masalah pada index.html / admin.html / kuis.html / worker.js berdasarkan gejala dan snapshot state di atas, lalu berikan patch yang aman tanpa merusak segel ALTA-VAULT.'
                    ].join('\n');

                    bugs[i] = {
                        ...bug,
                        status: 'bug_ai',
                        resolution: 'Dieskalasi ke Bug AI (.txt) untuk audit kode lebih lanjut.',
                        aiDiagnosticText: diagTxt,
                        updatedAt: now
                    };
                    bugAiCount++;
                }

                await edgePutJson(BUG_REPORTS_KEY, bugs, { expirationTtl: 604800 }, ctx);
                return jsonResponse({
                    ok: true,
                    healedCount,
                    notBugCount,
                    bugAiCount,
                    bugs,
                    serverTime: now
                }, 200);
            }

            if (path === '/admin/bugs/update' && request.method === 'POST') {
                if (!checkAdminAuthIfConfigured(request, env, BUG_REPORTS_KEY)) {
                    return jsonResponse({ ok: false, error: 'Unauthorized bug update.' }, 401);
                }
                const body = await request.json().catch(() => null);
                const bugId = String((body && body.bugId) || '').trim();
                const status = String((body && body.status) || '').trim();
                if (!bugId || !['open', 'resolved', 'not_bug', 'bug_ai'].includes(status)) {
                    return jsonResponse({ ok: false, error: 'bugId dan status valid wajib diisi.' }, 400);
                }
                const now = Date.now();
                const listRaw = await edgeGetJson(BUG_REPORTS_KEY).catch(() => null);
                const bugs = Array.isArray(listRaw) ? listRaw.slice() : [];
                const idx = bugs.findIndex((b) => b && b.id === bugId);
                if (idx < 0) return jsonResponse({ ok: false, error: 'Laporan bug tidak ditemukan.' }, 404);
                bugs[idx] = {
                    ...bugs[idx],
                    status,
                    resolution: body.resolution !== undefined ? String(body.resolution).slice(0, 240) : bugs[idx].resolution,
                    updatedAt: now
                };
                await edgePutJson(BUG_REPORTS_KEY, bugs, { expirationTtl: 604800 }, ctx);
                return jsonResponse({ ok: true, bug: bugs[idx], bugs, serverTime: now }, 200);
            }

            /* ================================================================
               ADMIN FAST BOOTSTRAP (1x PARALLEL CALL — 0 KV)
               ================================================================ */
            if (path === '/api/admin/bootstrap' && request.method === 'GET') {
                const now = Date.now();
                const mVal = await validateMasterSessionToken(request, env, now);
                if (!checkAdminAuthIfConfigured(request, env, 'config:bootstrap') && !mVal.valid) {
                    return jsonResponse({ ok: false, error: 'Unauthorized admin bootstrap.' }, 401);
                }
                const [
                    onlineCount,
                    vault,
                    eco,
                    ticketRes,
                    bugsRaw,
                    masterSec,
                    adminProfileRaw,
                    gdConfig,
                    catDrivePtr,
                    multiAudit,
                    chatKeys,
                    chainDoc,
                    deletedDoc,
                    protectedSet
                ] = await Promise.all([
                    getOnlinePlayerCount(now),
                    loadNormalizedVault(ctx, now),
                    loadNormalizedEcosystem(ctx),
                    getUniqueTicketsWithSweep(now, ctx),
                    edgeGetJson(BUG_REPORTS_KEY).catch(() => null),
                    edgeGetJson(MASTER_SECURITY_KEY).catch(() => null),
                    edgeGetJson('config:admin_profile').catch(() => null),
                    edgeGetJson('config:google_drive').catch(() => null),
                    getCatalogDrivePointerCached(request, ctx).catch(() => null),
                    computeMultiPostEconomyAudit(ctx, now),
                    edgeListKeys('chat:admin:').catch(() => []),
                    loadChainDoc(env).catch(() => null),
                    loadDeletedAccountsDoc(),
                    loadProtectedAccountsSet()
                ]);

                const bugs = Array.isArray(bugsRaw) ? bugsRaw : [];
                const driftForensics = analyzeEconomyDriftForensics(multiAudit, eco, bugs);
                let unreadInbox = 0;
                let openRequests = 0;
                await Promise.all(chatKeys.map(async (k) => {
                    const doc = await edgeGetJson(k).catch(() => null);
                    if (!doc || typeof doc !== 'object') return;
                    unreadInbox += Math.max(0, parseInt(doc.unreadForAdmin, 10) || 0);
                    const reqs = Array.isArray(doc.requests) ? doc.requests : [];
                    openRequests += reqs.filter((r) => r && (r.status === 'pending' || r.status === 'processing')).length;
                }));

                return jsonResponse({
                    ok: true,
                    kvOps: 0,
                    onlineCount,
                    vault: multiAudit.vault,
                    totalPlayerGold: multiAudit.posts.totalPlayerGold,
                    economyAudit: {
                        totalUniverseGold: multiAudit.totalUniverseGold,
                        accountedSum: multiAudit.accountedSum,
                        drift: multiAudit.drift,
                        universeDelta: multiAudit.universeDelta,
                        isBalanced: multiAudit.isBalanced,
                        statusLabel: multiAudit.statusLabel,
                        posts: multiAudit.posts,
                        counts: multiAudit.counts,
                        driftForensics
                    },
                    ecosystem: eco,
                    tickets: ticketRes.tickets,
                    bugs,
                    bugsSummary: {
                        total: bugs.length,
                        open: bugs.filter((b) => b && b.status === 'open').length,
                        resolved: bugs.filter((b) => b && b.status === 'resolved').length,
                        notBug: bugs.filter((b) => b && b.status === 'not_bug').length,
                        bugAi: bugs.filter((b) => b && b.status === 'bug_ai').length
                    },
                    masterStatus: {
                        configured: Boolean((masterSec && masterSec.hash && masterSec.salt) || (env && env.ALTA_MASTER_SECRET)),
                        updatedAt: (masterSec && Number(masterSec.updatedAt)) || 0
                    },
                    chainHead: chainDoc ? { headIndex: chainDoc.headIndex, headHash: chainDoc.headHash, version: chainDoc.version } : null,
                    adminProfile: computeAdminProfile(adminProfileRaw, now),
                    googleDrive: gdConfig || null,
                    catalogDrive: catDrivePtr || null,
                    inboxSummary: { unreadInbox, openRequests, totalThreads: chatKeys.length },
                    players: multiAudit.players,
                    deletedAccounts: Object.values(deletedDoc.accounts || {}).sort((a, b) => (Number(b.deletedAt) || 0) - (Number(a.deletedAt) || 0)),
                    protectedIds: Array.from(protectedSet),
                    witaNow: formatWitaTimestamp(now),
                    serverTime: now
                }, 200);
            }

            /* ================================================================
               GENERIC EDGE STORE GET / LIST / SET / DELETE (0 KV)
               ================================================================ */
            if (path === '/get' && request.method === 'GET') {
                const key = String(url.searchParams.get('key') || '').trim();
                if (!key) {
                    return jsonResponse({ ok: false, error: 'Parameter key wajib diisi.' }, 400);
                }
                if (key === MASTER_SECURITY_KEY) {
                    return jsonResponse({ ok: false, error: 'Key terproteksi tidak dapat dibaca langsung.' }, 403);
                }
                if (key.startsWith('player:') || key.startsWith('presence:') || key.startsWith('friends:')) {
                    const accCheck = normalizeAccountId(key.split(':')[1] || '');
                    const tombstone = await isAccountDeletedTombstone(accCheck);
                    if (tombstone) return buildDeletedAccountResponse(accCheck, tombstone);
                }
                const raw = await edgeGetRaw(key);
                let extraHeaders = null;
                let extraCatVer = undefined;
                if (key === 'config:release') {
                    const ptr = await getCatalogDrivePointerCached(request, ctx).catch(() => null);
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

            if (path === '/list' && request.method === 'GET') {
                const prefix = String(url.searchParams.get('prefix') || '');
                const allKeys = await edgeListKeys(prefix);
                return jsonResponse({
                    ok: true,
                    prefix,
                    count: allKeys.length,
                    keys: allKeys
                }, 200);
            }

            if (path === '/set' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const key = body && body.key ? String(body.key).trim() : '';
                if (!key) {
                    return jsonResponse({ ok: false, error: 'Body JSON wajib berisi key.' }, 400);
                }
                if (key === MASTER_SECURITY_KEY) {
                    return jsonResponse({ ok: false, error: 'Gunakan endpoint /admin/master/setup untuk Kunci Master.' }, 403);
                }
                if (key.startsWith('player:') || key.startsWith('presence:') || key.startsWith('friends:')) {
                    const accCheck = normalizeAccountId(key.split(':')[1] || '');
                    const tombstone = await isAccountDeletedTombstone(accCheck);
                    if (tombstone) return buildDeletedAccountResponse(accCheck, tombstone);
                }
                if (!checkAdminAuthIfConfigured(request, env, key)) {
                    return jsonResponse({ ok: false, error: 'Unauthorized admin write.' }, 401);
                }

                const val = body.value;
                if (key === CATALOG_DRIVE_CONFIG_KEY && val && typeof val === 'object' && val.driveFileId && !isValidDriveFileId(String(val.driveFileId))) {
                    return jsonResponse({ ok: false, error: 'Format driveFileId Google Drive tidak valid.' }, 400);
                }

                const ttl = key.startsWith('presence:')
                    ? 86400
                    : ((Number.isFinite(Number(body.expirationTtl)) && Number(body.expirationTtl) >= 60) ? Math.floor(Number(body.expirationTtl)) : 86400);

                const now = Date.now();
                let storedVal = val === undefined ? null : val;
                if (key.startsWith('player:') && storedVal && typeof storedVal === 'object' && !Array.isArray(storedVal)) {
                    const existingPlayer = await edgeGetJson(key).catch(() => null);
                    storedVal = {
                        ...storedVal,
                        lastLoginAt: Number(storedVal.lastLoginAt || (existingPlayer && existingPlayer.lastLoginAt) || now),
                        lastActiveAt: now,
                        lastActiveWita: formatWitaTimestamp(now),
                        isProtected: storedVal.isProtected !== undefined ? Boolean(storedVal.isProtected) : Boolean(existingPlayer && existingPlayer.isProtected),
                        updatedAt: now
                    };
                }
                const piggyMeta = extractPiggybackFromSet(key, body, storedVal);
                const writeTasks = [edgePutJson(key, storedVal, { expirationTtl: ttl }, ctx)];
                if (piggyMeta) {
                    writeTasks.push(touchPresencePiggyback(piggyMeta, now, ctx));
                    writeTasks.push(touchOnlineCache(ctx, piggyMeta.accountId, now));
                }
                await Promise.all(writeTasks);
                if (key === CATALOG_DRIVE_CONFIG_KEY) {
                    await purgeCatalogEdgeCaches(request, val && val.catalogVersion ? String(val.catalogVersion) : '');
                }
                if (key === ECOSYSTEM_KEY) {
                    await purgeEcosystemEdgeCache();
                }
                return jsonResponse({ ok: true, key, saved: true, piggybackUpdated: Boolean(piggyMeta), updatedAt: now }, 200);
            }

            if (path === '/delete' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const key = body && body.key ? String(body.key).trim() : '';
                if (!key) {
                    return jsonResponse({ ok: false, error: 'Body JSON wajib berisi key.' }, 400);
                }
                if (key === MASTER_SECURITY_KEY) {
                    return jsonResponse({ ok: false, error: 'Kunci Master tidak dapat dihapus melalui /delete.' }, 403);
                }
                if (!checkAdminAuthIfConfigured(request, env, key)) {
                    return jsonResponse({ ok: false, error: 'Unauthorized admin delete.' }, 401);
                }
                await edgeDeleteKey(key, ctx);
                if (key === CATALOG_DRIVE_CONFIG_KEY) {
                    await purgeCatalogEdgeCaches(request);
                }
                if (key === ECOSYSTEM_KEY) {
                    await purgeEcosystemEdgeCache();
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
                const tombstone = await isAccountDeletedTombstone(accountId);
                if (tombstone) return buildDeletedAccountResponse(accountId, tombstone);
                const now = Date.now();
                const isOnline = !(body && body.online === false);
                const payload = {
                    accountId,
                    playerName: String((body && body.playerName) || 'Petualang').trim().slice(0, 32) || 'Petualang',
                    level: Math.max(1, Math.min(999, parseInt(body && body.level, 10) || 1)),
                    job: String((body && body.job) || 'Adventurer').trim().slice(0, 32) || 'Adventurer',
                    unlockedFloor: Math.max(1, Math.min(999, parseInt(body && body.unlockedFloor, 10) || 1)),
                    rankCode: String((body && body.rankCode) || 'F').trim().toUpperCase().slice(0, 12),
                    rankStars: Math.max(0, parseInt(body && body.rankStars, 10) || 0),
                    inRoom: isOnline ? Boolean(body && body.inRoom) : false,
                    roomId: isOnline ? String((body && body.roomId) || '').trim().slice(0, 24) : '',
                    online: isOnline,
                    lastSeen: isOnline ? now : Math.max(0, Number(body && body.lastSeen) || (now - PRESENCE_ONLINE_WINDOW_MS - 1000))
                };
                const existingP = await edgeGetJson(`player:${accountId}`).catch(() => null);
                const hbWrites = [
                    edgePutJson(`presence:${accountId}`, payload, { expirationTtl: 86400 }, ctx),
                    getCatalogDrivePointerCached(request, ctx).catch(() => null),
                    isOnline ? touchOnlineCache(ctx, accountId, now) : getOnlinePlayerCount(now)
                ];
                if (isOnline && existingP && typeof existingP === 'object') {
                    existingP.lastActiveAt = now;
                    existingP.lastActiveWita = formatWitaTimestamp(now);
                    hbWrites.push(edgePutJson(`player:${accountId}`, existingP, { expirationTtl: 86400 }, ctx));
                }
                const [, ptr, onlineCount] = await Promise.all(hbWrites);
                const catVer = ptr ? (Number(ptr.catalogVersion) || 0) : 0;
                return jsonResponse({
                    ok: true,
                    presence: payload,
                    onlineCount,
                    catalogVersion: catVer,
                    serverTime: now
                }, 200, catVer ? { 'X-Alta-Catalog-Version': String(catVer) } : null);
            }

            if (path === '/presence' && request.method === 'GET') {
                return handleBatchPresenceRead(request, ctx, url.searchParams.get('ids') || '');
            }

            if (path === '/presence/batch' && request.method === 'POST') {
                const body = await request.json().catch(() => ({}));
                const list = Array.isArray(body && body.friendIds)
                    ? body.friendIds
                    : (Array.isArray(body && body.ids) ? body.ids : []);
                return handleBatchPresenceRead(request, ctx, list);
            }

            // ---------- ADMIN PROFILE & PRESENCE ----------
            if (path === '/admin/presence' && request.method === 'GET') {
                const now = Date.now();
                const [doc, ptr] = await Promise.all([
                    edgeGetJson('config:admin_profile').catch(() => null),
                    getCatalogDrivePointerCached(request, ctx).catch(() => null)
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
                if (!checkAdminAuthIfConfigured(request, env, 'config:admin_profile')) {
                    return jsonResponse({ ok: false, error: 'Unauthorized admin write.' }, 401);
                }
                const body = await request.json().catch(() => ({}));
                const now = Date.now();
                const existing = (await edgeGetJson('config:admin_profile').catch(() => null)) || {};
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
                await edgePutJson('config:admin_profile', nextDoc, { expirationTtl: 86400 }, ctx);
                return jsonResponse({ ok: true, profile: computeAdminProfile(nextDoc, now), serverTime: now }, 200);
            }

            // ---------- DIRECT FRIEND CHAT ----------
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
                const tombstoneFrom = await isAccountDeletedTombstone(fromId);
                if (tombstoneFrom) return buildDeletedAccountResponse(fromId, tombstoneFrom);
                const tombstoneTo = await isAccountDeletedTombstone(toId);
                if (tombstoneTo) return buildDeletedAccountResponse(toId, tombstoneTo);

                const now = Date.now();
                const { key, threadId, participants } = buildFriendThreadKey(fromId, toId);
                const existing = (await edgeGetJson(key).catch(() => null)) || {};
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
                    edgePutJson(key, thread, { expirationTtl: 604800 }, ctx),
                    touchPresencePiggyback({
                        accountId: fromId,
                        playerName: msg.fromName,
                        level: msg.fromLevel,
                        job: body && body.fromJob,
                        unlockedFloor: body && body.unlockedFloor,
                        inRoom: body && body.inRoom !== undefined ? Boolean(body.inRoom) : undefined,
                        roomId: msg.roomId || undefined
                    }, now, ctx),
                    touchOnlineCache(ctx, fromId, now)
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
                const existing = (await edgeGetJson(key).catch(() => null)) || {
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
                        await edgePutJson(key, existing, { expirationTtl: 604800 }, ctx);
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
                const keys = await edgeListKeys('chat:friend:');
                const mine = keys.filter((k) => k.includes(`:${accountId}`));
                const byFriend = {};
                let totalUnread = 0;
                await Promise.all(mine.map(async (k) => {
                    const doc = await edgeGetJson(k).catch(() => null);
                    if (!doc || typeof doc !== 'object') return;
                    const count = Math.max(0, parseInt(doc.unreadBy && doc.unreadBy[accountId], 10) || 0);
                    if (count > 0 && Array.isArray(doc.participants)) {
                        const other = doc.participants.find((p) => normalizeAccountId(p) !== accountId);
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
                if (senderRole === 'admin' && !checkAdminAuthIfConfigured(request, env, 'config:admin_chat')) {
                    return jsonResponse({ ok: false, error: 'Unauthorized admin chat send.' }, 401);
                }
                if (!isValidAccountId(accountId)) {
                    return jsonResponse({ ok: false, error: 'accountId pemain tidak valid.' }, 400);
                }
                const text = String((body && body.text) || '').trim().slice(0, 800);
                if (!text) {
                    return jsonResponse({ ok: false, error: 'Pesan tidak boleh kosong.' }, 400);
                }
                const tombstone = await isAccountDeletedTombstone(accountId);
                if (tombstone) return buildDeletedAccountResponse(accountId, tombstone);

                const now = Date.now();
                const key = `chat:admin:${accountId}`;
                const existing = (await edgeGetJson(key).catch(() => null)) || {};
                const prevMsgs = Array.isArray(existing.messages) ? existing.messages : [];
                const playerName = String((body && (body.playerName || (senderRole === 'player' ? body.senderName : ''))) || existing.playerName || accountId).trim().slice(0, 32) || accountId;
                const playerLevel = Math.max(1, parseInt((body && body.playerLevel) || existing.playerLevel, 10) || 1);
                const playerJob = String((body && body.playerJob) || existing.playerJob || 'Adventurer').trim().slice(0, 32) || 'Adventurer';

                let senderName = String((body && body.senderName) || '').trim().slice(0, 36);
                if (!senderName) {
                    if (senderRole === 'admin') {
                        const prof = computeAdminProfile(await edgeGetJson('config:admin_profile').catch(() => null), now);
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
                const prevRequests = Array.isArray(existing.requests) ? existing.requests : [];
                const customMusicUnlocked = Boolean(existing.customMusicUnlocked);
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
                    customMusicUnlocked,
                    customMusicUpdatedAt: Number(existing.customMusicUpdatedAt) || 0,
                    requests: prevRequests,
                    messages: nextMsgs
                };
                const chatWrites = [edgePutJson(key, thread, { expirationTtl: 604800 }, ctx)];
                if (senderRole === 'player') {
                    chatWrites.push(touchPresencePiggyback({
                        accountId,
                        playerName,
                        level: playerLevel,
                        job: playerJob
                    }, now, ctx));
                    chatWrites.push(touchOnlineCache(ctx, accountId, now));
                }
                await Promise.all(chatWrites);
                return jsonResponse({ ok: true, thread, message: msg, piggybackUpdated: senderRole === 'player', serverTime: now }, 200);
            }

            if (path === '/chat/admin/history' && request.method === 'GET') {
                const accountId = normalizeAccountId(url.searchParams.get('accountId'));
                const viewer = url.searchParams.get('viewer') === 'admin' ? 'admin' : 'player';
                if (viewer === 'admin' && !checkAdminAuthIfConfigured(request, env, 'config:admin_chat')) {
                    return jsonResponse({ ok: false, error: 'Unauthorized admin chat read.' }, 401);
                }
                if (!isValidAccountId(accountId)) {
                    return jsonResponse({ ok: false, error: 'Parameter accountId tidak valid.' }, 400);
                }
                const markRead = url.searchParams.get('markRead') !== '0';
                const now = Date.now();
                const key = `chat:admin:${accountId}`;
                const [existingRaw, ptr, playerRaw] = await Promise.all([
                    edgeGetJson(key).catch(() => null),
                    getCatalogDrivePointerCached(request, ctx).catch(() => null),
                    edgeGetJson(`player:${accountId}`).catch(() => null)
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
                    customMusicUnlocked: false,
                    requests: [],
                    messages: []
                };
                if (!Array.isArray(existing.requests)) existing.requests = [];
                existing.customMusicUnlocked = Boolean(existing.customMusicUnlocked || (playerRaw && playerRaw.customMusicUnlocked));
                if (markRead) {
                    if (viewer === 'player' && Number(existing.unreadForPlayer) > 0) {
                        existing.unreadForPlayer = 0;
                        await edgePutJson(key, existing, { expirationTtl: 604800 }, ctx);
                    } else if (viewer === 'admin' && Number(existing.unreadForAdmin) > 0) {
                        existing.unreadForAdmin = 0;
                        await edgePutJson(key, existing, { expirationTtl: 604800 }, ctx);
                    }
                }
                const catVer = ptr ? (Number(ptr.catalogVersion) || 0) : 0;
                return jsonResponse({
                    ok: true,
                    thread: existing,
                    messages: Array.isArray(existing.messages) ? existing.messages : [],
                    requests: existing.requests,
                    customMusicUnlocked: existing.customMusicUnlocked,
                    unreadForPlayer: Math.max(0, parseInt(existing.unreadForPlayer, 10) || 0),
                    unreadForAdmin: Math.max(0, parseInt(existing.unreadForAdmin, 10) || 0),
                    catalogVersion: catVer,
                    serverTime: now
                }, 200, catVer ? { 'X-Alta-Catalog-Version': String(catVer) } : null);
            }

            if (path === '/chat/admin/threads' && request.method === 'GET') {
                if (!checkAdminAuthIfConfigured(request, env, 'config:admin_chat')) {
                    return jsonResponse({ ok: false, error: 'Unauthorized admin inbox.' }, 401);
                }
                const now = Date.now();
                const keys = await edgeListKeys('chat:admin:');
                const threads = [];
                let totalUnread = 0;
                let totalOpenRequests = 0;
                await Promise.all(keys.map(async (k) => {
                    const doc = await edgeGetJson(k).catch(() => null);
                    if (!doc || typeof doc !== 'object') return;
                    const accId = normalizeAccountId(doc.accountId || k.slice('chat:admin:'.length));
                    if (!isValidAccountId(accId)) return;
                    const pres = await edgeGetJson(`presence:${accId}`).catch(() => null);
                    const unread = Math.max(0, parseInt(doc.unreadForAdmin, 10) || 0);
                    totalUnread += unread;
                    const msgs = Array.isArray(doc.messages) ? doc.messages : [];
                    const reqs = Array.isArray(doc.requests) ? doc.requests : [];
                    const openRequestCount = reqs.filter((r) => r && (r.status === 'pending' || r.status === 'processing')).length;
                    totalOpenRequests += openRequestCount;
                    threads.push({
                        accountId: accId,
                        playerName: (pres && pres.playerName) || doc.playerName || accId,
                        playerLevel: Math.max(1, parseInt((pres && pres.level) || doc.playerLevel, 10) || 1),
                        playerJob: (pres && pres.job) || doc.playerJob || 'Adventurer',
                        rankCode: String((pres && pres.rankCode) || doc.rankCode || 'F').toUpperCase(),
                        isOnlineNow: computePresenceOnline(pres, now),
                        lastSeen: Number(pres && pres.lastSeen) || 0,
                        unreadForAdmin: unread,
                        openRequestCount,
                        customMusicUnlocked: Boolean(doc.customMusicUnlocked),
                        requests: reqs,
                        lastMessageAt: Number(doc.lastMessageAt) || 0,
                        lastSenderRole: doc.lastSenderRole || 'player',
                        lastPreview: doc.lastPreview || '',
                        messageCount: msgs.length
                    });
                }));
                threads.sort((a, b) => (b.lastMessageAt || 0) - (a.lastMessageAt || 0));
                return jsonResponse({ ok: true, totalUnread, totalOpenRequests, threads, serverTime: now }, 200);
            }

            // ---------- INTEGRATED REQUEST TICKETS & CUSTOM MP3 PERMISSION ----------
            if (path === '/chat/admin/ticket/create' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accountId = normalizeAccountId(body && body.accountId);
                if (!isValidAccountId(accountId)) {
                    return jsonResponse({ ok: false, error: 'accountId pemain tidak valid.' }, 400);
                }
                const tombstone = await isAccountDeletedTombstone(accountId);
                if (tombstone) {
                    return buildDeletedAccountResponse(accountId, tombstone);
                }
                const category = String((body && body.category) || 'Request Hadiah').trim().slice(0, 48) || 'Request Hadiah';
                const detail = String((body && body.detail) || '').trim().slice(0, 500);
                if (!detail) {
                    return jsonResponse({ ok: false, error: 'Detail request tidak boleh kosong.' }, 400);
                }
                const now = Date.now();
                const key = `chat:admin:${accountId}`;
                const existing = (await edgeGetJson(key).catch(() => null)) || {};
                const prevRequests = Array.isArray(existing.requests) ? existing.requests : [];
                const playerName = String((body && body.playerName) || existing.playerName || accountId).trim().slice(0, 32) || accountId;
                const playerLevel = Math.max(1, parseInt((body && body.playerLevel) || existing.playerLevel, 10) || 1);
                const playerJob = String((body && body.playerJob) || existing.playerJob || 'Adventurer').trim().slice(0, 32) || 'Adventurer';

                const ticket = {
                    id: makeMsgId('TK'),
                    category,
                    detail,
                    status: 'pending',
                    rewardGold: 0,
                    rewardItemId: '',
                    rewardItemName: '',
                    rewardItemCategory: '',
                    rewardItemIcon: '',
                    rewardQty: 1,
                    claimed: false,
                    adminNote: '',
                    createdAt: now,
                    updatedAt: now
                };
                const nextRequests = [ticket].concat(prevRequests).slice(0, 30);
                const thread = {
                    accountId,
                    playerName,
                    playerLevel,
                    playerJob,
                    unreadForAdmin: Math.max(0, parseInt(existing.unreadForAdmin, 10) || 0) + 1,
                    unreadForPlayer: Math.max(0, parseInt(existing.unreadForPlayer, 10) || 0),
                    lastMessageAt: now,
                    lastSenderRole: 'player',
                    lastPreview: `[Tiket: ${category}] ${detail}`.slice(0, 100),
                    customMusicUnlocked: Boolean(existing.customMusicUnlocked),
                    customMusicUpdatedAt: Number(existing.customMusicUpdatedAt) || 0,
                    requests: nextRequests,
                    messages: Array.isArray(existing.messages) ? existing.messages : []
                };
                await Promise.all([
                    edgePutJson(key, thread, { expirationTtl: 604800 }, ctx),
                    touchPresencePiggyback({
                        accountId,
                        playerName,
                        level: playerLevel,
                        job: playerJob
                    }, now, ctx),
                    touchOnlineCache(ctx, accountId, now)
                ]);
                return jsonResponse({ ok: true, ticket, requests: nextRequests, thread, piggybackUpdated: true, serverTime: now }, 200);
            }

            if (path === '/chat/admin/ticket/update' && request.method === 'POST') {
                if (!checkAdminAuthIfConfigured(request, env, 'config:admin_chat')) {
                    return jsonResponse({ ok: false, error: 'Unauthorized admin ticket update.' }, 401);
                }
                const body = await request.json().catch(() => null);
                const accountId = normalizeAccountId(body && body.accountId);
                const ticketId = String((body && body.ticketId) || '').trim();
                const status = String((body && body.status) || '').trim();
                if (!isValidAccountId(accountId) || !ticketId) {
                    return jsonResponse({ ok: false, error: 'accountId dan ticketId wajib diisi.' }, 400);
                }
                if (!['pending', 'processing', 'completed', 'rejected'].includes(status)) {
                    return jsonResponse({ ok: false, error: 'Status tiket tidak valid.' }, 400);
                }
                const now = Date.now();
                const key = `chat:admin:${accountId}`;
                const existing = (await edgeGetJson(key).catch(() => null)) || {};
                const prevRequests = Array.isArray(existing.requests) ? existing.requests : [];
                let updatedTicket = null;
                const nextRequests = prevRequests.map((r) => {
                    if (!r || String(r.id) !== ticketId) return r;
                    const gold = Math.max(0, Math.floor(Number(body.rewardGold !== undefined ? body.rewardGold : r.rewardGold) || 0));
                    const itemId = String(body.rewardItemId !== undefined ? body.rewardItemId : (r.rewardItemId || '')).trim().slice(0, 80);
                    const itemName = String(body.rewardItemName !== undefined ? body.rewardItemName : (r.rewardItemName || '')).trim().slice(0, 80);
                    const itemCat = String(body.rewardItemCategory !== undefined ? body.rewardItemCategory : (r.rewardItemCategory || '')).trim().slice(0, 40);
                    const itemIcon = String(body.rewardItemIcon !== undefined ? body.rewardItemIcon : (r.rewardItemIcon || '')).trim().slice(0, 16);
                    const itemQty = Math.max(1, Math.floor(Number(body.rewardQty !== undefined ? body.rewardQty : r.rewardQty) || 1));
                    const adminNote = String(body.adminNote !== undefined ? body.adminNote : (r.adminNote || '')).trim().slice(0, 240);
                    updatedTicket = {
                        ...r,
                        status,
                        rewardGold: gold,
                        rewardItemId: itemId,
                        rewardItemName: itemName,
                        rewardItemCategory: itemCat,
                        rewardItemIcon: itemIcon,
                        rewardQty: itemQty,
                        adminNote,
                        updatedAt: now
                    };
                    return updatedTicket;
                });
                if (!updatedTicket) {
                    return jsonResponse({ ok: false, error: 'Tiket tidak ditemukan.' }, 404);
                }
                const statusTxt = status === 'completed' ? 'Selesai' : (status === 'processing' ? 'Sedang Diproses' : (status === 'rejected' ? 'Ditolak' : 'Menunggu'));
                const thread = {
                    accountId,
                    playerName: existing.playerName || accountId,
                    playerLevel: Math.max(1, parseInt(existing.playerLevel, 10) || 1),
                    playerJob: existing.playerJob || 'Adventurer',
                    unreadForAdmin: 0,
                    unreadForPlayer: Math.max(0, parseInt(existing.unreadForPlayer, 10) || 0) + 1,
                    lastMessageAt: now,
                    lastSenderRole: 'admin',
                    lastPreview: `[Tiket ${statusTxt}] ${updatedTicket.category}`.slice(0, 100),
                    customMusicUnlocked: Boolean(existing.customMusicUnlocked),
                    customMusicUpdatedAt: Number(existing.customMusicUpdatedAt) || 0,
                    requests: nextRequests,
                    messages: Array.isArray(existing.messages) ? existing.messages : []
                };
                await edgePutJson(key, thread, { expirationTtl: 604800 }, ctx);
                return jsonResponse({ ok: true, ticket: updatedTicket, requests: nextRequests, thread, serverTime: now }, 200);
            }

            if (path === '/chat/admin/ticket/claim' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accountId = normalizeAccountId(body && body.accountId);
                const ticketId = String((body && body.ticketId) || '').trim();
                if (!isValidAccountId(accountId) || !ticketId) {
                    return jsonResponse({ ok: false, error: 'accountId dan ticketId wajib diisi.' }, 400);
                }
                const tombstone = await isAccountDeletedTombstone(accountId);
                if (tombstone) {
                    return buildDeletedAccountResponse(accountId, tombstone);
                }
                const now = Date.now();
                const key = `chat:admin:${accountId}`;
                const existing = (await edgeGetJson(key).catch(() => null)) || {};
                const prevRequests = Array.isArray(existing.requests) ? existing.requests : [];
                let targetTicket = null;
                let alreadyClaimed = false;
                let notCompleted = false;
                const nextRequests = prevRequests.map((r) => {
                    if (!r || String(r.id) !== ticketId) return r;
                    if (r.claimed) {
                        alreadyClaimed = true;
                        targetTicket = r;
                        return r;
                    }
                    if (r.status !== 'completed') {
                        notCompleted = true;
                        targetTicket = r;
                        return r;
                    }
                    targetTicket = { ...r, claimed: true, claimedAt: now, updatedAt: now };
                    return targetTicket;
                });
                if (!targetTicket) {
                    return jsonResponse({ ok: false, error: 'Tiket tidak ditemukan.' }, 404);
                }
                if (alreadyClaimed) {
                    return jsonResponse({ ok: false, error: 'Hadiah tiket sudah diklaim.', alreadyClaimed: true, ticket: targetTicket }, 409);
                }
                if (notCompleted) {
                    return jsonResponse({ ok: false, error: 'Tiket belum selesai diproses Admin.' }, 400);
                }
                const thread = {
                    accountId,
                    playerName: existing.playerName || accountId,
                    playerLevel: Math.max(1, parseInt(existing.playerLevel, 10) || 1),
                    playerJob: existing.playerJob || 'Adventurer',
                    unreadForAdmin: Math.max(0, parseInt(existing.unreadForAdmin, 10) || 0),
                    unreadForPlayer: Math.max(0, parseInt(existing.unreadForPlayer, 10) || 0),
                    lastMessageAt: Number(existing.lastMessageAt) || now,
                    lastSenderRole: existing.lastSenderRole || 'admin',
                    lastPreview: existing.lastPreview || '',
                    customMusicUnlocked: Boolean(existing.customMusicUnlocked),
                    customMusicUpdatedAt: Number(existing.customMusicUpdatedAt) || 0,
                    requests: nextRequests,
                    messages: Array.isArray(existing.messages) ? existing.messages : []
                };
                await Promise.all([
                    edgePutJson(key, thread, { expirationTtl: 604800 }, ctx),
                    touchPresencePiggyback({
                        accountId,
                        playerName: thread.playerName,
                        level: thread.playerLevel,
                        job: thread.playerJob
                    }, now, ctx),
                    touchOnlineCache(ctx, accountId, now)
                ]);
                return jsonResponse({ ok: true, ticket: targetTicket, requests: nextRequests, thread, piggybackUpdated: true, serverTime: now }, 200);
            }

            if (path === '/admin/music-permission' && request.method === 'POST') {
                if (!checkAdminAuthIfConfigured(request, env, 'config:admin_chat')) {
                    return jsonResponse({ ok: false, error: 'Unauthorized admin music permission write.' }, 401);
                }
                const body = await request.json().catch(() => null);
                const accountId = normalizeAccountId(body && body.accountId);
                if (!isValidAccountId(accountId)) {
                    return jsonResponse({ ok: false, error: 'accountId pemain tidak valid.' }, 400);
                }
                const unlocked = Boolean(body && body.unlocked);
                const now = Date.now();
                const chatKey = `chat:admin:${accountId}`;
                const playerKey = `player:${accountId}`;
                const [existingChat, existingPlayer] = await Promise.all([
                    edgeGetJson(chatKey).catch(() => null),
                    edgeGetJson(playerKey).catch(() => null)
                ]);
                const chatDoc = (existingChat && typeof existingChat === 'object') ? existingChat : {};
                const prevMsgs = Array.isArray(chatDoc.messages) ? chatDoc.messages : [];
                const noticeMsg = {
                    id: makeMsgId('AC'),
                    senderRole: 'admin',
                    senderId: 'ADMIN',
                    senderName: 'Admin ALTA',
                    tag: 'Izin Musik MP3',
                    text: unlocked
                        ? '🎵 Izin Musik MP3 Kustom telah AKTIF untuk akunmu! Buka menu Sistem/Karakter untuk mengunggah MP3 pribadi.'
                        : '🔒 Izin Musik MP3 Kustom telah dinonaktifkan oleh Admin.',
                    createdAt: now
                };
                const thread = {
                    accountId,
                    playerName: chatDoc.playerName || (existingPlayer && existingPlayer.playerName) || accountId,
                    playerLevel: Math.max(1, parseInt(chatDoc.playerLevel || (existingPlayer && existingPlayer.level), 10) || 1),
                    playerJob: chatDoc.playerJob || 'Adventurer',
                    unreadForAdmin: Math.max(0, parseInt(chatDoc.unreadForAdmin, 10) || 0),
                    unreadForPlayer: Math.max(0, parseInt(chatDoc.unreadForPlayer, 10) || 0) + 1,
                    lastMessageAt: now,
                    lastSenderRole: 'admin',
                    lastPreview: unlocked ? '🎵 Izin Musik MP3 Kustom diaktifkan!' : '🔒 Izin Musik MP3 Kustom dicabut.',
                    customMusicUnlocked: unlocked,
                    customMusicUpdatedAt: now,
                    requests: Array.isArray(chatDoc.requests) ? chatDoc.requests : [],
                    messages: prevMsgs.concat([noticeMsg]).slice(-120)
                };
                const writes = [edgePutJson(chatKey, thread, { expirationTtl: 604800 }, ctx)];
                if (existingPlayer && typeof existingPlayer === 'object') {
                    writes.push(edgePutJson(playerKey, {
                        ...existingPlayer,
                        customMusicUnlocked: unlocked,
                        customMusicUpdatedAt: now
                    }, { expirationTtl: 86400 }, ctx));
                }
                await Promise.all(writes);
                return jsonResponse({ ok: true, accountId, customMusicUnlocked: unlocked, thread, serverTime: now }, 200);
            }

            if (path === '/catalog/edge-cache' && request.method === 'GET') {
                const fileIdParam = String(url.searchParams.get('fileId') || '').trim().replace(/[^A-Za-z0-9_-]/g, '');
                const forceFresh = url.searchParams.get('fresh') === '1';
                const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
                const cacheUrl = new URL(url.origin + '/catalog/edge-cache');
                if (fileIdParam) cacheUrl.searchParams.set('fileId', fileIdParam);
                const cacheKey = new Request(cacheUrl.toString(), { method: 'GET' });

                if (cache && !forceFresh) {
                    const cachedResp = await cache.match(cacheKey).catch(() => null);
                    if (cachedResp) {
                        const headers = new Headers(cachedResp.headers);
                        headers.set('Access-Control-Allow-Origin', '*');
                        headers.set('X-Alta-Cache', 'HIT');
                        return new Response(cachedResp.body, { status: cachedResp.status, headers });
                    }
                }

                let targetFileId = fileIdParam;
                let directUrl = '';
                if (!targetFileId) {
                    const gdCfg = await edgeGetJson('config:google_drive').catch(() => null);
                    if (gdCfg && typeof gdCfg === 'object' && gdCfg.catalogCacheEnabled !== false) {
                        targetFileId = String(gdCfg.catalogFileId || '').trim().replace(/[^A-Za-z0-9_-]/g, '');
                        directUrl = String(gdCfg.catalogUrl || '').trim();
                    }
                }
                if (!targetFileId && !directUrl) {
                    const ptr = await getCatalogDrivePointerCached(request, ctx, forceFresh).catch(() => null);
                    if (ptr && ptr.driveFileId) targetFileId = ptr.driveFileId;
                }
                if (!targetFileId && !directUrl) {
                    const ghCat = await fetchGitHubOriginJson('catalog.json').catch(() => null);
                    if (ghCat && typeof ghCat === 'object') {
                        return jsonResponse({
                            ok: true,
                            source: 'github-origin',
                            antiRespawnAll: Boolean(ghCat.antiRespawnAll),
                            catalogVersion: Number(ghCat.catalogVersion) || Number(ghCat.version) || Date.now(),
                            updatedAt: ghCat.updatedAt || Date.now(),
                            items: Array.isArray(ghCat.items) ? ghCat.items : [],
                            limitedShop: Array.isArray(ghCat.limitedShop) ? ghCat.limitedShop : []
                        }, 200);
                    }
                    return jsonResponse({ ok: false, enabled: false, error: 'Google Drive Edge Catalog Cache belum dikonfigurasi.' }, 404);
                }
                const fetchUrl = targetFileId
                    ? `https://drive.google.com/uc?export=download&id=${encodeURIComponent(targetFileId)}`
                    : directUrl;
                const driveRes = await fetch(fetchUrl, { redirect: 'follow' });
                if (!driveRes.ok) {
                    return jsonResponse({ ok: false, error: `Drive fetch HTTP ${driveRes.status}` }, 502);
                }
                const rawJson = await driveRes.json().catch(() => null);
                if (!rawJson || typeof rawJson !== 'object') {
                    return jsonResponse({ ok: false, error: 'Format JSON Katalog Google Drive tidak valid.' }, 502);
                }
                const payload = JSON.stringify({
                    ok: true,
                    source: 'google_drive_edge',
                    fileId: targetFileId,
                    antiRespawnAll: Boolean(rawJson.antiRespawnAll),
                    catalogVersion: Number(rawJson.catalogVersion) || Number(rawJson.version) || Date.now(),
                    updatedAt: rawJson.updatedAt || Date.now(),
                    items: Array.isArray(rawJson.items) ? rawJson.items : (Array.isArray(rawJson) ? rawJson : []),
                    limitedShop: Array.isArray(rawJson.limitedShop) ? rawJson.limitedShop : []
                });
                const resp = new Response(payload, {
                    status: 200,
                    headers: {
                        'Content-Type': 'application/json; charset=utf-8',
                        'Access-Control-Allow-Origin': '*',
                        'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
                        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Alta-Master-Token, X-Master-Token',
                        'Cache-Control': 'public, max-age=300',
                        'X-Alta-Cache': 'MISS'
                    }
                });
                if (cache) {
                    const putP = cache.put(cacheKey, resp.clone()).catch(() => {});
                    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(putP);
                    else await putP;
                }
                return resp;
            }

            // ---------- 3 ARTEFAK TIKET EKSKLUSIF SERVER (AUTO-RECALL 24 JAM + SOULBOUND) ----------
            if (path === '/artifacts/tickets' && request.method === 'GET') {
                const now = Date.now();
                const { tickets, expiredChanged, autoExpiredList } = await getUniqueTicketsWithSweep(now, ctx);
                return jsonResponse({ ok: true, tickets, expiredChanged, autoExpiredList, serverTime: now }, 200);
            }

            if (path === '/admin/tickets/assign' && request.method === 'POST') {
                const now = Date.now();
                const mVal = await validateMasterSessionToken(request, env, now);
                if (!checkAdminAuthIfConfigured(request, env, UNIQUE_TICKETS_KEY) && !mVal.valid) {
                    return jsonResponse({ ok: false, error: 'Unauthorized admin ticket assignment.' }, 401);
                }
                const body = await request.json().catch(() => null);
                const rank = String((body && body.rank) || '').trim().toUpperCase();
                const targetId = normalizeAccountId(body && body.targetId);
                if (!UNIQUE_TICKET_RANKS.includes(rank)) {
                    return jsonResponse({ ok: false, error: 'Rank tiket harus EMAS, PERAK, atau KAYU.' }, 400);
                }
                if (!isValidAccountId(targetId)) {
                    return jsonResponse({ ok: false, error: 'ID Akun pemain tujuan tidak valid.' }, 400);
                }
                const [ticketRes, playerDoc, presDoc] = await Promise.all([
                    getUniqueTicketsWithSweep(now, ctx),
                    edgeGetJson(`player:${targetId}`).catch(() => null),
                    edgeGetJson(`presence:${targetId}`).catch(() => null)
                ]);
                const tickets = ticketRes.tickets;
                const cur = tickets[rank];
                if (cur.holderId && cur.holderId !== targetId) {
                    return jsonResponse({
                        ok: false,
                        error: `Tiket ${rank} sedang dipegang oleh ${cur.holderName} (${cur.holderId}). Tarik paksa ke Admin terlebih dahulu.`
                    }, 409);
                }
                const resolvedName = String(
                    (playerDoc && playerDoc.playerName)
                    || (presDoc && presDoc.playerName)
                    || (body && body.targetName)
                    || targetId
                ).trim().slice(0, 48) || targetId;
                tickets[rank] = {
                    ...cur,
                    rank,
                    holderId: targetId,
                    holderName: resolvedName,
                    lockedToId: targetId,
                    assignedAt: now,
                    expiresAt: now + UNIQUE_TICKET_TTL_MS
                };
                await edgePutJson(UNIQUE_TICKETS_KEY, tickets, { expirationTtl: 86400 }, ctx);
                return jsonResponse({ ok: true, ticket: tickets[rank], tickets, serverTime: now }, 200);
            }

            if (path === '/admin/tickets/recall' && request.method === 'POST') {
                const now = Date.now();
                const mVal = await validateMasterSessionToken(request, env, now);
                if (!checkAdminAuthIfConfigured(request, env, UNIQUE_TICKETS_KEY) && !mVal.valid) {
                    return jsonResponse({ ok: false, error: 'Unauthorized admin ticket recall.' }, 401);
                }
                const body = await request.json().catch(() => null);
                const rank = String((body && body.rank) || '').trim().toUpperCase();
                if (!UNIQUE_TICKET_RANKS.includes(rank)) {
                    return jsonResponse({ ok: false, error: 'Rank tiket harus EMAS, PERAK, atau KAYU.' }, 400);
                }
                const { tickets } = await getUniqueTicketsWithSweep(now, ctx);
                const cur = tickets[rank];
                tickets[rank] = {
                    rank,
                    holderId: null,
                    holderName: 'Admin ALTA',
                    lockedToId: null,
                    assignedAt: null,
                    expiresAt: null,
                    lastUsedBy: cur.lastUsedBy || null,
                    ...(cur.lastUsedByName ? { lastUsedByName: cur.lastUsedByName } : {}),
                    ...(cur.lastUsedAt ? { lastUsedAt: cur.lastUsedAt } : {}),
                    useCount: Math.max(0, parseInt(cur.useCount, 10) || 0)
                };
                await edgePutJson(UNIQUE_TICKETS_KEY, tickets, { expirationTtl: 86400 }, ctx);
                return jsonResponse({ ok: true, ticket: tickets[rank], tickets, serverTime: now }, 200);
            }

            if (path === '/artifacts/tickets/use' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const rank = String((body && body.rank) || '').trim().toUpperCase();
                const accountId = normalizeAccountId(body && body.accountId);
                const playerKey = normalizePlayerKey(body && body.playerKey);
                if (!UNIQUE_TICKET_RANKS.includes(rank)) {
                    return jsonResponse({ ok: false, error: 'Rank tiket tidak valid.' }, 400);
                }
                if (!isValidAccountId(accountId)) {
                    return jsonResponse({ ok: false, error: 'accountId tidak valid.' }, 400);
                }
                const tombstone = await isAccountDeletedTombstone(accountId);
                if (tombstone) return buildDeletedAccountResponse(accountId, tombstone);
                if (!isValidPlayerKey(playerKey)) {
                    return jsonResponse({ ok: false, error: 'Kunci Player (ALTA-KEY) wajib valid untuk memakai Tiket Eksklusif.' }, 403);
                }
                const now = Date.now();
                const [ticketRes, playerDoc, pkeyDoc] = await Promise.all([
                    getUniqueTicketsWithSweep(now, ctx),
                    edgeGetJson(`player:${accountId}`).catch(() => null),
                    edgeGetJson(`pkey:${playerKey}`).catch(() => null)
                ]);
                const tickets = ticketRes.tickets;
                const cur = tickets[rank];
                if (cur && cur.autoExpiredAt && cur.autoExpiredFrom === accountId && !cur.holderId) {
                    return jsonResponse({
                        ok: false,
                        expired: true,
                        error: `Batas simpan 24 jam Tiket ${rank} sudah berakhir dan otomatis kembali ke Admin.`
                    }, 410);
                }
                if (!cur || cur.holderId !== accountId || cur.lockedToId !== accountId) {
                    return jsonResponse({
                        ok: false,
                        error: `Tiket ${rank} tidak terkunci pada akun ${accountId} atau sudah kembali ke Admin.`
                    }, 403);
                }
                if (playerDoc && playerDoc.activeKey && normalizePlayerKey(playerDoc.activeKey) !== playerKey) {
                    return jsonResponse({ ok: false, error: 'Kunci Player tidak cocok dengan kunci aktif server.' }, 403);
                }
                if (pkeyDoc && (pkeyDoc.active === false || normalizeAccountId(pkeyDoc.accountId) !== accountId)) {
                    return jsonResponse({ ok: false, error: 'Kunci Player sudah dicabut atau tidak sesuai dengan akun.' }, 403);
                }

                const usedByName = String((playerDoc && playerDoc.playerName) || cur.holderName || accountId).trim().slice(0, 48) || accountId;
                const usedTicket = {
                    rank,
                    holderId: null,
                    holderName: 'Admin ALTA',
                    lockedToId: null,
                    assignedAt: null,
                    expiresAt: null,
                    lastUsedBy: accountId,
                    lastUsedByName: usedByName,
                    lastUsedAt: now,
                    useCount: Math.max(0, parseInt(cur.useCount, 10) || 0) + 1
                };
                tickets[rank] = usedTicket;
                await Promise.all([
                    edgePutJson(UNIQUE_TICKETS_KEY, tickets, { expirationTtl: 86400 }, ctx),
                    touchPresencePiggyback({
                        accountId,
                        playerName: usedByName,
                        level: (playerDoc && playerDoc.level) || 1,
                        job: (body && body.playerJob) || 'Adventurer'
                    }, now, ctx),
                    touchOnlineCache(ctx, accountId, now)
                ]);
                return jsonResponse({ ok: true, usedTicket, tickets, serverTime: now }, 200);
            }

            return jsonResponse({
                ok: false,
                code: 'ENDPOINT_NOT_FOUND',
                method: request.method,
                path,
                error: `Endpoint tidak ditemukan (${request.method} ${path}).`
            }, 404);
        } catch (err) {
            return jsonResponse({
                ok: false,
                error: (err && err.message) ? err.message : 'Internal Worker Error'
            }, 500);
        }
}
