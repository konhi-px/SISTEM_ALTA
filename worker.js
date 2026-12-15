/**
 * ALTA Social, Closed 1:1 Economy & Ecosystem Backend (Cloudflare Workers + KV)
 * Binding yang dibutuhkan di wrangler.toml / Dashboard Workers:
 * - KV Namespace binding: ALTA_KV (atau ALTA_SOCIAL_KV)
 * - Optional Secret (jika ingin proteksi tulis kunci admin): ADMIN_SECRET / ADMIN_TOKEN
 */

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Alta-Master-Token',
    'Access-Control-Expose-Headers': 'X-Alta-Catalog-Version, X-Alta-Cache, X-Alta-Ecosystem-Hash',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    'Pragma': 'no-cache',
    'Expires': '0'
};

const PRESENCE_ONLINE_WINDOW_MS = 180000;
const PRESENCE_CACHE_MAX_AGE_SEC = 30;
const ONLINE_COUNTER_WINDOW_MS = 300000;
const ONLINE_COUNTER_CACHE_URL = 'https://internal.alta/online-users';
const CATALOG_DRIVE_CONFIG_KEY = 'config:catalog_drive';
const CATALOG_EDGE_CACHE_MAX_AGE_SEC = 86400;
const CATALOG_POINTER_CACHE_MAX_AGE_SEC = 60;
const ECOSYSTEM_KEY = 'config:ecosystem';
const ECOSYSTEM_CACHE_URL = 'https://internal.alta/api/ecosystem';
const ECOSYSTEM_CACHE_MAX_AGE_SEC = 60;
const VAULT_KEY = 'economy:gold_vault';
const TOTAL_UNIVERSE_GOLD = 10000000;
const BUG_REPORTS_KEY = 'logs:bug_reports';
const MASTER_SECURITY_KEY = 'config:master_security';
const MASTER_LOCKOUT_MAX_FAILS = 5;
const MASTER_LOCKOUT_MS = 900000;
const MASTER_SESSION_TTL_MS = 43200000;
const UNIQUE_TICKETS_KEY = 'artifacts:unique_tickets';
const UNIQUE_TICKET_RANKS = ['EMAS', 'PERAK', 'KAYU'];
const UNIQUE_TICKET_TTL_MS = 86400000;
const LIVE_BALANCE_FEED_TTL_MS = 86400000;
const LIVE_BALANCE_FEED_MAX = 50;
const LIVE_MESSAGES_MAX = 20;
const ECOSYSTEM_AUDIT_LOGS_MAX = 30;
const WITA_TIMEZONE = 'Asia/Makassar';

const CACHEABLE_PRESENCE_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Alta-Master-Token',
    'Access-Control-Expose-Headers': 'X-Alta-Catalog-Version, X-Alta-Cache, X-Alta-Ecosystem-Hash',
    'Cache-Control': `public, max-age=${PRESENCE_CACHE_MAX_AGE_SEC}`
};

const CACHEABLE_CATALOG_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Alta-Master-Token',
    'Access-Control-Expose-Headers': 'X-Alta-Catalog-Version, X-Alta-Cache, X-Alta-Ecosystem-Hash',
    'Cache-Control': `public, max-age=${CATALOG_EDGE_CACHE_MAX_AGE_SEC}`
};

const CACHEABLE_ECOSYSTEM_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Alta-Master-Token',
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

function getKvBinding(env) {
    return (env && (env.ALTA_KV || env.ALTA_SOCIAL_KV || env.KV || env.ALTA_DATA)) || null;
}

const ADMIN_WRITE_PREFIXES = [
    'config:',
    'banlist:',
    'catalog:item:',
    'event:',
    'shop:item:',
    'artifacts:',
    'economy:',
    'logs:'
];

function isAdminOnlyKey(key) {
    return ADMIN_WRITE_PREFIXES.some((prefix) => String(key || '').startsWith(prefix));
}

function checkAdminAuthIfConfigured(request, env, key) {
    const secret = (env && (env.ADMIN_SECRET || env.ADMIN_TOKEN)) ? String(env.ADMIN_SECRET || env.ADMIN_TOKEN).trim() : '';
    if (!secret || !isAdminOnlyKey(key)) return true;
    const auth = request.headers.get('Authorization') || '';
    const token = auth.replace(/^Bearer\s+/i, '').trim();
    return token === secret;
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

async function kvGetJson(kv, key) {
    const raw = await kv.get(key, 'text');
    if (raw === null) return null;
    try {
        return JSON.parse(raw);
    } catch (_) {
        return raw;
    }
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

async function validateMasterSessionToken(request, kv, now = Date.now()) {
    const token = String(
        request.headers.get('X-Alta-Master-Token')
        || new URL(request.url).searchParams.get('masterToken')
        || ''
    ).trim();
    if (!token || token.length < 24) return { valid: false, reason: 'missing' };
    const sec = await kvGetJson(kv, MASTER_SECURITY_KEY).catch(() => null);
    if (!sec || typeof sec !== 'object' || !Array.isArray(sec.sessions)) {
        return { valid: false, reason: 'not_configured' };
    }
    const tokenHash = await sha256Hex(token);
    const match = sec.sessions.find((s) => s && safeTimingEqualHex(s.tokenHash, tokenHash) && Number(s.expiresAt) > now);
    if (!match) return { valid: false, reason: 'expired_or_invalid' };
    return { valid: true, session: match, sec, tokenHash };
}

/* ==========================================================================
   UNIQUE TICKETS 1:1 + AUTO-RECALL 24 JAM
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

async function getUniqueTicketsWithSweep(kv, now = Date.now()) {
    const raw = await kvGetJson(kv, UNIQUE_TICKETS_KEY).catch(() => null);
    const { tickets, changed, autoExpiredList } = normalizeUniqueTicketsDoc(raw, now);
    if (changed) {
        await kv.put(UNIQUE_TICKETS_KEY, JSON.stringify(tickets)).catch(() => {});
    }
    return { tickets, expiredChanged: changed, autoExpiredList };
}

/* ==========================================================================
   SISTEM RANK DINAMIS & EKOSISTEM UNIFIED (`config:ecosystem`)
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
                title: 'Rank Dinamis, Ekonomi 1:1 & Game Kuis Berjenjang',
                items: [
                    'Sistem Rank Dinamis (F → E → D → C → B → A → S + Bintang Menara) & Reset Season ala Mobile Legends.',
                    'Ekonomi Tertutup 1:1 (10.000.000 Gold semesta, Kas Menara & Stok Item Toko 1:1 terpantau real-time).',
                    'Mode Game kedua diganti menjadi Kuis Berjenjang Satu Arah dengan hadiah Gold dari Kas Menara.',
                    'Brankas Tiket 1:1 dengan auto-recall 24 jam, Kunci Master SHA-256 & Kunci Bug otomatis.'
                ],
                updatedAt: now
            }
        ],
        season: 1,
        seasonName: 'Season 1: Kebangkitan Menara',
        seasonEpoch: 1,
        quizEpoch: 1,
        seasonResetConfig: {
            rankResetMode: 'soft',
            statResetMode: 'gradual',
            statDropPct: 40,
            lastResetAt: 0,
            lastNote: 'Awal Season 1'
        },
        rankConfig: {
            tiers: getDefaultRankTiers()
        },
        events: [],
        liveMessages: [],
        liveBalanceFeed: [],
        auditLogs: [],
        shopAppearance: {
            title: 'PASAR & PERDAGANGAN ALTA',
            subtitle: 'Ekonomi Tertutup 1:1 Terkendali Admin',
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
                    question: 'Berapa total pasokan Gold tertutup 1:1 di seluruh semesta Sistem ALTA?',
                    options: ['1.000.000 Gold', '5.000.000 Gold', '10.000.000 Gold', 'Tak Terbatas'],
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
        seasonResetConfig: {
            rankResetMode: sr.rankResetMode === 'hard' ? 'hard' : 'soft',
            statResetMode: sr.statResetMode === 'full_lv1' ? 'full_lv1' : 'gradual',
            statDropPct: Math.max(30, Math.min(50, Math.round(Number(sr.statDropPct) || 40))),
            lastResetAt: Number(sr.lastResetAt) || 0,
            lastNote: sanitizePlainText(sr.lastNote || '', 160)
        },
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
        buffs: Array.isArray(src.buffs) ? src.buffs.slice(0, 80) : [],
        jobs: Array.isArray(src.jobs) ? src.jobs.slice(0, 40) : [],
        titles: Array.isArray(src.titles) ? src.titles.slice(0, 40) : [],
        worldRates: {
            expMult: Math.max(0.1, Math.min(50, Number(wr.expMult) || 1)),
            goldMult: Math.max(0.1, Math.min(50, Number(wr.goldMult) || 1)),
            dropMult: Math.max(0.1, Math.min(50, Number(wr.dropMult) || 1))
        },
        integrityHash: String(src.integrityHash || ''),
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
    return errors;
}

function filterEcosystemPublicView(eco, now = Date.now()) {
    const clone = JSON.parse(JSON.stringify(eco));
    delete clone.lastKnownGood;
    delete clone.auditLogs;
    clone.rankConfig.tiers = (clone.rankConfig.tiers || []).filter((t) => t.status === 'active');
    clone.events = (clone.events || []).filter((e) => e.status !== 'draft');
    clone.liveMessages = (clone.liveMessages || []).filter((m) => m && m.status !== 'draft' && (!m.expiresAt || Number(m.expiresAt) > now));
    clone.liveBalanceFeed = (clone.liveBalanceFeed || []).filter((f) => f && Number(f.expiresAt) > now).slice(0, LIVE_BALANCE_FEED_MAX);
    clone.tower.floors = (clone.tower.floors || []).filter((f) => f.status === 'active');
    clone.quiz.questions = (clone.quiz.questions || []).filter((q) => q.status === 'active');
    clone.buffs = (clone.buffs || []).filter((b) => b && b.status !== 'draft');
    const cleanOverrides = {};
    Object.keys(clone.itemsOverride || {}).forEach((k) => {
        const ov = clone.itemsOverride[k];
        if (ov && ov.status !== 'draft') cleanOverrides[k] = ov;
    });
    clone.itemsOverride = cleanOverrides;
    return clone;
}

async function computeEcosystemHash(eco) {
    const clean = { ...eco };
    delete clean.lastKnownGood;
    delete clean.integrityHash;
    return sha256Hex(JSON.stringify(clean));
}

async function purgeEcosystemEdgeCache() {
    const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
    if (!cache) return false;
    await cache.delete(new Request(ECOSYSTEM_CACHE_URL, { method: 'GET' })).catch(() => false);
    return true;
}

async function loadNormalizedEcosystem(kv) {
    const raw = await kvGetJson(kv, ECOSYSTEM_KEY).catch(() => null);
    return normalizeEcosystemDoc(raw);
}

/* ==========================================================================
   EKONOMI TERTUTUP 1:1 (`economy:gold_vault` — TOTAL 10.000.000 GOLD)
   ========================================================================== */
function buildDefaultVault(now = Date.now()) {
    return {
        totalUniverseGold: TOTAL_UNIVERSE_GOLD,
        adminVaultGold: TOTAL_UNIVERSE_GOLD,
        towerPoolGold: 0,
        shopStock: {},
        logs: [],
        updatedAt: now
    };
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
    return {
        totalUniverseGold: TOTAL_UNIVERSE_GOLD,
        adminVaultGold,
        towerPoolGold,
        shopStock: stock,
        logs: Array.isArray(src.logs) ? src.logs.slice(0, 60) : [],
        updatedAt: Number(src.updatedAt) || now
    };
}

function pushVaultLog(vault, entry) {
    if (!Array.isArray(vault.logs)) vault.logs = [];
    vault.logs.unshift({
        id: makeMsgId('TX'),
        at: Date.now(),
        ...entry
    });
    vault.logs = vault.logs.slice(0, 60);
}

async function computeTotalPlayerGold(kv) {
    const playerKeys = await kvListAllKeys(kv, 'player:');
    let totalPlayerGold = 0;
    const players = [];
    await Promise.all(playerKeys.map(async (k) => {
        const doc = await kvGetJson(kv, k).catch(() => null);
        if (!doc || typeof doc !== 'object') return;
        const accId = normalizeAccountId(doc.accountId || k.slice('player:'.length));
        if (!isValidAccountId(accId)) return;
        const sd = (doc.saveData && typeof doc.saveData === 'object') ? doc.saveData : {};
        const pl = (sd.player && typeof sd.player === 'object') ? sd.player : {};
        const gold = Math.max(0, Math.floor(Number(doc.gold !== undefined ? doc.gold : pl.gold) || 0));
        totalPlayerGold += gold;
        players.push({
            accountId: accId,
            playerName: String(doc.playerName || pl.name || accId).trim().slice(0, 36) || accId,
            level: Math.max(1, parseInt(doc.level !== undefined ? doc.level : pl.level, 10) || 1),
            gold,
            unlockedFloor: Math.max(1, parseInt(doc.unlockedFloor !== undefined ? doc.unlockedFloor : pl.unlockedFloor, 10) || 1),
            job: String(doc.job || pl.job || 'Adventurer').trim().slice(0, 32) || 'Adventurer',
            rankCode: String(doc.rankCode || pl.rankCode || 'F').trim().toUpperCase(),
            rankStars: Math.max(0, parseInt(doc.rankStars !== undefined ? doc.rankStars : pl.rankStars, 10) || 0),
            activeKey: String(doc.activeKey || '').trim().toUpperCase(),
            updatedAt: Number(doc.updatedAt || sd.savedAt || 0)
        });
    }));
    players.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return { totalPlayerGold, players };
}

/* ==========================================================================
   GOOGLE DRIVE EDGE CATALOG HELPERS (EXISTING PRESERVED 100%)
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
        rankCode: String(meta.rankCode || prev.rankCode || 'F').trim().toUpperCase().slice(0, 12),
        rankStars: Math.max(0, parseInt(meta.rankStars !== undefined ? meta.rankStars : prev.rankStars, 10) || 0),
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
            const now = Date.now();
            const [ptr, onlineCount, ecoRaw, vaultRaw, masterSec] = await Promise.all([
                kv ? getCatalogDrivePointerCached(request, ctx, kv).catch(() => null) : Promise.resolve(null),
                getOnlinePlayerCount(now),
                kv ? kvGetJson(kv, ECOSYSTEM_KEY).catch(() => null) : Promise.resolve(null),
                kv ? kvGetJson(kv, VAULT_KEY).catch(() => null) : Promise.resolve(null),
                kv ? kvGetJson(kv, MASTER_SECURITY_KEY).catch(() => null) : Promise.resolve(null)
            ]);
            const eco = normalizeEcosystemDoc(ecoRaw, now);
            const vault = normalizeVaultDoc(vaultRaw, now);
            const catVer = ptr ? (Number(ptr.catalogVersion) || 0) : 0;
            return jsonResponse({
                ok: Boolean(kv),
                service: 'alta-social-backend',
                online: Boolean(kv),
                kvBound: Boolean(kv),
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
                masterKeyConfigured: Boolean(masterSec && masterSec.hash),
                timestamp: now
            }, kv ? 200 : 503, catVer ? { 'X-Alta-Catalog-Version': String(catVer) } : null);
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

        if (!kv) {
            return jsonResponse({
                ok: false,
                error: 'KV Namespace belum terikat (bind ALTA_KV di Cloudflare Worker).'
            }, 500);
        }

        try {
            if (path === '/api/catalog' && request.method === 'GET') {
                return await handleGetDriveCatalog(request, ctx, kv);
            }

            if (path === '/api/catalog/purge' && request.method === 'POST') {
                if (!checkAdminAuthIfConfigured(request, env, CATALOG_DRIVE_CONFIG_KEY)) {
                    return jsonResponse({ ok: false, error: 'Unauthorized catalog cache purge.' }, 401);
                }
                const body = await request.json().catch(() => ({}));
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
                    const mVal = await validateMasterSessionToken(request, kv, now);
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

                const [eco, vaultRaw, onlineCount] = await Promise.all([
                    loadNormalizedEcosystem(kv),
                    kvGetJson(kv, VAULT_KEY).catch(() => null),
                    getOnlinePlayerCount(now)
                ]);
                const vault = normalizeVaultDoc(vaultRaw, now);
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
                const mVal = await validateMasterSessionToken(request, kv, now);
                if (!checkAdminAuthIfConfigured(request, env, ECOSYSTEM_KEY) && !mVal.valid) {
                    return jsonResponse({ ok: false, error: 'Unauthorized ecosystem write.' }, 401);
                }
                const body = await request.json().catch(() => null);
                const incoming = (body && body.ecosystem && typeof body.ecosystem === 'object') ? body.ecosystem : body;
                if (!incoming || typeof incoming !== 'object') {
                    return jsonResponse({ ok: false, error: 'Payload ecosystem tidak valid.' }, 400);
                }

                const current = await loadNormalizedEcosystem(kv);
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

                // Auto-log worldRates balance diff into 24h liveBalanceFeed if rates changed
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
                    nextEco.liveBalanceFeed = nextEco.liveBalanceFeed.slice(0, LIVE_BALANCE_FEED_MAX);
                }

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

                await kv.put(ECOSYSTEM_KEY, JSON.stringify(nextEco));
                await purgeEcosystemEdgeCache();
                return jsonResponse({ ok: true, ecosystem: nextEco, serverTime: now }, 200);
            }

            if (path === '/admin/live-message/save' && request.method === 'POST') {
                const now = Date.now();
                const mVal = await validateMasterSessionToken(request, kv, now);
                if (!checkAdminAuthIfConfigured(request, env, ECOSYSTEM_KEY) && !mVal.valid) {
                    return jsonResponse({ ok: false, error: 'Unauthorized live-message write.' }, 401);
                }
                const body = await request.json().catch(() => null);
                if (!body || typeof body !== 'object') {
                    return jsonResponse({ ok: false, error: 'Payload live-message tidak valid.' }, 400);
                }
                const action = String(body.action || 'save').toLowerCase();
                const current = await loadNormalizedEcosystem(kv);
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
                        const vault = normalizeVaultDoc(await kvGetJson(kv, VAULT_KEY).catch(() => null), now);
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
                        rewardText: sanitizePlainText(rawMsg.rewardText || (rwEnabled ? `+${goldAmount.toLocaleString('id-ID')} Gold (1:1)` : ''), 120)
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
                await kv.put(ECOSYSTEM_KEY, JSON.stringify(nextEco));
                await purgeEcosystemEdgeCache();
                return jsonResponse({ ok: true, savedMessage: savedMsg, ecosystem: nextEco, serverTime: now }, 200);
            }

            if (path === '/admin/balance/record' && request.method === 'POST') {
                const now = Date.now();
                const mVal = await validateMasterSessionToken(request, kv, now);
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

                const current = await loadNormalizedEcosystem(kv);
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
                await kv.put(ECOSYSTEM_KEY, JSON.stringify(nextEco));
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
                const now = Date.now();
                const [eco, vaultRaw] = await Promise.all([
                    loadNormalizedEcosystem(kv),
                    kvGetJson(kv, VAULT_KEY).catch(() => null)
                ]);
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

                const vault = normalizeVaultDoc(vaultRaw, now);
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
                pushVaultLog(vault, {
                    type: 'LIVE_MESSAGE_CLAIM',
                    accountId,
                    amount: goldAmt,
                    witaTime: formatWitaTimestamp(now),
                    note: `${accountId} klaim +${goldAmt.toLocaleString('id-ID')} Gold dari Pesan "${msg.title}" (${poolKey === 'adminVaultGold' ? 'Brankas Admin' : 'Kas Menara'})`
                });

                msg.reward.claimedAccountIds = claimed.concat([accountId]);
                eco.liveMessages[idx] = msg;
                eco.updatedAt = now;
                eco.integrityHash = await computeEcosystemHash(eco);

                await Promise.all([
                    kv.put(VAULT_KEY, JSON.stringify(vault)),
                    kv.put(ECOSYSTEM_KEY, JSON.stringify(eco)),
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
                const mVal = await validateMasterSessionToken(request, kv, now);
                if (!checkAdminAuthIfConfigured(request, env, ECOSYSTEM_KEY) && !mVal.valid) {
                    return jsonResponse({ ok: false, error: 'Unauthorized ecosystem rollback.' }, 401);
                }
                const current = await loadNormalizedEcosystem(kv);
                if (!current.lastKnownGood || typeof current.lastKnownGood !== 'object') {
                    return jsonResponse({ ok: false, error: 'Belum ada snapshot Last-Known-Good untuk di-rollback.' }, 404);
                }
                const restored = normalizeEcosystemDoc({ ...current.lastKnownGood, updatedAt: now }, now);
                restored.integrityHash = await computeEcosystemHash(restored);
                await kv.put(ECOSYSTEM_KEY, JSON.stringify(restored));
                await purgeEcosystemEdgeCache();
                return jsonResponse({ ok: true, rolledBack: true, ecosystem: restored, serverTime: now }, 200);
            }

            if (path === '/admin/ecosystem/season-reset' && request.method === 'POST') {
                if (!checkAdminAuthIfConfigured(request, env, ECOSYSTEM_KEY)) {
                    return jsonResponse({ ok: false, error: 'Unauthorized season reset.' }, 401);
                }
                const now = Date.now();
                const body = await request.json().catch(() => ({}));
                const statResetMode = body.statResetMode === 'full_lv1' ? 'full_lv1' : 'gradual';
                const statDropPct = Math.max(30, Math.min(50, Math.round(Number(body.statDropPct) || 40)));
                const note = String(body.note || `Reset Season Otomatis (${statResetMode === 'full_lv1' ? 'Reset Lv.1 Penuh' : `Turun Bertahap ${statDropPct}%`})`).trim().slice(0, 160);

                const current = await loadNormalizedEcosystem(kv);
                const snapshotPrev = { ...current };
                delete snapshotPrev.lastKnownGood;

                const nextSeason = current.season + 1;
                const nextSeasonName = String(body.seasonName || `Season ${nextSeason}: Era Baru Menara`).trim().slice(0, 64);

                const nextEco = normalizeEcosystemDoc({
                    ...current,
                    season: nextSeason,
                    seasonName: nextSeasonName,
                    seasonEpoch: current.seasonEpoch + 1,
                    seasonResetConfig: {
                        rankResetMode: body.rankResetMode === 'hard' ? 'hard' : 'soft',
                        statResetMode,
                        statDropPct,
                        lastResetAt: now,
                        lastNote: note
                    },
                    lastKnownGood: snapshotPrev,
                    updatedAt: now
                }, now);
                nextEco.integrityHash = await computeEcosystemHash(nextEco);

                await kv.put(ECOSYSTEM_KEY, JSON.stringify(nextEco));
                await purgeEcosystemEdgeCache();
                return jsonResponse({ ok: true, ecosystem: nextEco, serverTime: now }, 200);
            }

            if (path === '/admin/quiz/reset' && request.method === 'POST') {
                if (!checkAdminAuthIfConfigured(request, env, ECOSYSTEM_KEY)) {
                    return jsonResponse({ ok: false, error: 'Unauthorized quiz reset.' }, 401);
                }
                const now = Date.now();
                const current = await loadNormalizedEcosystem(kv);
                const nextEco = normalizeEcosystemDoc({
                    ...current,
                    quizEpoch: current.quizEpoch + 1,
                    updatedAt: now
                }, now);
                nextEco.integrityHash = await computeEcosystemHash(nextEco);
                await kv.put(ECOSYSTEM_KEY, JSON.stringify(nextEco));
                await purgeEcosystemEdgeCache();
                return jsonResponse({ ok: true, quizEpoch: nextEco.quizEpoch, ecosystem: nextEco, serverTime: now }, 200);
            }

            /* ================================================================
               CLOSED 1:1 ECONOMY ENDPOINTS (`economy:gold_vault`)
               ================================================================ */
            if (path === '/economy/vault' && request.method === 'GET') {
                const now = Date.now();
                const [vaultRaw, playerAudit] = await Promise.all([
                    kvGetJson(kv, VAULT_KEY).catch(() => null),
                    computeTotalPlayerGold(kv).catch(() => ({ totalPlayerGold: 0, players: [] }))
                ]);
                const vault = normalizeVaultDoc(vaultRaw, now);
                const accountedSum = vault.adminVaultGold + vault.towerPoolGold + playerAudit.totalPlayerGold;
                return jsonResponse({
                    ok: true,
                    vault,
                    totalUniverseGold: TOTAL_UNIVERSE_GOLD,
                    totalPlayerGold: playerAudit.totalPlayerGold,
                    accountedSum,
                    universeDelta: TOTAL_UNIVERSE_GOLD - accountedSum,
                    playerCount: playerAudit.players.length,
                    serverTime: now
                }, 200);
            }

            if (path === '/admin/economy/reconcile' && request.method === 'POST') {
                if (!checkAdminAuthIfConfigured(request, env, VAULT_KEY)) {
                    return jsonResponse({ ok: false, error: 'Unauthorized vault reconcile.' }, 401);
                }
                const now = Date.now();
                const [vaultRaw, playerAudit] = await Promise.all([
                    kvGetJson(kv, VAULT_KEY).catch(() => null),
                    computeTotalPlayerGold(kv)
                ]);
                const vault = normalizeVaultDoc(vaultRaw, now);
                const remaining = Math.max(0, TOTAL_UNIVERSE_GOLD - vault.towerPoolGold - playerAudit.totalPlayerGold);
                vault.adminVaultGold = remaining;
                vault.updatedAt = now;
                pushVaultLog(vault, {
                    type: 'RECONCILE_1_TO_1',
                    amount: remaining,
                    note: `Audit 10M: Player ${playerAudit.totalPlayerGold.toLocaleString('id-ID')} + Kas Menara ${vault.towerPoolGold.toLocaleString('id-ID')} + Brankas Admin ${remaining.toLocaleString('id-ID')}`
                });
                await kv.put(VAULT_KEY, JSON.stringify(vault));
                return jsonResponse({
                    ok: true,
                    vault,
                    totalPlayerGold: playerAudit.totalPlayerGold,
                    accountedSum: vault.adminVaultGold + vault.towerPoolGold + playerAudit.totalPlayerGold,
                    serverTime: now
                }, 200);
            }

            if (path === '/economy/restock-tower' && request.method === 'POST') {
                if (!checkAdminAuthIfConfigured(request, env, VAULT_KEY)) {
                    return jsonResponse({ ok: false, error: 'Unauthorized tower restock.' }, 401);
                }
                const body = await request.json().catch(() => null);
                const amount = Math.max(0, Math.floor(Number(body && body.amount) || 0));
                if (amount <= 0) {
                    return jsonResponse({ ok: false, error: 'Nominal isi Kas Menara harus lebih dari 0 Gold.' }, 400);
                }
                const now = Date.now();
                const vault = normalizeVaultDoc(await kvGetJson(kv, VAULT_KEY).catch(() => null), now);
                if (vault.adminVaultGold < amount) {
                    return jsonResponse({
                        ok: false,
                        error: `Brankas Khusus Admin hanya memiliki ${vault.adminVaultGold.toLocaleString('id-ID')} Gold (kurang untuk mengirim ${amount.toLocaleString('id-ID')} Gold).`
                    }, 409);
                }
                vault.adminVaultGold -= amount;
                vault.towerPoolGold += amount;
                vault.updatedAt = now;
                pushVaultLog(vault, {
                    type: 'RESTOCK_TOWER',
                    amount,
                    note: `Admin mengisi Kas Menara/Kuis +${amount.toLocaleString('id-ID')} Gold dari Brankas Khusus`
                });
                await kv.put(VAULT_KEY, JSON.stringify(vault));
                await purgeEcosystemEdgeCache();
                return jsonResponse({ ok: true, vault, serverTime: now }, 200);
            }

            if (path === '/economy/withdraw-tower' && request.method === 'POST') {
                if (!checkAdminAuthIfConfigured(request, env, VAULT_KEY)) {
                    return jsonResponse({ ok: false, error: 'Unauthorized tower withdraw.' }, 401);
                }
                const body = await request.json().catch(() => null);
                const amount = Math.max(0, Math.floor(Number(body && body.amount) || 0));
                if (amount <= 0) {
                    return jsonResponse({ ok: false, error: 'Nominal tarik Kas Menara harus > 0.' }, 400);
                }
                const now = Date.now();
                const vault = normalizeVaultDoc(await kvGetJson(kv, VAULT_KEY).catch(() => null), now);
                const moved = Math.min(vault.towerPoolGold, amount);
                if (moved <= 0) {
                    return jsonResponse({ ok: false, error: 'Kas Menara sudah kosong (0 Gold).' }, 409);
                }
                vault.towerPoolGold -= moved;
                vault.adminVaultGold += moved;
                vault.updatedAt = now;
                pushVaultLog(vault, {
                    type: 'WITHDRAW_TOWER',
                    amount: moved,
                    note: `Admin menarik ${moved.toLocaleString('id-ID')} Gold dari Kas Menara kembali ke Brankas Khusus`
                });
                await kv.put(VAULT_KEY, JSON.stringify(vault));
                await purgeEcosystemEdgeCache();
                return jsonResponse({ ok: true, moved, vault, serverTime: now }, 200);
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
                const vault = normalizeVaultDoc(await kvGetJson(kv, VAULT_KEY).catch(() => null), now);
                const cur = Math.max(0, parseInt(vault.shopStock[itemId], 10) || 0);
                const nextQty = mode === 'set' ? Math.max(0, qty) : Math.max(0, cur + qty);
                vault.shopStock[itemId] = nextQty;
                vault.updatedAt = now;
                pushVaultLog(vault, {
                    type: 'RESTOCK_SHOP',
                    itemId,
                    qty: nextQty,
                    note: `Stok Toko [${itemId}] ${mode === 'set' ? 'diatur menjadi' : 'diubah dari ' + cur + ' menjadi'} ${nextQty}`
                });
                await kv.put(VAULT_KEY, JSON.stringify(vault));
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
                const now = Date.now();
                if (body && body.sandboxTest === true) {
                    const mVal = await validateMasterSessionToken(request, kv, now);
                    if (mVal.valid) {
                        await touchOnlineCache(ctx, accountId, now);
                        return jsonResponse({ ok: true, sandboxSimulated: true, itemId, qty, serverTime: now }, 200);
                    }
                }

                const [vaultRaw, eco] = await Promise.all([
                    kvGetJson(kv, VAULT_KEY).catch(() => null),
                    loadNormalizedEcosystem(kv)
                ]);
                const vault = normalizeVaultDoc(vaultRaw, now);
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
                pushVaultLog(vault, {
                    type: 'SHOP_BUY',
                    accountId,
                    itemId,
                    qty,
                    amount: pricePaid,
                    note: `${accountId} beli ${itemId} ×${qty} (+${pricePaid.toLocaleString('id-ID')} Gold → Brankas Admin)`
                });
                await Promise.all([
                    kv.put(VAULT_KEY, JSON.stringify(vault)),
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
                const now = Date.now();
                const vault = normalizeVaultDoc(await kvGetJson(kv, VAULT_KEY).catch(() => null), now);
                const available = Math.max(0, vault.towerPoolGold);
                const awardedGold = Math.min(requestedGold, available);
                if (awardedGold > 0) {
                    vault.towerPoolGold = available - awardedGold;
                    vault.updatedAt = now;
                    pushVaultLog(vault, {
                        type: `REWARD_${source.toUpperCase()}`,
                        accountId,
                        amount: awardedGold,
                        note: `${accountId} klaim ${awardedGold.toLocaleString('id-ID')} Gold dari ${source} (Sisa Kas: ${vault.towerPoolGold.toLocaleString('id-ID')})`
                    });
                    await kv.put(VAULT_KEY, JSON.stringify(vault));
                    await purgeEcosystemEdgeCache();
                }
                await touchOnlineCache(ctx, accountId, now);
                return jsonResponse({
                    ok: true,
                    accountId,
                    source,
                    requestedGold,
                    awardedGold,
                    poolEmpty: vault.towerPoolGold <= 0,
                    towerPoolGold: vault.towerPoolGold,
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
                const now = Date.now();
                const goldEach = Math.max(0, Math.floor(Number(gift.gold) || 0));
                const deductFromVault = body.deductFromVault !== false && goldEach > 0 && targetId !== 'ALL';
                let vault = normalizeVaultDoc(await kvGetJson(kv, VAULT_KEY).catch(() => null), now);
                if (deductFromVault) {
                    if (vault.adminVaultGold < goldEach) {
                        return jsonResponse({
                            ok: false,
                            error: `Saldo Brankas Admin (${vault.adminVaultGold.toLocaleString('id-ID')} Gold) tidak mencukupi untuk hadiah ${goldEach.toLocaleString('id-ID')} Gold.`
                        }, 409);
                    }
                    vault.adminVaultGold -= goldEach;
                    vault.updatedAt = now;
                    pushVaultLog(vault, {
                        type: 'ADMIN_GIFT_GOLD',
                        accountId: targetId,
                        amount: goldEach,
                        note: `Hadiah Admin ke ${targetId}: -${goldEach.toLocaleString('id-ID')} Gold dari Brankas Admin`
                    });
                    await kv.put(VAULT_KEY, JSON.stringify(vault));
                }
                const giftKey = `gift:${targetId}:${String(gift.id).trim()}`;
                await kv.put(giftKey, JSON.stringify({ ...gift, createdAt: gift.createdAt || now }));
                return jsonResponse({ ok: true, key: giftKey, gift, vault, serverTime: now }, 200);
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
                const eco = await loadNormalizedEcosystem(kv);
                const tier = eco.rankConfig.tiers.find((t) => t.code === rankCode);
                if (!tier) {
                    return jsonResponse({ ok: false, error: `Rank ${rankCode} tidak ditemukan di config:ecosystem.` }, 400);
                }
                const pKey = `player:${accountId}`;
                const pDoc = (await kvGetJson(kv, pKey).catch(() => null)) || { accountId };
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
                await kv.put(pKey, JSON.stringify(pDoc));
                return jsonResponse({ ok: true, accountId, rankCode: tier.code, rankStars, rankPatch: patch, serverTime: now }, 200);
            }

            /* ================================================================
               MASTER KEY AUTHENTICATION (SHA-256 + 15-MENIT LOCKOUT)
               ================================================================ */
            if (path === '/admin/master/status' && request.method === 'GET') {
                const now = Date.now();
                const [sec, sesVal] = await Promise.all([
                    kvGetJson(kv, MASTER_SECURITY_KEY).catch(() => null),
                    validateMasterSessionToken(request, kv, now)
                ]);
                return jsonResponse({
                    ok: true,
                    configured: Boolean(sec && sec.hash && sec.salt),
                    updatedAt: (sec && Number(sec.updatedAt)) || 0,
                    sessionValid: Boolean(sesVal && sesVal.valid),
                    serverTime: now
                }, 200);
            }

            if (path === '/admin/master/setup' && request.method === 'POST') {
                if (!checkAdminAuthIfConfigured(request, env, MASTER_SECURITY_KEY)) {
                    return jsonResponse({ ok: false, error: 'Unauthorized Master Key setup.' }, 401);
                }
                const body = await request.json().catch(() => null);
                const rawKey = String((body && body.masterKey) || '').trim();
                if (rawKey.length < 8) {
                    return jsonResponse({ ok: false, error: 'Kunci Master minimal 8 karakter (disarankan ALTA-MASTER-XXXX).' }, 400);
                }
                const now = Date.now();
                const existing = await kvGetJson(kv, MASTER_SECURITY_KEY).catch(() => null);
                if (existing && existing.hash && !body.confirmOverwrite) {
                    return jsonResponse({ ok: false, error: 'Kunci Master sudah terpasang. Gunakan fitur Rotasi / Konfirmasi Timpa.' }, 409);
                }
                const salt = randomHex(16);
                const hash = await sha256Hex(`${salt}:${rawKey}`);
                const secDoc = {
                    algo: 'SHA-256',
                    salt,
                    hash,
                    sessions: [],
                    createdAt: (existing && existing.createdAt) || now,
                    updatedAt: now
                };
                await kv.put(MASTER_SECURITY_KEY, JSON.stringify(secDoc));
                return jsonResponse({ ok: true, configured: true, updatedAt: now }, 200);
            }

            if (path === '/admin/master/verify' && request.method === 'POST') {
                const now = Date.now();
                const lock = await getMasterLockoutState(request, now);
                if (lock.lockedUntil > now) {
                    const retryAfterSec = Math.max(1, Math.ceil((lock.lockedUntil - now) / 1000));
                    return jsonResponse({
                        ok: false,
                        lockedOut: true,
                        retryAfterSec,
                        error: `Terlalu banyak percobaan salah. Terkunci selama ${Math.ceil(retryAfterSec / 60)} menit.`
                    }, 429);
                }
                const body = await request.json().catch(() => null);
                const rawKey = String((body && body.masterKey) || '').trim();
                const sec = await kvGetJson(kv, MASTER_SECURITY_KEY).catch(() => null);
                if (!sec || !sec.hash || !sec.salt) {
                    return jsonResponse({ ok: false, notConfigured: true, error: 'Kunci Master belum diatur di panel Admin.' }, 404);
                }
                const candidateHash = await sha256Hex(`${sec.salt}:${rawKey}`);
                if (!safeTimingEqualHex(candidateHash, sec.hash)) {
                    const nextFails = lock.fails + 1;
                    const lockedUntil = nextFails >= MASTER_LOCKOUT_MAX_FAILS ? (now + MASTER_LOCKOUT_MS) : 0;
                    await setMasterLockoutState(request, { fails: nextFails, lockedUntil });
                    const remaining = Math.max(0, MASTER_LOCKOUT_MAX_FAILS - nextFails);
                    return jsonResponse({
                        ok: false,
                        lockedOut: Boolean(lockedUntil),
                        remainingAttempts: remaining,
                        error: lockedUntil
                            ? 'Kunci Master salah 5x! Akses terkunci 15 menit.'
                            : `Kunci Master salah. Sisa percobaan: ${remaining}x.`
                    }, lockedUntil ? 429 : 403);
                }

                await setMasterLockoutState(request, { fails: 0, lockedUntil: 0 });
                const sessionToken = `AMST_${randomHex(24)}`;
                const tokenHash = await sha256Hex(sessionToken);
                const expiresAt = now + MASTER_SESSION_TTL_MS;
                const cleanSessions = (Array.isArray(sec.sessions) ? sec.sessions : [])
                    .filter((s) => s && Number(s.expiresAt) > now)
                    .slice(-9);
                cleanSessions.push({ tokenHash, issuedAt: now, expiresAt });
                sec.sessions = cleanSessions;
                await kv.put(MASTER_SECURITY_KEY, JSON.stringify(sec));
                return jsonResponse({
                    ok: true,
                    masterSessionToken: sessionToken,
                    expiresAt,
                    serverTime: now
                }, 200);
            }

            if (path === '/admin/master/rotate' && request.method === 'POST') {
                const now = Date.now();
                const mVal = await validateMasterSessionToken(request, kv, now);
                if (!checkAdminAuthIfConfigured(request, env, MASTER_SECURITY_KEY) && !mVal.valid) {
                    return jsonResponse({ ok: false, error: 'Unauthorized Master Key rotation.' }, 401);
                }
                const body = await request.json().catch(() => null);
                const rawKey = String((body && body.newMasterKey) || '').trim();
                if (rawKey.length < 8) {
                    return jsonResponse({ ok: false, error: 'Kunci Master baru minimal 8 karakter.' }, 400);
                }
                const existing = await kvGetJson(kv, MASTER_SECURITY_KEY).catch(() => null);
                const salt = randomHex(16);
                const hash = await sha256Hex(`${salt}:${rawKey}`);
                const secDoc = {
                    algo: 'SHA-256',
                    salt,
                    hash,
                    sessions: [],
                    createdAt: (existing && existing.createdAt) || now,
                    updatedAt: now
                };
                await kv.put(MASTER_SECURITY_KEY, JSON.stringify(secDoc));
                return jsonResponse({ ok: true, rotated: true, updatedAt: now }, 200);
            }

            if (path === '/admin/master/logout' && request.method === 'POST') {
                const now = Date.now();
                const mVal = await validateMasterSessionToken(request, kv, now);
                if (mVal.valid && mVal.sec) {
                    mVal.sec.sessions = (mVal.sec.sessions || []).filter((s) => s && !safeTimingEqualHex(s.tokenHash, mVal.tokenHash));
                    await kv.put(MASTER_SECURITY_KEY, JSON.stringify(mVal.sec));
                }
                return jsonResponse({ ok: true, loggedOut: true, serverTime: now }, 200);
            }

            /* ================================================================
               BUG REPORT, KUNCI BUG AUTO-HEAL & BUG AI (`logs:bug_reports`)
               ================================================================ */
            if (path === '/bugs/report' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accountId = normalizeAccountId(body && body.accountId);
                const message = String((body && body.message) || '').trim().slice(0, 1200);
                if (!isValidAccountId(accountId) || !message) {
                    return jsonResponse({ ok: false, error: 'accountId dan deskripsi bug wajib diisi.' }, 400);
                }
                const now = Date.now();
                const existing = await kvGetJson(kv, BUG_REPORTS_KEY).catch(() => null);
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
                    kv.put(BUG_REPORTS_KEY, JSON.stringify(nextList)),
                    touchOnlineCache(ctx, accountId, now)
                ]);
                return jsonResponse({ ok: true, report, serverTime: now }, 200);
            }

            if (path === '/admin/bugs/list' && request.method === 'GET') {
                if (!checkAdminAuthIfConfigured(request, env, BUG_REPORTS_KEY)) {
                    return jsonResponse({ ok: false, error: 'Unauthorized bug list read.' }, 401);
                }
                const list = await kvGetJson(kv, BUG_REPORTS_KEY).catch(() => null);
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
                const [listRaw, eco, vaultRaw] = await Promise.all([
                    kvGetJson(kv, BUG_REPORTS_KEY).catch(() => null),
                    loadNormalizedEcosystem(kv),
                    kvGetJson(kv, VAULT_KEY).catch(() => null)
                ]);
                const bugs = Array.isArray(listRaw) ? listRaw.slice() : [];
                const vault = normalizeVaultDoc(vaultRaw, now);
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
                    const pDoc = isValidAccountId(accId) ? await kvGetJson(kv, pKey).catch(() => null) : null;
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
                        await kv.put(pKey, JSON.stringify(pDoc));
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
                        `Kas Menara KV  : ${vault.towerPoolGold.toLocaleString('id-ID')} Gold`,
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
                        'Analisa akar masalah pada index.html / admin.html / worker.js berdasarkan gejala dan snapshot state di atas, lalu berikan patch yang aman tanpa merusak segel ALTA-VAULT.'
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

                await kv.put(BUG_REPORTS_KEY, JSON.stringify(bugs));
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
                const listRaw = await kvGetJson(kv, BUG_REPORTS_KEY).catch(() => null);
                const bugs = Array.isArray(listRaw) ? listRaw.slice() : [];
                const idx = bugs.findIndex((b) => b && b.id === bugId);
                if (idx < 0) return jsonResponse({ ok: false, error: 'Laporan bug tidak ditemukan.' }, 404);
                bugs[idx] = {
                    ...bugs[idx],
                    status,
                    resolution: body.resolution !== undefined ? String(body.resolution).slice(0, 240) : bugs[idx].resolution,
                    updatedAt: now
                };
                await kv.put(BUG_REPORTS_KEY, JSON.stringify(bugs));
                return jsonResponse({ ok: true, bug: bugs[idx], bugs, serverTime: now }, 200);
            }

            /* ================================================================
               ADMIN FAST BOOTSTRAP (1x PARALLEL CALL)
               ================================================================ */
            if (path === '/api/admin/bootstrap' && request.method === 'GET') {
                if (!checkAdminAuthIfConfigured(request, env, 'config:bootstrap')) {
                    return jsonResponse({ ok: false, error: 'Unauthorized admin bootstrap.' }, 401);
                }
                const now = Date.now();
                const [
                    onlineCount,
                    vaultRaw,
                    eco,
                    ticketRes,
                    bugsRaw,
                    masterSec,
                    adminProfileRaw,
                    gdConfig,
                    catDrivePtr,
                    playerAudit,
                    chatKeys
                ] = await Promise.all([
                    getOnlinePlayerCount(now),
                    kvGetJson(kv, VAULT_KEY).catch(() => null),
                    loadNormalizedEcosystem(kv),
                    getUniqueTicketsWithSweep(kv, now),
                    kvGetJson(kv, BUG_REPORTS_KEY).catch(() => null),
                    kvGetJson(kv, MASTER_SECURITY_KEY).catch(() => null),
                    kvGetJson(kv, 'config:admin_profile').catch(() => null),
                    kvGetJson(kv, 'config:google_drive').catch(() => null),
                    getCatalogDrivePointerCached(request, ctx, kv).catch(() => null),
                    computeTotalPlayerGold(kv),
                    kvListAllKeys(kv, 'chat:admin:').catch(() => [])
                ]);

                const vault = normalizeVaultDoc(vaultRaw, now);
                const bugs = Array.isArray(bugsRaw) ? bugsRaw : [];
                let unreadInbox = 0;
                let openRequests = 0;
                await Promise.all(chatKeys.map(async (k) => {
                    const doc = await kvGetJson(kv, k).catch(() => null);
                    if (!doc || typeof doc !== 'object') return;
                    unreadInbox += Math.max(0, parseInt(doc.unreadForAdmin, 10) || 0);
                    const reqs = Array.isArray(doc.requests) ? doc.requests : [];
                    openRequests += reqs.filter((r) => r && (r.status === 'pending' || r.status === 'processing')).length;
                }));

                return jsonResponse({
                    ok: true,
                    onlineCount,
                    vault,
                    totalPlayerGold: playerAudit.totalPlayerGold,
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
                        configured: Boolean(masterSec && masterSec.hash && masterSec.salt),
                        updatedAt: (masterSec && Number(masterSec.updatedAt)) || 0
                    },
                    adminProfile: computeAdminProfile(adminProfileRaw, now),
                    googleDrive: gdConfig || null,
                    catalogDrive: catDrivePtr || null,
                    inboxSummary: { unreadInbox, openRequests, totalThreads: chatKeys.length },
                    players: playerAudit.players,
                    serverTime: now
                }, 200);
            }

            /* ================================================================
               GENERIC KV GET / LIST / SET / DELETE
               ================================================================ */
            if (path === '/get' && request.method === 'GET') {
                const key = String(url.searchParams.get('key') || '').trim();
                if (!key) {
                    return jsonResponse({ ok: false, error: 'Parameter key wajib diisi.' }, 400);
                }
                if (key === MASTER_SECURITY_KEY) {
                    return jsonResponse({ ok: false, error: 'Key terproteksi tidak dapat dibaca langsung.' }, 403);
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

            if (path === '/list' && request.method === 'GET') {
                const prefix = String(url.searchParams.get('prefix') || '');
                const allKeys = await kvListAllKeys(kv, prefix);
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
                if (!checkAdminAuthIfConfigured(request, env, key)) {
                    return jsonResponse({ ok: false, error: 'Unauthorized admin write.' }, 401);
                }

                const val = body.value;
                if (key === CATALOG_DRIVE_CONFIG_KEY && val && typeof val === 'object' && val.driveFileId && !isValidDriveFileId(String(val.driveFileId))) {
                    return jsonResponse({ ok: false, error: 'Format driveFileId Google Drive tidak valid.' }, 400);
                }

                const serialized = typeof val === 'string' ? val : JSON.stringify(val === undefined ? null : val);
                const putOpts = {};
                if (key.startsWith('presence:')) {
                    putOpts.expirationTtl = 86400;
                } else if (Number.isFinite(Number(body.expirationTtl)) && Number(body.expirationTtl) >= 60) {
                    putOpts.expirationTtl = Math.floor(Number(body.expirationTtl));
                }

                const now = Date.now();
                const piggyMeta = extractPiggybackFromSet(key, body, val);
                const writeTasks = [kv.put(key, serialized, putOpts)];
                if (piggyMeta) {
                    writeTasks.push(touchPresencePiggyback(kv, piggyMeta, now));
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
                await kv.delete(key);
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
                const [, ptr, onlineCount] = await Promise.all([
                    kv.put(`presence:${accountId}`, JSON.stringify(payload), { expirationTtl: 86400 }),
                    getCatalogDrivePointerCached(request, ctx, kv).catch(() => null),
                    isOnline ? touchOnlineCache(ctx, accountId, now) : getOnlinePlayerCount(now)
                ]);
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
                if (!checkAdminAuthIfConfigured(request, env, 'config:admin_profile')) {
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
                    }, now),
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
                const mine = keys.filter((k) => k.includes(`:${accountId}`));
                const byFriend = {};
                let totalUnread = 0;
                await Promise.all(mine.map(async (k) => {
                    const doc = await kvGetJson(kv, k).catch(() => null);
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
                const chatWrites = [kv.put(key, JSON.stringify(thread))];
                if (senderRole === 'player') {
                    chatWrites.push(touchPresencePiggyback(kv, {
                        accountId,
                        playerName,
                        level: playerLevel,
                        job: playerJob
                    }, now));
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
                    kvGetJson(kv, key).catch(() => null),
                    getCatalogDrivePointerCached(request, ctx, kv).catch(() => null),
                    kvGetJson(kv, `player:${accountId}`).catch(() => null)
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
                const keys = await kvListAllKeys(kv, 'chat:admin:');
                const threads = [];
                let totalUnread = 0;
                let totalOpenRequests = 0;
                await Promise.all(keys.map(async (k) => {
                    const doc = await kvGetJson(kv, k).catch(() => null);
                    if (!doc || typeof doc !== 'object') return;
                    const accId = normalizeAccountId(doc.accountId || k.slice('chat:admin:'.length));
                    if (!isValidAccountId(accId)) return;
                    const pres = await kvGetJson(kv, `presence:${accId}`).catch(() => null);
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
                const category = String((body && body.category) || 'Request Hadiah').trim().slice(0, 48) || 'Request Hadiah';
                const detail = String((body && body.detail) || '').trim().slice(0, 500);
                if (!detail) {
                    return jsonResponse({ ok: false, error: 'Detail request tidak boleh kosong.' }, 400);
                }
                const now = Date.now();
                const key = `chat:admin:${accountId}`;
                const existing = (await kvGetJson(kv, key).catch(() => null)) || {};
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
                    kv.put(key, JSON.stringify(thread)),
                    touchPresencePiggyback(kv, {
                        accountId,
                        playerName,
                        level: playerLevel,
                        job: playerJob
                    }, now),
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
                const existing = (await kvGetJson(kv, key).catch(() => null)) || {};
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
                await kv.put(key, JSON.stringify(thread));
                return jsonResponse({ ok: true, ticket: updatedTicket, requests: nextRequests, thread, serverTime: now }, 200);
            }

            if (path === '/chat/admin/ticket/claim' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accountId = normalizeAccountId(body && body.accountId);
                const ticketId = String((body && body.ticketId) || '').trim();
                if (!isValidAccountId(accountId) || !ticketId) {
                    return jsonResponse({ ok: false, error: 'accountId dan ticketId wajib diisi.' }, 400);
                }
                const now = Date.now();
                const key = `chat:admin:${accountId}`;
                const existing = (await kvGetJson(kv, key).catch(() => null)) || {};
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
                    kv.put(key, JSON.stringify(thread)),
                    touchPresencePiggyback(kv, {
                        accountId,
                        playerName: thread.playerName,
                        level: thread.playerLevel,
                        job: thread.playerJob
                    }, now),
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
                    kvGetJson(kv, chatKey).catch(() => null),
                    kvGetJson(kv, playerKey).catch(() => null)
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
                        ? '🎵 Izin Musik MP3 Kustom telah AKTIF untuk akunmu! Buka menu Sistem/Karakter untuk mengunggah MP3 pribadi (0 Kuota KV).'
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
                const writes = [kv.put(chatKey, JSON.stringify(thread))];
                if (existingPlayer && typeof existingPlayer === 'object') {
                    writes.push(kv.put(playerKey, JSON.stringify({
                        ...existingPlayer,
                        customMusicUnlocked: unlocked,
                        customMusicUpdatedAt: now
                    })));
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
                    const gdCfg = await kvGetJson(kv, 'config:google_drive').catch(() => null);
                    if (gdCfg && typeof gdCfg === 'object' && gdCfg.catalogCacheEnabled !== false) {
                        targetFileId = String(gdCfg.catalogFileId || '').trim().replace(/[^A-Za-z0-9_-]/g, '');
                        directUrl = String(gdCfg.catalogUrl || '').trim();
                    }
                }
                if (!targetFileId && !directUrl) {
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
                    updatedAt: rawJson.updatedAt || Date.now(),
                    items: Array.isArray(rawJson.items) ? rawJson.items : (Array.isArray(rawJson) ? rawJson : [])
                });
                const resp = new Response(payload, {
                    status: 200,
                    headers: {
                        'Content-Type': 'application/json; charset=utf-8',
                        'Access-Control-Allow-Origin': '*',
                        'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
                        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Alta-Master-Token',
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

            // ---------- 3 ARTEFAK TIKET 1:1 EKSKLUSIF SERVER (AUTO-RECALL 24 JAM + SOULBOUND) ----------
            if (path === '/artifacts/tickets' && request.method === 'GET') {
                const now = Date.now();
                const { tickets, expiredChanged, autoExpiredList } = await getUniqueTicketsWithSweep(kv, now);
                return jsonResponse({ ok: true, tickets, expiredChanged, autoExpiredList, serverTime: now }, 200);
            }

            if (path === '/admin/tickets/assign' && request.method === 'POST') {
                if (!checkAdminAuthIfConfigured(request, env, UNIQUE_TICKETS_KEY)) {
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
                const now = Date.now();
                const [ticketRes, playerDoc, presDoc] = await Promise.all([
                    getUniqueTicketsWithSweep(kv, now),
                    kvGetJson(kv, `player:${targetId}`).catch(() => null),
                    kvGetJson(kv, `presence:${targetId}`).catch(() => null)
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
                await kv.put(UNIQUE_TICKETS_KEY, JSON.stringify(tickets));
                return jsonResponse({ ok: true, ticket: tickets[rank], tickets, serverTime: now }, 200);
            }

            if (path === '/admin/tickets/recall' && request.method === 'POST') {
                if (!checkAdminAuthIfConfigured(request, env, UNIQUE_TICKETS_KEY)) {
                    return jsonResponse({ ok: false, error: 'Unauthorized admin ticket recall.' }, 401);
                }
                const body = await request.json().catch(() => null);
                const rank = String((body && body.rank) || '').trim().toUpperCase();
                if (!UNIQUE_TICKET_RANKS.includes(rank)) {
                    return jsonResponse({ ok: false, error: 'Rank tiket harus EMAS, PERAK, atau KAYU.' }, 400);
                }
                const now = Date.now();
                const { tickets } = await getUniqueTicketsWithSweep(kv, now);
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
                await kv.put(UNIQUE_TICKETS_KEY, JSON.stringify(tickets));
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
                if (!isValidPlayerKey(playerKey)) {
                    return jsonResponse({ ok: false, error: 'Kunci Player (ALTA-KEY) wajib valid untuk memakai Tiket 1:1.' }, 403);
                }
                const now = Date.now();
                const [ticketRes, playerDoc, pkeyDoc] = await Promise.all([
                    getUniqueTicketsWithSweep(kv, now),
                    kvGetJson(kv, `player:${accountId}`).catch(() => null),
                    kvGetJson(kv, `pkey:${playerKey}`).catch(() => null)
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
                    return jsonResponse({ ok: false, error: 'Kunci Player 1:1 tidak cocok dengan kunci aktif server.' }, 403);
                }
                if (pkeyDoc && (pkeyDoc.active === false || normalizeAccountId(pkeyDoc.accountId) !== accountId)) {
                    return jsonResponse({ ok: false, error: 'Kunci Player 1:1 sudah dicabut atau tidak sesuai dengan akun.' }, 403);
                }
                const matchesPlayerDoc = Boolean(playerDoc && playerDoc.activeKey && normalizePlayerKey(playerDoc.activeKey) === playerKey);
                const matchesPkeyDoc = Boolean(pkeyDoc && pkeyDoc.active !== false && normalizeAccountId(pkeyDoc.accountId) === accountId);
                if (!matchesPlayerDoc && !matchesPkeyDoc) {
                    return jsonResponse({ ok: false, error: 'Kunci Player 1:1 belum tersinkron di server KV untuk akun ini.' }, 403);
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
                    kv.put(UNIQUE_TICKETS_KEY, JSON.stringify(tickets)),
                    touchPresencePiggyback(kv, {
                        accountId,
                        playerName: usedByName,
                        level: (playerDoc && playerDoc.level) || 1,
                        job: (body && body.playerJob) || 'Adventurer'
                    }, now),
                    touchOnlineCache(ctx, accountId, now)
                ]);
                return jsonResponse({ ok: true, usedTicket, tickets, serverTime: now }, 200);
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
