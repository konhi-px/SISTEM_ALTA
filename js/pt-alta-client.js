/* ==========================================================================
   PT SISTEM ALTA — Wave 2 Client Module (Popup Undangan PvA, Drawer 🏢 PT,
   9 Tab Karyawan, REKRUT_SURAT 2-Canvas Ter-normalisasi, Anti-XSS 100% textContent)
   Zero extra polling di index.html: menumpang /presence/heartbeat + BroadcastChannel.
   ========================================================================== */
(function (global) {
    'use strict';

    const API_BASE = 'https://alta-social-backend.opguwehmc.workers.dev';
    const SAVE_KEY = 'SISTEM_ALTA_CANON_V6';
    const PLAYER_KEY_STORAGE = 'ALTA_PLAYER_KEY';
    const DISMISS_WAVE_KEY = 'ALTA_DISMISSED_WAVE_ID';
    const MAX_SIG_POINTS = 150;
    const MAX_SIG_STROKES = 24;

    let popupEl = null;
    let drawerEl = null;
    let activeTab = 'home';
    let lastPublic = null;
    let lastMe = null;
    let busy = false;
    let msgText = '';
    let msgErr = false;

    function el(tag, cls, text) {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text !== undefined && text !== null) n.textContent = String(text);
        return n;
    }

    function clearEl(n) {
        while (n && n.firstChild) n.removeChild(n.firstChild);
    }

    function readAuth() {
        let playerId = '';
        let playerSecret = '';
        try {
            const raw = global.localStorage && global.localStorage.getItem(SAVE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                const pObj = (parsed && parsed.player && typeof parsed.player === 'object') ? parsed.player : {};
                playerId = String((parsed && (parsed.accountId || parsed.playerId)) || pObj.accountId || pObj.playerId || '').trim().toUpperCase();
                playerSecret = String((parsed && parsed.playerSecret) || pObj.playerSecret || '').trim();
            }
            if (!playerSecret) {
                playerSecret = String((global.localStorage && global.localStorage.getItem(PLAYER_KEY_STORAGE)) || '').trim();
            }
        } catch (_) {}
        return { playerId, playerSecret, isVerified: Boolean(/^ALTA-[A-Z0-9]{4,12}$/.test(playerId) && playerSecret.length >= 6) };
    }

    function showBannerMsg(txt, isErr) {
        msgText = String(txt || '');
        msgErr = Boolean(isErr);
        const box = document.getElementById('pt-client-msg');
        if (box) {
            box.textContent = msgText;
            box.style.color = msgErr ? '#fecaca' : '#a7f3d0';
            box.classList.toggle('hidden', !msgText);
        }
    }

    async function apiGet(path) {
        const res = await fetch(`${API_BASE}${path}`, { cache: 'no-store' });
        const data = await res.json().catch(() => null);
        return { ok: res.ok, status: res.status, data };
    }

    async function apiPost(path, body) {
        const res = await fetch(`${API_BASE}${path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body || {})
        });
        const data = await res.json().catch(() => null);
        return { ok: res.ok, status: res.status, data };
    }

    // ---------- NORMALIZED CANVAS SIGNATURE (0..1, max 150 points) ----------
    function renderStrokesToCanvas(canvas, strokes, color) {
        if (!canvas || !canvas.getContext) return;
        const ctx = canvas.getContext('2d');
        const w = canvas.width || 300;
        const h = canvas.height || 100;
        ctx.clearRect(0, 0, w, h);
        if (!Array.isArray(strokes) || !strokes.length) return;
        ctx.strokeStyle = color || '#0f172a';
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        strokes.forEach(stroke => {
            if (!Array.isArray(stroke) || stroke.length < 2) return;
            ctx.beginPath();
            stroke.forEach((pt, i) => {
                const x = (Array.isArray(pt) ? Number(pt[0]) : Number(pt && pt.x)) * w;
                const y = (Array.isArray(pt) ? Number(pt[1]) : Number(pt && pt.y)) * h;
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            });
            ctx.stroke();
        });
    }

    function createSignaturePad(labelText) {
        const wrap = el('div', 'pt-sig-wrap');
        wrap.appendChild(el('label', 'pt-label', labelText || 'Tanda Tangan Digital (Gores di Kotak)'));
        const canvas = document.createElement('canvas');
        canvas.className = 'pt-sig-canvas';
        canvas.width = 320;
        canvas.height = 110;
        wrap.appendChild(canvas);

        const info = el('div', 'pt-muted', '0 / 150 titik');
        const strokes = [];
        let drawing = false;
        let current = [];
        let totalPts = 0;

        function getNormPos(e) {
            const rect = canvas.getBoundingClientRect();
            const src = e.touches && e.touches[0] ? e.touches[0] : e;
            const x = Math.max(0, Math.min(1, (src.clientX - rect.left) / Math.max(1, rect.width)));
            const y = Math.max(0, Math.min(1, (src.clientY - rect.top) / Math.max(1, rect.height)));
            return [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000];
        }

        function start(e) {
            if (strokes.length >= MAX_SIG_STROKES || totalPts >= MAX_SIG_POINTS) return;
            e.preventDefault();
            drawing = true;
            const p = getNormPos(e);
            current = [p];
            strokes.push(current);
            totalPts++;
            renderStrokesToCanvas(canvas, strokes, '#0f172a');
            info.textContent = `${totalPts} / ${MAX_SIG_POINTS} titik`;
        }

        function move(e) {
            if (!drawing) return;
            e.preventDefault();
            if (totalPts >= MAX_SIG_POINTS) { drawing = false; return; }
            const p = getNormPos(e);
            const last = current[current.length - 1];
            if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.025) return;
            current.push(p);
            totalPts++;
            renderStrokesToCanvas(canvas, strokes, '#0f172a');
            info.textContent = `${totalPts} / ${MAX_SIG_POINTS} titik`;
        }

        function end() { drawing = false; }

        canvas.addEventListener('pointerdown', start);
        canvas.addEventListener('pointermove', move);
        global.addEventListener('pointerup', end);

        const row = el('div', 'pt-row-between');
        const clrBtn = el('button', 'pt-btn pt-btn-sm', 'Hapus Tanda Tangan');
        clrBtn.type = 'button';
        clrBtn.onclick = () => {
            strokes.length = 0;
            current = [];
            totalPts = 0;
            renderStrokesToCanvas(canvas, [], '#0f172a');
            info.textContent = `0 / ${MAX_SIG_POINTS} titik`;
        };
        row.appendChild(info);
        row.appendChild(clrBtn);
        wrap.appendChild(row);

        return {
            el: wrap,
            getStrokes: () => strokes.filter(s => s.length >= 2),
            clear: () => clrBtn.click()
        };
    }

    // ---------- RECRUITMENT POPUP (PIGGYBACKED, 1x PER WAVE) ----------
    function handleRecruitmentSignal(rec) {
        if (!rec || !rec.active || !rec.waveId) return false;
        try {
            if (global.sessionStorage && global.sessionStorage.getItem(DISMISS_WAVE_KEY) === rec.waveId) {
                return false;
            }
        } catch (_) {}
        if (document.getElementById('pt-recruit-popup')) return false;
        showRecruitmentPopup(rec);
        return true;
    }

    function showRecruitmentPopup(rec) {
        if (!document.body) return;
        if (popupEl && popupEl.parentNode) popupEl.parentNode.removeChild(popupEl);
        const ov = el('div', 'pt-overlay');
        ov.id = 'pt-recruit-popup';
        const card = el('div', 'pt-popup-card');
        card.appendChild(el('div', 'pt-popup-kicker', 'PT SISTEM ALTA • UNDANGAN REKRUTMEN LIVE'));
        card.appendChild(el('h3', 'pt-popup-title', 'Admin Membuka Rekrutmen (Jadi HRD)!'));
        if (rec.bossNote) {
            card.appendChild(el('div', 'pt-muted', `"${rec.bossNote}"`));
        }
        const meta = el('div', 'pt-popup-meta');
        const p1 = el('div', 'pt-popup-stat');
        p1.appendChild(el('div', 'pt-popup-stat-lbl', 'Posisi'));
        p1.appendChild(el('div', 'pt-popup-stat-val', rec.positionTitle || 'Staff Studio'));
        const p2 = el('div', 'pt-popup-stat');
        p2.appendChild(el('div', 'pt-popup-stat-lbl', 'Tawaran Gaji'));
        p2.appendChild(el('div', 'pt-popup-stat-val', `${Number(rec.salaryOfferGold) || 0} G`));
        meta.appendChild(p1);
        meta.appendChild(p2);
        card.appendChild(meta);

        const row = el('div', 'pt-btn-row');
        const joinBtn = el('button', 'pt-btn pt-btn-amber', '🎤 Gabung Jadi Pelamar');
        joinBtn.type = 'button';
        joinBtn.style.flex = '1';
        joinBtn.onclick = () => {
            try { global.sessionStorage.setItem(DISMISS_WAVE_KEY, rec.waveId); } catch (_) {}
            const rc = encodeURIComponent(String(rec.roomCode || ''));
            global.location.href = `./wawancara.html${rc ? `?pva=${rc}` : ''}`;
        };
        const skipBtn = el('button', 'pt-btn', 'Nanti Saja');
        skipBtn.type = 'button';
        skipBtn.onclick = () => {
            try { global.sessionStorage.setItem(DISMISS_WAVE_KEY, rec.waveId); } catch (_) {}
            ov.remove();
            popupEl = null;
        };
        row.appendChild(joinBtn);
        row.appendChild(skipBtn);
        card.appendChild(row);
        ov.appendChild(card);
        document.body.appendChild(ov);
        popupEl = ov;
    }

    function isEmployeeActive() {
        if (lastMe && lastMe.employee) {
            const rs = String(lastMe.employee.roleStatus || '').trim();
            if (rs === 'PHK' || rs === 'Resign') return false;
            return rs === 'Magang' || rs === 'Karyawan Tetap' || Boolean(lastMe.employee.companyTitle);
        }
        if (global.ALTA_PROFILE && typeof global.ALTA_PROFILE.isActiveEmployee === 'function') {
            return Boolean(global.ALTA_PROFILE.isActiveEmployee());
        }
        return false;
    }

    function syncPortalPillarForRole() {
        const sub = document.getElementById('pt-pillar-hrd-sub');
        const link = document.getElementById('pt-pillar-hrd');
        const active = isEmployeeActive();
        if (sub) {
            sub.textContent = active ? 'Buka Ruang Kerja' : 'Wawancara & Karier';
        }
        if (link) {
            link.setAttribute('data-employee-active', active ? '1' : '0');
        }
    }

    // ---------- SYNC TO KTP & CV DIGITAL ----------
    function syncToProfileCard(meData) {
        if (!meData || !meData.employee || !global.ALTA_PROFILE) return;
        const emp = meData.employee;
        if (typeof global.ALTA_PROFILE.syncCompanyBadge === 'function') {
            global.ALTA_PROFILE.syncCompanyBadge({
                roleStatus: emp.roleStatus || 'Karyawan Tetap',
                companyTitle: emp.companyTitle || 'Staff',
                team: emp.teamName || '',
                teamColor: emp.teamColor || '',
                isTeamLead: Boolean(emp.isTeamLead)
            });
        }
    }

    // ---------- DATA LOADING ----------
    async function loadData() {
        const pub = await apiGet('/pt-alta/public/summary');
        if (pub.ok && pub.data && pub.data.ok) {
            lastPublic = pub.data;
        }
        const auth = readAuth();
        if (auth.isVerified) {
            const me = await apiPost('/pt-alta/me', { playerId: auth.playerId, playerSecret: auth.playerSecret });
            if (me.ok && me.data && me.data.ok) {
                lastMe = me.data;
                syncToProfileCard(lastMe);
            }
        } else {
            lastMe = null;
        }
    }

    // ---------- DRAWER UI (v2.13.0 — 1 LAYAR = 1 FITUR, 2x2 GRID MENU) ----------
    const HOME_ITEMS = [
        { id: 'idcard', icon: '🪪', title: 'ID Card', sub: 'Kartu karyawan & KPI', defaultTab: 'idcard', subTabs: [] },
        { id: 'absen', icon: '⏰', title: 'Absen & Shift', sub: 'Masuk, istirahat & lembur', defaultTab: 'absen', subTabs: [] },
        {
            id: 'missions', icon: '🎯', title: 'Misi & Proyek', sub: 'Tugas Bos & undangan', defaultTab: 'missions',
            subTabs: [
                { id: 'missions', label: '🎯 Misi Bos' },
                { id: 'projects', label: '📦 Proyek' }
            ]
        },
        {
            id: 'meetings', icon: '📅', title: 'Rapat & SOP', sub: 'Notulensi & tata tertib', defaultTab: 'meetings',
            subTabs: [
                { id: 'meetings', label: '📅 Rapat' },
                { id: 'sop', label: '📘 SOP & KPI' }
            ]
        },
        {
            id: 'letters', icon: '📜', title: 'Surat & Reimburse', sub: 'Surat resmi & pengajuan', defaultTab: 'letters',
            subTabs: [
                { id: 'letters', label: '📜 Surat' },
                { id: 'requests', label: '📝 Pengajuan' }
            ]
        },
        { id: 'assets', icon: '💻', title: 'Aset Saya', sub: 'Inventaris & lapor rusak', defaultTab: 'assets', subTabs: [] },
        {
            id: 'team', icon: '👥', title: 'Tim & Direktori', sub: 'Tim, kalender & ranking', defaultTab: 'team',
            subTabs: [
                { id: 'team', label: '👥 Tim' },
                { id: 'directory', label: '📇 Direktori' },
                { id: 'calendar', label: '🗓️ Kalender' },
                { id: 'activity', label: '🔔 Aktivitas' },
                { id: 'ranking', label: '🏆 Ranking' }
            ]
        },
        { id: 'payroll', icon: '💰', title: 'Slip Gaji', sub: 'Riwayat gaji & bonus', defaultTab: 'payroll', subTabs: [] }
    ];

    function findHomeGroupForTab(tabId) {
        for (let i = 0; i < HOME_ITEMS.length; i++) {
            const g = HOME_ITEMS[i];
            if (g.id === tabId || g.defaultTab === tabId) return g;
            if (g.subTabs && g.subTabs.some(s => s.id === tabId)) return g;
        }
        return null;
    }

    function ensureDrawer() {
        if (drawerEl) return drawerEl;
        const ov = el('div', 'pt-overlay hidden');
        ov.id = 'pt-alta-drawer';
        const card = el('div', 'pt-drawer-card');

        const head = el('div', 'pt-drawer-head');
        const headLeft = el('div', 'pt-drawer-head-left');
        const backBtn = el('button', 'pt-back-btn hidden', '← Kantor');
        backBtn.type = 'button';
        backBtn.id = 'pt-client-back-btn';
        backBtn.setAttribute('aria-label', 'Kembali ke menu Kantor');
        backBtn.onclick = () => { activeTab = 'home'; renderDrawer(); };
        const titleEl = el('h3', 'pt-drawer-title', '🏢 Kantor PT ALTA');
        titleEl.id = 'pt-client-title';
        headLeft.appendChild(backBtn);
        headLeft.appendChild(titleEl);
        head.appendChild(headLeft);

        const closeBtn = el('button', 'pt-btn pt-btn-sm', '✕ Tutup');
        closeBtn.type = 'button';
        closeBtn.style.minHeight = '44px';
        closeBtn.style.minWidth = '44px';
        closeBtn.onclick = () => ov.classList.add('hidden');
        head.appendChild(closeBtn);
        card.appendChild(head);

        const subtabs = el('div', 'pt-subtabs hidden');
        subtabs.id = 'pt-client-subtabs';
        card.appendChild(subtabs);

        const msgBox = el('div', 'pt-card hidden');
        msgBox.id = 'pt-client-msg';
        msgBox.style.margin = '8px 12px 0';
        msgBox.style.fontSize = '11.5px';
        card.appendChild(msgBox);

        const body = el('div', 'pt-drawer-body');
        body.id = 'pt-client-body';
        card.appendChild(body);
        ov.appendChild(card);
        document.body.appendChild(ov);
        drawerEl = ov;
        return ov;
    }

    function renderNotEmployeeNotice(container, title) {
        const c = el('div', 'pt-card pt-card-gold');
        c.appendChild(el('div', 'pt-card-title', title || 'Status: Belum Menjadi Karyawan Resmi'));
        const auth = readAuth();
        c.appendChild(el('div', 'pt-muted', auth.isVerified
            ? 'Ikuti wawancara PvA saat Admin membuka rekrutmen, atau gunakan kode Surat Undangan (?pt_invite=...) dari karyawan aktif.'
            : 'Mode TAMU LOKAL hanya simbolis (0 G & tidak masuk roster Payroll). Buat/muat akun resmi terlebih dahulu untuk fitur karyawan.'));
        container.appendChild(c);
    }

    function renderDrawer() {
        ensureDrawer();
        const backBtn = document.getElementById('pt-client-back-btn');
        const titleEl = document.getElementById('pt-client-title');
        const subtabs = document.getElementById('pt-client-subtabs');
        const body = document.getElementById('pt-client-body');
        if (!body) return;
        clearEl(body);
        if (subtabs) clearEl(subtabs);

        const me = lastMe;
        const emp = me && me.employee;
        const auth = readAuth();

        // 0. HOME: 2x2 GRID MENU (8 Kartu)
        if (!activeTab || activeTab === 'home') {
            if (backBtn) backBtn.classList.add('hidden');
            if (titleEl) titleEl.textContent = '🏢 Kantor PT ALTA';
            if (subtabs) subtabs.classList.add('hidden');

            const statusCard = el('div', 'pt-card pt-card-gold');
            const sh = el('div', 'pt-card-head');
            sh.appendChild(el('span', 'pt-card-title', emp ? `${emp.jobIcon || '🪪'} ${emp.nickname}` : '🏢 Menu Kantor PT ALTA'));
            sh.appendChild(el('span', `pt-badge ${emp ? 'pt-badge-ok' : 'pt-badge-amber'}`, emp ? (emp.roleStatus || 'Karyawan') : (auth.isVerified ? 'Akun Aktif' : 'Tamu Lokal')));
            statusCard.appendChild(sh);
            statusCard.appendChild(el('div', 'pt-muted', emp
                ? `${emp.memberCode} · ${emp.companyTitle} · ${emp.teamName || 'Tanpa Tim'}`
                : 'Pilih satu menu di bawah untuk membuka layar fitur secara penuh.'));
            body.appendChild(statusCard);

            const grid = el('div', 'pt-grid-menu');
            HOME_ITEMS.forEach(item => {
                const tile = el('button', 'pt-menu-tile');
                tile.type = 'button';
                tile.dataset.ptMenu = item.id;
                tile.appendChild(el('span', 'pt-menu-tile-ico', item.icon));
                tile.appendChild(el('span', 'pt-menu-tile-title', item.title));
                tile.appendChild(el('span', 'pt-menu-tile-sub', item.sub));
                tile.onclick = () => { activeTab = item.defaultTab; renderDrawer(); };
                grid.appendChild(tile);
            });
            body.appendChild(grid);
            return;
        }

        // Sub-screen header: ← Kantor + single feature title
        const grp = findHomeGroupForTab(activeTab);
        if (backBtn) backBtn.classList.remove('hidden');
        if (titleEl) titleEl.textContent = grp ? `${grp.icon} ${grp.title}` : '🏢 Kantor PT ALTA';
        if (subtabs) {
            if (grp && grp.subTabs && grp.subTabs.length > 1) {
                subtabs.classList.remove('hidden');
                grp.subTabs.forEach(st => {
                    const sb = el('button', `pt-tab-btn${st.id === activeTab ? ' is-active' : ''}`, st.label);
                    sb.type = 'button';
                    sb.dataset.ptTab = st.id;
                    sb.onclick = () => { activeTab = st.id; renderDrawer(); };
                    subtabs.appendChild(sb);
                });
            } else {
                subtabs.classList.add('hidden');
            }
        }

        // 1. ID CARD
        if (activeTab === 'idcard') {
            const localInfo = (global.ALTA_PROFILE && typeof global.ALTA_PROFILE.getEmployeeStatusInfo === 'function')
                ? global.ALTA_PROFILE.getEmployeeStatusInfo()
                : { isEmployee: false, roleStatus: 'Pelanggan', companyTitle: '', team: '' };
            const localProf = (global.ALTA_PROFILE && typeof global.ALTA_PROFILE.getOrCreateProfile === 'function')
                ? global.ALTA_PROFILE.getOrCreateProfile()
                : null;
            if (emp) {
                const c = el('div', 'pt-card pt-card-gold');
                const h = el('div', 'pt-card-head');
                h.appendChild(el('span', 'pt-card-title', `${emp.jobIcon || '🪪'} ${emp.nickname}`));
                h.appendChild(el('span', 'pt-badge pt-badge-amber', emp.roleStatus));
                c.appendChild(h);
                c.appendChild(el('div', 'pt-muted', `Kode: ${emp.memberCode} · NIK Fiktif: ${emp.nikFiktif || '-'}`));
                c.appendChild(el('div', 'pt-muted', `Jabatan: ${emp.companyTitle} (Lv.${emp.jobLevel})`));
                c.appendChild(el('div', 'pt-muted', `Tim: ${emp.teamName || 'Belum ada tim'}${emp.isTeamLead ? ' · ⭐ Ketua Tim' : ''}`));
                c.appendChild(el('div', 'pt-muted', `Shift: ${emp.shift || (me && me.myShift) || 'Pagi 08:00–16:00'} · Status: ${emp.workStatus || (me && me.workStatus) || 'Belum Masuk'}`));
                c.appendChild(el('div', 'pt-muted', `Gaji Referensi: ${emp.salaryGold || 0} G · KPI: ${emp.kpiScore || 0} · SP: ${emp.spCount || 0} · Streak: ${emp.streak || 0} hari`));
                const bRow = el('div', 'pt-btn-row');
                if (emp.sopVerified) {
                    bRow.appendChild(el('span', 'pt-badge pt-badge-ok', '✅ SOP Verified'));
                } else {
                    const sopJump = el('button', 'pt-btn pt-btn-sm pt-btn-amber', '📘 Baca & Setujui SOP');
                    sopJump.type = 'button';
                    sopJump.onclick = () => { activeTab = 'sop'; renderDrawer(); };
                    bRow.appendChild(sopJump);
                }
                const wsJump = el('button', 'pt-btn pt-btn-sm', '⏰ Absen & Shift');
                wsJump.type = 'button';
                wsJump.onclick = () => { activeTab = 'absen'; renderDrawer(); };
                bRow.appendChild(wsJump);
                c.appendChild(bRow);
                const hrdRow = el('div', 'pt-btn-row');
                const hrdLink = el('a', 'pt-btn pt-btn-sm', '🧑‍💼 Masuk Ruang HRD (Mode Kerja)');
                hrdLink.href = './wawancara.html?mode=hrd';
                hrdLink.style.textDecoration = 'none';
                hrdRow.appendChild(hrdLink);
                c.appendChild(hrdRow);
                body.appendChild(c);
                if (me && me.kpiSlip) {
                    const kc = el('div', 'pt-card');
                    kc.appendChild(el('div', 'pt-card-title', '📊 Ringkasan Slip KPI Otomatis'));
                    const kg = el('div', 'pt-kpi-grid');
                    [
                        [`${me.kpiSlip.attendanceRate}%`, 'Kehadiran'],
                        [`${me.kpiSlip.onTimeRate}%`, 'Tepat Waktu'],
                        [`${me.kpiSlip.missionsDone + me.kpiSlip.projectsDone}`, 'Misi/Proyek'],
                        [`${me.kpiSlip.meetingsAttended}`, 'Rapat'],
                        [`${me.kpiSlip.spCount}`, 'SP'],
                        [`${me.kpiSlip.kpiScore}`, 'Skor KPI']
                    ].forEach(([val, lbl]) => {
                        const cell = el('div', 'pt-kpi-cell');
                        cell.appendChild(el('div', 'pt-kpi-num', val));
                        cell.appendChild(el('div', 'pt-kpi-lbl', lbl));
                        kg.appendChild(cell);
                    });
                    kc.appendChild(kg);
                    body.appendChild(kc);
                }
            } else if (localInfo.isEmployee && localProf) {
                const c = el('div', 'pt-card pt-card-gold');
                const h = el('div', 'pt-card-head');
                h.appendChild(el('span', 'pt-card-title', `🪪 ${localProf.nickname || 'Warga ALTA'}`));
                h.appendChild(el('span', 'pt-badge pt-badge-amber', localInfo.roleStatus));
                c.appendChild(h);
                c.appendChild(el('div', 'pt-muted', `Kode: ${localProf.memberCode || 'ALTA-0000'} · NIK Fiktif: ${localProf.nikFiktif || '-'}`));
                c.appendChild(el('div', 'pt-muted', `Jabatan: ${localInfo.companyTitle || localInfo.roleStatus}`));
                c.appendChild(el('div', 'pt-muted', `Tim: ${localInfo.team || 'Belum ditetapkan'}`));
                c.appendChild(el('div', 'pt-muted', auth.isVerified
                    ? 'Status aktif tersimpan di perangkat ini dan sedang menunggu sinkron roster server.'
                    : 'Status aktif tersimpan lokal. Masuk dengan akun terverifikasi untuk absensi & payroll server.'));
                const hrdRow = el('div', 'pt-btn-row');
                const hrdLink = el('a', 'pt-btn pt-btn-sm', '🧑‍💼 Masuk Ruang HRD (Mode Kerja)');
                hrdLink.href = './wawancara.html?mode=hrd';
                hrdLink.style.textDecoration = 'none';
                hrdRow.appendChild(hrdLink);
                c.appendChild(hrdRow);
                body.appendChild(c);
            } else {
                renderNotEmployeeNotice(body);
            }
            if (lastPublic && lastPublic.bestEmployee) {
                const b = el('div', 'pt-card');
                b.appendChild(el('div', 'pt-card-title', `🏆 Karyawan Terbaik (${lastPublic.bestEmployee.month})`));
                b.appendChild(el('div', 'pt-muted', `${lastPublic.bestEmployee.name} (${lastPublic.bestEmployee.memberCode})`));
                body.appendChild(b);
            }
            // Input invite code shortcut
            const invCard = el('div', 'pt-card');
            invCard.appendChild(el('div', 'pt-card-title', '✉️ Punya Kode Surat Undangan?'));
            const inp = el('input', 'pt-input');
            inp.placeholder = 'Contoh: ALXXXXXX';
            inp.maxLength = 12;
            const btn = el('button', 'pt-btn pt-btn-amber pt-btn-sm', 'Buka Surat Undangan');
            btn.type = 'button';
            btn.onclick = () => openInvitePeekModal(inp.value.trim().toUpperCase());
            invCard.appendChild(inp);
            const r = el('div', 'pt-btn-row');
            r.appendChild(btn);
            invCard.appendChild(r);
            body.appendChild(invCard);
            return;
        }

        // 2. TIM SAYA & ORG CHART
        if (activeTab === 'team') {
            if (emp && me.teamMembers && me.teamMembers.length) {
                const c = el('div', 'pt-card pt-card-gold');
                c.appendChild(el('div', 'pt-card-title', `👥 ${emp.teamName || 'Tim Saya'} (${me.teamMembers.length})`));
                me.teamMembers.forEach(m => {
                    const row = el('div', 'pt-org-member');
                    row.appendChild(el('span', '', `${m.isTeamLead ? '⭐ ' : ''}${m.nickname} (${m.memberCode})`));
                    row.appendChild(el('span', 'pt-badge', m.companyTitle));
                    c.appendChild(row);
                });
                body.appendChild(c);
            }
            const oc = el('div', 'pt-card');
            oc.appendChild(el('div', 'pt-card-title', '🗺️ Struktur Organisasi PT SISTEM ALTA'));
            const grid = el('div', 'pt-org-grid');
            ((lastPublic && lastPublic.teams) || []).forEach(t => {
                const box = el('div', 'pt-org-team');
                box.style.borderTopColor = t.colorTag || '#f59e0b';
                box.appendChild(el('div', 'pt-org-team-name', `${t.name} (${t.memberCount})`));
                if (!t.members || !t.members.length) {
                    box.appendChild(el('div', 'pt-muted', 'Belum ada anggota'));
                } else {
                    t.members.forEach(m => {
                        const mr = el('div', 'pt-org-member');
                        mr.appendChild(el('span', '', `${m.isTeamLead ? '⭐ ' : ''}${m.nickname}`));
                        mr.appendChild(el('span', '', m.companyTitle));
                        box.appendChild(mr);
                    });
                }
                grid.appendChild(box);
            });
            oc.appendChild(grid);
            body.appendChild(oc);
            return;
        }

        // 3. ABSENSI, SHIFT, ISTIRAHAT & PENGAJUAN LEMBUR (WITA)
        if (activeTab === 'absen') {
            if (!emp) return renderNotEmployeeNotice(body, 'Absensi & Shift Khusus Karyawan Resmi');
            const c = el('div', 'pt-card pt-card-gold');
            c.appendChild(el('div', 'pt-card-title', '⏰ Shift & Absensi Harian (WITA / UTC+8)'));
            const td = me.todayAttendance;
            const ws = me.workStatus || 'Belum Masuk';
            const strip = el('div', 'pt-status-strip');
            strip.appendChild(el('span', 'pt-muted', `Shift: ${me.myShift || 'Pagi 08:00–16:00'}`));
            const wsCls = ws === 'Sedang Bekerja' ? 'pt-badge-ok' : (ws === 'Istirahat' ? 'pt-badge-amber' : (ws === 'Lembur' ? 'pt-badge-cyan' : ''));
            strip.appendChild(el('span', `pt-badge ${wsCls}`, `● ${ws}`));
            c.appendChild(strip);

            c.appendChild(el('div', 'pt-muted', td
                ? `Masuk: ${td.inHm || '-'} · Istirahat: ${td.breakStartHm ? `${td.breakStartHm}–${td.breakEndHm || '...'} (${td.breakMinutes || 0} mnt)` : 'Belum'} · Pulang: ${td.outHm || '-'}`
                : 'Belum absen masuk hari ini.'));
            c.appendChild(el('div', 'pt-muted', `Streak kehadiran: ${emp.streak || 0} hari · Total: ${emp.attendanceDays || 0} hari`));

            const doAtt = async (mode, okMsg) => {
                busy = true;
                const res = await apiPost('/pt-alta/me/attendance', { playerId: auth.playerId, playerSecret: auth.playerSecret, mode });
                busy = false;
                if (!res.ok || !res.data || !res.data.ok) return showBannerMsg((res.data && res.data.error) || 'Gagal memperbarui absensi.', true);
                showBannerMsg(okMsg(res.data), false);
                await loadData();
                renderDrawer();
            };

            const row = el('div', 'pt-btn-row');
            const bIn = el('button', 'pt-btn pt-btn-ok', '✅ Absen Masuk');
            bIn.type = 'button';
            bIn.disabled = Boolean(td && td.inAt) || busy;
            bIn.onclick = () => doAtt('in', d => `Absen Masuk berhasil (${d.attendance.status})!`);
            const bOut = el('button', 'pt-btn pt-btn-amber', '🏁 Absen Pulang');
            bOut.type = 'button';
            bOut.disabled = !td || Boolean(td.outAt) || busy;
            bOut.onclick = () => doAtt('out', d => `Absen Pulang tercatat (${d.attendance.status})!`);
            row.appendChild(bIn);
            row.appendChild(bOut);
            c.appendChild(row);

            const bRow2 = el('div', 'pt-btn-row');
            const bBrStart = el('button', 'pt-btn pt-btn-sm', '☕ Istirahat (1×/hari)');
            bBrStart.type = 'button';
            bBrStart.disabled = !td || Boolean(td.outAt) || Boolean(td.breakStartAt) || busy;
            bBrStart.onclick = () => doAtt('break_start', () => 'Istirahat dimulai. Selamat beristirahat!');
            const bBrEnd = el('button', 'pt-btn pt-btn-sm pt-btn-ok', '💼 Selesai Istirahat');
            bBrEnd.type = 'button';
            bBrEnd.disabled = !td || !td.breakStartAt || Boolean(td.breakEndAt) || Boolean(td.outAt) || busy;
            bBrEnd.onclick = () => doAtt('break_end', d => `Istirahat selesai (${d.attendance.breakMinutes || 1} menit).`);
            bRow2.appendChild(bBrStart);
            bRow2.appendChild(bBrEnd);
            c.appendChild(bRow2);
            body.appendChild(c);

            // Pengajuan Lembur (1–4 jam -> PENDING ACC Bos, default 0 G, no auto-payroll)
            const otCard = el('div', 'pt-card');
            otCard.appendChild(el('div', 'pt-card-title', '🌙 Ajukan Lembur (1–4 Jam · ACC Bos)'));
            otCard.appendChild(el('div', 'pt-muted', 'Insentif lembur (opsional) tidak otomatis cair — hanya masuk PENDING dan dicairkan manual oleh Admin.'));
            const otHrs = el('select', 'pt-select');
            [1, 2, 3, 4].forEach(h => {
                const o = document.createElement('option'); o.value = String(h); o.textContent = `${h} jam`; otHrs.appendChild(o);
            });
            const otReason = el('textarea', 'pt-textarea');
            otReason.maxLength = 120;
            otReason.placeholder = 'Alasan lembur (maks 120 karakter)...';
            otCard.appendChild(el('label', 'pt-label', 'Estimasi Jam Lembur'));
            otCard.appendChild(otHrs);
            otCard.appendChild(el('label', 'pt-label', 'Alasan Lembur'));
            otCard.appendChild(otReason);
            const otBtn = el('button', 'pt-btn pt-btn-amber pt-btn-sm', 'Ajukan Lembur');
            otBtn.type = 'button';
            otBtn.onclick = async () => {
                const res = await apiPost('/pt-alta/me/overtime', { playerId: auth.playerId, playerSecret: auth.playerSecret, hours: Number(otHrs.value) || 1, reason: otReason.value });
                if (!res.ok || !res.data || !res.data.ok) return showBannerMsg((res.data && res.data.error) || 'Gagal mengajukan lembur.', true);
                showBannerMsg('Pengajuan lembur dikirim ke antrean ACC Bos.', false);
                await loadData();
                renderDrawer();
            };
            const otBr = el('div', 'pt-btn-row'); otBr.appendChild(otBtn); otCard.appendChild(otBr);
            (me.myOvertime || []).slice(0, 5).forEach(ot => {
                const r = el('div', 'pt-org-member');
                r.appendChild(el('span', '', `${ot.ymd} · ${ot.hours}j · ${ot.reason}`));
                const bc = ot.status === 'APPROVED' ? 'pt-badge-ok' : (ot.status === 'REJECTED' ? 'pt-badge-err' : 'pt-badge-amber');
                r.appendChild(el('span', `pt-badge ${bc}`, ot.status === 'APPROVED' && ot.incentiveGold > 0 ? `ACC (${ot.incentiveGold}G)` : ot.status));
                otCard.appendChild(r);
            });
            body.appendChild(otCard);

            const hCard = el('div', 'pt-card');
            hCard.appendChild(el('div', 'pt-card-title', 'Riwayat Absensi Terbaru'));
            (me.attendanceHistory || []).forEach(a => {
                const brTxt = a.breakMinutes ? ` · Istirahat ${a.breakMinutes}m` : '';
                hCard.appendChild(el('div', 'pt-muted', `${a.ymd} · ${a.inHm || '-'}–${a.outHm || '-'}${brTxt} · ${a.status}`));
            });
            body.appendChild(hCard);
            return;
        }

        // PART 5: RUANG RAPAT & NOTULENSI
        if (activeTab === 'meetings') {
            if (!emp) return renderNotEmployeeNotice(body, 'Ruang Rapat Khusus Karyawan Resmi');
            if (emp.isTeamLead) {
                const newC = el('div', 'pt-card pt-card-gold');
                newC.appendChild(el('div', 'pt-card-title', '⭐ Jadwalkan Rapat Tim (Khusus Ketua Tim)'));
                const mtTitle = el('input', 'pt-input'); mtTitle.placeholder = 'Judul Rapat'; mtTitle.maxLength = 80;
                const mtDate = el('input', 'pt-input'); mtDate.type = 'date';
                const mtTime = el('input', 'pt-input'); mtTime.type = 'time'; mtTime.value = '10:00';
                const mtAgenda = el('textarea', 'pt-textarea'); mtAgenda.maxLength = 160; mtAgenda.placeholder = 'Agenda singkat (maks 160 karakter)...';
                const g = el('div', 'pt-grid-2'); g.appendChild(mtDate); g.appendChild(mtTime);
                newC.appendChild(mtTitle); newC.appendChild(g); newC.appendChild(mtAgenda);
                const btnMk = el('button', 'pt-btn pt-btn-amber pt-btn-sm', '+ Buat Jadwal Rapat');
                btnMk.type = 'button';
                btnMk.onclick = async () => {
                    const res = await apiPost('/pt-alta/me/meeting', { playerId: auth.playerId, playerSecret: auth.playerSecret, action: 'create', title: mtTitle.value, dateYmd: mtDate.value, timeHm: mtTime.value, agenda: mtAgenda.value });
                    if (!res.ok || !res.data || !res.data.ok) return showBannerMsg((res.data && res.data.error) || 'Gagal membuat rapat.', true);
                    showBannerMsg('Jadwal rapat tim dibuat!', false);
                    await loadData(); renderDrawer();
                };
                const mr = el('div', 'pt-btn-row'); mr.appendChild(btnMk); newC.appendChild(mr);
                body.appendChild(newC);
            }
            const list = me.meetings || [];
            if (!list.length) body.appendChild(el('div', 'pt-card', 'Belum ada jadwal rapat atau notulensi.'));
            list.forEach(m => {
                const c = el('div', 'pt-card');
                const h = el('div', 'pt-card-head');
                h.appendChild(el('span', 'pt-card-title', `📅 ${m.title}`));
                h.appendChild(el('span', `pt-badge ${m.status === 'DONE' ? 'pt-badge-ok' : 'pt-badge-cyan'}`, m.status === 'DONE' ? 'SELESAI' : 'DIJADWALKAN'));
                c.appendChild(h);
                c.appendChild(el('div', 'pt-muted', `${m.dateYmd} · ${m.timeHm || '00:00'} WITA · Peserta: ${m.targetType === 'team' ? 'Tim' : 'Semua'} · Hadir: ${(m.attendees || []).length}`));
                if (m.agenda) c.appendChild(el('div', 'pt-muted', `Agenda: ${m.agenda}`));
                if (m.status !== 'DONE') {
                    const noteInp = el('input', 'pt-input');
                    noteInp.maxLength = 160;
                    noteInp.placeholder = 'Usulan / catatan singkat (maks 160 char)...';
                    noteInp.value = m.myCheckin ? (m.myCheckin.note || '') : '';
                    noteInp.style.marginTop = '6px';
                    const ckBtn = el('button', `pt-btn pt-btn-sm ${m.myCheckin ? 'pt-btn-ok' : 'pt-btn-amber'}`, m.myCheckin ? '✅ Perbarui Catatan Hadir' : '🙋 Hadir Rapat');
                    ckBtn.type = 'button';
                    ckBtn.onclick = async () => {
                        const res = await apiPost('/pt-alta/me/meeting', { playerId: auth.playerId, playerSecret: auth.playerSecret, action: 'checkin', meetingId: m.id, note: noteInp.value });
                        if (!res.ok || !res.data || !res.data.ok) return showBannerMsg((res.data && res.data.error) || 'Gagal check-in rapat.', true);
                        showBannerMsg('Kehadiran rapat tercatat!', false);
                        await loadData(); renderDrawer();
                    };
                    c.appendChild(noteInp);
                    const br = el('div', 'pt-btn-row'); br.appendChild(ckBtn); c.appendChild(br);
                }
                if (m.minutes) {
                    const minBox = el('div', 'pt-sop-item');
                    minBox.appendChild(el('strong', '', '📝 Notulensi:'));
                    minBox.appendChild(el('div', 'pt-muted', m.minutes));
                    if (Array.isArray(m.followUps) && m.followUps.length) {
                        const ul = el('ul', 'pt-follow-list');
                        m.followUps.forEach(f => ul.appendChild(el('li', '', f)));
                        minBox.appendChild(ul);
                    }
                    c.appendChild(minBox);
                }
                body.appendChild(c);
            });
            return;
        }

        // PART 5: BUKU SOP, PERATURAN & SLIP KPI
        if (activeTab === 'sop') {
            if (!emp) return renderNotEmployeeNotice(body, 'SOP & Slip KPI Khusus Karyawan Resmi');
            const sop = me.sop || { version: 1, items: [], myAck: null };
            const sc = el('div', 'pt-card pt-card-gold');
            const sh = el('div', 'pt-card-head');
            sh.appendChild(el('span', 'pt-card-title', `📘 Buku SOP & Tata Tertib (v${sop.version})`));
            sh.appendChild(el('span', `pt-badge ${sop.myAck ? 'pt-badge-ok' : 'pt-badge-amber'}`, sop.myAck ? '✅ SOP Verified' : 'Belum Disetujui'));
            sc.appendChild(sh);
            (sop.items || []).forEach(it => {
                const box = el('div', 'pt-sop-item');
                box.appendChild(el('div', 'pt-card-title', `[${it.category || 'Umum'}] ${it.title}`));
                box.appendChild(el('div', 'pt-muted', it.body));
                sc.appendChild(box);
            });
            if (sop.myAck) {
                sc.appendChild(el('div', 'pt-muted', `Disetujui pada: ${sop.myAck.wita || '-'}`));
            } else {
                const okBtn = el('button', 'pt-btn pt-btn-ok', '✅ Saya Sudah Membaca & Menyetujui SOP');
                okBtn.type = 'button';
                const br = el('div', 'pt-btn-row');
                okBtn.onclick = async () => {
                    const res = await apiPost('/pt-alta/me/sop-ack', { playerId: auth.playerId, playerSecret: auth.playerSecret });
                    if (!res.ok || !res.data || !res.data.ok) return showBannerMsg((res.data && res.data.error) || 'Gagal menyetujui SOP.', true);
                    showBannerMsg('Badge SOP Verified aktif di ID Card!', false);
                    await loadData(); renderDrawer();
                };
                br.appendChild(okBtn);
                sc.appendChild(br);
            }
            body.appendChild(sc);

            if (me.kpiSlip) {
                const kc = el('div', 'pt-card');
                kc.appendChild(el('div', 'pt-card-title', '📊 Slip KPI Mingguan / Bulanan Otomatis'));
                const kg = el('div', 'pt-kpi-grid');
                [
                    [`${me.kpiSlip.attendanceRate}%`, 'Kehadiran'],
                    [`${me.kpiSlip.onTimeRate}%`, 'Tepat Waktu'],
                    [`${me.kpiSlip.missionsDone}`, 'Misi Selesai'],
                    [`${me.kpiSlip.projectsDone}`, 'Proyek Selesai'],
                    [`${me.kpiSlip.meetingsAttended}`, 'Rapat Diikuti'],
                    [`${me.kpiSlip.spCount}`, 'Jumlah SP']
                ].forEach(([val, lbl]) => {
                    const cell = el('div', 'pt-kpi-cell');
                    cell.appendChild(el('div', 'pt-kpi-num', val));
                    cell.appendChild(el('div', 'pt-kpi-lbl', lbl));
                    kg.appendChild(cell);
                });
                kc.appendChild(kg);
                kc.appendChild(el('div', 'pt-muted', `Total Skor KPI: ${me.kpiSlip.kpiScore} · Hari Absen: ${me.kpiSlip.attendanceDays}`));
                body.appendChild(kc);
            }
            return;
        }

        // PART 5: ASET SAYA & INVENTARIS KANTOR
        if (activeTab === 'assets') {
            if (!emp) return renderNotEmployeeNotice(body, 'Inventaris & Aset Khusus Karyawan Resmi');
            const myA = me.myAssets || [];
            const mc = el('div', 'pt-card pt-card-gold');
            mc.appendChild(el('div', 'pt-card-title', `💻 Aset Dipinjam Saya (${myA.length})`));
            if (!myA.length) {
                mc.appendChild(el('div', 'pt-muted', 'Belum ada aset kantor yang tercatat atas nama Anda.'));
            }
            myA.forEach(a => {
                const ar = el('div', 'pt-asset-row');
                const ah = el('div', 'pt-card-head');
                ah.appendChild(el('strong', '', `${a.assetCode} · ${a.name}`));
                ah.appendChild(el('span', `pt-badge ${a.condition === 'Baik' ? 'pt-badge-ok' : 'pt-badge-err'}`, a.condition));
                ar.appendChild(ah);
                const noteInp = el('input', 'pt-input'); noteInp.maxLength = 160; noteInp.placeholder = 'Catatan kerusakan / kendala...';
                const repBtn = el('button', 'pt-btn pt-btn-danger pt-btn-sm', '🔧 Lapor Kerusakan');
                repBtn.type = 'button';
                repBtn.onclick = async () => {
                    const res = await apiPost('/pt-alta/me/asset-report', { playerId: auth.playerId, playerSecret: auth.playerSecret, assetCode: a.assetCode, note: noteInp.value });
                    if (!res.ok || !res.data || !res.data.ok) return showBannerMsg((res.data && res.data.error) || 'Gagal melapor kerusakan.', true);
                    showBannerMsg(`Laporan kerusakan ${a.assetCode} masuk antrean Admin.`, false);
                    await loadData(); renderDrawer();
                };
                ar.appendChild(noteInp);
                const br = el('div', 'pt-btn-row'); br.appendChild(repBtn); ar.appendChild(br);
                mc.appendChild(ar);
            });
            body.appendChild(mc);

            const allC = el('div', 'pt-card');
            allC.appendChild(el('div', 'pt-card-title', `📦 Inventaris Kantor (${(me.allAssets || []).length})`));
            (me.allAssets || []).forEach(a => {
                const ar = el('div', 'pt-org-member');
                ar.appendChild(el('span', '', `${a.assetCode} · ${a.name} (${a.condition})`));
                ar.appendChild(el('span', `pt-badge ${a.status === 'Dipinjam' ? 'pt-badge-amber' : 'pt-badge-ok'}`, a.status === 'Dipinjam' ? `Dipinjam: ${a.holderName || a.holderMemberCode}` : 'Tersedia'));
                allC.appendChild(ar);
            });
            body.appendChild(allC);
            return;
        }

        // PART 5: KALENDER PERUSAHAAN
        if (activeTab === 'calendar') {
            const list = (me && me.calendar) || [];
            const c = el('div', 'pt-card');
            c.appendChild(el('div', 'pt-card-title', '🗓️ Kalender Kantor (Rapat, Misi, Magang & Libur)'));
            if (!list.length) c.appendChild(el('div', 'pt-muted', 'Belum ada jadwal mendatang di kalender.'));
            list.forEach(item => {
                const kindCls = String(item.kind || '').toLowerCase();
                const row = el('div', `pt-cal-item is-${kindCls}`);
                row.style.marginTop = '6px';
                row.appendChild(el('div', 'pt-cal-date', item.dateYmd));
                const b = el('div', 'pt-cal-body');
                b.appendChild(el('strong', '', `[${item.kind}] `));
                b.appendChild(document.createTextNode(item.label || ''));
                row.appendChild(b);
                c.appendChild(row);
            });
            body.appendChild(c);
            return;
        }

        // PART 5: DIREKTORI KARYAWAN (AMAN PRIVASI, 0 playerId)
        if (activeTab === 'directory') {
            if (!emp) return renderNotEmployeeNotice(body, 'Direktori Karyawan Khusus Karyawan Resmi');
            const c = el('div', 'pt-card');
            c.appendChild(el('div', 'pt-card-title', '📇 Direktori Karyawan (Aman Privasi)'));
            const qInp = el('input', 'pt-input');
            qInp.placeholder = 'Cari nickname, tim, atau jabatan...';
            qInp.style.marginTop = '6px';
            const listBox = el('div', '');
            listBox.style.display = 'flex';
            listBox.style.flexDirection = 'column';
            listBox.style.gap = '6px';
            listBox.style.marginTop = '8px';

            const renderDirRows = () => {
                clearEl(listBox);
                const q = String(qInp.value || '').trim().toLowerCase();
                const rows = (me.directory || []).filter(d => {
                    if (!q) return true;
                    return (`${d.nickname} ${d.teamName} ${d.companyTitle} ${d.memberCode}`).toLowerCase().includes(q);
                });
                if (!rows.length) {
                    listBox.appendChild(el('div', 'pt-muted', 'Tidak ada karyawan yang cocok.'));
                    return;
                }
                rows.forEach(d => {
                    const card = el('div', 'pt-dir-card');
                    const av = el('div', 'pt-dir-avatar');
                    if (global.ALTA_PROFILE && typeof global.ALTA_PROFILE.createAvatarSvg === 'function') {
                        av.appendChild(global.ALTA_PROFILE.createAvatarSvg(d.avatarId || 'av1'));
                    }
                    const inf = el('div', 'pt-dir-info');
                    inf.appendChild(el('div', 'pt-dir-name', `${d.isTeamLead ? '⭐ ' : ''}${d.nickname} (${d.memberCode})`));
                    inf.appendChild(el('div', 'pt-dir-meta', `${d.companyTitle} · ${d.teamName || 'Tanpa Tim'}`));
                    const stCls = d.workStatus === 'Bekerja' ? 'pt-badge-ok' : (d.workStatus === 'Istirahat' ? 'pt-badge-amber' : (d.workStatus === 'Lembur' ? 'pt-badge-cyan' : ''));
                    card.appendChild(av);
                    card.appendChild(inf);
                    card.appendChild(el('span', `pt-badge ${stCls}`, d.workStatus || 'Offline'));
                    listBox.appendChild(card);
                });
            };
            qInp.oninput = renderDirRows;
            c.appendChild(qInp);
            c.appendChild(listBox);
            renderDirRows();
            body.appendChild(c);
            return;
        }

        // PART 5: ACTIVITY FEED INTERNAL (20 TERBARU)
        if (activeTab === 'activity') {
            const list = (me && me.activityFeed) || (lastPublic && lastPublic.activityFeed) || [];
            const c = el('div', 'pt-card');
            c.appendChild(el('div', 'pt-card-title', `🔔 Aktivitas Kantor Terbaru (${list.length}/20)`));
            if (!list.length) c.appendChild(el('div', 'pt-muted', 'Belum ada aktivitas tercatat hari ini.'));
            list.slice(0, 20).forEach(f => {
                const row = el('div', 'pt-feed-row');
                row.appendChild(el('span', 'pt-feed-ico', f.icon || '🏢'));
                const tx = el('div', 'pt-feed-txt');
                tx.appendChild(el('strong', '', `${f.actor || 'Kantor'}: `));
                tx.appendChild(document.createTextNode(f.text || ''));
                if (f.wita) tx.appendChild(el('div', 'pt-muted', f.wita));
                row.appendChild(tx);
                c.appendChild(row);
            });
            body.appendChild(c);
            return;
        }

        // 4. MISI BOS
        if (activeTab === 'missions') {
            if (!emp) return renderNotEmployeeNotice(body, 'Misi Bos Khusus Karyawan Resmi');
            const list = me.missions || [];
            if (!list.length) body.appendChild(el('div', 'pt-card', 'Belum ada misi aktif dari Bos.'));
            list.forEach(m => {
                const c = el('div', 'pt-card');
                const h = el('div', 'pt-card-head');
                h.appendChild(el('span', 'pt-card-title', m.title));
                h.appendChild(el('span', 'pt-badge pt-badge-amber', `${m.rewardGold || 0} G`));
                c.appendChild(h);
                c.appendChild(el('div', 'pt-muted', m.instruction || '-'));
                if (m.mySubmission) {
                    c.appendChild(el('div', 'pt-badge pt-badge-cyan', `Status laporan: ${m.mySubmission.status}`));
                }
                const ta = el('textarea', 'pt-textarea');
                ta.maxLength = 240;
                ta.placeholder = 'Tulis laporan progres (maks 240 karakter)...';
                ta.value = m.mySubmission ? m.mySubmission.report : '';
                const b = el('button', 'pt-btn pt-btn-ok pt-btn-sm', 'Kirim Laporan');
                b.type = 'button';
                b.onclick = async () => {
                    const res = await apiPost('/pt-alta/me/mission-report', { playerId: auth.playerId, playerSecret: auth.playerSecret, missionId: m.id, report: ta.value });
                    if (!res.ok || !res.data || !res.data.ok) return showBannerMsg((res.data && res.data.error) || 'Gagal kirim laporan.', true);
                    showBannerMsg('Laporan misi terkirim (menunggu review Bos).', false);
                    await loadData();
                    renderDrawer();
                };
                c.appendChild(ta);
                const br = el('div', 'pt-btn-row'); br.appendChild(b); c.appendChild(br);
                body.appendChild(c);
            });
            return;
        }

        // 5. PROYEK & REKRUT_SURAT
        if (activeTab === 'projects') {
            if (emp) {
                const invBtnCard = el('div', 'pt-card pt-card-gold');
                invBtnCard.appendChild(el('div', 'pt-card-title', '✉️ Buat Surat Undangan Rekrutmen (REKRUT_SURAT)'));
                invBtnCard.appendChild(el('div', 'pt-muted', 'Ajak teman bergabung dengan surat bertanda tangan digital 2 pihak + ACC Bos.'));
                const openInv = el('button', 'pt-btn pt-btn-amber', '✍️ Buat Surat Undangan');
                openInv.type = 'button';
                openInv.onclick = () => openCreateInviteModal('');
                const r = el('div', 'pt-btn-row'); r.appendChild(openInv); invBtnCard.appendChild(r);
                body.appendChild(invBtnCard);
            }
            const list = (me && me.projects) || [];
            if (!list.length) body.appendChild(el('div', 'pt-card', 'Belum ada proyek berjalan.'));
            list.forEach(p => {
                const c = el('div', 'pt-card');
                const h = el('div', 'pt-card-head');
                h.appendChild(el('span', 'pt-card-title', `${p.type === 'REKRUT_SURAT' ? '✉️ ' : '📦 '}${p.title}`));
                h.appendChild(el('span', 'pt-badge pt-badge-cyan', p.status));
                c.appendChild(h);
                c.appendChild(el('div', 'pt-muted', p.desc || ''));
                const bar = el('div', 'pt-progress');
                const fill = el('div', 'pt-progress-fill');
                fill.style.width = `${p.progress || 0}%`;
                bar.appendChild(fill);
                c.appendChild(bar);
                c.appendChild(el('div', 'pt-muted', p.type === 'REKRUT_SURAT'
                    ? `Target: ${p.completedCount || 0}/${p.targetCount || 0} · Bonus Pengundang: ${p.inviterBonusGold || 0} G · Diundang: ${p.inviteeBonusGold || 0} G`
                    : `Progres: ${p.progress || 0}% · Bonus Pool: ${p.bonusPoolGold || 0} G`));
                if (emp && p.type === 'REKRUT_SURAT') {
                    const b = el('button', 'pt-btn pt-btn-amber pt-btn-sm', '✍️ Undang untuk Proyek Ini');
                    b.type = 'button';
                    b.onclick = () => openCreateInviteModal(p.id, p.defaultPosition, p.defaultTeamId);
                    const br = el('div', 'pt-btn-row'); br.appendChild(b); c.appendChild(br);
                }
                body.appendChild(c);
            });
            return;
        }

        // 6. SURAT RESMI
        if (activeTab === 'letters') {
            const list = (me && me.letters) || [];
            if (!list.length) body.appendChild(el('div', 'pt-card', 'Kotak surat resmi masih kosong.'));
            list.forEach(l => {
                const c = el('div', 'pt-letterhead');
                const top = el('div', 'pt-letterhead-top');
                top.appendChild(el('div', 'pt-letterhead-co', 'PT SISTEM ALTA'));
                top.appendChild(el('div', 'pt-letterhead-no', `${l.letterNo} · ${l.tag || l.type} · ${l.status}`));
                c.appendChild(top);
                c.appendChild(el('div', '', l.title || ''));
                const p = el('div', '', l.body || '');
                p.style.fontSize = '12px';
                p.style.marginTop = '4px';
                c.appendChild(p);
                if (l.inviteCode) {
                    const share = el('div', '', `Kode: ${l.inviteCode} · Link: ./wawancara.html?pt_invite=${l.inviteCode}`);
                    share.style.fontSize = '10.5px'; share.style.marginTop = '6px'; share.style.fontFamily = 'monospace';
                    c.appendChild(share);
                }
                if (l.status === 'ACC') {
                    c.appendChild(el('div', 'pt-acc-stamp', 'ACC BOS'));
                }
                if (emp && ['SP1', 'SP2', 'SP3', 'PHK', 'SK'].includes(l.type) && l.status === 'ISSUED') {
                    const ackBtn = el('button', 'pt-btn pt-btn-amber pt-btn-sm', '✍️ Tanda Tangani Telah Membaca');
                    ackBtn.type = 'button';
                    ackBtn.style.marginTop = '8px';
                    ackBtn.onclick = () => openAckModal(l);
                    c.appendChild(ackBtn);
                }
                body.appendChild(c);
            });
            return;
        }

        // 7. PENGAJUAN & CURHAT
        if (activeTab === 'requests') {
            if (!emp) return renderNotEmployeeNotice(body, 'Pengajuan Khusus Karyawan Resmi');
            const cap = (me.settings && me.settings.reimburseCapGold) || 500;
            const form = el('div', 'pt-card pt-card-gold');
            form.appendChild(el('div', 'pt-card-title', `📝 Pengajuan Baru (Maks 2 aktif · Cap Reimburse ${cap} G)`));
            const selKind = el('select', 'pt-select');
            [['REIMBURSE', 'Reimburse / Lembur'], ['RAISE', 'Kenaikan Gaji'], ['TRANSFER', 'Pindah Tim'], ['IZIN', 'Izin'], ['CUTI', 'Cuti'], ['RESIGN', 'Resign']].forEach(([v, lbl]) => {
                const o = document.createElement('option'); o.value = v; o.textContent = lbl; selKind.appendChild(o);
            });
            const selSub = el('select', 'pt-select');
            ['Kopi Sachet', 'Tambal Ban', 'Kuota Internet', 'Lemburan', 'Lainnya'].forEach(lbl => {
                const o = document.createElement('option'); o.value = lbl; o.textContent = lbl; selSub.appendChild(o);
            });
            const inpAmt = el('input', 'pt-input'); inpAmt.type = 'number'; inpAmt.min = '0'; inpAmt.max = String(cap); inpAmt.value = '0';
            const inpReason = el('textarea', 'pt-textarea'); inpReason.maxLength = 160; inpReason.placeholder = 'Tulis alasan singkat...';
            form.appendChild(el('label', 'pt-label', 'Jenis Pengajuan')); form.appendChild(selKind);
            form.appendChild(el('label', 'pt-label', 'Kategori (untuk Reimburse)')); form.appendChild(selSub);
            form.appendChild(el('label', 'pt-label', 'Nominal Gold (default 0 G)')); form.appendChild(inpAmt);
            form.appendChild(el('label', 'pt-label', 'Alasan')); form.appendChild(inpReason);
            const btnSend = el('button', 'pt-btn pt-btn-amber', 'Kirim Pengajuan');
            btnSend.type = 'button';
            btnSend.onclick = async () => {
                const res = await apiPost('/pt-alta/me/request', {
                    playerId: auth.playerId, playerSecret: auth.playerSecret,
                    kind: selKind.value, subtype: selSub.value, amountGold: Number(inpAmt.value) || 0, reason: inpReason.value
                });
                if (!res.ok || !res.data || !res.data.ok) return showBannerMsg((res.data && res.data.error) || 'Gagal kirim pengajuan.', true);
                showBannerMsg('Pengajuan masuk antrean Bos (tidak ada auto-deduct).', false);
                await loadData(); renderDrawer();
            };
            const br = el('div', 'pt-btn-row'); br.appendChild(btnSend); form.appendChild(br);
            body.appendChild(form);

            // Curhat / Kotak Saran
            const fbCard = el('div', 'pt-card');
            fbCard.appendChild(el('div', 'pt-card-title', '💬 Kotak Saran & Curhat (Khusus Bos, cooldown 60d)'));
            const fbText = el('textarea', 'pt-textarea'); fbText.maxLength = 200; fbText.placeholder = 'Tulis saran atau curhat kantor...';
            const chkLbl = el('label', 'pt-muted'); chkLbl.style.display = 'flex'; chkLbl.style.gap = '6px'; chkLbl.style.alignItems = 'center'; chkLbl.style.marginTop = '6px';
            const chk = document.createElement('input'); chk.type = 'checkbox'; chk.checked = true;
            chkLbl.appendChild(chk); chkLbl.appendChild(document.createTextNode('Kirim sebagai Anonim'));
            const fbBtn = el('button', 'pt-btn pt-btn-sm', 'Kirim Curhat');
            fbBtn.type = 'button';
            fbBtn.onclick = async () => {
                const res = await apiPost('/pt-alta/me/feedback', { playerId: auth.playerId, playerSecret: auth.playerSecret, text: fbText.value, anonymous: chk.checked });
                if (!res.ok || !res.data || !res.data.ok) return showBannerMsg((res.data && res.data.error) || 'Gagal kirim curhat.', true);
                fbText.value = '';
                showBannerMsg('Curhat terkirim aman ke kotak Bos.', false);
            };
            fbCard.appendChild(fbText); fbCard.appendChild(chkLbl);
            const fbr = el('div', 'pt-btn-row'); fbr.appendChild(fbBtn); fbCard.appendChild(fbr);
            body.appendChild(fbCard);

            (me.requests || []).forEach(rq => {
                const c = el('div', 'pt-card');
                c.appendChild(el('div', 'pt-card-title', `${rq.kind} · ${rq.subtype} (${rq.amountGold || 0} G) — ${rq.status}`));
                c.appendChild(el('div', 'pt-muted', rq.reason));
                body.appendChild(c);
            });
            return;
        }

        // 8. RANKING & VOTING
        if (activeTab === 'ranking') {
            const v = (me && me.vote) || (lastPublic && lastPublic.vote);
            if (v) {
                const vc = el('div', 'pt-card pt-card-gold');
                vc.appendChild(el('div', 'pt-card-title', `🗳️ Voting Kantor: ${v.question}`));
                (v.options || []).forEach(opt => {
                    const row = el('div', 'pt-row-between');
                    row.style.marginTop = '6px';
                    row.appendChild(el('span', 'pt-muted', `${opt.label} (${opt.count} suara)`));
                    if (emp) {
                        const vb = el('button', `pt-btn pt-btn-sm${v.myVote === opt.id ? ' pt-btn-ok' : ''}`, v.myVote === opt.id ? '✅ Dipilih' : 'Pilih');
                        vb.type = 'button';
                        vb.onclick = async () => {
                            const res = await apiPost('/pt-alta/me/vote', { playerId: auth.playerId, playerSecret: auth.playerSecret, optionId: opt.id });
                            if (!res.ok || !res.data || !res.data.ok) return showBannerMsg((res.data && res.data.error) || 'Gagal voting.', true);
                            showBannerMsg('Suara kamu tercatat!', false);
                            await loadData(); renderDrawer();
                        };
                        row.appendChild(vb);
                    }
                    vc.appendChild(row);
                });
                body.appendChild(vc);
            }
            const lbs = (me && me.leaderboards) || (lastPublic && lastPublic.leaderboards);
            if (!lbs) {
                body.appendChild(el('div', 'pt-card', 'Papan peringkat sedang dinonaktifkan Bos.'));
            } else {
                const sections = [
                    ['🏆 Karyawan Teladan (KPI)', lbs.teladan, e => `${e.kpiScore} KPI`],
                    ['🤝 Top HRD Jalur Orang Dalam', lbs.topHrd, e => `${e.recruitAccCount} ACC`],
                    ['⏰ Paling Rajin Absen', lbs.rajinAbsen, e => `${e.streak} hari`],
                    ['📎 Kolektor SP', lbs.kolektorSp, e => `${e.spCount} SP`]
                ];
                sections.forEach(([title, arr, fmt]) => {
                    const c = el('div', 'pt-card');
                    c.appendChild(el('div', 'pt-card-title', title));
                    if (!arr || !arr.length) c.appendChild(el('div', 'pt-muted', 'Belum ada data'));
                    else arr.forEach((item, i) => {
                        const row = el('div', 'pt-org-member');
                        row.appendChild(el('span', '', `#${i + 1} ${item.nickname} (${item.memberCode})`));
                        row.appendChild(el('span', 'pt-badge', fmt(item)));
                        c.appendChild(row);
                    });
                    body.appendChild(c);
                });
            }
            return;
        }

        // 9. SLIP GAJI
        if (activeTab === 'payroll') {
            if (!emp) return renderNotEmployeeNotice(body, 'Slip Gaji Khusus Karyawan Resmi');
            const list = me.payrollSlips || [];
            if (!list.length) body.appendChild(el('div', 'pt-card', 'Belum ada slip gaji atau bonus.'));
            list.forEach(s => {
                const c = el('div', 'pt-card');
                const h = el('div', 'pt-card-head');
                h.appendChild(el('span', 'pt-card-title', `${s.category}: ${s.label}`));
                const badgeCls = s.status === 'PAID' ? 'pt-badge-ok' : (s.status === 'CANCELLED' ? 'pt-badge-err' : 'pt-badge-amber');
                h.appendChild(el('span', `pt-badge ${badgeCls}`, s.status === 'PAID' ? 'Dibayar!' : (s.status === 'CANCELLED' ? 'Dibatalkan' : 'Menunggu konfirmasi Admin...')));
                c.appendChild(h);
                c.appendChild(el('div', 'pt-muted', `${s.amountGold || 0} G · ID: ${s.payoutId} · ${s.wita || ''}`));
                if (s.cancelReason) c.appendChild(el('div', 'pt-muted', `Alasan batal: ${s.cancelReason}`));
                body.appendChild(c);
            });
        }
    }

    // ---------- MODALS: CREATE INVITE, PEEK/SIGN INVITE, ACK LETTER ----------
    function openCreateInviteModal(projectId, defaultPos, defaultTeamId) {
        const auth = readAuth();
        if (!auth.isVerified) return showBannerMsg('Harus login akun resmi.', true);
        const ov = el('div', 'pt-overlay');
        const card = el('div', 'pt-popup-card');
        card.style.maxWidth = '420px';
        card.appendChild(el('h3', 'pt-popup-title', '✍️ Buat Surat Undangan (REKRUT_SURAT)'));
        const inpPos = el('input', 'pt-input'); inpPos.value = defaultPos || 'Staff'; inpPos.maxLength = 30;
        const inpMsg = el('textarea', 'pt-textarea'); inpMsg.maxLength = 120; inpMsg.placeholder = 'Pesan ajakan bergabung (maks 120 karakter)...';
        const sigPad = createSignaturePad('Tanda Tangan Pengundang (0..1, maks 150 titik)');
        card.appendChild(el('label', 'pt-label', 'Jabatan yang Ditawarkan')); card.appendChild(inpPos);
        card.appendChild(el('label', 'pt-label', 'Pesan Undangan')); card.appendChild(inpMsg);
        card.appendChild(sigPad.el);
        const status = el('div', 'pt-muted'); status.style.marginTop = '6px';
        card.appendChild(status);

        const row = el('div', 'pt-btn-row');
        const send = el('button', 'pt-btn pt-btn-amber', 'Terbitkan Surat (TTL 24 Jam)');
        send.type = 'button';
        send.onclick = async () => {
            const strokes = sigPad.getStrokes();
            if (!strokes.length) { status.textContent = 'Tanda tangan wajib digoreskan.'; return; }
            send.disabled = true;
            const res = await apiPost('/pt-alta/me/invite-create', {
                playerId: auth.playerId, playerSecret: auth.playerSecret,
                projectId: projectId || '', positionTitle: inpPos.value, teamId: defaultTeamId || '',
                message: inpMsg.value, signature: strokes
            });
            send.disabled = false;
            if (!res.ok || !res.data || !res.data.ok) {
                status.textContent = (res.data && res.data.error) || 'Gagal menerbitkan surat.';
                return;
            }
            const link = `./wawancara.html?pt_invite=${res.data.inviteCode}`;
            showBannerMsg(`Surat terbit! Kode: ${res.data.inviteCode} (${link})`, false);
            ov.remove();
            await loadData();
            activeTab = 'letters';
            renderDrawer();
        };
        const close = el('button', 'pt-btn', 'Batal'); close.type = 'button'; close.onclick = () => ov.remove();
        row.appendChild(send); row.appendChild(close);
        card.appendChild(row);
        ov.appendChild(card);
        document.body.appendChild(ov);
    }

    async function openInvitePeekModal(code) {
        if (!code) return;
        const res = await apiGet(`/pt-alta/invite/peek?code=${encodeURIComponent(code)}`);
        if (!res.ok || !res.data || !res.data.ok) {
            showBannerMsg((res.data && res.data.error) || 'Surat undangan tidak ditemukan.', true);
            return;
        }
        const l = res.data.letter;
        const auth = readAuth();
        const ov = el('div', 'pt-overlay');
        const card = el('div', 'pt-popup-card');
        card.style.maxWidth = '430px';

        const lh = el('div', 'pt-letterhead');
        const top = el('div', 'pt-letterhead-top');
        top.appendChild(el('div', 'pt-letterhead-co', 'PT SISTEM ALTA'));
        top.appendChild(el('div', 'pt-letterhead-no', `${l.letterNo} · Kode: ${l.inviteCode}`));
        lh.appendChild(top);
        lh.appendChild(el('div', '', `Jabatan: ${l.positionTitle}${l.teamName ? ` · ${l.teamName}` : ''}`));
        lh.appendChild(el('div', '', `Dari: ${l.inviterName} (${l.inviterMemberCode})`));
        const msgEl = el('div', '', `"${l.message}"`); msgEl.style.fontSize = '12px'; msgEl.style.margin = '6px 0';
        lh.appendChild(msgEl);
        const cvA = document.createElement('canvas'); cvA.className = 'pt-sig-preview'; cvA.width = 280; cvA.height = 76;
        renderStrokesToCanvas(cvA, l.inviterSignature, '#0f172a');
        lh.appendChild(el('div', 'pt-letterhead-no', 'Tanda Tangan Pengundang:'));
        lh.appendChild(cvA);
        card.appendChild(lh);

        const status = el('div', 'pt-muted'); status.style.marginTop = '8px';
        if (l.status !== 'SIGNED_BY_INVITER') {
            status.textContent = `Status surat saat ini: ${l.status}`;
            card.appendChild(status);
            const cl = el('button', 'pt-btn', 'Tutup'); cl.type = 'button'; cl.onclick = () => ov.remove();
            const rr = el('div', 'pt-btn-row'); rr.appendChild(cl); card.appendChild(rr);
        } else if (!auth.isVerified) {
            status.textContent = 'Login dengan akun resmi (bukan TAMU LOKAL) untuk menandatangani surat ini.';
            card.appendChild(status);
            const cl = el('button', 'pt-btn', 'Tutup'); cl.type = 'button'; cl.onclick = () => ov.remove();
            const rr = el('div', 'pt-btn-row'); rr.appendChild(cl); card.appendChild(rr);
        } else {
            const sigPad = createSignaturePad('Tanda Tangan Kamu (Pelamar)');
            card.appendChild(sigPad.el);
            card.appendChild(status);
            const rr = el('div', 'pt-btn-row');
            const accBtn = el('button', 'pt-btn pt-btn-ok', '✅ Terima & Tanda Tangani');
            accBtn.type = 'button';
            accBtn.onclick = async () => {
                const strokes = sigPad.getStrokes();
                if (!strokes.length) { status.textContent = 'Goreskan tanda tangan terlebih dahulu.'; return; }
                const r2 = await apiPost('/pt-alta/me/invite-respond', { playerId: auth.playerId, playerSecret: auth.playerSecret, inviteCode: l.inviteCode, decision: 'accept', signature: strokes });
                if (!r2.ok || !r2.data || !r2.data.ok) { status.textContent = (r2.data && r2.data.error) || 'Gagal tanda tangan.'; return; }
                status.textContent = 'Berhasil ditandatangani! Menunggu ACC Bos.';
                setTimeout(() => ov.remove(), 1200);
            };
            const decBtn = el('button', 'pt-btn pt-btn-danger', 'Tolak');
            decBtn.type = 'button';
            decBtn.onclick = async () => {
                await apiPost('/pt-alta/me/invite-respond', { playerId: auth.playerId, playerSecret: auth.playerSecret, inviteCode: l.inviteCode, decision: 'decline' });
                ov.remove();
            };
            const cl = el('button', 'pt-btn', 'Tutup'); cl.type = 'button'; cl.onclick = () => ov.remove();
            rr.appendChild(accBtn); rr.appendChild(decBtn); rr.appendChild(cl);
            card.appendChild(rr);
        }
        ov.appendChild(card);
        document.body.appendChild(ov);
    }

    function openAckModal(letter) {
        const auth = readAuth();
        const ov = el('div', 'pt-overlay');
        const card = el('div', 'pt-popup-card');
        card.appendChild(el('h3', 'pt-popup-title', `Konfirmasi Baca: ${letter.letterNo}`));
        const sigPad = createSignaturePad('Tanda Tangan Telah Membaca');
        card.appendChild(sigPad.el);
        const st = el('div', 'pt-muted'); card.appendChild(st);
        const rr = el('div', 'pt-btn-row');
        const okBtn = el('button', 'pt-btn pt-btn-amber', 'Kirim Tanda Tangan');
        okBtn.type = 'button';
        okBtn.onclick = async () => {
            const strokes = sigPad.getStrokes();
            if (!strokes.length) { st.textContent = 'Tanda tangan wajib diisi.'; return; }
            const r = await apiPost('/pt-alta/me/letter-ack', { playerId: auth.playerId, playerSecret: auth.playerSecret, letterId: letter.id, signature: strokes });
            if (!r.ok || !r.data || !r.data.ok) { st.textContent = (r.data && r.data.error) || 'Gagal kirim.'; return; }
            ov.remove();
            await loadData();
            renderDrawer();
        };
        const cl = el('button', 'pt-btn', 'Batal'); cl.type = 'button'; cl.onclick = () => ov.remove();
        rr.appendChild(okBtn); rr.appendChild(cl); card.appendChild(rr);
        ov.appendChild(card);
        document.body.appendChild(ov);
    }

    async function openDrawer(tabOpt) {
        if (tabOpt) activeTab = tabOpt;
        const ov = ensureDrawer();
        ov.classList.remove('hidden');
        const body = document.getElementById('pt-client-body');
        if (body) { clearEl(body); body.appendChild(el('div', 'pt-card', 'Memuat data PT SISTEM ALTA...')); }
        await loadData();
        renderDrawer();
    }

    // Listen to BroadcastChannel('alta_config_sync') for instant cross-tab recruitment waves
    try {
        if (typeof global.BroadcastChannel === 'function') {
            const bc = new global.BroadcastChannel('alta_config_sync');
            bc.onmessage = (ev) => {
                if (ev && ev.data && ev.data.type === 'PVA_RECRUITMENT' && ev.data.recruitment) {
                    handleRecruitmentSignal(ev.data.recruitment);
                }
            };
        }
    } catch (_) {}

    // Handle deep links on wawancara.html (?pt_invite=CODE or ?pva=ROOM)
    function checkDeepLinks() {
        try {
            const sp = new URLSearchParams(global.location.search || '');
            const invite = sp.get('pt_invite');
            if (invite) {
                setTimeout(() => openInvitePeekModal(invite.trim().toUpperCase()), 450);
            }
            const pvaCode = sp.get('pva');
            if (pvaCode && document.getElementById('ww-room-code-input')) {
                const inp = document.getElementById('ww-room-code-input');
                inp.value = String(pvaCode).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
            }
        } catch (_) {}
    }

    // ======================================================================
    // PART 3 — Clean-Slate Portal Home Controller (index.html)
    // 1 single on-demand fetch to /pt-alta/public/summary (0 extra polling)
    // Non-destructive SISTEM_ALTA_CANON_V6 login/switch account modal
    // ======================================================================
    const FRAME_LABELS = {
        gold_exclusive: 'Frame Emas Eksklusif',
        qa_blue: 'Frame QA Verified',
        neon_sound: 'Frame Neon Sound',
        cardboard_copy: 'Frame Karton Fotokopi'
    };

    function renderPortalMiniProfile() {
        const card = document.getElementById('pt-portal-profile-card');
        if (!card) return;
        const prof = (global.ALTA_PROFILE && typeof global.ALTA_PROFILE.getOrCreateProfile === 'function')
            ? global.ALTA_PROFILE.getOrCreateProfile()
            : { nickname: 'Warga ALTA', memberCode: 'ALTA-0000', roleStatus: 'Pelanggan', avatarId: 'av1', photoDataUrl: '' };

        card.className = 'pt-mini-card' + (prof.frameId ? ` pt-frame-${prof.frameId}` : '');
        clearEl(card);

        const top = el('div', 'pt-mini-top');
        const avBox = el('div', 'pt-mini-avatar');
        if (prof.photoDataUrl) {
            const img = document.createElement('img');
            img.src = prof.photoDataUrl;
            img.alt = 'Foto profil fiktif';
            avBox.appendChild(img);
        } else if (global.ALTA_PROFILE && typeof global.ALTA_PROFILE.createAvatarSvg === 'function') {
            avBox.appendChild(global.ALTA_PROFILE.createAvatarSvg(prof.avatarId || 'av1'));
        }
        top.appendChild(avBox);

        const info = el('div', 'pt-mini-info');
        info.appendChild(el('div', 'pt-mini-name', prof.nickname || 'Warga ALTA'));
        // NEVER expose real playerId/playerSecret — only fictional memberCode!
        info.appendChild(el('div', 'pt-mini-code', `${prof.memberCode || 'ALTA-0000'} · ${prof.companyTitle || prof.roleStatus || 'Pelanggan'}`));

        const badges = el('div', 'pt-mini-badges');
        if (prof.roleStatus === 'Karyawan Tetap' || prof.roleStatus === 'Magang') {
            const roleLabel = prof.roleStatus === 'Karyawan Tetap' ? '🏢 Karyawan' : '📎 Magang';
            badges.appendChild(el('span', 'pt-badge pt-badge-ok', roleLabel));
        }
        if (prof.team) {
            const tTxt = `${prof.team}${prof.isTeamLead ? ' · Ketua Tim' : ''}`;
            badges.appendChild(el('span', 'pt-badge pt-badge-cyan', tTxt));
        }
        if (prof.studioTitle) {
            badges.appendChild(el('span', 'pt-badge pt-badge-amber', `🏅 ${prof.studioTitle}`));
        }
        if (prof.frameId && FRAME_LABELS[prof.frameId]) {
            badges.appendChild(el('span', 'pt-badge', FRAME_LABELS[prof.frameId]));
        }
        if (prof.soundTickets > 0) {
            badges.appendChild(el('span', 'pt-badge pt-badge-ok', `🎵 ${prof.soundTickets} Tiket MP3`));
        }
        if (!badges.childNodes.length) {
            badges.appendChild(el('span', 'pt-badge', prof.roleStatus || 'Pelanggan Studio'));
        }
        info.appendChild(badges);
        top.appendChild(info);
        card.appendChild(top);
        syncPortalPillarForRole();

        const foot = el('div', 'pt-mini-foot');
        const auth = readAuth();
        foot.appendChild(el('span', 'pt-muted', auth.isVerified ? 'Akun terverifikasi siap' : 'Mode Tamu Lokal (aman)'));
        const btnRow = el('div', 'pt-btn-row');
        btnRow.style.marginTop = '0';
        const btnAcc = el('button', 'pt-btn pt-btn-sm', auth.isVerified ? '🔑 Akun' : '🔑 Masuk');
        btnAcc.type = 'button';
        btnAcc.onclick = () => openAccountModal();
        const btnId = el('button', 'pt-btn pt-btn-sm pt-btn-amber', '🪪 Buka ID/CV');
        btnId.type = 'button';
        btnId.onclick = () => {
            if (global.ALTA_PROFILE && typeof global.ALTA_PROFILE.openProfileModal === 'function') {
                global.ALTA_PROFILE.openProfileModal('card');
            }
        };
        btnRow.appendChild(btnAcc);
        btnRow.appendChild(btnId);
        foot.appendChild(btnRow);
        card.appendChild(foot);
    }

    function renderPortalAnnouncement(summary) {
        const box = document.getElementById('pt-portal-target-card');
        if (!box) return;
        clearEl(box);

        const head = el('div', 'pt-card-head');
        head.appendChild(el('span', 'pt-card-title', '📢 Pengumuman & Target Studio Mingguan'));
        const wt = (summary && summary.weeklyTarget) || {
            title: 'Uji Portal Resmi PT SISTEM ALTA v2.13.0',
            desc: 'Coba seluruh pilar portal & laporkan bug lewat QA Bounty.',
            progress: 40,
            rewardLabel: 'Gelar Tester Emas'
        };
        const pct = Math.max(0, Math.min(100, parseInt(wt.progress, 10) || 0));
        head.appendChild(el('span', 'pt-badge pt-badge-amber', `${pct}%`));
        box.appendChild(head);

        if (summary && summary.latestMemo) {
            const m = summary.latestMemo;
            const memoEl = el('div', 'pt-memo-box');
            memoEl.appendChild(el('strong', '', `[${m.tag || 'INFO'}] ${m.title}`));
            const b = el('div', '');
            b.textContent = m.body || '';
            memoEl.appendChild(b);
            if (m.wita) {
                const w = el('div', 'pt-muted', m.wita);
                w.style.fontSize = '10px';
                w.style.marginTop = '3px';
                memoEl.appendChild(w);
            }
            box.appendChild(memoEl);
        }

        box.appendChild(el('div', '', wt.title || 'Target Studio Mingguan'));
        if (wt.desc) box.appendChild(el('div', 'pt-muted', wt.desc));
        const bar = el('div', 'pt-progress');
        const fill = el('div', 'pt-progress-fill');
        fill.style.width = `${pct}%`;
        bar.appendChild(fill);
        box.appendChild(bar);
        if (wt.rewardLabel) {
            box.appendChild(el('div', 'pt-muted', `Reward Komunitas: ${wt.rewardLabel}`));
        }
    }

    function openSimpleInfoModal(title, paragraphs, primaryBtn) {
        const ov = el('div', 'pt-overlay');
        ov.addEventListener('click', (ev) => { if (ev.target === ov) ov.remove(); });
        const card = el('div', 'pt-popup-card');
        card.appendChild(el('div', 'pt-popup-kicker', 'PT SISTEM ALTA'));
        card.appendChild(el('h3', 'pt-popup-title', title));
        (paragraphs || []).forEach(txt => {
            const p = el('p', 'pt-muted', txt);
            p.style.margin = '0 0 8px';
            card.appendChild(p);
        });
        const row = el('div', 'pt-btn-row');
        if (primaryBtn && primaryBtn.label && typeof primaryBtn.onClick === 'function') {
            const b = el('button', 'pt-btn pt-btn-amber', primaryBtn.label);
            b.type = 'button';
            b.onclick = () => { ov.remove(); primaryBtn.onClick(); };
            row.appendChild(b);
        }
        const cl = el('button', 'pt-btn', 'Tutup');
        cl.type = 'button';
        cl.onclick = () => ov.remove();
        row.appendChild(cl);
        card.appendChild(row);
        ov.appendChild(card);
        document.body.appendChild(ov);
    }

    function openAccountModal() {
        const auth = readAuth();
        const ov = el('div', 'pt-overlay');
        ov.addEventListener('click', (ev) => { if (ev.target === ov) ov.remove(); });
        const card = el('div', 'pt-popup-card');
        card.appendChild(el('div', 'pt-popup-kicker', 'AKUN TERISOLASI • SISTEM_ALTA_CANON_V6'));
        card.appendChild(el('h3', 'pt-popup-title', '🔑 Masuk / Ganti Akun Studio'));
        card.appendChild(el('p', 'pt-muted', 'Save game lama, Gold, dan riwayat akun tidak pernah dihapus atau ditimpa. Kredensial tidak ditampilkan di kartu publik.'));

        const inpId = el('input', 'pt-input');
        inpId.placeholder = 'ID Akun (format ALTA-XXXXXX)';
        inpId.value = auth.playerId || '';
        const inpSec = el('input', 'pt-input');
        inpSec.type = 'password';
        inpSec.placeholder = 'Kunci Rahasia Akun (playerSecret)';
        inpSec.value = '';
        const st = el('div', 'pt-muted', auth.isVerified ? 'Status: Sesi terverifikasi aktif di perangkat ini.' : 'Status: Belum masuk (Mode Tamu Lokal).');
        st.style.marginTop = '8px';

        card.appendChild(el('label', 'pt-label', 'ID Akun'));
        card.appendChild(inpId);
        card.appendChild(el('label', 'pt-label', 'Kunci Rahasia (tidak ditampilkan ulang)'));
        card.appendChild(inpSec);
        card.appendChild(st);

        const row = el('div', 'pt-btn-row');
        const saveBtn = el('button', 'pt-btn pt-btn-amber', 'Simpan & Sinkronkan');
        saveBtn.type = 'button';
        saveBtn.onclick = () => {
            const newId = String(inpId.value || '').trim().toUpperCase();
            const newSec = String(inpSec.value || '').trim();
            if (!/^ALTA-[A-Z0-9]{4,12}$/.test(newId)) {
                st.textContent = 'Format ID Akun wajib ALTA-XXXXXX.';
                return;
            }
            if (newSec.length < 6) {
                st.textContent = 'Kunci rahasia minimal 6 karakter.';
                return;
            }
            try {
                let parsed = {};
                const raw = global.localStorage.getItem(SAVE_KEY);
                if (raw) {
                    const tmp = JSON.parse(raw);
                    if (tmp && typeof tmp === 'object') parsed = tmp;
                }
                // Preserve ALL existing save fields non-destructively!
                parsed.accountId = newId;
                parsed.player = (parsed.player && typeof parsed.player === 'object') ? parsed.player : {};
                parsed.player.accountId = newId;
                global.localStorage.setItem(SAVE_KEY, JSON.stringify(parsed));
                global.localStorage.setItem(PLAYER_KEY_STORAGE, newSec);
                lastMe = null;
                if (global.ALTA_PROFILE && typeof global.ALTA_PROFILE.resetInMemoryState === 'function') {
                    global.ALTA_PROFILE.resetInMemoryState();
                }
                renderPortalMiniProfile();
                loadData().then(() => renderPortalMiniProfile()).catch(() => {});
                st.textContent = 'Kredensial disimpan aman tanpa menghapus save lama.';
                setTimeout(() => ov.remove(), 700);
            } catch (_) {
                st.textContent = 'Gagal menyimpan ke localStorage perangkat.';
            }
        };
        const cl = el('button', 'pt-btn', 'Tutup');
        cl.type = 'button';
        cl.onclick = () => ov.remove();
        row.appendChild(saveBtn);
        row.appendChild(cl);
        card.appendChild(row);
        ov.appendChild(card);
        document.body.appendChild(ov);
    }

    async function initPortalHome() {
        const card = document.getElementById('pt-portal-profile-card');
        if (!card) return;

        renderPortalMiniProfile();
        renderPortalAnnouncement(null);

        // Bind Pillar Buttons
        const bind = (id, fn) => {
            const node = document.getElementById(id);
            if (node) node.addEventListener('click', fn);
        };
        bind('pt-pillar-showcase', () => {
            if (global.ALTA_STUDIO && typeof global.ALTA_STUDIO.openShowcaseModal === 'function') {
                global.ALTA_STUDIO.openShowcaseModal('catalog');
            }
        });
        bind('pt-pillar-office', () => openDrawer('home'));
        bind('pt-hdr-sound', () => openSimpleInfoModal('🎧 Sound Studio & Radio MP3', [
            'Layanan request lagu & suasana audio kantor PT SISTEM ALTA.',
            'Karyawan dengan Tiket Prioritas Sound Studio dapat mengajukan lagu favorit lewat Etalase atau pesan studio.'
        ], { label: 'Buka Etalase', onClick: () => global.ALTA_STUDIO && global.ALTA_STUDIO.openShowcaseModal('catalog') }));
        bind('pt-hdr-msg', () => openDrawer('letters'));
        bind('pt-hdr-bug', () => {
            if (global.ALTA_STUDIO && typeof global.ALTA_STUDIO.openShowcaseModal === 'function') {
                global.ALTA_STUDIO.openShowcaseModal('qa');
            }
        });
        bind('pt-ftr-sound', () => openSimpleInfoModal('🎧 Sound Studio / Radio MP3', [
            'Request MP3 studio & antrean audio kantor tetap aktif di backend.',
            'Gunakan menu QA & Saran bila menemukan lagu yang gagal dimuat.'
        ]));
        bind('pt-ftr-coupon', () => openSimpleInfoModal('🎟️ Lisensi & Kupon Studio', [
            'Kupon EMAS, PERAK, dan KAYU tetap terhubung ke ekonomi tertutup 8-kantong (10.000.000 G, drift 0 G).',
            'Buka Etalase Game untuk memeriksa status produk Lisensi & Kupon Studio.'
        ], { label: 'Buka Etalase', onClick: () => global.ALTA_STUDIO && global.ALTA_STUDIO.openShowcaseModal('catalog') }));
        bind('pt-pillar-hrd', (ev) => {
            if (isEmployeeActive()) {
                ev.preventDefault();
                openDrawer('home');
            }
        });
        bind('pt-ftr-drive', () => openSimpleInfoModal('☁️ Backup & Versi Portal', [
            'Backup otomatis Google Drive pribadi (4 jam) & perlindungan save SISTEM_ALTA_CANON_V6 tetap terjaga.',
            'Versi aktif portal: v2.13.0 (alta-pwa-v2.13.0).'
        ], { label: '🔑 Kelola Akun', onClick: openAccountModal }));
        bind('pt-apply-update-btn', () => {
            if (global.ALTA_UPDATER && typeof global.ALTA_UPDATER.applyCleanUpdate === 'function') {
                global.ALTA_UPDATER.applyCleanUpdate();
            } else {
                global.location.reload();
            }
        });

        // Hide static update banner if remote version is empty / '-'
        const staticBanner = document.getElementById('alta-ui-update-banner');
        const staticVerEl = document.getElementById('alta-ui-remote-ver');
        if (staticBanner) {
            const rv = String(staticVerEl ? staticVerEl.textContent : '').trim();
            if (!rv || rv === '-' || !/^v?\d+\.\d+\.\d+/.test(rv)) {
                staticBanner.classList.add('hidden');
            }
        }

        // ONE single on-demand fetch to load Pengumuman + Target Studio Mingguan + Recruitment check (ZERO polling)
        try {
            const res = await apiGet('/pt-alta/public/summary?t=' + Date.now());
            if (res.ok && res.data && res.data.ok) {
                lastPublic = res.data;
                renderPortalAnnouncement(res.data);
                const onlineEl = document.getElementById('pt-online-count');
                if (onlineEl) {
                    const cnt = Math.max(0, parseInt(res.data.employeeCount, 10) || 0);
                    onlineEl.textContent = cnt > 0 ? `${cnt} Staf Live` : 'ONLINE';
                }
                if (res.data.recruitment && res.data.recruitment.active) {
                    handleRecruitmentSignal(res.data.recruitment);
                }
            }
        } catch (_) {}

        // If verified account, do one on-demand /pt-alta/me check so active employees sync immediately
        const authCheck = readAuth();
        if (authCheck.isVerified) {
            try {
                const me = await apiPost('/pt-alta/me', { playerId: authCheck.playerId, playerSecret: authCheck.playerSecret });
                if (me.ok && me.data && me.data.ok) {
                    lastMe = me.data;
                    syncToProfileCard(lastMe);
                    renderPortalMiniProfile();
                }
            } catch (_) {}
        }

        // Refresh mini-card if user edits KTP/CV modal
        document.addEventListener('click', (ev) => {
            if (ev.target && ev.target.closest && ev.target.closest('#alta-profile-modal')) {
                setTimeout(renderPortalMiniProfile, 250);
            }
        });
    }

    global.ALTA_PT_CLIENT = {
        loadData,
        openDrawer,
        isEmployeeActive,
        syncPortalPillarForRole,
        handleRecruitmentSignal,
        openInvitePeekModal,
        renderStrokesToCanvas,
        createSignaturePad,
        checkDeepLinks,
        initPortalHome,
        renderPortalMiniProfile,
        openAccountModal
    };

    if (typeof document !== 'undefined') {
        const boot = () => {
            const btn = document.getElementById('ww-btn-pt');
            if (btn) btn.addEventListener('click', () => openDrawer('home'));
            checkDeepLinks();
            initPortalHome();
        };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
        else boot();
    }
})(window);
