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

function jsonResponse(payload, status = 200) {
    return new Response(JSON.stringify(payload), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            ...CORS_HEADERS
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

export default {
    async fetch(request, env) {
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

                await kv.put(key, serialized, putOpts);
                return jsonResponse({ ok: true, key, saved: true, updatedAt: Date.now() }, 200);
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

            return jsonResponse({ ok: false, error: 'Endpoint tidak ditemukan.' }, 404);
        } catch (err) {
            return jsonResponse({
                ok: false,
                error: (err && err.message) ? err.message : 'Internal Worker Error'
            }, 500);
        }
    }
};
