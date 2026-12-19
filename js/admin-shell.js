/* ==========================================================================
   PT SISTEM ALTA • IT Console Shell v2.13.0 ("1 Layar = 1 Fitur")
   - Stack Navigation: Home Menu (2x2 Grid, 8 kartu) -> 1 layar penuh + ← Menu
   - Login Gate 3-Lapis auto-hide saat status AKTIF & auto-lock saat keluar/00:00:00
   - Toast mengambang 3 detik (menggantikan kotak statis di bawah kartu)
   ========================================================================== */
(function (global) {
    'use strict';

    const HOME_GROUPS = [
        {
            id: 'brankas',
            ico: '💰',
            title: 'Brankas & Kas',
            status: '8 kantong • drift 0 G',
            screens: [
                { id: 'sec-gold-vault', label: 'Brankas Gold' },
                { id: 'sec-blockchain', label: 'ALTA-Chain' },
                { id: 'sec-unique-tickets', label: 'Tiket Unik' }
            ]
        },
        {
            id: 'payroll',
            ico: '🧾',
            title: 'Payroll Manual',
            status: 'Antrean PENDING & buku kas',
            badgeKey: 'payroll',
            ptTab: 'payroll',
            screens: [{ id: 'sec-pt-alta', label: 'Payroll & Pembukuan', ptTab: 'payroll' }]
        },
        {
            id: 'karyawan',
            ico: '👥',
            title: 'Karyawan & Tim',
            status: 'Roster, jabatan & magang',
            ptTab: 'employees',
            screens: [
                { id: 'sec-pt-alta', label: 'Data Karyawan', ptTab: 'employees' },
                { id: 'sec-pt-alta', label: 'Tim & Org Chart', ptTab: 'recruit' }
            ]
        },
        {
            id: 'rekrutmen',
            ico: '🎤',
            title: 'Rekrutmen & Banding',
            status: 'PvA, surat & banding paksa',
            badgeKey: 'rekrutmen',
            screens: [
                { id: 'sec-pt-alta', label: 'Surat & ACC', ptTab: 'letters' },
                { id: 'sec-pt-alta', label: 'Buka Rekrutmen', ptTab: 'recruit' },
                { id: 'sec-interview', label: 'Wawancara & Banding' }
            ]
        },
        {
            id: 'operasional',
            ico: '🏢',
            title: 'Operasional Kantor',
            status: 'Shift, rapat, SOP & aset',
            badgeKey: 'operasional',
            screens: [
                { id: 'sec-pt-alta', label: 'Shift & Lembur', ptTab: 'shifts' },
                { id: 'sec-pt-alta', label: 'Rapat & Kalender', ptTab: 'meetings' },
                { id: 'sec-pt-alta', label: 'Buku SOP', ptTab: 'sop' },
                { id: 'sec-pt-alta', label: 'Inventaris Aset', ptTab: 'assets' },
                { id: 'sec-pt-alta', label: 'Absen/Izin/Vote', ptTab: 'ops' },
                { id: 'sec-pt-alta', label: 'Misi & Proyek', ptTab: 'missions' }
            ]
        },
        {
            id: 'etalase',
            ico: '🏪',
            title: 'Etalase & QA',
            status: 'Produk, ulasan & bounty',
            badgeKey: 'studio',
            screens: [
                { id: 'sec-studio', label: 'Etalase & QA Bounty' },
                { id: 'sec-tower', label: 'ALTA Tower' },
                { id: 'sec-quiz', label: 'Quiz Lab' },
                { id: 'sec-rank', label: 'Rank / Tier' }
            ]
        },
        {
            id: 'toko',
            ico: '🛒',
            title: 'Toko & Kupon',
            status: 'Harga item, skin & hadiah',
            screens: [
                { id: 'sec-kv-shop', label: 'Toko & Kupon' },
                { id: 'sec-kv-events', label: 'Season & Event' },
                { id: 'sec-customization', label: 'Skin & Tema' },
                { id: 'sec-kv-gifts', label: 'Kirim Hadiah' },
                { id: 'sec-kv-buff', label: 'Buff' }
            ]
        },
        {
            id: 'sistem',
            ico: '⚙️',
            title: 'Versi & Sistem',
            status: 'Rilis, audit & keamanan',
            screens: [
                { id: 'sec-release', label: 'Versi & Kill-Switch' },
                { id: 'sec-pt-alta', label: 'Audit & Backup PT', ptTab: 'audit' },
                { id: 'sec-bugs', label: 'Laporan Bug' },
                { id: 'sec-bug-ai', label: 'Bug AI' },
                { id: 'sec-player-keys', label: 'Kunci Pemain' },
                { id: 'sec-moderation', label: 'Ban & Sita' },
                { id: 'sec-punishment', label: 'Hukuman' },
                { id: 'sec-world-rules', label: 'Aturan Dunia' },
                { id: 'sec-lobbies', label: 'Room Live' },
                { id: 'sec-admin-chat', label: 'Inbox Chat' },
                { id: 'sec-kv-gdrive', label: 'Google Drive' },
                { id: 'sec-auth', label: 'Kunci 3-Lapis' }
            ]
        }
    ];

    let activeGroupId = '';
    let activeScreenId = 'sec-home';
    let toastTimer = null;
    let pendingDangerFn = null;
    let inHomeMode = true;

    function $(id) { return document.getElementById(id); }

    function clearEl(node) {
        while (node && node.firstChild) node.removeChild(node.firstChild);
    }

    function el(tag, className, text) {
        const n = document.createElement(tag);
        if (className) n.className = className;
        if (text !== undefined && text !== null) n.textContent = String(text);
        return n;
    }

    function showToast(msg, isErr) {
        const box = $('it-toast');
        if (!box || !msg) return;
        box.textContent = String(msg);
        box.classList.toggle('is-err', Boolean(isErr));
        box.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => box.classList.remove('show'), 3000);
    }

    function isAuthActiveFromDomOrState() {
        try {
            if (typeof global.isAuthorized === 'function') {
                return Boolean(global.isAuthorized());
            }
        } catch (_) {}
        const lbl = $('auth-state-label');
        const txt = lbl ? String(lbl.textContent || '').toUpperCase() : '';
        if (txt.includes('TERKUNCI')) return false;
        if (txt.includes('AKTIF') || txt.includes('1X KLIK')) return true;
        return Boolean(global.__altaItUnlocked);
    }

    function hideAllScreens() {
        document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
        const authSec = $('sec-auth');
        if (authSec) authSec.classList.remove('it-sec-explicit');
    }

    function setStackBarVisible(visible, titleText) {
        const bar = $('it-stack-bar');
        const titleEl = $('it-stack-title');
        if (bar) bar.classList.toggle('hidden', !visible);
        if (titleEl && titleText) titleEl.textContent = String(titleText);
    }

    function setLocked(locked) {
        if (!document.body) return;
        const shouldLock = Boolean(locked);
        document.body.classList.toggle('it-locked', shouldLock);
        const pill = $('auth-state-label');
        if (shouldLock) {
            global.__altaItUnlocked = false;
            inHomeMode = false;
            activeGroupId = '';
            activeScreenId = 'sec-auth';
            hideAllScreens();
            setStackBarVisible(false);
            const strip = $('it-sub-strip');
            if (strip) strip.classList.add('hidden');
            const authSec = $('sec-auth');
            if (authSec) authSec.classList.add('active');
            const topTitle = $('topbar-title');
            if (topTitle) topTitle.textContent = 'PT ALTA ADMIN';
            if (pill) {
                pill.textContent = '🔒 TERKUNCI';
                pill.className = 'it-pill is-warn';
            }
        } else {
            const wasLocked = !global.__altaItUnlocked;
            global.__altaItUnlocked = true;
            if (pill) {
                pill.textContent = '● AKTIF';
                pill.className = 'it-pill is-ok';
            }
            if (wasLocked || activeScreenId === 'sec-auth') {
                goHome({ refreshLive: true });
            }
        }
    }

    function refreshLiveDataAfterUnlock() {
        // Live Network-Only fetches immediately after 3-layer login
        if (global.ALTA_ADMIN_STUDIO && typeof global.ALTA_ADMIN_STUDIO.refreshOverview === 'function') {
            global.ALTA_ADMIN_STUDIO.refreshOverview();
        }
        if (global.ALTA_ADMIN_PT && typeof global.ALTA_ADMIN_PT.refreshAll === 'function') {
            global.ALTA_ADMIN_PT.refreshAll();
        }
        syncHealthPills();
    }

    function goHome(opts) {
        if (!document.body) return;
        if (document.body.classList.contains('it-locked')) {
            if (!isAuthActiveFromDomOrState()) {
                setLocked(true);
                return;
            }
            document.body.classList.remove('it-locked');
            global.__altaItUnlocked = true;
            const pill = $('auth-state-label');
            if (pill) {
                pill.textContent = '● AKTIF';
                pill.className = 'it-pill is-ok';
            }
        }
        inHomeMode = true;
        activeGroupId = '';
        activeScreenId = 'sec-home';
        hideAllScreens();
        setStackBarVisible(false);
        const strip = $('it-sub-strip');
        if (strip) strip.classList.add('hidden');
        const home = $('sec-home');
        if (home) home.classList.add('active');
        const topTitle = $('topbar-title');
        if (topTitle) topTitle.textContent = 'PT ALTA ADMIN';
        if (global.history && global.history.replaceState) {
            try { global.history.replaceState(null, '', '#sec-home'); } catch (_) {}
        }
        try { global.scrollTo({ top: 0, behavior: 'auto' }); } catch (_) {}
        if (opts && opts.refreshLive) {
            refreshLiveDataAfterUnlock();
        } else {
            syncHealthPills();
        }
    }

    function renderGroupSubStrip(group, activeItemIdx) {
        const strip = $('it-sub-strip');
        if (!strip) return;
        clearEl(strip);
        if (!group || !Array.isArray(group.screens) || group.screens.length <= 1) {
            strip.classList.add('hidden');
            return;
        }
        strip.classList.remove('hidden');
        group.screens.forEach((sc, idx) => {
            const btn = el('button', `it-sub-chip${idx === activeItemIdx ? ' is-active' : ''}`, sc.label);
            btn.type = 'button';
            btn.onclick = () => openGroupItem(group.id, idx);
            strip.appendChild(btn);
        });
    }

    function openGroupItem(groupId, itemIndex) {
        if (!document.body || document.body.classList.contains('it-locked')) {
            setLocked(true);
            return;
        }
        const group = HOME_GROUPS.find(g => g.id === groupId);
        if (!group) return goHome();
        const idx = Math.max(0, Math.min(group.screens.length - 1, parseInt(itemIndex, 10) || 0));
        const item = group.screens[idx];

        inHomeMode = false;
        activeGroupId = group.id;
        activeScreenId = item.id;
        hideAllScreens();
        setStackBarVisible(true, `${group.ico} ${group.title}`);
        renderGroupSubStrip(group, idx);

        const topTitle = $('topbar-title');
        if (topTitle) topTitle.textContent = group.title;

        const targetEl = $(item.id);
        if (item.id === 'sec-auth' && targetEl) {
            targetEl.classList.add('it-sec-explicit');
        }

        if (item.id === 'sec-pt-alta') {
            if (targetEl) targetEl.classList.add('active');
            if (global.ALTA_ADMIN_PT && typeof global.ALTA_ADMIN_PT.openSection === 'function') {
                global.ALTA_ADMIN_PT.openSection(item.ptTab || group.ptTab || 'recruit');
            } else if (global.ALTA_ADMIN_PT && typeof global.ALTA_ADMIN_PT.refreshAll === 'function') {
                global.ALTA_ADMIN_PT.refreshAll();
            }
            try { global.scrollTo({ top: 0, behavior: 'auto' }); } catch (_) {}
            return;
        }

        if (item.id === 'sec-studio' || item.id === 'sec-overview') {
            if (targetEl) targetEl.classList.add('active');
            if (item.id === 'sec-studio' && global.ALTA_ADMIN_STUDIO && typeof global.ALTA_ADMIN_STUDIO.refreshAll === 'function') {
                global.ALTA_ADMIN_STUDIO.refreshAll();
            }
            try { global.scrollTo({ top: 0, behavior: 'auto' }); } catch (_) {}
            return;
        }

        if (typeof global.openScreen === 'function') {
            global.openScreen(item.id, `${group.ico} ${item.label}`, { skipScroll: true });
            // Re-assert stack chrome in case legacy openScreen modified topbar/active
            setStackBarVisible(true, `${group.ico} ${group.title}`);
            renderGroupSubStrip(group, idx);
            if (item.id === 'sec-auth' && targetEl) {
                targetEl.classList.add('it-sec-explicit');
            }
        } else if (targetEl) {
            targetEl.classList.add('active');
        }
        try { global.scrollTo({ top: 0, behavior: 'auto' }); } catch (_) {}
    }

    function openGroup(groupId) {
        return openGroupItem(groupId, 0);
    }

    function selectCategory(catId) {
        const map = {
            overview: '',
            economy: 'brankas',
            studio: 'etalase',
            company: 'karyawan',
            ops: 'rekrutmen',
            system: 'sistem'
        };
        const mapped = map[catId];
        if (mapped === '') return goHome();
        return openGroup(mapped || catId);
    }

    function selectScreen(screenId) {
        if (screenId === 'sec-overview' || screenId === 'sec-home') return goHome();
        for (let i = 0; i < HOME_GROUPS.length; i++) {
            const g = HOME_GROUPS[i];
            const idx = g.screens.findIndex(s => s.id === screenId);
            if (idx >= 0) return openGroupItem(g.id, idx);
        }
        return openGroup('sistem');
    }

    function openConfirmDanger(title, detail, onConfirm) {
        const bd = $('it-confirm-backdrop');
        const t = $('it-confirm-title');
        const d = $('it-confirm-detail');
        if (!bd || !t || !d) return;
        t.textContent = String(title || 'Konfirmasi Tindakan');
        d.textContent = String(detail || 'Pastikan Anda sudah memeriksa dampak tindakan ini.');
        pendingDangerFn = typeof onConfirm === 'function' ? onConfirm : null;
        bd.classList.add('open');
    }

    function closeConfirmDanger() {
        const bd = $('it-confirm-backdrop');
        if (bd) bd.classList.remove('open');
        pendingDangerFn = null;
    }

    function runConfirmDanger() {
        const fn = pendingDangerFn;
        closeConfirmDanger();
        if (fn) fn();
    }

    function lockConsole() {
        try {
            if (typeof global.logoutAdmin === 'function') {
                global.logoutAdmin(false);
            } else if (typeof global.logoutMasterSession === 'function') {
                global.logoutMasterSession();
            }
            if (typeof global.adminToken !== 'undefined') global.adminToken = '';
        } catch (_) {}
        setLocked(true);
        showToast('Sesi Admin dikunci. Verifikasi ulang 3-lapis untuk masuk.', false);
    }

    function updateHomeMetrics(counts) {
        const pendEl = $('it-home-pending');
        if (pendEl && counts) {
            pendEl.textContent = `${counts.totalPending || 0} item`;
        }
        const stPay = $('it-status-payroll');
        if (stPay && counts) {
            stPay.textContent = counts.pendingPay > 0 ? `${counts.pendingPay} slip menunggu` : '0 slip pending';
        }
        const stEmp = $('it-status-karyawan');
        if (stEmp && counts) {
            stEmp.textContent = `${counts.empActive || 0} karyawan aktif`;
        }
        const stRek = $('it-status-rekrutmen');
        if (stRek && counts) {
            stRek.textContent = counts.readyAcc > 0 ? `${counts.readyAcc} surat siap ACC` : 'PvA, surat & banding';
        }
        const stOps = $('it-status-operasional');
        if (stOps && counts) {
            const o = (counts.pendingReq || 0) + (counts.pendingOt || 0) + (counts.openDmg || 0);
            stOps.textContent = o > 0 ? `${o} antrean baru` : 'Shift, rapat, SOP & aset';
        }
    }

    function syncHealthPills() {
        const driftEl = $('it-pill-drift');
        const chainEl = $('it-pill-chain');
        const homeHash = $('it-home-hash');
        const srcDrift = $('vaultDriftBadge') || $('vaultDriftVal');
        const srcChain = $('chainIntegrityBadge') || $('chainIntegrityVal');
        if (srcDrift && driftEl) {
            driftEl.textContent = `Drift: ${srcDrift.textContent.trim().slice(0, 18)}`;
        }
        if (srcChain && chainEl) {
            const cTxt = srcChain.textContent.trim().slice(0, 18);
            chainEl.textContent = `Chain: ${cTxt}`;
            if (homeHash) homeHash.textContent = cTxt.toUpperCase().includes('MATCH') ? 'MATCH' : cTxt;
        }
    }

    function setBadgeCount(key, count) {
        const n = Math.max(0, parseInt(count, 10) || 0);
        document.querySelectorAll(`[data-it-badge="${key}"]`).forEach(elBadge => {
            elBadge.textContent = String(n);
            elBadge.classList.toggle('hidden', n <= 0);
        });
    }

    function renderHomeMenu() {
        const grid = $('it-home-grid');
        if (!grid) return;
        clearEl(grid);
        HOME_GROUPS.forEach(g => {
            const card = el('button', 'it-menu-card');
            card.type = 'button';
            card.setAttribute('data-it-group', g.id);
            card.onclick = () => openGroup(g.id);

            const top = el('div', 'it-menu-card-top');
            top.appendChild(el('span', 'it-menu-ico', g.ico));
            if (g.badgeKey) {
                const badge = el('span', 'it-nav-badge hidden', '0');
                badge.setAttribute('data-it-badge', g.badgeKey);
                top.appendChild(badge);
            }
            card.appendChild(top);

            const title = el('div', 'it-menu-title', g.title);
            const status = el('div', 'it-menu-status', g.status);
            status.id = `it-status-${g.id}`;
            card.appendChild(title);
            card.appendChild(status);
            grid.appendChild(card);
        });
    }

    function bootShell() {
        renderHomeMenu();

        const cYes = $('it-confirm-yes');
        const cNo = $('it-confirm-no');
        if (cYes) cYes.onclick = runConfirmDanger;
        if (cNo) cNo.onclick = closeConfirmDanger;

        const backBtn = $('it-stack-back');
        if (backBtn) backBtn.onclick = () => goHome();

        const lockBtn = $('it-btn-lock');
        if (lockBtn) lockBtn.onclick = lockConsole;

        // Fail-closed initial lock until admin-auth.js confirms active 3-layer session
        if (!isAuthActiveFromDomOrState()) {
            setLocked(true);
        } else {
            setLocked(false);
        }

        // Light safeguard check tied to REAL #auth-state-label / isAuthorized()
        const pollLock = setInterval(() => {
            const authedNow = isAuthActiveFromDomOrState();
            const currentlyLocked = document.body.classList.contains('it-locked');
            if (authedNow && currentlyLocked) {
                setLocked(false);
            } else if (!authedNow && !currentlyLocked) {
                setLocked(true);
            } else {
                syncHealthPills();
            }
        }, 1200);
        global.addEventListener('pagehide', () => clearInterval(pollLock));
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootShell);
    else bootShell();

    global.ALTA_ADMIN_SHELL = {
        HOME_GROUPS,
        CATEGORIES: HOME_GROUPS,
        goHome,
        openGroup,
        openGroupItem,
        selectCategory,
        selectScreen,
        setLocked,
        lockConsole,
        showToast,
        openConfirmDanger,
        closeConfirmDanger,
        setBadgeCount,
        updateHomeMetrics,
        refreshLiveDataAfterUnlock
    };
})(window);
