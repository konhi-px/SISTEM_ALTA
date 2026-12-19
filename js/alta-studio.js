/* ==========================================================================
   PT SISTEM ALTA — Etalase Game, Ulasan/Rating & Laporan QA Bug Bounty
   - On-demand modal/drawer (0 extra polling on index.html)
   - Ulasan & QA wajib akun terverifikasi; tamu lokal mode baca saja
   - 100% textContent / DOM node aman (anti-XSS)
   ========================================================================== */
(function (global) {
    'use strict';

    const API_BASE = 'https://alta-social-backend.opguwehmc.workers.dev';
    const SAVE_KEY = 'SISTEM_ALTA_CANON_V6';
    const PLAYER_KEY_STORAGE = 'ALTA_PLAYER_KEY';

    const BASELINE_CATALOG = [
        { id: 'tower', name: 'ALTA Tower', status: 'Live', desc: 'Tantangan naik lantai & evaluasi Tier Lisensi / QA dari Rank F hingga S.', href: '#tower', avgRating: 0, reviewCount: 0 },
        { id: 'quiz', name: 'ALTA Quiz Lab', status: 'Live', desc: 'Uji ketangkasan logika, lore, dan pengetahuan studio untuk klaim hadiah.', href: './kuis.html', avgRating: 0, reviewCount: 0 },
        { id: 'interview', name: 'Ruang Wawancara & HRD', status: 'Live', desc: 'Simulasi rekrutmen Smart Local v2, PvP Online lintas HP, dan 13 gelar unik.', href: './wawancara.html', avgRating: 0, reviewCount: 0 },
        { id: 'sound', name: 'Sound Studio (Radio MP3)', status: 'Live', desc: 'Request musik MP3 & suasana audio kantor selama bermain.', href: '#sound', avgRating: 0, reviewCount: 0 },
        { id: 'license', name: 'Lisensi & Kupon Studio', status: 'Beta', desc: 'Klaim kupon langka EMAS, PERAK, dan KAYU sesuai kuota ekonomi tertutup.', href: '#coupon', avgRating: 0, reviewCount: 0 },
        { id: 'next_release', name: 'Slot Rilis Berikutnya', status: 'Segera Hadir', desc: 'Proyek rahasia gelombang 2 PT SISTEM ALTA sedang dirancang di studio.', href: '', avgRating: 0, reviewCount: 0 }
    ];

    let modalEl = null;
    let activeTab = 'catalog';
    let catalogItems = BASELINE_CATALOG.slice();
    let selectedProductId = 'tower';
    let currentReviews = [];
    let myTickets = [];
    let reviewRating = 5;
    let statusBanner = { msg: '', err: false };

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
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, maxLen || 120);
    }

    function readAuth() {
        let saveObj = null;
        try {
            const raw = global.localStorage && global.localStorage.getItem(SAVE_KEY);
            if (raw) saveObj = JSON.parse(raw);
        } catch (_) {}
        const p = (saveObj && saveObj.player && typeof saveObj.player === 'object') ? saveObj.player : {};
        const acc = cleanText(p.accountId || '', 24).toUpperCase();
        const secret = (() => {
            try { return cleanText(global.localStorage && global.localStorage.getItem(PLAYER_KEY_STORAGE) || '', 48).toUpperCase(); }
            catch (_) { return ''; }
        })();
        const valid = /^ALTA-[A-Z0-9]{4,12}$/.test(acc) && Boolean(secret);
        return {
            hasAuth: valid,
            accountId: valid ? acc : '',
            playerSecret: valid ? secret : '',
            playerName: cleanText(p.name || 'Tamu', 20) || 'Tamu'
        };
    }

    function statusBadgeClass(status) {
        const s = String(status || '').toLowerCase();
        if (s === 'live') return 'alta-cat-badge is-live';
        if (s === 'beta') return 'alta-cat-badge is-beta';
        return 'alta-cat-badge is-soon';
    }

    function setBanner(msg, err) {
        statusBanner = { msg: String(msg || ''), err: Boolean(err) };
    }

    async function loadCatalog() {
        try {
            const res = await fetch(`${API_BASE}/studio/catalog?t=${Date.now()}`, { cache: 'no-store' });
            const data = await res.json().catch(() => null);
            if (res.ok && data && data.ok && Array.isArray(data.catalog) && data.catalog.length) {
                catalogItems = data.catalog;
                return { ok: true, catalog: catalogItems };
            }
        } catch (_) {}
        catalogItems = BASELINE_CATALOG.slice();
        return { ok: false, catalog: catalogItems };
    }

    async function loadReviews(productId) {
        const pid = cleanText(productId || selectedProductId, 32) || 'tower';
        selectedProductId = pid;
        try {
            const res = await fetch(`${API_BASE}/studio/reviews?productId=${encodeURIComponent(pid)}&t=${Date.now()}`, { cache: 'no-store' });
            const data = await res.json().catch(() => null);
            if (res.ok && data && data.ok && Array.isArray(data.reviews)) {
                currentReviews = data.reviews;
                return { ok: true, reviews: currentReviews };
            }
        } catch (_) {}
        currentReviews = [];
        return { ok: false, reviews: [] };
    }

    async function submitReview(productId, rating, comment) {
        const auth = readAuth();
        if (!auth.hasAuth) {
            return { ok: false, error: 'Ulasan hanya untuk akun terverifikasi. Tamu lokal mode baca saja.' };
        }
        const prof = (global.ALTA_PROFILE && typeof global.ALTA_PROFILE.getPublicProfile === 'function')
            ? global.ALTA_PROFILE.getPublicProfile()
            : { nickname: auth.playerName, memberCode: '', avatarId: 'av1', roleStatus: 'Pelanggan' };
        try {
            const res = await fetch(`${API_BASE}/studio/reviews`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    accountId: auth.accountId,
                    playerSecret: auth.playerSecret,
                    productId: cleanText(productId, 32),
                    rating: Math.max(1, Math.min(5, parseInt(rating, 10) || 5)),
                    comment: cleanText(comment, 120),
                    profile: {
                        nickname: prof.nickname,
                        memberCode: prof.memberCode,
                        avatarId: prof.avatarId,
                        roleStatus: prof.roleStatus
                    }
                })
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data || !data.ok) {
                return { ok: false, error: (data && data.error) || `HTTP ${res.status}` };
            }
            await loadCatalog();
            await loadReviews(productId);
            return { ok: true, review: data.review };
        } catch (_) {
            return { ok: false, error: 'Gagal menghubungi server studio.' };
        }
    }

    async function loadMyQaTickets() {
        const auth = readAuth();
        if (!auth.hasAuth) {
            myTickets = [];
            return { ok: true, tickets: [] };
        }
        try {
            const res = await fetch(`${API_BASE}/studio/qa?mine=1&accountId=${encodeURIComponent(auth.accountId)}&playerSecret=${encodeURIComponent(auth.playerSecret)}&t=${Date.now()}`, { cache: 'no-store' });
            const data = await res.json().catch(() => null);
            if (res.ok && data && data.ok && Array.isArray(data.tickets)) {
                myTickets = data.tickets;
                return { ok: true, tickets: myTickets };
            }
        } catch (_) {}
        return { ok: false, tickets: myTickets };
    }

    async function submitQaTicket(category, title, description) {
        const auth = readAuth();
        if (!auth.hasAuth) {
            return { ok: false, error: 'Laporan QA Bug hanya untuk akun terverifikasi.' };
        }
        const prof = (global.ALTA_PROFILE && typeof global.ALTA_PROFILE.getPublicProfile === 'function')
            ? global.ALTA_PROFILE.getPublicProfile()
            : { nickname: auth.playerName, memberCode: '' };
        try {
            const res = await fetch(`${API_BASE}/studio/qa`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    accountId: auth.accountId,
                    playerSecret: auth.playerSecret,
                    category: cleanText(category, 20),
                    title: cleanText(title, 50),
                    description: cleanText(description, 200),
                    nickname: prof.nickname,
                    memberCode: prof.memberCode
                })
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data || !data.ok) {
                return { ok: false, error: (data && data.error) || `HTTP ${res.status}` };
            }
            await loadMyQaTickets();
            return { ok: true, ticket: data.ticket };
        } catch (_) {
            return { ok: false, error: 'Gagal mengirim laporan QA ke server.' };
        }
    }

    function ensureModal() {
        if (modalEl) return modalEl;
        const backdrop = el('div', 'alta-studio-backdrop hidden');
        backdrop.id = 'alta-showcase-modal';
        backdrop.addEventListener('click', (ev) => {
            if (ev.target === backdrop) closeShowcaseModal();
        });

        const modal = el('div', 'alta-studio-modal');
        const head = el('div', 'alta-studio-head');
        const tw = el('div', 'alta-studio-title-wrap');
        tw.appendChild(el('div', 'alta-studio-kicker', 'PT SISTEM ALTA • PUBLISHER'));
        tw.appendChild(el('div', 'alta-studio-title', '🏪 Etalase Game & QA Bounty'));
        const closeBtn = el('button', 'alta-studio-close', '✕');
        closeBtn.type = 'button';
        closeBtn.onclick = closeShowcaseModal;
        head.appendChild(tw);
        head.appendChild(closeBtn);
        modal.appendChild(head);

        const tabs = el('div', 'alta-studio-tabs');
        [
            ['catalog', '🎮 Etalase (6)'],
            ['reviews', '⭐ Ulasan'],
            ['qa', '🐞 QA Bounty']
        ].forEach(([id, lbl]) => {
            const b = el('button', 'alta-studio-tab', lbl);
            b.type = 'button';
            b.setAttribute('data-tab', id);
            b.onclick = async () => {
                activeTab = id;
                setBanner('', false);
                if (id === 'reviews') await loadReviews(selectedProductId);
                if (id === 'qa') await loadMyQaTickets();
                renderBody();
            };
            tabs.appendChild(b);
        });
        modal.appendChild(tabs);

        const body = el('div', 'alta-studio-body');
        body.id = 'alta-showcase-body';
        modal.appendChild(body);
        backdrop.appendChild(modal);
        document.body.appendChild(backdrop);
        modalEl = backdrop;
        return modalEl;
    }

    function renderBody() {
        const root = ensureModal();
        const body = root.querySelector('#alta-showcase-body');
        if (!body) return;
        clearEl(body);
        root.querySelectorAll('.alta-studio-tab').forEach(btn => {
            btn.classList.toggle('is-active', btn.getAttribute('data-tab') === activeTab);
        });

        const banner = el('div', `alta-msg-status${statusBanner.msg ? (statusBanner.err ? ' is-err' : '') : ' hidden'}`, statusBanner.msg);
        body.appendChild(banner);

        const auth = readAuth();

        if (activeTab === 'catalog') {
            const grid = el('div', 'alta-cat-grid');
            catalogItems.forEach(item => {
                const card = el('div', 'alta-cat-card');
                const top = el('div', 'alta-cat-top');
                top.appendChild(el('div', 'alta-cat-title', item.name));
                top.appendChild(el('span', statusBadgeClass(item.status), item.status));
                card.appendChild(top);
                if (item.promoTag && item.promoTag !== 'Normal') {
                    const pCls = item.promoTag === 'UPDATE BARU' ? ' is-update' : (item.promoTag === 'EVENT' ? ' is-event' : (item.promoTag === 'DOUBLE QA BOUNTY' ? ' is-bounty' : ''));
                    card.appendChild(el('span', `alta-promo-pill${pCls}`, item.promoTag));
                }
                card.appendChild(el('div', 'alta-cat-desc', item.desc || ''));
                const meta = el('div', 'alta-cat-meta');
                const avg = Number(item.avgRating) || 0;
                const cnt = parseInt(item.reviewCount, 10) || 0;
                meta.appendChild(el('span', '', cnt > 0 ? `★ ${avg.toFixed(1)} (${cnt} ulasan)` : '☆ Belum ada ulasan'));
                const btns = el('div', 'alta-btn-row');
                const btnRev = el('button', 'alta-st-btn is-sm is-cyan', '⭐ Ulasan');
                btnRev.type = 'button';
                btnRev.onclick = async () => {
                    selectedProductId = item.id;
                    activeTab = 'reviews';
                    setBanner('', false);
                    await loadReviews(item.id);
                    renderBody();
                };
                btns.appendChild(btnRev);
                if (item.href && item.href.startsWith('./')) {
                    const goBtn = el('button', 'alta-st-btn is-sm is-gold', 'Buka');
                    goBtn.type = 'button';
                    goBtn.onclick = () => { global.location.href = item.href; };
                    btns.appendChild(goBtn);
                }
                meta.appendChild(btns);
                card.appendChild(meta);
                grid.appendChild(card);
            });
            body.appendChild(grid);
            return;
        }

        if (activeTab === 'reviews') {
            const selRow = el('div', 'alta-field');
            selRow.appendChild(el('label', 'alta-label', 'Pilih Produk Studio'));
            const sel = el('select', 'alta-select');
            catalogItems.forEach(item => {
                const opt = el('option', '', `${item.name} (${item.status})`);
                opt.value = item.id;
                if (item.id === selectedProductId) opt.selected = true;
                sel.appendChild(opt);
            });
            sel.onchange = async () => {
                selectedProductId = sel.value;
                await loadReviews(selectedProductId);
                renderBody();
            };
            selRow.appendChild(sel);
            body.appendChild(selRow);

            if (!auth.hasAuth) {
                body.appendChild(el('div', 'alta-privacy-note', 'Mode Tamu Lokal: Anda dapat membaca ulasan publik. Masuk dengan akun terverifikasi untuk menulis rating & ulasan.'));
            } else {
                const form = el('div', 'alta-form-grid');
                const starRow = el('div', 'alta-star-row');
                for (let i = 1; i <= 5; i++) {
                    const sBtn = el('button', `alta-star-btn${i <= reviewRating ? ' is-on' : ''}`, '★');
                    sBtn.type = 'button';
                    sBtn.onclick = () => {
                        reviewRating = i;
                        starRow.querySelectorAll('.alta-star-btn').forEach((b, idx) => b.classList.toggle('is-on', idx < i));
                    };
                    starRow.appendChild(sBtn);
                }
                form.appendChild(starRow);
                const inp = el('textarea', 'alta-textarea');
                inp.maxLength = 120;
                inp.placeholder = 'Tulis ulasan jujur Anda (maks. 120 karakter, 1 ulasan/produk bisa diperbarui)...';
                form.appendChild(inp);
                const sendBtn = el('button', 'alta-st-btn is-gold', '📨 Kirim / Perbarui Ulasan');
                sendBtn.type = 'button';
                sendBtn.onclick = async () => {
                    sendBtn.disabled = true;
                    const res = await submitReview(selectedProductId, reviewRating, inp.value);
                    sendBtn.disabled = false;
                    if (!res.ok) setBanner(res.error, true);
                    else setBanner('Ulasan tersimpan & ditampilkan dengan kode fiktif Anda.', false);
                    renderBody();
                };
                form.appendChild(sendBtn);
                body.appendChild(form);
            }

            if (!currentReviews.length) {
                body.appendChild(el('div', 'alta-cat-desc', 'Belum ada ulasan untuk produk ini.'));
            } else {
                currentReviews.forEach(r => {
                    const card = el('div', 'alta-list-card');
                    const h = el('div', 'alta-list-head');
                    h.appendChild(el('span', '', `${r.nickname || 'Warga ALTA'} (${r.memberCode || 'ALTA-XXXX'}) • ${r.roleStatus || 'Pelanggan'}`));
                    h.appendChild(el('span', '', '★'.repeat(Math.max(1, Math.min(5, Number(r.rating) || 5)))));
                    card.appendChild(h);
                    card.appendChild(el('div', 'alta-list-text', r.comment || ''));
                    body.appendChild(card);
                });
            }
            return;
        }

        // QA Bounty tab
        if (!auth.hasAuth) {
            body.appendChild(el('div', 'alta-privacy-note', 'Laporan QA Bug Bounty hanya tersedia untuk akun terverifikasi (maks. 3 tiket aktif).'));
            return;
        }
        const form = el('div', 'alta-form-grid');
        const fCat = el('div', 'alta-field');
        fCat.appendChild(el('label', 'alta-label', 'Kategori Bug'));
        const catSel = el('select', 'alta-select');
        ['UI', 'Audio', 'Gameplay', 'Ekonomi'].forEach(c => {
            const opt = el('option', '', c);
            opt.value = c;
            catSel.appendChild(opt);
        });
        fCat.appendChild(catSel);
        form.appendChild(fCat);

        const fTitle = el('div', 'alta-field');
        fTitle.appendChild(el('label', 'alta-label', 'Judul Laporan (≤50)'));
        const titleInp = el('input', 'alta-input');
        titleInp.maxLength = 50;
        titleInp.placeholder = 'Contoh: Tombol tutup modal terpotong di HP';
        fTitle.appendChild(titleInp);
        form.appendChild(fTitle);

        const fDesc = el('div', 'alta-field');
        fDesc.appendChild(el('label', 'alta-label', 'Kronologi Singkat (≤200)'));
        const descInp = el('textarea', 'alta-textarea');
        descInp.maxLength = 200;
        descInp.placeholder = 'Jelaskan langkah singkat agar tim IT mudah memvalidasi...';
        fDesc.appendChild(descInp);
        form.appendChild(fDesc);

        const submitBtn = el('button', 'alta-st-btn is-gold', '🐞 Kirim Laporan QA');
        submitBtn.type = 'button';
        submitBtn.onclick = async () => {
            submitBtn.disabled = true;
            const res = await submitQaTicket(catSel.value, titleInp.value, descInp.value);
            submitBtn.disabled = false;
            if (!res.ok) setBanner(res.error, true);
            else setBanner('Laporan QA terkirim! Menunggu verifikasi Admin IT.', false);
            renderBody();
        };
        form.appendChild(submitBtn);
        body.appendChild(form);

        body.appendChild(el('div', 'alta-label', `Riwayat Tiket QA Saya (${myTickets.length})`));
        if (!myTickets.length) {
            body.appendChild(el('div', 'alta-cat-desc', 'Belum ada tiket QA yang Anda kirim.'));
        } else {
            myTickets.forEach(t => {
                const card = el('div', 'alta-list-card');
                const h = el('div', 'alta-list-head');
                h.appendChild(el('span', '', `[${t.category}] ${t.title}`));
                h.appendChild(el('span', '', t.status || 'Menunggu'));
                card.appendChild(h);
                card.appendChild(el('div', 'alta-list-text', t.description || ''));
                const metaParts = [];
                if (t.adminNote) metaParts.push(`Catatan Admin: ${t.adminNote}`);
                if (Number(t.bountyGold) > 0) metaParts.push(`Bounty: +${Number(t.bountyGold).toLocaleString('id-ID')} G`);
                if (metaParts.length) card.appendChild(el('div', 'alta-list-meta', metaParts.join(' • ')));
                body.appendChild(card);
            });
        }
    }

    async function openShowcaseModal(tabOpt) {
        activeTab = (tabOpt === 'reviews' || tabOpt === 'qa') ? tabOpt : 'catalog';
        setBanner('', false);
        const root = ensureModal();
        root.classList.remove('hidden');
        renderBody();
        await loadCatalog();
        if (activeTab === 'reviews') await loadReviews(selectedProductId);
        if (activeTab === 'qa') await loadMyQaTickets();
        renderBody();
    }

    function closeShowcaseModal() {
        if (modalEl) modalEl.classList.add('hidden');
    }

    global.ALTA_STUDIO = {
        BASELINE_CATALOG,
        openShowcaseModal,
        closeShowcaseModal,
        loadCatalog,
        loadReviews,
        submitReview,
        loadMyQaTickets,
        submitQaTicket
    };
})(window);
