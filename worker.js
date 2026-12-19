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

function getCorsHeaders(request = null, extra = null) {
    const allowedOrigin = getAllowedCorsOrigin(request);
    const base = {
        'Access-Control-Allow-Origin': allowedOrigin || '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, HEAD, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Master-Token, X-Vault-Key, X-Alta-Account-Id, X-GitHub-Token, X-Drive-Ledger-Id',
        'Access-Control-Expose-Headers': 'X-Alta-Catalog-Version, X-Alta-Ecosystem-Version, X-Alta-Customization-Version, X-Alta-Cache, X-Alta-Zero-KV, X-Alta-Session-Expires',
        'Access-Control-Max-Age': '86400',
        'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        'Pragma': 'no-cache',
        'Expires': '0',
        'X-Alta-Zero-KV': 'true'
    };
    if (allowedOrigin) {
        base['Access-Control-Allow-Credentials'] = 'true';
        base['Vary'] = 'Origin';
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
const CUSTOMIZATION_LIVE_KEY = 'config:customization_live';
const CUSTOMIZATION_BASELINE_FILE = 'customization-config.json';
const CUSTOMIZATION_BASELINE_CACHE_MS = 60000;
let _custBaselineMemCache = { at: 0, doc: null };

const INTERVIEW_LIVE_KEY = 'config:interview_live';
const INTERVIEW_BASELINE_FILE = 'interview-config.json';
const INTERVIEW_ROOM_PREFIX = 'interview:room:';
const INTERVIEW_ROOM_PUBLIC_KEY = 'interview:room_public_index';
const INTERVIEW_ROOM_TTL_SEC = 1200; // 20 menit
const INTERVIEW_BASELINE_CACHE_MS = 60000;
let _interviewBaselineMemCache = { at: 0, doc: null };

const STUDIO_CATALOG_KEY = 'studio:catalog_v1';
const STUDIO_REVIEWS_PREFIX = 'studio:reviews_v1:';
const STUDIO_QA_KEY = 'studio:qa_tickets_v1';
const STUDIO_APPEALS_KEY = 'studio:appeals_v1';
const STUDIO_PROFILES_PREFIX = 'studio:profile_v1:';
const STUDIO_TARGET_KEY = 'studio:weekly_target_v1';
const STUDIO_PROMO_TAGS = ['Normal', 'PROMO', 'EVENT', 'DOUBLE QA BOUNTY', 'UPDATE BARU'];
const PT_ALLOWED_FRAMES = ['', 'gold_exclusive', 'qa_blue', 'neon_sound', 'cardboard_copy'];
const PT_ALLOWED_STUDIO_TITLES = ['', 'Tester Emas', 'Kepala Fotokopi', 'Tangan Kanan Bos', 'Legend Ordal', 'Pahlawan Lembur'];
const STUDIO_NO_STORE_HEADERS = {
    'Cache-Control': 'no-store, no-cache, private, max-age=0',
    'Vary': 'Origin'
};
const STUDIO_DEFAULT_CATALOG = [
    { id: 'tower', name: 'ALTA Tower', status: 'Live', desc: 'Tantangan naik lantai & evaluasi Tier Lisensi / QA dari Rank F hingga S.', href: '#tower' },
    { id: 'quiz', name: 'ALTA Quiz Lab', status: 'Live', desc: 'Uji ketangkasan logika, lore, dan pengetahuan studio untuk klaim hadiah.', href: './kuis.html' },
    { id: 'interview', name: 'Ruang Wawancara & HRD', status: 'Live', desc: 'Simulasi rekrutmen Smart Local v2, PvP Online lintas HP, dan 13 gelar unik.', href: './wawancara.html' },
    { id: 'sound', name: 'Sound Studio (Radio MP3)', status: 'Live', desc: 'Request musik MP3 & suasana audio kantor selama bermain.', href: '#sound' },
    { id: 'license', name: 'Lisensi & Kupon Studio', status: 'Beta', desc: 'Klaim kupon langka EMAS, PERAK, dan KAYU sesuai kuota ekonomi tertutup.', href: '#coupon' },
    { id: 'next_release', name: 'Slot Rilis Berikutnya', status: 'Segera Hadir', desc: 'Proyek rahasia gelombang 2 PT SISTEM ALTA sedang dirancang di studio.', href: '' }
];

// ============================================================================
// PT SISTEM ALTA — GELOMBANG 2 (EKOSISTEM PERUSAHAAN, PAYROLL MANUAL, REKRUT_SURAT)
// ============================================================================
const PT_META_KEY = 'pt_alta:meta_v1';
const PT_JOBS_KEY = 'pt_alta:jobs_v1';
const PT_TEAMS_KEY = 'pt_alta:teams_v1';
const PT_EMPLOYEES_KEY = 'pt_alta:employees_v1';
const PT_MISSIONS_KEY = 'pt_alta:missions_v1';
const PT_PROJECTS_KEY = 'pt_alta:projects_v1';
const PT_LETTERS_KEY = 'pt_alta:letters_v1';
const PT_ATTENDANCE_KEY = 'pt_alta:attendance_v1';
const PT_REQUESTS_KEY = 'pt_alta:requests_v1';
const PT_FEEDBACK_KEY = 'pt_alta:feedback_v1';
const PT_VOTE_KEY = 'pt_alta:vote_v1';
const PT_PAYROLL_KEY = 'pt_alta:payroll_v1';
const PT_AUDIT_KEY = 'pt_alta:audit_v1';
const PT_SHIFTS_KEY = 'pt_alta:shifts_v1';
const PT_OVERTIME_KEY = 'pt_alta:overtime_v1';
const PT_MEETINGS_KEY = 'pt_alta:meetings_v1';
const PT_SOP_KEY = 'pt_alta:sop_v1';
const PT_ASSETS_KEY = 'pt_alta:assets_v1';
const PT_HOLIDAYS_KEY = 'pt_alta:holidays_v1';
const PT_ACTIVITY_KEY = 'pt_alta:activity_v1';

const PT_SHIFT_OPTIONS = [
    'Pagi 08:00–16:00',
    'Siang 13:00–21:00',
    'Malam 20:00–04:00',
    'Fleksibel'
];

const PT_DEFAULT_SOP_ITEMS = [
    { id: 'SOP_JAM', title: 'Jam Kerja & Absensi WITA', category: 'Jam Kerja', body: 'Wajib absen masuk sesuai shift WITA (UTC+8), istirahat 1x per hari, dan absen pulang saat selesai.' },
    { id: 'SOP_QA', title: 'Etika QA & Pelaporan Bug', category: 'Etika QA', body: 'Laporkan bug secara jujur dengan langkah reproduksi jelas; dilarang membocorkan kredensial atau data pemain.' },
    { id: 'SOP_REIMBURSE', title: 'Prosedur Klaim Reimburse & Lembur', category: 'Keuangan', body: 'Pengajuan lembur dan reimburse wajib ACC Bos. Tidak ada pencairan otomatis; seluruh slip berstatus PENDING.' },
    { id: 'SOP_INVENTARIS', title: 'Tanggung Jawab Aset Kantor', category: 'Inventaris', body: 'Jaga aset pinjaman kantor (laptop, headset, kunci arsip). Segera tekan Lapor Kerusakan bila ada kendala.' }
];

const PT_DEFAULT_ASSETS = [
    { id: 'AST_001', assetCode: 'AST-001', name: 'Laptop QA-01', condition: 'Baik', holderMemberCode: '', holderName: '', status: 'Tersedia', damageReports: [], updatedAt: 0 },
    { id: 'AST_002', assetCode: 'AST-002', name: 'Headset Sound Studio', condition: 'Baik', holderMemberCode: '', holderName: '', status: 'Tersedia', damageReports: [], updatedAt: 0 },
    { id: 'AST_003', assetCode: 'AST-003', name: 'Kunci Ruang Arsip', condition: 'Baik', holderMemberCode: '', holderName: '', status: 'Tersedia', damageReports: [], updatedAt: 0 },
    { id: 'AST_004', assetCode: 'AST-004', name: 'Dispenser Lantai 2', condition: 'Baik', holderMemberCode: '', holderName: '', status: 'Tersedia', damageReports: [], updatedAt: 0 },
    { id: 'AST_005', assetCode: 'AST-005', name: 'Mesin Fotokopi Sakti', condition: 'Baik', holderMemberCode: '', holderName: '', status: 'Tersedia', damageReports: [], updatedAt: 0 }
];

const PT_LIMITS = {
    EMPLOYEES: 50,
    JOBS: 20,
    TEAMS: 15,
    MISSIONS_ACTIVE: 30,
    PROJECTS_ACTIVE: 20,
    LETTERS: 100,
    PAYROLL: 100,
    AUDIT: 150,
    REQUESTS: 60,
    FEEDBACK: 50,
    SIG_MAX_POINTS: 150,
    SIG_MAX_STROKES: 24,
    INVITE_TTL_MS: 86400000, // 24 jam
    RECRUIT_TTL_MS: 1200000  // 20 menit
};

const PT_DEFAULT_JOBS = [
    { id: 'direktur', name: 'Direktur', level: 6, defaultSalaryGold: 0, badgeColor: '#f59e0b', badgeIcon: '👑' },
    { id: 'manajer', name: 'Manajer', level: 5, defaultSalaryGold: 0, badgeColor: '#a855f7', badgeIcon: '💼' },
    { id: 'team_lead', name: 'Team Lead', level: 4, defaultSalaryGold: 0, badgeColor: '#38bdf8', badgeIcon: '🧭' },
    { id: 'senior_staff', name: 'Senior Staff', level: 3, defaultSalaryGold: 0, badgeColor: '#34d399', badgeIcon: '⭐' },
    { id: 'staff', name: 'Staff', level: 2, defaultSalaryGold: 0, badgeColor: '#94a3b8', badgeIcon: '🛠️' },
    { id: 'magang', name: 'Magang', level: 1, defaultSalaryGold: 0, badgeColor: '#fb7185', badgeIcon: '🌱' }
];

const PT_DEFAULT_TEAMS = [
    { id: 'manajemen', name: 'TIM MANAJEMEN', description: 'Koordinasi operasional & keputusan perusahaan.', leadMemberCode: '', members: [], colorTag: '#f59e0b' },
    { id: 'qa', name: 'TIM QA & BUG HUNTER', description: 'Pengujian fitur, pelacakan bug, & stabilitas rilis.', leadMemberCode: '', members: [], colorTag: '#34d399' },
    { id: 'produk', name: 'TIM GAME & PRODUK', description: 'Riset desain, katalog Etalase, & ide fitur baru.', leadMemberCode: '', members: [], colorTag: '#38bdf8' },
    { id: 'sound', name: 'TIM SOUND STUDIO', description: 'Kurasi musik MP3 & suasana audio kantor.', leadMemberCode: '', members: [], colorTag: '#a855f7' },
    { id: 'hrd', name: 'TIM HRD & JALUR ORDAL', description: 'Rekrutmen PvA, surat undangan, & budaya kerja.', leadMemberCode: '', members: [], colorTag: '#fb7185' }
];

function ptSanitizeId(raw, fallback = '') {
    const clean = String(raw || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 32);
    return clean || fallback;
}

function ptValidateSignature(raw) {
    // STRICT: array of strokes; each stroke is array of [x, y] or {x, y} normalized in 0..1, max 150 points total.
    // Rejects strings, dataURLs, SVGs, or oversized payloads.
    if (!Array.isArray(raw)) return { ok: false, error: 'Tanda tangan harus berupa array koordinat numerik.' };
    if (raw.length === 0) return { ok: false, error: 'Tanda tangan wajib diisi.' };
    if (raw.length > PT_LIMITS.SIG_MAX_STROKES) return { ok: false, error: `Maksimal ${PT_LIMITS.SIG_MAX_STROKES} goresan.` };
    const clean = [];
    let totalPts = 0;
    for (const stroke of raw) {
        if (!Array.isArray(stroke) || stroke.length === 0) continue;
        const out = [];
        for (const pt of stroke) {
            if (++totalPts > PT_LIMITS.SIG_MAX_POINTS) {
                return { ok: false, error: `Tanda tangan melebihi batas ${PT_LIMITS.SIG_MAX_POINTS} titik.` };
            }
            const x = Array.isArray(pt) ? Number(pt[0]) : Number(pt && pt.x);
            const y = Array.isArray(pt) ? Number(pt[1]) : Number(pt && pt.y);
            if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) {
                return { ok: false, error: 'Koordinat tanda tangan wajib bernilai 0 sampai 1.' };
            }
            out.push([Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]);
        }
        if (out.length > 0) clean.push(out);
    }
    if (totalPts < 2) return { ok: false, error: 'Tanda tangan terlalu pendek (minimal 2 titik).' };
    return { ok: true, strokes: clean, points: totalPts };
}

function ptWitaParts(ts = Date.now()) {
    const d = new Date(Number(ts) + 8 * 3600000);
    const pad = (n) => String(n).padStart(2, '0');
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    const hh = d.getUTCHours();
    const mm = d.getUTCMinutes();
    const romans = ['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'];
    return {
        ymd: `${y}-${pad(m)}-${pad(day)}`,
        hm: `${pad(hh)}:${pad(mm)}`,
        monthRoman: romans[m - 1] || 'XII',
        year: y,
        monthKey: `${y}-${pad(m)}`,
        hour: hh,
        minute: mm
    };
}

function ptFormatLetterNo(seq, codeType = 'HRD', ts = Date.now()) {
    const w = ptWitaParts(ts);
    return `${String(Math.max(1, seq)).padStart(3, '0')}/${codeType}/ALTA/${w.monthRoman}/${w.year}`;
}

function ptPublicEmployee(emp, teamsMap = {}, jobsMap = {}) {
    if (!emp) return null;
    const team = teamsMap[emp.teamId] || null;
    const job = jobsMap[emp.jobId] || null;
    return {
        memberCode: emp.memberCode,
        nickname: emp.nickname,
        nikFiktif: emp.nikFiktif || '',
        roleStatus: emp.roleStatus || 'Karyawan Tetap',
        companyTitle: emp.companyTitle || (job ? job.name : 'Staff'),
        jobId: emp.jobId || 'staff',
        jobLevel: job ? job.level : (emp.jobLevel || 2),
        jobIcon: job ? job.badgeIcon : '🛠️',
        jobColor: job ? job.badgeColor : '#94a3b8',
        teamId: emp.teamId || '',
        teamName: team ? team.name : '',
        teamColor: team ? team.colorTag : '#64748b',
        isTeamLead: Boolean(team && team.leadMemberCode && team.leadMemberCode === emp.memberCode),
        spCount: Math.max(0, parseInt(emp.spCount, 10) || 0),
        streak: Math.max(0, parseInt(emp.streak, 10) || 0),
        attendanceDays: Math.max(0, parseInt(emp.attendanceDays, 10) || 0),
        missionsDone: Math.max(0, parseInt(emp.missionsDone, 10) || 0),
        projectsDone: Math.max(0, parseInt(emp.projectsDone, 10) || 0),
        recruitAccCount: Math.max(0, parseInt(emp.recruitAccCount, 10) || 0),
        bestCount: Math.max(0, parseInt(emp.bestCount, 10) || 0),
        status: emp.status || 'active',
        joinedAt: emp.joinedAt || '',
        frameId: PT_ALLOWED_FRAMES.includes(emp.frameId || '') ? (emp.frameId || '') : '',
        studioTitle: PT_ALLOWED_STUDIO_TITLES.includes(emp.studioTitle || '') ? (emp.studioTitle || '') : '',
        soundTickets: Math.max(0, Math.min(3, parseInt(emp.soundTickets, 10) || 0)),
        probationEndAt: Math.max(0, Number(emp.probationEndAt) || 0),
        probationTargetMissions: Math.max(0, parseInt(emp.probationTargetMissions, 10) || 0),
        kpiScore: Math.max(0, (emp.attendanceDays || 0) * 5 + (emp.missionsDone || 0) * 15 + (emp.projectsDone || 0) * 25 + (emp.recruitAccCount || 0) * 30 - (emp.spCount || 0) * 20)
    };
}

function ptBuildPublicRecruitment(meta, now = Date.now()) {
    const r = meta && meta.recruitment;
    if (!r || !r.active || (Number(r.expiresAt) || 0) <= now) {
        return { active: false, waveId: '' };
    }
    return {
        active: true,
        waveId: String(r.waveId || ''),
        positionTitle: String(r.positionTitle || 'Staff Studio'),
        teamId: String(r.teamId || ''),
        salaryOfferGold: Math.max(0, parseInt(r.salaryOfferGold, 10) || 0),
        roomCode: String(r.roomCode || ''),
        bossNote: String(r.bossNote || ''),
        expiresAt: Number(r.expiresAt) || 0
    };
}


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
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Master-Token, X-Vault-Key, X-Alta-Account-Id, X-GitHub-Token, X-Drive-Ledger-Id',
    'Access-Control-Expose-Headers': 'X-Alta-Catalog-Version, X-Alta-Ecosystem-Version, X-Alta-Cache, X-Alta-Zero-KV',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': `public, max-age=${PRESENCE_CACHE_MAX_AGE_SEC}`,
    'X-Alta-Zero-KV': 'true'
};

const CACHEABLE_CATALOG_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Master-Token, X-Vault-Key, X-Alta-Account-Id, X-GitHub-Token, X-Drive-Ledger-Id',
    'Access-Control-Expose-Headers': 'X-Alta-Catalog-Version, X-Alta-Ecosystem-Version, X-Alta-Cache, X-Alta-Zero-KV',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': `public, max-age=${CATALOG_EDGE_CACHE_MAX_AGE_SEC}`,
    'X-Alta-Zero-KV': 'true'
};

const CACHEABLE_ECOSYSTEM_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Master-Token, X-Vault-Key, X-Alta-Account-Id, X-GitHub-Token, X-Drive-Ledger-Id',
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
                if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(putP);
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
        ops.push(cache.delete(getHybridCacheReq(key)).catch(() => false));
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

function isValidAccountId(id) {
    return /^ALTA-[A-Z0-9]{4,16}$/.test(id);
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
    const hdr = request.headers.get('X-Master-Token') || '';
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

const DEFAULT_CUSTOMIZATION_AVATARS = [
    { id: 'AV_SWORD', icon: '⚔️', label: 'Pedang', enabled: true, priceOverride: null, minRank: '' },
    { id: 'AV_SHIELD', icon: '🛡️', label: 'Perisai', enabled: true, priceOverride: null, minRank: '' },
    { id: 'AV_MAGE', icon: '🧙', label: 'Penyihir', enabled: true, priceOverride: null, minRank: '' },
    { id: 'AV_ARCHER', icon: '🏹', label: 'Pemanah', enabled: true, priceOverride: null, minRank: '' },
    { id: 'AV_WAND', icon: '🪄', label: 'Tongkat', enabled: true, priceOverride: null, minRank: '' },
    { id: 'AV_CROWN', icon: '👑', label: 'Mahkota', enabled: true, priceOverride: 750, minRank: 'D' },
    { id: 'AV_FIRE', icon: '🔥', label: 'Api', enabled: true, priceOverride: null, minRank: '' },
    { id: 'AV_ICE', icon: '❄️', label: 'Es', enabled: true, priceOverride: null, minRank: '' },
    { id: 'AV_BOLT', icon: '⚡', label: 'Petir', enabled: true, priceOverride: null, minRank: '' },
    { id: 'AV_DRAGON', icon: '🐉', label: 'Naga', enabled: true, priceOverride: 1000, minRank: 'C' },
    { id: 'AV_MOON', icon: '🌙', label: 'Bulan', enabled: true, priceOverride: null, minRank: '' },
    { id: 'AV_SUN', icon: '☀️', label: 'Mentari', enabled: true, priceOverride: 600, minRank: 'E' }
];

function createDefaultCustomizationBaseline(now = Date.now()) {
    return {
        schemaVersion: 1,
        version: '2026.12.18-v2.7',
        updatedAt: now,
        updatedAtWita: formatWitaDateTime(now),
        prices: { name: 500, age: 250, title: 400, job: 1000, avatarDefault: 300 },
        toggles: { name: true, age: true, title: true, job: true, avatar: true, skins: true, canonSingleJobLock: true },
        rules: { maxNameLen: 28, maxTitleLen: 40, minAge: 1, maxAge: 9999, cooldownSeconds: 10, blockedWords: ['admin', 'moderator', 'system', 'owner', 'gm'] },
        avatars: DEFAULT_CUSTOMIZATION_AVATARS.map(a => ({ ...a })),
        skins: []
    };
}

function sanitizeCustomizationImageUrl(raw) {
    const val = String(raw || '').trim();
    if (!val) return '';
    if (val.length > 500) return '';
    try {
        const u = new URL(val);
        if (u.protocol !== 'https:') return '';
        return u.href;
    } catch (_) {
        return '';
    }
}

function sanitizeCustomizationPreviewStyle(raw) {
    const val = String(raw || '').trim();
    if (!val) return '';
    if (/url\s*\(|expression\s*\(|@import|javascript:|data:|<|>|"/i.test(val)) return '';
    return val.slice(0, 240);
}

// ============================================================================
// KUNCI MASTER ALTA — VALIDATOR ALLOWLIST ZERO-DEPENDENCY (PARITAS ./js/alta-fx-guard.js)
// Fail-closed tokenizer/state-machine untuk Cloudflare Workers (tanpa DOMParser).
// ============================================================================
const ALTA_FX_MAX_HTML_BYTES = 4096;
const ALTA_FX_MAX_CSS_BYTES = 4096;
const ALTA_FX_MAX_NODES = 30;
const ALTA_FX_MAX_DEPTH = 6;
const ALTA_FX_MAX_KEYFRAMES = 10;

const ALTA_FX_ALLOWED_HTML_TAGS = Object.freeze({
    div: 'div', span: 'span', i: 'i', svg: 'svg', g: 'g', path: 'path',
    circle: 'circle', ellipse: 'ellipse', rect: 'rect', polygon: 'polygon',
    polyline: 'polyline', line: 'line', defs: 'defs',
    lineargradient: 'linearGradient', radialgradient: 'radialGradient', stop: 'stop'
});
const ALTA_FX_VOID_SELF_CLOSE_SVG = new Set([
    'path', 'circle', 'ellipse', 'rect', 'polygon', 'polyline', 'line', 'stop'
]);
const ALTA_FX_ALLOWED_ATTRS = Object.freeze({
    class: 'class', viewbox: 'viewBox', xmlns: 'xmlns', fill: 'fill', stroke: 'stroke',
    'stroke-width': 'stroke-width', 'stroke-linecap': 'stroke-linecap',
    'stroke-linejoin': 'stroke-linejoin', 'stroke-dasharray': 'stroke-dasharray',
    d: 'd', cx: 'cx', cy: 'cy', r: 'r', rx: 'rx', ry: 'ry',
    x: 'x', y: 'y', x1: 'x1', y1: 'y1', x2: 'x2', y2: 'y2',
    width: 'width', height: 'height', points: 'points', offset: 'offset',
    'stop-color': 'stop-color', 'stop-opacity': 'stop-opacity', opacity: 'opacity',
    transform: 'transform', gradientunits: 'gradientUnits',
    gradienttransform: 'gradientTransform', 'aria-hidden': 'aria-hidden',
    'data-fx': 'data-fx', style: 'style'
});
const ALTA_FX_ALLOWED_CSS_PROPS = new Set([
    'position', 'inset', 'top', 'right', 'bottom', 'left',
    'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
    'display', 'background', 'background-color', 'background-image',
    'border', 'border-top', 'border-right', 'border-bottom', 'border-left',
    'border-width', 'border-style', 'border-color', 'border-radius',
    'box-shadow', 'text-shadow', 'filter', 'backdrop-filter',
    'transform', 'transform-origin', 'opacity', 'clip-path', 'mix-blend-mode',
    'animation', 'animation-name', 'animation-duration', 'animation-timing-function',
    'animation-delay', 'animation-iteration-count', 'animation-direction',
    'animation-fill-mode', 'animation-play-state',
    'transition', 'transition-property', 'transition-duration',
    'transition-timing-function', 'transition-delay',
    'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'pointer-events', 'z-index', 'content', 'color', 'will-change', 'box-sizing',
    'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-dashoffset',
    'stroke-linecap', 'stroke-linejoin'
]);
const ALTA_FX_FORBIDDEN_VALUE_PATTERNS = [
    { rule: 'FORBIDDEN_URL_FUNC', re: /\burl\s*\(/i, msg: 'Fungsi url() dilarang.' },
    { rule: 'FORBIDDEN_JAVASCRIPT', re: /javascript\s*:/i, msg: 'Skema javascript: dilarang.' },
    { rule: 'FORBIDDEN_VBSCRIPT', re: /vbscript\s*:/i, msg: 'Skema vbscript: dilarang.' },
    { rule: 'FORBIDDEN_DATA_URI', re: /data\s*:/i, msg: 'Skema data: dilarang.' },
    { rule: 'FORBIDDEN_EXPRESSION', re: /expression\s*\(/i, msg: 'expression() dilarang.' },
    { rule: 'FORBIDDEN_BEHAVIOR', re: /behavior\s*:/i, msg: 'behavior: dilarang.' },
    { rule: 'FORBIDDEN_MOZ_BINDING', re: /-moz-binding/i, msg: '-moz-binding dilarang.' }
];
const ALTA_FX_GRADIENT_FUNC_RE = /^(?:(?:repeating-)?(?:linear|radial|conic)-gradient\s*\(|none$|transparent$)/i;
const ALTA_FX_CONTROL_CHAR_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;

function altaFxUtf8BytesLen(str) {
    return new TextEncoder().encode(String(str || '')).length;
}
function altaFxSafeScopeId(skinId) {
    const clean = String(skinId || 'SKIN').toUpperCase().replace(/[^A-Z0-9_-]/g, '_').replace(/^_+|_+$/g, '');
    return (clean || 'SKIN').slice(0, 48);
}
function altaFxEscapeAttr(val) {
    return String(val).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function altaFxEscapeText(val) {
    return String(val).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function altaFxPushErr(errors, part, rule, message, snippet) {
    if (errors.length < 30) {
        errors.push({
            part: String(part || 'unknown'),
            rule: String(rule || 'POLICY'),
            message: String(message || 'Melanggar kebijakan Kunci Master ALTA.'),
            snippet: String(snippet || '').slice(0, 80)
        });
    }
}
function altaFxHasObfuscatedEntity(str) {
    if (!str.includes('&')) return false;
    const entities = str.match(/&[^;\s]*;?/g) || [];
    for (let i = 0; i < entities.length; i++) {
        const ent = entities[i];
        if (ent.startsWith('&#')) return true;
        if (!['&amp;', '&lt;', '&gt;', '&quot;'].includes(ent.toLowerCase())) {
            if (/^&[a-z0-9#]+;?$/i.test(ent)) return true;
        }
    }
    return false;
}
function altaFxSplitDecls(declStr) {
    const out = [];
    let cur = '';
    let paren = 0;
    let quote = '';
    for (let i = 0; i < declStr.length; i++) {
        const ch = declStr[i];
        if (quote) { cur += ch; if (ch === quote) quote = ''; continue; }
        if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
        if (ch === '(') { paren++; cur += ch; continue; }
        if (ch === ')') {
            paren--;
            if (paren < 0) return { ok: false, error: 'Tanda kurung ")" tidak seimbang.' };
            cur += ch;
            continue;
        }
        if (ch === ';' && paren === 0) {
            const t = cur.trim();
            if (t) out.push(t);
            cur = '';
            continue;
        }
        cur += ch;
    }
    if (quote) return { ok: false, error: 'Tanda kutip CSS tidak tertutup.' };
    if (paren !== 0) return { ok: false, error: 'Tanda kurung CSS tidak tertutup.' };
    const tail = cur.trim();
    if (tail) out.push(tail);
    return { ok: true, items: out };
}
function altaFxValidateCssDecls(declStr, keyframeMap, errors, partLabel) {
    const splitRes = altaFxSplitDecls(declStr);
    if (!splitRes.ok) {
        altaFxPushErr(errors, partLabel, 'CSS_SYNTAX', splitRes.error, declStr);
        return '';
    }
    const safeDecls = [];
    for (let i = 0; i < splitRes.items.length; i++) {
        const rawDecl = splitRes.items[i];
        const colonIdx = rawDecl.indexOf(':');
        if (colonIdx <= 0) {
            altaFxPushErr(errors, partLabel, 'CSS_SYNTAX', 'Deklarasi CSS tidak valid (harus property: value).', rawDecl);
            continue;
        }
        const prop = rawDecl.slice(0, colonIdx).trim().toLowerCase();
        let val = rawDecl.slice(colonIdx + 1).trim();
        if (!/^[a-z-]+$/.test(prop)) {
            altaFxPushErr(errors, partLabel, 'CSS_PROP_INVALID', `Nama properti CSS tidak valid: "${prop}".`, rawDecl);
            continue;
        }
        if (!ALTA_FX_ALLOWED_CSS_PROPS.has(prop)) {
            altaFxPushErr(errors, partLabel, 'CSS_PROP_DENIED', `Properti CSS "${prop}" tidak masuk allowlist.`, rawDecl);
            continue;
        }
        if (!val) {
            altaFxPushErr(errors, partLabel, 'CSS_VALUE_EMPTY', `Nilai properti "${prop}" kosong.`, rawDecl);
            continue;
        }
        let denied = false;
        for (let p = 0; p < ALTA_FX_FORBIDDEN_VALUE_PATTERNS.length; p++) {
            const pat = ALTA_FX_FORBIDDEN_VALUE_PATTERNS[p];
            if (pat.re.test(val)) {
                altaFxPushErr(errors, partLabel, pat.rule, pat.msg, rawDecl);
                denied = true;
                break;
            }
        }
        if (denied) continue;
        if (prop === 'position') {
            const lv = val.toLowerCase();
            if (lv !== 'relative' && lv !== 'absolute') {
                altaFxPushErr(errors, partLabel, 'CSS_POSITION_DENIED', `position: "${val}" dilarang (hanya relative/absolute).`, rawDecl);
                continue;
            }
            val = lv;
        } else if (prop === 'z-index') {
            if (!/^-?\d+$/.test(val)) {
                altaFxPushErr(errors, partLabel, 'CSS_ZINDEX_DENIED', 'z-index wajib bilangan bulat.', rawDecl);
                continue;
            }
            const z = parseInt(val, 10);
            if (z < -1 || z > 5) {
                altaFxPushErr(errors, partLabel, 'CSS_ZINDEX_RANGE', `z-index ${z} di luar batas aman (-1 hingga 5).`, rawDecl);
                continue;
            }
        } else if (prop === 'background-image') {
            if (!ALTA_FX_GRADIENT_FUNC_RE.test(val)) {
                altaFxPushErr(errors, partLabel, 'CSS_BG_IMAGE_DENIED', 'background-image hanya mengizinkan fungsi gradient atau none.', rawDecl);
                continue;
            }
        } else if (prop === 'content') {
            if (!/^(?:none|normal|""|''|"[^"()\\]{0,24}"|'[^'()\\]{0,24}')$/i.test(val)) {
                altaFxPushErr(errors, partLabel, 'CSS_CONTENT_DENIED', 'content: dengan fungsi atau teks panjang dilarang.', rawDecl);
                continue;
            }
        } else if (prop === 'pointer-events') {
            if (val.toLowerCase() !== 'none') {
                altaFxPushErr(errors, partLabel, 'CSS_POINTER_DENIED', 'pointer-events wajib bernilai none.', rawDecl);
                continue;
            }
            val = 'none';
        } else if (prop === 'animation-name') {
            const parts = val.split(',').map(s => s.trim()).filter(Boolean);
            const mapped = parts.map(nm => {
                if (nm.toLowerCase() === 'none') return 'none';
                if (keyframeMap && keyframeMap[nm]) return keyframeMap[nm];
                altaFxPushErr(errors, partLabel, 'CSS_KEYFRAME_UNKNOWN', `@keyframes "${nm}" tidak didefinisikan dalam skin ini.`, rawDecl);
                return null;
            });
            if (mapped.some(x => x === null)) continue;
            val = mapped.join(', ');
        } else if (prop === 'animation') {
            if (keyframeMap) {
                val = val.replace(/\b([a-zA-Z_-][a-zA-Z0-9_-]*)\b/g, (m) => (keyframeMap[m] ? keyframeMap[m] : m));
            }
        }
        if (val.includes('{') || val.includes('}') || val.includes('<') || val.includes('>')) {
            altaFxPushErr(errors, partLabel, 'CSS_VALUE_INJECTION', 'Karakter berbahaya terdeteksi pada nilai CSS.', rawDecl);
            continue;
        }
        safeDecls.push(`${prop}: ${val}`);
    }
    return safeDecls.join('; ');
}
function altaFxValidateAndScopeCss(rawCss, scopeId, errors) {
    const css = String(rawCss || '');
    const bytes = altaFxUtf8BytesLen(css);
    if (bytes > ALTA_FX_MAX_CSS_BYTES) {
        altaFxPushErr(errors, 'css', 'CSS_SIZE_LIMIT', `Ukuran customCss (${bytes} B) melebihi batas ${ALTA_FX_MAX_CSS_BYTES} B.`, css.slice(0, 60));
        return { scopedCss: '', keyframes: 0, bytes };
    }
    if (!css.trim()) return { scopedCss: '', keyframes: 0, bytes };
    if (ALTA_FX_CONTROL_CHAR_RE.test(css)) {
        altaFxPushErr(errors, 'css', 'CSS_CONTROL_CHAR', 'Null byte atau karakter kontrol dilarang di CSS.', '');
        return { scopedCss: '', keyframes: 0, bytes };
    }
    if (css.includes('\\')) {
        altaFxPushErr(errors, 'css', 'CSS_ESCAPE_DENIED', 'Karakter escape backslash (\\) dilarang di CSS.', css);
        return { scopedCss: '', keyframes: 0, bytes };
    }
    if (/\/\*[\s\S]*?\*\//.test(css) || css.includes('/*') || css.includes('*/')) {
        altaFxPushErr(errors, 'css', 'CSS_COMMENT_DENIED', 'Komentar CSS (/* */) dilarang agar parsing tetap ketat.', css);
        return { scopedCss: '', keyframes: 0, bytes };
    }
    if (/@\s*(?:import|charset|font-face|namespace|supports|media|page|document|layer|container)/i.test(css)) {
        altaFxPushErr(errors, 'css', 'CSS_ATRULE_DENIED', 'At-rule (@import, @charset, @font-face, dll.) dilarang.', css);
        return { scopedCss: '', keyframes: 0, bytes };
    }
    if (/\b(?:expression\s*\(|behavior\s*:|-moz-binding|javascript\s*:|vbscript\s*:|data\s*:|url\s*\()/i.test(css)) {
        altaFxPushErr(errors, 'css', 'CSS_FORBIDDEN_TOKEN', 'Token berbahaya (url/expression/javascript/data/behavior) ditemukan di CSS.', css);
        return { scopedCss: '', keyframes: 0, bytes };
    }
    const blocks = [];
    let i = 0;
    const n = css.length;
    while (i < n) {
        while (i < n && /\s/.test(css[i])) i++;
        if (i >= n) break;
        const openIdx = css.indexOf('{', i);
        if (openIdx === -1) {
            altaFxPushErr(errors, 'css', 'CSS_BRACE_UNCLOSED', 'Struktur blok CSS tidak valid.', css.slice(i, i + 60));
            break;
        }
        const header = css.slice(i, openIdx).trim();
        if (!header) { altaFxPushErr(errors, 'css', 'CSS_SELECTOR_EMPTY', 'Selector CSS kosong.', ''); break; }
        if (header.includes('}')) { altaFxPushErr(errors, 'css', 'CSS_BRACE_MISMATCH', 'Kurung kurawal penutup "}" tidak seimbang.', header); break; }
        let depth = 1;
        let j = openIdx + 1;
        while (j < n && depth > 0) {
            if (css[j] === '{') depth++;
            else if (css[j] === '}') depth--;
            j++;
        }
        if (depth !== 0) { altaFxPushErr(errors, 'css', 'CSS_BRACE_UNCLOSED', 'Blok CSS tidak tertutup dengan "}".', header); break; }
        blocks.push({ header, body: css.slice(openIdx + 1, j - 1).trim() });
        i = j;
    }
    const keyframeMap = Object.create(null);
    const keyframeBlocks = [];
    const ruleBlocks = [];
    let keyframesCount = 0;
    const kfPrefix = `kf-${scopeId}-`;
    for (let b = 0; b < blocks.length; b++) {
        const blk = blocks[b];
        if (blk.header.startsWith('@')) {
            const m = blk.header.match(/^@keyframes\s+([a-zA-Z_-][a-zA-Z0-9_-]*)$/i);
            if (!m) { altaFxPushErr(errors, 'css', 'CSS_ATRULE_DENIED', `At-rule "${blk.header}" dilarang.`, blk.header); continue; }
            keyframesCount++;
            if (keyframesCount > ALTA_FX_MAX_KEYFRAMES) {
                altaFxPushErr(errors, 'css', 'CSS_KEYFRAMES_LIMIT', `Jumlah @keyframes melebihi batas maks ${ALTA_FX_MAX_KEYFRAMES}.`, blk.header);
                continue;
            }
            const origName = m[1];
            keyframeMap[origName] = origName.startsWith(kfPrefix) ? origName : `${kfPrefix}${origName}`;
            keyframeBlocks.push({ origName, scopedName: keyframeMap[origName], body: blk.body });
        } else {
            ruleBlocks.push(blk);
        }
    }
    const scopedOut = [];
    const scopePrefix = `.fx-${scopeId}`;
    for (let k = 0; k < keyframeBlocks.length; k++) {
        const kf = keyframeBlocks[k];
        const inner = [];
        let p = 0;
        while (p < kf.body.length) {
            while (p < kf.body.length && /\s/.test(kf.body[p])) p++;
            if (p >= kf.body.length) break;
            const ob = kf.body.indexOf('{', p);
            const cb = ob === -1 ? -1 : kf.body.indexOf('}', ob + 1);
            if (ob === -1 || cb === -1) {
                altaFxPushErr(errors, 'css', 'CSS_KEYFRAME_SYNTAX', 'Step @keyframes tidak valid.', kf.body.slice(p, p + 60));
                break;
            }
            const stepSel = kf.body.slice(p, ob).trim();
            if (!/^(?:(?:from|to|\d{1,3}(?:\.\d+)?%)(?:\s*,\s*(?:from|to|\d{1,3}(?:\.\d+)?%))*)$/i.test(stepSel)) {
                altaFxPushErr(errors, 'css', 'CSS_KEYFRAME_STEP', `Selector step @keyframes tidak valid: "${stepSel}".`, stepSel);
                p = cb + 1;
                continue;
            }
            const safeStep = altaFxValidateCssDecls(kf.body.slice(ob + 1, cb).trim(), null, errors, 'css');
            if (safeStep) inner.push(`  ${stepSel} { ${safeStep}; }`);
            p = cb + 1;
        }
        if (inner.length > 0) scopedOut.push(`@keyframes ${kf.scopedName} {\n${inner.join('\n')}\n}`);
    }
    for (let r = 0; r < ruleBlocks.length; r++) {
        const rb = ruleBlocks[r];
        if (rb.body.includes('{') || rb.body.includes('}')) {
            altaFxPushErr(errors, 'css', 'CSS_NESTING_DENIED', 'Nesting CSS tidak didukung.', rb.header);
            continue;
        }
        const rawSelectors = rb.header.split(',').map(s => s.trim()).filter(Boolean);
        const scopedSels = [];
        for (let s = 0; s < rawSelectors.length; s++) {
            const sel = rawSelectors[s];
            if (/(?:^|[\s>+~])(?:html|body|:root|:host|script|iframe|style)(?:$|[\s>+~.:#\[])/i.test(sel)) {
                altaFxPushErr(errors, 'css', 'CSS_SELECTOR_DENIED', `Selector global "${sel}" dilarang.`, sel);
                continue;
            }
            if (/[<>;"'\\]|url\s*\(/i.test(sel)) {
                altaFxPushErr(errors, 'css', 'CSS_SELECTOR_INVALID', `Selector "${sel}" mengandung karakter dilarang.`, sel);
                continue;
            }
            if (!/^[a-zA-Z0-9\s._\->+~:*(),=^$|"\[\]]+$/.test(sel) || sel.includes('(')) {
                altaFxPushErr(errors, 'css', 'CSS_SELECTOR_INVALID', `Format selector "${sel}" tidak diizinkan.`, sel);
                continue;
            }
            if (sel === scopePrefix || sel.startsWith(`${scopePrefix} `) || sel.startsWith(`${scopePrefix}:`) || sel.startsWith(`${scopePrefix}.`)) {
                scopedSels.push(sel);
            } else {
                scopedSels.push(`${scopePrefix} ${sel}`);
            }
        }
        if (!scopedSels.length) continue;
        const safeBody = altaFxValidateCssDecls(rb.body, keyframeMap, errors, 'css');
        if (safeBody) scopedOut.push(`${scopedSels.join(', ')} { ${safeBody}; }`);
    }
    return { scopedCss: scopedOut.join('\n'), keyframes: keyframesCount, bytes };
}
function altaFxValidateAndSanitizeHtml(rawHtml, errors) {
    const html = String(rawHtml || '');
    const bytes = altaFxUtf8BytesLen(html);
    if (bytes > ALTA_FX_MAX_HTML_BYTES) {
        altaFxPushErr(errors, 'html', 'HTML_SIZE_LIMIT', `Ukuran customHtml (${bytes} B) melebihi batas ${ALTA_FX_MAX_HTML_BYTES} B.`, html.slice(0, 60));
        return { sanitizedHtml: '', nodes: 0, maxDepth: 0, bytes };
    }
    if (!html.trim()) return { sanitizedHtml: '', nodes: 0, maxDepth: 0, bytes };
    if (ALTA_FX_CONTROL_CHAR_RE.test(html)) {
        altaFxPushErr(errors, 'html', 'HTML_CONTROL_CHAR', 'Null byte atau karakter kontrol dilarang di HTML.', '');
        return { sanitizedHtml: '', nodes: 0, maxDepth: 0, bytes };
    }
    if (html.includes('<!--') || html.includes('-->')) {
        altaFxPushErr(errors, 'html', 'HTML_COMMENT_DENIED', 'HTML comment (<!-- -->) dilarang.', '<!-- -->');
        return { sanitizedHtml: '', nodes: 0, maxDepth: 0, bytes };
    }
    if (/<!\[CDATA\[|<!doctype|<\?/i.test(html)) {
        altaFxPushErr(errors, 'html', 'HTML_DIRECTIVE_DENIED', 'Deklarasi <!DOCTYPE>, CDATA, atau <? ?> dilarang.', html.slice(0, 40));
        return { sanitizedHtml: '', nodes: 0, maxDepth: 0, bytes };
    }
    if (altaFxHasObfuscatedEntity(html)) {
        altaFxPushErr(errors, 'html', 'HTML_ENTITY_OBFUSCATION', 'Encoding entity HTML (&#... / entity khusus) dilarang.', html.slice(0, 60));
        return { sanitizedHtml: '', nodes: 0, maxDepth: 0, bytes };
    }
    const out = [];
    const stack = [];
    let nodes = 0;
    let maxDepth = 0;
    let i = 0;
    const n = html.length;
    while (i < n) {
        const lt = html.indexOf('<', i);
        if (lt === -1) {
            const txt = html.slice(i);
            if (txt.trim()) {
                if (/javascript\s*:|vbscript\s*:|data\s*:/i.test(txt)) {
                    altaFxPushErr(errors, 'html', 'HTML_TEXT_DANGEROUS', 'Teks mengandung skema berbahaya.', txt);
                }
                out.push(altaFxEscapeText(txt));
            }
            break;
        }
        if (lt > i) {
            const txt = html.slice(i, lt);
            if (txt.trim()) {
                if (/javascript\s*:|vbscript\s*:|data\s*:/i.test(txt)) {
                    altaFxPushErr(errors, 'html', 'HTML_TEXT_DANGEROUS', 'Teks mengandung skema berbahaya.', txt);
                }
                out.push(altaFxEscapeText(txt));
            }
        }
        if (lt + 1 >= n) {
            altaFxPushErr(errors, 'html', 'HTML_TAG_INCOMPLETE', 'Tag "<" tidak selesai.', html.slice(lt));
            break;
        }
        if (html[lt + 1] === '/') {
            const gt = html.indexOf('>', lt + 2);
            if (gt === -1) { altaFxPushErr(errors, 'html', 'HTML_TAG_UNCLOSED', 'Tag penutup tidak memiliki ">".', html.slice(lt, lt + 40)); break; }
            const rawClose = html.slice(lt + 2, gt).trim();
            const closeKey = rawClose.toLowerCase();
            if (!/^[a-zA-Z][a-zA-Z0-9]*$/.test(rawClose)) {
                altaFxPushErr(errors, 'html', 'HTML_CLOSE_INVALID', `Tag penutup tidak valid: </${rawClose}>.`, html.slice(lt, gt + 1));
                i = gt + 1;
                continue;
            }
            const canonClose = ALTA_FX_ALLOWED_HTML_TAGS[closeKey];
            if (!canonClose) {
                altaFxPushErr(errors, 'html', 'HTML_TAG_DENIED', `Tag <${rawClose}> tidak masuk allowlist.`, html.slice(lt, gt + 1));
                i = gt + 1;
                continue;
            }
            if (!stack.length || stack[stack.length - 1] !== canonClose) {
                altaFxPushErr(errors, 'html', 'HTML_TAG_MISMATCH', `Tag penutup </${canonClose}> tidak cocok dengan tag terbuka.`, html.slice(lt, gt + 1));
                i = gt + 1;
                continue;
            }
            stack.pop();
            out.push(`</${canonClose}>`);
            i = gt + 1;
            continue;
        }
        let j = lt + 1;
        while (j < n && /[a-zA-Z0-9-]/.test(html[j])) j++;
        const rawTag = html.slice(lt + 1, j);
        if (!rawTag) {
            altaFxPushErr(errors, 'html', 'HTML_TAG_INVALID', 'Karakter "<" tidak diikuti nama tag yang valid.', html.slice(lt, lt + 25));
            break;
        }
        const canonTag = ALTA_FX_ALLOWED_HTML_TAGS[rawTag.toLowerCase()];
        if (!canonTag) {
            altaFxPushErr(errors, 'html', 'HTML_TAG_DENIED', `Tag <${rawTag}> dilarang oleh Kunci Master ALTA.`, html.slice(lt, Math.min(n, lt + 40)));
            const skipGt = html.indexOf('>', j);
            if (skipGt === -1) break;
            i = skipGt + 1;
            continue;
        }
        nodes++;
        if (nodes > ALTA_FX_MAX_NODES) {
            altaFxPushErr(errors, 'html', 'HTML_NODES_LIMIT', `Jumlah elemen DOM (${nodes}) melebihi batas maks ${ALTA_FX_MAX_NODES}.`, `<${rawTag}>`);
            break;
        }
        const seenAttrs = new Set();
        const safeAttrs = [];
        let selfClosing = false;
        let tagClosed = false;
        while (j < n) {
            while (j < n && /\s/.test(html[j])) j++;
            if (j >= n) break;
            if (html[j] === '>') { tagClosed = true; j++; break; }
            if (html[j] === '/' && html[j + 1] === '>') { selfClosing = true; tagClosed = true; j += 2; break; }
            const nameStart = j;
            while (j < n && /[a-zA-Z0-9_:-]/.test(html[j])) j++;
            const rawAttr = html.slice(nameStart, j);
            if (!rawAttr) {
                altaFxPushErr(errors, 'html', 'HTML_ATTR_INVALID', `Sintaks atribut tidak valid di tag <${canonTag}>.`, html.slice(nameStart, nameStart + 30));
                tagClosed = false;
                break;
            }
            const attrKey = rawAttr.toLowerCase();
            if (attrKey.startsWith('on')) {
                altaFxPushErr(errors, 'html', 'HTML_EVENT_HANDLER_DENIED', `Atribut event handler "${rawAttr}" dilarang.`, rawAttr);
            } else if (['href', 'xlink:href', 'src', 'srcdoc', 'formaction', 'id'].includes(attrKey)) {
                altaFxPushErr(errors, 'html', 'HTML_ATTR_DENIED', `Atribut "${rawAttr}" dilarang oleh Kunci Master ALTA.`, rawAttr);
            } else if (!ALTA_FX_ALLOWED_ATTRS[attrKey]) {
                altaFxPushErr(errors, 'html', 'HTML_ATTR_DENIED', `Atribut "${rawAttr}" tidak masuk allowlist.`, rawAttr);
            }
            if (seenAttrs.has(attrKey)) {
                altaFxPushErr(errors, 'html', 'HTML_ATTR_DUP', `Atribut ganda "${rawAttr}" dilarang.`, rawAttr);
            }
            seenAttrs.add(attrKey);
            while (j < n && /\s/.test(html[j])) j++;
            if (html[j] !== '=') {
                altaFxPushErr(errors, 'html', 'HTML_ATTR_VALUE_MISSING', `Atribut "${rawAttr}" wajib memiliki nilai bertanda kutip.`, rawAttr);
                continue;
            }
            j++;
            while (j < n && /\s/.test(html[j])) j++;
            let attrVal = '';
            const q = html[j];
            if (q === '"' || q === "'") {
                j++;
                const valEnd = html.indexOf(q, j);
                if (valEnd === -1) {
                    altaFxPushErr(errors, 'html', 'HTML_ATTR_UNCLOSED', `Nilai atribut "${rawAttr}" tidak memiliki penutup kutip.`, rawAttr);
                    break;
                }
                attrVal = html.slice(j, valEnd);
                j = valEnd + 1;
            } else {
                altaFxPushErr(errors, 'html', 'HTML_ATTR_UNQUOTED', `Atribut "${rawAttr}" wajib memakai tanda kutip.`, rawAttr);
                while (j < n && !/[\s/>]/.test(html[j])) j++;
                continue;
            }
            if (ALTA_FX_ALLOWED_ATTRS[attrKey]) {
                const canonAttr = ALTA_FX_ALLOWED_ATTRS[attrKey];
                if (ALTA_FX_CONTROL_CHAR_RE.test(attrVal)) {
                    altaFxPushErr(errors, 'html', 'HTML_ATTR_CONTROL_CHAR', `Karakter kontrol dilarang di atribut "${canonAttr}".`, attrVal);
                    continue;
                }
                if (canonAttr === 'style') {
                    const safeStyle = altaFxValidateCssDecls(attrVal, null, errors, 'html');
                    if (safeStyle) safeAttrs.push(`style="${altaFxEscapeAttr(safeStyle)}"`);
                } else if (canonAttr === 'xmlns') {
                    if (attrVal.trim() !== 'http://www.w3.org/2000/svg') {
                        altaFxPushErr(errors, 'html', 'HTML_XMLNS_DENIED', 'xmlns hanya mengizinkan http://www.w3.org/2000/svg.', attrVal);
                        continue;
                    }
                    safeAttrs.push('xmlns="http://www.w3.org/2000/svg"');
                } else if (canonAttr === 'class') {
                    if (!/^[a-zA-Z0-9_\-\s]{1,80}$/.test(attrVal)) {
                        altaFxPushErr(errors, 'html', 'HTML_CLASS_INVALID', 'Nilai class hanya boleh huruf, angka, spasi, _ dan -.', attrVal);
                        continue;
                    }
                    safeAttrs.push(`class="${altaFxEscapeAttr(attrVal.trim())}"`);
                } else {
                    let bad = false;
                    for (let p = 0; p < ALTA_FX_FORBIDDEN_VALUE_PATTERNS.length; p++) {
                        if (ALTA_FX_FORBIDDEN_VALUE_PATTERNS[p].re.test(attrVal)) {
                            altaFxPushErr(errors, 'html', ALTA_FX_FORBIDDEN_VALUE_PATTERNS[p].rule, `Atribut "${canonAttr}": ${ALTA_FX_FORBIDDEN_VALUE_PATTERNS[p].msg}`, attrVal);
                            bad = true;
                            break;
                        }
                    }
                    if (bad) continue;
                    if (/[<>]/.test(attrVal)) {
                        altaFxPushErr(errors, 'html', 'HTML_ATTR_INJECTION', `Atribut "${canonAttr}" tidak boleh mengandung < atau >.`, attrVal);
                        continue;
                    }
                    safeAttrs.push(`${canonAttr}="${altaFxEscapeAttr(attrVal)}"`);
                }
            }
        }
        if (!tagClosed) { altaFxPushErr(errors, 'html', 'HTML_TAG_UNCLOSED', `Tag <${canonTag}> tidak ditutup dengan ">".`, `<${canonTag}`); break; }
        if (selfClosing) {
            if (!ALTA_FX_VOID_SELF_CLOSE_SVG.has(canonTag) && canonTag !== 'div' && canonTag !== 'span' && canonTag !== 'i') {
                // allowed empty containers
            }
            const nextDepth = stack.length + 1;
            if (nextDepth > maxDepth) maxDepth = nextDepth;
            if (nextDepth > ALTA_FX_MAX_DEPTH) {
                altaFxPushErr(errors, 'html', 'HTML_DEPTH_LIMIT', `Kedalaman nesting (${nextDepth}) melebihi batas maks ${ALTA_FX_MAX_DEPTH}.`, `<${canonTag}/>`);
            }
            out.push(`<${canonTag}${safeAttrs.length ? ' ' + safeAttrs.join(' ') : ''}></${canonTag}>`);
        } else {
            stack.push(canonTag);
            if (stack.length > maxDepth) maxDepth = stack.length;
            if (stack.length > ALTA_FX_MAX_DEPTH) {
                altaFxPushErr(errors, 'html', 'HTML_DEPTH_LIMIT', `Kedalaman nesting (${stack.length}) melebihi batas maks ${ALTA_FX_MAX_DEPTH}.`, `<${canonTag}>`);
            }
            out.push(`<${canonTag}${safeAttrs.length ? ' ' + safeAttrs.join(' ') : ''}>`);
        }
        i = j;
    }
    if (stack.length > 0) {
        altaFxPushErr(errors, 'html', 'HTML_TAG_UNCLOSED', `Tag belum tertutup: ${stack.map(t => `<${t}>`).join(', ')}.`, stack[stack.length - 1]);
    }
    return { sanitizedHtml: out.join(''), nodes, maxDepth, bytes };
}
function altaValidateSkinFx(input, options = {}) {
    const src = (input && typeof input === 'object') ? input : {};
    const skinId = altaFxSafeScopeId(src.skinId || options.skinId || 'SKIN');
    const errors = [];
    const htmlRes = altaFxValidateAndSanitizeHtml(src.customHtml || '', errors);
    const cssRes = altaFxValidateAndScopeCss(src.customCss || '', skinId, errors);
    const ok = errors.length === 0;
    return {
        ok,
        skinId,
        sanitizedHtml: ok ? htmlRes.sanitizedHtml : '',
        scopedCss: ok ? cssRes.scopedCss : '',
        errors,
        stats: {
            bytes: htmlRes.bytes + cssRes.bytes,
            htmlBytes: htmlRes.bytes,
            cssBytes: cssRes.bytes,
            nodes: htmlRes.nodes,
            maxDepth: htmlRes.maxDepth,
            keyframes: cssRes.keyframes
        }
    };
}
async function altaComputeFxHashHex(skinId, sanitizedHtml, scopedCss) {
    const scopeId = altaFxSafeScopeId(skinId);
    return sha256Hex(`${scopeId}|${String(sanitizedHtml || '')}|${String(scopedCss || '')}`);
}

function sanitizeCustomizationSkinEntry(sk, idx = 0, now = Date.now(), allowedHosts = DEFAULT_GLB_ALLOWED_HOSTS, maxGlbMb = MAX_GLB_FILE_SIZE_MB) {
    if (!sk || typeof sk !== 'object') return null;
    const rawId = sanitizePlainText(sk.id || `SKIN_${now.toString(36)}_${idx}`, 48).toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
    if (!rawId) return null;
    const allowedRarities = ['Normal', 'Langka', 'Epik', 'Legendaris', 'Mitos'];
    const rawRarity = sanitizePlainText(sk.rarity || sk.tier || 'Epik', 20);
    const rarity = allowedRarities.includes(rawRarity) ? rawRarity : 'Epik';
    const priceRaw = sk.price !== undefined ? sk.price : sk.priceGold;
    const price = Math.floor(clampNumber(priceRaw, 0, 5000000, 0));
    const stockRaw = sk.stock !== undefined && sk.stock !== null && sk.stock !== '' ? Number(sk.stock) : -1;
    const stock = Number.isFinite(stockRaw) ? (stockRaw < 0 ? -1 : Math.floor(Math.min(1000000, stockRaw))) : -1;
    const allowedJobs = Array.isArray(sk.allowedJobs)
        ? Array.from(new Set(sk.allowedJobs.map(j => sanitizePlainText(j, 36)).filter(Boolean))).slice(0, 20)
        : [];
    const minRank = sanitizePlainText(String(sk.minRank || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), 8);
    const published = sk.published !== undefined ? Boolean(sk.published) : (sk.active !== false);
    const buffKeys = ['atkPct', 'defPct', 'agiPct', 'intPct', 'vitPct', 'lukPct', 'hpPct', 'mpPct', 'critPct'];
    const rawBuffs = (sk.buffs && typeof sk.buffs === 'object') ? sk.buffs : {};
    const buffs = {};
    buffKeys.forEach(bk => { buffs[bk] = Math.round(clampNumber(rawBuffs[bk], -50, 100, 0)); });
    const glbCheck = validateGlbModelUrl(sk.modelGlbUrl || sk.glbUrl || '', allowedHosts, sk.glbSizeMb || 0, maxGlbMb);
    const fxMode = String(sk.fxMode || 'preset').toLowerCase() === 'custom' ? 'custom' : 'preset';
    const fxHashRaw = String(sk.fxHash || '').trim().toLowerCase();
    const validFxHash = /^[0-9a-f]{64}$/.test(fxHashRaw) ? fxHashRaw : '';
    const sanitizedHtml = fxMode === 'custom' && typeof sk.sanitizedHtml === 'string' && altaFxUtf8BytesLen(sk.sanitizedHtml) <= ALTA_FX_MAX_HTML_BYTES * 2
        ? sk.sanitizedHtml : '';
    const scopedCss = fxMode === 'custom' && typeof sk.scopedCss === 'string' && altaFxUtf8BytesLen(sk.scopedCss) <= ALTA_FX_MAX_CSS_BYTES * 2
        ? sk.scopedCss : '';
    return {
        id: rawId,
        name: sanitizePlainText(sk.name || `Skin ${rawId}`, 48),
        description: sanitizePlainText(sk.description !== undefined ? sk.description : (sk.desc || ''), 200),
        price,
        rarity,
        previewStyle: sanitizeCustomizationPreviewStyle(sk.previewStyle || ''),
        imageUrl: sanitizeCustomizationImageUrl(sk.imageUrl || ''),
        allowedJobs,
        minRank,
        stock,
        published,
        icon: sanitizePlainText(sk.icon || '🧥', 12) || '🧥',
        accentColor: sanitizeHexColor(sk.accentColor, '#f5c542'),
        modelGlbUrl: glbCheck.ok ? glbCheck.url : '',
        glbSizeMb: glbCheck.ok ? glbCheck.sizeMb : 0,
        buffs,
        fxMode: (fxMode === 'custom' && validFxHash) ? 'custom' : 'preset',
        sanitizedHtml: (fxMode === 'custom' && validFxHash) ? sanitizedHtml : '',
        scopedCss: (fxMode === 'custom' && validFxHash) ? scopedCss : '',
        fxHash: (fxMode === 'custom' && validFxHash) ? validFxHash : ''
    };
}

function sanitizeCustomizationBaseline(raw, now = Date.now()) {
    const def = createDefaultCustomizationBaseline(now);
    const src = (raw && typeof raw === 'object') ? raw : {};
    const pSrc = (src.prices && typeof src.prices === 'object') ? src.prices : {};
    const tSrc = (src.toggles && typeof src.toggles === 'object') ? src.toggles : {};
    const rSrc = (src.rules && typeof src.rules === 'object') ? src.rules : {};
    const prices = {
        name: Math.floor(clampNumber(pSrc.name, 0, 5000000, def.prices.name)),
        age: Math.floor(clampNumber(pSrc.age, 0, 5000000, def.prices.age)),
        title: Math.floor(clampNumber(pSrc.title, 0, 5000000, def.prices.title)),
        job: Math.floor(clampNumber(pSrc.job, 0, 5000000, def.prices.job)),
        avatarDefault: Math.floor(clampNumber(pSrc.avatarDefault, 0, 5000000, def.prices.avatarDefault))
    };
    const toggles = {
        name: tSrc.name !== false,
        age: tSrc.age !== false,
        title: tSrc.title !== false,
        job: tSrc.job !== false,
        avatar: tSrc.avatar !== false,
        skins: tSrc.skins !== false,
        canonSingleJobLock: tSrc.canonSingleJobLock !== false
    };
    const minAge = Math.floor(clampNumber(rSrc.minAge, 0, 99999, def.rules.minAge));
    const maxAge = Math.max(minAge, Math.floor(clampNumber(rSrc.maxAge, 1, 999999, def.rules.maxAge)));
    const rules = {
        maxNameLen: Math.floor(clampNumber(rSrc.maxNameLen, 4, 60, def.rules.maxNameLen)),
        maxTitleLen: Math.floor(clampNumber(rSrc.maxTitleLen, 4, 80, def.rules.maxTitleLen)),
        minAge,
        maxAge,
        cooldownSeconds: Math.floor(clampNumber(rSrc.cooldownSeconds, 0, 86400, def.rules.cooldownSeconds)),
        blockedWords: Array.isArray(rSrc.blockedWords)
            ? Array.from(new Set(rSrc.blockedWords.map(w => sanitizePlainText(w, 32).toLowerCase()).filter(Boolean))).slice(0, 100)
            : def.rules.blockedWords.slice()
    };
    const rawAvs = Array.isArray(src.avatars) && src.avatars.length > 0 ? src.avatars : def.avatars;
    const avatars = rawAvs.slice(0, 24).map((av, idx) => {
        if (!av || typeof av !== 'object') return null;
        const id = sanitizePlainText(av.id || `AV_${idx + 1}`, 32).toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
        const icon = sanitizePlainText(av.icon || '⚔️', 12) || '⚔️';
        const priceOv = (av.priceOverride !== null && av.priceOverride !== undefined && av.priceOverride !== '')
            ? Math.floor(clampNumber(av.priceOverride, 0, 5000000, 0))
            : null;
        return {
            id,
            icon,
            label: sanitizePlainText(av.label || id, 28),
            enabled: av.enabled !== false,
            priceOverride: priceOv,
            minRank: sanitizePlainText(String(av.minRank || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), 8)
        };
    }).filter(Boolean);
    const skins = Array.isArray(src.skins)
        ? src.skins.slice(0, 60).map((s, i) => sanitizeCustomizationSkinEntry(s, i, now)).filter(Boolean)
        : [];
    return {
        schemaVersion: 1,
        version: sanitizePlainText(src.version || def.version, 40, def.version),
        updatedAt: Math.max(0, Math.floor(Number(src.updatedAt) || now)),
        updatedAtWita: sanitizePlainText(src.updatedAtWita || formatWitaDateTime(Number(src.updatedAt) || now), 48),
        prices,
        toggles,
        rules,
        avatars: avatars.length > 0 ? avatars : def.avatars.map(a => ({ ...a })),
        skins
    };
}

function createEmptyCustomizationLive(now = Date.now()) {
    return {
        schemaVersion: 1,
        liveVersion: 1,
        updatedAt: now,
        updatedAtWita: formatWitaDateTime(now),
        prices: {},
        toggles: {},
        rules: {},
        avatarOverrides: {},
        skinOverrides: {},
        extraSkins: [],
        recentTransactions: [],
        fxAuditLogs: [],
        integrityHash: ''
    };
}

function sanitizeCustomizationLiveInput(raw, existingLive = null, now = Date.now(), allowedHosts = DEFAULT_GLB_ALLOWED_HOSTS, maxGlbMb = MAX_GLB_FILE_SIZE_MB) {
    const prev = (existingLive && typeof existingLive === 'object') ? existingLive : createEmptyCustomizationLive(now);
    const src = (raw && typeof raw === 'object') ? raw : {};

    const nextPrices = { ...(prev.prices && typeof prev.prices === 'object' ? prev.prices : {}) };
    if (src.prices && typeof src.prices === 'object') {
        ['name', 'age', 'title', 'job', 'avatarDefault'].forEach(k => {
            if (src.prices[k] !== undefined && src.prices[k] !== null && src.prices[k] !== '') {
                nextPrices[k] = Math.floor(clampNumber(src.prices[k], 0, 5000000, 0));
            }
        });
    }

    const nextToggles = { ...(prev.toggles && typeof prev.toggles === 'object' ? prev.toggles : {}) };
    if (src.toggles && typeof src.toggles === 'object') {
        ['name', 'age', 'title', 'job', 'avatar', 'skins', 'canonSingleJobLock'].forEach(k => {
            if (src.toggles[k] !== undefined) nextToggles[k] = Boolean(src.toggles[k]);
        });
    }

    const nextRules = { ...(prev.rules && typeof prev.rules === 'object' ? prev.rules : {}) };
    if (src.rules && typeof src.rules === 'object') {
        if (src.rules.maxNameLen !== undefined) nextRules.maxNameLen = Math.floor(clampNumber(src.rules.maxNameLen, 4, 60, 28));
        if (src.rules.maxTitleLen !== undefined) nextRules.maxTitleLen = Math.floor(clampNumber(src.rules.maxTitleLen, 4, 80, 40));
        if (src.rules.minAge !== undefined) nextRules.minAge = Math.floor(clampNumber(src.rules.minAge, 0, 99999, 1));
        if (src.rules.maxAge !== undefined) nextRules.maxAge = Math.max(Number(nextRules.minAge || 1), Math.floor(clampNumber(src.rules.maxAge, 1, 999999, 9999)));
        if (src.rules.cooldownSeconds !== undefined) nextRules.cooldownSeconds = Math.floor(clampNumber(src.rules.cooldownSeconds, 0, 86400, 10));
        if (Array.isArray(src.rules.blockedWords)) {
            nextRules.blockedWords = Array.from(new Set(src.rules.blockedWords.map(w => sanitizePlainText(w, 32).toLowerCase()).filter(Boolean))).slice(0, 100);
        }
    }

    const nextAvatarOv = src.replaceAvatarOverrides === true
        ? {}
        : { ...(prev.avatarOverrides && typeof prev.avatarOverrides === 'object' ? prev.avatarOverrides : {}) };
    if (src.avatarOverrides && typeof src.avatarOverrides === 'object') {
        Object.entries(src.avatarOverrides).slice(0, 24).forEach(([k, v]) => {
            if (!v || typeof v !== 'object') return;
            const key = sanitizePlainText(k, 32).toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
            if (!key) return;
            const entry = { ...(nextAvatarOv[key] || {}) };
            if (v.enabled !== undefined) entry.enabled = Boolean(v.enabled);
            if (v.priceOverride !== undefined) {
                entry.priceOverride = (v.priceOverride === null || v.priceOverride === '')
                    ? null
                    : Math.floor(clampNumber(v.priceOverride, 0, 5000000, 0));
            }
            if (v.minRank !== undefined) {
                entry.minRank = sanitizePlainText(String(v.minRank || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), 8);
            }
            nextAvatarOv[key] = entry;
        });
    }

    const nextSkinOv = src.replaceSkinOverrides === true
        ? {}
        : { ...(prev.skinOverrides && typeof prev.skinOverrides === 'object' ? prev.skinOverrides : {}) };
    if (src.skinOverrides && typeof src.skinOverrides === 'object') {
        Object.entries(src.skinOverrides).slice(0, 80).forEach(([k, v]) => {
            const sid = sanitizePlainText(k, 48).toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
            if (!sid || !v || typeof v !== 'object') return;
            if (v.deleted === true) {
                nextSkinOv[sid] = { deleted: true };
            } else {
                const clean = sanitizeCustomizationSkinEntry({ ...v, id: sid }, 0, now, allowedHosts, maxGlbMb);
                if (clean) nextSkinOv[sid] = clean;
            }
        });
    }

    const nextExtraSkins = Array.isArray(src.extraSkins)
        ? src.extraSkins.slice(0, 60).map((s, i) => sanitizeCustomizationSkinEntry(s, i, now, allowedHosts, maxGlbMb)).filter(Boolean)
        : (Array.isArray(prev.extraSkins) ? prev.extraSkins.slice(0, 60) : []);

    const recentTransactions = Array.isArray(prev.recentTransactions)
        ? prev.recentTransactions.slice(0, 100)
        : [];

    const fxAuditLogs = Array.isArray(prev.fxAuditLogs)
        ? prev.fxAuditLogs.slice(0, 50)
        : [];

    return {
        schemaVersion: 1,
        liveVersion: Math.max(1, parseInt(prev.liveVersion, 10) || 1),
        updatedAt: now,
        updatedAtWita: formatWitaDateTime(now),
        prices: nextPrices,
        toggles: nextToggles,
        rules: nextRules,
        avatarOverrides: nextAvatarOv,
        skinOverrides: nextSkinOv,
        extraSkins: nextExtraSkins,
        recentTransactions,
        fxAuditLogs,
        integrityHash: ''
    };
}

async function computeCustomizationLiveHash(liveDoc) {
    const copy = JSON.parse(JSON.stringify(liveDoc || {}));
    delete copy.integrityHash;
    return sha256Hex(`ALTA_CUSTOM_LIVE_V1|${canonicalStringify(copy)}`);
}

function mergeCustomizationConfig(baselineRaw, liveRaw) {
    const base = sanitizeCustomizationBaseline(baselineRaw);
    const live = (liveRaw && typeof liveRaw === 'object') ? liveRaw : createEmptyCustomizationLive();
    const prices = { ...base.prices };
    if (live.prices && typeof live.prices === 'object') {
        ['name', 'age', 'title', 'job', 'avatarDefault'].forEach(k => {
            if (live.prices[k] !== undefined && Number.isFinite(Number(live.prices[k]))) {
                prices[k] = Math.max(0, Math.floor(Number(live.prices[k])));
            }
        });
    }
    const toggles = { ...base.toggles };
    if (live.toggles && typeof live.toggles === 'object') {
        ['name', 'age', 'title', 'job', 'avatar', 'skins', 'canonSingleJobLock'].forEach(k => {
            if (live.toggles[k] !== undefined) toggles[k] = Boolean(live.toggles[k]);
        });
    }
    const rules = { ...base.rules };
    if (live.rules && typeof live.rules === 'object') {
        if (live.rules.maxNameLen !== undefined) rules.maxNameLen = Math.floor(clampNumber(live.rules.maxNameLen, 4, 60, base.rules.maxNameLen));
        if (live.rules.maxTitleLen !== undefined) rules.maxTitleLen = Math.floor(clampNumber(live.rules.maxTitleLen, 4, 80, base.rules.maxTitleLen));
        if (live.rules.minAge !== undefined) rules.minAge = Math.floor(clampNumber(live.rules.minAge, 0, 99999, base.rules.minAge));
        if (live.rules.maxAge !== undefined) rules.maxAge = Math.max(rules.minAge, Math.floor(clampNumber(live.rules.maxAge, 1, 999999, base.rules.maxAge)));
        if (live.rules.cooldownSeconds !== undefined) rules.cooldownSeconds = Math.floor(clampNumber(live.rules.cooldownSeconds, 0, 86400, base.rules.cooldownSeconds));
        if (Array.isArray(live.rules.blockedWords)) {
            rules.blockedWords = Array.from(new Set(live.rules.blockedWords.map(w => String(w || '').trim().toLowerCase()).filter(Boolean))).slice(0, 100);
        }
    }
    const avOv = (live.avatarOverrides && typeof live.avatarOverrides === 'object') ? live.avatarOverrides : {};
    const avatars = base.avatars.map(av => {
        const ov = avOv[av.id] || avOv[av.icon];
        if (!ov || typeof ov !== 'object') return { ...av };
        return {
            ...av,
            enabled: ov.enabled !== undefined ? Boolean(ov.enabled) : av.enabled,
            priceOverride: ov.priceOverride !== undefined
                ? (ov.priceOverride === null ? null : Math.max(0, Math.floor(Number(ov.priceOverride) || 0)))
                : av.priceOverride,
            minRank: ov.minRank !== undefined ? String(ov.minRank || '').toUpperCase() : av.minRank
        };
    });
    const skOv = (live.skinOverrides && typeof live.skinOverrides === 'object') ? live.skinOverrides : {};
    const skinMap = new Map();
    base.skins.forEach(sk => {
        const ov = skOv[sk.id];
        if (ov && ov.deleted === true) return;
        skinMap.set(sk.id, ov ? { ...sk, ...ov, id: sk.id } : { ...sk });
    });
    (Array.isArray(live.extraSkins) ? live.extraSkins : []).forEach(sk => {
        if (!sk || !sk.id) return;
        const ov = skOv[sk.id];
        if (ov && ov.deleted === true) {
            skinMap.delete(sk.id);
            return;
        }
        skinMap.set(sk.id, ov ? { ...sk, ...ov, id: sk.id } : { ...sk });
    });
    return {
        schemaVersion: 1,
        version: base.version,
        liveVersion: Math.max(1, parseInt(live.liveVersion, 10) || 1),
        updatedAt: Math.max(Number(base.updatedAt) || 0, Number(live.updatedAt) || 0),
        updatedAtWita: live.updatedAtWita || base.updatedAtWita,
        prices,
        toggles,
        rules,
        avatars,
        skins: Array.from(skinMap.values())
    };
}

async function loadCustomizationBaselineAndLive(kv, now = Date.now(), forceBaseline = false) {
    let baseline = _custBaselineMemCache.doc;
    if (forceBaseline || !baseline || (now - _custBaselineMemCache.at) > CUSTOMIZATION_BASELINE_CACHE_MS) {
        const fetched = await fetchGithubRawJson(CUSTOMIZATION_BASELINE_FILE).catch(() => null);
        baseline = sanitizeCustomizationBaseline(fetched || createDefaultCustomizationBaseline(now), now);
        _custBaselineMemCache = { at: now, doc: baseline };
    }
    const rawLive = await kvGetJson(kv, CUSTOMIZATION_LIVE_KEY).catch(() => null);
    const live = (rawLive && typeof rawLive === 'object')
        ? {
            ...createEmptyCustomizationLive(now),
            ...rawLive,
            liveVersion: Math.max(1, parseInt(rawLive.liveVersion, 10) || 1),
            prices: (rawLive.prices && typeof rawLive.prices === 'object') ? rawLive.prices : {},
            toggles: (rawLive.toggles && typeof rawLive.toggles === 'object') ? rawLive.toggles : {},
            rules: (rawLive.rules && typeof rawLive.rules === 'object') ? rawLive.rules : {},
            avatarOverrides: (rawLive.avatarOverrides && typeof rawLive.avatarOverrides === 'object') ? rawLive.avatarOverrides : {},
            skinOverrides: (rawLive.skinOverrides && typeof rawLive.skinOverrides === 'object') ? rawLive.skinOverrides : {},
            extraSkins: Array.isArray(rawLive.extraSkins) ? rawLive.extraSkins : [],
            recentTransactions: Array.isArray(rawLive.recentTransactions) ? rawLive.recentTransactions.slice(0, 100) : [],
            fxAuditLogs: Array.isArray(rawLive.fxAuditLogs) ? rawLive.fxAuditLogs.slice(0, 50) : []
        }
        : createEmptyCustomizationLive(now);
    return {
        baseline,
        live,
        merged: mergeCustomizationConfig(baseline, live)
    };
}

// ============================================================================
// HYBRID RUANG WAWANCARA ALTA (BASELINE GITHUB + OVERRIDE LIVE WORKER)
// ============================================================================
function createDefaultInterviewBaseline(now = Date.now()) {
    return {
        schemaVersion: 1,
        configVersion: 1,
        updatedAt: now,
        enabled: true,
        maintenanceMessage: 'Ruang Wawancara ALTA sedang ditutup sementara.',
        modes: { soloApplicant: true, soloHrd: true, passAndPlay: true, duelAi: true, onlineRoom: true },
        aiMode: 'smart_local',
        roastLevel: 'komedi',
        persona: { hrdName: 'HRD ALTA', department: 'DIVISI REKRUTMEN ALTA', defaultMood: 'judes' },
        timers: { hrdTurnSeconds: 25, submitCooldownSeconds: 3 },
        economy: { entryFeeGold: 0, rewardAcceptedGold: 0, rewardInternGold: 0, rewardSourceWallet: 'vault', dailyRewardLimit: 3 },
        audio: { ttsEnabledDefault: true },
        blockedWords: [],
        titles: [],
        roastRules: [],
        rainQuotes: ['Minimal payungnya estetik...'],
        npcApplicants: [],
        chaosEvents: [
            { id: 'orang_dalam', name: 'Orang Dalam', icon: '✨', defaultDurationSec: 180, acceptChanceBoost: 45, bannerText: '✨ EVENT ORANG DALAM! Peluang DITERIMA melonjak!', theme: 'gold' },
            { id: 'party', name: 'Party Kantor', icon: '🎉', defaultDurationSec: 180, acceptChanceBoost: 25, bannerText: '🎉 PARTY KANTOR! Confetti meledak!', theme: 'party' },
            { id: 'kebakaran', name: 'Kebakaran', icon: '🔥', defaultDurationSec: 120, acceptChanceBoost: -10, bannerText: '🔥 KEBAKARAN DI DAPUR! HRD panik maksimal!', theme: 'fire' },
            { id: 'ceo_lewat', name: 'CEO Lewat', icon: '👔', defaultDurationSec: 120, acceptChanceBoost: 15, bannerText: '👔 CEO SEDANG LEWAT! Semua pura-pura sibuk!', theme: 'ceo' },
            { id: 'meteor', name: 'Meteor', icon: '☄️', defaultDurationSec: 120, acceptChanceBoost: 5, bannerText: '☄️ HUJAN METEOR! Gedung bergoyang!', theme: 'meteor' }
        ]
    };
}

function createEmptyInterviewLive(now = Date.now()) {
    return {
        schemaVersion: 1,
        liveVersion: 1,
        updatedAt: now,
        updatedAtWita: formatWitaDateTime(now),
        activeChaosEvent: null,
        stats: { DITERIMA: 0, DITOLAK: 0, MAGANG: 0, DIUSIR: 0, totalFeeToVault: 0, totalRewardPaid: 0 },
        recentReports: [],
        integrityHash: ''
    };
}

function sanitizeInterviewTitle(t, idx) {
    if (!t || typeof t !== 'object') return null;
    const id = sanitizePlainText(t.id || `TTL_CUSTOM_${idx}`, 48).toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
    const name = sanitizePlainText(t.name || '', 48);
    if (!id || !name) return null;
    const verdicts = ['DITERIMA', 'MAGANG', 'DITOLAK', 'DIUSIR'];
    const vRaw = String(t.verdictType || 'MAGANG').toUpperCase();
    return {
        id,
        name,
        rarity: sanitizePlainText(t.rarity || 'Umum', 24),
        icon: sanitizePlainText(t.icon || '🏅', 8),
        verdictType: verdicts.includes(vRaw) ? vRaw : 'MAGANG',
        description: sanitizePlainText(t.description || '', 160),
        enabled: t.enabled !== false
    };
}

function sanitizeInterviewRoastRule(r, idx) {
    if (!r || typeof r !== 'object') return null;
    const id = sanitizePlainText(r.id || `RULE_CUSTOM_${idx}`, 48).toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
    const kws = Array.isArray(r.keywords)
        ? Array.from(new Set(r.keywords.map(k => sanitizePlainText(k, 40).toLowerCase()).filter(Boolean))).slice(0, 30)
        : [];
    const replies = Array.isArray(r.replies)
        ? r.replies.map(x => sanitizePlainText(x, 220)).filter(Boolean).slice(0, 8)
        : [];
    if (!id || !kws.length || !replies.length) return null;
    const verdicts = ['DITERIMA', 'MAGANG', 'DITOLAK', 'DIUSIR'];
    const moods = ['ramah', 'curiga', 'judes', 'panik'];
    const vRaw = String(r.verdict || 'MAGANG').toUpperCase();
    const mRaw = String(r.mood || 'judes').toLowerCase();
    return {
        id,
        name: sanitizePlainText(r.name || id, 60),
        keywords: kws,
        mood: moods.includes(mRaw) ? mRaw : 'judes',
        verdict: verdicts.includes(vRaw) ? vRaw : 'MAGANG',
        replies,
        titleId: sanitizePlainText(r.titleId || '', 48).toUpperCase().replace(/[^A-Z0-9_-]/g, '_'),
        enabled: r.enabled !== false
    };
}

function sanitizeInterviewLivePatch(srcRaw, existingLive, now = Date.now(), baseline = null) {
    const prev = (existingLive && typeof existingLive === 'object') ? { ...createEmptyInterviewLive(now), ...existingLive } : createEmptyInterviewLive(now);
    const src = (srcRaw && typeof srcRaw === 'object') ? srcRaw : {};
    const next = { ...prev, updatedAt: now, updatedAtWita: formatWitaDateTime(now) };

    if (src.enabled !== undefined) next.enabled = Boolean(src.enabled);
    if (src.maintenanceMessage !== undefined) next.maintenanceMessage = sanitizePlainText(src.maintenanceMessage, 180);

    if (src.modes && typeof src.modes === 'object') {
        const nextModes = { ...(prev.modes && typeof prev.modes === 'object' ? prev.modes : {}) };
        ['soloApplicant', 'soloHrd', 'passAndPlay', 'duelAi', 'onlineRoom'].forEach(k => {
            if (src.modes[k] !== undefined) nextModes[k] = Boolean(src.modes[k]);
        });
        next.modes = nextModes;
    }

    if (src.aiMode !== undefined) {
        next.aiMode = String(src.aiMode) === 'hybrid_llm' ? 'hybrid_llm' : 'smart_local';
    }
    if (src.roastLevel !== undefined) {
        const rl = String(src.roastLevel).toLowerCase();
        next.roastLevel = ['santai', 'komedi', 'pedas'].includes(rl) ? rl : 'komedi';
    }

    if (src.persona && typeof src.persona === 'object') {
        const p = { ...(prev.persona && typeof prev.persona === 'object' ? prev.persona : {}) };
        if (src.persona.hrdName !== undefined) p.hrdName = sanitizePlainText(src.persona.hrdName || 'HRD ALTA', 36);
        if (src.persona.department !== undefined) p.department = sanitizePlainText(src.persona.department || 'DIVISI REKRUTMEN ALTA', 48);
        if (src.persona.defaultMood !== undefined) {
            const m = String(src.persona.defaultMood).toLowerCase();
            p.defaultMood = ['ramah', 'curiga', 'judes', 'panik', 'ngantuk', 'ceo'].includes(m) ? m : 'judes';
        }
        next.persona = p;
    }

    if (src.timers && typeof src.timers === 'object') {
        const t = { ...(prev.timers && typeof prev.timers === 'object' ? prev.timers : {}) };
        if (src.timers.hrdTurnSeconds !== undefined) t.hrdTurnSeconds = Math.floor(clampNumber(src.timers.hrdTurnSeconds, 10, 60, 25));
        if (src.timers.submitCooldownSeconds !== undefined) t.submitCooldownSeconds = Math.floor(clampNumber(src.timers.submitCooldownSeconds, 1, 30, 3));
        next.timers = t;
    }

    if (src.economy && typeof src.economy === 'object') {
        const ec = { ...(prev.economy && typeof prev.economy === 'object' ? prev.economy : {}) };
        if (src.economy.entryFeeGold !== undefined) ec.entryFeeGold = Math.floor(clampNumber(src.economy.entryFeeGold, 0, 500000, 0));
        if (src.economy.rewardAcceptedGold !== undefined) ec.rewardAcceptedGold = Math.floor(clampNumber(src.economy.rewardAcceptedGold, 0, 500000, 0));
        if (src.economy.rewardInternGold !== undefined) ec.rewardInternGold = Math.floor(clampNumber(src.economy.rewardInternGold, 0, 500000, 0));
        if (src.economy.dailyRewardLimit !== undefined) ec.dailyRewardLimit = Math.floor(clampNumber(src.economy.dailyRewardLimit, 0, 50, 3));
        if (src.economy.rewardSourceWallet !== undefined) {
            const w = String(src.economy.rewardSourceWallet);
            ec.rewardSourceWallet = ['vault', 'tower_quiz', 'quiz', 'tower'].includes(w) ? w : 'vault';
        }
        next.economy = ec;
    }

    if (src.audio && typeof src.audio === 'object') {
        next.audio = { ...(prev.audio || {}), ttsEnabledDefault: Boolean(src.audio.ttsEnabledDefault !== false) };
    }

    if (Array.isArray(src.blockedWords)) {
        next.blockedWords = Array.from(new Set(src.blockedWords.map(w => sanitizePlainText(w, 32).toLowerCase()).filter(Boolean))).slice(0, 120);
    }
    if (Array.isArray(src.titles)) {
        next.titles = src.titles.slice(0, 40).map((t, i) => sanitizeInterviewTitle(t, i)).filter(Boolean);
    }
    if (Array.isArray(src.roastRules)) {
        next.roastRules = src.roastRules.slice(0, 60).map((r, i) => sanitizeInterviewRoastRule(r, i)).filter(Boolean);
    }
    if (Array.isArray(src.rainQuotes)) {
        next.rainQuotes = src.rainQuotes.map(q => sanitizePlainText(q, 140)).filter(Boolean).slice(0, 40);
    }

    if (src.clearChaos === true) {
        next.activeChaosEvent = null;
    } else if (src.triggerChaos && typeof src.triggerChaos === 'object') {
        const cid = sanitizePlainText(src.triggerChaos.id || '', 32).toLowerCase();
        const catalog = (baseline && Array.isArray(baseline.chaosEvents) && baseline.chaosEvents.length)
            ? baseline.chaosEvents
            : createDefaultInterviewBaseline(now).chaosEvents;
        const found = catalog.find(c => c.id === cid);
        if (found) {
            const durMin = clampNumber(src.triggerChaos.durationMinutes, 1, 30, Math.max(1, Math.round((found.defaultDurationSec || 180) / 60)));
            const durSec = Math.floor(durMin * 60);
            next.activeChaosEvent = {
                id: found.id,
                name: found.name,
                icon: found.icon,
                bannerText: found.bannerText,
                theme: found.theme || found.id,
                acceptChanceBoost: Number(found.acceptChanceBoost) || 0,
                startedAt: now,
                expiresAt: now + durSec * 1000
            };
        }
    }

    next.stats = (prev.stats && typeof prev.stats === 'object')
        ? {
            DITERIMA: Math.max(0, parseInt(prev.stats.DITERIMA, 10) || 0),
            DITOLAK: Math.max(0, parseInt(prev.stats.DITOLAK, 10) || 0),
            MAGANG: Math.max(0, parseInt(prev.stats.MAGANG, 10) || 0),
            DIUSIR: Math.max(0, parseInt(prev.stats.DIUSIR, 10) || 0),
            totalFeeToVault: Math.max(0, Math.floor(Number(prev.stats.totalFeeToVault) || 0)),
            totalRewardPaid: Math.max(0, Math.floor(Number(prev.stats.totalRewardPaid) || 0))
        }
        : { DITERIMA: 0, DITOLAK: 0, MAGANG: 0, DIUSIR: 0, totalFeeToVault: 0, totalRewardPaid: 0 };
    next.recentReports = Array.isArray(prev.recentReports) ? prev.recentReports.slice(0, 60) : [];
    return next;
}

async function computeInterviewLiveHash(liveDoc) {
    const copy = JSON.parse(JSON.stringify(liveDoc || {}));
    delete copy.integrityHash;
    return sha256Hex(`ALTA_INTERVIEW_LIVE_V1|${canonicalStringify(copy)}`);
}

function mergeInterviewConfig(baselineRaw, liveRaw, now = Date.now()) {
    const b = { ...createDefaultInterviewBaseline(now), ...(baselineRaw && typeof baselineRaw === 'object' ? baselineRaw : {}) };
    const l = (liveRaw && typeof liveRaw === 'object') ? liveRaw : null;
    const out = {
        schemaVersion: 1,
        configVersion: Math.max(1, parseInt(b.configVersion, 10) || 1),
        liveVersion: l ? Math.max(1, parseInt(l.liveVersion, 10) || 1) : 1,
        updatedAt: (l && Number(l.updatedAt)) || Number(b.updatedAt) || now,
        enabled: (l && l.enabled !== undefined) ? Boolean(l.enabled) : (b.enabled !== false),
        maintenanceMessage: sanitizePlainText((l && l.maintenanceMessage) || b.maintenanceMessage || '', 180),
        modes: { ...(createDefaultInterviewBaseline(now).modes), ...(b.modes || {}), ...((l && l.modes) || {}) },
        aiMode: ((l && l.aiMode) || b.aiMode) === 'hybrid_llm' ? 'hybrid_llm' : 'smart_local',
        roastLevel: ['santai', 'komedi', 'pedas'].includes(String((l && l.roastLevel) || b.roastLevel || '').toLowerCase())
            ? String((l && l.roastLevel) || b.roastLevel).toLowerCase()
            : 'komedi',
        persona: { ...(createDefaultInterviewBaseline(now).persona), ...(b.persona || {}), ...((l && l.persona) || {}) },
        timers: { ...(createDefaultInterviewBaseline(now).timers), ...(b.timers || {}), ...((l && l.timers) || {}) },
        economy: { ...(createDefaultInterviewBaseline(now).economy), ...(b.economy || {}), ...((l && l.economy) || {}) },
        audio: { ...(createDefaultInterviewBaseline(now).audio), ...(b.audio || {}), ...((l && l.audio) || {}) },
        blockedWords: Array.isArray(l && l.blockedWords) ? l.blockedWords : (Array.isArray(b.blockedWords) ? b.blockedWords : []),
        titles: Array.isArray(l && l.titles) && l.titles.length ? l.titles : (Array.isArray(b.titles) ? b.titles : []),
        roastRules: Array.isArray(l && l.roastRules) && l.roastRules.length ? l.roastRules : (Array.isArray(b.roastRules) ? b.roastRules : []),
        rainQuotes: Array.isArray(l && l.rainQuotes) && l.rainQuotes.length ? l.rainQuotes : (Array.isArray(b.rainQuotes) ? b.rainQuotes : []),
        npcApplicants: Array.isArray(l && l.npcApplicants) && l.npcApplicants.length ? l.npcApplicants : (Array.isArray(b.npcApplicants) ? b.npcApplicants : []),
        chaosEvents: Array.isArray(b.chaosEvents) && b.chaosEvents.length ? b.chaosEvents : createDefaultInterviewBaseline(now).chaosEvents,
        activeChaosEvent: null
    };
    if (l && l.activeChaosEvent && typeof l.activeChaosEvent === 'object' && Number(l.activeChaosEvent.expiresAt) > now) {
        out.activeChaosEvent = l.activeChaosEvent;
    }
    return out;
}

async function loadInterviewBaselineAndLive(kv, now = Date.now(), forceBaseline = false) {
    let baseline = _interviewBaselineMemCache.doc;
    if (forceBaseline || !baseline || (now - _interviewBaselineMemCache.at) > INTERVIEW_BASELINE_CACHE_MS) {
        const fetched = await fetchGithubRawJson(INTERVIEW_BASELINE_FILE).catch(() => null);
        baseline = (fetched && typeof fetched === 'object') ? fetched : createDefaultInterviewBaseline(now);
        _interviewBaselineMemCache = { at: now, doc: baseline };
    }
    const rawLive = await kvGetJson(kv, INTERVIEW_LIVE_KEY).catch(() => null);
    const live = (rawLive && typeof rawLive === 'object')
        ? { ...createEmptyInterviewLive(now), ...rawLive, liveVersion: Math.max(1, parseInt(rawLive.liveVersion, 10) || 1) }
        : createEmptyInterviewLive(now);
    return {
        baseline,
        live,
        merged: mergeInterviewConfig(baseline, live, now)
    };
}

function getWitaDateKey(ts = Date.now()) {
    const s = formatWitaDateTime(ts);
    return String(s || '').slice(0, 10);
}

function getRankOrderIndex(tierId, ecosystem) {
    const tiers = (ecosystem && ecosystem.rankConfig && Array.isArray(ecosystem.rankConfig.tiers) && ecosystem.rankConfig.tiers.length > 0)
        ? ecosystem.rankConfig.tiers
        : [{ id: 'F' }, { id: 'E' }, { id: 'D' }, { id: 'C' }, { id: 'B' }, { id: 'A' }, { id: 'S' }, { id: 'SS' }, { id: 'SSS' }];
    const norm = String(tierId || 'F').trim().toUpperCase();
    const idx = tiers.findIndex(t => String((t && t.id) || '').trim().toUpperCase() === norm);
    return idx >= 0 ? idx : 0;
}

async function verifyPlayerSecretForPurchase(kv, accId, rawSecret, playerDoc) {
    const secret = String(rawSecret || '').trim().toUpperCase();
    if (!secret) {
        return { ok: false, status: 401, code: 'MISSING_PLAYER_SECRET', error: 'Kunci pemain (playerSecret) wajib disertakan.' };
    }
    const pkeyDoc = await kvGetJson(kv, `pkey:${secret}`).catch(() => null);
    if (!pkeyDoc || typeof pkeyDoc !== 'object' || pkeyDoc.active === false || normalizeAccountId(pkeyDoc.accountId) !== accId) {
        return { ok: false, status: 403, code: 'INVALID_PLAYER_SECRET', error: 'Kunci pemain (playerSecret) tidak valid atau tidak cocok dengan ID akun.' };
    }
    if (playerDoc && playerDoc.activeKey && String(playerDoc.activeKey).trim().toUpperCase() !== secret) {
        return { ok: false, status: 403, code: 'STALE_PLAYER_SECRET', error: 'Kunci pemain bukan kunci aktif akun ini.' };
    }
    return { ok: true, secret };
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
        { re: /\bparent\s*\.\s*(?:document|window|location|opener|top|frameElement)\b/i, reason: 'Akses parent.document/location/window dilarang (hanya parent.postMessage yang diizinkan).' },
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
        const diagSnapshot = (entry && entry.diagSnapshot && typeof entry.diagSnapshot === 'object')
            ? entry.diagSnapshot
            : ((entry && entry.context && entry.context.diagSnapshot && typeof entry.context.diagSnapshot === 'object') ? entry.context.diagSnapshot : null);

        // Auto-dedup: jika sudah ada bug terbuka dengan accountId + category + message sama, naikkan badge xN
        const matchIdx = logs.findIndex(l => l && (l.status || 'open') === 'open' && makeBugFingerprint(l) === fp);
        if (matchIdx >= 0) {
            const target = { ...logs[matchIdx] };
            target.count = Math.max(1, parseInt(target.count, 10) || 1) + 1;
            target.lastSeenAt = now;
            target.lastWitaTime = formatWitaDateTime(now);
            if (userAgent) target.userAgent = userAgent;
            if (recentLogs.length) target.recentLogs = recentLogs;
            if (diagSnapshot) target.diagSnapshot = diagSnapshot;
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
                status: 'auto_healed'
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
    merged.lastKnownGood = prevGood || stripEcosystemMeta(merged);

    await kv.setItem(ECOSYSTEM_CONFIG_KEY, JSON.stringify(merged));
    await purgeEcosystemEdgeCache(request);
    return { ok: true, ecosystem: merged };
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
        const d = await kvGetJson(kv, k).catch(() => null);
        if (d && typeof d === 'object') pGold += getAuthoritativePlayerGold(d);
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

async function computeEconomyAudit(kv, vault) {
    const [playerKeys, pvpKeys, arenaKeys, onlineState] = await Promise.all([
        kvListAllKeys(kv, 'player:'),
        kvListAllKeys(kv, 'pvp:room:'),
        kvListAllKeys(kv, ARENA_ROOM_PREFIX),
        readOnlineUsersCache(Date.now()).catch(() => ({ users: {} }))
    ]);
    const mergedPlayerKeySet = new Set(playerKeys);
    if (onlineState && onlineState.users) {
        Object.keys(onlineState.users).forEach(accId => {
            if (isValidAccountId(accId)) mergedPlayerKeySet.add(`player:${accId}`);
        });
    }

    let totalPlayerGold = 0;
    let totalPvpEscrowGold = 0;
    let activePvpRooms = 0;
    let missingPlayerReads = 0;
    const players = [];
    await runPool(Array.from(mergedPlayerKeySet), 12, async (k) => {
        const doc = await kvGetJson(kv, k).catch(() => null);
        if (!doc || typeof doc !== 'object') {
            missingPlayerReads++;
            return;
        }
        const accId = normalizeAccountId(doc.accountId || k.slice('player:'.length));
        if (!isValidAccountId(accId)) return;
        const gold = getAuthoritativePlayerGold(doc);
        totalPlayerGold += gold;
        const sdPl = (doc.saveData && doc.saveData.player) ? doc.saveData.player : {};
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
    // Guard ERROR_LOAD_LEDGER: jangan fallback diam-diam 0 G jika Brankas aktif (< 10M) tapi daftar pemain kosong/gagal termuat
    const vaultImpliesCirculatingPlayerGold = adminVaultGold < UNIVERSE_TOTAL_GOLD && discrepancy < 0 && players.length === 0;
    const auditError = (vaultImpliesCirculatingPlayerGold || (missingPlayerReads > 0 && players.length === 0))
        ? 'ERROR_LOAD_LEDGER'
        : '';

    const computedHash = await computeVaultBucketsHash(vault, totalPlayerGold, totalPvpEscrowGold);
    const recordedHash = String(vault.recordedHash || '').trim();
    const diffFields = [];
    if (discrepancy !== 0) {
        diffFields.push(`Selisih total 8-kantong: ${discrepancy > 0 ? '+' : ''}${discrepancy.toLocaleString('id-ID')} Gold`);
    }
    if (auditError) {
        diffFields.push('ERROR_LOAD_LEDGER: sumber daftar pemain tidak termuat penuh saat Vault beredar');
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
        ledgerLoadComplete: !auditError,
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
        playerCount: players.length,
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
        blocks: blocks.map(b => b && b.publicSummary ? { ...b.publicSummary } : {
            index: Number(b && b.index) || 0,
            chainFormat: (b && b.chainFormat) || 'ALTA_CHAIN_V16',
            witaTimestamp: (b && b.witaTimestamp) || '-',
            actionType: (b && b.actionType) || 'AUDIT',
            txId: (b && b.txId) || '',
            prevHash: (b && b.prevHash) || '',
            stateRoot: (b && b.stateRoot) || '',
            hash: (b && b.hash) || '',
            status: 'TERSEGEL'
        })
    };
}

async function handleGetDriveCatalog(request, ctx, kv) {
    const reqUrl = new URL(request.url);
    const forceRefresh = reqUrl.searchParams.get('refresh') === '1';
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
        }, 200, { 'X-Alta-Catalog-Version': String(emptyVer) });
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
            }, 200, { 'X-Alta-Catalog-Version': String(ver) });
        }
        return jsonResponse({
            ok: true,
            configured: false,
            source: 'empty-fallback',
            catalogVersion: 0,
            items: [],
            limitedShop: []
        }, 200);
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

async function commitCatalogItemToCanonicalRegistry(request, ctx, kv, itemId, itemObj, isDelete = false, now = Date.now()) {
    const id = String(itemId || '').trim();
    if (!id) return null;
    const existingRepo = await kvGetJson(kv, 'catalog:repo').catch(() => null);
    const repo = (existingRepo && typeof existingRepo === 'object' && !Array.isArray(existingRepo))
        ? {
            format: existingRepo.format || 'ALTA_MASTER_CATALOG_V1',
            antiRespawnAll: Boolean(existingRepo.antiRespawnAll),
            catalogVersion: Number(existingRepo.catalogVersion) || now,
            updatedAt: Number(existingRepo.updatedAt) || now,
            items: Array.isArray(existingRepo.items) ? existingRepo.items.slice() : [],
            limitedShop: Array.isArray(existingRepo.limitedShop) ? existingRepo.limitedShop.slice() : []
        }
        : {
            format: 'ALTA_MASTER_CATALOG_V1',
            antiRespawnAll: false,
            catalogVersion: now,
            updatedAt: now,
            items: Array.isArray(existingRepo) ? existingRepo.slice() : [],
            limitedShop: []
        };

    const idx = repo.items.findIndex(x => x && x.id === id);
    const limIdx = repo.limitedShop.findIndex(x => x && x.id === id);

    if (isDelete || (itemObj && String(itemObj.status || '').toLowerCase() === 'deleted')) {
        if (idx >= 0) repo.items.splice(idx, 1);
        if (limIdx >= 0) repo.limitedShop.splice(limIdx, 1);
    } else if (itemObj && typeof itemObj === 'object') {
        const cleanItem = { ...itemObj, id };
        if (idx >= 0) repo.items[idx] = cleanItem;
        else if (limIdx >= 0) repo.limitedShop[limIdx] = cleanItem;
        else repo.items.push(cleanItem);
        repo.antiRespawnAll = false;
    }

    repo.catalogVersion = now;
    repo.updatedAt = now;
    await kv.setItem('catalog:repo', JSON.stringify(repo));

    try {
        const { ecosystem } = await getValidatedEcosystem(request, ctx, kv, true);
        const nextOverrides = { ...(ecosystem && ecosystem.itemsOverride ? ecosystem.itemsOverride : {}) };
        if (isDelete || (itemObj && String(itemObj.status || '').toLowerCase() === 'deleted')) {
            delete nextOverrides[id];
        } else if (itemObj && typeof itemObj === 'object') {
            nextOverrides[id] = {
                ...(nextOverrides[id] || {}),
                id,
                name: itemObj.name || id,
                icon: itemObj.icon || '📦',
                category: itemObj.category || 'ITEM',
                price: Math.max(0, Math.round(Number(itemObj.price) || 0)),
                effect: itemObj.effect || '',
                effectType: itemObj.effectType || 'special',
                effectValue: Number(itemObj.effectValue) || 0,
                element: itemObj.element || 'Netral',
                activeDurationSec: Math.max(0, Number(itemObj.activeDurationSec) || 0),
                cooldownSec: Math.max(0, Number(itemObj.cooldownSec) || 0),
                mp: Math.max(0, Math.round(Number(itemObj.mp) || 0)),
                tier: itemObj.tier || '',
                status: itemObj.status || 'active',
                active: String(itemObj.status || 'active').toLowerCase() !== 'disabled',
                ...(itemObj.stats ? { stats: itemObj.stats } : {}),
                ...(itemObj.htmlVfx ? { htmlVfx: itemObj.htmlVfx } : {})
            };
        }
        const curMeta = (ecosystem && ecosystem.catalogMeta && typeof ecosystem.catalogMeta === 'object') ? ecosystem.catalogMeta : {};
        await saveValidatedEcosystem(request, kv, {
            itemsOverride: nextOverrides,
            catalogMeta: {
                ...curMeta,
                antiRespawnAll: Boolean(repo.antiRespawnAll),
                catalogVersion: now,
                updatedAt: now
            }
        }, now);
    } catch (_) {}

    await purgeCatalogEdgeCaches(request, String(now));
    await purgeHybridEdgeKeys(request, ['catalog:repo', `catalog:item:${id}`]);
    return { catalogVersion: now, count: repo.items.length };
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
            const [ptr, onlineState] = await Promise.all([
                getCatalogDrivePointerCached(request, ctx, kv).catch(() => null),
                readOnlineUsersCache(Date.now()).catch(() => ({ onlineCount: 0 }))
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
                timestamp: Date.now()
            }, 200, catVer ? { 'X-Alta-Catalog-Version': String(catVer) } : null);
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
                const [res, liveCust, liveInt] = await Promise.all([
                    writeOnlineUserPing(ctx, { ...body, accountId: accId }, now),
                    kvGetJson(kv, CUSTOMIZATION_LIVE_KEY).catch(() => null),
                    kvGetJson(kv, INTERVIEW_LIVE_KEY).catch(() => null)
                ]);
                const customVersion = Math.max(1, parseInt(liveCust && liveCust.liveVersion, 10) || 1);
                const interviewVersion = Math.max(1, parseInt(liveInt && liveInt.liveVersion, 10) || 1);
                return jsonResponse({
                    ok: true,
                    zeroKv: true,
                    onlineCount: res ? res.onlineCount : 0,
                    customVersion,
                    interviewVersion,
                    entry: res ? res.entry : null,
                    serverTime: now
                }, 200, {
                    'X-Alta-Customization-Version': String(customVersion),
                    'X-Alta-Interview-Version': String(interviewVersion)
                });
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status || 401);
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status || 401);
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

            // ---------- HYBRID KUSTOMISASI BERBAYAR & STUDIO SKIN (LIVE OVERRIDE) ----------
            if (path === '/api/customization/live' && request.method === 'GET') {
                const now = Date.now();
                const { baseline, live, merged } = await loadCustomizationBaselineAndLive(kv, now, false);
                const includeTx = url.searchParams.get('includeTx') === '1';
                let isAdminReq = false;
                if (includeTx) {
                    const auth = await checkAdminOrMasterAuth(request, env, kv, true).catch(() => ({ ok: false }));
                    isAdminReq = Boolean(auth && auth.ok);
                }
                const publicLive = {
                    schemaVersion: live.schemaVersion || 1,
                    liveVersion: live.liveVersion || 1,
                    updatedAt: live.updatedAt || now,
                    updatedAtWita: live.updatedAtWita || formatWitaDateTime(now),
                    prices: live.prices || {},
                    toggles: live.toggles || {},
                    rules: live.rules || {},
                    avatarOverrides: live.avatarOverrides || {},
                    skinOverrides: live.skinOverrides || {},
                    extraSkins: live.extraSkins || [],
                    integrityHash: live.integrityHash || ''
                };
                if (isAdminReq) {
                    publicLive.recentTransactions = Array.isArray(live.recentTransactions) ? live.recentTransactions : [];
                    publicLive.fxAuditLogs = Array.isArray(live.fxAuditLogs) ? live.fxAuditLogs : [];
                }
                return jsonResponse({
                    ok: true,
                    liveVersion: publicLive.liveVersion,
                    live: publicLive,
                    baseline,
                    merged,
                    serverTime: now
                }, 200, {
                    'Cache-Control': 'no-store, no-cache, private, max-age=0',
                    'Vary': 'Origin',
                    'X-Alta-Customization-Version': String(publicLive.liveVersion)
                });
            }

            if (path === '/api/customization/live' && (request.method === 'POST' || request.method === 'PUT')) {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
                const body = await request.json().catch(() => null);
                if (!body || typeof body !== 'object') {
                    return jsonResponse({ ok: false, error: 'Payload konfigurasi kustomisasi tidak valid.' }, 400);
                }
                const now = Date.now();
                const [{ ecosystem }, curData] = await Promise.all([
                    getValidatedEcosystem(request, ctx, kv, false),
                    loadCustomizationBaselineAndLive(kv, now, false)
                ]);

                // Validasi ganda server-side "Kunci Master ALTA" untuk semua skin Custom HTML+CSS
                const fxLogsToAdd = [];
                const cleanBody = JSON.parse(JSON.stringify(body));
                const validateSkinFxSlot = async (skinObj, fallbackId, slotLabel) => {
                    if (!skinObj || typeof skinObj !== 'object' || skinObj.deleted === true) return { ok: true };
                    const sid = altaFxSafeScopeId(skinObj.id || fallbackId || 'SKIN');
                    const fxMode = String(skinObj.fxMode || 'preset').toLowerCase();
                    const hasRawCustom = skinObj.customHtml !== undefined || skinObj.customCss !== undefined;
                    const nonEmptyRaw = Boolean(String(skinObj.customHtml || '').trim() || String(skinObj.customCss || '').trim());
                    if (fxMode !== 'custom' && !nonEmptyRaw) {
                        skinObj.fxMode = 'preset';
                        skinObj.sanitizedHtml = '';
                        skinObj.scopedCss = '';
                        skinObj.fxHash = '';
                        delete skinObj.customHtml;
                        delete skinObj.customCss;
                        return { ok: true };
                    }
                    const htmlIn = hasRawCustom ? skinObj.customHtml : skinObj.sanitizedHtml;
                    const cssIn = hasRawCustom ? skinObj.customCss : skinObj.scopedCss;
                    const check = altaValidateSkinFx({ skinId: sid, customHtml: htmlIn, customCss: cssIn });
                    if (!check.ok) {
                        return { ok: false, skinId: sid, slotLabel, errors: check.errors };
                    }
                    const fxHash = await altaComputeFxHashHex(check.skinId, check.sanitizedHtml, check.scopedCss);
                    skinObj.fxMode = 'custom';
                    skinObj.sanitizedHtml = check.sanitizedHtml;
                    skinObj.scopedCss = check.scopedCss;
                    skinObj.fxHash = fxHash;
                    delete skinObj.customHtml;
                    delete skinObj.customCss;
                    fxLogsToAdd.push({
                        at: now,
                        atWita: formatWitaDateTime(now),
                        skinId: check.skinId,
                        status: 'LOLOS',
                        action: slotLabel,
                        summary: `${check.stats.bytes}B, ${check.stats.nodes} node, ${check.stats.keyframes} kf`,
                        errorCount: 0,
                        rules: []
                    });
                    return { ok: true };
                };

                if (cleanBody.skinOverrides && typeof cleanBody.skinOverrides === 'object') {
                    for (const [k, v] of Object.entries(cleanBody.skinOverrides)) {
                        const r = await validateSkinFxSlot(v, k, 'skinOverrides');
                        if (!r.ok) {
                            const prevLogs = Array.isArray(curData.live.fxAuditLogs) ? curData.live.fxAuditLogs.slice(0, 49) : [];
                            curData.live.fxAuditLogs = [{
                                at: now,
                                atWita: formatWitaDateTime(now),
                                skinId: r.skinId,
                                status: 'DITOLAK',
                                action: r.slotLabel,
                                summary: r.errors.slice(0, 3).map(e => `${e.rule}: ${e.message}`).join(' | ').slice(0, 180),
                                errorCount: r.errors.length,
                                rules: r.errors.slice(0, 8).map(e => e.rule)
                            }, ...prevLogs];
                            curData.live.integrityHash = await computeCustomizationLiveHash(curData.live);
                            await kv.setItem(CUSTOMIZATION_LIVE_KEY, JSON.stringify(curData.live));
                            await purgeHybridEdgeKeys(request, [CUSTOMIZATION_LIVE_KEY]);
                            return jsonResponse({
                                ok: false,
                                code: 'FX_POLICY_VIOLATION',
                                skinId: r.skinId,
                                error: 'Kode efek avatar ditolak oleh Kunci Master ALTA.',
                                errors: r.errors
                            }, 400);
                        }
                    }
                }
                if (Array.isArray(cleanBody.extraSkins)) {
                    for (let i = 0; i < cleanBody.extraSkins.length; i++) {
                        const r = await validateSkinFxSlot(cleanBody.extraSkins[i], `SKIN_${i}`, 'extraSkins');
                        if (!r.ok) {
                            const prevLogs = Array.isArray(curData.live.fxAuditLogs) ? curData.live.fxAuditLogs.slice(0, 49) : [];
                            curData.live.fxAuditLogs = [{
                                at: now,
                                atWita: formatWitaDateTime(now),
                                skinId: r.skinId,
                                status: 'DITOLAK',
                                action: r.slotLabel,
                                summary: r.errors.slice(0, 3).map(e => `${e.rule}: ${e.message}`).join(' | ').slice(0, 180),
                                errorCount: r.errors.length,
                                rules: r.errors.slice(0, 8).map(e => e.rule)
                            }, ...prevLogs];
                            curData.live.integrityHash = await computeCustomizationLiveHash(curData.live);
                            await kv.setItem(CUSTOMIZATION_LIVE_KEY, JSON.stringify(curData.live));
                            await purgeHybridEdgeKeys(request, [CUSTOMIZATION_LIVE_KEY]);
                            return jsonResponse({
                                ok: false,
                                code: 'FX_POLICY_VIOLATION',
                                skinId: r.skinId,
                                error: 'Kode efek avatar ditolak oleh Kunci Master ALTA.',
                                errors: r.errors
                            }, 400);
                        }
                    }
                }

                const nextLive = sanitizeCustomizationLiveInput(
                    cleanBody,
                    curData.live,
                    now,
                    Array.isArray(ecosystem.glbAllowedHosts) && ecosystem.glbAllowedHosts.length ? ecosystem.glbAllowedHosts : DEFAULT_GLB_ALLOWED_HOSTS,
                    clampNumber(ecosystem.glbMaxSizeMb, 1, 5, MAX_GLB_FILE_SIZE_MB)
                );
                if (fxLogsToAdd.length > 0) {
                    const prevLogs = Array.isArray(nextLive.fxAuditLogs) ? nextLive.fxAuditLogs : [];
                    nextLive.fxAuditLogs = [...fxLogsToAdd.reverse(), ...prevLogs].slice(0, 50);
                }
                nextLive.liveVersion = Math.max(1, parseInt(curData.live.liveVersion, 10) || 1) + 1;
                nextLive.integrityHash = await computeCustomizationLiveHash(nextLive);
                await kv.setItem(CUSTOMIZATION_LIVE_KEY, JSON.stringify(nextLive));
                await purgeHybridEdgeKeys(request, [CUSTOMIZATION_LIVE_KEY]);
                const merged = mergeCustomizationConfig(curData.baseline, nextLive);
                return jsonResponse({
                    ok: true,
                    saved: true,
                    liveVersion: nextLive.liveVersion,
                    live: nextLive,
                    baseline: curData.baseline,
                    merged,
                    serverTime: now
                }, 200, {
                    'Cache-Control': 'no-store, no-cache, private, max-age=0',
                    'Vary': 'Origin',
                    'X-Alta-Customization-Version': String(nextLive.liveVersion)
                });
            }

            // ---------- RUANG WAWANCARA ALTA (HYBRID CONFIG, CHAOS, TX & ONLINE ROOM) ----------
            if (path === '/api/interview/live' && request.method === 'GET') {
                const now = Date.now();
                const { baseline, live, merged } = await loadInterviewBaselineAndLive(kv, now, false);
                const includeStats = url.searchParams.get('includeStats') === '1';
                let isAdminReq = false;
                if (includeStats) {
                    const auth = await checkAdminOrMasterAuth(request, env, kv, true).catch(() => ({ ok: false }));
                    isAdminReq = Boolean(auth && auth.ok);
                }
                const publicLive = {
                    schemaVersion: 1,
                    liveVersion: live.liveVersion || 1,
                    updatedAt: live.updatedAt || now,
                    updatedAtWita: live.updatedAtWita || formatWitaDateTime(now),
                    enabled: live.enabled,
                    maintenanceMessage: live.maintenanceMessage,
                    modes: live.modes,
                    persona: live.persona,
                    timers: live.timers,
                    economy: live.economy,
                    audio: live.audio,
                    blockedWords: live.blockedWords,
                    titles: live.titles,
                    roastRules: live.roastRules,
                    rainQuotes: live.rainQuotes,
                    activeChaosEvent: (live.activeChaosEvent && Number(live.activeChaosEvent.expiresAt) > now) ? live.activeChaosEvent : null,
                    integrityHash: live.integrityHash || ''
                };
                if (isAdminReq) {
                    publicLive.stats = live.stats || { DITERIMA: 0, DITOLAK: 0, MAGANG: 0, DIUSIR: 0, totalFeeToVault: 0, totalRewardPaid: 0 };
                    publicLive.recentReports = Array.isArray(live.recentReports) ? live.recentReports : [];
                }
                return jsonResponse({
                    ok: true,
                    liveVersion: publicLive.liveVersion,
                    live: publicLive,
                    baseline,
                    merged,
                    serverTime: now
                }, 200, {
                    'Cache-Control': 'no-store, no-cache, private, max-age=0',
                    'Vary': 'Origin',
                    'X-Alta-Interview-Version': String(publicLive.liveVersion)
                });
            }

            if (path === '/api/interview/live' && (request.method === 'POST' || request.method === 'PUT')) {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
                const body = await request.json().catch(() => null);
                if (!body || typeof body !== 'object') {
                    return jsonResponse({ ok: false, error: 'Payload konfigurasi wawancara tidak valid.' }, 400);
                }
                const now = Date.now();
                const curData = await loadInterviewBaselineAndLive(kv, now, false);
                const nextLive = sanitizeInterviewLivePatch(body, curData.live, now, curData.baseline);
                nextLive.liveVersion = Math.max(1, parseInt(curData.live.liveVersion, 10) || 1) + 1;
                nextLive.integrityHash = await computeInterviewLiveHash(nextLive);
                await kv.setItem(INTERVIEW_LIVE_KEY, JSON.stringify(nextLive));
                await purgeHybridEdgeKeys(request, [INTERVIEW_LIVE_KEY]);
                const merged = mergeInterviewConfig(curData.baseline, nextLive, now);
                return jsonResponse({
                    ok: true,
                    saved: true,
                    liveVersion: nextLive.liveVersion,
                    live: nextLive,
                    baseline: curData.baseline,
                    merged,
                    serverTime: now
                }, 200, {
                    'Cache-Control': 'no-store, no-cache, private, max-age=0',
                    'Vary': 'Origin',
                    'X-Alta-Interview-Version': String(nextLive.liveVersion)
                });
            }

            if (path === '/api/interview/tx' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && (body.accountId || body.playerId));
                const rawSecret = body && (body.playerSecret || body.playerKey || request.headers.get('X-Player-Secret') || '');
                const action = String((body && body.action) || 'complete').trim().toLowerCase();
                if (!isValidAccountId(accId)) {
                    return jsonResponse({ ok: false, error: 'accountId / playerId tidak valid.' }, 400);
                }
                if (action !== 'enter' && action !== 'complete') {
                    return jsonResponse({ ok: false, error: 'Action wawancara tidak valid.' }, 400);
                }
                const now = Date.now();
                const [{ ecosystem }, { vault }, playerDoc, intData] = await Promise.all([
                    getValidatedEcosystem(request, ctx, kv),
                    loadGoldVaultWithMintTick(kv, now),
                    kvGetJson(kv, `player:${accId}`).catch(() => null),
                    loadInterviewBaselineAndLive(kv, now, false)
                ]);
                if (!playerDoc || typeof playerDoc !== 'object') {
                    return jsonResponse({ ok: false, error: 'Akun pemain belum terdaftar di server.' }, 404);
                }
                const authCheck = await verifyPlayerSecretForPurchase(kv, accId, rawSecret, playerDoc);
                if (!authCheck.ok) {
                    return jsonResponse({ ok: false, code: authCheck.code, error: authCheck.error }, authCheck.status);
                }
                if (playerDoc.cheatFlagged) {
                    return jsonResponse({ ok: false, cheatFlagged: true, error: 'Akun ditandai anti-cheat.' }, 403);
                }

                const merged = intData.merged;
                const live = intData.live;
                const econ = merged.economy || {};
                const serverFee = Math.max(0, Math.floor(Number(econ.entryFeeGold) || 0));
                const serverRewAcc = Math.max(0, Math.floor(Number(econ.rewardAcceptedGold) || 0));
                const serverRewInt = Math.max(0, Math.floor(Number(econ.rewardInternGold) || 0));

                const checkExp = (val, srv) => val === undefined || val === null || Math.floor(Number(val)) === srv;
                if (
                    !checkExp(body.expectedEntryFee, serverFee) ||
                    !checkExp(body.expectedRewardAccepted, serverRewAcc) ||
                    !checkExp(body.expectedRewardIntern, serverRewInt)
                ) {
                    return jsonResponse({
                        ok: false,
                        code: 'CONFIG_CHANGED',
                        error: 'Pengaturan biaya/hadiah wawancara baru diubah Admin. Silakan coba ulang.',
                        liveVersion: live.liveVersion,
                        config: merged
                    }, 409);
                }

                const txIdBase = sanitizePlainText((body && body.txId) || `INT_${now.toString(36)}`, 64);
                const fullTxId = `${txIdBase}_${action.toUpperCase()}`;
                if (hasProcessedTx(vault, fullTxId)) {
                    return jsonResponse({
                        ok: true,
                        duplicate: true,
                        gold: getAuthoritativePlayerGold(playerDoc),
                        interviewTitles: Array.isArray(playerDoc.interviewTitles) ? playerDoc.interviewTitles : [],
                        serverTime: now
                    }, 200);
                }

                let goldMoved = false;
                let rewardGold = 0;
                let walletEmpty = false;
                let dailyLimitReached = false;
                let rewardSource = '';

                if (action === 'enter') {
                    if (!merged.enabled) {
                        return jsonResponse({ ok: false, error: 'Ruang Wawancara sedang ditutup sementara oleh Admin.' }, 403);
                    }
                    const pGold = getAuthoritativePlayerGold(playerDoc);
                    if (pGold < serverFee) {
                        return jsonResponse({ ok: false, error: `Gold tidak cukup untuk tiket masuk (${serverFee} G, saldo ${pGold} G).` }, 400);
                    }
                    if (serverFee > 0) {
                        syncGoldIntoPlayerDoc(playerDoc, pGold - serverFee);
                        vault.adminVaultGold += serverFee;
                        vault.ledgerVersion += 1;
                        vault.updatedAt = now;
                        recordProcessedTx(vault, fullTxId, { type: 'INTERVIEW_FEE', accountId: accId, gold: serverFee });
                        goldMoved = true;
                        live.stats = live.stats || { DITERIMA: 0, DITOLAK: 0, MAGANG: 0, DIUSIR: 0, totalFeeToVault: 0, totalRewardPaid: 0 };
                        live.stats.totalFeeToVault = Math.max(0, Math.floor(Number(live.stats.totalFeeToVault) || 0)) + serverFee;
                    }
                } else {
                    const verdicts = ['DITERIMA', 'DITOLAK', 'MAGANG', 'DIUSIR'];
                    const verdict = verdicts.includes(String(body.verdict || '').toUpperCase())
                        ? String(body.verdict).toUpperCase()
                        : 'MAGANG';
                    const titleId = sanitizePlainText(body.titleId || '', 64).toUpperCase().replace(/[^A-Z0-9_-]/g, '_');

                    // Simpan koleksi gelar terisolasi di dokumen pemain
                    const titlesSet = new Set(Array.isArray(playerDoc.interviewTitles) ? playerDoc.interviewTitles : []);
                    if (titleId) titlesSet.add(titleId);
                    playerDoc.interviewTitles = Array.from(titlesSet).slice(0, 60);

                    // Hitung batas klaim hadiah harian WITA
                    const todayKey = getWitaDateKey(now);
                    const dailyLimit = Math.max(0, Math.floor(Number(econ.dailyRewardLimit) || 0));
                    const pDaily = (playerDoc.interviewDaily && typeof playerDoc.interviewDaily === 'object') ? playerDoc.interviewDaily : { date: todayKey, count: 0 };
                    const usedToday = pDaily.date === todayKey ? (parseInt(pDaily.count, 10) || 0) : 0;

                    const wantGold = verdict === 'DITERIMA' ? serverRewAcc : (verdict === 'MAGANG' ? serverRewInt : 0);
                    if (wantGold > 0) {
                        if (usedToday >= dailyLimit) {
                            dailyLimitReached = true;
                        } else {
                            const walletMode = String(econ.rewardSourceWallet || 'vault');
                            if (walletMode === 'vault') {
                                if (vault.adminVaultGold >= wantGold) {
                                    vault.adminVaultGold -= wantGold;
                                    rewardGold = wantGold;
                                    rewardSource = 'Brankas Admin';
                                } else {
                                    walletEmpty = true;
                                }
                            } else {
                                const poolTotal = (vault.quizPoolGold || 0) + (vault.towerPoolGold || 0);
                                if (poolTotal >= wantGold) {
                                    let rem = wantGold;
                                    const cutQuiz = Math.min(vault.quizPoolGold || 0, rem);
                                    vault.quizPoolGold = (vault.quizPoolGold || 0) - cutQuiz;
                                    rem -= cutQuiz;
                                    if (rem > 0) {
                                        vault.towerPoolGold = (vault.towerPoolGold || 0) - rem;
                                    }
                                    rewardGold = wantGold;
                                    rewardSource = 'Kas Menara & Kuis';
                                } else {
                                    walletEmpty = true;
                                }
                            }
                            if (rewardGold > 0) {
                                syncGoldIntoPlayerDoc(playerDoc, getAuthoritativePlayerGold(playerDoc) + rewardGold);
                                vault.ledgerVersion += 1;
                                vault.updatedAt = now;
                                recordProcessedTx(vault, fullTxId, { type: 'INTERVIEW_REWARD', accountId: accId, gold: rewardGold, source: rewardSource });
                                playerDoc.interviewDaily = { date: todayKey, count: usedToday + 1 };
                                goldMoved = true;
                            }
                        }
                    }

                    // Update statistik & laporan ringkas
                    live.stats = live.stats || { DITERIMA: 0, DITOLAK: 0, MAGANG: 0, DIUSIR: 0, totalFeeToVault: 0, totalRewardPaid: 0 };
                    live.stats[verdict] = (parseInt(live.stats[verdict], 10) || 0) + 1;
                    live.stats.totalRewardPaid = Math.max(0, Math.floor(Number(live.stats.totalRewardPaid) || 0)) + rewardGold;
                    const rep = {
                        at: now,
                        witaTime: formatWitaDateTime(now),
                        verdict,
                        mode: sanitizePlainText(body.mode || 'soloApplicant', 24),
                        titleId,
                        rewardGold
                    };
                    live.recentReports = [rep].concat(Array.isArray(live.recentReports) ? live.recentReports : []).slice(0, 50);
                }

                playerDoc.stateRevision = (Math.max(0, parseInt(playerDoc.stateRevision, 10) || 0)) + 1;
                playerDoc.updatedAt = now;
                await kv.setItem(`player:${accId}`, JSON.stringify(playerDoc));

                if (goldMoved) {
                    await sealVaultHash(kv, vault);
                    await kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault));
                    await appendChainBlock(kv, env, action === 'enter' ? 'INTERVIEW_TICKET' : 'INTERVIEW_REWARD', {
                        txId: fullTxId,
                        accountId: accId,
                        action,
                        feeGold: action === 'enter' ? serverFee : 0,
                        rewardGold,
                        rewardSource
                    }, vault, ecosystem, now).catch(() => {});
                }

                live.updatedAt = now;
                live.updatedAtWita = formatWitaDateTime(now);
                live.integrityHash = await computeInterviewLiveHash(live);
                await kv.setItem(INTERVIEW_LIVE_KEY, JSON.stringify(live));
                await purgeHybridEdgeKeys(request, [`player:${accId}`, INTERVIEW_LIVE_KEY].concat(goldMoved ? [ECONOMY_VAULT_KEY] : []));

                return jsonResponse({
                    ok: true,
                    action,
                    feeGold: action === 'enter' ? serverFee : 0,
                    rewardGold,
                    rewardSource,
                    walletEmpty,
                    dailyLimitReached,
                    gold: getAuthoritativePlayerGold(playerDoc),
                    interviewTitles: Array.isArray(playerDoc.interviewTitles) ? playerDoc.interviewTitles : [],
                    liveVersion: live.liveVersion,
                    serverTime: now
                }, 200, { 'X-Alta-Interview-Version': String(live.liveVersion) });
            }

            // Helper: profanity mask using interview blockedWords
            const maskRoomText = (raw, blockedList, maxLen) => {
                let s = sanitizePlainText(raw || '', maxLen || 140);
                const list = Array.isArray(blockedList) ? blockedList : [];
                for (let i = 0; i < list.length; i++) {
                    const w = String(list[i] || '').trim().toLowerCase();
                    if (!w || w.length < 2) continue;
                    const esc = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                    s = s.replace(new RegExp(`\\b${esc}\\b`, 'gi'), '*'.repeat(Math.min(6, w.length)));
                }
                return s;
            };

            const resolveRoomActor = async (body, allowGuestIssue) => {
                const rawAcc = body && (body.accountId || body.playerId);
                const accId = rawAcc ? normalizeAccountId(rawAcc) : '';
                const rawSecret = body && (body.playerSecret || body.playerKey || request.headers.get('X-Player-Secret') || '');
                if (accId && isValidAccountId(accId) && rawSecret) {
                    const playerDoc = await kvGetJson(kv, `player:${accId}`).catch(() => null);
                    if (!playerDoc) return { ok: false, status: 404, error: 'Akun pemain tidak ditemukan.' };
                    const authCheck = await verifyPlayerSecretForPurchase(kv, accId, rawSecret, playerDoc);
                    if (!authCheck.ok) return { ok: false, status: authCheck.status || 401, code: authCheck.code, error: authCheck.error };
                    return {
                        ok: true,
                        actorId: accId,
                        isGuest: false,
                        name: sanitizePlainText(body.playerName || playerDoc.playerName || 'Pemain', 20) || 'Pemain',
                        guestToken: ''
                    };
                }
                const gt = sanitizePlainText((body && body.guestToken) || '', 48);
                if (gt && /^GST-[A-Z0-9]{10,24}$/.test(gt)) {
                    return {
                        ok: true,
                        actorId: gt,
                        isGuest: true,
                        name: sanitizePlainText((body && body.playerName) || 'Tamu Lokal', 20) || 'Tamu Lokal',
                        guestToken: gt
                    };
                }
                if (allowGuestIssue) {
                    const rand = (Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-6)).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 14);
                    const issued = `GST-${rand}`;
                    return {
                        ok: true,
                        actorId: issued,
                        isGuest: true,
                        name: sanitizePlainText((body && body.playerName) || 'Tamu Lokal', 20) || 'Tamu Lokal',
                        guestToken: issued
                    };
                }
                return { ok: false, status: 401, error: 'Diperlukan akun terverifikasi atau token tamu room yang valid.' };
            };

            const prunePublicRoomIndex = async (nowMs) => {
                const rawIdx = await kvGetJson(kv, INTERVIEW_ROOM_PUBLIC_KEY).catch(() => null);
                const list = Array.isArray(rawIdx) ? rawIdx : [];
                return list.filter(item => item && item.roomCode && Number(item.expiresAt) > nowMs && item.status === 'waiting').slice(0, 20);
            };

            if (path === '/api/interview/room/list' && request.method === 'GET') {
                const now = Date.now();
                const pruned = await prunePublicRoomIndex(now);
                return jsonResponse({ ok: true, rooms: pruned.slice(0, 10), serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
            }

            if (
                (path === '/api/interview/room/create' || path === '/api/interview/room/join' || path === '/api/interview/room/action' || path === '/api/interview/room/leave') &&
                request.method === 'POST'
            ) {
                const now = Date.now();
                const intData = await loadInterviewBaselineAndLive(kv, now, false);
                const body = await request.json().catch(() => null);
                if (path !== '/api/interview/room/leave' && (!intData.merged.modes || !intData.merged.modes.onlineRoom)) {
                    return jsonResponse({ ok: false, code: 'ONLINE_ROOM_DISABLED', error: 'Mode PvP Online sedang dimatikan Admin.' }, 403, STUDIO_NO_STORE_HEADERS);
                }
                const blockedWords = (intData.merged && intData.merged.blockedWords) || [];

                if (path === '/api/interview/room/create') {
                    const actor = await resolveRoomActor(body, true);
                    if (!actor.ok) return jsonResponse({ ok: false, code: actor.code, error: actor.error }, actor.status || 401, STUDIO_NO_STORE_HEADERS);
                    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
                    let code = '';
                    for (let attempt = 0; attempt < 8; attempt++) {
                        let cand = '';
                        for (let i = 0; i < 4; i++) cand += chars[Math.floor(Math.random() * chars.length)];
                        const existing = await kvGetJson(kv, `${INTERVIEW_ROOM_PREFIX}${cand}`).catch(() => null);
                        if (!existing) { code = cand; break; }
                    }
                    if (!code) return jsonResponse({ ok: false, error: 'Gagal membuat kode room unik. Coba lagi.' }, 503, STUDIO_NO_STORE_HEADERS);
                    const subMode = (body && body.subMode) === 'duel_2p' ? 'duel_2p' : 'hrd_vs_applicant';
                    const isPublic = body ? body.isPublic !== false : true;
                    const hostRole = (body && body.role === 'pelamar') ? 'pelamar' : (subMode === 'duel_2p' ? 'pelamar' : 'hrd');
                    const hostName = maskRoomText(actor.name, blockedWords, 20) || 'Host';
                    const room = {
                        code,
                        subMode,
                        isPublic,
                        status: 'waiting',
                        createdAt: now,
                        expiresAt: now + INTERVIEW_ROOM_TTL_SEC * 1000,
                        lastActionAt: 0,
                        lastByActor: {},
                        members: [{ actorId: actor.actorId, name: hostName, role: hostRole, isGuest: actor.isGuest }],
                        events: []
                    };
                    await kv.setItem(`${INTERVIEW_ROOM_PREFIX}${code}`, JSON.stringify(room), { expirationTtl: INTERVIEW_ROOM_TTL_SEC });
                    if (isPublic) {
                        const idx = await prunePublicRoomIndex(now);
                        idx.unshift({ roomCode: code, hostName, subMode, status: 'waiting', createdAt: now, expiresAt: room.expiresAt });
                        await kv.setItem(INTERVIEW_ROOM_PUBLIC_KEY, JSON.stringify(idx.slice(0, 20)), { expirationTtl: INTERVIEW_ROOM_TTL_SEC });
                    }
                    return jsonResponse({ ok: true, roomCode: code, guestToken: actor.guestToken, room, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                }

                const code = String((body && body.roomCode) || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
                if (code.length !== 4) return jsonResponse({ ok: false, error: 'Kode room wajib 4 karakter.' }, 400, STUDIO_NO_STORE_HEADERS);
                const room = await kvGetJson(kv, `${INTERVIEW_ROOM_PREFIX}${code}`).catch(() => null);
                if (!room) return jsonResponse({ ok: false, error: 'Room tidak ditemukan atau sudah kedaluwarsa.' }, 404, STUDIO_NO_STORE_HEADERS);

                if (path === '/api/interview/room/leave') {
                    const actor = await resolveRoomActor(body, false);
                    if (actor.ok) {
                        const leaving = (room.members || []).find(m => m.actorId === actor.actorId);
                        room.members = (room.members || []).filter(m => m.actorId !== actor.actorId);
                        if (leaving) {
                            room.events = (Array.isArray(room.events) ? room.events : []).concat([{
                                id: `${now.toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
                                at: now,
                                type: 'leave',
                                byName: leaving.name,
                                role: leaving.role
                            }]).slice(-24);
                        }
                        if (room.members.length === 0) {
                            room.status = 'finished';
                        }
                        await kv.setItem(`${INTERVIEW_ROOM_PREFIX}${code}`, JSON.stringify(room), { expirationTtl: INTERVIEW_ROOM_TTL_SEC });
                        const idx = (await prunePublicRoomIndex(now)).filter(item => item.roomCode !== code);
                        await kv.setItem(INTERVIEW_ROOM_PUBLIC_KEY, JSON.stringify(idx), { expirationTtl: INTERVIEW_ROOM_TTL_SEC });
                    }
                    return jsonResponse({ ok: true, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                }

                if (path === '/api/interview/room/join') {
                    const actor = await resolveRoomActor(body, true);
                    if (!actor.ok) return jsonResponse({ ok: false, code: actor.code, error: actor.error }, actor.status || 401, STUDIO_NO_STORE_HEADERS);
                    const safeName = maskRoomText(actor.name, blockedWords, 20) || 'Tamu';
                    let existingMember = (room.members || []).find(m => m.actorId === actor.actorId);
                    if (!existingMember) {
                        if ((room.members || []).length >= 2 && room.subMode === 'duel_2p') {
                            return jsonResponse({ ok: false, error: 'Room duel 2 pemain sudah penuh.' }, 400, STUDIO_NO_STORE_HEADERS);
                        }
                        if ((room.members || []).length >= 6) return jsonResponse({ ok: false, error: 'Room penuh.' }, 400, STUDIO_NO_STORE_HEADERS);
                        const hasHrd = (room.members || []).some(m => m.role === 'hrd');
                        const assignedRole = room.subMode === 'duel_2p' ? 'pelamar' : (hasHrd ? 'pelamar' : 'hrd');
                        existingMember = { actorId: actor.actorId, name: safeName, role: assignedRole, isGuest: actor.isGuest };
                        room.members = (room.members || []).concat([existingMember]);
                    }
                    room.status = 'active';
                    room.expiresAt = now + INTERVIEW_ROOM_TTL_SEC * 1000;
                    await kv.setItem(`${INTERVIEW_ROOM_PREFIX}${code}`, JSON.stringify(room), { expirationTtl: INTERVIEW_ROOM_TTL_SEC });
                    if (room.isPublic) {
                        const idx = (await prunePublicRoomIndex(now)).filter(item => item.roomCode !== code);
                        await kv.setItem(INTERVIEW_ROOM_PUBLIC_KEY, JSON.stringify(idx), { expirationTtl: INTERVIEW_ROOM_TTL_SEC });
                    }
                    return jsonResponse({ ok: true, roomCode: code, guestToken: actor.guestToken, assignedRole: existingMember.role, room, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                }

                // /api/interview/room/action
                const actor = await resolveRoomActor(body, false);
                if (!actor.ok) return jsonResponse({ ok: false, code: actor.code, error: actor.error }, actor.status || 401, STUDIO_NO_STORE_HEADERS);
                const member = (room.members || []).find(m => m.actorId === actor.actorId);
                if (!member) return jsonResponse({ ok: false, error: 'Anda bukan anggota room ini.' }, 403, STUDIO_NO_STORE_HEADERS);

                room.lastByActor = room.lastByActor && typeof room.lastByActor === 'object' ? room.lastByActor : {};
                const prevTs = Number(room.lastByActor[actor.actorId]) || 0;
                const actionType = String((body && body.actionType) || 'answer').toLowerCase();
                if (actionType !== 'ai_takeover' && (now - prevTs) < 3000) {
                    return jsonResponse({ ok: false, code: 'COOLDOWN', error: 'Jeda pesan 3 detik. Tunggu sebentar ya.' }, 429, STUDIO_NO_STORE_HEADERS);
                }
                const allowedTypes = ['question', 'answer', 'verdict', 'comment', 'ai_takeover'];
                if (!allowedTypes.includes(actionType)) {
                    return jsonResponse({ ok: false, error: 'Tipe aksi room tidak valid.' }, 400, STUDIO_NO_STORE_HEADERS);
                }
                const allowedVerdicts = ['DITERIMA', 'MAGANG', 'DITOLAK', 'DIUSIR'];
                const payloadObj = (body && body.payload) || {};
                const cleanVerdict = allowedVerdicts.includes(String(payloadObj.verdict || '').toUpperCase())
                    ? String(payloadObj.verdict).toUpperCase()
                    : 'MAGANG';
                const ev = {
                    id: `${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
                    at: now,
                    type: actionType,
                    byName: member.name,
                    role: member.role,
                    text: (actionType === 'verdict') ? '' : maskRoomText(payloadObj.text || '', blockedWords, 140),
                    verdict: (actionType === 'verdict' || actionType === 'ai_takeover') ? cleanVerdict : ''
                };
                room.events = (Array.isArray(room.events) ? room.events : []).concat([ev]).slice(-24);
                room.lastByActor[actor.actorId] = now;
                room.lastActionAt = now;
                if (actionType === 'verdict' || actionType === 'ai_takeover') {
                    room.status = 'finished';
                }
                room.expiresAt = now + INTERVIEW_ROOM_TTL_SEC * 1000;
                await kv.setItem(`${INTERVIEW_ROOM_PREFIX}${code}`, JSON.stringify(room), { expirationTtl: INTERVIEW_ROOM_TTL_SEC });
                return jsonResponse({ ok: true, room, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
            }

            if (path === '/api/interview/room/state' && request.method === 'GET') {
                const code = String(url.searchParams.get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
                if (code.length !== 4) return jsonResponse({ ok: false, error: 'Kode room tidak valid.' }, 400, STUDIO_NO_STORE_HEADERS);
                const room = await kvGetJson(kv, `${INTERVIEW_ROOM_PREFIX}${code}`).catch(() => null);
                if (!room) return jsonResponse({ ok: false, error: 'Room kedaluwarsa.' }, 404, STUDIO_NO_STORE_HEADERS);
                // Strip internal actorIds from public polling state
                const safeRoom = {
                    code: room.code,
                    subMode: room.subMode || 'hrd_vs_applicant',
                    isPublic: Boolean(room.isPublic),
                    status: room.status || 'waiting',
                    createdAt: room.createdAt,
                    expiresAt: room.expiresAt,
                    members: (room.members || []).map(m => ({ name: m.name, role: m.role, isGuest: Boolean(m.isGuest) })),
                    events: Array.isArray(room.events) ? room.events : []
                };
                return jsonResponse({ ok: true, room: safeRoom, serverTime: Date.now() }, 200, STUDIO_NO_STORE_HEADERS);
            }

            // Optional rate-limited LLM proxy (API key strictly from Cloudflare Secret env.INTERVIEW_LLM_API_KEY)
            if (path === '/api/interview/ai' && request.method === 'POST') {
                const body = await request.json().catch(() => null);
                if (!body || typeof body !== 'object') {
                    return jsonResponse({ ok: false, error: 'Payload AI tidak valid.' }, 400);
                }
                const now = Date.now();
                const curData = await loadInterviewBaselineAndLive(kv, now);
                const llmKey = String((env && env.INTERVIEW_LLM_API_KEY) || '').trim();
                if (curData.merged.aiMode !== 'hybrid_llm' || !llmKey) {
                    return jsonResponse({ ok: true, fallback: true, mode: 'smart_local', reason: !llmKey ? 'LLM secret belum dipasang' : 'Mode smart_local aktif', serverTime: now }, 200);
                }

                const accId = normalizeAccountId(body.accountId || '');
                const rawSecret = body.playerSecret || body.playerKey || request.headers.get('X-Player-Secret') || '';
                if (!accId) {
                    return jsonResponse({ ok: false, error: 'accountId wajib valid.' }, 400);
                }
                const playerDoc = await kvGetJson(kv, `player:${accId}`).catch(() => null);
                const secCheck = await verifyPlayerSecretForPurchase(kv, accId, rawSecret, playerDoc);
                if (!secCheck.ok) {
                    return jsonResponse({ ok: false, code: secCheck.code, error: secCheck.error }, secCheck.status || 401);
                }

                // Per-player rate limit (max 6 req / 60s)
                const rlKey = `int_ai_rl:${accId}`;
                const rlRec = await kvGetJson(kv, rlKey).catch(() => null);
                const winStart = (rlRec && Number(rlRec.resetAt) > now) ? Number(rlRec.windowStart) : now;
                const resetAt = (rlRec && Number(rlRec.resetAt) > now) ? Number(rlRec.resetAt) : (now + 60000);
                const count = (rlRec && Number(rlRec.resetAt) > now) ? (parseInt(rlRec.count, 10) || 0) : 0;
                if (count >= 6) {
                    return jsonResponse({ ok: true, fallback: true, mode: 'smart_local', reason: 'rate_limited', serverTime: now }, 200);
                }
                await kv.setItem(rlKey, JSON.stringify({ windowStart: winStart, resetAt, count: count + 1 }), { expirationTtl: 90 }).catch(() => {});

                const qText = sanitizePlainText(body.question || '', 180);
                const ansText = sanitizePlainText(body.answer || '', 260);
                const topic = sanitizePlainText(body.topic || 'umum', 32);
                const turnIdx = Math.max(1, Math.min(3, parseInt(body.turnIndex, 10) || 1));
                const forceVerdict = Boolean(body.forceVerdict);
                const roast = ['santai', 'komedi', 'pedas'].includes(String(body.roastLevel || '').toLowerCase()) ? String(body.roastLevel).toLowerCase() : 'komedi';
                const chaosId = sanitizePlainText(body.chaosId || '', 32);

                const sysPrompt = `Kamu adalah HRD ALTA (Bahasa Indonesia natural, gaya ${roast}, tanpa kalimat robotik). Kembalikan JSON ketat dengan kunci: reply (string max 240), mood (ramah|curiga|judes|panik|ngantuk|ceo), verdict (DITERIMA|MAGANG|DITOLAK|DIUSIR atau "" jika tanya balik), followUp (string opsional max 160), reason (string max 140), suggestedTitle (string max 48). Turn ${turnIdx}/3, forceVerdict=${forceVerdict}, chaos=${chaosId || 'none'}.`;
                const userPrompt = `Topik: ${topic}\nPertanyaan: ${qText}\nJawaban pelamar: ${ansText}`;
                const llmUrl = String((env && env.INTERVIEW_LLM_URL) || 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions').trim();
                const llmModel = String((env && env.INTERVIEW_LLM_MODEL) || 'gemini-2.0-flash').trim();

                const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
                const tId = ctrl ? setTimeout(() => ctrl.abort(), 5000) : null;
                try {
                    const upstream = await fetch(llmUrl, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Authorization': `Bearer ${llmKey}`
                        },
                        signal: ctrl ? ctrl.signal : undefined,
                        body: JSON.stringify({
                            model: llmModel,
                            temperature: 0.85,
                            max_tokens: 220,
                            response_format: { type: 'json_object' },
                            messages: [
                                { role: 'system', content: sysPrompt },
                                { role: 'user', content: userPrompt }
                            ]
                        })
                    });
                    if (tId) clearTimeout(tId);
                    if (!upstream.ok) {
                        return jsonResponse({ ok: true, fallback: true, mode: 'smart_local', reason: `upstream_${upstream.status}`, serverTime: now }, 200);
                    }
                    const upJson = await upstream.json().catch(() => null);
                    const rawContent = upJson && upJson.choices && upJson.choices[0] && upJson.choices[0].message && upJson.choices[0].message.content;
                    let parsed = null;
                    try { parsed = typeof rawContent === 'string' ? JSON.parse(rawContent) : null; } catch (_) {}
                    if (!parsed || typeof parsed !== 'object' || !parsed.reply) {
                        return jsonResponse({ ok: true, fallback: true, mode: 'smart_local', reason: 'invalid_json', serverTime: now }, 200);
                    }
                    const allowedMoods = ['ramah', 'curiga', 'judes', 'panik', 'ngantuk', 'ceo'];
                    const allowedVerdicts = ['DITERIMA', 'MAGANG', 'DITOLAK', 'DIUSIR'];
                    const cleanMood = allowedMoods.includes(String(parsed.mood || '').toLowerCase()) ? String(parsed.mood).toLowerCase() : 'judes';
                    const cleanVerdictRaw = String(parsed.verdict || '').toUpperCase();
                    const cleanData = {
                        reply: sanitizePlainText(parsed.reply, 280),
                        mood: cleanMood,
                        verdict: allowedVerdicts.includes(cleanVerdictRaw) ? cleanVerdictRaw : (forceVerdict ? 'MAGANG' : ''),
                        followUp: forceVerdict ? '' : sanitizePlainText(parsed.followUp || '', 170),
                        reason: sanitizePlainText(parsed.reason || '', 160),
                        suggestedTitle: sanitizePlainText(parsed.suggestedTitle || '', 56)
                    };
                    return jsonResponse({ ok: true, fallback: false, mode: 'hybrid_llm', data: cleanData, serverTime: now }, 200, {
                        'Cache-Control': 'no-store, no-cache, private, max-age=0'
                    });
                } catch (_) {
                    if (tId) clearTimeout(tId);
                    return jsonResponse({ ok: true, fallback: true, mode: 'smart_local', reason: 'timeout_or_error', serverTime: now }, 200);
                }
            }

            // ---------- PT SISTEM ALTA STUDIO (/studio/*) ----------
            const cleanStudioText = (raw, maxLen) => sanitizePlainText(String(raw || '').replace(/[<>]/g, ''), maxLen || 120);
            const stripPhotoFromObj = (obj) => {
                if (!obj || typeof obj !== 'object') return {};
                const copy = Object.assign({}, obj);
                delete copy.photoDataUrl;
                delete copy.playerSecret;
                delete copy.playerKey;
                return copy;
            };
            const isFreshWebAuthnAdmin = (authRes) => {
                if (!authRes || !authRes.ok) return false;
                const sess = authRes.session || {};
                const layer = String(sess.layer || authRes.mode || '').toLowerCase();
                return layer === 'webauthn_es256' || authRes.mode === 'master_session';
            };
            const loadStudioCatalogMerged = async () => {
                const overridesRaw = await kvGetJson(kv, STUDIO_CATALOG_KEY).catch(() => null);
                const overrides = Array.isArray(overridesRaw) ? overridesRaw : [];
                const merged = [];
                for (let i = 0; i < STUDIO_DEFAULT_CATALOG.length; i++) {
                    const base = STUDIO_DEFAULT_CATALOG[i];
                    const ov = overrides.find(x => x && x.id === base.id) || {};
                    const revList = await kvGetJson(kv, `${STUDIO_REVIEWS_PREFIX}${base.id}`).catch(() => null);
                    const revs = Array.isArray(revList) ? revList : [];
                    const avg = revs.length ? revs.reduce((s, r) => s + (Number(r.rating) || 0), 0) / revs.length : 0;
                    merged.push({
                        id: base.id,
                        name: cleanStudioText(ov.name || base.name, 48),
                        status: ['Live', 'Beta', 'Segera Hadir'].includes(ov.status) ? ov.status : base.status,
                        promoTag: STUDIO_PROMO_TAGS.includes(ov.promoTag) ? ov.promoTag : 'Normal',
                        desc: cleanStudioText(ov.desc || base.desc, 160),
                        href: base.href,
                        avgRating: Math.round(avg * 10) / 10,
                        reviewCount: revs.length
                    });
                }
                return merged;
            };
            const loadStudioWeeklyTarget = async () => {
                const raw = await kvGetJson(kv, STUDIO_TARGET_KEY).catch(() => null);
                if (!raw || typeof raw !== 'object') {
                    return {
                        title: 'Uji Portal Resmi PT SISTEM ALTA v2.11.0',
                        desc: 'Coba seluruh pilar portal & laporkan bug lewat QA Bounty.',
                        progress: 40,
                        rewardLabel: 'Gelar Tester Emas',
                        updatedAt: 0
                    };
                }
                return {
                    title: cleanStudioText(raw.title || 'Target Studio Mingguan', 72),
                    desc: cleanStudioText(raw.desc || '', 160),
                    progress: Math.max(0, Math.min(100, parseInt(raw.progress, 10) || 0)),
                    rewardLabel: cleanStudioText(raw.rewardLabel || '', 48),
                    updatedAt: Number(raw.updatedAt) || 0
                };
            };

            if (path === '/studio/profile' && request.method === 'GET') {
                const accId = normalizeAccountId(url.searchParams.get('accountId') || '');
                const rawSecret = url.searchParams.get('playerSecret') || request.headers.get('X-Player-Secret') || '';
                if (!isValidAccountId(accId)) return jsonResponse({ ok: false, error: 'accountId tidak valid.' }, 400, STUDIO_NO_STORE_HEADERS);
                const playerDoc = await kvGetJson(kv, `player:${accId}`).catch(() => null);
                if (!playerDoc) return jsonResponse({ ok: false, error: 'Akun tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                const authCheck = await verifyPlayerSecretForPurchase(kv, accId, rawSecret, playerDoc);
                if (!authCheck.ok) return jsonResponse({ ok: false, error: authCheck.error }, authCheck.status || 401, STUDIO_NO_STORE_HEADERS);
                const saved = await kvGetJson(kv, `${STUDIO_PROFILES_PREFIX}${accId}`).catch(() => null);
                return jsonResponse({ ok: true, profile: saved ? stripPhotoFromObj(saved) : null, serverTime: Date.now() }, 200, STUDIO_NO_STORE_HEADERS);
            }

            if (path === '/studio/profile' && request.method === 'POST') {
                const now = Date.now();
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && (body.accountId || body.playerId));
                const rawSecret = (body && (body.playerSecret || body.playerKey)) || request.headers.get('X-Player-Secret') || '';
                if (!isValidAccountId(accId)) return jsonResponse({ ok: false, error: 'accountId tidak valid.' }, 400, STUDIO_NO_STORE_HEADERS);
                const playerDoc = await kvGetJson(kv, `player:${accId}`).catch(() => null);
                if (!playerDoc) return jsonResponse({ ok: false, error: 'Akun tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                const authCheck = await verifyPlayerSecretForPurchase(kv, accId, rawSecret, playerDoc);
                if (!authCheck.ok) return jsonResponse({ ok: false, error: authCheck.error }, authCheck.status || 401, STUDIO_NO_STORE_HEADERS);
                const existing = await kvGetJson(kv, `${STUDIO_PROFILES_PREFIX}${accId}`).catch(() => null);
                const rawProf = stripPhotoFromObj((body && body.profile) || {});
                const allowedSkills = ['Bug Hunter', 'Raja Kuis', 'Penakluk Menara', 'Ahli Fotokopi', 'Speedrunner', 'Tukang Rebahan', 'Kolektor Kupon', 'Sound Engineer'];
                const nikCand = cleanStudioText(rawProf.nikFiktif || '', 24);
                const validNik = /^99\d{2}-\d{4}-\d{4}-\d{4}$/.test(nikCand) ? nikCand : ((existing && existing.nikFiktif) || '9900-0000-0000-0000');
                // Lock memberCode permanently once assigned & enforce global uniqueness across DB
                let validMc = (existing && /^ALTA-[A-Z0-9]{4}$/.test(String(existing.memberCode || '').toUpperCase()))
                    ? String(existing.memberCode).toUpperCase()
                    : '';
                const ensureUniqueMemberCode = async (preferred) => {
                    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
                    const tryClaim = async (cand) => {
                        if (!/^ALTA-[A-Z0-9]{4}$/.test(cand)) return '';
                        const ownerRaw = await kv.getItem(`studio:mcode:${cand}`).catch(() => null);
                        const ownerId = ownerRaw ? normalizeAccountId(ownerRaw) : '';
                        if (!ownerId || ownerId === accId) {
                            await kv.setItem(`studio:mcode:${cand}`, accId);
                            return cand;
                        }
                        return '';
                    };
                    if (preferred) {
                        const claimed = await tryClaim(preferred);
                        if (claimed) return claimed;
                    }
                    for (let attempt = 0; attempt < 16; attempt++) {
                        let suffix = '';
                        for (let i = 0; i < 4; i++) suffix += chars[Math.floor(Math.random() * chars.length)];
                        const claimed = await tryClaim(`ALTA-${suffix}`);
                        if (claimed) return claimed;
                    }
                    return '';
                };
                if (validMc) {
                    const ownerRaw = await kv.getItem(`studio:mcode:${validMc}`).catch(() => null);
                    if (!ownerRaw) {
                        await kv.setItem(`studio:mcode:${validMc}`, accId);
                    } else if (normalizeAccountId(ownerRaw) !== accId) {
                        validMc = await ensureUniqueMemberCode('');
                    }
                } else {
                    const mcCand = cleanStudioText(rawProf.memberCode || '', 12).toUpperCase();
                    const pref = /^ALTA-[A-Z0-9]{4}$/.test(mcCand) ? mcCand : `ALTA-${accId.slice(-4)}`;
                    validMc = await ensureUniqueMemberCode(pref);
                }
                if (!validMc) {
                    return jsonResponse({ ok: false, error: 'Gagal menetapkan memberCode unik. Coba lagi.' }, 409, STUDIO_NO_STORE_HEADERS);
                }
                const safeProf = {
                    memberCode: validMc,
                    nikFiktif: validNik,
                    nickname: cleanStudioText(rawProf.nickname || 'Warga ALTA', 20) || 'Warga ALTA',
                    avatarId: /^av[1-8]$/.test(String(rawProf.avatarId || '')) ? String(rawProf.avatarId) : 'av1',
                    originCity: cleanStudioText(rawProf.originCity || '', 24),
                    education: cleanStudioText(rawProf.education || '', 36),
                    experience: cleanStudioText(rawProf.experience || '', 100),
                    bio: cleanStudioText(rawProf.bio || '', 80),
                    motto: cleanStudioText(rawProf.motto || '', 60),
                    skills: Array.isArray(rawProf.skills) ? Array.from(new Set(rawProf.skills.filter(s => allowedSkills.includes(s)))).slice(0, 2) : [],
                    roleStatus: (existing && existing.roleStatus) ? existing.roleStatus : 'Pelanggan',
                    companyTitle: (existing && existing.companyTitle) ? existing.companyTitle : null,
                    team: (existing && existing.team) ? existing.team : '',
                    teamColor: (existing && existing.teamColor) ? existing.teamColor : '',
                    isTeamLead: Boolean(existing && existing.isTeamLead),
                    frameId: (existing && PT_ALLOWED_FRAMES.includes(existing.frameId || '')) ? (existing.frameId || '') : '',
                    studioTitle: (existing && PT_ALLOWED_STUDIO_TITLES.includes(existing.studioTitle || '')) ? (existing.studioTitle || '') : '',
                    soundTickets: existing ? Math.max(0, Math.min(3, parseInt(existing.soundTickets, 10) || 0)) : 0,
                    joinedAt: (existing && existing.joinedAt) ? existing.joinedAt : cleanStudioText(rawProf.joinedAt || '', 12),
                    updatedAt: now
                };
                if (JSON.stringify(safeProf).length > 1024) {
                    return jsonResponse({ ok: false, error: 'Ukuran profil melebihi batas 1 KB.' }, 400, STUDIO_NO_STORE_HEADERS);
                }
                await kv.setItem(`${STUDIO_PROFILES_PREFIX}${accId}`, JSON.stringify(safeProf));
                return jsonResponse({ ok: true, profile: safeProf, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
            }

            if (path === '/studio/catalog' && request.method === 'GET') {
                const [catalog, weeklyTarget] = await Promise.all([loadStudioCatalogMerged(), loadStudioWeeklyTarget()]);
                return jsonResponse({ ok: true, catalog, weeklyTarget, serverTime: Date.now() }, 200, STUDIO_NO_STORE_HEADERS);
            }

            if (path === '/studio/catalog' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status || 401, STUDIO_NO_STORE_HEADERS);
                const body = await request.json().catch(() => null);
                const items = Array.isArray(body && body.catalog) ? body.catalog : (body && body.item ? [body.item] : []);
                if (!items.length) return jsonResponse({ ok: false, error: 'Data katalog kosong.' }, 400, STUDIO_NO_STORE_HEADERS);
                const prevRaw = await kvGetJson(kv, STUDIO_CATALOG_KEY).catch(() => null);
                const prev = Array.isArray(prevRaw) ? prevRaw.slice() : [];
                items.forEach(it => {
                    if (!it || !STUDIO_DEFAULT_CATALOG.some(b => b.id === it.id)) return;
                    const idx = prev.findIndex(x => x && x.id === it.id);
                    const rec = {
                        id: it.id,
                        name: cleanStudioText(it.name || '', 48),
                        status: ['Live', 'Beta', 'Segera Hadir'].includes(it.status) ? it.status : 'Live',
                        promoTag: STUDIO_PROMO_TAGS.includes(it.promoTag) ? it.promoTag : 'Normal',
                        desc: cleanStudioText(it.desc || '', 160)
                    };
                    if (idx >= 0) prev[idx] = rec; else prev.push(rec);
                });
                await kv.setItem(STUDIO_CATALOG_KEY, JSON.stringify(prev));
                const merged = await loadStudioCatalogMerged();
                return jsonResponse({ ok: true, catalog: merged, serverTime: Date.now() }, 200, STUDIO_NO_STORE_HEADERS);
            }

            if (path === '/studio/target' && request.method === 'GET') {
                const weeklyTarget = await loadStudioWeeklyTarget();
                return jsonResponse({ ok: true, weeklyTarget, serverTime: Date.now() }, 200, STUDIO_NO_STORE_HEADERS);
            }

            if (path === '/studio/target' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status || 401, STUDIO_NO_STORE_HEADERS);
                const body = await request.json().catch(() => null);
                const title = cleanStudioText(body && body.title, 72);
                if (!title) return jsonResponse({ ok: false, error: 'Judul target mingguan wajib diisi.' }, 400, STUDIO_NO_STORE_HEADERS);
                const weeklyTarget = {
                    title,
                    desc: cleanStudioText(body && body.desc, 160),
                    progress: Math.max(0, Math.min(100, parseInt(body && body.progress, 10) || 0)),
                    rewardLabel: cleanStudioText(body && body.rewardLabel, 48),
                    updatedAt: Date.now()
                };
                await kv.setItem(STUDIO_TARGET_KEY, JSON.stringify(weeklyTarget));
                return jsonResponse({ ok: true, weeklyTarget, serverTime: Date.now() }, 200, STUDIO_NO_STORE_HEADERS);
            }

            if (path === '/studio/reviews' && request.method === 'GET') {
                const productId = cleanStudioText(url.searchParams.get('productId') || 'tower', 32);
                const raw = await kvGetJson(kv, `${STUDIO_REVIEWS_PREFIX}${productId}`).catch(() => null);
                const list = Array.isArray(raw) ? raw : [];
                // NEVER expose real playerId/accountId publicly
                const safeList = list.map(r => ({
                    id: r.id,
                    productId: r.productId,
                    rating: r.rating,
                    comment: r.comment,
                    nickname: r.nickname,
                    memberCode: r.memberCode,
                    avatarId: r.avatarId,
                    roleStatus: r.roleStatus,
                    updatedAt: r.updatedAt
                }));
                return jsonResponse({ ok: true, productId, reviews: safeList, serverTime: Date.now() }, 200, STUDIO_NO_STORE_HEADERS);
            }

            if (path === '/studio/reviews' && request.method === 'POST') {
                const now = Date.now();
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && (body.accountId || body.playerId));
                const rawSecret = (body && (body.playerSecret || body.playerKey)) || request.headers.get('X-Player-Secret') || '';
                if (!isValidAccountId(accId)) return jsonResponse({ ok: false, error: 'Akun terverifikasi diperlukan.' }, 401, STUDIO_NO_STORE_HEADERS);
                const playerDoc = await kvGetJson(kv, `player:${accId}`).catch(() => null);
                if (!playerDoc) return jsonResponse({ ok: false, error: 'Akun tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                const authCheck = await verifyPlayerSecretForPurchase(kv, accId, rawSecret, playerDoc);
                if (!authCheck.ok) return jsonResponse({ ok: false, error: authCheck.error }, authCheck.status || 401, STUDIO_NO_STORE_HEADERS);

                const productId = cleanStudioText(body.productId || 'tower', 32);
                if (!STUDIO_DEFAULT_CATALOG.some(c => c.id === productId)) {
                    return jsonResponse({ ok: false, error: 'Produk tidak valid.' }, 400, STUDIO_NO_STORE_HEADERS);
                }
                const rating = Math.max(1, Math.min(5, parseInt(body.rating, 10) || 5));
                const comment = cleanStudioText(body.comment || '', 120);
                if (!comment) return jsonResponse({ ok: false, error: 'Ulasan tidak boleh kosong.' }, 400, STUDIO_NO_STORE_HEADERS);

                const key = `${STUDIO_REVIEWS_PREFIX}${productId}`;
                const raw = await kvGetJson(kv, key).catch(() => null);
                let list = Array.isArray(raw) ? raw.slice() : [];
                const ownerHash = await sha256Hex(`rev:${accId}`);
                const existingIdx = list.findIndex(r => r && r.ownerHash === ownerHash);
                if (existingIdx >= 0 && (now - (Number(list[existingIdx].updatedAt) || 0)) < 10000) {
                    return jsonResponse({ ok: false, error: 'Jeda kirim ulang ulasan 10 detik.' }, 429, STUDIO_NO_STORE_HEADERS);
                }
                const prof = stripPhotoFromObj((body && body.profile) || {});
                const rec = {
                    id: existingIdx >= 0 ? list[existingIdx].id : `REV_${now.toString(36).toUpperCase()}`,
                    ownerHash,
                    productId,
                    rating,
                    comment,
                    nickname: cleanStudioText(prof.nickname || 'Warga ALTA', 20),
                    memberCode: cleanStudioText(prof.memberCode || `ALTA-${accId.slice(-4)}`, 12).toUpperCase(),
                    avatarId: /^av[1-8]$/.test(String(prof.avatarId || '')) ? String(prof.avatarId) : 'av1',
                    roleStatus: cleanStudioText(prof.roleStatus || 'Pelanggan', 20),
                    updatedAt: now
                };
                if (existingIdx >= 0) list[existingIdx] = rec;
                else list.unshift(rec);
                list = list.slice(0, 30);
                await kv.setItem(key, JSON.stringify(list));
                return jsonResponse({
                    ok: true,
                    review: { id: rec.id, productId: rec.productId, rating: rec.rating, comment: rec.comment, nickname: rec.nickname, memberCode: rec.memberCode, avatarId: rec.avatarId, roleStatus: rec.roleStatus, updatedAt: rec.updatedAt },
                    serverTime: now
                }, 200, STUDIO_NO_STORE_HEADERS);
            }

            if (path === '/studio/reviews' && request.method === 'DELETE') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status || 401, STUDIO_NO_STORE_HEADERS);
                const body = await request.json().catch(() => null);
                const productId = cleanStudioText((body && body.productId) || url.searchParams.get('productId') || '', 32);
                const reviewId = cleanStudioText((body && body.reviewId) || url.searchParams.get('reviewId') || '', 48);
                if (!productId || !reviewId) return jsonResponse({ ok: false, error: 'productId dan reviewId wajib.' }, 400, STUDIO_NO_STORE_HEADERS);
                const key = `${STUDIO_REVIEWS_PREFIX}${productId}`;
                const raw = await kvGetJson(kv, key).catch(() => null);
                const next = (Array.isArray(raw) ? raw : []).filter(r => r && r.id !== reviewId);
                await kv.setItem(key, JSON.stringify(next));
                return jsonResponse({ ok: true, count: next.length, serverTime: Date.now() }, 200, STUDIO_NO_STORE_HEADERS);
            }

            if (path === '/studio/qa' && request.method === 'GET') {
                const raw = await kvGetJson(kv, STUDIO_QA_KEY).catch(() => null);
                const list = Array.isArray(raw) ? raw : [];
                if (url.searchParams.get('mine') === '1') {
                    const accId = normalizeAccountId(url.searchParams.get('accountId') || '');
                    const rawSecret = url.searchParams.get('playerSecret') || request.headers.get('X-Player-Secret') || '';
                    if (!isValidAccountId(accId)) return jsonResponse({ ok: false, error: 'accountId tidak valid.' }, 401, STUDIO_NO_STORE_HEADERS);
                    const playerDoc = await kvGetJson(kv, `player:${accId}`).catch(() => null);
                    const authCheck = await verifyPlayerSecretForPurchase(kv, accId, rawSecret, playerDoc);
                    if (!authCheck.ok) return jsonResponse({ ok: false, error: authCheck.error }, authCheck.status || 401, STUDIO_NO_STORE_HEADERS);
                    return jsonResponse({ ok: true, tickets: list.filter(t => t && t.accountId === accId), serverTime: Date.now() }, 200, STUDIO_NO_STORE_HEADERS);
                }
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status || 401, STUDIO_NO_STORE_HEADERS);
                return jsonResponse({ ok: true, tickets: list, serverTime: Date.now() }, 200, STUDIO_NO_STORE_HEADERS);
            }

            if (path === '/studio/qa' && request.method === 'POST') {
                const now = Date.now();
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && (body.accountId || body.playerId));
                const rawSecret = (body && (body.playerSecret || body.playerKey)) || request.headers.get('X-Player-Secret') || '';
                if (!isValidAccountId(accId)) return jsonResponse({ ok: false, error: 'Akun terverifikasi diperlukan.' }, 401, STUDIO_NO_STORE_HEADERS);
                const playerDoc = await kvGetJson(kv, `player:${accId}`).catch(() => null);
                if (!playerDoc) return jsonResponse({ ok: false, error: 'Akun tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                const authCheck = await verifyPlayerSecretForPurchase(kv, accId, rawSecret, playerDoc);
                if (!authCheck.ok) return jsonResponse({ ok: false, error: authCheck.error }, authCheck.status || 401, STUDIO_NO_STORE_HEADERS);

                const category = ['UI', 'Audio', 'Gameplay', 'Ekonomi'].includes(body.category) ? body.category : 'UI';
                const title = cleanStudioText(body.title || '', 50);
                const description = cleanStudioText(body.description || '', 200);
                if (!title || !description) return jsonResponse({ ok: false, error: 'Judul dan deskripsi bug wajib diisi.' }, 400, STUDIO_NO_STORE_HEADERS);

                const raw = await kvGetJson(kv, STUDIO_QA_KEY).catch(() => null);
                let list = Array.isArray(raw) ? raw.slice() : [];
                const myTickets = list.filter(t => t && t.accountId === accId);
                const myActive = myTickets.filter(t => t.status === 'Menunggu' || t.status === 'Tervalidasi');
                if (myActive.length >= 3) return jsonResponse({ ok: false, error: 'Maksimal 3 tiket QA aktif per akun.' }, 400, STUDIO_NO_STORE_HEADERS);
                const lastMine = myTickets.reduce((m, t) => Math.max(m, Number(t.createdAt) || 0), 0);
                if (lastMine && (now - lastMine) < 30000) return jsonResponse({ ok: false, error: 'Jeda kirim laporan QA 30 detik.' }, 429, STUDIO_NO_STORE_HEADERS);

                const ticket = {
                    id: `QA_${now.toString(36).toUpperCase()}_${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
                    accountId: accId,
                    nickname: cleanStudioText(body.nickname || 'Warga ALTA', 20),
                    memberCode: cleanStudioText(body.memberCode || `ALTA-${accId.slice(-4)}`, 12).toUpperCase(),
                    category,
                    title,
                    description,
                    status: 'Menunggu',
                    adminNote: '',
                    bountyGold: 0,
                    bountyPayoutId: '',
                    createdAt: now,
                    updatedAt: now
                };
                list.unshift(ticket);
                list = list.slice(0, 50);
                await kv.setItem(STUDIO_QA_KEY, JSON.stringify(list));
                return jsonResponse({ ok: true, ticket, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
            }

            if (path === '/studio/qa/moderate' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status || 401, STUDIO_NO_STORE_HEADERS);
                const body = await request.json().catch(() => null);
                const ticketId = cleanStudioText(body && body.ticketId, 48);
                const status = ['Menunggu', 'Tervalidasi', 'Selesai', 'Ditolak'].includes(body && body.status) ? body.status : 'Tervalidasi';
                const adminNote = cleanStudioText(body && body.adminNote, 160);
                const raw = await kvGetJson(kv, STUDIO_QA_KEY).catch(() => null);
                const list = Array.isArray(raw) ? raw.slice() : [];
                const idx = list.findIndex(t => t && t.id === ticketId);
                if (idx < 0) return jsonResponse({ ok: false, error: 'Tiket QA tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                list[idx].status = status;
                list[idx].adminNote = adminNote;
                list[idx].updatedAt = Date.now();
                await kv.setItem(STUDIO_QA_KEY, JSON.stringify(list));
                return jsonResponse({ ok: true, ticket: list[idx], serverTime: Date.now() }, 200, STUDIO_NO_STORE_HEADERS);
            }

            if (path === '/studio/qa/bounty' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status || 401, STUDIO_NO_STORE_HEADERS);
                const body = await request.json().catch(() => null);
                if (!body || body.confirmStep2 !== true || !isFreshWebAuthnAdmin(auth)) {
                    return jsonResponse({ ok: false, code: 'FRESH_3LAYER_REQUIRED', error: 'QA Bounty wajib konfirmasi 2 langkah dan verifikasi sesi 3-lapis aktif.' }, 403, STUDIO_NO_STORE_HEADERS);
                }
                const ticketId = cleanStudioText(body.ticketId, 48);
                const amount = Math.max(0, Math.min(500000, Math.floor(Number(body.amountGold) || 0)));
                const walletSource = body.walletSource === 'tower_quiz' ? 'tower_quiz' : 'vault';
                const payoutId = cleanStudioText(body.payoutId || `QAB_${ticketId}`, 64);
                const now = Date.now();

                const raw = await kvGetJson(kv, STUDIO_QA_KEY).catch(() => null);
                const list = Array.isArray(raw) ? raw.slice() : [];
                const idx = list.findIndex(t => t && t.id === ticketId);
                if (idx < 0) return jsonResponse({ ok: false, error: 'Tiket QA tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                const ticket = list[idx];
                if (ticket.bountyPayoutId) {
                    return jsonResponse({ ok: true, duplicate: true, ticket, bountyGold: ticket.bountyGold, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                }

                const [{ ecosystem }, { vault }, playerDoc] = await Promise.all([
                    getValidatedEcosystem(request, ctx, kv),
                    loadGoldVaultWithMintTick(kv, now),
                    kvGetJson(kv, `player:${ticket.accountId}`).catch(() => null)
                ]);
                if (!playerDoc) return jsonResponse({ ok: false, error: 'Akun pelapor tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                if (hasProcessedTx(vault, payoutId)) {
                    return jsonResponse({ ok: true, duplicate: true, ticket, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                }

                let paid = 0;
                if (amount > 0) {
                    if (walletSource === 'vault') {
                        if (vault.adminVaultGold < amount) {
                            return jsonResponse({ ok: false, error: `Saldo Brankas Admin tidak cukup (${vault.adminVaultGold} G).` }, 400, STUDIO_NO_STORE_HEADERS);
                        }
                        vault.adminVaultGold -= amount;
                    } else {
                        const pool = (vault.quizPoolGold || 0) + (vault.towerPoolGold || 0);
                        if (pool < amount) {
                            return jsonResponse({ ok: false, error: `Saldo Kas Menara & Kuis tidak cukup (${pool} G).` }, 400, STUDIO_NO_STORE_HEADERS);
                        }
                        let rem = amount;
                        const cutQuiz = Math.min(vault.quizPoolGold || 0, rem);
                        vault.quizPoolGold = (vault.quizPoolGold || 0) - cutQuiz;
                        rem -= cutQuiz;
                        if (rem > 0) vault.towerPoolGold = (vault.towerPoolGold || 0) - rem;
                    }
                    paid = amount;
                    syncGoldIntoPlayerDoc(playerDoc, getAuthoritativePlayerGold(playerDoc) + paid);
                    playerDoc.stateRevision = (Math.max(0, parseInt(playerDoc.stateRevision, 10) || 0)) + 1;
                    playerDoc.updatedAt = now;
                    vault.ledgerVersion += 1;
                    vault.updatedAt = now;
                    recordProcessedTx(vault, payoutId, { type: 'QA_BOUNTY', ticketId, accountId: ticket.accountId, gold: paid, source: walletSource });
                    await kv.setItem(`player:${ticket.accountId}`, JSON.stringify(playerDoc));
                    await sealVaultHash(kv, vault);
                    await kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault));
                    await appendChainBlock(kv, env, 'QA_BOUNTY', { txId: payoutId, ticketId, accountId: ticket.accountId, gold: paid, source: walletSource }, vault, ecosystem, now).catch(() => {});
                    await purgeHybridEdgeKeys(request, [`player:${ticket.accountId}`, ECONOMY_VAULT_KEY]);
                }

                ticket.status = 'Selesai';
                ticket.bountyGold = paid;
                ticket.bountyPayoutId = payoutId;
                ticket.adminNote = cleanStudioText(body.adminNote || `QA Bounty ${paid} G (${walletSource})`, 160);
                ticket.updatedAt = now;
                list[idx] = ticket;
                await kv.setItem(STUDIO_QA_KEY, JSON.stringify(list));
                return jsonResponse({ ok: true, ticket, bountyGold: paid, walletSource, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
            }

            if (path === '/studio/appeal' && request.method === 'GET') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status || 401, STUDIO_NO_STORE_HEADERS);
                const raw = await kvGetJson(kv, STUDIO_APPEALS_KEY).catch(() => null);
                return jsonResponse({ ok: true, appeals: Array.isArray(raw) ? raw : [], serverTime: Date.now() }, 200, STUDIO_NO_STORE_HEADERS);
            }

            if (path === '/studio/appeal' && request.method === 'POST') {
                const now = Date.now();
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && (body.accountId || body.playerId));
                const rawSecret = (body && (body.playerSecret || body.playerKey)) || request.headers.get('X-Player-Secret') || '';
                if (!isValidAccountId(accId)) return jsonResponse({ ok: false, error: 'Akun terverifikasi diperlukan.' }, 401, STUDIO_NO_STORE_HEADERS);
                const playerDoc = await kvGetJson(kv, `player:${accId}`).catch(() => null);
                if (!playerDoc) return jsonResponse({ ok: false, error: 'Akun tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                const authCheck = await verifyPlayerSecretForPurchase(kv, accId, rawSecret, playerDoc);
                if (!authCheck.ok) return jsonResponse({ ok: false, error: authCheck.error }, authCheck.status || 401, STUDIO_NO_STORE_HEADERS);

                const raw = await kvGetJson(kv, STUDIO_APPEALS_KEY).catch(() => null);
                let list = Array.isArray(raw) ? raw.slice() : [];
                const activeMine = list.find(a => a && a.accountId === accId && a.status === 'pending');
                if (activeMine) return jsonResponse({ ok: false, error: 'Anda masih memiliki Banding Paksa aktif menunggu keputusan Admin.' }, 429, STUDIO_NO_STORE_HEADERS);
                const lastMine = list.filter(a => a && a.accountId === accId).reduce((m, a) => Math.max(m, Number(a.createdAt) || 0), 0);
                if (lastMine && (now - lastMine) < 86400000) {
                    return jsonResponse({ ok: false, error: 'Cooldown Banding Paksa 24 jam aktif.' }, 429, STUDIO_NO_STORE_HEADERS);
                }

                const cv = stripPhotoFromObj((body && body.cv) || {});
                const appeal = {
                    id: `APL_${now.toString(36).toUpperCase()}`,
                    accountId: accId,
                    nickname: cleanStudioText(cv.nickname || 'Pelamar ALTA', 20),
                    memberCode: cleanStudioText(cv.memberCode || `ALTA-${accId.slice(-4)}`, 12).toUpperCase(),
                    skills: Array.isArray(cv.skills) ? cv.skills.slice(0, 2) : [],
                    motto: cleanStudioText(cv.motto || '', 60),
                    verdict: body.verdict === 'DIUSIR' ? 'DIUSIR' : 'DITOLAK',
                    lastAnswer: cleanStudioText(body.lastAnswer || '', 160),
                    reason: cleanStudioText(body.reason || 'Keputusan otomatis HRD', 160),
                    status: 'pending',
                    adminAction: '',
                    adminNote: '',
                    createdAt: now,
                    updatedAt: now
                };
                list.unshift(appeal);
                list = list.slice(0, 20);
                await kv.setItem(STUDIO_APPEALS_KEY, JSON.stringify(list));
                return jsonResponse({ ok: true, appeal, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
            }

            if (path === '/studio/appeal/action' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status || 401, STUDIO_NO_STORE_HEADERS);
                const body = await request.json().catch(() => null);
                const appealId = cleanStudioText(body && body.appealId, 48);
                const act = ['accept', 'challenge', 'reject'].includes(body && body.action) ? body.action : '';
                if (!appealId || !act) return jsonResponse({ ok: false, error: 'appealId dan action wajib valid.' }, 400, STUDIO_NO_STORE_HEADERS);
                const now = Date.now();
                const raw = await kvGetJson(kv, STUDIO_APPEALS_KEY).catch(() => null);
                const list = Array.isArray(raw) ? raw.slice() : [];
                const idx = list.findIndex(a => a && a.id === appealId);
                if (idx < 0) return jsonResponse({ ok: false, error: 'Data Banding Paksa tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                const appeal = list[idx];
                appeal.status = act === 'accept' ? 'accepted' : (act === 'challenge' ? 'challenged' : 'rejected');
                appeal.adminAction = act;
                appeal.adminNote = cleanStudioText(body.adminNote || '', 140);
                appeal.updatedAt = now;
                list[idx] = appeal;
                await kv.setItem(STUDIO_APPEALS_KEY, JSON.stringify(list));
                // ZERO auto-payroll: only updates fictional roleStatus label if accepted
                if (act === 'accept') {
                    const pKey = `${STUDIO_PROFILES_PREFIX}${appeal.accountId}`;
                    const prof = await kvGetJson(kv, pKey).catch(() => null);
                    const nextProf = Object.assign({}, prof || { memberCode: appeal.memberCode, nickname: appeal.nickname }, { roleStatus: 'Magang', companyTitle: 'Jalur Khusus IT', updatedAt: now });
                    await kv.setItem(pKey, JSON.stringify(nextProf));
                }
                return jsonResponse({ ok: true, appeal, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
            }

            // ---------- PT SISTEM ALTA — GELOMBANG 2 (/pt-alta/*) ----------
            if (path.startsWith('/pt-alta/')) {
                const now = Date.now();
                const loadPtMeta = async () => {
                    const m = await kvGetJson(kv, PT_META_KEY).catch(() => null);
                    return Object.assign({
                        schemaVersion: 1,
                        letterSeq: 0,
                        recruitment: { active: false, waveId: '', positionTitle: '', teamId: '', salaryOfferGold: 0, bossNote: '', autoHireAccepted: true, autoHireIntern: false, roomCode: '', expiresAt: 0 },
                        settings: { reimburseCapGold: 500, leaderboardEnabled: true, attendanceAllowanceGold: 0 },
                        bestEmployeeMemberCode: '',
                        bestEmployeeName: '',
                        bestEmployeeMonth: ''
                    }, m && typeof m === 'object' ? m : {});
                };
                const loadPtJobs = async () => {
                    const raw = await kvGetJson(kv, PT_JOBS_KEY).catch(() => null);
                    return (Array.isArray(raw) && raw.length > 0) ? raw.slice(0, PT_LIMITS.JOBS) : PT_DEFAULT_JOBS.map(j => ({ ...j }));
                };
                const loadPtTeams = async () => {
                    const raw = await kvGetJson(kv, PT_TEAMS_KEY).catch(() => null);
                    return (Array.isArray(raw) && raw.length > 0) ? raw.slice(0, PT_LIMITS.TEAMS) : PT_DEFAULT_TEAMS.map(t => ({ ...t, members: [] }));
                };
                const loadPtList = async (key) => {
                    const raw = await kvGetJson(kv, key).catch(() => null);
                    return Array.isArray(raw) ? raw.slice() : [];
                };
                const appendPtAudit = async (actor, action, detail) => {
                    const logs = await loadPtList(PT_AUDIT_KEY);
                    logs.unshift({
                        id: `AUD_${now.toString(36).toUpperCase()}_${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
                        at: now,
                        wita: `${ptWitaParts(now).ymd} ${ptWitaParts(now).hm} WITA`,
                        actor: cleanStudioText(actor || 'Admin', 32),
                        action: cleanStudioText(action, 48),
                        detail: cleanStudioText(detail, 180)
                    });
                    await kv.setItem(PT_AUDIT_KEY, JSON.stringify(logs.slice(0, PT_LIMITS.AUDIT)));
                };
                const loadPtShifts = async () => {
                    const raw = await kvGetJson(kv, PT_SHIFTS_KEY).catch(() => null);
                    return {
                        teamShifts: (raw && raw.teamShifts && typeof raw.teamShifts === 'object') ? raw.teamShifts : {},
                        employeeShifts: (raw && raw.employeeShifts && typeof raw.employeeShifts === 'object') ? raw.employeeShifts : {}
                    };
                };
                const loadPtSop = async () => {
                    const raw = await kvGetJson(kv, PT_SOP_KEY).catch(() => null);
                    const items = (raw && Array.isArray(raw.items) && raw.items.length) ? raw.items.slice(0, 30) : PT_DEFAULT_SOP_ITEMS.map(x => ({ ...x }));
                    const acks = (raw && Array.isArray(raw.acks)) ? raw.acks.slice(0, 200) : [];
                    const version = Math.max(1, parseInt(raw && raw.version, 10) || 1);
                    return { version, items, acks };
                };
                const loadPtAssets = async () => {
                    const raw = await kvGetJson(kv, PT_ASSETS_KEY).catch(() => null);
                    return (Array.isArray(raw) && raw.length > 0) ? raw.slice(0, 80) : PT_DEFAULT_ASSETS.map(a => ({ ...a, damageReports: [] }));
                };
                const appendPtActivity = async (icon, actor, text) => {
                    const list = await loadPtList(PT_ACTIVITY_KEY);
                    const w = ptWitaParts(now);
                    list.unshift({
                        id: `ACT_${now.toString(36).toUpperCase()}_${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
                        icon: cleanStudioText(icon || '🏢', 8),
                        actor: cleanStudioText(actor || 'Kantor', 32),
                        text: cleanStudioText(text || '', 160),
                        at: now,
                        wita: `${w.ymd} ${w.hm} WITA`
                    });
                    await kv.setItem(PT_ACTIVITY_KEY, JSON.stringify(list.slice(0, 40)));
                };
                const getEmpShiftLabel = (emp, shifts) => {
                    if (!emp) return PT_SHIFT_OPTIONS[0];
                    const es = shifts && shifts.employeeShifts && shifts.employeeShifts[emp.memberCode];
                    if (es && PT_SHIFT_OPTIONS.includes(es)) return es;
                    const ts = shifts && shifts.teamShifts && shifts.teamShifts[emp.teamId];
                    if (ts && PT_SHIFT_OPTIONS.includes(ts)) return ts;
                    return PT_SHIFT_OPTIONS[0];
                };
                const deriveWorkStatus = (attRow, onLeave = false) => {
                    if (onLeave) return 'Cuti';
                    if (!attRow || !attRow.inAt) return 'Belum Masuk';
                    if (attRow.outAt) return 'Pulang';
                    if (attRow.overtimeActive) return 'Lembur';
                    if (attRow.breakStartAt && !attRow.breakEndAt) return 'Istirahat';
                    return 'Sedang Bekerja';
                };
                const sanitizeMeetingPublic = (m) => ({
                    id: m.id,
                    title: cleanStudioText(m.title || '', 80),
                    dateYmd: cleanStudioText(m.dateYmd || '', 12),
                    timeHm: cleanStudioText(m.timeHm || '', 8),
                    targetType: m.targetType === 'team' ? 'team' : 'all',
                    targetTeamId: cleanStudioText(m.targetTeamId || '', 32),
                    agenda: cleanStudioText(m.agenda || '', 160),
                    status: m.status === 'DONE' ? 'DONE' : 'SCHEDULED',
                    attendees: Array.isArray(m.attendees) ? m.attendees.map(a => ({
                        memberCode: a.memberCode,
                        nickname: cleanStudioText(a.nickname || '', 32),
                        note: cleanStudioText(a.note || '', 160),
                        wita: a.wita || ''
                    })) : [],
                    minutes: cleanStudioText(m.minutes || '', 400),
                    followUps: Array.isArray(m.followUps) ? m.followUps.slice(0, 10).map(f => cleanStudioText(f, 120)) : [],
                    createdBy: cleanStudioText(m.createdBy || 'Admin', 32),
                    wita: m.wita || '',
                    createdAt: Number(m.createdAt) || 0
                });
                const syncEmpToProfile = async (emp, jobs, teams) => {
                    if (!emp || !emp.accountId) return;
                    const pKey = `${STUDIO_PROFILES_PREFIX}${emp.accountId}`;
                    const prof = await kvGetJson(kv, pKey).catch(() => null);
                    const job = jobs.find(j => j.id === emp.jobId);
                    const team = teams.find(t => t.id === emp.teamId);
                    const isLead = Boolean(team && team.leadMemberCode === emp.memberCode);
                    const nextProf = Object.assign({}, prof || { memberCode: emp.memberCode, nickname: emp.nickname }, {
                        roleStatus: emp.status === 'terminated' ? 'Pelanggan' : (emp.roleStatus || 'Karyawan Tetap'),
                        companyTitle: emp.status === 'terminated' ? null : (emp.companyTitle || (job ? job.name : 'Staff')),
                        team: emp.status === 'terminated' ? '' : (team ? team.name : ''),
                        teamColor: team ? team.colorTag : '',
                        isTeamLead: emp.status === 'terminated' ? false : isLead,
                        frameId: PT_ALLOWED_FRAMES.includes(emp.frameId || '') ? (emp.frameId || '') : '',
                        studioTitle: PT_ALLOWED_STUDIO_TITLES.includes(emp.studioTitle || '') ? (emp.studioTitle || '') : '',
                        soundTickets: Math.max(0, Math.min(3, parseInt(emp.soundTickets, 10) || 0)),
                        updatedAt: now
                    });
                    await kv.setItem(pKey, JSON.stringify(nextProf));
                };
                const verifyPtPlayer = async (body) => {
                    const aid = normalizeAccountId(body && (body.playerId || body.accountId));
                    const sec = String((body && (body.playerSecret || body.playerKey)) || request.headers.get('X-Player-Secret') || '').trim();
                    if (!isValidAccountId(aid) || sec.length < 6) {
                        return { ok: false, status: 401, error: 'Diperlukan akun terverifikasi (playerId + playerSecret).' };
                    }
                    const pDoc = await kvGetJson(kv, `player:${aid}`).catch(() => null);
                    if (!pDoc) return { ok: false, status: 404, error: 'Akun pemain tidak ditemukan.' };
                    const authCheck = await verifyPlayerSecretForPurchase(kv, aid, sec, pDoc);
                    if (!authCheck.ok) {
                        return { ok: false, status: authCheck.status || 403, error: authCheck.error || 'playerSecret tidak valid atau tidak cocok.' };
                    }
                    const prof = await kvGetJson(kv, `${STUDIO_PROFILES_PREFIX}${aid}`).catch(() => null);
                    return { ok: true, accountId: aid, playerDoc: pDoc, profile: prof };
                };
                const indexMaps = (jobs, teams) => {
                    const jm = {}; jobs.forEach(j => { jm[j.id] = j; });
                    const tm = {}; teams.forEach(t => { tm[t.id] = t; });
                    return { jm, tm };
                };
                const queuePayrollSlip = async (payroll, info) => {
                    const amount = Math.max(0, Math.min(500000, Math.floor(Number(info.amountGold) || 0)));
                    const pid = cleanStudioText(info.payoutId || `PAY_${now.toString(36).toUpperCase()}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`, 64);
                    if (payroll.some(s => s && s.payoutId === pid)) return null;
                    const slip = {
                        id: pid,
                        payoutId: pid,
                        memberCode: cleanStudioText(info.memberCode, 16),
                        nickname: cleanStudioText(info.nickname, 32),
                        accountId: info.accountId,
                        category: cleanStudioText(info.category || 'GAJI', 32),
                        label: cleanStudioText(info.label || 'Slip Gaji / Bonus', 100),
                        amountGold: amount,
                        walletSource: info.walletSource === 'tower_quiz' ? 'tower_quiz' : 'vault',
                        status: 'PENDING',
                        createdAt: now,
                        wita: `${ptWitaParts(now).ymd} ${ptWitaParts(now).hm} WITA`,
                        paidAt: 0,
                        cancelReason: ''
                    };
                    payroll.unshift(slip);
                    return slip;
                };
                const ensureMemberInTeam = (teams, teamId, memberCode) => {
                    teams.forEach(t => {
                        t.members = Array.isArray(t.members) ? t.members.filter(c => c !== memberCode) : [];
                        if (t.id !== teamId && t.leadMemberCode === memberCode) t.leadMemberCode = '';
                    });
                    const tgt = teams.find(t => t.id === teamId);
                    if (tgt && memberCode && !tgt.members.includes(memberCode)) {
                        tgt.members.push(memberCode);
                    }
                };
                const nextLetterNumber = (meta, codeType = 'HRD') => {
                    meta.letterSeq = (Math.max(0, parseInt(meta.letterSeq, 10) || 0)) + 1;
                    return ptFormatLetterNo(meta.letterSeq, codeType, now);
                };

                // 1) PUBLIC SUMMARY (no real playerId/accountId)
                if (path === '/pt-alta/public/summary' && request.method === 'GET') {
                    const [meta, jobs, teams, emps, vote, letters, weeklyTarget, activityRaw, holidaysRaw] = await Promise.all([
                        loadPtMeta(), loadPtJobs(), loadPtTeams(), loadPtList(PT_EMPLOYEES_KEY),
                        kvGetJson(kv, PT_VOTE_KEY).catch(() => null),
                        loadPtList(PT_LETTERS_KEY),
                        loadStudioWeeklyTarget(),
                        loadPtList(PT_ACTIVITY_KEY),
                        loadPtList(PT_HOLIDAYS_KEY)
                    ]);
                    const { jm, tm } = indexMaps(jobs, teams);
                    const activePub = emps.filter(e => e && e.status === 'active').map(e => ptPublicEmployee(e, tm, jm));
                    const lbEnabled = meta.settings && meta.settings.leaderboardEnabled !== false;
                    const leaderboards = lbEnabled ? {
                        teladan: activePub.slice().sort((a, b) => b.kpiScore - a.kpiScore).slice(0, 5),
                        topHrd: activePub.slice().sort((a, b) => b.recruitAccCount - a.recruitAccCount).slice(0, 5),
                        rajinAbsen: activePub.slice().sort((a, b) => b.streak - a.streak || b.attendanceDays - a.attendanceDays).slice(0, 5),
                        kolektorSp: activePub.filter(e => e.spCount > 0).sort((a, b) => b.spCount - a.spCount).slice(0, 5)
                    } : null;
                    const safeVote = (vote && vote.active) ? {
                        id: vote.id, question: vote.question,
                        options: (vote.options || []).map(o => ({ id: o.id, label: o.label, count: Array.isArray(o.voters) ? o.voters.length : 0 })),
                        endsAt: vote.endsAt || 0
                    } : null;
                    const pubMemoRaw = letters.find(l => l && l.type === 'MEMO' && !l.targetMemberCode) || null;
                    const latestMemo = pubMemoRaw ? {
                        letterNo: pubMemoRaw.letterNo,
                        tag: pubMemoRaw.tag || 'INFO',
                        title: cleanStudioText(pubMemoRaw.title || '', 70),
                        body: cleanStudioText(pubMemoRaw.body || '', 240),
                        wita: pubMemoRaw.wita || '',
                        createdAt: pubMemoRaw.createdAt || 0
                    } : null;
                    return jsonResponse({
                        ok: true,
                        recruitment: ptBuildPublicRecruitment(meta, now),
                        jobs,
                        teams: teams.map(t => ({
                            id: t.id, name: t.name, description: t.description, leadMemberCode: t.leadMemberCode, colorTag: t.colorTag,
                            memberCount: Array.isArray(t.members) ? t.members.length : 0,
                            members: (t.members || []).map(mc => activePub.find(e => e.memberCode === mc)).filter(Boolean)
                        })),
                        bestEmployee: meta.bestEmployeeMemberCode ? {
                            memberCode: meta.bestEmployeeMemberCode, name: meta.bestEmployeeName, month: meta.bestEmployeeMonth
                        } : null,
                        employeeCount: activePub.length,
                        leaderboards,
                        vote: safeVote,
                        latestMemo,
                        weeklyTarget,
                        activityFeed: activityRaw.slice(0, 20),
                        holidays: holidaysRaw.slice(0, 20),
                        serverTime: now
                    }, 200, STUDIO_NO_STORE_HEADERS);
                }

                // 2) INVITE PEEK (Player B opens ?pt_invite=<code> — no real playerId)
                if (path === '/pt-alta/invite/peek' && request.method === 'GET') {
                    const code = String(url.searchParams.get('code') || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12);
                    if (!code) return jsonResponse({ ok: false, error: 'Kode undangan wajib diisi.' }, 400, STUDIO_NO_STORE_HEADERS);
                    const letters = await loadPtList(PT_LETTERS_KEY);
                    const l = letters.find(x => x && x.type === 'REKRUT_SURAT' && x.inviteCode === code);
                    if (!l) return jsonResponse({ ok: false, error: 'Surat undangan tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                    if (l.status === 'SIGNED_BY_INVITER' && Number(l.expiresAt) > 0 && Number(l.expiresAt) < now) {
                        return jsonResponse({ ok: false, error: 'Surat undangan sudah kedaluwarsa (TTL 24 jam).' }, 410, STUDIO_NO_STORE_HEADERS);
                    }
                    return jsonResponse({
                        ok: true,
                        letter: {
                            id: l.id, letterNo: l.letterNo, inviteCode: l.inviteCode, status: l.status,
                            positionTitle: l.positionTitle, teamName: l.teamName || '', message: l.body || '',
                            inviterName: l.inviterName, inviterMemberCode: l.inviterMemberCode,
                            inviterSignature: l.inviterSignature || [],
                            inviteeSignature: l.inviteeSignature || [],
                            createdAt: l.createdAt, expiresAt: l.expiresAt, wita: l.wita
                        },
                        serverTime: now
                    }, 200, STUDIO_NO_STORE_HEADERS);
                }

                // 3) PLAYER AUTHENTICATED PORTAL (/pt-alta/me)
                if (path === '/pt-alta/me' && request.method === 'POST') {
                    const body = await request.json().catch(() => null);
                    const authP = await verifyPtPlayer(body);
                    if (!authP.ok) return jsonResponse({ ok: false, error: authP.error }, authP.status, STUDIO_NO_STORE_HEADERS);
                    const [meta, jobs, teams, emps, missions, projects, letters, att, reqs, payroll, vote, shifts, overtimeRaw, meetingsRaw, sopData, assetsRaw, holidaysRaw, activityRaw] = await Promise.all([
                        loadPtMeta(), loadPtJobs(), loadPtTeams(), loadPtList(PT_EMPLOYEES_KEY),
                        loadPtList(PT_MISSIONS_KEY), loadPtList(PT_PROJECTS_KEY), loadPtList(PT_LETTERS_KEY),
                        loadPtList(PT_ATTENDANCE_KEY), loadPtList(PT_REQUESTS_KEY), loadPtList(PT_PAYROLL_KEY),
                        kvGetJson(kv, PT_VOTE_KEY).catch(() => null),
                        loadPtShifts(), loadPtList(PT_OVERTIME_KEY), loadPtList(PT_MEETINGS_KEY),
                        loadPtSop(), loadPtAssets(), loadPtList(PT_HOLIDAYS_KEY), loadPtList(PT_ACTIVITY_KEY)
                    ]);
                    const { jm, tm } = indexMaps(jobs, teams);
                    const me = emps.find(e => e && e.accountId === authP.accountId);
                    const myTeam = me ? teams.find(t => t.id === me.teamId) : null;
                    const activePub = emps.filter(e => e && e.status === 'active').map(e => ptPublicEmployee(e, tm, jm));
                    const wita = ptWitaParts(now);
                    const todayAtt = me ? att.find(a => a && a.memberCode === me.memberCode && a.ymd === wita.ymd) : null;
                    const myAttHistory = me ? att.filter(a => a && a.memberCode === me.memberCode).slice(0, 14) : [];
                    const myMissions = me ? missions.filter(m => m && m.status !== 'archived' && (
                        m.targetType === 'all' ||
                        (m.targetType === 'team' && m.targetId === me.teamId) ||
                        (m.targetType === 'employee' && m.targetId === me.memberCode)
                    )).map(m => ({
                        id: m.id, title: m.title, instruction: m.instruction, rewardGold: m.rewardGold,
                        deadline: m.deadline, status: m.status, targetType: m.targetType,
                        mySubmission: (m.submissions || []).find(s => s && s.memberCode === me.memberCode) || null
                    })) : [];
                    const myProjects = projects.filter(p => p && p.status !== 'archived').map(p => ({
                        id: p.id, title: p.title, type: p.type || 'PROJECT', desc: p.desc || '',
                        status: p.status, progress: p.progress || 0, milestones: p.milestones || [],
                        teamId: p.teamId || '', bonusPoolGold: p.bonusPoolGold || 0,
                        targetCount: p.targetCount || 0, completedCount: p.completedCount || 0,
                        defaultPosition: p.defaultPosition || '', defaultTeamId: p.defaultTeamId || '',
                        inviterBonusGold: p.inviterBonusGold || 0, inviteeBonusGold: p.inviteeBonusGold || 0
                    }));
                    const myLetters = letters.filter(l => l && (
                        l.type === 'MEMO' ||
                        (me && (l.targetMemberCode === me.memberCode || l.inviterMemberCode === me.memberCode)) ||
                        l.inviteeAccountId === authP.accountId
                    )).slice(0, 40).map(l => ({
                        id: l.id, letterNo: l.letterNo, type: l.type, tag: l.tag || 'INFO', title: l.title,
                        body: l.body, status: l.status, inviteCode: l.inviteCode || '',
                        positionTitle: l.positionTitle || '', teamName: l.teamName || '',
                        inviterName: l.inviterName || '', inviteeName: l.inviteeName || '',
                        inviterSignature: l.inviterSignature || [], inviteeSignature: l.inviteeSignature || [],
                        ackSignature: l.ackSignature || [], ackedAt: l.ackedAt || 0,
                        wita: l.wita, createdAt: l.createdAt, expiresAt: l.expiresAt || 0
                    }));
                    const myReqs = me ? reqs.filter(r => r && r.memberCode === me.memberCode).slice(0, 20).map(r => ({
                        id: r.id, kind: r.kind, subtype: r.subtype, amountGold: r.amountGold,
                        reason: r.reason, status: r.status, adminNote: r.adminNote || '', wita: r.wita
                    })) : [];
                    const mySlips = me ? payroll.filter(s => s && s.memberCode === me.memberCode).slice(0, 25).map(s => ({
                        payoutId: s.payoutId, category: s.category, label: s.label,
                        amountGold: s.amountGold, status: s.status, wita: s.wita, paidAt: s.paidAt || 0, cancelReason: s.cancelReason || ''
                    })) : [];
                    const lbEnabled = meta.settings && meta.settings.leaderboardEnabled !== false;
                    const leaderboards = lbEnabled ? {
                        teladan: activePub.slice().sort((a, b) => b.kpiScore - a.kpiScore).slice(0, 5),
                        topHrd: activePub.slice().sort((a, b) => b.recruitAccCount - a.recruitAccCount).slice(0, 5),
                        rajinAbsen: activePub.slice().sort((a, b) => b.streak - a.streak || b.attendanceDays - a.attendanceDays).slice(0, 5),
                        kolektorSp: activePub.filter(e => e.spCount > 0).sort((a, b) => b.spCount - a.spCount).slice(0, 5)
                    } : null;
                    const safeVote = (vote && vote.active) ? {
                        id: vote.id, question: vote.question,
                        options: (vote.options || []).map(o => ({ id: o.id, label: o.label, count: Array.isArray(o.voters) ? o.voters.length : 0 })),
                        myVote: me ? ((vote.options || []).find(o => Array.isArray(o.voters) && o.voters.includes(me.memberCode))?.id || '') : ''
                    } : null;
                    const safeMeetings = meetingsRaw.filter(m => m && (
                        m.targetType !== 'team' || (me && m.targetTeamId === me.teamId)
                    )).slice(0, 30).map(m => {
                        const sm = sanitizeMeetingPublic(m);
                        sm.myCheckin = me ? (sm.attendees.find(a => a.memberCode === me.memberCode) || null) : null;
                        return sm;
                    });
                    const mySopAck = me ? (sopData.acks.find(a => a && a.memberCode === me.memberCode && a.version === sopData.version) || null) : null;
                    const myOvertime = me ? overtimeRaw.filter(o => o && o.memberCode === me.memberCode).slice(0, 12).map(o => ({
                        id: o.id, reason: cleanStudioText(o.reason || '', 120), hours: o.hours, status: o.status,
                        incentiveGold: o.incentiveGold || 0, ymd: o.ymd || '', wita: o.wita || '', adminNote: cleanStudioText(o.adminNote || '', 120)
                    })) : [];
                    const safeAssets = assetsRaw.map(a => ({
                        id: a.id, assetCode: a.assetCode, name: cleanStudioText(a.name || '', 60),
                        condition: a.condition || 'Baik', status: a.status || 'Tersedia',
                        holderMemberCode: a.holderMemberCode || '', holderName: cleanStudioText(a.holderName || '', 32),
                        openReports: Array.isArray(a.damageReports) ? a.damageReports.filter(r => r && r.status === 'OPEN').length : 0
                    }));
                    const myAssets = me ? safeAssets.filter(a => a.holderMemberCode === me.memberCode) : [];
                    const approvedLeaveSet = new Set(reqs.filter(r => r && r.status === 'APPROVED' && (r.kind === 'CUTI' || r.kind === 'IZIN')).map(r => r.memberCode));
                    const directory = activePub.map(pub => {
                        const eRaw = emps.find(x => x && x.memberCode === pub.memberCode);
                        const eAtt = att.find(a => a && a.memberCode === pub.memberCode && a.ymd === wita.ymd);
                        const onLeave = approvedLeaveSet.has(pub.memberCode);
                        const ws = deriveWorkStatus(eAtt, onLeave);
                        const dirStatus = ws === 'Belum Masuk' ? 'Offline' : (ws === 'Sedang Bekerja' ? 'Bekerja' : (ws === 'Pulang' ? 'Offline' : ws));
                        const hasSop = sopData.acks.some(a => a && a.memberCode === pub.memberCode && a.version === sopData.version);
                        return {
                            memberCode: pub.memberCode,
                            nickname: pub.nickname,
                            avatarId: (eRaw && eRaw.avatarId) || 'av1',
                            companyTitle: pub.companyTitle,
                            teamName: pub.teamName,
                            teamColor: pub.teamColor,
                            isTeamLead: pub.isTeamLead,
                            shift: getEmpShiftLabel(eRaw || pub, shifts),
                            workStatus: dirStatus,
                            sopVerified: hasSop
                        };
                    });
                    const calendar = [];
                    safeMeetings.forEach(m => {
                        if (m.dateYmd) calendar.push({ dateYmd: m.dateYmd, kind: 'RAPAT', label: `${m.timeHm || '00:00'} WITA · ${m.title}`, status: m.status });
                    });
                    myMissions.forEach(m => {
                        if (m.deadline) calendar.push({ dateYmd: String(m.deadline).slice(0, 10), kind: 'MISI', label: `Tenggat Misi: ${m.title}`, status: m.status || 'aktif' });
                    });
                    activePub.forEach(pub => {
                        if (pub.roleStatus === 'Magang' && pub.probationEndAt > 0) {
                            calendar.push({ dateYmd: ptWitaParts(pub.probationEndAt).ymd, kind: 'MAGANG', label: `Akhir Percobaan Magang: ${pub.nickname}`, status: 'INFO' });
                        }
                    });
                    holidaysRaw.forEach(h => {
                        if (h && h.dateYmd) calendar.push({ dateYmd: h.dateYmd, kind: h.kind || 'LIBUR', label: cleanStudioText(h.title || '', 80), status: 'RESMI' });
                    });
                    calendar.sort((a, b) => String(a.dateYmd).localeCompare(String(b.dateYmd)));
                    const attTotal = myAttHistory.length;
                    const attOnTime = myAttHistory.filter(a => a && a.status !== 'Terlambat').length;
                    const meetingsAttended = meetingsRaw.filter(m => me && Array.isArray(m.attendees) && m.attendees.some(a => a && a.memberCode === me.memberCode)).length;
                    const kpiSlip = me ? {
                        attendanceDays: me.attendanceDays || 0,
                        attendanceRate: Math.min(100, Math.round((Math.min(20, attTotal) / 20) * 100)),
                        onTimeRate: attTotal > 0 ? Math.round((attOnTime / attTotal) * 100) : 100,
                        missionsDone: me.missionsDone || 0,
                        projectsDone: me.projectsDone || 0,
                        meetingsAttended,
                        spCount: me.spCount || 0,
                        kpiScore: ptPublicEmployee(me, tm, jm).kpiScore
                    } : null;
                    const myWorkStatus = me ? deriveWorkStatus(todayAtt, approvedLeaveSet.has(me.memberCode)) : 'Offline';
                    const myShift = me ? getEmpShiftLabel(me, shifts) : PT_SHIFT_OPTIONS[0];
                    return jsonResponse({
                        ok: true,
                        isEmployee: Boolean(me && me.status === 'active'),
                        employee: me ? Object.assign({}, ptPublicEmployee(me, tm, jm), { salaryGold: me.salaryGold || 0, sopVerified: Boolean(mySopAck), shift: myShift, workStatus: myWorkStatus }) : null,
                        teamMembers: myTeam ? (myTeam.members || []).map(mc => activePub.find(e => e.memberCode === mc)).filter(Boolean) : [],
                        recruitment: ptBuildPublicRecruitment(meta, now),
                        settings: { reimburseCapGold: meta.settings.reimburseCapGold || 500, leaderboardEnabled: lbEnabled },
                        todayAttendance: todayAtt || null,
                        attendanceHistory: myAttHistory,
                        myShift,
                        workStatus: myWorkStatus,
                        myOvertime,
                        missions: myMissions,
                        projects: myProjects,
                        letters: myLetters,
                        requests: myReqs,
                        payrollSlips: mySlips,
                        meetings: safeMeetings,
                        sop: { version: sopData.version, items: sopData.items, myAck: mySopAck },
                        myAssets,
                        allAssets: safeAssets,
                        calendar: calendar.slice(0, 40),
                        directory,
                        activityFeed: activityRaw.slice(0, 20),
                        kpiSlip,
                        leaderboards,
                        vote: safeVote,
                        serverTime: now
                    }, 200, STUDIO_NO_STORE_HEADERS);
                }

                // 4) PLAYER ACTIONS
                if (path === '/pt-alta/me/attendance' && request.method === 'POST') {
                    const body = await request.json().catch(() => null);
                    const authP = await verifyPtPlayer(body);
                    if (!authP.ok) return jsonResponse({ ok: false, error: authP.error }, authP.status, STUDIO_NO_STORE_HEADERS);
                    const emps = await loadPtList(PT_EMPLOYEES_KEY);
                    const me = emps.find(e => e && e.accountId === authP.accountId && e.status === 'active');
                    if (!me) return jsonResponse({ ok: false, error: 'Hanya karyawan aktif yang bisa absen.' }, 403, STUDIO_NO_STORE_HEADERS);
                    const modeRaw = String((body && body.mode) || 'in');
                    const mode = ['in', 'out', 'break_start', 'break_end'].includes(modeRaw) ? modeRaw : 'in';
                    const att = await loadPtList(PT_ATTENDANCE_KEY);
                    const w = ptWitaParts(now);
                    let row = att.find(a => a && a.memberCode === me.memberCode && a.ymd === w.ymd);
                    if (mode === 'in') {
                        if (row && row.inAt) return jsonResponse({ ok: false, error: 'Kamu sudah Absen Masuk hari ini (WITA).' }, 409, STUDIO_NO_STORE_HEADERS);
                        const statusLabel = (w.hour > 9 || (w.hour === 9 && w.minute > 30)) ? 'Terlambat' : 'Tepat Waktu';
                        row = { ymd: w.ymd, memberCode: me.memberCode, nickname: me.nickname, inAt: now, inHm: w.hm, outAt: 0, outHm: '', breakStartAt: 0, breakStartHm: '', breakEndAt: 0, breakEndHm: '', breakMinutes: 0, overtimeActive: false, status: statusLabel };
                        att.unshift(row);
                        me.attendanceDays = (me.attendanceDays || 0) + 1;
                        me.streak = (me.streak || 0) + 1;
                        await appendPtActivity('🟢', me.nickname, `Absen masuk (${w.hm} WITA · ${statusLabel}).`);
                    } else if (mode === 'break_start') {
                        if (!row || !row.inAt) return jsonResponse({ ok: false, error: 'Absen Masuk terlebih dahulu.' }, 400, STUDIO_NO_STORE_HEADERS);
                        if (row.outAt) return jsonResponse({ ok: false, error: 'Kamu sudah Absen Pulang hari ini.' }, 409, STUDIO_NO_STORE_HEADERS);
                        if (row.breakStartAt) return jsonResponse({ ok: false, error: 'Istirahat hanya dapat dicatat 1x per hari.' }, 409, STUDIO_NO_STORE_HEADERS);
                        row.breakStartAt = now;
                        row.breakStartHm = w.hm;
                        await appendPtActivity('☕', me.nickname, `Mulai istirahat (${w.hm} WITA).`);
                    } else if (mode === 'break_end') {
                        if (!row || !row.breakStartAt) return jsonResponse({ ok: false, error: 'Belum memulai istirahat.' }, 400, STUDIO_NO_STORE_HEADERS);
                        if (row.breakEndAt) return jsonResponse({ ok: false, error: 'Istirahat hari ini sudah selesai.' }, 409, STUDIO_NO_STORE_HEADERS);
                        row.breakEndAt = now;
                        row.breakEndHm = w.hm;
                        row.breakMinutes = Math.max(1, Math.round((now - row.breakStartAt) / 60000));
                        await appendPtActivity('💼', me.nickname, `Selesai istirahat (${row.breakMinutes} menit).`);
                    } else {
                        if (!row || !row.inAt) return jsonResponse({ ok: false, error: 'Absen Masuk terlebih dahulu.' }, 400, STUDIO_NO_STORE_HEADERS);
                        if (row.outAt) return jsonResponse({ ok: false, error: 'Kamu sudah Absen Pulang hari ini.' }, 409, STUDIO_NO_STORE_HEADERS);
                        if (row.breakStartAt && !row.breakEndAt) {
                            row.breakEndAt = now;
                            row.breakEndHm = w.hm;
                            row.breakMinutes = Math.max(1, Math.round((now - row.breakStartAt) / 60000));
                        }
                        row.outAt = now;
                        row.outHm = w.hm;
                        row.overtimeActive = false;
                        if (w.hour >= 18) row.status = 'Lembur';
                        await appendPtActivity('🏁', me.nickname, `Absen pulang (${w.hm} WITA).`);
                    }
                    await Promise.all([
                        kv.setItem(PT_ATTENDANCE_KEY, JSON.stringify(att.slice(0, 200))),
                        kv.setItem(PT_EMPLOYEES_KEY, JSON.stringify(emps))
                    ]);
                    return jsonResponse({ ok: true, attendance: row, workStatus: deriveWorkStatus(row, false), streak: me.streak, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                }

                if (path === '/pt-alta/me/mission-report' && request.method === 'POST') {
                    const body = await request.json().catch(() => null);
                    const authP = await verifyPtPlayer(body);
                    if (!authP.ok) return jsonResponse({ ok: false, error: authP.error }, authP.status, STUDIO_NO_STORE_HEADERS);
                    const emps = await loadPtList(PT_EMPLOYEES_KEY);
                    const me = emps.find(e => e && e.accountId === authP.accountId && e.status === 'active');
                    if (!me) return jsonResponse({ ok: false, error: 'Khusus karyawan aktif.' }, 403, STUDIO_NO_STORE_HEADERS);
                    const missionId = cleanStudioText(body && body.missionId, 48);
                    const report = cleanStudioText(body && body.report, 240);
                    if (!missionId || report.length < 4) return jsonResponse({ ok: false, error: 'Laporan minimal 4 karakter.' }, 400, STUDIO_NO_STORE_HEADERS);
                    const missions = await loadPtList(PT_MISSIONS_KEY);
                    const m = missions.find(x => x && x.id === missionId);
                    if (!m) return jsonResponse({ ok: false, error: 'Misi tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                    m.submissions = Array.isArray(m.submissions) ? m.submissions : [];
                    const prev = m.submissions.find(s => s && s.memberCode === me.memberCode);
                    if (prev && (now - (prev.updatedAt || 0)) < 5000) {
                        return jsonResponse({ ok: false, error: 'Tunggu 5 detik sebelum kirim ulang laporan.' }, 429, STUDIO_NO_STORE_HEADERS);
                    }
                    const sub = { memberCode: me.memberCode, nickname: me.nickname, accountId: me.accountId, report, status: 'PENDING', adminNote: '', updatedAt: now, wita: `${ptWitaParts(now).ymd} ${ptWitaParts(now).hm}` };
                    if (prev) Object.assign(prev, sub);
                    else m.submissions.push(sub);
                    await kv.setItem(PT_MISSIONS_KEY, JSON.stringify(missions));
                    return jsonResponse({ ok: true, submission: sub, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                }

                if (path === '/pt-alta/me/letter-ack' && request.method === 'POST') {
                    const body = await request.json().catch(() => null);
                    const authP = await verifyPtPlayer(body);
                    if (!authP.ok) return jsonResponse({ ok: false, error: authP.error }, authP.status, STUDIO_NO_STORE_HEADERS);
                    const emps = await loadPtList(PT_EMPLOYEES_KEY);
                    const me = emps.find(e => e && e.accountId === authP.accountId);
                    if (!me) return jsonResponse({ ok: false, error: 'Data karyawan tidak ditemukan.' }, 403, STUDIO_NO_STORE_HEADERS);
                    const letterId = cleanStudioText(body && body.letterId, 48);
                    const sig = ptValidateSignature(body && body.signature);
                    if (!sig.ok) return jsonResponse({ ok: false, error: sig.error }, 400, STUDIO_NO_STORE_HEADERS);
                    const letters = await loadPtList(PT_LETTERS_KEY);
                    const l = letters.find(x => x && x.id === letterId && x.targetMemberCode === me.memberCode);
                    if (!l) return jsonResponse({ ok: false, error: 'Surat tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                    l.ackSignature = sig.strokes;
                    l.ackedAt = now;
                    l.status = 'ACKNOWLEDGED';
                    await kv.setItem(PT_LETTERS_KEY, JSON.stringify(letters));
                    return jsonResponse({ ok: true, letter: l, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                }

                if (path === '/pt-alta/me/invite-create' && request.method === 'POST') {
                    const body = await request.json().catch(() => null);
                    const authP = await verifyPtPlayer(body);
                    if (!authP.ok) return jsonResponse({ ok: false, error: authP.error }, authP.status, STUDIO_NO_STORE_HEADERS);
                    const emps = await loadPtList(PT_EMPLOYEES_KEY);
                    const me = emps.find(e => e && e.accountId === authP.accountId && e.status === 'active');
                    if (!me) return jsonResponse({ ok: false, error: 'Hanya karyawan aktif yang dapat membuat REKRUT_SURAT.' }, 403, STUDIO_NO_STORE_HEADERS);
                    const sig = ptValidateSignature(body && body.signature);
                    if (!sig.ok) return jsonResponse({ ok: false, error: sig.error }, 400, STUDIO_NO_STORE_HEADERS);
                    const [meta, letters, projects, teams] = await Promise.all([
                        loadPtMeta(), loadPtList(PT_LETTERS_KEY), loadPtList(PT_PROJECTS_KEY), loadPtTeams()
                    ]);
                    const activeCount = letters.filter(l => l && l.type === 'REKRUT_SURAT' && l.inviterMemberCode === me.memberCode && ['SIGNED_BY_INVITER', 'READY_FOR_ACC'].includes(l.status) && (l.expiresAt || 0) > now).length;
                    if (activeCount >= 3) {
                        return jsonResponse({ ok: false, error: 'Batas maksimal 3 surat undangan aktif per karyawan.' }, 429, STUDIO_NO_STORE_HEADERS);
                    }
                    const projId = cleanStudioText(body && body.projectId, 48);
                    const proj = projects.find(p => p && p.id === projId && p.type === 'REKRUT_SURAT');
                    const teamObj = teams.find(t => t.id === (body && body.teamId ? body.teamId : (proj ? proj.defaultTeamId : me.teamId)));
                    const posTitle = cleanStudioText((body && body.positionTitle) || (proj && proj.defaultPosition) || 'Staff', 30);
                    const msg = cleanStudioText(body && body.message, 120) || 'Mari bergabung bersama tim PT SISTEM ALTA!';
                    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
                    let inviteCode = 'AL';
                    for (let i = 0; i < 6; i++) inviteCode += chars[Math.floor(Math.random() * chars.length)];
                    const letter = {
                        id: `LTR_${now.toString(36).toUpperCase()}_${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
                        letterNo: nextLetterNumber(meta, 'RKT'),
                        type: 'REKRUT_SURAT',
                        tag: 'REKRUT',
                        title: `Surat Undangan Rekrutmen — ${posTitle}`,
                        body: msg,
                        status: 'SIGNED_BY_INVITER',
                        inviteCode,
                        projectId: proj ? proj.id : '',
                        positionTitle: posTitle,
                        teamId: teamObj ? teamObj.id : '',
                        teamName: teamObj ? teamObj.name : '',
                        inviterAccountId: me.accountId,
                        inviterMemberCode: me.memberCode,
                        inviterName: me.nickname,
                        inviterSignature: sig.strokes,
                        inviteeAccountId: '',
                        inviteeMemberCode: '',
                        inviteeName: '',
                        inviteeSignature: [],
                        createdAt: now,
                        expiresAt: now + PT_LIMITS.INVITE_TTL_MS,
                        wita: `${ptWitaParts(now).ymd} ${ptWitaParts(now).hm} WITA`
                    };
                    letters.unshift(letter);
                    await Promise.all([
                        kv.setItem(PT_META_KEY, JSON.stringify(meta)),
                        kv.setItem(PT_LETTERS_KEY, JSON.stringify(letters.slice(0, PT_LIMITS.LETTERS)))
                    ]);
                    await appendPtAudit(me.nickname, 'INVITE_CREATE', `Membuat ${letter.letterNo} (${inviteCode})`);
                    return jsonResponse({ ok: true, inviteCode, letterNo: letter.letterNo, expiresAt: letter.expiresAt, letter, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                }

                if (path === '/pt-alta/me/invite-respond' && request.method === 'POST') {
                    const body = await request.json().catch(() => null);
                    const authP = await verifyPtPlayer(body);
                    if (!authP.ok) return jsonResponse({ ok: false, error: authP.error }, authP.status, STUDIO_NO_STORE_HEADERS);
                    const code = String((body && body.inviteCode) || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12);
                    const decision = body && body.decision === 'decline' ? 'decline' : 'accept';
                    const [letters, emps] = await Promise.all([loadPtList(PT_LETTERS_KEY), loadPtList(PT_EMPLOYEES_KEY)]);
                    const l = letters.find(x => x && x.type === 'REKRUT_SURAT' && x.inviteCode === code);
                    if (!l) return jsonResponse({ ok: false, error: 'Surat undangan tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                    if (l.status !== 'SIGNED_BY_INVITER') return jsonResponse({ ok: false, error: `Surat sudah berstatus ${l.status}.` }, 409, STUDIO_NO_STORE_HEADERS);
                    if ((l.expiresAt || 0) < now) return jsonResponse({ ok: false, error: 'Surat undangan kedaluwarsa.' }, 410, STUDIO_NO_STORE_HEADERS);
                    // Anti-exploit checks
                    if (l.inviterAccountId === authP.accountId) {
                        return jsonResponse({ ok: false, code: 'SELF_INVITE', error: 'Tidak bisa menandatangani surat undangan milik sendiri.' }, 400, STUDIO_NO_STORE_HEADERS);
                    }
                    if (emps.some(e => e && e.accountId === authP.accountId && e.status === 'active')) {
                        return jsonResponse({ ok: false, code: 'ALREADY_EMPLOYEE', error: 'Kamu sudah terdaftar sebagai karyawan aktif PT SISTEM ALTA.' }, 409, STUDIO_NO_STORE_HEADERS);
                    }
                    if (letters.some(x => x && x.type === 'REKRUT_SURAT' && x.status === 'ACC' && x.inviterAccountId === l.inviterAccountId && x.inviteeAccountId === authP.accountId)) {
                        return jsonResponse({ ok: false, code: 'DUPLICATE_PAIR', error: 'Pasangan undangan ini sudah pernah di-ACC Bos.' }, 409, STUDIO_NO_STORE_HEADERS);
                    }
                    const inviteeName = cleanStudioText((authP.profile && authP.profile.nickname) || authP.playerDoc.playerName || 'Pelamar', 24);
                    const inviteeCode = cleanStudioText((authP.profile && authP.profile.memberCode) || `ALTA-${authP.accountId.slice(-4)}`, 12);
                    l.inviteeAccountId = authP.accountId;
                    l.inviteeMemberCode = inviteeCode;
                    l.inviteeName = inviteeName;
                    if (decision === 'decline') {
                        l.status = 'DECLINED';
                        l.respondedAt = now;
                        await kv.setItem(PT_LETTERS_KEY, JSON.stringify(letters));
                        return jsonResponse({ ok: true, status: 'DECLINED', serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                    }
                    const sig = ptValidateSignature(body && body.signature);
                    if (!sig.ok) return jsonResponse({ ok: false, error: sig.error }, 400, STUDIO_NO_STORE_HEADERS);
                    l.inviteeSignature = sig.strokes;
                    l.status = 'READY_FOR_ACC';
                    l.respondedAt = now;
                    await kv.setItem(PT_LETTERS_KEY, JSON.stringify(letters));
                    await appendPtAudit(inviteeName, 'INVITE_SIGN', `Menandatangani ${l.letterNo} (menunggu ACC Bos)`);
                    return jsonResponse({ ok: true, status: 'READY_FOR_ACC', letterNo: l.letterNo, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                }

                if (path === '/pt-alta/me/request' && request.method === 'POST') {
                    const body = await request.json().catch(() => null);
                    const authP = await verifyPtPlayer(body);
                    if (!authP.ok) return jsonResponse({ ok: false, error: authP.error }, authP.status, STUDIO_NO_STORE_HEADERS);
                    const [meta, emps, reqs] = await Promise.all([loadPtMeta(), loadPtList(PT_EMPLOYEES_KEY), loadPtList(PT_REQUESTS_KEY)]);
                    const me = emps.find(e => e && e.accountId === authP.accountId && e.status === 'active');
                    if (!me) return jsonResponse({ ok: false, error: 'Khusus karyawan aktif.' }, 403, STUDIO_NO_STORE_HEADERS);
                    const activeReqs = reqs.filter(r => r && r.memberCode === me.memberCode && r.status === 'PENDING').length;
                    if (activeReqs >= 2) return jsonResponse({ ok: false, error: 'Maksimal 2 pengajuan aktif per karyawan.' }, 429, STUDIO_NO_STORE_HEADERS);
                    const kind = ['REIMBURSE', 'RAISE', 'TRANSFER', 'IZIN', 'CUTI', 'RESIGN'].includes(body && body.kind) ? body.kind : 'REIMBURSE';
                    const cap = Math.max(0, parseInt(meta.settings.reimburseCapGold, 10) || 500);
                    const rawAmt = Math.max(0, Math.floor(Number(body && body.amountGold) || 0));
                    if (kind === 'REIMBURSE' && rawAmt > cap) {
                        return jsonResponse({ ok: false, error: `Klaim melebihi batas maksimal ${cap} G.` }, 400, STUDIO_NO_STORE_HEADERS);
                    }
                    const maxLen = kind === 'REIMBURSE' ? 120 : 160;
                    const reason = cleanStudioText(body && body.reason, maxLen);
                    if (reason.length < 4) return jsonResponse({ ok: false, error: 'Alasan minimal 4 karakter.' }, 400, STUDIO_NO_STORE_HEADERS);
                    const item = {
                        id: `REQ_${now.toString(36).toUpperCase()}_${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
                        memberCode: me.memberCode, nickname: me.nickname, accountId: me.accountId,
                        kind, subtype: cleanStudioText(body && body.subtype, 32) || kind,
                        amountGold: kind === 'REIMBURSE' ? rawAmt : 0,
                        reason, status: 'PENDING', adminNote: '',
                        createdAt: now, wita: `${ptWitaParts(now).ymd} ${ptWitaParts(now).hm} WITA`
                    };
                    reqs.unshift(item);
                    await kv.setItem(PT_REQUESTS_KEY, JSON.stringify(reqs.slice(0, PT_LIMITS.REQUESTS)));
                    return jsonResponse({ ok: true, request: item, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                }

                if (path === '/pt-alta/me/feedback' && request.method === 'POST') {
                    const body = await request.json().catch(() => null);
                    const authP = await verifyPtPlayer(body);
                    if (!authP.ok) return jsonResponse({ ok: false, error: authP.error }, authP.status, STUDIO_NO_STORE_HEADERS);
                    const text = cleanStudioText(body && body.text, 200);
                    if (text.length < 5) return jsonResponse({ ok: false, error: 'Curhat/saran minimal 5 karakter.' }, 400, STUDIO_NO_STORE_HEADERS);
                    const fb = await loadPtList(PT_FEEDBACK_KEY);
                    const last = fb.find(f => f && f.senderHash === authP.accountId);
                    if (last && (now - (last.createdAt || 0)) < 60000) {
                        return jsonResponse({ ok: false, error: 'Tunggu 60 detik sebelum mengirim curhat berikutnya.' }, 429, STUDIO_NO_STORE_HEADERS);
                    }
                    const anon = Boolean(body && body.anonymous);
                    fb.unshift({
                        id: `FB_${now.toString(36).toUpperCase()}`,
                        anonymous: anon,
                        senderName: anon ? 'Anonim' : cleanStudioText((authP.profile && authP.profile.nickname) || 'Karyawan', 24),
                        senderHash: authP.accountId,
                        text,
                        createdAt: now,
                        wita: `${ptWitaParts(now).ymd} ${ptWitaParts(now).hm} WITA`
                    });
                    await kv.setItem(PT_FEEDBACK_KEY, JSON.stringify(fb.slice(0, PT_LIMITS.FEEDBACK)));
                    return jsonResponse({ ok: true, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                }

                if (path === '/pt-alta/me/vote' && request.method === 'POST') {
                    const body = await request.json().catch(() => null);
                    const authP = await verifyPtPlayer(body);
                    if (!authP.ok) return jsonResponse({ ok: false, error: authP.error }, authP.status, STUDIO_NO_STORE_HEADERS);
                    const emps = await loadPtList(PT_EMPLOYEES_KEY);
                    const me = emps.find(e => e && e.accountId === authP.accountId && e.status === 'active');
                    if (!me) return jsonResponse({ ok: false, error: 'Khusus karyawan aktif.' }, 403, STUDIO_NO_STORE_HEADERS);
                    const vote = await kvGetJson(kv, PT_VOTE_KEY).catch(() => null);
                    if (!vote || !vote.active) return jsonResponse({ ok: false, error: 'Tidak ada voting aktif.' }, 404, STUDIO_NO_STORE_HEADERS);
                    const optId = cleanStudioText(body && body.optionId, 32);
                    const targetOpt = (vote.options || []).find(o => o && o.id === optId);
                    if (!targetOpt) return jsonResponse({ ok: false, error: 'Opsi voting tidak valid.' }, 400, STUDIO_NO_STORE_HEADERS);
                    (vote.options || []).forEach(o => {
                        o.voters = Array.isArray(o.voters) ? o.voters.filter(v => v !== me.memberCode) : [];
                    });
                    targetOpt.voters.push(me.memberCode);
                    await kv.setItem(PT_VOTE_KEY, JSON.stringify(vote));
                    return jsonResponse({
                        ok: true,
                        vote: { id: vote.id, question: vote.question, options: vote.options.map(o => ({ id: o.id, label: o.label, count: o.voters.length })), myVote: optId },
                        serverTime: now
                    }, 200, STUDIO_NO_STORE_HEADERS);
                }

                // PART 5 PLAYER ROUTES: Overtime, Meetings, SOP Ack, Asset Damage Report
                if (path === '/pt-alta/me/overtime' && request.method === 'POST') {
                    const body = await request.json().catch(() => null);
                    const authP = await verifyPtPlayer(body);
                    if (!authP.ok) return jsonResponse({ ok: false, error: authP.error }, authP.status, STUDIO_NO_STORE_HEADERS);
                    const emps = await loadPtList(PT_EMPLOYEES_KEY);
                    const me = emps.find(e => e && e.accountId === authP.accountId && e.status === 'active');
                    if (!me) return jsonResponse({ ok: false, error: 'Khusus karyawan aktif.' }, 403, STUDIO_NO_STORE_HEADERS);
                    const reason = cleanStudioText(body && body.reason, 120);
                    const hours = Math.max(1, Math.min(4, Math.floor(Number(body && body.hours) || 1)));
                    if (!reason) return jsonResponse({ ok: false, error: 'Alasan lembur wajib diisi (maks 120 karakter).' }, 400, STUDIO_NO_STORE_HEADERS);
                    const list = await loadPtList(PT_OVERTIME_KEY);
                    const pendingCount = list.filter(o => o && o.memberCode === me.memberCode && o.status === 'PENDING').length;
                    if (pendingCount >= 2) return jsonResponse({ ok: false, error: 'Maksimal 2 pengajuan lembur PENDING sekaligus.' }, 429, STUDIO_NO_STORE_HEADERS);
                    const w = ptWitaParts(now);
                    const item = {
                        id: `OT_${now.toString(36).toUpperCase()}_${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
                        memberCode: me.memberCode,
                        nickname: me.nickname,
                        accountId: me.accountId,
                        reason,
                        hours,
                        status: 'PENDING',
                        incentiveGold: 0,
                        ymd: w.ymd,
                        wita: `${w.ymd} ${w.hm} WITA`,
                        createdAt: now,
                        reviewedAt: 0,
                        adminNote: ''
                    };
                    list.unshift(item);
                    await kv.setItem(PT_OVERTIME_KEY, JSON.stringify(list.slice(0, 60)));
                    await appendPtActivity('🌙', me.nickname, `Mengajukan lembur ${hours} jam (${w.ymd}).`);
                    return jsonResponse({ ok: true, overtime: { id: item.id, reason: item.reason, hours: item.hours, status: item.status, ymd: item.ymd, wita: item.wita }, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                }

                if (path === '/pt-alta/me/meeting' && request.method === 'POST') {
                    const body = await request.json().catch(() => null);
                    const authP = await verifyPtPlayer(body);
                    if (!authP.ok) return jsonResponse({ ok: false, error: authP.error }, authP.status, STUDIO_NO_STORE_HEADERS);
                    const [emps, teams, meetings] = await Promise.all([loadPtList(PT_EMPLOYEES_KEY), loadPtTeams(), loadPtList(PT_MEETINGS_KEY)]);
                    const me = emps.find(e => e && e.accountId === authP.accountId && e.status === 'active');
                    if (!me) return jsonResponse({ ok: false, error: 'Khusus karyawan aktif.' }, 403, STUDIO_NO_STORE_HEADERS);
                    const act = String((body && body.action) || 'checkin');
                    const w = ptWitaParts(now);
                    if (act === 'create') {
                        const myTeam = teams.find(t => t.id === me.teamId);
                        if (!myTeam || myTeam.leadMemberCode !== me.memberCode) {
                            return jsonResponse({ ok: false, error: 'Hanya Ketua Tim atau Admin yang dapat menjadwalkan rapat.' }, 403, STUDIO_NO_STORE_HEADERS);
                        }
                        const title = cleanStudioText(body && body.title, 80);
                        const dateYmd = cleanStudioText(body && body.dateYmd, 12);
                        const timeHm = cleanStudioText(body && body.timeHm, 8) || '10:00';
                        const agenda = cleanStudioText(body && body.agenda, 160);
                        if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(dateYmd)) {
                            return jsonResponse({ ok: false, error: 'Judul dan tanggal rapat (YYYY-MM-DD) wajib diisi.' }, 400, STUDIO_NO_STORE_HEADERS);
                        }
                        const mtg = {
                            id: `MTG_${now.toString(36).toUpperCase()}`,
                            title, dateYmd, timeHm,
                            targetType: 'team',
                            targetTeamId: myTeam.id,
                            agenda,
                            status: 'SCHEDULED',
                            attendees: [],
                            minutes: '',
                            followUps: [],
                            createdBy: me.nickname,
                            createdAt: now,
                            wita: `${w.ymd} ${w.hm} WITA`
                        };
                        meetings.unshift(mtg);
                        await kv.setItem(PT_MEETINGS_KEY, JSON.stringify(meetings.slice(0, 40)));
                        await appendPtActivity('📅', me.nickname, `Menjadwalkan rapat tim: ${title}.`);
                        return jsonResponse({ ok: true, meeting: sanitizeMeetingPublic(mtg), serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                    }
                    const meetingId = cleanStudioText(body && body.meetingId, 48);
                    const mtg = meetings.find(m => m && m.id === meetingId);
                    if (!mtg) return jsonResponse({ ok: false, error: 'Rapat tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                    if (mtg.targetType === 'team' && mtg.targetTeamId !== me.teamId) {
                        return jsonResponse({ ok: false, error: 'Rapat ini khusus tim lain.' }, 403, STUDIO_NO_STORE_HEADERS);
                    }
                    mtg.attendees = Array.isArray(mtg.attendees) ? mtg.attendees : [];
                    const note = cleanStudioText(body && body.note, 160);
                    const existing = mtg.attendees.find(a => a && a.memberCode === me.memberCode);
                    if (existing) {
                        if (note) existing.note = note;
                    } else {
                        mtg.attendees.push({ memberCode: me.memberCode, nickname: me.nickname, note, at: now, wita: `${w.ymd} ${w.hm} WITA` });
                        await appendPtActivity('🙋', me.nickname, `Check-in rapat: ${mtg.title}.`);
                    }
                    await kv.setItem(PT_MEETINGS_KEY, JSON.stringify(meetings));
                    return jsonResponse({ ok: true, meeting: sanitizeMeetingPublic(mtg), serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                }

                if (path === '/pt-alta/me/sop-ack' && request.method === 'POST') {
                    const body = await request.json().catch(() => null);
                    const authP = await verifyPtPlayer(body);
                    if (!authP.ok) return jsonResponse({ ok: false, error: authP.error }, authP.status, STUDIO_NO_STORE_HEADERS);
                    const [emps, sopData] = await Promise.all([loadPtList(PT_EMPLOYEES_KEY), loadPtSop()]);
                    const me = emps.find(e => e && e.accountId === authP.accountId && e.status === 'active');
                    if (!me) return jsonResponse({ ok: false, error: 'Khusus karyawan aktif.' }, 403, STUDIO_NO_STORE_HEADERS);
                    const w = ptWitaParts(now);
                    const existing = sopData.acks.find(a => a && a.memberCode === me.memberCode && a.version === sopData.version);
                    if (!existing) {
                        sopData.acks.unshift({ memberCode: me.memberCode, nickname: me.nickname, version: sopData.version, at: now, wita: `${w.ymd} ${w.hm} WITA` });
                        await kv.setItem(PT_SOP_KEY, JSON.stringify({ version: sopData.version, items: sopData.items, acks: sopData.acks.slice(0, 200) }));
                        await appendPtActivity('📘', me.nickname, `Menyetujui Buku SOP v${sopData.version}.`);
                    }
                    return jsonResponse({ ok: true, version: sopData.version, verified: true, wita: `${w.ymd} ${w.hm} WITA`, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                }

                if (path === '/pt-alta/me/asset-report' && request.method === 'POST') {
                    const body = await request.json().catch(() => null);
                    const authP = await verifyPtPlayer(body);
                    if (!authP.ok) return jsonResponse({ ok: false, error: authP.error }, authP.status, STUDIO_NO_STORE_HEADERS);
                    const [emps, assets] = await Promise.all([loadPtList(PT_EMPLOYEES_KEY), loadPtAssets()]);
                    const me = emps.find(e => e && e.accountId === authP.accountId && e.status === 'active');
                    if (!me) return jsonResponse({ ok: false, error: 'Khusus karyawan aktif.' }, 403, STUDIO_NO_STORE_HEADERS);
                    const assetCode = cleanStudioText(body && body.assetCode, 16).toUpperCase();
                    const note = cleanStudioText(body && body.note, 160);
                    const asset = assets.find(a => a && a.assetCode === assetCode);
                    if (!asset) return jsonResponse({ ok: false, error: 'Aset tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                    if (!note) return jsonResponse({ ok: false, error: 'Jelaskan kendala/kerusakan singkat.' }, 400, STUDIO_NO_STORE_HEADERS);
                    const w = ptWitaParts(now);
                    asset.damageReports = Array.isArray(asset.damageReports) ? asset.damageReports : [];
                    asset.damageReports.unshift({ memberCode: me.memberCode, nickname: me.nickname, note, status: 'OPEN', at: now, wita: `${w.ymd} ${w.hm} WITA` });
                    asset.damageReports = asset.damageReports.slice(0, 15);
                    if (asset.condition === 'Baik') asset.condition = 'Perlu Servis';
                    asset.updatedAt = now;
                    await kv.setItem(PT_ASSETS_KEY, JSON.stringify(assets));
                    await appendPtActivity('🔧', me.nickname, `Melaporkan kerusakan ${asset.assetCode} (${asset.name}).`);
                    return jsonResponse({ ok: true, asset, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                }

                // 5) ADMIN 3-LAYER ROUTES (/pt-alta/admin/*)
                if (path.startsWith('/pt-alta/admin/')) {
                    const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                    if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status || 401, STUDIO_NO_STORE_HEADERS);

                    if (path === '/pt-alta/admin/dashboard' && request.method === 'GET') {
                        const [meta, jobs, teams, emps, missions, projects, letters, att, reqs, fb, vote, payroll, audit, shifts, overtime, meetings, sop, assets, holidays, activityFeed] = await Promise.all([
                            loadPtMeta(), loadPtJobs(), loadPtTeams(), loadPtList(PT_EMPLOYEES_KEY),
                            loadPtList(PT_MISSIONS_KEY), loadPtList(PT_PROJECTS_KEY), loadPtList(PT_LETTERS_KEY),
                            loadPtList(PT_ATTENDANCE_KEY), loadPtList(PT_REQUESTS_KEY), loadPtList(PT_FEEDBACK_KEY),
                            kvGetJson(kv, PT_VOTE_KEY).catch(() => null), loadPtList(PT_PAYROLL_KEY), loadPtList(PT_AUDIT_KEY),
                            loadPtShifts(), loadPtList(PT_OVERTIME_KEY), loadPtList(PT_MEETINGS_KEY),
                            loadPtSop(), loadPtAssets(), loadPtList(PT_HOLIDAYS_KEY), loadPtList(PT_ACTIVITY_KEY)
                        ]);
                        const { jm, tm } = indexMaps(jobs, teams);
                        return jsonResponse({
                            ok: true,
                            meta,
                            recruitment: ptBuildPublicRecruitment(meta, now),
                            jobs, teams,
                            employees: emps.map(e => Object.assign({}, e, {
                                kpiScore: ptPublicEmployee(e, tm, jm).kpiScore,
                                shift: getEmpShiftLabel(e, shifts),
                                sopVerified: sop.acks.some(a => a && a.memberCode === e.memberCode && a.version === sop.version)
                            })),
                            missions, projects, letters,
                            attendance: att.slice(0, 60),
                            requests: reqs,
                            feedback: fb.map(f => ({ id: f.id, anonymous: f.anonymous, senderName: f.senderName, text: f.text, wita: f.wita })),
                            vote: vote || null,
                            payroll,
                            audit: audit.slice(0, PT_LIMITS.AUDIT),
                            shifts,
                            shiftOptions: PT_SHIFT_OPTIONS,
                            overtime,
                            meetings,
                            sop,
                            assets,
                            holidays,
                            activityFeed: activityFeed.slice(0, 20),
                            serverTime: now
                        }, 200, STUDIO_NO_STORE_HEADERS);
                    }

                    if (path === '/pt-alta/admin/recruitment' && request.method === 'POST') {
                        const body = await request.json().catch(() => null);
                        const meta = await loadPtMeta();
                        const active = Boolean(body && body.active);
                        if (active) {
                            const waveId = `WAVE_${now.toString(36).toUpperCase()}`;
                            meta.recruitment = {
                                active: true,
                                waveId,
                                positionTitle: cleanStudioText(body.positionTitle || 'Staff Studio', 30),
                                teamId: ptSanitizeId(body.teamId, ''),
                                salaryOfferGold: Math.max(0, Math.min(500000, Math.floor(Number(body.salaryOfferGold) || 0))),
                                bossNote: cleanStudioText(body.bossNote || '', 120),
                                autoHireAccepted: body.autoHireAccepted !== false,
                                autoHireIntern: Boolean(body.autoHireIntern),
                                roomCode: String(body.roomCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4),
                                expiresAt: now + PT_LIMITS.RECRUIT_TTL_MS
                            };
                            await appendPtAudit('Admin', 'RECRUIT_OPEN', `Membuka rekrutmen ${meta.recruitment.positionTitle} (${waveId})`);
                        } else {
                            meta.recruitment = Object.assign({}, meta.recruitment, { active: false, expiresAt: 0 });
                            await appendPtAudit('Admin', 'RECRUIT_CLOSE', 'Menutup gelombang rekrutmen PvA');
                        }
                        await kv.setItem(PT_META_KEY, JSON.stringify(meta));
                        return jsonResponse({ ok: true, recruitment: ptBuildPublicRecruitment(meta, now), rawRecruitment: meta.recruitment, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                    }

                    if (path === '/pt-alta/admin/jobs' && request.method === 'POST') {
                        const body = await request.json().catch(() => null);
                        const act = body && body.action || 'save';
                        const jobs = await loadPtJobs();
                        if (act === 'delete') {
                            const id = ptSanitizeId(body.id);
                            const next = jobs.filter(j => j.id !== id);
                            await kv.setItem(PT_JOBS_KEY, JSON.stringify(next));
                            await appendPtAudit('Admin', 'JOB_DELETE', `Hapus jabatan ${id}`);
                            return jsonResponse({ ok: true, jobs: next, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                        }
                        const name = cleanStudioText(body && body.name, 30);
                        if (!name) return jsonResponse({ ok: false, error: 'Nama jabatan wajib diisi.' }, 400, STUDIO_NO_STORE_HEADERS);
                        const id = ptSanitizeId(body.id || name, `job_${now.toString(36)}`);
                        const item = {
                            id, name,
                            level: Math.max(1, Math.min(6, parseInt(body.level, 10) || 2)),
                            defaultSalaryGold: Math.max(0, Math.min(500000, Math.floor(Number(body.defaultSalaryGold) || 0))),
                            badgeColor: /^#[0-9a-f]{3,6}$/i.test(String(body.badgeColor || '')) ? String(body.badgeColor) : '#94a3b8',
                            badgeIcon: cleanStudioText(body.badgeIcon || '🛠️', 4) || '🛠️'
                        };
                        const idx = jobs.findIndex(j => j.id === id);
                        if (idx >= 0) jobs[idx] = item;
                        else {
                            if (jobs.length >= PT_LIMITS.JOBS) return jsonResponse({ ok: false, error: `Maksimal ${PT_LIMITS.JOBS} jabatan.` }, 400, STUDIO_NO_STORE_HEADERS);
                            jobs.push(item);
                        }
                        await kv.setItem(PT_JOBS_KEY, JSON.stringify(jobs));
                        await appendPtAudit('Admin', 'JOB_SAVE', `Jabatan ${name} (Lv.${item.level})`);
                        return jsonResponse({ ok: true, jobs, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                    }

                    if (path === '/pt-alta/admin/teams' && request.method === 'POST') {
                        const body = await request.json().catch(() => null);
                        const act = (body && body.action) || 'save';
                        const [teams, jobs, emps] = await Promise.all([loadPtTeams(), loadPtJobs(), loadPtList(PT_EMPLOYEES_KEY)]);
                        if (act === 'delete') {
                            const id = ptSanitizeId(body.id);
                            const next = teams.filter(t => t.id !== id);
                            await kv.setItem(PT_TEAMS_KEY, JSON.stringify(next));
                            await appendPtAudit('Admin', 'TEAM_DELETE', `Hapus tim ${id}`);
                            return jsonResponse({ ok: true, teams: next, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                        }
                        if (act === 'assign_member') {
                            const mc = cleanStudioText(body.memberCode, 16);
                            const tid = ptSanitizeId(body.teamId, '');
                            const emp = emps.find(e => e && e.memberCode === mc);
                            if (!emp) return jsonResponse({ ok: false, error: 'Karyawan tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                            emp.teamId = tid;
                            ensureMemberInTeam(teams, tid, mc);
                            await Promise.all([kv.setItem(PT_TEAMS_KEY, JSON.stringify(teams)), kv.setItem(PT_EMPLOYEES_KEY, JSON.stringify(emps))]);
                            await syncEmpToProfile(emp, jobs, teams);
                            await appendPtAudit('Admin', 'TEAM_MOVE', `${emp.nickname} -> ${tid || 'Tanpa Tim'}`);
                            return jsonResponse({ ok: true, teams, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                        }
                        if (act === 'set_lead') {
                            const tid = ptSanitizeId(body.teamId);
                            const mc = cleanStudioText(body.leadMemberCode || '', 16);
                            const t = teams.find(x => x.id === tid);
                            if (!t) return jsonResponse({ ok: false, error: 'Tim tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                            t.leadMemberCode = mc;
                            if (mc && !t.members.includes(mc)) t.members.push(mc);
                            await kv.setItem(PT_TEAMS_KEY, JSON.stringify(teams));
                            const emp = emps.find(e => e && e.memberCode === mc);
                            if (emp) await syncEmpToProfile(emp, jobs, teams);
                            await appendPtAudit('Admin', 'TEAM_LEAD', `Ketua ${t.name}: ${mc || '-'}`);
                            return jsonResponse({ ok: true, teams, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                        }
                        const name = cleanStudioText(body && body.name, 30);
                        if (!name) return jsonResponse({ ok: false, error: 'Nama tim wajib diisi.' }, 400, STUDIO_NO_STORE_HEADERS);
                        const id = ptSanitizeId(body.id || name, `tim_${now.toString(36)}`);
                        const idx = teams.findIndex(t => t.id === id);
                        const item = {
                            id, name,
                            description: cleanStudioText(body.description || '', 80),
                            leadMemberCode: idx >= 0 ? (body.leadMemberCode !== undefined ? cleanStudioText(body.leadMemberCode, 16) : teams[idx].leadMemberCode) : cleanStudioText(body.leadMemberCode || '', 16),
                            members: idx >= 0 ? (Array.isArray(teams[idx].members) ? teams[idx].members : []) : [],
                            colorTag: /^#[0-9a-f]{3,6}$/i.test(String(body.colorTag || '')) ? String(body.colorTag) : '#38bdf8'
                        };
                        if (idx >= 0) teams[idx] = item;
                        else {
                            if (teams.length >= PT_LIMITS.TEAMS) return jsonResponse({ ok: false, error: `Maksimal ${PT_LIMITS.TEAMS} tim.` }, 400, STUDIO_NO_STORE_HEADERS);
                            teams.push(item);
                        }
                        await kv.setItem(PT_TEAMS_KEY, JSON.stringify(teams));
                        await appendPtAudit('Admin', 'TEAM_SAVE', `Tim ${name}`);
                        return jsonResponse({ ok: true, teams, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                    }

                    if (path === '/pt-alta/admin/employee/hire' && request.method === 'POST') {
                        const body = await request.json().catch(() => null);
                        const aid = normalizeAccountId(body && (body.accountId || body.playerId));
                        if (!isValidAccountId(aid)) return jsonResponse({ ok: false, error: 'ID akun resmi wajib valid (format ALTA-XXXXXX).' }, 400, STUDIO_NO_STORE_HEADERS);
                        const [emps, jobs, teams, pDoc, prof] = await Promise.all([
                            loadPtList(PT_EMPLOYEES_KEY), loadPtJobs(), loadPtTeams(),
                            kvGetJson(kv, `player:${aid}`).catch(() => null),
                            kvGetJson(kv, `${STUDIO_PROFILES_PREFIX}${aid}`).catch(() => null)
                        ]);
                        if (!pDoc) return jsonResponse({ ok: false, error: 'Akun pemain tidak terdaftar di server.' }, 404, STUDIO_NO_STORE_HEADERS);
                        const existing = emps.find(e => e && e.accountId === aid);
                        if (existing && existing.status === 'active') return jsonResponse({ ok: true, duplicate: true, employee: existing, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                        if (!existing && emps.filter(e => e.status === 'active').length >= PT_LIMITS.EMPLOYEES) {
                            return jsonResponse({ ok: false, error: `Kuota maksimal ${PT_LIMITS.EMPLOYEES} karyawan penuh.` }, 400, STUDIO_NO_STORE_HEADERS);
                        }
                        const jobObj = jobs.find(j => j.id === body.jobId) || jobs[jobs.length - 1] || PT_DEFAULT_JOBS[5];
                        const teamId = ptSanitizeId(body.teamId || (teams[0] ? teams[0].id : ''), '');
                        let mc = cleanStudioText((prof && prof.memberCode) || `ALTA-${aid.slice(-4)}`, 12).toUpperCase();
                        if (!existing && emps.some(e => e && e.memberCode === mc && e.accountId !== aid)) {
                            const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
                            for (let attempt = 0; attempt < 16; attempt++) {
                                let suf = '';
                                for (let i = 0; i < 4; i++) suf += chars[Math.floor(Math.random() * chars.length)];
                                const cand = `ALTA-${suf}`;
                                if (!emps.some(e => e && e.memberCode === cand)) { mc = cand; break; }
                            }
                        }
                        const nextRole = body.roleStatus === 'Magang' ? 'Magang' : 'Karyawan Tetap';
                        const emp = existing ? Object.assign(existing, {
                            status: 'active',
                            roleStatus: nextRole,
                            jobId: jobObj.id,
                            companyTitle: cleanStudioText(body.companyTitle || jobObj.name, 30),
                            teamId,
                            salaryGold: Math.max(0, Math.min(500000, Math.floor(Number(body.salaryGold) || jobObj.defaultSalaryGold || 0))),
                            hireSource: cleanStudioText(body.hireSource || 'MANUAL', 24),
                            probationEndAt: nextRole === 'Magang' ? (now + 7 * 86400000) : 0,
                            probationTargetMissions: nextRole === 'Magang' ? 3 : 0,
                            updatedAt: now
                        }) : {
                            accountId: aid,
                            memberCode: mc,
                            nickname: cleanStudioText(body.nickname || (prof && prof.nickname) || pDoc.playerName || 'Karyawan', 24),
                            nikFiktif: cleanStudioText((prof && prof.nikFiktif) || '', 24),
                            roleStatus: nextRole,
                            jobId: jobObj.id,
                            companyTitle: cleanStudioText(body.companyTitle || jobObj.name, 30),
                            teamId,
                            salaryGold: Math.max(0, Math.min(500000, Math.floor(Number(body.salaryGold) || jobObj.defaultSalaryGold || 0))),
                            spCount: 0, streak: 0, attendanceDays: 0, missionsDone: 0, projectsDone: 0, recruitAccCount: 0, bestCount: 0,
                            frameId: '', studioTitle: '', soundTickets: 0,
                            probationEndAt: nextRole === 'Magang' ? (now + 7 * 86400000) : 0,
                            probationTargetMissions: nextRole === 'Magang' ? 3 : 0,
                            hireSource: cleanStudioText(body.hireSource || 'MANUAL', 24),
                            status: 'active',
                            joinedAt: ptWitaParts(now).ymd,
                            updatedAt: now
                        };
                        if (!existing) emps.unshift(emp);
                        ensureMemberInTeam(teams, teamId, emp.memberCode);
                        await Promise.all([kv.setItem(PT_EMPLOYEES_KEY, JSON.stringify(emps)), kv.setItem(PT_TEAMS_KEY, JSON.stringify(teams))]);
                        await syncEmpToProfile(emp, jobs, teams);
                        await appendPtAudit('Admin', 'HIRE', `Merekrut ${emp.nickname} (${emp.companyTitle} · ${emp.hireSource})`);
                        return jsonResponse({ ok: true, employee: emp, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                    }

                    if (path === '/pt-alta/admin/employee/action' && request.method === 'POST') {
                        const body = await request.json().catch(() => null);
                        const mc = cleanStudioText(body && body.memberCode, 16);
                        const act = cleanStudioText(body && body.action, 32);
                        const [meta, emps, jobs, teams, letters, payroll] = await Promise.all([
                            loadPtMeta(), loadPtList(PT_EMPLOYEES_KEY), loadPtJobs(), loadPtTeams(),
                            loadPtList(PT_LETTERS_KEY), loadPtList(PT_PAYROLL_KEY)
                        ]);
                        const emp = emps.find(e => e && e.memberCode === mc);
                        if (!emp) return jsonResponse({ ok: false, error: 'Karyawan tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                        const sortedJobs = jobs.slice().sort((a, b) => a.level - b.level);
                        const curIdx = sortedJobs.findIndex(j => j.id === emp.jobId);
                        let msg = '';
                        if (act === 'edit') {
                            if (body.jobId && jobs.some(j => j.id === body.jobId)) emp.jobId = body.jobId;
                            if (body.companyTitle !== undefined) emp.companyTitle = cleanStudioText(body.companyTitle, 30) || emp.companyTitle;
                            if (body.salaryGold !== undefined) emp.salaryGold = Math.max(0, Math.min(500000, Math.floor(Number(body.salaryGold) || 0)));
                            if (body.roleStatus) emp.roleStatus = body.roleStatus === 'Magang' ? 'Magang' : 'Karyawan Tetap';
                            msg = `Data ${emp.nickname} diperbarui.`;
                        } else if (act === 'promote') {
                            const nextJob = sortedJobs[Math.min(sortedJobs.length - 1, (curIdx < 0 ? 0 : curIdx) + 1)];
                            if (nextJob) { emp.jobId = nextJob.id; emp.companyTitle = nextJob.name; emp.roleStatus = 'Karyawan Tetap'; }
                            letters.unshift({ id: `LTR_${now.toString(36).toUpperCase()}`, letterNo: nextLetterNumber(meta, 'SK'), type: 'SK', tag: 'PROMOSI', title: `SK Promosi — ${emp.companyTitle}`, body: cleanStudioText(body.note || `Selamat atas promosi menjadi ${emp.companyTitle}.`, 180), status: 'ISSUED', targetMemberCode: emp.memberCode, wita: `${ptWitaParts(now).ymd} ${ptWitaParts(now).hm} WITA`, createdAt: now });
                            msg = `${emp.nickname} dipromosikan ke ${emp.companyTitle}.`;
                        } else if (act === 'demote') {
                            const prevJob = sortedJobs[Math.max(0, (curIdx < 0 ? 1 : curIdx) - 1)];
                            if (prevJob) { emp.jobId = prevJob.id; emp.companyTitle = prevJob.name; }
                            msg = `${emp.nickname} diturunkan ke ${emp.companyTitle}.`;
                        } else if (act === 'move_team') {
                            emp.teamId = ptSanitizeId(body.teamId, '');
                            ensureMemberInTeam(teams, emp.teamId, emp.memberCode);
                            msg = `${emp.nickname} dipindahkan tim.`;
                        } else if (act === 'best_employee') {
                            const w = ptWitaParts(now);
                            meta.bestEmployeeMemberCode = emp.memberCode;
                            meta.bestEmployeeName = emp.nickname;
                            meta.bestEmployeeMonth = w.monthKey;
                            emp.bestCount = (emp.bestCount || 0) + 1;
                            msg = `${emp.nickname} dinobatkan Karyawan Terbaik ${w.monthKey}!`;
                        } else if (act === 'sp') {
                            const spLvl = ['SP1', 'SP2', 'SP3'].includes(body.spLevel) ? body.spLevel : 'SP1';
                            emp.spCount = (emp.spCount || 0) + 1;
                            letters.unshift({ id: `LTR_${now.toString(36).toUpperCase()}`, letterNo: nextLetterNumber(meta, spLvl), type: spLvl, tag: 'SP', title: `Surat Peringatan ${spLvl} — ${emp.nickname}`, body: cleanStudioText(body.reason || 'Evaluasi kedisiplinan kerja.', 180), status: 'ISSUED', targetMemberCode: emp.memberCode, wita: `${ptWitaParts(now).ymd} ${ptWitaParts(now).hm} WITA`, createdAt: now });
                            msg = `${spLvl} diterbitkan untuk ${emp.nickname}.`;
                        } else if (act === 'phk') {
                            const reason = cleanStudioText(body.reason || '', 160);
                            if (reason.length < 4) return jsonResponse({ ok: false, error: 'Alasan PHK wajib diisi.' }, 400, STUDIO_NO_STORE_HEADERS);
                            emp.status = 'terminated';
                            ensureMemberInTeam(teams, '', emp.memberCode);
                            letters.unshift({ id: `LTR_${now.toString(36).toUpperCase()}`, letterNo: nextLetterNumber(meta, 'PHK'), type: 'PHK', tag: 'PHK', title: `Surat Pemberhentian — ${emp.nickname}`, body: reason, status: 'ISSUED', targetMemberCode: emp.memberCode, wita: `${ptWitaParts(now).ymd} ${ptWitaParts(now).hm} WITA`, createdAt: now });
                            msg = `${emp.nickname} telah dinonaktifkan (PHK).`;
                        } else if (act === 'queue_salary') {
                            const amount = Math.max(0, Math.min(500000, Math.floor(Number(body.amountGold !== undefined ? body.amountGold : emp.salaryGold) || 0)));
                            const w = ptWitaParts(now);
                            const slip = await queuePayrollSlip(payroll, {
                                payoutId: `SAL_${emp.memberCode}_${w.monthKey}_${now.toString(36).slice(-3).toUpperCase()}`,
                                memberCode: emp.memberCode, nickname: emp.nickname, accountId: emp.accountId,
                                category: 'GAJI', label: cleanStudioText(body.label || `Gaji ${w.monthKey}`, 80),
                                amountGold: amount, walletSource: body.walletSource
                            });
                            msg = slip ? `Slip gaji ${amount} G masuk antrean PENDING.` : 'Slip serupa sudah ada.';
                        } else if (act === 'praise') {
                            letters.unshift({ id: `LTR_${now.toString(36).toUpperCase()}`, letterNo: nextLetterNumber(meta, 'APPR'), type: 'MEMO', tag: 'BONUS', title: `Pujian Bos untuk ${emp.nickname}`, body: cleanStudioText(body.note || 'Kerja luar biasa, pertahankan!', 180), status: 'ISSUED', targetMemberCode: emp.memberCode, wita: `${ptWitaParts(now).ymd} ${ptWitaParts(now).hm} WITA`, createdAt: now });
                            msg = `Pujian dikirim ke ${emp.nickname}.`;
                        } else if (act === 'grant_perk') {
                            const fId = String(body.frameId !== undefined ? body.frameId : (emp.frameId || '')).trim();
                            const sTitle = String(body.studioTitle !== undefined ? body.studioTitle : (emp.studioTitle || '')).trim();
                            const sTickets = body.soundTickets !== undefined ? Math.max(0, Math.min(3, parseInt(body.soundTickets, 10) || 0)) : Math.max(0, Math.min(3, parseInt(emp.soundTickets, 10) || 0));
                            emp.frameId = PT_ALLOWED_FRAMES.includes(fId) ? fId : '';
                            emp.studioTitle = PT_ALLOWED_STUDIO_TITLES.includes(sTitle) ? sTitle : '';
                            emp.soundTickets = sTickets;
                            msg = `Hadiah non-gold ${emp.nickname} diperbarui (Frame=${emp.frameId || '-'}, Gelar=${emp.studioTitle || '-'}, Tiket MP3=${sTickets}).`;
                        } else if (act === 'probation_promote') {
                            emp.roleStatus = 'Karyawan Tetap';
                            emp.probationEndAt = 0;
                            emp.probationTargetMissions = 0;
                            if (emp.jobId === 'magang') {
                                const staffJob = jobs.find(j => j.id === 'staff') || sortedJobs[1] || sortedJobs[0];
                                if (staffJob) { emp.jobId = staffJob.id; emp.companyTitle = staffJob.name; }
                            }
                            letters.unshift({ id: `LTR_${now.toString(36).toUpperCase()}`, letterNo: nextLetterNumber(meta, 'SK'), type: 'SK', tag: 'PROMOSI', title: `SK Pengangkatan Tetap — ${emp.nickname}`, body: cleanStudioText(body.note || 'Masa percobaan lulus! Resmi diangkat menjadi Karyawan Tetap PT SISTEM ALTA.', 180), status: 'ISSUED', targetMemberCode: emp.memberCode, wita: `${ptWitaParts(now).ymd} ${ptWitaParts(now).hm} WITA`, createdAt: now });
                            msg = `${emp.nickname} resmi diangkat Karyawan Tetap!`;
                        } else if (act === 'probation_extend') {
                            const baseEnd = Math.max(now, Number(emp.probationEndAt) || now);
                            emp.roleStatus = 'Magang';
                            emp.probationEndAt = baseEnd + 7 * 86400000;
                            emp.probationTargetMissions = Math.max(3, parseInt(emp.probationTargetMissions, 10) || 3);
                            msg = `Masa magang ${emp.nickname} diperpanjang +7 hari.`;
                        } else if (act === 'probation_end') {
                            emp.status = 'terminated';
                            emp.probationEndAt = 0;
                            ensureMemberInTeam(teams, '', emp.memberCode);
                            letters.unshift({ id: `LTR_${now.toString(36).toUpperCase()}`, letterNo: nextLetterNumber(meta, 'SK'), type: 'PHK', tag: 'PHK', title: `Akhir Kontrak Magang — ${emp.nickname}`, body: cleanStudioText(body.reason || 'Kontrak masa percobaan berakhir.', 180), status: 'ISSUED', targetMemberCode: emp.memberCode, wita: `${ptWitaParts(now).ymd} ${ptWitaParts(now).hm} WITA`, createdAt: now });
                            msg = `Kontrak magang ${emp.nickname} diakhiri.`;
                        } else {
                            return jsonResponse({ ok: false, error: 'Aksi karyawan tidak dikenal.' }, 400, STUDIO_NO_STORE_HEADERS);
                        }
                        emp.updatedAt = now;
                        await Promise.all([
                            kv.setItem(PT_META_KEY, JSON.stringify(meta)),
                            kv.setItem(PT_EMPLOYEES_KEY, JSON.stringify(emps)),
                            kv.setItem(PT_TEAMS_KEY, JSON.stringify(teams)),
                            kv.setItem(PT_LETTERS_KEY, JSON.stringify(letters.slice(0, PT_LIMITS.LETTERS))),
                            kv.setItem(PT_PAYROLL_KEY, JSON.stringify(payroll.slice(0, PT_LIMITS.PAYROLL)))
                        ]);
                        await syncEmpToProfile(emp, jobs, teams);
                        await appendPtAudit('Admin', `EMP_${act.toUpperCase()}`, msg);
                        return jsonResponse({ ok: true, message: msg, employee: emp, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                    }

                    if (path === '/pt-alta/admin/mission' && request.method === 'POST') {
                        const body = await request.json().catch(() => null);
                        const act = (body && body.action) || 'save';
                        const [missions, emps, payroll] = await Promise.all([loadPtList(PT_MISSIONS_KEY), loadPtList(PT_EMPLOYEES_KEY), loadPtList(PT_PAYROLL_KEY)]);
                        if (act === 'review') {
                            const m = missions.find(x => x && x.id === body.missionId);
                            const sub = m && (m.submissions || []).find(s => s && s.memberCode === body.memberCode);
                            if (!m || !sub) return jsonResponse({ ok: false, error: 'Laporan misi tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                            const decision = ['APPROVED', 'REVISION', 'REJECTED'].includes(body.decision) ? body.decision : 'APPROVED';
                            sub.status = decision;
                            sub.adminNote = cleanStudioText(body.adminNote || '', 120);
                            if (decision === 'APPROVED') {
                                const emp = emps.find(e => e && e.memberCode === sub.memberCode);
                                if (emp) emp.missionsDone = (emp.missionsDone || 0) + 1;
                                if ((m.rewardGold || 0) > 0) {
                                    await queuePayrollSlip(payroll, {
                                        payoutId: `MIS_${m.id}_${sub.memberCode}`,
                                        memberCode: sub.memberCode, nickname: sub.nickname, accountId: sub.accountId,
                                        category: 'MISI', label: `Hadiah Misi: ${m.title}`, amountGold: m.rewardGold, walletSource: body.walletSource
                                    });
                                }
                            }
                            await Promise.all([
                                kv.setItem(PT_MISSIONS_KEY, JSON.stringify(missions)),
                                kv.setItem(PT_EMPLOYEES_KEY, JSON.stringify(emps)),
                                kv.setItem(PT_PAYROLL_KEY, JSON.stringify(payroll.slice(0, PT_LIMITS.PAYROLL)))
                            ]);
                            await appendPtAudit('Admin', 'MISSION_REVIEW', `${decision}: ${m.title} (${sub.nickname})`);
                            return jsonResponse({ ok: true, missions, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                        }
                        if (act === 'delete') {
                            const next = missions.filter(x => x && x.id !== body.id);
                            await kv.setItem(PT_MISSIONS_KEY, JSON.stringify(next));
                            return jsonResponse({ ok: true, missions: next, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                        }
                        const title = cleanStudioText(body && body.title, 60);
                        if (!title) return jsonResponse({ ok: false, error: 'Judul misi wajib diisi.' }, 400, STUDIO_NO_STORE_HEADERS);
                        const id = cleanStudioText(body.id || `MIS_${now.toString(36).toUpperCase()}`, 48);
                        const idx = missions.findIndex(x => x && x.id === id);
                        if (idx < 0 && missions.filter(x => x.status !== 'archived').length >= PT_LIMITS.MISSIONS_ACTIVE) {
                            return jsonResponse({ ok: false, error: `Maksimal ${PT_LIMITS.MISSIONS_ACTIVE} misi aktif.` }, 400, STUDIO_NO_STORE_HEADERS);
                        }
                        const item = {
                            id, title,
                            instruction: cleanStudioText(body.instruction || '', 220),
                            rewardGold: Math.max(0, Math.min(200000, Math.floor(Number(body.rewardGold) || 0))),
                            deadline: cleanStudioText(body.deadline || '', 24),
                            targetType: ['all', 'team', 'employee'].includes(body.targetType) ? body.targetType : 'all',
                            targetId: cleanStudioText(body.targetId || '', 32),
                            status: ['open', 'closed', 'archived'].includes(body.status) ? body.status : 'open',
                            submissions: idx >= 0 ? (missions[idx].submissions || []) : []
                        };
                        if (idx >= 0) missions[idx] = item; else missions.unshift(item);
                        await kv.setItem(PT_MISSIONS_KEY, JSON.stringify(missions));
                        await appendPtAudit('Admin', 'MISSION_SAVE', `Misi: ${title} (${item.rewardGold} G)`);
                        return jsonResponse({ ok: true, missions, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                    }

                    if (path === '/pt-alta/admin/project' && request.method === 'POST') {
                        const body = await request.json().catch(() => null);
                        const act = (body && body.action) || 'save';
                        const [projects, emps, payroll] = await Promise.all([loadPtList(PT_PROJECTS_KEY), loadPtList(PT_EMPLOYEES_KEY), loadPtList(PT_PAYROLL_KEY)]);
                        if (act === 'delete') {
                            const next = projects.filter(p => p && p.id !== body.id);
                            await kv.setItem(PT_PROJECTS_KEY, JSON.stringify(next));
                            return jsonResponse({ ok: true, projects: next, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                        }
                        if (act === 'complete') {
                            const p = projects.find(x => x && x.id === body.id);
                            if (!p) return jsonResponse({ ok: false, error: 'Proyek tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                            p.status = 'Selesai';
                            p.progress = 100;
                            const recipients = p.teamId ? emps.filter(e => e && e.status === 'active' && e.teamId === p.teamId) : emps.filter(e => e && e.status === 'active');
                            const pool = Math.max(0, Math.floor(Number(p.bonusPoolGold) || 0));
                            const perHead = (pool > 0 && recipients.length > 0) ? Math.floor(pool / recipients.length) : 0;
                            for (const r of recipients) {
                                r.projectsDone = (r.projectsDone || 0) + 1;
                                if (perHead > 0) {
                                    await queuePayrollSlip(payroll, {
                                        payoutId: `PRJ_${p.id}_${r.memberCode}`,
                                        memberCode: r.memberCode, nickname: r.nickname, accountId: r.accountId,
                                        category: 'PROYEK', label: `Bonus Proyek: ${p.title}`, amountGold: perHead, walletSource: body.walletSource
                                    });
                                }
                            }
                            await Promise.all([
                                kv.setItem(PT_PROJECTS_KEY, JSON.stringify(projects)),
                                kv.setItem(PT_EMPLOYEES_KEY, JSON.stringify(emps)),
                                kv.setItem(PT_PAYROLL_KEY, JSON.stringify(payroll.slice(0, PT_LIMITS.PAYROLL)))
                            ]);
                            await appendPtAudit('Admin', 'PROJECT_DONE', `Proyek ${p.title} selesai (${perHead} G/org PENDING)`);
                            return jsonResponse({ ok: true, projects, perHead, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                        }
                        const title = cleanStudioText(body && body.title, 60);
                        if (!title) return jsonResponse({ ok: false, error: 'Judul proyek wajib diisi.' }, 400, STUDIO_NO_STORE_HEADERS);
                        const id = cleanStudioText(body.id || `PRJ_${now.toString(36).toUpperCase()}`, 48);
                        const idx = projects.findIndex(x => x && x.id === id);
                        if (idx < 0 && projects.filter(x => x.status !== 'archived').length >= PT_LIMITS.PROJECTS_ACTIVE) {
                            return jsonResponse({ ok: false, error: `Maksimal ${PT_LIMITS.PROJECTS_ACTIVE} proyek aktif.` }, 400, STUDIO_NO_STORE_HEADERS);
                        }
                        const item = {
                            id, title,
                            type: body.type === 'REKRUT_SURAT' ? 'REKRUT_SURAT' : 'PROJECT',
                            desc: cleanStudioText(body.desc || '', 180),
                            teamId: ptSanitizeId(body.teamId || '', ''),
                            status: ['Draft', 'Berjalan', 'Review Bos', 'Selesai', 'archived'].includes(body.status) ? body.status : 'Berjalan',
                            progress: Math.max(0, Math.min(100, parseInt(body.progress, 10) || 0)),
                            milestones: Array.isArray(body.milestones) ? body.milestones.slice(0, 8).map(ms => ({ label: cleanStudioText(ms && ms.label, 60), done: Boolean(ms && ms.done) })) : [],
                            bonusPoolGold: Math.max(0, Math.min(500000, Math.floor(Number(body.bonusPoolGold) || 0))),
                            targetCount: Math.max(0, Math.min(50, parseInt(body.targetCount, 10) || 0)),
                            completedCount: idx >= 0 ? (projects[idx].completedCount || 0) : 0,
                            defaultPosition: cleanStudioText(body.defaultPosition || 'Staff', 30),
                            defaultTeamId: ptSanitizeId(body.defaultTeamId || '', ''),
                            inviterBonusGold: Math.max(0, Math.min(200000, Math.floor(Number(body.inviterBonusGold) || 0))),
                            inviteeBonusGold: Math.max(0, Math.min(200000, Math.floor(Number(body.inviteeBonusGold) || 0)))
                        };
                        if (idx >= 0) projects[idx] = item; else projects.unshift(item);
                        await kv.setItem(PT_PROJECTS_KEY, JSON.stringify(projects));
                        await appendPtAudit('Admin', 'PROJECT_SAVE', `Proyek ${item.type}: ${title}`);
                        return jsonResponse({ ok: true, projects, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                    }

                    if (path === '/pt-alta/admin/letter' && request.method === 'POST') {
                        const body = await request.json().catch(() => null);
                        const act = (body && body.action) || 'create_memo';
                        const [meta, letters, emps, jobs, teams, projects, payroll] = await Promise.all([
                            loadPtMeta(), loadPtList(PT_LETTERS_KEY), loadPtList(PT_EMPLOYEES_KEY),
                            loadPtJobs(), loadPtTeams(), loadPtList(PT_PROJECTS_KEY), loadPtList(PT_PAYROLL_KEY)
                        ]);
                        if (act === 'create_memo') {
                            const title = cleanStudioText(body.title, 70);
                            const text = cleanStudioText(body.body, 280);
                            if (!title || !text) return jsonResponse({ ok: false, error: 'Judul dan isi memo wajib diisi.' }, 400, STUDIO_NO_STORE_HEADERS);
                            const ltr = {
                                id: `LTR_${now.toString(36).toUpperCase()}`,
                                letterNo: nextLetterNumber(meta, 'MEMO'),
                                type: 'MEMO',
                                tag: ['INFO', 'URGENT', 'LIBUR', 'BONUS'].includes(body.tag) ? body.tag : 'INFO',
                                title, body: text, status: 'ISSUED',
                                targetMemberCode: cleanStudioText(body.targetMemberCode || '', 16),
                                wita: `${ptWitaParts(now).ymd} ${ptWitaParts(now).hm} WITA`, createdAt: now
                            };
                            letters.unshift(ltr);
                            await Promise.all([kv.setItem(PT_META_KEY, JSON.stringify(meta)), kv.setItem(PT_LETTERS_KEY, JSON.stringify(letters.slice(0, PT_LIMITS.LETTERS)))]);
                            await appendPtAudit('Admin', 'MEMO_ISSUE', `${ltr.letterNo}: ${title}`);
                            return jsonResponse({ ok: true, letter: ltr, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                        }
                        if (act === 'acc_recruit' || act === 'reject_recruit') {
                            const l = letters.find(x => x && x.id === body.letterId && x.type === 'REKRUT_SURAT');
                            if (!l) return jsonResponse({ ok: false, error: 'Surat rekrutmen tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                            if (l.status !== 'READY_FOR_ACC') return jsonResponse({ ok: false, error: `Status surat saat ini: ${l.status}.` }, 409, STUDIO_NO_STORE_HEADERS);
                            if (act === 'reject_recruit') {
                                l.status = 'REJECTED_BY_BOSS';
                                l.adminNote = cleanStudioText(body.adminNote || '', 120);
                                await kv.setItem(PT_LETTERS_KEY, JSON.stringify(letters));
                                await appendPtAudit('Admin', 'RECRUIT_REJECT', `Tolak berkas ${l.letterNo}`);
                                return jsonResponse({ ok: true, letter: l, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                            }
                            l.status = 'ACC';
                            l.accAt = now;
                            l.adminNote = cleanStudioText(body.adminNote || 'Disetujui Bos PT SISTEM ALTA', 120);
                            const inviter = emps.find(e => e && e.accountId === l.inviterAccountId);
                            if (inviter) inviter.recruitAccCount = (inviter.recruitAccCount || 0) + 1;
                            // Optional hire invitee
                            if (body.hireInvitee !== false && l.inviteeAccountId && !emps.some(e => e && e.accountId === l.inviteeAccountId && e.status === 'active')) {
                                const jobObj = jobs.find(j => j.name.toLowerCase() === String(l.positionTitle || '').toLowerCase()) || jobs[jobs.length - 1] || PT_DEFAULT_JOBS[5];
                                const tid = l.teamId || (teams[0] ? teams[0].id : '');
                                const newRole = body.roleStatus === 'Magang' ? 'Magang' : 'Karyawan Tetap';
                                let inviteeMc = cleanStudioText(l.inviteeMemberCode || `ALTA-${l.inviteeAccountId.slice(-4)}`, 12).toUpperCase();
                                if (emps.some(e => e && e.memberCode === inviteeMc && e.accountId !== l.inviteeAccountId)) {
                                    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
                                    for (let attempt = 0; attempt < 16; attempt++) {
                                        let suf = '';
                                        for (let i = 0; i < 4; i++) suf += chars[Math.floor(Math.random() * chars.length)];
                                        const cand = `ALTA-${suf}`;
                                        if (!emps.some(e => e && e.memberCode === cand)) { inviteeMc = cand; break; }
                                    }
                                }
                                const newEmp = {
                                    accountId: l.inviteeAccountId,
                                    memberCode: inviteeMc,
                                    nickname: l.inviteeName || 'Karyawan Baru',
                                    nikFiktif: '', roleStatus: newRole,
                                    jobId: jobObj.id, companyTitle: l.positionTitle || jobObj.name, teamId: tid,
                                    salaryGold: Math.max(0, parseInt(body.salaryGold, 10) || 0),
                                    spCount: 0, streak: 0, attendanceDays: 0, missionsDone: 0, projectsDone: 0, recruitAccCount: 0, bestCount: 0,
                                    frameId: '', studioTitle: '', soundTickets: 0,
                                    probationEndAt: newRole === 'Magang' ? (now + 7 * 86400000) : 0,
                                    probationTargetMissions: newRole === 'Magang' ? 3 : 0,
                                    hireSource: 'REKRUT_SURAT', status: 'active', joinedAt: ptWitaParts(now).ymd, updatedAt: now
                                };
                                emps.unshift(newEmp);
                                ensureMemberInTeam(teams, tid, newEmp.memberCode);
                                await syncEmpToProfile(newEmp, jobs, teams);
                            }
                            const proj = projects.find(p => p && p.id === l.projectId && p.type === 'REKRUT_SURAT');
                            if (proj) {
                                proj.completedCount = (proj.completedCount || 0) + 1;
                                if (proj.targetCount > 0) proj.progress = Math.min(100, Math.round((proj.completedCount / proj.targetCount) * 100));
                            }
                            const invBonus = Math.max(0, parseInt(body.inviterBonusGold !== undefined ? body.inviterBonusGold : (proj ? proj.inviterBonusGold : 0), 10) || 0);
                            const newBonus = Math.max(0, parseInt(body.inviteeBonusGold !== undefined ? body.inviteeBonusGold : (proj ? proj.inviteeBonusGold : 0), 10) || 0);
                            if (invBonus > 0 && inviter) {
                                await queuePayrollSlip(payroll, {
                                    payoutId: `RKT_INV_${l.id}`, memberCode: inviter.memberCode, nickname: inviter.nickname, accountId: inviter.accountId,
                                    category: 'REKRUT_SURAT', label: `Bonus Pengundang (${l.letterNo})`, amountGold: invBonus, walletSource: body.walletSource
                                });
                            }
                            if (newBonus > 0 && l.inviteeAccountId) {
                                await queuePayrollSlip(payroll, {
                                    payoutId: `RKT_NEW_${l.id}`, memberCode: l.inviteeMemberCode, nickname: l.inviteeName, accountId: l.inviteeAccountId,
                                    category: 'REKRUT_SURAT', label: `Bonus Karyawan Baru (${l.letterNo})`, amountGold: newBonus, walletSource: body.walletSource
                                });
                            }
                            await Promise.all([
                                kv.setItem(PT_LETTERS_KEY, JSON.stringify(letters)),
                                kv.setItem(PT_EMPLOYEES_KEY, JSON.stringify(emps)),
                                kv.setItem(PT_TEAMS_KEY, JSON.stringify(teams)),
                                kv.setItem(PT_PROJECTS_KEY, JSON.stringify(projects)),
                                kv.setItem(PT_PAYROLL_KEY, JSON.stringify(payroll.slice(0, PT_LIMITS.PAYROLL)))
                            ]);
                            await appendPtAudit('Admin', 'RECRUIT_ACC', `ACC ${l.letterNo} (inviter=${invBonus}G, invitee=${newBonus}G PENDING)`);
                            return jsonResponse({ ok: true, letter: l, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                        }
                        return jsonResponse({ ok: false, error: 'Aksi surat tidak valid.' }, 400, STUDIO_NO_STORE_HEADERS);
                    }

                    if (path === '/pt-alta/admin/request/action' && request.method === 'POST') {
                        const body = await request.json().catch(() => null);
                        const [reqs, payroll, emps, jobs, teams] = await Promise.all([
                            loadPtList(PT_REQUESTS_KEY), loadPtList(PT_PAYROLL_KEY), loadPtList(PT_EMPLOYEES_KEY), loadPtJobs(), loadPtTeams()
                        ]);
                        const r = reqs.find(x => x && x.id === body.requestId);
                        if (!r) return jsonResponse({ ok: false, error: 'Pengajuan tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                        const act = body.decision === 'reject' ? 'REJECTED' : 'APPROVED';
                        r.status = act;
                        r.adminNote = cleanStudioText(body.adminNote || '', 120);
                        if (act === 'APPROVED' && r.kind === 'REIMBURSE' && (r.amountGold || 0) > 0) {
                            await queuePayrollSlip(payroll, {
                                payoutId: `RMB_${r.id}`, memberCode: r.memberCode, nickname: r.nickname, accountId: r.accountId,
                                category: 'REIMBURSE', label: `Reimburse: ${r.subtype}`, amountGold: r.amountGold, walletSource: body.walletSource
                            });
                        }
                        if (act === 'APPROVED' && r.kind === 'RESIGN') {
                            const emp = emps.find(e => e && e.memberCode === r.memberCode);
                            if (emp) { emp.status = 'terminated'; ensureMemberInTeam(teams, '', emp.memberCode); await syncEmpToProfile(emp, jobs, teams); }
                        }
                        await Promise.all([
                            kv.setItem(PT_REQUESTS_KEY, JSON.stringify(reqs)),
                            kv.setItem(PT_PAYROLL_KEY, JSON.stringify(payroll.slice(0, PT_LIMITS.PAYROLL))),
                            kv.setItem(PT_EMPLOYEES_KEY, JSON.stringify(emps)),
                            kv.setItem(PT_TEAMS_KEY, JSON.stringify(teams))
                        ]);
                        await appendPtAudit('Admin', `REQ_${act}`, `${r.kind} ${r.nickname} (${r.amountGold || 0} G)`);
                        return jsonResponse({ ok: true, request: r, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                    }

                    if (path === '/pt-alta/admin/attendance/allowance' && request.method === 'POST') {
                        const body = await request.json().catch(() => null);
                        const [meta, emps, payroll] = await Promise.all([loadPtMeta(), loadPtList(PT_EMPLOYEES_KEY), loadPtList(PT_PAYROLL_KEY)]);
                        const amount = Math.max(0, Math.min(100000, Math.floor(Number(body.amountGold !== undefined ? body.amountGold : meta.settings.attendanceAllowanceGold) || 0)));
                        const minStreak = Math.max(1, parseInt(body.minStreak, 10) || 1);
                        const w = ptWitaParts(now);
                        let queued = 0;
                        for (const emp of emps.filter(e => e && e.status === 'active' && (e.streak || 0) >= minStreak)) {
                            const slip = await queuePayrollSlip(payroll, {
                                payoutId: `ATT_${emp.memberCode}_${w.monthKey}`,
                                memberCode: emp.memberCode, nickname: emp.nickname, accountId: emp.accountId,
                                category: 'ABSENSI', label: `Tunjangan Kerajinan ${w.monthKey}`, amountGold: amount, walletSource: body.walletSource
                            });
                            if (slip) queued++;
                        }
                        await kv.setItem(PT_PAYROLL_KEY, JSON.stringify(payroll.slice(0, PT_LIMITS.PAYROLL)));
                        await appendPtAudit('Admin', 'ATT_ALLOWANCE', `Queued ${queued} slip tunjangan absensi (${amount} G PENDING)`);
                        return jsonResponse({ ok: true, queued, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                    }

                    if (path === '/pt-alta/admin/vote' && request.method === 'POST') {
                        const body = await request.json().catch(() => null);
                        if (body && body.action === 'close') {
                            const v = await kvGetJson(kv, PT_VOTE_KEY).catch(() => null);
                            if (v) { v.active = false; await kv.setItem(PT_VOTE_KEY, JSON.stringify(v)); }
                            return jsonResponse({ ok: true, vote: v, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                        }
                        const q = cleanStudioText(body && body.question, 120);
                        const optsRaw = Array.isArray(body && body.options) ? body.options.map(o => cleanStudioText(o, 40)).filter(Boolean).slice(0, 4) : [];
                        if (!q || optsRaw.length < 2) return jsonResponse({ ok: false, error: 'Pertanyaan & 2–4 opsi wajib diisi.' }, 400, STUDIO_NO_STORE_HEADERS);
                        const vote = {
                            id: `VOTE_${now.toString(36).toUpperCase()}`, active: true, question: q,
                            options: optsRaw.map((label, i) => ({ id: `opt_${i + 1}`, label, voters: [] })),
                            createdAt: now
                        };
                        await kv.setItem(PT_VOTE_KEY, JSON.stringify(vote));
                        await appendPtAudit('Admin', 'VOTE_OPEN', q);
                        return jsonResponse({ ok: true, vote, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                    }

                    if (path === '/pt-alta/admin/settings' && request.method === 'POST') {
                        const body = await request.json().catch(() => null);
                        const meta = await loadPtMeta();
                        if (body && body.reimburseCapGold !== undefined) meta.settings.reimburseCapGold = Math.max(0, Math.min(50000, Math.floor(Number(body.reimburseCapGold) || 0)));
                        if (body && body.leaderboardEnabled !== undefined) meta.settings.leaderboardEnabled = Boolean(body.leaderboardEnabled);
                        if (body && body.attendanceAllowanceGold !== undefined) meta.settings.attendanceAllowanceGold = Math.max(0, Math.min(50000, Math.floor(Number(body.attendanceAllowanceGold) || 0)));
                        await kv.setItem(PT_META_KEY, JSON.stringify(meta));
                        await appendPtAudit('Admin', 'SETTINGS', `Cap=${meta.settings.reimburseCapGold}G LB=${meta.settings.leaderboardEnabled}`);
                        return jsonResponse({ ok: true, settings: meta.settings, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                    }

                    // PART 5 ADMIN ROUTES: Shift, Overtime, Meetings, SOP, Assets, Holidays
                    if (path === '/pt-alta/admin/shift' && request.method === 'POST') {
                        const body = await request.json().catch(() => null);
                        const shiftVal = String((body && body.shift) || '').trim();
                        if (!PT_SHIFT_OPTIONS.includes(shiftVal)) {
                            return jsonResponse({ ok: false, error: 'Shift tidak valid.' }, 400, STUDIO_NO_STORE_HEADERS);
                        }
                        const shifts = await loadPtShifts();
                        const targetType = (body && body.targetType) === 'employee' ? 'employee' : 'team';
                        const targetId = cleanStudioText(body && body.targetId, 32);
                        if (!targetId) return jsonResponse({ ok: false, error: 'Target shift wajib dipilih.' }, 400, STUDIO_NO_STORE_HEADERS);
                        if (targetType === 'employee') shifts.employeeShifts[targetId] = shiftVal;
                        else shifts.teamShifts[targetId] = shiftVal;
                        await kv.setItem(PT_SHIFTS_KEY, JSON.stringify(shifts));
                        await appendPtAudit('Admin', 'SHIFT_SET', `${targetType}:${targetId} -> ${shiftVal}`);
                        await appendPtActivity('🕒', 'Admin', `Mengatur shift ${targetId} ke ${shiftVal}.`);
                        return jsonResponse({ ok: true, shifts, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                    }

                    if (path === '/pt-alta/admin/overtime/action' && request.method === 'POST') {
                        const body = await request.json().catch(() => null);
                        const otId = cleanStudioText(body && body.id, 48);
                        const decision = (body && body.decision) === 'reject' ? 'REJECTED' : 'APPROVED';
                        const incentiveGold = Math.max(0, Math.min(50000, Math.floor(Number(body && body.incentiveGold) || 0)));
                        const walletSource = (body && body.walletSource) === 'tower_quiz' ? 'tower_quiz' : 'vault';
                        const adminNote = cleanStudioText(body && body.adminNote, 120);
                        const [list, payroll, att] = await Promise.all([loadPtList(PT_OVERTIME_KEY), loadPtList(PT_PAYROLL_KEY), loadPtList(PT_ATTENDANCE_KEY)]);
                        const item = list.find(o => o && o.id === otId);
                        if (!item) return jsonResponse({ ok: false, error: 'Pengajuan lembur tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                        if (item.status !== 'PENDING') return jsonResponse({ ok: false, error: 'Pengajuan lembur sudah diproses.' }, 409, STUDIO_NO_STORE_HEADERS);
                        item.status = decision;
                        item.incentiveGold = decision === 'APPROVED' ? incentiveGold : 0;
                        item.adminNote = adminNote;
                        item.reviewedAt = now;
                        if (decision === 'APPROVED') {
                            const w = ptWitaParts(now);
                            const row = att.find(a => a && a.memberCode === item.memberCode && a.ymd === (item.ymd || w.ymd));
                            if (row && !row.outAt) row.overtimeActive = true;
                            if (incentiveGold > 0) {
                                await queuePayrollSlip(payroll, {
                                    payoutId: `OTPAY_${item.id}`,
                                    memberCode: item.memberCode,
                                    nickname: item.nickname,
                                    accountId: item.accountId,
                                    category: 'LEMBUR',
                                    label: `Insentif Lembur ${item.hours} jam (${item.ymd})`,
                                    amountGold: incentiveGold,
                                    walletSource
                                });
                            }
                            await appendPtActivity('✅', 'Admin', `ACC lembur ${item.nickname} (${item.hours} jam${incentiveGold > 0 ? `, PENDING ${incentiveGold} G` : ''}).`);
                        } else {
                            await appendPtActivity('❌', 'Admin', `Menolak pengajuan lembur ${item.nickname}.`);
                        }
                        await Promise.all([
                            kv.setItem(PT_OVERTIME_KEY, JSON.stringify(list)),
                            kv.setItem(PT_PAYROLL_KEY, JSON.stringify(payroll.slice(0, PT_LIMITS.PAYROLL))),
                            kv.setItem(PT_ATTENDANCE_KEY, JSON.stringify(att.slice(0, 200)))
                        ]);
                        await appendPtAudit('Admin', `OVERTIME_${decision}`, `${item.nickname} ${item.hours}j (${item.incentiveGold}G PENDING)`);
                        return jsonResponse({ ok: true, overtime: item, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                    }

                    if (path === '/pt-alta/admin/meeting' && request.method === 'POST') {
                        const body = await request.json().catch(() => null);
                        const act = String((body && body.action) || 'create');
                        const meetings = await loadPtList(PT_MEETINGS_KEY);
                        const w = ptWitaParts(now);
                        if (act === 'delete') {
                            const id = cleanStudioText(body && body.id, 48);
                            const next = meetings.filter(m => m && m.id !== id);
                            await kv.setItem(PT_MEETINGS_KEY, JSON.stringify(next));
                            return jsonResponse({ ok: true, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                        }
                        if (act === 'minutes') {
                            const id = cleanStudioText(body && body.id, 48);
                            const mtg = meetings.find(m => m && m.id === id);
                            if (!mtg) return jsonResponse({ ok: false, error: 'Rapat tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                            mtg.minutes = cleanStudioText(body && body.minutes, 400);
                            const fRaw = Array.isArray(body && body.followUps) ? body.followUps : String((body && body.followUps) || '').split('\n');
                            mtg.followUps = fRaw.map(x => cleanStudioText(x, 120)).filter(Boolean).slice(0, 10);
                            mtg.status = 'DONE';
                            await kv.setItem(PT_MEETINGS_KEY, JSON.stringify(meetings));
                            await appendPtAudit('Admin', 'MEETING_MINUTES', `Notulensi selesai: ${mtg.title}`);
                            await appendPtActivity('📝', 'Admin', `Rapat selesai & notulensi terbit: ${mtg.title}.`);
                            return jsonResponse({ ok: true, meeting: mtg, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                        }
                        const title = cleanStudioText(body && body.title, 80);
                        const dateYmd = cleanStudioText(body && body.dateYmd, 12);
                        const timeHm = cleanStudioText(body && body.timeHm, 8) || '10:00';
                        const targetType = (body && body.targetType) === 'team' ? 'team' : 'all';
                        const targetTeamId = targetType === 'team' ? cleanStudioText(body && body.targetTeamId, 32) : '';
                        const agenda = cleanStudioText(body && body.agenda, 160);
                        if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(dateYmd)) {
                            return jsonResponse({ ok: false, error: 'Judul dan tanggal rapat (YYYY-MM-DD) wajib diisi.' }, 400, STUDIO_NO_STORE_HEADERS);
                        }
                        const mtg = {
                            id: `MTG_${now.toString(36).toUpperCase()}`,
                            title, dateYmd, timeHm, targetType, targetTeamId, agenda,
                            status: 'SCHEDULED', attendees: [], minutes: '', followUps: [],
                            createdBy: 'Admin', createdAt: now, wita: `${w.ymd} ${w.hm} WITA`
                        };
                        meetings.unshift(mtg);
                        await kv.setItem(PT_MEETINGS_KEY, JSON.stringify(meetings.slice(0, 40)));
                        await appendPtAudit('Admin', 'MEETING_CREATE', `${title} (${dateYmd} ${timeHm})`);
                        await appendPtActivity('📅', 'Admin', `Jadwal rapat baru: ${title} (${dateYmd} ${timeHm} WITA).`);
                        return jsonResponse({ ok: true, meeting: mtg, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                    }

                    if (path === '/pt-alta/admin/sop' && request.method === 'POST') {
                        const body = await request.json().catch(() => null);
                        const act = String((body && body.action) || 'save_item');
                        const sop = await loadPtSop();
                        if (act === 'delete_item') {
                            const id = cleanStudioText(body && body.id, 32);
                            sop.items = sop.items.filter(i => i && i.id !== id);
                        } else if (act === 'bump_version') {
                            sop.version += 1;
                            await appendPtActivity('📘', 'Admin', `Buku SOP diperbarui ke v${sop.version} (mohon setujui ulang).`);
                        } else {
                            const id = cleanStudioText(body && body.id, 32) || `SOP_${now.toString(36).toUpperCase()}`;
                            const title = cleanStudioText(body && body.title, 80);
                            const category = cleanStudioText(body && body.category, 32) || 'Umum';
                            const itemBody = cleanStudioText(body && body.body, 280);
                            if (!title || !itemBody) return jsonResponse({ ok: false, error: 'Judul dan isi SOP wajib diisi.' }, 400, STUDIO_NO_STORE_HEADERS);
                            const ex = sop.items.find(i => i && i.id === id);
                            if (ex) { ex.title = title; ex.category = category; ex.body = itemBody; }
                            else sop.items.push({ id, title, category, body: itemBody });
                            sop.items = sop.items.slice(0, 30);
                        }
                        await kv.setItem(PT_SOP_KEY, JSON.stringify(sop));
                        await appendPtAudit('Admin', 'SOP_UPDATE', `Aksi=${act} v${sop.version}`);
                        return jsonResponse({ ok: true, sop, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                    }

                    if (path === '/pt-alta/admin/asset' && request.method === 'POST') {
                        const body = await request.json().catch(() => null);
                        const act = String((body && body.action) || 'save');
                        const [assets, emps] = await Promise.all([loadPtAssets(), loadPtList(PT_EMPLOYEES_KEY)]);
                        if (act === 'delete') {
                            const code = cleanStudioText(body && body.assetCode, 16).toUpperCase();
                            const next = assets.filter(a => a && a.assetCode !== code);
                            await kv.setItem(PT_ASSETS_KEY, JSON.stringify(next));
                            return jsonResponse({ ok: true, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                        }
                        if (act === 'resolve_report') {
                            const code = cleanStudioText(body && body.assetCode, 16).toUpperCase();
                            const asset = assets.find(a => a && a.assetCode === code);
                            if (!asset) return jsonResponse({ ok: false, error: 'Aset tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                            (asset.damageReports || []).forEach(r => { if (r) r.status = 'RESOLVED'; });
                            if (body && ['Baik', 'Perlu Servis', 'Rusak'].includes(body.condition)) asset.condition = body.condition;
                            asset.updatedAt = now;
                            await kv.setItem(PT_ASSETS_KEY, JSON.stringify(assets));
                            await appendPtAudit('Admin', 'ASSET_RESOLVE', `${code} -> ${asset.condition}`);
                            return jsonResponse({ ok: true, asset, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                        }
                        const rawCode = cleanStudioText(body && body.assetCode, 16).toUpperCase();
                        const assetCode = rawCode || `AST-${String(assets.length + 1).padStart(3, '0')}`;
                        const name = cleanStudioText(body && body.name, 60);
                        const condition = ['Baik', 'Perlu Servis', 'Rusak'].includes(body && body.condition) ? body.condition : 'Baik';
                        const holderMc = cleanStudioText(body && body.holderMemberCode, 16).toUpperCase();
                        const holderEmp = holderMc ? emps.find(e => e && e.memberCode === holderMc) : null;
                        const status = holderMc ? 'Dipinjam' : 'Tersedia';
                        const ex = assets.find(a => a && a.assetCode === assetCode);
                        if (ex) {
                            if (name) ex.name = name;
                            ex.condition = condition;
                            ex.holderMemberCode = holderMc;
                            ex.holderName = holderEmp ? holderEmp.nickname : (holderMc || '');
                            ex.status = status;
                            ex.updatedAt = now;
                        } else {
                            if (!name) return jsonResponse({ ok: false, error: 'Nama aset wajib diisi.' }, 400, STUDIO_NO_STORE_HEADERS);
                            assets.unshift({
                                id: assetCode.replace(/[^A-Z0-9]/g, '_'),
                                assetCode, name, condition,
                                holderMemberCode: holderMc,
                                holderName: holderEmp ? holderEmp.nickname : (holderMc || ''),
                                status, damageReports: [], updatedAt: now
                            });
                        }
                        await kv.setItem(PT_ASSETS_KEY, JSON.stringify(assets.slice(0, 80)));
                        await appendPtAudit('Admin', 'ASSET_SAVE', `${assetCode} (${status}) ${holderMc || '-'}`);
                        if (holderMc) await appendPtActivity('💻', holderEmp ? holderEmp.nickname : holderMc, `Meminjam aset ${assetCode}${name ? ` (${name})` : ''}.`);
                        return jsonResponse({ ok: true, assets, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                    }

                    if (path === '/pt-alta/admin/holiday' && request.method === 'POST') {
                        const body = await request.json().catch(() => null);
                        const act = String((body && body.action) || 'save');
                        let holidays = await loadPtList(PT_HOLIDAYS_KEY);
                        if (act === 'delete') {
                            const id = cleanStudioText(body && body.id, 48);
                            holidays = holidays.filter(h => h && h.id !== id);
                        } else {
                            const dateYmd = cleanStudioText(body && body.dateYmd, 12);
                            const title = cleanStudioText(body && body.title, 80);
                            const kind = (body && body.kind) === 'EVENT' ? 'EVENT' : 'LIBUR';
                            if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(dateYmd)) {
                                return jsonResponse({ ok: false, error: 'Tanggal (YYYY-MM-DD) dan judul wajib diisi.' }, 400, STUDIO_NO_STORE_HEADERS);
                            }
                            holidays.push({ id: `HOL_${now.toString(36).toUpperCase()}`, dateYmd, title, kind, note: cleanStudioText(body && body.note, 120) });
                            holidays.sort((a, b) => String(a.dateYmd).localeCompare(String(b.dateYmd)));
                            await appendPtActivity('🗓️', 'Admin', `Kalender ${kind}: ${title} (${dateYmd}).`);
                        }
                        await kv.setItem(PT_HOLIDAYS_KEY, JSON.stringify(holidays.slice(0, 30)));
                        return jsonResponse({ ok: true, holidays, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                    }

                    // MANUAL 2-STEP PAYROLL PAYOUT (CLOSED-LOOP 10M G, DRIFT 0 G, IDEMPOTENT payoutId)
                    if (path === '/pt-alta/admin/payroll/pay' && request.method === 'POST') {
                        const body = await request.json().catch(() => null);
                        if (!body || body.confirmStep2 !== true || !isFreshWebAuthnAdmin(auth)) {
                            return jsonResponse({ ok: false, code: 'FRESH_3LAYER_REQUIRED', error: 'Pencairan wajib konfirmasi 2 langkah + sesi Admin 3-lapis (WebAuthn) segar.' }, 403, STUDIO_NO_STORE_HEADERS);
                        }
                        const payoutId = cleanStudioText(body.payoutId, 64);
                        const walletSource = body.walletSource === 'tower_quiz' ? 'tower_quiz' : 'vault';
                        const payroll = await loadPtList(PT_PAYROLL_KEY);
                        const slip = payroll.find(s => s && s.payoutId === payoutId);
                        if (!slip) return jsonResponse({ ok: false, error: 'Slip payroll tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                        if (slip.status === 'PAID') return jsonResponse({ ok: true, duplicate: true, slip, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                        if (slip.status !== 'PENDING') return jsonResponse({ ok: false, error: `Slip berstatus ${slip.status}.` }, 409, STUDIO_NO_STORE_HEADERS);

                        const [{ ecosystem }, { vault }, playerDoc] = await Promise.all([
                            getValidatedEcosystem(request, ctx, kv),
                            loadGoldVaultWithMintTick(kv, now),
                            kvGetJson(kv, `player:${slip.accountId}`).catch(() => null)
                        ]);
                        if (!playerDoc) return jsonResponse({ ok: false, error: 'Akun pemain penerima tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                        if (hasProcessedTx(vault, payoutId)) return jsonResponse({ ok: true, duplicate: true, slip, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);

                        const amount = Math.max(0, Math.floor(Number(slip.amountGold) || 0));
                        if (amount > 0) {
                            if (walletSource === 'vault') {
                                if (vault.adminVaultGold < amount) return jsonResponse({ ok: false, error: `Saldo Brankas Admin tidak cukup (${vault.adminVaultGold} G).` }, 400, STUDIO_NO_STORE_HEADERS);
                                vault.adminVaultGold -= amount;
                            } else {
                                const pool = (vault.quizPoolGold || 0) + (vault.towerPoolGold || 0);
                                if (pool < amount) return jsonResponse({ ok: false, error: `Saldo Kas Menara & Kuis tidak cukup (${pool} G).` }, 400, STUDIO_NO_STORE_HEADERS);
                                let rem = amount;
                                const cutQuiz = Math.min(vault.quizPoolGold || 0, rem);
                                vault.quizPoolGold = (vault.quizPoolGold || 0) - cutQuiz;
                                rem -= cutQuiz;
                                if (rem > 0) vault.towerPoolGold = (vault.towerPoolGold || 0) - rem;
                            }
                            syncGoldIntoPlayerDoc(playerDoc, getAuthoritativePlayerGold(playerDoc) + amount);
                            playerDoc.stateRevision = (Math.max(0, parseInt(playerDoc.stateRevision, 10) || 0)) + 1;
                            playerDoc.updatedAt = now;
                            vault.ledgerVersion += 1;
                            vault.updatedAt = now;
                            recordProcessedTx(vault, payoutId, { type: 'PT_PAYROLL', category: slip.category, accountId: slip.accountId, gold: amount, source: walletSource });
                            await kv.setItem(`player:${slip.accountId}`, JSON.stringify(playerDoc));
                            await sealVaultHash(kv, vault);
                            await kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault));
                            await appendChainBlock(kv, env, 'PT_PAYROLL', { txId: payoutId, category: slip.category, accountId: slip.accountId, gold: amount, source: walletSource }, vault, ecosystem, now).catch(() => {});
                        }
                        slip.status = 'PAID';
                        slip.walletSource = walletSource;
                        slip.paidAt = now;
                        await kv.setItem(PT_PAYROLL_KEY, JSON.stringify(payroll));
                        await appendPtAudit('Admin', 'PAYROLL_PAID', `${payoutId} ${amount} G -> ${slip.nickname} (${walletSource})`);
                        return jsonResponse({ ok: true, slip, paidGold: amount, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                    }

                    if (path === '/pt-alta/admin/payroll/cancel' && request.method === 'POST') {
                        const body = await request.json().catch(() => null);
                        const payoutId = cleanStudioText(body && body.payoutId, 64);
                        const reason = cleanStudioText(body && body.reason, 160);
                        if (!payoutId || reason.length < 4) return jsonResponse({ ok: false, error: 'payoutId & alasan pembatalan wajib diisi.' }, 400, STUDIO_NO_STORE_HEADERS);
                        const payroll = await loadPtList(PT_PAYROLL_KEY);
                        const slip = payroll.find(s => s && s.payoutId === payoutId);
                        if (!slip) return jsonResponse({ ok: false, error: 'Slip payroll tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
                        if (slip.status !== 'PENDING') return jsonResponse({ ok: false, error: `Slip ${slip.status} tidak bisa dibatalkan.` }, 409, STUDIO_NO_STORE_HEADERS);
                        slip.status = 'CANCELLED';
                        slip.cancelReason = reason;
                        await kv.setItem(PT_PAYROLL_KEY, JSON.stringify(payroll));
                        await appendPtAudit('Admin', 'PAYROLL_CANCEL', `${payoutId}: ${reason}`);
                        return jsonResponse({ ok: true, slip, serverTime: now }, 200, STUDIO_NO_STORE_HEADERS);
                    }

                    if (path === '/pt-alta/admin/ledger' && request.method === 'GET') {
                        const [payroll, vaultRaw] = await Promise.all([
                            loadPtList(PT_PAYROLL_KEY),
                            kvGetJson(kv, ECONOMY_VAULT_KEY).catch(() => null)
                        ]);
                        const rows = [];
                        let expenseTotal = 0;
                        let pendingTotal = 0;
                        payroll.forEach(s => {
                            if (!s) return;
                            const amt = Math.max(0, Math.floor(Number(s.amountGold) || 0));
                            if (s.status === 'PAID') {
                                expenseTotal += amt;
                                rows.push({
                                    type: 'EXPENSE',
                                    payoutId: s.payoutId,
                                    category: s.category || 'GAJI',
                                    label: cleanStudioText(`${s.label || 'Payroll'} · ${s.nickname || ''}`, 96),
                                    amountGold: amt,
                                    source: s.walletSource || 'vault',
                                    ts: Number(s.paidAt || s.createdAt) || 0,
                                    wita: s.wita || `${ptWitaParts(s.paidAt || s.createdAt || now).ymd} ${ptWitaParts(s.paidAt || s.createdAt || now).hm} WITA`
                                });
                            } else if (s.status === 'PENDING') {
                                pendingTotal += amt;
                                rows.push({
                                    type: 'PENDING',
                                    payoutId: s.payoutId,
                                    category: s.category || 'GAJI',
                                    label: cleanStudioText(`${s.label || 'Payroll'} · ${s.nickname || ''}`, 96),
                                    amountGold: amt,
                                    source: s.walletSource || 'vault',
                                    ts: Number(s.createdAt) || 0,
                                    wita: s.wita || `${ptWitaParts(s.createdAt || now).ymd} ${ptWitaParts(s.createdAt || now).hm} WITA`
                                });
                            }
                        });
                        // Read-only vault inflows (tax/interview/ticket/deposit) — zero mutation
                        const txList = (vaultRaw && Array.isArray(vaultRaw.processedTxIds)) ? vaultRaw.processedTxIds : [];
                        let incomeTotal = 0;
                        txList.forEach(tx => {
                            if (!tx || typeof tx !== 'object') return;
                            const tType = String(tx.type || '').toUpperCase();
                            const g = Math.max(0, Math.floor(Number(tx.gold) || 0));
                            if (g <= 0) return;
                            if (/TAX|FEE|TICKET|SHOP|BUY|INTERVIEW_TICKET|DEPOSIT|REVENUE|MINT/.test(tType) && !/PAYROLL|REWARD|PRIZE/.test(tType)) {
                                incomeTotal += g;
                                const ts = Number(tx.ts) || 0;
                                rows.push({
                                    type: 'INCOME',
                                    payoutId: String(tx.txId || '').slice(0, 48),
                                    category: tType.slice(0, 24),
                                    label: cleanStudioText(`Masuk Kas (${tType})`, 96),
                                    amountGold: g,
                                    source: tx.source || 'vault',
                                    ts,
                                    wita: ts ? `${ptWitaParts(ts).ymd} ${ptWitaParts(ts).hm} WITA` : '-'
                                });
                            }
                        });
                        rows.sort((a, b) => (b.ts || 0) - (a.ts || 0));
                        const net = incomeTotal - expenseTotal;
                        const status = net > 0 ? 'SURPLUS' : (net < 0 ? 'DEFISIT' : 'IMPAS');
                        return jsonResponse({
                            ok: true,
                            incomeTotal,
                            expenseTotal,
                            pendingTotal,
                            net,
                            status,
                            vaultSnapshot: vaultRaw ? {
                                adminVaultGold: Number(vaultRaw.adminVaultGold) || 0,
                                towerPoolGold: Number(vaultRaw.towerPoolGold) || 0,
                                quizPoolGold: Number(vaultRaw.quizPoolGold) || 0
                            } : null,
                            rows: rows.slice(0, 20),
                            serverTime: now
                        }, 200, STUDIO_NO_STORE_HEADERS);
                    }

                    if (path === '/pt-alta/admin/backup' && request.method === 'GET') {
                        const [meta, jobs, teams, emps, missions, projects, letters, att, reqs, vote, payroll, audit, shifts, overtime, meetings, sop, assets, holidays, activityFeed] = await Promise.all([
                            loadPtMeta(), loadPtJobs(), loadPtTeams(), loadPtList(PT_EMPLOYEES_KEY),
                            loadPtList(PT_MISSIONS_KEY), loadPtList(PT_PROJECTS_KEY), loadPtList(PT_LETTERS_KEY),
                            loadPtList(PT_ATTENDANCE_KEY), loadPtList(PT_REQUESTS_KEY), kvGetJson(kv, PT_VOTE_KEY).catch(() => null),
                            loadPtList(PT_PAYROLL_KEY), loadPtList(PT_AUDIT_KEY),
                            loadPtShifts(), loadPtList(PT_OVERTIME_KEY), loadPtList(PT_MEETINGS_KEY),
                            loadPtSop(), loadPtAssets(), loadPtList(PT_HOLIDAYS_KEY), loadPtList(PT_ACTIVITY_KEY)
                        ]);
                        return jsonResponse({
                            ok: true,
                            exportedAt: now,
                            wita: `${ptWitaParts(now).ymd} ${ptWitaParts(now).hm} WITA`,
                            data: { meta, jobs, teams, employees: emps, missions, projects, letters, attendance: att, requests: reqs, vote, payroll, audit, shifts, overtime, meetings, sop, assets, holidays, activityFeed }
                        }, 200, STUDIO_NO_STORE_HEADERS);
                    }
                }

                return jsonResponse({ ok: false, error: 'Endpoint PT SISTEM ALTA tidak ditemukan.' }, 404, STUDIO_NO_STORE_HEADERS);
            }


            // ---------- EVENT & PESAN LIVE SERVER (WITA + MODIFIER + HADIAH 1:1) ----------
            if (path === '/api/events/publish' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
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
                    return jsonResponse({ ok: false, auditError: 'ERROR_LOAD_LEDGER', error: 'ERROR_LOAD_LEDGER: Daftar akun pemain belum termuat penuh, rekonsiliasi dibatalkan demi mencegah kehilangan saldo.' }, 409);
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status || 401);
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status || 401);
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status || 401);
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

                    const hasCanonicalItem = Boolean(itemOverride || legacyShopItem || repoMatch);
                    const unitPrice = Math.floor(Number(
                        (itemOverride && itemOverride.price !== undefined) ? itemOverride.price
                            : (legacyShopItem && legacyShopItem.price !== undefined) ? legacyShopItem.price
                                : (vault.shopPrices && vault.shopPrices[itemId] !== undefined) ? vault.shopPrices[itemId]
                                    : (repoMatch && repoMatch.price !== undefined) ? repoMatch.price
                                        : (body && body.price)
                    ) || 0);
                    if (unitPrice < 0 || (unitPrice === 0 && !hasCanonicalItem)) {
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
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
                    : { accountId: accId, playerName: accId, level: 1, gold: 0, rankTier: 'F', rankStars: 0, quizCurrentLevel: 1, solvedQuizIds: [], saveData: { player: { name: accId, level: 1, gold: 0 } } };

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

            // ---------- MODUL ⚖️ HUKUMAN BERTINGKAT (LOOKUP, DRY-RUN PREVIEW, EXECUTE + SNAPSHOT, PARDON/UNDO, AUDIT) ----------
            if (path === '/api/admin/punish/lookup' && request.method === 'GET') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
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
                await kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault));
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
                await kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault));
                return jsonResponse({ ok: true, stopped: true, mintJob: vault.mintJob, vault, serverTime: now }, 200);
            }

            // ---------- KUSTOMISASI KARAKTER 1:1 & STUDIO SKIN (ATOMIC HYBRID + BRANKAS 10M) ----------
            if (
                (path === '/api/customization/purchase' || path === '/api/economy/customize' || path === '/api/economy/skin-buy') &&
                request.method === 'POST'
            ) {
                const body = await request.json().catch(() => null);
                const accId = normalizeAccountId(body && (body.accountId || body.playerId));
                const rawSecret = body && (body.playerSecret || body.playerKey || request.headers.get('X-Player-Secret') || '');
                const reqType = String(
                    (body && (body.type || body.field)) ||
                    (path === '/api/economy/skin-buy' ? 'skin' : '')
                ).trim().toLowerCase();
                const action = String((body && body.action) || (reqType === 'skin' ? 'buy' : 'update')).trim().toLowerCase();

                if (!isValidAccountId(accId)) {
                    return jsonResponse({ ok: false, error: 'accountId / playerId tidak valid.' }, 400);
                }
                const validTypes = ['name', 'age', 'title', 'job', 'avatar', 'skin'];
                if (!validTypes.includes(reqType)) {
                    return jsonResponse({ ok: false, error: 'Tipe kustomisasi tidak valid.' }, 400);
                }

                const now = Date.now();
                const [{ ecosystem }, { vault }, playerDoc, custData] = await Promise.all([
                    getValidatedEcosystem(request, ctx, kv),
                    loadGoldVaultWithMintTick(kv, now),
                    kvGetJson(kv, `player:${accId}`).catch(() => null),
                    loadCustomizationBaselineAndLive(kv, now, false)
                ]);

                if (!playerDoc || typeof playerDoc !== 'object') {
                    return jsonResponse({ ok: false, error: 'Akun pemain belum terdaftar di server.' }, 404);
                }
                const authCheck = await verifyPlayerSecretForPurchase(kv, accId, rawSecret, playerDoc);
                if (!authCheck.ok) {
                    return jsonResponse({ ok: false, code: authCheck.code, error: authCheck.error }, authCheck.status);
                }
                if (playerDoc.cheatFlagged) {
                    return jsonResponse({ ok: false, cheatFlagged: true, error: 'Akun ditandai anti-cheat.' }, 403);
                }

                if (!playerDoc.saveData || typeof playerDoc.saveData !== 'object') playerDoc.saveData = {};
                if (!playerDoc.saveData.player || typeof playerDoc.saveData.player !== 'object') playerDoc.saveData.player = {};

                const merged = custData.merged;
                const live = custData.live;
                const rules = merged.rules || {};
                const toggles = merged.toggles || {};
                const prices = merged.prices || {};

                const ownedAvatars = Array.from(new Set(
                    []
                        .concat(Array.isArray(playerDoc.ownedAvatars) ? playerDoc.ownedAvatars : [])
                        .concat(Array.isArray(playerDoc.saveData.player.ownedAvatars) ? playerDoc.saveData.player.ownedAvatars : [])
                        .map(x => String(x || '').trim())
                        .filter(Boolean)
                ));
                const ownedSkins = Array.from(new Set(
                    []
                        .concat(Array.isArray(playerDoc.ownedSkins) ? playerDoc.ownedSkins : [])
                        .concat(Array.isArray(playerDoc.unlockedSkins) ? playerDoc.unlockedSkins : [])
                        .concat(Array.isArray(playerDoc.saveData.player.ownedSkins) ? playerDoc.saveData.player.ownedSkins : [])
                        .concat(Array.isArray(playerDoc.saveData.player.unlockedSkins) ? playerDoc.saveData.player.unlockedSkins : [])
                        .map(x => sanitizePlainText(x, 48).toUpperCase().replace(/[^A-Z0-9_-]/g, '_'))
                        .filter(Boolean)
                ));

                const playerRank = String(playerDoc.rankTier || playerDoc.saveData.player.rankTier || 'F').toUpperCase();
                const playerJob = String(playerDoc.job || playerDoc.saveData.player.job || 'Warrior');
                const hasExpectedPrice = body && body.expectedPrice !== undefined && body.expectedPrice !== null && body.expectedPrice !== '';
                const expectedPrice = hasExpectedPrice ? Math.floor(Number(body.expectedPrice)) : null;

                let serverPrice = 0;
                let txLabel = '';
                let txTargetId = '';
                let stockDecremented = false;
                let shouldRecordTx = false;
                let responseExtra = {};

                if (reqType === 'skin') {
                    const skinId = sanitizePlainText(body && (body.skinId || body.itemId || body.value), 48).toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
                    if (action === 'unequip') {
                        playerDoc.activeSkinId = '';
                        playerDoc.saveData.player.activeSkinId = '';
                        playerDoc.ownedSkins = ownedSkins;
                        playerDoc.unlockedSkins = ownedSkins;
                        playerDoc.saveData.player.ownedSkins = ownedSkins;
                        playerDoc.saveData.player.unlockedSkins = ownedSkins;
                        playerDoc.stateRevision = (Math.max(0, parseInt(playerDoc.stateRevision, 10) || 0)) + 1;
                        playerDoc.updatedAt = now;
                        await kv.setItem(`player:${accId}`, JSON.stringify(playerDoc));
                        await purgeHybridEdgeKeys(request, [`player:${accId}`]);
                        return jsonResponse({
                            ok: true,
                            type: 'skin',
                            action: 'unequip',
                            activeSkinId: '',
                            ownedSkins,
                            unlockedSkins: ownedSkins,
                            ownedAvatars,
                            gold: getAuthoritativePlayerGold(playerDoc),
                            stateRevision: playerDoc.stateRevision,
                            liveVersion: live.liveVersion,
                            serverTime: now
                        }, 200);
                    }
                    if (!skinId) return jsonResponse({ ok: false, error: 'skinId wajib valid.' }, 400);
                    const skin = (Array.isArray(merged.skins) ? merged.skins : []).find(s => s && s.id === skinId);
                    if (!skin) return jsonResponse({ ok: false, error: 'Skin tidak ditemukan di katalog.' }, 404);
                    const alreadyOwned = ownedSkins.includes(skinId);
                    if (!alreadyOwned) {
                        if (toggles.skins === false) {
                            return jsonResponse({ ok: false, error: 'Toko Studio Skin sedang dinonaktifkan oleh Admin.' }, 403);
                        }
                        if (skin.published === false) {
                            return jsonResponse({ ok: false, error: 'Skin ini sedang dalam status draft / tidak dijual.' }, 403);
                        }
                        if (skin.minRank && getRankOrderIndex(playerRank, ecosystem) < getRankOrderIndex(skin.minRank, ecosystem)) {
                            return jsonResponse({ ok: false, error: `Memerlukan minimal Rank ${skin.minRank} untuk membeli skin ini.` }, 403);
                        }
                        if (Array.isArray(skin.allowedJobs) && skin.allowedJobs.length > 0 && !skin.allowedJobs.includes(playerJob)) {
                            return jsonResponse({ ok: false, error: `Skin ini khusus untuk Job: ${skin.allowedJobs.join(', ')}.` }, 403);
                        }
                        if (skin.stock === 0) {
                            return jsonResponse({ ok: false, code: 'OUT_OF_STOCK', error: 'Stok skin ini sudah habis.' }, 409);
                        }
                        if (action === 'equip') {
                            return jsonResponse({ ok: false, error: 'Anda belum memiliki skin ini.' }, 400);
                        }
                        serverPrice = Math.max(0, Math.floor(Number(skin.price) || 0));
                    } else {
                        serverPrice = 0;
                    }

                    if (hasExpectedPrice && expectedPrice !== serverPrice) {
                        return jsonResponse({
                            ok: false,
                            code: 'PRICE_CHANGED',
                            error: `Harga skin berubah menjadi ${serverPrice} Gold. Mohon konfirmasi ulang.`,
                            serverPrice,
                            liveVersion: live.liveVersion,
                            config: merged
                        }, 409);
                    }

                    const playerGold = getAuthoritativePlayerGold(playerDoc);
                    if (playerGold < serverPrice) {
                        return jsonResponse({ ok: false, error: `Gold tidak cukup (${serverPrice} Gold, saldo ${playerGold}).` }, 400);
                    }

                    if (serverPrice > 0) {
                        syncGoldIntoPlayerDoc(playerDoc, playerGold - serverPrice);
                        vault.adminVaultGold += serverPrice;
                        vault.ledgerVersion += 1;
                        vault.updatedAt = now;
                    }
                    if (!alreadyOwned) {
                        ownedSkins.push(skinId);
                        shouldRecordTx = true;
                        if (skin.stock > 0) {
                            const nextStock = Math.max(0, skin.stock - 1);
                            if (!live.skinOverrides || typeof live.skinOverrides !== 'object') live.skinOverrides = {};
                            live.skinOverrides[skinId] = { ...skin, stock: nextStock };
                            live.extraSkins = (Array.isArray(live.extraSkins) ? live.extraSkins : []).map(ex => (ex && ex.id === skinId ? { ...ex, stock: nextStock } : ex));
                            live.liveVersion = Math.max(1, parseInt(live.liveVersion, 10) || 1) + 1;
                            stockDecremented = true;
                        }
                    }
                    playerDoc.ownedSkins = ownedSkins;
                    playerDoc.unlockedSkins = ownedSkins;
                    playerDoc.activeSkinId = skinId;
                    playerDoc.saveData.player.ownedSkins = ownedSkins;
                    playerDoc.saveData.player.unlockedSkins = ownedSkins;
                    playerDoc.saveData.player.activeSkinId = skinId;
                    txLabel = `Skin: ${skin.name}`;
                    txTargetId = skinId;
                    responseExtra = { skinId, activeSkinId: skinId, ownedSkins, unlockedSkins: ownedSkins };
                } else if (reqType === 'avatar') {
                    if (toggles.avatar === false) {
                        return jsonResponse({ ok: false, error: 'Fitur ubah AVATAR sedang dinonaktifkan oleh Admin.' }, 403);
                    }
                    const targetVal = sanitizePlainText(body && (body.avatarId || body.value), 32);
                    const av = (Array.isArray(merged.avatars) ? merged.avatars : []).find(
                        a => a && (a.id === targetVal.toUpperCase() || a.icon === targetVal)
                    );
                    if (!av) return jsonResponse({ ok: false, error: 'Avatar tidak ditemukan di katalog resmi.' }, 404);
                    const alreadyOwned = ownedAvatars.includes(av.id) || ownedAvatars.includes(av.icon) || String(playerDoc.saveData.player.avatar || '') === av.icon;
                    if (!alreadyOwned) {
                        if (av.enabled === false) {
                            return jsonResponse({ ok: false, error: 'Avatar ini sedang dinonaktifkan oleh Admin.' }, 403);
                        }
                        if (av.minRank && getRankOrderIndex(playerRank, ecosystem) < getRankOrderIndex(av.minRank, ecosystem)) {
                            return jsonResponse({ ok: false, error: `Avatar ${av.icon} memerlukan minimal Rank ${av.minRank}.` }, 403);
                        }
                        serverPrice = av.priceOverride !== null && av.priceOverride !== undefined
                            ? Math.max(0, Math.floor(Number(av.priceOverride) || 0))
                            : Math.max(0, Math.floor(Number(prices.avatarDefault) || 0));
                    } else {
                        serverPrice = 0;
                    }

                    if (hasExpectedPrice && expectedPrice !== serverPrice) {
                        return jsonResponse({
                            ok: false,
                            code: 'PRICE_CHANGED',
                            error: `Harga avatar berubah menjadi ${serverPrice} Gold. Mohon konfirmasi ulang.`,
                            serverPrice,
                            liveVersion: live.liveVersion,
                            config: merged
                        }, 409);
                    }

                    const playerGold = getAuthoritativePlayerGold(playerDoc);
                    if (playerGold < serverPrice) {
                        return jsonResponse({ ok: false, error: `Gold tidak cukup (${serverPrice} Gold, saldo ${playerGold}).` }, 400);
                    }

                    if (serverPrice > 0) {
                        syncGoldIntoPlayerDoc(playerDoc, playerGold - serverPrice);
                        vault.adminVaultGold += serverPrice;
                        vault.ledgerVersion += 1;
                        vault.updatedAt = now;
                    }
                    if (!ownedAvatars.includes(av.id)) {
                        ownedAvatars.push(av.id);
                        shouldRecordTx = true;
                    }
                    playerDoc.avatar = av.icon;
                    playerDoc.ownedAvatars = ownedAvatars;
                    playerDoc.saveData.player.avatar = av.icon;
                    playerDoc.saveData.player.ownedAvatars = ownedAvatars;
                    txLabel = `Avatar: ${av.icon} ${av.label}`;
                    txTargetId = av.id;
                    responseExtra = { field: 'avatar', value: av.icon, avatarId: av.id, ownedAvatars };
                } else {
                    if (toggles[reqType] === false) {
                        return jsonResponse({ ok: false, error: `Fitur ubah ${reqType.toUpperCase()} sedang dinonaktifkan oleh Admin.` }, 403);
                    }
                    const maxLen = reqType === 'name'
                        ? Math.floor(clampNumber(rules.maxNameLen, 4, 60, 28))
                        : (reqType === 'title' ? Math.floor(clampNumber(rules.maxTitleLen, 4, 80, 40)) : 36);
                    const cleanVal = sanitizePlainText(body && body.value, maxLen);
                    if (!cleanVal) {
                        return jsonResponse({ ok: false, error: `Nilai ${reqType} tidak boleh kosong.` }, 400);
                    }
                    if (reqType === 'name' || reqType === 'title') {
                        const lowerVal = cleanVal.toLowerCase();
                        const blocked = Array.isArray(rules.blockedWords) ? rules.blockedWords : [];
                        const hit = blocked.find(w => w && lowerVal.includes(String(w).toLowerCase()));
                        if (hit) {
                            return jsonResponse({ ok: false, error: `Teks mengandung kata terlarang: "${hit}".` }, 400);
                        }
                    }
                    if (reqType === 'age') {
                        const ageNum = Number(cleanVal);
                        const minA = Math.floor(clampNumber(rules.minAge, 0, 99999, 1));
                        const maxA = Math.max(minA, Math.floor(clampNumber(rules.maxAge, 1, 999999, 9999)));
                        if (!Number.isFinite(ageNum) || !Number.isInteger(ageNum) || ageNum < minA || ageNum > maxA) {
                            return jsonResponse({ ok: false, error: `Umur harus angka bulat antara ${minA} dan ${maxA}.` }, 400);
                        }
                    }
                    if (reqType === 'job') {
                        const customJobNames = (Array.isArray(ecosystem.jobs) ? ecosystem.jobs : []).map(j => String(j.name || j.id || ''));
                        const validJobPool = BUILTIN_STANDARD_JOBS.concat(CANON_EXCLUSIVE_JOBS).concat(customJobNames);
                        if (!validJobPool.includes(cleanVal)) {
                            return jsonResponse({ ok: false, error: `Job "${cleanVal}" tidak terdaftar di ekosistem ALTA.` }, 400);
                        }
                        if (toggles.canonSingleJobLock !== false) {
                            if (CANON_EXCLUSIVE_JOBS.includes(cleanVal) && playerJob !== cleanVal) {
                                return jsonResponse({ ok: false, error: `Job Tunggal Dunia (${cleanVal}) terkunci oleh Hukum Canon ALTA.` }, 403);
                            }
                            if (CANON_EXCLUSIVE_JOBS.includes(playerJob) && cleanVal !== playerJob) {
                                return jsonResponse({ ok: false, error: `Pemegang Job Tunggal Dunia (${playerJob}) terkunci oleh Hukum Canon.` }, 403);
                            }
                        }
                    }
                    const currentVal = String(
                        reqType === 'name' ? (playerDoc.playerName || playerDoc.saveData.player.name || '') :
                        reqType === 'job' ? playerJob :
                        (playerDoc.saveData.player[reqType] || '')
                    ).trim();
                    if (currentVal === cleanVal) {
                        return jsonResponse({ ok: false, error: `Nilai ${reqType.toUpperCase()} sama dengan profil saat ini.` }, 400);
                    }
                    const cdSec = Math.max(0, Math.floor(Number(rules.cooldownSeconds) || 0));
                    const lastCustAt = Math.max(0, Number(playerDoc.lastCustomizeAt) || 0);
                    if (cdSec > 0 && lastCustAt > 0 && (now - lastCustAt) < cdSec * 1000) {
                        const waitSec = Math.ceil((cdSec * 1000 - (now - lastCustAt)) / 1000);
                        return jsonResponse({ ok: false, code: 'COOLDOWN', error: `Tunggu ${waitSec} detik sebelum mengubah identitas lagi.` }, 429);
                    }

                    serverPrice = Math.max(0, Math.floor(Number(prices[reqType]) || 0));
                    if (hasExpectedPrice && expectedPrice !== serverPrice) {
                        return jsonResponse({
                            ok: false,
                            code: 'PRICE_CHANGED',
                            error: `Harga ubah ${reqType.toUpperCase()} berubah menjadi ${serverPrice} Gold. Mohon konfirmasi ulang.`,
                            serverPrice,
                            liveVersion: live.liveVersion,
                            config: merged
                        }, 409);
                    }

                    const playerGold = getAuthoritativePlayerGold(playerDoc);
                    if (playerGold < serverPrice) {
                        return jsonResponse({ ok: false, error: `Gold tidak cukup (${serverPrice} Gold, saldo ${playerGold}).` }, 400);
                    }

                    if (serverPrice > 0) {
                        syncGoldIntoPlayerDoc(playerDoc, playerGold - serverPrice);
                        vault.adminVaultGold += serverPrice;
                        vault.ledgerVersion += 1;
                        vault.updatedAt = now;
                    }
                    playerDoc.saveData.player[reqType] = reqType === 'age' ? String(Math.floor(Number(cleanVal))) : cleanVal;
                    if (reqType === 'name') playerDoc.playerName = cleanVal;
                    if (reqType === 'job') playerDoc.job = cleanVal;
                    if (reqType === 'title') playerDoc.title = cleanVal;
                    if (reqType === 'age') playerDoc.age = String(Math.floor(Number(cleanVal)));
                    playerDoc.lastCustomizeAt = now;
                    shouldRecordTx = serverPrice > 0;
                    txLabel = `Ubah ${reqType.toUpperCase()}: ${cleanVal}`;
                    txTargetId = reqType;
                    responseExtra = { field: reqType, value: playerDoc.saveData.player[reqType] };
                }

                playerDoc.stateRevision = (Math.max(0, parseInt(playerDoc.stateRevision, 10) || 0)) + 1;
                playerDoc.updatedAt = now;

                // Tulis player dulu agar sealVaultHash (v17) membaca saldo terbaru (drift 0 G / Hash Match)
                await kv.setItem(`player:${accId}`, JSON.stringify(playerDoc));

                if (serverPrice > 0) {
                    await sealVaultHash(kv, vault);
                    await kv.setItem(ECONOMY_VAULT_KEY, JSON.stringify(vault));
                }

                if (shouldRecordTx || stockDecremented) {
                    const txId = `CUST_${now.toString(36).toUpperCase()}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
                    const nextTx = {
                        txId,
                        at: now,
                        witaTime: formatWitaDateTime(now),
                        accountId: accId,
                        playerName: sanitizePlainText(playerDoc.playerName || playerDoc.saveData.player.name || accId, 40),
                        type: reqType,
                        targetId: txTargetId,
                        label: sanitizePlainText(txLabel, 96),
                        priceGold: serverPrice,
                        vaultAfter: vault.adminVaultGold
                    };
                    live.recentTransactions = [nextTx].concat(Array.isArray(live.recentTransactions) ? live.recentTransactions : []).slice(0, 100);
                    live.updatedAt = now;
                    live.updatedAtWita = formatWitaDateTime(now);
                    live.integrityHash = await computeCustomizationLiveHash(live);
                    await kv.setItem(CUSTOMIZATION_LIVE_KEY, JSON.stringify(live));
                    if (serverPrice > 0) {
                        await appendChainBlock(kv, env, 'CUSTOMIZATION_PURCHASE', {
                            txId,
                            accountId: accId,
                            type: reqType,
                            targetId: txTargetId,
                            priceGold: serverPrice,
                            destination: 'adminVaultGold'
                        }, vault, ecosystem, now).catch(() => {});
                    }
                }

                const purgeList = [`player:${accId}`];
                if (serverPrice > 0) purgeList.push(ECONOMY_VAULT_KEY);
                if (shouldRecordTx || stockDecremented) purgeList.push(CUSTOMIZATION_LIVE_KEY);
                await purgeHybridEdgeKeys(request, purgeList);

                const nextMerged = stockDecremented ? mergeCustomizationConfig(custData.baseline, live) : merged;
                return jsonResponse({
                    ok: true,
                    type: reqType,
                    action,
                    feeGold: serverPrice,
                    feePaid: serverPrice,
                    gold: getAuthoritativePlayerGold(playerDoc),
                    stateRevision: playerDoc.stateRevision,
                    vault,
                    liveVersion: live.liveVersion,
                    config: nextMerged,
                    ownedAvatars,
                    ownedSkins,
                    ...responseExtra,
                    serverTime: now
                }, 200, { 'X-Alta-Customization-Version': String(live.liveVersion) });
            }

            // ---------- CUSTOM-NERF SEASON RESET (DRY-RUN PREVIEW + SNAPSHOT + TAX 1:1) ----------
            if (path === '/api/admin/season-reset/preview' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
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
                const now = Date.now();
                const playerDoc = await kvGetJson(kv, `player:${accId}`).catch(() => null);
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
                    if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
                    const settled = await settlePvpRoomEscrow(kv, room, '', 'Ditutup & Refund oleh Admin.', ecosystem, now);
                    return jsonResponse({ ok: true, settled: true, ...settled, serverTime: now }, 200);
                }

                if (room.status === 'WAITING' && accId && accId === normalizeAccountId(room.hostId)) {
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status || 401);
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status || 401);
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status || 401);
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status || 401);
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status || 401);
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

                const [repoCatalog] = await Promise.all([
                    action === 'skill' ? kvGetJson(kv, 'catalog:repo').catch(() => null) : Promise.resolve(null)
                ]);
                const ownedSkills = (playerDoc && playerDoc.saveData && playerDoc.saveData.player && Array.isArray(playerDoc.saveData.player.skills))
                    ? playerDoc.saveData.player.skills : undefined;
                const reqSkillId = body && body.skillId ? String(body.skillId) : '';
                const ownedSkillObj = (Array.isArray(ownedSkills) && reqSkillId)
                    ? ownedSkills.find(s => s && typeof s === 'object' && (String(s.id) === reqSkillId || String(s.catalogId || '') === reqSkillId))
                    : null;
                const lookupSkillKey = (ownedSkillObj && ownedSkillObj.catalogId) ? String(ownedSkillObj.catalogId) : reqSkillId;
                const repoItems = repoCatalog && Array.isArray(repoCatalog.items) ? repoCatalog.items : [];
                const repoSkillObj = lookupSkillKey ? repoItems.find(x => x && String(x.id) === lookupSkillKey) : null;
                const ovSkillObj = lookupSkillKey && ecosystem && ecosystem.itemsOverride ? ecosystem.itemsOverride[lookupSkillKey] : null;
                const resolvedSkillMeta = {
                    ...(repoSkillObj || {}),
                    ...(ovSkillObj || {}),
                    ...(ownedSkillObj || {})
                };
                const customMpCost = action === 'skill'
                    ? Math.max(0, Math.min(200, Math.round(Number(resolvedSkillMeta.mp !== undefined ? resolvedSkillMeta.mp : 25) || 0)))
                    : (action === 'artifact' ? 35 : 0);

                const guard = validateCombatActionServer(actor, {
                    action,
                    skillId: body && body.skillId,
                    artifactId: body && body.artifactId,
                    mpCost: customMpCost,
                    cooldownKey: action === 'skill' ? (reqSkillId ? `skill:${reqSkillId}` : 'skill') : ''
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

                const target = opponents[0];
                const roundLogs = [];
                let playerDamage = 0;
                actor.lastActionAt = now;
                if (action === 'defend') {
                    actor.mp = Math.min(actor.maxMp, actor.mp + Math.max(15, Math.round(actor.maxMp * 0.16)));
                    actor.hp = Math.min(actor.maxHp, actor.hp + Math.round(actor.maxHp * 0.08));
                    roundLogs.push(`🛡️ [Ronde ${room.round}] ${actor.name} bertahan di zona aman (+MP & +HP).`);
                } else {
                    const effType = String(resolvedSkillMeta.effectType || resolvedSkillMeta.effectKind || '').toLowerCase();
                    const effVal = Number(resolvedSkillMeta.effectValue) || 0;
                    const skillEl = String(resolvedSkillMeta.element || '').trim();
                    const elTag = skillEl && skillEl !== 'Netral' ? ` [${skillEl}]` : '';
                    const skillLabel = resolvedSkillMeta.name ? `${resolvedSkillMeta.name}${elTag}` : action.toUpperCase();
                    actor.mp = Math.max(0, actor.mp - customMpCost);
                    if (action === 'skill') {
                        if (!actor.cooldowns) actor.cooldowns = {};
                        const cdSec = Math.max(2, Math.min(30, Number(resolvedSkillMeta.cooldownSec || resolvedSkillMeta.cdSec || 2) || 2));
                        actor.cooldowns[reqSkillId ? `skill:${reqSkillId}` : 'skill'] = now + cdSec * 1000;
                    }
                    if (action === 'skill' && effType === 'heal') {
                        const pct = effVal > 1 ? Math.min(0.65, effVal / 100) : Math.max(0.18, Math.min(0.65, effVal || 0.28));
                        const healAmt = Math.max(20, Math.round(actor.maxHp * pct));
                        actor.hp = Math.min(actor.maxHp, actor.hp + healAmt);
                        roundLogs.push(`💚 [Ronde ${room.round}] ${actor.name} memakai ${skillLabel} (+${healAmt} HP)!`);
                    } else if (action === 'skill' && effType === 'buff') {
                        const pct = effVal > 1 ? Math.min(0.45, effVal / 100) : Math.max(0.15, Math.min(0.45, effVal || 0.20));
                        actor.atk = Math.round(actor.atk * (1 + pct * 0.5));
                        actor.def = Math.round(actor.def * (1 + pct * 0.4));
                        roundLogs.push(`⚡ [Ronde ${room.round}] ${actor.name} mengaktifkan ${skillLabel} (+ATK & +DEF)!`);
                    } else {
                        let mult = action === 'skill' ? 1.65 : (action === 'artifact' ? 1.9 : 1.0);
                        if (action === 'skill' && effVal > 0) {
                            const rawMult = effVal >= 10 ? effVal / 100 : effVal;
                            mult = Math.max(0.85, Math.min(3.2, rawMult));
                        }
                        playerDamage = Math.max(14, Math.round((actor.atk * mult - target.def * 0.35) * (0.92 + Math.random() * 0.16)));
                        target.hp = Math.max(0, target.hp - playerDamage);
                        let fxNote = '';
                        if (action === 'skill' && effType === 'freeze' && target.hp > 0) {
                            target.stunnedUntil = now + 45000;
                            fxNote = ' ❄️ [BEKU]';
                        } else if (action === 'skill' && effType === 'debuff' && target.hp > 0) {
                            const debPct = effVal > 1 ? Math.min(0.4, effVal / 100) : Math.max(0.12, Math.min(0.4, effVal || 0.2));
                            target.def = Math.max(0, Math.round(target.def * (1 - debPct)));
                            target.atk = Math.max(1, Math.round(target.atk * (1 - debPct * 0.5)));
                            fxNote = ' 🛡️ [DEBUFF]';
                        }
                        roundLogs.push(`⚔️ [Ronde ${room.round}] ${actor.name} (${skillLabel}) menyerang ${target.name} (-${playerDamage} HP)${fxNote}!`);
                        if (target.hp <= 0) {
                            target.eliminated = true;
                            actor.kills = (actor.kills || 0) + 1;
                            roundLogs.push(`💀 ${target.name} tereliminasi oleh ${actor.name}!`);
                        }
                    }
                }

                // Target membalas jika masih hidup dan tidak sedang Membeku/Stun
                if (!target.eliminated && target.hp > 0) {
                    if (target.stunnedUntil && Number(target.stunnedUntil) > now) {
                        target.stunnedUntil = 0;
                        roundLogs.push(`❄️ ${target.name} membeku oleh efek skill dan gagal membalas!`);
                    } else {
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
                await kv.setItem(TICKETS_VAULT_KEY, JSON.stringify(doc));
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status || 401);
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status || 401);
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status || 401, auth.clearCookie ? { 'Set-Cookie': clearMasterSessionCookie() } : null);

                const now = Date.now();
                const [
                    onlineState,
                    vaultRes,
                    ecoRes,
                    ticketsRes,
                    bugDocRaw,
                    masterCfg,
                    keyfileCfg,
                    webauthnCfg,
                    masterSession
                ] = await Promise.all([
                    readOnlineUsersCache(now),
                    loadGoldVaultWithMintTick(kv, now),
                    getValidatedEcosystem(request, ctx, kv),
                    loadTicketsWithExpirySweep(kv, now),
                    kvGetJson(kv, BUG_REPORTS_KEY).catch(() => null),
                    kvGetJson(kv, MASTER_KEY_CONFIG_KEY).catch(() => null),
                    kvGetJson(kv, MASTER_KEYFILE_CONFIG_KEY).catch(() => null),
                    kvGetJson(kv, MASTER_WEBAUTHN_CONFIG_KEY).catch(() => null),
                    verifyMasterSessionToken(request, kv, env)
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
            if (path === '/api/catalog' && request.method === 'GET') {
                return await handleGetDriveCatalog(request, ctx, kv);
            }

            if (path === '/api/catalog/purge' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, false);
                if (!checkAdminAuthIfConfigured(request, env, CATALOG_DRIVE_CONFIG_KEY) && auth.mode !== 'master_session') {
                    return jsonResponse({ ok: false, error: 'Unauthorized catalog cache purge.' }, 401);
                }
                const body = await request.json().catch(() => ({}));
                const now = Date.now();
                const verStr = body && body.catalogVersion ? String(body.catalogVersion) : String(now);
                try {
                    const { ecosystem } = await getValidatedEcosystem(request, ctx, kv, true);
                    const curMeta = (ecosystem && ecosystem.catalogMeta && typeof ecosystem.catalogMeta === 'object') ? ecosystem.catalogMeta : {};
                    await saveValidatedEcosystem(request, kv, {
                        catalogMeta: { ...curMeta, catalogVersion: Number(verStr) || now, updatedAt: now }
                    }, now);
                } catch (_) {}
                await purgeCatalogEdgeCaches(request, verStr);
                await purgeEcosystemEdgeCache(request);
                return jsonResponse({ ok: true, purged: true, catalogVersion: Number(verStr) || now, timestamp: now }, 200);
            }

            if (path === '/api/catalog/empty' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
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
                    if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
                    return jsonResponse({ ok: true, zeroLeakPublic: true, ledger, serverTime: now }, 200);
                }
                return jsonResponse({ ok: true, zeroLeakPublic: true, ledger: toZeroLeakPublicLedger(ledger), serverTime: now }, 200);
            }

            if (path === '/api/chain/seal' && request.method === 'POST') {
                const auth = await checkAdminOrMasterAuth(request, env, kv, true);
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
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
                if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 401);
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
                return jsonResponse({ ok: true, key, found: true, value: parsed, ...(extraCatVer !== undefined ? { catalogVersion: extraCatVer } : {}) }, 200, extraHeaders);
            }

            if (path === '/list' && request.method === 'GET') {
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
                    if (staticAuth.configured && !isAdminCaller) {
                        return jsonResponse({ ok: false, error: 'Unauthorized admin write.' }, 401);
                    }
                    if (!staticAuth.configured && (key === ECONOMY_VAULT_KEY || key === ECOSYSTEM_CONFIG_KEY || key === TICKETS_VAULT_KEY)) {
                        const masterCfg = await kvGetJson(kv, MASTER_KEY_CONFIG_KEY).catch(() => null);
                        if (masterCfg && masterCfg.keyHash && !isAdminCaller) {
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

                if (key.startsWith('player:') && nextVal && typeof nextVal === 'object' && !isAdminCaller) {
                    const accId = normalizeAccountId(key.slice('player:'.length));
                    if (isValidAccountId(accId)) {
                        const existingPlayer = await kvGetJson(kv, key).catch(() => null);
                        const authGold = getAuthoritativePlayerGold(existingPlayer);
                        const existingRev = Math.max(0, parseInt(existingPlayer && existingPlayer.stateRevision, 10) || 0);
                        const incomingRev = Math.max(0, parseInt(nextVal.stateRevision, 10) || 0);
                        const incomingTopGold = Math.floor(Number(nextVal.gold !== undefined ? nextVal.gold : (nextVal.saveData && nextVal.saveData.player ? nextVal.saveData.player.gold : 0)) || 0);
                        const incomingSaveGold = Math.floor(Number((nextVal.saveData && nextVal.saveData.player && nextVal.saveData.player.gold !== undefined) ? nextVal.saveData.player.gold : incomingTopGold) || 0);
                        const reportedGold = Math.max(incomingTopGold, incomingSaveGold);

                        if (reportedGold > authGold) {
                            await recordCheatIncident(kv, accId, `LOCALSTORAGE_GOLD_CLAMP:${reportedGold}>${authGold}`, reportedGold, authGold, now);
                        }

                        nextVal = JSON.parse(JSON.stringify(nextVal));
                        syncGoldIntoPlayerDoc(nextVal, authGold);
                        nextVal.stateRevision = Math.max(existingRev, incomingRev);
                        if (existingPlayer && typeof existingPlayer === 'object') {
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
                if (key.startsWith('catalog:item:') && nextVal && typeof nextVal === 'object') {
                    const catItemId = String(nextVal.id || key.slice('catalog:item:'.length)).trim();
                    await commitCatalogItemToCanonicalRegistry(request, ctx, kv, catItemId, nextVal, false, now);
                }
                if (key.startsWith('player:') || key === ECONOMY_VAULT_KEY) {
                    await purgeHybridEdgeKeys(request, [key, ECONOMY_VAULT_KEY]);
                }
                if (key === CATALOG_DRIVE_CONFIG_KEY) {
                    await purgeCatalogEdgeCaches(request, nextVal && nextVal.catalogVersion ? String(nextVal.catalogVersion) : '');
                }
                return jsonResponse({ ok: true, key, saved: true, piggybackUpdated: Boolean(piggyMeta), updatedAt: now }, 200);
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
                const masterSession = await verifyMasterSessionToken(request, kv, env);
                if (!checkAdminAuthIfConfigured(request, env, key) && !masterSession) {
                    return jsonResponse({ ok: false, error: 'Unauthorized admin delete.' }, 401);
                }
                await kv.removeItem(key);
                if (key.startsWith('catalog:item:')) {
                    await commitCatalogItemToCanonicalRegistry(request, ctx, kv, key.slice('catalog:item:'.length), null, true, Date.now());
                }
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
                const [, ptr, onlinePing, liveInt, ptMeta] = await Promise.all([
                    kv.setItem(`presence:${accountId}`, JSON.stringify(payload), { expirationTtl: 86400 }),
                    getCatalogDrivePointerCached(request, ctx, kv).catch(() => null),
                    writeOnlineUserPing(ctx, { ...payload, rankTier: body && body.rankTier }, now).catch(() => null),
                    kvGetJson(kv, INTERVIEW_LIVE_KEY).catch(() => null),
                    kvGetJson(kv, PT_META_KEY).catch(() => null)
                ]);
                const catVer = ptr ? (Number(ptr.catalogVersion) || 0) : 0;
                const interviewVersion = Math.max(1, parseInt(liveInt && liveInt.liveVersion, 10) || 1);
                const pvaRecruitment = ptBuildPublicRecruitment(ptMeta, now);
                return jsonResponse({
                    ok: true,
                    presence: payload,
                    onlineCount: onlinePing ? onlinePing.onlineCount : 0,
                    catalogVersion: catVer,
                    interviewVersion,
                    pvaRecruitment,
                    serverTime: now
                }, 200, {
                    ...(catVer ? { 'X-Alta-Catalog-Version': String(catVer) } : {}),
                    'X-Alta-Interview-Version': String(interviewVersion)
                });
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
                const masterSession = await verifyMasterSessionToken(request, kv, env);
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
                const masterSession = senderRole === 'admin' ? await verifyMasterSessionToken(request, kv, env) : null;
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
                const masterSession = viewer === 'admin' ? await verifyMasterSessionToken(request, kv, env) : null;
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
                const masterSession = await verifyMasterSessionToken(request, kv, env);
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
