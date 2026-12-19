/* ==========================================================================
   PT SISTEM ALTA — KTP & CV Digital Fiktif (Zero Real PII)
   - NIK Fiktif wajib prefix 99 (format 99XX-XXXX-XXXX-XXXX)
   - Foto opsional: crop 1:1 160x160 <= 15 KB, HANYA localStorage + Google Drive
   - TIDAK PERNAH mengirim photoDataUrl atau playerSecret ke Worker KV publik
   - Render 100% textContent / DOM node aman (anti-XSS)
   ========================================================================== */
(function (global) {
    'use strict';

    const API_BASE = 'https://alta-social-backend.opguwehmc.workers.dev';
    const PROFILE_KEY_LEGACY = 'ALTA_PROFILE_V1';
    const ONBOARD_KEY_LEGACY = 'ALTA_PROFILE_ONBOARD_DONE_V1';
    const PROFILE_KEY_PREFIX = 'alta_profile_';
    const ONBOARD_KEY_PREFIX = 'alta_profile_onboard_';
    const SAVE_KEY = 'SISTEM_ALTA_CANON_V6';
    const PLAYER_KEY_STORAGE = 'ALTA_PLAYER_KEY';
    const GALLERY_PREFIX = 'ALTA_INTERVIEW_GALLERY_V1:';
    const STATS_PREFIX = 'ALTA_INTERVIEW_STATS_V1:';
    const MAX_PHOTO_BYTES = 15 * 1024;
    const ALLOWED_SKILLS = [
        'Bug Hunter',
        'Raja Kuis',
        'Penakluk Menara',
        'Ahli Fotokopi',
        'Speedrunner',
        'Tukang Rebahan',
        'Kolektor Kupon',
        'Sound Engineer'
    ];

    const AVATARS = [
        { id: 'av1', label: 'Dev Malam', bg: '#1e293b', fg: '#38bdf8', acc: '#fbbf24' },
        { id: 'av2', label: 'QA Detektif', bg: '#1f2937', fg: '#34d399', acc: '#f472b6' },
        { id: 'av3', label: 'Sound Master', bg: '#2e1065', fg: '#c084fc', acc: '#facc15' },
        { id: 'av4', label: 'HRD Santai', bg: '#3f1d2e', fg: '#fb7185', acc: '#fde68a' },
        { id: 'av5', label: 'Operator Kopi', bg: '#27272a', fg: '#fbbf24', acc: '#60a5fa' },
        { id: 'av6', label: 'Ksatria Menara', bg: '#0f172a', fg: '#f59e0b', acc: '#34d399' },
        { id: 'av7', label: 'Analis Kuis', bg: '#0c4a6e', fg: '#7dd3fc', acc: '#fca5a5' },
        { id: 'av8', label: 'Magang Abadi', bg: '#14532d', fg: '#86efac', acc: '#fcd34d' }
    ];

    let modalEl = null;
    let activeTab = 'card';
    let draftProfile = null;
    let photoError = '';
    let lastLoadedAccountKey = '';

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = String(text);
        return node;
    }

    function clearEl(node) {
        while (node && node.firstChild) node.removeChild(node.firstChild);
    }

    function cleanText(raw, maxLen) {
        return String(raw == null ? '' : raw)
            .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
            .replace(/[<>]/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, maxLen || 60);
    }

    function randDigits(n) {
        let out = '';
        for (let i = 0; i < n; i++) out += String(Math.floor(Math.random() * 10));
        return out;
    }

    function generateNik99() {
        return `99${randDigits(2)}-${randDigits(4)}-${randDigits(4)}-${randDigits(4)}`;
    }

    function generateMemberCode() {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        let out = '';
        for (let i = 0; i < 4; i++) out += chars[Math.floor(Math.random() * chars.length)];
        return `ALTA-${out}`;
    }

    function todayYmd() {
        const d = new Date();
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    }

    function readGameContext() {
        let saveObj = null;
        try {
            const raw = global.localStorage && global.localStorage.getItem(SAVE_KEY);
            if (raw) saveObj = JSON.parse(raw);
        } catch (_) {}
        const p = (saveObj && saveObj.player && typeof saveObj.player === 'object') ? saveObj.player : {};
        const acc = cleanText((saveObj && (saveObj.accountId || saveObj.playerId)) || p.accountId || p.playerId || '', 24).toUpperCase();
        const secret = (() => {
            try { return cleanText(global.localStorage && global.localStorage.getItem(PLAYER_KEY_STORAGE) || '', 48).toUpperCase(); }
            catch (_) { return ''; }
        })();
        const validAcc = /^ALTA-[A-Z0-9]{4,12}$/.test(acc) ? acc : '';
        return {
            accountId: validAcc,
            playerSecret: secret,
            hasServerAuth: Boolean(validAcc && secret),
            playerName: cleanText(p.name || 'Pelamar ALTA', 20) || 'Pelamar ALTA',
            rankTier: cleanText(p.rankTier || 'F', 8) || 'F',
            gold: Math.max(0, Math.floor(Number(p.gold) || 0)),
            floor: Math.max(1, parseInt(p.highestFloor || p.floor, 10) || 1),
            quizScore: Math.max(0, parseInt(p.quizCorrect || p.quizWins || (saveObj && saveObj.quiz && saveObj.quiz.correct), 10) || 0),
            qaVerifiedCount: Math.max(0, parseInt(p.qaVerifiedCount, 10) || 0)
        };
    }

    function getAccountStorageSuffix() {
        const ctx = readGameContext();
        return ctx.accountId ? ctx.accountId : 'guest';
    }

    function getProfileStorageKey() {
        return PROFILE_KEY_PREFIX + getAccountStorageSuffix();
    }

    function getOnboardStorageKey() {
        return ONBOARD_KEY_PREFIX + getAccountStorageSuffix();
    }

    function resetInMemoryState() {
        draftProfile = null;
        photoError = '';
        lastLoadedAccountKey = getAccountStorageSuffix();
    }

    function createAvatarSvg(avatarId) {
        const av = AVATARS.find(a => a.id === avatarId) || AVATARS[0];
        const NS = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('viewBox', '0 0 64 64');
        svg.setAttribute('aria-hidden', 'true');

        const rect = document.createElementNS(NS, 'rect');
        rect.setAttribute('width', '64');
        rect.setAttribute('height', '64');
        rect.setAttribute('rx', '10');
        rect.setAttribute('fill', av.bg);
        svg.appendChild(rect);

        const body = document.createElementNS(NS, 'path');
        body.setAttribute('d', 'M14 58c0-11 8-18 18-18s18 7 18 18');
        body.setAttribute('fill', av.fg);
        body.setAttribute('opacity', '0.92');
        svg.appendChild(body);

        const collar = document.createElementNS(NS, 'path');
        collar.setAttribute('d', 'M26 42l6 8 6-8');
        collar.setAttribute('fill', 'none');
        collar.setAttribute('stroke', av.acc);
        collar.setAttribute('stroke-width', '2.8');
        collar.setAttribute('stroke-linecap', 'round');
        svg.appendChild(collar);

        const head = document.createElementNS(NS, 'circle');
        head.setAttribute('cx', '32');
        head.setAttribute('cy', '26');
        head.setAttribute('r', '12');
        head.setAttribute('fill', '#fde68a');
        svg.appendChild(head);

        const hair = document.createElementNS(NS, 'path');
        hair.setAttribute('d', 'M20 24c1-9 23-9 24 0-3-4-9-6-12-6s-9 2-12 6z');
        hair.setAttribute('fill', av.fg);
        svg.appendChild(hair);

        const e1 = document.createElementNS(NS, 'circle');
        e1.setAttribute('cx', '27.5'); e1.setAttribute('cy', '27'); e1.setAttribute('r', '1.8'); e1.setAttribute('fill', '#0f172a');
        const e2 = document.createElementNS(NS, 'circle');
        e2.setAttribute('cx', '36.5'); e2.setAttribute('cy', '27'); e2.setAttribute('r', '1.8'); e2.setAttribute('fill', '#0f172a');
        svg.appendChild(e1);
        svg.appendChild(e2);

        const smile = document.createElementNS(NS, 'path');
        smile.setAttribute('d', 'M28 32q4 3 8 0');
        smile.setAttribute('fill', 'none');
        smile.setAttribute('stroke', '#0f172a');
        smile.setAttribute('stroke-width', '1.8');
        smile.setAttribute('stroke-linecap', 'round');
        svg.appendChild(smile);

        return svg;
    }

    function buildDefaultProfile() {
        const ctx = readGameContext();
        return {
            schemaVersion: 1,
            memberCode: generateMemberCode(),
            nikFiktif: generateNik99(),
            nickname: ctx.playerName,
            avatarId: 'av1',
            photoDataUrl: '',
            originCity: 'Kota ALTA',
            education: 'Akademi QA & Kopi',
            experience: '',
            bio: '',
            motto: 'Siap lembur demi build hijau.',
            skills: [],
            roleStatus: 'Pelanggan',
            companyTitle: null,
            joinedAt: todayYmd(),
            updatedAt: Date.now()
        };
    }

    function normalizeProfile(raw) {
        const base = buildDefaultProfile();
        if (!raw || typeof raw !== 'object') return base;
        const nik = cleanText(raw.nikFiktif || '', 24);
        const validNik = /^99\d{2}-\d{4}-\d{4}-\d{4}$/.test(nik) ? nik : generateNik99();
        const mc = cleanText(raw.memberCode || '', 12).toUpperCase();
        const validMc = /^ALTA-[A-Z0-9]{4}$/.test(mc) ? mc : generateMemberCode();
        const avId = AVATARS.some(a => a.id === raw.avatarId) ? raw.avatarId : 'av1';
        const skills = Array.isArray(raw.skills)
            ? Array.from(new Set(raw.skills.filter(s => ALLOWED_SKILLS.includes(s)))).slice(0, 2)
            : [];
        let photo = '';
        if (typeof raw.photoDataUrl === 'string' && /^data:image\/(jpeg|webp);base64,/.test(raw.photoDataUrl)) {
            if (estimateDataUrlBytes(raw.photoDataUrl) <= MAX_PHOTO_BYTES + 1024) {
                photo = raw.photoDataUrl;
            }
        }
        const roleAllowed = ['Pelanggan', 'Magang', 'Karyawan Tetap', 'Tamu VIP', 'PHK', 'Resign'];
        const roleStatus = roleAllowed.includes(raw.roleStatus) ? raw.roleStatus : 'Pelanggan';
        return {
            schemaVersion: 1,
            memberCode: validMc,
            nikFiktif: validNik,
            nickname: cleanText(raw.nickname || base.nickname, 20) || 'Warga ALTA',
            avatarId: avId,
            photoDataUrl: photo,
            originCity: cleanText(raw.originCity || '', 24),
            education: cleanText(raw.education || '', 36),
            experience: cleanText(raw.experience || '', 100),
            bio: cleanText(raw.bio || '', 80),
            motto: cleanText(raw.motto || '', 60),
            skills,
            roleStatus,
            companyTitle: raw.companyTitle ? cleanText(raw.companyTitle, 32) : null,
            team: raw.team ? cleanText(raw.team, 32) : '',
            teamColor: /^#[0-9a-f]{3,6}$/i.test(String(raw.teamColor || '')) ? String(raw.teamColor) : '',
            isTeamLead: Boolean(raw.isTeamLead),
            frameId: ['', 'gold_exclusive', 'qa_blue', 'neon_sound', 'cardboard_copy'].includes(String(raw.frameId || '')) ? String(raw.frameId || '') : '',
            studioTitle: ['', 'Tester Emas', 'Kepala Fotokopi', 'Tangan Kanan Bos', 'Legend Ordal', 'Pahlawan Lembur'].includes(String(raw.studioTitle || '')) ? String(raw.studioTitle || '') : '',
            soundTickets: Math.max(0, Math.min(3, parseInt(raw.soundTickets, 10) || 0)),
            joinedAt: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.joinedAt || '')) ? String(raw.joinedAt) : todayYmd(),
            updatedAt: Number(raw.updatedAt) || Date.now()
        };
    }

    function getProfile() {
        const curKey = getAccountStorageSuffix();
        if (lastLoadedAccountKey && lastLoadedAccountKey !== curKey) {
            resetInMemoryState();
        }
        lastLoadedAccountKey = curKey;
        const scopedKey = getProfileStorageKey();
        try {
            if (!global.localStorage) return null;
            let raw = global.localStorage.getItem(scopedKey);
            if (!raw) {
                // Safe one-time migration from legacy unscoped key if present & unassigned
                const legacyRaw = global.localStorage.getItem(PROFILE_KEY_LEGACY);
                if (legacyRaw) {
                    const parsedLeg = JSON.parse(legacyRaw);
                    const legOwner = parsedLeg && parsedLeg.ownerAccountId ? String(parsedLeg.ownerAccountId).toUpperCase() : '';
                    if (!legOwner || legOwner === curKey) {
                        const migrated = normalizeProfile(parsedLeg);
                        migrated.ownerAccountId = curKey;
                        global.localStorage.setItem(scopedKey, JSON.stringify(migrated));
                        global.localStorage.removeItem(PROFILE_KEY_LEGACY);
                        return migrated;
                    }
                }
                return null;
            }
            const parsed = JSON.parse(raw);
            if (parsed && parsed.ownerAccountId && String(parsed.ownerAccountId).toUpperCase() !== curKey.toUpperCase()) {
                return null;
            }
            const norm = normalizeProfile(parsed);
            norm.ownerAccountId = curKey;
            return norm;
        } catch (_) {
            return null;
        }
    }

    function getOrCreateProfile() {
        const existing = getProfile();
        if (existing) return existing;
        // Generate memberCode ONLY ONCE and persist immediately so reloads never regenerate it!
        const created = buildDefaultProfile();
        return saveProfile(created, { skipOnboardFlag: true });
    }

    function saveProfile(obj, opts) {
        const curKey = getAccountStorageSuffix();
        const existing = getProfile();
        const merged = Object.assign({}, obj || {});
        // Lock memberCode permanently once created for this account
        if (existing && /^ALTA-[A-Z0-9]{4}$/.test(String(existing.memberCode || ''))) {
            merged.memberCode = existing.memberCode;
        }
        const normalized = normalizeProfile(merged);
        normalized.ownerAccountId = curKey;
        normalized.updatedAt = Date.now();
        try {
            if (global.localStorage) {
                global.localStorage.setItem(getProfileStorageKey(), JSON.stringify(normalized));
                if (!opts || !opts.skipOnboardFlag) {
                    global.localStorage.setItem(getOnboardStorageKey(), '1');
                }
            }
        } catch (_) {}
        return normalized;
    }

    function getPublicProfile(profileOpt) {
        const p = normalizeProfile(profileOpt || getOrCreateProfile());
        return {
            memberCode: p.memberCode,
            nikFiktif: p.nikFiktif,
            nickname: p.nickname,
            avatarId: p.avatarId,
            originCity: p.originCity,
            education: p.education,
            experience: p.experience,
            bio: p.bio,
            motto: p.motto,
            skills: p.skills.slice(0, 2),
            roleStatus: p.roleStatus,
            companyTitle: p.companyTitle,
            joinedAt: p.joinedAt
        };
    }

    function getCvSummaryForInterview() {
        const p = getProfile();
        if (!p) {
            const ctx = readGameContext();
            return {
                hasProfile: false,
                nickname: ctx.playerName,
                memberCode: '',
                roleStatus: 'Pelanggan',
                skills: [],
                motto: ''
            };
        }
        return {
            hasProfile: true,
            nickname: p.nickname,
            memberCode: p.memberCode,
            roleStatus: p.roleStatus,
            skills: p.skills.slice(0, 2),
            motto: p.motto
        };
    }

    function readPortfolio() {
        const ctx = readGameContext();
        const keyId = ctx.accountId || 'GUEST_LOCAL';
        let unlockedCount = 0;
        let interviewTotal = 0;
        try {
            const gRaw = global.localStorage && global.localStorage.getItem(GALLERY_PREFIX + keyId);
            const gArr = gRaw ? JSON.parse(gRaw) : [];
            if (Array.isArray(gArr)) unlockedCount = gArr.length;
        } catch (_) {}
        try {
            const sRaw = global.localStorage && global.localStorage.getItem(STATS_PREFIX + keyId);
            const sObj = sRaw ? JSON.parse(sRaw) : null;
            if (sObj && typeof sObj === 'object') {
                interviewTotal = (parseInt(sObj.DITERIMA, 10) || 0) + (parseInt(sObj.MAGANG, 10) || 0) +
                    (parseInt(sObj.DITOLAK, 10) || 0) + (parseInt(sObj.DIUSIR, 10) || 0);
            }
        } catch (_) {}
        const productsPlayed = [
            ctx.floor > 1 || ctx.rankTier !== 'F' ? 'Tower' : null,
            ctx.quizScore > 0 ? 'Quiz' : null,
            interviewTotal > 0 ? 'HRD' : null
        ].filter(Boolean);
        return {
            rankTier: ctx.rankTier,
            highestFloor: ctx.floor,
            quizScore: ctx.quizScore,
            interviewTitles: `${unlockedCount}/13`,
            productsPlayed: productsPlayed.length ? productsPlayed.join(', ') : 'Baru Bergabung',
            qaVerifiedCount: ctx.qaVerifiedCount
        };
    }

    function estimateDataUrlBytes(dataUrl) {
        if (typeof dataUrl !== 'string') return 0;
        const idx = dataUrl.indexOf(',');
        if (idx < 0) return 0;
        const b64 = dataUrl.slice(idx + 1);
        return Math.ceil((b64.length * 3) / 4);
    }

    function compressPhotoTo15Kb(file) {
        return new Promise((resolve, reject) => {
            if (!file) return reject(new Error('File foto kosong.'));
            const okTypes = ['image/png', 'image/jpeg', 'image/webp'];
            if (!okTypes.includes(String(file.type || '').toLowerCase())) {
                return reject(new Error('Format wajib PNG, JPEG, atau WebP.'));
            }
            if (file.size > 8 * 1024 * 1024) {
                return reject(new Error('Ukuran file sumber maksimal 8 MB.'));
            }
            const reader = new FileReader();
            reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
            reader.onload = () => {
                const img = new Image();
                img.onerror = () => reject(new Error('File bukan gambar valid.'));
                img.onload = () => {
                    const size = 160;
                    const canvas = document.createElement('canvas');
                    canvas.width = size;
                    canvas.height = size;
                    const ctx = canvas.getContext('2d');
                    if (!ctx) return reject(new Error('Canvas tidak tersedia.'));
                    const sw = img.naturalWidth || img.width;
                    const sh = img.naturalHeight || img.height;
                    const side = Math.min(sw, sh);
                    const sx = Math.floor((sw - side) / 2);
                    const sy = Math.floor((sh - side) / 2);
                    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

                    const mimes = ['image/webp', 'image/jpeg'];
                    const qualities = [0.68, 0.56, 0.44, 0.34, 0.25];
                    for (let m = 0; m < mimes.length; m++) {
                        for (let q = 0; q < qualities.length; q++) {
                            let url = '';
                            try { url = canvas.toDataURL(mimes[m], qualities[q]); } catch (_) { continue; }
                            if (!/^data:image\/(jpeg|webp);base64,/.test(url)) continue;
                            const bytes = estimateDataUrlBytes(url);
                            if (bytes <= MAX_PHOTO_BYTES) {
                                return resolve({ dataUrl: url, bytes, mime: mimes[m] });
                            }
                        }
                    }
                    return reject(new Error('Foto terlalu kompleks untuk dikompres di bawah 15 KB. Coba gambar lebih sederhana.'));
                };
                img.src = String(reader.result || '');
            };
            reader.readAsDataURL(file);
        });
    }

    async function syncProfileToServer(profileOpt) {
        const ctx = readGameContext();
        if (!ctx.hasServerAuth) {
            return { ok: true, localOnly: true };
        }
        const pub = getPublicProfile(profileOpt); // Guaranteed NO photoDataUrl
        try {
            const res = await fetch(`${API_BASE}/studio/profile`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    accountId: ctx.accountId,
                    playerSecret: ctx.playerSecret,
                    profile: pub
                })
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data || !data.ok) {
                return { ok: false, error: (data && data.error) || `HTTP ${res.status}` };
            }
            if (data.profile && data.profile.roleStatus) {
                const cur = getOrCreateProfile();
                if (data.profile.memberCode && /^ALTA-[A-Z0-9]{4}$/.test(String(data.profile.memberCode).toUpperCase())) {
                    cur.memberCode = String(data.profile.memberCode).toUpperCase();
                }
                cur.roleStatus = data.profile.roleStatus;
                if (data.profile.companyTitle) cur.companyTitle = data.profile.companyTitle;
                if (data.profile.team !== undefined) cur.team = data.profile.team;
                if (data.profile.teamColor !== undefined) cur.teamColor = data.profile.teamColor;
                if (data.profile.isTeamLead !== undefined) cur.isTeamLead = Boolean(data.profile.isTeamLead);
                if (data.profile.frameId !== undefined) cur.frameId = data.profile.frameId;
                if (data.profile.studioTitle !== undefined) cur.studioTitle = data.profile.studioTitle;
                if (data.profile.soundTickets !== undefined) cur.soundTickets = Math.max(0, Math.min(3, parseInt(data.profile.soundTickets, 10) || 0));
                const scopedKey = getProfileStorageKey();
                const merged = normalizeProfile(cur);
                merged.ownerAccountId = getAccountStorageSuffix();
                merged.updatedAt = Date.now();
                try {
                    if (global.localStorage) {
                        global.localStorage.setItem(scopedKey, JSON.stringify(merged));
                    }
                } catch (_) {}
            }
            return { ok: true, profile: data.profile };
        } catch (_) {
            return { ok: false, error: 'Server offline — profil tersimpan lokal.' };
        }
    }

    function renderKtpPreview(target, profile) {
        clearEl(target);
        const frameCls = profile.frameId ? ` pt-frame-${profile.frameId}` : '';
        const card = el('div', `alta-ktp-card${frameCls}`);
        const head = el('div', 'alta-ktp-header');
        head.appendChild(el('span', 'alta-ktp-brand', 'PT SISTEM ALTA • KTP & CV DIGITAL'));
        head.appendChild(el('span', 'alta-ktp-role', profile.companyTitle || profile.roleStatus || 'Pelanggan'));
        card.appendChild(head);

        const main = el('div', 'alta-ktp-main');
        const photoBox = el('div', 'alta-ktp-photo');
        if (profile.photoDataUrl) {
            const img = document.createElement('img');
            img.src = profile.photoDataUrl;
            img.alt = 'Foto profil fiktif';
            photoBox.appendChild(img);
        } else {
            photoBox.appendChild(createAvatarSvg(profile.avatarId));
        }
        main.appendChild(photoBox);

        const info = el('div', 'alta-ktp-info');
        info.appendChild(el('div', 'alta-ktp-name', profile.nickname));
        info.appendChild(el('div', 'alta-ktp-mono', `KODE: ${profile.memberCode}`));
        info.appendChild(el('div', 'alta-ktp-mono', `NIK*: ${profile.nikFiktif}`));
        if (profile.studioTitle) {
            info.appendChild(el('div', 'alta-ktp-sub', `🏅 Gelar: ${profile.studioTitle}`));
        }
        if (profile.team) {
            info.appendChild(el('div', 'alta-ktp-sub', `Tim: ${profile.team}${profile.isTeamLead ? ' (Ketua)' : ''}`));
        }
        const locParts = [profile.originCity, profile.education].filter(Boolean).join(' • ');
        info.appendChild(el('div', 'alta-ktp-sub', locParts || 'Warga Semesta PT SISTEM ALTA'));
        info.appendChild(el('div', 'alta-ktp-sub', `Gabung: ${profile.joinedAt}${profile.soundTickets > 0 ? ` • 🎵 Tiket MP3: ${profile.soundTickets}` : ''}`));
        main.appendChild(info);
        card.appendChild(main);

        if (profile.motto) card.appendChild(el('div', 'alta-ktp-motto', `"${profile.motto}"`));
        if (profile.bio) card.appendChild(el('div', 'alta-ktp-sub', profile.bio));
        if (profile.experience) card.appendChild(el('div', 'alta-ktp-sub', `Pengalaman: ${profile.experience}`));

        const skRow = el('div', 'alta-ktp-skills');
        if (profile.skills && profile.skills.length) {
            profile.skills.forEach(s => skRow.appendChild(el('span', 'alta-skill-chip is-gold', `★ ${s}`)));
        } else {
            skRow.appendChild(el('span', 'alta-skill-chip', 'Belum pilih keahlian (maks. 2)'));
        }
        card.appendChild(skRow);
        target.appendChild(card);

        // Read-only portfolio section
        const port = readPortfolio();
        const pGrid = el('div', 'alta-port-grid');
        [
            ['Tier ALTA Tower', `Rank ${port.rankTier} (Lt. ${port.highestFloor})`],
            ['ALTA Quiz Lab', `${port.quizScore} benar`],
            ['Gelar Wawancara', port.interviewTitles],
            ['Produk Dimainkan', port.productsPlayed],
            ['QA Verified', `${port.qaVerifiedCount} tiket`],
            ['Status Privasi', 'Fiktif / Aman']
        ].forEach(([lbl, val]) => {
            const box = el('div', 'alta-port-box');
            box.appendChild(el('div', 'alta-port-lbl', lbl));
            box.appendChild(el('div', 'alta-port-val', val));
            pGrid.appendChild(box);
        });
        target.appendChild(pGrid);
    }

    function ensureModal() {
        if (modalEl) return modalEl;
        const backdrop = el('div', 'alta-studio-backdrop hidden');
        backdrop.id = 'alta-profile-modal';
        backdrop.addEventListener('click', (ev) => {
            if (ev.target === backdrop) closeModal();
        });

        const modal = el('div', 'alta-studio-modal');
        const head = el('div', 'alta-studio-head');
        const tw = el('div', 'alta-studio-title-wrap');
        tw.appendChild(el('div', 'alta-studio-kicker', 'PT SISTEM ALTA • IDENTITAS GAME'));
        tw.appendChild(el('div', 'alta-studio-title', '🪪 KTP & CV Digital ALTA'));
        const closeBtn = el('button', 'alta-studio-close', '✕');
        closeBtn.type = 'button';
        closeBtn.onclick = closeModal;
        head.appendChild(tw);
        head.appendChild(closeBtn);
        modal.appendChild(head);

        const tabs = el('div', 'alta-studio-tabs');
        [
            ['card', '🪪 Kartu & Portofolio'],
            ['edit', '✏️ Edit KTP & CV']
        ].forEach(([id, label]) => {
            const b = el('button', 'alta-studio-tab', label);
            b.type = 'button';
            b.setAttribute('data-tab', id);
            b.onclick = () => { activeTab = id; renderModalBody(); };
            tabs.appendChild(b);
        });
        modal.appendChild(tabs);

        const body = el('div', 'alta-studio-body');
        body.id = 'alta-profile-body';
        modal.appendChild(body);
        backdrop.appendChild(modal);
        document.body.appendChild(backdrop);
        modalEl = backdrop;
        return modalEl;
    }

    function renderModalBody() {
        const root = ensureModal();
        const body = root.querySelector('#alta-profile-body');
        if (!body) return;
        clearEl(body);
        root.querySelectorAll('.alta-studio-tab').forEach(btn => {
            btn.classList.toggle('is-active', btn.getAttribute('data-tab') === activeTab);
        });

        if (!draftProfile) draftProfile = normalizeProfile(getOrCreateProfile());

        const note = el('div', 'alta-privacy-note',
            '🔒 100% Data Fiktif Game: NIK selalu diawali 99 (bukan KTP asli). Jangan tulis nama asli, alamat rumah, nomor HP, email, atau tanggal lahir. Foto hanya tersimpan di perangkat/Google Drive (≤15 KB), TIDAK pernah dikirim ke server.');
        body.appendChild(note);

        if (activeTab === 'card') {
            renderKtpPreview(body, draftProfile);
            const row = el('div', 'alta-btn-row');
            const editBtn = el('button', 'alta-st-btn is-gold', '✏️ Ubah Data / Foto');
            editBtn.type = 'button';
            editBtn.onclick = () => { activeTab = 'edit'; renderModalBody(); };
            row.appendChild(editBtn);

            const skipBtn = el('button', 'alta-st-btn', 'Tutup');
            skipBtn.type = 'button';
            skipBtn.onclick = () => {
                try { global.localStorage.setItem(ONBOARD_KEY, '1'); } catch (_) {}
                closeModal();
            };
            row.appendChild(skipBtn);
            body.appendChild(row);
            return;
        }

        // Edit Form
        const statusEl = el('div', 'alta-msg-status hidden');
        body.appendChild(statusEl);
        const showStatus = (msg, isErr) => {
            statusEl.textContent = msg;
            statusEl.classList.toggle('is-err', Boolean(isErr));
            statusEl.classList.remove('hidden');
        };

        const form = el('div', 'alta-form-grid');

        // Nickname
        const fNick = el('div', 'alta-field');
        fNick.appendChild(el('label', 'alta-label', 'Nama Panggilan Fiktif (maks. 20)'));
        const inpNick = el('input', 'alta-input');
        inpNick.maxLength = 20;
        inpNick.value = draftProfile.nickname;
        inpNick.oninput = () => { draftProfile.nickname = inpNick.value; };
        fNick.appendChild(inpNick);
        form.appendChild(fNick);

        // Fictional NIK 99
        const fNik = el('div', 'alta-field');
        const lNik = el('div', 'alta-label');
        lNik.appendChild(el('span', '', 'NIK Fiktif (Wajib prefix 99)'));
        lNik.appendChild(el('span', 'alta-label-hint', 'Bukan data asli'));
        fNik.appendChild(lNik);
        const nikRow = el('div', 'alta-nik-row');
        const inpNik = el('input', 'alta-input');
        inpNik.readOnly = true;
        inpNik.value = draftProfile.nikFiktif;
        const btnRoll = el('button', 'alta-st-btn is-sm is-cyan', '🎲 Acak Ulang NIK');
        btnRoll.type = 'button';
        btnRoll.onclick = () => {
            draftProfile.nikFiktif = generateNik99();
            inpNik.value = draftProfile.nikFiktif;
        };
        nikRow.appendChild(inpNik);
        nikRow.appendChild(btnRoll);
        fNik.appendChild(nikRow);
        form.appendChild(fNik);

        // Optional Photo Upload (<= 15 KB, local only)
        const fPhoto = el('div', 'alta-field');
        const lPhoto = el('div', 'alta-label');
        lPhoto.appendChild(el('span', '', 'Foto Profil Opsional (160×160, maks. 15 KB)'));
        lPhoto.appendChild(el('span', 'alta-label-hint', 'Lokal + Drive saja'));
        fPhoto.appendChild(lPhoto);
        const pRow = el('div', 'alta-btn-row');
        const fileInp = document.createElement('input');
        fileInp.type = 'file';
        fileInp.accept = 'image/png,image/jpeg,image/webp';
        fileInp.style.display = 'none';
        fileInp.onchange = async () => {
            const f = fileInp.files && fileInp.files[0];
            if (!f) return;
            try {
                const res = await compressPhotoTo15Kb(f);
                draftProfile.photoDataUrl = res.dataUrl;
                photoError = '';
                showStatus(`Foto terkompres otomatis (${Math.round(res.bytes / 1024 * 10) / 10} KB, lokal saja).`, false);
            } catch (err) {
                photoError = err.message || 'Gagal memproses foto.';
                showStatus(photoError, true);
            }
        };
        const btnPick = el('button', 'alta-st-btn is-sm', '📷 Pilih Foto');
        btnPick.type = 'button';
        btnPick.onclick = () => fileInp.click();
        const btnClear = el('button', 'alta-st-btn is-sm is-danger', 'Hapus Foto');
        btnClear.type = 'button';
        btnClear.onclick = () => {
            draftProfile.photoDataUrl = '';
            showStatus('Foto dihapus; kartu kembali memakai avatar vektor.', false);
        };
        pRow.appendChild(fileInp);
        pRow.appendChild(btnPick);
        pRow.appendChild(btnClear);
        fPhoto.appendChild(pRow);
        form.appendChild(fPhoto);

        // 8 Lightweight SVG Avatars
        const fAv = el('div', 'alta-field');
        fAv.appendChild(el('label', 'alta-label', 'Avatar Studio (Cadangan / Default)'));
        const avGrid = el('div', 'alta-avatar-grid');
        AVATARS.forEach(av => {
            const b = el('button', `alta-av-btn${draftProfile.avatarId === av.id ? ' is-selected' : ''}`);
            b.type = 'button';
            b.title = av.label;
            b.appendChild(createAvatarSvg(av.id));
            b.onclick = () => {
                draftProfile.avatarId = av.id;
                avGrid.querySelectorAll('.alta-av-btn').forEach(x => x.classList.remove('is-selected'));
                b.classList.add('is-selected');
            };
            avGrid.appendChild(b);
        });
        fAv.appendChild(avGrid);
        form.appendChild(fAv);

        // Origin & Education
        const pairRow = el('div', 'alta-field-row');
        const fCity = el('div', 'alta-field');
        fCity.appendChild(el('label', 'alta-label', 'Kota Fiktif (≤24)'));
        const inpCity = el('input', 'alta-input');
        inpCity.maxLength = 24;
        inpCity.value = draftProfile.originCity;
        inpCity.oninput = () => { draftProfile.originCity = inpCity.value; };
        fCity.appendChild(inpCity);

        const fEdu = el('div', 'alta-field');
        fEdu.appendChild(el('label', 'alta-label', 'Pendidikan Fiktif (≤36)'));
        const inpEdu = el('input', 'alta-input');
        inpEdu.maxLength = 36;
        inpEdu.value = draftProfile.education;
        inpEdu.oninput = () => { draftProfile.education = inpEdu.value; };
        fEdu.appendChild(inpEdu);
        pairRow.appendChild(fCity);
        pairRow.appendChild(fEdu);
        form.appendChild(pairRow);

        // Experience & Bio & Motto
        const fExp = el('div', 'alta-field');
        fExp.appendChild(el('label', 'alta-label', 'Pengalaman Fiktif (≤100)'));
        const inpExp = el('textarea', 'alta-textarea');
        inpExp.maxLength = 100;
        inpExp.value = draftProfile.experience;
        inpExp.placeholder = 'Contoh: Magang 2 hari jaga dispenser lantai 3';
        inpExp.oninput = () => { draftProfile.experience = inpExp.value; };
        fExp.appendChild(inpExp);
        form.appendChild(fExp);

        const fBio = el('div', 'alta-field');
        fBio.appendChild(el('label', 'alta-label', 'Bio Singkat (≤80)'));
        const inpBio = el('input', 'alta-input');
        inpBio.maxLength = 80;
        inpBio.value = draftProfile.bio;
        inpBio.oninput = () => { draftProfile.bio = inpBio.value; };
        fBio.appendChild(inpBio);
        form.appendChild(fBio);

        const fMotto = el('div', 'alta-field');
        fMotto.appendChild(el('label', 'alta-label', 'Motto Kerja (≤60)'));
        const inpMotto = el('input', 'alta-input');
        inpMotto.maxLength = 60;
        inpMotto.value = draftProfile.motto;
        inpMotto.oninput = () => { draftProfile.motto = inpMotto.value; };
        fMotto.appendChild(inpMotto);
        form.appendChild(fMotto);

        // Skills (max 2)
        const fSkills = el('div', 'alta-field');
        fSkills.appendChild(el('label', 'alta-label', 'Keahlian Andalan (pilih maks. 2)'));
        const skGrid = el('div', 'alta-skill-picker');
        ALLOWED_SKILLS.forEach(sk => {
            const btn = el('button', `alta-skill-opt${draftProfile.skills.includes(sk) ? ' is-picked' : ''}`, sk);
            btn.type = 'button';
            btn.onclick = () => {
                const idx = draftProfile.skills.indexOf(sk);
                if (idx >= 0) {
                    draftProfile.skills.splice(idx, 1);
                } else {
                    if (draftProfile.skills.length >= 2) {
                        draftProfile.skills.shift();
                    }
                    draftProfile.skills.push(sk);
                }
                skGrid.querySelectorAll('.alta-skill-opt').forEach(b => {
                    b.classList.toggle('is-picked', draftProfile.skills.includes(b.textContent));
                });
            };
            skGrid.appendChild(btn);
        });
        fSkills.appendChild(skGrid);
        form.appendChild(fSkills);

        body.appendChild(form);

        const btnRow = el('div', 'alta-btn-row');
        const btnSave = el('button', 'alta-st-btn is-gold', '💾 Simpan KTP & CV');
        btnSave.type = 'button';
        btnSave.onclick = async () => {
            btnSave.disabled = true;
            try {
                const saved = saveProfile(draftProfile);
                draftProfile = normalizeProfile(saved);
                const syncRes = await syncProfileToServer(saved);
                if (syncRes.ok) {
                    showStatus(syncRes.localOnly ? 'KTP & CV tersimpan di perangkat ini.' : 'KTP & CV tersimpan & disinkronkan (tanpa foto).', false);
                } else {
                    showStatus(`Tersimpan lokal. Info server: ${syncRes.error}`, false);
                }
                setTimeout(() => { activeTab = 'card'; renderModalBody(); }, 650);
            } finally {
                btnSave.disabled = false;
            }
        };
        const btnSkip = el('button', 'alta-st-btn', 'Lewati / Nanti Saja');
        btnSkip.type = 'button';
        btnSkip.onclick = () => {
            try { global.localStorage.setItem(getOnboardStorageKey(), '1'); } catch (_) {}
            closeModal();
        };
        btnRow.appendChild(btnSave);
        btnRow.appendChild(btnSkip);
        body.appendChild(btnRow);
    }

    function openProfileModal(tabOpt) {
        draftProfile = normalizeProfile(getOrCreateProfile());
        activeTab = tabOpt === 'edit' ? 'edit' : 'card';
        const root = ensureModal();
        renderModalBody();
        root.classList.remove('hidden');
    }

    function closeModal() {
        if (modalEl) modalEl.classList.add('hidden');
    }

    function maybeShowOnboarding() {
        try {
            if (getProfile()) return false;
            if (global.localStorage && (global.localStorage.getItem(getOnboardStorageKey()) === '1' || global.localStorage.getItem(ONBOARD_KEY_LEGACY) === '1')) return false;
            setTimeout(() => openProfileModal('edit'), 1600);
            return true;
        } catch (_) {
            return false;
        }
    }

    function syncCompanyBadge(info) {
        if (!info || typeof info !== 'object') return getProfile();
        const cur = getOrCreateProfile();
        const merged = Object.assign({}, cur, {
            roleStatus: info.roleStatus || cur.roleStatus,
            companyTitle: info.companyTitle !== undefined ? info.companyTitle : cur.companyTitle,
            team: info.team !== undefined ? info.team : cur.team,
            teamColor: info.teamColor !== undefined ? info.teamColor : cur.teamColor,
            isTeamLead: info.isTeamLead !== undefined ? Boolean(info.isTeamLead) : cur.isTeamLead,
            frameId: info.frameId !== undefined ? info.frameId : cur.frameId,
            studioTitle: info.studioTitle !== undefined ? info.studioTitle : cur.studioTitle,
            soundTickets: info.soundTickets !== undefined ? Math.max(0, Math.min(3, parseInt(info.soundTickets, 10) || 0)) : cur.soundTickets
        });
        return saveProfile(merged);
    }

    function isActiveEmployee(profOpt) {
        const p = profOpt || getProfile();
        if (!p || typeof p !== 'object') return false;
        const st = String(p.roleStatus || '').trim();
        return st === 'Magang' || st === 'Karyawan Tetap';
    }

    function getEmployeeStatusInfo(profOpt) {
        const p = profOpt || getProfile();
        const roleStatus = (p && p.roleStatus) ? String(p.roleStatus).trim() : 'Pelanggan';
        const isEmployee = roleStatus === 'Magang' || roleStatus === 'Karyawan Tetap';
        return {
            isEmployee,
            roleStatus,
            companyTitle: (p && p.companyTitle) ? String(p.companyTitle).trim() : (isEmployee ? (roleStatus === 'Magang' ? 'Karyawan Magang' : 'Staff Studio') : ''),
            team: (p && p.team) ? String(p.team).trim() : ''
        };
    }

    global.ALTA_PROFILE = {
        ALLOWED_SKILLS,
        AVATARS,
        MAX_PHOTO_BYTES,
        generateNik99,
        generateMemberCode,
        createAvatarSvg,
        getProfile,
        getOrCreateProfile,
        saveProfile,
        syncCompanyBadge,
        isActiveEmployee,
        getEmployeeStatusInfo,
        getPublicProfile,
        getCvSummaryForInterview,
        compressPhotoTo15Kb,
        syncProfileToServer,
        resetInMemoryState,
        getProfileStorageKey,
        openProfileModal,
        closeModal,
        maybeShowOnboarding
    };

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        const tryOnboard = () => {
            if (document.getElementById('alta-dual-mode-bar')) {
                maybeShowOnboarding();
            }
        };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tryOnboard);
        else tryOnboard();
    }
})(window);
