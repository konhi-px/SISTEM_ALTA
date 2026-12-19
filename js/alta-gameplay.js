        /* ==========================================================================
           11. UTILITAS UMUM, LOG & DETAK PRESISI 250MS
           ========================================================================== */
        // OPTIMASI: ubah DOM hanya bila isinya benar-benar berbeda (hemat CPU & tombol tidak "berkedip" saat diketuk)
        function setHtmlIfChanged(el, html) {
            if (!el) return;
            if (el.__lastHtml === html) return;
            el.__lastHtml = html;
            el.innerHTML = html;
        }

        /* ---------- CADANGAN PROGRES MANUAL (KODE ALTA1:) ---------- */
        let importArmTimer = null;

        function encodeBackupCode() {
            worldState.schemaVersion = SAVE_SCHEMA;
            worldState.seasonNumber = Math.max(1, parseInt(worldState.seasonNumber, 10) || 1);
            worldState.seasonKey = isValidMonthKey(worldState.seasonKey) ? worldState.seasonKey : getCurrentMonthKey();
            worldState.prevLevel = Number.isFinite(Number(worldState.prevLevel)) && Number(worldState.prevLevel) >= 1
                ? Math.min(MAX_LEVEL, Math.floor(Number(worldState.prevLevel)))
                : null;
            worldState.prevFloor = Number.isFinite(Number(worldState.prevFloor)) && Number(worldState.prevFloor) >= 1
                ? Math.min(100, Math.floor(Number(worldState.prevFloor)))
                : null;
            const backupPayload = JSON.parse(JSON.stringify(worldState));
            compactWorldStateForStorage(backupPayload);
            if (typeof ALTA_VAULT !== 'undefined') {
                const hashes = ALTA_VAULT.computePillarHashesSync(backupPayload);
                const sealDigest = ALTA_VAULT.computeBackupSealDigest(hashes.merkleRoot, backupPayload);
                backupPayload.backupIntegrity = {
                    version: 1,
                    userHash: hashes.userHash,
                    goldHash: hashes.goldHash,
                    uangHash: hashes.uangHash,
                    itemHash: hashes.itemHash,
                    merkleRoot: hashes.merkleRoot,
                    sealDigest,
                    createdAt: Date.now()
                };
                const bytes = new TextEncoder().encode(JSON.stringify(backupPayload));
                let bin = '';
                for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
                const b64 = btoa(bin);
                const merkleTag = hashes.merkleRoot.slice(0, 16);
                const body = `${b64}.${merkleTag}`;
                return `ALTA3:${body}.${crc32(body)}`;
            }
            const bytes = new TextEncoder().encode(JSON.stringify(backupPayload));
            let bin = '';
            for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
            const b64 = btoa(bin);
            return 'ALTA2:' + b64 + '.' + crc32(b64);
        }

        function decodeBackupCode(code) {
            const clean = String(code || '').replace(/\s+/g, '');
            let payload;
            let expectedMerkleTag = null;
            let isAlta3 = false;
            if (clean.startsWith('ALTA3:')) {
                isAlta3 = true;
                const bodyWithCrc = clean.slice(6);
                const lastDot = bodyWithCrc.lastIndexOf('.');
                if (lastDot < 0) throw new Error('checksum');
                const body = bodyWithCrc.slice(0, lastDot);
                const crcPart = bodyWithCrc.slice(lastDot + 1);
                if (crc32(body) !== crcPart) throw new Error('checksum');
                const tagDot = body.lastIndexOf('.');
                if (tagDot < 0) throw new Error('checksum');
                payload = body.slice(0, tagDot);
                expectedMerkleTag = body.slice(tagDot + 1);
                if (!/^[a-f0-9]{16}$/.test(expectedMerkleTag)) throw new Error('checksum');
            } else if (clean.startsWith('ALTA2:')) {
                const body = clean.slice(6), dot = body.lastIndexOf('.');
                if (dot < 0 || crc32(body.slice(0, dot)) !== body.slice(dot + 1)) throw new Error('checksum');
                payload = body.slice(0, dot);
            } else if (clean.startsWith('ALTA1:')) {
                payload = clean.slice(6);
            } else throw new Error('format');
            const bin = atob(payload);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            const parsed = JSON.parse(new TextDecoder().decode(bytes));
            if (!parsed || typeof parsed !== 'object' || !parsed.player) throw new Error('isi');
            if ('seasonNumber' in parsed && parsed.seasonNumber !== undefined) {
                if (!Number.isInteger(parsed.seasonNumber) || parsed.seasonNumber < 1) throw new Error('seasonNumber');
            }
            if ('seasonKey' in parsed && parsed.seasonKey !== undefined) {
                if (!isValidMonthKey(parsed.seasonKey)) throw new Error('seasonKey');
            }
            if ('prevLevel' in parsed && parsed.prevLevel !== undefined && parsed.prevLevel !== null) {
                if (!Number.isInteger(parsed.prevLevel) || parsed.prevLevel < 1 || parsed.prevLevel > MAX_LEVEL) throw new Error('prevLevel');
            }
            if ('prevFloor' in parsed && parsed.prevFloor !== undefined && parsed.prevFloor !== null) {
                if (!Number.isInteger(parsed.prevFloor) || parsed.prevFloor < 1 || parsed.prevFloor > 100) throw new Error('prevFloor');
            }
            if (typeof ALTA_VAULT !== 'undefined') {
                ALTA_VAULT.verifyBackupPayloadIntegrity(parsed, { requireIntegrity: isAlta3 });
                if (isAlta3 && (!parsed.backupIntegrity || parsed.backupIntegrity.merkleRoot.slice(0, 16) !== expectedMerkleTag)) {
                    throw new Error('Merkle Root kode cadangan tidak cocok.');
                }
            }
            return parsed;
        }

        async function copyTextWithFallback(text, sourceEl = null) {
            if (navigator.clipboard && window.isSecureContext && navigator.clipboard.writeText) {
                try {
                    await navigator.clipboard.writeText(text);
                    return true;
                } catch (err) {
                    // Lanjut ke fallback execCommand untuk browser HP/iOS
                }
            }
            try {
                if (sourceEl && typeof sourceEl.focus === 'function') {
                    sourceEl.focus();
                    if (typeof sourceEl.select === 'function') sourceEl.select();
                    if (typeof sourceEl.setSelectionRange === 'function') {
                        sourceEl.setSelectionRange(0, text.length);
                    }
                    if (document.execCommand && document.execCommand('copy')) {
                        return true;
                    }
                }
            } catch (err) {
                // Lanjut ke fallback textarea sementara
            }
            try {
                const ta = document.createElement('textarea');
                ta.value = text;
                ta.setAttribute('readonly', '');
                ta.style.position = 'fixed';
                ta.style.top = '-9999px';
                ta.style.left = '-9999px';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.focus();
                ta.select();
                ta.setSelectionRange(0, text.length);
                const ok = Boolean(document.execCommand && document.execCommand('copy'));
                document.body.removeChild(ta);
                return ok;
            } catch (err) {
                return false;
            }
        }

        async function exportBackup() {
            const code = encodeBackupCode();
            const box = document.getElementById('inp-backup');
            box.value = code;
            box.focus();
            box.select();
            if (typeof box.setSelectionRange === 'function') {
                box.setSelectionRange(0, code.length);
            }
            const copied = await copyTextWithFallback(code, box);
            if (copied) {
                showToast('✓ Kode cadangan tersalin!');
            } else {
                showToast('Kode siap. Salin manual dari kotak.');
            }
            addLog('[CADANGAN] Kode cadangan progres dibuat (tersegel Merkle Root ALTA-Chain).', 'system');
            saveState();
        }

        function importBackup() {
            const box = document.getElementById('inp-backup');
            const btn = document.getElementById('btn-import-backup');
            let parsed;
            try {
                parsed = decodeBackupCode(box.value);
            } catch (e) {
                const detail = (e && e.message && e.message.includes('Merkle')) ? ` (${e.message})` : ' (checksum/Merkle tidak cocok/terpotong)';
                showToast(`Kode tidak valid. Tempel kode utuh yang diawali ALTA${detail}`, true);
                return;
            }
            // Dua langkah: tekan sekali untuk siap, tekan lagi untuk menimpa progres saat ini
            if (!btn.dataset.armed) {
                btn.dataset.armed = '1';
                btn.textContent = 'YAKIN? TEKAN LAGI';
                clearTimeout(importArmTimer);
                importArmTimer = setTimeout(() => {
                    delete btn.dataset.armed;
                    btn.textContent = 'Pulihkan dari Kode';
                }, 5000);
                showToast('Progres saat ini akan DITIMPA. Tekan lagi untuk lanjut.', true);
                return;
            }
            clearTimeout(importArmTimer);
            delete btn.dataset.armed;
            btn.textContent = 'Pulihkan dari Kode';
            try {
                const prevDeviceSeal = (worldState && worldState.altaChainSeal) ? worldState.altaChainSeal : null;
                const fallbackAccId = (worldState && isValidAltaAccountId(worldState.accountId))
                    ? normalizeAltaAccountId(worldState.accountId)
                    : generateAltaAccountId();
                const restored = sanitizeState(parsed);
                if (!isValidAltaAccountId(restored.accountId)) {
                    restored.accountId = fallbackAccId;
                }
                idbPutRecord({ id: IDB_ACCOUNT_KEY_ID, accountId: restored.accountId });
                delete restored.backupIntegrity;
                restored.altaChainSeal = prevDeviceSeal;
                restored.redeemedHashes = sanitizeRedeemHashList(
                    (Array.isArray(worldState && worldState.redeemedHashes) ? worldState.redeemedHashes : [])
                        .concat(Array.isArray(restored.redeemedHashes) ? restored.redeemedHashes : [])
                );
                // Amankan progres saat ini ke slot cadangan sebelum ditimpa
                try {
                    const cur = window.localStorage.getItem(STORAGE_KEY);
                    if (cur) window.localStorage.setItem(STORAGE_BACKUP_KEY, cur);
                } catch (e) {}
                lastBackupAt = Date.now();
                stopAutoWave();
                worldState = restored;
                wasDungeonSealed = false;
                userTouchedState = true;
                const now = Date.now();
                checkAndApplySeasonRollover(now);
                processEventLifecycle(now);
                processBatuanLifecycle(now);
                processBantuanLifecycle(now);
                processScrollBuffLifecycle(now);
                syncEventNotifDot();
                selectedFloor = worldState.player.unlockedFloor || 1;
                box.value = '';
                addLog(`[CADANGAN] Progres dipulihkan dari kode cadangan terverifikasi (${restored.player.name}, Lv. ${worldState.player.level}).`, 'system');
                flushSaveStrict({ userAction: true, forceOverwrite: true, pillar: 'backup_restore', reason: 'Pulihkan Kode Cadangan ALTA-Chain' });
                renderStatic();
                if (appMode === 'quiz') {
                    if (typeof renderQuizView === 'function') renderQuizView();
                } else {
                    if (activeTab === 'dungeon') renderDungeonView();
                    if (activeTab === 'toko') renderTokoView();
                    if (activeTab === 'chars') {
                        if (systemSubTab === 'log') renderLogView();
                        else renderCharsView();
                    }
                }
                maybeShowSeasonRecapModal();
                showToast(`✓ Progres ${restored.player.name} dipulihkan & disegel ALTA-Chain!`);
            } catch (e) {
                showToast('Gagal memulihkan. Progres saat ini tidak diubah.', true);
            }
        }

        function sanitizeRedeemHashList(list) {
            if (!Array.isArray(list)) return [];
            const seen = new Set();
            const out = [];
            list.forEach(h => {
                const norm = String(h == null ? '' : h).trim().toLowerCase();
                if (/^[a-f0-9]{64}$/.test(norm) && !seen.has(norm)) {
                    seen.add(norm);
                    out.push(norm);
                }
            });
            return out;
        }

        /* ---------- RESET LEVEL → 1 (HANYA TERSEDIA DI LV. MAX) ---------- */
        let resetLevelArmTimer = null;

        function disarmResetLevelButton() {
            const btn = document.getElementById('btn-reset-level');
            clearTimeout(resetLevelArmTimer);
            resetLevelArmTimer = null;
            if (btn && btn.dataset.armed) {
                delete btn.dataset.armed;
                btn.textContent = '⟲ Reset Lv. → 1';
            }
        }

        function resetLevelToOne() {
            const char = worldState.player;
            const btn = document.getElementById('btn-reset-level');
            if (char.level < MAX_LEVEL) {
                showToast(`Reset Level hanya tersedia di Lv. ${MAX_LEVEL} (MAX)!`, true);
                return;
            }
            if (worldState.activeBattle && !worldState.activeBattle.finished) {
                showToast('Keluar dari pertarungan Menara dulu sebelum reset level!', true);
                return;
            }
            // Dua langkah: tekan sekali untuk siap, tekan lagi untuk mengeksekusi
            if (!btn.dataset.armed) {
                btn.dataset.armed = '1';
                btn.textContent = 'YAKIN? TEKAN LAGI';
                clearTimeout(resetLevelArmTimer);
                resetLevelArmTimer = setTimeout(disarmResetLevelButton, 5000);
                showToast(`Level ${char.level} akan kembali ke Lv. 1. Tekan lagi untuk lanjut.`, true);
                return;
            }
            disarmResetLevelButton();

            const oldLv = char.level;
            char.level = 1;
            char.exp = 0;
            STAT_KEYS.forEach(k => { char.alloc[k] = 0; });
            char.sp = 10;
            char.exhausted = false;
            char.debuffs = [];
            char.hpAccumMs = 0;
            char.mpAccumMs = 0;
            wasDungeonSealed = false;
            const st = computeStats(char);
            char.hp = st.maxHp;
            char.mp = st.maxMp;

            addLog(`[RESET LEVEL] ${char.name} mereset level dari Lv. ${oldLv} ke Lv. 1 (EXP 0, SP dikembalikan ke 10). Job, Elemen, Skill, dan progres Menara tetap aman.`, 'system');
            saveState();
            if (typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.scheduleSync === 'function') {
                ALTA_CLOUD_KEY.scheduleSync({ urgent: true, allowLowerOverwrite: true });
            }
            renderStatic();
            showToast(`⟲ Level direset ke Lv. 1 (SP: 10)`);
        }

        // OPTIMASI: tulis teks hanya jika berbeda (hindari re-layout tiap 250ms)
        function setText(id, value) {
            const el = document.getElementById(id);
            if (!el) return;
            const t = String(value);
            if (el.textContent !== t) el.textContent = t;
        }

        /* ---------- SKILL, POTION & TOKO ---------- */
        function addCatalogSkill(char, k) {
            const isTiered = Boolean(k.tierCode) || k.tier === 'Klasik' || Boolean(k.id);
            const item = {
                id: Date.now() + Math.floor(Math.random() * 100000),
                name: k.name,
                tier: k.tier,
                type: k.type,
                effectKind: k.effectKind || 'dmg_phys',
                mp: k.type === 'Aktif' ? (isTiered ? Math.max(0, Number(k.mp) || 0) : enforceSkillMpByTier(k.tier, k.mp)) : 0,
                passiveStat: k.passiveStat || 'atk',
                passiveVal: k.passiveVal || 5
            };
            if (k.id) item.catalogId = k.id;
            if (k.tierCode) item.tierCode = k.tierCode;
            if (k.skillKind) item.skillKind = k.skillKind;
            if (k.cdSec > 0) item.cdSec = k.cdSec;
            if (k.meta) item.meta = k.meta;
            if (k.stats && typeof k.stats === 'object') item.stats = JSON.parse(JSON.stringify(k.stats));
            if (k.spec) item.spec = JSON.parse(JSON.stringify(k.spec));
            if (k.desc) item.desc = k.desc;
            char.skills.push(item);
        }

        function grantRandomSkill(char, m) {
            const pool = SKILL_CATALOG.filter(k => !hasCatalogSkill(char, k));
            if (pool.length === 0) {
                char.sealed = (char.sealed || 0) + 1;
                appendBattleLog(`✦ ${m.name} tumbang! Semua skill sudah dimiliki, diganti +1 Artefak Tersegel.`, 'text-purple-300 font-bold');
                return;
            }
            const bst = char.bounty ? 2 : 1; // Kontrak Guild aktif: peluang Tier III-V / Unique / Ultimate x2
            const wt = {
                'Tier I': 6, 'Tier II': 5, 'Tier III': 3 * bst, 'Tier IV': 2 * bst, 'Tier V': 1 * bst,
                'Skill': 6, 'Unique Skill': 3 * bst, 'Ultimate Skill': 1 * bst
            };
            let r = Math.random() * pool.reduce((a, k) => a + (wt[k.tier] || 1), 0);
            let pick = pool[pool.length - 1];
            for (const k of pool) { r -= (wt[k.tier] || 1); if (r <= 0) { pick = k; break; } }
            addCatalogSkill(char, pick);
            appendBattleLog(`✦ MONSTER UNIK tumbang! Memperoleh skill acak [${pick.tier}] ${pick.name}!`, 'text-purple-300 font-bold');
            addLog(`[OTAK AI] ${char.name} memperoleh [${pick.tier}] ${pick.name} dari Monster Unik.`, 'ai');
            showToast(`✦ Skill baru: ${pick.name}!`);
        }

        function applyPotion(kind) {
            const char = worldState.player;
            if (!ALTA_KV_CATALOG.isPotionActive(kind)) {
                return { ok: false, msg: 'Potion ini sedang dinonaktifkan atau telah dihapus Admin.' };
            }
            const ptDef = ALTA_KV_CATALOG.getPotionDef(kind) || { id: kind, name: kind, effectType: kind === 'mp' ? 'mp_pct' : (kind === 'elixir' ? 'heal' : 'hp_pct'), effectValue: kind === 'o2' ? 80 : (kind === 'elixir' ? 25 : 40), activeDurationSec: kind === 'o2' ? 12 : 0 };
            const st = computeStats(char);
            if ((char.potions[kind] || 0) <= 0) return { ok: false, msg: `${ptDef.name} habis! Beli atau racik di Toko.` };

            const effType = ptDef.effectType || 'hp_pct';
            const effVal = Math.max(1, Number(ptDef.effectValue) || 40);
            const effPct = effVal > 1 ? effVal / 100 : effVal;

            if (kind === 'hp' || (kind !== 'elixir' && kind !== 'o2' && effType === 'hp_pct')) {
                if (char.hp >= st.maxHp) return { ok: false, msg: 'HP sudah penuh.' };
                const amt = calcEffectiveHeal(char, Math.max(1, Math.round(st.maxHp * effPct)));
                applyHpChange(char, amt, { stats: st });
                char.potions[kind] -= 1;
                const after = computeStats(char);
                if (wasDungeonSealed && !after.isDungeonSealed) {
                    wasDungeonSealed = false;
                    addLog(`[OTAK AI] HP ${char.name} mencapai 35%. Segel sementara MENARA ALTA dibuka kembali!`, 'ai');
                }
                return { ok: true, msg: `${ptDef.name} memulihkan +${amt} HP.` };
            }
            if (kind === 'elixir' || effType === 'heal') {
                const hasDebuffs = Array.isArray(char.debuffs) && char.debuffs.length > 0;
                if (char.hp >= st.maxHp && char.mp >= st.maxMp && !hasDebuffs) {
                    return { ok: false, msg: 'HP, MP, dan kondisi tubuh sudah prima.' };
                }
                const hpAmt = calcEffectiveHeal(char, Math.max(1, Math.round(st.maxHp * effPct)));
                const prevHp = char.hp;
                applyHpChange(char, hpAmt, { stats: st });
                const gainedHp = Math.max(0, char.hp - prevHp);

                const mpAmt = calcAlchemyMpRecovery(char, Math.max(1, Math.round(st.maxMp * effPct)));
                const prevMp = char.mp;
                char.mp = Math.min(st.maxMp, Number((char.mp + mpAmt).toFixed(2)));
                const gainedMp = Number((char.mp - prevMp).toFixed(2));

                const curedCount = hasDebuffs ? char.debuffs.length : 0;
                char.debuffs = [];
                char.potions[kind] -= 1;
                if (char.exhausted && char.mp >= Math.ceil(st.maxMp * 0.25)) char.exhausted = false;
                const after = computeStats(char);
                if (wasDungeonSealed && !after.isDungeonSealed) {
                    wasDungeonSealed = false;
                    addLog(`[OTAK AI] HP ${char.name} mencapai 35%. Segel sementara MENARA ALTA dibuka kembali!`, 'ai');
                }
                return {
                    ok: true,
                    msg: `${ptDef.name} memulihkan +${gainedHp} HP, +${gainedMp} MP${curedCount > 0 ? ` & menghapus ${curedCount} debuff` : ''}.`
                };
            }
            if (effType === 'atk_flat' || effType === 'buff') {
                const now = Date.now();
                if (!worldState.scrollBuff || typeof worldState.scrollBuff !== 'object') {
                    worldState.scrollBuff = { activeBuffs: [], lastTickAt: now };
                }
                if (!Array.isArray(worldState.scrollBuff.activeBuffs)) worldState.scrollBuff.activeBuffs = [];
                if (worldState.scrollBuff.activeBuffs.some(a => a && a.id === kind && a.remainingMs > 0)) {
                    return { ok: false, msg: `${ptDef.name} masih aktif!` };
                }
                const durSec = Math.max(10, Number(ptDef.activeDurationSec) || 60);
                char.potions[kind] -= 1;
                worldState.scrollBuff.activeBuffs.push({ id: kind, startedAt: now, remainingMs: durSec * 1000 });
                worldState.scrollBuff.lastTickAt = now;
                return { ok: true, msg: `${ptDef.name} aktif (+${effVal} ATK selama ${durSec}d tempur).` };
            }
            if (kind !== 'o2' && char.mp >= st.maxMp) return { ok: false, msg: 'MP sudah penuh.' };
            const prevMp = char.mp;
            const mpPctVal = kind === 'o2' ? (effVal > 1 ? effVal / 100 : effVal) : effPct;
            const amt = calcAlchemyMpRecovery(char, Math.max(1, Math.round(st.maxMp * mpPctVal)));
            char.mp = Math.min(st.maxMp, Number((char.mp + amt).toFixed(2)));
            const gainedMp = Number((char.mp - prevMp).toFixed(2));
            char.potions[kind] -= 1;
            if (kind === 'o2') {
                const o2Turns = Math.max(1, Math.min(24, Math.round(Number(ptDef.activeDurationSec) || 12)));
                char.o2Turns = o2Turns;
                if (char.exhausted && char.mp >= Math.ceil(st.maxMp * 0.25)) char.exhausted = false;
                return {
                    ok: true,
                    msg: gainedMp > 0
                        ? `${ptDef.name} memulihkan +${gainedMp} MP & mengaktifkan buff Oksigen (${o2Turns} giliran).`
                        : `${ptDef.name} mengaktifkan buff Oksigen (${o2Turns} giliran).`
                };
            }
            if (char.exhausted && char.mp >= Math.ceil(st.maxMp * 0.25)) char.exhausted = false;
            return { ok: true, msg: `${ptDef.name} memulihkan +${amt} MP.` };
        }

        function usePotionField(kind) {
            const r = applyPotion(kind);
            showToast(r.msg, !r.ok);
            if (r.ok) { saveState(); renderStatic(); renderTokoView(); }
        }

        function battleUsePotion(kind) {
            const b = worldState.activeBattle;
            if (!b || b.finished) return;
            const r = applyPotion(kind);
            if (!r.ok) { appendBattleLog(r.msg, 'text-amber-300'); return; }
            b.defending = false;
            appendBattleLog(`🧪 ${r.msg} (memakai giliran)`, 'text-emerald-300');
            monsterTurn();
        }

        let tokoBuyQtyMap = {};
        function getTokoBuyQty(id, maxAllow = 1) {
            const maxQ = Math.max(1, Math.floor(Number(maxAllow) || 1));
            const cur = Math.max(1, parseInt(tokoBuyQtyMap[id], 10) || 1);
            return Math.min(maxQ, cur);
        }
        function setTokoBuyQty(id, qty, maxAllow = 99) {
            const maxQ = Math.max(1, Math.floor(Number(maxAllow) || 1));
            tokoBuyQtyMap[id] = Math.max(1, Math.min(maxQ, Math.floor(Number(qty) || 1)));
            renderTokoView();
        }
        if (typeof window !== 'undefined') window.setTokoBuyQty = setTokoBuyQty;

        async function persistEconomyShopPurchase(reason) {
            try {
                if (typeof flushSaveStrict === 'function') {
                    const sr = flushSaveStrict({ userAction: true, forceOverwrite: true, pillar: 'shop', reason: reason || 'Transaksi Toko Resmi' });
                    if (sr && sr.sealPromise) await sr.sealPromise.catch(() => {});
                } else {
                    saveState({ userAction: true });
                }
                if (typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.uploadSaveToKv === 'function') {
                    await ALTA_CLOUD_KEY.uploadSaveToKv({ immediate: true, economyMutation: true }).catch(() => {});
                }
            } catch (_) {}
        }

        async function buyPotion(id, rawQty) {
            const char = worldState.player;
            const pt = POTIONS.find(x => x.id === id);
            if (!pt) { showToast('Potion tidak tersedia saat ini.', true); return; }
            if (typeof ALTA_ECOSYSTEM !== 'undefined') {
                if (ALTA_ECOSYSTEM.isBuyingOfficialShop && ALTA_ECOSYSTEM.isBuyingOfficialShop()) {
                    showToast('Transaksi sebelumnya masih berjalan...', true);
                    return;
                }
                if (!ALTA_ECOSYSTEM.isItemVisibleInShop(id, pt)) {
                    showToast('Item sedang habis stok atau dinonaktifkan.', true);
                    return;
                }
                const ov = ALTA_ECOSYSTEM.getItemOverride(id);
                const reqRank = (ov && ov.requiredRank) || pt.requiredRank || '';
                if (!ALTA_ECOSYSTEM.meetsRankGate(reqRank, char.rankTier || 'F', 'shop')) {
                    showToast(`Butuh minimal Rank ${reqRank} untuk membeli ${pt.name}!`, true);
                    return;
                }
            }
            const curQty = (char.potions && char.potions[id]) || 0;
            const remainCap = Math.max(0, POTION_CAP - curQty);
            if (remainCap <= 0) { showToast(`${pt.name} sudah maksimal (${POTION_CAP}).`, true); return; }
            const qty = Math.max(1, Math.min(remainCap, parseInt(rawQty ?? getTokoBuyQty(id, remainCap), 10) || 1));
            const canonicalPrice = typeof ALTA_ECOSYSTEM !== 'undefined' ? ALTA_ECOSYSTEM.getCanonicalShopPrice(id, pt.price) : pt.price;
            const estTotal = canonicalPrice * qty;
            if (char.gold < estTotal) { showToast(`Gold kurang! Butuh ${estTotal}.`, true); return; }
            let buyRes = null;
            if (typeof ALTA_ECOSYSTEM !== 'undefined') {
                buyRes = await ALTA_ECOSYSTEM.buyFromOfficialShop({ itemId: id, quantity: qty, fallbackPrice: canonicalPrice });
                if (!buyRes.ok) {
                    showToast(buyRes.error || 'Pembelian gagal.', true);
                    renderTokoView();
                    return;
                }
            }
            const actualQty = Math.max(1, parseInt(buyRes?.data?.quantity, 10) || qty);
            const totalCost = Math.max(0, Math.floor(Number(buyRes?.data?.totalCost ?? (canonicalPrice * actualQty)) || 0));
            if (!char.potions || typeof char.potions !== 'object') char.potions = {};
            char.potions[id] = curQty + actualQty;
            if (!char.stats || typeof char.stats !== 'object') char.stats = { uniqueKills: 0, goldSpent: 0 };
            if (!buyRes || !buyRes.goldSpentUpdated) {
                char.stats.goldSpent = (char.stats.goldSpent || 0) + totalCost;
            }
            tokoBuyQtyMap[id] = 1;
            addLog(`[TOKO] ${char.name} membeli ${pt.name} x${actualQty} (-${totalCost} Gold).`, 'system');
            showToast(`✓ ${pt.name} x${actualQty} dibeli!`);
            await persistEconomyShopPurchase(`Beli ${pt.name} x${actualQty}`);
            if (typeof ALTA_GDRIVE_SYNC !== 'undefined') ALTA_GDRIVE_SYNC.notifyMilestone('transaction');
            renderTokoView();
            renderStatic();
            if (typeof ALTA_KV_CATALOG !== 'undefined') ALTA_KV_CATALOG.syncPotionButtonsUI();
        }

        async function buyCustomConsumable(id, rawQty) {
            const char = worldState.player;
            const cc = CUSTOM_CONSUMABLE_CATALOG.find(x => x.id === id);
            if (!char || !cc) { showToast('Item tidak tersedia saat ini.', true); return; }
            if (typeof ALTA_ECOSYSTEM !== 'undefined') {
                if (ALTA_ECOSYSTEM.isBuyingOfficialShop && ALTA_ECOSYSTEM.isBuyingOfficialShop()) {
                    showToast('Transaksi sebelumnya masih berjalan...', true);
                    return;
                }
                if (!ALTA_ECOSYSTEM.isItemVisibleInShop(id, cc)) {
                    showToast('Item sedang habis stok atau dinonaktifkan.', true);
                    return;
                }
                const ov = ALTA_ECOSYSTEM.getItemOverride(id);
                const reqRank = (ov && ov.requiredRank) || cc.requiredRank || '';
                if (!ALTA_ECOSYSTEM.meetsRankGate(reqRank, char.rankTier || 'F', 'shop')) {
                    showToast(`Butuh minimal Rank ${reqRank} untuk membeli ${cc.name}!`, true);
                    return;
                }
            }
            if (!char.consumables || typeof char.consumables !== 'object') char.consumables = {};
            const curQty = Math.max(0, parseInt(char.consumables[id], 10) || 0);
            const remainCap = Math.max(0, POTION_CAP - curQty);
            if (remainCap <= 0) { showToast(`${cc.name} sudah maksimal (${POTION_CAP}).`, true); return; }
            const qty = Math.max(1, Math.min(remainCap, parseInt(rawQty ?? getTokoBuyQty(id, remainCap), 10) || 1));
            const canonicalPrice = typeof ALTA_ECOSYSTEM !== 'undefined' ? ALTA_ECOSYSTEM.getCanonicalShopPrice(id, cc.price) : cc.price;
            const estTotal = canonicalPrice * qty;
            if (char.gold < estTotal) { showToast(`Gold kurang! Butuh ${estTotal}.`, true); return; }
            let buyRes = null;
            if (typeof ALTA_ECOSYSTEM !== 'undefined') {
                buyRes = await ALTA_ECOSYSTEM.buyFromOfficialShop({ itemId: id, quantity: qty, fallbackPrice: canonicalPrice });
                if (!buyRes.ok) {
                    showToast(buyRes.error || 'Pembelian gagal.', true);
                    renderTokoView();
                    return;
                }
            }
            const actualQty = Math.max(1, parseInt(buyRes?.data?.quantity, 10) || qty);
            const totalCost = Math.max(0, Math.floor(Number(buyRes?.data?.totalCost ?? (canonicalPrice * actualQty)) || 0));
            char.consumables[id] = curQty + actualQty;
            if (!char.stats || typeof char.stats !== 'object') char.stats = { uniqueKills: 0, goldSpent: 0 };
            if (!buyRes || !buyRes.goldSpentUpdated) {
                char.stats.goldSpent = (char.stats.goldSpent || 0) + totalCost;
            }
            tokoBuyQtyMap[id] = 1;
            addLog(`[TOKO] ${char.name} membeli ${cc.name} x${actualQty} (-${totalCost} Gold).`, 'system');
            showToast(`✓ ${cc.name} x${actualQty} dibeli!`);
            await persistEconomyShopPurchase(`Beli ${cc.name} x${actualQty}`);
            if (typeof ALTA_GDRIVE_SYNC !== 'undefined') ALTA_GDRIVE_SYNC.notifyMilestone('transaction');
            renderTokoView();
            renderStatic();
        }

        function useCustomConsumable(id) {
            const char = worldState.player;
            const cc = CUSTOM_CONSUMABLE_CATALOG.find(x => x.id === id);
            if (!char || !cc) { showToast('Item sedang dinonaktifkan atau dihapus Admin.', true); return; }
            const guard = (typeof ALTA_CombatGuard !== 'undefined')
                ? ALTA_CombatGuard.authorize({ mode: 'consumable', action: 'custom_consumable', itemId: id, minIntervalMs: 120 })
                : { ok: true, token: '' };
            if (!guard.ok) return;
            if (!char.consumables || (parseInt(char.consumables[id], 10) || 0) <= 0) {
                showToast(`Stok ${cc.name} kosong!`, true);
                return;
            }
            const st = computeStats(char);
            const effType = cc.effectType || 'special';
            const effVal = Math.max(1, Number(cc.effectValue) || 25);
            const effPct = effVal > 1 ? effVal / 100 : effVal;

            if (effType === 'hp_pct') {
                if (char.hp >= st.maxHp) { showToast('HP sudah penuh.', true); return; }
                const amt = calcEffectiveHeal(char, Math.max(1, Math.round(st.maxHp * effPct)));
                applyHpChange(char, amt, { stats: st });
                showToast(`${cc.icon || '🎁'} ${cc.name} memulihkan +${amt} HP!`);
            } else if (effType === 'mp_pct') {
                if (char.mp >= st.maxMp) { showToast('MP sudah penuh.', true); return; }
                const amt = calcAlchemyMpRecovery(char, Math.max(1, Math.round(st.maxMp * effPct)));
                char.mp = Math.min(st.maxMp, Number((char.mp + amt).toFixed(2)));
                if (char.exhausted && char.mp >= Math.ceil(st.maxMp * 0.25)) char.exhausted = false;
                showToast(`${cc.icon || '🎁'} ${cc.name} memulihkan +${amt} MP!`);
            } else if (effType === 'heal') {
                const hpAmt = calcEffectiveHeal(char, Math.max(1, Math.round(st.maxHp * effPct)));
                const mpAmt = calcAlchemyMpRecovery(char, Math.max(1, Math.round(st.maxMp * effPct)));
                applyHpChange(char, hpAmt, { stats: st });
                char.mp = Math.min(st.maxMp, Number((char.mp + mpAmt).toFixed(2)));
                char.debuffs = [];
                showToast(`${cc.icon || '🎁'} ${cc.name} memulihkan +${hpAmt} HP & +${mpAmt} MP!`);
            } else if (effType === 'atk_flat' || effType === 'buff') {
                const now = Date.now();
                if (!worldState.scrollBuff || typeof worldState.scrollBuff !== 'object') {
                    worldState.scrollBuff = { activeBuffs: [], lastTickAt: now };
                }
                if (!Array.isArray(worldState.scrollBuff.activeBuffs)) worldState.scrollBuff.activeBuffs = [];
                if (worldState.scrollBuff.activeBuffs.some(a => a && a.id === id && a.remainingMs > 0)) {
                    showToast(`${cc.name} masih aktif!`, true);
                    return;
                }
                const durSec = Math.max(10, Number(cc.activeDurationSec) || 60);
                worldState.scrollBuff.activeBuffs.push({ id, startedAt: now, remainingMs: durSec * 1000 });
                worldState.scrollBuff.lastTickAt = now;
                showToast(`${cc.icon || '🎁'} ${cc.name} aktif (+${effVal} ATK selama ${durSec}d tempur)!`);
            } else {
                const hpAmt = calcEffectiveHeal(char, Math.max(1, Math.round(st.maxHp * 0.25)));
                const mpAmt = calcAlchemyMpRecovery(char, Math.max(1, Math.round(st.maxMp * 0.25)));
                applyHpChange(char, hpAmt, { stats: st });
                char.mp = Math.min(st.maxMp, Number((char.mp + mpAmt).toFixed(2)));
                showToast(`${cc.icon || '🎁'} ${cc.name} memulihkan +${hpAmt} HP & +${mpAmt} MP!`);
            }

            if (typeof ALTA_VFX_HOST !== 'undefined') {
                ALTA_VFX_HOST.play({ guardToken: guard.token, itemId: id, label: cc.name, color: '#34d399' });
            }
            const nextQ = Math.max(0, (parseInt(char.consumables[id], 10) || 0) - 1);
            if (nextQ <= 0) delete char.consumables[id];
            else char.consumables[id] = nextQ;
            saveState();
            renderStatic();
            renderCharsExtra();
            renderTokoView();
        }

        async function buyShopSkill(id) {
            const char = worldState.player;
            const k = SKILL_CATALOG.find(x => x.id === id);
            if (!k) return;
            if (hasCatalogSkill(char, k)) { showToast('Skill ini sudah dimiliki.', true); return; }
            if (typeof ALTA_ECOSYSTEM !== 'undefined') {
                if (ALTA_ECOSYSTEM.isBuyingOfficialShop && ALTA_ECOSYSTEM.isBuyingOfficialShop()) {
                    showToast('Transaksi sebelumnya masih berjalan...', true);
                    return;
                }
                if (!ALTA_ECOSYSTEM.isItemVisibleInShop(id, k)) {
                    showToast('Skill sedang habis stok atau dinonaktifkan.', true);
                    return;
                }
                const ov = ALTA_ECOSYSTEM.getItemOverride(id);
                const reqRank = (ov && ov.requiredRank) || k.requiredRank || '';
                if (!ALTA_ECOSYSTEM.meetsRankGate(reqRank, char.rankTier || 'F', 'shop')) {
                    showToast(`Butuh minimal Rank ${reqRank} untuk mempelajari ${k.name}!`, true);
                    return;
                }
            }
            const canonicalPrice = typeof ALTA_ECOSYSTEM !== 'undefined' ? ALTA_ECOSYSTEM.getCanonicalShopPrice(id, k.price) : k.price;
            if (char.gold < canonicalPrice) { showToast(`Gold kurang! Butuh ${canonicalPrice}.`, true); return; }
            let buyRes = null;
            if (typeof ALTA_ECOSYSTEM !== 'undefined') {
                buyRes = await ALTA_ECOSYSTEM.buyFromOfficialShop({ itemId: id, quantity: 1, fallbackPrice: canonicalPrice });
                if (!buyRes.ok) {
                    showToast(buyRes.error || 'Pembelian gagal.', true);
                    renderTokoView();
                    return;
                }
            }
            const totalCost = Math.max(0, Math.floor(Number(buyRes?.data?.totalCost ?? canonicalPrice) || 0));
            if (!char.stats || typeof char.stats !== 'object') char.stats = { uniqueKills: 0, goldSpent: 0 };
            if (!buyRes || !buyRes.goldSpentUpdated) {
                char.stats.goldSpent = (char.stats.goldSpent || 0) + totalCost;
            }
            addCatalogSkill(char, k);
            addLog(`[TOKO] ${char.name} membeli skill [${k.tier}] ${k.name} (-${totalCost} Gold).`, 'system');
            showToast(`✓ Skill ${k.name} dibeli!`);
            await persistEconomyShopPurchase(`Beli Skill ${k.name}`);
            if (typeof ALTA_GDRIVE_SYNC !== 'undefined') ALTA_GDRIVE_SYNC.notifyMilestone('transaction');
            renderTokoView();
            renderStatic();
        }

        let tokoSkillFilter = 'all';
        let tokoArtFilter = 'all';
        let tokoSellCatFilter = 'all';
        let tokoSellTierFilter = 'all';
        let tokoSellQtyMap = {};
        let sellTxInProgress = false;
        let pendingSellRequest = null;

        function setTokoFilter(kind, tier) {
            if (kind === 'skill') tokoSkillFilter = tier;
            else if (kind === 'art') tokoArtFilter = tier;
            renderTokoView();
        }

        function setTokoSellFilter(kind, val) {
            if (kind === 'cat') tokoSellCatFilter = val;
            else if (kind === 'tier') tokoSellTierFilter = val;
            renderTokoView();
        }

        const PROTECTED_JOB_SKILL_NAMES = Object.values(JOB_SKILLS).map(j => j.name);
        const PROTECTED_BOSS_SKILL_NAMES = BOSS_AWAKENED_SKILLS.map(s => s.name);

        function calcSellUnitPrice(officialBuyPrice) {
            const p = Number(officialBuyPrice);
            if (!Number.isFinite(p) || p <= 0) return null;
            return Math.floor(p * 0.9);
        }

        function getCatalogSkillForOwned(sk) {
            if (!sk || typeof sk !== 'object') return null;
            const normName = String(sk.name || '').replace(/\bATLA\b/g, 'ALTA');
            if (sk.catalogId) {
                const byId = SKILL_CATALOG.find(k => k.id === sk.catalogId);
                if (byId) return byId;
            }
            if (sk.tierCode || /^Tier [IV]+$/.test(String(sk.tier || ''))) {
                const byTieredName = SKILL_CATALOG.find(k => k.code && (k.name === sk.name || k.name === normName) && (!sk.tier || k.tier === sk.tier));
                if (byTieredName) return byTieredName;
            }
            return SKILL_CATALOG.find(k => !k.tierCode && (k.name === sk.name || k.name === normName) && k.tier === sk.tier) || null;
        }

        function isSkillProtected(sk) {
            if (!sk || typeof sk !== 'object') return { protected: true, reason: 'Data skill tidak valid.' };
            if (sk.protected || sk.isProtected || sk.locked || sk.permanent || sk.noSell) {
                return { protected: true, reason: 'Skill berstatus protected / permanen.' };
            }
            if (['job', 'quest', 'achievement', 'event', 'boss', 'starter'].includes(sk.source)) {
                return { protected: true, reason: `Skill ${sk.source} permanen tidak dapat dijual.` };
            }
            if (Number(sk.id) === 101 || Number(sk.id) === 102) {
                return { protected: true, reason: 'Skill awal bawaan karakter dilindungi sistem.' };
            }
            const normName = String(sk.name || '').replace(/\bATLA\b/g, 'ALTA');
            if (PROTECTED_JOB_SKILL_NAMES.includes(normName)) {
                return { protected: true, reason: 'Skill permanen Job tidak dapat dijual.' };
            }
            if (PROTECTED_BOSS_SKILL_NAMES.includes(normName)) {
                return { protected: true, reason: 'Skill Kebangkitan Boss (tanpa harga resmi) dilindungi.' };
            }
            return { protected: false, reason: '' };
        }

        function getSellAssetInspection(char, category, refId) {
            if (!char || typeof char !== 'object') {
                return { ok: false, category, refId, name: 'Aset Tidak Dikenal', tierLabel: '-', tierFilterKey: 'classic', ownedQty: 0, buyPrice: null, unitSellPrice: null, stackable: false, requiresConfirm: false, reason: 'Data karakter tidak ditemukan.' };
            }

            if (category === 'item') {
                const pt = POTIONS.find(x => x.id === refId);
                if (pt) {
                    const ownedQty = Math.max(0, parseInt((char.potions && char.potions[pt.id]) || 0, 10) || 0);
                    const buyPrice = Number(pt.price);
                    const unitSellPrice = calcSellUnitPrice(buyPrice);
                    const hasPrice = Number.isFinite(buyPrice) && buyPrice > 0 && Number.isFinite(unitSellPrice) && unitSellPrice > 0;
                    let ok = ownedQty > 0 && hasPrice;
                    let reason = '';
                    if (ownedQty <= 0) { ok = false; reason = 'Item tidak dimiliki pemain.'; }
                    else if (!hasPrice) { ok = false; reason = 'Item tidak memiliki harga beli resmi.'; }
                    return {
                        ok,
                        category: 'item',
                        refId: pt.id,
                        name: pt.name,
                        slotLabel: 'Potion',
                        tierLabel: 'Umum',
                        tierCode: '',
                        tierFilterKey: 'classic',
                        desc: pt.desc,
                        ownedQty,
                        stackable: true,
                        buyPrice: hasPrice ? buyPrice : null,
                        unitSellPrice: hasPrice ? unitSellPrice : null,
                        requiresConfirm: false,
                        reason
                    };
                }
                if (refId === 'o2') {
                    const ownedQty = Math.max(0, parseInt((char.potions && char.potions.o2) || 0, 10) || 0);
                    return {
                        ok: false, category: 'item', refId: 'o2', name: 'Potion Oksigen Prima',
                        slotLabel: 'Alkimia', tierLabel: 'Racikan', tierCode: '', tierFilterKey: 'classic',
                        desc: 'Pulihkan 80% MP & buff Oksigen.', ownedQty, stackable: true,
                        buyPrice: null, unitSellPrice: null, requiresConfirm: false,
                        reason: 'Item racikan Alkimia tidak memiliki harga beli resmi Toko.'
                    };
                }
                if (refId === 'elixir') {
                    const ownedQty = Math.max(0, parseInt((char.potions && char.potions.elixir) || 0, 10) || 0);
                    return {
                        ok: false, category: 'item', refId: 'elixir', name: 'Elixir Pemurni',
                        slotLabel: 'Khusus / Alkimia', tierLabel: 'Khusus', tierCode: '', tierFilterKey: 'classic',
                        desc: 'Pulihkan +25% HP/MP & hapus debuff.', ownedQty, stackable: true,
                        buyPrice: null, unitSellPrice: null, requiresConfirm: false,
                        reason: 'Item khusus / racikan tidak memiliki harga beli resmi Toko.'
                    };
                }
                if (refId === 'sealed') {
                    const ownedQty = Math.max(0, parseInt(char.sealed || 0, 10) || 0);
                    return {
                        ok: false, category: 'item', refId: 'sealed', name: 'Artefak Tersegel',
                        slotLabel: 'Drop Menara', tierLabel: 'Khusus', tierCode: '', tierFilterKey: 'classic',
                        desc: 'Gunakan di Fusi & Appraisal.', ownedQty, stackable: true,
                        buyPrice: null, unitSellPrice: null, requiresConfirm: false,
                        reason: 'Aset event/drop khusus tanpa harga beli resmi (gunakan Tukar 75 Gold di Appraisal).'
                    };
                }
                const scrollEx = EXCLUSIVE_SCROLL_CATALOG.find(sc => sc.id === refId);
                if (scrollEx) {
                    const ownedQty = Math.max(0, parseInt((char.consumables && char.consumables[scrollEx.id]) || 0, 10) || 0);
                    return {
                        ok: false, category: 'item', refId: scrollEx.id, name: scrollEx.name,
                        slotLabel: 'Scroll Eksklusif', tierLabel: 'Eksklusif', tierCode: '', tierFilterKey: 'classic',
                        desc: scrollEx.desc, ownedQty, stackable: true,
                        buyPrice: null, unitSellPrice: null, requiresConfirm: false,
                        reason: 'Item eksklusif Kode Redeem tanpa harga beli resmi dan tidak dapat dijual.'
                    };
                }
            }

            if (category === 'item' || category === 'artifact') {
                const it = ITEM_CATALOG.find(x => x.id === refId);
                if (!it) {
                    return {
                        ok: false, category, refId, name: String(refId || 'Aset Khusus'),
                        slotLabel: 'Tidak Terdaftar', tierLabel: 'Khusus', tierCode: '', tierFilterKey: 'classic',
                        desc: '', ownedQty: 0, stackable: false, buyPrice: null, unitSellPrice: null,
                        requiresConfirm: false, reason: 'Aset tidak memiliki harga beli resmi di database ALTA.'
                    };
                }
                const actualCategory = it.slot === 'artifact' ? 'artifact' : 'item';
                const ownedQty = (Array.isArray(char.items) && char.items.includes(it.id)) ? 1 : 0;
                const equipped = Boolean(char.equip && char.equip[it.slot] === it.id);
                const buyPrice = Number(it.price);
                const unitSellPrice = calcSellUnitPrice(buyPrice);
                const hasOfficialPrice = Number.isFinite(buyPrice) && buyPrice > 0 && Number.isFinite(unitSellPrice) && unitSellPrice > 0;
                const isProtectedFlag = Boolean(it.protected || it.noSell || it.eventOnly || it.questOnly);
                let ok = ownedQty === 1 && !equipped && hasOfficialPrice && !isProtectedFlag;
                let reason = '';
                if (ownedQty <= 0) { ok = false; reason = 'Aset tidak dimiliki pemain.'; }
                else if (isProtectedFlag) { ok = false; reason = 'Aset event/quest/protected tidak dapat dijual.'; }
                else if (!hasOfficialPrice) { ok = false; reason = 'Aset tidak memiliki harga beli resmi.'; }
                else if (equipped) { ok = false; reason = 'Sedang dipakai (Equipped). Lepas terlebih dahulu sebelum dijual.'; }

                return {
                    ok,
                    category: actualCategory,
                    refId: it.id,
                    name: it.name,
                    slotLabel: it.slot === 'artifact' ? 'Artifact' : 'Senjata',
                    tierLabel: it.tier || 'Klasik',
                    tierCode: it.tierCode || '',
                    tierFilterKey: it.tierCode || 'classic',
                    desc: `${formatItemStatsSummary(it)}${formatItemStatsSummary(it) ? ' • ' : ''}${it.desc || ''}`,
                    ownedQty,
                    equipped,
                    fused: Boolean(char.fused && char.fused[it.id]),
                    stackable: false,
                    buyPrice: hasOfficialPrice ? buyPrice : null,
                    unitSellPrice: hasOfficialPrice ? unitSellPrice : null,
                    requiresConfirm: it.slot === 'artifact' || Boolean(it.tierCode) || it.tier === 'Puncak',
                    reason
                };
            }

            if (category === 'skill') {
                const sk = Array.isArray(char.skills) ? char.skills.find(s => String(s.id) === String(refId)) : null;
                if (!sk) {
                    return {
                        ok: false, category: 'skill', refId, name: 'Skill Tidak Ditemukan',
                        slotLabel: 'Skill', tierLabel: '-', tierCode: '', tierFilterKey: 'classic',
                        desc: '', ownedQty: 0, stackable: false, buyPrice: null, unitSellPrice: null,
                        requiresConfirm: false, reason: 'Skill tidak dimiliki pemain.'
                    };
                }
                const prot = isSkillProtected(sk);
                const catEntry = getCatalogSkillForOwned(sk);
                const buyPrice = catEntry ? Number(catEntry.price) : null;
                const unitSellPrice = buyPrice ? calcSellUnitPrice(buyPrice) : null;
                const hasOfficialPrice = Number.isFinite(buyPrice) && buyPrice > 0 && Number.isFinite(unitSellPrice) && unitSellPrice > 0;
                const isActiveSkill = sk.type === 'Aktif';
                const inAutoTactic = isActiveSkill && sk.effectKind !== 'heal' && sk.effectKind !== 'buff' && sk.skillKind !== 'Buff' && Boolean(worldState && worldState.autoWaveTactics && worldState.autoWaveTactics.autoElemSkill);
                const inBattleCd = Boolean(worldState && worldState.activeBattle && worldState.activeBattle.skillCds && worldState.activeBattle.skillCds[sk.id]);
                const isHighTier = sk.tierCode === 't4' || sk.tierCode === 't5' || sk.tier === 'Tier IV' || sk.tier === 'Tier V' || sk.tier === 'Ultimate Skill';

                let ok = !prot.protected && hasOfficialPrice;
                let reason = '';
                if (prot.protected) { ok = false; reason = prot.reason; }
                else if (!hasOfficialPrice) { ok = false; reason = 'Skill awal / khusus tidak memiliki harga beli resmi Toko.'; }

                return {
                    ok,
                    category: 'skill',
                    refId: sk.id,
                    skillObj: sk,
                    name: String(sk.name).replace(/\bATLA\b/g, 'ALTA'),
                    slotLabel: isActiveSkill ? (inAutoTactic ? 'Skill Aktif • Slot Taktik' : 'Skill Aktif') : 'Skill Pasif',
                    tierLabel: sk.tier || 'Skill',
                    tierCode: sk.tierCode || (catEntry && catEntry.tierCode) || '',
                    tierFilterKey: sk.tierCode || (catEntry && catEntry.tierCode) || 'classic',
                    desc: sk.desc || (catEntry && catEntry.desc) || `${sk.type}${isActiveSkill ? ` • ${sk.mp} MP` : ''}`,
                    ownedQty: 1,
                    stackable: false,
                    isActiveSkill,
                    inAutoTactic,
                    inBattleCd,
                    isHighTier,
                    buyPrice: hasOfficialPrice ? buyPrice : null,
                    unitSellPrice: hasOfficialPrice ? unitSellPrice : null,
                    requiresConfirm: Boolean(isHighTier || isActiveSkill),
                    reason
                };
            }

            return {
                ok: false, category, refId, name: String(refId || 'Aset'),
                slotLabel: 'Lainnya', tierLabel: '-', tierCode: '', tierFilterKey: 'classic',
                desc: '', ownedQty: 0, stackable: false, buyPrice: null, unitSellPrice: null,
                requiresConfirm: false, reason: 'Kategori aset tidak valid.'
            };
        }

        function listPlayerSellAssets(char) {
            const list = [];
            POTIONS.forEach(pt => {
                if ((char.potions && char.potions[pt.id] || 0) > 0) {
                    list.push(getSellAssetInspection(char, 'item', pt.id));
                }
            });
            if (char.potions && (char.potions.o2 || 0) > 0) list.push(getSellAssetInspection(char, 'item', 'o2'));
            if (char.potions && (char.potions.elixir || 0) > 0) list.push(getSellAssetInspection(char, 'item', 'elixir'));
            if ((char.sealed || 0) > 0) list.push(getSellAssetInspection(char, 'item', 'sealed'));

            (char.items || []).forEach(id => {
                const it = ITEM_CATALOG.find(x => x.id === id);
                const cat = it && it.slot === 'artifact' ? 'artifact' : 'item';
                list.push(getSellAssetInspection(char, cat, id));
            });

            (char.skills || []).forEach(sk => {
                list.push(getSellAssetInspection(char, 'skill', sk.id));
            });

            return list;
        }

        function getSellQtyValue(key, maxQty) {
            const raw = tokoSellQtyMap[key];
            const parsed = typeof raw === 'number' ? raw : parseInt(raw, 10);
            if (!Number.isInteger(parsed) || parsed < 1) return 1;
            return Math.min(Math.max(1, maxQty), parsed);
        }

        function updateSellQtyInput(key, rawVal, maxQty) {
            const cleaned = Math.max(1, Math.min(Math.max(1, maxQty), parseInt(rawVal, 10) || 1));
            tokoSellQtyMap[key] = cleaned;
            renderTokoView();
        }

        function stepSellQty(key, delta, maxQty) {
            const cur = getSellQtyValue(key, maxQty);
            const next = Math.max(1, Math.min(Math.max(1, maxQty), cur + delta));
            tokoSellQtyMap[key] = next;
            renderTokoView();
        }

        function requestSellAsset(category, refId, rawQty = null) {
            showToast('Penjualan NPC ditutup pada Ekonomi Tertutup. Jual item ke sesama pemain lewat Marketplace di tab Teman!', true);
            return { ok: false, code: 'CLOSED_ECONOMY_USE_MARKETPLACE', reason: 'Penjualan NPC ditutup. Gunakan Marketplace pemain di tab Teman.' };
        }

        function openSellConfirmModal(info, qty) {
            pendingSellRequest = { category: info.category, id: info.refId, qty };
            const totalGold = info.unitSellPrice * qty;
            setText('sc-asset-name', info.name);
            setText('sc-asset-tier', info.tierLabel || 'Umum');
            setText('sc-asset-category', info.slotLabel || info.category);
            setText('sc-buy-price', `🪙 ${info.buyPrice}`);
            setText('sc-sell-unit', `🪙 ${info.unitSellPrice} (-10%)`);
            setText('sc-qty', `×${qty}`);
            setText('sc-total-gold', `🪙 ${totalGold}`);

            const warnNotes = [];
            if (info.category === 'artifact' || (info.slotLabel === 'Senjata' && info.tierFilterKey !== 'classic')) {
                warnNotes.push('Artifact/Equipment akan dihapus permanen dari inventori (termasuk efek Fusi jika ada).');
            }
            if (info.isHighTier) {
                warnNotes.push(`Skill ${info.tierLabel} bernilai tinggi dan harus dibeli ulang jika ingin dipakai lagi.`);
            }
            if (info.isActiveSkill) {
                warnNotes.push(info.inAutoTactic || info.inBattleCd
                    ? 'Skill aktif ini terhubung dengan slot tempur/taktik — menjualnya akan otomatis melepas & menghapus cooldown skill dari pertarungan aktif.'
                    : 'Skill aktif tempur akan dilepas otomatis dari daftar serangan saat dijual.');
            }
            setText('sc-warning-box', warnNotes.join(' ') || 'Pastikan aset yang akan dijual sudah sesuai.');
            const modal = document.getElementById('modal-sell-confirm');
            if (modal) modal.classList.remove('hidden');
        }

        function cancelSellConfirmation() {
            pendingSellRequest = null;
            const modal = document.getElementById('modal-sell-confirm');
            if (modal) modal.classList.add('hidden');
        }

        function confirmPendingSell() {
            if (sellTxInProgress || !pendingSellRequest) return;
            const req = pendingSellRequest;
            pendingSellRequest = null;
            const modal = document.getElementById('modal-sell-confirm');
            if (modal) modal.classList.add('hidden');
            return executeAtomicSell({ ...req, confirmed: true });
        }

        function executeAtomicSell({ category, id, qty = 1, confirmed = false } = {}) {
            showToast('Penjualan NPC ditutup pada Ekonomi Tertutup. Gunakan Marketplace di tab Teman!', true);
            return { ok: false, code: 'CLOSED_ECONOMY_USE_MARKETPLACE', reason: 'Penjualan NPC ditutup. Gunakan Marketplace di tab Teman.' };

            try {
                if (!worldState || !worldState.player) {
                    return { ok: false, code: 'NO_STATE', reason: 'State pemain tidak tersedia.' };
                }

                // Snapshot penuh sebelum transaksi (untuk rollback atomik)
                preSnapshotRaw = JSON.stringify(worldState);
                const char = worldState.player;

                // LANGKAH 1: Validasi kepemilikan aset, jumlah bilangan bulat positif, equip & protected
                const info = getSellAssetInspection(char, category, id);
                if (!info.ok) {
                    showToast(info.reason || 'Aset tidak valid untuk dijual.', true);
                    return { ok: false, code: 'VALIDATION_FAILED', reason: info.reason };
                }

                if (typeof qty !== 'number' || !Number.isInteger(qty) || qty < 1 || qty > info.ownedQty) {
                    const reason = `Jumlah jual tidak valid (harus bilangan bulat 1–${info.ownedQty}).`;
                    showToast(reason, true);
                    return { ok: false, code: 'INVALID_QTY', reason };
                }

                // Wajib konfirmasi untuk Artifact, Skill Tier IV/V, dan Skill aktif/taktik
                if (info.requiresConfirm && !confirmed) {
                    return { ok: false, code: 'CONFIRM_REQUIRED', needsConfirm: true, reason: `Konfirmasi wajib sebelum menjual ${info.name}.` };
                }

                // LANGKAH 2: Re-validasi harga resmi DB ALTA tepat sebelum eksekusi
                if (!Number.isFinite(info.buyPrice) || info.buyPrice <= 0) {
                    const reason = 'Harga beli resmi tidak tersedia atau tidak valid.';
                    showToast(reason, true);
                    return { ok: false, code: 'NO_OFFICIAL_PRICE', reason };
                }

                // LANGKAH 3: Hitung harga jual 90% & total Gold
                const unitSellPrice = Math.floor(info.buyPrice * 0.9);
                const totalGold = unitSellPrice * qty;
                if (!Number.isSafeInteger(totalGold) || totalGold <= 0) {
                    const reason = 'Perhitungan total Gold tidak valid.';
                    showToast(reason, true);
                    return { ok: false, code: 'INVALID_TOTAL', reason };
                }

                const curGold = Math.max(0, Number(char.gold) || 0);
                if (curGold >= GOLD_CAP) {
                    const reason = `Gold sudah mencapai batas maksimal (${GOLD_CAP}).`;
                    showToast(reason, true);
                    return { ok: false, code: 'GOLD_CAP_REACHED', reason };
                }

                // Re-validasi kepemilikan & slot equip tepat sebelum mutasi
                if (info.category === 'item' && info.stackable) {
                    if ((char.potions[info.refId] || 0) < qty) {
                        return { ok: false, code: 'OWNERSHIP_CHANGED', reason: 'Jumlah item berubah sebelum eksekusi.' };
                    }
                } else if (info.category === 'artifact' || (info.category === 'item' && !info.stackable)) {
                    const itCheck = ITEM_CATALOG.find(x => x.id === info.refId);
                    if (!itCheck || !Array.isArray(char.items) || !char.items.includes(info.refId) || (char.equip && char.equip[itCheck.slot] === info.refId)) {
                        return { ok: false, code: 'EQUIP_OR_OWNERSHIP_CHANGED', reason: 'Status equip atau kepemilikan berubah.' };
                    }
                } else if (info.category === 'skill') {
                    const skIdx = Array.isArray(char.skills) ? char.skills.findIndex(s => String(s.id) === String(info.refId)) : -1;
                    if (skIdx < 0) {
                        return { ok: false, code: 'SKILL_NOT_FOUND', reason: 'Skill tidak lagi ditemukan di daftar pemain.' };
                    }
                }

                // LANGKAH 4: Kurangi aset pemain & bersihkan referensi terkait (fused / skillCds)
                if (info.category === 'item' && info.stackable) {
                    char.potions[info.refId] = Math.max(0, (char.potions[info.refId] || 0) - qty);
                    if (char.potions[info.refId] > 0) {
                        tokoSellQtyMap[`${info.category}:${info.refId}`] = Math.min(getSellQtyValue(`${info.category}:${info.refId}`, char.potions[info.refId]), char.potions[info.refId]);
                    } else {
                        delete tokoSellQtyMap[`${info.category}:${info.refId}`];
                    }
                } else if (info.category === 'artifact' || (info.category === 'item' && !info.stackable)) {
                    char.items = (char.items || []).filter(x => x !== info.refId);
                    if (char.fused && char.fused[info.refId]) {
                        delete char.fused[info.refId];
                    }
                } else if (info.category === 'skill') {
                    const idx = (char.skills || []).findIndex(s => String(s.id) === String(info.refId));
                    if (idx < 0) throw new Error('Skill hilang saat transaksi.');
                    const [removedSk] = char.skills.splice(idx, 1);
                    if (worldState.activeBattle && worldState.activeBattle.skillCds && removedSk) {
                        delete worldState.activeBattle.skillCds[removedSk.id];
                    }
                    const postSt = computeStats(char);
                    if (char.hp > postSt.maxHp) char.hp = postSt.maxHp;
                    if (char.mp > postSt.maxMp) char.mp = postSt.maxMp;
                }

                // LANGKAH 5: Tambahkan Gold hasil penjualan
                const nextGold = Math.min(GOLD_CAP, curGold + totalGold);
                const actualGoldAdded = Math.max(0, nextGold - curGold);
                char.gold = nextGold;

                addLog(`[TOKO // JUAL] ${char.name} menjual ${info.name} ×${qty} (+${actualGoldAdded} Gold • -10% dari harga resmi ${info.buyPrice}).`, 'system');

                // LANGKAH 6: Simpan data secara atomik via Memori Sistem v13
                const saveRes = flushSaveStrict({ userAction: true, forceOverwrite: true });
                if (!saveRes || !saveRes.ok) {
                    throw new Error((saveRes && saveRes.reason) || 'Penyimpanan transaksi gagal.');
                }

                showToast(`✓ Terjual ${info.name} ×${qty} (+🪙 ${actualGoldAdded} Gold)`);
                if (typeof ALTA_GDRIVE_SYNC !== 'undefined') ALTA_GDRIVE_SYNC.notifyMilestone('transaction');
                renderTokoView();
                renderStatic();
                if (activeTab === 'dungeon') renderDungeonView();
                return {
                    ok: true,
                    soldId: info.refId,
                    category: info.category,
                    qty,
                    buyPrice: info.buyPrice,
                    unitSellPrice,
                    goldAdded: actualGoldAdded,
                    newGold: char.gold
                };
            } catch (err) {
                // ROLLBACK ATOMIK KE KONDISI SEBELUM TRANSAKSI
                if (preSnapshotRaw) {
                    try {
                        worldState = JSON.parse(preSnapshotRaw);
                        userTouchedState = preUserTouched;
                        lastWrittenRaw = preLastWrittenRaw;
                        memoryFallbackStorage = preMemoryFallback;
                    } catch (rbErr) {}
                }
                const reason = (err && err.message) ? err.message : 'Transaksi dibatalkan & dikembalikan ke kondisi awal.';
                showToast(`✗ Gagal menyimpan! Transaksi dibatalkan: ${reason}`, true);
                try {
                    renderTokoView();
                    renderStatic();
                } catch (uiErr) {}
                return { ok: false, code: 'SAVE_FAILED_ROLLEDBACK', rolledBack: true, reason };
            } finally {
                if (btnConfirm) btnConfirm.disabled = false;
                sellTxInProgress = false;
            }
        }

        let selectedMutationArtifactIds = [];

        function toggleMutationSelect(artId) {
            if (!worldState || !worldState.player) return;
            const idx = selectedMutationArtifactIds.indexOf(artId);
            if (idx >= 0) {
                selectedMutationArtifactIds.splice(idx, 1);
            } else {
                if (selectedMutationArtifactIds.length >= 3) {
                    selectedMutationArtifactIds.shift();
                }
                selectedMutationArtifactIds.push(artId);
            }
            renderTokoView();
        }

        function setAppraisalLockTarget(targetKey) {
            if (!worldState || !worldState.player || !APPRAISAL_LOCK_TARGETS[targetKey]) return;
            worldState.player.appraisalLockTarget = targetKey;
            saveState();
            renderTokoView();
        }

        function toggleAppraisalLock() {
            const c = worldState && worldState.player;
            if (!c) return;
            const unlock = getFeatureUnlockState(c);
            if (!unlock.appraisal) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                showToast('Appraisal terbuka di Lv. 5 atau Menara Lantai 3!', true);
                return false;
            }
            if (!c.appraisalLockNext && ((c.materials && c.materials.appraisalLock) || 0) <= 0) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                showToast('Butuh Katalis Pengunci Appraisal (beli di Pasar Gelap / Toko Warisan)!', true);
                return false;
            }
            c.appraisalLockNext = !c.appraisalLockNext;
            if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('click');
            saveState();
            renderTokoView();
            return true;
        }

        function useElemShard(targetEl) {
            const c = worldState && worldState.player;
            if (!c || !ELEMENTS[targetEl]) return false;
            if (sellTxInProgress) return false;
            const shards = (c.materials && c.materials.elemShards) || 0;
            if (shards <= 0) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                showToast('Tidak memiliki Serpihan Elemen Murni!', true);
                return false;
            }
            if (c.element === targetEl) {
                showToast(`Elemen sudah ${targetEl}.`, true);
                return false;
            }
            sellTxInProgress = true;
            const snapshot = JSON.stringify(worldState);
            try {
                c.materials.elemShards = shards - 1;
                c.element = targetEl;
                addLog(`[ALKIMIA v13] ${c.name} menggunakan 1 Serpihan Elemen → Elemen Bawaan menjadi ${targetEl}.`, 'system');
                const saveRes = flushSaveStrict({ userAction: true, forceOverwrite: true });
                if (!saveRes.ok) throw new Error('SAVE_FAILED');
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playElement(targetEl);
                showToast(`✨ Elemen berubah menjadi ${targetEl}!`);
                renderTokoView();
                renderStatic();
                return true;
            } catch (err) {
                worldState = JSON.parse(snapshot);
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                showToast('Gagal menyimpan perubahan elemen. Perubahan dibatalkan.', true);
                return false;
            } finally {
                sellTxInProgress = false;
            }
        }

        function mutateAetherArtifacts(id1, id2, id3) {
            const c = worldState && worldState.player;
            if (!c) return { ok: false, code: 'NO_PLAYER' };
            const unlock = getFeatureUnlockState(c);
            if (!unlock.mutation) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                showToast('Mutasi Aether terbuka di Lv. 7 atau Menara Lantai 5!', true);
                return { ok: false, code: 'LOCKED' };
            }
            if (sellTxInProgress) return { ok: false, code: 'TX_IN_PROGRESS' };
            const ids = [id1, id2, id3];
            if (new Set(ids).size !== 3 || ids.some(x => !x)) {
                showToast('Pilih tepat 3 Artefak berbeda yang tidak sedang dipakai!', true);
                return { ok: false, code: 'NEED_3_DISTINCT' };
            }
            const equippedArt = c.equip && c.equip.artifact;
            if (ids.includes(equippedArt)) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                showToast('Lepas Artefak yang sedang dipakai sebelum Mutasi Aether!', true);
                return { ok: false, code: 'EQUIPPED' };
            }
            const arts = ids.map(id => {
                if (!(c.items || []).includes(id)) return null;
                const d = typeof ALTA_KV_CATALOG !== 'undefined' ? ALTA_KV_CATALOG.getGearDef(id, true) : ITEM_CATALOG.find(i => i.id === id);
                return (d && d.slot === 'artifact') ? d : null;
            });
            if (arts.some(a => !a)) {
                showToast('Semua aset harus Artefak milikmu!', true);
                return { ok: false, code: 'NOT_OWNED_ARTIFACT' };
            }
            const tierKey = (a) => a.tierCode || a.tier || 'classic';
            if (tierKey(arts[0]) !== tierKey(arts[1]) || tierKey(arts[1]) !== tierKey(arts[2])) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                showToast('Ketiga Artefak harus memiliki Tier yang sama persis!', true);
                return { ok: false, code: 'TIER_MISMATCH' };
            }

            sellTxInProgress = true;
            const snapshot = JSON.stringify(worldState);
            try {
                const hostId = ids[0];
                const sacIds = [ids[1], ids[2]];
                c.items = c.items.filter(id => !sacIds.includes(id));
                sacIds.forEach(sid => {
                    if (c.fused) delete c.fused[sid];
                    if (c.aetherMutations) delete c.aetherMutations[sid];
                });
                if (!c.aetherMutations || typeof c.aetherMutations !== 'object') c.aetherMutations = {};
                const prevMut = c.aetherMutations[hostId];
                const pool = AETHER_MUTATION_KEYS.filter(k => k !== prevMut);
                const chosenMutKey = rnd(pool.length ? pool : AETHER_MUTATION_KEYS);
                c.aetherMutations[hostId] = chosenMutKey;
                const mutObj = AETHER_MUTATIONS[chosenMutKey];
                selectedMutationArtifactIds = [];

                addLog(`[MUTASI AETHER] ${c.name} melebur ${arts[1].name} & ${arts[2].name} ke ${arts[0].name} → [${mutObj.name}] (${mutObj.desc})!`, 'ai');
                const saveRes = flushSaveStrict({ userAction: true, forceOverwrite: true });
                if (!saveRes.ok) throw new Error('SAVE_FAILED');
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('unlock');
                showToast(`🧬 Mutasi Aether berhasil: ${mutObj.name}!`);
                renderTokoView();
                renderStatic();
                return { ok: true, hostId, mutationKey: chosenMutKey };
            } catch (err) {
                worldState = JSON.parse(snapshot);
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                showToast('Gagal menyimpan Mutasi Aether. Seluruh artefak dikembalikan!', true);
                return { ok: false, code: 'SAVE_FAILED' };
            } finally {
                sellTxInProgress = false;
            }
        }

        function executeSelectedAetherMutation() {
            if (selectedMutationArtifactIds.length !== 3) {
                showToast('Pilih 3 Artefak setara terlebih dahulu!', true);
                return;
            }
            mutateAetherArtifacts(selectedMutationArtifactIds[0], selectedMutationArtifactIds[1], selectedMutationArtifactIds[2]);
        }

        async function buyBlackMarketItem(itemId) {
            if (typeof ALTA_NETWORK !== 'undefined' && !ALTA_NETWORK.requireOnline('Pembelian Pasar Gelap')) return false;
            const c = worldState && worldState.player;
            const bmItem = BLACK_MARKET_CATALOG.find(x => x.id === itemId);
            if (!c || !bmItem || sellTxInProgress) return false;
            if (typeof ALTA_ECOSYSTEM !== 'undefined' && !ALTA_ECOSYSTEM.isItemVisibleInShop(itemId, bmItem)) {
                showToast('Stok Pasar Gelap kosong (menunggu restok Admin)!', true);
                return false;
            }
            const rotKey = getBlackMarketRotationKey();
            if (!worldState.blackMarket || worldState.blackMarket.rotationKey !== rotKey) {
                worldState.blackMarket = { rotationKey: rotKey, boughtCounts: {} };
            }
            const bought = (worldState.blackMarket.boughtCounts[itemId] || 0);
            if (bought >= bmItem.maxStock) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                showToast('Stok Pasar Gelap periode ini habis!', true);
                return false;
            }
            const canonicalPrice = typeof ALTA_ECOSYSTEM !== 'undefined'
                ? ALTA_ECOSYSTEM.getCanonicalShopPrice(itemId, bmItem.basePrice)
                : bmItem.basePrice;
            if ((c.gold || 0) < canonicalPrice) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                showToast(`Gold kurang! Butuh ${canonicalPrice}.`, true);
                return false;
            }
            if (bmItem.rewardKind === 'potion' && ((c.potions && c.potions[bmItem.key]) || 0) >= POTION_CAP) {
                showToast(`Kapasitas ${bmItem.name} sudah maksimal (${POTION_CAP}).`, true);
                return false;
            }

            sellTxInProgress = true;
            try {
                let buyRes = null;
                if (typeof ALTA_ECOSYSTEM !== 'undefined') {
                    buyRes = await ALTA_ECOSYSTEM.buyFromOfficialShop({ itemId, quantity: 1, fallbackPrice: canonicalPrice });
                    if (!buyRes.ok) {
                        if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                        showToast(buyRes.error || 'Transaksi Pasar Gelap gagal.', true);
                        return false;
                    }
                }
                const totalCost = Math.max(0, Math.floor(Number(buyRes?.data?.totalCost ?? canonicalPrice) || 0));
                worldState.blackMarket.boughtCounts[itemId] = bought + 1;
                if (bmItem.rewardKind === 'material') {
                    if (!c.materials) c.materials = { elemShards: 0, appraisalLock: 0 };
                    c.materials[bmItem.key] = (c.materials[bmItem.key] || 0) + bmItem.qty;
                } else if (bmItem.rewardKind === 'potion') {
                    if (!c.potions) c.potions = { hp: 0, mp: 0, o2: 0, elixir: 0 };
                    c.potions[bmItem.key] = Math.min(POTION_CAP, (c.potions[bmItem.key] || 0) + bmItem.qty);
                }
                if (!c.stats || typeof c.stats !== 'object') c.stats = { uniqueKills: 0, goldSpent: 0 };
                if (!buyRes || !buyRes.goldSpentUpdated) {
                    c.stats.goldSpent = (c.stats.goldSpent || 0) + totalCost;
                }
                addLog(`[PASAR GELAP] ${c.name} membeli ${bmItem.name} (-${totalCost} Gold).`, 'system');
                await persistEconomyShopPurchase(`Pasar Gelap: ${bmItem.name}`);
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('buy');
                showToast(`🕶️ ${bmItem.name} diperoleh!`);
                if (typeof ALTA_GDRIVE_SYNC !== 'undefined') ALTA_GDRIVE_SYNC.notifyMilestone('transaction');
                renderTokoView();
                renderStatic();
                return true;
            } finally {
                sellTxInProgress = false;
            }
        }

        function renderBlackMarketPane(char, bmPane) {
            if (!bmPane || !char) return;
            const rotKey = getBlackMarketRotationKey();
            if (!worldState.blackMarket || worldState.blackMarket.rotationKey !== rotKey) {
                worldState.blackMarket = { rotationKey: rotKey, boughtCounts: {} };
            }
            const boughtMap = worldState.blackMarket.boughtCounts || {};
            const mats = char.materials || { elemShards: 0, appraisalLock: 0 };
            const visibleItems = BLACK_MARKET_CATALOG.filter(item =>
                typeof ALTA_ECOSYSTEM === 'undefined' ? true : ALTA_ECOSYSTEM.isItemVisibleInShop(item.id, item)
            );
            const rowsHtml = visibleItems.length === 0
                ? `<div class="rounded-lg border border-slate-800 bg-slate-950/90 p-3 text-center text-[11px] text-slate-400">Stok Pasar Gelap sedang kosong. Menunggu restok Admin.</div>`
                : visibleItems.map(item => {
                    const used = boughtMap[item.id] || 0;
                    const srvStock = typeof ALTA_ECOSYSTEM !== 'undefined' ? ALTA_ECOSYSTEM.getShopStock(item.id) : item.maxStock;
                    const rem = Math.min(srvStock, Math.max(0, item.maxStock - used));
                    const price = typeof ALTA_ECOSYSTEM !== 'undefined' ? ALTA_ECOSYSTEM.getCanonicalShopPrice(item.id, item.basePrice) : item.basePrice;
                    const isNetOnline = (typeof ALTA_NETWORK === 'undefined') ? true : ALTA_NETWORK.isOnline();
                    const canBuy = isNetOnline && rem > 0 && (char.gold || 0) >= price && !sellTxInProgress;
                    return `
                        <div class="rounded-lg border border-slate-800 bg-slate-950/90 p-2.5 flex items-center justify-between gap-2">
                            <div class="min-w-0">
                                <div class="font-bold text-amber-200">${escapeHtml(item.name)} <span class="text-[10px] text-emerald-300 font-normal">(Stok ${rem})</span></div>
                                <div class="text-[10px] text-slate-400 leading-snug">${escapeHtml(item.desc)}</div>
                            </div>
                            <button type="button" onclick="buyBlackMarketItem('${item.id}')" ${canBuy ? '' : 'disabled'} class="sys-btn px-2.5 py-1.5 rounded text-[11px] font-bold shrink-0">${!isNetOnline ? '🔒 OFFLINE' : (rem > 0 ? `🪙 ${price}` : 'HABIS')}</button>
                        </div>
                    `;
                }).join('');

            const matBar = `<div class="flex flex-wrap gap-1.5 text-[10px]"><span class="v13-chip">💎 Serpihan Elemen: ${mats.elemShards || 0}</span><span class="v13-chip">🔒 Katalis Appraisal: ${mats.appraisalLock || 0}</span></div>`;
            const bmOfflineBanner = (typeof ALTA_NETWORK !== 'undefined' && !ALTA_NETWORK.isOnline())
                ? `<div class="rounded-lg border border-rose-500/60 bg-rose-950/40 p-2 text-center text-[11px] font-bold text-rose-200">🔴 Mode Offline — Pembelian Pasar Gelap dikunci sementara.</div>`
                : '';

            setHtmlIfChanged(bmPane,
                `<div class="flex items-center justify-between gap-2"><span class="text-amber-300 font-bold tracking-widest">🕶️ PASAR GELAP ALTA</span><span class="text-[10px] text-slate-400">Rotasi: ${escapeHtml(rotKey)}</span></div>`
                + bmOfflineBanner
                + matBar
                + `<div class="space-y-2">${rowsHtml}</div>`);
        }

        async function refreshOfficialShopLive() {
            try {
                if (typeof ALTA_ECOSYSTEM !== 'undefined') {
                    ALTA_ECOSYSTEM.clearStaleShopCache();
                    await Promise.all([
                        ALTA_ECOSYSTEM.fetchEcosystem(true).catch(() => null),
                        ALTA_ECOSYSTEM.fetchEconomyStatus().catch(() => null)
                    ]);
                }
                if (typeof ALTA_KV_CATALOG !== 'undefined') {
                    await ALTA_KV_CATALOG.syncCatalogFromKv({ skipAutoImport: true, force: true }).catch(() => null);
                }
                if (window.AltaSocial && typeof window.AltaSocial.loadLimitedShop === 'function') {
                    await window.AltaSocial.loadLimitedShop().catch(() => null);
                }
                renderTokoView();
                showToast('🔄 Data Toko Resmi diperbarui!');
            } catch (e) {
                showToast('Gagal menyegarkan data Toko.', true);
            }
        }
        if (typeof window !== 'undefined') window.refreshOfficialShopLive = refreshOfficialShopLive;

        function renderTokoView() {
            const char = worldState.player;
            const now = Date.now();
            processEventLifecycle(now);
            setText('tk-gold', char.gold);

            const discBanner = document.getElementById('tk-discount1x-banner');
            if (discBanner) discBanner.classList.add('hidden');

            const isEcoReady = typeof ALTA_ECOSYSTEM !== 'undefined';
            const ecoSnapshot = isEcoReady && typeof ALTA_ECOSYSTEM.getEcosystem === 'function' ? ALTA_ECOSYSTEM.getEcosystem() : null;
            const shopCfg = (ecoSnapshot && ecoSnapshot.shopAppearance) || {};
            const isShopClosed = shopCfg.open === false;
            const getItemVis = (id, obj) => !isEcoReady || ALTA_ECOSYSTEM.isItemVisibleInShop(id, obj);
            const getStock = (id) => isEcoReady ? ALTA_ECOSYSTEM.getShopStock(id) : 0;
            const getPrice = (id, fb) => isEcoReady ? ALTA_ECOSYSTEM.getCanonicalShopPrice(id, fb) : Math.max(1, Number(fb) || 1);
            const getReqRank = (id, obj) => {
                const ov = isEcoReady ? ALTA_ECOSYSTEM.getItemOverride(id) : null;
                return String((ov && ov.requiredRank) || (obj && obj.requiredRank) || '').trim().toUpperCase();
            };
            const canPassRank = (reqRank) => !isEcoReady || ALTA_ECOSYSTEM.meetsRankGate(reqRank, char.rankTier || 'F', 'shop');

            const isBuying = isEcoReady && ALTA_ECOSYSTEM.isBuyingOfficialShop && ALTA_ECOSYSTEM.isBuyingOfficialShop();
            const btn = (label, fn, ok) => `<button type="button" onclick="${fn}" ${ok ? '' : 'disabled'} class="sys-btn px-2.5 py-1.5 rounded text-[11px] font-bold shrink-0">${label}</button>`;
            const row = (title, sub, right) => `<div class="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/85 p-2.5"><div class="min-w-0"><div class="font-bold text-white break-words">${title}</div><div class="text-[10px] text-slate-400 leading-snug">${sub}</div></div>${right}</div>`;
            const buildQtyBar = (itemId, ownedQty, stock, finalPrice) => {
                const capRem = Math.max(0, POTION_CAP - ownedQty);
                const maxAff = Math.max(0, Math.floor((char.gold || 0) / Math.max(1, finalPrice)));
                const maxBuy = Math.max(1, Math.min(stock, capRem, maxAff || stock));
                const curSel = getTokoBuyQty(itemId, Math.max(1, Math.min(stock, capRem || 1)));
                const safeId = String(itemId).replace(/'/g, "\\'");
                const qBtn = (qVal, lbl) => `<button type="button" onclick="setTokoBuyQty('${safeId}',${qVal},${Math.max(1, Math.min(stock, capRem || 1))})" ${isBuying ? 'disabled' : ''} class="px-1.5 py-0.5 rounded text-[9px] font-bold border ${curSel === qVal ? 'border-amber-400 bg-amber-500/25 text-amber-200' : 'border-slate-700 bg-slate-900 text-slate-300'}">${lbl}</button>`;
                return {
                    curSel,
                    maxBuy,
                    html: `<div class="flex items-center gap-1 justify-end flex-wrap">${qBtn(1, 'x1')}${qBtn(5, 'x5')}${qBtn(10, 'x10')}${qBtn(maxBuy, 'Maks')}</div>`
                };
            };

            const tierColor = {
                'Skill': 'text-cyan-300', 'Unique Skill': 'text-purple-300', 'Ultimate Skill': 'text-amber-300',
                'Klasik': 'text-cyan-300',
                'Tier I': 'text-slate-300', 'Tier II': 'text-emerald-300', 'Tier III': 'text-cyan-300',
                'Tier IV': 'text-purple-300', 'Tier V': 'text-amber-300'
            };
            const potionRows = POTIONS.filter(pt => getItemVis(pt.id, pt)).map(pt => {
                const finalPrice = getPrice(pt.id, pt.price);
                const stock = getStock(pt.id);
                const reqRank = getReqRank(pt.id, pt);
                const rankOk = canPassRank(reqRank);
                const ownedQty = (char.potions && char.potions[pt.id]) || 0;
                const safeId = String(pt.id).replace(/'/g, "\\'");
                const qState = buildQtyBar(pt.id, ownedQty, stock, finalPrice);
                const totalBuyPrice = finalPrice * qState.curSel;
                const stockBadge = `<span class="text-[10px] font-bold ${stock > 0 ? 'text-emerald-300' : 'text-rose-300'}">[Stok: ${stock}]</span>`;
                const rankBadge = reqRank ? ` <span class="text-[9px] px-1 rounded ${rankOk ? 'bg-slate-800 text-amber-300' : 'bg-rose-950 text-rose-200 border border-rose-500/60'}">${rankOk ? 'Rank ' + reqRank : '🔒 Rank ' + reqRank}</span>` : '';
                const buyLabel = isBuying ? '⏳...' : (stock > 0 ? (rankOk ? `🪙 ${formatNumber(totalBuyPrice)} (x${qState.curSel})` : `🔒 Rank ${reqRank}`) : 'HABIS');
                return row(
                    `${escapeHtml(pt.icon || '🧪')} ${escapeHtml(pt.name)} <span class="text-slate-400 font-normal">(punya ${ownedQty})</span> ${stockBadge}${rankBadge}`,
                    `${escapeHtml(pt.desc)}`,
                    `<div class="flex flex-col gap-1 items-end">${btn('Gunakan', `usePotionField('${safeId}')`, ownedQty > 0)}${qState.html}${btn(buyLabel, `buyPotion('${safeId}',${qState.curSel})`, !isBuying && !isShopClosed && stock >= qState.curSel && rankOk && char.gold >= totalBuyPrice && (ownedQty + qState.curSel) <= POTION_CAP)}</div>`
                );
            }).join('');

            const customItemRows = CUSTOM_CONSUMABLE_CATALOG.filter(cc => getItemVis(cc.id, cc)).map(cc => {
                const finalPrice = getPrice(cc.id, cc.price);
                const stock = getStock(cc.id);
                const reqRank = getReqRank(cc.id, cc);
                const rankOk = canPassRank(reqRank);
                const ownedQty = (char.consumables && parseInt(char.consumables[cc.id], 10)) || 0;
                const safeId = String(cc.id).replace(/'/g, "\\'");
                const qState = buildQtyBar(cc.id, ownedQty, stock, finalPrice);
                const totalBuyPrice = finalPrice * qState.curSel;
                const stockBadge = `<span class="text-[10px] font-bold ${stock > 0 ? 'text-emerald-300' : 'text-rose-300'}">[Stok: ${stock}]</span>`;
                const buyLabel = isBuying ? '⏳...' : (stock > 0 ? (rankOk ? `🪙 ${formatNumber(totalBuyPrice)} (x${qState.curSel})` : `🔒 Rank ${reqRank}`) : 'HABIS');
                return row(
                    `${escapeHtml(cc.icon || '🎁')} ${escapeHtml(cc.name)} <span class="text-slate-400 font-normal">(punya ${ownedQty})</span> ${stockBadge}`,
                    `${escapeHtml(cc.desc || 'Item khusus Resmi')}`,
                    `<div class="flex flex-col gap-1 items-end">${btn('Pakai', `useCustomConsumable('${safeId}')`, ownedQty > 0)}${qState.html}${btn(buyLabel, `buyCustomConsumable('${safeId}',${qState.curSel})`, !isBuying && !isShopClosed && stock >= qState.curSel && rankOk && char.gold >= totalBuyPrice && (ownedQty + qState.curSel) <= POTION_CAP)}</div>`
                );
            }).join('');

            const visibleSkillsPool = SKILL_CATALOG.filter(k => getItemVis(k.id, k));
            const filterPill = (kind, val, activeVal, label) => `<button type="button" onclick="setTokoFilter('${kind}','${val}')" class="filter-btn ${activeVal === val ? 'active' : ''}">${label}</button>`;
            const skillFilterBar = `<div class="filter-bar">${filterPill('skill', 'all', tokoSkillFilter, `Semua (${visibleSkillsPool.length})`)}${filterPill('skill', 't1', tokoSkillFilter, 'Tier I')}${filterPill('skill', 't2', tokoSkillFilter, 'Tier II')}${filterPill('skill', 't3', tokoSkillFilter, 'Tier III')}${filterPill('skill', 't4', tokoSkillFilter, 'Tier IV')}${filterPill('skill', 't5', tokoSkillFilter, 'Tier V')}${filterPill('skill', 'classic', tokoSkillFilter, 'Klasik')}</div>`;
            const filteredSkills = visibleSkillsPool.filter(k => {
                if (tokoSkillFilter === 'all') return true;
                if (tokoSkillFilter === 'classic') return !k.tierCode;
                return k.tierCode === tokoSkillFilter;
            });
            const skillRows = filteredSkills.length === 0
                ? `<div class="rounded-lg border border-slate-800 bg-slate-950/75 p-3 text-center text-[11px] text-slate-400">Tidak ada Skill berstok di Toko saat ini (menunggu restok Admin).</div>`
                : filteredSkills.map(k => {
                    const owned = hasCatalogSkill(char, k);
                    const finalPrice = getPrice(k.id, k.price);
                    const stock = getStock(k.id);
                    const reqRank = getReqRank(k.id, k);
                    const rankOk = canPassRank(reqRank);
                    const stockBadge = `<span class="text-[10px] font-bold ${stock > 0 ? 'text-emerald-300' : 'text-rose-300'}">[Stok: ${stock}]</span>`;
                    const buyLabel = isBuying ? '⏳...' : (stock > 0 ? (rankOk ? `🪙 ${finalPrice}` : `🔒 Rank ${reqRank}`) : 'HABIS');
                    const actionHtml = owned
                        ? '<span class="text-[10px] text-emerald-300 font-bold shrink-0">DIMILIKI ✓</span>'
                        : btn(buyLabel, `buyShopSkill('${k.id}')`, !isBuying && !isShopClosed && stock > 0 && rankOk && char.gold >= finalPrice);
                    if (k.tierCode) {
                        return `
                            <div class="item-card ${escapeHtml(k.tierCode)}">
                                <div class="item-top">
                                    <div class="item-name">${escapeHtml(k.name)} ${stockBadge}</div>
                                    <span class="tier-badge ${escapeHtml(k.tierCode)}">${escapeHtml(k.tier)}</span>
                                </div>
                                <div class="item-desc">${escapeHtml(k.desc)}</div>
                                <div class="item-meta">
                                    <span class="text-[10px] text-slate-300">${escapeHtml(k.meta || k.type)}${reqRank ? ` • Min Rank ${escapeHtml(reqRank)}` : ''}</span>
                                    ${actionHtml}
                                </div>
                            </div>
                        `;
                    }
                    return row(
                        `<span class="${tierColor[k.tier] || 'text-cyan-300'}">[${escapeHtml(k.tier)}]</span> ${escapeHtml(k.name)} ${stockBadge}`,
                        `${k.meta ? `<span class="text-cyan-300">${escapeHtml(k.meta)}</span> • ` : ''}${escapeHtml(k.desc)}${reqRank ? ` • Min Rank ${escapeHtml(reqRank)}` : ''}`,
                        actionHtml
                    );
                }).join('');

            const slotName = { weapon: 'Senjata', artifact: 'Artefak' };
            const visibleItemsPool = ITEM_CATALOG.filter(it => getItemVis(it.id, it));
            const artFilterBar = `<div class="filter-bar">${filterPill('art', 'all', tokoArtFilter, `Semua (${visibleItemsPool.length})`)}${filterPill('art', 't1', tokoArtFilter, 'Tier I')}${filterPill('art', 't2', tokoArtFilter, 'Tier II')}${filterPill('art', 't3', tokoArtFilter, 'Tier III')}${filterPill('art', 't4', tokoArtFilter, 'Tier IV')}${filterPill('art', 't5', tokoArtFilter, 'Tier V')}${filterPill('art', 'classic', tokoArtFilter, 'Klasik & Senjata')}</div>`;
            const filteredItems = visibleItemsPool.filter(it => {
                if (tokoArtFilter === 'all') return true;
                if (tokoArtFilter === 'classic') return !it.tierCode;
                return it.tierCode === tokoArtFilter;
            });
            const itemRows = filteredItems.length === 0
                ? `<div class="rounded-lg border border-slate-800 bg-slate-950/75 p-3 text-center text-[11px] text-slate-400">Tidak ada Senjata/Artefak berstok di Toko saat ini (menunggu restok Admin).</div>`
                : filteredItems.map(it => {
                    const owned = char.items.includes(it.id);
                    const worn = char.equip[it.slot] === it.id;
                    const finalPrice = getPrice(it.id, it.price);
                    const stock = getStock(it.id);
                    const reqRank = getReqRank(it.id, it);
                    const rankOk = canPassRank(reqRank);
                    const statSummary = formatItemStatsSummary(it);
                    const itemEl = getItemElement(it);
                    const mutBadge = (char.aetherMutations && char.aetherMutations[it.id] && AETHER_MUTATIONS[char.aetherMutations[it.id]])
                        ? ` <span class="v13-aether-badge">${escapeHtml(AETHER_MUTATIONS[char.aetherMutations[it.id]].name)}</span>` : '';
                    const stockBadge = `<span class="text-[10px] font-bold ${stock > 0 ? 'text-emerald-300' : 'text-rose-300'}">[Stok: ${stock}]</span>`;
                    const right = !owned
                        ? btn(isBuying ? '⏳...' : (stock > 0 ? (rankOk ? `🪙 ${finalPrice}` : `🔒 Rank ${reqRank}`) : 'HABIS'), `buyItem('${it.id}')`, !isBuying && !isShopClosed && stock > 0 && rankOk && char.gold >= finalPrice)
                        : worn ? btn('Lepas', `unequipItem('${it.slot}')`, true) : btn('Pakai', `equipItem('${it.id}')`, true);
                    if (it.tierCode) {
                        return `
                            <div class="item-card ${escapeHtml(it.tierCode)}">
                                <div class="item-top">
                                    <div class="item-name">${escapeHtml(it.name)}${worn ? ' <span class="text-emerald-300 text-[10px]">TERPASANG</span>' : ''}${mutBadge} ${stockBadge}</div>
                                    <span class="tier-badge ${escapeHtml(it.tierCode)}">${escapeHtml(it.tier)}</span>
                                </div>
                                <div class="item-desc">${escapeHtml(it.desc)} • <span class="text-cyan-300">Elemen ${escapeHtml(itemEl)}</span>${reqRank ? ` • Min Rank ${escapeHtml(reqRank)}` : ''}</div>
                                <div class="item-meta">
                                    <span class="text-amber-200 font-bold text-[10px]">${escapeHtml(statSummary)}</span>
                                    ${right}
                                </div>
                            </div>
                        `;
                    }
                    const tierTag = it.tier === 'Puncak' ? ' <span class="text-[9px] px-1 py-0.5 rounded bg-purple-950 text-purple-200 border border-purple-400">PUNCAK</span>' : '';
                    return row(`<span class="text-amber-300">[${slotName[it.slot]}]</span>${tierTag} ${escapeHtml(it.name)}${worn ? ' <span class="text-emerald-300 text-[10px]">TERPASANG</span>' : ''}${mutBadge} ${stockBadge}`,
                        `${escapeHtml(statSummary)} • Elemen ${escapeHtml(itemEl)} • ${escapeHtml(it.desc)}${reqRank ? ` • Min Rank ${escapeHtml(reqRank)}` : ''}`, right);
                }).join('');

            const unlock = getFeatureUnlockState(char);
            const mats = char.materials || { elemShards: 0, appraisalLock: 0 };
            const elOpts = ELEMENT_ORDER.map(e => `<option>${e}</option>`).join('');
            const shardOpts = ELEMENT_ORDER.map(e => `<option value="${e}" ${e === char.element ? 'disabled' : ''}>${e}${e === char.element ? ' (Aktif)' : ''}</option>`).join('');
            const coatTxt = char.coat ? `Aktif: ${char.coat.el} (${char.coat.turns} giliran)` : 'Ubah elemen serangan 10 giliran. Resep: 1 Potion MP (0 Gold)';
            const fuseRows = (char.items || []).map(id => ALTA_KV_CATALOG.getGearDef(id, true)).filter(Boolean).map(it => {
                const f = char.fused[it.id];
                return row(`${it.tier ? `<span class="text-amber-300">[${escapeHtml(it.tier)}]</span> ` : ''}${escapeHtml(it.name)}`, f ? `Terfusi: stat +50% & ${f === 'hpRegen' ? '+1 Regen HP' : '+1 Regen MP'}` : 'Fusi: stat +50% & 1 pasif baru (0 Gold)',
                    f ? '<span class="text-[10px] text-emerald-300 font-bold shrink-0">TERFUSI ✓</span>' : btn('Fusi Gratis', `fuseItem('${it.id}')`, unlock.appraisal));
            }).join('');

            const shopPane = document.getElementById('tk-pane-shop');
            const sellPane = document.getElementById('tk-pane-sell');
            const alchemyPane = document.getElementById('tk-pane-alchemy');
            const fusionPane = document.getElementById('tk-pane-fusion');
            const bmPane = document.getElementById('tk-pane-blackmarket');

            const limitedPool = (window.AltaSocial && typeof window.AltaSocial.getShopItems === 'function')
                ? window.AltaSocial.getShopItems().filter(it => {
                    const iid = it.id || String(it.key || '').replace(/^shop:item:/, '');
                    return getItemVis(iid, it);
                })
                : [];
            const limitedRows = limitedPool.map(it => {
                const iid = it.id || String(it.key || '').replace(/^shop:item:/, '');
                const stNum = getStock(iid) > 0 ? getStock(iid) : Math.max(0, parseInt(it.stock, 10) || 0);
                const pr = getPrice(iid, it.price);
                const reqR = getReqRank(iid, it);
                const rOk = canPassRank(reqR);
                const safeKey = String(it.key || `shop:item:${iid}`).replace(/'/g, "\\'");
                const lbl = isBuying ? '⏳...' : (stNum > 0 ? (rOk ? `🪙 ${formatNumber(pr)}` : `🔒 Rank ${reqR}`) : 'HABIS');
                return row(
                    `${escapeHtml(it.icon || '🎁')} ${escapeHtml(it.name || iid)} <span class="text-[10px] font-bold ${stNum > 0 ? 'text-emerald-300' : 'text-rose-300'}">[Stok: ${stNum}]</span>`,
                    `${escapeHtml(it.description || it.category || 'Item Toko Resmi')}${reqR ? ` • Min Rank ${escapeHtml(reqR)}` : ''}`,
                    btn(lbl, `buyLimitedFromToko('${safeKey}')`, !isBuying && !isShopClosed && stNum > 0 && rOk && char.gold >= pr)
                );
            }).join('');

            const isShopOnline = (typeof ALTA_NETWORK === 'undefined') ? true : ALTA_NETWORK.isOnline();
            const shopHeaderHtml = `
                <div class="rounded-lg border border-cyan-500/35 bg-slate-950/90 p-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div class="min-w-0">
                        <div class="text-xs font-extrabold text-cyan-200 tracking-wider">${escapeHtml(shopCfg.title || '🛒 PASAR RESMI ALTA')}</div>
                        ${shopCfg.bannerText ? `<div class="text-[10px] text-amber-200">${escapeHtml(shopCfg.bannerText)}</div>` : ''}
                    </div>
                    <button type="button" onclick="refreshOfficialShopLive()" class="sys-btn px-2.5 py-1 rounded text-[10px] font-bold border-cyan-400/50 text-cyan-200 shrink-0">🔄 Segarkan Pasar</button>
                </div>
                ${!isShopOnline ? `<div class="rounded-lg border border-rose-500/60 bg-rose-950/40 p-2.5 text-center text-[11px] font-bold text-rose-200">🔴 Mode Offline — Pembelian Pasar Resmi &amp; Toko dikunci. Fitur Jual Item, Alkimia &amp; Mutasi tetap dapat digunakan!</div>` : ''}
                ${isShopClosed ? `<div class="rounded-lg border border-rose-500/60 bg-rose-950/40 p-2.5 text-center text-[11px] font-bold text-rose-200">🔒 Pasar Resmi sedang ditutup sementara oleh Admin.</div>` : ''}
            `;

            const emptyShopNotice = (!potionRows && !customItemRows && !limitedRows && filteredSkills.length === 0 && filteredItems.length === 0)
                ? `<div class="rounded-lg border border-amber-500/40 bg-amber-950/20 p-3 text-center text-[11px] text-amber-200 font-bold">🏪 Toko sedang kosong saat ini. Item otomatis muncul begitu Admin mengisi stok.</div>`
                : '';

            setHtmlIfChanged(shopPane,
                `${shopHeaderHtml}${emptyShopNotice}${limitedRows ? `<div class="text-amber-300 font-bold tracking-widest">🎁 ITEM SPESIAL</div>${limitedRows}` : ''}${potionRows ? `<div class="text-cyan-400 font-bold tracking-widest pt-1.5">POTION</div>${potionRows}` : ''}${customItemRows ? `<div class="text-amber-300 font-bold tracking-widest pt-1.5">ITEM KHUSUS</div>${customItemRows}` : ''}<div class="text-amber-300 font-bold tracking-widest pt-1.5 flex items-center justify-between"><span>SKILL</span><span class="count-pill">${filteredSkills.length} Skill</span></div>${skillFilterBar}<div class="catalog-grid">${skillRows}</div><div class="text-amber-300 font-bold tracking-widest pt-1.5 flex items-center justify-between"><span>SENJATA &amp; ARTEFAK</span><span class="count-pill">${filteredItems.length} Item</span></div>${artFilterBar}<div class="catalog-grid">${itemRows}</div><div class="text-[10px] text-slate-500">Hanya item yang tersedia &amp; berstok yang dapat dibeli.</div>`);

            renderTokoSellPane(char, sellPane);

            const alchemyLockBanner = !unlock.alchemy
                ? `<div class="v13-unlock-lock">🔒 ALKIMIA TERKUNCI — Capai Lv. 3 atau buka Menara Lantai 2 untuk meracik ramuan &amp; pelapis.</div>` : '';
            const o2Def = ALTA_KV_CATALOG.getAlchemyDef('o2');
            const elixirDef = ALTA_KV_CATALOG.getAlchemyDef('elixir');
            const o2Row = o2Def
                ? row(`${escapeHtml(o2Def.icon || '⚗')} ${escapeHtml(o2Def.name)} <span class="text-slate-400 font-normal">(punya ${char.potions.o2 || 0})</span>`, 'Pulihkan 80% MP. Resep: 2 Potion MP (0 Gold)', `<div class="flex flex-col gap-1">${btn('Gunakan', "usePotionField('o2')", (char.potions.o2 || 0) > 0)}${btn('Racik', 'craftO2()', unlock.alchemy && (char.potions.mp || 0) >= 2)}</div>`)
                : '';
            const elixirRow = elixirDef
                ? row(`${escapeHtml(elixirDef.icon || '✨')} ${escapeHtml(elixirDef.name)} <span class="text-slate-400 font-normal">(punya ${char.potions.elixir || 0})</span>`, 'Pulihkan +25% HP & MP serta hapus semua debuff. Resep: 1 Potion HP + 1 Potion MP (0 Gold)', `<div class="flex flex-col gap-1">${btn('Gunakan', "usePotionField('elixir')", (char.potions.elixir || 0) > 0)}${btn('Racik', 'craftElixir()', unlock.alchemy && (char.potions.hp || 0) >= 1 && (char.potions.mp || 0) >= 1 && (char.potions.elixir || 0) < POTION_CAP)}</div>`)
                : '';
            setHtmlIfChanged(alchemyPane,
                `<div class="text-cyan-400 font-bold tracking-widest">ALKIMIA</div>`
                + alchemyLockBanner
                + o2Row
                + elixirRow
                + row('⚗ Pelapis Elemen', coatTxt, `<div class="flex flex-col gap-1"><select id="tk-coat-el" class="sys-input rounded px-1 py-1 text-xs">${elOpts}</select>${btn('Racik', 'craftCoat()', unlock.alchemy && (char.potions.mp || 0) >= 1)}</div>`)
                + row(`💎 Selaraskan Elemen (Serpihan ×${mats.elemShards || 0})`, `Ubah Elemen Bawaan (${char.element}) secara instan, tetap aktif meski karakter terkunci.`, `<div class="flex flex-col gap-1"><select id="tk-shard-el" class="sys-input rounded px-1 py-1 text-xs">${shardOpts}</select>${btn('Pakai', "useElemShard(document.getElementById('tk-shard-el').value)", (mats.elemShards || 0) > 0)}</div>`));

            const appraisalLockBanner = !unlock.appraisal
                ? `<div class="v13-unlock-lock">🔒 APPRAISAL &amp; FUSI TERKUNCI — Capai Lv. 5 atau buka Menara Lantai 3 untuk menaksir &amp; memfusi relik.</div>` : '';
            const lockTargetOpts = Object.values(APPRAISAL_LOCK_TARGETS).map(t => `<option value="${t.id}" ${char.appraisalLockTarget === t.id ? 'selected' : ''}>${escapeHtml(t.label)}</option>`).join('');
            const lockControlBox = `
                <div class="rounded-lg border border-cyan-500/35 bg-slate-950/90 p-2.5 space-y-1.5">
                    <div class="flex items-center justify-between gap-2">
                        <span class="font-bold text-cyan-200">🔒 Katalis Pengunci Appraisal (Stok: ${mats.appraisalLock || 0})</span>
                        <button type="button" onclick="toggleAppraisalLock()" ${unlock.appraisal && ((mats.appraisalLock || 0) > 0 || char.appraisalLockNext) ? '' : 'disabled'} class="sys-btn px-2 py-1 rounded text-[10px] font-bold ${char.appraisalLockNext ? 'border-amber-400 text-amber-200' : ''}">${char.appraisalLockNext ? 'AKTIF ✓' : 'Aktifkan'}</button>
                    </div>
                    <div class="flex items-center gap-2 text-[10px]">
                        <span class="text-slate-400 shrink-0">Fokus Stat:</span>
                        <select onchange="setAppraisalLockTarget(this.value)" class="sys-input rounded px-1.5 py-1 text-[10px] flex-1">${lockTargetOpts}</select>
                    </div>
                </div>
            `;

            const unequippedArts = (char.items || [])
                .filter(id => !char.equip || char.equip.artifact !== id)
                .map(id => ALTA_KV_CATALOG.getGearDef(id, true))
                .filter(it => it && it.slot === 'artifact');
            selectedMutationArtifactIds = selectedMutationArtifactIds.filter(id => unequippedArts.some(a => a.id === id));
            const mutationSection = !unlock.mutation
                ? `<div class="v13-unlock-lock">🔒 MUTASI AETHER TERKUNCI — Capai Lv. 7 atau buka Menara Lantai 5 untuk melebur 3 Artefak setara.</div>`
                : `<div class="rounded-lg border border-purple-500/40 bg-purple-950/15 p-2.5 space-y-2">
                        <div class="flex items-center justify-between gap-2">
                            <span class="font-bold text-purple-200">🧬 MUTASI AETHER (Fusi 3 Artefak Setara)</span>
                            <span class="text-[10px] text-amber-300 font-bold">${selectedMutationArtifactIds.length} / 3 Dipilih</span>
                        </div>
                        <p class="text-[10px] text-slate-300 leading-snug">Pilih 3 Artefak berbeda yang tidak sedang dipakai dengan Tier sama. Artefak pertama menerima Mutasi Aether permanen; 2 lainnya dilebur.</p>
                        <div class="flex flex-wrap gap-1.5">${unequippedArts.length === 0 ? '<span class="text-[10px] text-slate-500">Tidak ada Artefak tidak terpasang.</span>' : unequippedArts.map(a => {
                            const picked = selectedMutationArtifactIds.includes(a.id);
                            return `<button type="button" onclick="toggleMutationSelect('${a.id}')" class="filter-btn ${picked ? 'active' : ''}">${picked ? '✓ ' : ''}${escapeHtml(a.name)} (${escapeHtml(a.tier || 'Klasik')})</button>`;
                        }).join('')}</div>
                        <button type="button" onclick="executeSelectedAetherMutation()" ${selectedMutationArtifactIds.length === 3 ? '' : 'disabled'} class="sys-btn w-full py-1.5 rounded text-[11px] font-bold text-purple-200 border-purple-400/70">🧬 Jalankan Mutasi Aether</button>
                   </div>`;

            setHtmlIfChanged(fusionPane,
                `<div class="text-cyan-400 font-bold tracking-widest">APPRAISAL, FUSI &amp; MUTASI AETHER</div>`
                + appraisalLockBanner
                + row(`📦 Artefak Tersegel ×${char.sealed}`, `Taksir gratis: acak Senjata/Artefak atau Kristal Skill — atau tukar menjadi 2 Potion HP &amp; 2 Potion MP.`, `<div class="flex flex-col gap-1">${btn('Taksir', 'appraiseRelic()', unlock.appraisal && char.sealed > 0)}${btn('Tukar Potion', 'exchangeSealedRelic()', unlock.appraisal && char.sealed > 0)}</div>`)
                + lockControlBox
                + mutationSection
                + (fuseRows || `<div class="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 text-[11px] text-slate-400">Belum ada Senjata atau Artefak untuk difusi. Beli perlengkapan di sub-tab Toko terlebih dahulu.</div>`));

            renderBlackMarketPane(char, bmPane);
        }

        function renderTokoSellPane(char, sellPane) {
            if (!sellPane) return;
            setHtmlIfChanged(sellPane, `
                <div class="sell-summary-banner space-y-2 p-3">
                    <div class="flex items-center justify-between gap-2">
                        <span class="text-amber-300 font-bold tracking-widest">🪙 PENJUALAN ASET EKONOMI ALTA</span>
                        <span class="sell-badge-discount">Marketplace Pemain</span>
                    </div>
                    <p class="text-[11px] text-slate-300 leading-relaxed">
                        Dalam Sistem Ekonomi Tertutup ALTA, NPC tidak mencetak Gold baru. Untuk menjual aset dan mendapatkan Gold asli, buka tab <strong>Teman &rarr; Marketplace</strong> dan jual langsung ke pemain lain.
                    </p>
                    <button type="button" onclick="switchView('friends'); if(window.AltaSocial && window.AltaSocial.setSubTab) window.AltaSocial.setSubTab('market');" class="sys-btn w-full py-2 rounded text-xs font-bold text-amber-200 border-amber-400/60">
                        🛒 Buka Marketplace Pemain
                    </button>
                </div>
            `);
        }

        async function buyItem(id) {
            const char = worldState.player;
            const it = ITEM_CATALOG.find(x => x.id === id);
            if (!it || char.items.includes(id)) return;
            if (typeof ALTA_ECOSYSTEM !== 'undefined') {
                if (ALTA_ECOSYSTEM.isBuyingOfficialShop && ALTA_ECOSYSTEM.isBuyingOfficialShop()) {
                    showToast('Transaksi sebelumnya masih berjalan...', true);
                    return;
                }
                if (!ALTA_ECOSYSTEM.isItemVisibleInShop(id, it)) {
                    showToast('Item sedang habis stok atau dinonaktifkan.', true);
                    return;
                }
                const ov = ALTA_ECOSYSTEM.getItemOverride(id);
                const reqRank = (ov && ov.requiredRank) || it.requiredRank || '';
                if (!ALTA_ECOSYSTEM.meetsRankGate(reqRank, char.rankTier || 'F', 'shop')) {
                    showToast(`Butuh minimal Rank ${reqRank} untuk membeli ${it.name}!`, true);
                    return;
                }
            }
            const canonicalPrice = typeof ALTA_ECOSYSTEM !== 'undefined' ? ALTA_ECOSYSTEM.getCanonicalShopPrice(id, it.price) : it.price;
            if (char.gold < canonicalPrice) { showToast(`Gold kurang! Butuh ${canonicalPrice}.`, true); return; }
            let buyRes = null;
            if (typeof ALTA_ECOSYSTEM !== 'undefined') {
                buyRes = await ALTA_ECOSYSTEM.buyFromOfficialShop({ itemId: id, quantity: 1, fallbackPrice: canonicalPrice });
                if (!buyRes.ok) {
                    showToast(buyRes.error || 'Pembelian gagal.', true);
                    renderTokoView();
                    return;
                }
            }
            const totalCost = Math.max(0, Math.floor(Number(buyRes?.data?.totalCost ?? canonicalPrice) || 0));
            if (!char.stats || typeof char.stats !== 'object') char.stats = { uniqueKills: 0, goldSpent: 0 };
            if (!buyRes || !buyRes.goldSpentUpdated) {
                char.stats.goldSpent = (char.stats.goldSpent || 0) + totalCost;
            }
            char.items.push(id);
            if (!char.equip[it.slot]) char.equip[it.slot] = id;
            addLog(`[TOKO] ${char.name} membeli ${it.name} (-${totalCost} Gold).`, 'system');
            showToast(`✓ ${it.name} dibeli!`);
            await persistEconomyShopPurchase(`Beli ${it.name}`);
            if (typeof ALTA_GDRIVE_SYNC !== 'undefined') ALTA_GDRIVE_SYNC.notifyMilestone('transaction');
            renderTokoView();
            renderStatic();
        }

        function equipItem(id) {
            const char = worldState.player;
            const it = typeof ALTA_KV_CATALOG !== 'undefined' ? ALTA_KV_CATALOG.getGearDef(id, true) : ITEM_CATALOG.find(x => x.id === id);
            if (!it || !char.items.includes(id)) return;
            char.equip[it.slot] = id;
            saveState();
            renderTokoView();
            renderStatic();
        }

        function unequipItem(slot) {
            const char = worldState.player;
            if (!char.equip || !char.equip[slot]) return;
            char.equip[slot] = null;
            saveState();
            renderTokoView();
            renderStatic();
        }

        function spendGold(char, n) { char.gold -= n; char.stats.goldSpent += n; }
        const rnd = (arr) => arr[Math.floor(Math.random() * arr.length)];

        function checkTitles() {
            const c = worldState && worldState.player;
            if (!c) return;
            TITLE_CATALOG.forEach(t => {
                if (!c.titles.includes(t.id) && t.ok(c)) {
                    c.titles.push(t.id);
                    addLog(`[GELAR] ${c.name} meraih gelar [${t.name}] (${t.desc}).`, 'ai');
                    showToast(`🏅 Gelar baru: ${t.name}`);
                }
            });
        }

        function onUniqueDefeated(char, m, st = null) {
            char.stats.uniqueKills += 1;
            const dropBonus = ((st && st.dropRateBonus) || 0) + ((st && st.fragmentDropBonus) || 0);
            if (m.floor >= 20) {
                if (!Array.isArray(char.uniqueGoldClaimedFloors)) char.uniqueGoldClaimedFloors = [];
                if (!char.uniqueGoldClaimedFloors.includes(m.floor)) {
                    char.uniqueGoldClaimedFloors.push(m.floor);
                    char.uniqueGoldClaimedFloors.sort((a, b) => a - b);
                    char.sealed = (char.sealed || 0) + 1;
                    appendBattleLog(`📦 [Bonus Unik Lt.${m.floor}] +1 Artefak Tersegel!`, 'text-amber-300 font-bold');
                }
            }
            if (Math.random() < Math.min(1, (char.job === 'Raja Iblis' ? 0.62 : 0.5) + dropBonus)) {
                char.sealed += 1;
                appendBattleLog('📦 Menjarah Artefak Tersegel! Taksir atau tukar di Toko.', 'text-amber-300 font-bold');
            }
            const b = char.bounty;
            const c = b && BOUNTY_BOARD.find(x => x.id === b.id);
            if (!c) return;
            b.kills += 1;
            if (b.kills >= c.need) {
                char.bounty = null;
                char.sealed = (char.sealed || 0) + 2;
                char.rankStars = (char.rankStars || 0) + 1;
                if (typeof ALTA_ECOSYSTEM !== 'undefined') {
                    ALTA_ECOSYSTEM.normalizePlayerRankStars(char);
                    ALTA_ECOSYSTEM.renderRankBadges();
                }
                appendBattleLog(`📜 KONTRAK SELESAI! +2 Artefak Tersegel & +1⭐ Bintang Rank dari Guild.`, 'text-amber-300 font-bold');
                addLog(`[GUILD] ${char.name} menuntaskan kontrak perburuan Monster Unik (+2 Artefak Tersegel, +1⭐ Bintang).`, 'ai');
            } else {
                appendBattleLog(`📜 Kontrak Guild: ${b.kills}/${c.need} Monster Unik.`, 'text-cyan-300');
            }
        }

        function takeBounty(id) {
            const c = worldState.player, bd = BOUNTY_BOARD.find(x => x.id === id);
            if (!bd || c.bounty) return;
            if (RANK_ORDER.indexOf(computeGuildRank(c.level)) < RANK_ORDER.indexOf(bd.rank)) { showToast(`Butuh Guild Rank ${bd.rank}!`, true); return; }
            c.bounty = { id, kills: 0 };
            addLog(`[GUILD] ${c.name} mengambil kontrak perburuan ${bd.need} Monster Unik (Rank ${bd.rank}).`, 'ai');
            saveState(); renderCharsView();
        }
        function cancelBounty() { worldState.player.bounty = null; saveState(); renderCharsView(); }

        function awakenJob(job) {
            const c = worldState.player, pth = WORLD_JOB_PATHS.find(x => x.job === job);
            if (!pth || c.job === job || c.level < pth.lv || !pth.titles.every(t => c.titles.includes(t))) { showToast('Syarat belum terpenuhi!', true); return; }
            if (awakenArmed !== job) {
                awakenArmed = job;
                setTimeout(() => { if (awakenArmed === job) { awakenArmed = null; renderCharsView(); } }, 5000);
                showToast(`Ambil alih Job ${job}? Tekan lagi untuk lanjut.`, true);
                renderCharsView();
                return;
            }
            awakenArmed = null;
            worldState.inhabitants.forEach(n => { if (n.job === job) n.job = 'Adventurer'; });
            const old = c.job; c.job = job;
            const st = computeStats(c); c.hp = st.maxHp; c.mp = st.maxMp; wasDungeonSealed = false;
            addLog(`[UNIQUE WORLD JOB] ${c.name} bangkit dari ${old} menjadi ${job}!`, 'ai');
            showToast(`⚜ Job ${job} dibangkitkan!`);
            saveState(); renderStatic(); renderCharsView();
        }
        let awakenArmed = null;

        function appraiseRelic() {
            const c = worldState.player;
            const unlock = getFeatureUnlockState(c);
            if (!unlock.appraisal) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                showToast('Appraisal terbuka di Lv. 5 atau Menara Lantai 3!', true);
                return;
            }
            if (c.sealed <= 0) { showToast('Tidak ada Artefak Tersegel.', true); return; }
            c.sealed -= 1;
            const fi = ITEM_CATALOG.filter(i => !c.items.includes(i.id));
            const fs = SKILL_CATALOG.filter(k => !hasCatalogSkill(c, k));
            const lockUsed = Boolean(c.appraisalLockNext && c.materials && (c.materials.appraisalLock || 0) > 0);
            let msg;
            if (lockUsed && fi.length) {
                const targetCfg = APPRAISAL_LOCK_TARGETS[c.appraisalLockTarget] || APPRAISAL_LOCK_TARGETS.combat;
                const lockedPool = fi.filter(i => i.stats && targetCfg.stats.some(s => (i.stats[s] || 0) > 0));
                const it = rnd(lockedPool.length ? lockedPool : fi);
                c.materials.appraisalLock -= 1;
                c.appraisalLockNext = false;
                c.items.push(it.id);
                if (!c.equip[it.slot]) c.equip[it.slot] = it.id;
                msg = `[🔒 Katalis ${targetCfg.label}] ${it.name}!`;
            } else if ((Math.random() < 0.6 && fi.length) || (!fs.length && fi.length)) {
                const it = rnd(fi); c.items.push(it.id); if (!c.equip[it.slot]) c.equip[it.slot] = it.id; msg = `${it.name}!`;
            } else if (fs.length) {
                const k = rnd(fs); addCatalogSkill(c, k); msg = `Kristal Skill: ${k.name}!`;
            } else {
                if (!c.potions) c.potions = { hp: 0, mp: 0, o2: 0, elixir: 0 };
                c.potions.elixir = Math.min(POTION_CAP, (c.potions.elixir || 0) + 1);
                msg = 'koleksi lengkap, diganti +1 Elixir Pemurni';
            }
            if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('unlock');
            addLog(`[APPRAISAL] ${c.name} menaksir relik tersegel: ${msg}`, 'ai');
            showToast(`📦 Hasil taksiran: ${msg}`);
            saveState(); renderTokoView(); renderStatic();
        }

        function exchangeSealedRelic() {
            const c = worldState.player;
            const unlock = getFeatureUnlockState(c);
            if (!unlock.appraisal) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                showToast('Appraisal terbuka di Lv. 5 atau Menara Lantai 3!', true);
                return;
            }
            if ((c.sealed || 0) <= 0) { showToast('Tidak ada Artefak Tersegel.', true); return; }
            c.sealed -= 1;
            if (!c.potions) c.potions = { hp: 0, mp: 0, o2: 0, elixir: 0 };
            c.potions.hp = Math.min(POTION_CAP, (c.potions.hp || 0) + 2);
            c.potions.mp = Math.min(POTION_CAP, (c.potions.mp || 0) + 2);
            if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('buy');
            addLog(`[APPRAISAL] ${c.name} menukar 1 Artefak Tersegel menjadi 2 Potion HP & 2 Potion MP.`, 'system');
            showToast(`🧪 1 Artefak Tersegel ditukar (+2 Potion HP & +2 Potion MP)!`);
            saveState(); renderTokoView(); if (activeTab === 'chars') renderCharsView();
        }

        function fuseItem(id) {
            const c = worldState.player;
            const it = typeof ALTA_KV_CATALOG !== 'undefined' ? ALTA_KV_CATALOG.getGearDef(id, true) : ITEM_CATALOG.find(x => x.id === id);
            const unlock = getFeatureUnlockState(c);
            if (!unlock.appraisal) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                showToast('Fusi terbuka di Lv. 5 atau Menara Lantai 3!', true);
                return;
            }
            if (!it || !c.items.includes(id) || c.fused[id]) return;
            c.fused[id] = rnd(['hpRegen', 'mpRegen']);
            if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('unlock');
            addLog(`[FUSI] ${it.name} difusi (0 Gold): stat +50% & pasif ${c.fused[id] === 'hpRegen' ? '+1 Regen HP' : '+1 Regen MP'}.`, 'system');
            showToast(`✨ ${it.name} terfusi!`);
            saveState(); renderTokoView(); renderStatic();
        }

        function craftO2() {
            const c = worldState.player;
            const o2Def = ALTA_KV_CATALOG.getAlchemyDef('o2');
            if (!o2Def) { showToast('Resep Potion Oksigen sedang dinonaktifkan Admin.', true); return; }
            if (!getFeatureUnlockState(c).alchemy) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                showToast('Alkimia terbuka di Lv. 3 atau Menara Lantai 2!', true);
                return;
            }
            if ((c.potions.mp || 0) < 2) { showToast(`Butuh 2 Potion MP!`, true); return; }
            c.potions.mp -= 2; c.potions.o2 = Math.min(POTION_CAP, (c.potions.o2 || 0) + 1);
            if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('buy');
            showToast(`⚗ ${o2Def.name} diracik!`); saveState(); renderTokoView();
        }

        function craftElixir() {
            const c = worldState.player;
            if (!c) return;
            const elDef = ALTA_KV_CATALOG.getAlchemyDef('elixir');
            if (!elDef) { showToast('Resep Elixir sedang dinonaktifkan Admin.', true); return; }
            if (!getFeatureUnlockState(c).alchemy) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                showToast('Alkimia terbuka di Lv. 3 atau Menara Lantai 2!', true);
                return;
            }
            if ((c.potions.elixir || 0) >= POTION_CAP) { showToast(`${elDef.name} sudah maksimal (${POTION_CAP}).`, true); return; }
            if ((c.potions.hp || 0) < 1 || (c.potions.mp || 0) < 1) {
                showToast(`Butuh 1 Potion HP + 1 Potion MP!`, true);
                return;
            }
            c.potions.hp -= 1;
            c.potions.mp -= 1;
            c.potions.elixir = (c.potions.elixir || 0) + 1;
            if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('buy');
            addLog(`[ALKIMIA] ${c.name} meracik ${elDef.name} (-1 Potion HP, -1 Potion MP).`, 'system');
            showToast(`✨ ${elDef.name} diracik!`);
            saveState();
            renderTokoView();
        }

        function craftCoat() {
            const c = worldState.player;
            if (!getFeatureUnlockState(c).alchemy) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                showToast('Alkimia terbuka di Lv. 3 atau Menara Lantai 2!', true);
                return;
            }
            const coatElNode = document.getElementById('tk-coat-el');
            const el = coatElNode ? coatElNode.value : 'Api';
            if (!ELEMENTS[el]) return;
            if (c.potions.mp < 1) { showToast('Butuh 1 Potion MP!', true); return; }
            c.potions.mp -= 1; c.coat = { el, turns: 10 };
            if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playElement(el);
            addLog(`[ALKIMIA] Senjata ${c.name} dilapisi elemen ${el} (10 giliran).`, 'system');
            showToast(`⚗ Pelapis ${el} aktif (10 giliran)`); saveState(); renderTokoView();
        }

        function saveBuildPreset(idx) {
            const c = worldState && worldState.player;
            if (!c || idx < 0 || idx > 2) return false;
            if (!Array.isArray(c.buildPresets)) c.buildPresets = [null, null, null];
            c.buildPresets[idx] = {
                name: `Build ${idx + 1}`,
                weapon: (c.equip && c.equip.weapon) || null,
                artifact: (c.equip && c.equip.artifact) || null,
                comboSlots: Array.isArray(c.skillComboSlots) ? c.skillComboSlots.slice(0, 3) : [],
                savedAt: Date.now()
            };
            if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('preset');
            addLog(`[PRESET v13] Build Slot ${idx + 1} disimpan.`, 'system');
            saveState();
            renderCharsExtra();
            showToast(`💾 Build Preset ${idx + 1} disimpan!`);
            return true;
        }

        function applyBuildPreset(idx) {
            const c = worldState && worldState.player;
            if (!c || idx < 0 || idx > 2) return { ok: false, code: 'INVALID_SLOT' };
            if (sellTxInProgress) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                showToast('Transaksi sedang berlangsung, tunggu sebentar.', true);
                return { ok: false, code: 'TX_IN_PROGRESS' };
            }
            const preset = Array.isArray(c.buildPresets) ? c.buildPresets[idx] : null;
            if (!preset) {
                showToast(`Preset ${idx + 1} masih kosong.`, true);
                return { ok: false, code: 'EMPTY_PRESET' };
            }
            const owned = Array.isArray(c.items) ? c.items : [];
            const nextWpn = (preset.weapon && owned.includes(preset.weapon)) ? preset.weapon : null;
            const nextArt = (preset.artifact && owned.includes(preset.artifact)) ? preset.artifact : null;
            c.equip = { weapon: nextWpn, artifact: nextArt };
            const validSkillIds = new Set((c.skills || []).filter(s => s.type === 'Aktif').map(s => Number(s.id)));
            c.skillComboSlots = (Array.isArray(preset.comboSlots) ? preset.comboSlots : [])
                .map(x => Number(x))
                .filter(id => validSkillIds.has(id))
                .slice(0, 3);
            if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('preset');
            addLog(`[PRESET v13] Build Preset ${idx + 1} diterapkan.`, 'system');
            saveState();
            renderStatic();
            showToast(`⚡ Build Preset ${idx + 1} aktif!`);
            return { ok: true, weapon: nextWpn, artifact: nextArt, comboSlots: c.skillComboSlots };
        }

        function toggleSkillComboSlot(skillId) {
            const c = worldState && worldState.player;
            if (!c) return false;
            const sid = Number(skillId);
            const sk = (c.skills || []).find(s => Number(s.id) === sid && s.type === 'Aktif');
            if (!sk) return false;
            if (!Array.isArray(c.skillComboSlots)) c.skillComboSlots = [];
            const idx = c.skillComboSlots.findIndex(x => Number(x) === sid);
            if (idx >= 0) {
                c.skillComboSlots.splice(idx, 1);
            } else {
                if (c.skillComboSlots.length >= 3) c.skillComboSlots.shift();
                c.skillComboSlots.push(sid);
            }
            if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('click');
            saveState();
            renderStatic();
            return true;
        }

        function buyLegacyReward(itemId) {
            const c = worldState && worldState.player;
            const item = LEGACY_SHOP_ITEMS.find(x => x.id === itemId);
            if (!c || !item || sellTxInProgress) return false;
            if ((c.legacyMarks || 0) < item.cost) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                showToast(`Butuh ${item.cost} Poin Warisan!`, true);
                return false;
            }
            if (item.kind === 'cosmetic' && Array.isArray(c.legacyOwned) && c.legacyOwned.includes(item.id)) {
                return toggleLegacyCosmetic(item.id);
            }
            sellTxInProgress = true;
            const snapshot = JSON.stringify(worldState);
            try {
                c.legacyMarks -= item.cost;
                if (item.kind === 'cosmetic') {
                    if (!Array.isArray(c.legacyOwned)) c.legacyOwned = [];
                    c.legacyOwned.push(item.id);
                    c.activeCosmetic = item.id;
                } else if (item.kind === 'material') {
                    if (!c.materials) c.materials = { elemShards: 0, appraisalLock: 0 };
                    c.materials[item.key] = (c.materials[item.key] || 0) + item.qty;
                }
                addLog(`[WARISAN v13] ${c.name} menukar ${item.cost} Poin Warisan → ${item.name}.`, 'system');
                const saveRes = flushSaveStrict({ userAction: true, forceOverwrite: true });
                if (!saveRes.ok) throw new Error('SAVE_FAILED');
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('unlock');
                showToast(`🏛️ ${item.name} diperoleh!`);
                renderStatic();
                return true;
            } catch (err) {
                worldState = JSON.parse(snapshot);
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                showToast('Gagal menyimpan penukaran Poin Warisan.', true);
                return false;
            } finally {
                sellTxInProgress = false;
            }
        }

        function toggleLegacyCosmetic(cosId) {
            const c = worldState && worldState.player;
            if (!c || !Array.isArray(c.legacyOwned) || !c.legacyOwned.includes(cosId)) return false;
            c.activeCosmetic = (c.activeCosmetic === cosId) ? null : cosId;
            if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('click');
            saveState();
            renderStatic();
            return true;
        }

        function renderCharsExtra() {
            const c = worldState && worldState.player;
            if (!c) return;
            const myRank = RANK_ORDER.indexOf(computeGuildRank(c.level));
            const btn = (l, fn, ok) => `<button type="button" onclick="${fn}" ${ok ? '' : 'disabled'} class="sys-btn px-2.5 py-1.5 rounded text-[11px] font-bold shrink-0">${l}</button>`;
            const row = (a, b, r) => `<div class="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/85 p-2.5"><div class="min-w-0"><div class="font-bold text-white break-words">${a}</div><div class="text-[10px] text-slate-400 leading-snug">${b}</div></div>${r}</div>`;
            const h = (t) => `<div class="text-cyan-400 font-bold tracking-widest">${t}</div>`;

            const presetBar = document.getElementById('char-preset-bar');
            if (presetBar) {
                const presets = Array.isArray(c.buildPresets) ? c.buildPresets : [null, null, null];
                const presetCards = [0, 1, 2].map(idx => {
                    const pr = presets[idx];
                    const wName = pr && pr.weapon ? ((ALTA_KV_CATALOG.getGearDef(pr.weapon, true) || {}).name || pr.weapon) : 'Kosong';
                    const aName = pr && pr.artifact ? ((ALTA_KV_CATALOG.getGearDef(pr.artifact, true) || {}).name || pr.artifact) : 'Kosong';
                    const comboN = pr && Array.isArray(pr.comboSlots) ? pr.comboSlots.length : 0;
                    return `<div class="rounded border border-slate-800 bg-slate-950/90 p-2 space-y-1.5">
                        <div class="text-[11px] font-bold text-amber-200">Preset ${idx + 1}</div>
                        <div class="text-[10px] text-slate-400 truncate">${pr ? `${escapeHtml(wName)} / ${escapeHtml(aName)} • ${comboN} Combo` : 'Kosong'}</div>
                        <div class="flex gap-1">
                            <button type="button" onclick="saveBuildPreset(${idx})" class="sys-btn px-1.5 py-1 rounded text-[10px] flex-1">Simpan</button>
                            <button type="button" onclick="applyBuildPreset(${idx})" ${pr ? '' : 'disabled'} class="sys-btn px-1.5 py-1 rounded text-[10px] flex-1">Pakai</button>
                        </div>
                    </div>`;
                }).join('');
                setHtmlIfChanged(presetBar, `<div class="section-box rounded-lg p-3.5 space-y-2 font-mono text-xs">${h('3 BUILD PRESET')}<div class="v13-preset-grid">${presetCards}</div></div>`);
            }

            const paths = WORLD_JOB_PATHS.map(p => {
                const need = p.titles.map(id => { const t = TITLE_CATALOG.find(x => x.id === id); return `${c.titles.includes(id) ? '✓' : '✗'} ${t.name}`; }).join(', ');
                const ready = c.level >= p.lv && p.titles.every(id => c.titles.includes(id));
                const mine = c.job === p.job;
                return row(`⚜ ${p.job}`, `Gelar: ${need} • Lv. ${p.lv}+ ${c.level >= p.lv ? '✓' : '✗'}`,
                    mine ? '<span class="text-[10px] text-amber-300 font-bold shrink-0">JOB-MU</span>' : btn(awakenArmed === p.job ? 'YAKIN?' : 'Bangkitkan', `awakenJob('${p.job}')`, ready));
            }).join('');
            const jobPathsBox = document.getElementById('ui-job-paths-box');
            if (jobPathsBox) {
                setHtmlIfChanged(jobPathsBox, `<div class="section-box rounded-lg p-3.5 space-y-2 font-mono text-xs">${h('JALUR UNIQUE WORLD JOB')}${paths}</div>`);
            }

            const gearBox = document.getElementById('ui-gear-extra');
            if (gearBox) {
                const wpn = typeof ALTA_KV_CATALOG !== 'undefined' ? ALTA_KV_CATALOG.getGearDef(c.equip && c.equip.weapon, true) : ITEM_CATALOG.find(i => i.id === (c.equip && c.equip.weapon));
                const art = typeof ALTA_KV_CATALOG !== 'undefined' ? ALTA_KV_CATALOG.getGearDef(c.equip && c.equip.artifact, true) : ITEM_CATALOG.find(i => i.id === (c.equip && c.equip.artifact));
                const wpnMut = wpn && c.aetherMutations && c.aetherMutations[wpn.id] ? AETHER_MUTATIONS[c.aetherMutations[wpn.id]] : null;
                const artMut = art && c.aetherMutations && c.aetherMutations[art.id] ? AETHER_MUTATIONS[c.aetherMutations[art.id]] : null;
                const equipSummary = `<div class="section-box rounded-lg p-3.5 space-y-2 font-mono text-xs">${h('PERLENGKAPAN TERPASANG')}`
                    + row(`⚔ Senjata: ${wpn ? escapeHtml(wpn.name) : '<span class="text-slate-500">Kosong</span>'}${wpnMut ? ` <span class="v13-aether-badge">${escapeHtml(wpnMut.name)}</span>` : ''}`, wpn ? `${Object.keys(wpn.stats).map(k => `+${wpn.stats[k]} ${k.toUpperCase()}`).join(', ')} • Elemen ${getItemElement(wpn)}${c.fused[wpn.id] ? ' • Terfusi (+50%)' : ''}` : 'Pasang atau beli Senjata di tab Pasar', wpn ? btn('Lepas', `unequipItem('weapon'); renderCharsExtra();`, true) : '')
                    + row(`🧿 Artefak: ${art ? escapeHtml(art.name) : '<span class="text-slate-500">Kosong</span>'}${artMut ? ` <span class="v13-aether-badge">${escapeHtml(artMut.name)}</span>` : ''}`, art ? `${Object.keys(art.stats).map(k => `+${art.stats[k]} ${k.toUpperCase()}`).join(', ')} • Elemen ${getItemElement(art)}${c.fused[art.id] ? ' • Terfusi (+50%)' : ''}${artMut ? ' • ' + artMut.desc : ''}` : 'Pasang atau beli Artefak di tab Pasar', art ? btn('Lepas', `unequipItem('artifact'); renderCharsExtra();`, true) : '')
                    + `</div>`;

                const fbtn = (k, l) => `<button type="button" onclick="setInvFilter('${k}')" class="px-2.5 py-1 rounded text-[11px] font-bold border ${invFilter === k ? 'bg-cyan-500/25 text-cyan-200 border-cyan-400' : 'bg-slate-900 text-slate-400 border-slate-700'}">${l}</button>`;
                const inv = [];
                if (invFilter !== 'alkimia') {
                    (c.items || []).map(id => typeof ALTA_KV_CATALOG !== 'undefined' ? ALTA_KV_CATALOG.getGearDef(id, true) : ITEM_CATALOG.find(i => i.id === id)).filter(Boolean).forEach(i => {
                        const iMut = c.aetherMutations && c.aetherMutations[i.id] ? AETHER_MUTATIONS[c.aetherMutations[i.id]] : null;
                        inv.push(row(`${escapeHtml(i.name)}${c.equip[i.slot] === i.id ? ' <span class="text-emerald-300 text-[10px]">TERPASANG</span>' : ''}${iMut ? ` <span class="v13-aether-badge">${escapeHtml(iMut.name)}</span>` : ''}`, `${i.slot === 'weapon' ? 'Senjata' : 'Artefak'} • Elemen ${getItemElement(i)}${c.fused[i.id] ? ' • Terfusi' : ''}${iMut ? ' • ' + iMut.desc : ''}`, c.equip[i.slot] === i.id ? btn('Lepas', `unequipItem('${i.slot}'); renderCharsExtra();`, true) : btn('Pakai', `equipItem('${i.id}'); renderCharsExtra();`, true)));
                    });
                    inv.push(row(`📦 Artefak Tersegel ×${c.sealed}`, 'Taksir atau tukar di Pasar → Fusi & Appraisal', ''));
                }
                if (invFilter !== 'equip') {
                    const ownedScrolls = EXCLUSIVE_SCROLL_CATALOG.filter(sc => c.consumables && (parseInt(c.consumables[sc.id], 10) || 0) > 0);
                    ownedScrolls.forEach(sc => {
                        const qty = Math.max(0, parseInt(c.consumables[sc.id], 10) || 0);
                        inv.push(row(`${sc.icon} ${escapeHtml(sc.name)} ×${qty} <span class="text-amber-300 text-[10px]">EKSKLUSIF</span>`, escapeHtml(sc.desc), btn('Pakai', `useExclusiveScroll('${sc.id}')`, qty > 0)));
                    });
                    CUSTOM_CONSUMABLE_CATALOG.forEach(cc => {
                        const qty = c.consumables ? Math.max(0, parseInt(c.consumables[cc.id], 10) || 0) : 0;
                        if (qty > 0) {
                            const safeId = String(cc.id).replace(/'/g, "\\'");
                            inv.push(row(`${escapeHtml(cc.icon || '🎁')} ${escapeHtml(cc.name)} ×${qty}`, escapeHtml(cc.desc || 'Item khusus'), btn('Pakai', `useCustomConsumable('${safeId}')`, qty > 0)));
                        }
                    });
                    if (Array.isArray(c.customInventory)) {
                        c.customInventory.forEach(ci => {
                            const q = Math.max(0, parseInt(ci && ci.qty, 10) || 0);
                            if (ci && ci.id && q > 0) {
                                inv.push(row(`🎁 ${escapeHtml(ci.name || ci.id)} ×${q}`, `Kode Item: ${escapeHtml(ci.id)}`, '<span class="text-[10px] text-amber-300 font-bold shrink-0">DIMILIKI</span>'));
                            }
                        });
                    }
                    const potParts = [];
                    if (ALTA_KV_CATALOG.isPotionActive('hp')) potParts.push(`HP ×${c.potions.hp || 0}`);
                    if (ALTA_KV_CATALOG.isPotionActive('mp')) potParts.push(`MP ×${c.potions.mp || 0}`);
                    if (ALTA_KV_CATALOG.isPotionActive('o2')) potParts.push(`O2 ×${c.potions.o2 || 0}`);
                    if (ALTA_KV_CATALOG.isPotionActive('elixir')) potParts.push(`Elixir ×${c.potions.elixir || 0}`);
                    POTIONS.filter(p => p.isCustomKv).forEach(p => {
                        const pq = (c.potions && c.potions[p.id]) || 0;
                        if (pq > 0) potParts.push(`${p.name} ×${pq}`);
                    });
                    if (potParts.length > 0) {
                        inv.push(row(`🧪 Potion ${potParts.join(' • ')}`, c.o2Turns > 0 ? `Buff Oksigen aktif: ${c.o2Turns} giliran` : 'Gunakan di Pasar atau arena', ''));
                    }
                    inv.push(row('Pelapis Elemen', c.coat ? `${c.coat.el} • ${c.coat.turns} giliran` : 'Tidak aktif', ''));
                }
                const titles = TITLE_CATALOG.map(t => {
                    const has = c.titles.includes(t.id);
                    const st = Object.keys(t.stats).map(k => `+${t.stats[k]} ${k.toUpperCase()}`).join(', ');
                    return row(`${has ? '🏅' : '🔒'} ${escapeHtml(t.name)}`, `${t.desc} • ${st}`, has ? '<span class="text-[10px] text-emerald-300 font-bold shrink-0">AKTIF</span>' : '');
                }).join('');
                const invHtml = `<div class="section-box rounded-lg p-3.5 space-y-2 font-mono text-xs">${h('INVENTARIS')}<div class="flex gap-1.5">${fbtn('all', 'Semua')}${fbtn('equip', 'Equip')}${fbtn('alkimia', 'Alkimia')}</div>${inv.join('')}</div>`;
                setHtmlIfChanged(gearBox, equipSummary + invHtml + `<div class="section-box rounded-lg p-3.5 space-y-2 font-mono text-xs">${h('GELAR PENCAPAIAN')}${titles}</div>`);
            }

            const comboBox = document.getElementById('char-combo-synergy-box');
            if (comboBox) {
                const activeSkills = (c.skills || []).filter(s => s.type === 'Aktif');
                const comboIds = (Array.isArray(c.skillComboSlots) ? c.skillComboSlots : []).map(x => Number(x));
                const resonance = getElementResonance(c);
                const synergy = getSkillSynergyChain(c);
                const slotChips = activeSkills.length === 0
                    ? '<div class="text-[11px] text-slate-500">Belum ada skill Aktif untuk Rantai Sinergi.</div>'
                    : `<div class="flex flex-wrap gap-1.5">${activeSkills.map(sk => {
                        const on = comboIds.includes(Number(sk.id));
                        return `<button type="button" onclick="toggleSkillComboSlot(${sk.id})" class="filter-btn ${on ? 'active' : ''}">${on ? '✓ ' : ''}${escapeHtml(sk.name)} (${escapeHtml(getSkillElement(sk, c))})</button>`;
                    }).join('')}</div>`;
                setHtmlIfChanged(comboBox, `<div class="section-box rounded-lg p-3.5 space-y-2 font-mono text-xs">
                    <div class="flex items-center justify-between gap-2">${h('RANTAI SINERGI 3-SLOT & RESONANSI')}<span class="text-[10px] text-amber-300 font-bold">${comboIds.length}/3 Slot</span></div>
                    ${slotChips}
                    <div class="rounded border border-slate-800 bg-slate-950/90 p-2 space-y-1 text-[11px]">
                        <div><span class="text-cyan-300 font-bold">🔮 Resonansi:</span> ${escapeHtml(resonance.label)} — <span class="text-slate-300">${escapeHtml(resonance.desc)}</span></div>
                        <div><span class="text-amber-300 font-bold">⛓️ Rantai Sinergi:</span> ${escapeHtml(synergy.label)} — <span class="text-slate-300">${escapeHtml(synergy.desc)}</span></div>
                    </div>
                </div>`);
            }

            const passivesBox = document.getElementById('ui-skill-passives-box');
            if (passivesBox) {
                const passiveSkills = (c.skills || []).filter(s => s.type === 'Pasif');
                const jobPassive = JOBS[c.job] && JOBS[c.job].passiveDesc ? JOBS[c.job].passiveDesc : 'Tidak ada pasif khusus';
                const fusedPassives = ITEM_CATALOG.filter(i => c.fused && c.fused[i.id]).map(i =>
                    row(`✨ ${escapeHtml(i.name)} (Terfusi)`, `Stat item +50% & pasif ${c.fused[i.id] === 'hpRegen' ? '+1 Regen HP/35s' : '+1 Regen MP'}`, '<span class="text-[10px] text-emerald-300 font-bold shrink-0">AKTIF</span>')
                ).join('');
                setHtmlIfChanged(passivesBox, `<div class="section-box rounded-lg p-3.5 space-y-2 font-mono text-xs">${h('RINGKASAN PASIF JIWA')}`
                    + row(`⚜ Pasif Job (${escapeHtml(c.job)})`, escapeHtml(jobPassive), '<span class="text-[10px] text-cyan-300 font-bold shrink-0">PASIF JOB</span>')
                    + (passiveSkills.length ? row('✦ Skill Pasif Terpasang', `${passiveSkills.length} skill pasif aktif menambah stat/regen otomatis`, '') : '')
                    + fusedPassives
                    + `</div>`);
            }

            const guildBox = document.getElementById('ui-guild-bounty-box');
            if (guildBox) {
                const act = c.bounty && BOUNTY_BOARD.find(x => x.id === c.bounty.id);
                const bounty = act
                    ? row(`📜 Kontrak Aktif (Rank ${act.rank})`, `Monster Unik: ${c.bounty.kills}/${act.need} • Hadiah 🪙 ${act.gold} • peluang skill langka ×2`, btn('Batal', 'cancelBounty()', true))
                    : BOUNTY_BOARD.map(bd => row(`Rank ${bd.rank}: Buru ${bd.need} Monster Unik`, `Hadiah 🪙 ${bd.gold} • peluang skill Unique/Ultimate ×2`, btn('Ambil', `takeBounty('${bd.id}')`, myRank >= RANK_ORDER.indexOf(bd.rank)))).join('');
                const decree = getGlobalWorldDecree(worldState);
                const decreeBlock = `<div class="section-box rounded-lg p-3.5 space-y-1.5 font-mono text-xs">${h('DEKRIT GLOBAL DUNIA ALTA')}`
                    + row(`⚜️ ${escapeHtml(decree.name)}`, `Pemegang (${escapeHtml(decree.job)}): ${escapeHtml(decree.holderName)} • ${escapeHtml(decree.desc)}`, '<span class="text-[10px] text-amber-300 font-bold shrink-0">AKTIF</span>')
                    + `</div>`;
                const legacyMarks = c.legacyMarks || 0;
                const legacyOwned = Array.isArray(c.legacyOwned) ? c.legacyOwned : [];
                const legacyRows = LEGACY_SHOP_ITEMS.map(item => {
                    const isCos = item.kind === 'cosmetic';
                    const ownedCos = isCos && legacyOwned.includes(item.id);
                    const activeCos = isCos && c.activeCosmetic === item.id;
                    const rightBtn = ownedCos
                        ? btn(activeCos ? 'Lepas Aura' : 'Pasang Aura', `toggleLegacyCosmetic('${item.id}')`, true)
                        : btn(`🏛️ ${item.cost} Poin`, `buyLegacyReward('${item.id}')`, legacyMarks >= item.cost && !sellTxInProgress);
                    return row(escapeHtml(item.name), escapeHtml(item.desc), rightBtn);
                }).join('');
                const legacyBlock = `<div class="section-box rounded-lg p-3.5 space-y-2 font-mono text-xs"><div class="flex items-center justify-between gap-2">${h('TOKO WARISAN ALTA')}<span class="text-[11px] font-bold text-amber-300">🏛️ ${legacyMarks} Poin Warisan</span></div>${legacyRows}</div>`;
                setHtmlIfChanged(guildBox, decreeBlock + legacyBlock + `<div class="section-box rounded-lg p-3.5 space-y-2 font-mono text-xs">${h('PAPAN KONTRAK GUILD')}${bounty}</div>`);
            }

            renderSparringList();
        }

        /* ==========================================================================
           LATIH TANDING (SPARRING SANDBOX TANPA MUTASI STATE NYATA)
           ========================================================================== */
        function renderSparringList() {
            const box = document.getElementById('ui-sparring-list');
            if (!box || !worldState || !worldState.player) return;
            const c = worldState.player;
            const claimed = Array.isArray(c.sparringClaimed) ? c.sparringClaimed : [];
            box.innerHTML = SPARRING_OPPONENTS.map(opp => {
                const isCleared = claimed.includes(opp.id);
                const oppLv = opp.isMirror ? c.level : opp.level;
                const oppJob = opp.isMirror ? c.job : opp.job;
                const oppEl = opp.isMirror ? c.element : opp.element;
                const oppTitle = opp.isMirror ? `Bayangan ${c.name}` : opp.name;
                const potLabel = { hp: 'Potion HP', mp: 'Potion MP', o2: 'Potion O2', elixir: 'Elixir' };
                const rewardNames = [];
                if (opp.rewardItems && typeof opp.rewardItems === 'object' && !Array.isArray(opp.rewardItems)) {
                    Object.keys(opp.rewardItems).forEach(k => {
                        const qty = opp.rewardItems[k] || 0;
                        if (qty > 0 && ALTA_KV_CATALOG.isPotionActive(k)) rewardNames.push(`${potLabel[k] || k} ×${qty}`);
                    });
                }
                const rewardTxt = `Hadiah 1x: 🪙 ${opp.rewardGold}${rewardNames.length ? ' + ' + rewardNames.join(', ') : ''}`;
                return `
                    <div class="rounded-lg border ${isCleared ? 'border-emerald-500/40 bg-emerald-950/15' : 'border-slate-800 bg-slate-950/85'} p-2.5 flex items-center justify-between gap-2">
                        <div class="min-w-0">
                            <div class="font-bold text-white flex flex-wrap items-center gap-1.5">
                                <span>${escapeHtml(oppTitle)}</span>
                                <span class="text-[10px] text-amber-300 font-normal">Lv. ${oppLv} (${computeGuildRank(oppLv)})</span>
                                ${isCleared ? '<span class="text-[9px] px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-500/50">✓ SELESAI</span>' : ''}
                            </div>
                            <div class="text-[10px] text-slate-400">${escapeHtml(oppJob)} • Elemen ${escapeHtml(oppEl)} • ${escapeHtml(opp.desc)}</div>
                            <div class="text-[10px] ${isCleared ? 'text-slate-500' : 'text-amber-300'} mt-0.5">${escapeHtml(rewardTxt)}${isCleared ? ' (Sudah Diklaim)' : ''}</div>
                        </div>
                        <button type="button" onclick="startSparring('${opp.id}')" class="sys-btn px-2.5 py-1.5 rounded text-[11px] font-bold text-amber-200 border-amber-400/60 shrink-0">⚔ Tantang</button>
                    </div>
                `;
            }).join('');
        }

        function appendSparringLog(msg, tone = 'text-slate-200') {
            if (!sparringSession) return;
            sparringSession.logs.push({ text: msg, tone });
            if (sparringSession.logs.length > 60) sparringSession.logs.shift();
            const box = document.getElementById('sp-log');
            if (!box) return;
            const line = document.createElement('div');
            line.className = tone;
            line.textContent = '> ' + msg;
            box.appendChild(line);
            while (box.childElementCount > 60) box.removeChild(box.firstChild);
            box.scrollTop = box.scrollHeight;
        }

        function startSparring(oppId) {
            const opp = SPARRING_OPPONENTS.find(o => o.id === oppId);
            if (!opp || !worldState || !worldState.player) return;

            const clone = JSON.parse(JSON.stringify(worldState.player));
            clone.debuffs = [];
            clone.exhausted = false;
            clone.o2Turns = 0;
            clone.coat = null;
            const initSt = computeStats(clone, { ignoreTerrain: true, ignoreBantuan: true, ignoreBatuan: true });
            clone.hp = initSt.maxHp;
            clone.mp = initSt.maxMp;

            let enemyObj;
            if (opp.isMirror) {
                enemyObj = {
                    id: opp.id,
                    name: `Bayangan ${worldState.player.name}`,
                    job: clone.job,
                    level: clone.level,
                    element: clone.element,
                    maxHp: initSt.maxHp,
                    hp: initSt.maxHp,
                    maxMp: initSt.maxMp,
                    mp: initSt.maxMp,
                    atk: initSt.effective.atk,
                    def: initSt.effective.def,
                    int: initSt.effective.int,
                    agi: initSt.effective.agi,
                    luk: initSt.effective.luk
                };
            } else {
                const jobData = JOBS[opp.job] || JOBS.Warrior;
                const lvOff = Math.max(0, opp.level - 1);
                const eAtk = jobData.base.atk + jobData.growth.atk * lvOff;
                const eDef = jobData.base.def + jobData.growth.def * lvOff;
                const eAgi = jobData.base.agi + jobData.growth.agi * lvOff;
                const eInt = jobData.base.int + jobData.growth.int * lvOff;
                const eVit = jobData.base.vit + jobData.growth.vit * lvOff;
                const eLuk = jobData.base.luk + jobData.growth.luk * lvOff;

                const enemyMaxHp = Math.max(120, Math.round((60 + eVit * 14 + opp.level * 12) * 1.15));
                const enemyMaxMp = Math.max(60, Math.round(40 + eInt * 10 + opp.level * 6));
                enemyObj = {
                    id: opp.id,
                    name: opp.name,
                    job: opp.job,
                    level: opp.level,
                    element: opp.element,
                    maxHp: enemyMaxHp,
                    hp: enemyMaxHp,
                    maxMp: enemyMaxMp,
                    mp: enemyMaxMp,
                    atk: Math.max(10, Math.round(eAtk * 1.25)),
                    def: Math.max(6, Math.round(eDef * 0.95)),
                    int: Math.max(10, Math.round(eInt * 1.20)),
                    agi: Math.max(8, Math.round(eAgi)),
                    luk: Math.max(5, Math.round(eLuk))
                };
            }

            sparringSession = {
                oppId: opp.id,
                opp,
                playerClone: clone,
                enemy: enemyObj,
                defending: false,
                finished: false,
                winner: null,
                rescueUsed: false,
                artifactReviveUsed: false,
                hitStreak: 0,
                shieldHp: 0,
                shieldTurns: 0,
                invulnTurns: 0,
                skillCds: {},
                combatBuffs: [],
                jobCd: 0,
                enemyDebuffs: null,
                logs: []
            };

            const logEl = document.getElementById('sp-log');
            if (logEl) logEl.innerHTML = '';
            const modal = document.getElementById('modal-sparring');
            if (modal) modal.classList.remove('hidden');
            const actEl = document.getElementById('sp-actions');
            const postEl = document.getElementById('sp-post-actions');
            if (actEl) actEl.classList.remove('hidden');
            if (postEl) postEl.classList.add('hidden');
            if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playCombat('slash');

            appendSparringLog(`⚔ Latih Tanding dimulai melawan ${enemyObj.name} (${enemyObj.job} • Lv. ${enemyObj.level} • ${enemyObj.element})! Simulasi terisolasi — kondisi aslimu 100% aman.`, 'text-amber-300 font-bold');
            syncSparringUI();
        }

        function restartSparring() {
            if (!sparringSession) return;
            startSparring(sparringSession.oppId);
        }

        function closeSparringModal() {
            sparringSession = null;
            const modal = document.getElementById('modal-sparring');
            if (modal) modal.classList.add('hidden');
        }

        function syncSparringUI() {
            if (!sparringSession) return;
            const s = sparringSession;
            const c = s.playerClone;
            const e = s.enemy;
            const st = computeStats(c, { ignoreTerrain: true, ignoreBantuan: true, battle: s });

            setText('sp-enemy-name', e.name);
            setText('sp-enemy-el', e.element);
            setText('sp-enemy-meta', `${e.job} • Lv. ${e.level} • ATK ${e.atk} / DEF ${e.def} / AGI ${e.agi}`);
            setText('sp-enemy-hp-text', `${e.hp} / ${e.maxHp}`);
            const eHpBar = document.getElementById('sp-enemy-hp-bar');
            if (eHpBar) eHpBar.style.width = `${Math.max(0, (e.hp / Math.max(1, e.maxHp)) * 100)}%`;

            const elMatch = getElementMultiplier(getAtkEl(c), e.element, false);
            const matchEl = document.getElementById('sp-el-match');
            if (matchEl) {
                matchEl.textContent = elMatch.label;
                matchEl.className = elMatch.mult > 1 ? 'font-bold text-emerald-300' : elMatch.mult < 1 ? 'font-bold text-rose-300' : 'font-bold text-cyan-300';
            }

            setText('sp-player-name', `${c.name} (${c.job} • Lv. ${c.level})`);
            setText('sp-player-status', c.exhausted ? 'KELELAHAN' : (s.invulnTurns > 0 ? 'KEBAL' : s.shieldHp > 0 ? `PERISAI ${s.shieldHp}` : 'SANDBOX'));
            setText('sp-player-hp-text', `${c.hp}/${st.maxHp}`);
            setText('sp-player-mp-text', `${formatMpVal(c.mp)}/${st.maxMp}`);
            const pHpBar = document.getElementById('sp-player-hp-bar');
            const pMpBar = document.getElementById('sp-player-mp-bar');
            if (pHpBar) pHpBar.style.width = `${Math.max(0, (c.hp / Math.max(1, st.maxHp)) * 100)}%`;
            if (pMpBar) pMpBar.style.width = `${Math.max(0, (c.mp / Math.max(1, st.maxMp)) * 100)}%`;

            setText('sp-potion-hp-n', c.potions.hp || 0);
            setText('sp-potion-mp-n', c.potions.mp || 0);
            setText('sp-potion-elixir-n', c.potions.elixir || 0);
            if (typeof ALTA_KV_CATALOG !== 'undefined') ALTA_KV_CATALOG.syncPotionButtonsUI();

            const jb = document.getElementById('sp-btn-job-skill');
            const js = jobSkill(c);
            if (jb) {
                if (js) {
                    const cost = skillMpCost(c, js.mp, null, { ignoreTerrain: true });
                    jb.classList.remove('hidden');
                    setText('sp-btn-job-skill', s.jobCd > 0 ? `★ ${js.name} (CD: ${s.jobCd} Giliran)` : `★ ${js.name} (${cost} MP)`);
                    jb.disabled = s.finished || s.jobCd > 0 || c.exhausted || c.mp < cost;
                } else {
                    jb.classList.add('hidden');
                }
            }

            const skBox = document.getElementById('sp-skill-buttons');
            if (skBox) {
                const activeSkills = (c.skills || []).filter(sk => sk.type === 'Aktif');
                setHtmlIfChanged(skBox, activeSkills.map(sk => {
                    const mpCost = skillMpCost(c, sk.mp, sk.effectKind, { ignoreTerrain: true });
                    const cdRemMs = getSkillCdRemainingMs(s, sk.id);
                    const onCd = cdRemMs > 0;
                    const disabled = s.finished || onCd || c.exhausted || c.mp < mpCost;
                    const rightTxt = onCd ? `CD ${Math.ceil(cdRemMs / 1000)}s` : `${mpCost} MP`;
                    return `<button type="button" onclick="sparringUseSkill(${sk.id})" ${disabled ? 'disabled' : ''} class="sys-btn py-1.5 px-2.5 rounded text-left flex items-center justify-between gap-2"><span class="truncate"><span class="text-amber-300 font-bold">[${escapeHtml(sk.tier)}]</span> <span class="text-white font-bold">${escapeHtml(sk.name)}</span></span><span class="${onCd ? 'text-amber-300' : 'text-cyan-300'} font-bold shrink-0">${rightTxt}</span></button>`;
                }).join(''));
            }
        }

        function consumeSparringMp(c, amount) {
            c.mp = Math.max(0, Number((c.mp - amount).toFixed(2)));
            if (c.mp === 0 && !c.exhausted) {
                c.exhausted = true;
                appendSparringLog('Napas terengah! MP menyentuh 0 — status KELELAHAN simulasi aktif.', 'text-rose-400');
            }
        }

        function sparringBasicAttack() {
            const s = sparringSession;
            if (!s || s.finished) return;
            const c = s.playerClone, e = s.enemy;
            const st = computeStats(c, { ignoreTerrain: true, ignoreBantuan: true, battle: s });
            if (c.mp < 4) { appendSparringLog('MP kurang untuk menyerang (< 4 MP)! Gunakan Bertahan.', 'text-amber-300'); return; }

            s.defending = false;
            consumeSparringMp(c, 4);
            const elMatch = applyElementalBreak(c, s, e, getElementMultiplier(getAtkEl(c), e.element, false), { logFn: appendSparringLog });
            const isCrit = Math.random() * 100 < getCritChance(c, st);
            const critMult = isCrit ? getCritDamageMult(c, st) : 1.0;
            const buffMult = getPlayerDamageMultipliers(c, s, e, st);
            const rawDmg = Math.max(3, (st.effective.atk * 1.35) - (effEnemyDef(s, e, elMatch.mult, { stats: st }) * 0.55));
            let dmg = Math.max(1, Math.round(rawDmg * elMatch.mult * jobDmgMult(c, e, { stats: st, isPhysical: true }) * critMult * buffMult));
            let extraTxt = '';
            if (st.doubleHitChance > 0 && Math.random() < st.doubleHitChance) {
                const extra = Math.max(1, Math.round(dmg * 0.50));
                dmg += extra;
                extraTxt = ` + Tebasan Kilat (${extra})`;
            }
            s.hitStreak = (s.hitStreak || 0) + 1;
            e.hp = Math.max(0, e.hp - dmg);
            applyLifesteal(c, dmg, { stats: st, battle: s, logFn: appendSparringLog });
            if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playCombat(isCrit ? 'crit' : 'slash');
            appendSparringLog(`Seranganmu mengenai ${e.name}: -${dmg} HP [${elMatch.label}]${isCrit ? ` KRITIS (${critMult}x)!` : ''}${extraTxt}`, 'text-cyan-200');
            if (e.hp <= 0) { handleSparringVictory(); return; }
            sparringEnemyTurn();
        }

        function sparringUseSkill(skillId) {
            const s = sparringSession;
            if (!s || s.finished) return;
            const c = s.playerClone, e = s.enemy;
            const sk = (c.skills || []).find(x => x.id === skillId);
            if (!sk || sk.type !== 'Aktif') return;
            const cdRemMs = getSkillCdRemainingMs(s, sk.id);
            if (cdRemMs > 0) { appendSparringLog(`${sk.name} masih Cooldown (${Math.ceil(cdRemMs / 1000)}d)!`, 'text-amber-300'); return; }
            const mpCost = skillMpCost(c, sk.mp, sk.effectKind, { ignoreTerrain: true });
            if (c.exhausted || c.mp < mpCost) { appendSparringLog('MP tidak cukup atau tubuh Kelelahan!', 'text-rose-400'); return; }

            s.defending = false;
            consumeSparringMp(c, mpCost);
            const st = computeStats(c, { ignoreTerrain: true, ignoreBantuan: true, battle: s });
            const spec = sk.spec || null;
            const tierCfg = TIER_MP_RANGES[sk.tier] || TIER_MP_RANGES['Skill'];

            if (sk.skillKind === 'Buff' || sk.effectKind === 'buff') {
                if (spec && spec.resetOtherCds) s.skillCds = {};
                if (spec && spec.shieldMaxHpPct > 0) {
                    const shieldVal = calcEffectiveShield(c, Math.max(10, Math.round(st.maxHp * spec.shieldMaxHpPct)));
                    s.shieldHp = Math.max(s.shieldHp || 0, shieldVal);
                    s.shieldTurns = Math.max(s.shieldTurns || 0, spec.buffTurns || 3);
                }
                if (!Array.isArray(s.combatBuffs)) s.combatBuffs = [];
                const key = sk.catalogId || String(sk.id);
                s.combatBuffs = s.combatBuffs.filter(x => x.key !== key);
                s.combatBuffs.push({ key, name: sk.name, turns: (spec && spec.buffTurns) || 3, spec: spec || {} });
                setSkillCd(s, sk, st);
                appendSparringLog(`[${sk.tier}] ${sk.name} aktif! (${sk.desc || ''}) (-${mpCost} MP).`, 'text-amber-300');
            } else if (sk.effectKind === 'heal') {
                const rawHeal = (spec && spec.healPct)
                    ? Math.max(10, Math.round(st.maxHp * spec.healPct))
                    : Math.max(15, Math.round((st.effective.int * 2.2 + st.effective.vit) * tierCfg.mult));
                const healAmt = calcEffectiveHeal(c, rawHeal);
                applyHpChange(c, healAmt, { stats: st, battle: s, logFn: appendSparringLog });
                if (spec && spec.cleanseAll) c.debuffs = [];
                else if (c.debuffs.length > 0) c.debuffs.shift();
                if (spec && spec.hotTurns > 0 && spec.hotPct > 0) {
                    if (!Array.isArray(s.combatBuffs)) s.combatBuffs = [];
                    const key = (sk.catalogId || String(sk.id)) + '_hot';
                    s.combatBuffs = s.combatBuffs.filter(x => x.key !== key);
                    s.combatBuffs.push({ key, name: `${sk.name} Regen`, turns: spec.hotTurns, spec: { hotPct: spec.hotPct } });
                }
                if (spec && spec.invulnTurns > 0) s.invulnTurns = Math.max(s.invulnTurns || 0, spec.invulnTurns);
                setSkillCd(s, sk, st);
                appendSparringLog(`[${sk.tier}] ${sk.name} memulihkan +${healAmt} HP (-${mpCost} MP).`, 'text-emerald-300');
            } else if (spec) {
                const elMatch = applyElementalBreak(c, s, e, getElementMultiplier(getAtkEl(c), e.element, false), { logFn: appendSparringLog });
                const useExactKind = Boolean(spec.scaleByEffectKind || sk.effectKind === 'dmg_mag');
                const isPhys = useExactKind ? (sk.effectKind !== 'dmg_mag') : (st.effective.atk >= st.effective.int);
                const offStat = useExactKind ? (isPhys ? st.effective.atk : st.effective.int) : Math.max(st.effective.atk, st.effective.int);
                const hits = Math.max(1, spec.hits || 1);
                const activeAtkMult = (spec.executeThreshold && e.maxHp > 0 && (e.hp / e.maxHp) < spec.executeThreshold)
                    ? (spec.executeAtkMult || spec.atkMult || 1.3)
                    : (spec.atkMult || 1.3);
                const critChance = spec.guaranteedCrit ? 100 : Math.min(75, Math.round((getCritChance(c, st) + (spec.critRateBonus || 0)) * 10) / 10);
                const isCrit = Math.random() * 100 < critChance;
                const critMult = isCrit ? Math.min(2.25, Number((getCritDamageMult(c, st) + (spec.critDmgBonus || 0)).toFixed(2))) : 1.0;
                const buffMult = getPlayerDamageMultipliers(c, s, e, st, { isSkill: true });
                const rawPerHit = Math.max(5, (offStat * activeAtkMult) - (effEnemyDef(s, e, elMatch.mult, { stats: st, extraDefPenPct: spec.defPenPct || 0 }) * 0.45));
                const totalDmg = Math.max(1, Math.round(rawPerHit * elMatch.mult * jobDmgMult(c, e, { stats: st, isPhysical: isPhys }) * critMult * buffMult)) * hits;
                s.hitStreak = (s.hitStreak || 0) + 1;
                e.hp = Math.max(0, e.hp - totalDmg);
                applyLifesteal(c, totalDmg, { stats: st, battle: s, logFn: appendSparringLog });
                if (spec.skillLifesteal > 0) {
                    applyHpChange(c, calcEffectiveHeal(c, Math.max(1, Math.round(totalDmg * spec.skillLifesteal))), { stats: st, battle: s, logFn: appendSparringLog });
                }
                if (spec.restoreMpPct > 0) {
                    c.mp = Math.min(st.maxMp, Number((c.mp + Math.max(1, Math.round(st.maxMp * spec.restoreMpPct))).toFixed(2)));
                    if (c.exhausted && c.mp >= Math.ceil(st.maxMp * 0.25)) c.exhausted = false;
                }
                s.enemyDebuffs = s.enemyDebuffs || {};
                if (spec.applyBurn || spec.burnTurns > 0) {
                    s.enemyDebuffs.burnTurns = Math.max(s.enemyDebuffs.burnTurns || 0, spec.burnTurns || 2);
                    s.enemyDebuffs.burnDmg = Math.max(s.enemyDebuffs.burnDmg || 0, Math.max(1, Math.round(offStat * (spec.burnPower || 0.18))));
                }
                if (spec.poisonTurns > 0) {
                    s.enemyDebuffs.poisonTurns = Math.max(s.enemyDebuffs.poisonTurns || 0, spec.poisonTurns);
                    s.enemyDebuffs.poisonDmg = Math.max(s.enemyDebuffs.poisonDmg || 0, Math.max(1, Math.round(offStat * (spec.poisonPower || 0.25))));
                }
                if (spec.slowTurns > 0) s.enemyDebuffs.slowTurns = Math.max(s.enemyDebuffs.slowTurns || 0, spec.slowTurns);
                if (spec.stunTurns > 0) s.enemyDebuffs.stunTurns = Math.max(s.enemyDebuffs.stunTurns || 0, spec.stunTurns);
                if (spec.defBreakPct > 0 && spec.defBreakTurns > 0) {
                    s.enemyDebuffs.defBreakPct = Math.max(s.enemyDebuffs.defBreakPct || 0, spec.defBreakPct);
                    s.enemyDebuffs.defBreakTurns = Math.max(s.enemyDebuffs.defBreakTurns || 0, spec.defBreakTurns);
                }
                setSkillCd(s, sk, st);
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playElement(getSkillElement(sk, c));
                appendSparringLog(`[${sk.tier}] ${sk.name} menghantam ${e.name}: -${totalDmg} HP${hits > 1 ? ` (${hits}x)` : ''} [${elMatch.label}] (-${mpCost} MP).`, 'text-amber-300');
                if (e.hp <= 0) { handleSparringVictory(); return; }
            } else {
                const elMatch = applyElementalBreak(c, s, e, getElementMultiplier(getAtkEl(c), e.element, false), { logFn: appendSparringLog });
                const isPhys = sk.effectKind === 'dmg_phys';
                const offStat = isPhys ? st.effective.atk : st.effective.int;
                const rawDmg = Math.max(5, (offStat * 1.65 * tierCfg.mult) - (effEnemyDef(s, e, elMatch.mult, { stats: st }) * 0.45));
                const dmg = Math.max(1, Math.round(rawDmg * elMatch.mult * jobDmgMult(c, e, { stats: st, isPhysical: isPhys }) * getPlayerDamageMultipliers(c, s, e, st, { isSkill: true })));
                s.hitStreak = (s.hitStreak || 0) + 1;
                e.hp = Math.max(0, e.hp - dmg);
                applyLifesteal(c, dmg, { stats: st, battle: s, logFn: appendSparringLog });
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playElement(getSkillElement(sk, c));
                appendSparringLog(`[${sk.tier}] ${sk.name} menghantam ${e.name}: -${dmg} HP [${elMatch.label}] (-${mpCost} MP).`, 'text-amber-300');
                if (e.hp <= 0) { handleSparringVictory(); return; }
            }
            sparringEnemyTurn();
        }

        function sparringJobSkill() {
            const s = sparringSession;
            if (!s || s.finished) return;
            const c = s.playerClone, e = s.enemy, js = jobSkill(c);
            if (!js) return;
            if (s.jobCd > 0) { appendSparringLog(`${js.name} masih cooldown (${s.jobCd} giliran).`, 'text-amber-300'); return; }
            const cost = skillMpCost(c, js.mp, null, { ignoreTerrain: true });
            if (c.exhausted || c.mp < cost) { appendSparringLog('MP tidak cukup atau tubuh Kelelahan!', 'text-rose-400'); return; }

            s.defending = false;
            consumeSparringMp(c, cost);
            const st = computeStats(c, { ignoreTerrain: true, ignoreBantuan: true, battle: s });
            const off = Math.max(st.effective.atk, st.effective.int);
            let chosenEl = getAtkEl(c);
            let el = getElementMultiplier(chosenEl, e.element, false), raw, defMult = 1, tail = '';
            let usedActiveEl = true;
            if (c.job === 'Hero') {
                if (el.mult <= 1) {
                    const bestE = ELEMENT_ORDER.find(x => ELEMENTS[x].strong.includes(e.element));
                    if (bestE) { chosenEl = bestE; el = getElementMultiplier(bestE, e.element, false); usedActiveEl = false; }
                }
                raw = st.effective.atk * 2.4;
            } else if (c.job === 'Saint') {
                raw = off * 1.9;
            } else { raw = off * 2.75; defMult = 0.75; }
            if (usedActiveEl) {
                el = applyElementalBreak(c, s, e, el, { atkEl: chosenEl, logFn: appendSparringLog });
            } else if (chosenEl === 'Api') {
                el = applyElementalBreak(c, s, e, el, { keepCoat: true, atkEl: chosenEl, logFn: appendSparringLog });
            }
            const dmg = Math.max(1, Math.round(Math.max(5, raw - effEnemyDef(s, e, el.mult, { stats: st }) * defMult * 0.45) * el.mult * jobDmgMult(c, e, { stats: st, isPhysical: c.job === 'Hero' }) * getPlayerDamageMultipliers(c, s, e, st, { isSkill: true })));
            s.hitStreak = (s.hitStreak || 0) + 1;
            e.hp = Math.max(0, e.hp - dmg);
            applyLifesteal(c, dmg, { stats: st, battle: s, logFn: appendSparringLog });
            if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playElement(chosenEl);
            if (c.job === 'Saint') {
                const h = calcEffectiveHeal(c, Math.floor(st.maxHp * 0.15));
                applyHpChange(c, h, { stats: st, battle: s, logFn: appendSparringLog });
                tail = ` & pulih +${h} HP`;
            }
            appendSparringLog(`★ ${js.name} menghantam ${e.name}: -${dmg} HP [${el.label}]${tail} (-${cost} MP).`, 'text-amber-300 font-bold');
            s.jobCd = js.cd + 1;
            if (e.hp <= 0) { handleSparringVictory(); return; }
            sparringEnemyTurn();
        }

        function sparringDefend() {
            const s = sparringSession;
            if (!s || s.finished) return;
            const c = s.playerClone;
            const st = computeStats(c, { ignoreTerrain: true, ignoreBantuan: true, battle: s });
            s.defending = true;
            s.hitStreak = 0;
            const mitPct = Math.round(Math.min(0.75, 0.55 + (c.job === 'Knight' ? 0.12 : 0)) * 100);
            const oxygenBoost = Math.max(4, Math.round(st.maxMp * 0.12));
            c.mp = Math.min(st.maxMp, Number((c.mp + oxygenBoost).toFixed(2)));
            if (c.exhausted && c.mp >= Math.ceil(st.maxMp * 0.25)) c.exhausted = false;
            if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playCombat('defend');
            appendSparringLog(`Bertahan (-${mitPct}% DMG masuk, +${oxygenBoost} MP simulasi).`, 'text-emerald-300');
            sparringEnemyTurn();
        }

        function sparringUsePotion(kind) {
            const s = sparringSession;
            if (!s || s.finished) return;
            const c = s.playerClone;
            if (!ALTA_KV_CATALOG.isPotionActive(kind)) { appendSparringLog('Potion ini dinonaktifkan/dihapus Admin.', 'text-amber-300'); return; }
            const ptDef = ALTA_KV_CATALOG.getPotionDef(kind) || { id: kind, name: kind, effectType: kind === 'mp' ? 'mp_pct' : (kind === 'elixir' ? 'heal' : 'hp_pct'), effectValue: kind === 'elixir' ? 25 : 40 };
            if ((c.potions[kind] || 0) <= 0) { appendSparringLog('Stok simulasi habis!', 'text-amber-300'); return; }
            const st = computeStats(c, { ignoreTerrain: true, ignoreBantuan: true, battle: s });
            const effType = ptDef.effectType || 'hp_pct';
            const effVal = Math.max(1, Number(ptDef.effectValue) || 40);
            const effPct = effVal > 1 ? effVal / 100 : effVal;

            if (kind === 'hp' || (kind !== 'elixir' && effType === 'hp_pct')) {
                if (c.hp >= st.maxHp) { appendSparringLog('HP simulasi sudah penuh.', 'text-amber-300'); return; }
                const amt = calcEffectiveHeal(c, Math.max(1, Math.round(st.maxHp * effPct)));
                applyHpChange(c, amt, { stats: st, battle: s, logFn: appendSparringLog });
                c.potions[kind] -= 1;
                appendSparringLog(`🧪 Simulasi ${ptDef.name} memulihkan +${amt} HP.`, 'text-emerald-300');
            } else if (kind === 'mp' || effType === 'mp_pct') {
                if (c.mp >= st.maxMp) { appendSparringLog('MP simulasi sudah penuh.', 'text-amber-300'); return; }
                const amt = calcAlchemyMpRecovery(c, Math.max(1, Math.round(st.maxMp * effPct)));
                c.mp = Math.min(st.maxMp, Number((c.mp + amt).toFixed(2)));
                c.potions[kind] -= 1;
                if (c.exhausted && c.mp >= Math.ceil(st.maxMp * 0.25)) c.exhausted = false;
                appendSparringLog(`🧪 Simulasi ${ptDef.name} memulihkan +${amt} MP.`, 'text-emerald-300');
            } else if (kind === 'elixir' || effType === 'heal') {
                if (c.hp >= st.maxHp && c.mp >= st.maxMp && c.debuffs.length === 0) { appendSparringLog('Kondisi simulasi sudah prima.', 'text-amber-300'); return; }
                const hpAmt = calcEffectiveHeal(c, Math.max(1, Math.round(st.maxHp * effPct)));
                applyHpChange(c, hpAmt, { stats: st, battle: s, logFn: appendSparringLog });
                const mpAmt = calcAlchemyMpRecovery(c, Math.max(1, Math.round(st.maxMp * effPct)));
                c.mp = Math.min(st.maxMp, Number((c.mp + mpAmt).toFixed(2)));
                c.debuffs = [];
                c.potions[kind] -= 1;
                if (c.exhausted && c.mp >= Math.ceil(st.maxMp * 0.25)) c.exhausted = false;
                appendSparringLog(`✨ Simulasi ${ptDef.name} memulihkan +${hpAmt} HP & +${mpAmt} MP.`, 'text-emerald-300');
            } else {
                appendSparringLog(`${ptDef.name} digunakan dalam simulasi.`, 'text-emerald-300');
                c.potions[kind] -= 1;
            }
            s.defending = false;
            sparringEnemyTurn();
        }

        function sparringEnemyTurn() {
            const s = sparringSession;
            if (!s || s.finished) return;
            const c = s.playerClone, e = s.enemy;
            tickTurnDebuffs(c);
            const st = computeStats(c, { ignoreTerrain: true, ignoreBantuan: true, battle: s });

            if (Array.isArray(s.combatBuffs)) {
                s.combatBuffs.forEach(cb => {
                    if (cb.turns > 0 && cb.spec && cb.spec.hotPct > 0 && c.hp > 0 && c.hp < st.maxHp) {
                        const hotAmt = calcEffectiveHeal(c, Math.max(1, Math.round(st.maxHp * cb.spec.hotPct)));
                        applyHpChange(c, hotAmt, { stats: st, battle: s, logFn: appendSparringLog, skipRescue: true });
                        appendSparringLog(`🔥 [${cb.name}] Memulihkan +${hotAmt} HP simulasi.`, 'text-emerald-300');
                    }
                });
            }

            if (s.enemyDebuffs) {
                if (s.enemyDebuffs.burnTurns > 0 && (s.enemyDebuffs.burnDmg || 0) > 0 && e.hp > 0) {
                    e.hp = Math.max(0, e.hp - s.enemyDebuffs.burnDmg);
                    appendSparringLog(`🔥 [Terbakar] ${e.name} menerima -${s.enemyDebuffs.burnDmg} DMG!`, 'text-amber-300');
                }
                if (s.enemyDebuffs.poisonTurns > 0 && (s.enemyDebuffs.poisonDmg || 0) > 0 && e.hp > 0) {
                    e.hp = Math.max(0, e.hp - s.enemyDebuffs.poisonDmg);
                    appendSparringLog(`☠️ [Racun] ${e.name} menerima -${s.enemyDebuffs.poisonDmg} DMG!`, 'text-emerald-300');
                }
                if (e.hp <= 0) { handleSparringVictory(); return; }
                if (s.enemyDebuffs.stunTurns > 0) {
                    s.enemyDebuffs.stunTurns -= 1;
                    appendSparringLog(`⚡ [Stun] ${e.name} pingsan & gagal menyerang!`, 'text-amber-300 font-bold');
                    finishBattleTurnCounters(s);
                    syncSparringUI();
                    return;
                }
            }

            if (s.invulnTurns > 0) {
                appendSparringLog(`🛡️ [Keabadian Jiwa] Menahan penuh serangan ${e.name} (0 DMG)!`, 'text-amber-300 font-bold');
                finishBattleTurnCounters(s);
                syncSparringUI();
                return;
            }

            const isSlowed = s.enemyDebuffs && s.enemyDebuffs.slowTurns > 0;
            const effEAgi = isSlowed ? Math.round(e.agi * 0.70) : e.agi;
            const agiDiff = st.effective.agi - effEAgi;
            const dodgeChance = Math.min(75, Math.min(38, Math.max(3, agiDiff * 0.65 + st.effective.luk * 0.12)) + (st.evasionBonus || 0));
            if (Math.random() * 100 < dodgeChance) {
                appendSparringLog(`${e.name} menerjang, namun kamu berhasil menghindar!`, 'text-emerald-300');
                finishBattleTurnCounters(s);
                syncSparringUI();
                return;
            }

            const elMatch = getElementMultiplier(e.element, c.element, false);
            const defendMit = s.defending ? Math.min(0.75, 0.55 + (c.job === 'Knight' ? 0.12 : 0)) : 0;
            const buffDmgRed = Math.min(0.75, st.dmgReductionPct || 0);
            const effDef = st.effective.def * (1 + defendMit);
            const offPower = e.job === 'Mage' || e.job === 'Saint' ? Math.max(e.atk, e.int) : e.atk;
            const rawDmg = Math.max(2, (offPower * 1.15 * (isSlowed ? 0.85 : 1)) - (effDef * 0.60));
            const dmg = Math.max(1, Math.round(rawDmg * elMatch.mult * (1 - defendMit) * (1 - buffDmgRed)));

            let dmgRem = dmg;
            let absorbed = 0;
            if (s.shieldHp > 0 && s.shieldTurns > 0 && dmgRem > 0) {
                absorbed = Math.min(s.shieldHp, dmgRem);
                s.shieldHp -= absorbed;
                dmgRem -= absorbed;
                if (s.shieldHp <= 0) { s.shieldHp = 0; s.shieldTurns = 0; }
            }
            if (dmgRem > 0) {
                applyHpChange(c, -dmgRem, { stats: st, battle: s, logFn: appendSparringLog });
            }
            appendSparringLog(`${e.name} membalas: -${dmgRem} HP [${elMatch.label}]${absorbed > 0 ? ` (Perisai ${absorbed})` : ''}${s.defending ? ` (Tertahan ${Math.round(defendMit * 100)}%)` : ''}.`, 'text-rose-300');

            if (st.reflectPct > 0 && dmg > 0 && e.hp > 0) {
                const reflDmg = Math.max(1, Math.round(dmg * st.reflectPct));
                e.hp = Math.max(0, e.hp - reflDmg);
                appendSparringLog(`🛡️ [Pantulan Duri] Memantulkan ${reflDmg} DMG balik ke ${e.name}!`, 'text-amber-300');
                if (e.hp <= 0 && c.hp > 0) { handleSparringVictory(); return; }
            }

            if (c.hp <= 0 && st.reviveOncePct > 0 && !s.artifactReviveUsed) {
                s.artifactReviveUsed = true;
                const revHp = Math.max(1, Math.round(st.maxHp * st.reviveOncePct));
                c.hp = revHp;
                appendSparringLog(`🔥 [Sayap Phoenix Merah] Bangkit kembali dengan +${revHp} HP!`, 'text-amber-300 font-bold');
            }

            if (c.hp <= 0) {
                s.finished = true;
                s.winner = 'enemy';
                appendSparringLog(`Kalah dalam Latih Tanding melawan ${e.name}! Kondisi aslimu di luar arena tetap utuh tanpa pengurangan apa pun.`, 'text-rose-400 font-bold');
                const actEl = document.getElementById('sp-actions');
                const postEl = document.getElementById('sp-post-actions');
                if (actEl) actEl.classList.add('hidden');
                if (postEl) postEl.classList.remove('hidden');
                setText('sp-result-banner', `Tumbang dalam Simulasi vs ${e.name} — Kondisi Asli Aman 100%`);
            } else {
                finishBattleTurnCounters(s);
            }
            syncSparringUI();
        }

        function handleSparringVictory() {
            const s = sparringSession;
            if (!s || s.finished) return;
            s.finished = true;
            s.winner = 'player';
            const opp = s.opp;
            const realPlayer = worldState.player;
            if (!Array.isArray(realPlayer.sparringClaimed)) realPlayer.sparringClaimed = [];
            const isFirstWin = !realPlayer.sparringClaimed.includes(opp.id);
            let rewardMsg = 'Kemenangan Latih Tanding! (Hadiah pertama sudah diklaim)';

            if (isFirstWin) {
                realPlayer.sparringClaimed.push(opp.id);
                const potLabel = { hp: 'Potion HP', mp: 'Potion MP', o2: 'Potion O2', elixir: 'Elixir Pemurni' };
                const grantedNames = [];
                if (opp.rewardItems && typeof opp.rewardItems === 'object' && !Array.isArray(opp.rewardItems)) {
                    if (!realPlayer.potions) realPlayer.potions = { hp: 0, mp: 0, o2: 0, elixir: 0 };
                    Object.keys(opp.rewardItems).forEach(k => {
                        const qty = Math.max(0, parseInt(opp.rewardItems[k], 10) || 0);
                        if (qty > 0 && realPlayer.potions.hasOwnProperty(k) && ALTA_KV_CATALOG.isPotionActive(k)) {
                            realPlayer.potions[k] = Math.min(POTION_CAP, (realPlayer.potions[k] || 0) + qty);
                            grantedNames.push(`${potLabel[k] || k} ×${qty}`);
                        }
                    });
                }
                realPlayer.rankStars = Math.max(0, parseInt(realPlayer.rankStars, 10) || 0) + 1;
                if (typeof ALTA_ECOSYSTEM !== 'undefined') {
                    ALTA_ECOSYSTEM.normalizePlayerRankStars(realPlayer);
                    ALTA_ECOSYSTEM.renderRankBadges();
                }
                rewardMsg = `🏆 Menang vs ${opp.name}! +1⭐ Bintang Rank${grantedNames.length ? ` & ${grantedNames.join(', ')}` : ''}`;
                addLog(`[LATIH TANDING] ${realPlayer.name} mengalahkan ${opp.name} dan mengklaim hadiah pertama (+1⭐ Bintang Rank${grantedNames.length ? `, ${grantedNames.join(', ')}` : ''}).`, 'system');
                saveState();
                renderStatic();
                if (activeTab === 'chars') renderCharsView();
                if (activeTab === 'toko') renderTokoView();
            }

            appendSparringLog(rewardMsg, 'text-amber-300 font-bold');
            const actEl = document.getElementById('sp-actions');
            const postEl = document.getElementById('sp-post-actions');
            if (actEl) actEl.classList.add('hidden');
            if (postEl) postEl.classList.remove('hidden');
            setText('sp-result-banner', rewardMsg);
            syncSparringUI();
        }

        function openModal(id) {
            const el = document.getElementById(id);
            if (el) el.classList.remove('hidden');
        }

        function closeModal(id) {
            const el = document.getElementById(id);
            if (el) el.classList.add('hidden');
        }

        function addLog(text, tag = 'system') {
            if (typeof ALTA_DIAG_LOGS !== 'undefined') ALTA_DIAG_LOGS.push(tag, text);
            if (!worldState) return;
            worldState.logs.unshift({ time: formatClock(Date.now()), tag, text });
            if (worldState.logs.length > 300) worldState.logs.pop();
            if (activeTab === 'chars' && systemSubTab === 'log' && document.getElementById('ui-log-list')) {
                renderLogListOnly();
            }
        }

        function formatClock(ms) {
            const d = new Date(ms);
            return d.toTimeString().slice(0, 8);
        }

        function showToast(msg, isError = false) {
            const box = document.getElementById('toast-box');
            const el = document.createElement('div');
            el.className = `px-3.5 py-2 rounded-lg font-mono text-xs font-bold shadow-xl border backdrop-blur-md transition-opacity duration-300 text-center ${
                isError
                    ? 'bg-rose-950/95 border-rose-500 text-rose-100'
                    : 'bg-slate-950/95 border-cyan-400 text-cyan-200'
            }`;
            el.textContent = msg;
            box.innerHTML = '';
            box.appendChild(el);
            setTimeout(() => {
                el.style.opacity = '0';
                setTimeout(() => el.remove(), 300);
            }, 2600);
        }

        function escapeHtml(str) {
            return String(str ?? '')
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;');
        }

        /* ==========================================================================
           DUAL-MODE SWITCHER (MENARA RPG // KUIS BERJENJANG) & ECDSA BANTUAN
           ========================================================================== */
        function switchAppMode(mode) {
            if (mode !== 'menara' && mode !== 'quiz') return;
            if (mode === 'quiz') {
                if (isAutoWaveActive) {
                    quizPausedAutoWave = true;
                    stopAutoWave();
                }
                if (typeof ALTA_SFX !== 'undefined') {
                    ALTA_SFX.cleanupAudio('switch_to_quiz');
                    ALTA_SFX.playUi('tab');
                }
                try {
                    const saveRes = typeof flushSaveStrict === 'function' ? flushSaveStrict({ userAction: true, forceOverwrite: true }) : null;
                    if (saveRes && saveRes.sealPromise) {
                        Promise.race([saveRes.sealPromise, new Promise(r => setTimeout(r, 180))]).finally(() => {
                            window.location.href = './kuis.html';
                        });
                        return;
                    }
                } catch (e) {}
                window.location.href = './kuis.html';
                return;
            }
            appMode = mode;
            if (typeof window !== 'undefined') window.appMode = mode;
            const btnM = document.getElementById('btn-mode-menara');
            const btnQ = document.getElementById('btn-mode-quiz');
            if (btnM) {
                btnM.classList.toggle('is-active', mode === 'menara');
                btnM.classList.remove('is-active-quiz');
            }
            if (btnQ) {
                btnQ.classList.toggle('is-active-quiz', mode === 'quiz');
                btnQ.classList.remove('is-active');
            }

            const quizView = document.getElementById('view-quiz');
            const dock = document.getElementById('menara-bottom-dock');
            if (quizView) quizView.classList.add('hidden');
            if (dock) {
                if (USE_LEGACY_DOCK) dock.classList.remove('hidden');
                else dock.classList.add('hidden');
            }
            switchView(activeTab);
            if (quizPausedAutoWave) {
                const shouldResume = worldState && worldState.activeBattle && !worldState.activeBattle.finished && activeTab === 'dungeon';
                quizPausedAutoWave = false;
                if (shouldResume && !isAutoWaveActive) toggleAutoWave();
            }
            if (typeof syncActiveScreenNav === 'function') syncActiveScreenNav();
        }

        const ALTA_QUIZ = (() => {
            const API_BASE = 'https://alta-social-backend.opguwehmc.workers.dev';
            const DEFAULT_LEVELS = [
                {
                    id: 'quiz_default_1',
                    level: 1,
                    question: 'Apa nama energi utama di Dunia ALTA yang mengalir di seluruh Menara?',
                    options: ['Aether Murni', 'Krypton', 'Plasma Uap', 'Mana Hitam'],
                    correctIndex: 0,
                    rewardGold: 150,
                    rewardExp: 50,
                    starReward: 1
                },
                {
                    id: 'quiz_default_2',
                    level: 2,
                    question: 'Berapa batas minimum persentase HP agar Menara ALTA tidak tersegel?',
                    options: ['15%', '25%', '35%', '50%'],
                    correctIndex: 2,
                    rewardGold: 200,
                    rewardExp: 75,
                    starReward: 1
                },
                {
                    id: 'quiz_default_3',
                    level: 3,
                    question: 'Apa konsekuensi pada Bintang Rank jika tumbang (KO Darurat) melawan Boss Menara?',
                    options: ['Tidak ada perubahan', 'Berkurang 1 Bintang', 'Berkurang 2 Bintang', 'Naik Rank otomatis'],
                    correctIndex: 2,
                    rewardGold: 250,
                    rewardExp: 100,
                    starReward: 1
                },
                {
                    id: 'quiz_default_4',
                    level: 4,
                    question: 'Bagaimana alur progres Kuis ALTA berjalan setelah pemain menjawab benar?',
                    options: ['Bisa diulang untuk farm Gold', 'Berjenjang satu arah & level lama hilang', 'Kembali ke Level 1 tiap hari', 'Acak tanpa urutan'],
                    correctIndex: 1,
                    rewardGold: 300,
                    rewardExp: 120,
                    starReward: 1
                },
                {
                    id: 'quiz_default_5',
                    level: 5,
                    question: 'Ketika Kas Menara & Kuis sedang 0 Gold, apa yang tetap diterima pemain saat menaklukkan Menara/Kuis?',
                    options: ['Tidak dapat apa-apa', 'EXP & Bintang Rank tetap cair (0 Gold)', 'Gold dicetak dari client', 'Akun langsung direset'],
                    correctIndex: 1,
                    rewardGold: 400,
                    rewardExp: 150,
                    starReward: 2
                }
            ];

            let submitInProgress = false;

            function getConfiguredLevels() {
                const eco = typeof ALTA_ECOSYSTEM !== 'undefined' ? ALTA_ECOSYSTEM.getEcosystem() : null;
                const rawList = eco && eco.quiz && Array.isArray(eco.quiz.levels) && eco.quiz.levels.length > 0
                    ? eco.quiz.levels
                    : DEFAULT_LEVELS;
                return rawList
                    .map((q, idx) => ({
                        id: String((q && (q.id || q.quizId)) || `quiz_lv_${q && q.level ? q.level : idx + 1}`),
                        level: Math.max(1, parseInt((q && q.level) || (idx + 1), 10) || (idx + 1)),
                        question: String((q && (q.question || q.prompt || q.title)) || 'Pertanyaan Kuis'),
                        options: Array.isArray(q && q.options) ? q.options.map(o => String(o)) : ['Ya', 'Tidak'],
                        correctIndex: Math.max(0, parseInt((q && (q.correctIndex ?? q.answerIndex ?? q.correct)) || 0, 10) || 0),
                        rewardGold: Math.max(0, Math.floor(Number((q && (q.rewardGold ?? q.gold)) ?? 100) || 0)),
                        rewardExp: Math.max(0, Math.floor(Number((q && (q.rewardExp ?? q.exp)) ?? 50) || 0)),
                        starReward: Math.max(1, Math.floor(Number((q && (q.starReward ?? q.stars)) ?? 1) || 1)),
                        requiredRank: String((q && q.requiredRank) || '').trim().toUpperCase()
                    }))
                    .sort((a, b) => a.level - b.level);
            }

            function render() {
                if (!worldState || !worldState.player) return;
                const char = worldState.player;
                const levels = getConfiguredLevels();
                const solved = Array.isArray(worldState.solvedQuizIds) ? worldState.solvedQuizIds : [];
                const curLv = Math.max(1, parseInt(worldState.quizCurrentLevel, 10) || 1);

                if (typeof ALTA_ECOSYSTEM !== 'undefined') ALTA_ECOSYSTEM.renderRankBadges();
                const vault = typeof ALTA_ECOSYSTEM !== 'undefined' ? ALTA_ECOSYSTEM.getVault() : null;
                const poolGold = vault ? Math.max(0, Math.floor(Number(vault.towerPoolGold) || 0)) : 0;
                const poolBadge = document.getElementById('qz-pool-badge');
                if (poolBadge) poolBadge.textContent = `Kas Menara & Kuis: 🪙 ${formatNumber(poolGold)}`;

                const activeQ = levels.find(q => q.level >= curLv && !solved.includes(q.id)) || null;
                const progBadge = document.getElementById('qz-progress-badge');
                if (progBadge) {
                    progBadge.textContent = activeQ ? `LEVEL ${activeQ.level}` : `SELESAI (${solved.length}/${levels.length})`;
                }

                const stage = document.getElementById('qz-stage-container');
                if (!stage) return;

                let mainHtml = '';
                if (!activeQ) {
                    mainHtml = `
                        <div class="quiz-card text-center space-y-2 py-5">
                            <div class="text-2xl">🎓</div>
                            <div class="text-sm font-black text-emerald-300">SEMUA LEVEL KUIS SAAT INI SELESAI!</div>
                            <p class="text-[11px] text-slate-300 leading-relaxed">
                                Kamu sudah menuntaskan <strong>${solved.length}</strong> soal Kuis Berjenjang satu arah (Posisi saat ini: Level ${curLv}). Soal baru yang ditambahkan Admin pada level berikutnya akan otomatis muncul di sini.
                            </p>
                        </div>
                    `;
                } else {
                    const rankOk = typeof ALTA_ECOSYSTEM === 'undefined' || ALTA_ECOSYSTEM.meetsRankGate(activeQ.requiredRank, char.rankTier || 'F', 'tower');
                    const poolMsg = poolGold > 0
                        ? `🪙 +${Math.min(poolGold, activeQ.rewardGold)} Gold`
                        : `🪙 0 Gold (Kas Kuis Kosong — EXP & ⭐ tetap cair)`;
                    const optsHtml = activeQ.options.map((opt, idx) => `
                        <button type="button" onclick="ALTA_QUIZ.submitAnswer(${activeQ.level}, ${idx})" ${submitInProgress || !rankOk ? 'disabled' : ''} class="quiz-opt-btn">
                            <span class="text-cyan-300 font-black mr-1.5">${String.fromCharCode(65 + idx)}.</span> ${escapeHtml(opt)}
                        </button>
                    `).join('');

                    mainHtml = `
                        <div class="quiz-card space-y-3">
                            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-cyan-500/20 pb-2">
                                <span class="text-[10px] font-black px-2 py-0.5 rounded bg-cyan-950 border border-cyan-400/60 text-cyan-200">LEVEL ${activeQ.level} • SATU ARAH</span>
                                <span class="text-[10px] text-amber-300 font-bold">${escapeHtml(poolMsg)} • +${activeQ.rewardExp} EXP • +${activeQ.starReward}⭐</span>
                            </div>
                            ${activeQ.requiredRank && !rankOk ? `<div class="rounded bg-rose-950/70 border border-rose-500/60 p-2 text-[11px] text-rose-200 font-bold">🔒 Butuh minimal Rank ${escapeHtml(activeQ.requiredRank)} untuk menjawab Level ${activeQ.level}.</div>` : ''}
                            <div class="text-sm font-bold text-white leading-relaxed">${escapeHtml(activeQ.question)}</div>
                            <div class="space-y-2">${optsHtml}</div>
                            <div class="text-[10px] text-slate-400">Catatan: Menjawab benar akan langsung mengklaim hadiah dan menutup Level ${activeQ.level} secara permanen.</div>
                        </div>
                    `;
                }

                if (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.isMasterUnlocked()) {
                    const previewRows = levels.map(lv => `
                        <div class="p-2 rounded bg-slate-950/80 border border-amber-500/30 text-[10px] space-y-0.5">
                            <div class="flex justify-between font-bold text-amber-300">
                                <span>Level ${lv.level} (${escapeHtml(lv.id)})</span>
                                <span>Kunci: ${String.fromCharCode(65 + lv.correctIndex)} • 🪙${lv.rewardGold}</span>
                            </div>
                            <div class="text-slate-200">${escapeHtml(lv.question)}</div>
                        </div>
                    `).join('');
                    mainHtml += `
                        <div class="quiz-card border-amber-400/60 space-y-2">
                            <div class="text-[10px] font-black text-amber-300 tracking-wider">👑 PREVIEW KUNCI MASTER (SEMUA LEVEL KUIS)</div>
                            <div class="space-y-1.5 max-h-60 overflow-y-auto">${previewRows}</div>
                        </div>
                    `;
                }

                setHtmlIfChanged(stage, mainHtml);
            }

            async function submitAnswer(levelNum, optionIdx) {
                if (submitInProgress || !worldState || !worldState.player) return false;
                if (worldState.cheatFlagged) {
                    if (typeof ALTA_ECOSYSTEM !== 'undefined') ALTA_ECOSYSTEM.triggerAntiCheatLock('Akun terkunci Anti-Cheat.');
                    return false;
                }
                const levels = getConfiguredLevels();
                const q = levels.find(x => x.level === Number(levelNum));
                if (!q) return false;
                const char = worldState.player;
                if (typeof ALTA_ECOSYSTEM !== 'undefined' && !ALTA_ECOSYSTEM.meetsRankGate(q.requiredRank, char.rankTier || 'F', 'tower')) {
                    showToast(`Butuh minimal Rank ${q.requiredRank} untuk Kuis Level ${q.level}!`, true);
                    return false;
                }
                if (Number(optionIdx) !== Number(q.correctIndex)) {
                    if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                    showToast('❌ Jawaban kurang tepat! Coba periksa lagi.', true);
                    return false;
                }

                const accId = typeof ensureSyncAccountId === 'function' ? ensureSyncAccountId() : '';
                if (!isValidAltaAccountId(accId)) {
                    showToast('ID Akun belum siap. Tunggu sebentar.', true);
                    return false;
                }

                submitInProgress = true;
                render();
                try {
                    if (typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.uploadSaveToKv === 'function') {
                        await ALTA_CLOUD_KEY.uploadSaveToKv({ immediate: true, forceKv: true }).catch(() => {});
                    }
                    const res = await fetch(`${API_BASE}/api/quiz/claim`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            accountId: accId,
                            quizId: q.id,
                            quizLevel: q.level,
                            rewardGold: q.rewardGold,
                            expReward: q.rewardExp,
                            starReward: q.starReward,
                            claimedGold: q.rewardGold
                        })
                    });
                    const data = await res.json().catch(() => ({}));
                    if (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.checkCheatResponse(data, res.status)) {
                        return false;
                    }
                    if (!res.ok || !data.ok) {
                        if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                        showToast(data.error || `Gagal mengklaim Kuis (${res.status}).`, true);
                        return false;
                    }

                    const awardedGold = Math.max(0, Math.floor(Number(data.awardedGold) || 0));
                    char.gold = Math.max(0, Math.floor(Number(data.gold) || 0));
                    if (data.rankTier) char.rankTier = String(data.rankTier).toUpperCase();
                    if (data.rankStars !== undefined) char.rankStars = Math.max(0, parseInt(data.rankStars, 10) || 0);
                    if (data.vault && typeof ALTA_ECOSYSTEM !== 'undefined') ALTA_ECOSYSTEM.setVault(data.vault);

                    if (!Array.isArray(worldState.solvedQuizIds)) worldState.solvedQuizIds = [];
                    if (!worldState.solvedQuizIds.includes(q.id)) worldState.solvedQuizIds.push(q.id);
                    worldState.quizCurrentLevel = Math.max((parseInt(worldState.quizCurrentLevel, 10) || 1) + 1, parseInt(data.quizCurrentLevel, 10) || (q.level + 1));

                    if (q.rewardExp > 0) grantExp(char, q.rewardExp);
                    if (typeof ALTA_ECOSYSTEM !== 'undefined') {
                        ALTA_ECOSYSTEM.normalizePlayerRankStars(char);
                        ALTA_ECOSYSTEM.renderRankBadges();
                    }

                    const goldText = awardedGold > 0 ? `+${awardedGold} Gold` : '0 Gold (Kas Kuis kosong)';
                    addLog(`[KUIS LV.${q.level}] ${char.name} menjawab benar (${goldText}, +${q.rewardExp} EXP, +${q.starReward}⭐).`, 'system');
                    if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('unlock');
                    showToast(`🧠 BENAR! ${goldText} • +${q.rewardExp} EXP • +${q.starReward}⭐`);
                    saveState();
                    if (typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.uploadSaveToKv === 'function') {
                        ALTA_CLOUD_KEY.uploadSaveToKv({ immediate: true, forceKv: true }).catch(() => {});
                    }
                    renderStatic();
                    return true;
                } catch (err) {
                    showToast('Koneksi gagal saat klaim Kuis.', true);
                    return false;
                } finally {
                    submitInProgress = false;
                    render();
                }
            }

            return { render, submitAnswer };
        })();
        window.ALTA_QUIZ = ALTA_QUIZ;

        function renderQuizView() {
            if (typeof ALTA_QUIZ !== 'undefined') ALTA_QUIZ.render();
        }

        let srHelpClaimInProgress = false;
        let cachedAdminPublicKey = null;

        function ensureSyncAccountId() {
            if (!worldState) return '';
            if (!isValidAltaAccountId(worldState.accountId)) {
                if (typeof ALTA_VAULT !== 'undefined' && !ALTA_VAULT.isBootVerified()) {
                    return '';
                }
                worldState.accountId = generateAltaAccountId();
                idbPutRecord({ id: IDB_ACCOUNT_KEY_ID, accountId: worldState.accountId });
            } else {
                worldState.accountId = normalizeAltaAccountId(worldState.accountId);
            }
            return worldState.accountId;
        }

        function syncHelpRedeemUIs() {
            const accId = ensureSyncAccountId() || '-';
            const uiEl = document.getElementById('ui-account-id');
            if (uiEl) uiEl.textContent = accId;
            const sysEl = document.getElementById('sys-help-account-id');
            if (sysEl) sysEl.textContent = accId;
            const frEl = document.getElementById('friends-account-id');
            if (frEl) frEl.textContent = accId;
        }

        async function copyAltaAccountId() {
            const accId = ensureSyncAccountId();
            if (!accId) return false;
            const ok = await copyTextWithFallback(accId);
            if (ok) {
                showToast(`✓ ID Akun ${accId} tersalin!`);
            } else {
                showToast(`ID Akun: ${accId}`);
            }
            return ok;
        }

        function setHelpRedeemStatusOn(statusId, text, tone = 'info') {
            const el = document.getElementById(statusId);
            if (!el) return;
            el.textContent = text || '';
            if (tone === 'success') {
                el.className = 'font-mono text-[11px] text-emerald-300 font-bold min-h-[1rem] leading-snug';
            } else if (tone === 'error' || tone === 'warn') {
                el.className = 'font-mono text-[11px] text-rose-300 font-bold min-h-[1rem] leading-snug';
            } else {
                el.className = 'font-mono text-[11px] text-slate-400 min-h-[1rem] leading-snug';
            }
        }

        async function pasteHelpRedeemCode(inputId = 'sys-help-code-input', statusId = 'sys-help-status-msg') {
            const input = document.getElementById(inputId);
            if (!input) return false;
            try {
                if (navigator.clipboard && window.isSecureContext && navigator.clipboard.readText) {
                    const clip = await navigator.clipboard.readText();
                    const cleaned = String(clip || '').replace(/\s+/g, '').trim();
                    if (cleaned) {
                        input.value = cleaned;
                        setHelpRedeemStatusOn(statusId, '', 'info');
                        return true;
                    }
                    setHelpRedeemStatusOn(statusId, 'Clipboard kosong.', 'warn');
                    return false;
                }
            } catch (e) {}
            input.focus();
            setHelpRedeemStatusOn(statusId, 'Tempel kode manual ke kolom di atas.', 'info');
            return false;
        }

        function decodeBase64ToBytes(b64) {
            const bin = atob(b64);
            const out = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
            return out;
        }

        function decodeBase64UrlToBytes(b64url) {
            const clean = String(b64url || '').trim();
            if (!/^[A-Za-z0-9_-]+={0,2}$/.test(clean)) return null;
            let b64 = clean.replace(/-/g, '+').replace(/_/g, '/');
            while (b64.length % 4 !== 0) b64 += '=';
            try {
                return decodeBase64ToBytes(b64);
            } catch (e) {
                return null;
            }
        }

        function decodeBase64UrlToUtf8(b64url) {
            const bytes = decodeBase64UrlToBytes(b64url);
            if (!bytes) return null;
            try {
                return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
            } catch (e) {
                return null;
            }
        }

        function formatCustomHelpItemName(rawCode) {
            return String(rawCode || '').trim().replace(/_/g, ' ');
        }

        function normalizeEcdsaP256SignatureBytes(rawBytes) {
            if (!rawBytes || rawBytes.length === 0) return null;
            if (rawBytes.length === 64) return rawBytes;
            if (rawBytes[0] === 0x30 && rawBytes.length >= 8 && rawBytes.length <= 74) {
                let offset = 2;
                if (rawBytes[1] & 0x80) {
                    const lenBytes = rawBytes[1] & 0x7f;
                    offset = 2 + lenBytes;
                }
                if (rawBytes[offset] !== 0x02) return null;
                const rLen = rawBytes[offset + 1];
                const rStart = offset + 2;
                const rEnd = rStart + rLen;
                if (rEnd >= rawBytes.length || rawBytes[rEnd] !== 0x02) return null;
                const sLen = rawBytes[rEnd + 1];
                const sStart = rEnd + 2;
                const sEnd = sStart + sLen;
                if (sEnd > rawBytes.length) return null;

                const trimInt = (slice) => {
                    let i = 0;
                    while (i < slice.length - 1 && slice[i] === 0x00) i++;
                    return slice.slice(i);
                };
                const r = trimInt(rawBytes.slice(rStart, rEnd));
                const s = trimInt(rawBytes.slice(sStart, sEnd));
                if (r.length > 32 || s.length > 32) return null;
                const p1363 = new Uint8Array(64);
                p1363.set(r, 32 - r.length);
                p1363.set(s, 64 - s.length);
                return p1363;
            }
            return null;
        }

        async function getAdminEcdsaPublicKey() {
            if (cachedAdminPublicKey) return cachedAdminPublicKey;
            if (typeof crypto === 'undefined' || !crypto || !crypto.subtle || typeof crypto.subtle.importKey !== 'function') {
                throw new Error('Web Crypto ECDSA tidak tersedia.');
            }
            const spkiBytes = decodeBase64ToBytes(ADMIN_PUBLIC_KEY_SPKI);
            cachedAdminPublicKey = await crypto.subtle.importKey(
                'spki',
                spkiBytes,
                { name: 'ECDSA', namedCurve: 'P-256' },
                false,
                ['verify']
            );
            return cachedAdminPublicKey;
        }

        async function sha256HelpRedeemHex(plainText) {
            const bytes = new TextEncoder().encode(String(plainText));
            if (typeof crypto !== 'undefined' && crypto && crypto.subtle && typeof crypto.subtle.digest === 'function') {
                const digestBuf = await crypto.subtle.digest('SHA-256', bytes);
                return Array.from(new Uint8Array(digestBuf))
                    .map(b => b.toString(16).padStart(2, '0'))
                    .join('');
            }
            if (typeof ALTA_VAULT !== 'undefined' && typeof ALTA_VAULT.sha256Sync === 'function') {
                return ALTA_VAULT.sha256Sync(plainText);
            }
            throw new Error('Web Crypto SHA-256 tidak tersedia.');
        }

        async function redeemAdminHelpCode(rawCode) {
            const cleanCode = String(rawCode || '').replace(/\s+/g, '').trim();
            if (!cleanCode) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                return { ok: false, tone: 'error', message: 'Masukkan kode terlebih dahulu.' };
            }

            if (!worldState || !worldState.player) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                return { ok: false, tone: 'error', message: 'Data Memori Sistem v13 belum siap.' };
            }

            const c = worldState.player;
            const accId = ensureSyncAccountId();
            syncHelpRedeemUIs();

            if (cleanCode.slice(0, 5).toUpperCase() !== 'ALTA-') {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                return { ok: false, tone: 'error', message: 'Kode tidak valid atau rusak.' };
            }

            const body = cleanCode.slice(5);
            const dotParts = body.split('.');
            if (dotParts.length !== 2 || !dotParts[0] || !dotParts[1]) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                return { ok: false, tone: 'error', message: 'Kode tidak valid atau rusak.' };
            }

            const payloadBase64Url = dotParts[0];
            const signatureBase64Url = dotParts[1];
            const rawPayload = decodeBase64UrlToUtf8(payloadBase64Url);
            if (rawPayload === null) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                return { ok: false, tone: 'error', message: 'Kode tidak valid atau rusak.' };
            }

            const fields = rawPayload.split('|');
            if (fields.length !== 6) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                return { ok: false, tone: 'error', message: 'Kode tidak valid atau rusak.' };
            }

            const targetAccountId = normalizeAltaAccountId(fields[0]);
            const nonce = String(fields[1] || '').trim();
            const goldRaw = Number(fields[2]);
            const uangRpRaw = Number(fields[3]);
            const itemCodeRaw = String(fields[4] || '').trim();
            const itemQtyRaw = Number(fields[5]);

            if (!targetAccountId || !nonce
                || !Number.isFinite(goldRaw) || goldRaw < 0
                || !Number.isFinite(uangRpRaw) || uangRpRaw < 0
                || !itemCodeRaw
                || !Number.isFinite(itemQtyRaw) || itemQtyRaw < 0) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                return { ok: false, tone: 'error', message: 'Kode tidak valid atau rusak.' };
            }

            if (targetAccountId !== accId) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                return { ok: false, tone: 'error', message: 'Kode tidak valid atau bukan untuk ID Akun ini.' };
            }

            const rawSigBytes = decodeBase64UrlToBytes(signatureBase64Url);
            const sigBytes = normalizeEcdsaP256SignatureBytes(rawSigBytes);
            if (!sigBytes) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                return { ok: false, tone: 'error', message: 'Kode tidak valid atau rusak.' };
            }

            const publicKey = await getAdminEcdsaPublicKey();
            const isSigValid = await crypto.subtle.verify(
                { name: 'ECDSA', hash: 'SHA-256' },
                publicKey,
                sigBytes,
                new TextEncoder().encode(rawPayload)
            );

            if (!isSigValid) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                return { ok: false, tone: 'error', message: 'Kode tidak valid atau rusak.' };
            }

            const lockKeyRaw = `${targetAccountId}|${nonce}`;
            const lockHashHex = await sha256HelpRedeemHex(lockKeyRaw);
            if (!Array.isArray(worldState.helpRedeemedLocks)) worldState.helpRedeemedLocks = [];

            if (worldState.helpRedeemedLocks.includes(lockHashHex)) {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                return { ok: false, tone: 'warn', message: 'Kode ini sudah pernah diklaim secara permanen.' };
            }

            const qtyAmt = Math.floor(itemQtyRaw);
            const normItemCode = itemCodeRaw.toUpperCase();

            const snapshot = JSON.stringify(worldState);
            try {
                const rewardParts = [];

                if (normItemCode !== 'NONE' && qtyAmt > 0) {
                    const ensureMaterials = () => {
                        if (!c.materials || typeof c.materials !== 'object') {
                            c.materials = { elemShards: 0, appraisalLock: 0 };
                        }
                    };

                    if (normItemCode === 'POIN_WARISAN') {
                        c.legacyMarks = Math.max(0, (parseInt(c.legacyMarks, 10) || 0) + qtyAmt);
                        rewardParts.push(`+${qtyAmt.toLocaleString('id-ID')} Poin Warisan`);
                    } else if (normItemCode === 'SCROLL_PETIR') {
                        if (!c.consumables || typeof c.consumables !== 'object') c.consumables = {};
                        c.consumables.scroll_badai_petir = Math.min(99, Math.max(0, parseInt(c.consumables.scroll_badai_petir, 10) || 0) + qtyAmt);
                        rewardParts.push(`+${qtyAmt}x Sihir Scroll - Badai Petir`);
                    } else {
                        const lowerItem = itemCodeRaw.toLowerCase();
                        const scrollMatch = EXCLUSIVE_SCROLL_CATALOG.find(sc => sc.id.toLowerCase() === lowerItem || sc.name.toLowerCase() === lowerItem);
                        const potAlias = { hp: 'hp', potion_hp: 'hp', mp: 'mp', potion_mp: 'mp', o2: 'o2', potion_o2: 'o2', elixir: 'elixir', potion_elixir: 'elixir' }[lowerItem];
                        const matAlias = {
                            elemshards: ['elemShards', 'Serpihan Elemen Murni', 999],
                            serpihan_elemen: ['elemShards', 'Serpihan Elemen Murni', 999],
                            appraisallock: ['appraisalLock', 'Katalis Kunci Appraisal', 99],
                            katalis_appraisal: ['appraisalLock', 'Katalis Kunci Appraisal', 99]
                        }[lowerItem];
                        const catMatch = ITEM_CATALOG.find(it => it.id.toLowerCase() === lowerItem || it.name.toLowerCase() === lowerItem);

                        if (scrollMatch) {
                            if (!c.consumables || typeof c.consumables !== 'object') c.consumables = {};
                            c.consumables[scrollMatch.id] = Math.min(99, Math.max(0, parseInt(c.consumables[scrollMatch.id], 10) || 0) + qtyAmt);
                            rewardParts.push(`+${qtyAmt}x ${scrollMatch.name}`);
                        } else if (potAlias) {
                            if (!c.potions || typeof c.potions !== 'object') c.potions = { hp: 0, mp: 0, o2: 0, elixir: 0 };
                            c.potions[potAlias] = Math.min(POTION_CAP, Math.max(0, parseInt(c.potions[potAlias], 10) || 0) + qtyAmt);
                            const potLabel = { hp: 'Potion HP', mp: 'Potion MP', o2: 'Potion O2', elixir: 'Elixir Pemurni' }[potAlias];
                            rewardParts.push(`+${qtyAmt}x ${potLabel}`);
                        } else if (matAlias) {
                            ensureMaterials();
                            const [mKey, mLabel, mCap] = matAlias;
                            c.materials[mKey] = Math.min(mCap, Math.max(0, parseInt(c.materials[mKey], 10) || 0) + qtyAmt);
                            rewardParts.push(`+${qtyAmt}x ${mLabel}`);
                        } else if (lowerItem === 'sealed' || lowerItem === 'artefak_tersegel') {
                            c.sealed = Math.max(0, (parseInt(c.sealed, 10) || 0) + qtyAmt);
                            rewardParts.push(`+${qtyAmt}x Artefak Tersegel`);
                        } else if (catMatch) {
                            if (!Array.isArray(c.items)) c.items = [];
                            if (!c.items.includes(catMatch.id)) {
                                c.items.push(catMatch.id);
                            }
                            if (qtyAmt > 1) {
                                if (!Array.isArray(c.customInventory)) c.customInventory = [];
                                const existing = c.customInventory.find(x => x && (String(x.id).toLowerCase() === lowerItem || String(x.name).toLowerCase() === lowerItem));
                                if (existing) existing.qty = Math.min(999999, (parseInt(existing.qty, 10) || 0) + (qtyAmt - 1));
                                else c.customInventory.push({ id: catMatch.id, name: `${catMatch.name} (Cadangan)`, qty: qtyAmt - 1 });
                            }
                            rewardParts.push(`+${qtyAmt}x ${catMatch.name}`);
                        } else {
                            if (!Array.isArray(c.customInventory)) c.customInventory = [];
                            const existing = c.customInventory.find(x => x && (String(x.id).toLowerCase() === lowerItem || String(x.name).toLowerCase() === lowerItem));
                            const displayName = existing && existing.name ? existing.name : formatCustomHelpItemName(itemCodeRaw);
                            if (existing) {
                                existing.qty = Math.min(999999, (parseInt(existing.qty, 10) || 0) + qtyAmt);
                            } else {
                                c.customInventory.push({
                                    id: itemCodeRaw,
                                    name: displayName,
                                    qty: Math.min(999999, qtyAmt)
                                });
                            }
                            rewardParts.push(`+${qtyAmt}x ${displayName}`);
                        }
                    }
                }

                if (rewardParts.length === 0) {
                    if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                    return { ok: false, tone: 'error', message: 'Kode tidak memiliki hadiah item aktif (Gold dikirim langsung lewat Brankas Admin).' };
                }

                worldState.helpRedeemedLocks = sanitizeRedeemHashList(worldState.helpRedeemedLocks.concat([lockHashHex]));
                const summary = rewardParts.join(', ');
                userTouchedState = true;
                addLog(`[BANTUAN GLOBAL] ${c.name} (${accId}) mengklaim kode: ${summary}.`, 'system');

                const saveRes = flushSaveStrict({
                    userAction: true,
                    forceOverwrite: true,
                    pillar: 'global_bantuan',
                    reason: 'Klaim Kode Bantuan Dinamis (ECDSA)'
                });
                if (!saveRes.ok) {
                    throw new Error(saveRes.reason || 'Gagal menyimpan data Memori Sistem v13.');
                }
                if (saveRes.sealPromise) {
                    const sealOut = await saveRes.sealPromise;
                    if (sealOut && sealOut.ok === false) {
                        throw new Error(sealOut.reason || 'Gagal menyegel data melalui ALTA-Chain.');
                    }
                }

                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('unlock');
                syncHelpRedeemUIs();
                if (typeof renderStatic === 'function') renderStatic();
                if (typeof renderTokoView === 'function') renderTokoView();
                if (typeof renderCharsView === 'function') renderCharsView();
                return {
                    ok: true,
                    tone: 'success',
                    summary,
                    message: `Berhasil diklaim: ${summary}`
                };
            } catch (applyErr) {
                try { worldState = JSON.parse(snapshot); } catch (e) {}
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                return {
                    ok: false,
                    tone: 'error',
                    message: (applyErr && applyErr.message) ? applyErr.message : 'Gagal memproses kode.'
                };
            }
        }

        async function submitHelpRedeem(source = 'system') {
            const inputId = 'sys-help-code-input';
            const btnId = 'sys-help-claim-btn';
            const statusId = 'sys-help-status-msg';

            if (typeof ALTA_NETWORK !== 'undefined' && !ALTA_NETWORK.requireOnline('Redeem Kode Hadiah Admin')) {
                setHelpRedeemStatusOn(statusId, '🔴 Mode Offline: Redeem kode hadiah dikunci hingga internet terhubung.', 'error');
                return false;
            }

            const input = document.getElementById(inputId);
            const btn = document.getElementById(btnId);
            if (srHelpClaimInProgress) return false;
            srHelpClaimInProgress = true;
            if (btn) btn.disabled = true;

            try {
                const rawVal = input ? input.value : '';
                const cleanCode = String(rawVal || '').replace(/\s+/g, '').trim();
                if (input && input.value !== cleanCode) input.value = cleanCode;

                const res = await redeemAdminHelpCode(cleanCode);
                setHelpRedeemStatusOn(statusId, res.message, res.tone);
                if (res.ok && input) input.value = '';
                return Boolean(res.ok);
            } catch (err) {
                setHelpRedeemStatusOn(statusId, (err && err.message) ? err.message : 'Gagal memvalidasi kode.', 'error');
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                return false;
            } finally {
                srHelpClaimInProgress = false;
                if (btn) btn.disabled = false;
            }
        }

        let lastTickSaveAt = 0;
        let lastIdleUiAt = 0;
        let lastHpTimerSec = -1;
        function runRealtimeTick() {
            const char = worldState?.player;
            if (!char) return;
            if (document.hidden) return; // hemat baterai; regen dihitung ulang saat layar dibuka
            const now = Date.now();
            const seasonChanged = checkAndApplySeasonRollover(now);
            const eventChanged = processEventLifecycle(now);
            const batuanChanged = processBatuanLifecycle(now);
            const bantuanChanged = processBantuanLifecycle(now);
            const scrollChanged = processScrollBuffLifecycle(now);
            const regenChanged = processRealtimeRegen(char, now);

            if (seasonChanged) {
                flushSave({ forceOverwrite: !isUntouchedDefaultStarter(worldState) });
                renderStatic();
                if (activeTab === 'dungeon') renderDungeonView();
                if (activeTab === 'toko') renderTokoView();
                if (activeTab === 'chars') renderCharsView();
                if (appMode === 'quiz') renderQuizView();
                maybeShowSeasonRecapModal();
            } else if (eventChanged || batuanChanged || scrollChanged) {
                flushSave();
                syncEventNotifDot();
                if (activeTab === 'toko') renderTokoView();
                if (activeTab === 'dungeon' && dungeonSubTab === 'bantuan') renderBantuanView();
            } else if (bantuanChanged || regenChanged) {
                if (now - lastTickSaveAt >= 5000) {
                    lastTickSaveAt = now;
                    saveState({ silentInit: true });
                }
            }
            const tickHpIntervalMs = (typeof computeStats === 'function' ? (computeStats(char).hpRegenIntervalSec || 35) * 1000 : HP_REGEN_INTERVAL_MS);
            const curHpSec = Math.ceil((tickHpIntervalMs - (char.hpAccumMs || 0)) / 1000);
            const hpSecChanged = curHpSec !== lastHpTimerSec;
            if (seasonChanged || eventChanged || batuanChanged || bantuanChanged || scrollChanged || regenChanged || hpSecChanged || now - lastIdleUiAt >= 1000) {
                lastHpTimerSec = curHpSec;
                lastIdleUiAt = now;
                syncEventNotifDot();
                updateRealtimeVitals();
                if (activeTab === 'dungeon' && dungeonSubTab === 'tower' && worldState.activeBattle && !worldState.activeBattle.finished && typeof syncBattleLiveBuffBoxOnly === 'function') {
                    syncBattleLiveBuffBoxOnly();
                }
                if (typeof ALTA_UNIQUE_TICKETS !== 'undefined' && typeof ALTA_UNIQUE_TICKETS.tickCountdown === 'function') {
                    ALTA_UNIQUE_TICKETS.tickCountdown(now);
                }
                if (appMode === 'quiz' && typeof ALTA_ECOSYSTEM !== 'undefined') {
                    ALTA_ECOSYSTEM.renderRankBadges();
                }
                if (activeTab === 'dungeon' && dungeonSubTab === 'bantuan') renderBantuanView();
                if (activeTab === 'dungeon' && dungeonSubTab === 'pvp' && window.ALTA_PVP) window.ALTA_PVP.tickLocalTimer();
                if (activeTab === 'dungeon' && dungeonSubTab === 'arena' && window.ALTA_SURVIVAL_ARENA) window.ALTA_SURVIVAL_ARENA.tickLocal();
                const evModal = document.getElementById('modal-event');
                if (evModal && !evModal.classList.contains('hidden')) {
                    renderEventModal();
                }
            }
        }

        async function buyLimitedFromToko(itemKey) {
            if (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.isBuyingOfficialShop && ALTA_ECOSYSTEM.isBuyingOfficialShop()) {
                return;
            }
            if (window.AltaSocial && typeof window.AltaSocial.buyLimitedShopItem === 'function') {
                await window.AltaSocial.buyLimitedShopItem(itemKey);
                if (typeof ALTA_ECOSYSTEM !== 'undefined') ALTA_ECOSYSTEM.clearStaleShopCache();
                renderTokoView();
                renderStatic();
            }
        }

        const ALTA_PVP = (() => {
            const API_BASE = 'https://alta-social-backend.opguwehmc.workers.dev';
            let rooms = [];
            let pvpConfig = { enabled: true, modeTitle: 'Arena Duel ALTA', openHourWita: 0, closeHourWita: 24, allowPotions: true, allowBuffs: true, allowSkins: true, equalizeStats: false, minDurationSec: 900, maxWagerGold: 50000, taxPercent: 5 };
            let windowOpen = true;
            let windowReason = '';
            let activeRoomId = '';
            let pollTimer = null;
            let busy = false;
            let lastFetchAt = 0;

            function getAccId() {
                return (worldState && worldState.accountId) ? normalizeAltaAccountId(worldState.accountId) : '';
            }

            function getCombatSnapshot() {
                const c = worldState && worldState.player;
                if (!c || typeof computeStats !== 'function') return { maxHp: 400, maxMp: 120, atk: 45, def: 25 };
                const st = computeStats(c);
                return {
                    maxHp: Math.max(100, Math.round(st.maxHp || 400)),
                    maxMp: Math.max(50, Math.round(st.maxMp || 120)),
                    atk: Math.max(10, Math.round((st.effective && st.effective.atk) || 45)),
                    def: Math.max(0, Math.round((st.effective && st.effective.def) || 25))
                };
            }

            function isPaneVisible() {
                return activeTab === 'dungeon' && dungeonSubTab === 'pvp' && (typeof document === 'undefined' || !document.hidden);
            }

            function stopPolling() {
                if (pollTimer) {
                    clearInterval(pollTimer);
                    pollTimer = null;
                }
            }

            function startPolling() {
                stopPolling();
                if (!isPaneVisible()) return;
                const activeRoom = rooms.find(r => r && !r.settled && (r.hostId === getAccId() || r.guestId === getAccId()));
                const intervalMs = activeRoom && activeRoom.status === 'ACTIVE' ? 2800 : 6500;
                pollTimer = setInterval(() => {
                    if (!isPaneVisible()) {
                        stopPolling();
                        return;
                    }
                    refreshRooms(false);
                }, intervalMs);
            }

            async function refreshRooms(force = false) {
                const now = Date.now();
                if (!force && (now - lastFetchAt) < 1800) return;
                lastFetchAt = now;
                try {
                    const res = await fetch(`${API_BASE}/api/pvp/rooms?t=${now}`, { cache: 'no-store' });
                    const data = await res.json().catch(() => null);
                    if (data && data.ok) {
                        rooms = Array.isArray(data.rooms) ? data.rooms : [];
                        if (data.pvpConfig) pvpConfig = data.pvpConfig;
                        windowOpen = data.windowOpen !== false;
                        windowReason = data.windowReason || '';
                        const myId = getAccId();
                        const cur = rooms.find(r => r && !r.settled && (r.hostId === myId || r.guestId === myId));
                        if (cur) activeRoomId = cur.roomId;
                        else if (activeRoomId && !rooms.some(r => r && r.roomId === activeRoomId)) activeRoomId = '';
                        renderArena();
                        startPolling();
                    }
                } catch (_) {}
            }

            function formatMmSs(ms) {
                const s = Math.max(0, Math.floor(ms / 1000));
                const mm = String(Math.floor(s / 60)).padStart(2, '0');
                const ss = String(s % 60).padStart(2, '0');
                return `${mm}:${ss}`;
            }

            function tickLocalTimer() {
                const timerEl = document.getElementById('pvp-duel-timer');
                if (!timerEl || !activeRoomId) return;
                const r = rooms.find(x => x && x.roomId === activeRoomId);
                if (!r || r.status !== 'ACTIVE' || !r.endsAt) return;
                const rem = Math.max(0, Number(r.endsAt) - Date.now());
                timerEl.textContent = formatMmSs(rem);
                if (rem <= 0 && !busy) {
                    settleMatch(r.roomId, 'auto');
                }
            }

            function renderArena() {
                const myId = getAccId();
                const cfg = (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.getPvpConfig)
                    ? { ...ALTA_ECOSYSTEM.getPvpConfig(), ...pvpConfig }
                    : pvpConfig;
                const minMins = Math.max(15, Math.ceil((cfg.minDurationSec || 900) / 60));

                setText('pvp-mode-title', `⚔️ ${cfg.modeTitle || 'Arena Duel ALTA'}`);
                setText('pvp-schedule-info', windowOpen
                    ? `Jadwal WITA: ${String(cfg.openHourWita || 0).padStart(2, '0')}:00 – ${String(cfg.closeHourWita || 24).padStart(2, '0')}:00 WITA • Arena Terbuka`
                    : `🔒 ${windowReason || 'Arena PvP sedang tutup'}`);

                const badgesEl = document.getElementById('pvp-rules-badges');
                if (badgesEl) {
                    badgesEl.innerHTML = [
                        `<span class="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-amber-300">⏱️ Min ${minMins} Menit</span>`,
                        `<span class="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-cyan-300">🪙 Maks Taruhan ${formatNumber(cfg.maxWagerGold || 0)}</span>`,
                        `<span class="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300">🏛️ Pajak ${cfg.taxPercent || 0}% → Vault</span>`,
                        `<span class="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 ${cfg.allowPotions ? 'text-emerald-300' : 'text-rose-300'}">${cfg.allowPotions ? '🧪 Potion ON' : '🚫 Potion OFF'}</span>`,
                        `<span class="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 ${cfg.equalizeStats ? 'text-purple-300' : 'text-slate-300'}">${cfg.equalizeStats ? '⚖️ Stat Setara' : '💪 Stat Bebas'}</span>`
                    ].join('');
                }

                const minInp = document.getElementById('pvp-create-minutes');
                if (minInp) {
                    minInp.min = String(minMins);
                    if ((parseInt(minInp.value, 10) || 0) < minMins) minInp.value = String(minMins);
                }

                const myRoom = rooms.find(r => r && r.roomId === activeRoomId) || rooms.find(r => r && !r.settled && (r.hostId === myId || r.guestId === myId)) || null;
                const activeBox = document.getElementById('pvp-active-room-box');
                const createBox = document.getElementById('pvp-create-box');
                if (activeBox) {
                    if (myRoom) {
                        activeBox.classList.remove('hidden');
                        if (createBox) createBox.classList.toggle('hidden', !myRoom.settled);
                        const isHost = myRoom.hostId === myId;
                        const isMyTurn = myRoom.status === 'ACTIVE' && !myRoom.settled && myRoom.turnAccountId === myId;
                        const hPct = Math.max(0, Math.min(100, Math.round((myRoom.hostHp / Math.max(1, myRoom.hostMaxHp)) * 100)));
                        const gPct = myRoom.guestId ? Math.max(0, Math.min(100, Math.round((myRoom.guestHp / Math.max(1, myRoom.guestMaxHp)) * 100))) : 0;
                        const remStr = myRoom.status === 'ACTIVE' && myRoom.endsAt ? formatMmSs(Math.max(0, Number(myRoom.endsAt) - Date.now())) : `${Math.round((myRoom.durationSec || 900) / 60)}:00`;
                        const logsHtml = (Array.isArray(myRoom.logs) ? myRoom.logs : []).slice(-8).map(l => `<div class="text-[10px] text-slate-300">&gt; ${escapeHtml(l)}</div>`).join('');

                        let controlsHtml = '';
                        if (myRoom.settled) {
                            controlsHtml = `<div class="rounded bg-amber-950/70 border border-amber-400/60 p-2 text-center space-y-1.5">
                                <div class="font-bold text-amber-200">🏆 DUEL SELESAI — ${escapeHtml(myRoom.settleReason || 'Selesai')}</div>
                                <button type="button" onclick="window.ALTA_PVP.clearFinishedRoom()" class="sys-btn px-3 py-1.5 rounded text-[11px] font-bold">Tutup Arena Ini</button>
                            </div>`;
                        } else if (myRoom.status === 'WAITING') {
                            controlsHtml = `<div class="flex items-center justify-between gap-2 bg-slate-950/80 border border-slate-800 rounded p-2">
                                <span class="text-cyan-300">⏳ Menunggu penantang... (Escrow: 🪙 ${formatNumber(myRoom.escrowGold || 0)})</span>
                                ${isHost ? `<button type="button" onclick="window.ALTA_PVP.settleMatch('${escapeHtml(myRoom.roomId)}','cancel')" class="sys-btn px-2.5 py-1 rounded text-rose-200 border-rose-500/60 text-[10px]">❌ Batal &amp; Refund</button>` : ''}
                            </div>`;
                        } else {
                            const potsLeft = isHost ? (myRoom.hostPotionsLeft || 0) : (myRoom.guestPotionsLeft || 0);
                            controlsHtml = `<div class="space-y-1.5">
                                <div class="text-center text-[11px] font-bold ${isMyTurn ? 'text-emerald-300 animate-pulse' : 'text-amber-300'}">${isMyTurn ? '⚡ GILIRAN ANDA BERTINDAK!' : '⏳ Menunggu giliran lawan...'}</div>
                                <div class="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                                    <button type="button" onclick="window.ALTA_PVP.sendAction('${escapeHtml(myRoom.roomId)}','attack')" ${(!isMyTurn || busy) ? 'disabled' : ''} class="sys-btn py-2 rounded font-bold">⚔️ Serang</button>
                                    <button type="button" onclick="window.ALTA_PVP.sendAction('${escapeHtml(myRoom.roomId)}','skill')" ${(!isMyTurn || busy) ? 'disabled' : ''} class="sys-btn py-2 rounded font-bold text-amber-200">⚡ Skill (25 MP)</button>
                                    <button type="button" onclick="window.ALTA_PVP.sendAction('${escapeHtml(myRoom.roomId)}','defend')" ${(!isMyTurn || busy) ? 'disabled' : ''} class="sys-btn py-2 rounded font-bold text-emerald-200">🛡️ Bertahan</button>
                                    <button type="button" onclick="window.ALTA_PVP.sendAction('${escapeHtml(myRoom.roomId)}','potion')" ${(!isMyTurn || busy || !cfg.allowPotions || potsLeft <= 0) ? 'disabled' : ''} class="sys-btn py-2 rounded font-bold text-cyan-200">🧪 Potion (${potsLeft})</button>
                                    <button type="button" onclick="window.ALTA_PVP.sendAction('${escapeHtml(myRoom.roomId)}','surrender')" ${busy ? 'disabled' : ''} class="py-2 rounded font-bold bg-rose-950/60 hover:bg-rose-900/70 text-rose-200 border border-rose-500/60">🏳️ Menyerah</button>
                                </div>
                            </div>`;
                        }

                        activeBox.innerHTML = `
                            <div class="section-box rounded-lg p-3 space-y-2.5 border-amber-400/60">
                                <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                                    <div>
                                        <div class="text-sm font-extrabold text-white">${escapeHtml(myRoom.title || myRoom.roomId)}</div>
                                        <div class="text-[10px] text-amber-300">Pot Escrow Arena: 🪙 ${formatNumber(myRoom.escrowGold || 0)} Gold • Giliran #${myRoom.turnNumber || 1}</div>
                                    </div>
                                    <span id="pvp-duel-timer" class="px-2.5 py-1 rounded bg-slate-950 border border-cyan-500/50 text-cyan-300 font-extrabold text-sm">${remStr}</span>
                                </div>
                                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    <div class="bg-slate-950/90 border border-slate-800 rounded p-2 space-y-1">
                                        <div class="flex justify-between font-bold text-cyan-300"><span>${escapeHtml(myRoom.hostName)} (Lv.${myRoom.hostLevel})</span><span>${myRoom.hostHp}/${myRoom.hostMaxHp} HP</span></div>
                                        <div class="w-full h-2 bg-slate-900 rounded-full overflow-hidden"><div class="h-full bg-emerald-500" style="width:${hPct}%"></div></div>
                                        <div class="text-[10px] text-slate-400">MP: ${myRoom.hostMp}/${myRoom.hostMaxMp} • ATK ${myRoom.hostAtk} / DEF ${myRoom.hostDef}</div>
                                    </div>
                                    <div class="bg-slate-950/90 border border-slate-800 rounded p-2 space-y-1">
                                        <div class="flex justify-between font-bold text-rose-300"><span>${myRoom.guestId ? `${escapeHtml(myRoom.guestName)} (Lv.${myRoom.guestLevel})` : 'Menunggu Lawan'}</span><span>${myRoom.guestId ? `${myRoom.guestHp}/${myRoom.guestMaxHp} HP` : '-'}</span></div>
                                        <div class="w-full h-2 bg-slate-900 rounded-full overflow-hidden"><div class="h-full bg-rose-500" style="width:${gPct}%"></div></div>
                                        <div class="text-[10px] text-slate-400">${myRoom.guestId ? `MP: ${myRoom.guestMp}/${myRoom.guestMaxMp} • ATK ${myRoom.guestAtk} / DEF ${myRoom.guestDef}` : 'Slot penantang terbuka'}</div>
                                    </div>
                                </div>
                                ${controlsHtml}
                                <div class="bg-slate-950/95 border border-slate-800 rounded p-2 max-h-28 overflow-y-auto space-y-0.5">${logsHtml || '<div class="text-[10px] text-slate-500">Arena duel siap.</div>'}</div>
                            </div>
                        `;
                    } else {
                        activeBox.classList.add('hidden');
                        if (createBox) createBox.classList.remove('hidden');
                    }
                }

                const listEl = document.getElementById('pvp-rooms-list');
                if (listEl) {
                    const openRooms = rooms.filter(r => r && !r.settled && (!myRoom || r.roomId !== myRoom.roomId));
                    if (openRooms.length === 0) {
                        listEl.innerHTML = `<div class="section-box rounded-lg p-3 text-center text-[11px] text-slate-400">Belum ada room duel terbuka lainnya. Buat room baru di atas!</div>`;
                    } else {
                        listEl.innerHTML = openRooms.map(r => {
                            const canJoin = r.status === 'WAITING' && r.hostId !== myId && windowOpen && !busy;
                            return `
                                <div class="section-box rounded-lg p-2.5 flex flex-wrap items-center justify-between gap-2">
                                    <div class="min-w-0">
                                        <div class="font-bold text-white truncate">${escapeHtml(r.title || r.roomId)} <span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-cyan-300">${escapeHtml(r.status)}</span></div>
                                        <div class="text-[10px] text-slate-400">Host: ${escapeHtml(r.hostName)} (Rank ${escapeHtml(r.hostRank || 'F')}) • Taruhan: 🪙 ${formatNumber(r.wagerGold || 0)} • ${Math.round((r.durationSec || 900) / 60)} Menit</div>
                                    </div>
                                    ${r.status === 'WAITING' && r.hostId !== myId
                                        ? `<button type="button" onclick="window.ALTA_PVP.joinMatch('${escapeHtml(r.roomId)}')" ${canJoin ? '' : 'disabled'} class="sys-btn px-3 py-1.5 rounded font-bold text-amber-200 border-amber-400/60">⚔️ Lawan (🪙 ${formatNumber(r.wagerGold || 0)})</button>`
                                        : `<span class="text-[10px] text-amber-300 font-bold">Sedang Duel</span>`}
                                </div>
                            `;
                        }).join('');
                    }
                }
            }

            async function createMatch() {
                if (busy) return;
                if (worldState && Number(worldState.suspendedUntil || 0) > Date.now()) {
                    return showToast('⛔ Akun sedang ditangguhkan sementara oleh Admin.', true);
                }
                const accId = getAccId();
                if (!isValidAltaAccountId(accId)) return showToast('ID Akun belum siap.', true);
                const title = (document.getElementById('pvp-create-title')?.value || '').trim();
                const wagerGold = Math.max(0, Math.floor(Number(document.getElementById('pvp-create-wager')?.value) || 0));
                const mins = Math.max(15, Math.min(60, Math.floor(Number(document.getElementById('pvp-create-minutes')?.value) || 15)));
                busy = true;
                try {
                    if (typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.uploadSaveToKv === 'function') {
                        await ALTA_CLOUD_KEY.uploadSaveToKv({ immediate: true, forceKv: true }).catch(() => {});
                    }
                    const res = await fetch(`${API_BASE}/api/pvp/room/create`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ accountId: accId, title, wagerGold, durationSec: mins * 60, combatStats: getCombatSnapshot() })
                    });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok || !data.ok) return showToast(data.error || 'Gagal membuat room PvP.', true);
                    if (worldState && worldState.player && data.gold !== undefined) {
                        worldState.player.gold = Math.max(0, Math.floor(Number(data.gold) || 0));
                        saveState();
                        renderStatic();
                    }
                    activeRoomId = data.room ? data.room.roomId : '';
                    showToast(`⚔️ Room PvP dibuka (${mins} Menit, Escrow Aman)!`);
                    await refreshRooms(true);
                } catch (_) {
                    showToast('Koneksi gagal saat membuka room PvP.', true);
                } finally {
                    busy = false;
                }
            }

            async function joinMatch(roomId) {
                if (busy) return;
                if (worldState && Number(worldState.suspendedUntil || 0) > Date.now()) {
                    return showToast('⛔ Akun sedang ditangguhkan sementara oleh Admin.', true);
                }
                const accId = getAccId();
                if (!isValidAltaAccountId(accId)) return showToast('ID Akun belum siap.', true);
                busy = true;
                try {
                    if (typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.uploadSaveToKv === 'function') {
                        await ALTA_CLOUD_KEY.uploadSaveToKv({ immediate: true, forceKv: true }).catch(() => {});
                    }
                    const res = await fetch(`${API_BASE}/api/pvp/room/join`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ accountId: accId, roomId, combatStats: getCombatSnapshot() })
                    });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok || !data.ok) return showToast(data.error || 'Gagal bergabung ke room PvP.', true);
                    if (worldState && worldState.player && data.gold !== undefined) {
                        worldState.player.gold = Math.max(0, Math.floor(Number(data.gold) || 0));
                        saveState();
                        renderStatic();
                    }
                    activeRoomId = roomId;
                    showToast('⚔️ Duel PvP dimulai!');
                    await refreshRooms(true);
                } catch (_) {
                    showToast('Koneksi gagal saat bergabung duel.', true);
                } finally {
                    busy = false;
                }
            }

            async function sendAction(roomId, action) {
                if (busy) return;
                const accId = getAccId();
                if (!isValidAltaAccountId(accId)) return;
                busy = true;
                renderArena();
                try {
                    const res = await fetch(`${API_BASE}/api/pvp/room/action`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ accountId: accId, roomId, action })
                    });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok || !data.ok) {
                        showToast(data.error || 'Aksi PvP gagal.', true);
                    } else if (data.room) {
                        const idx = rooms.findIndex(r => r && r.roomId === data.room.roomId);
                        if (idx >= 0) rooms[idx] = data.room;
                        else rooms.unshift(data.room);
                        if (data.settled && typeof ALTA_CLOUD_KEY !== 'undefined' && ALTA_CLOUD_KEY.checkCloudRestoreAndStatus) {
                            ALTA_CLOUD_KEY.checkCloudRestoreAndStatus();
                        }
                        if (data.settled && typeof ALTA_ECOSYSTEM !== 'undefined') ALTA_ECOSYSTEM.fetchEconomyStatus();
                        renderArena();
                    }
                } catch (_) {
                    showToast('Koneksi gagal saat mengirim aksi PvP.', true);
                } finally {
                    busy = false;
                    renderArena();
                }
            }

            async function settleMatch(roomId, mode = 'auto') {
                if (busy) return;
                const accId = getAccId();
                busy = true;
                try {
                    const res = await fetch(`${API_BASE}/api/pvp/room/settle`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ accountId: accId, roomId, mode })
                    });
                    const data = await res.json().catch(() => ({}));
                    if (res.ok && data.ok) {
                        if (typeof ALTA_CLOUD_KEY !== 'undefined' && ALTA_CLOUD_KEY.checkCloudRestoreAndStatus) {
                            await ALTA_CLOUD_KEY.checkCloudRestoreAndStatus();
                        }
                        if (typeof ALTA_ECOSYSTEM !== 'undefined') ALTA_ECOSYSTEM.fetchEconomyStatus();
                        await refreshRooms(true);
                    }
                } catch (_) {}
                finally {
                    busy = false;
                }
            }

            function clearFinishedRoom() {
                activeRoomId = '';
                renderArena();
            }

            function initArena() {
                renderArena();
                refreshRooms(true);
                startPolling();
            }

            return {
                initArena,
                refreshRooms,
                stopPolling,
                createMatch,
                joinMatch,
                sendAction,
                settleMatch,
                clearFinishedRoom,
                tickLocalTimer
            };
        })();
        window.ALTA_PVP = ALTA_PVP;

        /* ==========================================================================
           BAGIAN I: ALTA SURVIVAL ARENA (BATTLE ROYALE HYBRID 10-16 SLOT + BADAI ALTA)
           ========================================================================== */
        const ALTA_SURVIVAL_ARENA = (() => {
            const API_BASE = 'https://alta-social-backend.opguwehmc.workers.dev';
            let activeRoom = null;
            let lobbyRooms = [];
            let busy = false;
            let selectedSlots = 12;
            let selectedFeeGold = 0;

            function getRoot() { return document.getElementById('survival-arena-root'); }
            function isActive() { return Boolean(activeRoom && activeRoom.status === 'ACTIVE' && !activeRoom.settled); }

            async function refreshLobby(silent = true) {
                try {
                    const res = await fetch(`${API_BASE}/api/arena/lobby?t=${Date.now()}`, { cache: 'no-store' });
                    const data = await res.json().catch(() => null);
                    if (data && data.ok) {
                        lobbyRooms = Array.isArray(data.rooms) ? data.rooms : [];
                    }
                } catch (_) {
                    if (!silent && typeof showToast === 'function') showToast('Gagal memuat lobi Survival Arena.', true);
                }
                renderArena();
            }

            async function joinNewMatch() {
                if (busy) return;
                if (typeof ALTA_NETWORK !== 'undefined' && !ALTA_NETWORK.requireOnline('ALTA Survival Arena')) return;
                if (!worldState || !worldState.player || !isValidAltaAccountId(worldState.accountId)) {
                    showToast('Akun belum siap untuk memasuki Survival Arena.', true);
                    return;
                }
                const accId = normalizeAltaAccountId(worldState.accountId);
                const char = worldState.player;
                const st = computeStats(char);
                const fee = Math.max(0, Math.min(50000, Math.floor(Number(selectedFeeGold) || 0)));
                const slots = Math.max(10, Math.min(16, parseInt(selectedSlots, 10) || 12));
                if (fee > 0 && (char.gold || 0) < fee) {
                    showToast(`Gold tidak cukup untuk tiket arena (${fee} G).`, true);
                    return;
                }

                busy = true;
                renderArena();
                try {
                    if (typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.uploadSaveToKv === 'function') {
                        await ALTA_CLOUD_KEY.uploadSaveToKv({ immediate: true, forceKv: true, economyMutation: true }).catch(() => {});
                    }
                    const txId = `ARENA_${Date.now().toString(36).toUpperCase()}_${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
                    const res = await fetch(`${API_BASE}/api/arena/join`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            accountId: accId,
                            txId,
                            entryFeeGold: fee,
                            slots,
                            combatStats: {
                                maxHp: st.maxHp,
                                maxMp: st.maxMp,
                                atk: st.effective.atk,
                                def: st.effective.def
                            }
                        })
                    });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok || !data.ok || !data.room) {
                        showToast(data.error || 'Gagal memasuki Survival Arena.', true);
                        return;
                    }
                    activeRoom = data.room;
                    if (Number.isFinite(Number(data.gold))) char.gold = Math.max(0, Math.floor(Number(data.gold)));
                    if (Number.isFinite(Number(data.stateRevision))) {
                        worldState.stateRevision = Math.max(parseInt(worldState.stateRevision, 10) || 0, Math.floor(Number(data.stateRevision)));
                    }
                    if (typeof ALTA_DIAG_LOGS !== 'undefined') {
                        ALTA_DIAG_LOGS.push('ARENA', `Join room ${activeRoom.roomId} (${slots} slot, fee ${fee} G)`);
                    }
                    if (fee > 0) await persistEconomyShopPurchase(`Tiket Survival Arena ${activeRoom.roomId}`);
                    showToast(`👑 Memasuki ${activeRoom.roomId} (${slots} Petarung Hybrid)!`);
                } catch (_) {
                    showToast('Koneksi terputus saat memasuki Survival Arena.', true);
                } finally {
                    busy = false;
                    renderArena();
                    renderStatic();
                }
            }

            async function sendAction(actionType) {
                if (busy || !activeRoom || activeRoom.settled || !worldState || !worldState.player) return;
                const accId = normalizeAltaAccountId(worldState.accountId);
                const actor = (activeRoom.combatants || []).find(c => c && c.id === accId);
                const activeSkill = (worldState.player.skills || []).find(s => s && s.type === 'Aktif');
                const eqArt = (worldState.player.equip && worldState.player.equip.artifact) || '';

                const guard = (typeof ALTA_CombatGuard !== 'undefined')
                    ? ALTA_CombatGuard.authorize({
                        mode: 'arena',
                        action: actionType,
                        actor,
                        skillId: activeSkill ? activeSkill.id : '',
                        artifactId: eqArt,
                        minIntervalMs: 180
                    })
                    : { ok: true, token: '' };
                if (!guard.ok) return;

                busy = true;
                renderArena();
                try {
                    const res = await fetch(`${API_BASE}/api/arena/action`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            accountId: accId,
                            roomId: activeRoom.roomId,
                            action: actionType,
                            skillId: activeSkill ? activeSkill.id : '',
                            artifactId: eqArt
                        })
                    });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok || !data.ok) {
                        showToast(data.error || 'Aksi Survival Arena gagal.', true);
                        return;
                    }
                    if (data.room) activeRoom = data.room;

                    // Putar VFX HTML terisolasi HANYA pada duel pemain / Final 3 / eliminasi
                    const logs = Array.isArray(data.roundLogs) ? data.roundLogs : [];
                    const hasElim = logs.some(l => /tereliminasi|gugur/i.test(String(l)));
                    if (typeof ALTA_VFX_HOST !== 'undefined' && (actionType === 'skill' || actionType === 'artifact' || data.isFinal3 || hasElim)) {
                        const vfxItemId = actionType === 'artifact' ? eqArt : (activeSkill ? (activeSkill.catalogId || activeSkill.id) : '');
                        ALTA_VFX_HOST.play({
                            frameId: 'alta-arena-vfx-frame',
                            guardToken: guard.token,
                            itemId: vfxItemId,
                            label: data.isFinal3 ? '🔥 FINAL 3 ARENA!' : (actionType === 'artifact' ? '🧿 ARTEFAK!' : '✨ SKILL ARENA!'),
                            color: data.isFinal3 ? '#f43f5e' : '#f5c542',
                            forceSimpleBurst: true
                        });
                    }

                    if (data.rewardSummary) {
                        const rw = data.rewardSummary;
                        const ch = worldState.player;
                        if (Number.isFinite(Number(rw.gold))) ch.gold = Math.max(0, Math.floor(Number(rw.gold)));
                        if (rw.rankTier) ch.rankTier = String(rw.rankTier).toUpperCase();
                        if (rw.rankStars !== undefined) ch.rankStars = Math.max(0, parseInt(rw.rankStars, 10) || 0);
                        if (typeof ALTA_ECOSYSTEM !== 'undefined' && typeof ALTA_ECOSYSTEM.normalizePlayerRankStars === 'function') {
                            ALTA_ECOSYSTEM.normalizePlayerRankStars(ch);
                        }
                        if (Number.isFinite(Number(rw.stateRevision))) {
                            worldState.stateRevision = Math.max(parseInt(worldState.stateRevision, 10) || 0, Math.floor(Number(rw.stateRevision)));
                        }
                        addLog(`[SURVIVAL ARENA] ${rw.playerWon ? 'MENANG' : 'TERELIMINASI'} di ${activeRoom.roomId} (${rw.starDelta >= 0 ? '+' : ''}${rw.starDelta}⭐${rw.payoutGold > 0 ? `, +${rw.payoutGold} G Escrow` : ''}).`, 'system');
                        await persistEconomyShopPurchase(`Hasil Survival Arena ${activeRoom.roomId}`);
                        showToast(rw.playerWon ? `👑 JUARA SURVIVAL ARENA! (${rw.starDelta >= 0 ? '+' : ''}${rw.starDelta}⭐)` : `🏁 Tersingkir dari Arena (${rw.starDelta}⭐).`, !rw.playerWon);
                    }
                } catch (_) {
                    showToast('Koneksi gagal saat mengirim aksi Arena.', true);
                } finally {
                    busy = false;
                    renderArena();
                    renderStatic();
                }
            }

            function leaveRoomView() {
                if (typeof ALTA_VFX_HOST !== 'undefined') ALTA_VFX_HOST.stopAll();
                activeRoom = null;
                refreshLobby(true);
            }

            function tickLocal() {
                // Sinkronisasi countdown UI bila dibutuhkan saat berada di Arena
            }

            function setSlots(v) { selectedSlots = Math.max(10, Math.min(16, parseInt(v, 10) || 12)); }
            function setFee(v) { selectedFeeGold = Math.max(0, Math.min(50000, Math.floor(Number(v) || 0))); }

            function renderArena() {
                const root = getRoot();
                if (!root) return;
                const char = (worldState && worldState.player) || {};
                const accId = (worldState && worldState.accountId) ? normalizeAltaAccountId(worldState.accountId) : '';
                if (!activeRoom) {
                    const recentHtml = lobbyRooms.slice(0, 6).map(r => {
                        const alive = Array.isArray(r.combatants) ? r.combatants.filter(c => c && !c.eliminated && c.hp > 0).length : 0;
                        const tot = Array.isArray(r.combatants) ? r.combatants.length : 0;
                        return `<div class="rounded border border-slate-800 bg-slate-950/90 px-2.5 py-2 flex items-center justify-between gap-2 text-[10px]"><div><strong class="text-amber-300">${escapeHtml(r.roomId)}</strong> • ${alive}/${tot} Hidup • Ronde ${r.round || 1}</div><span class="text-slate-400">${r.settled ? `Juara: ${escapeHtml(r.winnerName || '-')}` : 'AKTIF'}</span></div>`;
                    }).join('') || '<div class="text-[10px] text-slate-400">Belum ada catatan pertandingan Survival Arena baru-baru ini.</div>';

                    root.innerHTML = `
                        <div class="section-box rounded-lg p-3 space-y-2.5">
                            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                                <div>
                                    <div class="text-sm font-extrabold text-amber-300 tracking-wider">👑 ALTA SURVIVAL ARENA</div>
                                    <div class="text-[10px] text-slate-400">Battle Royale Hybrid (10–16 Slot • Player + Ghost + Bot AI • Badai ALTA)</div>
                                </div>
                                <button type="button" onclick="ALTA_SURVIVAL_ARENA.refreshLobby(false)" class="sys-btn px-2.5 py-1 rounded text-[10px] font-bold">🔄 Segarkan</button>
                            </div>
                            <div class="grid grid-cols-2 gap-2 text-[11px]">
                                <div>
                                    <label class="text-[10px] text-slate-400 block mb-1">Kapasitas Arena (10–16)</label>
                                    <select onchange="ALTA_SURVIVAL_ARENA.setSlots(this.value)" class="sys-input w-full rounded px-2 py-1.5 text-xs">
                                        ${[10, 12, 14, 16].map(n => `<option value="${n}" ${selectedSlots === n ? 'selected' : ''}>${n} Petarung</option>`).join('')}
                                    </select>
                                </div>
                                <div>
                                    <label class="text-[10px] text-slate-400 block mb-1">Tiket Escrow (0 G Gratis)</label>
                                    <input type="number" min="0" max="50000" value="${selectedFeeGold}" oninput="ALTA_SURVIVAL_ARENA.setFee(this.value)" class="sys-input w-full rounded px-2 py-1.5 text-xs" placeholder="0 Gold">
                                </div>
                            </div>
                            <div class="text-[10px] text-cyan-200/90 bg-slate-950/90 border border-cyan-500/30 rounded p-2 leading-snug">
                                ⚖️ <strong>Ekonomi Tertutup &amp; Rank F–S:</strong> 0 Gold dicetak melawan Bot/Ghost. Tiket Escrow masuk brankas bila kalah, dan kembali dipotong pajak bila juara. Menang memberi <strong>+2 ⭐</strong> Rank!
                            </div>
                            <button type="button" onclick="ALTA_SURVIVAL_ARENA.joinNewMatch()" ${busy ? 'disabled' : ''} class="w-full py-2.5 rounded-lg font-extrabold bg-amber-500/25 hover:bg-amber-500/40 text-amber-200 border border-amber-400 transition">
                                ${busy ? '⏳ MENYIAPKAN ARENA...' : '👑 MASUK SURVIVAL ARENA'}
                            </button>
                        </div>
                        <div class="section-box rounded-lg p-3 space-y-2">
                            <div class="text-[11px] font-bold text-cyan-300">📡 RIWAYAT LOBI TERKINI</div>
                            <div class="space-y-1.5">${recentHtml}</div>
                        </div>
                    `;
                    return;
                }

                const combatants = Array.isArray(activeRoom.combatants) ? activeRoom.combatants : [];
                const aliveList = combatants.filter(c => c && !c.eliminated && c.hp > 0);
                const actor = combatants.find(c => c && c.id === accId);
                const opp = aliveList.find(c => c.id !== accId) || null;
                const activeSkill = (char.skills || []).find(s => s && s.type === 'Aktif');
                const eqArt = (char.equip && char.equip.artifact) || '';
                const canAct = !busy && !activeRoom.settled && actor && !actor.eliminated && actor.hp > 0;
                const logs = Array.isArray(activeRoom.logs) ? activeRoom.logs.slice(-12).reverse() : [];

                root.innerHTML = `
                    <div class="section-box rounded-lg p-3 space-y-2 border-amber-400/50">
                        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                            <div>
                                <div class="text-sm font-extrabold text-amber-300">👑 ${escapeHtml(activeRoom.roomId)} • Ronde ${activeRoom.round || 1}</div>
                                <div class="text-[10px] text-slate-300">Hidup: <strong class="text-emerald-300">${aliveList.length}/${combatants.length}</strong> • Pot Escrow: <strong class="text-amber-200">🪙 ${formatNumber(activeRoom.escrowGold || 0)}</strong></div>
                            </div>
                            <span class="arena-zone-pill">🌪️ Zona Aman ${activeRoom.safeZoneRadiusPct ?? 100}% • Badai ${activeRoom.stormDamagePct ?? 0}%</span>
                        </div>

                        ${actor ? `
                        <div class="rounded-lg bg-slate-950/90 border border-cyan-500/40 p-2.5 space-y-1">
                            <div class="flex items-center justify-between gap-2">
                                <span class="font-bold text-cyan-200">${escapeHtml(actor.name)} <span class="text-[10px] text-amber-300">[Rank ${escapeHtml(actor.rankTier || 'F')}]</span></span>
                                <span class="text-[10px] ${actor.eliminated ? 'text-rose-400 font-bold' : 'text-emerald-300 font-bold'}">${actor.eliminated ? '💀 GUGUR' : `HP ${actor.hp}/${actor.maxHp} • MP ${actor.mp}/${actor.maxMp} • Kill ${actor.kills || 0}`}</span>
                            </div>
                            <div class="w-full h-2 bg-slate-900 rounded-full overflow-hidden"><div class="h-full bg-emerald-500" style="width:${Math.max(0, Math.min(100, (actor.hp / Math.max(1, actor.maxHp)) * 100))}%"></div></div>
                        </div>` : ''}

                        ${opp ? `
                        <div class="rounded-lg bg-slate-950/90 border border-rose-500/40 p-2.5 space-y-1">
                            <div class="flex items-center justify-between gap-2">
                                <span class="font-bold text-rose-200">🎯 Target: ${escapeHtml(opp.name)} <span class="text-[10px] text-amber-300">[Rank ${escapeHtml(opp.rankTier || 'F')}]</span></span>
                                <span class="text-[10px] text-rose-300 font-bold">HP ${opp.hp}/${opp.maxHp}</span>
                            </div>
                            <div class="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden"><div class="h-full bg-rose-500" style="width:${Math.max(0, Math.min(100, (opp.hp / Math.max(1, opp.maxHp)) * 100))}%"></div></div>
                        </div>` : ''}

                        ${activeRoom.settled ? `
                            <div class="rounded-lg bg-amber-950/75 border border-amber-400 p-3 text-center space-y-2">
                                <div class="font-extrabold text-amber-200 text-sm">🏆 SURVIVOR TERAKHIR: ${escapeHtml(activeRoom.winnerName || '-')}</div>
                                <button type="button" onclick="ALTA_SURVIVAL_ARENA.leaveRoomView()" class="sys-btn px-4 py-2 rounded font-bold text-cyan-200">Kembali ke Lobi Survival</button>
                            </div>
                        ` : `
                            <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                                <button type="button" onclick="ALTA_SURVIVAL_ARENA.sendAction('attack')" ${canAct ? '' : 'disabled'} class="sys-btn py-2 rounded font-bold">⚔️ Serang</button>
                                <button type="button" onclick="ALTA_SURVIVAL_ARENA.sendAction('skill')" ${canAct && activeSkill && actor.mp >= 25 ? '' : 'disabled'} class="sys-btn py-2 rounded font-bold text-amber-200">✨ Skill (25 MP)</button>
                                <button type="button" onclick="ALTA_SURVIVAL_ARENA.sendAction('artifact')" ${canAct && eqArt && actor.mp >= 35 ? '' : 'disabled'} class="sys-btn py-2 rounded font-bold text-purple-200">🧿 Artefak (35 MP)</button>
                                <button type="button" onclick="ALTA_SURVIVAL_ARENA.sendAction('defend')" ${canAct ? '' : 'disabled'} class="sys-btn py-2 rounded font-bold text-emerald-200">🛡️ Zona Aman</button>
                            </div>
                        `}
                    </div>

                    <div class="section-box rounded-lg p-2.5 space-y-1.5">
                        <div class="flex items-center justify-between">
                            <span class="text-[11px] font-bold text-cyan-300">📜 LOG DUEL &amp; BADAI ALTA</span>
                            ${!activeRoom.settled ? `<button type="button" onclick="ALTA_SURVIVAL_ARENA.leaveRoomView()" class="text-[10px] text-slate-400 underline">Keluar Lobi</button>` : ''}
                        </div>
                        <div class="bg-slate-950/90 border border-slate-800 rounded p-2 max-h-32 overflow-y-auto space-y-1 text-[10px] text-slate-200">
                            ${logs.map(l => `<div>${escapeHtml(l)}</div>`).join('')}
                        </div>
                    </div>

                    <div class="section-box rounded-lg p-2.5 space-y-1.5">
                        <div class="text-[11px] font-bold text-amber-300">👥 DAFTAR PETARUNG (${aliveList.length}/${combatants.length})</div>
                        <div class="grid grid-cols-2 gap-1.5 max-h-40 overflow-y-auto">
                            ${combatants.map(c => `
                                <div class="rounded border ${c.eliminated ? 'border-slate-800/60 bg-slate-950/40 opacity-50' : (c.id === accId ? 'border-cyan-400/70 bg-cyan-950/30' : 'border-slate-800 bg-slate-950/85')} px-2 py-1 text-[10px]">
                                    <div class="truncate font-bold ${c.eliminated ? 'line-through text-slate-500' : 'text-white'}">${escapeHtml(c.name)}</div>
                                    <div class="text-[9px] text-slate-400">Rank ${escapeHtml(c.rankTier || 'F')} • ${c.eliminated ? 'GUGUR' : `HP ${c.hp}/${c.maxHp}`}</div>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                `;
            }

            function initArena() {
                renderArena();
                if (!activeRoom) refreshLobby(true);
            }

            return { initArena, refreshLobby, joinNewMatch, sendAction, leaveRoomView, tickLocal, setSlots, setFee, isActive };
        })();
        window.ALTA_SURVIVAL_ARENA = ALTA_SURVIVAL_ARENA;

        /* ==========================================================================
           FASE 4C: PUNISHMENT UI SYNC + ALTA_3D ENGINE (THREE.JS 0.170.0)
           ========================================================================== */
        function syncPunishmentBannerUI() {
            const banner = document.getElementById('alta-punishment-banner');
            const titleEl = document.getElementById('alta-punishment-banner-title');
            const subEl = document.getElementById('alta-punishment-banner-sub');
            if (!banner || !worldState) return;
            const now = Date.now();
            const isSusp = Number(worldState.suspendedUntil || 0) > now;
            const activeEffs = (Array.isArray(worldState.adminDebuffs) ? worldState.adminDebuffs : []).filter(e => e && (!e.expiresAt || Number(e.expiresAt) > now));
            if (!isSusp && activeEffs.length === 0) {
                banner.classList.add('hidden');
                return;
            }
            banner.classList.remove('hidden');
            const parts = [];
            if (isSusp) {
                const untilTxt = (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.formatWitaDateTime)
                    ? ALTA_ECOSYSTEM.formatWitaDateTime(worldState.suspendedUntil)
                    : new Date(worldState.suspendedUntil).toLocaleString();
                parts.push(`⛔ Ditangguhkan s/d ${untilTxt}`);
            }
            if (activeEffs.length > 0) {
                parts.push(activeEffs.map(e => `${e.kind === 'buff' ? '🟢' : '🔻'} ${String(e.stat || 'all').toUpperCase()} ${e.kind === 'buff' ? '+' : '-'}${e.pct}%`).join(' • '));
            }
            if (titleEl) titleEl.textContent = isSusp ? '⛔ PENANGGUHAN & SANKSI ADMIN AKTIF' : '⚖️ EFEK PENALTI / BUFF ADMIN AKTIF';
            if (subEl) subEl.textContent = parts.join(' | ');
        }

        function openPunishmentNoticeModal() {
            const modal = document.getElementById('modal-punishment-notice');
            if (!modal || !worldState || !worldState.lastPunishmentNotice) return;
            const n = worldState.lastPunishmentNotice;
            const titleEl = document.getElementById('punish-modal-title');
            const metaEl = document.getElementById('punish-modal-meta');
            const sumEl = document.getElementById('punish-modal-summary');
            const reasonEl = document.getElementById('punish-modal-reason');
            const isPardon = n.type === 'pardon';
            if (titleEl) titleEl.textContent = isPardon ? '🕊️ PEMUTIHAN / UNDO SANKSI ADMIN' : '⚖️ PUTUSAN HUKUMAN ADMIN';
            const atTxt = n.atWita || ((typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.formatWitaDateTime) ? ALTA_ECOSYSTEM.formatWitaDateTime(n.at || Date.now()) : '-');
            if (metaEl) metaEl.textContent = `Kasus: ${n.caseId || '-'} • ${atTxt}`;
            if (sumEl) {
                const lines = Array.isArray(n.summaryLines) && n.summaryLines.length > 0 ? n.summaryLines : ['Status akun telah diperbarui oleh Admin.'];
                sumEl.innerHTML = lines.map(l => `<div>• ${escapeHtml(String(l))}</div>`).join('');
            }
            if (reasonEl) reasonEl.textContent = `Alasan: ${n.reason || '-'}`;
            modal.classList.remove('hidden');
        }

        const ALTA_3D = (() => {
            const GFX_MODE_KEY = 'ALTA_GFX_MODE';
            const THREE_CDN = 'https://cdn.jsdelivr.net/npm/three@0.170.0';
            let gfxMode = (() => {
                try {
                    const saved = localStorage.getItem(GFX_MODE_KEY);
                    if (saved === 'full' || saved === 'eco' || saved === '2d') return saved;
                } catch (_) {}
                const lowCores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4);
                const smallScreen = (typeof window !== 'undefined' && window.innerWidth < 640);
                return (lowCores || smallScreen) ? 'eco' : 'full';
            })();
            let collapsed = { hub: false, arena: false };
            let threePromise = null;
            let THREE = null;
            let RoomEnvironmentCls = null;
            let OrbitControlsCls = null;
            let GLTFLoaderCls = null;
            let renderer = null;
            let pmremTarget = null;
            let scene = null;
            let camera = null;
            let controls = null;
            let raycaster = null;
            let activeMount = 'none';
            let rafId = 0;
            let lastFrameMs = 0;
            let hubGroup = null;
            let arenaGroup = null;
            let clickables = [];
            let animatedNodes = [];
            let currentArenaSignature = '';
            let hitFlashUntil = 0;
            let hitFlashTarget = 'enemy';
            let pointerDownPos = { x: 0, y: 0 };
            let iconCache = new Map();
            let bakerCanvas = null;

            const ELEMENT_COLORS = {
                Api: 0xff5a2a, Air: 0x38bdf8, Petir: 0xfacc15, Es: 0x67e8f9,
                Tanah: 0xb45309, Angin: 0x34d399, Cahaya: 0xfef08a, Kegelapan: 0xa855f7
            };

            function getThree() {
                if (THREE) return Promise.resolve({ THREE, RoomEnvironmentCls, OrbitControlsCls, GLTFLoaderCls });
                if (threePromise) return threePromise;
                threePromise = Promise.all([
                    import(`${THREE_CDN}/build/three.module.js`),
                    import(`${THREE_CDN}/examples/jsm/environments/RoomEnvironment.js`),
                    import(`${THREE_CDN}/examples/jsm/controls/OrbitControls.js`),
                    import(`${THREE_CDN}/examples/jsm/loaders/GLTFLoader.js`)
                ]).then(([tMod, envMod, ctrlMod, gltfMod]) => {
                    THREE = tMod;
                    RoomEnvironmentCls = envMod.RoomEnvironment;
                    OrbitControlsCls = ctrlMod.OrbitControls;
                    GLTFLoaderCls = gltfMod.GLTFLoader;
                    return { THREE, RoomEnvironmentCls, OrbitControlsCls, GLTFLoaderCls };
                }).catch(err => {
                    threePromise = null;
                    setGraphicsMode('2d', true);
                    throw err;
                });
                return threePromise;
            }

            function disposeObject(obj) {
                if (!obj) return;
                obj.traverse(ch => {
                    if (ch.geometry) ch.geometry.dispose();
                    if (ch.material) {
                        const mats = Array.isArray(ch.material) ? ch.material : [ch.material];
                        mats.forEach(m => {
                            if (!m) return;
                            ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap'].forEach(k => {
                                if (m[k] && typeof m[k].dispose === 'function') m[k].dispose();
                            });
                            m.dispose();
                        });
                    }
                });
            }

            function validateGlbClientUrl(urlStr) {
                const raw = String(urlStr || '').trim();
                if (!raw) return false;
                try {
                    const u = new URL(raw);
                    if (u.protocol !== 'https:') return false;
                    if (!/\.glb($|\?)/i.test(u.pathname + u.search)) return false;
                    const eco = typeof ALTA_ECOSYSTEM !== 'undefined' ? ALTA_ECOSYSTEM.getEcosystem() : null;
                    const hosts = (eco && Array.isArray(eco.glbAllowedHosts) && eco.glbAllowedHosts.length)
                        ? eco.glbAllowedHosts
                        : ['raw.githubusercontent.com', 'cdn.jsdelivr.net'];
                    return hosts.some(h => u.hostname.toLowerCase() === String(h).toLowerCase());
                } catch (_) {
                    return false;
                }
            }

            function groundAndScale(root, targetH = 2.0) {
                if (!THREE || !root) return;
                const box = new THREE.Box3().setFromObject(root);
                const size = new THREE.Vector3();
                box.getSize(size);
                const maxDim = Math.max(size.x, size.y, size.z, 0.001);
                const s = targetH / maxDim;
                root.scale.setScalar(s);
                box.setFromObject(root);
                const center = new THREE.Vector3();
                box.getCenter(center);
                root.position.set(-center.x, -box.min.y, -center.z);
            }

            function buildHubScene() {
                if (!THREE || !scene) return;
                if (hubGroup) { scene.remove(hubGroup); disposeObject(hubGroup); hubGroup = null; }
                clickables = [];
                animatedNodes = [];
                hubGroup = new THREE.Group();

                const island = new THREE.Mesh(
                    new THREE.CylinderGeometry(5.6, 4.9, 0.45, 32),
                    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.72, metalness: 0.25 })
                );
                island.position.y = -0.225;
                island.receiveShadow = gfxMode === 'full';
                hubGroup.add(island);

                const goldTrim = new THREE.Mesh(
                    new THREE.TorusGeometry(5.55, 0.06, 12, 48),
                    new THREE.MeshStandardMaterial({ color: 0xf5c542, roughness: 0.28, metalness: 0.88 })
                );
                goldTrim.rotation.x = Math.PI / 2;
                goldTrim.position.y = 0.02;
                hubGroup.add(goldTrim);

                const landmarks = [
                    { id: 'menara:dungeon:tower', label: 'Menara 100 Lantai', pos: [0, 0, 0], color: 0x38bdf8, kind: 'tower' },
                    { id: 'menara:toko:shop', label: 'Pasar & Alkimia', pos: [-3.1, 0, 1.5], color: 0xf59e0b, kind: 'market' },
                    { id: 'menara:chars:guild', label: 'Guild ALTA', pos: [3.1, 0, 1.5], color: 0x34d399, kind: 'guild' },
                    { id: 'menara:dungeon:pvp', label: 'Arena PvP', pos: [-2.4, 0, -2.5], color: 0xf43f5e, kind: 'pvp' },
                    { id: 'quiz', label: 'Menara Kuis', pos: [2.4, 0, -2.5], color: 0xa78bfa, kind: 'quiz' }
                ];

                landmarks.forEach(lm => {
                    const g = new THREE.Group();
                    g.position.set(lm.pos[0], 0, lm.pos[2]);
                    g.userData = { targetScreen: lm.id, label: lm.label };

                    const baseDisc = new THREE.Mesh(
                        new THREE.CylinderGeometry(0.9, 1.0, 0.14, 18),
                        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6, metalness: 0.4 })
                    );
                    baseDisc.position.y = 0.07;
                    g.add(baseDisc);

                    const ring = new THREE.Mesh(
                        new THREE.TorusGeometry(0.95, 0.035, 10, 28),
                        new THREE.MeshStandardMaterial({ color: lm.color, emissive: lm.color, emissiveIntensity: 0.7, roughness: 0.25, metalness: 0.8 })
                    );
                    ring.rotation.x = Math.PI / 2;
                    ring.position.y = 0.05;
                    g.add(ring);

                    if (lm.kind === 'tower') {
                        const tier1 = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.72, 1.5, 8), new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.35 }));
                        tier1.position.y = 0.85;
                        const tier2 = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.48, 1.2, 8), new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.45 }));
                        tier2.position.y = 2.05;
                        const spire = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.8, 8), new THREE.MeshStandardMaterial({ color: 0xf5c542, roughness: 0.22, metalness: 0.9 }));
                        spire.position.y = 3.0;
                        const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), new THREE.MeshStandardMaterial({ color: lm.color, emissive: lm.color, emissiveIntensity: 1.1, roughness: 0.2, metalness: 0.7 }));
                        orb.position.y = 3.65;
                        orb.userData.spin = true;
                        g.add(tier1, tier2, spire, orb);
                        animatedNodes.push(orb);
                    } else {
                        const col = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.95, 0.85), new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.35 }));
                        col.position.y = 0.6;
                        const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.34, 0), new THREE.MeshStandardMaterial({ color: lm.color, emissive: lm.color, emissiveIntensity: 0.85, roughness: 0.22, metalness: 0.82 }));
                        cap.position.y = 1.45;
                        cap.userData.spin = true;
                        g.add(col, cap);
                        animatedNodes.push(cap);
                    }
                    g.traverse(ch => { if (ch.isMesh) ch.userData.targetScreen = lm.id; });
                    g.traverse(ch => { if (ch.isMesh) ch.userData.label = lm.label; });
                    hubGroup.add(g);
                    clickables.push(g);
                });

                scene.add(hubGroup);
                camera.position.set(0, 6.2, 8.6);
                controls.target.set(0, 1.0, 0);
                controls.minDistance = 4.5;
                controls.maxDistance = 15;
                controls.update();
            }

            async function buildArenaScene(monster) {
                if (!THREE || !scene) return;
                if (arenaGroup) { scene.remove(arenaGroup); disposeObject(arenaGroup); arenaGroup = null; }
                clickables = [];
                animatedNodes = [];
                arenaGroup = new THREE.Group();

                const floorPlate = new THREE.Mesh(
                    new THREE.CylinderGeometry(3.8, 4.1, 0.25, 28),
                    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.7, metalness: 0.3 })
                );
                floorPlate.position.y = -0.125;
                arenaGroup.add(floorPlate);

                const accentHex = ELEMENT_COLORS[(monster && monster.element) || 'Api'] || 0xf43f5e;
                const auraRing = new THREE.Mesh(
                    new THREE.TorusGeometry(1.35, 0.045, 10, 36),
                    new THREE.MeshStandardMaterial({ color: accentHex, emissive: accentHex, emissiveIntensity: 0.9, roughness: 0.25, metalness: 0.8 })
                );
                auraRing.rotation.x = Math.PI / 2;
                auraRing.position.set(1.1, 0.04, 0);
                arenaGroup.add(auraRing);

                // Hero Stand-in (Left)
                const heroRig = new THREE.Group();
                heroRig.position.set(-1.3, 0, 0.2);
                const hBody = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 1.15, 10), new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.42, metalness: 0.62 }));
                hBody.position.y = 0.58;
                const hHead = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 12), new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.38, metalness: 0.25 }));
                hHead.position.y = 1.32;
                const hBlade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.95, 0.14), new THREE.MeshStandardMaterial({ color: 0xf5c542, roughness: 0.2, metalness: 0.92 }));
                hBlade.position.set(0.36, 0.95, 0.12);
                hBlade.rotation.z = -0.35;
                heroRig.add(hBody, hHead, hBlade);
                heroRig.userData = { role: 'player' };
                arenaGroup.add(heroRig);

                // Monster Stand-in or GLB (Right)
                const enemyHost = new THREE.Group();
                enemyHost.position.set(1.1, 0, -0.1);
                enemyHost.userData = { role: 'enemy' };
                arenaGroup.add(enemyHost);

                const fCfg = (typeof getTowerFloorCfg === 'function' && monster) ? getTowerFloorCfg(monster.floor) : null;
                const glbUrl = fCfg && fCfg.monsterGlbUrl ? String(fCfg.monsterGlbUrl).trim() : '';
                const tagEl = document.getElementById('alta-3d-arena-model-tag');
                let loadedGlb = false;

                if (glbUrl && validateGlbClientUrl(glbUrl) && GLTFLoaderCls) {
                    try {
                        const headRes = await fetch(glbUrl, { method: 'HEAD' }).catch(() => null);
                        const eco = typeof ALTA_ECOSYSTEM !== 'undefined' ? ALTA_ECOSYSTEM.getEcosystem() : null;
                        const maxMb = (eco && Number(eco.glbMaxSizeMb)) || 5;
                        const cl = headRes ? Number(headRes.headers.get('content-length') || 0) : 0;
                        if (cl <= maxMb * 1024 * 1024) {
                            const gltf = await new Promise((resolve, reject) => new GLTFLoaderCls().load(glbUrl, resolve, undefined, reject));
                            if (gltf && gltf.scene) {
                                groundAndScale(gltf.scene, monster && monster.rankKey === 'boss' ? 2.4 : 1.9);
                                enemyHost.add(gltf.scene);
                                loadedGlb = true;
                                if (tagEl) tagEl.textContent = 'Model 3D (.glb)';
                            }
                        }
                    } catch (_) {}
                }

                if (!loadedGlb) {
                    if (tagEl) tagEl.textContent = monster && monster.rankKey === 'boss' ? 'Boss PBR 3D' : 'Monster PBR 3D';
                    const scale = monster && monster.rankKey === 'boss' ? 1.25 : 0.95;
                    const torso = new THREE.Mesh(new THREE.DodecahedronGeometry(0.58 * scale, 0), new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.35, metalness: 0.45 }));
                    torso.position.y = 0.88 * scale;
                    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.28 * scale, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: accentHex, emissiveIntensity: 1.2, roughness: 0.2, metalness: 0.8 }));
                    core.position.set(0, 1.52 * scale, 0);
                    core.userData.spin = true;
                    const hornL = new THREE.Mesh(new THREE.ConeGeometry(0.12 * scale, 0.48 * scale, 6), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.25, metalness: 0.85 }));
                    hornL.position.set(-0.34 * scale, 1.56 * scale, 0);
                    hornL.rotation.z = 0.45;
                    const hornR = hornL.clone();
                    hornR.position.x = 0.34 * scale;
                    hornR.rotation.z = -0.45;
                    enemyHost.add(torso, core, hornL, hornR);
                    animatedNodes.push(core);
                }
                animatedNodes.push(enemyHost, heroRig);

                scene.add(arenaGroup);
                camera.position.set(0, 2.7, 5.4);
                controls.target.set(0, 0.95, 0);
                controls.minDistance = 3.2;
                controls.maxDistance = 9.5;
                controls.update();
            }

            async function ensureEngine() {
                if (renderer) return true;
                const mods = await getThree();
                const canvas = document.createElement('canvas');
                renderer = new mods.THREE.WebGLRenderer({ canvas, antialias: gfxMode === 'full', alpha: false, powerPreference: 'high-performance' });
                const gl = renderer.getContext();
                let isSw = false;
                try {
                    const ext = gl.getExtension('WEBGL_debug_renderer_info');
                    if (ext) {
                        const rStr = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
                        isSw = /SwiftShader|llvmpipe|Software/i.test(rStr);
                    }
                } catch (_) {}
                const dpr = (gfxMode === 'eco' || isSw) ? 1 : Math.min(window.devicePixelRatio || 1, 2);
                renderer.setPixelRatio(dpr);
                renderer.toneMapping = mods.THREE.ACESFilmicToneMapping;
                renderer.toneMappingExposure = 1.08;
                renderer.outputColorSpace = mods.THREE.SRGBColorSpace;
                renderer.shadowMap.enabled = gfxMode === 'full' && !isSw;

                canvas.addEventListener('webglcontextlost', (e) => {
                    e.preventDefault();
                    setGraphicsMode('2d', true);
                }, false);

                canvas.addEventListener('pointerdown', (e) => {
                    pointerDownPos = { x: e.clientX, y: e.clientY };
                });
                canvas.addEventListener('pointerup', (e) => {
                    if (activeMount !== 'hub' || !raycaster || !camera) return;
                    const dx = e.clientX - pointerDownPos.x;
                    const dy = e.clientY - pointerDownPos.y;
                    if (Math.hypot(dx, dy) > 8) return;
                    const rect = canvas.getBoundingClientRect();
                    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
                    raycaster.setFromCamera(ndc, camera);
                    const hits = raycaster.intersectObjects(clickables, true);
                    if (hits.length > 0 && hits[0].object && hits[0].object.userData && hits[0].object.userData.targetScreen) {
                        const tgt = hits[0].object.userData.targetScreen;
                        const lbl = hits[0].object.userData.label || tgt;
                        const hint = document.getElementById('alta-3d-hub-hint');
                        if (hint) hint.textContent = `Menuju ${lbl}...`;
                        if (typeof selectScreenFromDropdown === 'function') selectScreenFromDropdown(tgt);
                    }
                });

                scene = new mods.THREE.Scene();
                scene.background = new mods.THREE.Color(0x060912);
                scene.fog = new mods.THREE.FogExp2(0x060912, 0.032);

                const pmrem = new mods.THREE.PMREMGenerator(renderer);
                pmremTarget = pmrem.fromScene(new mods.RoomEnvironmentCls(), 0.04);
                scene.environment = pmremTarget.texture;
                pmrem.dispose();

                const hemi = new mods.THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.85);
                const key = new mods.THREE.DirectionalLight(0xfffbeb, 1.8);
                key.position.set(5, 9, 6);
                const rim = new mods.THREE.DirectionalLight(0x38bdf8, 0.9);
                rim.position.set(-6, 4, -5);
                scene.add(hemi, key, rim);

                camera = new mods.THREE.PerspectiveCamera(44, 16 / 9, 0.1, 80);
                controls = new mods.OrbitControlsCls(camera, canvas);
                controls.enableDamping = true;
                controls.dampingFactor = 0.08;
                controls.maxPolarAngle = Math.PI * 0.46;
                controls.minPolarAngle = 0.25;
                raycaster = new mods.THREE.Raycaster();
                return true;
            }

            function renderLoop(nowMs) {
                if (gfxMode === '2d' || activeMount === 'none' || document.hidden || !renderer || !scene || !camera) {
                    rafId = 0;
                    return;
                }
                rafId = requestAnimationFrame(renderLoop);
                const minInterval = gfxMode === 'eco' ? 33 : 16;
                if (nowMs - lastFrameMs < minInterval) return;
                lastFrameMs = nowMs;

                const t = nowMs * 0.001;
                animatedNodes.forEach(node => {
                    if (!node) return;
                    if (node.userData && node.userData.spin) {
                        node.rotation.y = t * 1.1;
                        node.position.y += Math.sin(t * 2.2) * 0.0012;
                    }
                    if (node.userData && (node.userData.role === 'enemy' || node.userData.role === 'player')) {
                        const isHit = nowMs < hitFlashUntil && hitFlashTarget === node.userData.role;
                        node.position.x = (node.userData.role === 'enemy' ? 1.1 : -1.3) + (isHit ? Math.sin(nowMs * 0.08) * 0.12 : 0);
                    }
                });
                if (controls) controls.update();
                renderer.render(scene, camera);
            }

            async function syncMount() {
                syncModeUi();
                const inHub = appMode === 'menara' && activeTab === 'status' && charSubTab === 'status' && !collapsed.hub;
                const inArena = appMode === 'menara' && activeTab === 'dungeon' && dungeonSubTab === 'tower' && worldState && worldState.activeBattle && !worldState.activeBattle.finished && !collapsed.arena;

                const hubFallback = document.getElementById('alta-3d-hub-2d-fallback');
                const arenaFallback = document.getElementById('alta-3d-arena-2d-fallback');
                const hubStage = document.getElementById('alta-3d-hub-stage');
                const arenaStage = document.getElementById('alta-3d-arena-stage');

                if (hubStage) hubStage.classList.toggle('hidden', collapsed.hub);
                if (arenaStage) arenaStage.classList.toggle('hidden', collapsed.arena);

                if (gfxMode === '2d' || (!inHub && !inArena)) {
                    activeMount = 'none';
                    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
                    if (renderer && renderer.domElement && renderer.domElement.parentNode) {
                        renderer.domElement.parentNode.removeChild(renderer.domElement);
                    }
                    if (hubFallback) hubFallback.classList.toggle('hidden', gfxMode !== '2d');
                    if (arenaFallback) arenaFallback.classList.toggle('hidden', gfxMode !== '2d');
                    return;
                }

                if (hubFallback) hubFallback.classList.add('hidden');
                if (arenaFallback) arenaFallback.classList.add('hidden');

                try {
                    await ensureEngine();
                    if (!renderer) return;
                    const targetStage = inArena ? arenaStage : hubStage;
                    if (!targetStage) return;
                    if (renderer.domElement.parentNode !== targetStage) {
                        targetStage.insertBefore(renderer.domElement, targetStage.firstChild);
                    }
                    const w = Math.max(260, targetStage.clientWidth || 340);
                    const h = Math.max(150, targetStage.clientHeight || 200);
                    camera.aspect = w / h;
                    camera.updateProjectionMatrix();
                    renderer.setSize(w, h, false);

                    if (inArena) {
                        if (hubGroup) hubGroup.visible = false;
                        const m = worldState.activeBattle.monster;
                        const sig = `${m.floor}|${m.wave}|${m.name}|${m.element}|${m.rankKey}`;
                        if (activeMount !== 'arena' || sig !== currentArenaSignature) {
                            currentArenaSignature = sig;
                            await buildArenaScene(m);
                        }
                        if (arenaGroup) arenaGroup.visible = true;
                        activeMount = 'arena';
                    } else {
                        if (arenaGroup) arenaGroup.visible = false;
                        if (activeMount !== 'hub' || !hubGroup) buildHubScene();
                        if (hubGroup) hubGroup.visible = true;
                        activeMount = 'hub';
                    }
                    if (!rafId && !document.hidden) rafId = requestAnimationFrame(renderLoop);
                } catch (_) {
                    setGraphicsMode('2d', true);
                }
            }

            function triggerHit(role = 'enemy') {
                hitFlashTarget = role;
                hitFlashUntil = performance.now() + 260;
            }

            function syncModeUi() {
                const label = gfxMode === 'full' ? '3D Penuh' : (gfxMode === 'eco' ? '3D Hemat' : '2D Klasik');
                const bHub = document.getElementById('btn-3d-hub-mode');
                const bArena = document.getElementById('btn-3d-arena-mode');
                const bSys = document.getElementById('sys-gfx-mode-badge');
                const fEl = document.getElementById('alta-3d-hub-fps');
                if (bHub) bHub.textContent = label;
                if (bArena) bArena.textContent = label;
                if (bSys) bSys.textContent = label.toUpperCase();
                if (fEl) fEl.textContent = gfxMode === 'full' ? '60 FPS' : (gfxMode === 'eco' ? '30 FPS' : '2D');
                ['full', 'eco', '2d'].forEach(m => {
                    const btn = document.getElementById(`btn-gfx-mode-${m}`);
                    if (btn) btn.classList.toggle('border-amber-400', m === gfxMode);
                });
                const hTog = document.getElementById('btn-3d-hub-toggle');
                const aTog = document.getElementById('btn-3d-arena-toggle');
                if (hTog) hTog.textContent = collapsed.hub ? 'Tampilkan' : 'Sembunyikan';
                if (aTog) aTog.textContent = collapsed.arena ? 'Tampilkan' : 'Tutup';
            }

            function setGraphicsMode(mode, silent = false) {
                if (mode !== 'full' && mode !== 'eco' && mode !== '2d') return;
                gfxMode = mode;
                try { localStorage.setItem(GFX_MODE_KEY, mode); } catch (_) {}
                if (renderer) {
                    renderer.setPixelRatio(mode === 'eco' ? 1 : Math.min(window.devicePixelRatio || 1, 2));
                    renderer.shadowMap.enabled = mode === 'full';
                }
                syncMount();
                if (!silent && typeof showToast === 'function') {
                    const msg = mode === 'full' ? '🌐 Mode 3D Penuh aktif!' : (mode === 'eco' ? '⚡ Mode 3D Hemat (30 FPS) aktif.' : '🖼️ Mode 2D Klasik aktif (WebGL nonaktif).');
                    showToast(msg);
                }
            }

            function cycleGraphicsMode() {
                const next = gfxMode === 'full' ? 'eco' : (gfxMode === 'eco' ? '2d' : 'full');
                setGraphicsMode(next);
            }

            function toggleCollapse(which) {
                collapsed[which] = !collapsed[which];
                syncMount();
            }

            function getItemThumb(itemId, colorHex = '#f5c542', glyph = '✦') {
                const key = `${itemId}|${colorHex}|${glyph}`;
                if (iconCache.has(key)) return iconCache.get(key);
                if (!bakerCanvas && typeof document !== 'undefined') {
                    bakerCanvas = document.createElement('canvas');
                    bakerCanvas.width = 64;
                    bakerCanvas.height = 64;
                }
                if (!bakerCanvas) return '';
                const ctx = bakerCanvas.getContext('2d');
                if (!ctx) return '';
                ctx.clearRect(0, 0, 64, 64);
                const grad = ctx.createRadialGradient(32, 24, 4, 32, 32, 30);
                grad.addColorStop(0, colorHex);
                grad.addColorStop(1, '#090d16');
                ctx.fillStyle = grad;
                ctx.fillRect(0, 0, 64, 64);
                ctx.strokeStyle = colorHex;
                ctx.lineWidth = 2;
                ctx.strokeRect(2, 2, 60, 60);
                ctx.font = 'bold 28px sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillStyle = '#ffffff';
                ctx.fillText(String(glyph || '✦').slice(0, 2), 32, 33);
                const url = bakerCanvas.toDataURL('image/png');
                if (iconCache.size < 120) iconCache.set(key, url);
                return url;
            }

            return {
                syncMount,
                syncModeUi,
                setGraphicsMode,
                cycleGraphicsMode,
                toggleCollapse,
                triggerHit,
                getItemThumb,
                getMode: () => gfxMode
            };
        })();
        window.ALTA_3D = ALTA_3D;

        const ALTA_CHAIN_PUBLIC_SUMMARY = Object.freeze({
            version: 'v17',
            mode: 'ZERO_LEAK_SEALED',
            label: 'ALTA-Chain v17 Terenkripsi (AES-256-GCM + HMAC)',
            integrityStatus: 'AKTIF'
        });
        if (typeof window !== 'undefined') window.ALTA_CHAIN_PUBLIC_SUMMARY = ALTA_CHAIN_PUBLIC_SUMMARY;

        let deferredPwaPrompt = null;
        if (typeof window !== 'undefined') {
            window.addEventListener('beforeinstallprompt', (e) => {
                e.preventDefault();
                deferredPwaPrompt = e;
                const badge = document.getElementById('sys-pwa-badge');
                const st = document.getElementById('pwa-install-status');
                if (badge) badge.textContent = 'SIAP PASANG';
                if (st) st.textContent = 'Ketuk tombol di bawah untuk memasang SISTEM ALTA ke layar utama.';
            });
            window.addEventListener('appinstalled', () => {
                deferredPwaPrompt = null;
                const badge = document.getElementById('sys-pwa-badge');
                const st = document.getElementById('pwa-install-status');
                if (badge) badge.textContent = 'TERPASANG';
                if (st) st.textContent = 'Aplikasi SISTEM ALTA sudah terpasang di perangkat Anda.';
            });
        }

        async function triggerAltaPwaInstall() {
            const st = document.getElementById('pwa-install-status');
            if (deferredPwaPrompt && typeof deferredPwaPrompt.prompt === 'function') {
                deferredPwaPrompt.prompt();
                const choice = await deferredPwaPrompt.userChoice.catch(() => null);
                deferredPwaPrompt = null;
                if (choice && choice.outcome === 'accepted') {
                    showToast('📱 SISTEM ALTA sedang dipasang ke layar utama...');
                    return true;
                }
            }
            if (st) st.textContent = 'Gunakan menu browser ("Tambahkan ke Layar Utama" / "Install App") untuk memasang SISTEM ALTA.';
            showToast('Gunakan menu "Install App / Tambah ke Layar Utama" di browser Anda.');
            return false;
        }
        if (typeof window !== 'undefined') window.triggerAltaPwaInstall = triggerAltaPwaInstall;

        const ALTA_VERSION_SYNC = (() => {
            const LOCAL_VER = typeof UI_VERSION_CODE !== 'undefined' ? UI_VERSION_CODE : '2.13.0';
            let waitingWorker = null;
            let remoteVersion = '';
            let lastCheckAt = 0;

            function showBanner(ver) {
                const raw = String(ver == null ? '' : ver).trim();
                const banner = document.getElementById('alta-ui-update-banner');
                if (!raw || raw === '-' || !/^v?\d+\.\d+\.\d+/.test(raw)) {
                    remoteVersion = '';
                    if (banner) banner.classList.add('hidden');
                    return;
                }
                remoteVersion = raw;
                const verEl = document.getElementById('alta-ui-remote-ver');
                if (verEl) verEl.textContent = remoteVersion;
                if (banner) banner.classList.remove('hidden');
            }

            async function checkUiVersion(force = false) {
                const now = Date.now();
                if (!force && (now - lastCheckAt) < 30000) return false;
                if (typeof window === 'undefined' || window.location.protocol === 'file:') return false;
                lastCheckAt = now;
                try {
                    const res = await fetch(`./ui-version.json?t=${now}`, { cache: 'no-store' });
                    if (!res.ok) return false;
                    const data = await res.json().catch(() => null);
                    const rVerRaw = data && data.version ? String(data.version).trim() : '';
                    const rVerNorm = rVerRaw.replace(/^v+/i, '').trim();
                    if (!rVerNorm || rVerNorm === '-' || !/^\d+\.\d+\.\d+/.test(rVerNorm)) return false;
                    const label = 'v' + rVerNorm;
                    window.__ALTA_UI_VERSION_LABEL = label;
                    setText('ui-build-version-top', label);
                    setText('ui-build-version', label);
                    setText('sys-save-version-badge', label);
                    setText('modal-update-ver-label', label);
                    if (rVerNorm !== LOCAL_VER.replace(/^v+/i, '').trim()) {
                        showBanner('v' + rVerNorm);
                        return true;
                    }
                } catch (_) {}
                return false;
            }

            function bindSwUpdates(reg) {
                if (!reg) return;
                if (reg.waiting) {
                    waitingWorker = reg.waiting;
                    if (remoteVersion) showBanner(remoteVersion);
                }
                reg.addEventListener('updatefound', () => {
                    const nw = reg.installing;
                    if (!nw) return;
                    nw.addEventListener('statechange', () => {
                        if (nw.state === 'installed' && navigator.serviceWorker.controller) {
                            waitingWorker = nw;
                            if (remoteVersion) showBanner(remoteVersion);
                        }
                    });
                });
            }

            function applyUpdateNow() {
                try { flushSave({ beforeUnload: true }); } catch (_) {}
                if (waitingWorker) {
                    try { waitingWorker.postMessage({ type: 'SKIP_WAITING' }); } catch (_) {}
                }
                setTimeout(() => { window.location.reload(); }, 180);
            }

            return { checkUiVersion, bindSwUpdates, applyUpdateNow };
        })();
        window.ALTA_VERSION_SYNC = ALTA_VERSION_SYNC;

        window.addEventListener('DOMContentLoaded', () => {
            isStateReady = false;
            unloadFlushDone = false;
            try {
                if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
            } catch (e) {}
            try {
                if ('serviceWorker' in navigator && window.location && window.location.protocol !== 'file:') {
                    navigator.serviceWorker.addEventListener('controllerchange', () => {
                        if (window.__altaSwReloading) return;
                        window.__altaSwReloading = true;
                        window.location.reload();
                    });
                    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(reg => {
                        ALTA_VERSION_SYNC.bindSwUpdates(reg);
                        try { reg.update(); } catch (_) {}
                    }).catch(() => {});
                }
            } catch (e) {}
            ALTA_VERSION_SYNC.checkUiVersion(true);
            try { if (typeof ALTA_VFX_HOST !== 'undefined') ALTA_VFX_HOST.syncLiteModeUi(); } catch (_) {}
            try {
                if (typeof BroadcastChannel !== 'undefined' && !window.__altaRealtimeSyncListening) {
                    window.__altaRealtimeSyncListening = true;
                    const bc = new BroadcastChannel('alta_realtime_sync_v1');
                    bc.onmessage = (ev) => {
                        const msg = ev && ev.data;
                        if (!msg || typeof msg !== 'object') return;
                        if (msg.type === 'CATALOG_UPDATED' || msg.type === 'CATALOG_EMPTIED') {
                            if (typeof ALTA_KV_CATALOG !== 'undefined') {
                                ALTA_KV_CATALOG.syncCatalogFromKv({ skipAutoImport: true, force: true }).then(() => {
                                    if (activeTab === 'toko') renderTokoView();
                                    renderStatic();
                                }).catch(() => {});
                            }
                            if (typeof ALTA_ECOSYSTEM !== 'undefined') {
                                ALTA_ECOSYSTEM.clearStaleShopCache();
                                ALTA_ECOSYSTEM.fetchEcosystem(true).catch(() => {});
                                ALTA_ECOSYSTEM.fetchEconomyStatus().catch(() => {});
                            }
                        } else if (msg.type === 'QUIZ_UPDATED' || msg.type === 'ECOSYSTEM_UPDATED') {
                            if (typeof ALTA_ECOSYSTEM !== 'undefined') {
                                ALTA_ECOSYSTEM.fetchEcosystem(true).then(() => renderStatic()).catch(() => {});
                            }
                        }
                    };
                }
            } catch (e) {}
            try {
                if (typeof ALTA_CUSTOMIZATION !== 'undefined') ALTA_CUSTOMIZATION.initOnBoot();
                if (!window.__altaCustFocusBound) {
                    window.__altaCustFocusBound = true;
                    window.addEventListener('focus', () => {
                        if (typeof ALTA_CUSTOMIZATION !== 'undefined') ALTA_CUSTOMIZATION.fetchLive({ reason: 'focus' });
                    });
                    document.addEventListener('visibilitychange', () => {
                        if (!document.hidden && typeof ALTA_CUSTOMIZATION !== 'undefined') ALTA_CUSTOMIZATION.fetchLive({ reason: 'focus' });
                    });
                }
            } catch (e) {}

            const initialSavedScreen = readSavedScreenToken();
            loadState();
            setCharSubTab('status');
            setDungeonSubTab('tower');
            setMarketSubTab('shop');
            setSystemSubTab('guild');
            restoreSavedScreenOnBoot(initialSavedScreen);
            syncPunishmentBannerUI();
            renderStatic();
            syncEventNotifDot();
            syncAudioUI();
            renderCheckpointStatus();
            maybeShowSeasonRecapModal();
            if (typeof ALTA_KV_CATALOG !== 'undefined') ALTA_KV_CATALOG.syncPotionButtonsUI();
            if (typeof ALTA_SOCIAL_CONFIG !== 'undefined') ALTA_SOCIAL_CONFIG.init();
            if (typeof ALTA_GDRIVE_SYNC !== 'undefined') ALTA_GDRIVE_SYNC.init();

            const bootReadyChain = (typeof ALTA_VAULT !== 'undefined')
                ? ALTA_VAULT.verifyBootState(preBootLoadedRaw, { hadCandidate: preBootHadCandidate })
                    .then(() => hydrateFromIndexedDB())
                    .then(() => ensureAccountIdInitialized())
                : hydrateFromIndexedDB()
                    .then(() => ensureAccountIdInitialized());

            clearDeprecatedCouponStorage();
            bootReadyChain
                .then(async () => {
                    isStateReady = true;
                    if (typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.initOnBoot === 'function') {
                        await ALTA_CLOUD_KEY.initOnBoot();
                    }
                    if (typeof ALTA_SOCIAL_CONFIG !== 'undefined') {
                        ALTA_SOCIAL_CONFIG.checkBanStatus();
                    }
                    if (typeof window !== 'undefined' && window.AltaSocial && typeof window.AltaSocial.init === 'function') {
                        window.AltaSocial.init();
                    }
                    if (typeof ALTA_CUSTOM_MUSIC !== 'undefined') {
                        ALTA_CUSTOM_MUSIC.syncVisibility();
                    }
                    if (typeof ALTA_UNIQUE_TICKETS !== 'undefined') {
                        ALTA_UNIQUE_TICKETS.refresh({ force: true });
                    }
                    if (typeof ALTA_ECOSYSTEM !== 'undefined') {
                        ALTA_ECOSYSTEM.initOnBoot();
                        ALTA_ECOSYSTEM.renderRankBadges();
                        if (worldState && worldState.cheatFlagged) {
                            ALTA_ECOSYSTEM.triggerAntiCheatLock('Terdeteksi manipulasi integritas pada save.');
                        }
                    }
                    if (typeof ALTA_USER_GUARD !== 'undefined') ALTA_USER_GUARD.checkNow('boot');
                    return typeof ALTA_KV_CATALOG !== 'undefined' ? ALTA_KV_CATALOG.initAndSync() : null;
                })
                .catch(() => {
                    isStateReady = Boolean(worldState && worldState.player && (typeof ALTA_VAULT === 'undefined' || ALTA_VAULT.isBootVerified()));
                });

            if (typeof document !== 'undefined' && typeof ALTA_SFX !== 'undefined') {
                const unlockOnce = () => { ALTA_SFX.unlockGesture(); };
                document.addEventListener('pointerdown', unlockOnce, { once: true, passive: true });
                document.addEventListener('keydown', unlockOnce, { once: true, passive: true });
            }

            // Detak 250ms presisi agar hitung mundur 35s HP & 0.40/s MP mulus di semua browser
            setInterval(runRealtimeTick, 250);
            setInterval(() => {
                if (typeof document !== 'undefined' && document.hidden) return;
                ALTA_VERSION_SYNC.checkUiVersion(false);
            }, 300000);

            // Sinkronisasi instan saat tab/layar ponsel dibuka kembali
            document.addEventListener('visibilitychange', () => {
                if (document.hidden) {
                    if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.cleanupAudio('visibility_hidden');
                    flushSave();
                    if (window.ALTA_3D && typeof window.ALTA_3D.syncMount === 'function') window.ALTA_3D.syncMount();
                    if (isStateReady && typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.flushIfDirty === 'function') {
                        ALTA_CLOUD_KEY.flushIfDirty();
                    }
                } else {
                    unloadFlushDone = false;
                    runRealtimeTick();
                    ALTA_VERSION_SYNC.checkUiVersion(false);
                    if (window.ALTA_3D && typeof window.ALTA_3D.syncMount === 'function') window.ALTA_3D.syncMount();
                    if (typeof ALTA_USER_GUARD !== 'undefined') ALTA_USER_GUARD.checkNow('visibility');
                    if (typeof ALTA_SOCIAL_CONFIG !== 'undefined') {
                        ALTA_SOCIAL_CONFIG.syncConfig({ minIntervalMs: 6000 });
                    }
                    if (isStateReady && typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.checkCloudRestoreAndStatus === 'function') {
                        ALTA_CLOUD_KEY.checkCloudRestoreAndStatus();
                    }
                    if (isStateReady && typeof ALTA_UNIQUE_TICKETS !== 'undefined') {
                        ALTA_UNIQUE_TICKETS.refresh({ minIntervalMs: 5000 });
                    }
                    if (isStateReady && typeof ALTA_ECOSYSTEM !== 'undefined') {
                        ALTA_ECOSYSTEM.fetchEcosystem(false);
                        ALTA_ECOSYSTEM.fetchEconomyStatus();
                        ALTA_ECOSYSTEM.fetchOnlineCount();
                        ALTA_ECOSYSTEM.syncPendingVitalSpClaims();
                    }
                    if (isStateReady && typeof ALTA_KV_CATALOG !== 'undefined') {
                        ALTA_KV_CATALOG.syncCatalogFromKv({ skipAutoImport: true, minIntervalMs: 8000 });
                    }
                }
            });
            window.addEventListener('focus', () => {
                runRealtimeTick();
                ALTA_VERSION_SYNC.checkUiVersion(false);
                if (typeof ALTA_SOCIAL_CONFIG !== 'undefined') {
                    ALTA_SOCIAL_CONFIG.syncConfig({ minIntervalMs: 6000 });
                }
                if (isStateReady && typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.checkCloudRestoreAndStatus === 'function') {
                    ALTA_CLOUD_KEY.checkCloudRestoreAndStatus();
                }
                if (isStateReady && typeof ALTA_UNIQUE_TICKETS !== 'undefined') {
                    ALTA_UNIQUE_TICKETS.refresh({ minIntervalMs: 5000 });
                }
                if (isStateReady && typeof ALTA_ECOSYSTEM !== 'undefined') {
                    ALTA_ECOSYSTEM.fetchEcosystem(false);
                    ALTA_ECOSYSTEM.fetchEconomyStatus();
                    ALTA_ECOSYSTEM.fetchOnlineCount();
                    ALTA_ECOSYSTEM.syncPendingVitalSpClaims();
                }
                if (isStateReady && typeof ALTA_KV_CATALOG !== 'undefined') {
                    ALTA_KV_CATALOG.syncCatalogFromKv({ skipAutoImport: true, minIntervalMs: 8000 });
                }
            });
            window.addEventListener('pageshow', () => { unloadFlushDone = false; });
            window.addEventListener('pagehide', () => {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.cleanupAudio('pagehide');
                flushSave({ beforeUnload: true });
            });
            window.addEventListener('beforeunload', () => {
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.cleanupAudio('beforeunload');
                flushSave({ beforeUnload: true });
            });
        });
