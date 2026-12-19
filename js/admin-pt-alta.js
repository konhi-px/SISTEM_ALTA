/* ==========================================================================
   PT SISTEM ALTA — Wave 2 Admin Console Module (IT Console 6th Tab: Perusahaan)
   100% textContent (anti-XSS), TANPA auto-deduct / TANPA auto-payroll:
   seluruh pembayaran masuk PENDING lalu dicairkan lewat konfirmasi 2-langkah
   + verifikasi ulang sesi Admin 3-lapis (webauthn_es256) di worker.js.
   ========================================================================== */
(function (global) {
    'use strict';

    const API_BASE = 'https://alta-social-backend.opguwehmc.workers.dev';
    let state = null;
    let ledgerState = null;
    let ledgerFilter = 'ALL';
    let activeTab = 'recruit';
    let empTeamFilter = '';
    let walletChoice = 'vault';
    const FRAME_OPTIONS = [
        ['', 'Tanpa Frame'],
        ['gold_exclusive', 'Emas Eksklusif'],
        ['qa_blue', 'Biru QA Verified'],
        ['neon_sound', 'Neon Sound Studio'],
        ['cardboard_copy', 'Karton Fotokopi']
    ];
    const TITLE_OPTIONS = [
        ['', 'Tanpa Gelar Studio'],
        ['Tester Emas', 'Tester Emas'],
        ['Kepala Fotokopi', 'Kepala Fotokopi'],
        ['Tangan Kanan Bos', 'Tangan Kanan Bos'],
        ['Legend Ordal', 'Legend Ordal'],
        ['Pahlawan Lembur', 'Pahlawan Lembur']
    ];

    function el(tag, cls, text) {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text !== undefined && text !== null) n.textContent = String(text);
        return n;
    }

    function clearEl(n) {
        while (n && n.firstChild) n.removeChild(n.firstChild);
    }

    function toast(msg, isErr) {
        if (global.ALTA_ADMIN_SHELL && typeof global.ALTA_ADMIN_SHELL.showToast === 'function') {
            global.ALTA_ADMIN_SHELL.showToast(msg, isErr);
        }
    }

    function confirm2Step(title, detail, onYes) {
        if (global.ALTA_ADMIN_SHELL && typeof global.ALTA_ADMIN_SHELL.openConfirmDanger === 'function') {
            global.ALTA_ADMIN_SHELL.openConfirmDanger(title, detail, onYes);
        }
    }

    function getHeaders() {
        const h = { 'Content-Type': 'application/json' };
        try {
            const tk = (typeof global.adminToken === 'string' && global.adminToken)
                || (global.sessionStorage && global.sessionStorage.getItem('ALTA_ADMIN_SESSION_TOKEN'))
                || '';
            if (tk) h.Authorization = `Bearer ${tk}`;
        } catch (_) {}
        return h;
    }

    async function apiGet(path) {
        const res = await fetch(`${API_BASE}${path}`, { headers: getHeaders(), credentials: 'include', cache: 'no-store' });
        const data = await res.json().catch(() => null);
        return { ok: res.ok, status: res.status, data };
    }

    async function apiPost(path, body) {
        const res = await fetch(`${API_BASE}${path}`, {
            method: 'POST',
            headers: getHeaders(),
            credentials: 'include',
            body: JSON.stringify(body || {})
        });
        const data = await res.json().catch(() => null);
        return { ok: res.ok, status: res.status, data };
    }

    function drawStrokes(canvas, strokes) {
        if (!canvas || !canvas.getContext) return;
        const ctx = canvas.getContext('2d');
        const w = canvas.width || 240;
        const h = canvas.height || 72;
        ctx.clearRect(0, 0, w, h);
        if (!Array.isArray(strokes) || !strokes.length) return;
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        strokes.forEach(s => {
            if (!Array.isArray(s) || s.length < 2) return;
            ctx.beginPath();
            s.forEach((pt, i) => {
                const x = (Array.isArray(pt) ? Number(pt[0]) : Number(pt && pt.x)) * w;
                const y = (Array.isArray(pt) ? Number(pt[1]) : Number(pt && pt.y)) * h;
                if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            });
            ctx.stroke();
        });
    }

    function broadcastRecruitment(rec) {
        try {
            if (typeof global.BroadcastChannel === 'function') {
                const bc = new global.BroadcastChannel('alta_config_sync');
                bc.postMessage({ type: 'PVA_RECRUITMENT', recruitment: rec });
                bc.close();
            }
        } catch (_) {}
    }

    const ADM_TABS = [
        { id: 'recruit', label: '📢 Rekrutmen & Org' },
        { id: 'employees', label: '👥 Karyawan' },
        { id: 'shifts', label: '🕒 Shift & Lembur' },
        { id: 'missions', label: '🎯 Misi & Proyek' },
        { id: 'meetings', label: '📅 Rapat & Kalender' },
        { id: 'sop', label: '📘 SOP' },
        { id: 'assets', label: '💻 Inventaris' },
        { id: 'letters', label: '✍️ Surat & ACC' },
        { id: 'ops', label: '⏰ Absen/Izin/Vote' },
        { id: 'payroll', label: '💰 Payroll Manual' },
        { id: 'audit', label: '🧾 Audit & Backup' }
    ];

    async function refreshAll() {
        const root = document.getElementById('it-pt-alta-root');
        if (!root) return;
        const [res, ledRes] = await Promise.all([
            apiGet('/pt-alta/admin/dashboard'),
            apiGet('/pt-alta/admin/ledger')
        ]);
        if (!res.ok || !res.data || !res.data.ok) {
            clearEl(root);
            const c = el('div', 'it-card');
            c.appendChild(el('div', 'muted', (res.data && res.data.error) || 'Login 3-lapis untuk memuat konsol PT SISTEM ALTA.'));
            root.appendChild(c);
            return;
        }
        state = res.data;
        if (ledRes.ok && ledRes.data && ledRes.data.ok) ledgerState = ledRes.data;
        updateNavBadge();
        render();
    }

    function getSummaryCounts() {
        if (!state) return { pendingPay: 0, readyAcc: 0, pendingReq: 0, pendingOt: 0, openDmg: 0, empActive: 0, totalPending: 0 };
        const pendingPay = (state.payroll || []).filter(s => s && s.status === 'PENDING').length;
        const readyAcc = (state.letters || []).filter(l => l && l.type === 'REKRUT_SURAT' && l.status === 'READY_FOR_ACC').length;
        const pendingReq = (state.requests || []).filter(r => r && r.status === 'PENDING').length;
        const pendingOt = (state.overtime || []).filter(o => o && o.status === 'PENDING').length;
        const openDmg = (state.assets || []).reduce((sum, a) => {
            const list = (a && Array.isArray(a.damageReports)) ? a.damageReports : [];
            return sum + list.filter(r => r && r.status === 'OPEN').length;
        }, 0);
        const empActive = (state.employees || []).filter(e => e && e.status === 'active').length;
        return { pendingPay, readyAcc, pendingReq, pendingOt, openDmg, empActive, totalPending: pendingPay + readyAcc + pendingReq + pendingOt + openDmg };
    }

    function updateNavBadge() {
        if (!state || !global.ALTA_ADMIN_SHELL) return;
        const c = getSummaryCounts();
        if (typeof global.ALTA_ADMIN_SHELL.setBadgeCount === 'function') {
            global.ALTA_ADMIN_SHELL.setBadgeCount('company', c.totalPending);
            global.ALTA_ADMIN_SHELL.setBadgeCount('payroll', c.pendingPay);
            global.ALTA_ADMIN_SHELL.setBadgeCount('rekrutmen', c.readyAcc);
            global.ALTA_ADMIN_SHELL.setBadgeCount('operasional', c.pendingReq + c.pendingOt + c.openDmg);
        }
        if (typeof global.ALTA_ADMIN_SHELL.updateHomeMetrics === 'function') {
            global.ALTA_ADMIN_SHELL.updateHomeMetrics(c);
        }
    }

    function openSection(tabId) {
        if (tabId && ADM_TABS.some(t => t.id === tabId)) {
            activeTab = tabId;
        }
        if (state) render();
        return refreshAll();
    }

    function render() {
        const root = document.getElementById('it-pt-alta-root');
        if (!root || !state) return;
        clearEl(root);

        // Tabs bar
        const tabs = el('div', 'pt-adm-tabs');
        ADM_TABS.forEach(t => {
            const b = el('button', `pt-tab-btn${t.id === activeTab ? ' is-active' : ''}`, t.label);
            b.type = 'button';
            b.onclick = () => { activeTab = t.id; render(); };
            tabs.appendChild(b);
        });
        root.appendChild(tabs);

        const body = el('div', '');
        root.appendChild(body);

        if (activeTab === 'recruit') renderRecruitAndOrg(body);
        else if (activeTab === 'employees') renderEmployees(body);
        else if (activeTab === 'shifts') renderShiftsAndOvertime(body);
        else if (activeTab === 'missions') renderMissionsAndProjects(body);
        else if (activeTab === 'meetings') renderMeetingsAndHolidays(body);
        else if (activeTab === 'sop') renderSopAdmin(body);
        else if (activeTab === 'assets') renderAssetsAdmin(body);
        else if (activeTab === 'letters') renderLettersAndAcc(body);
        else if (activeTab === 'ops') renderOpsAndVote(body);
        else if (activeTab === 'payroll') renderPayroll(body);
        else if (activeTab === 'audit') renderAuditAndBackup(body);
    }

    // ---------- 1. REKRUTMEN PvA + JABATAN + TIM + ORG CHART ----------
    function renderRecruitAndOrg(box) {
        const rec = (state.meta && state.meta.recruitment) || {};
        const isLive = Boolean(rec.active && (rec.expiresAt || 0) > Date.now());
        const rCard = el('div', 'it-card');
        const rh = el('div', 'it-card-head');
        rh.appendChild(el('span', 'it-card-title', '📢 Buka Rekrutmen PT SISTEM ALTA (Jadi HRD)'));
        rh.appendChild(el('span', `pt-badge ${isLive ? 'pt-badge-ok' : ''}`, isLive ? `LIVE · ${rec.waveId}` : 'TUTUP'));
        rCard.appendChild(rh);

        const inpPos = el('input', 'pt-input'); inpPos.value = rec.positionTitle || 'Staff QA'; inpPos.maxLength = 30;
        const selTeam = el('select', 'pt-select');
        (state.teams || []).forEach(t => {
            const o = document.createElement('option'); o.value = t.id; o.textContent = t.name;
            if (t.id === rec.teamId) o.selected = true;
            selTeam.appendChild(o);
        });
        const inpSal = el('input', 'pt-input'); inpSal.type = 'number'; inpSal.min = '0'; inpSal.value = String(rec.salaryOfferGold || 0);
        const inpRoom = el('input', 'pt-input'); inpRoom.maxLength = 4; inpRoom.placeholder = 'Kode Room PvA (4 char)'; inpRoom.value = rec.roomCode || '';
        const inpNote = el('input', 'pt-input'); inpNote.maxLength = 120; inpNote.placeholder = 'Catatan Bos untuk pelamar...'; inpNote.value = rec.bossNote || '';

        const g = el('div', 'pt-grid-2');
        const d1 = el('div'); d1.appendChild(el('label', 'pt-label', 'Nama Jabatan')); d1.appendChild(inpPos);
        const d2 = el('div'); d2.appendChild(el('label', 'pt-label', 'Tim / Divisi')); d2.appendChild(selTeam);
        const d3 = el('div'); d3.appendChild(el('label', 'pt-label', 'Tawaran Gaji (default 0 G)')); d3.appendChild(inpSal);
        const d4 = el('div'); d4.appendChild(el('label', 'pt-label', 'Kode Room PvA')); d4.appendChild(inpRoom);
        g.appendChild(d1); g.appendChild(d2); g.appendChild(d3); g.appendChild(d4);
        rCard.appendChild(g);
        rCard.appendChild(el('label', 'pt-label', 'Catatan Bos')); rCard.appendChild(inpNote);

        const row = el('div', 'pt-btn-row');
        const openBtn = el('button', 'pt-btn pt-btn-amber', '🚀 Buka Gelombang Rekrutmen (20 mnt)');
        openBtn.type = 'button';
        openBtn.onclick = async () => {
            const res = await apiPost('/pt-alta/admin/recruitment', {
                active: true, positionTitle: inpPos.value, teamId: selTeam.value,
                salaryOfferGold: Number(inpSal.value) || 0, roomCode: inpRoom.value,
                bossNote: inpNote.value, autoHireAccepted: true
            });
            if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal buka rekrutmen.', true);
            broadcastRecruitment(res.data.recruitment);
            toast('Rekrutmen dibuka! Popup dikirim lewat heartbeat & BroadcastChannel.', false);
            refreshAll();
        };
        const closeBtn = el('button', 'pt-btn pt-btn-danger', 'Tutup Rekrutmen');
        closeBtn.type = 'button';
        closeBtn.onclick = async () => {
            const res = await apiPost('/pt-alta/admin/recruitment', { active: false });
            if (res.ok && res.data && res.data.ok) { toast('Rekrutmen ditutup.', false); refreshAll(); }
        };
        row.appendChild(openBtn); row.appendChild(closeBtn);
        rCard.appendChild(row);
        box.appendChild(rCard);

        // CRUD Jabatan Kustom (max 20)
        const jCard = el('div', 'it-card');
        jCard.appendChild(el('div', 'it-card-title', `🏷️ Atur Jabatan Kustom (${(state.jobs || []).length}/20)`));
        const jg = el('div', 'pt-grid-2');
        const jName = el('input', 'pt-input'); jName.placeholder = 'Nama Jabatan'; jName.maxLength = 30;
        const jLvl = el('input', 'pt-input'); jLvl.type = 'number'; jLvl.min = '1'; jLvl.max = '6'; jLvl.value = '2';
        const jSal = el('input', 'pt-input'); jSal.type = 'number'; jSal.min = '0'; jSal.value = '0';
        const jIcon = el('input', 'pt-input'); jIcon.maxLength = 4; jIcon.value = '🛠️';
        jg.appendChild(jName); jg.appendChild(jLvl); jg.appendChild(jSal); jg.appendChild(jIcon);
        jCard.appendChild(jg);
        const jAdd = el('button', 'pt-btn pt-btn-ok pt-btn-sm', '+ Simpan Jabatan'); jAdd.type = 'button'; jAdd.style.marginTop = '8px';
        jAdd.onclick = async () => {
            const res = await apiPost('/pt-alta/admin/jobs', { name: jName.value, level: Number(jLvl.value) || 2, defaultSalaryGold: Number(jSal.value) || 0, badgeIcon: jIcon.value });
            if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal simpan jabatan.', true);
            toast('Jabatan disimpan.', false); refreshAll();
        };
        jCard.appendChild(jAdd);
        (state.jobs || []).slice().sort((a, b) => b.level - a.level).forEach(j => {
            const r = el('div', 'pt-org-member');
            r.style.marginTop = '6px';
            r.appendChild(el('span', '', `${j.badgeIcon} ${j.name} (Lv.${j.level} · Ref ${j.defaultSalaryGold} G)`));
            const del = el('button', 'pt-btn pt-btn-danger pt-btn-sm', 'Hapus'); del.type = 'button';
            del.onclick = async () => {
                await apiPost('/pt-alta/admin/jobs', { action: 'delete', id: j.id });
                refreshAll();
            };
            r.appendChild(del);
            jCard.appendChild(r);
        });
        box.appendChild(jCard);

        // CRUD Tim + Org Chart (max 15)
        const tCard = el('div', 'it-card');
        tCard.appendChild(el('div', 'it-card-title', `👥 Buat Tim & Org Chart (${(state.teams || []).length}/15)`));
        const tg = el('div', 'pt-grid-2');
        const tName = el('input', 'pt-input'); tName.placeholder = 'Nama Tim'; tName.maxLength = 30;
        const tDesc = el('input', 'pt-input'); tDesc.placeholder = 'Deskripsi singkat'; tDesc.maxLength = 80;
        const tColor = el('input', 'pt-input'); tColor.value = '#38bdf8'; tColor.placeholder = '#38bdf8';
        tg.appendChild(tName); tg.appendChild(tDesc); tg.appendChild(tColor);
        tCard.appendChild(tg);
        const tAdd = el('button', 'pt-btn pt-btn-ok pt-btn-sm', '+ Simpan Tim'); tAdd.type = 'button'; tAdd.style.marginTop = '8px';
        tAdd.onclick = async () => {
            const res = await apiPost('/pt-alta/admin/teams', { name: tName.value, description: tDesc.value, colorTag: tColor.value });
            if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal simpan tim.', true);
            toast('Tim disimpan.', false); refreshAll();
        };
        tCard.appendChild(tAdd);

        const org = el('div', 'pt-org-grid');
        org.style.marginTop = '10px';
        (state.teams || []).forEach(t => {
            const tc = el('div', 'pt-org-team');
            tc.style.borderTopColor = t.colorTag || '#38bdf8';
            tc.appendChild(el('div', 'pt-org-team-name', `${t.name} (${(t.members || []).length})`));
            if (t.description) tc.appendChild(el('div', 'pt-muted', t.description));
            const leadSel = el('select', 'pt-select'); leadSel.style.marginTop = '6px';
            const opt0 = document.createElement('option'); opt0.value = ''; opt0.textContent = '-- Pilih Ketua Tim --'; leadSel.appendChild(opt0);
            (state.employees || []).filter(e => e.status === 'active' && e.teamId === t.id).forEach(m => {
                const o = document.createElement('option'); o.value = m.memberCode; o.textContent = `${m.nickname} (${m.memberCode})`;
                if (m.memberCode === t.leadMemberCode) o.selected = true;
                leadSel.appendChild(o);
            });
            leadSel.onchange = async () => {
                await apiPost('/pt-alta/admin/teams', { action: 'set_lead', teamId: t.id, leadMemberCode: leadSel.value });
                toast('Ketua tim diperbarui.', false); refreshAll();
            };
            tc.appendChild(leadSel);
            (t.members || []).forEach(mc => {
                const emp = (state.employees || []).find(e => e.memberCode === mc);
                tc.appendChild(el('div', 'pt-org-member', `${mc === t.leadMemberCode ? '⭐ ' : ''}${emp ? emp.nickname : mc}`));
            });
            org.appendChild(tc);
        });
        tCard.appendChild(org);
        box.appendChild(tCard);
    }

    // ---------- 2. DATA KARYAWAN & AKSI HR ----------
    function renderEmployees(box) {
        const hireCard = el('div', 'it-card');
        hireCard.appendChild(el('div', 'it-card-title', '➕ Rekrut Manual (Akun Terverifikasi ALTA-XXXXXX)'));
        const hg = el('div', 'pt-grid-2');
        const hId = el('input', 'pt-input'); hId.placeholder = 'ID Akun (ALTA-XXXXXX)';
        const hTitle = el('input', 'pt-input'); hTitle.placeholder = 'Jabatan (mis. Staff QA)';
        const hTeam = el('select', 'pt-select');
        (state.teams || []).forEach(t => { const o = document.createElement('option'); o.value = t.id; o.textContent = t.name; hTeam.appendChild(o); });
        const hSal = el('input', 'pt-input'); hSal.type = 'number'; hSal.min = '0'; hSal.value = '0';
        hg.appendChild(hId); hg.appendChild(hTitle); hg.appendChild(hTeam); hg.appendChild(hSal);
        hireCard.appendChild(hg);
        const hBtn = el('button', 'pt-btn pt-btn-amber pt-btn-sm', 'Rekrut ke Roster'); hBtn.type = 'button'; hBtn.style.marginTop = '8px';
        hBtn.onclick = async () => {
            const res = await apiPost('/pt-alta/admin/employee/hire', { accountId: hId.value.trim(), companyTitle: hTitle.value, teamId: hTeam.value, salaryGold: Number(hSal.value) || 0, hireSource: 'MANUAL' });
            if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal merekrut.', true);
            toast('Karyawan berhasil direkrut & disinkronkan ke KTP/CV.', false); refreshAll();
        };
        hireCard.appendChild(hBtn);
        box.appendChild(hireCard);

        // Filter by team
        const fRow = el('div', 'pt-adm-filter-row');
        const allBtn = el('button', `pt-btn pt-btn-sm${empTeamFilter === '' ? ' pt-btn-amber' : ''}`, `Semua (${(state.employees || []).filter(e => e.status === 'active').length})`);
        allBtn.type = 'button'; allBtn.onclick = () => { empTeamFilter = ''; render(); };
        fRow.appendChild(allBtn);
        (state.teams || []).forEach(t => {
            const b = el('button', `pt-btn pt-btn-sm${empTeamFilter === t.id ? ' pt-btn-amber' : ''}`, t.name);
            b.type = 'button'; b.onclick = () => { empTeamFilter = t.id; render(); };
            fRow.appendChild(b);
        });
        box.appendChild(fRow);

        const list = (state.employees || []).filter(e => !empTeamFilter || e.teamId === empTeamFilter);
        if (!list.length) box.appendChild(el('div', 'it-card', 'Belum ada karyawan di filter ini.'));
        list.forEach(e => {
            const c = el('div', 'pt-adm-emp-card');
            const h = el('div', 'pt-card-head');
            h.appendChild(el('span', 'pt-card-title', `${e.nickname} (${e.memberCode})`));
            h.appendChild(el('span', `pt-badge ${e.status === 'active' ? 'pt-badge-ok' : 'pt-badge-err'}`, e.status === 'active' ? e.roleStatus : 'NONAKTIF'));
            c.appendChild(h);
            c.appendChild(el('div', 'pt-muted', `${e.companyTitle} · Gaji Ref: ${e.salaryGold || 0} G · KPI: ${e.kpiScore || 0} · SP: ${e.spCount || 0} · Sumber: ${e.hireSource || '-'}`));
            const row = el('div', 'pt-btn-row');
            const acts = [
                ['⬆️ Promosi', 'promote', 'pt-btn-ok'],
                ['⬇️ Demosi', 'demote', ''],
                ['🏆 Terbaik', 'best_employee', 'pt-btn-amber'],
                ['👏 Pujian', 'praise', ''],
                ['⚠️ SP1', 'sp', 'pt-btn-danger'],
                ['💵 Slip Gaji', 'queue_salary', 'pt-btn-amber']
            ];
            acts.forEach(([lbl, actName, cls]) => {
                const b = el('button', `pt-btn pt-btn-sm ${cls}`, lbl); b.type = 'button';
                b.onclick = async () => {
                    const res = await apiPost('/pt-alta/admin/employee/action', { memberCode: e.memberCode, action: actName, spLevel: 'SP1', walletSource: walletChoice });
                    if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Aksi gagal.', true);
                    toast(res.data.message || 'Berhasil.', false); refreshAll();
                };
                row.appendChild(b);
            });
            const selMv = el('select', 'pt-select'); selMv.style.maxWidth = '170px';
            (state.teams || []).forEach(t => {
                const o = document.createElement('option'); o.value = t.id; o.textContent = `Pindah: ${t.name}`;
                if (t.id === e.teamId) o.selected = true; selMv.appendChild(o);
            });
            selMv.onchange = async () => {
                await apiPost('/pt-alta/admin/employee/action', { memberCode: e.memberCode, action: 'move_team', teamId: selMv.value });
                toast('Anggota dipindahkan tim.', false); refreshAll();
            };
            row.appendChild(selMv);
            if (e.status === 'active') {
                const phk = el('button', 'pt-btn pt-btn-sm pt-btn-danger', 'PHK'); phk.type = 'button';
                phk.onclick = () => confirm2Step(`PHK ${e.nickname}?`, 'Status akan dinonaktifkan dan SK PHK diterbitkan.', async () => {
                    const res = await apiPost('/pt-alta/admin/employee/action', { memberCode: e.memberCode, action: 'phk', reason: 'Keputusan manajemen PT SISTEM ALTA.' });
                    if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal PHK.', true);
                    toast(res.data.message, false); refreshAll();
                });
                row.appendChild(phk);
            }
            c.appendChild(row);

            // Kontrak Masa Percobaan (Magang) — Evaluasi
            if (e.status === 'active' && e.roleStatus === 'Magang') {
                const endMs = Number(e.probationEndAt) || 0;
                const daysLeft = endMs > 0 ? Math.ceil((endMs - Date.now()) / 86400000) : 7;
                const targetM = parseInt(e.probationTargetMissions, 10) || 3;
                const prBox = el('div', 'it-danger-zone');
                prBox.style.marginTop = '8px';
                const prHead = el('div', 'pt-card-head');
                prHead.appendChild(el('span', 'pt-badge pt-badge-amber', `⏰ Evaluasi Magang · Sisa ${daysLeft <= 0 ? 'Jatuh Tempo' : `${daysLeft} hari`}`));
                prHead.appendChild(el('span', 'pt-muted', `Misi: ${e.missionsDone || 0}/${targetM}`));
                prBox.appendChild(prHead);
                const prRow = el('div', 'pt-btn-row');
                const btnProm = el('button', 'pt-btn pt-btn-sm pt-btn-ok', 'Angkat Tetap'); btnProm.type = 'button';
                btnProm.onclick = async () => {
                    const res = await apiPost('/pt-alta/admin/employee/action', { memberCode: e.memberCode, action: 'probation_promote' });
                    if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal mengangkat.', true);
                    toast(res.data.message, false); refreshAll();
                };
                const btnExt = el('button', 'pt-btn pt-btn-sm', 'Perpanjang +7 Hari'); btnExt.type = 'button';
                btnExt.onclick = async () => {
                    const res = await apiPost('/pt-alta/admin/employee/action', { memberCode: e.memberCode, action: 'probation_extend' });
                    if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal memperpanjang.', true);
                    toast(res.data.message, false); refreshAll();
                };
                const btnEnd = el('button', 'pt-btn pt-btn-sm pt-btn-danger', 'Akhiri Kontrak'); btnEnd.type = 'button';
                btnEnd.onclick = () => confirm2Step(`Akhiri kontrak magang ${e.nickname}?`, 'Status akan dinonaktifkan & surat akhir kontrak diterbitkan.', async () => {
                    const res = await apiPost('/pt-alta/admin/employee/action', { memberCode: e.memberCode, action: 'probation_end', reason: 'Masa percobaan berakhir.' });
                    if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal mengakhiri.', true);
                    toast(res.data.message, false); refreshAll();
                });
                prRow.appendChild(btnProm); prRow.appendChild(btnExt); prRow.appendChild(btnEnd);
                prBox.appendChild(prRow);
                c.appendChild(prBox);
            }

            // Hadiah Non-Gold (Penyelamat Brankas)
            if (e.status === 'active') {
                const perkBox = el('div', 'pt-card');
                perkBox.style.marginTop = '8px';
                perkBox.appendChild(el('div', 'pt-muted', '🎁 Hadiah Non-Gold (Penyelamat Brankas — 0 G)'));
                const pGrid = el('div', 'pt-grid-2');
                pGrid.style.marginTop = '6px';
                const fSel = el('select', 'pt-select');
                FRAME_OPTIONS.forEach(([v, lbl]) => {
                    const o = document.createElement('option'); o.value = v; o.textContent = lbl;
                    if (v === (e.frameId || '')) o.selected = true;
                    fSel.appendChild(o);
                });
                const tSel = el('select', 'pt-select');
                TITLE_OPTIONS.forEach(([v, lbl]) => {
                    const o = document.createElement('option'); o.value = v; o.textContent = lbl;
                    if (v === (e.studioTitle || '')) o.selected = true;
                    tSel.appendChild(o);
                });
                pGrid.appendChild(fSel); pGrid.appendChild(tSel);
                perkBox.appendChild(pGrid);
                const tkRow = el('div', 'pt-btn-row');
                const tkSel = el('select', 'pt-select'); tkSel.style.maxWidth = '175px';
                [0, 1, 2, 3].forEach(n => {
                    const o = document.createElement('option'); o.value = String(n); o.textContent = `Tiket Sound Studio: ${n}`;
                    if (n === (parseInt(e.soundTickets, 10) || 0)) o.selected = true;
                    tkSel.appendChild(o);
                });
                const savePerk = el('button', 'pt-btn pt-btn-sm pt-btn-ok', 'Simpan Hadiah'); savePerk.type = 'button';
                savePerk.onclick = async () => {
                    const res = await apiPost('/pt-alta/admin/employee/action', {
                        memberCode: e.memberCode,
                        action: 'grant_perk',
                        frameId: fSel.value,
                        studioTitle: tSel.value,
                        soundTickets: parseInt(tkSel.value, 10) || 0
                    });
                    if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal simpan hadiah.', true);
                    toast('Hadiah non-gold diperbarui & disinkronkan ke KTP/CV.', false);
                    refreshAll();
                };
                tkRow.appendChild(tkSel); tkRow.appendChild(savePerk);
                perkBox.appendChild(tkRow);
                c.appendChild(perkBox);
            }

            box.appendChild(c);
        });
    }

    // ---------- 3. MISI & PROYEK (TERMASUK REKRUT_SURAT) ----------
    function renderMissionsAndProjects(box) {
        const mc = el('div', 'it-card');
        mc.appendChild(el('div', 'it-card-title', '🎯 Buat Misi Bos (Maks 30 aktif, default 0 G)'));
        const mTitle = el('input', 'pt-input'); mTitle.placeholder = 'Judul Misi';
        const mInst = el('textarea', 'pt-textarea'); mInst.placeholder = 'Instruksi misi...';
        const mGold = el('input', 'pt-input'); mGold.type = 'number'; mGold.min = '0'; mGold.value = '0';
        mc.appendChild(mTitle); mc.appendChild(mInst); mc.appendChild(el('label', 'pt-label', 'Hadiah Gold (PENDING)')); mc.appendChild(mGold);
        const mSave = el('button', 'pt-btn pt-btn-amber pt-btn-sm', '+ Simpan Misi'); mSave.type = 'button'; mSave.style.marginTop = '8px';
        mSave.onclick = async () => {
            const res = await apiPost('/pt-alta/admin/mission', { title: mTitle.value, instruction: mInst.value, rewardGold: Number(mGold.value) || 0, targetType: 'all' });
            if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal simpan misi.', true);
            toast('Misi diterbitkan.', false); refreshAll();
        };
        mc.appendChild(mSave);
        box.appendChild(mc);

        (state.missions || []).forEach(m => {
            const c = el('div', 'pt-adm-emp-card');
            c.appendChild(el('div', 'pt-card-title', `${m.title} (${m.rewardGold || 0} G)`));
            c.appendChild(el('div', 'pt-muted', m.instruction));
            (m.submissions || []).forEach(s => {
                const sr = el('div', 'pt-org-member');
                sr.appendChild(el('span', '', `${s.nickname}: "${s.report}" [${s.status}]`));
                if (s.status === 'PENDING') {
                    const br = el('div', 'pt-btn-row');
                    const okB = el('button', 'pt-btn pt-btn-ok pt-btn-sm', 'Setujui'); okB.type = 'button';
                    okB.onclick = async () => {
                        await apiPost('/pt-alta/admin/mission', { action: 'review', missionId: m.id, memberCode: s.memberCode, decision: 'APPROVED', walletSource: walletChoice });
                        toast('Laporan disetujui (hadiah masuk PENDING bila > 0 G).', false); refreshAll();
                    };
                    const rvB = el('button', 'pt-btn pt-btn-sm', 'Revisi'); rvB.type = 'button';
                    rvB.onclick = async () => {
                        await apiPost('/pt-alta/admin/mission', { action: 'review', missionId: m.id, memberCode: s.memberCode, decision: 'REVISION' });
                        refreshAll();
                    };
                    br.appendChild(okB); br.appendChild(rvB);
                    c.appendChild(br);
                }
                c.appendChild(sr);
            });
            box.appendChild(c);
        });

        // Proyek & REKRUT_SURAT
        const pc = el('div', 'it-card');
        pc.appendChild(el('div', 'it-card-title', '📦 Buat Proyek / Proyek REKRUT_SURAT (Maks 20 aktif)'));
        const pTitle = el('input', 'pt-input'); pTitle.placeholder = 'Judul Proyek';
        const pType = el('select', 'pt-select');
        [['PROJECT', 'Proyek Reguler'], ['REKRUT_SURAT', 'REKRUT_SURAT (2 Tanda Tangan)']].forEach(([v, l]) => {
            const o = document.createElement('option'); o.value = v; o.textContent = l; pType.appendChild(o);
        });
        const pDesc = el('input', 'pt-input'); pDesc.placeholder = 'Deskripsi singkat';
        const pPool = el('input', 'pt-input'); pPool.type = 'number'; pPool.min = '0'; pPool.value = '0';
        const pInvB = el('input', 'pt-input'); pInvB.type = 'number'; pInvB.min = '0'; pInvB.value = '0';
        const pNewB = el('input', 'pt-input'); pNewB.type = 'number'; pNewB.min = '0'; pNewB.value = '0';
        const pTarget = el('input', 'pt-input'); pTarget.type = 'number'; pTarget.min = '0'; pTarget.value = '5';
        const pg = el('div', 'pt-grid-2');
        pg.appendChild(pTitle); pg.appendChild(pType);
        pc.appendChild(pg);
        pc.appendChild(el('label', 'pt-label', 'Deskripsi')); pc.appendChild(pDesc);
        const pg2 = el('div', 'pt-grid-2');
        const a1 = el('div'); a1.appendChild(el('label', 'pt-label', 'Bonus Pool Proyek (G)')); a1.appendChild(pPool);
        const a2 = el('div'); a2.appendChild(el('label', 'pt-label', 'Target Rekrut')); a2.appendChild(pTarget);
        const a3 = el('div'); a3.appendChild(el('label', 'pt-label', 'Bonus Pengundang (G)')); a3.appendChild(pInvB);
        const a4 = el('div'); a4.appendChild(el('label', 'pt-label', 'Bonus Diundang (G)')); a4.appendChild(pNewB);
        pg2.appendChild(a1); pg2.appendChild(a2); pg2.appendChild(a3); pg2.appendChild(a4);
        pc.appendChild(pg2);
        const pSave = el('button', 'pt-btn pt-btn-ok pt-btn-sm', '+ Simpan Proyek'); pSave.type = 'button'; pSave.style.marginTop = '8px';
        pSave.onclick = async () => {
            const res = await apiPost('/pt-alta/admin/project', {
                title: pTitle.value, type: pType.value, desc: pDesc.value, bonusPoolGold: Number(pPool.value) || 0,
                targetCount: Number(pTarget.value) || 0, inviterBonusGold: Number(pInvB.value) || 0, inviteeBonusGold: Number(pNewB.value) || 0
            });
            if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal simpan proyek.', true);
            toast('Proyek dibuat.', false); refreshAll();
        };
        pc.appendChild(pSave);
        box.appendChild(pc);

        (state.projects || []).forEach(p => {
            const c = el('div', 'pt-adm-emp-card');
            c.appendChild(el('div', 'pt-card-title', `${p.type === 'REKRUT_SURAT' ? '✉️ ' : '📦 '}${p.title} [${p.status}]`));
            c.appendChild(el('div', 'pt-muted', `Progres ${p.progress || 0}% · Pool ${p.bonusPoolGold || 0} G · Inviter ${p.inviterBonusGold || 0} G / Invitee ${p.inviteeBonusGold || 0} G`));
            if (p.status !== 'Selesai') {
                const doneBtn = el('button', 'pt-btn pt-btn-amber pt-btn-sm', '✅ Sahkan Proyek & Siapkan Bonus (PENDING)'); doneBtn.type = 'button'; doneBtn.style.marginTop = '6px';
                doneBtn.onclick = async () => {
                    const res = await apiPost('/pt-alta/admin/project', { action: 'complete', id: p.id, walletSource: walletChoice });
                    if (res.ok && res.data && res.data.ok) { toast(`Proyek selesai! Bonus ${res.data.perHead || 0} G/org masuk PENDING.`, false); refreshAll(); }
                };
                c.appendChild(doneBtn);
            }
            box.appendChild(c);
        });
    }

    // ---------- 4. SURAT RESMI & MEJA ACC 2-CANVAS ----------
    function renderLettersAndAcc(box) {
        const readyList = (state.letters || []).filter(l => l && l.type === 'REKRUT_SURAT' && l.status === 'READY_FOR_ACC');
        const accCard = el('div', 'it-card');
        accCard.appendChild(el('div', 'it-card-title', `✍️ Surat Masuk / ACC Bos (${readyList.length} siap ACC)`));
        if (!readyList.length) accCard.appendChild(el('div', 'pt-muted', 'Belum ada surat undangan menunggu ACC.'));
        readyList.forEach(l => {
            const lh = el('div', 'pt-letterhead'); lh.style.marginTop = '8px';
            const top = el('div', 'pt-letterhead-top');
            top.appendChild(el('div', 'pt-letterhead-co', 'PT SISTEM ALTA — REKRUT_SURAT'));
            top.appendChild(el('div', 'pt-letterhead-no', `${l.letterNo} · ${l.inviteCode}`));
            lh.appendChild(top);
            lh.appendChild(el('div', '', `Pengundang: ${l.inviterName} (${l.inviterMemberCode}) -> Pelamar: ${l.inviteeName} (${l.inviteeMemberCode})`));
            lh.appendChild(el('div', '', `Jabatan: ${l.positionTitle}${l.teamName ? ` · ${l.teamName}` : ''}`));
            const pair = el('div', 'pt-sig-pair');
            const c1 = document.createElement('canvas'); c1.className = 'pt-sig-preview'; c1.width = 240; c1.height = 72; drawStrokes(c1, l.inviterSignature);
            const c2 = document.createElement('canvas'); c2.className = 'pt-sig-preview'; c2.width = 240; c2.height = 72; drawStrokes(c2, l.inviteeSignature);
            const w1 = el('div'); w1.appendChild(el('div', 'pt-letterhead-no', 'TTD Pengundang')); w1.appendChild(c1);
            const w2 = el('div'); w2.appendChild(el('div', 'pt-letterhead-no', 'TTD Pelamar')); w2.appendChild(c2);
            pair.appendChild(w1); pair.appendChild(w2);
            lh.appendChild(pair);
            const br = el('div', 'pt-btn-row');
            const okB = el('button', 'pt-btn pt-btn-ok', '✅ ACC & Rekrut (Bonus PENDING)'); okB.type = 'button';
            okB.onclick = async () => {
                const res = await apiPost('/pt-alta/admin/letter', { action: 'acc_recruit', letterId: l.id, hireInvitee: true, walletSource: walletChoice });
                if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal ACC.', true);
                toast('Surat di-ACC! Stempel diterapkan & bonus (jika > 0 G) masuk PENDING.', false); refreshAll();
            };
            const rjB = el('button', 'pt-btn pt-btn-danger', 'Tolak Berkas'); rjB.type = 'button';
            rjB.onclick = async () => {
                await apiPost('/pt-alta/admin/letter', { action: 'reject_recruit', letterId: l.id });
                toast('Berkas ditolak.', false); refreshAll();
            };
            br.appendChild(okB); br.appendChild(rjB);
            lh.appendChild(br);
            accCard.appendChild(lh);
        });
        box.appendChild(accCard);

        // Memo / Pengumuman
        const mCard = el('div', 'it-card');
        mCard.appendChild(el('div', 'it-card-title', '📨 Terbitkan Memo / Pengumuman Kantor'));
        const tagSel = el('select', 'pt-select');
        ['INFO', 'URGENT', 'LIBUR', 'BONUS'].forEach(t => { const o = document.createElement('option'); o.value = t; o.textContent = t; tagSel.appendChild(o); });
        const ti = el('input', 'pt-input'); ti.placeholder = 'Judul Memo';
        const bd = el('textarea', 'pt-textarea'); bd.placeholder = 'Isi pengumuman...';
        mCard.appendChild(tagSel); mCard.appendChild(ti); mCard.appendChild(bd);
        const sendB = el('button', 'pt-btn pt-btn-amber pt-btn-sm', 'Terbitkan Memo'); sendB.type = 'button'; sendB.style.marginTop = '8px';
        sendB.onclick = async () => {
            const res = await apiPost('/pt-alta/admin/letter', { action: 'create_memo', tag: tagSel.value, title: ti.value, body: bd.value });
            if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal terbitkan memo.', true);
            toast('Memo resmi diterbitkan.', false); refreshAll();
        };
        mCard.appendChild(sendB);
        box.appendChild(mCard);
    }

    // ---------- 5. ABSENSI, PENGAJUAN, CURHAT, VOTING & SETTINGS ----------
    function renderOpsAndVote(box) {
        const set = (state.meta && state.meta.settings) || {};
        const sc = el('div', 'it-card');
        sc.appendChild(el('div', 'it-card-title', '⚙️ Pengaturan Kantor & Rekap Absensi WITA'));
        const capI = el('input', 'pt-input'); capI.type = 'number'; capI.value = String(set.reimburseCapGold ?? 500);
        const allI = el('input', 'pt-input'); allI.type = 'number'; allI.value = String(set.attendanceAllowanceGold ?? 0);
        const lbChk = document.createElement('input'); lbChk.type = 'checkbox'; lbChk.checked = set.leaderboardEnabled !== false;
        sc.appendChild(el('label', 'pt-label', 'Batas Klaim Reimburse (G)')); sc.appendChild(capI);
        sc.appendChild(el('label', 'pt-label', 'Tunjangan Kerajinan Absensi (default 0 G)')); sc.appendChild(allI);
        const lbl = el('label', 'pt-muted'); lbl.style.display = 'flex'; lbl.style.gap = '6px'; lbl.style.marginTop = '8px';
        lbl.appendChild(lbChk); lbl.appendChild(document.createTextNode('Tampilkan Leaderboard Karyawan'));
        sc.appendChild(lbl);
        const br = el('div', 'pt-btn-row');
        const sv = el('button', 'pt-btn pt-btn-ok pt-btn-sm', 'Simpan Setelan'); sv.type = 'button';
        sv.onclick = async () => {
            await apiPost('/pt-alta/admin/settings', { reimburseCapGold: Number(capI.value) || 0, attendanceAllowanceGold: Number(allI.value) || 0, leaderboardEnabled: lbChk.checked });
            toast('Setelan disimpan.', false); refreshAll();
        };
        const qAtt = el('button', 'pt-btn pt-btn-amber pt-btn-sm', 'Siapkan Tunjangan Absen (PENDING)'); qAtt.type = 'button';
        qAtt.onclick = async () => {
            const res = await apiPost('/pt-alta/admin/attendance/allowance', { amountGold: Number(allI.value) || 0, minStreak: 1, walletSource: walletChoice });
            if (res.ok && res.data) { toast(`${res.data.queued || 0} slip tunjangan masuk PENDING.`, false); refreshAll(); }
        };
        br.appendChild(sv); br.appendChild(qAtt); sc.appendChild(br);
        box.appendChild(sc);

        // Pengajuan queue
        const rc = el('div', 'it-card');
        rc.appendChild(el('div', 'it-card-title', `📝 Pengajuan Reimburse / Izin / Resign (${(state.requests || []).filter(r => r.status === 'PENDING').length} pending)`));
        (state.requests || []).slice(0, 15).forEach(r => {
            const item = el('div', 'pt-adm-emp-card');
            item.appendChild(el('div', 'pt-card-title', `${r.nickname} · ${r.kind} (${r.amountGold || 0} G) [${r.status}]`));
            item.appendChild(el('div', 'pt-muted', `${r.subtype}: ${r.reason}`));
            if (r.status === 'PENDING') {
                const rr = el('div', 'pt-btn-row');
                const aB = el('button', 'pt-btn pt-btn-ok pt-btn-sm', 'Setujui'); aB.type = 'button';
                aB.onclick = async () => {
                    await apiPost('/pt-alta/admin/request/action', { requestId: r.id, decision: 'approve', walletSource: walletChoice });
                    toast('Pengajuan disetujui.', false); refreshAll();
                };
                const dB = el('button', 'pt-btn pt-btn-danger pt-btn-sm', 'Tolak'); dB.type = 'button';
                dB.onclick = async () => {
                    await apiPost('/pt-alta/admin/request/action', { requestId: r.id, decision: 'reject' });
                    refreshAll();
                };
                rr.appendChild(aB); rr.appendChild(dB); item.appendChild(rr);
            }
            rc.appendChild(item);
        });
        box.appendChild(rc);

        // Voting Kantor
        const vc = el('div', 'it-card');
        vc.appendChild(el('div', 'it-card-title', '🗳️ Voting Kantor (1 Polling Aktif)'));
        const vq = el('input', 'pt-input'); vq.placeholder = 'Pertanyaan voting...';
        const vo = el('input', 'pt-input'); vo.placeholder = 'Opsi pisah koma (2–4 opsi)';
        vc.appendChild(vq); vc.appendChild(vo);
        const vbr = el('div', 'pt-btn-row');
        const vOpen = el('button', 'pt-btn pt-btn-amber pt-btn-sm', 'Buka Voting'); vOpen.type = 'button';
        vOpen.onclick = async () => {
            const options = vo.value.split(',').map(x => x.trim()).filter(Boolean);
            const res = await apiPost('/pt-alta/admin/vote', { question: vq.value, options });
            if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal buka voting.', true);
            toast('Voting dibuka.', false); refreshAll();
        };
        const vClose = el('button', 'pt-btn pt-btn-sm', 'Tutup Voting'); vClose.type = 'button';
        vClose.onclick = async () => { await apiPost('/pt-alta/admin/vote', { action: 'close' }); refreshAll(); };
        vbr.appendChild(vOpen); vbr.appendChild(vClose); vc.appendChild(vbr);
        box.appendChild(vc);

        // Kotak Saran / Curhat (Admin 3-lapis only)
        const fc = el('div', 'it-card');
        fc.appendChild(el('div', 'it-card-title', `💬 Kotak Saran & Curhat (${(state.feedback || []).length})`));
        (state.feedback || []).slice(0, 10).forEach(f => {
            fc.appendChild(el('div', 'pt-muted', `[${f.senderName}] ${f.text} (${f.wita || ''})`));
        });
        box.appendChild(fc);
    }

    // ---------- 6. PAYROLL MANUAL (2-STEP + 3-LAYER WEBAUTHN) & PEMBUKUAN STUDIO ----------
    function renderPayroll(box) {
        // Pembukuan Studio (Part 3 — Read-only CSS/HTML Bar + 20 Rows)
        const led = ledgerState || { incomeTotal: 0, expenseTotal: 0, pendingTotal: 0, net: 0, status: 'IMPAS', rows: [] };
        const lCard = el('div', 'it-card');
        const lHead = el('div', 'it-card-head');
        lHead.appendChild(el('span', 'it-card-title', '📊 Pembukuan Studio (Pemasukan vs Pengeluaran PAID)'));
        const stBadgeTxt = led.status === 'SURPLUS' ? 'SURPLUS (UNTUNG)' : (led.status === 'DEFISIT' ? 'DEFISIT (BONCOS)' : 'IMPAS (0 G)');
        const stBadgeCls = led.status === 'SURPLUS' ? 'pt-badge-ok' : (led.status === 'DEFISIT' ? 'pt-badge-err' : 'pt-badge-cyan');
        lHead.appendChild(el('span', `pt-badge ${stBadgeCls}`, stBadgeTxt));
        lCard.appendChild(lHead);

        const totalVol = Math.max(1, (led.incomeTotal || 0) + (led.expenseTotal || 0));
        const inPct = Math.round(((led.incomeTotal || 0) / totalVol) * 100);
        const outPct = Math.round(((led.expenseTotal || 0) / totalVol) * 100);
        const bars = el('div', 'pt-ledger-bars');
        const track = el('div', 'pt-ledger-bar-track');
        const bIn = el('div', 'pt-ledger-bar-in'); bIn.style.width = `${inPct}%`;
        const bOut = el('div', 'pt-ledger-bar-out'); bOut.style.width = `${outPct}%`;
        track.appendChild(bIn); track.appendChild(bOut);
        bars.appendChild(track);
        bars.appendChild(el('div', 'pt-muted', `Masuk: ${(led.incomeTotal || 0).toLocaleString('id-ID')} G · Keluar (PAID): ${(led.expenseTotal || 0).toLocaleString('id-ID')} G · Pending: ${(led.pendingTotal || 0).toLocaleString('id-ID')} G · Net: ${(led.net || 0).toLocaleString('id-ID')} G`));
        lCard.appendChild(bars);

        const fRow = el('div', 'pt-adm-filter-row');
        [['ALL', 'Semua'], ['INCOME', 'Pemasukan'], ['EXPENSE', 'Pengeluaran'], ['PENDING', 'Pending']].forEach(([val, lbl]) => {
            const fb = el('button', `pt-btn pt-btn-sm${ledgerFilter === val ? ' pt-btn-amber' : ''}`, lbl);
            fb.type = 'button';
            fb.onclick = () => { ledgerFilter = val; render(); };
            fRow.appendChild(fb);
        });
        lCard.appendChild(fRow);

        const fRows = (led.rows || []).filter(r => ledgerFilter === 'ALL' || r.type === ledgerFilter);
        if (!fRows.length) {
            lCard.appendChild(el('div', 'pt-muted', 'Belum ada transaksi untuk filter ini.'));
        } else {
            fRows.slice(0, 20).forEach(r => {
                const rr = el('div', 'pt-ledger-row');
                const left = el('div', '');
                left.appendChild(el('div', '', r.label || r.category));
                left.appendChild(el('div', 'pt-muted', `${r.type} · ${r.wita || '-'}`));
                const amtColor = r.type === 'INCOME' ? '#6ee7b7' : (r.type === 'EXPENSE' ? '#fca5a5' : '#fde68a');
                const sign = r.type === 'INCOME' ? '+' : (r.type === 'EXPENSE' ? '-' : '');
                const right = el('strong', '', `${sign}${(Number(r.amountGold) || 0).toLocaleString('id-ID')} G`);
                right.style.color = amtColor;
                right.style.whiteSpace = 'nowrap';
                rr.appendChild(left); rr.appendChild(right);
                lCard.appendChild(rr);
            });
        }
        box.appendChild(lCard);

        const top = el('div', 'it-card');
        top.appendChild(el('div', 'it-card-title', '💰 Payroll & Kas Perusahaan (Tanpa Auto-Deduct)'));
        const selW = el('select', 'pt-select');
        [['vault', 'Brankas Admin (10M Closed-Loop)'], ['tower_quiz', 'Kas Menara & Kuis']].forEach(([v, l]) => {
            const o = document.createElement('option'); o.value = v; o.textContent = l; if (v === walletChoice) o.selected = true; selW.appendChild(o);
        });
        selW.onchange = () => { walletChoice = selW.value; };
        top.appendChild(el('label', 'pt-label', 'Pilih Kantong Sumber Pembayaran'));
        top.appendChild(selW);
        box.appendChild(top);

        const list = state.payroll || [];
        if (!list.length) box.appendChild(el('div', 'it-card', 'Belum ada slip payroll.'));
        list.forEach(s => {
            const c = el('div', 'pt-adm-emp-card');
            const h = el('div', 'pt-card-head');
            h.appendChild(el('span', 'pt-card-title', `${s.nickname} · ${s.category} (${s.amountGold || 0} G)`));
            const bCls = s.status === 'PAID' ? 'pt-badge-ok' : (s.status === 'CANCELLED' ? 'pt-badge-err' : 'pt-badge-amber');
            h.appendChild(el('span', `pt-badge ${bCls}`, s.status));
            c.appendChild(h);
            c.appendChild(el('div', 'pt-muted', `${s.label} · payoutId: ${s.payoutId} · ${s.wita || ''}`));
            if (s.status === 'PENDING') {
                const rr = el('div', 'pt-btn-row');
                const payB = el('button', 'pt-btn pt-btn-amber pt-btn-sm', '✅ Cairkan Manual (2-Langkah)'); payB.type = 'button';
                payB.onclick = () => confirm2Step(
                    `Cairkan ${s.amountGold} G ke ${s.nickname}?`,
                    `Sumber: ${walletChoice === 'vault' ? 'Brankas Admin' : 'Kas Menara & Kuis'} · payoutId: ${s.payoutId} (idempoten, drift 0 G).`,
                    async () => {
                        const res = await apiPost('/pt-alta/admin/payroll/pay', { payoutId: s.payoutId, walletSource: walletChoice, confirmStep2: true });
                        if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal mencairkan.', true);
                        toast(`Slip ${s.payoutId} PAID!`, false); refreshAll();
                    }
                );
                const canB = el('button', 'pt-btn pt-btn-danger pt-btn-sm', 'Batalkan'); canB.type = 'button';
                canB.onclick = () => confirm2Step(`Batalkan ${s.payoutId}?`, 'Tagihan akan ditandai CANCELLED dan tidak akan cair.', async () => {
                    const res = await apiPost('/pt-alta/admin/payroll/cancel', { payoutId: s.payoutId, reason: 'Dibatalkan manual oleh Admin.' });
                    if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal batal.', true);
                    toast('Slip dibatalkan.', false); refreshAll();
                });
                rr.appendChild(payB); rr.appendChild(canB);
                c.appendChild(rr);
            }
            box.appendChild(c);
        });
    }

    // ---------- 7. AUDIT LOG (150) & BACKUP JSON ----------
    function renderAuditAndBackup(box) {
        const bc = el('div', 'it-card');
        bc.appendChild(el('div', 'it-card-title', '💾 Backup Snapshot PT SISTEM ALTA (JSON)'));
        const rr = el('div', 'pt-btn-row');
        const dlBtn = el('button', 'pt-btn pt-btn-amber pt-btn-sm', '⬇️ Unduh JSON'); dlBtn.type = 'button';
        dlBtn.onclick = async () => {
            const res = await apiGet('/pt-alta/admin/backup');
            if (!res.ok || !res.data || !res.data.ok) return toast('Gagal ekspor backup.', true);
            const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `pt-sistem-alta-backup-${Date.now()}.json`;
            a.click();
            toast('Backup JSON diunduh.', false);
        };
        const cpBtn = el('button', 'pt-btn pt-btn-sm', '📋 Salin JSON'); cpBtn.type = 'button';
        cpBtn.onclick = async () => {
            const res = await apiGet('/pt-alta/admin/backup');
            if (!res.ok || !res.data || !res.data.ok) return toast('Gagal ekspor backup.', true);
            try { await navigator.clipboard.writeText(JSON.stringify(res.data)); toast('Backup JSON disalin.', false); }
            catch (_) { toast('Clipboard ditolak browser.', true); }
        };
        rr.appendChild(dlBtn); rr.appendChild(cpBtn); bc.appendChild(rr);
        box.appendChild(bc);

        const ac = el('div', 'it-card');
        ac.appendChild(el('div', 'it-card-title', `🧾 Audit Log (${(state.audit || []).length}/150)`));
        (state.audit || []).forEach(a => {
            ac.appendChild(el('div', 'pt-muted', `[${a.wita}] ${a.action} (${a.actor}): ${a.detail}`));
        });
        box.appendChild(ac);
    }

    // ---------- PART 5: SHIFT & LEMBUR ----------
    function renderShiftsAndOvertime(box) {
        const shiftOpts = (Array.isArray(state.shiftOptions) && state.shiftOptions.length)
            ? state.shiftOptions
            : ['Pagi 08:00–16:00', 'Siang 13:00–21:00', 'Malam 20:00–04:00', 'Fleksibel'];
        const shifts = state.shifts || { teamShifts: {}, employeeShifts: {} };
        const teamShifts = shifts.teamShifts || {};
        const empShifts = shifts.employeeShifts || {};

        function makeShiftSelect(currentVal) {
            const sel = el('select', 'pt-select');
            shiftOpts.forEach(sVal => {
                const o = document.createElement('option');
                o.value = sVal;
                o.textContent = sVal;
                if (sVal === currentVal) o.selected = true;
                sel.appendChild(o);
            });
            return sel;
        }

        const tCard = el('div', 'it-card');
        tCard.appendChild(el('div', 'it-card-title', '🕒 Atur Shift Default per Tim (WITA / UTC+8)'));
        const teams = state.teams || [];
        if (!teams.length) {
            tCard.appendChild(el('div', 'pt-muted', 'Belum ada tim terdaftar.'));
        } else {
            teams.forEach(t => {
                const row = el('div', 'pt-adm-emp-card');
                row.style.marginTop = '8px';
                const hd = el('div', 'pt-card-head');
                hd.appendChild(el('span', 'pt-card-title', t.name));
                hd.appendChild(el('span', 'pt-badge pt-badge-cyan', teamShifts[t.id] || shiftOpts[0]));
                row.appendChild(hd);
                const br = el('div', 'pt-btn-row');
                const sel = makeShiftSelect(teamShifts[t.id] || shiftOpts[0]);
                sel.style.flex = '1';
                const btn = el('button', 'pt-btn pt-btn-ok pt-btn-sm', 'Simpan Shift Tim');
                btn.type = 'button';
                btn.onclick = async () => {
                    const res = await apiPost('/pt-alta/admin/shift', { targetType: 'team', targetId: t.id, shift: sel.value });
                    if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal simpan shift tim.', true);
                    toast(`Shift tim ${t.name} diatur ke ${sel.value}.`, false);
                    refreshAll();
                };
                br.appendChild(sel); br.appendChild(btn);
                row.appendChild(br);
                tCard.appendChild(row);
            });
        }
        box.appendChild(tCard);

        const eCard = el('div', 'it-card');
        eCard.appendChild(el('div', 'it-card-title', '👤 Atur Shift Khusus per Karyawan Aktif'));
        const activeEmps = (state.employees || []).filter(e => e && e.status === 'active');
        if (!activeEmps.length) {
            eCard.appendChild(el('div', 'pt-muted', 'Belum ada karyawan aktif.'));
        } else {
            activeEmps.forEach(e => {
                const row = el('div', 'pt-adm-emp-card');
                row.style.marginTop = '8px';
                const hd = el('div', 'pt-card-head');
                hd.appendChild(el('span', 'pt-card-title', `${e.nickname} (${e.memberCode})`));
                hd.appendChild(el('span', 'pt-badge', empShifts[e.memberCode] || e.shift || shiftOpts[0]));
                row.appendChild(hd);
                const br = el('div', 'pt-btn-row');
                const sel = makeShiftSelect(empShifts[e.memberCode] || e.shift || shiftOpts[0]);
                sel.style.flex = '1';
                const btn = el('button', 'pt-btn pt-btn-ok pt-btn-sm', 'Simpan');
                btn.type = 'button';
                btn.onclick = async () => {
                    const res = await apiPost('/pt-alta/admin/shift', { targetType: 'employee', targetId: e.memberCode, shift: sel.value });
                    if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal simpan shift karyawan.', true);
                    toast(`Shift ${e.nickname} diperbarui.`, false);
                    refreshAll();
                };
                br.appendChild(sel); br.appendChild(btn);
                row.appendChild(br);
                eCard.appendChild(row);
            });
        }
        box.appendChild(eCard);

        const otList = state.overtime || [];
        const pendingCount = otList.filter(o => o && o.status === 'PENDING').length;
        const otCard = el('div', 'it-card');
        const otHead = el('div', 'it-card-head');
        otHead.appendChild(el('span', 'it-card-title', `🌙 Antrean Lembur Karyawan (${pendingCount} menunggu)`));
        otHead.appendChild(el('span', 'pt-badge pt-badge-amber', `Sumber: ${walletChoice === 'vault' ? 'Brankas' : 'Menara/Kuis'}`));
        otCard.appendChild(otHead);
        otCard.appendChild(el('div', 'pt-muted', 'Insentif default 0 G. Bila > 0 G dan di-ACC, slip masuk PENDING (bukan auto-payroll).'));
        if (!otList.length) {
            otCard.appendChild(el('div', 'pt-muted', 'Belum ada pengajuan lembur.'));
        } else {
            otList.slice(0, 30).forEach(o => {
                const item = el('div', 'pt-adm-emp-card');
                item.style.marginTop = '8px';
                const ih = el('div', 'pt-card-head');
                ih.appendChild(el('span', 'pt-card-title', `${o.nickname} · ${o.hours} jam (${o.ymd || '-'})`));
                const bCls = o.status === 'APPROVED' ? 'pt-badge-ok' : (o.status === 'REJECTED' ? 'pt-badge-err' : 'pt-badge-amber');
                ih.appendChild(el('span', `pt-badge ${bCls}`, o.status));
                item.appendChild(ih);
                item.appendChild(el('div', 'pt-muted', `Alasan: ${o.reason || '-'}${o.wita ? ` · ${o.wita}` : ''}`));
                if (o.status === 'PENDING') {
                    const incGrid = el('div', 'pt-grid-2');
                    incGrid.style.marginTop = '6px';
                    const incWrap = el('div');
                    incWrap.appendChild(el('label', 'pt-label', 'Insentif Opsional (G, default 0)'));
                    const incInp = el('input', 'pt-input');
                    incInp.type = 'number'; incInp.min = '0'; incInp.max = '50000'; incInp.value = '0';
                    incWrap.appendChild(incInp);
                    const noteWrap = el('div');
                    noteWrap.appendChild(el('label', 'pt-label', 'Catatan Bos (opsional)'));
                    const noteInp = el('input', 'pt-input');
                    noteInp.maxLength = 120; noteInp.placeholder = 'Catatan ACC / alasan tolak';
                    noteWrap.appendChild(noteInp);
                    incGrid.appendChild(incWrap); incGrid.appendChild(noteWrap);
                    item.appendChild(incGrid);

                    const br = el('div', 'pt-btn-row');
                    const accBtn = el('button', 'pt-btn pt-btn-ok pt-btn-sm', 'ACC Lembur (PENDING)');
                    accBtn.type = 'button';
                    accBtn.onclick = async () => {
                        const res = await apiPost('/pt-alta/admin/overtime/action', {
                            id: o.id,
                            decision: 'approve',
                            incentiveGold: Math.max(0, Math.floor(Number(incInp.value) || 0)),
                            walletSource: walletChoice,
                            adminNote: noteInp.value.trim()
                        });
                        if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal ACC lembur.', true);
                        toast('Lembur di-ACC. Insentif (jika > 0 G) masuk antrean PENDING.', false);
                        refreshAll();
                    };
                    const rjBtn = el('button', 'pt-btn pt-btn-danger pt-btn-sm', 'Tolak');
                    rjBtn.type = 'button';
                    rjBtn.onclick = async () => {
                        const res = await apiPost('/pt-alta/admin/overtime/action', {
                            id: o.id,
                            decision: 'reject',
                            adminNote: noteInp.value.trim()
                        });
                        if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal menolak lembur.', true);
                        toast('Pengajuan lembur ditolak.', false);
                        refreshAll();
                    };
                    br.appendChild(accBtn); br.appendChild(rjBtn);
                    item.appendChild(br);
                } else if (o.incentiveGold > 0 || o.adminNote) {
                    item.appendChild(el('div', 'pt-muted', `Insentif: ${o.incentiveGold || 0} G${o.adminNote ? ` · Catatan: ${o.adminNote}` : ''}`));
                }
                otCard.appendChild(item);
            });
        }
        box.appendChild(otCard);
    }

    // ---------- PART 5: RAPAT, NOTULENSI & KALENDER ----------
    function renderMeetingsAndHolidays(box) {
        const mc = el('div', 'it-card');
        mc.appendChild(el('div', 'it-card-title', '📅 Jadwalkan Rapat Kantor Baru'));
        const mTitle = el('input', 'pt-input'); mTitle.maxLength = 80; mTitle.placeholder = 'Judul Rapat (mis. Rapat Mingguan QA)';
        const mDate = el('input', 'pt-input'); mDate.type = 'date';
        const mTime = el('input', 'pt-input'); mTime.type = 'time'; mTime.value = '10:00';
        const mTarget = el('select', 'pt-select');
        [['all', 'Semua Karyawan'], ['team', 'Tim Tertentu']].forEach(([v, l]) => {
            const o = document.createElement('option'); o.value = v; o.textContent = l; mTarget.appendChild(o);
        });
        const mTeam = el('select', 'pt-select');
        (state.teams || []).forEach(t => {
            const o = document.createElement('option'); o.value = t.id; o.textContent = t.name; mTeam.appendChild(o);
        });
        mTeam.disabled = true;
        mTarget.onchange = () => { mTeam.disabled = mTarget.value !== 'team'; };
        const mAgenda = el('textarea', 'pt-textarea'); mAgenda.maxLength = 160; mAgenda.placeholder = 'Agenda rapat (maks 160 karakter)...';

        mc.appendChild(el('label', 'pt-label', 'Judul Rapat')); mc.appendChild(mTitle);
        const dg = el('div', 'pt-grid-2');
        const dd1 = el('div'); dd1.appendChild(el('label', 'pt-label', 'Tanggal (WITA)')); dd1.appendChild(mDate);
        const dd2 = el('div'); dd2.appendChild(el('label', 'pt-label', 'Jam (WITA)')); dd2.appendChild(mTime);
        dg.appendChild(dd1); dg.appendChild(dd2);
        mc.appendChild(dg);
        const tg = el('div', 'pt-grid-2');
        const td1 = el('div'); td1.appendChild(el('label', 'pt-label', 'Peserta')); td1.appendChild(mTarget);
        const td2 = el('div'); td2.appendChild(el('label', 'pt-label', 'Pilih Tim')); td2.appendChild(mTeam);
        tg.appendChild(td1); tg.appendChild(td2);
        mc.appendChild(tg);
        mc.appendChild(el('label', 'pt-label', 'Agenda Singkat')); mc.appendChild(mAgenda);
        const mBtn = el('button', 'pt-btn pt-btn-amber pt-btn-sm', '+ Jadwalkan Rapat');
        mBtn.type = 'button'; mBtn.style.marginTop = '8px';
        mBtn.onclick = async () => {
            const res = await apiPost('/pt-alta/admin/meeting', {
                action: 'create',
                title: mTitle.value.trim(),
                dateYmd: mDate.value,
                timeHm: mTime.value || '10:00',
                targetType: mTarget.value,
                targetTeamId: mTarget.value === 'team' ? mTeam.value : '',
                agenda: mAgenda.value.trim()
            });
            if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal membuat jadwal rapat.', true);
            toast('Jadwal rapat berhasil dibuat.', false);
            refreshAll();
        };
        mc.appendChild(mBtn);
        box.appendChild(mc);

        const listCard = el('div', 'it-card');
        const meetings = state.meetings || [];
        listCard.appendChild(el('div', 'it-card-title', `📝 Daftar Rapat & Notulensi (${meetings.length})`));
        if (!meetings.length) {
            listCard.appendChild(el('div', 'pt-muted', 'Belum ada rapat terjadwal.'));
        } else {
            meetings.forEach(m => {
                const c = el('div', 'pt-adm-emp-card');
                c.style.marginTop = '8px';
                const hd = el('div', 'pt-card-head');
                hd.appendChild(el('span', 'pt-card-title', `${m.title} · ${m.dateYmd} ${m.timeHm || ''}`));
                hd.appendChild(el('span', `pt-badge ${m.status === 'DONE' ? 'pt-badge-ok' : 'pt-badge-cyan'}`, m.status === 'DONE' ? 'SELESAI' : 'TERJADWAL'));
                c.appendChild(hd);
                const teamObj = m.targetType === 'team' ? (state.teams || []).find(t => t.id === m.targetTeamId) : null;
                c.appendChild(el('div', 'pt-muted', `Peserta: ${m.targetType === 'team' ? (teamObj ? teamObj.name : m.targetTeamId) : 'Semua'} · Agenda: ${m.agenda || '-'}`));

                const attList = Array.isArray(m.attendees) ? m.attendees : [];
                const attBox = el('div', 'pt-muted');
                attBox.style.marginTop = '6px';
                attBox.textContent = `Hadir (${attList.length}): ${attList.length ? attList.map(a => `${a.nickname}${a.note ? ` ("${a.note}")` : ''}`).join(', ') : 'Belum ada check-in.'}`;
                c.appendChild(attBox);

                c.appendChild(el('label', 'pt-label', 'Notulensi Rapat (maks 400 karakter)'));
                const minTa = el('textarea', 'pt-textarea');
                minTa.maxLength = 400; minTa.value = m.minutes || '';
                minTa.placeholder = 'Ringkasan keputusan rapat...';
                c.appendChild(minTa);

                c.appendChild(el('label', 'pt-label', 'Tindak Lanjut (1 baris = 1 poin)'));
                const fuTa = el('textarea', 'pt-textarea');
                fuTa.value = Array.isArray(m.followUps) ? m.followUps.join('\n') : '';
                fuTa.placeholder = 'Contoh:\nPerbaiki bug login QA\nRilis catatan patch Jumat';
                c.appendChild(fuTa);

                if (Array.isArray(m.followUps) && m.followUps.length) {
                    const ul = el('ul', 'pt-follow-list');
                    m.followUps.forEach(fu => ul.appendChild(el('li', '', fu)));
                    c.appendChild(ul);
                }

                const br = el('div', 'pt-btn-row');
                const saveMin = el('button', 'pt-btn pt-btn-ok pt-btn-sm', 'Simpan Notulensi');
                saveMin.type = 'button';
                saveMin.onclick = async () => {
                    const res = await apiPost('/pt-alta/admin/meeting', {
                        action: 'minutes',
                        id: m.id,
                        minutes: minTa.value.trim(),
                        followUps: fuTa.value
                    });
                    if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal simpan notulensi.', true);
                    toast('Notulensi & tindak lanjut diterbitkan.', false);
                    refreshAll();
                };
                const delBtn = el('button', 'pt-btn pt-btn-danger pt-btn-sm', 'Hapus');
                delBtn.type = 'button';
                delBtn.onclick = () => confirm2Step(`Hapus rapat "${m.title}"?`, 'Jadwal dan notulensi rapat akan dihapus permanen.', async () => {
                    const res = await apiPost('/pt-alta/admin/meeting', { action: 'delete', id: m.id });
                    if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal menghapus rapat.', true);
                    toast('Rapat dihapus.', false);
                    refreshAll();
                });
                br.appendChild(saveMin); br.appendChild(delBtn);
                c.appendChild(br);
                listCard.appendChild(c);
            });
        }
        box.appendChild(listCard);

        // Kalender Libur & Event Kantor
        const hc = el('div', 'it-card');
        hc.appendChild(el('div', 'it-card-title', `🗓️ Kalender Libur & Event Kantor (${(state.holidays || []).length}/30)`));
        const hg = el('div', 'pt-grid-2');
        const hDate = el('input', 'pt-input'); hDate.type = 'date';
        const hKind = el('select', 'pt-select');
        [['LIBUR', 'Libur Kantor'], ['EVENT', 'Event Studio']].forEach(([v, l]) => {
            const o = document.createElement('option'); o.value = v; o.textContent = l; hKind.appendChild(o);
        });
        const hTitle = el('input', 'pt-input'); hTitle.maxLength = 80; hTitle.placeholder = 'Judul Libur / Event';
        const hNote = el('input', 'pt-input'); hNote.maxLength = 120; hNote.placeholder = 'Catatan singkat (opsional)';
        hg.appendChild(hDate); hg.appendChild(hKind);
        hc.appendChild(hg);
        hc.appendChild(hTitle); hc.appendChild(hNote);
        const hAdd = el('button', 'pt-btn pt-btn-amber pt-btn-sm', '+ Tambah ke Kalender');
        hAdd.type = 'button'; hAdd.style.marginTop = '8px';
        hAdd.onclick = async () => {
            const res = await apiPost('/pt-alta/admin/holiday', {
                dateYmd: hDate.value,
                kind: hKind.value,
                title: hTitle.value.trim(),
                note: hNote.value.trim()
            });
            if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal simpan kalender.', true);
            toast('Agenda kalender ditambahkan.', false);
            refreshAll();
        };
        hc.appendChild(hAdd);

        (state.holidays || []).forEach(h => {
            const row = el('div', `pt-cal-item ${h.kind === 'EVENT' ? 'is-event' : 'is-libur'}`);
            row.style.marginTop = '8px';
            const top = el('div', 'pt-card-head');
            top.appendChild(el('strong', '', `${h.dateYmd} · ${h.title}`));
            const delH = el('button', 'pt-btn pt-btn-danger pt-btn-sm', 'Hapus');
            delH.type = 'button';
            delH.onclick = async () => {
                await apiPost('/pt-alta/admin/holiday', { action: 'delete', id: h.id });
                toast('Item kalender dihapus.', false);
                refreshAll();
            };
            top.appendChild(delH);
            row.appendChild(top);
            row.appendChild(el('div', 'pt-muted', `${h.kind}${h.note ? ` · ${h.note}` : ''}`));
            hc.appendChild(row);
        });
        box.appendChild(hc);
    }

    // ---------- PART 5: BUKU SOP & VERIFIKASI ----------
    function renderSopAdmin(box) {
        const sop = state.sop || { version: 1, items: [], acks: [] };
        const items = Array.isArray(sop.items) ? sop.items : [];
        const acks = Array.isArray(sop.acks) ? sop.acks : [];
        const curAcks = acks.filter(a => a && a.version === sop.version);
        const activeEmps = (state.employees || []).filter(e => e && e.status === 'active');

        const headCard = el('div', 'it-card');
        const hd = el('div', 'it-card-head');
        hd.appendChild(el('span', 'it-card-title', `📘 Buku SOP PT SISTEM ALTA v${sop.version}`));
        hd.appendChild(el('span', 'pt-badge pt-badge-ok', `Verified: ${curAcks.length}/${activeEmps.length}`));
        headCard.appendChild(hd);
        headCard.appendChild(el('div', 'pt-muted', 'Menaikkan versi SOP akan meminta seluruh karyawan aktif menyetujui ulang agar lencana SOP Verified aktif kembali.'));
        const bumpBtn = el('button', 'pt-btn pt-btn-amber pt-btn-sm', `⬆️ Naikkan Versi ke v${(sop.version || 1) + 1}`);
        bumpBtn.type = 'button'; bumpBtn.style.marginTop = '8px';
        bumpBtn.onclick = () => confirm2Step(
            `Naikkan SOP ke v${(sop.version || 1) + 1}?`,
            'Seluruh karyawan aktif harus menyetujui ulang versi SOP terbaru.',
            async () => {
                const res = await apiPost('/pt-alta/admin/sop', { action: 'bump_version' });
                if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal naikkan versi.', true);
                toast(`Versi SOP naik ke v${res.data.sop.version}.`, false);
                refreshAll();
            }
        );
        headCard.appendChild(bumpBtn);
        box.appendChild(headCard);

        const formCard = el('div', 'it-card');
        formCard.appendChild(el('div', 'it-card-title', `➕ Tambah / Ubah Pasal SOP (${items.length}/30)`));
        const sId = el('input', 'pt-input'); sId.maxLength = 32; sId.placeholder = 'Kode pasal opsional (kosong = pasal baru)';
        const sg = el('div', 'pt-grid-2');
        const sTitle = el('input', 'pt-input'); sTitle.maxLength = 80; sTitle.placeholder = 'Judul Aturan SOP';
        const sCat = el('input', 'pt-input'); sCat.maxLength = 32; sCat.placeholder = 'Kategori (mis. Absensi, Keamanan)'; sCat.value = 'Umum';
        sg.appendChild(sTitle); sg.appendChild(sCat);
        const sBody = el('textarea', 'pt-textarea'); sBody.maxLength = 280; sBody.placeholder = 'Isi aturan (maks 280 karakter)...';
        formCard.appendChild(sId);
        formCard.appendChild(sg);
        formCard.appendChild(sBody);
        const sSave = el('button', 'pt-btn pt-btn-ok pt-btn-sm', 'Simpan Pasal SOP');
        sSave.type = 'button'; sSave.style.marginTop = '8px';
        sSave.onclick = async () => {
            const res = await apiPost('/pt-alta/admin/sop', {
                action: 'save_item',
                id: sId.value.trim(),
                title: sTitle.value.trim(),
                category: sCat.value.trim() || 'Umum',
                body: sBody.value.trim()
            });
            if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal simpan pasal SOP.', true);
            toast('Pasal SOP disimpan.', false);
            refreshAll();
        };
        formCard.appendChild(sSave);
        box.appendChild(formCard);

        const listCard = el('div', 'it-card');
        listCard.appendChild(el('div', 'it-card-title', '📜 Daftar Pasal SOP Aktif'));
        if (!items.length) {
            listCard.appendChild(el('div', 'pt-muted', 'Belum ada pasal SOP.'));
        } else {
            items.forEach(it => {
                const row = el('div', 'pt-sop-item');
                row.style.marginTop = '8px';
                const rh = el('div', 'pt-card-head');
                rh.appendChild(el('strong', '', `${it.title} [${it.category || 'Umum'}]`));
                rh.appendChild(el('span', 'pt-badge', it.id));
                row.appendChild(rh);
                row.appendChild(el('div', 'pt-muted', it.body));
                const br = el('div', 'pt-btn-row');
                const editB = el('button', 'pt-btn pt-btn-sm', 'Edit di Form');
                editB.type = 'button';
                editB.onclick = () => {
                    sId.value = it.id || '';
                    sTitle.value = it.title || '';
                    sCat.value = it.category || 'Umum';
                    sBody.value = it.body || '';
                    formCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                };
                const delB = el('button', 'pt-btn pt-btn-danger pt-btn-sm', 'Hapus');
                delB.type = 'button';
                delB.onclick = async () => {
                    await apiPost('/pt-alta/admin/sop', { action: 'delete_item', id: it.id });
                    toast('Pasal SOP dihapus.', false);
                    refreshAll();
                };
                br.appendChild(editB); br.appendChild(delB);
                row.appendChild(br);
                listCard.appendChild(row);
            });
        }
        box.appendChild(listCard);

        const ackCard = el('div', 'it-card');
        ackCard.appendChild(el('div', 'it-card-title', `✅ Tanda Tangan Persetujuan SOP v${sop.version} (${curAcks.length})`));
        if (!curAcks.length) {
            ackCard.appendChild(el('div', 'pt-muted', 'Belum ada karyawan yang menyetujui versi SOP ini.'));
        } else {
            curAcks.forEach(a => {
                ackCard.appendChild(el('div', 'pt-muted', `✓ ${a.nickname} (${a.memberCode}) · ${a.wita || '-'}`));
            });
        }
        box.appendChild(ackCard);
    }

    // ---------- PART 5: INVENTARIS & ASET KANTOR ----------
    function renderAssetsAdmin(box) {
        const assets = state.assets || [];
        const activeEmps = (state.employees || []).filter(e => e && e.status === 'active');

        const fc = el('div', 'it-card');
        fc.appendChild(el('div', 'it-card-title', `💻 Tambah / Perbarui Inventaris Kantor (${assets.length}/80)`));
        const ag = el('div', 'pt-grid-2');
        const aCode = el('input', 'pt-input'); aCode.maxLength = 16; aCode.placeholder = 'Kode Aset (mis. AST-006)';
        const aName = el('input', 'pt-input'); aName.maxLength = 60; aName.placeholder = 'Nama Aset (mis. Monitor 24")';
        const aCond = el('select', 'pt-select');
        ['Baik', 'Perlu Servis', 'Rusak'].forEach(v => {
            const o = document.createElement('option'); o.value = v; o.textContent = v; aCond.appendChild(o);
        });
        const aHolder = el('select', 'pt-select');
        const noneO = document.createElement('option'); noneO.value = ''; noneO.textContent = 'Tersedia (Tidak Dipinjam)'; aHolder.appendChild(noneO);
        activeEmps.forEach(e => {
            const o = document.createElement('option'); o.value = e.memberCode; o.textContent = `${e.nickname} (${e.memberCode})`; aHolder.appendChild(o);
        });
        ag.appendChild(aCode); ag.appendChild(aName); ag.appendChild(aCond); ag.appendChild(aHolder);
        fc.appendChild(ag);
        const aSave = el('button', 'pt-btn pt-btn-ok pt-btn-sm', '+ Simpan Aset');
        aSave.type = 'button'; aSave.style.marginTop = '8px';
        aSave.onclick = async () => {
            const res = await apiPost('/pt-alta/admin/asset', {
                action: 'save',
                assetCode: aCode.value.trim(),
                name: aName.value.trim(),
                condition: aCond.value,
                holderMemberCode: aHolder.value
            });
            if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal simpan aset.', true);
            toast('Data inventaris disimpan.', false);
            refreshAll();
        };
        fc.appendChild(aSave);
        box.appendChild(fc);

        const lc = el('div', 'it-card');
        lc.appendChild(el('div', 'it-card-title', '📦 Daftar Inventaris & Laporan Kerusakan'));
        if (!assets.length) {
            lc.appendChild(el('div', 'pt-muted', 'Belum ada aset terdaftar.'));
        } else {
            assets.forEach(a => {
                const row = el('div', 'pt-asset-row');
                row.style.marginTop = '8px';
                const hd = el('div', 'pt-card-head');
                hd.appendChild(el('strong', '', `${a.assetCode} · ${a.name}`));
                const condCls = a.condition === 'Baik' ? 'pt-badge-ok' : (a.condition === 'Rusak' ? 'pt-badge-err' : 'pt-badge-amber');
                hd.appendChild(el('span', `pt-badge ${condCls}`, a.condition || 'Baik'));
                row.appendChild(hd);
                row.appendChild(el('div', 'pt-muted', `Status: ${a.status || 'Tersedia'}${a.holderMemberCode ? ` · Pemegang: ${a.holderName || a.holderMemberCode} (${a.holderMemberCode})` : ''}`));

                const openReps = (Array.isArray(a.damageReports) ? a.damageReports : []).filter(r => r && r.status === 'OPEN');
                if (openReps.length) {
                    const repBox = el('div', 'it-danger-zone');
                    repBox.style.marginTop = '6px';
                    repBox.appendChild(el('div', 'pt-badge pt-badge-err', `🔧 ${openReps.length} Laporan Kerusakan Aktif`));
                    openReps.forEach(r => {
                        repBox.appendChild(el('div', 'pt-muted', `${r.nickname}: ${r.note} (${r.wita || '-'})`));
                    });
                    const resBtn = el('button', 'pt-btn pt-btn-ok pt-btn-sm', 'Selesaikan Laporan (Set Baik)');
                    resBtn.type = 'button'; resBtn.style.marginTop = '6px';
                    resBtn.onclick = async () => {
                        const res = await apiPost('/pt-alta/admin/asset', { action: 'resolve_report', assetCode: a.assetCode, condition: 'Baik' });
                        if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal menyelesaikan laporan.', true);
                        toast(`Laporan ${a.assetCode} ditandai selesai (Baik).`, false);
                        refreshAll();
                    };
                    repBox.appendChild(resBtn);
                    row.appendChild(repBox);
                }

                const br = el('div', 'pt-btn-row');
                const selH = el('select', 'pt-select');
                selH.style.flex = '1';
                const optFree = document.createElement('option'); optFree.value = ''; optFree.textContent = 'Kembalikan (Tersedia)'; selH.appendChild(optFree);
                activeEmps.forEach(e => {
                    const o = document.createElement('option'); o.value = e.memberCode; o.textContent = `Pinjam: ${e.nickname}`;
                    if (e.memberCode === a.holderMemberCode) o.selected = true;
                    selH.appendChild(o);
                });
                selH.onchange = async () => {
                    const res = await apiPost('/pt-alta/admin/asset', {
                        action: 'save',
                        assetCode: a.assetCode,
                        name: a.name,
                        condition: a.condition,
                        holderMemberCode: selH.value
                    });
                    if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal memperbarui pemegang aset.', true);
                    toast(`Pemegang ${a.assetCode} diperbarui.`, false);
                    refreshAll();
                };
                const delB = el('button', 'pt-btn pt-btn-danger pt-btn-sm', 'Hapus');
                delB.type = 'button';
                delB.onclick = () => confirm2Step(`Hapus aset ${a.assetCode}?`, `${a.name} akan dihapus dari daftar inventaris.`, async () => {
                    const res = await apiPost('/pt-alta/admin/asset', { action: 'delete', assetCode: a.assetCode });
                    if (!res.ok || !res.data || !res.data.ok) return toast((res.data && res.data.error) || 'Gagal menghapus aset.', true);
                    toast(`Aset ${a.assetCode} dihapus.`, false);
                    refreshAll();
                });
                br.appendChild(selH); br.appendChild(delB);
                row.appendChild(br);
                lc.appendChild(row);
            });
        }
        box.appendChild(lc);
    }

    global.ALTA_ADMIN_PT = { refreshAll, openSection, getSummaryCounts };
})(window);
