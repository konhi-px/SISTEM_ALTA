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
    'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    'Pragma': 'no-cache',
    'Expires': '0'
};

const PRESENCE_ONLINE_WINDOW_MS = 180000;
const PRESENCE_CACHE_MAX_AGE_SEC = 30;

const CACHEABLE_PRESENCE_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Cache-Control': `public, max-age=${PRESENCE_CACHE_MAX_AGE_SEC}`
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
    'shop:item:'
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

function normalizeAccountId(raw) {
    return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
}

function isValidAccountId(id) {
    return /^ALTA-[A-Z0-9]{4,16}$/.test(id);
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
            return jsonResponse({
                ok: Boolean(kv),
                service: 'alta-social-backend',
                online: Boolean(kv),
                kvBound: Boolean(kv),
                timestamp: Date.now()
            }, kv ? 200 : 503);
        }

        if (!kv) {
            return jsonResponse({
                ok: false,
                error: 'KV Namespace belum terikat (bind ALTA_KV di Cloudflare Worker).'
            }, 500);
        }

        try {
            if (path === '/get' && request.method === 'GET') {
                const key = String(url.searchParams.get('key') || '').trim();
                if (!key) {
                    return jsonResponse({ ok: false, error: 'Parameter key wajib diisi.' }, 400);
                }
                const raw = await kv.get(key, 'text');
                if (raw === null) {
                    return jsonResponse({ ok: true, key, found: false, value: null }, 200);
                }
                let parsed = raw;
                try {
                    parsed = JSON.parse(raw);
                } catch (_) {
                    parsed = raw;
                }
                return jsonResponse({ ok: true, key, found: true, value: parsed }, 200);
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
                await kv.put(`presence:${accountId}`, JSON.stringify(payload), { expirationTtl: 86400 });
                return jsonResponse({ ok: true, presence: payload, serverTime: now }, 200);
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
                const doc = await kvGetJson(kv, 'config:admin_profile').catch(() => null);
                const profile = computeAdminProfile(doc, now);
                return jsonResponse({ ok: true, profile, serverTime: now }, 200);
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
                if (viewer === 'admin' && !checkAdminAuthIfConfigured(request, env, 'config:admin_chat')) {
                    return jsonResponse({ ok: false, error: 'Unauthorized admin chat read.' }, 401);
                }
                if (!isValidAccountId(accountId)) {
                    return jsonResponse({ ok: false, error: 'Parameter accountId tidak valid.' }, 400);
                }
                const markRead = url.searchParams.get('markRead') !== '0';
                const now = Date.now();
                const key = `chat:admin:${accountId}`;
                const existing = (await kvGetJson(kv, key).catch(() => null)) || {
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
                return jsonResponse({
                    ok: true,
                    thread: existing,
                    messages: Array.isArray(existing.messages) ? existing.messages : [],
                    unreadForPlayer: Math.max(0, parseInt(existing.unreadForPlayer, 10) || 0),
                    unreadForAdmin: Math.max(0, parseInt(existing.unreadForAdmin, 10) || 0),
                    serverTime: now
                }, 200);
            }

            if (path === '/chat/admin/threads' && request.method === 'GET') {
                if (!checkAdminAuthIfConfigured(request, env, 'config:admin_chat')) {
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
