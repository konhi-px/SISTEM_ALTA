// security.js — Hardening 0-KV 3FA untuk konhi-px/SISTEM_ALTA
// JANGAN simpan secret di file ini. Isi semua secret di Cloudflare Dashboard.

export const ALLOWED_ORIGINS = new Set([
  'https://konhi-px.github.io',
  // Buka komentar di bawah hanya saat testing APK Capacitor:
  // 'https://localhost',
  // 'capacitor://localhost',
]);

const RP_ID = 'konhi-px.github.io';
const EXPECTED_ORIGIN = 'https://konhi-px.github.io';
const COOKIE_NAME = 'alta_admin';
const SESSION_TTL_SEC = 60 * 60 * 24 * 30; // 30 hari
const CHALLENGE_TTL_SEC = 120; // 2 menit
const MAX_AUTH_BODY_BYTES = 16 * 1024; // 16 KB

const enc = new TextEncoder();
const dec = new TextDecoder();

// Best-effort rate limit & anti-replay di level isolate (tetap pasang WAF Rule Cloudflare!)
const rateMap = new Map();
const usedChallenges = new Map();

function b64urlToBytes(str) {
  if (typeof str !== 'string' || !str.length) throw new Error('Invalid base64url');
  const pad = '='.repeat((4 - (str.length % 4)) % 4);
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToB64url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function concatBytes(a, b) {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

async function sha256Bytes(bytes) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

async function timingSafeEqualBytes(a, b) {
  const ha = await sha256Bytes(a);
  const hb = await sha256Bytes(b);
  let diff = 0;
  for (let i = 0; i < ha.length; i++) diff |= ha[i] ^ hb[i];
  return diff === 0;
}

async function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  return timingSafeEqualBytes(enc.encode(a), enc.encode(b));
}

async function importHmacKey(secret) {
  return crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

async function hmacSign(secret, dataStr) {
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(dataStr));
  return bytesToB64url(new Uint8Array(sig));
}

async function hmacVerify(secret, dataStr, sigB64u) {
  try {
    const key = await importHmacKey(secret);
    const sig = b64urlToBytes(sigB64u);
    return await crypto.subtle.verify('HMAC', key, sig, enc.encode(dataStr));
  } catch {
    return false;
  }
}

function assertEnvSecrets(env) {
  const required = [
    'ADMIN_MASTER_KEY',
    'SESSION_SECRET',
    'ALTA_KEY_PASSPHRASE',
    'ADMIN_WEBAUTHN_PUBKEY',
    'ADMIN_WEBAUTHN_CRED_ID',
  ];
  for (const k of required) {
    if (!env?.[k] || typeof env[k] !== 'string' || env[k].length < 8) {
      return false;
    }
  }
  return true;
}

export function getAllowedOrigin(request) {
  const origin = request.headers.get('Origin');
  if (origin && ALLOWED_ORIGINS.has(origin)) return origin;
  return null;
}

export function buildSecurityHeaders(request, extra = {}) {
  const headers = new Headers(extra);
  const origin = getAllowedOrigin(request);

  if (origin) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Credentials', 'true');
    headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Alta-CSRF');
    headers.set('Vary', 'Origin');
  }

  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  headers.set('Cache-Control', 'no-store');
  return headers;
}

export function jsonSecure(request, body, status = 200, extraHeaders = {}) {
  const headers = buildSecurityHeaders(request, {
    'Content-Type': 'application/json; charset=utf-8',
    ...extraHeaders,
  });
  return new Response(JSON.stringify(body), { status, headers });
}

export function handleCorsPreflight(request) {
  const origin = getAllowedOrigin(request);
  if (!origin) return new Response('Forbidden', { status: 403 });
  return new Response(null, { status: 204, headers: buildSecurityHeaders(request) });
}

export function isAllowedWriteOrigin(request) {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  return getAllowedOrigin(request) !== null;
}

export function checkRateLimit(request, bucket, maxReq = 8, windowMs = 60_000) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  if (rateMap.size > 5000) rateMap.clear();

  const entry = rateMap.get(key);
  if (!entry || now > entry.resetAt) {
    rateMap.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxReq) return false;
  entry.count += 1;
  return true;
}

async function readJsonLimited(request, maxBytes = MAX_AUTH_BODY_BYTES) {
  const cl = Number(request.headers.get('Content-Length') || 0);
  if (cl > maxBytes) throw new Error('PAYLOAD_TOO_LARGE');

  const buf = await request.arrayBuffer();
  if (buf.byteLength > maxBytes) throw new Error('PAYLOAD_TOO_LARGE');
  return JSON.parse(dec.decode(buf));
}

function parseCookie(cookieHeader, name) {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return part.slice(idx + 1).trim();
  }
  return null;
}

// Konversi signature WebAuthn ASN.1 DER -> IEEE P1363 (64 byte) untuk Web Crypto
function derToP1363(der) {
  let offset = 0;
  if (der[offset++] !== 0x30) throw new Error('Bad DER sequence');
  let seqLen = der[offset++];
  if (seqLen & 0x80) {
    if (seqLen !== 0x81) throw new Error('Unsupported DER length');
    seqLen = der[offset++];
  }
  if (offset + seqLen !== der.length) throw new Error('Invalid DER length');

  const readInt = () => {
    if (der[offset++] !== 0x02) throw new Error('Expected DER INTEGER');
    const len = der[offset++];
    let val = der.subarray(offset, offset + len);
    offset += len;
    if (val.length === 33 && val[0] === 0x00) val = val.subarray(1);
    if (val.length > 32) throw new Error('ECDSA integer > 32 bytes');
    const out = new Uint8Array(32);
    out.set(val, 32 - val.length);
    return out;
  };

  const r = readInt();
  const s = readInt();
  if (offset !== der.length) throw new Error('Trailing DER bytes');
  return concatBytes(r, s);
}

// Layer 2: Validasi file .alta-key (PBKDF2-SHA256 + AES-256-GCM)
async function decryptAndVerifyAltaKey(altaKeyObj, passphrase, expectedCredId) {
  if (!altaKeyObj || altaKeyObj.v !== 1) return false;
  const iter = Number(altaKeyObj.iter);
  if (!Number.isInteger(iter) || iter < 10_000 || iter > 100_000) return false;

  const salt = b64urlToBytes(altaKeyObj.salt);
  const iv = b64urlToBytes(altaKeyObj.iv);
  const ct = b64urlToBytes(altaKeyObj.ct);
  if (salt.length < 16 || salt.length > 32 || iv.length !== 12 || ct.length < 16) {
    return false;
  }

  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const aesKey = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );
  const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, ct);
  const payload = JSON.parse(dec.decode(plainBuf));

  if (payload?.role !== 'admin') return false;
  return timingSafeEqualStr(String(payload?.credId || ''), expectedCredId);
}

// Layer 3: Validasi WebAuthn ES256 (sidik jari wajib UV=1)
async function verifyWebAuthnAssertion({ assertion, expectedChallenge, spkiPubKeyB64u }) {
  if (!assertion?.clientDataJSON || !assertion?.authenticatorData || !assertion?.signature) {
    return false;
  }

  const clientDataBytes = b64urlToBytes(assertion.clientDataJSON);
  const cd = JSON.parse(dec.decode(clientDataBytes));
  if (cd.type !== 'webauthn.get') return false;
  if (cd.origin !== EXPECTED_ORIGIN) return false;
  if (!(await timingSafeEqualStr(cd.challenge, expectedChallenge))) return false;

  const authData = b64urlToBytes(assertion.authenticatorData);
  if (authData.length < 37) return false;

  const rpIdHash = authData.subarray(0, 32);
  const expectedRpHash = await sha256Bytes(enc.encode(RP_ID));
  if (!(await timingSafeEqualBytes(rpIdHash, expectedRpHash))) return false;

  const flags = authData[32];
  const userPresent = (flags & 0x01) !== 0;
  const userVerified = (flags & 0x04) !== 0;
  if (!userPresent || !userVerified) return false;

  const clientDataHash = await sha256Bytes(clientDataBytes);
  const signedData = concatBytes(authData, clientDataHash);
  const sigP1363 = derToP1363(b64urlToBytes(assertion.signature));

  const pubKey = await crypto.subtle.importKey(
    'spki',
    b64urlToBytes(spkiPubKeyB64u),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify']
  );

  return crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    pubKey,
    sigP1363,
    signedData
  );
}

// Endpoint: GET /api/admin/challenge
export async function handleAdminChallenge(request, env) {
  if (!assertEnvSecrets(env)) {
    return jsonSecure(request, { error: 'Server security config incomplete' }, 503);
  }
  if (!checkRateLimit(request, 'chal', 12, 60_000)) {
    return jsonSecure(request, { error: 'Too many requests' }, 429);
  }

  const nonce = bytesToB64url(crypto.getRandomValues(new Uint8Array(16)));
  const exp = Math.floor(Date.now() / 1000) + CHALLENGE_TTL_SEC;
  const payload = bytesToB64url(enc.encode(JSON.stringify({ n: nonce, exp })));
  const sig = await hmacSign(env.SESSION_SECRET, `chal:${payload}`);
  const challengeToken = `${payload}.${sig}`;
  const challenge = bytesToB64url(await sha256Bytes(enc.encode(challengeToken)));

  return jsonSecure(request, { challenge, challengeToken, rpId: RP_ID, expiresIn: CHALLENGE_TTL_SEC });
}

// Endpoint: POST /api/admin/login (3FA)
export async function handleAdminLogin3FA(request, env) {
  if (!assertEnvSecrets(env)) {
    return jsonSecure(request, { error: 'Server security config incomplete' }, 503);
  }
  if (!isAllowedWriteOrigin(request)) {
    return jsonSecure(request, { error: 'Forbidden origin' }, 403);
  }
  if (!checkRateLimit(request, 'login', 5, 60_000)) {
    return jsonSecure(request, { error: 'Too many attempts' }, 429);
  }

  let body;
  try {
    body = await readJsonLimited(request);
  } catch (e) {
    const code = e.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
    return jsonSecure(request, { error: 'Invalid request body' }, code);
  }

  const fail = () => jsonSecure(request, { error: 'Unauthorized' }, 401);

  try {
    const { masterKey, altaKey, challengeToken, assertion } = body || {};
    if (!masterKey || !altaKey || !challengeToken || !assertion) return fail();

    // Cek & konsumsi challenge stateless
    const parts = String(challengeToken).split('.');
    if (parts.length !== 2) return fail();
    const [chalPayload, chalSig] = parts;
    if (!(await hmacVerify(env.SESSION_SECRET, `chal:${chalPayload}`, chalSig))) return fail();

    const chalData = JSON.parse(dec.decode(b64urlToBytes(chalPayload)));
    const nowSec = Math.floor(Date.now() / 1000);
    if (!chalData?.exp || chalData.exp < nowSec) return fail();

    // Cegah replay di isolate yang sama
    for (const [k, exp] of usedChallenges) {
      if (exp < nowSec) usedChallenges.delete(k);
    }
    if (usedChallenges.has(chalPayload)) return fail();
    if (usedChallenges.size > 5000) usedChallenges.clear();
    usedChallenges.set(chalPayload, chalData.exp);

    const expectedChallenge = bytesToB64url(await sha256Bytes(enc.encode(challengeToken)));

    // 1. Master Key
    const okMaster = await timingSafeEqualStr(String(masterKey), env.ADMIN_MASTER_KEY);
    // 2. File .alta-key
    const okKeyFile = await decryptAndVerifyAltaKey(
      altaKey,
      env.ALTA_KEY_PASSPHRASE,
      env.ADMIN_WEBAUTHN_CRED_ID
    );
    // 3. WebAuthn ES256 (sidik jari)
    const okCredId = await timingSafeEqualStr(String(assertion.id || ''), env.ADMIN_WEBAUTHN_CRED_ID);
    const okBio = okCredId
      ? await verifyWebAuthnAssertion({
          assertion,
          expectedChallenge,
          spkiPubKeyB64u: env.ADMIN_WEBAUTHN_PUBKEY,
        })
      : false;

    if (!okMaster || !okKeyFile || !okBio) return fail();

    // Terbitkan sesi 30 hari stateless
    const csrf = bytesToB64url(crypto.getRandomValues(new Uint8Array(16)));
    const sessionObj = {
      sub: 'admin',
      cid: env.ADMIN_WEBAUTHN_CRED_ID,
      csrf,
      iat: nowSec,
      exp: nowSec + SESSION_TTL_SEC,
    };
    const sPayload = bytesToB64url(enc.encode(JSON.stringify(sessionObj)));
    const sSig = await hmacSign(env.SESSION_SECRET, `sess:${sPayload}`);
    const sessionToken = `${sPayload}.${sSig}`;

    const cookie = `${COOKIE_NAME}=${sessionToken}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=${SESSION_TTL_SEC}`;
    return jsonSecure(
      request,
      { ok: true, csrfToken: csrf, sessionToken, expiresIn: SESSION_TTL_SEC },
      200,
      { 'Set-Cookie': cookie }
    );
  } catch {
    return fail();
  }
}

// Guard untuk semua endpoint admin lainnya (/api/admin/*)
export async function verifyAdminRequest(request, env) {
  if (!assertEnvSecrets(env)) return { ok: false, status: 503, error: 'Server security config incomplete' };
  if (!isAllowedWriteOrigin(request)) return { ok: false, status: 403, error: 'Forbidden origin' };

  const authHeader = request.headers.get('Authorization') || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const cookieToken = parseCookie(request.headers.get('Cookie'), COOKIE_NAME);
  const token = bearerToken || cookieToken;
  if (!token) return { ok: false, status: 401, error: 'Unauthorized' };

  const parts = token.split('.');
  if (parts.length !== 2) return { ok: false, status: 401, error: 'Unauthorized' };
  const [sPayload, sSig] = parts;

  if (!(await hmacVerify(env.SESSION_SECRET, `sess:${sPayload}`, sSig))) {
    return { ok: false, status: 401, error: 'Unauthorized' };
  }

  let session;
  try {
    session = JSON.parse(dec.decode(b64urlToBytes(sPayload)));
  } catch {
    return { ok: false, status: 401, error: 'Unauthorized' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (
    session?.sub !== 'admin' ||
    !session?.exp ||
    session.exp < nowSec ||
    !(await timingSafeEqualStr(String(session?.cid || ''), env.ADMIN_WEBAUTHN_CRED_ID))
  ) {
    return { ok: false, status: 401, error: 'Unauthorized' };
  }

  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    const csrfHeader = request.headers.get('X-Alta-CSRF') || '';
    if (!(await timingSafeEqualStr(csrfHeader, String(session?.csrf || '')))) {
      return { ok: false, status: 403, error: 'Invalid CSRF token' };
    }
  }

  return { ok: true, session };
}
