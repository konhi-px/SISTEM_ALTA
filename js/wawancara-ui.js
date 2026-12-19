/* ==========================================================================
   ALTA INTERVIEW UI v2.8.1 — Render Aman (100% textContent / DOM node, anti-XSS),
   Diorama SVG 6 Ekspresi + TTS Mouth + Stamp Arm + Applicant Avatar,
   Multi-Turn Smart Local v2, Event Chaos Drawer, (i) Info Popover,
   Galeri x/13 terisolasi per playerId, Pass-and-Play, Room 2-Tab & Online.
   ========================================================================== */
(function (global) {
    'use strict';

    const data = global.ALTA_INTERVIEW_DATA;
    const audio = global.ALTA_INTERVIEW_AUDIO;
    const sync = global.ALTA_INTERVIEW_SYNC;
    const eng = global.ALTA_INTERVIEW_ENGINE;

    let chaosTimerId = null;
    let toastTimer = null;
    let currentMood = 'judes';
    let lastChaosId = '';
    let localPassRole = 'pelamar';
    let isSubmitting = false;
    let roundSeq = 0;

    function isHrdModeQuery() {
        try {
            const sp = new URLSearchParams(global.location.search || '');
            return String(sp.get('mode') || '').toLowerCase() === 'hrd';
        } catch (_) {
            return false;
        }
    }

    function isEmployeeActive() {
        if (global.ALTA_PT_CLIENT && typeof global.ALTA_PT_CLIENT.isEmployeeActive === 'function') {
            if (global.ALTA_PT_CLIENT.isEmployeeActive()) return true;
        }
        if (global.ALTA_PROFILE && typeof global.ALTA_PROFILE.isActiveEmployee === 'function') {
            return Boolean(global.ALTA_PROFILE.isActiveEmployee());
        }
        return false;
    }

    function getEmployeeStatusLabel() {
        if (global.ALTA_PROFILE && typeof global.ALTA_PROFILE.getEmployeeStatusInfo === 'function') {
            const info = global.ALTA_PROFILE.getEmployeeStatusInfo();
            if (info.isEmployee) return info.companyTitle || info.roleStatus;
        }
        return 'Karyawan PT ALTA';
    }

    function syncEmployeeAccessUi(opts) {
        const active = isEmployeeActive();
        const empBar = $('ww-employee-bar');
        const empBadge = $('ww-emp-badge');
        const empSub = $('ww-emp-sub');
        const tabApp = $('ww-tab-soloApplicant');

        if (tabApp) {
            tabApp.classList.toggle('hidden', active);
            tabApp.disabled = active;
        }
        if (empBar) {
            empBar.classList.toggle('hidden', !active);
        }
        if (active && empBadge) {
            empBadge.textContent = `🏢 ${getEmployeeStatusLabel()}`;
        }
        if (active && empSub) {
            empSub.textContent = 'Mode Pelamar dikunci untuk karyawan aktif. Buka Kantor PT ALTA atau masuk Mode Kerja HRD.';
        }

        if (active && opts && opts.switchToHrd) {
            const st = eng.getState();
            if (st.mode === 'soloApplicant') {
                st.mode = 'soloHrd';
                document.querySelectorAll('.ww-mode-btn[data-mode]').forEach(btn => {
                    btn.classList.toggle('is-active', btn.getAttribute('data-mode') === 'soloHrd');
                });
            }
        }
        if (active && opts && opts.autoOpenDrawer && !isHrdModeQuery()) {
            if (global.ALTA_PT_CLIENT && typeof global.ALTA_PT_CLIENT.openDrawer === 'function') {
                global.ALTA_PT_CLIENT.openDrawer('idcard');
            }
        }
        return active;
    }

    const HUMAN_HRD_VERDICT_LINES = {
        DITERIMA: [
            'Oke, berkas Anda saya sahkan. Selamat bergabung di meja ALTA!',
            'Tidak perlu ragu lagi — saya kasih stempel hijau untuk Anda.',
            'Cocok! Mulai bersiap untuk hari pertama Anda.'
        ],
        MAGANG: [
            'Kita coba jalur magang dulu supaya kemampuan Anda makin terasah.',
            'Potensi ada, tinggal pembuktian di lapangan. Gas magang!',
            'Masuk tim magang dulu sambil kenalan sama mesin fotokopi.'
        ],
        DITOLAK: [
            'Untuk sesi ini belum klik, terima kasih sudah mampir dengan berani.',
            'Berkas saya tahan dulu untuk periode rekrutmen berikutnya.',
            'Kali ini belum cocok ritmenya — jangan patah semangat, coba lagi nanti.'
        ],
        DIUSIR: [
            'Maaf, sesi ini saya tutup secepat kilat. Payung sudah disiapkan di lobi!',
            'Satpam, tolong arahkan tamu ini keluar lewat pintu utama.'
        ]
    };

    function $(id) { return document.getElementById(id); }

    function clearEl(el) {
        while (el && el.firstChild) el.removeChild(el.firstChild);
    }

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = String(text);
        return node;
    }

    function pickOne(arr, fallback) {
        if (!Array.isArray(arr) || !arr.length) return fallback;
        return arr[Math.floor(Math.random() * arr.length)];
    }

    function showToast(msg, isErr) {
        const t = $('ww-toast');
        if (!t) return;
        t.textContent = String(msg || '');
        t.classList.toggle('is-err', Boolean(isErr));
        t.classList.add('is-show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => t.classList.remove('is-show'), 3200);
    }

    function hideToast() {
        const t = $('ww-toast');
        if (t) {
            t.classList.remove('is-show');
            t.textContent = '';
        }
        clearTimeout(toastTimer);
    }

    function loadVersionBadge() {
        fetch(`./ui-version.json?t=${Date.now()}`, { cache: 'no-store' })
            .then(r => (r.ok ? r.json() : null))
            .then(d => {
                if (d && d.version) {
                    const clean = 'v' + String(d.version).replace(/^v+/i, '').trim();
                    const pill = $('ww-version-pill');
                    if (pill) pill.textContent = clean;
                }
            })
            .catch(() => {});
    }

    function updateMuteBtn() {
        const btn = $('ww-btn-mute');
        if (!btn) return;
        const muted = audio.isMuted();
        btn.textContent = muted ? '🔇' : '🔊';
        btn.setAttribute('aria-label', muted ? 'Nyalakan suara' : 'Bisukan suara');
        btn.title = muted ? 'Suara Mati (Klik untuk nyalakan)' : 'Suara Aktif (Klik untuk bisukan)';
    }

    function updateGalleryBadge() {
        const cfg = data.getConfig();
        const player = data.readLocalPlayerContext();
        const enabledTitles = (cfg.titles || []).filter(t => t && t.enabled !== false);
        const total = enabledTitles.length || 13;
        const unlocked = data.getUnlockedTitles(player.accountId);
        const validCount = enabledTitles.length
            ? unlocked.filter(id => enabledTitles.some(t => t.id === id)).length
            : unlocked.length;
        const badge = $('ww-gallery-count');
        if (badge) badge.textContent = `${validCount}/${total}`;
    }

    function setHrdMood(mood) {
        const allowed = ['ramah', 'curiga', 'judes', 'panik', 'ngantuk', 'ceo'];
        currentMood = allowed.includes(mood) ? mood : 'judes';
        const svg = $('ww-hrd-svg');
        if (svg) svg.setAttribute('data-mood', currentMood);
        const moodPill = $('ww-hrd-mood-pill');
        const labels = {
            ramah: '😊 Ramah',
            curiga: '🤨 Curiga',
            judes: '😒 Judes',
            panik: '😱 Panik',
            ngantuk: '😴 Ngantuk',
            ceo: '😎 Mode CEO'
        };
        if (moodPill) moodPill.textContent = labels[currentMood] || labels.judes;
    }

    function setHrdSpeaking(flag) {
        const svg = $('ww-hrd-svg');
        if (svg) svg.classList.toggle('is-speaking', Boolean(flag));
    }

    function setApplicantState(stateName) {
        const wrap = $('ww-applicant-avatar');
        if (!wrap) return;
        const safe = ['idle', 'accepted', 'rejected', 'kicked'].includes(stateName) ? stateName : 'idle';
        wrap.setAttribute('data-state', safe);
    }

    function triggerArmSlam() {
        const svg = $('ww-hrd-svg');
        if (!svg) return;
        svg.classList.remove('is-stamping');
        void svg.offsetWidth;
        svg.classList.add('is-stamping');
        setTimeout(() => svg.classList.remove('is-stamping'), 480);
    }

    function updateFollowUpHeader() {
        const st = eng.getState();
        const badge = $('ww-chat-turn-badge');
        const forceBtn = $('ww-btn-force-verdict');
        const active = st.mode === 'soloApplicant' && st.awaitingFollowUp && st.phase !== 'result';
        if (badge) {
            badge.classList.toggle('hidden', !active);
            if (active) badge.textContent = `Lanjutan ${Math.min(2, Math.max(1, st.turnIndex - 1))}/2`;
        }
        if (forceBtn) {
            forceBtn.classList.toggle('hidden', !active);
        }
    }

    function buildInfoPopoverText(cfg) {
        const econ = cfg.economy || {};
        const fee = Number(econ.entryFeeGold) || 0;
        const rAcc = Number(econ.rewardAcceptedGold) || 0;
        const rInt = Number(econ.rewardInternGold) || 0;
        const lim = Number(econ.dailyRewardLimit) || 0;
        const walletLabel = econ.rewardSourceWallet === 'vault' ? 'Brankas Admin' : 'Kas Menara & Kuis';
        const aiLabel = cfg.aiMode === 'hybrid_llm' ? 'Hybrid LLM (fallback lokal)' : 'Smart Local v2 (0 kuota)';
        const roastLabel = String(cfg.roastLevel || 'komedi').toUpperCase();
        return [
            `Tiket Masuk: ${fee > 0 ? fee.toLocaleString('id-ID') + ' G' : 'GRATIS'}`,
            `Hadiah DITERIMA: ${rAcc > 0 ? '+' + rAcc.toLocaleString('id-ID') + ' G' : 'Gelar Eksklusif'}`,
            `Hadiah MAGANG: ${rInt > 0 ? '+' + rInt.toLocaleString('id-ID') + ' G' : 'Gelar Eksklusif'}`,
            `Batas Harian Gold: ${lim > 0 ? lim + 'x / hari' : 'Tanpa bonus Gold'}`,
            `Sumber Hadiah: ${walletLabel}`,
            `AI: ${aiLabel} • Gaya: ${roastLabel}`
        ].join('\n');
    }

    function applyConfigToUi(cfg, reason) {
        const persona = cfg.persona || {};
        const nameEl = $('ww-hrd-nameplate');
        if (nameEl) nameEl.textContent = persona.hrdName || 'HRD ALTA';
        const deptEl = $('ww-hrd-dept');
        if (deptEl) deptEl.textContent = persona.department || 'DIVISI REKRUTMEN ALTA';
        if (reason === 'init' || reason === 'baseline') {
            audio.setDefaultEnabled(cfg.audio && cfg.audio.ttsEnabledDefault);
            updateMuteBtn();
            setHrdMood(persona.defaultMood || 'judes');
        }

        // Player info & status pill
        const player = data.readLocalPlayerContext();
        const pName = $('ww-player-name');
        if (pName) pName.textContent = player.playerName;
        const pGold = $('ww-player-gold');
        if (pGold) pGold.textContent = `🪙 ${player.gold.toLocaleString('id-ID')}`;
        const pAcc = $('ww-player-acc');
        if (pAcc) {
            const connected = Boolean(player.hasServerAuth);
            pAcc.textContent = connected ? 'TERHUBUNG' : 'TAMU LOKAL';
            pAcc.classList.toggle('is-connected', connected);
            pAcc.classList.toggle('is-guest', !connected);
            pAcc.title = connected && player.accountId ? 'Akun terhubung ke server' : 'Mode tamu lokal';
        }
        setApplicantState('idle');

        // Compact ticket pill + (i) popover detail
        const fee = Number(cfg.economy && cfg.economy.entryFeeGold) || 0;
        const econEl = $('ww-econ-bar');
        if (econEl) {
            econEl.textContent = fee > 0 ? `${fee.toLocaleString('id-ID')}G` : 'GRATIS';
        }
        const pop = $('ww-info-popover');
        if (pop) pop.textContent = buildInfoPopoverText(cfg);

        // Maintenance lock screen
        const maint = $('ww-maintenance');
        const mainPlay = $('ww-play-area');
        if (maint && mainPlay) {
            if (!cfg.enabled) {
                maint.classList.remove('hidden');
                mainPlay.classList.add('hidden');
                const mTxt = $('ww-maintenance-text');
                if (mTxt) mTxt.textContent = cfg.maintenanceMessage || 'Ruang Wawancara sedang ditutup sementara oleh Admin.';
            } else {
                maint.classList.add('hidden');
                mainPlay.classList.remove('hidden');
            }
        }

        // Mode toggles — keep exact symmetric 3x2 grid (all 6 modes visible, Event chip separate)
        const modeMap = {
            soloApplicant: 'ww-tab-soloApplicant',
            soloHrd: 'ww-tab-soloHrd',
            passAndPlay: 'ww-tab-passAndPlay',
            duelAi: 'ww-tab-duelAi',
            onlineRoom: 'ww-tab-onlineRoom'
        };
        Object.keys(modeMap).forEach(k => {
            const btn = $(modeMap[k]);
            if (!btn) return;
            const enabled = Boolean(cfg.modes && cfg.modes[k]);
            btn.classList.remove('hidden');
            btn.disabled = !enabled;
            btn.classList.toggle('is-disabled', !enabled);
        });
        const eventBtn = $('ww-btn-event-drawer');
        if (eventBtn) {
            eventBtn.classList.remove('hidden');
        }

        renderCvStrip();
        renderChaosBanner();
        updateGalleryBadge();
    }

    function renderCvStrip() {
        const strip = $('ww-cv-strip');
        if (!strip) return;
        const st = eng.getState();
        if (st.mode !== 'soloApplicant' || !global.ALTA_PROFILE || typeof global.ALTA_PROFILE.getCvSummaryForInterview !== 'function') {
            strip.classList.add('hidden');
            return;
        }
        const cv = global.ALTA_PROFILE.getCvSummaryForInterview();
        clearEl(strip);
        strip.appendChild(el('span', 'ww-cv-tag is-role', cv.roleStatus || 'Pelanggan'));
        strip.appendChild(el('span', '', `🪪 ${cv.nickname || 'Pelamar'}${cv.memberCode ? ` (${cv.memberCode})` : ''}`));
        if (Array.isArray(cv.skills) && cv.skills.length) {
            cv.skills.forEach(s => strip.appendChild(el('span', 'ww-cv-tag', s)));
        } else {
            const btnEdit = el('button', 'ww-cv-tag', '+ Isi CV');
            btnEdit.type = 'button';
            btnEdit.onclick = () => { if (global.ALTA_PROFILE) global.ALTA_PROFILE.openProfileModal('edit'); };
            strip.appendChild(btnEdit);
        }
        strip.classList.remove('hidden');
    }

    function renderChaosBanner() {
        const ev = data.getActiveChaosEvent();
        const stage = $('ww-stage');
        const banner = $('ww-chaos-banner');
        const layer = $('ww-chaos-layer');
        const eventBtn = $('ww-btn-event-drawer');
        if (!stage || !banner || !layer) return;

        if (eventBtn) {
            eventBtn.classList.toggle('is-chaos-live', Boolean(ev));
            eventBtn.textContent = ev ? `${ev.icon} Event!` : '🎉 Event';
        }

        if (!ev) {
            stage.setAttribute('data-chaos', '');
            banner.classList.add('hidden');
            clearEl(layer);
            lastChaosId = '';
            return;
        }

        stage.setAttribute('data-chaos', ev.id);
        banner.classList.remove('hidden');
        const secLeft = Math.max(0, Math.ceil((Number(ev.expiresAt) - Date.now()) / 1000));
        const mm = String(Math.floor(secLeft / 60)).padStart(2, '0');
        const ss = String(secLeft % 60).padStart(2, '0');
        banner.textContent = `${ev.icon} ${ev.bannerText || ev.name} (${mm}:${ss})`;

        if (lastChaosId !== ev.id) {
            lastChaosId = ev.id;
            buildChaosParticles(layer, ev.id);
            if (ev.id === 'kebakaran') {
                setHrdMood('panik');
                audio.playSfx('siren');
            } else if (ev.id === 'meteor') {
                setHrdMood('panik');
                audio.playSfx('meteor');
            } else if (ev.id === 'party') {
                setHrdMood('ramah');
                audio.playSfx('party');
            } else if (ev.id === 'ceo_lewat') {
                setHrdMood('ceo');
                audio.playSfx('bell');
            } else {
                audio.playSfx('bell');
            }
        }
    }

    function buildChaosParticles(layer, id) {
        clearEl(layer);
        if (id === 'party') {
            const colors = ['#facc15', '#34d399', '#38bdf8', '#fb7185', '#c084fc'];
            for (let i = 0; i < 20; i++) {
                const p = el('span', 'ww-confetti');
                p.style.left = `${(i * 5 + Math.random() * 4)}%`;
                p.style.background = colors[i % colors.length];
                p.style.animationDelay = `${(Math.random() * 1.6).toFixed(2)}s`;
                layer.appendChild(p);
            }
        } else if (id === 'orang_dalam') {
            for (let i = 0; i < 10; i++) {
                const p = el('span', 'ww-sparkle', '✦');
                p.style.left = `${8 + i * 9}%`;
                p.style.top = `${15 + (i % 4) * 18}%`;
                p.style.animationDelay = `${(i * 0.22).toFixed(2)}s`;
                layer.appendChild(p);
            }
        } else if (id === 'kebakaran') {
            for (let i = 0; i < 7; i++) {
                const f = el('span', 'ww-flame');
                f.style.left = `${i * 15}%`;
                f.style.animationDelay = `${(i * 0.14).toFixed(2)}s`;
                layer.appendChild(f);
            }
        } else if (id === 'ceo_lewat') {
            const c = el('div', 'ww-ceo-walk', '👔');
            layer.appendChild(c);
        } else if (id === 'meteor') {
            for (let i = 0; i < 5; i++) {
                const m = el('span', 'ww-meteor');
                m.style.left = `${12 + i * 18}%`;
                m.style.animationDelay = `${(i * 0.5).toFixed(2)}s`;
                layer.appendChild(m);
            }
        }
    }

    function openEventDrawer() {
        const modal = $('ww-event-drawer');
        const body = $('ww-event-drawer-body');
        if (!modal || !body) return;
        clearEl(body);

        const cfg = data.getConfig();
        const active = data.getActiveChaosEvent();

        const aiBox = el('div', 'ww-event-row');
        aiBox.appendChild(el('div', 'ww-event-row-title', `🧠 Mode AI: ${cfg.aiMode === 'hybrid_llm' ? 'Hybrid LLM' : 'Smart Local v2'}`));
        aiBox.appendChild(el('div', 'ww-event-row-desc', `Gaya komentar: ${String(cfg.roastLevel || 'komedi').toUpperCase()} • ${cfg.aiMode === 'hybrid_llm' ? 'Otomatis kembali ke Smart Local bila server sibuk.' : '0 kuota server, anti-ulang 20 balasan, percakapan hingga 3 giliran.'}`));
        body.appendChild(aiBox);

        const statusRow = el('div', `ww-event-row${active ? ' is-active' : ''}`);
        statusRow.appendChild(el('div', 'ww-event-row-title', active ? `${active.icon} Sedang Aktif: ${active.name}` : '☕ Belum Ada Event Chaos Aktif'));
        statusRow.appendChild(el('div', 'ww-event-row-desc', active ? (active.bannerText || 'Event kantor sedang berlangsung!') : 'Admin dapat memicu Event Chaos secara live dari Panel Admin.'));
        body.appendChild(statusRow);

        (cfg.chaosEvents || []).forEach(c => {
            const isNow = active && active.id === c.id;
            const row = el('div', `ww-event-row${isNow ? ' is-active' : ''}`);
            row.appendChild(el('div', 'ww-event-row-title', `${c.icon || '⚡'} ${c.name}${isNow ? ' (AKTIF)' : ''}`));
            row.appendChild(el('div', 'ww-event-row-desc', `${c.bannerText || ''} • Peluang DITERIMA: ${Number(c.acceptChanceBoost) >= 0 ? '+' : ''}${Number(c.acceptChanceBoost) || 0}%`));
            body.appendChild(row);
        });

        modal.classList.remove('hidden');
    }

    function closeEventDrawer() {
        const modal = $('ww-event-drawer');
        if (modal) modal.classList.add('hidden');
    }

    function renderQueue() {
        const box = $('ww-queue-strip');
        if (!box) return;
        clearEl(box);
        const st = eng.getState();
        const items = st.queue || [];
        items.forEach((n, idx) => {
            const chip = el('span', `ww-queue-chip${idx === 0 ? ' is-front' : ''}`, `${n.avatar || '🧑'} ${n.name}`);
            box.appendChild(chip);
        });
    }

    function appendChat(role, sender, text) {
        const log = $('ww-chat-log');
        if (!log) return;
        const row = el('div', `ww-bubble-row is-${role}`);
        const card = el('div', 'ww-bubble');
        const head = el('div', 'ww-bubble-sender', sender);
        const body = el('div', 'ww-bubble-text', text); // 100% textContent (anti-XSS)
        card.appendChild(head);
        card.appendChild(body);
        row.appendChild(card);
        log.appendChild(row);
        while (log.children.length > 24) {
            log.removeChild(log.firstChild);
        }
        log.scrollTop = log.scrollHeight;
    }

    function clearChatLog() {
        const log = $('ww-chat-log');
        if (log) clearEl(log);
    }

    function triggerStamp(verdict) {
        const overlay = $('ww-stamp-overlay');
        const stamp = $('ww-stamp-text');
        const stage = $('ww-stage');
        if (!overlay || !stamp) return;
        const meta = eng.getVerdictMeta(verdict);
        stamp.textContent = meta.stamp;
        stamp.setAttribute('data-verdict', verdict);
        overlay.classList.remove('hidden');
        overlay.classList.remove('is-slam');
        void overlay.offsetWidth;
        overlay.classList.add('is-slam');
        triggerArmSlam();
        if (stage) {
            stage.setAttribute('data-verdict', verdict);
            stage.classList.remove('is-shake');
            void stage.offsetWidth;
            stage.classList.add('is-shake');
        }
        // Settle tiny stamp cleanly onto the desk paper corner after slam
        const paper = $('ww-desk-paper');
        const paperStamp = $('ww-paper-stamp');
        if (paper && paperStamp) {
            const shortCode = verdict === 'DITERIMA' ? 'OK' : (verdict === 'MAGANG' ? 'MGN' : (verdict === 'DIUSIR' ? 'OUT' : 'NO'));
            paperStamp.textContent = shortCode;
            paperStamp.setAttribute('data-verdict', verdict);
            paper.classList.remove('hidden');
        }
        audio.playSfx('stamp');
        setTimeout(() => audio.playSfx(meta.sfx), 180);
    }

    function hideStamp() {
        const overlay = $('ww-stamp-overlay');
        if (overlay) overlay.classList.add('hidden');
        const stage = $('ww-stage');
        if (stage) stage.removeAttribute('data-verdict');
        const paper = $('ww-desk-paper');
        if (paper) paper.classList.add('hidden');
    }

    const ACCEPTED_QUOTES = [
        'Resmi! ID Card emas aktif — selamat datang di tim PT SISTEM ALTA!',
        'Stempel hijau turun. Meja kerja dan kopi kantor menunggu!',
        'Jawaban tajam, energi pas. Langsung tanda tangan kontrak!'
    ];
    const INTERN_QUOTES = [
        'Selamat datang di jalur magang! Rak arsip lantai 2 sudah menunggu.',
        'Potensinya oke, mari asah stamina lewat tumpukan map lembur dulu.',
        'Mulai dari magang dulu — bukti kerja nyata membuka kursi tetap.'
    ];

    function showRainCutscene(verdict, titleObj) {
        const cs = $('ww-rain-cutscene');
        const qEl = $('ww-rain-quote');
        const tEl = $('ww-rain-tag');
        const cfg = data.getConfig();
        if (!cs) return;
        const v = String(verdict || 'DIUSIR').toUpperCase();
        let scene = 'rain';
        let quotePool = Array.isArray(cfg.rainQuotes) && cfg.rainQuotes.length
            ? cfg.rainQuotes
            : ['Minimal payungnya estetik...'];
        let fallbackTag = 'Pulang kehujanan';

        if (v === 'DITERIMA') {
            scene = 'accepted';
            quotePool = ACCEPTED_QUOTES;
            fallbackTag = 'Lolos Seleksi!';
        } else if (v === 'MAGANG') {
            scene = 'intern';
            quotePool = INTERN_QUOTES;
            fallbackTag = 'Jalur Magang';
        }

        cs.setAttribute('data-scene', scene);
        const quote = pickOne(quotePool, quotePool[0]);
        if (qEl) qEl.textContent = `"${quote}"`;
        if (tEl) tEl.textContent = `${v} • ${titleObj ? `${titleObj.icon || '🏅'} ${titleObj.name}` : fallbackTag}`;
        cs.classList.remove('hidden');
    }

    function hideRainCutscene() {
        const cs = $('ww-rain-cutscene');
        if (cs) cs.classList.add('hidden');
    }

    function updateHrdTimerUi(secLeft, total) {
        const bar = $('ww-hrd-timer-fill');
        const txt = $('ww-hrd-timer-text');
        if (txt) txt.textContent = `${secLeft}d`;
        if (bar) {
            const pct = total > 0 ? Math.max(0, Math.min(100, (secLeft / total) * 100)) : 0;
            bar.style.width = `${pct}%`;
            bar.classList.toggle('is-urgent', secLeft <= 6);
        }
    }

    function renderResultCard(res) {
        const card = $('ww-result-card');
        if (!card) return;
        clearEl(card);
        card.classList.remove('hidden');

        const meta = eng.getVerdictMeta(res.verdict);
        const top = el('div', 'ww-res-top');
        const badge = el('span', 'ww-res-badge', meta.stamp);
        badge.style.borderColor = meta.color;
        badge.style.color = meta.color;
        top.appendChild(badge);
        if (res.autoSwitched) {
            top.appendChild(el('span', 'ww-res-auto', '🤖 Auto-Switch AI'));
        } else if (res.modeUsed === 'hybrid_llm') {
            top.appendChild(el('span', 'ww-res-auto', '✨ Hybrid AI'));
        }
        card.appendChild(top);

        if (res.reason) {
            card.appendChild(el('div', 'ww-res-reason', res.reason));
        }
        if (res.title) {
            const tRow = el('div', 'ww-res-title', `Gelar: ${res.title.icon || '🏅'} ${res.title.name} (${res.title.rarity || 'Umum'})`);
            card.appendChild(tRow);
        }
        if (res.goldNote) {
            card.appendChild(el('div', 'ww-res-gold', res.goldNote));
        }

        const isHireVerdict = Boolean(res.justHired);
        if (isHireVerdict) {
            const label = res.hiredLabel || getEmployeeStatusLabel();
            card.appendChild(el('div', 'ww-res-welcome', `Selamat! Anda resmi bergabung di PT SISTEM ALTA sebagai ${label}.`));
        }

        const actions = el('div', 'ww-res-actions');
        if (isHireVerdict) {
            const btnOffice = el('button', 'ww-btn ww-btn-gold', '🏢 Masuk Kantor PT ALTA');
            btnOffice.type = 'button';
            btnOffice.onclick = () => {
                syncEmployeeAccessUi({ switchToHrd: true, autoOpenDrawer: false });
                if (global.ALTA_PT_CLIENT && typeof global.ALTA_PT_CLIENT.openDrawer === 'function') {
                    global.ALTA_PT_CLIENT.openDrawer('idcard');
                }
            };
            actions.appendChild(btnOffice);
        } else {
            const btnNext = el('button', 'ww-btn ww-btn-gold', '↻ Sesi Berikutnya');
            btnNext.type = 'button';
            btnNext.onclick = () => startRound();
            actions.appendChild(btnNext);
        }

        const csLabel = res.verdict === 'DITERIMA'
            ? '🎉 Putar Cutscene'
            : (res.verdict === 'MAGANG' ? '📁 Putar Cutscene' : '🌧️ Putar Cutscene');
        const btnRain = el('button', 'ww-btn ww-btn-ghost', csLabel);
        btnRain.type = 'button';
        btnRain.onclick = () => showRainCutscene(res.verdict, res.title);
        actions.appendChild(btnRain);
        card.appendChild(actions);
    }

    function hideResultCard() {
        const card = $('ww-result-card');
        if (card) card.classList.add('hidden');
    }

    function renderModeControls() {
        const box = $('ww-controls');
        if (!box) return;
        clearEl(box);
        const st = eng.getState();
        const cfg = data.getConfig();
        const player = data.readLocalPlayerContext();

        const timerWrap = $('ww-hrd-timer-wrap');
        if (timerWrap) timerWrap.classList.toggle('hidden', st.phase !== 'hrd_turn');
        updateFollowUpHeader();

        if (st.mode === 'soloApplicant') {
            const comp = el('div', 'ww-composer-row');
            const inp = el('textarea', 'ww-textarea');
            inp.id = 'ww-answer-input';
            inp.maxLength = 260;
            inp.rows = 2;
            inp.placeholder = st.awaitingFollowUp
                ? 'Tulis jawaban lanjutanmu untuk HRD...'
                : 'Tulis jawabanmu untuk HRD... (jujur, santai, angka, atau serius)';
            const submitBtn = el('button', 'ww-btn ww-btn-gold ww-btn-send', st.awaitingFollowUp ? 'Balas' : 'Kirim');
            submitBtn.type = 'button';
            submitBtn.onclick = () => handleApplicantSubmit(inp.value, false);
            inp.addEventListener('keydown', (ev) => {
                if (ev.key === 'Enter' && !ev.shiftKey) {
                    ev.preventDefault();
                    handleApplicantSubmit(inp.value, false);
                }
            });
            comp.appendChild(inp);
            comp.appendChild(submitBtn);
            box.appendChild(comp);
            return;
        }

        if (st.mode === 'soloHrd') {
            if (!st.currentApplicant) {
                const startBtn = el('button', 'ww-btn ww-btn-gold ww-full', '🔔 Panggil Pelamar Berikutnya');
                startBtn.type = 'button';
                startBtn.onclick = () => callNextNpcForHrd();
                box.appendChild(startBtn);
                return;
            }
            const info = el('div', 'ww-mini-hint', `Giliran Anda sebagai ${cfg.persona.hrdName}: tentukan nasib ${st.currentApplicant.name}! Jika diam sampai waktu habis, AI otomatis mengambil alih.`);
            box.appendChild(info);
            box.appendChild(buildHrdDecisionGrid((verdict) => finalizeHrdDecision(verdict, false)));
            return;
        }

        if (st.mode === 'passAndPlay') {
            if (st.phase === 'curtain') {
                const curtain = el('div', 'ww-curtain');
                curtain.appendChild(el('div', 'ww-curtain-title', localPassRole === 'pelamar' ? '📱 Serahkan HP ke PELAMAR' : '📱 Serahkan HP ke HRD'));
                const openBtn = el('button', 'ww-btn ww-btn-gold', 'Saya Siap!');
                openBtn.type = 'button';
                openBtn.onclick = () => {
                    st.phase = localPassRole === 'pelamar' ? 'answering' : 'hrd_turn';
                    renderModeControls();
                    if (st.phase === 'hrd_turn') {
                        eng.startHrdTimer(updateHrdTimerUi, () => handleHrdAutoSwitch());
                    }
                };
                curtain.appendChild(openBtn);
                box.appendChild(curtain);
                return;
            }
            if (st.phase === 'answering') {
                const inp = el('textarea', 'ww-textarea');
                inp.maxLength = 240;
                inp.rows = 2;
                inp.placeholder = 'Pemain 1 (Pelamar): ketik jawaban lucumu lalu serahkan HP ke HRD!';
                const sendBtn = el('button', 'ww-btn ww-btn-gold ww-full', '🙈 Kirim & Tutup Layar untuk HRD');
                sendBtn.type = 'button';
                sendBtn.onclick = () => {
                    const txt = data.maskBlockedWords(inp.value, cfg.blockedWords).text;
                    if (!txt) return showToast('Tulis jawaban dulu ya!', true);
                    st.lastAnswer = txt;
                    localPassRole = 'hrd';
                    st.phase = 'curtain';
                    renderModeControls();
                };
                box.appendChild(inp);
                box.appendChild(sendBtn);
                return;
            }
            if (st.phase === 'hrd_turn') {
                box.appendChild(el('div', 'ww-bubble-preview', `Jawaban Pelamar: "${st.lastAnswer}"`));
                box.appendChild(buildHrdDecisionGrid((v) => finalizeHrdDecision(v, false)));
                return;
            }
        }

        if (st.mode === 'duelAi') {
            if (st.duelTurnIdx < 2) {
                const label = st.duelTurnIdx === 0 ? 'Pelamar 1' : 'Pelamar 2';
                const nameInp = el('input', 'ww-input');
                nameInp.maxLength = 24;
                nameInp.placeholder = `Nama ${label}`;
                nameInp.value = st.duelTurnIdx === 0 ? player.playerName : 'Rival Meja Sebelah';
                const ansInp = el('textarea', 'ww-textarea');
                ansInp.maxLength = 220;
                ansInp.rows = 2;
                ansInp.placeholder = `${label}: yakinkan Juri AI kenapa kamu lebih layak!`;
                const nextBtn = el('button', 'ww-btn ww-btn-gold ww-full', st.duelTurnIdx === 0 ? '➡️ Simpan & Giliran Pelamar 2' : '⚖️ Minta Putusan Juri AI');
                nextBtn.type = 'button';
                nextBtn.onclick = () => {
                    const nm = data.cleanText(nameInp.value, 24) || label;
                    const ans = data.cleanText(ansInp.value, 220);
                    if (!ans) return showToast('Isi jawaban dulu ya!', true);
                    st.duelApplicants.push({ name: nm, answer: ans });
                    appendChat('player', `🎤 ${nm}`, data.maskBlockedWords(ans, cfg.blockedWords).text);
                    if (st.duelTurnIdx === 0) {
                        st.duelTurnIdx = 1;
                        renderModeControls();
                    } else {
                        resolveDuelAi();
                    }
                };
                box.appendChild(nameInp);
                box.appendChild(ansInp);
                box.appendChild(nextBtn);
                return;
            }
        }

        if (st.mode === 'room2Tab' || st.mode === 'onlineRoom') {
            const sState = sync.getState();
            if (!sState.roomCode) {
                const panel = el('div', 'ww-room-panel');

                if (st.mode === 'onlineRoom') {
                    const subRow = el('div', 'ww-room-sub-row');
                    const subSel = el('select', 'ww-room-select');
                    [
                        ['hrd_vs_applicant', 'HRD vs Pelamar'],
                        ['duel_2p', 'Duel 2 Pelamar']
                    ].forEach(([val, lbl]) => {
                        const opt = el('option', '', lbl);
                        opt.value = val;
                        subSel.appendChild(opt);
                    });
                    const visSel = el('select', 'ww-room-select');
                    [
                        ['public', 'Publik'],
                        ['private', 'Privat']
                    ].forEach(([val, lbl]) => {
                        const opt = el('option', '', lbl);
                        opt.value = val;
                        visSel.appendChild(opt);
                    });
                    subRow.appendChild(subSel);
                    subRow.appendChild(visSel);
                    panel.appendChild(subRow);

                    const codeInp = el('input', 'ww-input');
                    codeInp.maxLength = 4;
                    codeInp.placeholder = 'KODE 4 HURUF (GABUNG)';
                    panel.appendChild(codeInp);

                    const row = el('div', 'ww-btn-row');
                    const btnCreate = el('button', 'ww-btn ww-btn-gold', '⚔️ Buat Room');
                    btnCreate.type = 'button';
                    btnCreate.onclick = async () => {
                        btnCreate.disabled = true;
                        const r = await sync.createOnlineRoom(player, {
                            role: subSel.value === 'duel_2p' ? 'pelamar' : 'hrd',
                            subMode: subSel.value,
                            isPublic: visSel.value === 'public'
                        });
                        btnCreate.disabled = false;
                        if (!r.ok) return showToast(r.error, true);
                        global.__wwSeenRoomEvents = {};
                        showToast(`Room Online ${r.roomCode} dibuat! Bagikan kodenya.`);
                        renderModeControls();
                    };
                    const btnJoin = el('button', 'ww-btn ww-btn-cyan', 'Masuk');
                    btnJoin.type = 'button';
                    btnJoin.onclick = async () => {
                        const code = sync.sanitizeCode(codeInp.value);
                        if (code.length !== 4) return showToast('Masukkan kode 4 karakter.', true);
                        btnJoin.disabled = true;
                        const r = await sync.joinOnlineRoom(code, player, 'pelamar');
                        btnJoin.disabled = false;
                        if (!r.ok) return showToast(r.error, true);
                        global.__wwSeenRoomEvents = {};
                        showToast(`Gabung Room Online ${code}!`);
                        renderModeControls();
                    };
                    row.appendChild(btnCreate);
                    row.appendChild(btnJoin);
                    panel.appendChild(row);

                    // Public Rooms list (manual Refresh, ZERO auto-polling outside room)
                    const pubHead = el('div', 'ww-room-bar');
                    pubHead.appendChild(el('span', 'ww-mini-hint', 'Room Terbuka (maks. 10, Refresh manual)'));
                    const btnRef = el('button', 'ww-btn ww-btn-ghost ww-sm', '↻ Refresh');
                    btnRef.type = 'button';
                    const pubList = el('div', 'ww-pub-list');
                    const loadPub = async () => {
                        clearEl(pubList);
                        pubList.appendChild(el('div', 'ww-mini-hint', 'Memuat daftar room...'));
                        const lr = await sync.listPublicRooms();
                        clearEl(pubList);
                        if (!lr.ok || !lr.rooms.length) {
                            pubList.appendChild(el('div', 'ww-mini-hint', lr.ok ? 'Belum ada room publik menunggu.' : lr.error));
                            return;
                        }
                        lr.rooms.forEach(rm => {
                            const item = el('div', 'ww-pub-item');
                            const meta = el('div', 'ww-pub-meta', `${rm.roomCode} • ${rm.hostName || 'Host'} (${rm.subMode === 'duel_2p' ? 'Duel 2P' : 'HRD vs Pelamar'})`);
                            const bGo = el('button', 'ww-btn ww-btn-cyan ww-sm', 'Gabung');
                            bGo.type = 'button';
                            bGo.onclick = async () => {
                                const jr = await sync.joinOnlineRoom(rm.roomCode, player, 'pelamar');
                                if (!jr.ok) return showToast(jr.error, true);
                                global.__wwSeenRoomEvents = {};
                                showToast(`Masuk ke Room ${rm.roomCode}!`);
                                renderModeControls();
                            };
                            item.appendChild(meta);
                            item.appendChild(bGo);
                            pubList.appendChild(item);
                        });
                    };
                    btnRef.onclick = loadPub;
                    pubHead.appendChild(btnRef);
                    panel.appendChild(pubHead);
                    panel.appendChild(pubList);
                    panel.appendChild(el('div', 'ww-mini-hint', 'Tamu lokal bermain gratis (0 G). Polling 2,8 detik hanya aktif di dalam room & otomatis jeda saat layar disembunyikan.'));
                    box.appendChild(panel);
                    return;
                }

                // Room 2-Tab (BroadcastChannel local)
                const row = el('div', 'ww-btn-row');
                const codeInp = el('input', 'ww-input');
                codeInp.maxLength = 4;
                codeInp.placeholder = 'KODE 4 HURUF';
                const btnCreate = el('button', 'ww-btn ww-btn-gold', '🪟 Buat Room');
                btnCreate.type = 'button';
                btnCreate.onclick = () => {
                    const r = sync.openBroadcastRoom(codeInp.value, 'hrd', player.playerName);
                    if (!r.ok) return showToast(r.error, true);
                    showToast(`Room 2-Tab ${r.roomCode} siap! Buka tab kedua dengan kode sama.`);
                    renderModeControls();
                };
                const btnJoin = el('button', 'ww-btn ww-btn-cyan', 'Masuk');
                btnJoin.type = 'button';
                btnJoin.onclick = () => {
                    const code = sync.sanitizeCode(codeInp.value);
                    if (code.length !== 4) return showToast('Masukkan kode 4 karakter.', true);
                    const r = sync.openBroadcastRoom(code, 'pelamar', player.playerName);
                    if (!r.ok) return showToast(r.error, true);
                    showToast(`Terhubung ke Room 2-Tab ${code}!`);
                    renderModeControls();
                };
                panel.appendChild(codeInp);
                row.appendChild(btnCreate);
                row.appendChild(btnJoin);
                panel.appendChild(row);
                panel.appendChild(el('div', 'ww-mini-hint', 'Room 2-Tab berjalan 100% lokal (0 kuota server).'));
                box.appendChild(panel);
                return;
            }

            const top = el('div', 'ww-room-bar');
            const roleTag = sState.transport === 'online'
                ? `${sState.roomCode} • ${sState.myRole === 'hrd' ? 'HRD' : 'Pelamar'}${sState.isGuest ? ' (0G)' : ''}`
                : `${sState.roomCode} (2-Tab)`;
            top.appendChild(el('span', 'ww-room-code', `ROOM: ${roleTag}`));
            const barBtns = el('div', 'ww-btn-row');
            const copyBtn = el('button', 'ww-btn ww-btn-cyan ww-sm', 'Salin');
            copyBtn.type = 'button';
            copyBtn.onclick = () => {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(sState.roomCode).then(() => showToast(`Kode ${sState.roomCode} disalin!`)).catch(() => showToast(`Kode: ${sState.roomCode}`));
                } else {
                    showToast(`Kode Room: ${sState.roomCode}`);
                }
            };
            const leaveBtn = el('button', 'ww-btn ww-btn-ghost ww-sm', 'Keluar');
            leaveBtn.type = 'button';
            leaveBtn.onclick = async () => {
                await sync.leaveRoom(player);
                eng.stopHrdTimer();
                renderModeControls();
            };
            barBtns.appendChild(copyBtn);
            barBtns.appendChild(leaveBtn);
            top.appendChild(barBtns);
            box.appendChild(top);

            const comp = el('div', 'ww-composer-row');
            const inp = el('textarea', 'ww-textarea');
            inp.maxLength = 140;
            inp.rows = 2;
            inp.placeholder = sState.myRole === 'hrd'
                ? 'Kirim pertanyaan / komentar HRD (maks. 140)...'
                : 'Kirim jawaban sebagai Pelamar (maks. 140)...';
            const sendBtn = el('button', 'ww-btn ww-btn-gold ww-btn-send', 'Kirim');
            sendBtn.type = 'button';
            sendBtn.onclick = async () => {
                const text = data.maskBlockedWords(inp.value, cfg.blockedWords).text.slice(0, 140);
                if (!text) return showToast('Tulis pesan dulu ya!', true);
                if (sState.transport === 'broadcast') {
                    appendChat(sState.myRole === 'hrd' ? 'hrd' : 'player', sState.myRole === 'hrd' ? `👔 ${player.playerName}` : `🧑 ${player.playerName}`, text);
                    sync.sendBroadcast('APPLICANT_ANSWER', { playerName: player.playerName, text });
                    inp.value = '';
                } else {
                    const actType = sState.myRole === 'hrd' ? 'question' : 'answer';
                    const r = await sync.sendOnlineAction(player, actType, { text });
                    if (!r.ok) return showToast(r.error, true);
                    inp.value = '';
                }
            };
            comp.appendChild(inp);
            comp.appendChild(sendBtn);
            box.appendChild(comp);
            box.appendChild(buildHrdDecisionGrid(async (v) => {
                if (sState.transport === 'broadcast') {
                    sync.sendBroadcast('HRD_VERDICT', { verdict: v, by: player.playerName });
                    finalizeHrdDecision(v, false);
                } else {
                    const r = await sync.sendOnlineAction(player, 'verdict', { verdict: v });
                    if (!r.ok) return showToast(r.error, true);
                }
            }));
            return;
        }

        const startBtn = el('button', 'ww-btn ww-btn-gold ww-full', '🎬 Mulai Sesi Baru');
        startBtn.type = 'button';
        startBtn.onclick = () => startRound();
        box.appendChild(startBtn);
    }

    function buildHrdDecisionGrid(onPick) {
        const grid = el('div', 'ww-decision-grid');
        const defs = [
            { v: 'DITERIMA', label: '✅ DITERIMA', cls: 'is-accept' },
            { v: 'MAGANG', label: '📎 MAGANG', cls: 'is-intern' },
            { v: 'DITOLAK', label: '❌ DITOLAK', cls: 'is-reject' },
            { v: 'DIUSIR', label: '🚪 DIUSIR', cls: 'is-kick' }
        ];
        defs.forEach(d => {
            const b = el('button', `ww-stamp-btn ${d.cls}`, d.label);
            b.type = 'button';
            b.onclick = () => onPick(d.v);
            grid.appendChild(b);
        });
        return grid;
    }

    async function handleApplicantSubmit(rawText, forceVerdict) {
        if (isSubmitting) return;
        const st = eng.getState();
        const cfg = data.getConfig();
        if (!cfg.enabled) return showToast('Ruang Wawancara sedang ditutup Admin.', true);
        if (!forceVerdict && !eng.canSubmitNow()) return showToast('Tunggu sebentar sebelum mengirim jawaban lagi.', true);

        const text = forceVerdict
            ? (data.cleanText(rawText, 260) || st.lastAnswer || 'Cukup itu saja jawaban saya.')
            : data.cleanText(rawText, 260);
        if (!text) return showToast('Tulis jawabanmu dulu!', true);

        isSubmitting = true;
        try {
            if (!forceVerdict) eng.applySubmitCooldown();
            if (!st.activeTxId) st.activeTxId = eng.newTxId();
            const player = data.readLocalPlayerContext();

            // Bayar tiket masuk otoritatif HANYA sekali per ronde bila > 0 G
            const fee = Number(cfg.economy.entryFeeGold) || 0;
            if (fee > 0 && !st.ticketPaidForRound) {
                const enterRes = await eng.sendWorkerTx('enter', {});
                if (!enterRes.ok) {
                    if (enterRes.code === 'CONFIG_CHANGED') {
                        applyConfigToUi(data.getConfig(), 'config_changed');
                    }
                    showToast(enterRes.error || 'Gagal membayar tiket masuk.', true);
                    return;
                }
                st.ticketPaidForRound = true;
            }

            const evalRes = await eng.evaluateAnswerSmart(text, {
                turnIndex: st.turnIndex,
                prevAnswers: st.prevAnswers,
                forceVerdict: Boolean(forceVerdict)
            });

            if (!forceVerdict) {
                st.lastAnswer = evalRes.cleanText;
                st.prevAnswers.push(evalRes.cleanText);
                appendChat('player', `🧑 ${player.playerName}`, evalRes.cleanText);
                audio.speak(evalRes.cleanText, 'player');
            }

            setHrdMood(evalRes.mood);
            appendChat('hrd', `👔 ${cfg.persona.hrdName}`, evalRes.reply);
            setTimeout(() => audio.speak(evalRes.reply, evalRes.mood === 'panik' ? 'panik' : 'hrd'), 180);

            if (evalRes.isFollowUp && !forceVerdict) {
                st.awaitingFollowUp = true;
                st.turnIndex = Math.min(3, st.turnIndex + 1);
                renderModeControls();
                return;
            }

            st.awaitingFollowUp = false;
            st.lastReason = evalRes.reason || '';
            st.lastModeUsed = evalRes.modeUsed || 'smart_local';
            await finishRoundWithVerdict(evalRes.verdict || 'MAGANG', evalRes.title, false, evalRes.reason, evalRes.modeUsed);
        } finally {
            isSubmitting = false;
        }
    }

    function callNextNpcForHrd() {
        roundSeq += 1;
        hideToast();
        clearChatLog();
        const st = eng.getState();
        if (!st.queue.length) st.queue = eng.buildQueue();
        const npc = st.queue.shift();
        st.currentApplicant = npc;
        st.phase = 'hrd_turn';
        st.activeTxId = eng.newTxId();
        st.ticketPaidForRound = false;
        renderQueue();
        hideStamp();
        hideResultCard();
        hideRainCutscene();
        setApplicantState('idle');
        setHrdMood('curiga');
        audio.playSfx('bell');
        appendChat('player', `${npc.avatar || '🧑'} ${npc.name} (${npc.role})`, npc.pitch);
        audio.speak(npc.pitch, 'player');
        renderModeControls();
        eng.startHrdTimer(updateHrdTimerUi, () => handleHrdAutoSwitch());
    }

    async function handleHrdAutoSwitch() {
        const st = eng.getState();
        const cfg = data.getConfig();
        const sState = sync.getState();
        const sample = st.currentApplicant ? st.currentApplicant.pitch : st.lastAnswer;
        const evalRes = eng.evaluateAnswer(sample || 'Saya ingin bekerja.', { forceVerdict: true });
        appendChat('hrd', `🤖 ${cfg.persona.hrdName} (Auto-Switch)`, `Waktu HRD habis! Smart Local v2 mengambil alih: ${evalRes.reply}`);
        if (sState && sState.transport === 'online' && sState.roomCode) {
            const player = data.readLocalPlayerContext();
            await sync.sendOnlineAction(player, 'ai_takeover', {
                verdict: evalRes.verdict || 'MAGANG',
                text: String(evalRes.reply || '').slice(0, 140)
            });
        }
        finalizeHrdDecision(evalRes.verdict || 'MAGANG', true, evalRes.reason);
    }

    async function finalizeHrdDecision(verdict, autoSwitched, reasonOpt) {
        eng.stopHrdTimer();
        const st = eng.getState();
        const cfg = data.getConfig();
        const title = eng.findTitleByVerdict(verdict, data.getActiveChaosEvent());
        if (st.mode === 'passAndPlay' && st.lastAnswer) {
            appendChat('player', '🧑 Pelamar', st.lastAnswer);
        }
        const meta = eng.getVerdictMeta(verdict);
        setHrdMood(meta.mood);
        if (!autoSwitched) {
            const line = pickOne(HUMAN_HRD_VERDICT_LINES[verdict] || HUMAN_HRD_VERDICT_LINES.MAGANG, 'Sesi dinilai.');
            appendChat('hrd', `👔 ${cfg.persona.hrdName}`, line);
        }
        await finishRoundWithVerdict(verdict, title, Boolean(autoSwitched), reasonOpt || '', 'smart_local');
    }

    async function resolveDuelAi() {
        const st = eng.getState();
        const cfg = data.getConfig();
        const a = st.duelApplicants[0];
        const b = st.duelApplicants[1];
        const evA = eng.evaluateAnswer(a.answer, { forceVerdict: true, prevAnswers: [] });
        const evB = eng.evaluateAnswer(b.answer, { forceVerdict: true, prevAnswers: [] });
        const winner = evA.score >= evB.score ? { who: a, ev: evA } : { who: b, ev: evB };
        const loser = evA.score >= evB.score ? { who: b, ev: evB } : { who: a, ev: evA };
        setHrdMood('ramah');
        appendChat('hrd', `⚖️ Juri AI ${cfg.persona.hrdName}`, `Pemenang duel: ${winner.who.name} (${winner.ev.score} poin) unggul tipis atas ${loser.who.name} (${loser.ev.score} poin)! ${winner.ev.reply}`);
        audio.speak(`Pemenang duel adalah ${winner.who.name}`, 'hrd');
        st.duelTurnIdx = 0;
        st.duelApplicants = [];
        await finishRoundWithVerdict(winner.ev.verdict || 'MAGANG', winner.ev.title, false, winner.ev.reason, winner.ev.modeUsed);
    }

    async function finishRoundWithVerdict(verdict, titleObj, autoSwitched, reason, modeUsed) {
        const st = eng.getState();
        const player = data.readLocalPlayerContext();
        st.phase = 'result';
        st.awaitingFollowUp = false;
        st.lastVerdict = verdict;
        st.lastTitle = titleObj;
        st.lastAutoSwitched = autoSwitched;

        if (verdict === 'DITERIMA') setApplicantState('accepted');
        else if (verdict === 'DITOLAK') setApplicantState('rejected');
        else if (verdict === 'DIUSIR') setApplicantState('kicked');
        else setApplicantState('idle');

        triggerStamp(verdict);
        data.recordLocalStat(player.accountId, verdict);
        if (titleObj && titleObj.id) {
            data.unlockTitleLocal(player.accountId, titleObj.id);
        }

        let goldNote = '';
        const txRes = await eng.sendWorkerTx('complete', {
            verdict,
            titleId: (titleObj && titleObj.id) || '',
            mode: st.mode
        });
        if (txRes && txRes.ok) {
            if (Number(txRes.rewardGold) > 0) {
                goldNote = `+${Number(txRes.rewardGold).toLocaleString('id-ID')} Gold cair ke akun (sumber: ${txRes.rewardSource || 'Brankas'})!`;
            } else if (txRes.walletEmpty) {
                goldNote = 'Hadiah Gold 0 G (saldo kantong sumber belum cukup — gelar tetap terbuka!).';
            } else if (txRes.dailyLimitReached) {
                goldNote = 'Batas hadiah Gold harian tercapai — gelar & stempel tetap tercatat!';
            }
            applyConfigToUi(data.getConfig(), 'after_tx');
        } else if (txRes && txRes.code === 'CONFIG_CHANGED') {
            goldNote = 'Pengaturan ekonomi diperbarui Admin — hadiah dihitung ulang.';
            applyConfigToUi(data.getConfig(), 'config_changed');
        }

        // Forced Appeal ("BANDING PAKSA") when rejected/kicked in soloApplicant mode (guarded by roundSeq so it never leaks into a new round)
        const thisRoundSeq = roundSeq;
        if (st.mode === 'soloApplicant' && (verdict === 'DITOLAK' || verdict === 'DIUSIR') && typeof eng.submitForcedAppeal === 'function') {
            eng.submitForcedAppeal(verdict, reason).then((ap) => {
                if (thisRoundSeq !== roundSeq || eng.getState().phase !== 'result') return;
                if (ap && ap.notice) {
                    appendChat('hrd', '🚨 Sistem Banding Paksa', ap.notice);
                    showToast(ap.notice, false);
                }
            }).catch(() => {});
        }

        // Instant employee transition when DITERIMA / MAGANG in soloApplicant mode
        let justHired = false;
        let hiredLabel = '';
        if (st.mode === 'soloApplicant' && (verdict === 'DITERIMA' || verdict === 'MAGANG')) {
            const promoted = (typeof eng.promoteEmployeeLocal === 'function')
                ? eng.promoteEmployeeLocal(verdict)
                : null;
            justHired = true;
            hiredLabel = (promoted && (promoted.companyTitle || promoted.roleStatus))
                || (verdict === 'DITERIMA' ? 'Karyawan Tetap' : 'Magang');
            syncEmployeeAccessUi({ switchToHrd: false, autoOpenDrawer: false });
        }

        updateGalleryBadge();
        renderResultCard({ verdict, title: titleObj, autoSwitched, goldNote, reason, modeUsed, justHired, hiredLabel });
        renderModeControls();

        if (verdict === 'DIUSIR') {
            setTimeout(() => {
                if (thisRoundSeq === roundSeq && eng.getState().phase === 'result') {
                    showRainCutscene(verdict, titleObj);
                }
            }, 950);
        }
    }

    function startRound() {
        roundSeq += 1;
        if (typeof eng.resetRoundState === 'function') {
            eng.resetRoundState();
        } else {
            eng.stopHrdTimer();
        }
        hideToast();
        hideStamp();
        hideResultCard();
        hideRainCutscene();
        clearChatLog();

        const st = eng.getState();
        const cfg = data.getConfig();
        st.question = eng.nextQuestion();
        st.queue = eng.buildQueue();
        localPassRole = 'pelamar';
        st.phase = st.mode === 'passAndPlay' ? 'answering' : (st.mode === 'soloHrd' ? 'idle' : 'answering');

        setApplicantState('idle');
        renderQueue();
        const qBox = $('ww-question-bar');
        if (qBox) qBox.textContent = `Pertanyaan: "${st.question}"`;
        setHrdMood(cfg.persona.defaultMood || 'judes');
        renderModeControls();

        if (st.mode === 'soloApplicant') {
            appendChat('hrd', `👔 ${cfg.persona.hrdName}`, st.question);
        }
    }

    function switchMode(newMode) {
        if (newMode === 'soloApplicant' && isEmployeeActive()) {
            showToast('Mode Pelamar dikunci untuk karyawan aktif. Membuka Kantor PT ALTA.');
            if (global.ALTA_PT_CLIENT && typeof global.ALTA_PT_CLIENT.openDrawer === 'function') {
                global.ALTA_PT_CLIENT.openDrawer('idcard');
            }
            return;
        }
        const cfg = data.getConfig();
        if (newMode !== 'room2Tab' && cfg.modes && cfg.modes[newMode] === false) {
            return showToast('Mode ini sedang dimatikan oleh Admin.', true);
        }
        eng.stopHrdTimer();
        sync.leaveRoom();
        const st = eng.getState();
        st.mode = newMode;
        document.querySelectorAll('.ww-mode-btn[data-mode]').forEach(btn => {
            btn.classList.toggle('is-active', btn.getAttribute('data-mode') === newMode);
        });
        startRound();
    }

    function openGalleryModal() {
        const modal = $('ww-gallery-modal');
        const list = $('ww-gallery-list');
        if (!modal || !list) return;
        clearEl(list);
        const cfg = data.getConfig();
        const player = data.readLocalPlayerContext();
        const unlocked = new Set(data.getUnlockedTitles(player.accountId));
        const titles = (cfg.titles || []).filter(t => t && t.enabled !== false);
        const sub = $('ww-gallery-sub');
        const count = titles.filter(t => unlocked.has(t.id)).length;
        if (sub) sub.textContent = `Status: ${player.hasServerAuth ? 'Terhubung' : 'Tamu Lokal'} • Terbuka ${count}/${titles.length}`;

        titles.forEach(t => {
            const has = unlocked.has(t.id);
            const card = el('div', `ww-gal-card${has ? ' is-unlocked' : ''}`);
            card.appendChild(el('div', 'ww-gal-ico', has ? (t.icon || '🏅') : '🔒'));
            const meta = el('div', 'ww-gal-meta');
            meta.appendChild(el('div', 'ww-gal-name', has ? t.name : 'Gelar Terkunci'));
            meta.appendChild(el('div', 'ww-gal-desc', has ? t.description : `Stempel: ${t.verdictType || 'RAHASIA'} • ${t.rarity || 'Umum'}`));
            card.appendChild(meta);
            list.appendChild(card);
        });
        modal.classList.remove('hidden');
    }

    function closeGalleryModal() {
        const modal = $('ww-gallery-modal');
        if (modal) modal.classList.add('hidden');
    }

    function handleIncomingRoomMsg(msg) {
        if (!msg || typeof msg !== 'object') return;
        const st = eng.getState();
        const cfg = data.getConfig();
        if (msg.type === 'PEER_JOIN') {
            showToast(`${msg.playerName || 'Teman'} masuk ke Room!`);
            appendChat('hrd', '🚪 Sistem Room', `${msg.playerName || 'Teman'} bergabung sebagai ${msg.role || 'pemain'}.`);
        } else if (msg.type === 'APPLICANT_ANSWER' && msg.payload) {
            const safeTxt = data.maskBlockedWords(msg.payload.text, cfg.blockedWords).text;
            st.lastAnswer = safeTxt;
            appendChat('player', `🧑 ${data.cleanText(msg.payload.playerName || 'Pelamar', 28)}`, safeTxt);
            st.phase = 'hrd_turn';
            eng.startHrdTimer(updateHrdTimerUi, () => handleHrdAutoSwitch());
            renderModeControls();
        } else if (msg.type === 'HRD_VERDICT' && msg.payload) {
            finalizeHrdDecision(String(msg.payload.verdict || 'MAGANG').toUpperCase(), false);
        } else if (msg.type === 'ONLINE_STATE' && msg.room) {
            global.__wwSeenRoomEvents = global.__wwSeenRoomEvents || {};
            const evs = Array.isArray(msg.room.events) ? msg.room.events : [];
            evs.forEach(ev => {
                if (!ev || !ev.id || global.__wwSeenRoomEvents[ev.id]) return;
                global.__wwSeenRoomEvents[ev.id] = true;
                const safeBy = data.cleanText(ev.byName || 'Pemain', 20);
                if (ev.type === 'question' || ev.type === 'comment') {
                    appendChat('hrd', `👔 ${safeBy}`, data.maskBlockedWords(ev.text, cfg.blockedWords).text);
                } else if (ev.type === 'answer') {
                    const txt = data.maskBlockedWords(ev.text, cfg.blockedWords).text;
                    st.lastAnswer = txt;
                    appendChat('player', `🧑 ${safeBy}`, txt);
                    if (sync.getState().myRole === 'hrd') {
                        st.phase = 'hrd_turn';
                        eng.startHrdTimer(updateHrdTimerUi, () => handleHrdAutoSwitch());
                        renderModeControls();
                    }
                } else if (ev.type === 'ai_takeover') {
                    appendChat('hrd', `🤖 ${cfg.persona.hrdName} (Auto-Switch AI)`, data.maskBlockedWords(ev.text || 'AI mengambil alih putusan.', cfg.blockedWords).text);
                    finalizeHrdDecision(String(ev.verdict || 'MAGANG').toUpperCase(), true);
                } else if (ev.type === 'verdict') {
                    finalizeHrdDecision(String(ev.verdict || 'MAGANG').toUpperCase(), false);
                } else if (ev.type === 'leave') {
                    appendChat('hrd', '🚪 Sistem Room', `${safeBy} meninggalkan ruangan.`);
                    if (ev.role === 'hrd' && st.phase !== 'result') {
                        handleHrdAutoSwitch();
                    }
                }
            });
        } else if (msg.type === 'ONLINE_EXPIRED') {
            showToast('Room online kedaluwarsa (TTL 20 menit).', true);
            sync.leaveRoom(data.readLocalPlayerContext());
            renderModeControls();
        }
    }

    async function boot() {
        loadVersionBadge();
        updateMuteBtn();
        if (audio && typeof audio.setSpeakStateCallback === 'function') {
            audio.setSpeakStateCallback(setHrdSpeaking);
        }
        sync.setMessageHandler(handleIncomingRoomMsg);

        // Bind top controls
        const btnMute = $('ww-btn-mute');
        if (btnMute) btnMute.onclick = () => { audio.toggleMute(); updateMuteBtn(); };
        const btnGal = $('ww-btn-gallery');
        if (btnGal) btnGal.onclick = openGalleryModal;
        const btnGalClose = $('ww-gallery-close');
        if (btnGalClose) btnGalClose.onclick = closeGalleryModal;
        const btnRefresh = $('ww-btn-refresh');
        if (btnRefresh) btnRefresh.onclick = async () => {
            await data.loadLiveOverride({ force: true, reason: 'manual_refresh' });
            showToast('Pengaturan & status Event terbaru dimuat.');
        };
        const btnRainClose = $('ww-rain-close');
        if (btnRainClose) btnRainClose.onclick = hideRainCutscene;

        // Info popover toggle
        const btnInfo = $('ww-btn-info');
        const infoPop = $('ww-info-popover');
        if (btnInfo && infoPop) {
            btnInfo.onclick = (ev) => {
                ev.stopPropagation();
                const open = infoPop.classList.toggle('hidden') === false;
                btnInfo.setAttribute('aria-expanded', open ? 'true' : 'false');
            };
            document.addEventListener('click', (ev) => {
                if (!infoPop.classList.contains('hidden') && !infoPop.contains(ev.target) && ev.target !== btnInfo) {
                    infoPop.classList.add('hidden');
                    btnInfo.setAttribute('aria-expanded', 'false');
                }
            });
        }

        // Event drawer
        const btnEvent = $('ww-btn-event-drawer');
        if (btnEvent) btnEvent.onclick = openEventDrawer;
        const btnEventClose = $('ww-event-drawer-close');
        if (btnEventClose) btnEventClose.onclick = closeEventDrawer;

        // Chat header actions
        const btnChatClear = $('ww-btn-chat-clear');
        if (btnChatClear) btnChatClear.onclick = () => {
            clearChatLog();
            showToast('Log obrolan dibersihkan.');
        };
        const btnChatNew = $('ww-btn-chat-new');
        if (btnChatNew) btnChatNew.onclick = () => startRound();
        const btnForce = $('ww-btn-force-verdict');
        if (btnForce) btnForce.onclick = () => {
            const inp = $('ww-answer-input');
            handleApplicantSubmit(inp ? inp.value : '', true);
        };

        // Employee bar buttons
        const btnEmpOffice = $('ww-emp-open-office');
        if (btnEmpOffice) btnEmpOffice.onclick = () => {
            if (global.ALTA_PT_CLIENT && typeof global.ALTA_PT_CLIENT.openDrawer === 'function') {
                global.ALTA_PT_CLIENT.openDrawer('idcard');
            }
        };
        const btnEmpHrd = $('ww-emp-hrd-mode');
        if (btnEmpHrd) btnEmpHrd.onclick = () => switchMode('soloHrd');

        document.querySelectorAll('.ww-mode-btn[data-mode]').forEach(btn => {
            btn.onclick = () => switchMode(btn.getAttribute('data-mode'));
        });

        data.onConfigChange((cfg, reason) => applyConfigToUi(cfg, reason));
        const cfg = await data.init();
        applyConfigToUi(cfg, 'init');

        // Sync verified server employee status once before launching session
        const pCtx = data.readLocalPlayerContext();
        if (pCtx && pCtx.hasServerAuth && global.ALTA_PT_CLIENT && typeof global.ALTA_PT_CLIENT.loadData === 'function') {
            try { await global.ALTA_PT_CLIENT.loadData(); } catch (_) {}
        }

        const empActive = syncEmployeeAccessUi({ switchToHrd: true, autoOpenDrawer: false });
        if (empActive) {
            startRound(); // starts in soloHrd idle state, NOT Pelamar
            if (!isHrdModeQuery() && global.ALTA_PT_CLIENT && typeof global.ALTA_PT_CLIENT.openDrawer === 'function') {
                global.ALTA_PT_CLIENT.openDrawer('idcard');
            }
        } else if (isHrdModeQuery()) {
            switchMode('soloHrd');
        } else {
            startRound();
        }

        chaosTimerId = setInterval(() => {
            renderChaosBanner();
        }, 1000);
    }

    global.addEventListener('pagehide', () => {
        if (chaosTimerId) clearInterval(chaosTimerId);
        eng.stopHrdTimer();
        sync.leaveRoom();
        audio.stopAll();
    });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})(window);
