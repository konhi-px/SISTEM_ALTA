/* ==========================================================================
   ADMIN CONTROLLER — "🎤 Ruang Wawancara & HRD" (sec-interview)
   Menggunakan adminWorkerFetch (sesi 3-lapis webauthn_es256) & render aman.
   ========================================================================== */
(function (global) {
    'use strict';

    const SYNC_CHANNEL = 'alta_config_sync';
    let cachedInt = { liveVersion: 1, baseline: null, live: null, merged: null };

    function $(id) { return document.getElementById(id); }

    function clearEl(el) {
        while (el && el.firstChild) el.removeChild(el.firstChild);
    }

    function mk(tag, cls, text) {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text !== undefined && text !== null) node.textContent = String(text);
        return node;
    }

    function broadcastInterviewSync(type, liveVersion) {
        try {
            if (typeof BroadcastChannel === 'function') {
                const ch = new BroadcastChannel(SYNC_CHANNEL);
                ch.postMessage({ type: type || 'INTERVIEW_CONFIG_UPDATED', liveVersion: Number(liveVersion) || 1, source: 'admin', ts: Date.now() });
                ch.close();
            }
        } catch (_) {}
    }

    function getMerged() {
        return (cachedInt && cachedInt.merged) || {
            schemaVersion: 1,
            configVersion: 1,
            liveVersion: 1,
            enabled: true,
            maintenanceMessage: '',
            modes: { soloApplicant: true, soloHrd: true, passAndPlay: true, duelAi: true, onlineRoom: false },
            aiMode: 'smart_local',
            roastLevel: 'komedi',
            persona: { hrdName: 'HRD ALTA', department: 'DIVISI REKRUTMEN ALTA', defaultMood: 'judes' },
            timers: { hrdTurnSeconds: 25, submitCooldownSeconds: 3 },
            economy: { entryFeeGold: 0, rewardAcceptedGold: 0, rewardInternGold: 0, rewardSourceWallet: 'vault', dailyRewardLimit: 3 },
            audio: { ttsEnabledDefault: true },
            blockedWords: [],
            titles: [],
            roastRules: [],
            rainQuotes: [],
            chaosEvents: [],
            activeChaosEvent: null
        };
    }

    function fillFormFromConfig() {
        const cfg = getMerged();
        const verPill = $('int-live-ver-pill');
        if (verPill) verPill.textContent = `vLive ${cachedInt.liveVersion || 1}`;

        if ($('int-enabled')) $('int-enabled').checked = cfg.enabled !== false;
        if ($('int-maint-msg')) $('int-maint-msg').value = cfg.maintenanceMessage || '';

        const m = cfg.modes || {};
        if ($('int-mode-solo-app')) $('int-mode-solo-app').checked = m.soloApplicant !== false;
        if ($('int-mode-solo-hrd')) $('int-mode-solo-hrd').checked = m.soloHrd !== false;
        if ($('int-mode-pass')) $('int-mode-pass').checked = m.passAndPlay !== false;
        if ($('int-mode-duel')) $('int-mode-duel').checked = m.duelAi !== false;
        if ($('int-mode-online')) $('int-mode-online').checked = Boolean(m.onlineRoom);

        const p = cfg.persona || {};
        if ($('int-hrd-name')) $('int-hrd-name').value = p.hrdName || 'HRD ALTA';
        if ($('int-hrd-dept')) $('int-hrd-dept').value = p.department || 'DIVISI REKRUTMEN ALTA';
        if ($('int-hrd-mood')) $('int-hrd-mood').value = p.defaultMood || 'judes';
        if ($('int-ai-mode')) $('int-ai-mode').value = cfg.aiMode === 'hybrid_llm' ? 'hybrid_llm' : 'smart_local';
        if ($('int-roast-level')) $('int-roast-level').value = ['santai', 'komedi', 'pedas'].includes(cfg.roastLevel) ? cfg.roastLevel : 'komedi';

        const tm = cfg.timers || {};
        if ($('int-turn-sec')) $('int-turn-sec').value = Number(tm.hrdTurnSeconds) || 25;
        if ($('int-cooldown-sec')) $('int-cooldown-sec').value = Number(tm.submitCooldownSeconds) || 3;
        if ($('int-tts-default')) $('int-tts-default').checked = !(cfg.audio && cfg.audio.ttsEnabledDefault === false);

        const ec = cfg.economy || {};
        if ($('int-fee-gold')) $('int-fee-gold').value = Number(ec.entryFeeGold) || 0;
        if ($('int-rew-acc')) $('int-rew-acc').value = Number(ec.rewardAcceptedGold) || 0;
        if ($('int-rew-int')) $('int-rew-int').value = Number(ec.rewardInternGold) || 0;
        if ($('int-rew-wallet')) $('int-rew-wallet').value = ec.rewardSourceWallet || 'vault';
        if ($('int-daily-limit')) $('int-daily-limit').value = Number(ec.dailyRewardLimit ?? 3);

        if ($('int-blocked-words')) {
            $('int-blocked-words').value = Array.isArray(cfg.blockedWords) ? cfg.blockedWords.join(', ') : '';
        }

        renderActiveChaosStatus();
        renderTitlesCrudList();
        renderRoastCrudList();
        renderStatsAndReports();
    }

    function renderActiveChaosStatus() {
        const box = $('int-chaos-status');
        if (!box) return;
        const cfg = getMerged();
        const ev = cfg.activeChaosEvent;
        if (ev && Number(ev.expiresAt) > Date.now()) {
            const left = Math.max(0, Math.ceil((Number(ev.expiresAt) - Date.now()) / 1000));
            box.textContent = `AKTIF: ${ev.icon || '⚡'} ${ev.name} (sisa ${left}s)`;
            box.className = 'pill pill-ok mono';
        } else {
            box.textContent = 'Tidak ada Event Chaos aktif';
            box.className = 'pill mono';
        }
    }

    function renderTitlesCrudList() {
        const box = $('int-titles-list');
        if (!box) return;
        clearEl(box);
        const list = Array.isArray(getMerged().titles) ? getMerged().titles : [];
        if (!list.length) {
            box.appendChild(mk('div', 'muted', 'Belum ada gelar.'));
            return;
        }
        list.forEach((t, idx) => {
            const row = mk('div', 'feed-card-row');
            const left = mk('div', '');
            left.appendChild(mk('strong', '', `${t.icon || '🏅'} ${t.name} `));
            left.appendChild(mk('span', 'pill mono', `${t.verdictType} • ${t.rarity}`));
            left.appendChild(mk('div', 'muted', `${t.id} — ${t.description || ''}`));
            row.appendChild(left);

            const btns = mk('div', 'row-wrap');
            btns.style.marginTop = '6px';
            const tog = mk('button', 'btn btn-sm', t.enabled === false ? 'Aktifkan' : 'Nonaktifkan');
            tog.type = 'button';
            tog.onclick = () => toggleTitleEnabled(idx);
            const edit = mk('button', 'btn btn-sm btn-cyan', 'Edit');
            edit.type = 'button';
            edit.onclick = () => loadTitleIntoForm(t);
            const del = mk('button', 'btn btn-sm btn-err', 'Hapus');
            del.type = 'button';
            del.onclick = () => deleteTitleAt(idx);
            btns.appendChild(tog);
            btns.appendChild(edit);
            btns.appendChild(del);
            row.appendChild(btns);
            box.appendChild(row);
        });
    }

    function renderRoastCrudList() {
        const box = $('int-roast-list');
        if (!box) return;
        clearEl(box);
        const list = Array.isArray(getMerged().roastRules) ? getMerged().roastRules : [];
        if (!list.length) {
            box.appendChild(mk('div', 'muted', 'Belum ada aturan roasting.'));
            return;
        }
        list.forEach((r, idx) => {
            const row = mk('div', 'feed-card-row');
            const left = mk('div', '');
            left.appendChild(mk('strong', '', `${r.name || r.id} `));
            left.appendChild(mk('span', 'pill mono', `${r.verdict} • ${r.mood}`));
            left.appendChild(mk('div', 'muted', `Kata: ${(r.keywords || []).join(', ')}`));
            row.appendChild(left);

            const btns = mk('div', 'row-wrap');
            btns.style.marginTop = '6px';
            const tog = mk('button', 'btn btn-sm', r.enabled === false ? 'Aktifkan' : 'Nonaktifkan');
            tog.type = 'button';
            tog.onclick = () => toggleRoastEnabled(idx);
            const del = mk('button', 'btn btn-sm btn-err', 'Hapus');
            del.type = 'button';
            del.onclick = () => deleteRoastAt(idx);
            btns.appendChild(tog);
            btns.appendChild(del);
            row.appendChild(btns);
            box.appendChild(row);
        });
    }

    function renderStatsAndReports() {
        const live = (cachedInt && cachedInt.live) || {};
        const s = live.stats || { DITERIMA: 0, DITOLAK: 0, MAGANG: 0, DIUSIR: 0, totalFeeToVault: 0, totalRewardPaid: 0 };
        if ($('int-stat-accept')) $('int-stat-accept').textContent = String(s.DITERIMA || 0);
        if ($('int-stat-intern')) $('int-stat-intern').textContent = String(s.MAGANG || 0);
        if ($('int-stat-reject')) $('int-stat-reject').textContent = String(s.DITOLAK || 0);
        if ($('int-stat-kick')) $('int-stat-kick').textContent = String(s.DIUSIR || 0);
        if ($('int-stat-fee')) $('int-stat-fee').textContent = `${Number(s.totalFeeToVault || 0).toLocaleString('id-ID')} G`;
        if ($('int-stat-rew')) $('int-stat-rew').textContent = `${Number(s.totalRewardPaid || 0).toLocaleString('id-ID')} G`;

        const box = $('int-reports-list');
        if (!box) return;
        clearEl(box);
        const reps = Array.isArray(live.recentReports) ? live.recentReports.slice(0, 15) : [];
        if (!reps.length) {
            box.appendChild(mk('div', 'muted', 'Belum ada sesi tercatat di server.'));
            return;
        }
        reps.forEach(r => {
            box.appendChild(mk('div', 'feed-card-row mono', `${r.witaTime || '-'} • ${r.verdict} • ${r.mode || '-'} • +${r.rewardGold || 0} G`));
        });
    }

    async function refreshInterviewAdminScreen() {
        try {
            const res = await adminWorkerFetch('/api/interview/live?includeStats=1', { method: 'GET' });
            if (res && res.ok) {
                cachedInt = {
                    liveVersion: Number(res.liveVersion || 1),
                    baseline: res.baseline || null,
                    live: res.live || null,
                    merged: res.merged || null
                };
                fillFormFromConfig();
            }
        } catch (err) {
            if (typeof setMsg === 'function') setMsg('int-main-msg', err.message || 'Gagal memuat config wawancara.', true);
        }
    }

    async function patchLive(patch, msgId, okText, syncType) {
        if (typeof isAuthorized === 'function' && !isAuthorized()) {
            return typeof openScreen === 'function' ? openScreen('sec-auth', '🔑 Kunci Master') : null;
        }
        try {
            const res = await adminWorkerFetch('/api/interview/live', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(patch)
            });
            if (!res || !res.ok) throw new Error((res && res.error) || 'Gagal menyimpan pengaturan wawancara.');
            cachedInt = {
                liveVersion: Number(res.liveVersion || 1),
                baseline: res.baseline || cachedInt.baseline,
                live: res.live || cachedInt.live,
                merged: res.merged || cachedInt.merged
            };
            fillFormFromConfig();
            broadcastInterviewSync(syncType || 'INTERVIEW_CONFIG_UPDATED', cachedInt.liveVersion);
            if (typeof setMsg === 'function' && msgId) setMsg(msgId, okText || 'Tersimpan & disinkronkan real-time!');
        } catch (err) {
            if (typeof setMsg === 'function' && msgId) setMsg(msgId, err.message || 'Gagal menyimpan.', true);
        }
    }

    function saveInterviewMainSettings() {
        const patch = {
            enabled: Boolean($('int-enabled') && $('int-enabled').checked),
            maintenanceMessage: $('int-maint-msg') ? $('int-maint-msg').value.trim() : '',
            modes: {
                soloApplicant: Boolean($('int-mode-solo-app') && $('int-mode-solo-app').checked),
                soloHrd: Boolean($('int-mode-solo-hrd') && $('int-mode-solo-hrd').checked),
                passAndPlay: Boolean($('int-mode-pass') && $('int-mode-pass').checked),
                duelAi: Boolean($('int-mode-duel') && $('int-mode-duel').checked),
                onlineRoom: Boolean($('int-mode-online') && $('int-mode-online').checked)
            },
            aiMode: $('int-ai-mode') && $('int-ai-mode').value === 'hybrid_llm' ? 'hybrid_llm' : 'smart_local',
            roastLevel: $('int-roast-level') && ['santai', 'komedi', 'pedas'].includes($('int-roast-level').value)
                ? $('int-roast-level').value
                : 'komedi',
            persona: {
                hrdName: $('int-hrd-name') ? $('int-hrd-name').value.trim() : 'HRD ALTA',
                department: $('int-hrd-dept') ? $('int-hrd-dept').value.trim() : 'DIVISI REKRUTMEN ALTA',
                defaultMood: $('int-hrd-mood') ? $('int-hrd-mood').value : 'judes'
            },
            timers: {
                hrdTurnSeconds: Number($('int-turn-sec') && $('int-turn-sec').value) || 25,
                submitCooldownSeconds: Number($('int-cooldown-sec') && $('int-cooldown-sec').value) || 3
            },
            audio: {
                ttsEnabledDefault: Boolean($('int-tts-default') && $('int-tts-default').checked)
            }
        };
        return patchLive(patch, 'int-main-msg', '✅ Kontrol Utama, Mode & Persona HRD aktif real-time!');
    }

    function saveInterviewEconomy() {
        const patch = {
            economy: {
                entryFeeGold: Number($('int-fee-gold') && $('int-fee-gold').value) || 0,
                rewardAcceptedGold: Number($('int-rew-acc') && $('int-rew-acc').value) || 0,
                rewardInternGold: Number($('int-rew-int') && $('int-rew-int').value) || 0,
                rewardSourceWallet: $('int-rew-wallet') ? $('int-rew-wallet').value : 'vault',
                dailyRewardLimit: Number($('int-daily-limit') && $('int-daily-limit').value) || 0
            }
        };
        return patchLive(patch, 'int-econ-msg', '💰 Ekonomi Ruang Wawancara tersimpan (drift 0 G terjamin)!');
    }

    function triggerInterviewChaos(chaosId) {
        const mins = Number($('int-chaos-minutes') && $('int-chaos-minutes').value) || 3;
        return patchLive(
            { triggerChaos: { id: chaosId, durationMinutes: mins } },
            'int-chaos-msg',
            `⚡ Event Chaos "${chaosId}" diaktifkan (${mins} menit) serentak ke seluruh pemain!`,
            'INTERVIEW_CHAOS_UPDATED'
        );
    }

    function clearInterviewChaos() {
        return patchLive(
            { clearChaos: true },
            'int-chaos-msg',
            '✅ Event Chaos dihentikan.',
            'INTERVIEW_CHAOS_UPDATED'
        );
    }

    function loadTitleIntoForm(t) {
        if (!t) return;
        if ($('int-ttl-id')) $('int-ttl-id').value = t.id || '';
        if ($('int-ttl-name')) $('int-ttl-name').value = t.name || '';
        if ($('int-ttl-icon')) $('int-ttl-icon').value = t.icon || '🏅';
        if ($('int-ttl-rarity')) $('int-ttl-rarity').value = t.rarity || 'Umum';
        if ($('int-ttl-verdict')) $('int-ttl-verdict').value = t.verdictType || 'MAGANG';
        if ($('int-ttl-desc')) $('int-ttl-desc').value = t.description || '';
    }

    function saveInterviewTitleItem() {
        const name = ($('int-ttl-name') && $('int-ttl-name').value.trim()) || '';
        if (!name) return setMsg('int-crud-msg', 'Nama gelar wajib diisi.', true);
        const rawId = ($('int-ttl-id') && $('int-ttl-id').value.trim().toUpperCase()) || `TTL_${Date.now().toString(36).toUpperCase()}`;
        const item = {
            id: rawId.replace(/[^A-Z0-9_-]/g, '_'),
            name,
            icon: ($('int-ttl-icon') && $('int-ttl-icon').value.trim()) || '🏅',
            rarity: ($('int-ttl-rarity') && $('int-ttl-rarity').value) || 'Umum',
            verdictType: ($('int-ttl-verdict') && $('int-ttl-verdict').value) || 'MAGANG',
            description: ($('int-ttl-desc') && $('int-ttl-desc').value.trim()) || '',
            enabled: true
        };
        const titles = (getMerged().titles || []).map(x => Object.assign({}, x));
        const idx = titles.findIndex(x => x.id === item.id);
        if (idx >= 0) titles[idx] = Object.assign({}, titles[idx], item);
        else titles.push(item);
        return patchLive({ titles }, 'int-crud-msg', `🏅 Gelar "${item.name}" disimpan!`);
    }

    function toggleTitleEnabled(idx) {
        const titles = (getMerged().titles || []).map(x => Object.assign({}, x));
        if (!titles[idx]) return;
        titles[idx].enabled = titles[idx].enabled === false;
        return patchLive({ titles }, 'int-crud-msg', 'Status gelar diperbarui.');
    }

    function deleteTitleAt(idx) {
        const titles = (getMerged().titles || []).map(x => Object.assign({}, x));
        titles.splice(idx, 1);
        return patchLive({ titles }, 'int-crud-msg', 'Gelar dihapus.');
    }

    function saveInterviewRoastRule() {
        const name = ($('int-rr-name') && $('int-rr-name').value.trim()) || '';
        const kws = (($('int-rr-keywords') && $('int-rr-keywords').value) || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
        const replies = (($('int-rr-replies') && $('int-rr-replies').value) || '').split('\n').map(x => x.trim()).filter(Boolean);
        if (!name || !kws.length || !replies.length) {
            return setMsg('int-crud-msg', 'Isi nama aturan, kata kunci (pisah koma), dan minimal 1 balasan.', true);
        }
        const rules = (getMerged().roastRules || []).map(x => Object.assign({}, x));
        rules.push({
            id: `RULE_${Date.now().toString(36).toUpperCase()}`,
            name,
            keywords: kws,
            mood: ($('int-rr-mood') && $('int-rr-mood').value) || 'judes',
            verdict: ($('int-rr-verdict') && $('int-rr-verdict').value) || 'MAGANG',
            replies,
            titleId: ($('int-rr-title') && $('int-rr-title').value.trim().toUpperCase()) || '',
            enabled: true
        });
        return patchLive({ roastRules: rules }, 'int-crud-msg', `💬 Aturan roasting "${name}" ditambahkan!`);
    }

    function toggleRoastEnabled(idx) {
        const rules = (getMerged().roastRules || []).map(x => Object.assign({}, x));
        if (!rules[idx]) return;
        rules[idx].enabled = rules[idx].enabled === false;
        return patchLive({ roastRules: rules }, 'int-crud-msg', 'Status aturan roasting diperbarui.');
    }

    function deleteRoastAt(idx) {
        const rules = (getMerged().roastRules || []).map(x => Object.assign({}, x));
        rules.splice(idx, 1);
        return patchLive({ roastRules: rules }, 'int-crud-msg', 'Aturan roasting dihapus.');
    }

    function saveInterviewBlockedWords() {
        const raw = ($('int-blocked-words') && $('int-blocked-words').value) || '';
        const list = raw.split(',').map(w => w.trim().toLowerCase()).filter(Boolean);
        return patchLive({ blockedWords: list }, 'int-crud-msg', '🛡️ Daftar kata terlarang diperbarui.');
    }

    function copyMergedInterviewJson() {
        const cfg = Object.assign({}, getMerged());
        delete cfg.activeChaosEvent;
        const txt = JSON.stringify(cfg, null, 2);
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(txt).then(() => {
                setMsg('int-export-msg', '📋 JSON hasil merge disalin ke clipboard!');
            }).catch(() => setMsg('int-export-msg', 'Gagal menyalin clipboard.', true));
        }
    }

    function downloadMergedInterviewJson() {
        const cfg = Object.assign({}, getMerged());
        delete cfg.activeChaosEvent;
        const blob = new Blob([JSON.stringify(cfg, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'interview-config.json';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        setMsg('int-export-msg', '⬇️ interview-config.json diunduh!');
    }

    global.refreshInterviewAdminScreen = refreshInterviewAdminScreen;
    global.saveInterviewMainSettings = saveInterviewMainSettings;
    global.saveInterviewEconomy = saveInterviewEconomy;
    global.triggerInterviewChaos = triggerInterviewChaos;
    global.clearInterviewChaos = clearInterviewChaos;
    global.saveInterviewTitleItem = saveInterviewTitleItem;
    global.saveInterviewRoastRule = saveInterviewRoastRule;
    global.saveInterviewBlockedWords = saveInterviewBlockedWords;
    global.copyMergedInterviewJson = copyMergedInterviewJson;
    global.downloadMergedInterviewJson = downloadMergedInterviewJson;
})(window);
