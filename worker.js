/**
 * ALTA Social & Cloud Sync Backend (Cloudflare Workers + KV)
 * Binding yang dibutuhkan di wrangler.toml / Dashboard Workers:
 * - KV Namespace binding: ALTA_KV (atau ALTA_SOCIAL_KV)
 * - Optional Secret (jika ingin proteksi tulis kunci admin): ADMIN_SECRET / ADMIN_TOKEN
 */

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Expose-Headers': 'X-Alta-Catalog-Version, X-Alta-Cache',
    'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    'Pragma': 'no-cache',
    'Expires': '0'
};

const PRESENCE_ONLINE_WINDOW_MS = 180000;
const PRESENCE_CACHE_MAX_AGE_SEC = 30;
const CATALOG_DRIVE_CONFIG_KEY = 'config:catalog_drive';
const CATALOG_EDGE_CACHE_MAX_AGE_SEC = 86400;
const CATALOG_POINTER_CACHE_MAX_AGE_SEC = 60;

const CACHEABLE_PRESENCE_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Expose-Headers': 'X-Alta-Catalog-Version, X-Alta-Cache',
    'Cache-Control': `public, max-age=${PRESENCE_CACHE_MAX_AGE_SEC}`
};

const CACHEABLE_CATALOG_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Expose-Headers': 'X-Alta-Catalog-Version, X-Alta-Cache',
    'Cache-Control': `public, max-age=${CATALOG_EDGE_CACHE_MAX_AGE_SEC}`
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
    'artifacts:'
];

const UNIQUE_TICKETS_KEY = 'artifacts:unique_tickets';
const UNIQUE_TICKET_RANKS = ['EMAS', 'PERAK', 'KAYU'];

function buildDefaultUniqueTickets() {
    return {
        EMAS: { rank: 'EMAS', holderId: null, holderName: 'Admin ALTA', lockedToId: null, lastUsedBy: null, useCount: 0 },
        PERAK: { rank: 'PERAK', holderId: null, holderName: 'Admin ALTA', lockedToId: null, lastUsedBy: null, useCount: 0 },
        KAYU: { rank: 'KAYU', holderId: null, holderName: 'Admin ALTA', lockedToId: null, lastUsedBy: null, useCount: 0 }
    };
}

function normalizeUniqueTicketsDoc(raw) {
    const def = buildDefaultUniqueTickets();
    const src = (raw && typeof raw === 'object') ? raw : {};
    UNIQUE_TICKET_RANKS.forEach((rank) => {
        const entry = (src[rank] && typeof src[rank] === 'object') ? src[rank] : {};
        const hId = entry.holderId ? normalizeAccountId(entry.holderId) : '';
        const lId = entry.lockedToId ? normalizeAccountId(entry.lockedToId) : '';
        const validLock = Boolean(hId && lId && hId === lId && isValidAccountId(hId));
        def[rank] = {
            rank,
            holderId: validLock ? hId : null,
            holderName: validLock ? (String(entry.holderName || hId).trim().slice(0, 48) || hId) : 'Admin ALTA',
            lockedToId: validLock ? lId : null,
            lastUsedBy: entry.lastUsedBy ? normalizeAccountId(entry.lastUsedBy) : null,
            ...(entry.lastUsedByName ? { lastUsedByName: String(entry.lastUsedByName).trim().slice(0, 48) } : {}),
            ...(Number(entry.assignedAt) > 0 && validLock ? { assignedAt: Number(entry.assignedAt) } : {}),
            ...(Number(entry.lastUsedAt) > 0 ? { lastUsedAt: Number(entry.lastUsedAt) } : {}),
            useCount: Math.max(0, parseInt(entry.useCount, 10) || 0)
        };
    });
    return def;
}

function normalizePlayerKey(raw) {
    return String(raw || '').trim().toUpperCase();
}

function isValidPlayerKey(key) {
    return /^ALTA-KEY-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(normalizePlayerKey(key));
}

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
            const ptr = kv ? await getCatalogDrivePointerCached(request, ctx, kv).catch(() => null) : null;
            const catVer = ptr ? (Number(ptr.catalogVersion) || 0) : 0;
            return jsonResponse({
                ok: Boolean(kv),
                service: 'alta-social-backend',
                online: Boolean(kv),
                kvBound: Boolean(kv),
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

            if (path === '/get' && request.method === 'GET') {
                const key = String(url.searchParams.get('key') || '').trim();
                if (!key) {
                    return jsonResponse({ ok: false, error: 'Parameter key wajib diisi.' }, 400);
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
                }
                await Promise.all(writeTasks);
                if (key === CATALOG_DRIVE_CONFIG_KEY) {
                    await purgeCatalogEdgeCaches(request, val && val.catalogVersion ? String(val.catalogVersion) : '');
                }
                return jsonResponse({ ok: true, key, saved: true, piggybackUpdated: Boolean(piggyMeta), updatedAt: now }, 200);
            }

            if (path === '/delete' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const key = body && body.key ? String(body.key).trim() : '';
                if (!key) {
                    return jsonResponse({ ok: false, error: 'Body JSON wajib berisi key.' }, 400);
                }
                if (!checkAdminAuthIfConfigured(request, env, key)) {
                    return jsonResponse({ ok: false, error: 'Unauthorized admin delete.' }, 401);
                }
                await kv.delete(key);
                if (key === CATALOG_DRIVE_CONFIG_KEY) {
                    await purgeCatalogEdgeCaches(request);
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
                const [, ptr] = await Promise.all([
                    kv.put(`presence:${accountId}`, JSON.stringify(payload), { expirationTtl: 86400 }),
                    getCatalogDrivePointerCached(request, ctx, kv).catch(() => null)
                ]);
                const catVer = ptr ? (Number(ptr.catalogVersion) || 0) : 0;
                return jsonResponse({
                    ok: true,
                    presence: payload,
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
                    customMusicUnlocked: false,
                    requests: [],
                    messages: []
                };
                if (!Array.isArray(existing.requests)) existing.requests = [];
                existing.customMusicUnlocked = Boolean(existing.customMusicUnlocked);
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
                    const openRequestCount = reqs.filter(r => r && (r.status === 'pending' || r.status === 'processing')).length;
                    totalOpenRequests += openRequestCount;
                    threads.push({
                        accountId: accId,
                        playerName: (pres && pres.playerName) || doc.playerName || accId,
                        playerLevel: Math.max(1, parseInt((pres && pres.level) || doc.playerLevel, 10) || 1),
                        playerJob: (pres && pres.job) || doc.playerJob || 'Adventurer',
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
                    }, now)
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
                const nextRequests = prevRequests.map(r => {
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
                const nextRequests = prevRequests.map(r => {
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
                    }, now)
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
                const thread = {
                    accountId,
                    playerName: chatDoc.playerName || (existingPlayer && existingPlayer.playerName) || accountId,
                    playerLevel: Math.max(1, parseInt(chatDoc.playerLevel || (existingPlayer && existingPlayer.level), 10) || 1),
                    playerJob: chatDoc.playerJob || 'Adventurer',
                    unreadForAdmin: Math.max(0, parseInt(chatDoc.unreadForAdmin, 10) || 0),
                    unreadForPlayer: Math.max(0, parseInt(chatDoc.unreadForPlayer, 10) || 0) + (unlocked ? 1 : 0),
                    lastMessageAt: Number(chatDoc.lastMessageAt) || now,
                    lastSenderRole: 'admin',
                    lastPreview: unlocked ? '🎵 Izin Musik MP3 Kustom diaktifkan!' : '🔒 Izin Musik MP3 Kustom dicabut.',
                    customMusicUnlocked: unlocked,
                    customMusicUpdatedAt: now,
                    requests: Array.isArray(chatDoc.requests) ? chatDoc.requests : [],
                    messages: Array.isArray(chatDoc.messages) ? chatDoc.messages : []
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
                        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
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

            // ---------- 3 ARTEFAK TIKET 1:1 EKSKLUSIF SERVER (0 KEPEMILIKAN / SOULBOUND) ----------
            if (path === '/artifacts/tickets' && request.method === 'GET') {
                const rawTickets = await kvGetJson(kv, UNIQUE_TICKETS_KEY).catch(() => null);
                const tickets = normalizeUniqueTicketsDoc(rawTickets);
                return jsonResponse({ ok: true, tickets, serverTime: Date.now() }, 200);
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
                const [rawTickets, playerDoc, presDoc] = await Promise.all([
                    kvGetJson(kv, UNIQUE_TICKETS_KEY).catch(() => null),
                    kvGetJson(kv, `player:${targetId}`).catch(() => null),
                    kvGetJson(kv, `presence:${targetId}`).catch(() => null)
                ]);
                const tickets = normalizeUniqueTicketsDoc(rawTickets);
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
                    assignedAt: now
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
                const rawTickets = await kvGetJson(kv, UNIQUE_TICKETS_KEY).catch(() => null);
                const tickets = normalizeUniqueTicketsDoc(rawTickets);
                const cur = tickets[rank];
                tickets[rank] = {
                    rank,
                    holderId: null,
                    holderName: 'Admin ALTA',
                    lockedToId: null,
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
                const [rawTickets, playerDoc, pkeyDoc] = await Promise.all([
                    kvGetJson(kv, UNIQUE_TICKETS_KEY).catch(() => null),
                    kvGetJson(kv, `player:${accountId}`).catch(() => null),
                    kvGetJson(kv, `pkey:${playerKey}`).catch(() => null)
                ]);
                const tickets = normalizeUniqueTicketsDoc(rawTickets);
                const cur = tickets[rank];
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
                    }, now)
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
