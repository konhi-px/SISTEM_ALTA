/* ==========================================================================
   PT SISTEM ALTA • Admin Studio Controller (Etalase, Ulasan, QA Bounty & Banding Paksa)
   - Zero innerHTML (100% textContent / DOM node aman)
   - QA Bounty WAJIB 2-step manual confirm + fresh 3-layer session + payoutId idempotent
   - Banding Paksa: 3 aksi manual (NO auto-hire, NO auto-payroll)
   ========================================================================== */
(function (global) {
    'use strict';

    const API_BASE = 'https://alta-social-backend.opguwehmc.workers.dev';
    let catalogCache = [];
    let weeklyTargetCache = null;
    let qaCache = [];
    let appealsCache = [];
    let activeFilterCat = 'ALL';
    let searchTerm = '';
    const PROMO_TAGS = ['Normal', 'PROMO', 'EVENT', 'DOUBLE QA BOUNTY', 'UPDATE BARU'];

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

    function getAuthHeaders() {
        const h = { 'Content-Type': 'application/json' };
        try {
            if (typeof global.buildAdminHeaders === 'function') {
                return Object.assign(h, global.buildAdminHeaders());
            }
            const tk = global.adminToken || global.sessionStorage.getItem('ALTA_ADMIN_SESSION_TOKEN') || '';
            if (tk) h['Authorization'] = `Bearer ${tk}`;
        } catch (_) {}
        return h;
    }

    function toast(msg, isErr) {
        if (global.ALTA_ADMIN_SHELL && typeof global.ALTA_ADMIN_SHELL.showToast === 'function') {
            global.ALTA_ADMIN_SHELL.showToast(msg, isErr);
        }
    }

    function confirmStep2(title, detail, fn) {
        if (global.ALTA_ADMIN_SHELL && typeof global.ALTA_ADMIN_SHELL.openConfirmDanger === 'function') {
            global.ALTA_ADMIN_SHELL.openConfirmDanger(title, detail, fn);
        } else {
            fn();
        }
    }

    async function fetchCatalog() {
        try {
            const res = await fetch(`${API_BASE}/studio/catalog?t=${Date.now()}`, { cache: 'no-store' });
            const d = await res.json().catch(() => null);
            if (res.ok && d && d.ok) {
                if (Array.isArray(d.catalog)) catalogCache = d.catalog;
                if (d.weeklyTarget) weeklyTargetCache = d.weeklyTarget;
            }
        } catch (_) {}
        return catalogCache;
    }

    async function fetchQa() {
        try {
            const res = await fetch(`${API_BASE}/studio/qa?t=${Date.now()}`, { headers: getAuthHeaders(), credentials: 'include', cache: 'no-store' });
            const d = await res.json().catch(() => null);
            if (res.ok && d && d.ok && Array.isArray(d.tickets)) qaCache = d.tickets;
        } catch (_) {}
        return qaCache;
    }

    async function fetchAppeals() {
        try {
            const res = await fetch(`${API_BASE}/studio/appeal?t=${Date.now()}`, { headers: getAuthHeaders(), credentials: 'include', cache: 'no-store' });
            const d = await res.json().catch(() => null);
            if (res.ok && d && d.ok && Array.isArray(d.appeals)) appealsCache = d.appeals;
        } catch (_) {}
        return appealsCache;
    }

    function renderAppealsInto(containerId) {
        const box = $(containerId);
        if (!box) return;
        clearEl(box);
        const pending = appealsCache.filter(a => a && a.status === 'pending');
        if (!pending.length) {
            box.appendChild(el('div', 'muted', 'Tidak ada antrean Banding Paksa aktif.'));
            return;
        }
        const wrap = el('div', 'it-appeal-alert');
        wrap.appendChild(el('div', 'it-appeal-head', `🚨 SISTEM MEMAKSA: Pelamar Ditolak Menuntut Diterima! (${pending.length})`));
        pending.forEach(ap => {
            const item = el('div', 'it-appeal-item');
            item.appendChild(el('div', 'it-appeal-meta', `${ap.nickname} (${ap.memberCode}) • Hasil: ${ap.verdict} • Skill: ${(ap.skills || []).join(', ') || '-'}`));
            item.appendChild(el('div', 'it-appeal-quote', `Jawaban: "${ap.lastAnswer || '-'}"`));
            item.appendChild(el('div', 'muted', `Alasan HRD: ${ap.reason || '-'}`));

            const btns = el('div', 'it-btn-row');
            const bAcc = el('button', 'it-btn it-btn-sm it-btn-green', '✅ Terima Jalur Khusus');
            bAcc.type = 'button';
            bAcc.onclick = () => confirmStep2(
                'Terima Jalur Khusus?',
                `Status profil fiktif ${ap.nickname} akan diubah ke "Magang" (TANPA auto-payroll / tanpa cetak Gold).`,
                () => handleAppealAction(ap.id, 'accept', 'Diterima lewat jalur khusus IT.')
            );
            const bChal = el('button', 'it-btn it-btn-sm it-btn-cyan', '⚔️ Tantang PvA');
            bChal.type = 'button';
            bChal.onclick = () => handleAppealAction(ap.id, 'challenge', 'Silakan buktikan di tantangan PvA.');
            const bRej = el('button', 'it-btn it-btn-sm it-btn-danger', '🪨 Tolak Permanen');
            bRej.type = 'button';
            bRej.onclick = () => handleAppealAction(ap.id, 'reject', 'Banding ditolak oleh Manajemen IT.');
            btns.appendChild(bAcc);
            btns.appendChild(bChal);
            btns.appendChild(bRej);
            item.appendChild(btns);
            wrap.appendChild(item);
        });
        box.appendChild(wrap);
    }

    async function handleAppealAction(appealId, action, adminNote) {
        try {
            const res = await fetch(`${API_BASE}/studio/appeal/action`, {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify({ appealId, action, adminNote })
            });
            const d = await res.json().catch(() => null);
            if (!res.ok || !d || !d.ok) return toast((d && d.error) || 'Gagal memproses banding.', true);
            toast(`Banding diproses (${action}).`, false);
            await refreshOverview();
        } catch (_) {
            toast('Gagal menghubungi server.', true);
        }
    }

    function renderCatalogEditor() {
        const box = $('it-studio-catalog-list');
        if (!box) return;
        clearEl(box);

        // Weekly Target Studio Editor (Part 3)
        const wt = weeklyTargetCache || { title: 'Uji Portal Resmi PT SISTEM ALTA v2.13.0', desc: '', progress: 40, rewardLabel: '' };
        const wtBox = el('div', 'it-row');
        const wtHead = el('div', 'it-row-head');
        wtHead.appendChild(el('strong', '', '🎯 Target Studio Mingguan (Portal Utama)'));
        wtHead.appendChild(el('span', 'it-pill is-warn', `${Math.max(0, Math.min(100, parseInt(wt.progress, 10) || 0))}%`));
        wtBox.appendChild(wtHead);

        const wtTitle = el('input', 'inp'); wtTitle.maxLength = 72; wtTitle.placeholder = 'Judul target mingguan...'; wtTitle.value = wt.title || '';
        const wtDesc = el('input', 'inp'); wtDesc.maxLength = 160; wtDesc.placeholder = 'Deskripsi singkat...'; wtDesc.value = wt.desc || '';
        const wtGrid = el('div', 'it-grid-2');
        const wtProg = el('input', 'inp'); wtProg.type = 'number'; wtProg.min = '0'; wtProg.max = '100'; wtProg.value = String(wt.progress || 0); wtProg.placeholder = 'Progres 0-100';
        const wtRew = el('input', 'inp'); wtRew.maxLength = 48; wtRew.placeholder = 'Label Hadiah (mis. Gelar Tester Emas)'; wtRew.value = wt.rewardLabel || '';
        wtGrid.appendChild(wtProg); wtGrid.appendChild(wtRew);
        const wtSave = el('button', 'it-btn it-btn-sm it-btn-cyan', '💾 Simpan Target Mingguan');
        wtSave.type = 'button';
        wtSave.onclick = async () => {
            try {
                const res = await fetch(`${API_BASE}/studio/target`, {
                    method: 'POST',
                    headers: getAuthHeaders(),
                    body: JSON.stringify({
                        title: wtTitle.value,
                        desc: wtDesc.value,
                        progress: Math.max(0, Math.min(100, parseInt(wtProg.value, 10) || 0)),
                        rewardLabel: wtRew.value
                    })
                });
                const d = await res.json().catch(() => null);
                if (!res.ok || !d || !d.ok) return toast((d && d.error) || 'Gagal simpan target.', true);
                weeklyTargetCache = d.weeklyTarget;
                toast('Target Studio Mingguan diperbarui.', false);
                renderCatalogEditor();
            } catch (_) {
                toast('Koneksi gagal.', true);
            }
        };
        wtBox.appendChild(wtTitle);
        wtBox.appendChild(wtDesc);
        wtBox.appendChild(wtGrid);
        wtBox.appendChild(wtSave);
        box.appendChild(wtBox);

        if (!catalogCache.length) {
            box.appendChild(el('div', 'muted', 'Katalog belum dimuat. Klik Muat Ulang.'));
            return;
        }
        catalogCache.forEach(item => {
            const row = el('div', 'it-row');
            const head = el('div', 'it-row-head');
            head.appendChild(el('strong', '', `${item.name} (${item.id})`));
            head.appendChild(el('span', 'it-pill', `★ ${Number(item.avgRating || 0).toFixed(1)} (${item.reviewCount || 0})`));
            row.appendChild(head);

            const nameInp = el('input', 'inp');
            nameInp.value = item.name;
            nameInp.maxLength = 48;
            const statusSel = el('select', 'sel');
            ['Live', 'Beta', 'Segera Hadir'].forEach(st => {
                const o = el('option', '', st);
                o.value = st;
                if (st === item.status) o.selected = true;
                statusSel.appendChild(o);
            });
            const promoSel = el('select', 'sel');
            PROMO_TAGS.forEach(tg => {
                const o = el('option', '', `Label Promo: ${tg}`);
                o.value = tg;
                if (tg === (item.promoTag || 'Normal')) o.selected = true;
                promoSel.appendChild(o);
            });
            const descInp = el('textarea', 'tx');
            descInp.value = item.desc || '';
            descInp.maxLength = 160;

            const saveBtn = el('button', 'it-btn it-btn-sm it-btn-amber', '💾 Simpan Produk');
            saveBtn.type = 'button';
            saveBtn.onclick = async () => {
                try {
                    const res = await fetch(`${API_BASE}/studio/catalog`, {
                        method: 'POST',
                        headers: getAuthHeaders(),
                        body: JSON.stringify({ item: { id: item.id, name: nameInp.value, status: statusSel.value, promoTag: promoSel.value, desc: descInp.value } })
                    });
                    const d = await res.json().catch(() => null);
                    if (!res.ok || !d || !d.ok) return toast((d && d.error) || 'Gagal simpan katalog.', true);
                    catalogCache = d.catalog || catalogCache;
                    toast(`Katalog "${item.id}" diperbarui.`, false);
                    renderCatalogEditor();
                } catch (_) {
                    toast('Koneksi gagal.', true);
                }
            };

            const fGrid = el('div', 'it-grid-2');
            fGrid.appendChild(nameInp);
            fGrid.appendChild(statusSel);
            row.appendChild(fGrid);
            row.appendChild(promoSel);
            row.appendChild(descInp);
            row.appendChild(saveBtn);
            box.appendChild(row);
        });
    }

    async function loadReviewsForModeration(productId) {
        const box = $('it-studio-reviews-list');
        if (!box) return;
        clearEl(box);
        try {
            const res = await fetch(`${API_BASE}/studio/reviews?productId=${encodeURIComponent(productId)}&t=${Date.now()}`, { cache: 'no-store' });
            const d = await res.json().catch(() => null);
            const revs = (res.ok && d && d.ok && Array.isArray(d.reviews)) ? d.reviews : [];
            if (!revs.length) {
                box.appendChild(el('div', 'muted', 'Belum ada ulasan untuk produk ini.'));
                return;
            }
            revs.forEach(r => {
                const row = el('div', 'it-row');
                const h = el('div', 'it-row-head');
                h.appendChild(el('span', 'mono', `${r.nickname} (${r.memberCode}) • ${'★'.repeat(r.rating || 5)}`));
                const delBtn = el('button', 'it-btn it-btn-sm it-btn-danger', 'Hapus');
                delBtn.type = 'button';
                delBtn.onclick = () => confirmStep2(
                    'Hapus Ulasan?',
                    `Ulasan dari ${r.nickname} akan dihapus permanen dari etalase.`,
                    async () => {
                        const dr = await fetch(`${API_BASE}/studio/reviews`, {
                            method: 'DELETE',
                            headers: getAuthHeaders(),
                            body: JSON.stringify({ productId, reviewId: r.id })
                        });
                        if (dr.ok) { toast('Ulasan dihapus.', false); loadReviewsForModeration(productId); }
                        else toast('Gagal menghapus ulasan.', true);
                    }
                );
                h.appendChild(delBtn);
                row.appendChild(h);
                row.appendChild(el('div', '', r.comment || ''));
                box.appendChild(row);
            });
        } catch (_) {
            box.appendChild(el('div', 'muted', 'Gagal memuat ulasan.'));
        }
    }

    function renderQaTickets() {
        const box = $('it-studio-qa-list');
        if (!box) return;
        clearEl(box);
        const filtered = qaCache.filter(t => {
            if (activeFilterCat !== 'ALL' && t.category !== activeFilterCat) return false;
            if (searchTerm) {
                const hay = `${t.title} ${t.description} ${t.nickname} ${t.memberCode}`.toLowerCase();
                if (!hay.includes(searchTerm)) return false;
            }
            return true;
        });
        if (!filtered.length) {
            box.appendChild(el('div', 'muted', 'Tidak ada tiket QA yang cocok dengan filter.'));
            return;
        }
        filtered.forEach(t => {
            const row = el('div', 'it-row');
            const h = el('div', 'it-row-head');
            h.appendChild(el('strong', '', `[${t.category}] ${t.title}`));
            h.appendChild(el('span', `it-pill ${t.status === 'Selesai' ? 'is-ok' : (t.status === 'Ditolak' ? 'is-err' : 'is-warn')}`, t.status));
            row.appendChild(h);
            row.appendChild(el('div', 'muted mono', `${t.nickname} (${t.memberCode}) • ID: ${t.id}${t.bountyGold > 0 ? ` • Bounty: ${t.bountyGold} G` : ''}`));
            row.appendChild(el('div', '', t.description || ''));

            const noteInp = el('input', 'inp');
            noteInp.placeholder = 'Catatan Admin IT (opsional)...';
            noteInp.value = t.adminNote || '';
            row.appendChild(noteInp);

            const modBtns = el('div', 'it-btn-row');
            [['Tervalidasi', 'Validasi Bug', 'it-btn-cyan'], ['Selesai', 'Tandai Selesai', 'it-btn-green'], ['Ditolak', 'Tolak', 'it-btn-danger']].forEach(([st, lbl, cls]) => {
                const b = el('button', `it-btn it-btn-sm ${cls}`, lbl);
                b.type = 'button';
                b.onclick = async () => {
                    const r = await fetch(`${API_BASE}/studio/qa/moderate`, {
                        method: 'POST',
                        headers: getAuthHeaders(),
                        body: JSON.stringify({ ticketId: t.id, status: st, adminNote: noteInp.value })
                    });
                    if (r.ok) { toast(`Tiket ditandai ${st}.`, false); await refreshAll(); }
                    else toast('Gagal memperbarui status tiket.', true);
                };
                modBtns.appendChild(b);
            });
            row.appendChild(modBtns);

            if (!t.bountyPayoutId) {
                const dz = el('div', 'it-danger-zone');
                dz.appendChild(el('div', 'muted', 'Danger Zone — QA Bounty (default 0 G, wajib 2-step + sesi 3-lapis)'));
                const gRow = el('div', 'it-grid-2');
                const amtInp = el('input', 'inp');
                amtInp.type = 'number';
                amtInp.min = '0';
                amtInp.value = '0';
                amtInp.placeholder = 'Nominal Gold (0 = tanpa Gold)';
                const walSel = el('select', 'sel');
                [['vault', 'Brankas Admin'], ['tower_quiz', 'Kas Menara & Kuis']].forEach(([val, lbl]) => {
                    const o = el('option', '', lbl);
                    o.value = val;
                    walSel.appendChild(o);
                });
                gRow.appendChild(amtInp);
                gRow.appendChild(walSel);
                dz.appendChild(gRow);
                const payBtn = el('button', 'it-btn it-btn-sm it-btn-amber', '💰 Berikan QA Bounty');
                payBtn.type = 'button';
                payBtn.onclick = () => {
                    const amt = Math.max(0, Math.floor(Number(amtInp.value) || 0));
                    const src = walSel.value;
                    confirmStep2(
                        'Konfirmasi Pencairan QA Bounty',
                        `Cairkan ${amt.toLocaleString('id-ID')} Gold dari ${src === 'vault' ? 'Brankas Admin' : 'Kas Menara & Kuis'} ke ${t.nickname} (${t.memberCode})? Total kas tetap 10.000.000 G (drift 0 G).`,
                        async () => {
                            const r = await fetch(`${API_BASE}/studio/qa/bounty`, {
                                method: 'POST',
                                headers: getAuthHeaders(),
                                credentials: 'include',
                                body: JSON.stringify({
                                    ticketId: t.id,
                                    amountGold: amt,
                                    walletSource: src,
                                    payoutId: `QAB_${t.id}`,
                                    confirmStep2: true,
                                    adminNote: noteInp.value
                                })
                            });
                            const d = await r.json().catch(() => null);
                            if (!r.ok || !d || !d.ok) return toast((d && d.error) || 'QA Bounty ditolak.', true);
                            toast(`QA Bounty selesai (${amt.toLocaleString('id-ID')} G).`, false);
                            await refreshAll();
                        }
                    );
                };
                dz.appendChild(payBtn);
                row.appendChild(dz);
            }
            box.appendChild(row);
        });
    }

    async function refreshOverview() {
        await Promise.all([fetchQa(), fetchAppeals()]);
        const qaActive = qaCache.filter(t => t && (t.status === 'Menunggu' || t.status === 'Tervalidasi')).length;
        const apPending = appealsCache.filter(a => a && a.status === 'pending').length;
        const kpiQ = $('it-kpi-queue');
        if (kpiQ) kpiQ.textContent = `${qaActive} QA / ${apPending} Banding`;
        if (global.ALTA_ADMIN_SHELL && typeof global.ALTA_ADMIN_SHELL.setBadgeCount === 'function') {
            global.ALTA_ADMIN_SHELL.setBadgeCount('studio', qaActive);
            global.ALTA_ADMIN_SHELL.setBadgeCount('ops', apPending);
        }
        renderAppealsInto('it-overview-appeals');
        renderAppealsInto('it-ops-appeals');
    }

    async function refreshAll() {
        await Promise.all([fetchCatalog(), fetchQa(), fetchAppeals()]);
        renderCatalogEditor();
        renderQaTickets();
        const revSel = $('it-studio-rev-product');
        if (revSel) loadReviewsForModeration(revSel.value || 'tower');
        await refreshOverview();
    }

    function setQaFilter(cat) {
        activeFilterCat = cat || 'ALL';
        renderQaTickets();
    }

    function setQaSearch(val) {
        searchTerm = String(val || '').toLowerCase().trim();
        renderQaTickets();
    }

    global.ALTA_ADMIN_STUDIO = {
        refreshAll,
        refreshOverview,
        loadReviewsForModeration,
        setQaFilter,
        setQaSearch
    };
})(window);
