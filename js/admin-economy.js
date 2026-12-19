    // --- 0. BRANKAS GOLD & EKOSISTEM DINAMIS ---
    const SHOP_DRAFTS_KEY = 'ALTA_ADMIN_SHOP_DRAFTS_V1';
    const TOWER_DRAFTS_KEY = 'ALTA_ADMIN_TOWER_DRAFTS_V1';
    const QUIZ_DRAFTS_KEY = 'ALTA_ADMIN_QUIZ_DRAFTS_V1';

    const DEFAULT_RANK_TIERS = [
        { id: 'F', name: 'Rank F', order: 0, starsRequired: 4, icon: '🪨', color: '#94a3b8' },
        { id: 'E', name: 'Rank E', order: 1, starsRequired: 5, icon: '🥉', color: '#cd7f32' },
        { id: 'D', name: 'Rank D', order: 2, starsRequired: 6, icon: '🛡️', color: '#38bdf8' },
        { id: 'C', name: 'Rank C', order: 3, starsRequired: 7, icon: '⚔️', color: '#34d399' },
        { id: 'B', name: 'Rank B', order: 4, starsRequired: 8, icon: '💎', color: '#a78bfa' },
        { id: 'A', name: 'Rank A', order: 5, starsRequired: 10, icon: '🔥', color: '#f97316' },
        { id: 'S', name: 'Rank S', order: 6, starsRequired: 0, icon: '👑', color: '#facc15' }
    ];

    function getEcosystemTiers() {
        const tiers = cachedEcosystem && cachedEcosystem.rankConfig && Array.isArray(cachedEcosystem.rankConfig.tiers) && cachedEcosystem.rankConfig.tiers.length
            ? cachedEcosystem.rankConfig.tiers
            : DEFAULT_RANK_TIERS;
        return tiers.slice().sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
    }

    function populateRankDropdown(selectEl, selectedVal = '', includeEmpty = false, emptyLabel = '-- Bebas (Tanpa Syarat Rank) --') {
        if (!selectEl) return;
        const tiers = getEcosystemTiers();
        let html = includeEmpty ? `<option value="">${escapeHtml(emptyLabel)}</option>` : '';
        tiers.forEach(t => {
            const tid = String(t.id || '').toUpperCase();
            html += `<option value="${escapeHtml(tid)}">${escapeHtml(t.icon || '🎖️')} ${escapeHtml(t.name || tid)} (${escapeHtml(tid)})</option>`;
        });
        selectEl.innerHTML = html;
        if (selectedVal !== undefined && Array.from(selectEl.options).some(o => o.value === String(selectedVal))) {
            selectEl.value = String(selectedVal);
        }
    }

    async function ensureEcosystemLoaded(force = false) {
        if (cachedEcosystem && !force) return cachedEcosystem;
        try {
            const res = await workerApiFetch(`/api/ecosystem${force ? '?refresh=1' : ''}`, { method: 'GET' });
            if (res && res.ecosystem) {
                cachedEcosystem = res.ecosystem;
                return cachedEcosystem;
            }
        } catch (_) {}
        if (!cachedEcosystem) {
            cachedEcosystem = {
                gameVersion: '15.0.0',
                updateLogs: [],
                season: { number: 2, name: 'Season 2', startedAt: Date.now() },
                seasonEpoch: 1,
                seasonResetConfig: { enabled: true, tierDropSteps: 1, minResetTier: 'F', statResetPercent: 0, resetStarsToZero: true },
                rankConfig: { tiers: DEFAULT_RANK_TIERS.map(t => ({ ...t })), allowDynamicTiersAboveS: true, shopRankGateEnabled: true, towerRankGateEnabled: true },
                events: [],
                shopAppearance: { title: 'PASAR // TOKO RESMI', subtitle: '', bannerText: '', accentColor: '#facc15', layout: 'grid_2', open: true },
                towerAppearance: { title: 'MENARA UJIAN ALTA', subtitle: '', lore: '', accentColor: '#38bdf8', theme: 'obsidian-gold', open: true },
                tower: { floors: [] },
                quiz: { oneWayMode: true, levels: [] },
                itemsOverride: {},
                buffs: {},
                jobs: [],
                titles: [],
                worldRates: { expMultiplier: 1, dropMultiplier: 1, goldEventBonus: 0 }
            };
        }
        return cachedEcosystem;
    }

    async function saveEcosystemPatch(patchObj) {
        const cur = await ensureEcosystemLoaded(true);
        const nextEco = { ...cur, ...patchObj };
        const res = await workerApiFetch('/api/ecosystem/save', {
            method: 'POST',
            body: { ecosystem: nextEco }
        });
        if (res && res.ecosystem) cachedEcosystem = res.ecosystem;
        broadcastAltaSync('ECOSYSTEM_UPDATED', { keys: Object.keys(patchObj || {}) });
        return cachedEcosystem;
    }

    function readLocalDrafts(storageKey) {
        try {
            const raw = localStorage.getItem(storageKey);
            const arr = raw ? JSON.parse(raw) : [];
            return Array.isArray(arr) ? arr : [];
        } catch (_) {
            return [];
        }
    }

    function writeLocalDrafts(storageKey, arr) {
        try {
            localStorage.setItem(storageKey, JSON.stringify(Array.isArray(arr) ? arr : []));
        } catch (_) {}
    }

    function renderGoldVaultScreen() {
        const vault = cachedEconomyVault || {
            universeTotalGold: UNIVERSE_TOTAL_GOLD,
            adminVaultGold: UNIVERSE_TOTAL_GOLD,
            towerPoolGold: 0,
            quizPoolGold: 0,
            destroyedGold: 0,
            pendingClaimsGold: 0,
            reconciliationArchiveGold: 0,
            shopStock: {},
            mintJob: { active: false, targetAmount: 0, mintedCount: 0, nextCompleteAt: 0 }
        };
        const audit = cachedEconomyAudit || {
            adminVaultGold: vault.adminVaultGold || 0,
            towerPoolGold: vault.towerPoolGold || 0,
            quizPoolGold: vault.quizPoolGold || 0,
            totalPlayerGold: 0,
            destroyedGold: vault.destroyedGold || 0,
            pendingClaimsGold: vault.pendingClaimsGold || 0,
            totalPvpEscrowGold: 0,
            reconciliationArchiveGold: vault.reconciliationArchiveGold || 0,
            calculatedTotal: UNIVERSE_TOTAL_GOLD,
            discrepancy: 0,
            auditOk: true,
            hashMatch: 'MISMATCH',
            diffFields: []
        };

        const adminG = Math.max(0, Number(vault.adminVaultGold) || 0);
        const towerG = Math.max(0, Number(vault.towerPoolGold) || 0);
        const quizG = Math.max(0, Number(audit.quizPoolGold ?? vault.quizPoolGold) || 0);
        const playerG = Math.max(0, Number(audit.totalPlayerGold) || 0);
        const destG = Math.max(0, Number(vault.destroyedGold) || 0);
        const pendingG = Math.max(0, Number(audit.pendingClaimsGold ?? vault.pendingClaimsGold) || 0);
        const pvpEscrowG = Math.max(0, Number(audit.totalPvpEscrowGold) || 0);
        const archiveG = Math.max(0, Number(audit.reconciliationArchiveGold ?? vault.reconciliationArchiveGold) || 0);
        const sumG = adminG + towerG + quizG + playerG + destG + pendingG + pvpEscrowG + archiveG;

        const warnLedger = document.getElementById('vault-warn-ledger');
        if (warnLedger) {
            const isLedgerErr = audit.auditError === 'ERROR_LOAD_LEDGER';
            warnLedger.classList.toggle('hidden', !isLedgerErr);
            if (isLedgerErr) {
                const loadedN = Number.isFinite(Number(audit.loadedPlayers)) ? Number(audit.loadedPlayers) : (Array.isArray(audit.players) ? audit.players.length : cachedPlayerRecords.length);
                const expectedN = Number.isFinite(Number(audit.expectedPlayers)) ? Number(audit.expectedPlayers) : '?';
                const missN = Number.isFinite(Number(audit.missingPlayerReads)) ? Number(audit.missingPlayerReads) : 0;
                const srcInfo = audit.sourceSummary ? ` · ${escapeHtml(String(audit.sourceSummary))}` : '';
                warnLedger.innerHTML = `🚨 <strong>ERROR_LOAD_LEDGER:</strong> Sumber daftar pemain gagal dimuat penuh (${loadedN}/${expectedN} akun, gagal baca: ${missN}${srcInfo}). Audit menolak fallback 0 Gold demi keamanan saldo.`;
            }
        }
        const warnTower = document.getElementById('vault-warn-tower');
        if (warnTower) warnTower.classList.toggle('hidden', towerG > 0);
        const allStocks = Object.values(vault.shopStock || {});
        const totalStockUnits = allStocks.reduce((acc, v) => acc + Math.max(0, Number(v) || 0), 0);
        const warnShop = document.getElementById('vault-warn-shop');
        if (warnShop) warnShop.classList.toggle('hidden', totalStockUnits > 0);

        const segA = document.getElementById('seg-admin');
        const segT = document.getElementById('seg-tower');
        const segP = document.getElementById('seg-player');
        const segD = document.getElementById('seg-destroyed');
        const denom = Math.max(1, UNIVERSE_TOTAL_GOLD);
        if (segA) segA.style.width = `${Math.min(100, (adminG / denom) * 100).toFixed(2)}%`;
        if (segT) segT.style.width = `${Math.min(100, ((towerG + quizG + pendingG) / denom) * 100).toFixed(2)}%`;
        if (segP) segP.style.width = `${Math.min(100, ((playerG + pvpEscrowG) / denom) * 100).toFixed(2)}%`;
        if (segD) segD.style.width = `${Math.min(100, ((destG + archiveG) / denom) * 100).toFixed(2)}%`;

        const elA = document.getElementById('val-admin-gold');
        const elT = document.getElementById('val-tower-gold');
        const elQ = document.getElementById('val-quiz-gold');
        const elP = document.getElementById('val-player-gold');
        const elD = document.getElementById('val-destroyed-gold');
        const elPend = document.getElementById('val-pending-claims-gold');
        const elEsc = document.getElementById('val-pvp-escrow-gold');
        const elArc = document.getElementById('val-reconcile-archive-gold');
        if (elA) elA.textContent = adminG.toLocaleString('id-ID');
        if (elT) elT.textContent = towerG.toLocaleString('id-ID');
        if (elQ) elQ.textContent = quizG.toLocaleString('id-ID');
        if (elP) elP.textContent = playerG.toLocaleString('id-ID');
        if (elD) elD.textContent = destG.toLocaleString('id-ID');
        if (elPend) elPend.textContent = pendingG.toLocaleString('id-ID');
        if (elEsc) elEsc.textContent = pvpEscrowG.toLocaleString('id-ID');
        if (elArc) elArc.textContent = archiveG.toLocaleString('id-ID');

        const towerPill = document.getElementById('vault-tower-pill');
        if (towerPill) towerPill.textContent = `${towerG.toLocaleString('id-ID')} Gold`;

        const hashPill = document.getElementById('vault-hash-pill');
        const hashMatch = audit.hashMatch === 'MATCH';
        if (hashPill) {
            hashPill.textContent = audit.auditError === 'ERROR_LOAD_LEDGER' ? 'ERROR_LOAD_LEDGER' : (hashMatch ? 'HASH MATCH' : 'HASH MISMATCH');
            hashPill.className = `pill mono ${hashMatch && !audit.auditError ? 'pill-ok' : 'pill-err'}`;
        }

        const auditPill = document.getElementById('vault-audit-pill');
        const formulaEl = document.getElementById('val-audit-formula');
        const diffEl = document.getElementById('val-audit-hash-diff');
        const isOk = sumG === UNIVERSE_TOTAL_GOLD && audit.auditOk !== false && !audit.auditError;
        if (auditPill) {
            auditPill.textContent = audit.auditError === 'ERROR_LOAD_LEDGER'
                ? 'ERROR_LOAD_LEDGER'
                : (isOk ? 'SEIMBANG 8-KANTONG' : `SELISIH ${(sumG - UNIVERSE_TOTAL_GOLD).toLocaleString('id-ID')}`);
            auditPill.className = `pill ${isOk ? 'pill-ok' : 'pill-err'}`;
        }
        if (formulaEl) {
            const accCnt = Number.isFinite(Number(audit.loadedPlayers)) ? Number(audit.loadedPlayers) : 0;
            const accTag = (!audit.auditError && accCnt === 0) ? ' · 0 akun terdaftar (valid)' : '';
            formulaEl.textContent = `Total 8-Kantong: ${sumG.toLocaleString('id-ID')} G (Brankas ${adminG.toLocaleString('id-ID')} + Menara ${towerG.toLocaleString('id-ID')} + Kuis ${quizG.toLocaleString('id-ID')} + Pemain ${playerG.toLocaleString('id-ID')} + Musnah ${destG.toLocaleString('id-ID')} + Klaim ${pendingG.toLocaleString('id-ID')} + Escrow ${pvpEscrowG.toLocaleString('id-ID')} + Arsip ${archiveG.toLocaleString('id-ID')})${accTag}`;
        }
        if (diffEl) {
            const recShort = audit.recordedHash ? String(audit.recordedHash).slice(0, 14) + '...' : 'NONE';
            const cmpShort = audit.computedHash ? String(audit.computedHash).slice(0, 14) + '...' : '-';
            const diffs = Array.isArray(audit.diffFields) && audit.diffFields.length ? (' | Diff: ' + audit.diffFields.join('; ')) : '';
            diffEl.textContent = `recordedHash: ${recShort} · computedHash: ${cmpShort}${diffs}`;
        }

        // Mesin Mint 24 Jam
        const job = vault.mintJob || {};
        const mintPill = document.getElementById('vault-mint-pill');
        const mintTarget = document.getElementById('vault-mint-target');
        const btnStart = document.getElementById('btn-mint-start');
        const btnStop = document.getElementById('btn-mint-stop');
        const cdEl = document.getElementById('vault-mint-countdown');
        const progEl = document.getElementById('vault-mint-progress');
        if (mintPill) {
            if (job.active) {
                mintPill.textContent = 'MENCETAK';
                mintPill.className = 'pill pill-ok';
            } else if (destG > 0) {
                mintPill.textContent = 'SIAP CETAK';
                mintPill.className = 'pill pill-warn';
            } else {
                mintPill.textContent = 'STANDBY (0 MUSNAH)';
                mintPill.className = 'pill';
            }
        }
        if (mintTarget) {
            mintTarget.max = String(Math.max(1, destG));
            if (document.activeElement !== mintTarget && destG > 0 && Number(mintTarget.value) > destG) {
                mintTarget.value = String(destG);
            }
        }
        if (btnStart) btnStart.disabled = !(isAuthorized() && destG > 0 && !job.active);
        if (btnStop) btnStop.disabled = !(isAuthorized() && job.active);
        if (cdEl) {
            cdEl.textContent = (job.active && job.nextCompleteAt > Date.now())
                ? formatHmsClock(job.nextCompleteAt - Date.now())
                : '00:00:00';
        }
        if (progEl) {
            progEl.textContent = `${Number(job.mintedCount) || 0} / ${Number(job.targetAmount) || 0} Gold`;
        }

        // Log Sirkulasi & Pemain Terkaya
        const logBox = document.getElementById('vault-circulation-log');
        if (logBox) {
            const topPlayers = cachedPlayerRecords.slice()
                .sort((a, b) => (Number(b.gold) || 0) - (Number(a.gold) || 0))
                .slice(0, 8);
            if (!topPlayers.length) {
                logBox.innerHTML = '<div class="status-text" style="margin-top:0;">Belum ada data sirkulasi pemain terdaftar.</div>';
            } else {
                logBox.innerHTML = topPlayers.map((p, i) => {
                    const aid = escapeHtml(p.accountId || '');
                    const cheatTag = p.cheatFlagged ? ' <span class="pill pill-err">CHEAT 0G</span>' : '';
                    return `
                        <div style="display:flex;justify-content:space-between;align-items:center;padding:7px 9px;border:1px solid rgba(148,163,184,0.16);border-radius:9px;margin-bottom:6px;background:#0b1220;">
                            <div style="min-width:0;">
                                <div style="font-size:0.8rem;font-weight:700;color:#e2e8f0;">#${i + 1} ${escapeHtml(p.playerName || aid)} <span class="pill pill-cyan">${escapeHtml(p.rankTier || 'F')}</span>${cheatTag}</div>
                                <div class="mono" style="font-size:0.7rem;color:#94a3b8;">${aid} · Lv.${Number(p.level) || 1}</div>
                            </div>
                            <div style="text-align:right;">
                                <div class="mono" style="font-weight:800;color:#fbbf24;font-size:0.84rem;">🪙 ${Number(p.gold || 0).toLocaleString('id-ID')}</div>
                            </div>
                        </div>
                    `;
                }).join('');
            }
        }
        updateGlobalEconomyIndicators();
    }

    function parsePlayersListPayload(raw) {
        if (Array.isArray(raw)) return raw.filter(Boolean);
        if (raw && typeof raw === 'object') {
            return Object.entries(raw).map(([k, v]) => {
                if (v && typeof v === 'object') return { accountId: v.accountId || k.replace(/^player:/, ''), ...v };
                return null;
            }).filter(Boolean);
        }
        return [];
    }

    function formatReconcileErrorDetail(err, fallbackStep, loadedCount, expectedCount) {
        const data = (err && err.data && typeof err.data === 'object') ? err.data : {};
        const step = data.failedStep || (err && err.step) || fallbackStep || 'unknown';
        const statusCode = (err && err.status) ? `HTTP ${err.status}` : (err && err.name === 'AbortError' ? 'TIMEOUT' : (err && err.name === 'TypeError' ? 'CORS/JARINGAN' : 'ERR'));
        const loaded = Number.isFinite(Number(data.loadedPlayers)) ? Number(data.loadedPlayers) : (Number.isFinite(Number(loadedCount)) ? Number(loadedCount) : null);
        const expected = Number.isFinite(Number(data.expectedPlayers)) ? Number(data.expectedPlayers) : (Number.isFinite(Number(expectedCount)) ? Number(expectedCount) : null);
        const countTxt = (loaded !== null || expected !== null) ? ` [termuat: ${loaded ?? '?'}/${expected ?? '?'}]` : '';
        const missTxt = Number(data.missingPlayerReads) > 0 ? ` [gagal baca: ${data.missingPlayerReads}]` : '';
        const srcTxt = data.sourceSummary ? ` [${data.sourceSummary}]` : '';
        const baseMsg = (err && err.message) ? err.message : 'Gagal tanpa pesan.';
        return {
            message: `${baseMsg} (${statusCode} · tahap: ${step}${countTxt}${missTxt}${srcTxt})`,
            diag: { step, status: (err && err.status) || 0, statusCode, loaded, expected, missingPlayerReads: data.missingPlayerReads || 0, failedKeys: data.failedKeys || [], sourceSummary: data.sourceSummary || '' }
        };
    }

    async function reconcileGoldVaultDiscrepancy() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const btn = document.getElementById('btn-vault-reconcile');
        const defaultBtnLabel = '⚖️ Rekonsiliasi Otomatis Selisih Kas';
        let activeStep = 'list_players';
        let loadedCount = null;
        let expectedCount = null;
        if (btn) {
            if (btn.disabled && btn.dataset.reconciling === '1') return;
            btn.disabled = true;
            btn.dataset.reconciling = '1';
            btn.textContent = '⏳ Memuat akun...';
        }
        try {
            // Tahap 1: selalu ambil indeks kunci akun pemain terbaru langsung dari backend (bukan cache lokal)
            setMsg('vault-reconcile-msg', 'Memuat indeks daftar akun pemain penuh dari server...', false, true);
            const listResp = await fetch(`${WORKER_KV_BASE}/list?prefix=${encodeURIComponent('player:')}&t=${Date.now()}`, {
                method: 'GET',
                credentials: 'include',
                cache: 'no-store'
            });
            const listJson = await listResp.json().catch(() => null);
            if (!listResp.ok || (listJson && listJson.ok === false)) {
                const e = new Error((listJson && listJson.error) || `Gagal memuat indeks akun pemain (HTTP ${listResp.status})`);
                e.status = listResp.status;
                e.step = 'list_players';
                e.data = listJson;
                throw e;
            }
            const rawKeys = Array.isArray(listJson && listJson.keys)
                ? listJson.keys
                : (listJson && listJson.keys && typeof listJson.keys === 'object' ? Object.keys(listJson.keys) : []);
            expectedCount = rawKeys.length;

            // Tahap 2: selalu ambil audit ekonomi kanonis penuh (termasuk daftar pemain & verifikasi ALTA_CHAIN_V17)
            activeStep = 'economy_audit';
            setMsg('vault-reconcile-msg', `Memuat data ${expectedCount} akun & memeriksa integritas buku besar...`, false, true);
            const auditRes = await workerApiFetch('/api/economy/audit', { method: 'GET' });
            const preAudit = (auditRes && auditRes.audit) ? auditRes.audit : null;
            if (auditRes && auditRes.vault) cachedEconomyVault = auditRes.vault;
            if (preAudit) {
                cachedEconomyAudit = preAudit;
                const parsedPlayers = parsePlayersListPayload(preAudit.players);
                if (parsedPlayers.length > 0 || (expectedCount === 0 && !preAudit.auditError)) {
                    cachedPlayerRecords = parsedPlayers.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
                }
                loadedCount = Number.isFinite(Number(preAudit.loadedPlayers)) ? Number(preAudit.loadedPlayers) : parsedPlayers.length;
                expectedCount = Number.isFinite(Number(preAudit.expectedPlayers)) ? Number(preAudit.expectedPlayers) : Math.max(expectedCount || 0, parsedPlayers.length);
                renderGoldVaultScreen();
                if (preAudit.auditError === 'ERROR_LOAD_LEDGER') {
                    const e = new Error(`ERROR_LOAD_LEDGER: Daftar akun pemain belum termuat penuh (${loadedCount}/${expectedCount} akun, gagal baca: ${Number(preAudit.missingPlayerReads) || 0}), rekonsiliasi dibatalkan demi mencegah kehilangan saldo.`);
                    e.status = 409;
                    e.step = 'economy_audit';
                    e.data = {
                        failedStep: 'economy_audit',
                        loadedPlayers: loadedCount,
                        expectedPlayers: expectedCount,
                        missingPlayerReads: preAudit.missingPlayerReads,
                        failedKeys: preAudit.failedKeys,
                        sourceSummary: preAudit.sourceSummary
                    };
                    throw e;
                }
            }

            // Tahap 3: jalankan rekonsiliasi atomik di server setelah daftar akun terkonfirmasi penuh
            activeStep = 'reconcile_post';
            if (btn) btn.textContent = '⏳ Merekonsiliasi...';
            setMsg('vault-reconcile-msg', 'Menjalankan rekonsiliasi otomatis selisih kas...', false, true);
            const res = await workerApiFetch('/api/economy/reconcile', {
                method: 'POST',
                body: { reason: 'ADMIN_PANEL_RECONCILE', verifiedPlayerCount: loadedCount }
            });
            if (res && res.vault) cachedEconomyVault = res.vault;
            if (res && res.audit) {
                cachedEconomyAudit = res.audit;
                const postPlayers = parsePlayersListPayload(res.audit.players);
                if (postPlayers.length > 0) {
                    cachedPlayerRecords = postPlayers.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
                }
            }
            await syncAdminBootstrap({ silent: true });
            renderGoldVaultScreen();
            const delta = Number(res && res.deltaAdjusted) || 0;
            const label = res && res.reconciled
                ? `⚖️ Rekonsiliasi selesai! (${loadedCount ?? cachedPlayerRecords.length} akun terverifikasi) Selisih ${delta >= 0 ? '+' : ''}${delta.toLocaleString('id-ID')} Gold diselaraskan & disegel ke ledger.`
                : '✓ Saldo kas sudah seimbang (0 selisih).';
            setMsg('vault-reconcile-msg', label);
            broadcastAltaSync('ECONOMY_RECONCILED', { deltaAdjusted: delta });
        } catch (err) {
            const info = formatReconcileErrorDetail(err, activeStep, loadedCount, expectedCount);
            console.warn('[ALTA RECONCILE ERROR]', info.diag, err);
            const warnLedger = document.getElementById('vault-warn-ledger');
            if (warnLedger && String(info.message).includes('ERROR_LOAD_LEDGER')) {
                warnLedger.classList.remove('hidden');
                warnLedger.innerHTML = `🚨 <strong>ERROR_LOAD_LEDGER:</strong> ${escapeHtml(info.message)}`;
            }
            setMsg('vault-reconcile-msg', 'Gagal rekonsiliasi: ' + info.message, true);
        } finally {
            if (btn) {
                delete btn.dataset.reconciling;
                btn.textContent = defaultBtnLabel;
                btn.disabled = !isAuthorized();
            }
        }
    }

    async function allocateTowerPoolGold(presetAmount) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const inp = document.getElementById('vault-alloc-amount');
        const amount = presetAmount ? Number(presetAmount) : Math.floor(Number(inp ? inp.value : 0) || 0);
        if (!Number.isFinite(amount) || amount <= 0) {
            return setMsg('vault-alloc-msg', 'Nominal alokasi Tower Pool harus lebih dari 0.', true);
        }
        try {
            const res = await workerApiFetch('/api/economy/allocate-tower', {
                method: 'POST',
                body: { amount }
            });
            if (res && res.vault) cachedEconomyVault = res.vault;
            await syncAdminBootstrap({ silent: true });
            renderGoldVaultScreen();
            broadcastAltaSync('ECONOMY_TOWER_ALLOCATED', { amount });
            setMsg('vault-alloc-msg', `✓ ${amount.toLocaleString('id-ID')} Gold berhasil dipindahkan ke Kas Menara & Kuis!`);
        } catch (err) {
            setMsg('vault-alloc-msg', err.message, true);
        }
    }

    async function startGoldMintJob() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const targetAmount = Math.max(1, Math.floor(Number(document.getElementById('vault-mint-target')?.value) || 1));
        try {
            const res = await workerApiFetch('/api/economy/mint/start', {
                method: 'POST',
                body: { targetAmount }
            });
            if (res && res.vault) cachedEconomyVault = res.vault;
            renderGoldVaultScreen();
            setMsg('vault-mint-msg', `⚒️ Mesin Buat Gold dimulai! Mencetak ${res.mintJob?.targetAmount || targetAmount} Gold (1 Gold / 24 jam).`);
        } catch (err) {
            setMsg('vault-mint-msg', err.message, true);
        }
    }

    async function stopGoldMintJob() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            const res = await workerApiFetch('/api/economy/mint/stop', { method: 'POST', body: {} });
            if (res && res.vault) cachedEconomyVault = res.vault;
            renderGoldVaultScreen();
            setMsg('vault-mint-msg', '⏹️ Antrean Mesin Buat Gold dihentikan.', false, true);
        } catch (err) {
            setMsg('vault-mint-msg', err.message, true);
        }
    }

    // --- 1. SEASON, VERSI, PENGUMUMAN & EVENT LIVE CRUD (1x KLIK) ---
    function renderEcosystemEventSection() {
        if (!cachedEcosystem) return;
        const eco = cachedEcosystem;
        const season = eco.season || {};
        const resetCfg = eco.seasonResetConfig || {};

        const sPill = document.getElementById('eco-season-pill');
        if (sPill) sPill.textContent = `S${Number(season.number) || 1} · Epoch ${Number(eco.seasonEpoch) || 1}`;
        const sNum = document.getElementById('eco-season-num');
        const sName = document.getElementById('eco-season-name');
        const sDrop = document.getElementById('eco-season-drop');
        const sMin = document.getElementById('eco-season-min-tier');
        const sStat = document.getElementById('eco-season-stat-pct');
        const sStars = document.getElementById('eco-season-reset-stars');
        if (sNum && document.activeElement !== sNum) sNum.value = Number(season.number) || 1;
        if (sName && document.activeElement !== sName) sName.value = season.name || `Season ${Number(season.number) || 1}`;
        if (sDrop && document.activeElement !== sDrop) sDrop.value = Number(resetCfg.tierDropSteps ?? 1);
        if (sMin) populateRankDropdown(sMin, resetCfg.minResetTier || 'F', false);
        if (sStat && document.activeElement !== sStat) sStat.value = Number(resetCfg.statResetPercent || 0);
        if (sStars) sStars.checked = resetCfg.resetStarsToZero !== false;

        const lvDropEl = document.getElementById('eco-season-lv-drop');
        const minLvEl = document.getElementById('eco-season-min-lv');
        const eqPctEl = document.getElementById('eco-season-equalize-pct');
        const taxEl = document.getElementById('eco-season-gold-tax');
        const hpmpEl = document.getElementById('eco-season-hpmp-pct');
        const titleModeEl = document.getElementById('eco-season-title-mode');
        const jobModeEl = document.getElementById('eco-season-job-mode');
        const resetExpEl = document.getElementById('eco-season-reset-exp');
        if (lvDropEl && document.activeElement !== lvDropEl) lvDropEl.value = Number(resetCfg.levelDropSteps || 0);
        if (minLvEl && document.activeElement !== minLvEl) minLvEl.value = Number(resetCfg.minResetLevel || 1);
        if (eqPctEl && document.activeElement !== eqPctEl) eqPctEl.value = Number(resetCfg.statEqualizePct || 0);
        if (taxEl && document.activeElement !== taxEl) taxEl.value = Number(resetCfg.goldTaxPercent || 0);
        if (hpmpEl && document.activeElement !== hpmpEl) hpmpEl.value = Number(resetCfg.hpMpResetPercent || 100);
        if (titleModeEl) titleModeEl.value = resetCfg.titleResetMode || 'keep';
        if (jobModeEl) jobModeEl.value = resetCfg.jobResetMode || 'keep';
        if (resetExpEl) resetExpEl.checked = Boolean(resetCfg.resetExpToZero);

        const auditBox = document.getElementById('eco-season-audit-list');
        if (auditBox) {
            const audits = Array.isArray(eco.seasonAuditLogs) ? eco.seasonAuditLogs : [];
            auditBox.innerHTML = audits.length
                ? `<div style="font-size:0.72rem;color:#94a3b8;margin-bottom:4px;">📜 Audit Reset Season Terbaru:</div>` + audits.slice(0, 5).map(a => `
                    <div class="feed-card-row" style="border-left-color:#f59e0b;">
                        <div class="row"><strong style="font-size:0.76rem;color:#fde047;">${escapeHtml(a.seasonName || 'Season')} (Epoch ${Number(a.epoch) || 1})</strong><span class="mono" style="font-size:0.66rem;color:#94a3b8;">${escapeHtml(a.witaTime || '')}</span></div>
                        <div style="font-size:0.7rem;color:#cbd5e1;">Akun Terdampak: <strong>${Number(a.affectedPlayers) || 0}</strong> · Pajak Gold ke Brankas: <strong class="mono" style="color:#4ade80;">+${Number(a.goldTaxCollected) || 0}</strong></div>
                    </div>
                `).join('')
                : '';
        }

        const vPill = document.getElementById('eco-ver-pill');
        const vInp = document.getElementById('eco-game-version');
        if (vPill && window.ALTA_UPDATER) vPill.textContent = window.ALTA_UPDATER.getVersion();
        if (vInp && document.activeElement !== vInp) vInp.value = eco.gameVersion || '15.0.0';

        const logsEl = document.getElementById('eco-update-logs-list');
        if (logsEl) {
            const logs = Array.isArray(eco.updateLogs) ? eco.updateLogs : [];
            const ok = isAuthorized();
            logsEl.innerHTML = logs.length
                ? logs.slice(0, 10).map((l, idx) => {
                    const lid = escapeHtml(l.id || `LOG_${idx}`);
                    const bullets = Array.isArray(l.bullets) && l.bullets.length
                        ? `<ul style="margin:4px 0 0 16px;padding:0;color:#cbd5e1;font-size:0.72rem;">${l.bullets.map(b => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`
                        : '';
                    return `
                        <div class="feed-card-row" style="border-left-color:#22d3ee;">
                            <div class="row" style="margin-bottom:3px;">
                                <div>
                                    <span class="pill pill-cyan mono" style="margin-right:4px;">${escapeHtml(l.tag || 'MAJOR')}</span>
                                    <strong class="mono" style="color:#67e8f9;font-size:0.78rem;">v${escapeHtml(l.version || '-')}</strong>
                                </div>
                                <span class="mono" style="font-size:0.68rem;color:#94a3b8;">${escapeHtml(l.witaDate || formatWitaDateTime(l.releasedAt || Date.now()))}</span>
                            </div>
                            <div style="font-weight:700;font-size:0.8rem;color:#f8fafc;">${escapeHtml(l.title || l.note || '-')}</div>
                            ${l.note && l.title !== l.note ? `<div style="font-size:0.72rem;color:#cbd5e1;">${escapeHtml(l.note)}</div>` : ''}
                            ${bullets}
                            <div class="ticket-actions-bar">
                                <button type="button" class="ticket-action-btn" onclick="editUpdateLogEntry('${lid}')">Edit</button>
                                <button type="button" class="ticket-action-btn" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="deleteUpdateLogEntry('${lid}')">Hapus</button>
                            </div>
                        </div>
                    `;
                }).join('')
                : '<div class="status-text" style="font-size:0.74rem;">Belum ada catatan update dirilis.</div>';
        }
        renderBalanceFeedAdmin();
    }

    function renderBalanceFeedAdmin() {
        const box = document.getElementById('eco-balance-feed-list');
        const pill = document.getElementById('eco-feed-count-pill');
        if (!box || !cachedEcosystem) return;
        const now = Date.now();
        const feed = (Array.isArray(cachedEcosystem.liveBalanceFeed) ? cachedEcosystem.liveBalanceFeed : [])
            .filter(f => f && (Number(f.expiresAt) > now || (now - (Number(f.createdAt) || 0)) < 86400000));
        if (pill) pill.textContent = `${feed.length} Entri`;
        if (!feed.length) {
            box.innerHTML = '<div class="status-text" style="font-size:0.74rem;">Belum ada pembaruan keseimbangan dalam 24 jam terakhir (WITA).</div>';
            return;
        }
        const ok = isAuthorized();
        box.innerHTML = feed.slice(0, 15).map(f => {
            const deltasHtml = Array.isArray(f.deltas) && f.deltas.length
                ? `<div class="row-wrap" style="gap:5px;margin-top:5px;">${f.deltas.map(d => {
                    const comp = (d.oldVal !== undefined && d.oldVal !== '' && d.newVal !== undefined && d.newVal !== '')
                        ? ` <span class="mono" style="font-size:0.68rem;color:#e2e8f0;">(${escapeHtml(d.oldVal)} → ${escapeHtml(d.newVal)})</span>`
                        : '';
                    return `<span style="font-size:0.72rem;color:#cbd5e1;">${escapeHtml(d.label)}: ${renderBuffNerfBadge(d.trend, d.deltaText || '')}${comp}</span>`;
                }).join(' · ')}</div>`
                : '';
            return `
                <div class="feed-card-row">
                    <div class="row" style="margin-bottom:3px;">
                        <strong style="font-size:0.78rem;color:#fde047;">${escapeHtml(f.title || f.category || 'INFO')}</strong>
                        <span class="mono" style="font-size:0.66rem;color:#94a3b8;">${escapeHtml(f.witaTime || formatWitaDateTime(f.createdAt))}</span>
                    </div>
                    ${f.message ? `<div style="font-size:0.73rem;color:#cbd5e1;">${escapeHtml(f.message)}</div>` : ''}
                    ${deltasHtml}
                    <div class="ticket-actions-bar">
                        <button type="button" class="ticket-action-btn" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="deleteFeedEntry('${escapeHtml(f.id || '')}')">Hapus dari Feed</button>
                    </div>
                </div>
            `;
        }).join('');
    }

    async function deleteFeedEntry(feedId) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            const cur = await ensureEcosystemLoaded(true);
            const nextFeed = (Array.isArray(cur.liveBalanceFeed) ? cur.liveBalanceFeed : []).filter(f => f && f.id !== feedId);
            await saveEcosystemPatch({ liveBalanceFeed: nextFeed });
            renderBalanceFeedAdmin();
        } catch (err) {
            setMsg('kv-ev-msg', err.message, true);
        }
    }

    function readSeasonResetConfigFromUi() {
        return {
            enabled: true,
            tierDropSteps: Math.max(0, Math.min(10, parseInt(document.getElementById('eco-season-drop')?.value, 10) || 0)),
            minResetTier: String(document.getElementById('eco-season-min-tier')?.value || 'F').trim().toUpperCase(),
            statResetPercent: Math.max(0, Math.min(90, Number(document.getElementById('eco-season-stat-pct')?.value) || 0)),
            resetStarsToZero: Boolean(document.getElementById('eco-season-reset-stars')?.checked),
            levelDropSteps: Math.max(0, Math.min(120, parseInt(document.getElementById('eco-season-lv-drop')?.value, 10) || 0)),
            minResetLevel: Math.max(1, Math.min(120, parseInt(document.getElementById('eco-season-min-lv')?.value, 10) || 1)),
            resetExpToZero: Boolean(document.getElementById('eco-season-reset-exp')?.checked),
            titleResetMode: String(document.getElementById('eco-season-title-mode')?.value || 'keep'),
            jobResetMode: String(document.getElementById('eco-season-job-mode')?.value || 'keep'),
            hpMpResetPercent: Math.max(10, Math.min(100, parseInt(document.getElementById('eco-season-hpmp-pct')?.value, 10) || 100)),
            statEqualizePct: Math.max(0, Math.min(100, Number(document.getElementById('eco-season-equalize-pct')?.value) || 0)),
            goldTaxPercent: Math.max(0, Math.min(90, Number(document.getElementById('eco-season-gold-tax')?.value) || 0))
        };
    }

    async function saveSeasonAndVersionConfig() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            const cur = await ensureEcosystemLoaded(true);
            const num = Math.max(1, parseInt(document.getElementById('eco-season-num')?.value, 10) || 1);
            const name = String(document.getElementById('eco-season-name')?.value || '').trim() || `Season ${num}`;
            await saveEcosystemPatch({
                season: { ...(cur.season || {}), number: num, name },
                seasonResetConfig: readSeasonResetConfigFromUi()
            });
            renderEcosystemEventSection();
            setMsg('eco-season-msg', `✓ Pengaturan ${name} tersimpan ke server!`);
        } catch (err) {
            setMsg('eco-season-msg', err.message, true);
        }
    }

    async function previewSeasonResetDryRun() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const box = document.getElementById('eco-season-preview-box');
        if (box) {
            box.classList.remove('hidden');
            box.innerHTML = '<div style="font-size:0.74rem;color:#94a3b8;">⏳ Menghitung simulasi Dry-Run di server...</div>';
        }
        try {
            const cur = await ensureEcosystemLoaded(true);
            const res = await workerApiFetch('/api/admin/season-reset/preview', {
                method: 'POST',
                body: JSON.stringify({
                    targetEpoch: (Number(cur.seasonEpoch) || 1) + 1,
                    seasonResetConfig: readSeasonResetConfigFromUi()
                })
            });
            if (box) {
                box.innerHTML = `
                    <div style="font-weight:700;color:#67e8f9;font-size:0.78rem;margin-bottom:4px;">🔍 HASIL DRY-RUN PREVIEW (Epoch ${res.targetEpoch})</div>
                    <div style="font-size:0.73rem;color:#cbd5e1;line-height:1.5;">
                        • Akun Terdampak: <strong class="mono">${res.affectedPlayers}</strong> / ${res.totalAccounts} akun<br>
                        • Rata-rata Level: <strong class="mono">${res.avgLevelBefore} → ${res.avgLevelAfter}</strong> · Rank Turun: <strong class="mono">${res.rankDropsCount} akun</strong><br>
                        • Pajak Gold Terkumpul: <strong class="mono" style="color:#4ade80;">+${Number(res.totalGoldTaxCollected || 0).toLocaleString('id-ID')} Gold</strong> (Brankas menjadi ${Number(res.projectedAdminVaultGold || 0).toLocaleString('id-ID')})<br>
                        • Rata-rata Alloc Stat Dunia (target Equalize): <strong class="mono">${res.meanAlloc || 0}</strong>
                    </div>
                `;
            }
        } catch (err) {
            if (box) box.innerHTML = `<div style="color:#fca5a5;font-size:0.74rem;">${escapeHtml(err.message)}</div>`;
        }
    }

    function downloadSeasonSnapshotBackup() {
        const snap = {
            exportedAt: formatWitaDateTime(Date.now()),
            ecosystem: cachedEcosystem || {},
            playersCount: Array.isArray(cachedPlayersList) ? cachedPlayersList.length : 0,
            players: cachedPlayersList || []
        };
        const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `ALTA_PRE_SEASON_BACKUP_${Date.now()}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    async function triggerNewSeasonReset() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const confirmText = String(document.getElementById('eco-season-confirm-input')?.value || '').trim().toUpperCase();
        if (confirmText !== 'RESET SEASON') {
            return setMsg('eco-season-msg', 'Ketik persis "RESET SEASON" di kotak konfirmasi sebelum mengeksekusi!', true);
        }
        try {
            const cur = await ensureEcosystemLoaded(true);
            const nextNum = Math.max(Number(cur.season && cur.season.number) || 1, parseInt(document.getElementById('eco-season-num')?.value, 10) || 1) + 1;
            const customName = String(document.getElementById('eco-season-name')?.value || '').trim();
            const nextName = (customName && customName !== (cur.season && cur.season.name)) ? customName : `Season ${nextNum}`;
            const res = await workerApiFetch('/api/admin/season-reset/execute', {
                method: 'POST',
                body: JSON.stringify({
                    confirmText: 'RESET SEASON',
                    seasonNumber: nextNum,
                    seasonName: nextName,
                    seasonResetConfig: readSeasonResetConfigFromUi()
                })
            });
            cachedEcosystem = res.ecosystem || cachedEcosystem;
            if (res.vault && typeof economyVault !== 'undefined') economyVault = res.vault;
            document.getElementById('eco-season-confirm-input').value = '';
            renderEcosystemEventSection();
            if (typeof renderGoldVaultScreen === 'function') renderGoldVaultScreen();
            setMsg('eco-season-msg', `🏆 ${nextName} (Epoch ${res.epoch}) resmi dijalankan pada ${res.affectedPlayers} akun! Backup KV: ${res.backupKey}.`);
        } catch (err) {
            setMsg('eco-season-msg', err.message, true);
        }
    }

    function editUpdateLogEntry(logId) {
        if (!cachedEcosystem || !Array.isArray(cachedEcosystem.updateLogs)) return;
        const entry = cachedEcosystem.updateLogs.find((l, i) => (l.id || `LOG_${i}`) === logId);
        if (!entry) return;
        document.getElementById('eco-update-edit-id').value = entry.id || logId;
        document.getElementById('eco-game-version').value = entry.version || '';
        document.getElementById('eco-update-tag').value = entry.tag || 'MAJOR';
        document.getElementById('eco-update-title').value = entry.title || '';
        document.getElementById('eco-update-note').value = entry.note || '';
        document.getElementById('eco-update-bullets').value = Array.isArray(entry.bullets) ? entry.bullets.join('\n') : '';
        document.getElementById('btn-cancel-update-edit')?.classList.remove('hidden');
        document.getElementById('eco-game-version')?.focus();
    }

    function cancelEditUpdateLog() {
        document.getElementById('eco-update-edit-id').value = '';
        document.getElementById('eco-update-title').value = '';
        document.getElementById('eco-update-note').value = '';
        document.getElementById('eco-update-bullets').value = '';
        document.getElementById('btn-cancel-update-edit')?.classList.add('hidden');
    }

    async function deleteUpdateLogEntry(logId) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            const cur = await ensureEcosystemLoaded(true);
            const nextLogs = (Array.isArray(cur.updateLogs) ? cur.updateLogs : []).filter((l, i) => (l.id || `LOG_${i}`) !== logId);
            await saveEcosystemPatch({ updateLogs: nextLogs });
            renderEcosystemEventSection();
            setMsg('eco-season-msg', '🗑️ Catatan update log dihapus.');
        } catch (err) {
            setMsg('eco-season-msg', err.message, true);
        }
    }

    async function publishGameVersionUpdate() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const ver = String(document.getElementById('eco-game-version')?.value || '').trim().replace(/^v/i, '');
        const tag = String(document.getElementById('eco-update-tag')?.value || 'MAJOR').trim().toUpperCase();
        const title = String(document.getElementById('eco-update-title')?.value || '').trim();
        const note = String(document.getElementById('eco-update-note')?.value || '').trim();
        const bulletsRaw = String(document.getElementById('eco-update-bullets')?.value || '');
        const bullets = bulletsRaw.split(/\r?\n/).map(s => s.replace(/^[-•*]\s*/, '').trim()).filter(Boolean).slice(0, 20);
        const editId = String(document.getElementById('eco-update-edit-id')?.value || '').trim();
        const sendToFeed = Boolean(document.getElementById('eco-update-to-feed')?.checked);
        if (!ver) return setMsg('eco-season-msg', 'Versi game wajib diisi secara manual oleh Admin.', true);
        try {
            const cur = await ensureEcosystemLoaded(true);
            const now = Date.now();
            const prevLogs = Array.isArray(cur.updateLogs) ? cur.updateLogs.slice() : [];
            let nextLogs = prevLogs;
            if (editId) {
                const idx = prevLogs.findIndex((l, i) => (l.id || `LOG_${i}`) === editId);
                const updatedItem = {
                    id: editId,
                    version: ver,
                    tag,
                    title: title || note || `Pembaruan v${ver}`,
                    note: note || bullets[0] || title || '',
                    bullets,
                    witaDate: formatWitaDateTime(now),
                    releasedAt: (idx >= 0 && prevLogs[idx].releasedAt) ? prevLogs[idx].releasedAt : now
                };
                if (idx >= 0) prevLogs[idx] = updatedItem;
                else prevLogs.unshift(updatedItem);
                nextLogs = prevLogs;
            } else if (title || note || bullets.length > 0) {
                const newEntry = {
                    id: `LOG_${now.toString(36).toUpperCase()}`,
                    version: ver,
                    tag,
                    title: title || note || `Pembaruan v${ver}`,
                    note: note || bullets[0] || '',
                    bullets,
                    witaDate: formatWitaDateTime(now),
                    releasedAt: now
                };
                nextLogs = [newEntry].concat(prevLogs).slice(0, 40);
            }

            const patch = { gameVersion: ver, updateLogs: nextLogs };
            if (sendToFeed && (title || note || bullets.length > 0)) {
                patch.appendFeedEntries = [{
                    id: `FEED_UPD_${now.toString(36)}`,
                    category: 'UPDATE',
                    title: `🚀 Rilis v${ver} [${tag}]: ${title || note || 'Pembaruan Sistem'}`,
                    message: [note].concat(bullets.slice(0, 4).map(b => `• ${b}`)).filter(Boolean).join(' '),
                    deltas: [],
                    createdAt: now,
                    expiresAt: now + 86400000,
                    witaTime: formatWitaDateTime(now)
                }];
            }

            await saveEcosystemPatch(patch);
            cancelEditUpdateLog();
            renderEcosystemEventSection();
            setMsg('eco-season-msg', `🚀 Versi game v${ver} diterbitkan live ke pemain (WITA)!`);
        } catch (err) {
            setMsg('eco-season-msg', err.message, true);
        }
    }

    async function loadKvAnnouncement() {
        const pill = document.getElementById('ann-status-pill');
        try {
            const ann = await workerKvGet('config:announcement').catch(() => null);
            const active = Boolean(ann && ann.active === true);
            if (ann && typeof ann === 'object') {
                document.getElementById('ann-title').value = ann.title || '';
                document.getElementById('ann-message').value = ann.message || '';
                document.getElementById('ann-level').value = ann.level || 'info';
                document.getElementById('ann-active').checked = active;
            }
            if (pill) {
                pill.textContent = active ? 'AKTIF' : 'NONAKTIF';
                pill.className = `pill ${active ? 'pill-ok' : ''}`;
            }
        } catch (e) {
            if (pill) pill.textContent = 'OFFLINE';
        }
    }

    async function saveKvAnnouncement(forceActive) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const active = typeof forceActive === 'boolean' ? forceActive : document.getElementById('ann-active').checked;
        const title = String(document.getElementById('ann-title').value || '').trim() || 'Pengumuman Server ALTA';
        const message = String(document.getElementById('ann-message').value || '').trim();
        const level = document.getElementById('ann-level').value || 'info';
        if (active && !message) return setMsg('ann-msg', 'Isi pesan pengumuman wajib diisi sebelum diterbitkan.', true);
        try {
            await workerKvSet('config:announcement', {
                id: 'ANN_' + Date.now().toString(36).toUpperCase(),
                title,
                message,
                level,
                active,
                updatedAt: Date.now()
            });
            document.getElementById('ann-active').checked = active;
            const pill = document.getElementById('ann-status-pill');
            if (pill) {
                pill.textContent = active ? 'AKTIF' : 'NONAKTIF';
                pill.className = `pill ${active ? 'pill-ok' : ''}`;
            }
            setMsg('ann-msg', active ? 'Pengumuman server langsung tayang di game!' : 'Pengumuman server dimatikan.');
        } catch (err) {
            setMsg('ann-msg', err.message, true);
        }
    }

    function applyEventPresetHours(hours) {
        const startEl = document.getElementById('kv-ev-start-wita');
        const endEl = document.getElementById('kv-ev-end-wita');
        if (!startEl || !endEl) return;
        if (!hours || hours <= 0) {
            startEl.value = '';
            endEl.value = '';
            return;
        }
        const now = Date.now();
        startEl.value = tsToWitaInputValue(now);
        endEl.value = tsToWitaInputValue(now + hours * 3600000);
    }

    function updateEventModifierPreview() {
        const box = document.getElementById('kv-ev-mod-preview');
        const target = document.getElementById('kv-ev-mod-target')?.value || '';
        const pct = Number(document.getElementById('kv-ev-mod-pct')?.value || 0);
        if (!box) return;
        if (!target || pct === 0) {
            box.innerHTML = '<span class="pill">Tanpa Modifier</span>';
            return;
        }
        const isInverse = target === 'skill_mp_cost';
        const diff = classifyBuffNerfChange(100, 100 + pct, { inverseBetter: isInverse });
        box.innerHTML = `${renderBuffNerfBadge(diff, `${pct > 0 ? '+' : ''}${pct}%`)} <span class="mono" style="font-size:0.68rem;color:#94a3b8;">(100% → ${100 + pct}%)</span>`;
    }

    function syncSystemVersionCardUi(stateObj) {
        const st = stateObj || (window.ALTA_UPDATER ? window.ALTA_UPDATER.getState() : null);
        if (!st) return;
        if (window.ALTA_UPDATER) window.ALTA_UPDATER.applyVersionToDom(st);
        const witaEl = document.getElementById('sys-ver-updated-wita');
        if (witaEl) {
            witaEl.textContent = st.updatedAtWita || (st.updatedAt ? formatWitaDateTime(st.updatedAt) : '-');
        }
        const verInp = document.getElementById('sys-ver-input');
        if (verInp && document.activeElement !== verInp && st.version) {
            verInp.value = st.version;
        }
        const noteInp = document.getElementById('sys-ver-note');
        if (noteInp && document.activeElement !== noteInp && typeof st.note === 'string') {
            noteInp.value = st.note;
        }
        const forceChk = document.getElementById('sys-ver-force-reload');
        if (forceChk && document.activeElement !== forceChk) {
            forceChk.checked = Boolean(st.forceReload);
        }
    }

    async function loadAdminSystemVersionCard(force = true) {
        if (!window.ALTA_UPDATER) return;
        const st = await window.ALTA_UPDATER.checkNow({ reason: 'admin_card', force, silent: true }).catch(() => null);
        syncSystemVersionCardUi(st || window.ALTA_UPDATER.getState());
    }

    async function saveAdminSystemVersion() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const btn = document.getElementById('btn-save-system-version');
        const rawVer = String(document.getElementById('sys-ver-input')?.value || '').trim();
        const note = String(document.getElementById('sys-ver-note')?.value || '').trim().slice(0, 140);
        const forceReload = Boolean(document.getElementById('sys-ver-force-reload')?.checked);
        const regex = /^v?\d+\.\d+\.\d+(-[a-zA-Z0-9.]+)?$/;
        if (!rawVer || rawVer.length > 16 || !regex.test(rawVer)) {
            return setMsg('sys-ver-msg', 'Format versi tidak valid. Contoh: v2.11.0 (maks 16 karakter).', true);
        }
        const normalizedVer = (rawVer[0] === 'v' || rawVer[0] === 'V') ? `v${rawVer.slice(1)}` : `v${rawVer}`;
        if (btn) btn.disabled = true;
        setMsg('sys-ver-msg', 'Menyimpan versi sistem ke server...', false);
        try {
            const res = await workerApiFetch('/admin/system/version', {
                method: 'POST',
                body: JSON.stringify({
                    version: normalizedVer,
                    note,
                    forceReload
                })
            });
            const nextState = (res && (res.systemVersion || res)) || { version: normalizedVer, note, forceReload, updatedAt: Date.now() };
            if (window.ALTA_UPDATER) {
                window.ALTA_UPDATER.applyVersionState(nextState, { source: 'backend', broadcast: true, silent: true });
                syncSystemVersionCardUi(window.ALTA_UPDATER.getState());
            }
            const verEl = document.getElementById('sys-ver-input');
            if (verEl) verEl.value = nextState.version || normalizedVer;
            setMsg('sys-ver-msg', `✅ Versi ${nextState.version || normalizedVer} tersimpan & diterapkan ke semua pemain${forceReload ? ' (Paksa Refresh aktif)' : ''}.`, false, true);
        } catch (err) {
            setMsg('sys-ver-msg', err && err.message ? err.message : 'Gagal menyimpan versi sistem.', true);
        } finally {
            if (btn) btn.disabled = false;
        }
    }

    async function refreshKvEvents() {
        loadAdminSystemVersionCard(true).catch(() => {});
        loadKvAnnouncement().catch(() => {});
        await ensureEcosystemLoaded(true).catch(() => null);
        renderEcosystemEventSection();
        updateEventModifierPreview();
        const box = document.getElementById('kv-events-list');
        try {
            const ecoEvents = (cachedEcosystem && Array.isArray(cachedEcosystem.events)) ? cachedEcosystem.events : [];
            const keys = await workerKvList('event:').catch(() => []);
            const loaded = await Promise.all(keys.map(async k => ({ key: k, val: await workerKvGet(k).catch(() => null) })));
            const byId = new Map();
            ecoEvents.forEach(ev => { if (ev && ev.id) byId.set(ev.id, ev); });
            loaded.forEach(x => {
                if (x && x.val && typeof x.val === 'object') {
                    const eid = x.val.id || x.key.replace(/^event:/, '');
                    if (!byId.has(eid)) byId.set(eid, { key: x.key, id: eid, ...x.val });
                }
            });
            cachedKvEvents = Array.from(byId.values())
                .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));

            if (!cachedKvEvents.length) {
                box.innerHTML = '<div class="card status-text">Belum ada event / pesan live di server.</div>';
                return;
            }
            const ok = isAuthorized();
            box.innerHTML = cachedKvEvents.map(ev => {
                const isAct = ev.active !== false;
                const eid = escapeHtml(ev.id || (ev.key || '').replace(/^event:/, ''));
                const sched = (ev.startAt || ev.endAt)
                    ? `<div class="mono" style="font-size:0.68rem;color:#67e8f9;margin-bottom:4px;">🕒 ${ev.startAt ? escapeHtml(formatWitaDateTime(ev.startAt)) : 'Sekarang'} → ${ev.endAt ? escapeHtml(formatWitaDateTime(ev.endAt)) : 'Tanpa batas'}</div>`
                    : '';
                const modHtml = ev.modifier
                    ? `<div style="margin-bottom:6px;">${renderBuffNerfBadge(ev.modifier.trend, `${ev.modifier.deltaPct > 0 ? '+' : ''}${ev.modifier.deltaPct}%`)} <span class="mono" style="font-size:0.7rem;color:#e2e8f0;">${escapeHtml(ev.modifier.targetName || ev.modifier.targetType)}: ${escapeHtml(ev.modifier.oldVal)} → ${escapeHtml(ev.modifier.newVal)}</span></div>`
                    : '';
                const rewHtml = (ev.rewardGold > 0 || ev.rewardText || ev.rewardItemId)
                    ? `<div style="font-size:0.72rem;color:#fde047;margin-bottom:6px;">🎁 ${ev.rewardGold > 0 ? `🪙 ${Number(ev.rewardGold).toLocaleString('id-ID')} Gold ` : ''}${ev.rewardItemId ? `[${escapeHtml(ev.rewardItemId)}] ` : ''}${escapeHtml(ev.rewardText || '')}</div>`
                    : '';
                return `
                    <div class="card">
                        <div class="row" style="margin-bottom:6px;">
                            <strong>${escapeHtml(ev.title || eid)}</strong>
                            <span class="pill ${isAct ? 'pill-ok' : ''}">${isAct ? 'AKTIF' : 'NONAKTIF'}</span>
                        </div>
                        ${sched}
                        <div class="status-text" style="margin-top:0;margin-bottom:6px;font-size:0.8rem;">${escapeHtml(ev.message || ev.description || '-')}</div>
                        ${modHtml}
                        ${rewHtml}
                        <div class="row-wrap">
                            <button type="button" class="btn btn-sm" onclick="editKvEvent('${eid}')">Edit</button>
                            <button type="button" class="btn btn-sm ${isAct ? '' : 'btn-emerald'}" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="toggleKvEventActive('${eid}')">${isAct ? 'Matikan' : 'Aktifkan'}</button>
                            <button type="button" class="btn btn-sm btn-danger" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="deleteKvEvent('${eid}')">Hapus</button>
                        </div>
                    </div>
                `;
            }).join('');
        } catch (err) {
            box.innerHTML = `<div class="card status-text status-err">Gagal memuat: ${escapeHtml(err.message)}</div>`;
        }
    }

    function resetKvEventForm() {
        document.getElementById('kv-ev-id').value = '';
        document.getElementById('kv-ev-title').value = '';
        document.getElementById('kv-ev-desc').value = '';
        document.getElementById('kv-ev-reward').value = '';
        if (document.getElementById('kv-ev-reward-gold')) document.getElementById('kv-ev-reward-gold').value = 0;
        if (document.getElementById('kv-ev-reserve-slots')) document.getElementById('kv-ev-reserve-slots').value = 0;
        if (document.getElementById('kv-ev-reward-item')) document.getElementById('kv-ev-reward-item').value = '';
        if (document.getElementById('kv-ev-start-wita')) document.getElementById('kv-ev-start-wita').value = '';
        if (document.getElementById('kv-ev-end-wita')) document.getElementById('kv-ev-end-wita').value = '';
        if (document.getElementById('kv-ev-mod-target')) document.getElementById('kv-ev-mod-target').value = '';
        if (document.getElementById('kv-ev-mod-pct')) document.getElementById('kv-ev-mod-pct').value = 0;
        document.getElementById('kv-ev-active').checked = true;
        updateEventModifierPreview();
    }

    function editKvEvent(id) {
        const ev = cachedKvEvents.find(x => (x.id || (x.key || '').replace(/^event:/, '')) === id);
        if (!ev) return;
        document.getElementById('kv-ev-id').value = ev.id || id;
        document.getElementById('kv-ev-title').value = ev.title || '';
        document.getElementById('kv-ev-desc').value = ev.message || ev.description || '';
        document.getElementById('kv-ev-reward').value = ev.rewardText || '';
        if (document.getElementById('kv-ev-reward-gold')) document.getElementById('kv-ev-reward-gold').value = Number(ev.rewardGold) || 0;
        if (document.getElementById('kv-ev-reserve-slots')) document.getElementById('kv-ev-reserve-slots').value = 0;
        if (document.getElementById('kv-ev-reward-item')) document.getElementById('kv-ev-reward-item').value = ev.rewardItemId || ev.rewardBuffId || '';
        if (document.getElementById('kv-ev-start-wita')) document.getElementById('kv-ev-start-wita').value = tsToWitaInputValue(ev.startAt);
        if (document.getElementById('kv-ev-end-wita')) document.getElementById('kv-ev-end-wita').value = tsToWitaInputValue(ev.endAt);
        if (document.getElementById('kv-ev-mod-target')) document.getElementById('kv-ev-mod-target').value = (ev.modifier && ev.modifier.targetType) || '';
        if (document.getElementById('kv-ev-mod-pct')) document.getElementById('kv-ev-mod-pct').value = (ev.modifier && Number(ev.modifier.deltaPct)) || 0;
        document.getElementById('kv-ev-active').checked = ev.active !== false;
        updateEventModifierPreview();
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    async function saveKvEvent() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const rawId = String(document.getElementById('kv-ev-id').value || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
        const id = rawId || ('EVT_' + Date.now().toString(36).toUpperCase());
        const title = String(document.getElementById('kv-ev-title').value || '').trim();
        if (!title) return setMsg('kv-ev-msg', 'Judul event wajib diisi.', true);
        const modTarget = String(document.getElementById('kv-ev-mod-target')?.value || '').trim();
        const modPct = Number(document.getElementById('kv-ev-mod-pct')?.value || 0);
        const modLabelMap = {
            all_stats: 'Semua Stat', atk: 'ATK', def: 'DEF', agi: 'AGI', int: 'INT',
            exp_rate: 'EXP Rate', drop_rate: 'Drop Rate', skill_mp_cost: 'Biaya MP Skill', crit_rate: 'Crit Rate'
        };
        const modifier = (modTarget && modPct !== 0) ? {
            targetType: modTarget,
            targetName: modLabelMap[modTarget] || modTarget,
            deltaPct: modPct,
            oldVal: '100%',
            newVal: `${100 + modPct}%`
        } : null;
        try {
            const res = await workerApiFetch('/api/events/publish', {
                method: 'POST',
                body: {
                    action: 'save',
                    id,
                    title,
                    message: String(document.getElementById('kv-ev-desc').value || '').trim(),
                    rewardText: String(document.getElementById('kv-ev-reward').value || '').trim(),
                    rewardGold: Math.max(0, Math.floor(Number(document.getElementById('kv-ev-reward-gold')?.value) || 0)),
                    reserveSlots: Math.max(0, Math.floor(Number(document.getElementById('kv-ev-reserve-slots')?.value) || 0)),
                    rewardItemId: String(document.getElementById('kv-ev-reward-item')?.value || '').trim(),
                    startAt: witaInputValueToTs(document.getElementById('kv-ev-start-wita')?.value),
                    endAt: witaInputValueToTs(document.getElementById('kv-ev-end-wita')?.value),
                    active: document.getElementById('kv-ev-active').checked,
                    modifier,
                    announceToFeed: true
                }
            });
            if (res && res.ecosystem) cachedEcosystem = res.ecosystem;
            setMsg('kv-ev-msg', `📣 Event "${title}" langsung live di game & masuk Feed 24 Jam (WITA)!`);
            resetKvEventForm();
            refreshKvEvents();
        } catch (err) { setMsg('kv-ev-msg', err.message, true); }
    }

    async function toggleKvEventActive(id) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            const res = await workerApiFetch('/api/events/publish', {
                method: 'POST',
                body: { action: 'toggle', id }
            });
            if (res && res.ecosystem) cachedEcosystem = res.ecosystem;
            setMsg('kv-ev-msg', `Status event ${id} diperbarui.`);
            refreshKvEvents();
        } catch (err) { setMsg('kv-ev-msg', err.message, true); }
    }

    async function deleteKvEvent(id) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            const res = await workerApiFetch('/api/events/publish', {
                method: 'POST',
                body: { action: 'delete', id }
            });
            if (res && res.ecosystem) cachedEcosystem = res.ecosystem;
            setMsg('kv-ev-msg', `Event ${id} dihapus.`);
            refreshKvEvents();
        } catch (err) { setMsg('kv-ev-msg', err.message, true); }
    }

    // --- 2. TOKO TERPADU (STOK RESMI, KATALOG 100%, TAMPILAN TOKO & DRAFT) ---
    let activeShopSubTab = 'stock';

    function switchShopSubTab(tab) {
        activeShopSubTab = ['stock', 'catalog', 'appearance'].includes(tab) ? tab : 'stock';
        document.querySelectorAll('#shop-subtabs .subtab-btn').forEach(b => {
            b.classList.toggle('active', b.getAttribute('data-shoptab') === activeShopSubTab);
        });
        document.getElementById('shop-panel-stock')?.classList.toggle('hidden', activeShopSubTab !== 'stock');
        document.getElementById('shop-panel-catalog')?.classList.toggle('hidden', activeShopSubTab !== 'catalog');
        document.getElementById('shop-panel-appearance')?.classList.toggle('hidden', activeShopSubTab !== 'appearance');
        if (activeShopSubTab === 'catalog') refreshKvCatalog();
    }

    function renderShopDraftsBox() {
        const drafts = readLocalDrafts(SHOP_DRAFTS_KEY);
        const cntEl = document.getElementById('shop-drafts-count');
        const box = document.getElementById('shop-drafts-box');
        if (cntEl) cntEl.textContent = `${drafts.length} Draft`;
        if (!box) return;
        if (!drafts.length) {
            box.classList.add('hidden');
            box.innerHTML = '';
            return;
        }
        const ok = isAuthorized();
        box.classList.remove('hidden');
        box.innerHTML = `
            <div class="card" style="border-color:rgba(34,211,238,0.4);">
                <strong style="color:#67e8f9;font-size:0.84rem;">📝 Draft Item Toko Belum Diterbitkan (${drafts.length})</strong>
                <div style="margin-top:8px;">
                    ${drafts.map(d => {
                        const did = escapeHtml(d.id || '');
                        return `
                            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px;border:1px solid rgba(148,163,184,0.2);border-radius:9px;margin-bottom:6px;background:#0b1220;">
                                <div style="min-width:0;">
                                    <div style="font-weight:700;font-size:0.8rem;">${escapeHtml(d.icon || '📦')} ${escapeHtml(d.name || did)}</div>
                                    <div class="mono" style="font-size:0.7rem;color:#94a3b8;">${did} · 🪙 ${Number(d.price || 0).toLocaleString('id-ID')} · Stok ${Number(d.stock || 0)}</div>
                                </div>
                                <div class="row-wrap">
                                    <button type="button" class="btn btn-sm" onclick="editShopDraft('${did}')">Edit</button>
                                    <button type="button" class="btn btn-sm btn-primary" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="publishShopDraft('${did}')">🚀 Live</button>
                                    <button type="button" class="btn btn-sm btn-danger" onclick="deleteShopDraft('${did}')">✕</button>
                                </div>
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
        `;
    }

    function editShopDraft(id) {
        const drafts = readLocalDrafts(SHOP_DRAFTS_KEY);
        const it = drafts.find(d => d.id === id);
        if (!it) return;
        fillShopEditorForm(it);
    }

    function deleteShopDraft(id) {
        const next = readLocalDrafts(SHOP_DRAFTS_KEY).filter(d => d.id !== id);
        writeLocalDrafts(SHOP_DRAFTS_KEY, next);
        renderShopDraftsBox();
    }

    async function publishShopDraft(id) {
        const drafts = readLocalDrafts(SHOP_DRAFTS_KEY);
        const it = drafts.find(d => d.id === id);
        if (!it) return;
        fillShopEditorForm(it);
        await saveKvShopItem(false);
        deleteShopDraft(id);
    }

    function fillShopEditorForm(it) {
        document.getElementById('kv-shop-id').value = it.id || '';
        document.getElementById('kv-shop-name').value = it.name || '';
        document.getElementById('kv-shop-icon').value = it.icon || '🎁';
        document.getElementById('kv-shop-category').value = it.category || 'ITEM';
        document.getElementById('kv-shop-rarity').value = it.rarity || 'EPIC';
        document.getElementById('kv-shop-price').value = it.price || 1;
        document.getElementById('kv-shop-stock').value = Number(it.stock) || 0;
        populateRankDropdown(document.getElementById('kv-shop-req-rank'), it.requiredRank || '', true);
        document.getElementById('kv-shop-effect').value = it.effectType || 'NONE';
        document.getElementById('kv-shop-effval').value = it.effectValue || 0;
        setDhmsInputs('kv-shop-dur', it.activeDurationSec || 0);
        setDhmsInputs('kv-shop-cd', it.cooldownSec || 0);
        document.getElementById('kv-shop-desc').value = it.description || it.effect || '';
        document.getElementById('kv-shop-active').checked = it.active !== false;
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function renderShopAppearanceForm() {
        const app = (cachedEcosystem && cachedEcosystem.shopAppearance) || {};
        const elT = document.getElementById('shop-app-title');
        const elS = document.getElementById('shop-app-subtitle');
        const elB = document.getElementById('shop-app-banner');
        const elC = document.getElementById('shop-app-color');
        const elL = document.getElementById('shop-app-layout');
        const elO = document.getElementById('shop-app-open');
        if (elT && document.activeElement !== elT) elT.value = app.title || 'PASAR // TOKO RESMI';
        if (elS && document.activeElement !== elS) elS.value = app.subtitle || '';
        if (elB && document.activeElement !== elB) elB.value = app.bannerText || '';
        if (elC && document.activeElement !== elC) elC.value = app.accentColor || '#facc15';
        if (elL && document.activeElement !== elL) elL.value = app.layout || 'grid_2';
        if (elO) elO.checked = app.open !== false;
    }

    async function saveShopAppearanceConfig() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            await saveEcosystemPatch({
                shopAppearance: {
                    title: String(document.getElementById('shop-app-title')?.value || '').trim() || 'PASAR // TOKO RESMI',
                    subtitle: String(document.getElementById('shop-app-subtitle')?.value || '').trim(),
                    bannerText: String(document.getElementById('shop-app-banner')?.value || '').trim(),
                    accentColor: String(document.getElementById('shop-app-color')?.value || '').trim() || '#facc15',
                    layout: document.getElementById('shop-app-layout')?.value || 'grid_2',
                    open: Boolean(document.getElementById('shop-app-open')?.checked)
                }
            });
            setMsg('shop-app-msg', '🎨 Tampilan Toko berhasil diperbarui live ke pemain!');
        } catch (err) {
            setMsg('shop-app-msg', err.message, true);
        }
    }

    async function refreshUnifiedShopScreen() {
        await Promise.all([
            ensureEcosystemLoaded(true).catch(() => null),
            workerApiFetch('/api/economy/status', { method: 'GET' }).then(r => { if (r && r.vault) cachedEconomyVault = r.vault; }).catch(() => null),
            refreshKvShopItems()
        ]);
        populateRankDropdown(document.getElementById('kv-shop-req-rank'), document.getElementById('kv-shop-req-rank')?.value || '', true);
        renderShopAppearanceForm();
        renderShopDraftsBox();
        const catTotalPill = document.getElementById('shop-cat-total-pill');
        if (catTotalPill) catTotalPill.textContent = String(getMergedCatalogList().length);
        if (activeShopSubTab === 'catalog') {
            await refreshKvCatalog();
        }
    }

    async function refreshKvShopItems() {
        try {
            const [catPtr, keys] = await Promise.all([
                workerKvGet('config:catalog_drive').catch(() => null),
                workerKvList('shop:item:').catch(() => [])
            ]);
            if (catPtr && typeof catPtr === 'object' && catPtr.driveFileId) {
                gdCatalogDrivePtr = catPtr;
            }
            const kvShopLoaded = await Promise.all(keys.map(async k => ({ key: k, val: await workerKvGet(k).catch(() => null) })));
            const kvShopById = Object.create(null);
            kvShopLoaded.filter(x => x.val && typeof x.val === 'object').forEach(x => {
                const iid = String(x.val.id || x.key.replace(/^shop:item:/, ''));
                kvShopById[iid] = { key: x.key, ...x.val, id: iid };
            });

            if (gdCatalogDrivePtr && gdCatalogDrivePtr.driveFileId) {
                try {
                    const catResp = await fetch(`${WORKER_KV_BASE}/api/catalog?refresh=1&t=${Date.now()}`, { credentials: 'include', cache: 'no-store' });
                    if (catResp.ok) {
                        const catData = await catResp.json();
                        const driveShop = Array.isArray(catData && catData.limitedShop) ? catData.limitedShop : [];
                        gdMasterShopCache = driveShop.map(it => ({ ...it }));
                        const merged = Object.create(null);
                        driveShop.forEach(it => {
                            if (it && it.id) merged[it.id] = { ...it };
                        });
                        Object.keys(kvShopById).forEach(iid => {
                            const kvRec = kvShopById[iid];
                            if (merged[iid]) {
                                merged[iid] = { ...merged[iid], stock: kvRec.stock, updatedAt: Math.max(Number(merged[iid].updatedAt) || 0, Number(kvRec.updatedAt) || 0) };
                            } else {
                                merged[iid] = kvRec;
                            }
                        });
                        cachedKvShopItems = Object.values(merged).sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
                    }
                } catch {}
            }

            if (!gdCatalogDrivePtr || !gdCatalogDrivePtr.driveFileId || !cachedKvShopItems.length) {
                cachedKvShopItems = Object.values(kvShopById)
                    .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
            }
            renderKvShopItemsList();
        } catch (err) {
            const box = document.getElementById('kv-shop-list');
            if (box) box.innerHTML = `<div class="card status-text status-err">Gagal memuat: ${escapeHtml(err.message)}</div>`;
        }
    }

    function renderKvShopItemsList() {
        const box = document.getElementById('kv-shop-list');
        if (!box) return;
        const vaultStock = (cachedEconomyVault && cachedEconomyVault.shopStock) ? cachedEconomyVault.shopStock : {};
        const vaultPrices = (cachedEconomyVault && cachedEconomyVault.shopPrices) ? cachedEconomyVault.shopPrices : {};
        const overrides = (cachedEcosystem && cachedEcosystem.itemsOverride) ? cachedEcosystem.itemsOverride : {};

        // Gabungkan item toko terbatas + katalog bila sedang dicari atau memiliki stok > 0
        const combinedMap = Object.create(null);
        cachedKvShopItems.forEach(it => {
            if (it && it.id) combinedMap[it.id] = { ...it, _isLimited: true };
        });
        const q = String(document.getElementById('shop-stock-search')?.value || '').trim().toLowerCase();
        getMergedCatalogList().forEach(cat => {
            if (!cat || !cat.id || (cat.status || 'active').toLowerCase() === 'deleted') return;
            const liveStock = vaultStock[cat.id] !== undefined ? Number(vaultStock[cat.id]) : 0;
            if (combinedMap[cat.id]) return;
            if (liveStock > 0 || q) {
                combinedMap[cat.id] = { ...cat, stock: liveStock, _isLimited: false };
            }
        });

        let list = Object.values(combinedMap).map(it => {
            const ov = overrides[it.id] || {};
            const liveStock = vaultStock[it.id] !== undefined
                ? Math.max(0, Math.floor(Number(vaultStock[it.id]) || 0))
                : Math.max(0, Math.floor(Number(it.stock) || 0));
            const livePrice = Math.max(1, Math.floor(Number(
                ov.price !== undefined ? ov.price : (vaultPrices[it.id] !== undefined ? vaultPrices[it.id] : it.price)
            ) || 1));
            const reqRank = String(ov.requiredRank || it.requiredRank || '').trim().toUpperCase();
            return { ...it, stock: liveStock, price: livePrice, requiredRank: reqRank };
        });

        const availableCount = list.filter(x => x.stock > 0).length;
        const sumEl = document.getElementById('shop-live-stock-summary');
        if (sumEl) sumEl.textContent = `${availableCount} item stok > 0`;

        if (q) {
            list = list.filter(it => `${it.id} ${it.name || ''} ${it.category || ''}`.toLowerCase().includes(q));
        }
        list.sort((a, b) => (b.stock - a.stock) || (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));

        if (!list.length) {
            box.innerHTML = '<div class="card status-text">Belum ada item di Toko atau semua stok masih 0. Ketik nama item di kotak pencarian di atas untuk mengisi stok resmi.</div>';
            return;
        }
        const ok = isAuthorized();
        box.innerHTML = list.slice(0, 80).map(it => {
            const iid = escapeHtml(it.id);
            const stock = it.stock;
            const ov = overrides[it.id] || {};
            const basePrice = Number(vaultPrices[it.id] ?? it.price) || it.price;
            const diffBadge = (ov.price !== undefined && Number(ov.price) !== basePrice)
                ? (Number(ov.price) < basePrice ? '<span class="pill pill-ok">BUFF↓ HARGA</span>' : '<span class="pill pill-err">NERFF↑ HARGA</span>')
                : '';
            const rankBadge = it.requiredRank ? `<span class="pill pill-cyan">Min Rank ${escapeHtml(it.requiredRank)}</span>` : '';
            return `
                <div class="card">
                    <div class="row" style="margin-bottom:6px;">
                        <strong>${escapeHtml(it.icon || '🎁')} ${escapeHtml(it.name || iid)}</strong>
                        <div class="row-wrap" style="gap:4px;">${diffBadge}${rankBadge}<span class="pill ${stock > 0 ? 'pill-ok' : 'pill-err'}">Stok: ${stock}</span></div>
                    </div>
                    <div class="mono status-text" style="background:none;border:none;padding:0;margin-bottom:8px;">ID: ${iid} · 🪙 ${Number(it.price || 0).toLocaleString('id-ID')} · ${escapeHtml(it.category || 'ITEM')}</div>
                    <div class="row-wrap">
                        <button type="button" class="btn btn-sm" onclick="editKvShopItem('${iid}')">Edit</button>
                        <button type="button" class="btn btn-sm btn-emerald" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="setShopItemStock1to1('${iid}', ${stock + 1}, ${it.price})">+1</button>
                        <button type="button" class="btn btn-sm btn-emerald" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="setShopItemStock1to1('${iid}', ${stock + 5}, ${it.price})">+5</button>
                        <button type="button" class="btn btn-sm btn-cyan" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="setShopItemStock1to1('${iid}', ${stock + 10}, ${it.price})">+10</button>
                        <button type="button" class="btn btn-sm btn-danger" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="setShopItemStock1to1('${iid}', 0, ${it.price})">0</button>
                        <button type="button" class="btn btn-sm btn-danger" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="deleteKvShopItem('${iid}')">🗑️ Hapus 100%</button>
                    </div>
                </div>
            `;
        }).join('');
    }

    async function setShopItemStock1to1(itemId, nextStock, unitPrice) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const stock = Math.max(0, Math.floor(Number(nextStock) || 0));
        try {
            const res = await workerApiFetch('/api/economy/stock', {
                method: 'POST',
                body: { itemId, stock, price: unitPrice }
            });
            if (res && res.vault) cachedEconomyVault = res.vault;
            const ltd = cachedKvShopItems.find(x => x.id === itemId);
            if (ltd) {
                const updated = { ...ltd, stock, updatedAt: Date.now() };
                delete updated.key;
                await workerKvSet(`shop:item:${itemId}`, updated).catch(() => {});
                cachedKvShopItems = cachedKvShopItems.map(x => (x.id === itemId ? updated : x));
            }
            renderKvShopItemsList();
            broadcastAltaSync('SHOP_STOCK_UPDATED', { itemId, stock });
            setMsg('kv-shop-msg', `✓ Stok resmi untuk ${itemId} diatur menjadi ${stock}.`, false, true);
        } catch (err) {
            setMsg('kv-shop-msg', err.message, true);
        }
    }

    function resetKvShopForm() {
        document.getElementById('kv-shop-id').value = '';
        document.getElementById('kv-shop-name').value = '';
        document.getElementById('kv-shop-icon').value = '🧪';
        document.getElementById('kv-shop-price').value = '250';
        document.getElementById('kv-shop-stock').value = '0';
        populateRankDropdown(document.getElementById('kv-shop-req-rank'), '', true);
        setDhmsInputs('kv-shop-dur', 0);
        setDhmsInputs('kv-shop-cd', 0);
        document.getElementById('kv-shop-desc').value = '';
        document.getElementById('kv-shop-active').checked = true;
    }

    function editKvShopItem(id) {
        const it = cachedKvShopItems.find(x => (x.id || (x.key || '').replace(/^shop:item:/, '')) === id)
            || getMergedCatalogList().find(x => x.id === id);
        if (!it) return;
        const vaultStock = (cachedEconomyVault && cachedEconomyVault.shopStock) ? cachedEconomyVault.shopStock : {};
        const overrides = (cachedEcosystem && cachedEcosystem.itemsOverride) ? cachedEcosystem.itemsOverride : {};
        const ov = overrides[id] || {};
        fillShopEditorForm({
            ...it,
            stock: vaultStock[id] !== undefined ? vaultStock[id] : (it.stock || 0),
            price: ov.price !== undefined ? ov.price : it.price,
            requiredRank: ov.requiredRank || it.requiredRank || ''
        });
    }

    async function syncLimitedShopChangeToDriveIfActive(nextList) {
        if (!gdCatalogDrivePtr || !gdCatalogDrivePtr.driveFileId) return false;
        await ensureAdminDriveToken(true);
        if (Object.keys(kvItemsMap).length === 0) {
            const catResp = await fetch(`${WORKER_KV_BASE}/api/catalog?refresh=1&t=${Date.now()}`, { credentials: 'include', cache: 'no-store' }).catch(() => null);
            if (catResp && catResp.ok) {
                const d = await catResp.json();
                if (d && Array.isArray(d.items)) {
                    d.items.forEach(it => { if (it && it.id) kvItemsMap[it.id] = it; });
                }
            }
        }
        await pushMasterCatalogToDriveAndEdge(kvItemsMap, nextList);
        return true;
    }

    async function saveKvShopItem(isDraft = false) {
        const rawId = String(document.getElementById('kv-shop-id').value || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
        const id = rawId || ('LTD_' + Date.now().toString(36).toUpperCase());
        const name = String(document.getElementById('kv-shop-name').value || '').trim();
        if (!name) return setMsg('kv-shop-msg', 'Nama item wajib diisi.', true);
        const stock = Math.max(0, parseInt(document.getElementById('kv-shop-stock').value, 10) || 0);
        const price = Math.max(1, parseInt(document.getElementById('kv-shop-price').value, 10) || 1);
        const requiredRank = String(document.getElementById('kv-shop-req-rank')?.value || '').trim().toUpperCase();
        const activeDurationSec = combineDhmsToSeconds('kv-shop-dur');
        const cooldownSec = combineDhmsToSeconds('kv-shop-cd');
        const payload = {
            id, name,
            icon: String(document.getElementById('kv-shop-icon').value || '🎁').trim(),
            category: document.getElementById('kv-shop-category').value,
            rarity: document.getElementById('kv-shop-rarity').value,
            price,
            stock, maxStock: stock,
            requiredRank,
            effectType: document.getElementById('kv-shop-effect').value,
            effectValue: Math.max(0, Number(document.getElementById('kv-shop-effval').value) || 0),
            activeDurationSec,
            cooldownSec,
            description: String(document.getElementById('kv-shop-desc').value || '').trim(),
            active: document.getElementById('kv-shop-active').checked,
            updatedAt: Date.now()
        };

        if (isDraft) {
            const drafts = readLocalDrafts(SHOP_DRAFTS_KEY).filter(d => d.id !== id);
            drafts.unshift(payload);
            writeLocalDrafts(SHOP_DRAFTS_KEY, drafts);
            renderShopDraftsBox();
            setMsg('kv-shop-msg', `📝 Draft "${name}" disimpan lokal (belum tayang ke pemain).`, false, true);
            return;
        }

        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            const nextList = cachedKvShopItems.filter(x => (x.id || (x.key || '').replace(/^shop:item:/, '')) !== id);
            nextList.unshift(payload);

            const curEco = await ensureEcosystemLoaded(true);
            const nextOverrides = { ...(curEco.itemsOverride || {}) };
            nextOverrides[id] = { price, requiredRank, active: payload.active };

            const [stockRes] = await Promise.all([
                workerApiFetch('/api/economy/stock', { method: 'POST', body: { itemId: id, stock, price } }),
                workerKvSet(`shop:item:${id}`, payload),
                saveEcosystemPatch({ itemsOverride: nextOverrides })
            ]);
            if (stockRes && stockRes.vault) cachedEconomyVault = stockRes.vault;

            const driveSynced = await syncLimitedShopChangeToDriveIfActive(nextList).catch(() => false);
            broadcastAltaSync('SHOP_ITEM_SAVED', { id, stock });
            setMsg('kv-shop-msg', driveSynced
                ? `Item ${name} (Stok: ${stock}) dirilis ke Drive & Server!`
                : `Item ${name} (Stok: ${stock}) langsung dirilis ke Toko!`);
            resetKvShopForm();
            refreshKvShopItems();
        } catch (err) { setMsg('kv-shop-msg', err.message, true); }
    }

    async function restockKvShopItem(id, addQty) {
        const vaultStock = (cachedEconomyVault && cachedEconomyVault.shopStock) ? cachedEconomyVault.shopStock : {};
        const fromCache = cachedKvShopItems.find(x => (x.id || (x.key || '').replace(/^shop:item:/, '')) === id);
        const curStock = vaultStock[id] !== undefined ? Number(vaultStock[id]) : (Number(fromCache && fromCache.stock) || 0);
        const price = Number(fromCache && fromCache.price) || undefined;
        await setShopItemStock1to1(id, curStock + addQty, price);
    }

    async function deleteKvShopItem(id) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            const res = await workerApiFetch('/api/economy/shop-delete', {
                method: 'POST',
                body: { itemId: id }
            });
            if (res && res.vault) cachedEconomyVault = res.vault;
            if (res && res.ecosystem) cachedEcosystem = res.ecosystem;
            const nextList = cachedKvShopItems.filter(x => (x.id || (x.key || '').replace(/^shop:item:/, '')) !== id);
            cachedKvShopItems = nextList;
            await syncLimitedShopChangeToDriveIfActive(nextList).catch(() => {});
            broadcastAltaSync('SHOP_ITEM_DELETED', { id });
            setMsg('kv-shop-msg', `🗑️ Item ${id} dihapus 100% dari Toko, Stok, Harga & Override Ekosistem!`);
            refreshKvShopItems();
        } catch (err) {
            setMsg('kv-shop-msg', err.message, true);
        }
    }

    // --- 2B. KELOLA MENARA (sec-tower) ---
    let selectedAdminTowerId = 'main';

    function getAdminTowersList() {
        const tw = (cachedEcosystem && cachedEcosystem.tower && Array.isArray(cachedEcosystem.tower.towers))
            ? cachedEcosystem.tower.towers
            : [{ id: 'main', name: 'Menara Ujian ALTA', maxFloors: 100, theme: 'obsidian-gold', accentColor: '#38bdf8', autoAttackMinHpPct: 35, open: true }];
        return tw;
    }

    function renderAdminTowerSelector() {
        const sel = document.getElementById('tw-sel-tower');
        if (!sel) return;
        const towers = getAdminTowersList();
        const activeId = (cachedEcosystem && cachedEcosystem.tower && cachedEcosystem.tower.activeTowerId) || 'main';
        if (!towers.some(t => t.id === selectedAdminTowerId)) selectedAdminTowerId = activeId;
        sel.innerHTML = towers.map(t => `<option value="${escapeHtml(t.id)}" ${t.id === selectedAdminTowerId ? 'selected' : ''}>${escapeHtml(t.name)} (${escapeHtml(t.id)} · ${t.maxFloors || 100} Lt)</option>`).join('');
        const activeTw = towers.find(t => t.id === selectedAdminTowerId) || towers[0];
        const minHpEl = document.getElementById('tw-auto-min-hp');
        if (minHpEl && activeTw) minHpEl.value = Number(activeTw.autoAttackMinHpPct) || 35;
    }

    function onAdminTowerSelectChange() {
        const sel = document.getElementById('tw-sel-tower');
        if (sel) selectedAdminTowerId = sel.value || 'main';
        const towers = getAdminTowersList();
        const activeTw = towers.find(t => t.id === selectedAdminTowerId);
        if (activeTw) {
            const minHpEl = document.getElementById('tw-auto-min-hp');
            if (minHpEl) minHpEl.value = Number(activeTw.autoAttackMinHpPct) || 35;
        }
        renderTowerFloorsList();
    }

    async function addAdminTowerProfile() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const idRaw = String(document.getElementById('tw-new-id')?.value || '').trim().replace(/[^A-Za-z0-9_-]/g, '_');
        const nameRaw = String(document.getElementById('tw-new-name')?.value || '').trim();
        if (!idRaw || !nameRaw) return setMsg('tw-app-msg', 'ID Menara & Nama Menara wajib diisi.', true);
        try {
            const cur = await ensureEcosystemLoaded(true);
            const tower = cur.tower || { activeTowerId: 'main', towers: getAdminTowersList(), floors: [] };
            const nextTowers = (Array.isArray(tower.towers) ? tower.towers : getAdminTowersList()).filter(t => t.id !== idRaw);
            nextTowers.push({
                id: idRaw,
                name: nameRaw,
                subtitle: 'Menara Event / Ekspansi',
                maxFloors: 100,
                theme: document.getElementById('tw-app-theme')?.value || 'obsidian-gold',
                accentColor: document.getElementById('tw-app-color')?.value || '#38bdf8',
                autoAttackMinHpPct: Math.max(10, Math.min(90, parseInt(document.getElementById('tw-auto-min-hp')?.value, 10) || 35)),
                open: true
            });
            selectedAdminTowerId = idRaw;
            await saveEcosystemPatch({ tower: { ...tower, activeTowerId: idRaw, towers: nextTowers } });
            document.getElementById('tw-new-id').value = '';
            document.getElementById('tw-new-name').value = '';
            renderAdminTowerSelector();
            renderTowerFloorsList();
            setMsg('tw-app-msg', `🏰 Menara baru "${nameRaw}" ditambahkan & diaktifkan!`);
        } catch (err) {
            setMsg('tw-app-msg', err.message, true);
        }
    }

    async function refreshTowerAdminScreen() {
        await Promise.all([
            ensureEcosystemLoaded(true).catch(() => null),
            workerApiFetch('/api/economy/status', { method: 'GET' }).then(r => { if (r && r.vault) cachedEconomyVault = r.vault; }).catch(() => null)
        ]);
        updateGlobalEconomyIndicators();
        const eco = cachedEcosystem || {};
        const app = eco.towerAppearance || {};
        const elT = document.getElementById('tw-app-title');
        const elS = document.getElementById('tw-app-subtitle');
        const elL = document.getElementById('tw-app-lore');
        const elC = document.getElementById('tw-app-color');
        const elTh = document.getElementById('tw-app-theme');
        const elO = document.getElementById('tw-app-open');
        if (elT && document.activeElement !== elT) elT.value = app.title || 'MENARA UJIAN ALTA';
        if (elS && document.activeElement !== elS) elS.value = app.subtitle || '';
        if (elL && document.activeElement !== elL) elL.value = app.lore || '';
        if (elC && document.activeElement !== elC) elC.value = app.accentColor || '#38bdf8';
        if (elTh && document.activeElement !== elTh) elTh.value = app.theme || 'obsidian-gold';
        if (elO) elO.checked = app.open !== false;
        renderAdminTowerSelector();
        populateRankDropdown(document.getElementById('tw-fl-rank'), document.getElementById('tw-fl-rank')?.value || '', true, '-- Tanpa Kunci Rank --');
        renderTowerFloorsList();
        renderTowerAuditLogs();
    }

    async function saveTowerAppearanceConfig() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            const cur = await ensureEcosystemLoaded(true);
            const tower = cur.tower || { activeTowerId: 'main', towers: getAdminTowersList(), floors: [] };
            const minHpPct = Math.max(10, Math.min(90, parseInt(document.getElementById('tw-auto-min-hp')?.value, 10) || 35));
            const nextTowers = (Array.isArray(tower.towers) ? tower.towers : getAdminTowersList()).map(t => (
                t.id === selectedAdminTowerId ? { ...t, autoAttackMinHpPct: minHpPct } : t
            ));
            await saveEcosystemPatch({
                towerAppearance: {
                    title: String(document.getElementById('tw-app-title')?.value || '').trim() || 'MENARA UJIAN ALTA',
                    subtitle: String(document.getElementById('tw-app-subtitle')?.value || '').trim(),
                    lore: String(document.getElementById('tw-app-lore')?.value || '').trim(),
                    accentColor: String(document.getElementById('tw-app-color')?.value || '').trim() || '#38bdf8',
                    theme: document.getElementById('tw-app-theme')?.value || 'obsidian-gold',
                    open: Boolean(document.getElementById('tw-app-open')?.checked)
                },
                tower: {
                    ...tower,
                    activeTowerId: selectedAdminTowerId,
                    towers: nextTowers
                }
            });
            setMsg('tw-app-msg', '🏰 Tampilan & Menara Aktif langsung diperbarui di game!');
        } catch (err) {
            setMsg('tw-app-msg', err.message, true);
        }
    }

    function resetTowerFloorForm() {
        document.getElementById('tw-fl-num').value = '1';
        document.getElementById('tw-fl-lv').value = '1';
        populateRankDropdown(document.getElementById('tw-fl-rank'), '', true, '-- Tanpa Kunci Rank --');
        document.getElementById('tw-fl-custom-name').value = '';
        document.getElementById('tw-fl-name').value = '';
        document.getElementById('tw-fl-waves').value = '35';
        document.getElementById('tw-fl-temper').value = 'auto';
        document.getElementById('tw-fl-terrain').value = 'auto';
        document.getElementById('tw-fl-pool').value = '';
        document.getElementById('tw-fl-hp').value = '300';
        document.getElementById('tw-fl-atk').value = '25';
        document.getElementById('tw-fl-def').value = '10';
        document.getElementById('tw-fl-hp-regen').value = '0';
        document.getElementById('tw-fl-mp-regen').value = '0';
        document.getElementById('tw-fl-auto-hp').value = '35';
        document.getElementById('tw-fl-gold').value = '10';
        document.getElementById('tw-fl-exp').value = '120';
        document.getElementById('tw-fl-stars').value = '1';
        document.getElementById('tw-fl-drop-item').value = '';
        document.getElementById('tw-fl-drop-ticket').value = '0';
        document.getElementById('tw-fl-boss').checked = false;
    }

    function renderTowerFloorsList() {
        const box = document.getElementById('tw-floors-list');
        if (!box) return;
        const liveFloors = ((cachedEcosystem && cachedEcosystem.tower && Array.isArray(cachedEcosystem.tower.floors)) ? cachedEcosystem.tower.floors : [])
            .filter(f => String(f.towerId || 'main') === selectedAdminTowerId)
            .map(f => ({ ...f, _draft: false }));
        const drafts = readLocalDrafts(TOWER_DRAFTS_KEY)
            .filter(f => String(f.towerId || 'main') === selectedAdminTowerId)
            .map(f => ({ ...f, _draft: true }));
        const all = drafts.concat(liveFloors).sort((a, b) => (Number(a.floor) || 0) - (Number(b.floor) || 0));

        if (!all.length) {
            box.innerHTML = `<div class="card status-text">Belum ada lantai kustom di menara "${escapeHtml(selectedAdminTowerId)}".</div>`;
            return;
        }
        const ok = isAuthorized();
        box.innerHTML = all.map(f => {
            const fl = Number(f.floor) || 1;
            const badge = f._draft
                ? '<span class="pill pill-cyan">DRAFT</span>'
                : (f.isBoss ? '<span class="pill pill-warn">👑 BOSS</span>' : '<span class="pill pill-ok">LIVE</span>');
            const reqBadge = f.requiredRank ? `<span class="pill">Min Rank ${escapeHtml(f.requiredRank)}</span>` : '';
            const extraTag = `${Number(f.wavesCount) || 35} Gel · AI:${escapeHtml(f.aiTemperament || 'auto')} · Medan:${escapeHtml(f.terrainOverride || 'auto')}`;
            return `
                <div class="card">
                    <div class="row" style="margin-bottom:5px;">
                        <strong>Lantai ${fl}${f.customName ? ` (${escapeHtml(f.customName)})` : ''}: ${escapeHtml(f.monsterName || 'Monster Menara')} (Lv.${Number(f.level) || 1})</strong>
                        <div class="row-wrap" style="gap:4px;">${reqBadge}${badge}</div>
                    </div>
                    <div class="mono status-text" style="background:none;border:none;padding:0;margin-bottom:4px;">
                        ❤️ ${Number(f.hp) || 0} · ⚔️ ${Number(f.atk) || 0} · 🛡️ ${Number(f.def) || 0} · 🪙 ${Number(f.rewardGold) || 0} · ✨ ${Number(f.rewardExp) || 0} EXP · ⭐ ${Number(f.starReward) || 0}
                    </div>
                    <div class="status-text" style="background:none;border:none;padding:0;margin-bottom:8px;font-size:0.72rem;color:#94a3b8;">
                        ${extraTag}${f.bonusDropItemId ? ` · Drop:${escapeHtml(f.bonusDropItemId)}` : ''}${Number(f.bonusTicketAmount) > 0 ? ` · 🎫+${Number(f.bonusTicketAmount)}` : ''}
                    </div>
                    <div class="row-wrap">
                        <button type="button" class="btn btn-sm" onclick="editTowerFloor(${fl}, ${f._draft ? 'true' : 'false'})">Edit</button>
                        ${f._draft ? `<button type="button" class="btn btn-sm btn-primary" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="publishTowerDraft(${fl})">🚀 Live</button>` : ''}
                        <button type="button" class="btn btn-sm btn-danger" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="deleteTowerFloor(${fl}, ${f._draft ? 'true' : 'false'})">Hapus</button>
                    </div>
                </div>
            `;
        }).join('');
    }

    function editTowerFloor(floorNum, isDraft) {
        const src = isDraft
            ? readLocalDrafts(TOWER_DRAFTS_KEY)
            : ((cachedEcosystem && cachedEcosystem.tower && cachedEcosystem.tower.floors) || []);
        const f = src.find(x => Number(x.floor) === Number(floorNum) && String(x.towerId || 'main') === selectedAdminTowerId)
            || src.find(x => Number(x.floor) === Number(floorNum));
        if (!f) return;
        document.getElementById('tw-fl-num').value = Number(f.floor) || 1;
        document.getElementById('tw-fl-lv').value = Number(f.level) || 1;
        populateRankDropdown(document.getElementById('tw-fl-rank'), f.requiredRank || '', true, '-- Tanpa Kunci Rank --');
        document.getElementById('tw-fl-custom-name').value = f.customName || '';
        document.getElementById('tw-fl-name').value = f.monsterName || '';
        document.getElementById('tw-fl-waves').value = Number(f.wavesCount) || 35;
        document.getElementById('tw-fl-temper').value = f.aiTemperament || 'auto';
        document.getElementById('tw-fl-terrain').value = f.terrainOverride || 'auto';
        document.getElementById('tw-fl-pool').value = Array.isArray(f.monsterPool) ? f.monsterPool.join(', ') : '';
        document.getElementById('tw-fl-hp').value = Number(f.hp) || 300;
        document.getElementById('tw-fl-atk').value = Number(f.atk) || 25;
        document.getElementById('tw-fl-def').value = Number(f.def) || 10;
        document.getElementById('tw-fl-hp-regen').value = Number(f.hpRegenModPct) || 0;
        document.getElementById('tw-fl-mp-regen').value = Number(f.mpRegenModPct) || 0;
        document.getElementById('tw-fl-auto-hp').value = Number(f.autoAttackMinHpPct) || 35;
        document.getElementById('tw-fl-gold').value = Number(f.rewardGold) || 0;
        document.getElementById('tw-fl-exp').value = Number(f.rewardExp) || 0;
        document.getElementById('tw-fl-stars').value = Number(f.starReward) || 0;
        document.getElementById('tw-fl-drop-item').value = f.bonusDropItemId || '';
        document.getElementById('tw-fl-drop-ticket').value = Number(f.bonusTicketAmount) || 0;
        document.getElementById('tw-fl-boss').checked = Boolean(f.isBoss);
        if (document.getElementById('tw-fl-glb')) document.getElementById('tw-fl-glb').value = f.monsterGlbUrl || '';
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    async function saveTowerFloorItem(isDraft = false) {
        const floor = Math.max(1, parseInt(document.getElementById('tw-fl-num')?.value, 10) || 1);
        const monsterName = String(document.getElementById('tw-fl-name')?.value || '').trim() || `Penjaga Lantai ${floor}`;
        const poolRaw = String(document.getElementById('tw-fl-pool')?.value || '').trim();
        const item = {
            towerId: selectedAdminTowerId,
            floor,
            level: Math.max(1, parseInt(document.getElementById('tw-fl-lv')?.value, 10) || 1),
            requiredRank: String(document.getElementById('tw-fl-rank')?.value || '').trim().toUpperCase(),
            customName: String(document.getElementById('tw-fl-custom-name')?.value || '').trim(),
            monsterName,
            wavesCount: Math.max(1, Math.min(50, parseInt(document.getElementById('tw-fl-waves')?.value, 10) || 35)),
            aiTemperament: document.getElementById('tw-fl-temper')?.value || 'auto',
            terrainOverride: document.getElementById('tw-fl-terrain')?.value || 'auto',
            monsterPool: poolRaw ? poolRaw.split(',').map(s => s.trim()).filter(Boolean).slice(0, 8) : [],
            hp: Math.max(10, Math.floor(Number(document.getElementById('tw-fl-hp')?.value) || 300)),
            atk: Math.max(1, Math.floor(Number(document.getElementById('tw-fl-atk')?.value) || 25)),
            def: Math.max(0, Math.floor(Number(document.getElementById('tw-fl-def')?.value) || 10)),
            hpRegenModPct: Math.round(Number(document.getElementById('tw-fl-hp-regen')?.value) || 0),
            mpRegenModPct: Math.round(Number(document.getElementById('tw-fl-mp-regen')?.value) || 0),
            autoAttackMinHpPct: Math.max(10, Math.min(90, parseInt(document.getElementById('tw-fl-auto-hp')?.value, 10) || 35)),
            rewardGold: Math.max(0, Math.floor(Number(document.getElementById('tw-fl-gold')?.value) || 0)),
            rewardExp: Math.max(0, Math.floor(Number(document.getElementById('tw-fl-exp')?.value) || 0)),
            starReward: Math.max(0, Math.floor(Number(document.getElementById('tw-fl-stars')?.value) || 0)),
            bonusDropItemId: String(document.getElementById('tw-fl-drop-item')?.value || '').trim(),
            bonusTicketAmount: Math.max(0, Math.min(10, parseInt(document.getElementById('tw-fl-drop-ticket')?.value, 10) || 0)),
            monsterGlbUrl: String(document.getElementById('tw-fl-glb')?.value || '').trim(),
            isBoss: Boolean(document.getElementById('tw-fl-boss')?.checked),
            updatedAt: Date.now()
        };
        if (isDraft) {
            const drafts = readLocalDrafts(TOWER_DRAFTS_KEY).filter(x => !(Number(x.floor) === floor && String(x.towerId || 'main') === selectedAdminTowerId));
            drafts.push(item);
            writeLocalDrafts(TOWER_DRAFTS_KEY, drafts);
            renderTowerFloorsList();
            return setMsg('tw-fl-msg', `📝 Draft Lantai ${floor} disimpan lokal.`, false, true);
        }
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            const cur = await ensureEcosystemLoaded(true);
            const existingFloors = (cur.tower && Array.isArray(cur.tower.floors)) ? cur.tower.floors : [];
            const nextFloors = existingFloors.filter(x => !(Number(x.floor) === floor && String(x.towerId || 'main') === selectedAdminTowerId)).concat([item])
                .sort((a, b) => (String(a.towerId || 'main').localeCompare(String(b.towerId || 'main'))) || ((Number(a.floor) || 0) - (Number(b.floor) || 0)));
            await saveEcosystemPatch({ tower: { ...(cur.tower || {}), floors: nextFloors } });
            writeLocalDrafts(TOWER_DRAFTS_KEY, readLocalDrafts(TOWER_DRAFTS_KEY).filter(x => !(Number(x.floor) === floor && String(x.towerId || 'main') === selectedAdminTowerId)));
            renderTowerFloorsList();
            setMsg('tw-fl-msg', `🏰 Lantai ${floor} (${monsterName}) berhasil diterbitkan live!`);
        } catch (err) {
            setMsg('tw-fl-msg', err.message, true);
        }
    }

    async function publishTowerDraft(floorNum) {
        editTowerFloor(floorNum, true);
        await saveTowerFloorItem(false);
    }

    async function deleteTowerFloor(floorNum, isDraft) {
        if (isDraft) {
            writeLocalDrafts(TOWER_DRAFTS_KEY, readLocalDrafts(TOWER_DRAFTS_KEY).filter(x => !(Number(x.floor) === Number(floorNum) && String(x.towerId || 'main') === selectedAdminTowerId)));
            renderTowerFloorsList();
            return;
        }
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            const cur = await ensureEcosystemLoaded(true);
            const nextFloors = ((cur.tower && cur.tower.floors) || []).filter(x => !(Number(x.floor) === Number(floorNum) && String(x.towerId || 'main') === selectedAdminTowerId));
            await saveEcosystemPatch({ tower: { ...(cur.tower || {}), floors: nextFloors } });
            renderTowerFloorsList();
            setMsg('tw-fl-msg', `Lantai ${floorNum} dihapus dari server.`, false, true);
        } catch (err) {
            setMsg('tw-fl-msg', err.message, true);
        }
    }

    function readTowerBulkPayload() {
        const wavesVal = document.getElementById('tw-bulk-waves')?.value;
        const autoHpVal = document.getElementById('tw-bulk-auto-hp')?.value;
        return {
            towerId: selectedAdminTowerId,
            fromFloor: parseInt(document.getElementById('tw-bulk-from')?.value, 10) || 1,
            toFloor: parseInt(document.getElementById('tw-bulk-to')?.value, 10) || 10,
            patch: {
                hpMult: Number(document.getElementById('tw-bulk-hp-mult')?.value) || 1,
                atkMult: Number(document.getElementById('tw-bulk-atk-mult')?.value) || 1,
                defMult: Number(document.getElementById('tw-bulk-def-mult')?.value) || 1,
                rewardGoldDelta: parseInt(document.getElementById('tw-bulk-gold-delta')?.value, 10) || 0,
                rewardExpMult: Number(document.getElementById('tw-bulk-exp-mult')?.value) || 1,
                wavesCount: wavesVal !== '' ? parseInt(wavesVal, 10) : null,
                aiTemperament: document.getElementById('tw-bulk-temper')?.value || '__KEEP__',
                terrainOverride: document.getElementById('tw-bulk-terrain')?.value || '__KEEP__',
                autoAttackMinHpPct: autoHpVal !== '' ? parseInt(autoHpVal, 10) : null
            }
        };
    }

    async function previewTowerBulk() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const box = document.getElementById('tw-bulk-preview-box');
        try {
            const res = await workerApiFetch('/api/admin/tower/bulk-preview', { method: 'POST', body: readTowerBulkPayload() });
            if (box) {
                box.style.display = 'block';
                const sampleHtml = (res.samples || []).map(s =>
                    `<div class="mono" style="font-size:0.7rem;color:#cbd5e1;">Lt.${s.floor}: HP ${s.before.hp}→${s.after.hp} · ATK ${s.before.atk}→${s.after.atk} · Gold ${s.before.rewardGold}→${s.after.rewardGold} · Gel ${s.before.wavesCount}→${s.after.wavesCount}</div>`
                ).join('');
                box.innerHTML = `<div style="color:#67e8f9;font-weight:800;">DRY-RUN (${res.affectedCount} Lantai: Lt.${res.fromFloor}–${res.toFloor})</div>
                    <div style="font-size:0.74rem;">Total Hadiah Gold Rentang: 🪙 ${Number(res.totalGoldBefore).toLocaleString('id-ID')} &rarr; 🪙 ${Number(res.totalGoldAfter).toLocaleString('id-ID')}</div>
                    ${sampleHtml}`;
            }
        } catch (err) {
            setMsg('tw-bulk-msg', err.message, true);
        }
    }

    function downloadTowerSnapshotBackup() {
        const snap = { exportedAtWita: formatWitaNow(), tower: (cachedEcosystem && cachedEcosystem.tower) || {} };
        const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `ALTA_TOWER_SNAPSHOT_${Date.now()}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    async function executeTowerBulk() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const confirmText = String(document.getElementById('tw-bulk-confirm-input')?.value || '').trim();
        if (confirmText.toUpperCase() !== 'UBAH MENARA MASSAL') {
            return setMsg('tw-bulk-msg', 'Ketik UBAH MENARA MASSAL di kolom konfirmasi terlebih dahulu.', true);
        }
        try {
            const res = await workerApiFetch('/api/admin/tower/bulk-execute', {
                method: 'POST',
                body: { ...readTowerBulkPayload(), confirmText }
            });
            if (res && res.ecosystem) cachedEcosystem = res.ecosystem;
            document.getElementById('tw-bulk-confirm-input').value = '';
            renderTowerFloorsList();
            renderTowerAuditLogs();
            setMsg('tw-bulk-msg', `✓ ${res.auditEntry?.affectedCount || 0} lantai diperbarui massal! Snapshot: ${res.backupKey}`);
        } catch (err) {
            setMsg('tw-bulk-msg', err.message, true);
        }
    }

    function renderTowerAuditLogs() {
        const box = document.getElementById('tw-bulk-audit-list');
        if (!box) return;
        const logs = (cachedEcosystem && cachedEcosystem.tower && Array.isArray(cachedEcosystem.tower.towerAuditLogs))
            ? cachedEcosystem.tower.towerAuditLogs
            : [];
        if (!logs.length) {
            box.innerHTML = '<div class="status-text">Belum ada catatan audit perubahan massal Menara.</div>';
            return;
        }
        box.innerHTML = logs.slice(0, 8).map(l => `
            <div class="feed-card-row">
                <div class="row"><strong>🏰 ${escapeHtml(l.towerId)} Lt.${l.fromFloor}–${l.toFloor}</strong><span class="mono" style="font-size:0.68rem;color:#94a3b8;">${escapeHtml(l.witaTime || '')}</span></div>
                <div style="font-size:0.72rem;color:#cbd5e1;">${l.affectedCount} lantai · Gold ${Number(l.totalGoldBefore).toLocaleString('id-ID')}&rarr;${Number(l.totalGoldAfter).toLocaleString('id-ID')} · Snapshot: <span class="mono">${escapeHtml(l.backupKey || '-')}</span></div>
            </div>
        `).join('');
    }

    // --- 2C. KELOLA RANK & BINTANG (sec-rank) ---
    let workingRankTiers = [];

    async function refreshRankAdminScreen() {
        await Promise.all([
            ensureEcosystemLoaded(true).catch(() => null),
            ensurePlayersLoadedForTargets(false).catch(() => null)
        ]);
        const rc = (cachedEcosystem && cachedEcosystem.rankConfig) || {};
        workingRankTiers = getEcosystemTiers().map((t, idx) => ({ ...t, order: idx }));
        const gShop = document.getElementById('rk-gate-shop');
        const gTower = document.getElementById('rk-gate-tower');
        if (gShop) gShop.checked = rc.shopRankGateEnabled !== false;
        if (gTower) gTower.checked = rc.towerRankGateEnabled !== false;
        renderRankTiersList();

        const pSel = document.getElementById('rk-player-sel');
        if (pSel) {
            const prev = pSel.value;
            pSel.innerHTML = cachedPlayerRecords.length
                ? cachedPlayerRecords.map(p => `<option value="${escapeHtml(p.accountId)}">👤 ${escapeHtml(p.playerName || p.accountId)} (${escapeHtml(p.accountId)} · Rank ${escapeHtml(p.rankTier || 'F')} · ⭐ ${Number(p.rankStars) || 0})</option>`).join('')
                : '<option value="">-- Belum ada pemain terdaftar --</option>';
            if (prev && Array.from(pSel.options).some(o => o.value === prev)) pSel.value = prev;
        }
        populateRankDropdown(document.getElementById('rk-player-tier'), 'F', false);
        onRankPlayerSelectChange();
    }

    function renderRankTiersList() {
        const box = document.getElementById('rk-tiers-list');
        if (!box) return;
        box.innerHTML = workingRankTiers.map((t, i) => `
            <div class="card">
                <div class="row" style="margin-bottom:6px;">
                    <strong style="color:${escapeHtml(t.color || '#facc15')};">${escapeHtml(t.icon || '🎖️')} ${escapeHtml(t.name || t.id)} <span class="mono">(${escapeHtml(t.id)})</span></strong>
                    <span class="pill pill-cyan">Urutan #${i + 1} · ⭐ ${Number(t.starsRequired) || 0}</span>
                </div>
                <div class="row-wrap">
                    <button type="button" class="btn btn-sm" onclick="editRankTierForm(${i})">Edit</button>
                    <button type="button" class="btn btn-sm" ${i === 0 ? 'disabled' : ''} onclick="moveRankTier(${i}, -1)">↑</button>
                    <button type="button" class="btn btn-sm" ${i === workingRankTiers.length - 1 ? 'disabled' : ''} onclick="moveRankTier(${i}, 1)">↓</button>
                    <button type="button" class="btn btn-sm btn-danger" ${workingRankTiers.length <= 1 ? 'disabled' : ''} onclick="deleteRankTierLocal(${i})">Hapus</button>
                </div>
            </div>
        `).join('');
    }

    function editRankTierForm(idx) {
        const t = workingRankTiers[idx];
        if (!t) return;
        document.getElementById('rk-new-id').value = t.id || '';
        document.getElementById('rk-new-name').value = t.name || '';
        document.getElementById('rk-new-icon').value = t.icon || '🌟';
        document.getElementById('rk-new-stars').value = Number(t.starsRequired) || 0;
        document.getElementById('rk-new-color').value = t.color || '#facc15';
    }

    function moveRankTier(idx, delta) {
        const target = idx + delta;
        if (target < 0 || target >= workingRankTiers.length) return;
        const copy = workingRankTiers.slice();
        const [moved] = copy.splice(idx, 1);
        copy.splice(target, 0, moved);
        workingRankTiers = copy.map((t, i) => ({ ...t, order: i }));
        renderRankTiersList();
    }

    function deleteRankTierLocal(idx) {
        if (workingRankTiers.length <= 1) return setMsg('rk-msg', 'Minimal harus ada 1 tier Rank.', true);
        workingRankTiers.splice(idx, 1);
        workingRankTiers = workingRankTiers.map((t, i) => ({ ...t, order: i }));
        renderRankTiersList();
    }

    function addOrUpdateRankTierLocal() {
        const id = String(document.getElementById('rk-new-id')?.value || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
        if (!id) return setMsg('rk-msg', 'ID Tier Rank wajib diisi (misal SS atau SSS).', true);
        const name = String(document.getElementById('rk-new-name')?.value || '').trim() || `Rank ${id}`;
        const icon = String(document.getElementById('rk-new-icon')?.value || '🌟').trim() || '🌟';
        const starsRequired = Math.max(0, parseInt(document.getElementById('rk-new-stars')?.value, 10) || 0);
        const color = String(document.getElementById('rk-new-color')?.value || '#f43f5e').trim();

        const idx = workingRankTiers.findIndex(t => String(t.id || '').toUpperCase() === id);
        if (idx >= 0) {
            workingRankTiers[idx] = { ...workingRankTiers[idx], id, name, icon, starsRequired, color };
        } else {
            workingRankTiers.push({ id, name, icon, starsRequired, color, order: workingRankTiers.length });
        }
        workingRankTiers = workingRankTiers.map((t, i) => ({ ...t, order: i }));
        renderRankTiersList();
        populateRankDropdown(document.getElementById('rk-player-tier'), id, false);
        setMsg('rk-msg', `Tier ${id} ditambahkan ke daftar kerja. Klik "💾 Terbitkan Konfigurasi Rank" untuk menyimpan ke server.`, false, true);
    }

    async function saveRankConfigToServer() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        if (!workingRankTiers.length) return setMsg('rk-msg', 'Daftar tier Rank tidak boleh kosong.', true);
        try {
            await saveEcosystemPatch({
                rankConfig: {
                    tiers: workingRankTiers.map((t, i) => ({ ...t, order: i })),
                    allowDynamicTiersAboveS: true,
                    shopRankGateEnabled: Boolean(document.getElementById('rk-gate-shop')?.checked),
                    towerRankGateEnabled: Boolean(document.getElementById('rk-gate-tower')?.checked)
                }
            });
            populateRankDropdown(document.getElementById('rk-player-tier'), document.getElementById('rk-player-tier')?.value || 'F', false);
            setMsg('rk-msg', '🎖️ Konfigurasi Rank & Gerbang Toko/Menara berhasil diterbitkan live!');
        } catch (err) {
            setMsg('rk-msg', err.message, true);
        }
    }

    function onRankPlayerSelectChange() {
        const accId = document.getElementById('rk-player-sel')?.value || '';
        const p = cachedPlayerRecords.find(x => x.accountId === accId);
        if (!p) return;
        const tierEl = document.getElementById('rk-player-tier');
        const starEl = document.getElementById('rk-player-stars');
        if (tierEl) tierEl.value = String(p.rankTier || 'F').toUpperCase();
        if (starEl) starEl.value = String(Math.max(0, parseInt(p.rankStars, 10) || 0));
    }

    function adjustRankPlayerStars(delta) {
        const starEl = document.getElementById('rk-player-stars');
        if (!starEl) return;
        starEl.value = String(Math.max(0, (parseInt(starEl.value, 10) || 0) + delta));
    }

    async function saveManualPlayerRank() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const accId = String(document.getElementById('rk-player-sel')?.value || '').trim().toUpperCase();
        if (!accId) return setMsg('rk-player-msg', 'Pilih akun pemain terlebih dahulu.', true);
        const rankTier = String(document.getElementById('rk-player-tier')?.value || 'F').trim().toUpperCase();
        const rankStars = Math.max(0, parseInt(document.getElementById('rk-player-stars')?.value, 10) || 0);
        try {
            const doc = (await workerKvGet(`player:${accId}`).catch(() => null)) || { accountId: accId, saveData: { player: {} } };
            const sd = (doc.saveData && typeof doc.saveData === 'object') ? doc.saveData : { player: {} };
            if (!sd.player || typeof sd.player !== 'object') sd.player = {};
            doc.rankTier = rankTier;
            doc.rankStars = rankStars;
            sd.player.rankTier = rankTier;
            sd.player.rankStars = rankStars;
            doc.saveData = sd;
            doc.updatedAt = Date.now();
            await workerKvSet(`player:${accId}`, doc);
            const rec = cachedPlayerRecords.find(p => p.accountId === accId);
            if (rec) { rec.rankTier = rankTier; rec.rankStars = rankStars; }
            setMsg('rk-player-msg', `✓ Rank ${accId} diperbarui menjadi ${rankTier} (⭐ ${rankStars})!`);
        } catch (err) {
            setMsg('rk-player-msg', err.message, true);
        }
    }

    // --- 2D. KELOLA KUIS 1-ARAH (sec-quiz) ---
    async function refreshQuizAdminScreen() {
        await ensureEcosystemLoaded(true).catch(() => null);
        renderQuizLevelsList();
    }

    function renderQuizLevelsList() {
        const box = document.getElementById('qz-levels-list');
        if (!box) return;
        const live = ((cachedEcosystem && cachedEcosystem.quiz && Array.isArray(cachedEcosystem.quiz.levels)) ? cachedEcosystem.quiz.levels : [])
            .map(q => ({ ...q, _draft: false }));
        const drafts = readLocalDrafts(QUIZ_DRAFTS_KEY).map(q => ({ ...q, _draft: true }));
        const all = drafts.concat(live).sort((a, b) => (Number(a.level) || 0) - (Number(b.level) || 0));
        if (!all.length) {
            box.innerHTML = '<div class="card status-text">Belum ada soal kuis berlevel. Tambahkan level 1, 2, 3... melalui form di atas.</div>';
            return;
        }
        const ok = isAuthorized();
        box.innerHTML = all.map(q => {
            const lv = Number(q.level) || 1;
            const opts = Array.isArray(q.options) ? q.options : [];
            const corrIdx = Math.max(0, Math.min(3, parseInt(q.correctIndex, 10) || 0));
            const letters = ['A', 'B', 'C', 'D'];
            return `
                <div class="card">
                    <div class="row" style="margin-bottom:5px;">
                        <strong>Level ${lv} · ${escapeHtml(q.id || `QZ_${lv}`)}</strong>
                        <span class="pill ${q._draft ? 'pill-cyan' : 'pill-ok'}">${q._draft ? 'DRAFT' : 'LIVE'}</span>
                    </div>
                    <div style="font-size:0.84rem;font-weight:700;color:#e2e8f0;margin-bottom:5px;">${escapeHtml(q.question || '-')}</div>
                    <div class="mono status-text" style="background:none;border:none;padding:0;margin-bottom:8px;">
                        Benar: ${letters[corrIdx]} (${escapeHtml(opts[corrIdx] || '-')}) · 🪙 ${Number(q.rewardGold) || 0} · ✨ ${Number(q.rewardExp) || 0} EXP · ⭐ ${Number(q.starReward) || 0}
                    </div>
                    <div class="row-wrap">
                        <button type="button" class="btn btn-sm" onclick="editQuizLevel(${lv}, ${q._draft ? 'true' : 'false'})">Edit</button>
                        ${q._draft ? `<button type="button" class="btn btn-sm btn-primary" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="publishQuizDraft(${lv})">🚀 Live</button>` : ''}
                        <button type="button" class="btn btn-sm btn-danger" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="deleteQuizLevel(${lv}, ${q._draft ? 'true' : 'false'})">Hapus</button>
                    </div>
                </div>
            `;
        }).join('');
    }

    function editQuizLevel(lv, isDraft) {
        const src = isDraft
            ? readLocalDrafts(QUIZ_DRAFTS_KEY)
            : ((cachedEcosystem && cachedEcosystem.quiz && cachedEcosystem.quiz.levels) || []);
        const q = src.find(x => Number(x.level) === Number(lv));
        if (!q) return;
        document.getElementById('qz-level').value = Number(q.level) || 1;
        document.getElementById('qz-id').value = q.id || '';
        document.getElementById('qz-question').value = q.question || '';
        const opts = Array.isArray(q.options) ? q.options : ['', '', '', ''];
        for (let i = 0; i < 4; i++) {
            const el = document.getElementById(`qz-opt-${i}`);
            if (el) el.value = opts[i] || '';
        }
        document.getElementById('qz-correct').value = String(Math.max(0, Math.min(3, parseInt(q.correctIndex, 10) || 0)));
        document.getElementById('qz-gold').value = Number(q.rewardGold) || 0;
        document.getElementById('qz-exp').value = Number(q.rewardExp) || 0;
        document.getElementById('qz-stars').value = Number(q.starReward) || 0;
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    async function saveQuizLevelItem(isDraft = false) {
        const level = Math.max(1, parseInt(document.getElementById('qz-level')?.value, 10) || 1);
        const id = String(document.getElementById('qz-id')?.value || '').trim().toUpperCase() || `QZ_${String(level).padStart(2, '0')}`;
        const question = String(document.getElementById('qz-question')?.value || '').trim();
        if (!question) return setMsg('qz-msg', 'Pertanyaan kuis wajib diisi.', true);
        const options = [0, 1, 2, 3].map(i => String(document.getElementById(`qz-opt-${i}`)?.value || '').trim() || `Pilihan ${i + 1}`);
        const item = {
            id,
            level,
            question,
            options,
            correctIndex: Math.max(0, Math.min(3, parseInt(document.getElementById('qz-correct')?.value, 10) || 0)),
            rewardGold: Math.max(0, Math.floor(Number(document.getElementById('qz-gold')?.value) || 0)),
            rewardExp: Math.max(0, Math.floor(Number(document.getElementById('qz-exp')?.value) || 0)),
            starReward: Math.max(0, Math.floor(Number(document.getElementById('qz-stars')?.value) || 0)),
            updatedAt: Date.now()
        };
        if (isDraft) {
            const drafts = readLocalDrafts(QUIZ_DRAFTS_KEY).filter(x => Number(x.level) !== level);
            drafts.push(item);
            writeLocalDrafts(QUIZ_DRAFTS_KEY, drafts);
            renderQuizLevelsList();
            return setMsg('qz-msg', `📝 Draft Kuis Level ${level} disimpan lokal.`, false, true);
        }
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            const cur = await ensureEcosystemLoaded(true);
            const curLevels = (cur.quiz && Array.isArray(cur.quiz.levels)) ? cur.quiz.levels : [];
            const nextLevels = curLevels.filter(x => Number(x.level) !== level).concat([item])
                .sort((a, b) => (Number(a.level) || 0) - (Number(b.level) || 0));
            await saveEcosystemPatch({ quiz: { oneWayMode: true, levels: nextLevels } });
            writeLocalDrafts(QUIZ_DRAFTS_KEY, readLocalDrafts(QUIZ_DRAFTS_KEY).filter(x => Number(x.level) !== level));
            renderQuizLevelsList();
            setMsg('qz-msg', `🧠 Kuis Level ${level} berhasil diterbitkan live!`);
        } catch (err) {
            setMsg('qz-msg', err.message, true);
        }
    }

    async function publishQuizDraft(lv) {
        editQuizLevel(lv, true);
        await saveQuizLevelItem(false);
    }

    async function deleteQuizLevel(lv, isDraft) {
        if (isDraft) {
            writeLocalDrafts(QUIZ_DRAFTS_KEY, readLocalDrafts(QUIZ_DRAFTS_KEY).filter(x => Number(x.level) !== Number(lv)));
            renderQuizLevelsList();
            return;
        }
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            const cur = await ensureEcosystemLoaded(true);
            const nextLevels = ((cur.quiz && cur.quiz.levels) || []).filter(x => Number(x.level) !== Number(lv));
            await saveEcosystemPatch({ quiz: { oneWayMode: true, levels: nextLevels } });
            renderQuizLevelsList();
            setMsg('qz-msg', `Kuis Level ${lv} dihapus.`, false, true);
        } catch (err) {
            setMsg('qz-msg', err.message, true);
        }
    }

    async function resetAllPlayersQuizProgress() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        if (!window.confirm('Reset progres level kuis seluruh pemain kembali ke Level 1?')) return;
        try {
            const keys = await workerKvList('player:');
            let done = 0;
            await runPool(keys, 6, async (k) => {
                const doc = await workerKvGet(k).catch(() => null);
                if (!doc || typeof doc !== 'object') return;
                doc.quizCurrentLevel = 1;
                doc.solvedQuizIds = [];
                if (doc.saveData && doc.saveData.player) {
                    doc.saveData.player.quizCurrentLevel = 1;
                }
                doc.updatedAt = Date.now();
                await workerKvSet(k, doc);
                done++;
            });
            setMsg('qz-msg', `🔄 Progres kuis ${done} akun berhasil di-reset ke Level 1!`);
        } catch (err) {
            setMsg('qz-msg', err.message, true);
        }
    }

    // --- 2E. KUNCI BUG v2, AUTO-HEAL & BUG AI (.TXT v2) ---
    function formatSingleBugTextV2(l) {
        if (!l || typeof l !== 'object') return 'Data bug kosong.';
        const snap = l.diagSnapshot && typeof l.diagSnapshot === 'object' ? l.diagSnapshot : {};
        const rLogs = Array.isArray(l.recentLogs) ? l.recentLogs : [];
        const lines = [
            '====================================================',
            `SISTEM ALTA · LAPORAN BUG AI v2 (${l.id || '-'})`,
            `Status      : ${String(l.status || 'open').toUpperCase()} (Duplikat: x${Math.max(1, Number(l.count) || 1)})`,
            `Kategori    : ${l.category || 'bug'} | Severity: ${l.severity || 'medium'}`,
            `Akun        : ${l.accountId || '-'}`,
            `Waktu WITA  : ${l.lastWitaTime || l.witaTime || '-'}`,
            `UI Version  : ${snap.uiVersion || '-'} | Chain: ${snap.chainProtocol || 'ALTA_CHAIN_V17'} | Hash: ${snap.hashStatus || '-'}`,
            `User-Agent  : ${l.userAgent || snap.userAgent || '-'}`,
            `Pesan       : ${l.message || '-'}`,
            snap.auditDiff ? `Audit Diff  : ${snap.auditDiff}` : '',
            '',
            `LOG TERAKHIR GAME (${rLogs.length}):`
        ].filter(Boolean);
        rLogs.slice(-20).forEach((entry, idx) => {
            lines.push(`  ${idx + 1}. ${typeof entry === 'string' ? entry : JSON.stringify(entry)}`);
        });
        return lines.join('\n');
    }

    function renderFilteredBugReports() {
        const box = document.getElementById('bugs-reports-list');
        if (!box) return;
        const ok = isAuthorized();
        const logs = Array.isArray(cachedBugReports.logs) ? cachedBugReports.logs : [];
        const statusFilter = String(document.getElementById('bug-filter-status')?.value || 'ALL');
        const catFilter = String(document.getElementById('bug-filter-cat')?.value || 'ALL');

        const catSel = document.getElementById('bug-filter-cat');
        if (catSel) {
            const cur = catSel.value || 'ALL';
            const cats = Array.from(new Set(logs.map(l => String((l && l.category) || 'bug')))).sort();
            catSel.innerHTML = '<option value="ALL">Semua Kategori</option>' + cats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
            catSel.value = cats.includes(cur) ? cur : 'ALL';
        }

        const filteredLogs = logs.filter(l => {
            if (!l) return false;
            if (statusFilter !== 'ALL' && String(l.status || 'open') !== statusFilter) return false;
            if (catFilter !== 'ALL' && String(l.category || 'bug') !== catFilter) return false;
            return true;
        });

        const flagged = cachedPlayerRecords.filter(p => p && p.cheatFlagged);
        let html = '';
        if (flagged.length && (statusFilter === 'ALL' || statusFilter === 'open')) {
            html += flagged.map(p => {
                const aid = escapeHtml(p.accountId);
                return `
                    <div class="card" style="border-color:rgba(244,63,94,0.45);">
                        <div class="row" style="margin-bottom:4px;">
                            <strong style="color:#fda4af;">🚨 Akun Terindikasi Cheat: ${escapeHtml(p.playerName || aid)}</strong>
                            <span class="pill pill-err">CHEAT FLAGGED</span>
                        </div>
                        <div class="mono status-text" style="background:none;border:none;padding:0;margin-bottom:8px;">${aid} · Alasan: ${escapeHtml(p.cheatReason || 'Anomali Gold')}</div>
                        <div class="row-wrap">
                            <button type="button" class="btn btn-sm btn-emerald" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="healSingleBugOrAccount('', '${aid}')">🔧 Auto-Heal Akun</button>
                            <button type="button" class="btn btn-sm btn-danger" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="punishCheatPlayer('${aid}', 'BUG_SCREEN_PUNISH')">🔥 Hancurkan Gold Asli</button>
                        </div>
                    </div>
                `;
            }).join('');
        }
        if (filteredLogs.length) {
            html += filteredLogs.slice(0, 60).map(l => {
                const bid = escapeHtml(l.id || '');
                const aid = escapeHtml(l.accountId || '');
                const cnt = Math.max(1, parseInt(l.count, 10) || 1);
                const resolved = l.status === 'resolved' || l.status === 'auto_healed';
                const snap = l.diagSnapshot && typeof l.diagSnapshot === 'object' ? l.diagSnapshot : null;
                const uaLine = l.userAgent ? `<div class="mono" style="font-size:0.68rem;color:#94a3b8;margin-bottom:4px;">UA: ${escapeHtml(String(l.userAgent).slice(0, 96))}</div>` : '';
                const snapLine = snap ? `<div class="mono" style="font-size:0.68rem;color:#67e8f9;margin-bottom:4px;">UI: ${escapeHtml(snap.uiVersion || '-')} · Chain: ${escapeHtml(snap.chainProtocol || '-')} · Hash: ${escapeHtml(snap.hashStatus || '-')}</div>` : '';
                return `
                    <div class="card">
                        <div class="row" style="margin-bottom:4px;">
                            <strong>${escapeHtml(l.category || 'bug')} <span class="pill pill-cyan mono">x${cnt}</span></strong>
                            <span class="pill ${resolved ? 'pill-ok' : 'pill-err'}">${escapeHtml(String(l.status || 'open').toUpperCase())}</span>
                        </div>
                        <div class="status-text" style="background:none;border:none;padding:0;margin-bottom:4px;">${escapeHtml(l.message || '-')}</div>
                        ${snapLine}${uaLine}
                        <div style="font-size:0.68rem;color:#94a3b8;margin-bottom:6px;">${aid ? aid + ' · ' : ''}${escapeHtml(l.lastWitaTime || l.witaTime || '-')}</div>
                        <div class="row-wrap">
                            <button type="button" class="btn btn-sm" onclick="copySingleBugReport('${bid}')">📋 Salin 1 Bug</button>
                            ${aid ? `<button type="button" class="btn btn-sm btn-cyan" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="healSingleBugOrAccount('${bid}', '${aid}')">🔧 Heal ${aid}</button>` : ''}
                            ${!resolved ? `<button type="button" class="btn btn-sm btn-emerald" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="healSingleBugOrAccount('${bid}', '')">✅ Tandai Selesai</button>` : ''}
                        </div>
                    </div>
                `;
            }).join('');
        }
        const ah = Array.isArray(cachedBugReports.autoHealHistory) ? cachedBugReports.autoHealHistory : [];
        if (ah.length && (statusFilter === 'ALL' || statusFilter === 'auto_healed')) {
            html += `
                <div class="card">
                    <strong style="color:#6ee7b7;font-size:0.86rem;">🩹 Riwayat Auto-Heal Terakhir (${ah.length})</strong>
                    <div style="margin-top:6px;">
                        ${ah.slice(0, 12).map(h => `<div class="mono" style="font-size:0.7rem;color:#cbd5e1;padding:4px 0;border-bottom:1px solid rgba(148,163,184,0.12);">${escapeHtml(h.accountId || '-')} · ${escapeHtml((h.actions || []).join(', '))} · ${escapeHtml(h.witaTime || '-')}</div>`).join('')}
                    </div>
                </div>
            `;
        }
        box.innerHTML = html || '<div class="card status-text">Tidak ada laporan bug sesuai filter saat ini.</div>';
    }

    async function copySingleBugReport(bugId) {
        const logs = Array.isArray(cachedBugReports.logs) ? cachedBugReports.logs : [];
        const entry = logs.find(l => l && String(l.id) === String(bugId));
        if (!entry) return setMsg('bugs-msg', 'Entri bug tidak ditemukan.', true);
        const txt = formatSingleBugTextV2(entry);
        try {
            await navigator.clipboard.writeText(txt);
            setMsg('bugs-msg', `📋 Laporan bug ${bugId} (v2 + 20 log) disalin ke clipboard!`, false, true);
        } catch {
            setMsg('bugs-msg', 'Gagal menyalin otomatis. Gunakan Download Semua v2 .txt.', true);
        }
    }

    async function mergeDuplicateBugsAdmin() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            const res = await workerApiFetch('/api/bugs/merge-duplicates', { method: 'POST', body: {} });
            if (res && res.bugReports) cachedBugReports = res.bugReports;
            setMsg('bugs-msg', `🧩 ${res.mergedCount || 0} entri bug duplikat digabungkan menjadi hitungan xN.`);
            renderFilteredBugReports();
            updateGlobalEconomyIndicators();
        } catch (err) {
            setMsg('bugs-msg', err.message, true);
        }
    }

    async function clearResolvedBugsAdmin() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            const res = await workerApiFetch('/api/bugs/clear-resolved', { method: 'POST', body: {} });
            if (res && res.bugReports) cachedBugReports = res.bugReports;
            setMsg('bugs-msg', `🧹 ${res.clearedCount || 0} laporan bug yang sudah selesai dibersihkan.`);
            renderFilteredBugReports();
            updateGlobalEconomyIndicators();
        } catch (err) {
            setMsg('bugs-msg', err.message, true);
        }
    }

    async function refreshBugsScreen() {
        try {
            const res = await workerApiFetch('/api/bugs/list', { method: 'GET' });
            if (res && res.bugReports) cachedBugReports = res.bugReports;
        } catch (_) {}
        const lastAt = Number(cachedBugReports.lastScanAt) || 0;
        const pill = document.getElementById('bugs-last-scan-pill');
        const sumEl = document.getElementById('bugs-scan-summary');
        if (pill) {
            pill.textContent = lastAt ? formatWitaDateTime(lastAt) : 'BELUM DIPINDAI';
            pill.className = `pill ${lastAt ? 'pill-ok' : 'pill-warn'}`;
        }
        if (sumEl && cachedBugReports.lastScanSummary) {
            const s = cachedBugReports.lastScanSummary;
            sumEl.textContent = `Terakhir dipindai: ${s.scannedAccounts || 0} akun · ${s.healedAccounts || 0} diperbaiki · Kas ${s.economyAuditOk ? 'SEIMBANG' : 'SELISIH ' + s.economyDiscrepancy} · Hash ${s.hashMatch || '-'}.`;
        }
        renderFilteredBugReports();
        updateGlobalEconomyIndicators();
    }

    async function runServerBugScan() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            const res = await workerApiFetch('/api/bugs/scan', { method: 'POST', body: {} });
            if (res && res.bugReports) cachedBugReports = res.bugReports;
            if (res && res.economyAudit) cachedEconomyAudit = res.economyAudit;
            setMsg('bugs-msg', `✓ Pemindaian & Auto-Heal v15.0.0 selesai: ${res.scannedAccounts || 0} akun diperiksa, ${res.healedCount || 0} dinormalisasi!`);
            await refreshBugsScreen();
        } catch (err) {
            setMsg('bugs-msg', err.message, true);
        }
    }

    async function healSingleBugOrAccount(bugId, accountId) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            const res = await workerApiFetch('/api/bugs/heal', {
                method: 'POST',
                body: { bugId, accountId }
            });
            if (res && res.bugReports) cachedBugReports = res.bugReports;
            setMsg('bugs-msg', accountId ? `🔧 Akun ${accountId} berhasil di-heal.` : '✅ Laporan bug ditandai selesai.', false, true);
            await refreshBugsScreen();
        } catch (err) {
            setMsg('bugs-msg', err.message, true);
        }
    }

    async function punishCheatPlayer(accountId, reason = 'ADMIN_CHEAT_PUNISH') {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        if (!window.confirm(`HANCURKAN GOLD ASLI?\n\nAkun ${accountId} akan kehilangan 100% Gold asli (dipindahkan ke catatan Gold Musnah untuk audit kas internal) dan ditandai anti-cheat.`)) return;
        try {
            const res = await workerApiFetch('/api/economy/punish', {
                method: 'POST',
                body: { accountId, reason }
            });
            if (res && res.vault) cachedEconomyVault = res.vault;
            await syncAdminBootstrap({ silent: true });
            if (document.getElementById('sec-bugs')?.classList.contains('active')) await refreshBugsScreen();
            if (document.getElementById('sec-player-keys')?.classList.contains('active')) {
                await refreshPlayerKeys();
                if (String(document.getElementById('pr-acc-id')?.value || '').toUpperCase() === accountId) {
                    await loadPlayerForRecovery(accountId);
                }
            }
            broadcastAltaSync('PLAYER_PUNISHED', { accountId });
            setMsg('pk-msg', `🔥 Gold asli akun ${accountId} (${Number(res.destroyedRealGold || 0).toLocaleString('id-ID')} Gold) telah dimusnahkan permanen!`);
        } catch (err) {
            setMsg('pk-msg', err.message, true);
        }
    }

    async function runBugAiAnalysis(silent = false) {
        const pre = document.getElementById('bug-ai-report-pre');
        if (!pre) return;
        if (!silent && isAuthorized()) {
            await syncAdminBootstrap({ silent: true }).catch(() => {});
        }
        const vault = cachedEconomyVault || {};
        const audit = cachedEconomyAudit || {};
        const eco = cachedEcosystem || {};
        const logs = Array.isArray(cachedBugReports && cachedBugReports.logs) ? cachedBugReports.logs : [];
        const lines = [
            '====================================================',
            'SISTEM ALTA · BUG AI DIAGNOSTIC & AUDIT REPORT v2',
            `Waktu Analisis : ${typeof formatWitaDateTime === 'function' ? formatWitaDateTime(Date.now()) : new Date().toLocaleString('id-ID')}`,
            `Versi Game     : ${eco.gameVersion || '15.0.0'} (Season ${eco.season?.number || 1} / Epoch ${eco.seasonEpoch || 1})`,
            `Chain Protocol : ALTA_CHAIN_V17 (kompatibel v16/v15)`,
            '====================================================',
            '',
            '[1] AUDIT 8-KANTONG KAS & HASH INTEGRITAS',
            `- Brankas Admin      : ${Number(vault.adminVaultGold || 0).toLocaleString('id-ID')} Gold`,
            `- Kas Menara         : ${Number(vault.towerPoolGold || 0).toLocaleString('id-ID')} Gold`,
            `- Kas Kuis           : ${Number(audit.quizPoolGold ?? vault.quizPoolGold ?? 0).toLocaleString('id-ID')} Gold`,
            `- Gold Pemain        : ${Number(audit.totalPlayerGold || 0).toLocaleString('id-ID')} Gold`,
            `- Gold Musnah        : ${Number(vault.destroyedGold || 0).toLocaleString('id-ID')} Gold`,
            `- Klaim Tertunda     : ${Number(audit.pendingClaimsGold ?? vault.pendingClaimsGold ?? 0).toLocaleString('id-ID')} Gold`,
            `- Escrow PvP/Arena   : ${Number(audit.totalPvpEscrowGold || 0).toLocaleString('id-ID')} Gold`,
            `- Arsip Rekonsiliasi : ${Number(audit.reconciliationArchiveGold ?? vault.reconciliationArchiveGold ?? 0).toLocaleString('id-ID')} Gold`,
            `- Status Audit       : ${audit.auditError ? audit.auditError : (audit.auditOk === false ? 'SELISIH ' + audit.discrepancy : 'SEIMBANG')}`,
            `- Hash Match         : ${audit.hashMatch || '-'} (recorded=${audit.recordedHash || '-'} | computed=${audit.computedHash || '-'})`,
            ...(Array.isArray(audit.diffFields) && audit.diffFields.length ? [`- Diff Fields        : ${audit.diffFields.join('; ')}`] : []),
            '',
            '[2] TEMUAN ANOMALI & RISIKO OPERASIONAL'
        ];
        const warnings = [];
        if (audit.auditError === 'ERROR_LOAD_LEDGER') {
            const missInfo = (audit.loadedPlayers !== undefined && audit.expectedPlayers !== undefined)
                ? ` [termuat: ${audit.loadedPlayers}/${audit.expectedPlayers}, gagal baca: ${audit.missingPlayerReads || 0}]`
                : '';
            const reasonInfo = (Array.isArray(audit.failedReasons) && audit.failedReasons.length)
                ? ` — ${audit.failedReasons.slice(0, 2).join(' | ')}`
                : '';
            warnings.push(`- [KRITIS] ERROR_LOAD_LEDGER terdeteksi saat audit pemain${missInfo}${reasonInfo}.`);
        }
        if ((Number(vault.towerPoolGold) || 0) <= 0) warnings.push('- [KRITIS] Kas Menara kosong (0 Gold). Pemain hanya menerima EXP & Bintang.');
        const stockTotal = Object.values(vault.shopStock || {}).reduce((a, b) => a + Math.max(0, Number(b) || 0), 0);
        if (stockTotal <= 0) warnings.push('- [PERINGATAN] Semua stok Toko bernilai 0. Segera restok di layar Toko.');
        if (!audit.auditError && Number(audit.discrepancy || 0) !== 0) warnings.push(`- [KRITIS] Audit kas 8-kantong selisih ${audit.discrepancy} Gold!`);
        if (audit.hashMatch === 'MISMATCH') warnings.push('- [PERINGATAN] Hash ledger tercatat MISMATCH terhadap computedHash — lakukan Rekonsiliasi.');
        const cheaters = cachedPlayerRecords.filter(p => p && p.cheatFlagged);
        if (cheaters.length) warnings.push(`- [KEAMANAN] ${cheaters.length} akun ditandai anti-cheat (${cheaters.map(c => c.accountId).join(', ')}).`);
        const openLogs = logs.filter(l => l && l.status === 'open');
        if (openLogs.length) warnings.push(`- [BUG OPEN] Terdapat ${openLogs.length} laporan bug belum diselesaikan.`);
        if (!warnings.length) warnings.push('- Tidak ada anomali kritis ditemukan. Seluruh subsistem berjalan normal.');

        lines.push(...warnings, '', `[3] DAFTAR DETAIL BUG AI v2 (${logs.length} ENTRI)`);
        if (logs.length) {
            logs.slice(0, 40).forEach((l) => {
                lines.push('', formatSingleBugTextV2(l));
            });
        } else {
            lines.push('- Kosong.');
        }
        pre.textContent = lines.join('\n');
        if (!silent) setMsg('bug-ai-msg', '⚡ Analisis Bug AI v2 selesai diperbarui.', false, true);
    }

    function downloadBugAiTxtReport() {
        const pre = document.getElementById('bug-ai-report-pre');
        const txt = (pre && pre.textContent) || 'Laporan Bug AI v2 kosong.';
        const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `ALTA_BUG_AI_v2_${new Date().toISOString().slice(0, 10)}.txt`;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 300);
        setMsg('bug-ai-msg', '📥 File laporan v2 .TXT diunduh.', false, true);
    }

    async function copyBugAiReport() {
        const txt = document.getElementById('bug-ai-report-pre')?.textContent || '';
        try {
            await navigator.clipboard.writeText(txt);
            setMsg('bug-ai-msg', '📋 Laporan Bug AI v2 disalin ke clipboard.', false, true);
        } catch {
            setMsg('bug-ai-msg', 'Gagal menyalin laporan otomatis.', true);
        }
    }

    // --- 2F. ATURAN DUNIA VISUAL BUILDER & INTEGRITAS SHA-256 (sec-world-rules) ---
    let wrState = { jobs: [], titles: [], buffs: {}, origRates: { expMultiplier: 1, dropMultiplier: 1, goldEventBonus: 0 } };

    function renderWorldRulesLists() {
        const jBox = document.getElementById('wr-jobs-list');
        const tBox = document.getElementById('wr-titles-list');
        const bBox = document.getElementById('wr-buffs-list');
        const jCnt = document.getElementById('wr-jobs-count');
        const tCnt = document.getElementById('wr-titles-count');
        const bCnt = document.getElementById('wr-buffs-count');
        if (jCnt) jCnt.textContent = `${wrState.jobs.length} Job`;
        if (tCnt) tCnt.textContent = `${wrState.titles.length} Gelar`;
        const buffKeys = Object.keys(wrState.buffs || {});
        if (bCnt) bCnt.textContent = `${buffKeys.length} Buff`;

        if (jBox) {
            jBox.innerHTML = wrState.jobs.length
                ? wrState.jobs.map((j, idx) => `
                    <div class="feed-card-row" style="border-left-color:#38bdf8;">
                        <div class="row"><strong style="font-size:0.78rem;color:#f8fafc;">${escapeHtml(j.name || j.id)}</strong><span class="mono" style="font-size:0.68rem;color:#67e8f9;">${escapeHtml(j.role || '')}</span></div>
                        <div style="font-size:0.7rem;color:#94a3b8;">${escapeHtml(j.passiveDesc || '-')}</div>
                        <div class="ticket-actions-bar">
                            <button type="button" class="ticket-action-btn" onclick="wrState.jobs.splice(${idx},1);renderWorldRulesLists();">Hapus</button>
                        </div>
                    </div>
                `).join('')
                : '<div class="status-text" style="font-size:0.72rem;">Belum ada Job kustom.</div>';
        }
        if (tBox) {
            tBox.innerHTML = wrState.titles.length
                ? wrState.titles.map((t, idx) => {
                    const stStr = Object.entries(t.stats || {}).filter(([, v]) => Number(v) > 0).map(([k, v]) => `+${v} ${k.toUpperCase()}`).join(' · ');
                    return `
                        <div class="feed-card-row" style="border-left-color:#facc15;">
                            <div class="row"><strong style="font-size:0.78rem;color:#fde047;">${escapeHtml(t.name)}</strong><span class="mono" style="font-size:0.68rem;color:#94a3b8;">${escapeHtml(t.id)}</span></div>
                            <div style="font-size:0.7rem;color:#cbd5e1;">${escapeHtml(t.desc || '')} ${stStr ? `<span class="badge-buff">${escapeHtml(stStr)}</span>` : ''}</div>
                            <div class="ticket-actions-bar">
                                <button type="button" class="ticket-action-btn" onclick="wrState.titles.splice(${idx},1);renderWorldRulesLists();">Hapus</button>
                            </div>
                        </div>
                    `;
                }).join('')
                : '<div class="status-text" style="font-size:0.72rem;">Belum ada Gelar kustom.</div>';
        }
        if (bBox) {
            bBox.innerHTML = buffKeys.length
                ? buffKeys.map(k => {
                    const b = wrState.buffs[k] || {};
                    const v = Number(b.value) || 0;
                    const badge = v >= 0 ? renderBuffNerfBadge('BUFF', `+${v}%`) : renderBuffNerfBadge('NERFF', `${v}%`);
                    return `
                        <div class="feed-card-row" style="border-left-color:#a78bfa;">
                            <div class="row"><strong style="font-size:0.78rem;color:#f8fafc;">${escapeHtml(b.name || k)}</strong>${badge}</div>
                            <div style="font-size:0.7rem;color:#94a3b8;">Target: ${escapeHtml(String(b.stat || 'all_stats').toUpperCase())} · Durasi: ${Number(b.durationSec) || 300}s · ${escapeHtml(b.desc || '')}</div>
                            <div class="ticket-actions-bar">
                                <button type="button" class="ticket-action-btn" onclick="delete wrState.buffs['${escapeHtml(k)}'];renderWorldRulesLists();">Hapus</button>
                            </div>
                        </div>
                    `;
                }).join('')
                : '<div class="status-text" style="font-size:0.72rem;">Belum ada Buff global kustom.</div>';
        }
        renderWorldRulesDiffPreview();
    }

    function renderWorldRulesDiffPreview() {
        const box = document.getElementById('wr-diff-preview');
        if (!box) return;
        const expNow = Number(document.getElementById('wr-exp-mult')?.value) || 1;
        const dropNow = Number(document.getElementById('wr-drop-mult')?.value) || 1;
        const goldNow = Number(document.getElementById('wr-gold-bonus')?.value) || 0;
        const orig = wrState.origRates || { expMultiplier: 1, dropMultiplier: 1, goldEventBonus: 0 };
        const items = [
            { label: 'EXP Rate', oldV: orig.expMultiplier, newV: expNow, suffix: 'x' },
            { label: 'Drop Rate', oldV: orig.dropMultiplier, newV: dropNow, suffix: 'x' },
            { label: 'Gold Bonus', oldV: orig.goldEventBonus, newV: goldNow, suffix: '%' }
        ];
        const diffs = items.map(it => {
            if (it.newV === it.oldV) return `<span style="color:#94a3b8;">${it.label}: ${it.newV}${it.suffix}</span>`;
            const c = classifyBuffNerfChange(it.oldV, it.newV);
            return `${it.label}: ${renderBuffNerfBadge(c.trend, c.pctText)} (${it.oldV}${it.suffix} → ${it.newV}${it.suffix})`;
        });
        box.innerHTML = `<div style="font-size:0.72rem;color:#cbd5e1;"><strong>Preview Keseimbangan:</strong> ${diffs.join(' · ')}</div>`;
    }

    function addVisualWorldJob() {
        const name = String(document.getElementById('wr-job-name')?.value || '').trim();
        if (!name) return setMsg('wr-msg', 'Nama Job wajib diisi.', true);
        if (['Hero', 'Raja Iblis', 'Saint'].includes(name)) return setMsg('wr-msg', 'Nama Job Tunggal Canon tidak boleh ditimpa.', true);
        const obj = {
            id: name,
            name,
            role: String(document.getElementById('wr-job-role')?.value || 'Job Kustom ALTA').trim(),
            passiveDesc: String(document.getElementById('wr-job-passive')?.value || '').trim(),
            base: {
                atk: Number(document.getElementById('wr-job-batk')?.value) || 12,
                def: Number(document.getElementById('wr-job-bdef')?.value) || 10,
                agi: Number(document.getElementById('wr-job-bagi')?.value) || 12,
                int: Number(document.getElementById('wr-job-bint')?.value) || 14,
                vit: Number(document.getElementById('wr-job-bvit')?.value) || 11,
                luk: Number(document.getElementById('wr-job-bluk')?.value) || 10
            },
            growth: {
                atk: Number(document.getElementById('wr-job-gatk')?.value) || 2,
                def: Number(document.getElementById('wr-job-gdef')?.value) || 2,
                agi: Number(document.getElementById('wr-job-gagi')?.value) || 2,
                int: Number(document.getElementById('wr-job-gint')?.value) || 2,
                vit: Number(document.getElementById('wr-job-gvit')?.value) || 2,
                luk: Number(document.getElementById('wr-job-gluk')?.value) || 2
            }
        };
        const idx = wrState.jobs.findIndex(j => j.name === name);
        if (idx >= 0) wrState.jobs[idx] = obj;
        else wrState.jobs.push(obj);
        renderWorldRulesLists();
        setMsg('wr-msg', `Job "${name}" masuk ke daftar (tekan Terbitkan Aturan Dunia untuk menyimpan).`);
    }

    function addVisualWorldTitle() {
        const id = String(document.getElementById('wr-title-id')?.value || '').trim().replace(/[^A-Za-z0-9_-]/g, '_');
        const name = String(document.getElementById('wr-title-name')?.value || '').trim();
        if (!id || !name) return setMsg('wr-msg', 'ID dan Nama Gelar wajib diisi.', true);
        const stats = {};
        ['atk', 'def', 'agi', 'int', 'vit', 'luk'].forEach(k => {
            const v = Math.max(0, Math.floor(Number(document.getElementById(`wr-title-${k}`)?.value) || 0));
            if (v > 0) stats[k] = v;
        });
        const obj = { id, name, desc: String(document.getElementById('wr-title-desc')?.value || '').trim(), stats };
        const idx = wrState.titles.findIndex(t => t.id === id);
        if (idx >= 0) wrState.titles[idx] = obj;
        else wrState.titles.push(obj);
        renderWorldRulesLists();
        setMsg('wr-msg', `Gelar "${name}" masuk ke daftar.`);
    }

    function addVisualWorldBuff() {
        const key = String(document.getElementById('wr-buff-key')?.value || '').trim().replace(/[^A-Za-z0-9_:-]/g, '_');
        const name = String(document.getElementById('wr-buff-name')?.value || '').trim();
        if (!key || !name) return setMsg('wr-msg', 'ID Buff dan Nama Buff wajib diisi.', true);
        wrState.buffs[key] = {
            name,
            stat: String(document.getElementById('wr-buff-stat')?.value || 'all_stats'),
            value: Math.round(Number(document.getElementById('wr-buff-val')?.value) || 0),
            durationSec: Math.max(10, Math.floor(Number(document.getElementById('wr-buff-dur')?.value) || 300)),
            desc: String(document.getElementById('wr-buff-desc')?.value || '').trim(),
            active: true
        };
        renderWorldRulesLists();
        setMsg('wr-msg', `Buff "${name}" masuk ke daftar.`);
    }

    async function refreshWorldRulesScreen() {
        const res = await workerApiFetch('/api/ecosystem?refresh=1', { method: 'GET' }).catch(() => null);
        if (res && res.ecosystem) cachedEcosystem = res.ecosystem;
        const eco = cachedEcosystem || {};
        const wr = eco.worldRates || {};
        const pill = document.getElementById('wr-integrity-pill');
        const rbBanner = document.getElementById('wr-rollback-banner');
        if (pill) {
            pill.textContent = res && res.rolledBack ? 'AUTO-ROLLBACK' : `SHA-256 v${Number(eco.ecosystemVersion) || 1}`;
            pill.className = `pill ${res && res.rolledBack ? 'pill-warn' : 'pill-ok'} mono`;
        }
        if (rbBanner) rbBanner.classList.toggle('hidden', !(res && res.rolledBack));

        document.getElementById('wr-exp-mult').value = Number(wr.expMultiplier ?? 1);
        document.getElementById('wr-drop-mult').value = Number(wr.dropMultiplier ?? 1);
        document.getElementById('wr-gold-bonus').value = Number(wr.goldEventBonus ?? 0);

        const vc = eco.vitalConfig || {};
        if (document.getElementById('wr-hp-regen-amt')) document.getElementById('wr-hp-regen-amt').value = Number(vc.hpRegenAmount ?? 1);
        if (document.getElementById('wr-hp-regen-sec')) document.getElementById('wr-hp-regen-sec').value = Number(vc.hpRegenIntervalSec ?? 35);
        if (document.getElementById('wr-mp-base-rate')) document.getElementById('wr-mp-base-rate').value = Number(vc.mpBaseRatePerSec ?? 0.40);
        if (document.getElementById('wr-mp-exhaust-rate')) document.getElementById('wr-mp-exhaust-rate').value = Number(vc.mpExhaustRatePerSec ?? 0.04);
        if (document.getElementById('wr-crit-regen-mult')) document.getElementById('wr-crit-regen-mult').value = Number(vc.criticalRegenMultiplier ?? 1.0);
        if (document.getElementById('wr-exhaust-regen-mult')) document.getElementById('wr-exhaust-regen-mult').value = Number(vc.exhaustedRegenMultiplier ?? 1.0);

        const spc = eco.spConfig || {};
        if (document.getElementById('wr-sp-t1')) document.getElementById('wr-sp-t1').value = Number(spc.spTier1Gain ?? 1);
        if (document.getElementById('wr-sp-t2')) document.getElementById('wr-sp-t2').value = Number(spc.spTier2Gain ?? 2);
        if (document.getElementById('wr-sp-t3')) document.getElementById('wr-sp-t3').value = Number(spc.spTier3Gain ?? 3);
        if (document.getElementById('wr-sp-t4')) document.getElementById('wr-sp-t4').value = Number(spc.spTier4Gain ?? 5);
        if (document.getElementById('wr-sp-unique')) document.getElementById('wr-sp-unique').value = Number(spc.uniqueJobBonusSp ?? 1);
        if (document.getElementById('wr-sp-mile-lv')) document.getElementById('wr-sp-mile-lv').value = Number(spc.milestoneEveryLevels ?? 0);
        if (document.getElementById('wr-sp-mile-bonus')) document.getElementById('wr-sp-mile-bonus').value = Number(spc.milestoneBonusSp ?? 0);

        wrState = {
            jobs: Array.isArray(eco.jobs) ? JSON.parse(JSON.stringify(eco.jobs)) : [],
            titles: Array.isArray(eco.titles) ? JSON.parse(JSON.stringify(eco.titles)) : [],
            buffs: (eco.buffs && typeof eco.buffs === 'object' && !Array.isArray(eco.buffs)) ? JSON.parse(JSON.stringify(eco.buffs)) : {},
            origRates: {
                expMultiplier: Number(wr.expMultiplier ?? 1),
                dropMultiplier: Number(wr.dropMultiplier ?? 1),
                goldEventBonus: Number(wr.goldEventBonus ?? 0)
            }
        };
        renderWorldRulesLists();
    }

    async function saveWorldRulesConfig() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const expNow = Math.max(0.1, Math.min(5, Number(document.getElementById('wr-exp-mult').value) || 1));
        const dropNow = Math.max(0.1, Math.min(5, Number(document.getElementById('wr-drop-mult').value) || 1));
        const goldNow = Math.max(0, Math.min(200, Math.floor(Number(document.getElementById('wr-gold-bonus').value) || 0)));
        const publishFeed = Boolean(document.getElementById('wr-publish-feed')?.checked);

        const vitalConfig = {
            hpRegenAmount: Math.max(0, Math.min(500, Math.floor(Number(document.getElementById('wr-hp-regen-amt')?.value ?? 1)))),
            hpRegenIntervalSec: Math.max(5, Math.min(300, Math.floor(Number(document.getElementById('wr-hp-regen-sec')?.value ?? 35)))),
            mpBaseRatePerSec: Math.max(0.01, Math.min(50, Number(document.getElementById('wr-mp-base-rate')?.value ?? 0.40))),
            mpExhaustRatePerSec: Math.max(0.01, Math.min(10, Number(document.getElementById('wr-mp-exhaust-rate')?.value ?? 0.04))),
            criticalRegenMultiplier: Math.max(0.1, Math.min(5, Number(document.getElementById('wr-crit-regen-mult')?.value ?? 1.0))),
            exhaustedRegenMultiplier: Math.max(0.1, Math.min(5, Number(document.getElementById('wr-exhaust-regen-mult')?.value ?? 1.0)))
        };
        const spConfig = {
            spTier1Gain: Math.max(0, Math.min(20, Math.floor(Number(document.getElementById('wr-sp-t1')?.value ?? 1)))),
            spTier2Gain: Math.max(0, Math.min(20, Math.floor(Number(document.getElementById('wr-sp-t2')?.value ?? 2)))),
            spTier3Gain: Math.max(0, Math.min(20, Math.floor(Number(document.getElementById('wr-sp-t3')?.value ?? 3)))),
            spTier4Gain: Math.max(0, Math.min(30, Math.floor(Number(document.getElementById('wr-sp-t4')?.value ?? 5)))),
            uniqueJobBonusSp: Math.max(0, Math.min(10, Math.floor(Number(document.getElementById('wr-sp-unique')?.value ?? 1)))),
            milestoneEveryLevels: Math.max(0, Math.min(50, Math.floor(Number(document.getElementById('wr-sp-mile-lv')?.value ?? 0)))),
            milestoneBonusSp: Math.max(0, Math.min(20, Math.floor(Number(document.getElementById('wr-sp-mile-bonus')?.value ?? 0))))
        };

        const deltas = [];
        const orig = wrState.origRates || { expMultiplier: 1, dropMultiplier: 1, goldEventBonus: 0 };
        if (expNow !== orig.expMultiplier) {
            const c = classifyBuffNerfChange(orig.expMultiplier, expNow);
            deltas.push({ label: 'EXP Multiplier', trend: c.trend, deltaText: c.pctText, oldVal: `${orig.expMultiplier}x`, newVal: `${expNow}x` });
        }
        if (dropNow !== orig.dropMultiplier) {
            const c = classifyBuffNerfChange(orig.dropMultiplier, dropNow);
            deltas.push({ label: 'Drop Multiplier', trend: c.trend, deltaText: c.pctText, oldVal: `${orig.dropMultiplier}x`, newVal: `${dropNow}x` });
        }
        if (goldNow !== orig.goldEventBonus) {
            const c = classifyBuffNerfChange(orig.goldEventBonus, goldNow);
            deltas.push({ label: 'Bonus Event Gold', trend: c.trend, deltaText: c.pctText, oldVal: `${orig.goldEventBonus}%`, newVal: `${goldNow}%` });
        }

        const patch = {
            worldRates: { expMultiplier: expNow, dropMultiplier: dropNow, goldEventBonus: goldNow },
            vitalConfig,
            spConfig,
            jobs: wrState.jobs,
            titles: wrState.titles,
            buffs: wrState.buffs
        };
        if (publishFeed && deltas.length) {
            patch.appendFeedEntries = [{
                id: `FEED_WR_${Date.now().toString(36)}`,
                category: 'BALANCE',
                title: '⚖️ Penyesuaian Aturan Dunia ALTA',
                message: 'Admin memperbarui rate global dunia.',
                deltas,
                createdAt: Date.now()
            }];
        }
        try {
            await saveEcosystemPatch(patch);
            wrState.origRates = { expMultiplier: expNow, dropMultiplier: dropNow, goldEventBonus: goldNow };
            renderWorldRulesDiffPreview();
            setMsg('wr-msg', '⚙️ Aturan Dunia, Vital Global & Rumus SP tersimpan & diverifikasi SHA-256 di server!');
        } catch (err) {
            setMsg('wr-msg', err.message, true);
        }
    }

    // --- 2G. HYBRID KUSTOMISASI BERBAYAR, STUDIO SKIN & TEMA LIVE (sec-customization) ---
    const ALTA_CONFIG_SYNC_CHANNEL = 'alta_config_sync';
    const ALTA_LOCAL_GH_PAT_KEY = 'ALTA_ADMIN_CUST_GH_PAT';
    let cachedCustomHybrid = { liveVersion: 1, baseline: null, live: null, merged: null };

    function broadcastConfigSync(liveVersion, source = 'admin') {
        try {
            if (typeof BroadcastChannel === 'function') {
                const ch = new BroadcastChannel(ALTA_CONFIG_SYNC_CHANNEL);
                ch.postMessage({ type: 'CUSTOMIZATION_CONFIG_UPDATED', liveVersion: Number(liveVersion) || 1, source, ts: Date.now() });
                ch.close();
            }
        } catch (_) {}
        if (typeof broadcastAltaSync === 'function') {
            broadcastAltaSync('CUSTOMIZATION_CONFIG_UPDATED', { liveVersion: Number(liveVersion) || 1, source });
        }
    }

    async function loadCustomHybridData() {
        const res = await adminWorkerFetch('/api/customization/live?includeTx=1', { method: 'GET' });
        if (res && res.ok) {
            cachedCustomHybrid = {
                liveVersion: Number(res.liveVersion || (res.live && res.live.liveVersion) || 1),
                baseline: res.baseline || null,
                live: res.live || null,
                merged: res.merged || null
            };
        }
        return cachedCustomHybrid;
    }

    function getMergedCustomConfigForAdmin() {
        return (cachedCustomHybrid && cachedCustomHybrid.merged) || {
            schemaVersion: 1,
            version: '1.0.0',
            liveVersion: 1,
            prices: { name: 500, age: 250, title: 400, job: 1000, avatarDefault: 300 },
            toggles: { name: true, age: true, title: true, job: true, avatar: true, skins: true, canonSingleJobLock: true },
            rules: { maxNameLen: 28, maxTitleLen: 40, minAge: 1, maxAge: 9999, cooldownSeconds: 10, blockedWords: [] },
            avatars: [],
            skins: []
        };
    }

    const THEME_PRESETS = {
        alta_classic: { bgMain: '#090704', cardBg: '#0c121e', accent1: '#f5c542', accent2: '#38bdf8', textMain: '#f3ecd8', fontFamily: 'Rajdhani', borderRadius: 12, glowIntensity: 1 },
        cyber_cyan: { bgMain: '#040a14', cardBg: '#0a1628', accent1: '#22d3ee', accent2: '#a78bfa', textMain: '#e2e8f0', fontFamily: 'Orbitron', borderRadius: 10, glowIntensity: 1.4 },
        crimson_monarch: { bgMain: '#120408', cardBg: '#1c0a12', accent1: '#fb7185', accent2: '#f59e0b', textMain: '#ffe4e6', fontFamily: 'Rajdhani', borderRadius: 14, glowIntensity: 1.3 },
        emerald_forest: { bgMain: '#04120c', cardBg: '#081f16', accent1: '#34d399', accent2: '#fde047', textMain: '#ecfdf5', fontFamily: 'Plus Jakarta Sans', borderRadius: 16, glowIntensity: 1.1 },
        royal_violet: { bgMain: '#0b0616', cardBg: '#150d29', accent1: '#c084fc', accent2: '#38bdf8', textMain: '#f3e8ff', fontFamily: 'Orbitron', borderRadius: 12, glowIntensity: 1.2 }
    };

    async function refreshCustomizationScreen() {
        const [eco] = await Promise.all([
            ensureEcosystemLoaded(true).catch(() => cachedEcosystem || {}),
            loadCustomHybridData().catch(() => cachedCustomHybrid)
        ]);
        const cfg = getMergedCustomConfigForAdmin();
        const pr = cfg.prices || {};
        const tg = cfg.toggles || {};
        const rl = cfg.rules || {};

        const verPill = document.getElementById('cust-live-ver-pill');
        if (verPill) verPill.textContent = `vLive ${cachedCustomHybrid.liveVersion || 1}`;
        document.getElementById('cust-canon-lock').checked = tg.canonSingleJobLock !== false;
        if (document.getElementById('cust-allow-skins')) document.getElementById('cust-allow-skins').checked = tg.skins !== false;
        document.getElementById('cust-allow-name').checked = tg.name !== false;
        document.getElementById('cust-allow-age').checked = tg.age !== false;
        document.getElementById('cust-allow-title').checked = tg.title !== false;
        document.getElementById('cust-allow-avatar').checked = tg.avatar !== false;
        document.getElementById('cust-allow-job').checked = tg.job !== false;
        document.getElementById('cust-fee-name').value = Number(pr.name ?? 500);
        document.getElementById('cust-fee-age').value = Number(pr.age ?? 250);
        document.getElementById('cust-fee-title').value = Number(pr.title ?? 400);
        document.getElementById('cust-fee-avatar').value = Number(pr.avatarDefault ?? 300);
        document.getElementById('cust-fee-job').value = Number(pr.job ?? 1000);

        if (document.getElementById('cust-rule-maxname')) document.getElementById('cust-rule-maxname').value = Number(rl.maxNameLen ?? 28);
        if (document.getElementById('cust-rule-maxtitle')) document.getElementById('cust-rule-maxtitle').value = Number(rl.maxTitleLen ?? 40);
        if (document.getElementById('cust-rule-minage')) document.getElementById('cust-rule-minage').value = Number(rl.minAge ?? 1);
        if (document.getElementById('cust-rule-maxage')) document.getElementById('cust-rule-maxage').value = Number(rl.maxAge ?? 9999);
        if (document.getElementById('cust-rule-cooldown')) document.getElementById('cust-rule-cooldown').value = Number(rl.cooldownSeconds ?? 10);
        if (document.getElementById('cust-rule-blocked')) document.getElementById('cust-rule-blocked').value = Array.isArray(rl.blockedWords) ? rl.blockedWords.join(', ') : '';

        const patInput = document.getElementById('cust-gh-pat');
        if (patInput && !patInput.value) {
            try { patInput.value = localStorage.getItem(ALTA_LOCAL_GH_PAT_KEY) || ''; } catch (_) {}
        }

        renderAvatarManagerAdmin();
        renderSkinsCatalogAdmin();
        renderCustomTxHistoryAdmin();
        renderFxAuditLogsAdmin();

        const th = eco.themeConfig || THEME_PRESETS.alta_classic;
        document.getElementById('theme-preset-pill').textContent = th.presetId || 'alta_classic';
        document.getElementById('thm-header-title').value = th.headerTitle || 'SISTEM - ALTA';
        document.getElementById('thm-header-sub').value = th.headerSubtitle || 'Jendela Jiwa & Statistik Karakter';
        document.getElementById('thm-bg-main').value = th.bgMain || '#090704';
        document.getElementById('thm-card-bg').value = th.cardBg || '#0c121e';
        document.getElementById('thm-accent1').value = th.accent1 || '#f5c542';
        document.getElementById('thm-accent2').value = th.accent2 || '#38bdf8';
        document.getElementById('thm-text-main').value = th.textMain || '#f3ecd8';
        document.getElementById('thm-font').value = th.fontFamily || 'Rajdhani';
        document.getElementById('thm-radius').value = Number(th.borderRadius ?? 12);
        document.getElementById('thm-glow').value = Number(th.glowIntensity ?? 1);
        if (document.getElementById('eco-glb-hosts')) {
            document.getElementById('eco-glb-hosts').value = Array.isArray(eco.glbAllowedHosts) ? eco.glbAllowedHosts.join(', ') : 'raw.githubusercontent.com, cdn.jsdelivr.net';
        }
        if (document.getElementById('eco-glb-max-mb')) {
            document.getElementById('eco-glb-max-mb').value = Number(eco.glbMaxSizeMb || 5);
        }
        previewThemeLive();
    }

    async function saveGlbAllowlistConfig() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            const hostsRaw = String(document.getElementById('eco-glb-hosts')?.value || '');
            const glbAllowedHosts = hostsRaw.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean);
            const glbMaxSizeMb = Math.max(1, Math.min(5, parseInt(document.getElementById('eco-glb-max-mb')?.value, 10) || 5));
            await saveEcosystemPatch({ glbAllowedHosts, glbMaxSizeMb });
            setMsg('glb-cfg-msg', `✓ Allowlist .glb disimpan (${glbAllowedHosts.join(', ')} · Max ${glbMaxSizeMb} MB).`);
        } catch (err) {
            setMsg('glb-cfg-msg', err.message, true);
        }
    }

    async function saveCustomizationSettings() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const blockedRaw = String(document.getElementById('cust-rule-blocked')?.value || '');
        const blockedWords = blockedRaw.split(/[,;]+/).map(s => s.trim().toLowerCase()).filter(Boolean);
        const minAge = Math.max(0, Math.floor(Number(document.getElementById('cust-rule-minage')?.value ?? 1) || 0));
        const maxAge = Math.max(minAge, Math.floor(Number(document.getElementById('cust-rule-maxage')?.value ?? 9999) || 9999));
        const payload = {
            prices: {
                name: Math.max(0, Math.floor(Number(document.getElementById('cust-fee-name').value) || 0)),
                age: Math.max(0, Math.floor(Number(document.getElementById('cust-fee-age').value) || 0)),
                title: Math.max(0, Math.floor(Number(document.getElementById('cust-fee-title').value) || 0)),
                avatarDefault: Math.max(0, Math.floor(Number(document.getElementById('cust-fee-avatar').value) || 0)),
                job: Math.max(0, Math.floor(Number(document.getElementById('cust-fee-job').value) || 0))
            },
            toggles: {
                canonSingleJobLock: Boolean(document.getElementById('cust-canon-lock').checked),
                skins: Boolean(document.getElementById('cust-allow-skins')?.checked),
                name: Boolean(document.getElementById('cust-allow-name').checked),
                age: Boolean(document.getElementById('cust-allow-age').checked),
                title: Boolean(document.getElementById('cust-allow-title').checked),
                avatar: Boolean(document.getElementById('cust-allow-avatar').checked),
                job: Boolean(document.getElementById('cust-allow-job').checked)
            },
            rules: {
                maxNameLen: Math.max(4, Math.min(60, Math.floor(Number(document.getElementById('cust-rule-maxname')?.value ?? 28) || 28))),
                maxTitleLen: Math.max(4, Math.min(80, Math.floor(Number(document.getElementById('cust-rule-maxtitle')?.value ?? 40) || 40))),
                minAge,
                maxAge,
                cooldownSeconds: Math.max(0, Math.min(86400, Math.floor(Number(document.getElementById('cust-rule-cooldown')?.value ?? 10) || 0))),
                blockedWords
            }
        };
        try {
            const res = await adminWorkerFetch('/api/customization/live', { method: 'PUT', body: payload });
            if (res && res.ok) {
                cachedCustomHybrid = {
                    liveVersion: Number(res.liveVersion || 1),
                    baseline: res.baseline || cachedCustomHybrid.baseline,
                    live: res.live || cachedCustomHybrid.live,
                    merged: res.merged || cachedCustomHybrid.merged
                };
                const verPill = document.getElementById('cust-live-ver-pill');
                if (verPill) verPill.textContent = `vLive ${cachedCustomHybrid.liveVersion}`;
                broadcastConfigSync(cachedCustomHybrid.liveVersion, 'admin_prices');
                setMsg('cust-msg', `✓ Harga live, saklar & aturan tersimpan (vLive ${cachedCustomHybrid.liveVersion})!`);
            }
        } catch (err) {
            setMsg('cust-msg', err.message, true);
        }
    }

    function renderAvatarManagerAdmin() {
        const cfg = getMergedCustomConfigForAdmin();
        const avatars = Array.isArray(cfg.avatars) ? cfg.avatars : [];
        const pill = document.getElementById('cust-avatar-count-pill');
        const box = document.getElementById('cust-avatar-admin-list');
        if (pill) pill.textContent = `${avatars.length} Avatar`;
        if (!box) return;
        const ranks = ['', 'F', 'E', 'D', 'C', 'B', 'A', 'S', 'SS', 'SSS'];
        box.innerHTML = avatars.map(av => {
            const safeId = escapeHtml(av.id || '');
            const priceVal = (av.priceOverride !== null && av.priceOverride !== undefined) ? String(av.priceOverride) : '';
            const curRank = String(av.minRank || '').toUpperCase();
            return `
                <div class="feed-card-row" data-av-row="${safeId}" style="padding:8px;">
                    <div class="row" style="margin-bottom:4px;">
                        <strong style="font-size:0.86rem;">${escapeHtml(av.icon)} ${escapeHtml(av.label || av.id)}</strong>
                        <input type="checkbox" class="switch" data-av-enabled="${safeId}" ${av.enabled !== false ? 'checked' : ''}>
                    </div>
                    <div class="stat-grid-2" style="gap:6px;">
                        <div>
                            <label class="lbl" style="font-size:0.65rem;">Harga Override (kosong=default)</label>
                            <input type="number" min="0" max="5000000" data-av-price="${safeId}" value="${escapeHtml(priceVal)}" placeholder="Default" style="margin-bottom:0;padding:4px 6px;font-size:0.74rem;">
                        </div>
                        <div>
                            <label class="lbl" style="font-size:0.65rem;">Min Rank</label>
                            <select data-av-rank="${safeId}" style="margin-bottom:0;padding:4px 6px;font-size:0.74rem;">
                                ${ranks.map(r => `<option value="${r}" ${curRank === r ? 'selected' : ''}>${r || 'Semua'}</option>`).join('')}
                            </select>
                        </div>
                    </div>
                </div>
            `;
        }).join('') || '<div class="status-text">Daftar 12 avatar belum termuat.</div>';
    }

    async function saveAvatarOverridesLive() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const avatarOverrides = {};
        document.querySelectorAll('[data-av-row]').forEach(row => {
            const id = row.getAttribute('data-av-row');
            if (!id) return;
            const enEl = row.querySelector(`[data-av-enabled="${id}"]`);
            const prEl = row.querySelector(`[data-av-price="${id}"]`);
            const rkEl = row.querySelector(`[data-av-rank="${id}"]`);
            const rawPrice = prEl ? String(prEl.value || '').trim() : '';
            avatarOverrides[id] = {
                enabled: enEl ? Boolean(enEl.checked) : true,
                priceOverride: rawPrice === '' ? null : Math.max(0, Math.floor(Number(rawPrice) || 0)),
                minRank: rkEl ? String(rkEl.value || '').toUpperCase() : ''
            };
        });
        try {
            const res = await adminWorkerFetch('/api/customization/live', { method: 'PUT', body: { avatarOverrides, replaceAvatarOverrides: true } });
            if (res && res.ok) {
                cachedCustomHybrid = {
                    liveVersion: Number(res.liveVersion || 1),
                    baseline: res.baseline || cachedCustomHybrid.baseline,
                    live: res.live || cachedCustomHybrid.live,
                    merged: res.merged || cachedCustomHybrid.merged
                };
                const verPill = document.getElementById('cust-live-ver-pill');
                if (verPill) verPill.textContent = `vLive ${cachedCustomHybrid.liveVersion}`;
                renderAvatarManagerAdmin();
                broadcastConfigSync(cachedCustomHybrid.liveVersion, 'admin_avatars');
                setMsg('cust-avatar-msg', `✓ Pengaturan 12 avatar live disimpan (vLive ${cachedCustomHybrid.liveVersion})!`);
            }
        } catch (err) {
            setMsg('cust-avatar-msg', err.message, true);
        }
    }

    function renderSkinsCatalogAdmin() {
        const cfg = getMergedCustomConfigForAdmin();
        const list = Array.isArray(cfg.skins) ? cfg.skins : [];
        const pill = document.getElementById('skin-count-pill');
        const box = document.getElementById('skin-catalog-list');
        if (pill) pill.textContent = `${list.length} Skin`;
        if (!box) return;
        const ok = isAuthorized();
        box.innerHTML = list.length
            ? list.map(sk => {
                const buffText = Object.entries(sk.buffs || {}).filter(([, v]) => Number(v) !== 0).map(([k, v]) => `${v > 0 ? 'BUFF↑' : 'NERFF↓'} ${k.replace('Pct', '').toUpperCase()} ${v > 0 ? '+' : ''}${v}%`).join(' · ');
                const stockLabel = sk.stock === undefined || sk.stock < 0 ? '∞' : String(sk.stock);
                const jobsLabel = Array.isArray(sk.allowedJobs) && sk.allowedJobs.length ? sk.allowedJobs.join(', ') : 'Semua Job';
                const pubLabel = sk.published !== false ? 'PUBLISHED' : 'DRAFT';
                return `
                    <div class="feed-card-row" style="border-left-color:${escapeHtml(sk.accentColor || '#f5c542')};">
                        <div class="row">
                            <strong style="font-size:0.8rem;color:#f8fafc;">${escapeHtml(sk.icon || '🧥')} ${escapeHtml(sk.name)} <span class="pill mono">${escapeHtml(sk.rarity || 'Epik')}</span> <span class="pill mono">${pubLabel}</span>${sk.fxMode === 'custom' ? ' <span class="pill pill-ok mono">✨ FX Custom</span>' : ''}</strong>
                            <span class="mono" style="font-size:0.74rem;color:#fde047;">🪙 ${Number(sk.price || 0).toLocaleString('id-ID')}</span>
                        </div>
                        <div style="font-size:0.7rem;color:#94a3b8;">ID: ${escapeHtml(sk.id)} · Stok: ${escapeHtml(stockLabel)} · Rank: ${escapeHtml(sk.minRank || 'Semua')} · Job: ${escapeHtml(jobsLabel)}${sk.modelGlbUrl ? ' · 🧊 .glb' : ''}${sk.fxMode === 'custom' && sk.fxHash ? ` · Hash: ${escapeHtml(String(sk.fxHash).slice(0, 8))}…` : ''}</div>
                        ${sk.description ? `<div style="font-size:0.7rem;color:#cbd5e1;margin-top:2px;">${escapeHtml(sk.description)}</div>` : ''}
                        ${buffText ? `<div style="font-size:0.7rem;color:#6ee7b7;margin-top:2px;">${escapeHtml(buffText)}</div>` : ''}
                        <div class="ticket-actions-bar">
                            <button type="button" class="ticket-action-btn" onclick="editSkinItem('${escapeHtml(sk.id)}')">Edit</button>
                            <button type="button" class="ticket-action-btn" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="toggleSkinPublish('${escapeHtml(sk.id)}', ${sk.published === false ? 'true' : 'false'})">${sk.published === false ? 'Publish' : 'Jadikan Draft'}</button>
                            <button type="button" class="ticket-action-btn" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="deleteSkinItem('${escapeHtml(sk.id)}')">Hapus</button>
                        </div>
                    </div>
                `;
            }).join('')
            : '<div class="status-text" style="font-size:0.72rem;">Belum ada Skin Karakter dibuat.</div>';
    }

    function renderCustomTxHistoryAdmin() {
        const list = (cachedCustomHybrid && cachedCustomHybrid.live && Array.isArray(cachedCustomHybrid.live.recentTransactions))
            ? cachedCustomHybrid.live.recentTransactions
            : [];
        const pill = document.getElementById('cust-tx-count-pill');
        const box = document.getElementById('cust-tx-history-list');
        if (pill) pill.textContent = `${list.length} Tx`;
        if (!box) return;
        if (!list.length) {
            box.innerHTML = '<div class="status-text" style="font-size:0.72rem;">Belum ada transaksi kustomisasi yang tercatat.</div>';
            return;
        }
        box.innerHTML = list.map(tx => `
            <div class="feed-card-row" style="padding:6px 8px;margin-bottom:5px;border-left-color:#34d399;">
                <div class="row" style="font-size:0.74rem;">
                    <strong>${escapeHtml(tx.accountId || '-')} · ${escapeHtml(tx.label || tx.type || '-')}</strong>
                    <span class="mono" style="color:#fde047;">+${Number(tx.priceGold || 0).toLocaleString('id-ID')} G → Brankas</span>
                </div>
                <div style="font-size:0.66rem;color:#94a3b8;">${escapeHtml(tx.witaTime || '-')} · ${escapeHtml(tx.txId || '')}</div>
            </div>
        `).join('');
    }

    let _skinFxState = { ok: false, key: '', check: null, fxHash: '' };

    function renderFxAuditLogsAdmin() {
        const list = (cachedCustomHybrid && cachedCustomHybrid.live && Array.isArray(cachedCustomHybrid.live.fxAuditLogs))
            ? cachedCustomHybrid.live.fxAuditLogs
            : [];
        const pill = document.getElementById('skin-fx-audit-count');
        const box = document.getElementById('skin-fx-audit-list');
        if (pill) pill.textContent = `${list.length} Log`;
        if (!box) return;
        if (!list.length) {
            box.innerHTML = '<div class="status-text" style="font-size:0.7rem;">Belum ada riwayat pemeriksaan FX.</div>';
            return;
        }
        box.innerHTML = list.map(entry => {
            const passed = entry.status === 'LOLOS';
            return `<div class="feed-card-row" style="padding:5px 8px;margin-bottom:4px;border-left-color:${passed ? '#10b981' : '#f43f5e'};">
                <div class="row" style="font-size:0.7rem;">
                    <strong>${escapeHtml(entry.skinId || '-')} · <span style="color:${passed ? '#6ee7b7' : '#fda4af'};">${escapeHtml(entry.status || '-')}</span></strong>
                    <span class="mono" style="font-size:0.64rem;color:#94a3b8;">${escapeHtml(entry.atWita || '-')}</span>
                </div>
                <div style="font-size:0.66rem;color:#cbd5e1;">${escapeHtml(entry.summary || '-')}</div>
            </div>`;
        }).join('');
    }

    function getCurrentSkinFxScopeId() {
        const editId = String(document.getElementById('skin-edit-id')?.value || '').trim();
        const idRaw = String(document.getElementById('skin-id')?.value || '').trim();
        const raw = editId || idRaw || 'SKIN_PREVIEW';
        return (typeof AltaFxGuard !== 'undefined' && AltaFxGuard.safeSkinScopeId)
            ? AltaFxGuard.safeSkinScopeId(raw)
            : raw.toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
    }

    function getCurrentSkinFxKey() {
        const sid = getCurrentSkinFxScopeId();
        const html = String(document.getElementById('skin-fx-html')?.value || '');
        const css = String(document.getElementById('skin-fx-css')?.value || '');
        return `${sid}|${html}|${css}`;
    }

    function syncSaveSkinButtonGuard() {
        const btn = document.getElementById('btn-save-skin-live');
        if (!btn) return;
        const mode = String(document.getElementById('skin-fx-mode')?.value || 'preset');
        if (mode !== 'custom') {
            btn.disabled = false;
            btn.title = '';
            return;
        }
        const okNow = Boolean(_skinFxState.ok && _skinFxState.key === getCurrentSkinFxKey());
        btn.disabled = !okNow;
        btn.title = okNow ? 'Kode lolos Kunci Master ALTA' : 'Wajib klik "Cek Kunci Master ALTA" dan LOLOS sebelum menyimpan';
    }

    function onSkinFxModeChange() {
        const mode = String(document.getElementById('skin-fx-mode')?.value || 'preset');
        const panel = document.getElementById('skin-fx-custom-panel');
        if (panel) panel.classList.toggle('hidden', mode !== 'custom');
        if (mode !== 'custom') {
            const pv = document.getElementById('skin-fx-preview-avatar');
            if (pv && typeof AltaFxGuard !== 'undefined') AltaFxGuard.clearFxLayer(pv);
        }
        syncSaveSkinButtonGuard();
    }

    function markSkinFxDirty() {
        _skinFxState = { ok: false, key: '', check: null, fxHash: '' };
        const resBox = document.getElementById('skin-fx-result');
        if (resBox) {
            resBox.style.borderColor = 'rgba(245,158,11,0.45)';
            resBox.style.background = 'rgba(120,53,15,0.2)';
            resBox.style.color = '#fcd34d';
            resBox.textContent = '⚠️ Kode berubah. Wajib klik "Cek Kunci Master ALTA" ulang sebelum menyimpan.';
        }
        const pv = document.getElementById('skin-fx-preview-avatar');
        if (pv && typeof AltaFxGuard !== 'undefined') AltaFxGuard.clearFxLayer(pv);
        syncSaveSkinButtonGuard();
    }

    function loadSkinFxSample(sampleKey) {
        if (typeof AltaFxGuard === 'undefined' || !AltaFxGuard.SAMPLE_SNIPPETS) return;
        const s = AltaFxGuard.SAMPLE_SNIPPETS[sampleKey];
        if (!s) return;
        const modeEl = document.getElementById('skin-fx-mode');
        if (modeEl) modeEl.value = 'custom';
        onSkinFxModeChange();
        const hEl = document.getElementById('skin-fx-html');
        const cEl = document.getElementById('skin-fx-css');
        if (hEl) hEl.value = s.html;
        if (cEl) cEl.value = s.css;
        markSkinFxDirty();
        checkSkinFxGuard();
    }

    async function checkSkinFxGuard() {
        const resBox = document.getElementById('skin-fx-result');
        const pv = document.getElementById('skin-fx-preview-avatar');
        if (typeof AltaFxGuard === 'undefined') {
            if (resBox) resBox.textContent = 'ERROR: modul alta-fx-guard.js gagal dimuat.';
            return false;
        }
        const sid = getCurrentSkinFxScopeId();
        const customHtml = String(document.getElementById('skin-fx-html')?.value || '');
        const customCss = String(document.getElementById('skin-fx-css')?.value || '');
        const check = AltaFxGuard.validateSkinFx({ skinId: sid, customHtml, customCss });
        if (pv) {
            pv.textContent = String(document.getElementById('skin-icon')?.value || '⚔️').trim() || '⚔️';
            pv.style.borderColor = document.getElementById('skin-accent')?.value || '#f5c542';
            AltaFxGuard.clearFxLayer(pv);
        }
        if (!check.ok) {
            _skinFxState = { ok: false, key: '', check, fxHash: '' };
            if (resBox) {
                resBox.style.borderColor = 'rgba(244,63,94,0.55)';
                resBox.style.background = 'rgba(136,19,55,0.28)';
                resBox.style.color = '#fda4af';
                resBox.innerHTML = `<strong>❌ DITOLAK (${check.errors.length} pelanggaran)</strong><ul style="margin:6px 0 0 16px;padding:0;">${check.errors.slice(0, 10).map(e => `<li><span class="mono">[${escapeHtml(e.part)}:${escapeHtml(e.rule)}]</span> ${escapeHtml(e.message)}${e.snippet ? ` <code style="color:#fecdd3;">${escapeHtml(e.snippet)}</code>` : ''}</li>`).join('')}</ul>`;
            }
            syncSaveSkinButtonGuard();
            return false;
        }
        const fxHash = await AltaFxGuard.computeFxHashHex(check.skinId, check.sanitizedHtml, check.scopedCss);
        _skinFxState = { ok: true, key: getCurrentSkinFxKey(), check, fxHash };
        if (resBox) {
            resBox.style.borderColor = 'rgba(16,185,129,0.55)';
            resBox.style.background = 'rgba(6,78,59,0.28)';
            resBox.style.color = '#6ee7b7';
            resBox.innerHTML = `<strong>✅ LOLOS KUNCI MASTER ALTA</strong> · Scope: <span class="mono">.fx-${escapeHtml(check.skinId)}</span> · ${check.stats.bytes} B (HTML ${check.stats.htmlBytes}B / CSS ${check.stats.cssBytes}B) · ${check.stats.nodes} elemen · depth ${check.stats.maxDepth} · ${check.stats.keyframes} @keyframes · Hash: <span class="mono">${escapeHtml(fxHash.slice(0, 12))}…</span>`;
        }
        if (pv) {
            await AltaFxGuard.mountSafeFxShadow(pv, {
                id: check.skinId,
                fxMode: 'custom',
                accentColor: document.getElementById('skin-accent')?.value || '#f5c542',
                sanitizedHtml: check.sanitizedHtml,
                scopedCss: check.scopedCss,
                fxHash
            });
        }
        syncSaveSkinButtonGuard();
        return true;
    }

    function clearSkinForm() {
        ['skin-edit-id', 'skin-id', 'skin-name', 'skin-desc', 'skin-glb-url', 'skin-allowed-jobs', 'skin-image-url', 'skin-preview-style', 'skin-fx-html', 'skin-fx-css'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        document.getElementById('skin-icon').value = '🧥';
        document.getElementById('skin-price').value = '1500';
        if (document.getElementById('skin-stock')) document.getElementById('skin-stock').value = '-1';
        if (document.getElementById('skin-min-rank')) document.getElementById('skin-min-rank').value = '';
        if (document.getElementById('skin-fx-mode')) document.getElementById('skin-fx-mode').value = 'preset';
        document.getElementById('skin-active').checked = true;
        _skinFxState = { ok: false, key: '', check: null, fxHash: '' };
        const resBox = document.getElementById('skin-fx-result');
        if (resBox) {
            resBox.style.borderColor = 'rgba(148,163,184,0.2)';
            resBox.style.background = 'rgba(15,23,42,0.9)';
            resBox.style.color = '#94a3b8';
            resBox.textContent = 'Belum diperiksa. Klik "Cek Kunci Master ALTA" sebelum menyimpan.';
        }
        onSkinFxModeChange();
    }

    function editSkinItem(skinId) {
        const list = getMergedCustomConfigForAdmin().skins || [];
        const sk = list.find(s => s && s.id === skinId);
        if (!sk) return;
        document.getElementById('skin-edit-id').value = sk.id;
        document.getElementById('skin-id').value = sk.id;
        document.getElementById('skin-name').value = sk.name || '';
        document.getElementById('skin-icon').value = sk.icon || '🧥';
        document.getElementById('skin-tier').value = sk.rarity || 'Epik';
        document.getElementById('skin-price').value = Number(sk.price ?? 0);
        if (document.getElementById('skin-stock')) document.getElementById('skin-stock').value = Number(sk.stock ?? -1);
        if (document.getElementById('skin-min-rank')) document.getElementById('skin-min-rank').value = String(sk.minRank || '').toUpperCase();
        if (document.getElementById('skin-allowed-jobs')) document.getElementById('skin-allowed-jobs').value = Array.isArray(sk.allowedJobs) ? sk.allowedJobs.join(', ') : '';
        if (document.getElementById('skin-image-url')) document.getElementById('skin-image-url').value = sk.imageUrl || '';
        if (document.getElementById('skin-preview-style')) document.getElementById('skin-preview-style').value = sk.previewStyle || '';
        document.getElementById('skin-accent').value = sk.accentColor || '#f5c542';
        document.getElementById('skin-active').checked = sk.published !== false;
        document.getElementById('skin-desc').value = sk.description || '';
        if (document.getElementById('skin-glb-url')) document.getElementById('skin-glb-url').value = sk.modelGlbUrl || '';
        const b = sk.buffs || {};
        document.getElementById('skin-b-atk').value = Number(b.atkPct || 0);
        document.getElementById('skin-b-def').value = Number(b.defPct || 0);
        document.getElementById('skin-b-agi').value = Number(b.agiPct || 0);
        document.getElementById('skin-b-int').value = Number(b.intPct || 0);
        document.getElementById('skin-b-hp').value = Number(b.hpPct || 0);
        document.getElementById('skin-b-crit').value = Number(b.critPct || 0);
        const fxMode = String(sk.fxMode || 'preset').toLowerCase() === 'custom' ? 'custom' : 'preset';
        if (document.getElementById('skin-fx-mode')) document.getElementById('skin-fx-mode').value = fxMode;
        if (document.getElementById('skin-fx-html')) document.getElementById('skin-fx-html').value = sk.sanitizedHtml || '';
        if (document.getElementById('skin-fx-css')) document.getElementById('skin-fx-css').value = sk.scopedCss || '';
        onSkinFxModeChange();
        if (fxMode === 'custom') checkSkinFxGuard();
    }

    async function saveSkinItem() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const idRaw = String(document.getElementById('skin-id').value || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
        const name = String(document.getElementById('skin-name').value || '').trim();
        if (!name) return setMsg('skin-msg', 'Nama Skin wajib diisi.', true);
        const editId = String(document.getElementById('skin-edit-id').value || '').trim();
        const skinId = editId || idRaw || `SKIN_${Date.now().toString(36).toUpperCase()}`;
        const fxMode = String(document.getElementById('skin-fx-mode')?.value || 'preset');
        let customHtml = '';
        let customCss = '';
        if (fxMode === 'custom') {
            if (!_skinFxState.ok || _skinFxState.key !== getCurrentSkinFxKey()) {
                const okCheck = await checkSkinFxGuard();
                if (!okCheck) return setMsg('skin-msg', 'Ditolak Kunci Master ALTA: perbaiki pelanggaran kode FX terlebih dahulu.', true);
            }
            customHtml = String(document.getElementById('skin-fx-html')?.value || '');
            customCss = String(document.getElementById('skin-fx-css')?.value || '');
        }
        const modelGlbUrl = String(document.getElementById('skin-glb-url')?.value || '').trim();
        if (modelGlbUrl) {
            try {
                const v = await adminWorkerFetch('/api/admin/glb/validate', { method: 'POST', body: { url: modelGlbUrl } });
                if (!v || !v.ok) return setMsg('skin-msg', (v && v.error) || 'URL .glb tidak valid.', true);
            } catch (e) {
                return setMsg('skin-msg', e.message, true);
            }
        }
        const jobsRaw = String(document.getElementById('skin-allowed-jobs')?.value || '');
        const allowedJobs = jobsRaw.split(/[,;]+/).map(s => s.trim()).filter(Boolean);
        const rawStock = Number(document.getElementById('skin-stock')?.value ?? -1);
        const nextSkin = {
            id: skinId,
            name,
            description: String(document.getElementById('skin-desc').value || '').trim(),
            price: Math.max(0, Math.floor(Number(document.getElementById('skin-price').value) || 0)),
            rarity: document.getElementById('skin-tier').value || 'Epik',
            stock: Number.isFinite(rawStock) ? (rawStock < 0 ? -1 : Math.floor(rawStock)) : -1,
            minRank: String(document.getElementById('skin-min-rank')?.value || '').toUpperCase(),
            allowedJobs,
            imageUrl: String(document.getElementById('skin-image-url')?.value || '').trim(),
            previewStyle: String(document.getElementById('skin-preview-style')?.value || '').trim(),
            published: Boolean(document.getElementById('skin-active').checked),
            icon: String(document.getElementById('skin-icon').value || '🧥').trim(),
            accentColor: document.getElementById('skin-accent').value || '#f5c542',
            modelGlbUrl,
            fxMode,
            customHtml: fxMode === 'custom' ? customHtml : '',
            customCss: fxMode === 'custom' ? customCss : '',
            buffs: {
                atkPct: Number(document.getElementById('skin-b-atk').value) || 0,
                defPct: Number(document.getElementById('skin-b-def').value) || 0,
                agiPct: Number(document.getElementById('skin-b-agi').value) || 0,
                intPct: Number(document.getElementById('skin-b-int').value) || 0,
                hpPct: Number(document.getElementById('skin-b-hp').value) || 0,
                critPct: Number(document.getElementById('skin-b-crit').value) || 0
            }
        };
        try {
            const baselineIds = new Set(((cachedCustomHybrid.baseline && cachedCustomHybrid.baseline.skins) || []).map(s => s.id));
            const curExtra = (cachedCustomHybrid.live && Array.isArray(cachedCustomHybrid.live.extraSkins) ? cachedCustomHybrid.live.extraSkins : []).filter(s => s && s.id !== skinId);
            const body = { skinOverrides: { [skinId]: nextSkin } };
            if (!baselineIds.has(skinId)) {
                body.extraSkins = [nextSkin].concat(curExtra);
            }
            const res = await adminWorkerFetch('/api/customization/live', { method: 'PUT', body });
            if (res && res.ok) {
                cachedCustomHybrid = {
                    liveVersion: Number(res.liveVersion || 1),
                    baseline: res.baseline || cachedCustomHybrid.baseline,
                    live: res.live || cachedCustomHybrid.live,
                    merged: res.merged || cachedCustomHybrid.merged
                };
                const verPill = document.getElementById('cust-live-ver-pill');
                if (verPill) verPill.textContent = `vLive ${cachedCustomHybrid.liveVersion}`;
                clearSkinForm();
                renderSkinsCatalogAdmin();
                renderFxAuditLogsAdmin();
                broadcastConfigSync(cachedCustomHybrid.liveVersion, 'admin_skin_save');
                setMsg('skin-msg', `✓ Skin "${name}" disimpan live (vLive ${cachedCustomHybrid.liveVersion})!`);
            }
        } catch (err) {
            setMsg('skin-msg', err.message, true);
        }
    }

    async function toggleSkinPublish(skinId, nextPub) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const sk = (getMergedCustomConfigForAdmin().skins || []).find(s => s && s.id === skinId);
        if (!sk) return;
        try {
            const updated = { ...sk, published: Boolean(nextPub) };
            const res = await adminWorkerFetch('/api/customization/live', { method: 'PUT', body: { skinOverrides: { [skinId]: updated } } });
            if (res && res.ok) {
                cachedCustomHybrid = {
                    liveVersion: Number(res.liveVersion || 1),
                    baseline: res.baseline || cachedCustomHybrid.baseline,
                    live: res.live || cachedCustomHybrid.live,
                    merged: res.merged || cachedCustomHybrid.merged
                };
                renderSkinsCatalogAdmin();
                renderFxAuditLogsAdmin();
                broadcastConfigSync(cachedCustomHybrid.liveVersion, 'admin_skin_publish');
                setMsg('skin-msg', `✓ Status "${sk.name}" diubah menjadi ${nextPub ? 'PUBLISHED' : 'DRAFT'}.`);
            }
        } catch (err) {
            setMsg('skin-msg', err.message, true);
        }
    }

    async function deleteSkinItem(skinId) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            const curExtra = (cachedCustomHybrid.live && Array.isArray(cachedCustomHybrid.live.extraSkins) ? cachedCustomHybrid.live.extraSkins : []).filter(s => s && s.id !== skinId);
            const res = await adminWorkerFetch('/api/customization/live', {
                method: 'PUT',
                body: { skinOverrides: { [skinId]: { deleted: true } }, extraSkins: curExtra }
            });
            if (res && res.ok) {
                cachedCustomHybrid = {
                    liveVersion: Number(res.liveVersion || 1),
                    baseline: res.baseline || cachedCustomHybrid.baseline,
                    live: res.live || cachedCustomHybrid.live,
                    merged: res.merged || cachedCustomHybrid.merged
                };
                renderSkinsCatalogAdmin();
                renderFxAuditLogsAdmin();
                broadcastConfigSync(cachedCustomHybrid.liveVersion, 'admin_skin_delete');
                setMsg('skin-msg', `🗑️ Skin ${skinId} dihapus dari katalog live.`);
            }
        } catch (err) {
            setMsg('skin-msg', err.message, true);
        }
    }

    function buildFinalCustomizationExportObject() {
        const merged = getMergedCustomConfigForAdmin();
        return {
            schemaVersion: 1,
            version: merged.version || '1.0.0',
            updatedAt: Date.now(),
            updatedAtWita: typeof formatWitaDateTime === 'function' ? formatWitaDateTime(Date.now()) : '',
            prices: merged.prices,
            toggles: merged.toggles,
            rules: merged.rules,
            avatars: merged.avatars,
            skins: merged.skins
        };
    }

    async function copyMergedCustomizationJson() {
        const txt = JSON.stringify(buildFinalCustomizationExportObject(), null, 2);
        try {
            await navigator.clipboard.writeText(txt);
            setMsg('cust-gh-msg', '✓ JSON Final (UTF-8 emoji utuh) berhasil disalin ke clipboard.');
        } catch (_) {
            setMsg('cust-gh-msg', 'Gagal menyalin otomatis. Gunakan tombol Unduh customization-config.json.', true);
        }
    }

    function downloadMergedCustomizationJson() {
        const txt = JSON.stringify(buildFinalCustomizationExportObject(), null, 2);
        const blob = new Blob([txt], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'customization-config.json';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 300);
        setMsg('cust-gh-msg', '✓ File customization-config.json diunduh (UTF-8).');
    }

    function clearLocalGithubPat() {
        try { localStorage.removeItem(ALTA_LOCAL_GH_PAT_KEY); } catch (_) {}
        const el = document.getElementById('cust-gh-pat');
        if (el) el.value = '';
        setMsg('cust-gh-msg', 'Token GitHub lokal telah dihapus.');
    }

    async function pushMergedCustomizationToGithub() {
        const el = document.getElementById('cust-gh-pat');
        const pat = String((el && el.value) || '').trim();
        if (!pat) return setMsg('cust-gh-msg', 'Masukkan Fine-Grained GitHub PAT terlebih dahulu (lokal saja).', true);
        try { localStorage.setItem(ALTA_LOCAL_GH_PAT_KEY, pat); } catch (_) {}
        const apiUrl = 'https://api.github.com/repos/konhi-px/SISTEM_ALTA/contents/customization-config.json';
        const headers = {
            'Authorization': `Bearer ${pat}`,
            'Accept': 'application/vnd.github+json',
            'Content-Type': 'application/json'
        };
        try {
            let sha = '';
            const getRes = await fetch(apiUrl, { headers });
            if (getRes.ok) {
                const meta = await getRes.json().catch(() => null);
                sha = (meta && meta.sha) || '';
            }
            const jsonText = JSON.stringify(buildFinalCustomizationExportObject(), null, 2);
            const utf8Bytes = new TextEncoder().encode(jsonText);
            let bin = '';
            utf8Bytes.forEach(b => { bin += String.fromCharCode(b); });
            const contentB64 = btoa(bin);
            const putBody = {
                message: `chore: sync customization-config.json (vLive ${cachedCustomHybrid.liveVersion || 1})`,
                content: contentB64,
                branch: 'main'
            };
            if (sha) putBody.sha = sha;
            const putRes = await fetch(apiUrl, { method: 'PUT', headers, body: JSON.stringify(putBody) });
            if (!putRes.ok) {
                const err = await putRes.json().catch(() => ({}));
                throw new Error(err.message || `HTTP ${putRes.status}`);
            }
            setMsg('cust-gh-msg', '✓ Arsip customization-config.json berhasil dipush ke konhi-px/SISTEM_ALTA (main)!');
        } catch (err) {
            setMsg('cust-gh-msg', `Gagal push GitHub: ${err.message}`, true);
        }
    }

    function applyThemePreset(presetId) {
        const p = THEME_PRESETS[presetId];
        if (!p) return;
        document.getElementById('theme-preset-pill').textContent = presetId;
        document.getElementById('thm-bg-main').value = p.bgMain;
        document.getElementById('thm-card-bg').value = p.cardBg;
        document.getElementById('thm-accent1').value = p.accent1;
        document.getElementById('thm-accent2').value = p.accent2;
        document.getElementById('thm-text-main').value = p.textMain;
        document.getElementById('thm-font').value = p.fontFamily;
        document.getElementById('thm-radius').value = p.borderRadius;
        document.getElementById('thm-glow').value = p.glowIntensity;
        previewThemeLive();
    }

    function previewThemeLive() {
        const bg = document.getElementById('thm-bg-main')?.value || '#090704';
        const ac1 = document.getElementById('thm-accent1')?.value || '#f5c542';
        const txt = document.getElementById('thm-text-main')?.value || '#f3ecd8';
        const rad = document.getElementById('thm-radius')?.value || '12';
        const glow = Number(document.getElementById('thm-glow')?.value || 1);
        document.getElementById('thm-radius-val').textContent = rad;
        document.getElementById('thm-glow-val').textContent = glow.toFixed(1);
        const box = document.getElementById('thm-live-preview-box');
        const tEl = document.getElementById('thm-prev-title');
        const sEl = document.getElementById('thm-prev-sub');
        if (tEl) { tEl.textContent = document.getElementById('thm-header-title')?.value || 'SISTEM - ALTA'; tEl.style.color = ac1; }
        if (sEl) { sEl.textContent = document.getElementById('thm-header-sub')?.value || ''; sEl.style.color = txt; }
        if (box) {
            box.style.background = bg;
            box.style.borderColor = ac1;
            box.style.borderRadius = `${rad}px`;
            box.style.boxShadow = `0 0 ${Math.round(18 * glow)}px ${ac1}44`;
        }
    }

    async function saveThemeConfig() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            await saveEcosystemPatch({
                themeConfig: {
                    presetId: document.getElementById('theme-preset-pill')?.textContent || 'custom',
                    bgMain: document.getElementById('thm-bg-main').value,
                    cardBg: document.getElementById('thm-card-bg').value,
                    accent1: document.getElementById('thm-accent1').value,
                    accent2: document.getElementById('thm-accent2').value,
                    textMain: document.getElementById('thm-text-main').value,
                    glowColor: document.getElementById('thm-accent1').value,
                    borderRadius: Number(document.getElementById('thm-radius').value) || 12,
                    glowIntensity: Number(document.getElementById('thm-glow').value) || 1,
                    fontFamily: document.getElementById('thm-font').value || 'Rajdhani',
                    headerTitle: document.getElementById('thm-header-title').value || 'SISTEM - ALTA',
                    headerSubtitle: document.getElementById('thm-header-sub').value || 'Jendela Jiwa & Statistik Karakter'
                }
            });
            setMsg('thm-msg', '🎨 Tema Live berhasil diterapkan ke game pemain!');
        } catch (err) {
            setMsg('thm-msg', err.message, true);
        }
    }

