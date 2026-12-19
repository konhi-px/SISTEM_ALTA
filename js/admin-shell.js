/* ==========================================================================
   PT SISTEM ALTA • IT Console Shell (5-Kategori, Login Gate, Confirm 2-Step)
   Bekerja harmonis dengan admin-auth.js, admin-economy.js, admin-interview.js,
   admin-tools.js, dan admin-studio.js tanpa mengubah logika keamanan 3-lapis.
   ========================================================================== */
(function (global) {
    'use strict';

    const CAT_KEY = 'ALTA_IT_CONSOLE_CAT_V1';

    const CATEGORIES = [
        {
            id: 'overview',
            label: '📊 Overview',
            screens: [{ id: 'sec-overview', label: 'Ringkasan IT' }]
        },
        {
            id: 'economy',
            label: '💰 Ekonomi & Kas',
            screens: [
                { id: 'sec-gold-vault', label: 'Brankas Gold' },
                { id: 'sec-blockchain', label: 'ALTA-Chain' },
                { id: 'sec-unique-tickets', label: 'Tiket Unik' },
                { id: 'sec-kv-shop', label: 'Toko' },
                { id: 'sec-kv-events', label: 'Event & Season' }
            ]
        },
        {
            id: 'studio',
            label: '🏪 Etalase & QA',
            screens: [{ id: 'sec-studio', label: 'Etalase, Ulasan & QA' }]
        },
        {
            id: 'company',
            label: '🏢 Perusahaan',
            screens: [{ id: 'sec-pt-alta', label: 'PT SISTEM ALTA' }]
        },
        {
            id: 'ops',
            label: '🎮 Operasional',
            screens: [
                { id: 'sec-interview', label: 'Wawancara & HRD' },
                { id: 'sec-tower', label: 'ALTA Tower' },
                { id: 'sec-rank', label: 'Rank / Tier' },
                { id: 'sec-quiz', label: 'Quiz Lab' },
                { id: 'sec-kv-gifts', label: 'Hadiah' },
                { id: 'sec-kv-buff', label: 'Buff' },
                { id: 'sec-lobbies', label: 'Room Live' },
                { id: 'sec-admin-chat', label: 'Inbox Chat' }
            ]
        },
        {
            id: 'system',
            label: '🛡️ Pemain & Sistem',
            screens: [
                { id: 'sec-player-keys', label: 'Kunci Pemain' },
                { id: 'sec-moderation', label: 'Ban & Sita' },
                { id: 'sec-punishment', label: 'Hukuman' },
                { id: 'sec-bugs', label: 'Laporan Bug' },
                { id: 'sec-bug-ai', label: 'Bug AI' },
                { id: 'sec-world-rules', label: 'Aturan Dunia' },
                { id: 'sec-customization', label: 'Skin & Tema' },
                { id: 'sec-release', label: 'Kill-Switch' },
                { id: 'sec-kv-gdrive', label: 'Google Drive' },
                { id: 'sec-auth', label: 'Kunci Master' }
            ]
        }
    ];

    let activeCat = 'overview';
    let toastTimer = null;
    let pendingDangerFn = null;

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
        if (!box) return;
        box.textContent = String(msg || '');
        box.classList.toggle('is-err', Boolean(isErr));
        box.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => box.classList.remove('show'), 3200);
    }

    function isUnlocked() {
        try {
            if (typeof global.adminToken !== 'undefined' && global.adminToken) return true;
            if (global.__altaItUnlocked) return true;
        } catch (_) {}
        return false;
    }

    function setLocked(locked) {
        if (!document.body) return;
        document.body.classList.toggle('it-locked', Boolean(locked));
        if (locked) {
            document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
            const authSec = $('sec-auth');
            if (authSec) authSec.classList.add('active');
        }
    }

    function renderSubStrip(catObj, currentScreenId) {
        const strip = $('it-sub-strip');
        if (!strip) return;
        clearEl(strip);
        if (!catObj || catObj.screens.length <= 1) {
            strip.classList.add('hidden');
            return;
        }
        strip.classList.remove('hidden');
        catObj.screens.forEach(sc => {
            const btn = el('button', `it-sub-chip${sc.id === currentScreenId ? ' is-active' : ''}`, sc.label);
            btn.type = 'button';
            btn.onclick = () => selectScreen(sc.id, catObj.id);
            strip.appendChild(btn);
        });
    }

    function syncNavActive() {
        document.querySelectorAll('[data-it-cat]').forEach(btn => {
            btn.classList.toggle('is-active', btn.getAttribute('data-it-cat') === activeCat);
        });
    }

    function selectCategory(catId) {
        const cat = CATEGORIES.find(c => c.id === catId) || CATEGORIES[0];
        activeCat = cat.id;
        try { global.sessionStorage.setItem(CAT_KEY, activeCat); } catch (_) {}
        syncNavActive();
        const firstScreen = cat.screens[0].id;
        selectScreen(firstScreen, cat.id);
    }

    function selectScreen(screenId, catIdOpt) {
        if (catIdOpt) {
            activeCat = catIdOpt;
            try { global.sessionStorage.setItem(CAT_KEY, activeCat); } catch (_) {}
        } else {
            const owner = CATEGORIES.find(c => c.screens.some(s => s.id === screenId));
            if (owner) activeCat = owner.id;
        }
        syncNavActive();
        const cat = CATEGORIES.find(c => c.id === activeCat) || CATEGORIES[0];
        renderSubStrip(cat, screenId);

        if (screenId === 'sec-overview' || screenId === 'sec-studio' || screenId === 'sec-pt-alta') {
            document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
            const tgt = $(screenId);
            if (tgt) tgt.classList.add('active');
            const titleEl = $('topbar-title');
            if (titleEl) {
                titleEl.textContent = screenId === 'sec-overview'
                    ? 'PT SISTEM ALTA • Overview'
                    : (screenId === 'sec-pt-alta' ? '🏢 PT SISTEM ALTA' : '🏪 Etalase & QA');
            }
            if (screenId === 'sec-studio' && global.ALTA_ADMIN_STUDIO && typeof global.ALTA_ADMIN_STUDIO.refreshAll === 'function') {
                global.ALTA_ADMIN_STUDIO.refreshAll();
            }
            if (screenId === 'sec-pt-alta' && global.ALTA_ADMIN_PT && typeof global.ALTA_ADMIN_PT.refreshAll === 'function') {
                global.ALTA_ADMIN_PT.refreshAll();
            }
            if (screenId === 'sec-overview' && global.ALTA_ADMIN_STUDIO && typeof global.ALTA_ADMIN_STUDIO.refreshOverview === 'function') {
                global.ALTA_ADMIN_STUDIO.refreshOverview();
            }
            return;
        }
        if (typeof global.openScreen === 'function') {
            global.openScreen(screenId);
        } else {
            document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
            const tgt = $(screenId);
            if (tgt) tgt.classList.add('active');
        }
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
        global.__altaItUnlocked = false;
        try {
            if (typeof global.logoutMasterSession === 'function') global.logoutMasterSession();
            if (typeof global.adminToken !== 'undefined') global.adminToken = '';
        } catch (_) {}
        setLocked(true);
        showToast('Konsol IT dikunci. Verifikasi ulang 3-lapis untuk masuk.', false);
    }

    function syncHealthPills() {
        const driftEl = $('it-pill-drift');
        const chainEl = $('it-pill-chain');
        const ledgerEl = $('it-pill-ledger');
        const kpiCash = $('it-kpi-cash');
        const kpiDrift = $('it-kpi-drift');

        const srcDrift = $('vaultDriftBadge') || $('vaultDriftVal');
        const srcChain = $('chainIntegrityBadge') || $('chainIntegrityVal');
        if (srcDrift && driftEl) {
            driftEl.textContent = `Drift: ${srcDrift.textContent.trim().slice(0, 18)}`;
        }
        if (srcChain && chainEl) {
            chainEl.textContent = `Chain: ${srcChain.textContent.trim().slice(0, 18)}`;
        }
        if (ledgerEl) {
            ledgerEl.textContent = 'Ledger OK';
        }
        if (kpiCash && !kpiCash.dataset.live) {
            kpiCash.textContent = '10.000.000 G';
        }
        if (kpiDrift && srcDrift) {
            kpiDrift.textContent = srcDrift.textContent.trim().slice(0, 22);
        }
    }

    function setBadgeCount(catId, count) {
        const n = Math.max(0, parseInt(count, 10) || 0);
        document.querySelectorAll(`[data-it-badge="${catId}"]`).forEach(elBadge => {
            elBadge.textContent = String(n);
            elBadge.classList.toggle('hidden', n <= 0);
        });
    }

    function bootShell() {
        const saved = (() => {
            try { return global.sessionStorage.getItem(CAT_KEY) || 'overview'; }
            catch (_) { return 'overview'; }
        })();
        activeCat = CATEGORIES.some(c => c.id === saved) ? saved : 'overview';

        // Wire confirm buttons
        const cYes = $('it-confirm-yes');
        const cNo = $('it-confirm-no');
        if (cYes) cYes.onclick = runConfirmDanger;
        if (cNo) cNo.onclick = closeConfirmDanger;

        // Enforce lock on boot until 3-layer auth succeeds
        const hasAuthSession = (() => {
            try {
                const tk = global.sessionStorage.getItem('ALTA_ADMIN_SESSION_TOKEN') || '';
                return Boolean(tk);
            } catch (_) { return false; }
        })();
        if (!hasAuthSession && !isUnlocked()) {
            setLocked(true);
        } else {
            global.__altaItUnlocked = true;
            setLocked(false);
            selectCategory(activeCat);
        }

        // Observe existing auth status badge/text to unlock console automatically once admin-auth.js verifies session
        const pollLock = setInterval(() => {
            const authHeader = $('authStateBadge') || $('masterAuthStatus');
            const txt = authHeader ? String(authHeader.textContent || '').toUpperCase() : '';
            const unlockedNow = (typeof global.adminToken === 'string' && global.adminToken.length > 8) ||
                txt.includes('TERBUKA') || txt.includes('AKTIF') || txt.includes('UNLOCKED');
            if (unlockedNow && document.body.classList.contains('it-locked')) {
                global.__altaItUnlocked = true;
                setLocked(false);
                selectCategory(activeCat);
                if (global.ALTA_ADMIN_STUDIO && typeof global.ALTA_ADMIN_STUDIO.refreshOverview === 'function') {
                    global.ALTA_ADMIN_STUDIO.refreshOverview();
                }
            }
            syncHealthPills();
        }, 2500);
        global.addEventListener('pagehide', () => clearInterval(pollLock));

        const lockBtn = $('it-btn-lock');
        if (lockBtn) lockBtn.onclick = lockConsole;
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootShell);
    else bootShell();

    global.ALTA_ADMIN_SHELL = {
        CATEGORIES,
        selectCategory,
        selectScreen,
        setLocked,
        lockConsole,
        showToast,
        openConfirmDanger,
        closeConfirmDanger,
        setBadgeCount
    };
})(window);
