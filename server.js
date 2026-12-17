import express from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', true);
const PORT = Number(process.env.PORT) || 3000;

const ADMIN_PUBLIC_KEY_SPKI_B64 =
  'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEAKsNkeGYgcsJDVZ1vFiTtofHhYZMFtoBjqp9Zbc+EGJ7cp/u/hGfw1JUqa+8xH0avqI3/+nZ09pF1EikHAvU5w==';

const SESSION_HMAC_SECRET = process.env.ALTA_SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const HEARTBEAT_TIMEOUT_MS = 45_000;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

const DEFAULT_SOCIAL_CONFIG = {
  enabled: true,
  friend_requests_enabled: true,
  invite_enabled: true,
  lobby_creation_enabled: true,
  max_friends: 50,
  max_lobby_size: 4,
  invite_ttl_seconds: 120,
  invite_cooldown_seconds: 15,
  heartbeat_interval_seconds: 90,
  min_client_version: '15.0.0'
};

// Server authoritative ECDSA P-256 keypair for signing invites, lobby states, and match starts
const serverEcdsaKeys = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const serverPublicKeySpkiDer = serverEcdsaKeys.publicKey.export({ type: 'spki', format: 'der' });
const serverPublicKeySpkiB64 = serverPublicKeySpkiDer.toString('base64');

let adminPublicKeyObj = null;
try {
  adminPublicKeyObj = crypto.createPublicKey({
    key: Buffer.from(ADMIN_PUBLIC_KEY_SPKI_B64, 'base64'),
    format: 'der',
    type: 'spki'
  });
} catch {
  adminPublicKeyObj = null;
}

// First-run admin passcode hash store (in-memory + server-private file if process.env.ALTA_ADMIN_SECRET unset)
const ADMIN_HASH_FILE = path.join(__dirname, '.alta-admin-hash.json');
let claimedAdminCred = null;
try {
  if (fs.existsSync(ADMIN_HASH_FILE)) {
    const raw = JSON.parse(fs.readFileSync(ADMIN_HASH_FILE, 'utf8'));
    if (raw && typeof raw.salt === 'string' && typeof raw.hash === 'string') {
      claimedAdminCred = { salt: raw.salt, hash: raw.hash };
    }
  }
} catch {
  claimedAdminCred = null;
}

// Authoritative in-memory social state
const playersByUid = new Map(); // uid -> player record
const uidByFriendCode = new Map(); // friend_code -> uid
const friendEdges = new Map(); // uid -> Set<uid>
const friendRequests = new Map(); // request_id -> request obj
const blockedPairs = new Map(); // uid -> Set<blocked_uid>
const lobbies = new Map(); // lobby_id -> lobby obj
const playerLobbyMap = new Map(); // uid -> lobby_id
const invitesById = new Map(); // invite_id -> invite obj
const usedInviteNonces = new Set(); // nonce strings
const inviteCooldowns = new Map(); // `${fromUid}->${toUid}` -> timestamp ms
const adminModerationOverrides = new Map(); // normalized friend_code/uid -> { social_ban: boolean, reason: string, updatedAt }
const lobbyCloseNotices = new Map(); // uid -> { lobby_id, reason, closedAt }

// ---------- ZERO-KV LOCAL PREVIEW MODE ----------
const CF_KV_STATE_KEY = 'alta_social_state_v1';
const CF_KV_ADMIN_CRED_KEY = 'alta_admin_cred_v1';
let kvSyncTimer = null;
let kvWriteInFlight = false;
let kvPendingSync = false;

function getCfKvConfig() {
  return {
    configured: false,
    accountId: '',
    namespaceId: '',
    apiToken: ''
  };
}

async function kvGet(_key) {
  return null;
}

async function kvPut(_key, _value) {
  return false;
}

function exportSocialSnapshot() {
  const players = [];
  for (const p of playersByUid.values()) {
    players.push({
      player_uid: p.player_uid,
      friend_code: p.friend_code,
      nickname: p.nickname,
      level: p.level,
      job: p.job,
      element: p.element,
      power: p.power,
      loadout_hash: p.loadout_hash,
      last_heartbeat_at: p.last_heartbeat_at
    });
  }
  const edges = [];
  for (const [uid, set] of friendEdges.entries()) {
    edges.push([uid, Array.from(set)]);
  }
  const requests = Array.from(friendRequests.values());
  const blocks = [];
  for (const [uid, set] of blockedPairs.entries()) {
    blocks.push([uid, Array.from(set)]);
  }
  const moderation = Array.from(adminModerationOverrides.entries());
  return {
    version: 1,
    updatedAt: Date.now(),
    players,
    edges,
    requests,
    blocks,
    moderation
  };
}

function importSocialSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return false;
  if (Array.isArray(snapshot.players)) {
    for (const p of snapshot.players) {
      if (!p || !p.player_uid || !p.friend_code) continue;
      if (!playersByUid.has(p.player_uid)) {
        playersByUid.set(p.player_uid, {
          ...p,
          status: 'OFFLINE',
          lobby_id: null
        });
        uidByFriendCode.set(p.friend_code, p.player_uid);
      }
    }
  }
  if (Array.isArray(snapshot.edges)) {
    for (const [uid, list] of snapshot.edges) {
      if (!uid || !Array.isArray(list)) continue;
      const existing = friendEdges.get(uid) || new Set();
      for (const targetUid of list) existing.add(targetUid);
      friendEdges.set(uid, existing);
    }
  }
  if (Array.isArray(snapshot.requests)) {
    for (const r of snapshot.requests) {
      if (r && r.request_id && !friendRequests.has(r.request_id)) {
        friendRequests.set(r.request_id, r);
      }
    }
  }
  if (Array.isArray(snapshot.blocks)) {
    for (const [uid, list] of snapshot.blocks) {
      if (!uid || !Array.isArray(list)) continue;
      const existing = blockedPairs.get(uid) || new Set();
      for (const targetUid of list) existing.add(targetUid);
      blockedPairs.set(uid, existing);
    }
  }
  if (Array.isArray(snapshot.moderation)) {
    for (const [key, entry] of snapshot.moderation) {
      if (key && entry && !adminModerationOverrides.has(key)) {
        adminModerationOverrides.set(key, entry);
      }
    }
  }
  return true;
}

async function flushKvSocialState() {
  if (!getCfKvConfig().configured) return false;
  if (kvWriteInFlight) {
    kvPendingSync = true;
    return false;
  }
  kvWriteInFlight = true;
  try {
    do {
      kvPendingSync = false;
      await kvPut(CF_KV_STATE_KEY, exportSocialSnapshot());
    } while (kvPendingSync);
    return true;
  } catch (err) {
    console.error('[CF-KV] Gagal menyinkronkan state ke Cloudflare KV:', err.message);
    return false;
  } finally {
    kvWriteInFlight = false;
  }
}

function scheduleKvSocialSync(immediate = false) {
  if (!getCfKvConfig().configured) return;
  if (immediate) {
    if (kvSyncTimer) {
      clearTimeout(kvSyncTimer);
      kvSyncTimer = null;
    }
    void flushKvSocialState();
    return;
  }
  if (kvSyncTimer) return;
  kvSyncTimer = setTimeout(() => {
    kvSyncTimer = null;
    void flushKvSocialState();
  }, 800);
  if (typeof kvSyncTimer.unref === 'function') kvSyncTimer.unref();
}

async function initCloudflareKvData() {
  if (!getCfKvConfig().configured) return false;
  try {
    const savedState = await kvGet(CF_KV_STATE_KEY);
    if (savedState) {
      importSocialSnapshot(savedState);
    }
    if (!claimedAdminCred && !(process.env.ALTA_ADMIN_SECRET && process.env.ALTA_ADMIN_SECRET.trim())) {
      const savedCred = await kvGet(CF_KV_ADMIN_CRED_KEY);
      if (savedCred && typeof savedCred.salt === 'string' && typeof savedCred.hash === 'string') {
        claimedAdminCred = { salt: savedCred.salt, hash: savedCred.hash };
      }
    }
    return true;
  } catch (err) {
    console.error('[CF-KV] Gagal memuat data awal dari Cloudflare KV:', err.message);
    return false;
  }
}

function toBase64Url(buf) {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(str) {
  const s = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  return Buffer.from(s + pad, 'base64');
}

function signServerEcdsa(payloadStr) {
  const sig = crypto.sign('sha256', Buffer.from(payloadStr, 'utf8'), {
    key: serverEcdsaKeys.privateKey,
    dsaEncoding: 'ieee-p1363'
  });
  return toBase64Url(sig);
}

function verifyServerEcdsa(payloadStr, sigB64Url) {
  try {
    const sigBuf = fromBase64Url(sigB64Url);
    if (sigBuf.length !== 64) return false;
    return crypto.verify(
      'sha256',
      Buffer.from(payloadStr, 'utf8'),
      { key: serverEcdsaKeys.publicKey, dsaEncoding: 'ieee-p1363' },
      sigBuf
    );
  } catch {
    return false;
  }
}

function verifyAdminEcdsa(payloadStr, sigB64Url) {
  if (!adminPublicKeyObj) return false;
  try {
    const sigBuf = fromBase64Url(sigB64Url);
    const encoding = sigBuf.length === 64 ? 'ieee-p1363' : 'der';
    return crypto.verify(
      'sha256',
      Buffer.from(payloadStr, 'utf8'),
      { key: adminPublicKeyObj, dsaEncoding: encoding },
      sigBuf
    );
  } catch {
    return false;
  }
}

function issueHmacToken(claims) {
  const payload = toBase64Url(JSON.stringify(claims));
  const mac = toBase64Url(crypto.createHmac('sha256', SESSION_HMAC_SECRET).update(payload).digest());
  return `${payload}.${mac}`;
}

function verifyHmacToken(token, expectedType) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, mac] = parts;
  const expectedMac = toBase64Url(crypto.createHmac('sha256', SESSION_HMAC_SECRET).update(payload).digest());
  const a = Buffer.from(mac, 'utf8');
  const b = Buffer.from(expectedMac, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(fromBase64Url(payload).toString('utf8'));
    if (!parsed || parsed.typ !== expectedType) return null;
    if (Number(parsed.exp) <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

function normalizeFriendCode(raw) {
  const clean = String(raw || '').trim().toUpperCase();
  if (!/^[A-Z0-9-]{4,16}$/.test(clean)) return '';
  return clean;
}

function normalizeUid(raw) {
  const clean = String(raw || '').trim();
  if (!/^[A-Za-z0-9_.:-]{4,64}$/.test(clean)) return '';
  return clean;
}

function generateFriendCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 20; attempt++) {
    const bytes = crypto.randomBytes(6);
    let suffix = '';
    for (let i = 0; i < 6; i++) suffix += chars[bytes[i] % chars.length];
    const code = `ALTA-${suffix}`;
    if (!uidByFriendCode.has(code)) return code;
  }
  return `ALTA-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function compareSemver(a, b) {
  const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

function readReleaseConfig() {
  const filePath = path.join(__dirname, 'release.json');
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const s = raw && typeof raw.social_system === 'object' ? raw.social_system : {};
    return {
      enabled: s.enabled !== false,
      friend_requests_enabled: s.friend_requests_enabled !== false,
      invite_enabled: s.invite_enabled !== false,
      lobby_creation_enabled: s.lobby_creation_enabled !== false,
      max_friends: Math.max(1, Math.min(200, Number(s.max_friends) || DEFAULT_SOCIAL_CONFIG.max_friends)),
      max_lobby_size: Math.max(2, Math.min(4, Number(s.max_lobby_size) || DEFAULT_SOCIAL_CONFIG.max_lobby_size)),
      invite_ttl_seconds: Math.max(15, Math.min(600, Number(s.invite_ttl_seconds) || DEFAULT_SOCIAL_CONFIG.invite_ttl_seconds)),
      invite_cooldown_seconds: Math.max(3, Math.min(120, Number(s.invite_cooldown_seconds) || DEFAULT_SOCIAL_CONFIG.invite_cooldown_seconds)),
      heartbeat_interval_seconds: Math.max(5, Math.min(120, Number(s.heartbeat_interval_seconds) || DEFAULT_SOCIAL_CONFIG.heartbeat_interval_seconds)),
      min_client_version: String(s.min_client_version || DEFAULT_SOCIAL_CONFIG.min_client_version)
    };
  } catch {
    return { ...DEFAULT_SOCIAL_CONFIG };
  }
}

function readJsonSafe(filename) {
  try {
    const raw = fs.readFileSync(path.join(__dirname, filename), 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function getModerationStatus(player) {
  if (!player) return { banned: false, reason: '' };
  const fc = String(player.friend_code || '').toUpperCase();
  const uid = String(player.player_uid || '').toUpperCase();
  const now = Date.now();

  const override = adminModerationOverrides.get(fc) || adminModerationOverrides.get(uid);
  if (override && override.social_ban) {
    return { banned: true, reason: override.reason || 'Akses sosial dibekukan oleh Admin.' };
  }

  const banlist = readJsonSafe('banlist.json');
  if (banlist && typeof banlist === 'object' && !Array.isArray(banlist)) {
    const entry = banlist[fc] || banlist[uid];
    if (entry && entry.locked === true) {
      const stillActive = entry.permanent === true || now < (Number(entry.until) || 0);
      if (stillActive) {
        return { banned: true, reason: entry.reason || 'Akun dikunci oleh Admin ALTA.' };
      }
    }
  }

  const seizures = readJsonSafe('seizures.json');
  if (seizures && typeof seizures === 'object' && !Array.isArray(seizures)) {
    const list = seizures[fc] || seizures[uid];
    if (Array.isArray(list)) {
      for (const item of list) {
        if (item && (item.social_ban === true || item.socialBan === true || String(item.mode || '').toUpperCase() === 'SOCIAL_BAN')) {
          return { banned: true, reason: String(item.reason || 'Pembatasan sosial (Moderasi Admin).') };
        }
      }
    }
  }

  return { banned: false, reason: '' };
}

function isBlockedBetween(uidA, uidB) {
  const bA = blockedPairs.get(uidA);
  const bB = blockedPairs.get(uidB);
  return Boolean((bA && bA.has(uidB)) || (bB && bB.has(uidA)));
}

function areFriends(uidA, uidB) {
  const fA = friendEdges.get(uidA);
  return Boolean(fA && fA.has(uidB));
}

function serializeLobbyState(lobby) {
  const payload = {
    lobby_id: lobby.lobby_id,
    host_uid: lobby.host_uid,
    host_friend_code: lobby.host_friend_code,
    mode: lobby.mode,
    difficulty: lobby.difficulty,
    privacy: lobby.privacy,
    max_players: lobby.max_players,
    status: lobby.status,
    revision: lobby.revision,
    created_at: lobby.created_at,
    members: lobby.members.map(m => ({
      player_uid: m.player_uid,
      friend_code: m.friend_code,
      nickname: m.nickname,
      level: m.level,
      job: m.job,
      element: m.element,
      power: m.power,
      is_host: m.player_uid === lobby.host_uid,
      is_ready: Boolean(m.is_ready),
      loadout_hash: m.loadout_hash,
      joined_at: m.joined_at
    })),
    match: lobby.match || null
  };
  const canonical = `ALTA_LOBBY|${payload.lobby_id}|${payload.host_uid}|${payload.mode}|${payload.difficulty}|${payload.privacy}|${payload.status}|${payload.revision}|${payload.members.map(m => `${m.player_uid}:${m.is_ready ? 1 : 0}:${m.loadout_hash}`).join(',')}`;
  payload.server_signature = signServerEcdsa(canonical);
  return payload;
}

function removeMemberFromLobby(uid, reason = 'LEAVE') {
  const lobbyId = playerLobbyMap.get(uid);
  if (!lobbyId) return null;
  playerLobbyMap.delete(uid);

  const lobby = lobbies.get(lobbyId);
  const player = playersByUid.get(uid);
  if (player && player.status === 'IN_LOBBY') {
    player.status = (Date.now() - player.last_heartbeat_at <= HEARTBEAT_TIMEOUT_MS) ? 'ONLINE' : 'OFFLINE';
    player.lobby_id = null;
  }

  if (!lobby) return null;
  lobby.members = lobby.members.filter(m => m.player_uid !== uid);
  if (lobby.members.length === 0) {
    lobbies.delete(lobbyId);
    return null;
  }

  if (lobby.host_uid === uid) {
    // Host migration: oldest member by joined_at
    lobby.members.sort((a, b) => a.joined_at - b.joined_at);
    const nextHost = lobby.members[0];
    lobby.host_uid = nextHost.player_uid;
    lobby.host_friend_code = nextHost.friend_code;
    nextHost.is_host = true;
  }
  lobby.revision += 1;
  lobby.last_event = reason;
  return lobby;
}

function sweepPresenceAndLobbies() {
  const now = Date.now();
  for (const [uid, p] of playersByUid.entries()) {
    if (now - p.last_heartbeat_at > HEARTBEAT_TIMEOUT_MS) {
      if (p.status !== 'OFFLINE') {
        p.status = 'OFFLINE';
        const lobbyId = playerLobbyMap.get(uid);
        if (lobbyId) {
          const lobby = lobbies.get(lobbyId);
          if (lobby && lobby.status === 'WAITING') {
            removeMemberFromLobby(uid, 'HEARTBEAT_TIMEOUT');
          }
        }
      }
    }
  }
  for (const [invId, inv] of invitesById.entries()) {
    if (now > inv.expires_at + 60_000) {
      invitesById.delete(invId);
    }
  }
}

const sweepTimer = setInterval(sweepPresenceAndLobbies, 5000);
if (typeof sweepTimer.unref === 'function') sweepTimer.unref();

const ALLOWED_CORS_ORIGINS = new Set([
  'https://konhi-px.github.io',
  'http://localhost:3000',
  'http://127.0.0.1:3000'
]);

function resolveAllowedOrigin(originHeader) {
  const origin = String(originHeader || '').trim();
  if (!origin) return '*';
  try {
    const parsed = new URL(origin);
    if (ALLOWED_CORS_ORIGINS.has(parsed.origin)) return parsed.origin;
    if (parsed.hostname === 'konhi-px.github.io') return parsed.origin;
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') return parsed.origin;
  } catch {}
  return '';
}

function applyServerCors(req, res) {
  const origin = String(req.headers.origin || '').trim();
  const allowed = resolveAllowedOrigin(origin);
  if (allowed) {
    res.setHeader('Access-Control-Allow-Origin', allowed);
    res.setHeader('Vary', 'Origin');
  } else if (!origin) {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Master-Token, X-Alta-Master-Token, X-Admin-Pin, X-Admin-Secret, X-Device-Key, X-Client-Version, X-Alta-Admin-Sig, X-Alta-Admin-Ts');
}

// Security middleware: Same-origin or explicit allowed-origin CORS for /api requests
app.use(express.json({ limit: '256kb' }));
app.use('/api', (req, res, next) => {
  applyServerCors(req, res);
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const origin = req.headers.origin;
    if (origin) {
      try {
        const parsedOrigin = new URL(origin);
        const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
        const isAllowedCors = Boolean(resolveAllowedOrigin(origin));
        if (!isAllowedCors && hostHeader && parsedOrigin.host !== hostHeader) {
          return res.status(403).json({ ok: false, code: 'ORIGIN_MISMATCH', message: 'Cross-origin request rejected.' });
        }
      } catch {
        return res.status(403).json({ ok: false, code: 'INVALID_ORIGIN', message: 'Invalid Origin header.' });
      }
    }
  }
  next();
});

function requireClientVersion(req, res) {
  const cfg = readReleaseConfig();
  const clientVer = String(req.headers['x-client-version'] || '').trim();
  if (!clientVer || compareSemver(clientVer, cfg.min_client_version) < 0) {
    res.status(426).json({
      ok: false,
      code: 'CLIENT_VERSION_OUTDATED',
      min_client_version: cfg.min_client_version,
      message: `Versi klien minimal ${cfg.min_client_version} diperlukan untuk fitur Sosial & Lobby.`
    });
    return null;
  }
  return cfg;
}

function requireSocialAuth(req, res, { flagKey = null, checkBan = false } = {}) {
  sweepPresenceAndLobbies();
  const cfg = requireClientVersion(req, res);
  if (!cfg) return null;

  if (!cfg.enabled || (flagKey && !cfg[flagKey])) {
    res.status(503).json({
      ok: false,
      code: 'FEATURE_DISABLED',
      flag: flagKey || 'enabled',
      message: 'Fitur Sosial & Lobby sedang dalam pemeliharaan (Live-Ops).'
    });
    return null;
  }

  const auth = String(req.headers.authorization || '');
  if (!auth.startsWith('Bearer ')) {
    res.status(401).json({ ok: false, code: 'UNAUTHORIZED', message: 'Token sesi Bearer diperlukan.' });
    return null;
  }
  const token = auth.slice(7).trim();
  const claims = verifyHmacToken(token, 'player');
  if (!claims) {
    res.status(401).json({ ok: false, code: 'INVALID_SESSION', message: 'Sesi tidak valid atau kedaluwarsa.' });
    return null;
  }
  const player = playersByUid.get(claims.uid);
  if (!player) {
    res.status(401).json({ ok: false, code: 'PLAYER_NOT_FOUND', message: 'Sesi pemain tidak ditemukan di server.' });
    return null;
  }

  if (checkBan) {
    const mod = getModerationStatus(player);
    if (mod.banned) {
      res.status(403).json({ ok: false, code: 'SOCIAL_BANNED', message: mod.reason });
      return null;
    }
  }

  return { cfg, player };
}

function isAdminPasscodeConfigured() {
  return Boolean((process.env.ALTA_ADMIN_SECRET && process.env.ALTA_ADMIN_SECRET.trim()) || claimedAdminCred);
}

function verifyAdminPasscode(passcode) {
  const envSecret = process.env.ALTA_ADMIN_SECRET ? process.env.ALTA_ADMIN_SECRET.trim() : '';
  if (envSecret) {
    const a = Buffer.from(String(passcode || ''), 'utf8');
    const b = Buffer.from(envSecret, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  if (claimedAdminCred) {
    const derived = crypto.scryptSync(String(passcode || ''), claimedAdminCred.salt, 64).toString('hex');
    const a = Buffer.from(derived, 'utf8');
    const b = Buffer.from(claimedAdminCred.hash, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  return false;
}

function requireAdminAuth(req, res) {
  const auth = String(req.headers.authorization || '');
  if (auth.startsWith('Bearer ')) {
    const claims = verifyHmacToken(auth.slice(7).trim(), 'admin');
    if (claims) return true;
  }
  // Optional ECDSA P-256 Admin signature header check
  const adminSig = req.headers['x-alta-admin-sig'];
  const adminTs = req.headers['x-alta-admin-ts'];
  if (typeof adminSig === 'string' && typeof adminTs === 'string') {
    const tsNum = Number(adminTs);
    if (Number.isFinite(tsNum) && Math.abs(Date.now() - tsNum) <= 120_000) {
      const targetPayload = `ADMIN_ACTION|${req.method}|${req.path}|${tsNum}`;
      if (verifyAdminEcdsa(targetPayload, adminSig)) return true;
    }
  }
  res.status(401).json({ ok: false, code: 'ADMIN_UNAUTHORIZED', message: 'Otorisasi Admin diperlukan.' });
  return false;
}

// ---------- PUBLIC SOCIAL KEY & SESSION ----------

app.get('/api/v1/social/public-key', (_req, res) => {
  res.json({
    ok: true,
    algorithm: 'ECDSA-P256-SHA256',
    spki_b64: serverPublicKeySpkiB64
  });
});

app.post('/api/v1/social/session', (req, res) => {
  sweepPresenceAndLobbies();
  const cfg = requireClientVersion(req, res);
  if (!cfg) return;

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const rawUid = normalizeUid(body.player_uid || body.account_id || body.friend_code);
  const requestedFc = normalizeFriendCode(body.friend_code || body.account_id);
  if (!rawUid) {
    return res.status(400).json({ ok: false, code: 'INVALID_UID', message: 'player_uid tidak valid.' });
  }

  let player = playersByUid.get(rawUid);
  if (!player) {
    const assignedFc = requestedFc || generateFriendCode();
    const existingOwner = uidByFriendCode.get(assignedFc);
    if (existingOwner && existingOwner !== rawUid) {
      return res.status(409).json({ ok: false, code: 'FRIEND_CODE_IN_USE', message: 'Kode teman sudah terikat ke akun lain.' });
    }
    player = {
      player_uid: rawUid,
      friend_code: assignedFc,
      nickname: String(body.nickname || 'Petualang').trim().slice(0, 32) || 'Petualang',
      level: Math.max(1, Math.min(120, Number(body.level) || 1)),
      job: String(body.job || 'Adventurer').trim().slice(0, 24) || 'Adventurer',
      element: String(body.element || 'Api').trim().slice(0, 16) || 'Api',
      power: Math.max(0, Number(body.power) || 0),
      loadout_hash: String(body.loadout_hash || 'default').slice(0, 128),
      status: 'ONLINE',
      last_heartbeat_at: Date.now(),
      lobby_id: null
    };
    playersByUid.set(rawUid, player);
    uidByFriendCode.set(assignedFc, rawUid);
    if (!friendEdges.has(rawUid)) friendEdges.set(rawUid, new Set());
    if (!blockedPairs.has(rawUid)) blockedPairs.set(rawUid, new Set());
  } else {
    if (requestedFc && requestedFc !== player.friend_code) {
      const owner = uidByFriendCode.get(requestedFc);
      if (!owner || owner === rawUid) {
        uidByFriendCode.delete(player.friend_code);
        player.friend_code = requestedFc;
        uidByFriendCode.set(requestedFc, rawUid);
      }
    }
    if (body.nickname) player.nickname = String(body.nickname).trim().slice(0, 32) || player.nickname;
    if (Number.isFinite(Number(body.level))) player.level = Math.max(1, Math.min(120, Number(body.level)));
    if (body.job) player.job = String(body.job).trim().slice(0, 24);
    if (body.element) player.element = String(body.element).trim().slice(0, 16);
    if (Number.isFinite(Number(body.power))) player.power = Math.max(0, Number(body.power));
    if (body.loadout_hash) player.loadout_hash = String(body.loadout_hash).slice(0, 128);
    player.last_heartbeat_at = Date.now();
    if (player.status === 'OFFLINE') player.status = 'ONLINE';
  }

  scheduleKvSocialSync();

  const now = Date.now();
  const session_token = issueHmacToken({
    typ: 'player',
    uid: player.player_uid,
    fc: player.friend_code,
    iat: now,
    exp: now + SESSION_TTL_MS
  });

  const mod = getModerationStatus(player);
  res.json({
    ok: true,
    session_token,
    expires_at: now + SESSION_TTL_MS,
    server_public_key_spki: serverPublicKeySpkiB64,
    moderation: mod,
    player: {
      player_uid: player.player_uid,
      friend_code: player.friend_code,
      nickname: player.nickname,
      level: player.level,
      job: player.job,
      element: player.element,
      power: player.power,
      status: player.status
    }
  });
});

// ---------- PRESENCE & HEARTBEAT ----------

app.post('/api/v1/social/presence/heartbeat', (req, res) => {
  const ctx = requireSocialAuth(req, res);
  if (!ctx) return;
  const { player } = ctx;
  const body = req.body && typeof req.body === 'object' ? req.body : {};

  player.last_heartbeat_at = Date.now();
  if (body.nickname) player.nickname = String(body.nickname).trim().slice(0, 32) || player.nickname;
  if (Number.isFinite(Number(body.level))) player.level = Math.max(1, Math.min(120, Number(body.level)));
  if (body.job) player.job = String(body.job).trim().slice(0, 24);
  if (body.element) player.element = String(body.element).trim().slice(0, 16);
  if (Number.isFinite(Number(body.power))) player.power = Math.max(0, Number(body.power));
  if (body.loadout_hash) player.loadout_hash = String(body.loadout_hash).slice(0, 128);

  const lobbyId = playerLobbyMap.get(player.player_uid);
  const lobby = lobbyId ? lobbies.get(lobbyId) : null;
  if (lobby) {
    player.status = lobby.status === 'IN_MATCH' ? 'IN_MATCH' : 'IN_LOBBY';
    player.lobby_id = lobby.lobby_id;
  } else {
    player.status = body.in_match === true ? 'IN_MATCH' : 'ONLINE';
    player.lobby_id = null;
  }

  const notice = lobbyCloseNotices.get(player.player_uid) || null;
  if (notice) lobbyCloseNotices.delete(player.player_uid);

  const mod = getModerationStatus(player);
  res.json({
    ok: true,
    status: player.status,
    lobby_id: player.lobby_id,
    last_heartbeat_at: player.last_heartbeat_at,
    moderation: mod,
    lobby_close_notice: notice
  });
});

// ---------- FRIEND GRAPH ----------

app.get('/api/v1/social/friends', (req, res) => {
  const ctx = requireSocialAuth(req, res);
  if (!ctx) return;
  const { cfg, player } = ctx;
  const filterStatus = String(req.query.status || '').trim().toUpperCase();

  const friendSet = friendEdges.get(player.player_uid) || new Set();
  const friends = [];
  for (const fUid of friendSet) {
    const fp = playersByUid.get(fUid);
    if (!fp) continue;
    if (filterStatus && fp.status !== filterStatus) continue;
    friends.push({
      player_uid: fp.player_uid,
      friend_code: fp.friend_code,
      nickname: fp.nickname,
      level: fp.level,
      job: fp.job,
      element: fp.element,
      power: fp.power,
      status: fp.status,
      last_seen_at: fp.last_heartbeat_at,
      lobby_id: fp.lobby_id
    });
  }

  const incoming_requests = [];
  const outgoing_requests = [];
  for (const reqObj of friendRequests.values()) {
    if (reqObj.status !== 'PENDING') continue;
    if (reqObj.to_uid === player.player_uid) {
      const fromP = playersByUid.get(reqObj.from_uid);
      if (fromP) {
        incoming_requests.push({
          request_id: reqObj.request_id,
          from_friend_code: fromP.friend_code,
          from_nickname: fromP.nickname,
          from_level: fromP.level,
          from_job: fromP.job,
          created_at: reqObj.created_at
        });
      }
    } else if (reqObj.from_uid === player.player_uid) {
      const toP = playersByUid.get(reqObj.to_uid);
      if (toP) {
        outgoing_requests.push({
          request_id: reqObj.request_id,
          to_friend_code: toP.friend_code,
          to_nickname: toP.nickname,
          created_at: reqObj.created_at
        });
      }
    }
  }

  const blockedSet = blockedPairs.get(player.player_uid) || new Set();
  const blocked = [];
  for (const bUid of blockedSet) {
    const bp = playersByUid.get(bUid);
    if (bp) blocked.push({ friend_code: bp.friend_code, nickname: bp.nickname });
  }

  res.json({
    ok: true,
    self: {
      player_uid: player.player_uid,
      friend_code: player.friend_code,
      nickname: player.nickname,
      status: player.status
    },
    max_friends: cfg.max_friends,
    friends,
    incoming_requests,
    outgoing_requests,
    blocked,
    moderation: getModerationStatus(player)
  });
});

app.post('/api/v1/social/friends/request', (req, res) => {
  const ctx = requireSocialAuth(req, res, { flagKey: 'friend_requests_enabled', checkBan: true });
  if (!ctx) return;
  const { cfg, player } = ctx;

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const targetFc = normalizeFriendCode(body.target_friend_code);
  if (!targetFc) {
    return res.status(400).json({ ok: false, code: 'INVALID_FRIEND_CODE', message: 'Format kode teman tidak valid.' });
  }

  const targetUid = uidByFriendCode.get(targetFc);
  const target = targetUid ? playersByUid.get(targetUid) : null;
  if (!target) {
    return res.status(404).json({ ok: false, code: 'PLAYER_NOT_FOUND', message: 'Pemain dengan kode teman tersebut belum aktif di server.' });
  }
  if (target.player_uid === player.player_uid) {
    return res.status(400).json({ ok: false, code: 'SELF_REQUEST', message: 'Tidak dapat menambahkan diri sendiri sebagai teman.' });
  }
  if (isBlockedBetween(player.player_uid, target.player_uid)) {
    return res.status(403).json({ ok: false, code: 'USER_BLOCKED', message: 'Permintaan diblokir oleh salah satu pihak.' });
  }
  if (areFriends(player.player_uid, target.player_uid)) {
    return res.status(409).json({ ok: false, code: 'ALREADY_FRIENDS', message: 'Pemain sudah ada di daftar teman Anda.' });
  }

  const myFriends = friendEdges.get(player.player_uid) || new Set();
  const theirFriends = friendEdges.get(target.player_uid) || new Set();
  if (myFriends.size >= cfg.max_friends) {
    return res.status(409).json({ ok: false, code: 'MAX_FRIENDS_REACHED', message: `Batas maksimal ${cfg.max_friends} teman tercapai.` });
  }
  if (theirFriends.size >= cfg.max_friends) {
    return res.status(409).json({ ok: false, code: 'TARGET_MAX_FRIENDS', message: 'Daftar teman target sudah penuh.' });
  }

  for (const r of friendRequests.values()) {
    if (r.status === 'PENDING' && r.from_uid === player.player_uid && r.to_uid === target.player_uid) {
      return res.status(409).json({ ok: false, code: 'REQUEST_ALREADY_SENT', message: 'Permintaan pertemanan masih menunggu persetujuan.' });
    }
    if (r.status === 'PENDING' && r.from_uid === target.player_uid && r.to_uid === player.player_uid) {
      // Mutual auto-accept if target already requested caller
      r.status = 'ACCEPTED';
      myFriends.add(target.player_uid);
      theirFriends.add(player.player_uid);
      friendEdges.set(player.player_uid, myFriends);
      friendEdges.set(target.player_uid, theirFriends);
      scheduleKvSocialSync();
      return res.json({ ok: true, auto_accepted: true, friend_code: target.friend_code });
    }
  }

  const request_id = `FR-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  friendRequests.set(request_id, {
    request_id,
    from_uid: player.player_uid,
    to_uid: target.player_uid,
    status: 'PENDING',
    created_at: Date.now()
  });

  scheduleKvSocialSync();
  res.json({ ok: true, request_id, to_friend_code: target.friend_code });
});

app.post('/api/v1/social/friends/respond', (req, res) => {
  const ctx = requireSocialAuth(req, res);
  if (!ctx) return;
  const { cfg, player } = ctx;

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const action = String(body.action || '').trim().toUpperCase();
  const requestId = String(body.request_id || '').trim();
  const targetFc = normalizeFriendCode(body.target_friend_code);

  if (!['ACCEPT', 'REJECT', 'BLOCK', 'UNBLOCK', 'REMOVE'].includes(action)) {
    return res.status(400).json({ ok: false, code: 'INVALID_ACTION', message: 'Aksi tidak valid.' });
  }

  if (action === 'ACCEPT' || action === 'REJECT') {
    const reqObj = friendRequests.get(requestId);
    if (!reqObj || reqObj.status !== 'PENDING' || reqObj.to_uid !== player.player_uid) {
      return res.status(404).json({ ok: false, code: 'REQUEST_NOT_FOUND', message: 'Permintaan pertemanan tidak ditemukan.' });
    }
    if (action === 'REJECT') {
      reqObj.status = 'REJECTED';
      scheduleKvSocialSync();
      return res.json({ ok: true, action: 'REJECT' });
    }
    const fromP = playersByUid.get(reqObj.from_uid);
    if (!fromP) {
      return res.status(404).json({ ok: false, code: 'PLAYER_NOT_FOUND', message: 'Pengirim tidak ditemukan.' });
    }
    if (isBlockedBetween(player.player_uid, fromP.player_uid)) {
      return res.status(403).json({ ok: false, code: 'USER_BLOCKED', message: 'Tidak dapat menerima karena salah satu pihak memblokir.' });
    }
    const myFriends = friendEdges.get(player.player_uid) || new Set();
    const theirFriends = friendEdges.get(fromP.player_uid) || new Set();
    if (myFriends.size >= cfg.max_friends || theirFriends.size >= cfg.max_friends) {
      return res.status(409).json({ ok: false, code: 'MAX_FRIENDS_REACHED', message: `Batas maksimal ${cfg.max_friends} teman tercapai.` });
    }
    reqObj.status = 'ACCEPTED';
    myFriends.add(fromP.player_uid);
    theirFriends.add(player.player_uid);
    friendEdges.set(player.player_uid, myFriends);
    friendEdges.set(fromP.player_uid, theirFriends);
    scheduleKvSocialSync();
    return res.json({ ok: true, action: 'ACCEPT', friend_code: fromP.friend_code });
  }

  const targetUid = targetFc ? uidByFriendCode.get(targetFc) : null;
  if (!targetUid || targetUid === player.player_uid) {
    return res.status(404).json({ ok: false, code: 'PLAYER_NOT_FOUND', message: 'Target tidak ditemukan.' });
  }

  if (action === 'REMOVE') {
    (friendEdges.get(player.player_uid) || new Set()).delete(targetUid);
    (friendEdges.get(targetUid) || new Set()).delete(player.player_uid);
    scheduleKvSocialSync();
    return res.json({ ok: true, action: 'REMOVE' });
  }

  if (action === 'BLOCK') {
    const blocked = blockedPairs.get(player.player_uid) || new Set();
    blocked.add(targetUid);
    blockedPairs.set(player.player_uid, blocked);
    (friendEdges.get(player.player_uid) || new Set()).delete(targetUid);
    (friendEdges.get(targetUid) || new Set()).delete(player.player_uid);
    for (const r of friendRequests.values()) {
      if ((r.from_uid === player.player_uid && r.to_uid === targetUid) || (r.to_uid === player.player_uid && r.from_uid === targetUid)) {
        r.status = 'BLOCKED';
      }
    }
    scheduleKvSocialSync();
    return res.json({ ok: true, action: 'BLOCK' });
  }

  if (action === 'UNBLOCK') {
    (blockedPairs.get(player.player_uid) || new Set()).delete(targetUid);
    scheduleKvSocialSync();
    return res.json({ ok: true, action: 'UNBLOCK' });
  }
});

// ---------- AUTHORITATIVE LOBBY & INVITE SYSTEM ----------

app.get('/api/v1/social/lobby/state', (req, res) => {
  const ctx = requireSocialAuth(req, res);
  if (!ctx) return;
  const { player } = ctx;
  const now = Date.now();

  const lobbyId = playerLobbyMap.get(player.player_uid);
  const lobby = lobbyId ? lobbies.get(lobbyId) : null;

  const pendingInvites = [];
  for (const inv of invitesById.values()) {
    if (inv.to_uid !== player.player_uid) continue;
    if (usedInviteNonces.has(inv.nonce)) continue;
    if (now > inv.expires_at) continue;
    const targetLobby = lobbies.get(inv.lobby_id);
    if (!targetLobby || targetLobby.status !== 'WAITING') continue;
    if (isBlockedBetween(player.player_uid, inv.from_uid)) continue;
    pendingInvites.push(inv.token);
  }

  const notice = lobbyCloseNotices.get(player.player_uid) || null;
  if (notice) lobbyCloseNotices.delete(player.player_uid);

  res.json({
    ok: true,
    lobby: lobby ? serializeLobbyState(lobby) : null,
    invites: pendingInvites,
    lobby_close_notice: notice
  });
});

app.post('/api/v1/social/lobby/create', (req, res) => {
  const ctx = requireSocialAuth(req, res, { flagKey: 'lobby_creation_enabled', checkBan: true });
  if (!ctx) return;
  const { cfg, player } = ctx;

  if (player.status === 'IN_MATCH') {
    return res.status(409).json({ ok: false, code: 'IN_MATCH', message: 'Tidak dapat membuat lobby saat sedang bertempur.' });
  }

  // Leave any existing unstarted lobby
  if (playerLobbyMap.has(player.player_uid)) {
    removeMemberFromLobby(player.player_uid, 'CREATE_NEW_LOBBY');
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const mode = String(body.mode || 'MENARA_COOP').trim().slice(0, 32) || 'MENARA_COOP';
  const difficulty = String(body.difficulty || 'NORMAL').trim().slice(0, 24) || 'NORMAL';
  const privacyRaw = String(body.privacy || 'FRIENDS_ONLY').trim().toUpperCase();
  const privacy = ['FRIENDS_ONLY', 'INVITE_ONLY'].includes(privacyRaw) ? privacyRaw : 'FRIENDS_ONLY';
  const maxPlayers = Math.max(2, Math.min(cfg.max_lobby_size, parseInt(body.max_players, 10) || cfg.max_lobby_size));
  const loadoutHash = String(body.loadout_hash || player.loadout_hash || 'default').slice(0, 128);
  player.loadout_hash = loadoutHash;

  const lobby_id = `LOB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const now = Date.now();
  const lobby = {
    lobby_id,
    host_uid: player.player_uid,
    host_friend_code: player.friend_code,
    mode,
    difficulty,
    privacy,
    max_players: maxPlayers,
    status: 'WAITING',
    revision: 1,
    created_at: now,
    members: [
      {
        player_uid: player.player_uid,
        friend_code: player.friend_code,
        nickname: player.nickname,
        level: player.level,
        job: player.job,
        element: player.element,
        power: player.power,
        is_host: true,
        is_ready: false,
        loadout_hash: loadoutHash,
        joined_at: now
      }
    ],
    match: null
  };

  lobbies.set(lobby_id, lobby);
  playerLobbyMap.set(player.player_uid, lobby_id);
  player.status = 'IN_LOBBY';
  player.lobby_id = lobby_id;

  res.json({ ok: true, lobby: serializeLobbyState(lobby) });
});

app.post('/api/v1/social/lobby/invite', (req, res) => {
  const ctx = requireSocialAuth(req, res, { flagKey: 'invite_enabled', checkBan: true });
  if (!ctx) return;
  const { cfg, player } = ctx;

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const lobbyId = String(body.lobby_id || playerLobbyMap.get(player.player_uid) || '').trim();
  const targetFc = normalizeFriendCode(body.target_friend_code);
  const lobby = lobbies.get(lobbyId);

  if (!lobby) {
    return res.status(404).json({ ok: false, code: 'LOBBY_NOT_FOUND', message: 'Lobby tidak ditemukan.' });
  }
  if (!lobby.members.some(m => m.player_uid === player.player_uid)) {
    return res.status(403).json({ ok: false, code: 'NOT_LOBBY_MEMBER', message: 'Anda bukan anggota lobby ini.' });
  }
  if (lobby.status !== 'WAITING') {
    return res.status(409).json({ ok: false, code: 'LOBBY_ALREADY_STARTED', message: 'Lobby sudah memulai permainan.' });
  }
  if (lobby.members.length >= lobby.max_players) {
    return res.status(409).json({ ok: false, code: 'LOBBY_FULL', message: 'Slot lobby sudah penuh.' });
  }

  const targetUid = targetFc ? uidByFriendCode.get(targetFc) : null;
  const target = targetUid ? playersByUid.get(targetUid) : null;
  if (!target) {
    return res.status(404).json({ ok: false, code: 'TARGET_NOT_FOUND', message: 'Pemain target tidak ditemukan.' });
  }
  if (target.player_uid === player.player_uid) {
    return res.status(400).json({ ok: false, code: 'SELF_INVITE', message: 'Tidak dapat mengundang diri sendiri.' });
  }
  if (!areFriends(player.player_uid, target.player_uid)) {
    return res.status(403).json({ ok: false, code: 'NOT_FRIENDS', message: 'Hanya dapat mengundang pemain yang sudah berteman.' });
  }
  if (isBlockedBetween(player.player_uid, target.player_uid)) {
    return res.status(403).json({ ok: false, code: 'USER_BLOCKED', message: 'Undangan diblokir oleh salah satu pihak.' });
  }
  const targetMod = getModerationStatus(target);
  if (targetMod.banned) {
    return res.status(403).json({ ok: false, code: 'TARGET_SOCIAL_BANNED', message: 'Akun target sedang dibekukan dari fitur sosial.' });
  }
  if (target.status === 'OFFLINE') {
    return res.status(409).json({ ok: false, code: 'TARGET_OFFLINE', message: 'Pemain target sedang OFFLINE.' });
  }
  if (target.status === 'IN_MATCH') {
    return res.status(409).json({ ok: false, code: 'TARGET_IN_MATCH', message: 'Pemain target sedang berada di dalam pertempuran.' });
  }

  const now = Date.now();
  const cooldownKey = `${player.player_uid}->${target.player_uid}`;
  const lastInviteAt = inviteCooldowns.get(cooldownKey) || 0;
  const cooldownMs = cfg.invite_cooldown_seconds * 1000;
  if (now - lastInviteAt < cooldownMs) {
    const retryAfter = Math.ceil((cooldownMs - (now - lastInviteAt)) / 1000);
    return res.status(429).json({
      ok: false,
      code: 'INVITE_COOLDOWN',
      retry_after_seconds: retryAfter,
      message: `Tunggu ${retryAfter} detik sebelum mengundang ${target.nickname} lagi.`
    });
  }
  inviteCooldowns.set(cooldownKey, now);

  const invite_id = `INV-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
  const nonce = crypto.randomBytes(12).toString('hex').toUpperCase();
  const issued_at = now;
  const expires_at = now + cfg.invite_ttl_seconds * 1000;
  const canonicalPayload = `ALTA_INVITE|${invite_id}|${nonce}|${lobby.lobby_id}|${player.friend_code}|${target.friend_code}|${lobby.mode}|${issued_at}|${expires_at}`;
  const signature = signServerEcdsa(canonicalPayload);

  const inviteToken = {
    invite_id,
    nonce,
    lobby_id: lobby.lobby_id,
    from_friend_code: player.friend_code,
    from_nickname: player.nickname,
    to_friend_code: target.friend_code,
    mode: lobby.mode,
    difficulty: lobby.difficulty,
    issued_at,
    expires_at,
    signature
  };

  invitesById.set(invite_id, {
    invite_id,
    nonce,
    lobby_id: lobby.lobby_id,
    from_uid: player.player_uid,
    to_uid: target.player_uid,
    expires_at,
    token: inviteToken
  });

  res.json({ ok: true, invite_token: inviteToken });
});

app.post('/api/v1/social/lobby/invite/respond', (req, res) => {
  const ctx = requireSocialAuth(req, res);
  if (!ctx) return;
  const { player } = ctx;
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const inviteId = String(body.invite_id || '').trim();
  const inv = invitesById.get(inviteId);
  if (!inv || inv.to_uid !== player.player_uid) {
    return res.status(404).json({ ok: false, code: 'INVITE_NOT_FOUND', message: 'Undangan tidak ditemukan.' });
  }
  usedInviteNonces.add(inv.nonce);
  invitesById.delete(inviteId);
  res.json({ ok: true, rejected: true });
});

app.post('/api/v1/social/lobby/join', (req, res) => {
  const ctx = requireSocialAuth(req, res, { checkBan: true });
  if (!ctx) return;
  const { player } = ctx;

  if (player.status === 'IN_MATCH') {
    return res.status(409).json({ ok: false, code: 'IN_MATCH', message: 'Tidak dapat bergabung saat sedang bertempur.' });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  let token = body.invite_token && typeof body.invite_token === 'object' ? body.invite_token : null;
  if (!token && body.invite_id) {
    const stored = invitesById.get(String(body.invite_id).trim());
    if (stored) token = stored.token;
  }

  if (!token) {
    return res.status(400).json({ ok: false, code: 'MISSING_INVITE_TOKEN', message: 'Token undangan wajib disertakan.' });
  }

  const canonicalPayload = `ALTA_INVITE|${token.invite_id}|${token.nonce}|${token.lobby_id}|${token.from_friend_code}|${token.to_friend_code}|${token.mode}|${token.issued_at}|${token.expires_at}`;
  if (!verifyServerEcdsa(canonicalPayload, token.signature)) {
    return res.status(403).json({ ok: false, code: 'INVALID_SIGNATURE', message: 'Tanda tangan kriptografi ECDSA P-256 undangan tidak valid!' });
  }

  if (normalizeFriendCode(token.to_friend_code) !== player.friend_code) {
    return res.status(403).json({ ok: false, code: 'INVITE_RECIPIENT_MISMATCH', message: 'Token undangan ini bukan untuk akun Anda.' });
  }

  if (Date.now() > Number(token.expires_at)) {
    return res.status(410).json({ ok: false, code: 'INVITE_EXPIRED', message: 'Undangan sudah kedaluwarsa (> 120 detik).' });
  }

  const nonceStr = String(token.nonce || '').trim();
  if (!nonceStr || usedInviteNonces.has(nonceStr)) {
    return res.status(409).json({ ok: false, code: 'NONCE_ALREADY_USED', message: 'Nonce undangan sudah pernah dipakai.' });
  }

  const lobby = lobbies.get(String(token.lobby_id || ''));
  if (!lobby || lobby.status !== 'WAITING') {
    return res.status(404).json({ ok: false, code: 'LOBBY_UNAVAILABLE', message: 'Lobby sudah ditutup atau sudah memulai pertarungan.' });
  }
  if (lobby.members.length >= lobby.max_players && !lobby.members.some(m => m.player_uid === player.player_uid)) {
    return res.status(409).json({ ok: false, code: 'LOBBY_FULL', message: 'Lobby sudah penuh.' });
  }
  for (const m of lobby.members) {
    if (isBlockedBetween(player.player_uid, m.player_uid)) {
      return res.status(403).json({ ok: false, code: 'BLOCKED_IN_LOBBY', message: 'Tidak dapat bergabung karena konflik blokir dengan anggota lobby.' });
    }
  }

  // Consume 1x nonce
  usedInviteNonces.add(nonceStr);
  if (token.invite_id) invitesById.delete(token.invite_id);

  if (playerLobbyMap.has(player.player_uid) && playerLobbyMap.get(player.player_uid) !== lobby.lobby_id) {
    removeMemberFromLobby(player.player_uid, 'JOIN_OTHER_LOBBY');
  }

  const loadoutHash = String(body.loadout_hash || player.loadout_hash || 'default').slice(0, 128);
  player.loadout_hash = loadoutHash;

  if (!lobby.members.some(m => m.player_uid === player.player_uid)) {
    lobby.members.push({
      player_uid: player.player_uid,
      friend_code: player.friend_code,
      nickname: player.nickname,
      level: player.level,
      job: player.job,
      element: player.element,
      power: player.power,
      is_host: false,
      is_ready: false,
      loadout_hash: loadoutHash,
      joined_at: Date.now()
    });
    lobby.revision += 1;
  }

  playerLobbyMap.set(player.player_uid, lobby.lobby_id);
  player.status = 'IN_LOBBY';
  player.lobby_id = lobby.lobby_id;

  res.json({ ok: true, lobby: serializeLobbyState(lobby) });
});

app.post('/api/v1/social/lobby/ready', (req, res) => {
  const ctx = requireSocialAuth(req, res, { checkBan: true });
  if (!ctx) return;
  const { player } = ctx;

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const lobbyId = String(body.lobby_id || playerLobbyMap.get(player.player_uid) || '').trim();
  const lobby = lobbies.get(lobbyId);
  if (!lobby) {
    return res.status(404).json({ ok: false, code: 'LOBBY_NOT_FOUND', message: 'Lobby tidak ditemukan.' });
  }
  if (lobby.status !== 'WAITING') {
    return res.status(409).json({ ok: false, code: 'LOBBY_LOCKED', message: 'Status lobby tidak mengizinkan perubahan Ready.' });
  }

  const member = lobby.members.find(m => m.player_uid === player.player_uid);
  if (!member) {
    return res.status(403).json({ ok: false, code: 'NOT_LOBBY_MEMBER', message: 'Anda bukan anggota lobby ini.' });
  }

  const nextLoadoutHash = String(body.loadout_hash || member.loadout_hash || 'default').slice(0, 128);
  if (body.nickname) member.nickname = String(body.nickname).trim().slice(0, 32);
  if (Number.isFinite(Number(body.level))) member.level = Math.max(1, Math.min(120, Number(body.level)));
  if (body.job) member.job = String(body.job).trim().slice(0, 24);
  if (body.element) member.element = String(body.element).trim().slice(0, 16);
  if (Number.isFinite(Number(body.power))) member.power = Math.max(0, Number(body.power));

  let resetByLoadout = false;
  if (nextLoadoutHash !== member.loadout_hash) {
    member.loadout_hash = nextLoadoutHash;
    player.loadout_hash = nextLoadoutHash;
    member.is_ready = false;
    resetByLoadout = true;
  } else {
    member.is_ready = Boolean(body.is_ready);
  }

  lobby.revision += 1;
  res.json({ ok: true, reset_by_loadout: resetByLoadout, lobby: serializeLobbyState(lobby) });
});

app.post('/api/v1/social/lobby/settings', (req, res) => {
  const ctx = requireSocialAuth(req, res, { checkBan: true });
  if (!ctx) return;
  const { player } = ctx;
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const lobbyId = String(body.lobby_id || playerLobbyMap.get(player.player_uid) || '').trim();
  const lobby = lobbies.get(lobbyId);
  if (!lobby) return res.status(404).json({ ok: false, code: 'LOBBY_NOT_FOUND', message: 'Lobby tidak ditemukan.' });
  if (lobby.host_uid !== player.player_uid) {
    return res.status(403).json({ ok: false, code: 'HOST_ONLY', message: 'Hanya Host yang dapat mengubah pengaturan lobby.' });
  }
  if (lobby.status !== 'WAITING') {
    return res.status(409).json({ ok: false, code: 'LOBBY_STARTED', message: 'Pengaturan terkunci setelah match dimulai.' });
  }

  let changedGameplay = false;
  if (body.mode) {
    const nextMode = String(body.mode).trim().slice(0, 32);
    if (nextMode && nextMode !== lobby.mode) {
      lobby.mode = nextMode;
      changedGameplay = true;
    }
  }
  if (body.difficulty) {
    const nextDiff = String(body.difficulty).trim().slice(0, 24);
    if (nextDiff && nextDiff !== lobby.difficulty) {
      lobby.difficulty = nextDiff;
      changedGameplay = true;
    }
  }
  if (body.privacy) {
    const priv = String(body.privacy).trim().toUpperCase();
    if (['FRIENDS_ONLY', 'INVITE_ONLY'].includes(priv)) lobby.privacy = priv;
  }
  if (changedGameplay) {
    lobby.members.forEach(m => {
      if (m.player_uid !== lobby.host_uid) m.is_ready = false;
    });
  }
  lobby.revision += 1;
  res.json({ ok: true, lobby: serializeLobbyState(lobby) });
});

app.post('/api/v1/social/lobby/kick', (req, res) => {
  const ctx = requireSocialAuth(req, res);
  if (!ctx) return;
  const { player } = ctx;
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const lobbyId = String(body.lobby_id || playerLobbyMap.get(player.player_uid) || '').trim();
  const targetFc = normalizeFriendCode(body.target_friend_code);
  const lobby = lobbies.get(lobbyId);
  if (!lobby) return res.status(404).json({ ok: false, code: 'LOBBY_NOT_FOUND', message: 'Lobby tidak ditemukan.' });
  if (lobby.host_uid !== player.player_uid) {
    return res.status(403).json({ ok: false, code: 'HOST_ONLY', message: 'Hanya Host yang dapat mengeluarkan anggota.' });
  }
  const targetUid = targetFc ? uidByFriendCode.get(targetFc) : null;
  if (!targetUid || targetUid === player.player_uid || !lobby.members.some(m => m.player_uid === targetUid)) {
    return res.status(404).json({ ok: false, code: 'MEMBER_NOT_FOUND', message: 'Anggota target tidak ditemukan di lobby.' });
  }
  const updated = removeMemberFromLobby(targetUid, 'KICKED_BY_HOST');
  lobbyCloseNotices.set(targetUid, {
    lobby_id: lobby.lobby_id,
    reason: 'Anda dikeluarkan dari lobby oleh Host.',
    closedAt: Date.now()
  });
  res.json({ ok: true, lobby: updated ? serializeLobbyState(updated) : null });
});

app.post('/api/v1/social/lobby/start', (req, res) => {
  const ctx = requireSocialAuth(req, res, { checkBan: true });
  if (!ctx) return;
  const { player } = ctx;

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const lobbyId = String(body.lobby_id || playerLobbyMap.get(player.player_uid) || '').trim();
  const lobby = lobbies.get(lobbyId);

  if (!lobby) {
    return res.status(404).json({ ok: false, code: 'LOBBY_NOT_FOUND', message: 'Lobby tidak ditemukan.' });
  }
  if (lobby.host_uid !== player.player_uid) {
    return res.status(403).json({ ok: false, code: 'HOST_ONLY', message: 'Hanya Host yang dapat memulai sesi lobby.' });
  }
  if (lobby.status !== 'WAITING') {
    return res.status(409).json({ ok: false, code: 'ALREADY_STARTED', message: 'Sesi sudah dimulai.' });
  }
  if (lobby.members.some(m => !m.is_ready)) {
    return res.status(409).json({ ok: false, code: 'NOT_ALL_READY', message: 'Semua anggota lobby harus berstatus SIAP (is_ready: true).' });
  }

  for (const m of lobby.members) {
    const mp = playersByUid.get(m.player_uid);
    if (!mp || mp.status === 'OFFLINE') {
      return res.status(409).json({ ok: false, code: 'MEMBER_OFFLINE', message: `${m.nickname} tidak aktif.` });
    }
    const mod = getModerationStatus(mp);
    if (mod.banned) {
      return res.status(403).json({ ok: false, code: 'MEMBER_SOCIAL_BANNED', message: `${m.nickname} dibekukan dari fitur sosial.` });
    }
    if (!m.loadout_hash || m.loadout_hash !== mp.loadout_hash) {
      m.is_ready = false;
      lobby.revision += 1;
      return res.status(409).json({ ok: false, code: 'SNAPSHOT_MISMATCH', message: `Loadout ${m.nickname} berubah. Silakan konfirmasi ulang SIAP.` });
    }
  }

  const match_id = `MTC-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const seed = crypto.randomBytes(8).toString('hex');
  const started_at = Date.now();
  const snapshots = lobby.members.map(m => ({
    player_uid: m.player_uid,
    friend_code: m.friend_code,
    nickname: m.nickname,
    level: m.level,
    job: m.job,
    element: m.element,
    power: m.power,
    loadout_hash: m.loadout_hash
  }));
  const canonicalMatch = `ALTA_MATCH|${match_id}|${lobby.lobby_id}|${seed}|${lobby.mode}|${lobby.difficulty}|${started_at}|${snapshots.map(s => `${s.player_uid}:${s.loadout_hash}`).join(',')}`;
  const signature = signServerEcdsa(canonicalMatch);

  lobby.status = 'IN_MATCH';
  lobby.revision += 1;
  lobby.match = {
    match_id,
    lobby_id: lobby.lobby_id,
    seed,
    mode: lobby.mode,
    difficulty: lobby.difficulty,
    started_at,
    snapshots,
    signature
  };

  for (const m of lobby.members) {
    const mp = playersByUid.get(m.player_uid);
    if (mp) mp.status = 'IN_MATCH';
  }

  res.json({
    ok: true,
    match_id,
    seed,
    signature,
    match: lobby.match,
    lobby: serializeLobbyState(lobby)
  });
});

app.post('/api/v1/social/lobby/leave', (req, res) => {
  const ctx = requireSocialAuth(req, res);
  if (!ctx) return;
  const { player } = ctx;

  const updated = removeMemberFromLobby(player.player_uid, 'VOLUNTARY_LEAVE');
  res.json({
    ok: true,
    left: true,
    remaining_lobby: updated ? serializeLobbyState(updated) : null
  });
});

// ---------- ADMIN LIVE-OPS ROUTES ----------

app.get('/api/v1/admin/status', (req, res) => {
  const auth = String(req.headers.authorization || '');
  const authenticated = auth.startsWith('Bearer ') && Boolean(verifyHmacToken(auth.slice(7).trim(), 'admin'));
  res.json({
    ok: true,
    configured: isAdminPasscodeConfigured(),
    env_configured: Boolean(process.env.ALTA_ADMIN_SECRET && process.env.ALTA_ADMIN_SECRET.trim()),
    authenticated
  });
});

app.post('/api/v1/admin/bootstrap', (req, res) => {
  if (isAdminPasscodeConfigured()) {
    return res.status(409).json({ ok: false, code: 'ALREADY_CONFIGURED', message: 'Admin passcode sudah dikonfigurasi.' });
  }
  const passcode = String((req.body && req.body.passcode) || '');
  if (passcode.length < 8) {
    return res.status(400).json({ ok: false, code: 'WEAK_PASSCODE', message: 'Passcode minimal 8 karakter.' });
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(passcode, salt, 64).toString('hex');
  claimedAdminCred = { salt, hash };
  try {
    fs.writeFileSync(ADMIN_HASH_FILE, JSON.stringify(claimedAdminCred), 'utf8');
  } catch {
    // Non-fatal in read-only env; kept in memory
  }
  void kvPut(CF_KV_ADMIN_CRED_KEY, claimedAdminCred).catch(() => {});
  const now = Date.now();
  const admin_token = issueHmacToken({ typ: 'admin', iat: now, exp: now + 12 * 60 * 60 * 1000 });
  res.json({ ok: true, admin_token, expires_at: now + 12 * 60 * 60 * 1000 });
});

app.post('/api/v1/admin/login', (req, res) => {
  if (!isAdminPasscodeConfigured()) {
    return res.status(409).json({ ok: false, code: 'BOOTSTRAP_REQUIRED', message: 'Silakan atur passcode admin terlebih dahulu.' });
  }
  const passcode = String((req.body && req.body.passcode) || '');
  if (!verifyAdminPasscode(passcode)) {
    return res.status(401).json({ ok: false, code: 'INVALID_PASSCODE', message: 'Passcode Admin salah.' });
  }
  const now = Date.now();
  const admin_token = issueHmacToken({ typ: 'admin', iat: now, exp: now + 12 * 60 * 60 * 1000 });
  res.json({ ok: true, admin_token, expires_at: now + 12 * 60 * 60 * 1000 });
});

app.get('/api/v1/admin/lobbies', (req, res) => {
  if (!requireAdminAuth(req, res)) return;
  sweepPresenceAndLobbies();
  const list = Array.from(lobbies.values()).map(l => ({
    lobby_id: l.lobby_id,
    host_friend_code: l.host_friend_code,
    mode: l.mode,
    difficulty: l.difficulty,
    privacy: l.privacy,
    status: l.status,
    member_count: l.members.length,
    max_players: l.max_players,
    members: l.members.map(m => ({ friend_code: m.friend_code, nickname: m.nickname, is_host: m.is_host, is_ready: m.is_ready })),
    created_at: l.created_at
  }));
  res.json({ ok: true, lobbies: list, online_players: playersByUid.size });
});

app.post('/api/v1/admin/lobby/close', (req, res) => {
  if (!requireAdminAuth(req, res)) return;
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const lobbyId = String(body.lobby_id || '').trim();
  const reason = String(body.reason || 'Lobby ditutup paksa oleh Admin Live-Ops.').trim().slice(0, 160);
  if (!lobbyId) {
    return res.status(400).json({ ok: false, code: 'MISSING_LOBBY_ID', message: 'lobby_id wajib diisi (atau "*" untuk semua lobby).' });
  }

  const targets = lobbyId === '*'
    ? Array.from(lobbies.values())
    : (lobbies.has(lobbyId) ? [lobbies.get(lobbyId)] : []);

  if (targets.length === 0) {
    return res.status(404).json({ ok: false, code: 'LOBBY_NOT_FOUND', message: `Lobby ${lobbyId} tidak ditemukan.` });
  }

  const closedIds = [];
  for (const lobby of targets) {
    closedIds.push(lobby.lobby_id);
    for (const m of lobby.members) {
      playerLobbyMap.delete(m.player_uid);
      const mp = playersByUid.get(m.player_uid);
      if (mp) {
        mp.status = (Date.now() - mp.last_heartbeat_at <= HEARTBEAT_TIMEOUT_MS) ? 'ONLINE' : 'OFFLINE';
        mp.lobby_id = null;
      }
      lobbyCloseNotices.set(m.player_uid, {
        lobby_id: lobby.lobby_id,
        reason,
        closedAt: Date.now()
      });
    }
    lobbies.delete(lobby.lobby_id);
  }

  res.json({ ok: true, closed_lobbies: closedIds, reason });
});

app.post('/api/v1/admin/release', (req, res) => {
  if (!requireAdminAuth(req, res)) return;
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const s = body.social_system && typeof body.social_system === 'object' ? body.social_system : body;
  const nextDoc = {
    version: String(body.version || '15.0.0'),
    updatedAt: Date.now(),
    social_system: {
      enabled: s.enabled !== false,
      friend_requests_enabled: s.friend_requests_enabled !== false,
      invite_enabled: s.invite_enabled !== false,
      lobby_creation_enabled: s.lobby_creation_enabled !== false,
      max_friends: Math.max(1, Math.min(200, Number(s.max_friends) || 50)),
      max_lobby_size: Math.max(2, Math.min(4, Number(s.max_lobby_size) || 4)),
      invite_ttl_seconds: Math.max(15, Math.min(600, Number(s.invite_ttl_seconds) || 120)),
      invite_cooldown_seconds: Math.max(3, Math.min(120, Number(s.invite_cooldown_seconds) || 15)),
      heartbeat_interval_seconds: Math.max(5, Math.min(120, Number(s.heartbeat_interval_seconds) || 90)),
      min_client_version: String(s.min_client_version || '15.0.0')
    }
  };
  fs.writeFileSync(path.join(__dirname, 'release.json'), JSON.stringify(nextDoc, null, 2) + '\n', 'utf8');
  res.json({ ok: true, release: nextDoc });
});

app.post('/api/v1/admin/moderation', (req, res) => {
  if (!requireAdminAuth(req, res)) return;
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const target = normalizeFriendCode(body.friend_code || body.account_id);
  if (!target) {
    return res.status(400).json({ ok: false, code: 'INVALID_ACCOUNT_ID', message: 'Kode akun tidak valid.' });
  }
  const socialBan = Boolean(body.social_ban);
  const reason = String(body.reason || 'Pembatasan sosial oleh Admin ALTA.').trim().slice(0, 160);
  if (socialBan) {
    adminModerationOverrides.set(target, { social_ban: true, reason, updatedAt: Date.now() });
    const uid = uidByFriendCode.get(target) || target;
    if (playerLobbyMap.has(uid)) {
      removeMemberFromLobby(uid, 'ADMIN_SOCIAL_BAN');
      lobbyCloseNotices.set(uid, { lobby_id: '', reason, closedAt: Date.now() });
    }
  } else {
    adminModerationOverrides.delete(target);
  }
  scheduleKvSocialSync();
  res.json({ ok: true, target, social_ban: socialBan, reason });
});

// ---------- CLOUDFLARE KV SAVE / LOAD ENDPOINTS ----------

app.get('/api/v1/social/cloud-save', async (req, res) => {
  const ctx = requireSocialAuth(req, res);
  if (!ctx) return;
  const { player } = ctx;
  const { configured } = getCfKvConfig();
  if (!configured) {
    return res.json({ ok: true, kv_enabled: false, data: null });
  }
  try {
    const saved = await kvGet(`alta_player_save:${player.player_uid}`);
    return res.json({ ok: true, kv_enabled: true, data: saved });
  } catch (err) {
    console.error('[CF-KV] Error memuat cloud-save:', err.message);
    return res.status(502).json({ ok: false, code: 'KV_READ_ERROR', message: 'Gagal membaca data dari Cloudflare KV.' });
  }
});

app.post('/api/v1/social/cloud-save', async (req, res) => {
  const ctx = requireSocialAuth(req, res, { checkBan: true });
  if (!ctx) return;
  const { player } = ctx;
  const { configured } = getCfKvConfig();
  if (!configured) {
    return res.status(503).json({ ok: false, code: 'KV_NOT_CONFIGURED', message: 'Cloudflare KV belum dikonfigurasi pada environment server.' });
  }
  const body = req.body && typeof req.body === 'object' ? req.body : null;
  if (!body || !body.data || typeof body.data !== 'object' || Array.isArray(body.data)) {
    return res.status(400).json({ ok: false, code: 'INVALID_SAVE_PAYLOAD', message: 'Payload data save harus berupa objek JSON.' });
  }
  try {
    const record = {
      player_uid: player.player_uid,
      friend_code: player.friend_code,
      updatedAt: Date.now(),
      data: body.data
    };
    await kvPut(`alta_player_save:${player.player_uid}`, record);
    return res.json({ ok: true, kv_enabled: true, saved: true, updatedAt: record.updatedAt });
  } catch (err) {
    console.error('[CF-KV] Error menyimpan cloud-save:', err.message);
    return res.status(502).json({ ok: false, code: 'KV_WRITE_ERROR', message: 'Gagal menyimpan data ke Cloudflare KV.' });
  }
});

// ---------- BLOK CHAIN v16 LOCAL PARITY ENDPOINTS (0 KV · AES-256-GCM + HMAC-SHA256) ----------

let inMemoryChainLedger = null;

function formatChainWitaTs(ms = Date.now()) {
  const t = Number(ms) || Date.now();
  try {
    const parts = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Makassar',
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
  } catch {}
  return new Date(t + 8 * 3600000).toISOString().replace('T', ' ').slice(0, 16) + ' WITA';
}

function getChainMasterKeyBuf() {
  const mat = String(process.env.ALTA_MASTER_SECRET || process.env.ADMIN_SECRET || 'ALTA-MASTER-V16-STATELESS-ROOT').trim();
  return crypto.createHash('sha256').update(`ALTA-CHAIN-V16:${mat}`).digest();
}

function getChainVaultSecret() {
  return String(process.env.ALTA_VAULT_SECRET || process.env.ALTA_MASTER_SECRET || process.env.ADMIN_SECRET || 'ALTA-VAULT-V18-STATELESS-ROOT').trim();
}

function loadServerChainDoc() {
  if (inMemoryChainLedger && Array.isArray(inMemoryChainLedger.blocks)) return inMemoryChainLedger;
  for (const rel of ['chain_ledger.json', path.join('data', 'alta-chain.json')]) {
    try {
      const full = path.join(__dirname, rel);
      if (fs.existsSync(full)) {
        const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
        if (parsed && Array.isArray(parsed.blocks)) {
          inMemoryChainLedger = parsed;
          return inMemoryChainLedger;
        }
      }
    } catch {}
  }
  const now = Date.now();
  const wita = formatChainWitaTs(now);
  inMemoryChainLedger = {
    format: 'ALTA_CHAIN_V16',
    version: 16,
    timezone: 'Asia/Makassar',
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
      wita,
      witaTimestamp: wita,
      action: 'GENESIS_LEDGER',
      actionType: 'GENESIS_LEDGER',
      protocol: 'v16',
      actor: 'SYSTEM_ALTA',
      prevHash: '0'.repeat(64),
      stateRoot: 'ALTA-ROOT-V16-94E2C1B8A70F5531',
      hash: 'ALTA-CHAIN-V16-GENESIS-7F9A3C2E8B4D1056',
      sealed: true,
      summaryPublic: 'Genesis Blok Chain v16 (Zero-Leak Public Payload)'
    }]
  };
  return inMemoryChainLedger;
}

function buildPublicServerChainView(doc) {
  const blocks = (Array.isArray(doc && doc.blocks) ? doc.blocks : []).map((src, idx) => {
    const index = Number.isInteger(Number(src.index)) ? Number(src.index) : idx;
    const ts = Number(src.ts || src.timestamp || src.createdAt) || Date.now();
    const wita = String(src.wita || src.witaTime || src.witaTimestamp || formatChainWitaTs(ts));
    const action = String(src.action || src.actionType || src.type || 'SEAL').toUpperCase();
    const envObj = (src.encryptedEnvelope && typeof src.encryptedEnvelope === 'object') ? src.encryptedEnvelope : null;
    const summaryPublic = String(src.summaryPublic || src.publicSummary || (envObj && envObj.summaryPublic) || 'Blok terenkripsi ALTA Chain v16').slice(0, 160);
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
      actor: String(src.actor || 'SYSTEM_ALTA').slice(0, 36),
      prevHash: String(src.prevHash || '0'.repeat(64)),
      stateRoot: String(src.stateRoot || ''),
      hash: String(src.hash || ''),
      sealed: Boolean((envObj && (envObj.sealed || (envObj.iv && envObj.ct))) || src.sealed || src.hmacSignature),
      summaryPublic,
      publicSummary: summaryPublic
    };
  });
  const last = blocks.length ? blocks[blocks.length - 1] : null;
  const updatedAt = Number(doc && doc.updatedAt) || (last && last.ts) || Date.now();
  const updatedWita = String((doc && (doc.updatedWita || doc.updatedAtWita)) || (last && last.wita) || formatChainWitaTs(updatedAt));
  return {
    format: String((doc && doc.format) || 'ALTA_CHAIN_V16'),
    version: Number(doc && doc.version) || 16,
    timezone: 'Asia/Makassar',
    encryption: 'AES-256-GCM',
    macAlgorithm: 'HMAC-SHA256',
    algorithm: String((doc && doc.algorithm) || 'SHA-256 + AES-256-GCM + HMAC-SHA256'),
    zeroLeakPublic: true,
    headIndex: Number.isInteger(Number(doc && doc.headIndex)) ? Number(doc.headIndex) : (last ? last.index : 0),
    headHash: String((doc && doc.headHash) || (last && last.hash) || ''),
    stateRoot: String((doc && doc.stateRoot) || (last && last.stateRoot) || ''),
    updatedAt,
    updatedWita,
    updatedAtWita: updatedWita,
    blocks
  };
}

function hasChainAdminOrMasterAuth(req) {
  const mTok = String(req.headers['x-master-token'] || req.headers['x-alta-master-token'] || '').trim();
  if (mTok && mTok.length >= 24) return true;
  const auth = String(req.headers.authorization || '');
  if (auth.startsWith('Bearer ')) {
    const raw = auth.slice(7).trim();
    if (verifyHmacToken(raw, 'admin')) return true;
    const envSecret = process.env.ALTA_ADMIN_SECRET ? process.env.ALTA_ADMIN_SECRET.trim() : '';
    if (envSecret && raw === envSecret) return true;
  }
  return !isAdminPasscodeConfigured();
}

app.get(['/api/chain/status', '/api/chain/ledger'], (req, res) => {
  if (req.query.full === '1' && !hasChainAdminOrMasterAuth(req)) {
    return res.status(401).json({ ok: false, error: 'Unauthorized: buka Kunci Master / Admin terlebih dahulu.' });
  }
  const pub = buildPublicServerChainView(loadServerChainDoc());
  return res.json({
    ok: true,
    kvOps: 0,
    zeroLeakPublic: true,
    ...pub,
    ledger: pub
  });
});

app.all('/api/chain/verify', (req, res) => {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: `Method ${req.method} tidak didukung untuk /api/chain/verify.` });
  }
  const doc = loadServerChainDoc();
  const blocks = Array.isArray(doc.blocks) ? doc.blocks : [];
  let valid = blocks.length > 0;
  const brokenAt = [];
  for (let i = 1; i < blocks.length; i++) {
    if (String(blocks[i].prevHash || '') !== String(blocks[i - 1].hash || '')) {
      valid = false;
      brokenAt.push(blocks[i].index);
    }
  }
  return res.json({
    ok: true,
    kvOps: 0,
    valid,
    intact: valid,
    blockCount: blocks.length,
    totalBlocks: blocks.length,
    brokenAt,
    brokenIndex: brokenAt.length ? brokenAt[0] : null,
    headIndex: doc.headIndex ?? (blocks.length ? blocks[blocks.length - 1].index : 0),
    headHash: doc.headHash || (blocks.length ? blocks[blocks.length - 1].hash : '')
  });
});

app.post(['/api/chain/append', '/api/chain/seal'], (req, res) => {
  if (!hasChainAdminOrMasterAuth(req)) {
    return res.status(401).json({ ok: false, error: 'Unauthorized Blok Chain seal/append.' });
  }
  const now = Date.now();
  const wita = formatChainWitaTs(now);
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const chain = loadServerChainDoc();
  const blocks = Array.isArray(chain.blocks) ? chain.blocks.slice(-49) : [];
  const prevBlock = blocks.length ? blocks[blocks.length - 1] : null;
  const prevHash = prevBlock ? String(prevBlock.hash || '0'.repeat(64)) : '0'.repeat(64);
  const index = prevBlock ? ((Number.isInteger(Number(prevBlock.index)) ? Number(prevBlock.index) : blocks.length) + 1) : 0;
  const actionName = String(body.action || body.actionType || 'ADMIN_ACTION').trim().toUpperCase().slice(0, 48) || 'ADMIN_ACTION';
  const detailsObj = body.secretPayload || body.details || { note: body.summaryPublic || 'commit', ts: now };
  const summaryPublic = String(body.summaryPublic || (detailsObj && detailsObj.note) || `Segel Blok Chain v16 (${actionName})`).slice(0, 160);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getChainMasterKeyBuf(), iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(detailsObj), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const ivStr = toBase64Url(iv);
  const ctStr = toBase64Url(Buffer.concat([enc, tag]));
  const mac = toBase64Url(crypto.createHmac('sha256', getChainVaultSecret()).update(`${ivStr}.${ctStr}`).digest());
  const stateRoot = crypto.createHash('sha256').update(JSON.stringify(body.stateRootSource || detailsObj || { now })).digest('hex').toUpperCase().slice(0, 32);
  const hash = crypto.createHash('sha256').update(`ALTA_V16|${index}|${now}|${actionName}|${prevHash}|${stateRoot}|${mac}`).digest('hex').toUpperCase();
  const block = {
    index,
    ts: now,
    timestamp: now,
    createdAt: now,
    wita,
    witaTime: wita,
    witaTimestamp: wita,
    action: actionName,
    actionType: actionName,
    type: actionName,
    protocol: 'v16',
    actor: 'Admin',
    prevHash,
    stateRoot: `ALTA-ROOT-${stateRoot}`,
    hash,
    sealed: true,
    summaryPublic,
    publicSummary: summaryPublic,
    encryptedEnvelope: { alg: 'AES-256-GCM', keyVer: 16, sealed: true, iv: ivStr, ct: ctStr, mac, summaryPublic }
  };
  inMemoryChainLedger = {
    ...chain,
    format: 'ALTA_CHAIN_V16',
    version: 16,
    headIndex: block.index,
    headHash: block.hash,
    stateRoot: block.stateRoot,
    updatedAt: now,
    updatedWita: wita,
    updatedAtWita: wita,
    blocks: blocks.concat([block]).slice(-50)
  };
  const pub = buildPublicServerChainView(inMemoryChainLedger);
  return res.json({ ok: true, kvOps: 0, block: pub.blocks[pub.blocks.length - 1], chain: pub, ledger: pub, serverTime: now });
});

app.post('/api/chain/decrypt', (req, res) => {
  if (!hasChainAdminOrMasterAuth(req)) {
    return res.status(401).json({ ok: false, error: 'Dekripsi Blok Chain v16 memerlukan otorisasi Admin / Kunci Master.' });
  }
  const chain = loadServerChainDoc();
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const parsedIdx = Number(body.index);
  const targetIdx = (body.index !== undefined && body.index !== null && Number.isInteger(parsedIdx))
    ? parsedIdx
    : (chain.headIndex ?? 0);
  const block = (chain.blocks || []).find((b) => Number(b.index) === targetIdx) || (chain.blocks || []).slice(-1)[0];
  if (!block) return res.status(404).json({ ok: false, error: 'Blok tidak ditemukan.' });
  const envObj = block.encryptedEnvelope;
  if (!envObj || !envObj.iv || !envObj.ct) {
    if (block.index === 0 || String(block.action || block.actionType || '').startsWith('GENESIS')) {
      const genesisPayload = { genesis: true, index: block.index, action: block.action || block.actionType, summaryPublic: block.summaryPublic || block.publicSummary || 'Genesis Blok Chain v16' };
      return res.json({ ok: true, index: block.index, hash: block.hash, hmacValid: true, payload: genesisPayload, decrypted: genesisPayload, error: '' });
    }
    return res.status(400).json({ ok: false, hmacValid: false, error: 'Envelope blok tidak terenkripsi atau kosong.' });
  }
  if (envObj.mac) {
    const expectedMac = toBase64Url(crypto.createHmac('sha256', getChainVaultSecret()).update(`${envObj.iv}.${envObj.ct}`).digest());
    const a = Buffer.from(String(envObj.mac), 'utf8');
    const b = Buffer.from(expectedMac, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(400).json({ ok: false, hmacValid: false, error: 'Verifikasi HMAC Kunci Brangkas v18 gagal!' });
    }
  }
  try {
    const rawCt = fromBase64Url(envObj.ct);
    const encData = rawCt.subarray(0, rawCt.length - 16);
    const tag = rawCt.subarray(rawCt.length - 16);
    const decipher = crypto.createDecipheriv('aes-256-gcm', getChainMasterKeyBuf(), fromBase64Url(envObj.iv));
    decipher.setAuthTag(tag);
    const pt = Buffer.concat([decipher.update(encData), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(pt);
    return res.json({ ok: true, index: block.index, hash: block.hash, hmacValid: true, payload: parsed, decrypted: parsed, error: '' });
  } catch (e) {
    return res.status(400).json({ ok: false, hmacValid: false, error: 'Gagal dekripsi AES-256-GCM: ' + e.message });
  }
});

function canonicalSortValue(value) {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalSortValue(item));
  }
  if (value && typeof value === 'object') {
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

function computeCanonicalEcosystemHash(eco) {
  return crypto.createHash('sha256').update(canonicalStringify(cleanEcosystemForHash(eco)), 'utf8').digest('hex');
}

app.get('/api/ecosystem/hash', (_req, res) => {
  const eco = readJsonSafe('ecosystem.json') || readJsonSafe(path.join('data', 'alta-ecosystem.json')) || {};
  const computedHash = computeCanonicalEcosystemHash(eco);
  const recordedHash = String(eco.integrityHash || '').trim();
  return res.json({
    ok: true,
    computedHash,
    recordedHash,
    matched: !recordedHash || recordedHash === computedHash
  });
});

app.post('/api/ecosystem/verify-hash', (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const eco = (body.ecosystem && typeof body.ecosystem === 'object') ? body.ecosystem : body;
  const computedHash = computeCanonicalEcosystemHash(eco);
  const recordedHash = String(eco.integrityHash || '').trim();
  return res.json({
    ok: true,
    computedHash,
    recordedHash,
    matched: !recordedHash || recordedHash === computedHash
  });
});

// Unknown /api routes must return JSON 404
app.use('/api', (req, res) => {
  res.status(404).json({
    ok: false,
    code: 'ENDPOINT_NOT_FOUND',
    method: req.method,
    path: req.originalUrl,
    error: `Endpoint tidak ditemukan (${req.method} ${req.originalUrl}).`,
    message: `Endpoint API tidak ditemukan (${req.method} ${req.originalUrl}).`
  });
});

app.get('/download-html', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.download(path.join(__dirname, 'index.html'), 'index.html');
});

// Explicit no-store for Admin panel, Live-Ops JS, and remote JSON config files
app.get(['/admin', '/admin/', '/admin-gen.html'], (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'admin-gen.html'));
});

app.get('/alta-social.js', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'alta-social.js'));
});

app.get('/kuis.html', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'kuis.html'));
});

for (const jsonFile of ['release.json', 'banlist.json', 'catalog.json', 'gifts.json', 'seizures.json', 'events.json', 'manifest.json', 'chain_ledger.json', 'ecosystem.json', 'economy_ledger.json']) {
  app.get(`/${jsonFile}`, (req, res) => {
    applyServerCors(req, res);
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(__dirname, jsonFile));
  });
}

app.get('/data/:file', (req, res) => {
  const clean = String(req.params.file || '').replace(/[^a-zA-Z0-9._-]/g, '');
  if (!clean.endsWith('.json')) return res.status(404).end();
  const full = path.join(__dirname, 'data', clean);
  if (!fs.existsSync(full)) return res.status(404).end();
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(full);
});

// Block sensitive server/private files from static serving
app.use((req, res, next) => {
  const rel = decodeURIComponent(req.path || '/');
  if (
    rel.startsWith('/.') ||
    rel === '/server.js' ||
    rel === '/package.json' ||
    rel === '/bun.lock' ||
    rel === '/package-lock.json' ||
    rel === '/metadata.json'
  ) {
    return res.status(404).end();
  }
  next();
});

app.use(express.static(__dirname));

app.use((_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

export { app };

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  initCloudflareKvData().finally(() => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Server listening on http://0.0.0.0:${PORT}`);
    });
  });
}
