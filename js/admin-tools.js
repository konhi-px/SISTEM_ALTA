    // --- 3. KATALOG SEMUA ITEM (HYBRID DRIVE + GITHUB RAW + EDGE CACHE) ---
    async function refreshKvCatalog() {
        try {
            const [catPtr, keys] = await Promise.all([
                workerKvGet('config:catalog_drive').catch(() => null),
                workerKvList(CAT_PREFIX).catch(() => [])
            ]);
            gdCatalogDrivePtr = (catPtr && typeof catPtr === 'object' && catPtr.driveFileId) ? catPtr : null;
            const ecoAnti = Boolean(cachedEcosystem && cachedEcosystem.catalogMeta && cachedEcosystem.catalogMeta.antiRespawnAll);
            let serverAntiRespawn = ecoAnti || Boolean(catPtr && catPtr.antiRespawnAll);
            const nextMap = Object.create(null);

            try {
                const resp = await fetch(`${WORKER_KV_BASE}/api/catalog?refresh=1&t=${Date.now()}`, { credentials: 'include', cache: 'no-store' });
                if (resp.ok) {
                    const data = await resp.json();
                    if (data && data.antiRespawnAll === true) serverAntiRespawn = true;
                    const items = Array.isArray(data && data.items) ? data.items : [];
                    if (items.length > 0) serverAntiRespawn = Boolean(data && data.antiRespawnAll);
                    items.forEach(val => {
                        if (val && val.id) nextMap[val.id] = { ...val };
                    });
                    if (Array.isArray(data && data.limitedShop)) {
                        gdMasterShopCache = data.limitedShop.slice();
                    }
                }
            } catch {}

            if (!serverAntiRespawn && keys.length) {
                await runPool(keys, 6, async (k) => {
                    const val = await workerKvGet(k).catch(() => null);
                    if (val && typeof val === 'object') {
                        const id = val.id || k.slice(CAT_PREFIX.length);
                        if (!nextMap[id]) nextMap[id] = { ...val, id };
                    }
                });
            }

            catalogAntiRespawnAll = Boolean(serverAntiRespawn && Object.keys(nextMap).length === 0);
            kvItemsMap = nextMap;
            selectedCatalogIds.clear();
            renderCatalogDriveStatusCard();
            renderKvCatalogList();
        } catch (err) {
            setMsg('cat-msg', 'Gagal memuat katalog: ' + err.message, true);
            renderCatalogDriveStatusCard();
            renderKvCatalogList();
        }
    }

    async function syncAllLegacyToServer() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        if (isBusy) return;
        isBusy = true;
        const btn = document.getElementById('btn-sync-legacy');
        if (btn) btn.disabled = true;
        try {
            catalogAntiRespawnAll = false;
            await saveEcosystemPatch({ catalogMeta: { ...((cachedEcosystem && cachedEcosystem.catalogMeta) || {}), antiRespawnAll: false } }).catch(() => {});
            if (gdCatalogDrivePtr && gdCatalogDrivePtr.driveFileId) {
                const missing = ALTA_LEGACY_CATALOG_SEED.filter(it => !kvItemsMap[it.id]);
                if (!missing.length) {
                    setMsg('cat-msg', `Semua ${ALTA_LEGACY_CATALOG_SEED.length} item bawaan sudah tersinkron di Google Drive!`);
                    renderKvCatalogList();
                    return;
                }
                const nextMap = { ...kvItemsMap };
                const nowIso = new Date().toISOString();
                missing.forEach(seed => { nextMap[seed.id] = { ...seed, updatedAt: nowIso }; });
                await ensureAdminDriveToken(true);
                await pushMasterCatalogToDriveAndEdge(nextMap, gdMasterShopCache || cachedKvShopItems);
                kvItemsMap = nextMap;
                renderKvCatalogList();
                setMsg('cat-msg', `${missing.length} item bawaan berhasil di-sync ke Google Drive & Edge Cache!`);
                return;
            }

            setMsg('cat-msg', 'Memeriksa item yang belum ada di server...', false, true);
            const keys = await workerKvList(CAT_PREFIX);
            const existingSet = new Set(keys);
            const missing = ALTA_LEGACY_CATALOG_SEED.filter(it => !existingSet.has(`${CAT_PREFIX}${it.id}`));

            if (!missing.length) {
                setMsg('cat-msg', `Semua ${ALTA_LEGACY_CATALOG_SEED.length} item bawaan sudah tersinkron di server!`);
                await refreshKvCatalog();
                return;
            }

            let done = 0;
            const nowIso = new Date().toISOString();
            await runPool(missing, 6, async (seed) => {
                const payload = { ...seed, updatedAt: nowIso };
                await workerKvSet(`${CAT_PREFIX}${seed.id}`, payload);
                kvItemsMap[seed.id] = payload;
                done++;
                setMsg('cat-msg', `Mengunggah item bawaan... (${done}/${missing.length})`, false, true);
            });

            renderKvCatalogList();
            broadcastAltaSync('CATALOG_UPDATED', { syncedCount: done });
            setMsg('cat-msg', `${done} item bawaan berhasil di-sync ke server! Editan lama tetap aman.`);
        } catch (err) {
            setMsg('cat-msg', 'Sync gagal: ' + err.message, true);
        } finally {
            isBusy = false;
            if (btn) btn.disabled = false;
        }
    }

    function getMergedCatalogList() {
        const mapKeys = Object.keys(kvItemsMap);
        if (catalogAntiRespawnAll && mapKeys.length === 0) return [];
        const ids = catalogAntiRespawnAll
            ? new Set(mapKeys)
            : new Set([...Object.keys(legacyById), ...mapKeys]);
        const list = [];
        ids.forEach(id => {
            const kv = kvItemsMap[id] || null;
            const leg = catalogAntiRespawnAll ? null : (legacyById[id] || null);
            const rec = kv ? { ...(leg || {}), ...kv } : (leg ? { ...leg } : null);
            if (!rec) return;
            rec.id = id;
            rec._inKv = Boolean(kv);
            rec._isLegacy = Boolean(legacyById[id]);
            list.push(rec);
        });
        return list.sort((a, b) => {
            const order = { POTION: 1, WEAPON: 2, ARMOR: 3, ITEM: 4, SKILL: 5 };
            const ca = order[a.category] || 9;
            const cb = order[b.category] || 9;
            if (ca !== cb) return ca - cb;
            return String(a.id).localeCompare(String(b.id), undefined, { numeric: true });
        });
    }

    function getFilteredCatalogItems() {
        const all = getMergedCatalogList();
        const q = String(document.getElementById('cat-search')?.value || '').trim().toLowerCase();
        const stFilter = document.getElementById('status-filter')?.value || 'ALL';
        return all.filter(it => {
            if (categoryFilter !== 'ALL' && it.category !== categoryFilter) return false;
            const st = (it.status || 'active').toLowerCase();
            if (stFilter !== 'ALL' && st !== stFilter) return false;
            if (q) {
                const hay = `${it.id} ${it.name || ''} ${it.effect || ''} ${it.tier || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }

    function updateBulkCatalogSelectionCount() {
        const el = document.getElementById('cat-bulk-count');
        if (el) el.textContent = `${selectedCatalogIds.size} dipilih`;
        const prevEl = document.getElementById('cat-bulk-preview-box');
        if (prevEl && !prevEl.classList.contains('hidden')) {
            previewBulkCatalogAction(true);
        }
    }

    function previewBulkCatalogAction(silentIfEmpty = false) {
        const box = document.getElementById('cat-bulk-preview-box');
        if (!box) return;
        const ids = Array.from(selectedCatalogIds);
        if (!ids.length) {
            box.classList.add('hidden');
            box.innerHTML = '';
            if (!silentIfEmpty) setMsg('cat-msg', 'Pilih minimal 1 item katalog untuk Preview Dry-Run.', true);
            return;
        }
        const all = getMergedCatalogList();
        const byId = new Map(all.map(it => [it.id, it]));
        const cats = {};
        const names = [];
        ids.forEach((id) => {
            const it = byId.get(id) || kvItemsMap[id] || legacyById[id] || { id, name: id, category: 'ITEM' };
            const c = String(it.category || 'ITEM').toUpperCase();
            cats[c] = (cats[c] || 0) + 1;
            if (names.length < 8) names.push(`${id} (${it.name || id})`);
        });
        const catSummary = Object.entries(cats).map(([k, v]) => `${k}: ${v}`).join(' · ');
        const moreCount = Math.max(0, ids.length - names.length);
        box.innerHTML = `
            <div style="font-size:0.75rem;line-height:1.45;">
                <strong style="color:#67e8f9;">🔍 Dry-Run Preview (${ids.length} Item Terpilih)</strong><br>
                <span>Kategori: <strong class="mono">${escapeHtml(catSummary || '-')}</strong></span><br>
                <span>Sampel: <span class="mono">${escapeHtml(names.join(', '))}${moreCount > 0 ? ` (+${moreCount} lainnya)` : ''}</span></span><br>
                <span style="color:#86efac;">🛡️ Perlindungan Save: Item yang sudah dimiliki pemain tetap aman dengan fallback metadata lokal.</span><br>
                <span style="color:#fde047;">💾 Backup JSON otomatis diunduh &amp; disegel ke Audit Log Chain v16 sebelum perubahan dijalankan.</span>
            </div>
        `;
        box.classList.remove('hidden');
    }

    function toggleCatalogSelection(id, checked) {
        if (!id) return;
        if (checked) selectedCatalogIds.add(id);
        else selectedCatalogIds.delete(id);
        updateBulkCatalogSelectionCount();
    }

    function selectAllFilteredCatalog() {
        const filtered = getFilteredCatalogItems();
        filtered.forEach(it => { if (it && it.id) selectedCatalogIds.add(it.id); });
        renderKvCatalogList();
    }

    function clearCatalogSelection() {
        selectedCatalogIds.clear();
        const box = document.getElementById('cat-bulk-preview-box');
        if (box) { box.classList.add('hidden'); box.innerHTML = ''; }
        renderKvCatalogList();
    }

    function toggleEmptyCatalogPanel() {
        const box = document.getElementById('cat-empty-box');
        if (box) box.classList.toggle('hidden');
        const inp = document.getElementById('cat-empty-confirm-input');
        if (inp && box && !box.classList.contains('hidden')) inp.focus();
    }

    async function executeEmptyCatalogAntiRespawn() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        if (isBusy) return;
        const confirmText = String(document.getElementById('cat-empty-confirm-input')?.value || '').trim().toUpperCase();
        if (confirmText !== 'KOSONGKAN') {
            return setMsg('cat-msg', 'Konfirmasi ketik wajib persis "KOSONGKAN" untuk mengosongkan katalog ke 0.', true);
        }
        isBusy = true;
        try {
            setMsg('cat-msg', 'Mengosongkan katalog server ke 0 & mengaktifkan kunci anti-respawn...', false, true);
            const res = await workerApiFetch('/api/catalog/empty', {
                method: 'POST',
                body: { confirmText: 'KOSONGKAN', antiRespawnAll: true }
            });
            if (res && res.vault) cachedEconomyVault = res.vault;
            if (res && res.ecosystem) cachedEcosystem = res.ecosystem;
            catalogAntiRespawnAll = true;
            kvItemsMap = Object.create(null);
            cachedKvShopItems = [];
            gdMasterShopCache = [];
            selectedCatalogIds.clear();

            if (gdCatalogDrivePtr && gdCatalogDrivePtr.driveFileId && hasActiveDriveToken()) {
                await pushMasterCatalogToDriveAndEdge(kvItemsMap, []).catch(() => {});
            }

            const inp = document.getElementById('cat-empty-confirm-input');
            if (inp) inp.value = '';
            const box = document.getElementById('cat-empty-box');
            if (box) box.classList.add('hidden');
            renderCatalogDriveStatusCard();
            renderKvCatalogList();
            if (typeof renderKvShopItemsList === 'function') renderKvShopItemsList();
            broadcastAltaSync('CATALOG_EMPTIED', { antiRespawnAll: true, totalItems: 0 });
            setMsg('cat-msg', '🧹 Katalog dikosongkan ke 0 (Anti-Respawn aktif)! Item yang sudah dimiliki pemain tetap aman di tas/save.');
        } catch (err) {
            setMsg('cat-msg', 'Gagal mengosongkan katalog: ' + err.message, true);
        } finally {
            isBusy = false;
        }
    }

    async function bulkCatalogAction(mode) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        if (isBusy) return;
        const ids = Array.from(selectedCatalogIds);
        if (!ids.length) {
            return setMsg('cat-msg', 'Centang "Tandai" pada minimal 1 item katalog terlebih dahulu.', true);
        }
        const isDestructive = mode === 'purge' || mode === 'deleted';
        if (isDestructive) {
            previewBulkCatalogAction(true);
            const typed = String(document.getElementById('cat-bulk-confirm-input')?.value || '').trim().toUpperCase();
            if (typed !== 'KONFIRMASI MASSAL') {
                document.getElementById('cat-bulk-confirm-input')?.focus();
                return setMsg('cat-msg', `Konfirmasi ketik wajib persis "KONFIRMASI MASSAL" sebelum menjalankan ${mode === 'purge' ? 'Hapus Permanen' : 'DIHAPUS 100%'} (${ids.length} item).`, true);
            }
        }
        isBusy = true;
        try {
            const nowTs = Date.now();
            const backupFileName = `ALTA_CATALOG_BULK_BACKUP_${String(mode).toUpperCase()}_${nowTs}.json`;
            const backupSnapshot = {
                format: 'ALTA_CATALOG_BULK_BACKUP_V1',
                mode,
                createdAt: nowTs,
                createdAtWita: typeof formatWitaDateTime === 'function' ? formatWitaDateTime(nowTs) : new Date(nowTs).toISOString(),
                affectedIds: ids,
                itemsSnapshot: ids.map(id => kvItemsMap[id] || legacyById[id] || { id, name: id }),
                fullCatalogCount: Object.keys(kvItemsMap).length
            };
            try { localStorage.setItem('ALTA_CATALOG_LAST_BACKUP', JSON.stringify(backupSnapshot)); } catch (_) {}
            try { downloadJsonBlob(backupFileName, backupSnapshot); } catch (_) {}

            const nextMap = { ...kvItemsMap };
            const nowIso = new Date(nowTs).toISOString();
            if (mode === 'active') catalogAntiRespawnAll = false;

            if (mode === 'purge') {
                ids.forEach(id => { delete nextMap[id]; });
            } else {
                const targetStatus = mode === 'deleted' ? 'deleted' : 'active';
                ids.forEach(id => {
                    const base = nextMap[id] || legacyById[id] || { id, name: id };
                    nextMap[id] = { ...base, id, status: targetStatus, updatedAt: nowIso };
                });
            }

            if (gdCatalogDrivePtr && gdCatalogDrivePtr.driveFileId) {
                await ensureAdminDriveToken(true);
                await pushMasterCatalogToDriveAndEdge(nextMap, gdMasterShopCache || cachedKvShopItems);
                kvItemsMap = nextMap;
            } else {
                if (mode === 'purge') {
                    await runPool(ids, 6, async (id) => {
                        await workerKvDelete(`${CAT_PREFIX}${id}`).catch(() => {});
                        delete kvItemsMap[id];
                    });
                } else {
                    await runPool(ids, 6, async (id) => {
                        await workerKvSet(`${CAT_PREFIX}${id}`, nextMap[id]);
                        kvItemsMap[id] = nextMap[id];
                    });
                }
            }

            const sealRes = await workerApiFetch('/api/chain/seal', {
                method: 'POST',
                body: {
                    actionType: 'CATALOG_BULK_AUDIT',
                    details: {
                        mode,
                        affectedCount: ids.length,
                        itemIds: ids.slice(0, 50),
                        backupFileName,
                        antiRespawnAll: Boolean(catalogAntiRespawnAll),
                        witaTime: typeof formatWitaDateTime === 'function' ? formatWitaDateTime(nowTs) : ''
                    }
                }
            }).catch(() => null);

            selectedCatalogIds.clear();
            const confirmInp = document.getElementById('cat-bulk-confirm-input');
            if (confirmInp) confirmInp.value = '';
            const prevBox = document.getElementById('cat-bulk-preview-box');
            if (prevBox) { prevBox.classList.add('hidden'); prevBox.innerHTML = ''; }
            const auditEl = document.getElementById('cat-bulk-audit-note');
            if (auditEl) {
                const blkHash = sealRes && sealRes.block && sealRes.block.hash ? sealRes.block.hash.slice(0, 14) : 'TERCATAT';
                auditEl.textContent = `🧾 Audit Log Chain v16 (${mode.toUpperCase()} · ${ids.length} item · Backup: ${backupFileName} · Blok #${sealRes?.block?.index ?? '-'} ${blkHash}…)`;
                auditEl.className = 'status-text status-ok';
            }

            renderKvCatalogList();
            broadcastAltaSync('CATALOG_BULK_UPDATED', { mode, count: ids.length });
            const labelMap = { deleted: 'DIHAPUS 100%', active: 'PULIHKAN (ACTIVE)', purge: 'HAPUS PERMANEN' };
            setMsg('cat-msg', `✓ Aksi massal "${labelMap[mode] || mode}" selesai untuk ${ids.length} item (+ Backup JSON & Audit Chain v16).`);
        } catch (err) {
            setMsg('cat-msg', 'Aksi massal gagal: ' + err.message, true);
        } finally {
            isBusy = false;
        }
    }

    function setCategoryFilter(cat) {
        categoryFilter = cat;
        document.querySelectorAll('#cat-filter-bar .cat-pill').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-cat') === cat);
        });
        renderKvCatalogList();
    }

    function renderKvCatalogList() {
        const all = getMergedCatalogList();
        let activeCount = 0, disabledCount = 0, deletedCount = 0, unsyncedCount = 0;

        all.forEach(r => {
            if (!r._inKv) unsyncedCount++;
            const st = (r.status || 'active').toLowerCase();
            if (st === 'deleted') deletedCount++;
            else if (st === 'disabled') disabledCount++;
            else activeCount++;
        });

        document.getElementById('kpi-active').textContent = activeCount;
        document.getElementById('kpi-disabled').textContent = disabledCount;
        document.getElementById('kpi-deleted').textContent = deletedCount;
        document.getElementById('kpi-unsynced').textContent = unsyncedCount;
        document.getElementById('missing-legacy-pill').textContent = unsyncedCount;
        const shopCatPill = document.getElementById('shop-cat-total-pill');
        if (shopCatPill) shopCatPill.textContent = `${all.length} item`;

        const filtered = getFilteredCatalogItems();
        updateBulkCatalogSelectionCount();

        const box = document.getElementById('kv-catalog-list');
        if (!filtered.length) {
            box.innerHTML = catalogAntiRespawnAll
                ? '<div class="card status-text">🧹 Katalog dikosongkan ke 0 (Anti-Respawn aktif). Tekan "+ Item Baru" atau "Sync Item Lama" jika ingin mengisi ulang.</div>'
                : '<div class="card status-text">Tidak ada item yang cocok dengan pencarian/filter.</div>';
            return;
        }

        const ok = isAuthorized();
        box.innerHTML = filtered.map(it => {
            const st = (it.status || 'active').toLowerCase();
            const safeId = escapeHtml(it.id);
            const isChecked = selectedCatalogIds.has(it.id);
            let badgeHtml = `<span class="pill pill-ok">ACTIVE</span>`;
            if (st === 'deleted') badgeHtml = `<span class="pill pill-err">DIHAPUS 100%</span>`;
            else if (st === 'disabled') badgeHtml = `<span class="pill pill-warn">NONAKTIF</span>`;
            const seedTag = it._inKv ? '' : `<span class="pill pill-cyan">LOKAL</span>`;

            const durVal = Number(it.activeDurationSec) || 0;
            const cdVal = Number(it.cooldownSec) || 0;
            const timeLine = (durVal > 0 || cdVal > 0)
                ? `<div class="status-text" style="background:none;border:none;padding:0;margin-bottom:6px;font-size:0.74rem;color:#67e8f9;">⏱️ Durasi: ${escapeHtml(formatDurationHuman(durVal))} · ❄️ CD: ${escapeHtml(formatDurationHuman(cdVal))}</div>`
                : '';

            const toggleBtn = st === 'deleted'
                ? `<button type="button" class="btn btn-sm btn-emerald" data-kv-admin-btn ${ok ? '' : 'disabled'} data-cat-status="${safeId}" data-next="active">Pulihkan</button>`
                : `<button type="button" class="btn btn-sm" data-kv-admin-btn ${ok ? '' : 'disabled'} data-cat-status="${safeId}" data-next="${st === 'disabled' ? 'active' : 'disabled'}">${st === 'disabled' ? 'Aktifkan' : 'Nonaktifkan'}</button>`;

            const purgeBtn = !it._isLegacy && it._inKv
                ? `<button type="button" class="btn btn-sm" data-kv-admin-btn ${ok ? '' : 'disabled'} data-cat-purge="${safeId}">Purge</button>`
                : '';

            return `
                <div class="card" style="${st === 'deleted' ? 'opacity:0.65;' : ''}${isChecked ? 'border-color:rgba(34,211,238,0.65);' : ''}">
                    <div class="row" style="margin-bottom:4px;">
                        <label style="display:flex;align-items:center;gap:7px;cursor:pointer;margin:0;">
                            <input type="checkbox" data-cat-select="${safeId}" ${isChecked ? 'checked' : ''} style="width:16px;height:16px;margin:0;accent-color:#22d3ee;">
                            <span style="font-size:0.72rem;color:#67e8f9;font-weight:700;">Tandai</span>
                            <strong>${escapeHtml(it.icon || '📦')} ${escapeHtml(it.name || it.id)}</strong>
                        </label>
                        <div class="row-wrap" style="gap:4px;">${seedTag}${badgeHtml}</div>
                    </div>
                    <div class="mono status-text" style="margin-bottom:4px;background:none;border:none;padding:0;">ID: ${safeId} · ${escapeHtml(it.category || 'ITEM')} · 🪙 ${Number(it.price || 0).toLocaleString('id-ID')}</div>
                    <div class="status-text" style="margin-bottom:${timeLine ? '4px' : '10px'};background:none;border:none;padding:0;">${escapeHtml(it.effect || '-')}</div>
                    ${timeLine}
                    <div class="row-wrap">
                        <button type="button" class="btn btn-sm btn-cyan" data-cat-edit="${safeId}">Edit</button>
                        ${toggleBtn}
                        <button type="button" class="btn btn-sm btn-danger" data-kv-admin-btn ${ok ? '' : 'disabled'} data-cat-del="${safeId}">Hapus 100%</button>
                        ${purgeBtn}
                    </div>
                </div>
            `;
        }).join('');

        box.querySelectorAll('[data-cat-select]').forEach(cb => cb.addEventListener('change', () => toggleCatalogSelection(cb.getAttribute('data-cat-select'), cb.checked)));
        box.querySelectorAll('[data-cat-edit]').forEach(b => b.addEventListener('click', () => openCatalogEditor(b.getAttribute('data-cat-edit'))));
        box.querySelectorAll('[data-cat-status]').forEach(b => b.addEventListener('click', () => quickSetCatalogStatus(b.getAttribute('data-cat-status'), b.getAttribute('data-next'))));
        box.querySelectorAll('[data-cat-del]').forEach(b => b.addEventListener('click', () => quickSetCatalogStatus(b.getAttribute('data-cat-del'), 'deleted')));
        box.querySelectorAll('[data-cat-purge]').forEach(b => b.addEventListener('click', () => purgeCustomCatalogItem(b.getAttribute('data-cat-purge'))));
    }

    function updateHtmlVfxMeter() {
        const ta = document.getElementById('f-html-vfx');
        const meter = document.getElementById('f-html-vfx-meter');
        if (!ta || !meter) return true;
        const val = String(ta.value || '');
        const bytes = new TextEncoder().encode(val).length;
        const pct = Math.min(999, Math.round((bytes / 24576) * 100));
        const over = bytes > 24576;
        meter.textContent = `${bytes.toLocaleString('id-ID')} / 24.576 byte (${pct}%)${over ? ' · MELEBIHI BATAS 24 KB!' : ' · Aman untuk sandbox iframe'}`;
        meter.className = 'status-text ' + (over ? 'status-err' : (bytes > 0 ? 'status-ok' : ''));
        return !over;
    }

    function openCatalogEditor(id) {
        const card = document.getElementById('cat-editor-card');
        const existing = id ? (kvItemsMap[id] || legacyById[id] || null) : null;
        const fId = document.getElementById('f-id');

        fId.value = existing ? existing.id : '';
        fId.readOnly = Boolean(existing);
        document.getElementById('editor-title').textContent = existing ? `Edit: ${existing.name || existing.id}` : 'Tambah Item Baru';
        document.getElementById('f-icon').value = existing ? (existing.icon || '📦') : '🎁';
        document.getElementById('f-category').value = existing ? (existing.category || 'ITEM') : 'ITEM';
        document.getElementById('f-name').value = existing ? (existing.name || '') : '';
        document.getElementById('f-price').value = existing ? Number(existing.price || 0) : 100;
        const stockInput = document.getElementById('f-stock');
        if (stockInput) {
            const curStock = existing && cachedEconomyVault && cachedEconomyVault.shopStock && cachedEconomyVault.shopStock[existing.id] !== undefined
                ? Number(cachedEconomyVault.shopStock[existing.id]) || 0
                : (existing ? 0 : 1);
            stockInput.value = Math.max(0, Math.floor(curStock));
        }
        document.getElementById('f-effect').value = existing ? (existing.effect || '') : '';
        document.getElementById('f-effect-type').value = existing ? (existing.effectType || 'special') : 'atk_flat';
        document.getElementById('f-effect-value').value = existing ? Number(existing.effectValue || 0) : 0;
        const elSelect = document.getElementById('f-element');
        if (elSelect) {
            const rawElem = existing && existing.element ? String(existing.element).trim() : 'Netral';
            elSelect.value = rawElem === 'Kegelapan' ? 'Gelap' : (rawElem || 'Netral');
        }
        setDhmsInputs('f-dur', existing ? Number(existing.activeDurationSec || 0) : 0);
        setDhmsInputs('f-cd', existing ? Number(existing.cooldownSec || 0) : 0);
        document.getElementById('f-mp').value = existing ? Number(existing.mp || 0) : 0;
        document.getElementById('f-tier').value = existing ? (existing.tier || '') : '';
        document.getElementById('f-status').value = existing ? (existing.status || 'active') : 'active';
        document.getElementById('f-stats-json').value = existing && existing.stats && Object.keys(existing.stats).length ? JSON.stringify(existing.stats) : '{}';
        const vfxEl = document.getElementById('f-html-vfx');
        if (vfxEl) vfxEl.value = existing && existing.htmlVfx ? String(existing.htmlVfx) : '';
        updateHtmlVfxMeter();

        card.classList.remove('hidden');
        card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function closeCatalogEditor() {
        document.getElementById('cat-editor-card').classList.add('hidden');
    }

    async function submitCatalogEditor(ev) {
        ev.preventDefault();
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        if (isBusy) return;

        const id = String(document.getElementById('f-id').value || '').trim();
        if (!id || /[\s/\\?#]/.test(id)) {
            return setMsg('cat-msg', 'ID Item wajib diisi tanpa spasi.', true);
        }

        let parsedStats = {};
        const rawStats = String(document.getElementById('f-stats-json').value || '{}').trim();
        if (rawStats) {
            try {
                parsedStats = JSON.parse(rawStats);
            } catch (err) {
                return setMsg('cat-msg', 'Format Stats JSON salah: ' + err.message, true);
            }
        }

        const rawHtmlVfx = String(document.getElementById('f-html-vfx')?.value || '').trim();
        if (rawHtmlVfx) {
            const vfxBytes = new TextEncoder().encode(rawHtmlVfx).length;
            if (vfxBytes > 24576) {
                return setMsg('cat-msg', `HTML VFX Plugin melebihi batas 24 KB (${vfxBytes} byte > 24.576 byte).`, true);
            }
            if (/\b(?:window\s*\.\s*(?:parent|top|opener|frameElement)|globalThis\s*\.\s*(?:parent|top|opener|frameElement)|self\s*\.\s*(?:parent|top|opener|frameElement)|parent\s*\.\s*(?:document|window|location|opener|top|frameElement)|top\s*\.\s*(?:document|window|location)|document\s*\.\s*cookie|localStorage|sessionStorage|indexedDB)\b/i.test(rawHtmlVfx) || /allow-same-origin/i.test(rawHtmlVfx)) {
                return setMsg('cat-msg', 'HTML VFX Plugin ditolak karena mengandung akses parent DOM/cookie/storage/allow-same-origin (parent.postMessage diperbolehkan).', true);
            }
        }

        const base = kvItemsMap[id] || legacyById[id] || {};
        const category = document.getElementById('f-category').value;
        const activeDurationSec = combineDhmsToSeconds('f-dur');
        const cooldownSec = combineDhmsToSeconds('f-cd');
        const rawElem = String(document.getElementById('f-element')?.value || base.element || 'Netral').trim();
        const element = rawElem === 'Kegelapan' ? 'Gelap' : (rawElem || 'Netral');
        const stockVal = Math.max(0, Math.floor(Number(document.getElementById('f-stock')?.value) || 0));
        const isNewItem = !(kvItemsMap[id] || legacyById[id]);
        const prevStockVal = (cachedEconomyVault && cachedEconomyVault.shopStock && cachedEconomyVault.shopStock[id] !== undefined)
            ? Math.max(0, Math.floor(Number(cachedEconomyVault.shopStock[id]) || 0))
            : null;
        const payload = {
            ...base,
            id,
            name: String(document.getElementById('f-name').value || id).trim(),
            icon: String(document.getElementById('f-icon').value || '📦').trim(),
            category,
            price: Math.max(0, Math.round(Number(document.getElementById('f-price').value) || 0)),
            effect: String(document.getElementById('f-effect').value || '').trim(),
            effectType: document.getElementById('f-effect-type').value,
            effectValue: Number(document.getElementById('f-effect-value').value) || 0,
            element,
            activeDurationSec,
            cooldownSec,
            status: document.getElementById('f-status').value,
            updatedAt: new Date().toISOString()
        };

        if (rawHtmlVfx) payload.htmlVfx = rawHtmlVfx;
        else if (payload.htmlVfx) delete payload.htmlVfx;

        const mpVal = Math.max(0, Math.round(Number(document.getElementById('f-mp').value) || 0));
        if (category === 'SKILL' || mpVal > 0) payload.mp = mpVal;
        const tierVal = String(document.getElementById('f-tier').value || '').trim();
        if (tierVal) payload.tier = tierVal;
        if (parsedStats && Object.keys(parsedStats).length > 0) payload.stats = parsedStats;
        else if (payload.stats) delete payload.stats;

        if (category === 'WEAPON') payload.slot = 'weapon';
        else if (category === 'ARMOR') payload.slot = 'artifact';

        isBusy = true;
        try {
            catalogAntiRespawnAll = false;
            const nextMap = { ...kvItemsMap, [id]: payload };
            let savedMsg = '';
            if (gdCatalogDrivePtr && gdCatalogDrivePtr.driveFileId) {
                await ensureAdminDriveToken(true);
                await pushMasterCatalogToDriveAndEdge(nextMap, gdMasterShopCache || cachedKvShopItems);
                kvItemsMap = nextMap;
                savedMsg = `Item "${payload.name}" (${id}) dirilis ke Google Drive & Edge Cache!`;
            } else {
                await workerKvSet(`${CAT_PREFIX}${id}`, payload);
                kvItemsMap[id] = payload;
                savedMsg = `Item "${payload.name}" (${id}) langsung dirilis & tersimpan di server!`;
            }
            if ((isNewItem || prevStockVal === null || stockVal !== prevStockVal) && typeof workerApiFetch === 'function') {
                const stRes = await workerApiFetch('/api/economy/stock', {
                    method: 'POST',
                    body: { itemId: id, stock: stockVal, price: payload.price }
                }).catch(() => null);
                if (stRes && stRes.vault) cachedEconomyVault = stRes.vault;
            }
            closeCatalogEditor();
            renderKvCatalogList();
            broadcastAltaSync('CATALOG_UPDATED', { id, catalogVersion: Date.now() });
            setMsg('cat-msg', savedMsg);
        } catch (err) {
            setMsg('cat-msg', 'Gagal menyimpan: ' + err.message, true);
        } finally {
            isBusy = false;
        }
    }

    async function quickSetCatalogStatus(id, nextStatus) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        if (isBusy) return;
        const existing = kvItemsMap[id] || legacyById[id];
        if (!existing) return;

        isBusy = true;
        try {
            if (nextStatus === 'active') catalogAntiRespawnAll = false;
            const payload = { ...existing, id, status: nextStatus, updatedAt: new Date().toISOString() };
            const nextMap = { ...kvItemsMap, [id]: payload };
            if (gdCatalogDrivePtr && gdCatalogDrivePtr.driveFileId) {
                await ensureAdminDriveToken(true);
                await pushMasterCatalogToDriveAndEdge(nextMap, gdMasterShopCache || cachedKvShopItems);
                kvItemsMap = nextMap;
            } else {
                await workerKvSet(`${CAT_PREFIX}${id}`, payload);
                kvItemsMap[id] = payload;
                broadcastAltaSync('CATALOG_UPDATED', { id, status: nextStatus });
            }
            renderKvCatalogList();
            const label = nextStatus === 'deleted' ? 'DIHAPUS 100% (Anti-Respawn)' : nextStatus.toUpperCase();
            setMsg('cat-msg', `[${existing.name || id}] diubah ke ${label}.`);
        } catch (err) {
            setMsg('cat-msg', 'Gagal update status: ' + err.message, true);
        } finally {
            isBusy = false;
        }
    }

    async function purgeCustomCatalogItem(id) {
        if (!isAuthorized() || isBusy) return;
        isBusy = true;
        try {
            if (gdCatalogDrivePtr && gdCatalogDrivePtr.driveFileId) {
                await ensureAdminDriveToken(true);
                const nextMap = { ...kvItemsMap };
                delete nextMap[id];
                await pushMasterCatalogToDriveAndEdge(nextMap, gdMasterShopCache || cachedKvShopItems);
                kvItemsMap = nextMap;
                renderKvCatalogList();
                setMsg('cat-msg', `Item custom ${id} dihapus total dari Google Drive Master Catalog.`);
            } else {
                await workerKvDelete(`${CAT_PREFIX}${id}`);
                delete kvItemsMap[id];
                renderKvCatalogList();
                broadcastAltaSync('CATALOG_UPDATED', { id, purged: true });
                setMsg('cat-msg', `Item custom ${id} dihapus total dari cache server.`);
            }
        } catch (err) {
            setMsg('cat-msg', err.message, true);
        } finally {
            isBusy = false;
        }
    }

    // --- 4. KUNCI PLAYER (OTOMATIS, LIHAT AKUN, EDIT 100%, & PEMULIHAN) ---
    let prLoadedDoc = null;
    let prLoadedBan = null;
    let prLoadedPkey = null;
    let prEditItems = [];
    let prEditSkills = [];
    let cachedBanSet = Object.create(null);

    function generateSecretPlayerKey() {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        const block = () => Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
        return `ALTA-KEY-${block()}-${block()}`;
    }

    function normalizePlayerKeyInput(raw) {
        return String(raw || '').trim().toUpperCase();
    }

    function buildSequentialClearedFloors(unlockedFloor) {
        const floor = Math.max(1, Math.min(100, parseInt(unlockedFloor, 10) || 1));
        const out = [];
        for (let f = 1; f < floor; f++) out.push(f);
        return out;
    }

    function populateRecoveryCatalogDropdowns(curWeapon = '', curArtifact = '') {
        const all = getMergedCatalogList().filter(x => (x.status || 'active').toLowerCase() !== 'deleted');
        const weapons = all.filter(x => x.slot === 'weapon' || x.category === 'WEAPON');
        const artifacts = all.filter(x => x.slot === 'artifact' || x.category === 'ARMOR' || x.category === 'ITEM');
        const items = all.filter(x => x.category === 'WEAPON' || x.category === 'ARMOR' || x.category === 'ITEM' || x.slot === 'weapon' || x.slot === 'artifact');
        const skills = all.filter(x => x.category === 'SKILL' || x.sourceGroup === 'skill');

        const wSel = document.getElementById('pr-eq-weapon');
        const aSel = document.getElementById('pr-eq-artifact');
        const iSel = document.getElementById('pr-add-item-select');
        const sSel = document.getElementById('pr-add-skill-select');

        if (wSel) {
            let html = '<option value="">— Kosong / Tidak Ada —</option>';
            weapons.forEach(w => {
                html += `<option value="${escapeHtml(w.id)}">${escapeHtml(w.icon || '⚔️')} ${escapeHtml(w.name)} (${escapeHtml(w.id)})</option>`;
            });
            if (curWeapon && !weapons.some(w => w.id === curWeapon)) {
                html += `<option value="${escapeHtml(curWeapon)}">${escapeHtml(curWeapon)} (Terpasang)</option>`;
            }
            wSel.innerHTML = html;
            wSel.value = curWeapon || '';
        }
        if (aSel) {
            let html = '<option value="">— Kosong / Tidak Ada —</option>';
            artifacts.forEach(a => {
                html += `<option value="${escapeHtml(a.id)}">${escapeHtml(a.icon || '🧿')} ${escapeHtml(a.name)} (${escapeHtml(a.id)})</option>`;
            });
            if (curArtifact && !artifacts.some(a => a.id === curArtifact)) {
                html += `<option value="${escapeHtml(curArtifact)}">${escapeHtml(curArtifact)} (Terpasang)</option>`;
            }
            aSel.innerHTML = html;
            aSel.value = curArtifact || '';
        }
        if (iSel) {
            iSel.innerHTML = items.map(it => `<option value="${escapeHtml(it.id)}">${escapeHtml(it.icon || '📦')} ${escapeHtml(it.name)} (${escapeHtml(it.id)})</option>`).join('');
        }
        if (sSel) {
            sSel.innerHTML = skills.map(sk => `<option value="${escapeHtml(sk.id)}">${escapeHtml(sk.icon || '⚡')} ${escapeHtml(sk.name)} [${escapeHtml(sk.tier || 'Skill')}] (${escapeHtml(sk.id)})</option>`).join('');
        }
    }

    function renderRecoveryChips() {
        const itemsBox = document.getElementById('pr-items-chips');
        const itemsCnt = document.getElementById('pr-items-count');
        const skillsBox = document.getElementById('pr-skills-chips');
        const skillsCnt = document.getElementById('pr-skills-count');
        const all = getMergedCatalogList();
        const byId = Object.create(null);
        all.forEach(x => { byId[x.id] = x; });

        if (itemsCnt) itemsCnt.textContent = String(prEditItems.length);
        if (itemsBox) {
            itemsBox.innerHTML = prEditItems.length
                ? prEditItems.map((id, idx) => {
                    const meta = byId[id];
                    const label = meta ? `${meta.icon || '📦'} ${meta.name} (${id})` : id;
                    return `<span class="item-chip">${escapeHtml(label)}<button type="button" data-rm-item="${idx}" title="Hapus">×</button></span>`;
                }).join('')
                : '<span style="font-size:0.72rem;color:var(--muted);">Belum ada item.</span>';
            itemsBox.querySelectorAll('[data-rm-item]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const i = parseInt(btn.getAttribute('data-rm-item'), 10);
                    if (!Number.isNaN(i)) {
                        prEditItems.splice(i, 1);
                        renderRecoveryChips();
                    }
                });
            });
        }

        if (skillsCnt) skillsCnt.textContent = String(prEditSkills.length);
        if (skillsBox) {
            skillsBox.innerHTML = prEditSkills.length
                ? prEditSkills.map((sk, idx) => {
                    const name = (sk && sk.name) ? sk.name : (sk && sk.id ? String(sk.id) : 'Skill');
                    const tier = (sk && sk.tier) ? sk.tier : 'Skill';
                    const mpTxt = (sk && sk.type === 'Pasif') ? 'Pasif' : `${Number(sk && sk.mp) || 0} MP`;
                    return `<span class="item-chip">⚡ ${escapeHtml(name)} (${escapeHtml(tier)} · ${escapeHtml(mpTxt)})<button type="button" data-rm-skill="${idx}" title="Hapus">×</button></span>`;
                }).join('')
                : '<span style="font-size:0.72rem;color:var(--muted);">Belum ada skill.</span>';
            skillsBox.querySelectorAll('[data-rm-skill]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const i = parseInt(btn.getAttribute('data-rm-skill'), 10);
                    if (!Number.isNaN(i)) {
                        prEditSkills.splice(i, 1);
                        renderRecoveryChips();
                    }
                });
            });
        }
    }

    function addRecoveryItemFromSelect() {
        const sel = document.getElementById('pr-add-item-select');
        const id = sel ? String(sel.value || '').trim() : '';
        if (!id) return;
        if (!prEditItems.includes(id)) prEditItems.push(id);
        renderRecoveryChips();
    }

    function addRecoverySkillFromSelect() {
        const sel = document.getElementById('pr-add-skill-select');
        const id = sel ? String(sel.value || '').trim() : '';
        if (!id) return;
        const item = kvItemsMap[id] || legacyById[id] || null;
        if (!item) return;
        const already = prEditSkills.some(s => (s.catalogId && s.catalogId === id) || (s.name && s.name === item.name && s.tier === (item.tier || 'Skill')));
        if (already) return setMsg('pr-msg', `Skill "${item.name}" sudah dimiliki akun.`, true, true);
        const typeVal = item.type || (item.effectType === 'passive' ? 'Pasif' : 'Aktif');
        const skillObj = {
            id: Date.now() + Math.floor(Math.random() * 1000),
            catalogId: item.id,
            name: item.name,
            tier: item.tier || 'Skill',
            type: typeVal,
            effectKind: item.effectKind || (item.effectType === 'heal' ? 'heal' : item.effectType === 'buff' ? 'buff' : item.effectType === 'dmg_mag' ? 'dmg_mag' : 'dmg_phys'),
            mp: typeVal === 'Pasif' ? 0 : (Number(item.mp) || 0),
            passiveStat: item.passiveStat || 'mpRegen',
            passiveVal: Number(item.passiveVal) || 1
        };
        if (item.tierCode) skillObj.tierCode = item.tierCode;
        if (item.skillKind) skillObj.skillKind = item.skillKind;
        if (item.cooldownSec || item.cdSec) skillObj.cdSec = Number(item.cooldownSec || item.cdSec) || 0;
        if (item.meta) skillObj.meta = item.meta;
        if (item.spec && typeof item.spec === 'object') skillObj.spec = JSON.parse(JSON.stringify(item.spec));
        if (item.stats && typeof item.stats === 'object') skillObj.stats = JSON.parse(JSON.stringify(item.stats));
        if (item.effect) skillObj.desc = item.effect;
        prEditSkills.push(skillObj);
        renderRecoveryChips();
    }

    function renderAccountOverview(doc, banDoc = null, pkeyDoc = null) {
        const box = document.getElementById('pr-account-overview');
        if (!box) return;
        if (!doc || typeof doc !== 'object') {
            box.classList.add('hidden');
            box.innerHTML = '';
            return;
        }
        const sd = (doc.saveData && typeof doc.saveData === 'object') ? doc.saveData : {};
        const pl = (sd.player && typeof sd.player === 'object') ? sd.player : {};
        const sr = (sd.showroom && typeof sd.showroom === 'object') ? sd.showroom : {};
        const alloc = (pl.alloc && typeof pl.alloc === 'object') ? pl.alloc : {};
        const pots = (pl.potions && typeof pl.potions === 'object') ? pl.potions : {};
        const mats = (pl.materials && typeof pl.materials === 'object') ? pl.materials : {};
        const eq = (pl.equip && typeof pl.equip === 'object') ? pl.equip : {};

        const aid = doc.accountId || sd.accountId || '';
        const pname = doc.playerName || pl.name || 'Petualang ALTA';
        const activeKey = doc.activeKey || '';
        const keyActive = !(pkeyDoc && pkeyDoc.active === false);
        const autoFlag = doc.autoApplyNewKey !== false;
        const lv = doc.level || pl.level || 1;
        const gold = Number(doc.gold ?? pl.gold ?? 0).toLocaleString('id-ID');
        const floor = Number(doc.unlockedFloor ?? pl.unlockedFloor ?? 1);
        const hiFloor = Number(pl.highestFloor ?? floor);
        const clearedCnt = Array.isArray(pl.clearedFloors) ? pl.clearedFloors.length : Math.max(0, floor - 1);
        const kasVal = Number(sr.kasRp ?? sr.goldVault ?? 0).toLocaleString('id-ID');
        const rankTier = String(doc.rankTier || pl.rankTier || 'F').toUpperCase();
        const rankStars = Math.max(0, parseInt(doc.rankStars ?? pl.rankStars, 10) || 0);
        const isCheat = Boolean(doc.cheatFlagged);
        const syncStr = doc.updatedAt ? new Date(doc.updatedAt).toLocaleString('id-ID') : '-';
        const backupStr = doc.previousBackupAt ? new Date(doc.previousBackupAt).toLocaleString('id-ID') : 'Belum ada';
        const ok = isAuthorized();

        const keyPill = !activeKey
            ? '<span class="pill">BELUM ADA KUNCI</span>'
            : (!keyActive
                ? '<span class="pill pill-err">KUNCI NONAKTIF</span>'
                : (autoFlag ? '<span class="pill pill-ok">KUNCI AKTIF · AUTO</span>' : '<span class="pill pill-warn">KUNCI AKTIF</span>'));

        const banPill = banDoc
            ? `<span class="pill pill-err">BANNED (${escapeHtml(banDoc.mode || 'BAN')})</span>`
            : '<span class="pill pill-ok">AKUN BERSIH</span>';
        const cheatPill = isCheat ? '<span class="pill pill-err">🚨 TERINDIKASI CHEAT</span>' : '';
        const rankPill = `<span class="pill pill-cyan">🎖️ Rank ${escapeHtml(rankTier)} · ⭐ ${rankStars}</span>`;

        box.classList.remove('hidden');
        box.innerHTML = `
            <div class="row" style="margin-bottom:6px;">
                <strong style="color:#fde68a;">👁️ Profil Lengkap: ${escapeHtml(pname)}</strong>
                <div class="row-wrap" style="gap:4px;">${rankPill}${cheatPill}${keyPill}${banPill}</div>
            </div>
            <div class="mono" style="font-size:0.73rem;color:#cbd5e1;">ID: ${escapeHtml(aid)} · Sync: ${escapeHtml(syncStr)}</div>
            <code class="mono key-badge">${escapeHtml(activeKey || 'BELUM ADA KUNCI')}</code>
            <div class="row-wrap" style="margin-bottom:8px;">
                <button type="button" class="btn btn-sm btn-cyan" id="ov-copy-key" ${activeKey ? '' : 'disabled'}>📋 Salin Kunci</button>
                <button type="button" class="btn btn-sm btn-primary" id="ov-rotate-key" data-kv-admin-btn ${ok ? '' : 'disabled'}>🔄 Ganti Kunci Otomatis</button>
                ${activeKey ? `<button type="button" class="btn btn-sm ${keyActive ? 'btn-danger' : 'btn-emerald'}" id="ov-toggle-key" data-kv-admin-btn ${ok ? '' : 'disabled'}>${keyActive ? '🔒 Nonaktifkan Kunci' : '🔓 Aktifkan Kunci'}</button>` : ''}
                ${banDoc ? `<button type="button" class="btn btn-sm btn-emerald" id="ov-unban-btn" data-kv-admin-btn ${ok ? '' : 'disabled'}>✅ Cabut Ban</button>` : ''}
                <button type="button" class="btn btn-sm btn-danger" id="ov-punish-cheat" data-kv-admin-btn ${ok ? '' : 'disabled'}>🔥 Hancurkan Gold Asli</button>
            </div>
            <div class="acc-grid">
                <div class="acc-stat"><span class="lbl-sm">Job &amp; Elemen</span><span class="val-sm">${escapeHtml(pl.job || 'Adventurer')} · ${escapeHtml(pl.element || 'Api')}</span></div>
                <div class="acc-stat"><span class="lbl-sm">Level / Rank / ⭐</span><span class="val-sm">Lv.${lv} · Rank ${escapeHtml(rankTier)} · ⭐ ${rankStars}</span></div>
                <div class="acc-stat"><span class="lbl-sm">Gold &amp; Segel</span><span class="val-sm">🪙 ${gold} · Segel: ${Number(pl.sealed || 0)}</span></div>
                <div class="acc-stat"><span class="lbl-sm">Menara (Lantai)</span><span class="val-sm">Buka Lt.${floor} · Max Lt.${hiFloor} (${clearedCnt} clear)</span></div>
                <div class="acc-stat"><span class="lbl-sm">HP / MP</span><span class="val-sm">❤️ ${Math.round(Number(pl.hp || 0))} · 💧 ${Math.round(Number(pl.mp || 0))}${pl.exhausted ? ' (Lelah)' : ''}</span></div>
                <div class="acc-stat"><span class="lbl-sm">Stat Alloc</span><span class="val-sm">ATK ${alloc.atk||0} · DEF ${alloc.def||0} · AGI ${alloc.agi||0} · INT ${alloc.int||0} · VIT ${alloc.vit||0} · LUK ${alloc.luk||0}</span></div>
                <div class="acc-stat"><span class="lbl-sm">Equipment &amp; Tas</span><span class="val-sm">⚔️ ${escapeHtml(eq.weapon || '-')} · 🧿 ${escapeHtml(eq.artifact || '-')} · 🎒 ${Array.isArray(pl.items) ? pl.items.length : 0} item · ⚡ ${Array.isArray(pl.skills) ? pl.skills.length : 0} skill</span></div>
                <div class="acc-stat"><span class="lbl-sm">Ramuan &amp; Material</span><span class="val-sm">HP ${pots.hp||0} · MP ${pots.mp||0} · O₂ ${pots.o2||0} · Elx ${pots.elixir||0} · Shard ${mats.elemShards||0}</span></div>
                <div class="acc-stat"><span class="lbl-sm">Showroom</span><span class="val-sm">Kas Rp ${kasVal} · Hari ${sr.hariBisnis || 1} · Garasi ${Array.isArray(sr.garasi) ? sr.garasi.length : 0}</span></div>
                <div class="acc-stat"><span class="lbl-sm">Backup Terakhir</span><span class="val-sm">${escapeHtml(backupStr)}</span></div>
            </div>
        `;

        const copyBtn = document.getElementById('ov-copy-key');
        if (copyBtn) copyBtn.addEventListener('click', () => copyPlayerKey(activeKey));
        const rotBtn = document.getElementById('ov-rotate-key');
        if (rotBtn) rotBtn.addEventListener('click', () => rotatePlayerKey1to1(aid, pname));
        const togBtn = document.getElementById('ov-toggle-key');
        if (togBtn) togBtn.addEventListener('click', () => togglePlayerKeyActive(aid, activeKey, !keyActive));
        const unbanBtn = document.getElementById('ov-unban-btn');
        if (unbanBtn) unbanBtn.addEventListener('click', async () => {
            await quickUnban(aid);
            await loadPlayerForRecovery(aid);
        });
        const punishBtn = document.getElementById('ov-punish-cheat');
        if (punishBtn) punishBtn.addEventListener('click', async () => {
            await punishCheatPlayer(aid, 'ADMIN_PANEL_1TO1_DESTROY');
            await refreshPlayerKeys();
            await loadPlayerForRecovery(aid);
        });
    }

    function populateRecoveryFormFromSave(accId, saveObj, docMeta = {}) {
        const sd = (saveObj && typeof saveObj === 'object') ? JSON.parse(JSON.stringify(saveObj)) : {};
        const pl = (sd.player && typeof sd.player === 'object') ? sd.player : {};
        const sr = (sd.showroom && typeof sd.showroom === 'object') ? sd.showroom : {};
        const alloc = (pl.alloc && typeof pl.alloc === 'object') ? pl.alloc : {};
        const pots = (pl.potions && typeof pl.potions === 'object') ? pl.potions : {};
        const mats = (pl.materials && typeof pl.materials === 'object') ? pl.materials : {};
        const eq = (pl.equip && typeof pl.equip === 'object') ? pl.equip : {};

        document.getElementById('pr-acc-id').value = accId;
        document.getElementById('pr-name').value = pl.name || docMeta.playerName || '';
        document.getElementById('pr-age').value = pl.age || '';
        document.getElementById('pr-title').value = pl.title || 'Pendatang Baru';
        document.getElementById('pr-job').value = pl.job || 'Warrior';
        document.getElementById('pr-element').value = pl.element || 'Api';
        const lv = Math.max(1, Math.min(120, Number(pl.level ?? docMeta.level) || 1));
        const fl = Math.max(1, Math.min(100, Number(pl.unlockedFloor ?? docMeta.unlockedFloor) || 1));
        const hi = Math.max(fl, Math.min(100, Number(pl.highestFloor ?? fl) || fl));
        document.getElementById('pr-level').value = lv;
        document.getElementById('pr-exp').value = Math.max(0, Number(pl.exp) || 0);
        document.getElementById('pr-sp').value = Math.max(0, Number(pl.sp) || 0);
        document.getElementById('pr-gold').value = Math.max(0, Number(pl.gold ?? docMeta.gold ?? 0) || 0);
        document.getElementById('pr-floor').value = fl;
        document.getElementById('pr-highest-floor').value = hi;
        document.getElementById('pr-hp').value = Math.max(0, Math.round(Number(pl.hp) || 0));
        document.getElementById('pr-mp').value = Math.max(0, Number(Number(pl.mp || 0).toFixed(2)) || 0);
        document.getElementById('pr-sealed').value = Math.max(0, Number(pl.sealed) || 0);
        document.getElementById('pr-exhausted').checked = Boolean(pl.exhausted);

        document.getElementById('pr-atk').value = Math.max(0, Number(alloc.atk) || 0);
        document.getElementById('pr-def').value = Math.max(0, Number(alloc.def) || 0);
        document.getElementById('pr-agi').value = Math.max(0, Number(alloc.agi) || 0);
        document.getElementById('pr-int').value = Math.max(0, Number(alloc.int) || 0);
        document.getElementById('pr-vit').value = Math.max(0, Number(alloc.vit) || 0);
        document.getElementById('pr-luk').value = Math.max(0, Number(alloc.luk) || 0);

        document.getElementById('pr-pot-hp').value = Math.max(0, Number(pots.hp) || 0);
        document.getElementById('pr-pot-mp').value = Math.max(0, Number(pots.mp) || 0);
        document.getElementById('pr-pot-o2').value = Math.max(0, Number(pots.o2) || 0);
        document.getElementById('pr-pot-elixir').value = Math.max(0, Number(pots.elixir) || 0);

        document.getElementById('pr-mat-shards').value = Math.max(0, Number(mats.elemShards) || 0);
        document.getElementById('pr-mat-lock').value = Math.max(0, Number(mats.appraisalLock) || 0);

        document.getElementById('pr-sr-kas').value = Math.max(0, Number(sr.kasRp ?? sr.goldVault ?? 25000000) || 0);
        document.getElementById('pr-sr-day').value = Math.max(1, Number(sr.hariBisnis) || 1);
        document.getElementById('pr-sr-rating').value = Number(sr.rating) || 3.0;

        prEditItems = Array.isArray(pl.items) ? pl.items.map(x => String(x)).filter(Boolean) : [];
        prEditSkills = Array.isArray(pl.skills) ? JSON.parse(JSON.stringify(pl.skills)) : [];
        populateRecoveryCatalogDropdowns(eq.weapon || '', eq.artifact || '');
        renderRecoveryChips();
        document.getElementById('pr-raw-json').value = JSON.stringify(sd, null, 2);
    }

    function buildSaveDataFromRecoveryForm(accId, baseSaveInput) {
        const baseSave = (baseSaveInput && typeof baseSaveInput === 'object')
            ? JSON.parse(JSON.stringify(baseSaveInput))
            : {};
        if (!baseSave.player || typeof baseSave.player !== 'object') baseSave.player = {};
        if (!baseSave.player.alloc || typeof baseSave.player.alloc !== 'object') baseSave.player.alloc = {};
        if (!baseSave.player.potions || typeof baseSave.player.potions !== 'object') baseSave.player.potions = {};
        if (!baseSave.player.materials || typeof baseSave.player.materials !== 'object') baseSave.player.materials = {};
        if (!baseSave.player.equip || typeof baseSave.player.equip !== 'object') baseSave.player.equip = {};
        if (!baseSave.showroom || typeof baseSave.showroom !== 'object') baseSave.showroom = {};

        const name = String(document.getElementById('pr-name').value || '').trim() || 'Petualang ALTA';
        const level = Math.max(1, Math.min(120, parseInt(document.getElementById('pr-level').value, 10) || 1));
        const gold = Math.max(0, Math.floor(Number(document.getElementById('pr-gold').value) || 0));
        const floor = Math.max(1, Math.min(100, parseInt(document.getElementById('pr-floor').value, 10) || 1));
        const hiFloor = Math.max(floor, Math.min(100, parseInt(document.getElementById('pr-highest-floor').value, 10) || floor));

        const pl = baseSave.player;
        baseSave.accountId = accId;
        pl.name = name;
        pl.age = String(document.getElementById('pr-age').value || '').trim();
        pl.title = String(document.getElementById('pr-title').value || '').trim() || 'Pendatang Baru';
        pl.job = document.getElementById('pr-job').value || 'Warrior';
        pl.element = document.getElementById('pr-element').value || 'Api';
        pl.level = level;
        pl.exp = Math.max(0, parseInt(document.getElementById('pr-exp').value, 10) || 0);
        pl.sp = Math.max(0, parseInt(document.getElementById('pr-sp').value, 10) || 0);
        pl.gold = gold;
        pl.unlockedFloor = floor;
        pl.highestFloor = hiFloor;
        pl.clearedFloors = buildSequentialClearedFloors(floor);
        pl.hp = Math.max(0, Math.round(Number(document.getElementById('pr-hp').value) || 0));
        pl.mp = Math.max(0, Number(Number(document.getElementById('pr-mp').value || 0).toFixed(2)) || 0);
        pl.sealed = Math.max(0, parseInt(document.getElementById('pr-sealed').value, 10) || 0);
        pl.exhausted = Boolean(document.getElementById('pr-exhausted').checked);

        pl.alloc.atk = Math.max(0, parseInt(document.getElementById('pr-atk').value, 10) || 0);
        pl.alloc.def = Math.max(0, parseInt(document.getElementById('pr-def').value, 10) || 0);
        pl.alloc.agi = Math.max(0, parseInt(document.getElementById('pr-agi').value, 10) || 0);
        pl.alloc.int = Math.max(0, parseInt(document.getElementById('pr-int').value, 10) || 0);
        pl.alloc.vit = Math.max(0, parseInt(document.getElementById('pr-vit').value, 10) || 0);
        pl.alloc.luk = Math.max(0, parseInt(document.getElementById('pr-luk').value, 10) || 0);

        pl.potions.hp = Math.max(0, parseInt(document.getElementById('pr-pot-hp').value, 10) || 0);
        pl.potions.mp = Math.max(0, parseInt(document.getElementById('pr-pot-mp').value, 10) || 0);
        pl.potions.o2 = Math.max(0, parseInt(document.getElementById('pr-pot-o2').value, 10) || 0);
        pl.potions.elixir = Math.max(0, parseInt(document.getElementById('pr-pot-elixir').value, 10) || 0);

        pl.materials.elemShards = Math.max(0, parseInt(document.getElementById('pr-mat-shards').value, 10) || 0);
        pl.materials.appraisalLock = Math.max(0, parseInt(document.getElementById('pr-mat-lock').value, 10) || 0);

        const eqW = document.getElementById('pr-eq-weapon').value || null;
        const eqA = document.getElementById('pr-eq-artifact').value || null;
        const itemsOut = Array.from(new Set(prEditItems.filter(Boolean)));
        if (eqW && !itemsOut.includes(eqW)) itemsOut.push(eqW);
        if (eqA && !itemsOut.includes(eqA)) itemsOut.push(eqA);
        pl.items = itemsOut;
        pl.equip = { weapon: eqW, artifact: eqA };
        pl.skills = JSON.parse(JSON.stringify(prEditSkills));

        baseSave.showroom.kasRp = Math.max(0, Math.round(Number(document.getElementById('pr-sr-kas').value) || 0));
        baseSave.showroom.hariBisnis = Math.max(1, parseInt(document.getElementById('pr-sr-day').value, 10) || 1);
        baseSave.showroom.rating = Math.min(5, Math.max(1, Number(document.getElementById('pr-sr-rating').value) || 3));
        baseSave.savedAt = Date.now();
        return baseSave;
    }

    function syncRecoveryFormToJson() {
        const accId = String(document.getElementById('pr-acc-id').value || '').trim().toUpperCase() || 'ALTA-TARGET';
        const base = (prLoadedDoc && prLoadedDoc.accountId === accId && prLoadedDoc.saveData) ? prLoadedDoc.saveData : {};
        const merged = buildSaveDataFromRecoveryForm(accId, base);
        document.getElementById('pr-raw-json').value = JSON.stringify(merged, null, 2);
        setMsg('pr-msg', 'Form berhasil ditarik ke JSON Save 100%.', false, true);
    }

    function applyRecoveryJsonToForm() {
        const accId = String(document.getElementById('pr-acc-id').value || '').trim().toUpperCase();
        try {
            const parsed = JSON.parse(document.getElementById('pr-raw-json').value || '{}');
            if (!parsed || typeof parsed !== 'object') throw new Error('JSON harus berupa objek.');
            populateRecoveryFormFromSave(accId || parsed.accountId || '', parsed, prLoadedDoc || {});
            setMsg('pr-msg', 'JSON berhasil dimuat ke form editor!', false, true);
        } catch (err) {
            setMsg('pr-msg', 'JSON tidak valid: ' + err.message, true);
        }
    }

    async function refreshPlayerKeys() {
        const box = document.getElementById('player-keys-list');
        try {
            const [keys, banKeys] = await Promise.all([
                workerKvList('player:'),
                workerKvList('banlist:').catch(() => [])
            ]);
            const nextBan = Object.create(null);
            banKeys.forEach(k => { nextBan[k.replace(/^banlist:/, '').toUpperCase()] = true; });
            cachedBanSet = nextBan;

            const loaded = [];
            await runPool(keys, 6, async (k) => {
                const val = await workerKvGet(k).catch(() => null);
                if (val && typeof val === 'object') {
                    const accountId = val.accountId || k.replace(/^player:/, '');
                    loaded.push({ ...val, accountId });
                }
            });
            cachedPlayerRecords = loaded.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
            renderPlayerKeysList();
        } catch (err) {
            box.innerHTML = `<div class="card status-text status-err">Gagal memuat data player: ${escapeHtml(err.message)}</div>`;
        }
    }

    let selectedDeletePlayerIds = new Set();

    function updateBulkDeleteCounter() {
        const el = document.getElementById('pk-bulk-count');
        if (el) el.textContent = `${selectedDeletePlayerIds.size} dipilih`;
    }

    function toggleSelectAllPlayers(selectAll) {
        const boxes = document.querySelectorAll('#player-keys-list [data-pk-select]');
        boxes.forEach(cb => {
            const aid = cb.getAttribute('data-pk-select');
            cb.checked = Boolean(selectAll);
            if (selectAll && aid) selectedDeletePlayerIds.add(aid);
            else if (aid) selectedDeletePlayerIds.delete(aid);
        });
        updateBulkDeleteCounter();
    }

    async function deleteSinglePlayerAdmin(accountId) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const typed = window.prompt(`HAPUS AKUN PERMANEN (${accountId})?\nSeluruh Gold pemain akan dikembalikan 1:1 ke Brankas Admin & disegel di Blockchain v17.\n\nKetik HAPUS AKUN untuk konfirmasi:`);
        if (String(typed || '').trim().toUpperCase() !== 'HAPUS AKUN') {
            return setMsg('pk-msg', 'Penghapusan akun dibatalkan (konfirmasi tidak cocok).', true);
        }
        try {
            const res = await workerApiFetch('/api/admin/player/delete', {
                method: 'POST',
                body: { accountId }
            });
            selectedDeletePlayerIds.delete(accountId);
            if (res && res.vault) cachedEconomyVault = res.vault;
            cachedPlayerRecords = cachedPlayerRecords.filter(p => p && p.accountId !== accountId);
            setMsg('pk-msg', `🗑️ Akun ${accountId} dihapus! 🪙 ${Number(res.returnedGold || 0).toLocaleString('id-ID')} Gold kembali 1:1 ke Brankas Admin.`);
            await syncAdminBootstrap({ silent: true });
            renderPlayerKeysList();
        } catch (err) {
            setMsg('pk-msg', 'Gagal menghapus akun: ' + err.message, true);
        }
    }

    async function bulkDeleteSelectedPlayers() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const ids = Array.from(selectedDeletePlayerIds);
        if (!ids.length) return setMsg('pk-msg', 'Centang minimal 1 akun pemain di bawah terlebih dahulu.', true);
        const confirmText = String(document.getElementById('pk-bulk-confirm')?.value || '').trim();
        if (confirmText.toUpperCase() !== 'HAPUS AKUN') {
            return setMsg('pk-msg', 'Konfirmasi ketik wajib persis "HAPUS AKUN".', true);
        }
        try {
            const res = await workerApiFetch('/api/admin/players/bulk-delete', {
                method: 'POST',
                body: { accountIds: ids, confirmText }
            });
            selectedDeletePlayerIds.clear();
            const cInp = document.getElementById('pk-bulk-confirm');
            if (cInp) cInp.value = '';
            if (res && res.vault) cachedEconomyVault = res.vault;
            const deletedSet = new Set(res.deletedIds || ids);
            cachedPlayerRecords = cachedPlayerRecords.filter(p => p && !deletedSet.has(p.accountId));
            setMsg('pk-msg', `🗑️ ${res.deletedCount || 0} akun dihapus massal! 🪙 ${Number(res.totalReturnedGold || 0).toLocaleString('id-ID')} Gold kembali 1:1 ke Brankas.`);
            await syncAdminBootstrap({ silent: true });
            renderPlayerKeysList();
        } catch (err) {
            setMsg('pk-msg', 'Gagal hapus massal: ' + err.message, true);
        }
    }

    function renderPlayerKeysList() {
        const box = document.getElementById('player-keys-list');
        const q = String(document.getElementById('pk-search').value || '').trim().toLowerCase();
        const filtered = cachedPlayerRecords.filter(p => {
            if (!q) return true;
            const sd = (p.saveData && typeof p.saveData === 'object') ? p.saveData : {};
            const pl = (sd.player && typeof sd.player === 'object') ? sd.player : {};
            const hay = `${p.accountId || ''} ${p.playerName || ''} ${pl.name || ''} ${pl.job || ''} ${p.activeKey || ''}`.toLowerCase();
            return hay.includes(q);
        });

        if (!filtered.length) {
            box.innerHTML = '<div class="card status-text">Belum ada data akun player di server KV.</div>';
            updateBulkDeleteCounter();
            return;
        }

        const ok = isAuthorized();
        box.innerHTML = filtered.map(p => {
            const rawAid = String(p.accountId || '');
            const rawName = String(p.playerName || 'Petualang ALTA');
            const rawKey = String(p.activeKey || '');
            const aid = escapeHtml(rawAid);
            const pname = escapeHtml(rawName);
            const akey = escapeHtml(rawKey || 'BELUM ADA KUNCI');
            const sd = (p.saveData && typeof p.saveData === 'object') ? p.saveData : {};
            const pl = (sd.player && typeof sd.player === 'object') ? sd.player : {};
            const lv = p.level || pl.level || 1;
            const gold = Number(p.gold ?? pl.gold ?? 0).toLocaleString('id-ID');
            const floor = Number(p.unlockedFloor ?? pl.unlockedFloor ?? 1);
            const job = escapeHtml(pl.job || p.job || 'Adventurer');
            const elName = escapeHtml(pl.element || 'Api');
            const rankTier = escapeHtml(String(p.rankTier || pl.rankTier || 'F').toUpperCase());
            const rankStars = Math.max(0, parseInt(p.rankStars ?? pl.rankStars, 10) || 0);
            const itemCnt = Array.isArray(pl.items) ? pl.items.length : 0;
            const skillCnt = Array.isArray(pl.skills) ? pl.skills.length : 0;
            const srRaw = sd.showroom && Number(sd.showroom.kasRp ?? sd.showroom.goldVault);
            const srKas = srRaw ? ` · SR Rp ${Number(srRaw).toLocaleString('id-ID')}` : '';
            const upd = p.updatedAt ? new Date(p.updatedAt).toLocaleString('id-ID') : '-';
            const isBanned = Boolean(cachedBanSet[rawAid.toUpperCase()]);
            const isCheat = Boolean(p.cheatFlagged);
            const hasBackup = Boolean(p.previousSaveData && p.previousSaveData.player);
            const autoBadge = rawKey ? (p.autoApplyNewKey === false ? '<span class="pill pill-warn">MANUAL</span>' : '<span class="pill pill-ok">OTOMATIS</span>') : '';
            const banBadge = isBanned ? '<span class="pill pill-err">BANNED</span>' : '';
            const cheatBadge = isCheat ? '<span class="pill pill-err">🚨 TERINDIKASI CHEAT</span>' : '';
            const rankBadge = `<span class="pill pill-cyan">🎖️ ${rankTier} · ⭐ ${rankStars}</span>`;
            const backupBadge = hasBackup ? '<span class="pill pill-cyan">BACKUP</span>' : '';
            const isChecked = selectedDeletePlayerIds.has(rawAid) ? 'checked' : '';

            return `
                <div class="card" style="${isCheat ? 'border-color:rgba(244,63,94,0.55);' : ''}">
                    <div class="row" style="margin-bottom:4px;">
                        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
                            <input type="checkbox" data-pk-select="${aid}" ${isChecked} style="width:auto;margin:0;">
                            <strong>🗝️ ${pname}</strong>
                        </label>
                        <div class="row-wrap" style="gap:4px;">${cheatBadge}${banBadge}${rankBadge}${backupBadge}${autoBadge}<span class="pill pill-ok">Lv.${lv} · 🪙 ${gold}</span></div>
                    </div>
                    <div class="mono status-text" style="background:none;border:none;padding:0;margin-bottom:3px;">ID: ${aid} · ${job} (${elName}) · Lantai ${floor}${srKas}</div>
                    <div class="status-text" style="background:none;border:none;padding:0;margin-bottom:5px;font-size:0.71rem;">HP ${Math.round(Number(pl.hp || 0))} · MP ${Math.round(Number(pl.mp || 0))} · 🎒 ${itemCnt} Item · ⚡ ${skillCnt} Skill · Sync: ${escapeHtml(upd)}</div>
                    <code class="mono key-badge">${akey}</code>
                    <div class="row-wrap">
                        <button type="button" class="btn btn-sm btn-cyan" data-pk-copy="${escapeHtml(rawKey)}" ${rawKey ? '' : 'disabled'}>📋 Salin Kunci</button>
                        <button type="button" class="btn btn-sm btn-emerald" data-pk-load="${aid}">👁️ Lihat / Edit 100%</button>
                        <button type="button" class="btn btn-sm btn-primary" data-kv-admin-btn ${ok ? '' : 'disabled'} data-pk-rotate="${aid}" data-pk-name="${pname}">🔄 Kunci Baru (Otomatis)</button>
                        ${hasBackup ? `<button type="button" class="btn btn-sm" data-kv-admin-btn ${ok ? '' : 'disabled'} data-pk-undo="${aid}">⏪ Kembalikan Backup</button>` : ''}
                        <button type="button" class="btn btn-sm btn-danger" data-kv-admin-btn ${ok ? '' : 'disabled'} data-pk-punish="${aid}">🔥 Hancurkan Gold Asli</button>
                        <button type="button" class="btn btn-sm btn-danger" data-kv-admin-btn ${ok ? '' : 'disabled'} data-pk-delete="${aid}">🗑️ Hapus Akun</button>
                    </div>
                </div>
            `;
        }).join('');

        box.querySelectorAll('[data-pk-select]').forEach(cb => cb.addEventListener('change', () => {
            const aid = cb.getAttribute('data-pk-select');
            if (!aid) return;
            if (cb.checked) selectedDeletePlayerIds.add(aid);
            else selectedDeletePlayerIds.delete(aid);
            updateBulkDeleteCounter();
        }));
        updateBulkDeleteCounter();
        box.querySelectorAll('[data-pk-copy]').forEach(b => b.addEventListener('click', () => copyPlayerKey(b.getAttribute('data-pk-copy'))));
        box.querySelectorAll('[data-pk-load]').forEach(b => b.addEventListener('click', () => loadPlayerForRecovery(b.getAttribute('data-pk-load'))));
        box.querySelectorAll('[data-pk-rotate]').forEach(b => b.addEventListener('click', () => rotatePlayerKey1to1(b.getAttribute('data-pk-rotate'), b.getAttribute('data-pk-name'))));
        box.querySelectorAll('[data-pk-undo]').forEach(b => b.addEventListener('click', () => restorePreviousAccountSnapshot(b.getAttribute('data-pk-undo'))));
        box.querySelectorAll('[data-pk-punish]').forEach(b => b.addEventListener('click', async () => {
            await punishCheatPlayer(b.getAttribute('data-pk-punish'), 'ADMIN_PANEL_1TO1_DESTROY');
            await refreshPlayerKeys();
        }));
        box.querySelectorAll('[data-pk-delete]').forEach(b => b.addEventListener('click', async () => {
            await deleteSinglePlayerAdmin(b.getAttribute('data-pk-delete'));
        }));
    }

    async function loadPlayerForRecovery(accIdOpt) {
        const accId = String(accIdOpt || document.getElementById('pr-acc-id').value || '').trim().toUpperCase();
        if (!accId) return setMsg('pr-msg', 'Masukkan ID Akun Target (ALTA-XXXXXX).', true);
        document.getElementById('pr-acc-id').value = accId;
        try {
            const [doc, banDoc] = await Promise.all([
                workerKvGet(`player:${accId}`).catch(() => null),
                workerKvGet(`banlist:${accId}`).catch(() => null)
            ]);
            if (!doc || typeof doc !== 'object') {
                prLoadedDoc = null;
                prLoadedBan = banDoc;
                prLoadedPkey = null;
                document.getElementById('pr-btn-undo').disabled = true;
                renderAccountOverview(null, null, null);
                populateRecoveryCatalogDropdowns('', '');
                return setMsg('pr-msg', `Data server untuk ${accId} belum ada (Anda tetap bisa mengisi form atau menyalin dari ID lama).`, true);
            }
            const pkeyDoc = doc.activeKey ? await workerKvGet(`pkey:${doc.activeKey}`).catch(() => null) : null;
            prLoadedDoc = doc;
            prLoadedBan = banDoc;
            prLoadedPkey = pkeyDoc;
            document.getElementById('pr-btn-undo').disabled = !(isAuthorized() && doc.previousSaveData && doc.previousSaveData.player);

            renderAccountOverview(doc, banDoc, pkeyDoc);
            populateRecoveryFormFromSave(accId, doc.saveData || {}, doc);

            if (Object.keys(kvItemsMap).length === 0) {
                workerKvList(CAT_PREFIX).then(async keys => {
                    if (!keys.length) return;
                    await runPool(keys, 8, async k => {
                        const val = await workerKvGet(k).catch(() => null);
                        if (val && typeof val === 'object') {
                            const id = val.id || k.slice(CAT_PREFIX.length);
                            kvItemsMap[id] = { ...val, id };
                        }
                    });
                    const pl = (doc.saveData && doc.saveData.player) || {};
                    const eq = pl.equip || {};
                    populateRecoveryCatalogDropdowns(eq.weapon || '', eq.artifact || '');
                    renderRecoveryChips();
                }).catch(() => {});
            }

            setMsg('pr-msg', `Akun ${accId} (${doc.playerName || (doc.saveData && doc.saveData.player && doc.saveData.player.name) || 'Petualang'}) berhasil dimuat ke Inspektor & Editor 100%.`, false, true);
            document.getElementById('pr-acc-id').scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch (err) {
            setMsg('pr-msg', 'Gagal memuat akun: ' + err.message, true);
        }
    }

    async function issueSignedVitalSpClaim(mode = 'apply') {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const accId = String(document.getElementById('pr-acc-id')?.value || '').trim().toUpperCase();
        if (!/^ALTA-[A-Z0-9]{4,12}$/.test(accId)) {
            return setMsg('pr-vsp-result', 'Masukkan ID Akun Target (ALTA-XXXXXX) yang valid di atas terlebih dahulu.', true);
        }
        const spDeltaRaw = document.getElementById('vsp-sp-delta')?.value;
        const spSetRaw = document.getElementById('vsp-sp-set')?.value;
        const allocMode = document.getElementById('vsp-alloc-mode')?.value || 'delta';
        const allocPatch = {};
        ['atk', 'def', 'agi', 'int', 'vit', 'luk'].forEach(k => {
            const v = document.getElementById(`vsp-${k}`)?.value;
            if (v !== '' && v !== null && v !== undefined && Number.isFinite(Number(v))) {
                allocPatch[k] = Math.max(0, Math.floor(Number(v)));
            }
        });
        const fullVital = mode === 'full_vital' ? true : Boolean(document.getElementById('vsp-full-vital')?.checked);
        const reason = String(document.getElementById('vsp-reason')?.value || '').trim() || `Klaim ${mode.toUpperCase()} oleh Admin`;
        try {
            setMsg('pr-vsp-result', 'Menandatangani klaim HMAC-SHA256 & menyegel ke Blockchain v16...', false, true);
            const res = await workerApiFetch('/api/admin/player/vital-sp', {
                method: 'POST',
                body: {
                    accountId: accId,
                    mode,
                    spDelta: (spDeltaRaw !== '' && spDeltaRaw !== undefined) ? Math.floor(Number(spDeltaRaw)) : 0,
                    spSet: (spSetRaw !== '' && spSetRaw !== undefined) ? Math.floor(Number(spSetRaw)) : null,
                    allocMode,
                    allocPatch,
                    fullVital,
                    clearExhausted: fullVital,
                    reason
                }
            });
            const cl = res && res.claim ? res.claim : {};
            const blk = res && res.chainBlock ? res.chainBlock : {};
            setMsg('pr-vsp-result', `🔐 Klaim 1-Kali Terbit (${cl.claimId || '-'}) • HMAC ${(cl.hmacSignature || '').slice(0, 14)}… • Blok #${blk.index ?? '-'} • Menunggu sinkronisasi pemain.`);
            await loadPlayerForRecovery(accId).catch(() => {});
        } catch (err) {
            setMsg('pr-vsp-result', 'Gagal menerbitkan klaim Vital/SP: ' + err.message, true);
        }
    }

    async function persistPlayerSaveDocument(accId, existingDoc, nextSaveData, successMsg) {
        const pl = (nextSaveData && nextSaveData.player) ? nextSaveData.player : {};
        const name = String(pl.name || existingDoc.playerName || 'Petualang ALTA').trim() || 'Petualang ALTA';
        const level = Math.max(1, Math.min(120, parseInt(pl.level, 10) || 1));
        const gold = Math.max(0, Math.floor(Number(pl.gold) || 0));
        const floor = Math.max(1, Math.min(100, parseInt(pl.unlockedFloor, 10) || 1));

        const payload = {
            ...existingDoc,
            accountId: accId,
            playerName: name,
            level,
            gold,
            unlockedFloor: floor,
            saveData: nextSaveData,
            forceCloudRestore: true,
            restoredAt: Date.now(),
            updatedAt: Date.now()
        };
        if (existingDoc && existingDoc.saveData && existingDoc.saveData.player) {
            payload.previousSaveData = JSON.parse(JSON.stringify(existingDoc.saveData));
            payload.previousBackupAt = Date.now();
        }
        await workerKvSet(`player:${accId}`, payload);
        markVaultDirty(true);
        scheduleAutoDriveBackupIfConnected();
        await refreshPlayerKeys();
        await loadPlayerForRecovery(accId);
        setMsg('pr-msg', successMsg);
    }

    async function saveRecoveredPlayerProgress() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const accId = String(document.getElementById('pr-acc-id').value || '').trim().toUpperCase();
        if (!/^ALTA-[A-Z0-9]{4,16}$/.test(accId)) return setMsg('pr-msg', 'Format ID Akun target harus ALTA-XXXXXX.', true);

        try {
            const existing = (await workerKvGet(`player:${accId}`).catch(() => null)) || {};
            const baseSave = (existing.saveData && typeof existing.saveData === 'object')
                ? existing.saveData
                : ((prLoadedDoc && prLoadedDoc.accountId === accId && prLoadedDoc.saveData) ? prLoadedDoc.saveData : {});
            const mergedSave = buildSaveDataFromRecoveryForm(accId, baseSave);
            const pl = mergedSave.player;
            await persistPlayerSaveDocument(
                accId,
                existing,
                mergedSave,
                `✓ Edit 100% akun ${accId} (${pl.name}, Lv.${pl.level}, 🪙 ${pl.gold.toLocaleString('id-ID')}, Lt.${pl.unlockedFloor}) disimpan & dipulihkan ke perangkat pemain!`
            );
        } catch (err) {
            setMsg('pr-msg', 'Gagal menyimpan edit akun: ' + err.message, true);
        }
    }

    async function saveRawJsonPlayerSave() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const accId = String(document.getElementById('pr-acc-id').value || '').trim().toUpperCase();
        if (!/^ALTA-[A-Z0-9]{4,16}$/.test(accId)) return setMsg('pr-msg', 'Format ID Akun target harus ALTA-XXXXXX.', true);
        let parsed;
        try {
            parsed = JSON.parse(document.getElementById('pr-raw-json').value || '');
        } catch (err) {
            return setMsg('pr-msg', 'JSON Save tidak valid: ' + err.message, true);
        }
        if (!parsed || typeof parsed !== 'object' || !parsed.player || typeof parsed.player !== 'object') {
            return setMsg('pr-msg', 'JSON Save wajib memiliki objek "player".', true);
        }
        parsed.accountId = accId;
        parsed.savedAt = Date.now();
        const floor = Math.max(1, Math.min(100, parseInt(parsed.player.unlockedFloor, 10) || 1));
        parsed.player.unlockedFloor = floor;
        if (!Array.isArray(parsed.player.clearedFloors) || parsed.player.clearedFloors.length < floor - 1) {
            parsed.player.clearedFloors = buildSequentialClearedFloors(floor);
        }
        try {
            const existing = (await workerKvGet(`player:${accId}`).catch(() => null)) || {};
            await persistPlayerSaveDocument(
                accId,
                existing,
                parsed,
                `✓ JSON Save 100% untuk ${accId} (${parsed.player.name || 'Petualang'}, Lv.${parsed.player.level || 1}) langsung diterapkan ke akun pemain!`
            );
        } catch (err) {
            setMsg('pr-msg', 'Gagal menyimpan JSON Save: ' + err.message, true);
        }
    }

    async function restorePreviousAccountSnapshot(accIdOpt) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const accId = String(accIdOpt || document.getElementById('pr-acc-id').value || '').trim().toUpperCase();
        if (!/^ALTA-[A-Z0-9]{4,16}$/.test(accId)) return setMsg('pr-msg', 'Pilih ID Akun target terlebih dahulu.', true);
        try {
            const existing = await workerKvGet(`player:${accId}`);
            if (!existing || !existing.previousSaveData || !existing.previousSaveData.player) {
                return setMsg('pr-msg', `Belum ada backup sebelumnya untuk ${accId}.`, true);
            }
            const restoredSave = JSON.parse(JSON.stringify(existing.previousSaveData));
            restoredSave.accountId = accId;
            restoredSave.savedAt = Date.now();
            const pl = restoredSave.player;
            await persistPlayerSaveDocument(
                accId,
                existing,
                restoredSave,
                `⏪ Akun ${accId} (${pl.name || 'Petualang'}, Lv.${pl.level || 1}) berhasil dikembalikan ke backup sebelumnya!`
            );
        } catch (err) {
            setMsg('pr-msg', 'Gagal mengembalikan backup: ' + err.message, true);
        }
    }

    async function migratePlayerSaveData() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const targetId = String(document.getElementById('pr-acc-id').value || '').trim().toUpperCase();
        const oldId = String(document.getElementById('pr-migrate-from').value || '').trim().toUpperCase();
        if (!/^ALTA-[A-Z0-9]{4,16}$/.test(targetId) || !/^ALTA-[A-Z0-9]{4,16}$/.test(oldId)) {
            return setMsg('pr-msg', 'Isi kedua ID Akun dengan format ALTA-XXXXXX.', true);
        }
        if (targetId === oldId) return setMsg('pr-msg', 'ID Lama dan ID Target tidak boleh sama.', true);
        try {
            const oldDoc = await workerKvGet(`player:${oldId}`);
            if (!oldDoc || !oldDoc.saveData) {
                return setMsg('pr-msg', `Save lengkap di ID lama ${oldId} tidak ditemukan di server.`, true);
            }
            const targetDoc = (await workerKvGet(`player:${targetId}`).catch(() => null)) || {};
            const migratedSave = JSON.parse(JSON.stringify(oldDoc.saveData));
            migratedSave.accountId = targetId;
            migratedSave.savedAt = Date.now();
            targetDoc.migratedFrom = oldId;
            await persistPlayerSaveDocument(
                targetId,
                targetDoc,
                migratedSave,
                `✓ Save penuh dari ${oldId} berhasil dikembalikan ke ${targetId} dengan Force Cloud Restore!`
            );
        } catch (err) {
            setMsg('pr-msg', 'Migrasi gagal: ' + err.message, true);
        }
    }

    async function copyPlayerKey(keyStr) {
        if (!keyStr || keyStr === 'BELUM ADA KUNCI') return;
        try {
            await navigator.clipboard.writeText(keyStr);
            setMsg('pk-msg', `Kunci ${keyStr} disalin!`);
        } catch {
            setMsg('pk-msg', `Salin manual kunci ini: ${keyStr}`);
        }
    }

    async function togglePlayerKeyActive(accountId, keyStr, makeActive) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        if (!accountId || !keyStr) return;
        try {
            const pkeyDoc = (await workerKvGet(`pkey:${keyStr}`).catch(() => null)) || { accountId, createdAt: Date.now() };
            await workerKvSet(`pkey:${keyStr}`, {
                ...pkeyDoc,
                accountId,
                active: Boolean(makeActive),
                updatedAt: Date.now()
            });
            markVaultDirty(true);
            scheduleAutoDriveBackupIfConnected();
            setMsg('pr-msg', makeActive
                ? `🔓 Kunci ${keyStr} (${accountId}) diaktifkan kembali!`
                : `🔒 Kunci ${keyStr} (${accountId}) dinonaktifkan sementara.`);
            await refreshPlayerKeys();
            await loadPlayerForRecovery(accountId);
        } catch (err) {
            setMsg('pr-msg', 'Gagal mengubah status kunci: ' + err.message, true);
        }
    }

    async function issueNewPlayerKeyFromForm() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const rawId = String(document.getElementById('pk-target-id').value || '').trim().toUpperCase();
        if (!rawId) return setMsg('pk-msg', 'Masukkan ID Akun Player (contoh: ALTA-XXXXXX).', true);
        const customName = String(document.getElementById('pk-target-name').value || '').trim();
        const customKey = normalizePlayerKeyInput(document.getElementById('pk-custom-key').value);
        if (customKey && !/^ALTA-KEY-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(customKey)) {
            return setMsg('pk-msg', 'Format Kunci Custom harus ALTA-KEY-XXXX-XXXX.', true);
        }
        const autoApply = document.getElementById('pk-auto-apply') ? document.getElementById('pk-auto-apply').checked : true;
        await rotatePlayerKey1to1(rawId, customName, customKey, autoApply);
        document.getElementById('pk-target-id').value = '';
        document.getElementById('pk-target-name').value = '';
        document.getElementById('pk-custom-key').value = '';
    }

    async function rotatePlayerKey1to1(accountId, overrideName = '', customKey = '', autoApply = true) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        if (isBusy) return;
        isBusy = true;
        try {
            const existing = (await workerKvGet(`player:${accountId}`).catch(() => null)) || {};
            const oldKey = existing.activeKey ? String(existing.activeKey).trim() : '';
            const newKey = (customKey && /^ALTA-KEY-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(customKey)) ? customKey : generateSecretPlayerKey();
            const playerName = overrideName || existing.playerName || 'Petualang ALTA';

            if (oldKey && oldKey !== newKey) {
                await workerKvDelete(`pkey:${oldKey}`).catch(() => {});
            }

            await workerKvSet(`pkey:${newKey}`, {
                accountId,
                playerName,
                active: true,
                issuedByAdmin: true,
                autoApply: Boolean(autoApply),
                createdAt: Date.now()
            });

            const updatedPlayer = {
                ...existing,
                accountId,
                playerName,
                activeKey: newKey,
                autoApplyNewKey: Boolean(autoApply),
                keyRotatedAt: Date.now(),
                updatedAt: existing.updatedAt || Date.now()
            };
            await workerKvSet(`player:${accountId}`, updatedPlayer);
            markVaultDirty(true);
            scheduleAutoDriveBackupIfConnected();

            try { await navigator.clipboard.writeText(newKey); } catch {}
            setMsg('pk-msg', `Kunci Baru untuk ${accountId} (${playerName}): ${newKey} — ${autoApply ? 'Langsung otomatis terganti di akun pemain tanpa input kunci manual!' : 'Kunci lama dicabut, pemain perlu input manual.'}`);
            await refreshPlayerKeys();
            if (String(document.getElementById('pr-acc-id').value || '').trim().toUpperCase() === accountId) {
                await loadPlayerForRecovery(accountId);
            }
        } catch (err) {
            setMsg('pk-msg', 'Gagal membuat kunci baru: ' + err.message, true);
        } finally {
            isBusy = false;
        }
    }

    // --- 5. SOCIAL & KILL-SWITCH (1x KLIK LANGSUNG KE KV) ---
    function onReleaseTimeChange(prefix) {
        updateDhmsPreview(prefix);
        renderReleaseOutput();
    }

    function buildReleasePayload() {
        const maxLobby = Math.max(2, Math.min(4, parseInt(document.getElementById('num-max-lobby').value, 10) || 4));
        const inviteTtl = Math.max(10, Math.round(combineDhmsToSeconds('rel-ttl')) || 120);
        const inviteCd = Math.max(1, Math.round(combineDhmsToSeconds('rel-cd')) || 15);
        const hbSec = Math.max(90, Math.min(120, Math.round(combineDhmsToSeconds('rel-hb')) || 90));
        return {
            version: String(document.getElementById('txt-min-ver').value || '15.0.0').trim(),
            updatedAt: Date.now(),
            social_system: {
                enabled: document.getElementById('chk-enabled').checked,
                friend_requests_enabled: document.getElementById('chk-friend-requests').checked,
                invite_enabled: document.getElementById('chk-invite').checked,
                lobby_creation_enabled: document.getElementById('chk-lobby-creation').checked,
                max_friends: Math.max(1, parseInt(document.getElementById('num-max-friends').value, 10) || 50),
                max_lobby_size: maxLobby,
                invite_ttl_seconds: inviteTtl,
                invite_cooldown_seconds: inviteCd,
                heartbeat_interval_seconds: hbSec,
                min_client_version: String(document.getElementById('txt-min-ver').value || '15.0.0').trim()
            }
        };
    }

    function renderReleaseOutput() {
        document.getElementById('out-release-json').value = JSON.stringify(buildReleasePayload(), null, 2);
    }

    async function loadReleaseFromKv() {
        try {
            const doc = await workerKvGet('config:release');
            if (!doc || !doc.social_system) {
                setDhmsInputs('rel-ttl', 120);
                setDhmsInputs('rel-cd', 15);
                setDhmsInputs('rel-hb', 90);
                return renderReleaseOutput();
            }
            const s = doc.social_system;
            document.getElementById('chk-enabled').checked = s.enabled !== false;
            document.getElementById('chk-friend-requests').checked = s.friend_requests_enabled !== false;
            document.getElementById('chk-invite').checked = s.invite_enabled !== false;
            document.getElementById('chk-lobby-creation').checked = s.lobby_creation_enabled !== false;
            document.getElementById('num-max-friends').value = s.max_friends || 50;
            document.getElementById('num-max-lobby').value = s.max_lobby_size || 4;
            document.getElementById('txt-min-ver').value = s.min_client_version || '15.0.0';
            setDhmsInputs('rel-ttl', s.invite_ttl_seconds ?? 120);
            setDhmsInputs('rel-cd', s.invite_cooldown_seconds ?? 15);
            const loadedHb = Number(s.heartbeat_interval_seconds);
            setDhmsInputs('rel-hb', Number.isFinite(loadedHb) ? Math.max(90, Math.min(120, loadedHb)) : 90);
            renderReleaseOutput();
        } catch (e) {
            setDhmsInputs('rel-ttl', 120);
            setDhmsInputs('rel-cd', 15);
            setDhmsInputs('rel-hb', 90);
            renderReleaseOutput();
        }
    }

    async function applyReleaseToKv() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            const payload = buildReleasePayload();
            await workerKvSet('config:release', payload);
            renderReleaseOutput();
            setMsg('release-msg', 'Konfigurasi Social & Kill-Switch langsung aktif di server!');
        } catch (err) {
            setMsg('release-msg', 'Gagal menerapkan: ' + err.message, true);
        }
    }

    // --- 6. BAN & SITA AKUN (1x KLIK LANGSUNG KE KV) ---
    async function refreshBanList() {
        const box = document.getElementById('banlist-container');
        try {
            const keys = await workerKvList('banlist:');
            if (!keys.length) {
                box.innerHTML = '<div class="card status-text">Tidak ada akun yang sedang diban.</div>';
                return;
            }
            const list = await Promise.all(keys.map(k => workerKvGet(k).catch(() => null)));
            const ok = isAuthorized();
            box.innerHTML = list.filter(Boolean).map(b => {
                const aid = escapeHtml(b.accountId || '');
                return `
                    <div class="card row">
                        <div>
                            <strong class="mono">${aid}</strong> <span class="pill pill-err">${escapeHtml(b.mode || 'BAN')}</span>
                            <div class="status-text" style="background:none;border:none;padding:0;">${escapeHtml(b.reason || '-')}</div>
                        </div>
                        <button type="button" class="btn btn-sm btn-emerald" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="quickUnban('${aid}')">Cabut Ban</button>
                    </div>
                `;
            }).join('');
        } catch (err) {
            box.innerHTML = `<div class="card status-text status-err">${escapeHtml(err.message)}</div>`;
        }
    }

    async function banAccountKv() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const accId = String(document.getElementById('mod-account-id').value || '').trim().toUpperCase();
        if (!accId) return setMsg('mod-msg', 'Masukkan ID Akun target dulu.', true);

        const payload = {
            accountId: accId,
            mode: document.getElementById('mod-mode').value,
            gold: parseInt(document.getElementById('mod-gold').value, 10) || 0,
            social_ban: true,
            reason: String(document.getElementById('mod-reason').value || '').trim(),
            bannedAt: Date.now()
        };
        await workerKvSet(`banlist:${accId}`, payload);
        setMsg('mod-msg', `Akun ${accId} langsung diblokir di server!`);
        refreshBanList();
    }

    async function unbanAccountKv() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const accId = String(document.getElementById('mod-account-id').value || '').trim().toUpperCase();
        if (!accId) return setMsg('mod-msg', 'Masukkan ID Akun target dulu.', true);
        await quickUnban(accId);
    }

    async function quickUnban(accId) {
        await workerKvDelete(`banlist:${accId}`);
        setMsg('mod-msg', `Ban akun ${accId} dicabut.`);
        refreshBanList();
    }

    // --- 7. KONTROL ROOM LIVE & PVP MODE (1x KLIK LANGSUNG KE KV) ---
    async function refreshKvRooms() {
        const box = document.getElementById('admin-rooms-list');
        const pvpBox = document.getElementById('admin-pvp-rooms-list');
        try {
            const [eco, pvpRes, keys] = await Promise.all([
                ensureEcosystemLoaded(true).catch(() => null),
                workerApiFetch('/api/pvp/rooms', { method: 'GET' }).catch(() => null),
                workerKvList('room:').catch(() => [])
            ]);
            const pc = (pvpRes && pvpRes.pvpConfig) || (eco && eco.pvpConfig) || {};
            if (document.getElementById('pvp-cfg-enabled')) document.getElementById('pvp-cfg-enabled').checked = pc.enabled !== false;
            if (document.getElementById('pvp-cfg-title')) document.getElementById('pvp-cfg-title').value = pc.modeTitle || 'Arena Duel ALTA';
            if (document.getElementById('pvp-cfg-open-h')) document.getElementById('pvp-cfg-open-h').value = pc.openHourWita ?? 0;
            if (document.getElementById('pvp-cfg-close-h')) document.getElementById('pvp-cfg-close-h').value = pc.closeHourWita ?? 24;
            if (document.getElementById('pvp-cfg-min-dur')) document.getElementById('pvp-cfg-min-dur').value = Math.max(900, Number(pc.minDurationSec) || 900);
            if (document.getElementById('pvp-cfg-max-wager')) document.getElementById('pvp-cfg-max-wager').value = Number(pc.maxWagerGold) ?? 50000;
            if (document.getElementById('pvp-cfg-tax')) document.getElementById('pvp-cfg-tax').value = Number(pc.taxPercent) ?? 5;
            if (document.getElementById('pvp-cfg-potions')) document.getElementById('pvp-cfg-potions').checked = pc.allowPotions !== false;
            if (document.getElementById('pvp-cfg-buffs')) document.getElementById('pvp-cfg-buffs').checked = pc.allowBuffs !== false;
            if (document.getElementById('pvp-cfg-skins')) document.getElementById('pvp-cfg-skins').checked = pc.allowSkins !== false;
            if (document.getElementById('pvp-cfg-equalize')) document.getElementById('pvp-cfg-equalize').checked = Boolean(pc.equalizeStats);

            const ok = isAuthorized();
            const pvpRooms = (pvpRes && Array.isArray(pvpRes.rooms)) ? pvpRes.rooms : [];
            const pill = document.getElementById('pvp-rooms-count-pill');
            if (pill) pill.textContent = `${pvpRooms.filter(r => !r.settled).length} Aktif / ${pvpRooms.length} Total`;
            if (pvpBox) {
                pvpBox.innerHTML = pvpRooms.length ? pvpRooms.slice(0, 20).map(r => `
                    <div class="feed-card-row">
                        <div class="row">
                            <strong class="mono">${escapeHtml(r.roomId)} · ${escapeHtml(r.title || 'Duel')}</strong>
                            <span class="pill ${r.settled ? '' : 'pill-ok'}">${escapeHtml(r.status)}</span>
                        </div>
                        <div style="font-size:0.74rem;color:#cbd5e1;margin:4px 0;">
                            ${escapeHtml(r.hostName)} vs ${escapeHtml(r.guestName || '(Menunggu)')} · Escrow: 🪙 ${Number(r.escrowGold || 0).toLocaleString('id-ID')}
                        </div>
                        ${!r.settled ? `<button type="button" class="btn btn-sm btn-danger" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="adminForceRefundPvpRoom('${escapeHtml(r.roomId)}')">💸 Refund &amp; Tutup Paksa</button>` : `<span style="font-size:0.7rem;color:#94a3b8;">Pemenang: ${escapeHtml(r.winnerId || 'Seri/Refund')} · ${escapeHtml(r.settleReason || '')}</span>`}
                    </div>
                `).join('') : '<div class="status-text">Belum ada room PvP saat ini.</div>';
            }

            if (!keys.length) {
                box.innerHTML = '<div class="card status-text">Tidak ada room mabar aktif saat ini.</div>';
                return;
            }
            const rooms = await Promise.all(keys.map(k => workerKvGet(k).catch(() => null)));
            const activeRooms = rooms.filter(r => r && String(r.status || '').trim().toUpperCase() !== 'CLOSED');
            if (!activeRooms.length) {
                box.innerHTML = '<div class="card status-text">Semua room mabar sudah ditutup.</div>';
                return;
            }
            box.innerHTML = activeRooms.map(r => {
                const rid = escapeHtml(r.roomId || '');
                const count = Array.isArray(r.members) ? r.members.length : (Array.isArray(r.players) ? r.players.length : 0);
                return `
                    <div class="card row">
                        <div>
                            <strong class="mono">ROOM ${rid}</strong>
                            <div class="status-text" style="background:none;border:none;padding:0;">Host: ${escapeHtml(r.hostId || '-')} · ${count}/${r.maxPlayers || 4} pemain</div>
                        </div>
                        <button type="button" class="btn btn-sm btn-danger" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="closeSingleRoom('${rid}')">Tutup Paksa</button>
                    </div>
                `;
            }).join('');
        } catch (err) {
            box.innerHTML = `<div class="card status-text status-err">${escapeHtml(err.message)}</div>`;
        }
    }

    async function savePvpModeConfig() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const minDur = Math.max(900, parseInt(document.getElementById('pvp-cfg-min-dur')?.value, 10) || 900);
        document.getElementById('pvp-cfg-min-dur').value = minDur;
        try {
            await saveEcosystemPatch({
                pvpConfig: {
                    enabled: Boolean(document.getElementById('pvp-cfg-enabled')?.checked),
                    modeTitle: String(document.getElementById('pvp-cfg-title')?.value || '').trim() || 'Arena Duel ALTA',
                    openHourWita: Math.max(0, Math.min(23, parseInt(document.getElementById('pvp-cfg-open-h')?.value, 10) || 0)),
                    closeHourWita: Math.max(1, Math.min(24, parseInt(document.getElementById('pvp-cfg-close-h')?.value, 10) || 24)),
                    minDurationSec: minDur,
                    maxWagerGold: Math.max(0, parseInt(document.getElementById('pvp-cfg-max-wager')?.value, 10) || 0),
                    taxPercent: Math.max(0, Math.min(30, parseInt(document.getElementById('pvp-cfg-tax')?.value, 10) || 0)),
                    allowPotions: Boolean(document.getElementById('pvp-cfg-potions')?.checked),
                    allowBuffs: Boolean(document.getElementById('pvp-cfg-buffs')?.checked),
                    allowSkins: Boolean(document.getElementById('pvp-cfg-skins')?.checked),
                    equalizeStats: Boolean(document.getElementById('pvp-cfg-equalize')?.checked)
                }
            });
            setMsg('pvp-cfg-msg', `✓ Mode PvP Kustom disimpan (Min durasi terkunci ${minDur} detik / ${Math.round(minDur / 60)} menit WITA)!`);
        } catch (err) {
            setMsg('pvp-cfg-msg', err.message, true);
        }
    }

    async function adminForceRefundPvpRoom(roomId) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            await workerApiFetch('/api/pvp/room/settle', {
                method: 'POST',
                body: { roomId, mode: 'admin_refund' }
            });
            setMsg('pvp-cfg-msg', `✓ Room PvP ${roomId} ditutup & taruhan di-refund penuh ke pemain.`);
            refreshKvRooms();
        } catch (err) {
            setMsg('pvp-cfg-msg', err.message, true);
        }
    }

    async function closeSingleRoom(roomId) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const reason = String(document.getElementById('close-lobby-reason').value || 'Ditutup Admin.').trim();
        const room = await workerKvGet(`room:${roomId}`);
        if (room) {
            await workerKvSet(`room:${roomId}`, { ...room, status: 'CLOSED', closedReason: reason, updatedAt: Date.now() });
        }
        setMsg('lobby-msg', `Room ${roomId} ditutup paksa.`);
        refreshKvRooms();
    }

    async function forceCloseAllRooms() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const reason = String(document.getElementById('close-lobby-reason').value || 'Ditutup Admin.').trim();
        const keys = await workerKvList('room:');
        for (const k of keys) {
            const room = await workerKvGet(k).catch(() => null);
            if (room && String(room.status || '').trim().toUpperCase() !== 'CLOSED') {
                await workerKvSet(k, { ...room, status: 'CLOSED', closedReason: reason, updatedAt: Date.now() });
            }
        }
        setMsg('lobby-msg', 'Semua room aktif berhasil ditutup.');
        refreshKvRooms();
    }

    async function copyText(textareaId, msgId) {
        try {
            await navigator.clipboard.writeText(document.getElementById(textareaId).value);
            setMsg(msgId, 'JSON disalin!');
        } catch (e) { setMsg(msgId, 'Gagal salin otomatis.', true); }
    }

    // --- 8. STATUS ADMIN REAL-TIME & INBOX CHAT PEMAIN 2-ARAH ---
    const ADMIN_PRESENCE_WINDOW_MS = 180000;
    const ADMIN_HEARTBEAT_INTERVAL_MS = 12000;
    const ADMIN_CHAT_POLL_MS = 2500;

    let admProfileState = {
        adminName: 'Admin ALTA',
        adminTitle: 'Game Master',
        mode: 'auto',
        online: false,
        lastSeen: 0
    };
    let admChatThreads = [];
    let admSelectedChatAccountId = '';
    let admSelectedChatMessages = [];
    let admChatMsgsSignature = '';
    let admThreadsSignature = '';
    let admChatDrafts = Object.create(null);
    let admHeartbeatTimer = null;
    let admBgUnreadTimer = null;
    let admChatPollTimer = null;
    let admChatSending = false;
    let admLifecycleBound = false;

    async function adminWorkerFetch(path, opts = {}) {
        const method = opts.method || 'GET';
        const hasBody = opts.body !== undefined;
        const headers = getWorkerHeaders(hasBody);
        const fetchOpts = {
            method,
            headers,
            credentials: 'include',
            cache: 'no-store'
        };
        if (opts.keepalive) fetchOpts.keepalive = true;
        if (hasBody) {
            fetchOpts.body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
        }
        try {
            const resp = await fetch(`${WORKER_KV_BASE}${path}`, fetchOpts);
            updateAdminConnectivityState(true, 'online', '');
            let json = null;
            try { json = await resp.json(); } catch (_) { json = null; }
            if (resp.status === 401 && json && json.sessionExpired) logoutAdmin(true);
            if (!resp.ok) {
                const err = new Error((json && json.error) || ('HTTP ' + resp.status));
                err.status = resp.status;
                throw err;
            }
            return json;
        } catch (err) {
            if (err && err.name === 'TypeError') {
                checkAdminServerConnectivity(false).catch(() => {});
            }
            throw err;
        }
    }

    function computeLocalAdminOnline(doc) {
        if (!doc || typeof doc !== 'object') return false;
        const mode = ['auto', 'online', 'offline'].includes(doc.mode) ? doc.mode : 'auto';
        if (mode === 'online') return true;
        if (mode === 'offline') return false;
        const ls = Number(doc.lastSeen) || 0;
        return ls > 0 && (Date.now() - ls) <= ADMIN_PRESENCE_WINDOW_MS;
    }

    function formatShortTime(ts) {
        const n = Number(ts) || 0;
        if (!n) return '-';
        try {
            return new Date(n).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
        } catch (_) {
            return '-';
        }
    }

    function updateAdminUnreadBadges(totalUnread) {
        const count = Math.max(0, parseInt(totalUnread, 10) || 0);
        const menuBadge = document.getElementById('adm-chat-menu-badge');
        const gearBadge = document.getElementById('adm-gear-chat-badge');
        const summaryPill = document.getElementById('adm-chat-unread-summary');
        [menuBadge, gearBadge].forEach(el => {
            if (!el) return;
            el.textContent = count > 99 ? '99+' : String(count);
            el.classList.toggle('hidden', count <= 0);
        });
        if (summaryPill) {
            summaryPill.textContent = count > 0 ? `${count} belum dibaca` : 'Semua terbaca';
            summaryPill.className = `pill ${count > 0 ? 'pill-warn' : 'pill-ok'}`;
        }
    }

    function renderAdminProfileLivePill(profile) {
        const p = profile || admProfileState;
        const online = Boolean(p && p.online);
        const mode = (p && p.mode) || 'auto';
        const pill = document.getElementById('adm-prof-live-pill');
        const dot = document.getElementById('adm-prof-live-dot');
        const txt = document.getElementById('adm-prof-live-text');
        if (dot) dot.className = 'adm-status-dot' + (online ? ' online' : '');
        if (pill) pill.className = 'pill ' + (online ? 'pill-ok' : '');
        if (txt) {
            const modeLabel = mode === 'online' ? 'Paksa Online' : (mode === 'offline' ? 'Paksa Offline' : 'Real-Time');
            txt.textContent = `${online ? 'Online' : 'Offline'} (${modeLabel})`;
        }
    }

    async function loadAdminProfileFromServer() {
        let profile = null;
        try {
            const res = await adminWorkerFetch('/admin/presence', { method: 'GET' });
            profile = res && res.profile ? res.profile : null;
        } catch (err) {
            if (err && err.status === 404) {
                const doc = await workerKvGet('config:admin_profile').catch(() => null);
                if (doc && typeof doc === 'object') {
                    profile = {
                        adminName: doc.adminName || 'Admin ALTA',
                        adminTitle: doc.adminTitle || 'Game Master',
                        mode: doc.mode || 'auto',
                        online: computeLocalAdminOnline(doc),
                        lastSeen: Number(doc.lastSeen) || 0
                    };
                }
            }
        }
        if (profile) {
            admProfileState = { ...admProfileState, ...profile };
            const nameInp = document.getElementById('adm-prof-name');
            const titleInp = document.getElementById('adm-prof-title');
            const modeSel = document.getElementById('adm-prof-mode');
            if (nameInp && document.activeElement !== nameInp) nameInp.value = admProfileState.adminName || 'Admin ALTA';
            if (titleInp && document.activeElement !== titleInp) titleInp.value = admProfileState.adminTitle || 'Game Master';
            if (modeSel && document.activeElement !== modeSel) modeSel.value = admProfileState.mode || 'auto';
        }
        renderAdminProfileLivePill(admProfileState);
        return admProfileState;
    }

    async function saveAdminProfileSettings() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const adminName = String(document.getElementById('adm-prof-name')?.value || '').trim().slice(0, 36) || 'Admin ALTA';
        const adminTitle = String(document.getElementById('adm-prof-title')?.value || '').trim().slice(0, 40) || 'Game Master';
        const mode = document.getElementById('adm-prof-mode')?.value || 'auto';
        try {
            const payload = {
                adminName,
                adminTitle,
                mode,
                online: mode !== 'offline'
            };
            let profile = null;
            try {
                const res = await adminWorkerFetch('/admin/presence', { method: 'POST', body: payload });
                profile = res && res.profile ? res.profile : null;
            } catch (err) {
                if (!err || err.status !== 404) throw err;
                const now = Date.now();
                const doc = {
                    adminName,
                    adminTitle,
                    mode,
                    lastSeen: mode === 'offline' ? Math.max(0, now - ADMIN_PRESENCE_WINDOW_MS - 1000) : now,
                    updatedAt: now
                };
                await workerKvSet('config:admin_profile', doc);
                profile = { ...doc, online: computeLocalAdminOnline(doc) };
            }
            if (profile) admProfileState = { ...admProfileState, ...profile };
            renderAdminProfileLivePill(admProfileState);
            setMsg('adm-prof-msg', `Profil & status Admin (${admProfileState.online ? 'Online' : 'Offline'}) aktif di game!`);
        } catch (err) {
            setMsg('adm-prof-msg', 'Gagal menyimpan status Admin: ' + (err && err.message ? err.message : 'Error'), true);
        }
    }

    async function sendAdminHeartbeat(force = false, explicitOnline = undefined) {
        if (!isAuthorized()) return;
        if (!force && typeof document !== 'undefined' && document.hidden && explicitOnline === undefined) return;
        const now = Date.now();
        const isOfflineBeacon = explicitOnline === false;
        const body = {
            online: !isOfflineBeacon
        };
        try {
            const res = await adminWorkerFetch('/admin/presence', {
                method: 'POST',
                body,
                keepalive: isOfflineBeacon
            });
            if (res && res.profile) {
                admProfileState = { ...admProfileState, ...res.profile };
                renderAdminProfileLivePill(admProfileState);
            }
        } catch (err) {
            if (err && err.status === 404 && !isOfflineBeacon) {
                const existing = (await workerKvGet('config:admin_profile').catch(() => null)) || {};
                const doc = {
                    adminName: existing.adminName || admProfileState.adminName || 'Admin ALTA',
                    adminTitle: existing.adminTitle || admProfileState.adminTitle || 'Game Master',
                    mode: existing.mode || admProfileState.mode || 'auto',
                    lastSeen: now,
                    updatedAt: now
                };
                await workerKvSet('config:admin_profile', doc).catch(() => {});
                admProfileState = { ...admProfileState, ...doc, online: computeLocalAdminOnline(doc) };
                renderAdminProfileLivePill(admProfileState);
            }
        }
    }

    function bindAdminPresenceLifecycle() {
        if (admLifecycleBound) return;
        admLifecycleBound = true;
        document.addEventListener('visibilitychange', () => {
            if (!isAuthorized()) return;
            if (document.visibilityState === 'visible') {
                sendAdminHeartbeat(true).catch(() => {});
                pollBackgroundUnreadOnce().catch(() => {});
                if (document.getElementById('sec-admin-chat')?.classList.contains('active')) {
                    pollAdminChatScreenOnce().catch(() => {});
                }
            }
        });
        window.addEventListener('focus', () => {
            if (!isAuthorized()) return;
            sendAdminHeartbeat(true).catch(() => {});
        });
        const onLeave = () => {
            if (!isAuthorized()) return;
            if ((admProfileState.mode || 'auto') === 'auto') {
                sendAdminHeartbeat(true, false).catch(() => {});
            }
        };
        window.addEventListener('pagehide', onLeave);
        window.addEventListener('beforeunload', onLeave);
    }

    function startAdminHeartbeat() {
        bindAdminPresenceLifecycle();
        stopAdminHeartbeat();
        if (!isAuthorized()) return;
        loadAdminProfileFromServer().then(() => sendAdminHeartbeat(true)).catch(() => {});
        admHeartbeatTimer = setInterval(() => {
            if (isAuthorized()) sendAdminHeartbeat(false).catch(() => {});
        }, ADMIN_HEARTBEAT_INTERVAL_MS);

        pollBackgroundUnreadOnce().catch(() => {});
        admBgUnreadTimer = setInterval(() => {
            if (isAuthorized() && !document.hidden) {
                pollBackgroundUnreadOnce().catch(() => {});
            }
        }, 10500);
    }

    function stopAdminHeartbeat() {
        if (admHeartbeatTimer) { clearInterval(admHeartbeatTimer); admHeartbeatTimer = null; }
        if (admBgUnreadTimer) { clearInterval(admBgUnreadTimer); admBgUnreadTimer = null; }
    }

    async function fetchAdminThreadsData() {
        if (!isAuthorized()) return { totalUnread: 0, threads: [] };
        try {
            const res = await adminWorkerFetch('/chat/admin/threads', { method: 'GET' });
            return {
                totalUnread: Math.max(0, parseInt(res && res.totalUnread, 10) || 0),
                threads: Array.isArray(res && res.threads) ? res.threads : []
            };
        } catch (err) {
            if (!err || err.status !== 404) throw err;
            const keys = await workerKvList('chat:admin:').catch(() => []);
            const now = Date.now();
            const threads = [];
            let totalUnread = 0;
            await runPool(keys, 6, async (k) => {
                const doc = await workerKvGet(k).catch(() => null);
                if (!doc || typeof doc !== 'object') return;
                const accId = String(doc.accountId || k.slice('chat:admin:'.length)).trim().toUpperCase();
                if (!accId) return;
                const pres = await workerKvGet(`presence:${accId}`).catch(() => null);
                const unread = Math.max(0, parseInt(doc.unreadForAdmin, 10) || 0);
                totalUnread += unread;
                const isOnlineNow = Boolean(
                    pres && pres.online !== false && Number(pres.lastSeen) > 0 && (now - Number(pres.lastSeen)) <= ADMIN_PRESENCE_WINDOW_MS
                );
                threads.push({
                    accountId: accId,
                    playerName: (pres && pres.playerName) || doc.playerName || accId,
                    playerLevel: Math.max(1, parseInt((pres && pres.level) || doc.playerLevel, 10) || 1),
                    playerJob: (pres && pres.job) || doc.playerJob || 'Adventurer',
                    isOnlineNow,
                    lastSeen: Number(pres && pres.lastSeen) || 0,
                    unreadForAdmin: unread,
                    lastMessageAt: Number(doc.lastMessageAt) || 0,
                    lastSenderRole: doc.lastSenderRole || 'player',
                    lastPreview: doc.lastPreview || ''
                });
            });
            threads.sort((a, b) => (b.lastMessageAt || 0) - (a.lastMessageAt || 0));
            return { totalUnread, threads };
        }
    }

    async function pollBackgroundUnreadOnce() {
        if (!isAuthorized()) return;
        try {
            const data = await fetchAdminThreadsData();
            admChatThreads = data.threads;
            updateAdminUnreadBadges(data.totalUnread);
        } catch (_) { /* ignore transient background poll error */ }
    }

    function isAdminChatTypingLocked() {
        const replyInp = document.getElementById('adm-chat-reply-input');
        const searchInp = document.getElementById('adm-chat-search');
        const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
        if (replyInp && (activeEl === replyInp || String(replyInp.value || '').trim() !== '')) return true;
        if (searchInp && activeEl === searchInp) return true;
        if (admSelectedChatAccountId && String(admChatDrafts[admSelectedChatAccountId] || '').trim() !== '') return true;
        return false;
    }

    function saveAdminCurrentDraft() {
        if (!admSelectedChatAccountId) return;
        const replyInp = document.getElementById('adm-chat-reply-input');
        if (replyInp && typeof replyInp.value === 'string') {
            admChatDrafts[admSelectedChatAccountId] = replyInp.value;
        }
    }

    function renderAdminThreadsList() {
        const box = document.getElementById('adm-chat-threads');
        if (!box) return;
        if (!isAuthorized()) {
            if (admThreadsSignature !== '__unauth__') {
                admThreadsSignature = '__unauth__';
                box.innerHTML = '<div class="status-text" style="margin-top:0;">Buka Kunci Master terlebih dahulu untuk membaca inbox pemain.</div>';
            }
            return;
        }
        const q = String(document.getElementById('adm-chat-search')?.value || '').trim().toLowerCase();
        const filtered = admChatThreads.filter(t => {
            if (!q) return true;
            return String(t.playerName || '').toLowerCase().includes(q)
                || String(t.accountId || '').toLowerCase().includes(q)
                || String(t.playerJob || '').toLowerCase().includes(q);
        });
        const nextSig = JSON.stringify({
            q,
            sel: admSelectedChatAccountId,
            items: filtered.map(t => [
                t.accountId,
                Boolean(t.isOnlineNow),
                Math.max(0, parseInt(t.unreadForAdmin, 10) || 0),
                Number(t.lastMessageAt) || 0,
                t.lastSenderRole || '',
                t.lastPreview || '',
                t.playerName || '',
                Math.max(1, parseInt(t.playerLevel, 10) || 1),
                t.playerJob || ''
            ])
        });
        if (nextSig === admThreadsSignature) return;
        admThreadsSignature = nextSig;
        const prevScrollTop = box.scrollTop;

        if (!filtered.length) {
            box.innerHTML = q
                ? '<div class="status-text" style="margin-top:0;">Tidak ada chat pemain yang cocok dengan pencarian.</div>'
                : '<div class="status-text" style="margin-top:0;">Belum ada pesan masuk dari pemain.</div>';
            return;
        }
        box.innerHTML = filtered.map(t => {
            const active = t.accountId === admSelectedChatAccountId;
            const online = Boolean(t.isOnlineNow);
            const unread = Math.max(0, parseInt(t.unreadForAdmin, 10) || 0);
            return `
                <button type="button" class="adm-thread-item${active ? ' active' : ''}" data-chat-acc="${escapeHtml(t.accountId)}">
                    <div class="adm-thread-top">
                        <span class="adm-thread-name">
                            <span class="adm-status-dot${online ? ' online' : ''}"></span>
                            <span>${escapeHtml(t.playerName || t.accountId)}</span>
                        </span>
                        <span class="row-wrap" style="gap:5px;">
                            ${unread > 0 ? `<span class="pill pill-warn">${unread} baru</span>` : ''}
                            <span class="pill">${escapeHtml(formatShortTime(t.lastMessageAt))}</span>
                        </span>
                    </div>
                    <div class="adm-thread-meta mono">${escapeHtml(t.accountId)} · Lv.${Math.max(1, parseInt(t.playerLevel, 10) || 1)} ${escapeHtml(t.playerJob || 'Adventurer')} · ${online ? 'Online' : 'Offline'}</div>
                    <div class="adm-thread-preview">${t.lastSenderRole === 'admin' ? 'Admin: ' : ''}${escapeHtml(t.lastPreview || '(Belum ada pesan)')}</div>
                </button>
            `;
        }).join('');
        box.scrollTop = prevScrollTop;

        box.querySelectorAll('[data-chat-acc]').forEach(btn => {
            btn.addEventListener('click', () => {
                selectAdminChatThread(btn.getAttribute('data-chat-acc'));
            });
        });
    }

    async function refreshAdminChatInbox(opts = {}) {
        const box = document.getElementById('adm-chat-threads');
        if (!isAuthorized()) {
            renderAdminThreadsList();
            return;
        }
        try {
            const data = await fetchAdminThreadsData();
            admChatThreads = data.threads;
            updateAdminUnreadBadges(data.totalUnread);
            renderAdminThreadsList();
            if (admSelectedChatAccountId) {
                updateSelectedChatHeaderFromThread();
            } else if (admChatThreads.length > 0 && !opts.keepEmpty && !isAdminChatTypingLocked()) {
                await selectAdminChatThread(admChatThreads[0].accountId);
            }
        } catch (err) {
            if (admChatThreads.length > 0 || isAdminChatTypingLocked()) {
                setMsg('adm-chat-msg', err && err.message ? err.message : 'Gagal memuat inbox chat.', true, true);
            } else if (box) {
                admThreadsSignature = '';
                box.innerHTML = `<div class="status-text status-err">${escapeHtml(err && err.message ? err.message : 'Gagal memuat inbox chat.')}</div>`;
            }
        }
    }

    function updateSelectedChatHeaderFromThread() {
        const t = admChatThreads.find(item => item.accountId === admSelectedChatAccountId);
        const nameEl = document.getElementById('adm-chat-peer-name');
        const dotEl = document.getElementById('adm-chat-peer-dot');
        const statusEl = document.getElementById('adm-chat-peer-status');
        const metaEl = document.getElementById('adm-chat-peer-meta');
        if (!t) return;
        const online = Boolean(t.isOnlineNow);
        if (nameEl) nameEl.textContent = t.playerName || t.accountId;
        if (dotEl) dotEl.className = 'adm-status-dot' + (online ? ' online' : '');
        if (statusEl) {
            statusEl.textContent = online ? 'Online' : 'Offline';
            statusEl.className = 'pill ' + (online ? 'pill-ok' : '');
        }
        if (metaEl) {
            metaEl.textContent = `${t.accountId} · Lv.${Math.max(1, parseInt(t.playerLevel, 10) || 1)} · ${t.playerJob || 'Adventurer'}`;
        }
    }

    function renderAdminMessagesBox(messages, forceScroll = false) {
        const box = document.getElementById('adm-chat-messages');
        if (!box) return;
        const list = Array.isArray(messages) ? messages : [];
        const sig = list.length + ':' + (list.length ? (list[list.length - 1].id || list[list.length - 1].createdAt || '') : 'empty');
        if (!forceScroll && sig === admChatMsgsSignature) return;
        const prevScrollTop = box.scrollTop;
        const wasNearBottom = (box.scrollHeight - prevScrollTop - box.clientHeight) < 80;
        admChatMsgsSignature = sig;

        if (!list.length) {
            box.innerHTML = '<div class="status-text" style="margin-top:0;">Belum ada riwayat percakapan dengan pemain ini.</div>';
            return;
        }
        const ok = isAuthorized();
        const safeAcc = escapeHtml(admSelectedChatAccountId);
        box.innerHTML = list.map(m => {
            const isAdmin = m.senderRole === 'admin';
            const tagStr = String(m.tag || '').trim();
            const txtStr = String(m.text || '');
            const tagHtml = tagStr ? `<div class="adm-msg-tag">${escapeHtml(tagStr)}</div>` : '';
            const who = isAdmin ? (m.senderName || 'Admin ALTA') : (m.senderName || admSelectedChatAccountId);
            const isTicketLike = !isAdmin && (/request|lapor|bug|ticket|hadiah|gold|skill|item|musik/i.test(tagStr + ' ' + txtStr));
            const msgId = escapeHtml(String(m.id || m.createdAt || 'MSG'));
            const ticketControlsHtml = isTicketLike ? `
                <div class="adm-ticket-actions">
                    <button type="button" class="btn btn-sm btn-emerald" data-kv-admin-btn ${ok ? '' : 'disabled'} data-ticket-act="approve" data-ticket-acc="${safeAcc}" data-ticket-msg="${msgId}">✅ Setujui</button>
                    <button type="button" class="btn btn-sm btn-cyan" data-kv-admin-btn ${ok ? '' : 'disabled'} data-ticket-act="process" data-ticket-acc="${safeAcc}" data-ticket-msg="${msgId}">🔵 Proses</button>
                    <button type="button" class="btn btn-sm btn-primary" data-ticket-gift="${safeAcc}">🎁 Kirim Hadiah</button>
                    <button type="button" class="btn btn-sm btn-danger" data-kv-admin-btn ${ok ? '' : 'disabled'} data-ticket-act="reject" data-ticket-acc="${safeAcc}" data-ticket-msg="${msgId}">❌ Tolak</button>
                </div>
            ` : '';
            return `
                <div class="adm-msg-row ${isAdmin ? 'is-admin' : 'is-player'}">
                    <div class="adm-msg-bubble">${tagHtml}<div>${escapeHtml(txtStr)}</div>${ticketControlsHtml}</div>
                    <div class="adm-msg-meta">${escapeHtml(who)} · ${escapeHtml(formatShortTime(m.createdAt))}</div>
                </div>
            `;
        }).join('');

        box.querySelectorAll('[data-ticket-act]').forEach(btn => {
            btn.addEventListener('click', () => {
                handleChatTicketAction(
                    btn.getAttribute('data-ticket-act'),
                    btn.getAttribute('data-ticket-acc'),
                    btn.getAttribute('data-ticket-msg')
                );
            });
        });
        box.querySelectorAll('[data-ticket-gift]').forEach(btn => {
            btn.addEventListener('click', () => {
                jumpToGiftForPlayer(btn.getAttribute('data-ticket-gift'));
            });
        });

        if (forceScroll || wasNearBottom) {
            box.scrollTop = box.scrollHeight;
        } else {
            box.scrollTop = prevScrollTop;
        }
    }

    async function loadSelectedPlayerMusicPermission(accId) {
        const sw = document.getElementById('adm-chat-music-switch');
        const hint = document.getElementById('adm-chat-music-hint');
        if (!sw || !accId) return;
        sw.disabled = true;
        if (hint) hint.textContent = 'Memeriksa izin musik pemain...';
        try {
            const res = await adminWorkerFetch(`/api/permissions/music?accountId=${encodeURIComponent(accId)}`, { method: 'GET' });
            if (admSelectedChatAccountId !== accId) return;
            const unlocked = Boolean(res && res.customMusicUnlocked);
            sw.checked = unlocked;
            if (hint) {
                hint.textContent = unlocked
                    ? '✅ Musik MP3 kustom SUDAH DIIZINKAN untuk pemain ini'
                    : 'Terkunci · Aktifkan untuk membuka unggah musik MP3 di akun pemain ini';
            }
        } catch (_) {
            if (hint) hint.textContent = 'Buka akses unggah musik MP3 kustom di perangkat pemain ini';
        } finally {
            sw.disabled = !isAuthorized();
        }
    }

    async function selectAdminChatThread(accountId) {
        const cleanId = String(accountId || '').trim().toUpperCase();
        if (!cleanId) return;
        saveAdminCurrentDraft();
        const isSwitching = admSelectedChatAccountId !== cleanId;
        admSelectedChatAccountId = cleanId;
        if (isSwitching) {
            admChatMsgsSignature = '';
        }
        document.getElementById('adm-chat-empty')?.classList.add('hidden');
        document.getElementById('adm-chat-active')?.classList.remove('hidden');
        const replyInp = document.getElementById('adm-chat-reply-input');
        if (replyInp && isSwitching) {
            replyInp.value = String(admChatDrafts[cleanId] || '');
        }
        renderAdminThreadsList();
        updateSelectedChatHeaderFromThread();
        await Promise.all([
            loadSelectedAdminChatHistory({ forceScroll: true }),
            loadSelectedPlayerMusicPermission(cleanId)
        ]);
    }

    async function loadSelectedAdminChatHistory(opts = {}) {
        if (!isAuthorized() || !admSelectedChatAccountId) return;
        const accId = admSelectedChatAccountId;
        const markRead = opts.markRead === false ? '0' : '1';
        let msgs = null;
        try {
            const res = await adminWorkerFetch(`/chat/admin/history?accountId=${encodeURIComponent(accId)}&viewer=admin&markRead=${markRead}`, { method: 'GET' });
            msgs = Array.isArray(res && res.messages) ? res.messages : [];
        } catch (err) {
            if (err && err.status === 404) {
                const kvKey = `chat:admin:${accId}`;
                const doc = await workerKvGet(kvKey).catch(() => null);
                msgs = (doc && Array.isArray(doc.messages)) ? doc.messages : [];
                if (doc && markRead === '1' && Number(doc.unreadForAdmin) > 0) {
                    workerKvSet(kvKey, { ...doc, unreadForAdmin: 0 }).catch(() => {});
                }
            } else {
                if (!opts.silent) setMsg('adm-chat-msg', err && err.message ? err.message : 'Gagal memuat chat.', true, true);
                return;
            }
        }
        admSelectedChatMessages = msgs;
        const threadRef = admChatThreads.find(t => t.accountId === accId);
        if (threadRef && markRead === '1' && threadRef.unreadForAdmin > 0) {
            threadRef.unreadForAdmin = 0;
            const totalUnread = admChatThreads.reduce((sum, item) => sum + (Number(item.unreadForAdmin) || 0), 0);
            updateAdminUnreadBadges(totalUnread);
            renderAdminThreadsList();
        }
        renderAdminMessagesBox(admSelectedChatMessages, Boolean(opts.forceScroll));
    }

    async function sendAdminReply(quickText) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        if (!admSelectedChatAccountId) return setMsg('adm-chat-msg', 'Pilih pemain terlebih dahulu.', true, true);
        if (admChatSending) return;
        const targetAccId = admSelectedChatAccountId;
        const inp = document.getElementById('adm-chat-reply-input');
        const text = String(quickText !== undefined ? quickText : (inp ? inp.value : '')).trim().slice(0, 800);
        if (!text) return;

        admChatSending = true;
        const btn = document.getElementById('adm-chat-reply-btn');
        if (btn) btn.disabled = true;
        try {
            const adminName = String(document.getElementById('adm-prof-name')?.value || admProfileState.adminName || 'Admin ALTA').trim() || 'Admin ALTA';
            const body = {
                accountId: targetAccId,
                senderRole: 'admin',
                senderName: adminName,
                text
            };
            let res = null;
            try {
                res = await adminWorkerFetch('/chat/admin/send', { method: 'POST', body });
            } catch (err) {
                if (!err || err.status !== 404) throw err;
                const kvKey = `chat:admin:${targetAccId}`;
                const existing = (await workerKvGet(kvKey).catch(() => null)) || {};
                const prevMsgs = Array.isArray(existing.messages) ? existing.messages : [];
                const now = Date.now();
                const msg = {
                    id: 'AC' + now.toString(36).toUpperCase(),
                    senderRole: 'admin',
                    senderId: 'ADMIN',
                    senderName: adminName,
                    playerLevel: Math.max(1, parseInt(existing.playerLevel, 10) || 1),
                    tag: '',
                    text,
                    createdAt: now
                };
                const thread = {
                    accountId: targetAccId,
                    playerName: existing.playerName || targetAccId,
                    playerLevel: Math.max(1, parseInt(existing.playerLevel, 10) || 1),
                    playerJob: existing.playerJob || 'Adventurer',
                    unreadForAdmin: 0,
                    unreadForPlayer: Math.max(0, parseInt(existing.unreadForPlayer, 10) || 0) + 1,
                    lastMessageAt: now,
                    lastSenderRole: 'admin',
                    lastPreview: text.slice(0, 100),
                    messages: prevMsgs.concat([msg]).slice(-120)
                };
                await workerKvSet(kvKey, thread);
                res = { ok: true, thread };
            }

            if (quickText === undefined) {
                delete admChatDrafts[targetAccId];
                if (inp && admSelectedChatAccountId === targetAccId) inp.value = '';
            }
            if (res && res.thread && Array.isArray(res.thread.messages)) {
                admSelectedChatMessages = res.thread.messages;
            } else {
                await loadSelectedAdminChatHistory({ silent: true, forceScroll: true });
            }
            renderAdminMessagesBox(admSelectedChatMessages, true);
            await refreshAdminChatInbox({ keepEmpty: true });
            setMsg('adm-chat-msg', 'Balasan terkirim!', false, true);
        } catch (err) {
            setMsg('adm-chat-msg', 'Gagal kirim balasan: ' + (err && err.message ? err.message : 'Error'), true);
        } finally {
            admChatSending = false;
            if (btn) btn.disabled = !isAuthorized();
        }
    }

    async function toggleSelectedPlayerMusicPermission() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const accId = admSelectedChatAccountId;
        const sw = document.getElementById('adm-chat-music-switch');
        const hint = document.getElementById('adm-chat-music-hint');
        if (!accId || !sw) return;
        const desired = Boolean(sw.checked);
        sw.disabled = true;
        try {
            const res = await adminWorkerFetch('/api/permissions/music', {
                method: 'POST',
                body: { accountId: accId, customMusicUnlocked: desired }
            });
            const finalVal = Boolean(res && res.customMusicUnlocked);
            sw.checked = finalVal;
            if (hint) {
                hint.textContent = finalVal
                    ? '✅ Musik MP3 kustom SUDAH DIIZINKAN untuk pemain ini'
                    : 'Terkunci · Aktifkan untuk membuka unggah musik MP3 di akun pemain ini';
            }
            setMsg('adm-chat-msg', finalVal
                ? `🎵 Izin Musik MP3 dibuka untuk ${accId}!`
                : `🔒 Izin Musik MP3 dicabut dari ${accId}.`, false, true);
        } catch (err) {
            sw.checked = !desired;
            setMsg('adm-chat-msg', 'Gagal mengubah izin musik: ' + err.message, true);
        } finally {
            sw.disabled = !isAuthorized();
        }
    }

    async function handleChatTicketAction(action, accId, msgId) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const targetId = String(accId || admSelectedChatAccountId || '').trim().toUpperCase();
        if (!targetId) return;
        const replyMap = {
            approve: `✅ [TIKET DISETUJUI] Permintaan (${msgId}) telah disetujui Admin. Silakan cek akun atau segarkan game!`,
            process: `🔵 [SEDANG DIPROSES] Permintaan (${msgId}) sedang dikerjakan oleh Admin ALTA.`,
            reject: `❌ [TIKET DITOLAK] Permintaan (${msgId}) belum dapat dipenuhi saat ini.`
        };
        const msgText = replyMap[action];
        if (!msgText) return;
        await sendAdminReply(msgText);
    }

    async function jumpToGiftForPlayer(accId) {
        const cleanId = String(accId || admSelectedChatAccountId || '').trim().toUpperCase();
        openScreen('sec-kv-gifts', SCREEN_TITLES['sec-kv-gifts']);
        if (cleanId) {
            const inp = document.getElementById('kv-gift-target-id');
            if (inp) inp.value = cleanId;
            const sel = document.getElementById('kv-gift-target-sel');
            if (sel && Array.from(sel.options).some(o => o.value === cleanId)) {
                sel.value = cleanId;
            }
        }
    }

    function jumpToSelectedChatPlayerAccount() {
        if (!admSelectedChatAccountId) return;
        const accId = admSelectedChatAccountId;
        openScreen('sec-player-keys', SCREEN_TITLES['sec-player-keys']);
        loadPlayerForRecovery(accId);
    }

    async function pollAdminChatScreenOnce() {
        if (!isAuthorized()) return;
        if (!document.getElementById('sec-admin-chat')?.classList.contains('active')) return;
        if (typeof document !== 'undefined' && document.hidden) return;
        try {
            await loadAdminProfileFromServer();
            const data = await fetchAdminThreadsData();
            admChatThreads = data.threads;
            updateAdminUnreadBadges(data.totalUnread);
            renderAdminThreadsList();
            if (admSelectedChatAccountId) {
                updateSelectedChatHeaderFromThread();
                await loadSelectedAdminChatHistory({ silent: true, markRead: true });
            }
        } catch (_) { /* ignore transient polling error */ }
    }

    function startAdminChatPolling() {
        stopAdminChatPolling();
        if (!isAuthorized()) return;
        admChatPollTimer = setInterval(() => {
            pollAdminChatScreenOnce().catch(() => {});
        }, ADMIN_CHAT_POLL_MS);
    }

    function stopAdminChatPolling() {
        if (admChatPollTimer) {
            clearInterval(admChatPollTimer);
            admChatPollTimer = null;
        }
    }

    // --- 8. KIRIM HADIAH (sec-kv-gifts) & BANTU - BUFF (sec-kv-buff) ---
    const SPECIAL_GIFT_EXTRAS = [
        { id: 'SLOT_MOBIL', name: 'Slot Garasi Mobil (+Slot)', icon: '🚗', category: 'SPECIAL', effect: 'Menambah kapasitas slot showroom mobil (+1/qty)' },
        { id: 'SLOT_MOTOR', name: 'Slot Garasi Motor (+Slot)', icon: '🏍️', category: 'SPECIAL', effect: 'Menambah kapasitas slot showroom motor (+1/qty)' },
        { id: 'POIN_WARISAN', name: 'Poin Warisan ALTA', icon: '👑', category: 'SPECIAL', effect: 'Menambah Poin Warisan karakter' },
        { id: 'elemShards', name: 'Serpihan Elemen Murni', icon: '💎', category: 'SPECIAL', effect: 'Ubah elemen karakter instan' },
        { id: 'appraisalLock', name: 'Katalis Kunci Appraisal', icon: '🔑', category: 'SPECIAL', effect: 'Kunci kategori stat Appraisal' },
        { id: 'sealed', name: 'Artefak Tersegel', icon: '📦', category: 'SPECIAL', effect: 'Artefak misterius siap appraisal' },
        { id: 'SP_POINT', name: 'Stat Point (+SP Karakter)', icon: '✨', category: 'SPECIAL', effect: 'Menambah SP (Stat Point) bebas karakter' },
        { id: 'EXP_POINT', name: 'EXP Karakter (+EXP)', icon: '📈', category: 'SPECIAL', effect: 'Memberikan EXP langsung ke karakter (bisa auto level-up)' },
        { id: 'REPUTASI_SR', name: 'Reputasi Showroom (+XP)', icon: '⭐', category: 'SPECIAL', effect: 'Menambah Reputasi XP Showroom ALTA' },
        { id: 'O2_TURNS', name: 'Cadangan Oksigen Menara (+Turn)', icon: '🫧', category: 'SPECIAL', effect: 'Menambah giliran perlindungan zona Hampa Oksigen' },
        { id: 'scroll_badai_petir', name: 'Sihir Scroll - Badai Petir', icon: '📜', category: 'ITEM', effect: '+500 ATK Flat selama 120 detik saat pertempuran' },
        { id: 'cosmetic_aurora', name: 'Kosmetik: Aura Bingkai Aurora', icon: '🌌', category: 'SPECIAL', effect: 'Bingkai Status bercahaya biru-emas Aurora ALTA' },
        { id: 'cosmetic_abyss', name: 'Kosmetik: Aura Bingkai Abyss', icon: '🕳️', category: 'SPECIAL', effect: 'Bingkai Status berenergi ungu AbyssALTA' }
    ];

    const TITLE_GIFT_EXTRAS = [
        { id: 'TITLE:t1', name: 'Gelar: Pemula Menara', icon: '🏆', category: 'TITLE', effect: '+2 LUK permanen (Gelar t1)' },
        { id: 'TITLE:t2', name: 'Gelar: Pemburu Unik', icon: '🏆', category: 'TITLE', effect: '+3 ATK permanen (Gelar t2)' },
        { id: 'TITLE:t3', name: 'Gelar: Penakluk Lantai 10', icon: '🏆', category: 'TITLE', effect: '+5 VIT permanen (Gelar t3)' },
        { id: 'TITLE:t4', name: 'Gelar: Kolektor Skill', icon: '🏆', category: 'TITLE', effect: '+5 INT permanen (Gelar t4)' },
        { id: 'TITLE:t5', name: 'Gelar: Saudagar Alta', icon: '🏆', category: 'TITLE', effect: '+5 LUK permanen (Gelar t5)' },
        { id: 'TITLE:t6', name: 'Gelar: Penguasa Menara', icon: '🏆', category: 'TITLE', effect: '+8 ATK, +8 DEF, +8 INT permanen (Gelar t6)' }
    ];

    const EXTRA_SKILL_GIFT_LIST = [
        { id: 'PRESET:Pernapasan Mana Oksigen', name: 'Pernapasan Mana Oksigen (Grimoire)', icon: '📘', category: 'SKILL', effect: 'Pasif Grimoire: +0.05 Regen MP/s' },
        { id: 'PRESET:Tebasan Elemen', name: 'Tebasan Elemen (Grimoire)', icon: '📘', category: 'SKILL', effect: 'Aktif Grimoire (20 MP): Serangan fisik elemen' },
        { id: 'PRESET:Panah Sihir Murni', name: 'Panah Sihir Murni (Grimoire)', icon: '📘', category: 'SKILL', effect: 'Aktif Grimoire (24 MP): Serangan mana berbasis INT' },
        { id: 'PRESET:Sirkulasi Vitalitas', name: 'Sirkulasi Vitalitas (Grimoire)', icon: '📘', category: 'SKILL', effect: 'Aktif Grimoire (25 MP): Pulihkan HP & netralkan 1 debuff' },
        { id: 'PRESET:Regenerasi Tubuh Alta', name: 'Regenerasi Tubuh Alta (Grimoire)', icon: '📘', category: 'SKILL', effect: 'Unique Pasif: +1 HP/35s ekstra' },
        { id: 'PRESET:Ledakan Inti Elemen', name: 'Ledakan Inti Elemen (Grimoire)', icon: '📘', category: 'SKILL', effect: 'Unique Aktif (55 MP): Ledakan mana berbasis INT' },
        { id: 'PRESET:Otoritas Hukum Alam', name: 'Otoritas Hukum Alam (Grimoire)', icon: '📘', category: 'SKILL', effect: 'Ultimate Aktif (105 MP): Tebasan puncak penggetar ruang' },
        { id: 'BOSS:F10', name: 'Resonansi Inti Elemen (Boss Lt.10)', icon: '👹', category: 'SKILL', effect: 'Unique Pasif Penguasa Lt.10: +8 INT' },
        { id: 'BOSS:F20', name: 'Serangan Penghancur Jiwa (Boss Lt.20)', icon: '👹', category: 'SKILL', effect: 'Unique Aktif Penguasa Lt.20 (55 MP)' },
        { id: 'BOSS:F30', name: 'Baju Zirah Mana Oksigen (Boss Lt.30)', icon: '👹', category: 'SKILL', effect: 'Unique Pasif Penguasa Lt.30: +12 DEF' },
        { id: 'BOSS:F40', name: 'Badai Sihir Mutlak (Boss Lt.40)', icon: '👹', category: 'SKILL', effect: 'Unique Aktif Penguasa Lt.40 (60 MP)' },
        { id: 'BOSS:F50', name: 'Dominasi Hukum Alam ALTA (Boss Lt.50)', icon: '👹', category: 'SKILL', effect: 'Ultimate Aktif Penguasa Lt.50 (100 MP)' },
        { id: 'BOSS:F60', name: 'Keabadian Vitalitas (Boss Lt.60)', icon: '👹', category: 'SKILL', effect: 'Ultimate Pasif Penguasa Lt.60: +2 HP Regen' },
        { id: 'BOSS:F70', name: 'Langkah Melampaui Cahaya (Boss Lt.70)', icon: '👹', category: 'SKILL', effect: 'Ultimate Pasif Penguasa Lt.70: +20 AGI' },
        { id: 'BOSS:F80', name: 'Tebasan Pemutus Takdir (Boss Lt.80)', icon: '👹', category: 'SKILL', effect: 'Ultimate Aktif Penguasa Lt.80 (110 MP)' },
        { id: 'BOSS:F90', name: 'Paru-Paru Dunia (Boss Lt.90)', icon: '👹', category: 'SKILL', effect: 'Ultimate Pasif Penguasa Lt.90: +2 MP Regen' },
        { id: 'BOSS:F100', name: 'Otoritas Penguasa Puncak ALTA (Boss Lt.100)', icon: '👑', category: 'SKILL', effect: 'Ultimate Aktif Penguasa Lt.100 (125 MP)' },
        { id: 'JOB:Hero', name: 'Skill Job Eksklusif: Tebasan Pahlawan', icon: '🗡️', category: 'SKILL', effect: 'Skill Khusus Job Hero (45 MP)' },
        { id: 'JOB:Saint', name: 'Skill Job Eksklusif: Penghakiman Suci', icon: '✝️', category: 'SKILL', effect: 'Skill Khusus Job Saint (55 MP)' },
        { id: 'JOB:Raja Iblis', name: 'Skill Job Eksklusif: Gerhana Kehancuran', icon: '😈', category: 'SKILL', effect: 'Skill Khusus Job Raja Iblis (65 MP)' }
    ];

    const SHOWROOM_GIFT_EXTRAS = [
        { id: 'VEH:motor_beat', name: 'Motor: Honda Beat Deluxe 2022', icon: '🏍️', category: 'SHOWROOM', effect: 'Unit Komuter Harian (Rp 12,5 Jt)' },
        { id: 'VEH:motor_vario', name: 'Motor: Vario 160 ABS 2023', icon: '🏍️', category: 'SHOWROOM', effect: 'Unit Komuter Harian (Rp 19,5 Jt)' },
        { id: 'VEH:motor_nmax', name: 'Motor: Yamaha NMAX Turbo 2024', icon: '🏍️', category: 'SHOWROOM', effect: 'Unit Komuter Harian (Rp 27 Jt)' },
        { id: 'VEH:mobil_brio', name: 'Mobil: Honda Brio Satya E 2020', icon: '🚗', category: 'SHOWROOM', effect: 'Unit Komuter Harian (Rp 118 Jt)' },
        { id: 'VEH:mobil_avanza', name: 'Mobil: Toyota Avanza G 2019', icon: '🚗', category: 'SHOWROOM', effect: 'Unit Komuter Harian (Rp 145 Jt)' },
        { id: 'VEH:mobil_agya', name: 'Mobil: Agya GR Sport 2022', icon: '🚗', category: 'SHOWROOM', effect: 'Unit Komuter Harian (Rp 132 Jt)' },
        { id: 'VEH:motor_zx25r', name: 'Motor: Ninja ZX-25R Akrapovic', icon: '🏍️', category: 'SHOWROOM', effect: 'Unit Sport / Modifikasi (Rp 88 Jt)' },
        { id: 'VEH:motor_vespa', name: 'Motor: Vespa Sprint S Ohlins Mod', icon: '🏍️', category: 'SHOWROOM', effect: 'Unit Sport / Modifikasi (Rp 52 Jt)' },
        { id: 'VEH:mobil_civic_turbo', name: 'Mobil: Civic Hatchback RS Turbo', icon: '🏎️', category: 'SHOWROOM', effect: 'Unit Sport / Modifikasi (Rp 345 Jt)' },
        { id: 'VEH:mobil_brz', name: 'Mobil: Subaru BRZ Widebody Mod', icon: '🏎️', category: 'SHOWROOM', effect: 'Unit Sport / Modifikasi (Rp 480 Jt)' },
        { id: 'VEH:motor_rxking', name: 'Motor: RX-King Master 1997 NOS', icon: '🏍️', category: 'SHOWROOM', effect: 'Unit Klasik Kolektor (Rp 58 Jt)' },
        { id: 'VEH:motor_nsr', name: 'Motor: Honda NSR 150 SP Repsol', icon: '🏍️', category: 'SHOWROOM', effect: 'Unit Klasik Kolektor (Rp 135 Jt)' },
        { id: 'VEH:mobil_estilo', name: 'Mobil: Honda Civic Estilo EG6 95', icon: '🚘', category: 'SHOWROOM', effect: 'Unit Klasik Kolektor (Rp 275 Jt)' },
        { id: 'VEH:mobil_fj40', name: 'Mobil: Land Cruiser Hardtop FJ40', icon: '🚙', category: 'SHOWROOM', effect: 'Unit Klasik Kolektor (Rp 410 Jt)' },
        { id: 'VEH:motor_volt_aether', name: 'Motor: Volt-Blade Aether EV-R', icon: '⚡', category: 'SHOWROOM', effect: 'Unit Aether-Hybrid (Rp 165 Jt)' },
        { id: 'VEH:mobil_chronos', name: 'Mobil: Alta-E Chronos Hybrid GT', icon: '🚀', category: 'SHOWROOM', effect: 'Unit Aether-Hybrid (Rp 640 Jt)' },
        { id: 'MEK:mek_budi', name: 'Mekanik: Bang Budi (Senior Mesin)', icon: '🔧', category: 'SHOWROOM', effect: 'Mekanik Showroom: +20% Speed, +15% Diagnostik' },
        { id: 'MEK:mek_raka', name: 'Mekanik: Raka Detailing (Bodi & Cat)', icon: '🔧', category: 'SHOWROOM', effect: 'Mekanik Showroom: -14% Harga Part, +15% Speed' },
        { id: 'MEK:mek_dimas', name: 'Mekanik: Dimas Scanner (Diagnostik Pro)', icon: '🔧', category: 'SHOWROOM', effect: 'Mekanik Showroom: +28% Diagnostik ECU' },
        { id: 'MEK:mek_surya', name: 'Mekanik: Koh Surya (Master Restorasi)', icon: '👨‍🔧', category: 'SHOWROOM', effect: 'Master Mekanik: +28% Speed, -18% Part, +22% Diag' }
    ];

    const ADMIN_BUFF_CATALOG = [
        { id: 'BUFF_ALL_STATS', group: 'ADMIN', icon: '🌟', name: 'BUFF_ALL_STATS (+Semua Stat %)', defaultVal: 50, durationSec: 600, desc: 'Menambah seluruh stat tempur (ATK, DEF, AGI, INT, VIT, LUK) sesuai persentase.' },
        { id: 'BUFF_ATK', group: 'ADMIN', icon: '⚔️', name: 'BUFF_ATK (+ATK %)', defaultVal: 50, durationSec: 600, desc: 'Meningkatkan ATK tempur sesuai persentase.' },
        { id: 'BUFF_DEF', group: 'ADMIN', icon: '🛡️', name: 'BUFF_DEF (+DEF %)', defaultVal: 50, durationSec: 600, desc: 'Meningkatkan DEF pertahanan sesuai persentase.' },
        { id: 'BUFF_AGI', group: 'ADMIN', icon: '💨', name: 'BUFF_AGI (+AGI %)', defaultVal: 50, durationSec: 600, desc: 'Meningkatkan kecepatan & menghindar (AGI) sesuai persentase.' },
        { id: 'BUFF_HP', group: 'ADMIN', icon: '❤️', name: 'BUFF_HP (+Max HP %)', defaultVal: 50, durationSec: 600, desc: 'Meningkatkan kapasitas Max HP sesuai persentase.' },
        { id: 'BUFF_MP', group: 'ADMIN', icon: '💧', name: 'BUFF_MP (+Max MP %)', defaultVal: 50, durationSec: 600, desc: 'Meningkatkan kapasitas Max MP sesuai persentase.' },
        { id: 'BUFF_CRIT', group: 'ADMIN', icon: '🎯', name: 'BUFF_CRIT (+Crit Rate & DMG %)', defaultVal: 35, durationSec: 600, desc: 'Menambah Crit Rate & Crit Damage sesuai persentase.' },
        { id: 'BOOST_GOLD', group: 'ADMIN', icon: '🪙', name: 'BOOST_GOLD (+Drop Gold %)', defaultVal: 100, durationSec: 600, desc: 'Melipatgandakan perolehan Gold Menara sesuai persentase.' },
        { id: 'BOOST_EXP', group: 'ADMIN', icon: '✨', name: 'BOOST_EXP (+EXP %)', defaultVal: 100, durationSec: 600, desc: 'Melipatgandakan perolehan EXP monster sesuai persentase.' },
        { id: 'INVULNERABLE', group: 'ADMIN', icon: '👼', name: 'INVULNERABLE (Kebal Damage 100%)', defaultVal: 100, durationSec: 600, desc: 'Kebal mutlak terhadap seluruh serangan monster & debuff.' },
        { id: 'STONE:stone_darkness', group: 'STONE', icon: '🌑', name: 'Buff Kegelapan (Batuan)', defaultVal: 100, durationSec: 1200, desc: 'Kekuatan asli: Stat +99% selama 20 Menit (100% = kekuatan penuh).' },
        { id: 'STONE:stone_divine', group: 'STONE', icon: '✨', name: 'Buff Cahaya Ilahi (Batuan)', defaultVal: 100, durationSec: 900, desc: 'Kekuatan asli: Status +100% selama 15 Menit (100% = kekuatan penuh).' },
        { id: 'BANTUAN:divine_shield', group: 'bantuan_pertahanan', icon: '🛡️', name: 'Perisai Ilahi [Tier V]', defaultVal: 100, durationSec: 600, desc: 'Kebal 100% Serangan & Debuff Elemen.' },
        { id: 'BANTUAN:overdrive_all', group: 'bantuan_taktis', icon: '⚡', name: 'Overdrive Tempur [Tier IV]', defaultVal: 100, durationSec: 120, desc: '+50% Semua Stat Tempur (ATK/DEF/AGI/INT/VIT/LUK).' },
        { id: 'BANTUAN:wrath_offense', group: 'bantuan_agresi', icon: '🔥', name: 'Amukan Serangan [Tier III]', defaultVal: 100, durationSec: 120, desc: '+75% ATK & INT.' },
        { id: 'BANTUAN:iron_bastion', group: 'bantuan_pertahanan', icon: '🏰', name: 'Zirah Baja [Tier III]', defaultVal: 100, durationSec: 180, desc: '+75% DEF & VIT.' },
        { id: 'BANTUAN:element_resonance', group: 'bantuan_taktis', icon: '🌀', name: 'Resonansi Elemen [Tier IV]', defaultVal: 100, durationSec: 180, desc: 'Keunggulan Elemen 1.5x → 2.0x.' },
        { id: 'BANTUAN:pure_oxygen', group: 'bantuan_regenerasi', icon: '🫧', name: 'Aliran Oksigen Murni [Tier IV]', defaultVal: 100, durationSec: 120, desc: '+0.5 MP/s & Kebal Kelelahan.' },
        { id: 'BANTUAN:wolf_fang', group: 'bantuan_agresi', icon: '🐺', name: 'Taring Serigala [Tier I]', defaultVal: 100, durationSec: 1500, desc: '+15% ATK.' },
        { id: 'BANTUAN:eagle_eye', group: 'bantuan_agresi', icon: '🦅', name: 'Mata Elang [Tier I]', defaultVal: 100, durationSec: 1500, desc: '+18% Crit Rate.' },
        { id: 'BANTUAN:flash_slash', group: 'bantuan_agresi', icon: '⚡', name: 'Tebasan Kilat [Tier II]', defaultVal: 100, durationSec: 1200, desc: '+15% AGI & +15% Double Hit.' },
        { id: 'BANTUAN:ember_wrath', group: 'bantuan_agresi', icon: '🔥', name: 'Bara Amarah [Tier II]', defaultVal: 100, durationSec: 1200, desc: '+12% ATK & +10% Crit Rate.' },
        { id: 'BANTUAN:berserker_rage', group: 'bantuan_agresi', icon: '💢', name: 'Amukan Berserker [Tier II]', defaultVal: 100, durationSec: 1200, desc: '+30% ATK, -10% DEF.' },
        { id: 'BANTUAN:fatal_exec', group: 'bantuan_agresi', icon: '💀', name: 'Eksekusi Fatal [Tier III]', defaultVal: 100, durationSec: 900, desc: '+45% Crit Damage.' },
        { id: 'BANTUAN:killer_instinct', group: 'bantuan_agresi', icon: '🗡️', name: 'Naluri Pembunuh [Tier III]', defaultVal: 100, durationSec: 900, desc: '+35% DMG ke Musuh HP < 30%.' },
        { id: 'BANTUAN:armor_breaker', group: 'bantuan_agresi', icon: '🔨', name: 'Pemecah Zirah [Tier III]', defaultVal: 100, durationSec: 900, desc: 'Menembus 20% DEF Musuh.' },
        { id: 'BANTUAN:king_hunter', group: 'bantuan_agresi', icon: '👑', name: 'Pemburu Raja [Tier IV]', defaultVal: 100, durationSec: 720, desc: '+30% DMG ke Penguasa Lantai (Boss).' },
        { id: 'BANTUAN:crit_overdrive', group: 'bantuan_agresi', icon: '🎯', name: 'Overdrive Kritis [Tier V]', defaultVal: 100, durationSec: 480, desc: '+25% Crit Rate & +55% Crit Damage.' },
        { id: 'BANTUAN:steel_skin', group: 'bantuan_pertahanan', icon: '🛡️', name: 'Kulit Baja [Tier I]', defaultVal: 100, durationSec: 1500, desc: '+20% DEF.' },
        { id: 'BANTUAN:giant_heart', group: 'bantuan_pertahanan', icon: '❤️', name: 'Jantung Raksasa [Tier I]', defaultVal: 100, durationSec: 1500, desc: '+25% Max HP.' },
        { id: 'BANTUAN:shadow_reflex', group: 'bantuan_pertahanan', icon: '💨', name: 'Refleks Bayangan [Tier II]', defaultVal: 100, durationSec: 1200, desc: '+12% Evasion (Menghindar).' },
        { id: 'BANTUAN:thorn_armor', group: 'bantuan_pertahanan', icon: '🌵', name: 'Zirah Duri [Tier II]', defaultVal: 100, durationSec: 1200, desc: 'Memantulkan 15% Damage Masuk.' },
        { id: 'BANTUAN:turtle_shell', group: 'bantuan_pertahanan', icon: '🐢', name: 'Tempurung Kura-Kura [Tier II]', defaultVal: 100, durationSec: 1200, desc: '+35% DEF, -10% Speed.' },
        { id: 'BANTUAN:aether_shield', group: 'bantuan_pertahanan', icon: '🔰', name: 'Perisai Aether [Tier III]', defaultVal: 100, durationSec: 900, desc: 'Reduksi 18% Semua Damage.' },
        { id: 'BANTUAN:eternal_bastion', group: 'bantuan_pertahanan', icon: '🏯', name: 'Benteng Abadi [Tier III]', defaultVal: 100, durationSec: 900, desc: '+25% DEF & +20% Max HP.' },
        { id: 'BANTUAN:boss_ward', group: 'bantuan_pertahanan', icon: '🧿', name: 'Penangkal Boss [Tier IV]', defaultVal: 100, durationSec: 720, desc: '-30% Damage dari Boss.' },
        { id: 'BANTUAN:iron_will', group: 'bantuan_pertahanan', icon: '🧱', name: 'Tekad Baja [Tier IV]', defaultVal: 100, durationSec: 600, desc: 'Kebal 1x Serangan Mematikan (sisa 1 HP).' },
        { id: 'BANTUAN:divine_aegis', group: 'bantuan_pertahanan', icon: '👼', name: 'Aegis Ilahi [Tier V]', defaultVal: 100, durationSec: 480, desc: '-30% Damage Masuk & +25% DEF.' },
        { id: 'BANTUAN:breath_of_life', group: 'bantuan_regenerasi', icon: '💚', name: 'Napas Kehidupan [Tier I]', defaultVal: 100, durationSec: 1500, desc: '+35% HP Regen Tempur.' },
        { id: 'BANTUAN:mana_spring', group: 'bantuan_regenerasi', icon: '💧', name: 'Mata Air Mana [Tier I]', defaultVal: 100, durationSec: 1500, desc: '+40% MP Regen Tempur.' },
        { id: 'BANTUAN:astral_efficiency', group: 'bantuan_regenerasi', icon: '✨', name: 'Efisiensi Astral [Tier II]', defaultVal: 100, durationSec: 1200, desc: '-20% Konsumsi MP Skill.' },
        { id: 'BANTUAN:harmony_flow', group: 'bantuan_regenerasi', icon: '🌊', name: 'Aliran Harmoni [Tier II]', defaultVal: 100, durationSec: 1200, desc: '+25% HP & MP Regen.' },
        { id: 'BANTUAN:sacred_dew', group: 'bantuan_regenerasi', icon: '🌿', name: 'Tetes Embun Suci [Tier II]', defaultVal: 100, durationSec: 1200, desc: 'Pulih +3% Max HP per Kill.' },
        { id: 'BANTUAN:soul_siphon', group: 'bantuan_regenerasi', icon: '🔮', name: 'Penyerap Jiwa [Tier II]', defaultVal: 100, durationSec: 1200, desc: 'Pulih +5% Max MP per Kill.' },
        { id: 'BANTUAN:minor_vampirism', group: 'bantuan_regenerasi', icon: '🩸', name: 'Vampirisme Minor [Tier III]', defaultVal: 100, durationSec: 900, desc: 'Lifesteal 6% dari Serangan.' },
        { id: 'BANTUAN:ocean_core', group: 'bantuan_regenerasi', icon: '💠', name: 'Inti Samudra [Tier III]', defaultVal: 100, durationSec: 900, desc: '+60% MP Regen & -15% Biaya MP.' },
        { id: 'BANTUAN:dragon_blood', group: 'bantuan_regenerasi', icon: '🐉', name: 'Darah Naga [Tier IV]', defaultVal: 100, durationSec: 720, desc: '+50% HP Regen & +8% Lifesteal.' },
        { id: 'BANTUAN:rebirth_blessing', group: 'bantuan_regenerasi', icon: '🕊️', name: 'Kelahiran Kembali [Tier V]', defaultVal: 100, durationSec: 480, desc: '+45% HP/MP Regen & +10% Lifesteal.' },
        { id: 'BANTUAN:scholar_mind', group: 'bantuan_progresi', icon: '📚', name: 'Nalar Cendekia [Tier I]', defaultVal: 100, durationSec: 1500, desc: '+25% EXP.' },
        { id: 'BANTUAN:gold_pouch', group: 'bantuan_progresi', icon: '🪙', name: 'Kantung Emas [Tier I]', defaultVal: 100, durationSec: 1500, desc: '+25% Gold.' },
        { id: 'BANTUAN:scavenger_eye', group: 'bantuan_progresi', icon: '🔍', name: 'Mata Pemulung [Tier II]', defaultVal: 100, durationSec: 1200, desc: '+15% Drop Item & Material.' },
        { id: 'BANTUAN:midas_touch', group: 'bantuan_progresi', icon: '👑', name: 'Sentuhan Midas [Tier II]', defaultVal: 100, durationSec: 1200, desc: '+20% Gold & +15% EXP.' },
        { id: 'BANTUAN:stone_seeker', group: 'bantuan_progresi', icon: '💎', name: 'Pencari Batuan [Tier III]', defaultVal: 100, durationSec: 900, desc: '+25% Peluang Drop Fragmen.' },
        { id: 'BANTUAN:merchant_instinct', group: 'bantuan_progresi', icon: '💰', name: 'Insting Saudagar [Tier III]', defaultVal: 100, durationSec: 900, desc: '+40% Gold.' },
        { id: 'BANTUAN:fortune_blessing', group: 'bantuan_progresi', icon: '🍀', name: 'Berkah Keberuntungan [Tier III]', defaultVal: 100, durationSec: 900, desc: '+20% Drop Rate & Gold.' },
        { id: 'BANTUAN:rankup_catalyst', group: 'bantuan_progresi', icon: '🚀', name: 'Katalis Naik Kelas [Tier IV]', defaultVal: 100, durationSec: 720, desc: '+35% EXP & +15% Drop Rate.' },
        { id: 'BANTUAN:season_accel', group: 'bantuan_progresi', icon: '⏱️', name: 'Akselerasi Season [Tier IV]', defaultVal: 100, durationSec: 600, desc: '+50% EXP.' },
        { id: 'BANTUAN:tower_treasure', group: 'bantuan_progresi', icon: '🏆', name: 'Harta Karun Menara [Tier V]', defaultVal: 100, durationSec: 480, desc: '+50% Gold, +35% EXP & +20% Drop.' },
        { id: 'BANTUAN:auto_focus', group: 'bantuan_taktis', icon: '🤖', name: 'Fokus Otomatis [Tier I]', defaultVal: 100, durationSec: 1800, desc: '+15% Damage Auto-Serang.' },
        { id: 'BANTUAN:machine_efficiency', group: 'bantuan_taktis', icon: '⚙️', name: 'Efisiensi Mesin [Tier I]', defaultVal: 100, durationSec: 1800, desc: '+20% Regen & +10% DEF.' },
        { id: 'BANTUAN:survival_instinct', group: 'bantuan_taktis', icon: '🫀', name: 'Insting Bertahan [Tier II]', defaultVal: 100, durationSec: 1200, desc: '+30% DEF & Regen saat HP < 40%.' },
        { id: 'BANTUAN:phantom_step', group: 'bantuan_taktis', icon: '👻', name: 'Langkah Hantu [Tier II]', defaultVal: 100, durationSec: 1200, desc: '+15% SPD & +10% Evasion.' },
        { id: 'BANTUAN:chain_combo', group: 'bantuan_taktis', icon: '⛓️', name: 'Kombo Berantai [Tier III]', defaultVal: 100, durationSec: 900, desc: '+2% Damage per Hit Beruntun.' },
        { id: 'BANTUAN:climber_protocol', group: 'bantuan_taktis', icon: '🧗', name: 'Protokol Pendaki [Tier III]', defaultVal: 100, durationSec: 900, desc: '+25% Damage di Lantai Baru.' },
        { id: 'BANTUAN:yinyang_balance', group: 'bantuan_taktis', icon: '☯️', name: 'Keseimbangan Yin-Yang [Tier III]', defaultVal: 100, durationSec: 900, desc: '+15% Semua Stat Dasar.' },
        { id: 'BANTUAN:darkness_resonance', group: 'bantuan_taktis', icon: '🌑', name: 'Resonansi Kegelapan [Tier IV]', defaultVal: 100, durationSec: 720, desc: '+25% Efek Batuan Kegelapan.' },
        { id: 'BANTUAN:light_resonance', group: 'bantuan_taktis', icon: '🌟', name: 'Resonansi Cahaya [Tier IV]', defaultVal: 100, durationSec: 720, desc: '+25% Efek Batuan Cahaya Ilahi.' },
        { id: 'BANTUAN:system_singularity', group: 'bantuan_taktis', icon: '🌌', name: 'Singularity Sistem [Tier V]', defaultVal: 100, durationSec: 360, desc: '+25% Semua Stat, EXP & Gold.' }
    ];

    const BUFF_META_MAP = Object.create(null);
    ADMIN_BUFF_CATALOG.forEach(b => {
        BUFF_META_MAP[b.id] = { icon: b.icon, label: b.name, desc: b.desc, group: b.group, defaultVal: b.defaultVal, durationSec: b.durationSec };
    });

    const INSTANT_ASSIST_META = {
        FULL_HEAL: { icon: '💖', label: 'Full Heal 100% HP & MP + Hapus Semua Debuff' },
        FULL_ENERGY: { icon: '⚡', label: 'Pulihkan Energi Menara Penuh' },
        INSTANT_REVIVE: { icon: '👼', label: 'Bangkitkan Karakter (Instant Revive)' }
    };

    let cachedKvGifts = [];
    let cachedKvBuffs = [];
    let cachedShopGiftItems = [];
    let kvGiftBundle = [];

    async function ensurePlayersLoadedForTargets(force = false) {
        if (!force && cachedPlayerRecords.length > 0) return cachedPlayerRecords;
        try {
            const keys = await workerKvList('player:');
            const loaded = [];
            await runPool(keys, 6, async (k) => {
                const val = await workerKvGet(k).catch(() => null);
                if (val && typeof val === 'object') {
                    const accountId = val.accountId || k.replace(/^player:/, '');
                    loaded.push({ ...val, accountId });
                }
            });
            cachedPlayerRecords = loaded.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
        } catch (_) {}
        return cachedPlayerRecords;
    }

    function populateTargetSelect(selectId, inputId) {
        const sel = document.getElementById(selectId);
        const inp = document.getElementById(inputId);
        if (!sel) return;
        const curVal = inp ? String(inp.value || 'ALL').trim().toUpperCase() : String(sel.value || 'ALL').trim().toUpperCase();
        const opts = ['<option value="ALL">🌐 Semua Pemain (ALL)</option>'];
        cachedPlayerRecords.forEach(p => {
            const aid = String(p.accountId || '').trim().toUpperCase();
            if (!aid) return;
            const sd = (p.saveData && p.saveData.player) ? p.saveData.player : {};
            const pname = p.playerName || sd.name || 'Petualang ALTA';
            const lv = p.level || sd.level || 1;
            opts.push(`<option value="${escapeHtml(aid)}">👤 ${escapeHtml(pname)} (${escapeHtml(aid)} · Lv.${lv})</option>`);
        });
        sel.innerHTML = opts.join('');
        const matched = Array.from(sel.options).some(o => o.value === curVal);
        sel.value = matched ? curVal : 'ALL';
    }

    function onGiftTargetSelectChange() {
        const sel = document.getElementById('kv-gift-target-sel');
        const inp = document.getElementById('kv-gift-target-id');
        if (sel && inp) inp.value = sel.value || 'ALL';
    }

    function onBuffTargetSelectChange() {
        const sel = document.getElementById('kv-buff-target-sel');
        const inp = document.getElementById('kv-buff-target-id');
        if (sel && inp) inp.value = sel.value || 'ALL';
    }

    function normalizeAdminTargetId(raw) {
        const up = String(raw || '').trim().toUpperCase();
        if (!up || up === 'ALL') return 'ALL';
        if (!/^ALTA-[A-Z0-9]{4,16}$/.test(up)) return null;
        return up;
    }

    function resolveTargetDisplayName(targetId) {
        if (targetId === 'ALL') return 'Semua Pemain (ALL)';
        const found = cachedPlayerRecords.find(p => String(p.accountId || '').toUpperCase() === targetId);
        return found && found.playerName ? `${found.playerName} (${targetId})` : targetId;
    }

    function getGiftCatalogOptions() {
        const merged = getMergedCatalogList().filter(it => (it.status || 'active').toLowerCase() !== 'deleted');
        const map = new Map();
        SPECIAL_GIFT_EXTRAS.forEach(sp => map.set(sp.id, sp));
        TITLE_GIFT_EXTRAS.forEach(tl => map.set(tl.id, tl));
        merged.forEach(it => map.set(it.id, it));
        EXTRA_SKILL_GIFT_LIST.forEach(sk => { if (!map.has(sk.id)) map.set(sk.id, sk); });
        SHOWROOM_GIFT_EXTRAS.forEach(sr => map.set(sr.id, sr));
        cachedShopGiftItems.forEach(si => {
            if (!si || !si.id) return;
            const sid = String(si.id).trim();
            if (!map.has(sid)) {
                map.set(sid, {
                    id: sid,
                    name: `${si.name || sid} (Toko Resmi)`,
                    icon: si.icon || '🛒',
                    category: 'SHOP',
                    rawCategory: si.category || 'ITEM',
                    rarity: si.rarity || 'RARE',
                    effectType: si.effectType || 'NONE',
                    effectValue: Number(si.effectValue) || 0,
                    activeDurationSec: Number(si.activeDurationSec) || 0,
                    cooldownSec: Number(si.cooldownSec) || 0,
                    effect: si.description || 'Item dari Toko Resmi ALTA'
                });
            }
        });
        ADMIN_BUFF_CATALOG.forEach(bf => {
            const bid = `BUFF:${bf.id}`;
            map.set(bid, {
                id: bid,
                name: `Buff: ${bf.name}`,
                icon: bf.icon || '⚡',
                category: 'BUFF',
                effectType: 'BUFF',
                effectValue: bf.defaultVal,
                activeDurationSec: bf.durationSec,
                effect: `${bf.desc} (1 Qty = ${formatDurationHuman(bf.durationSec)})`
            });
        });
        return Array.from(map.values());
    }

    function populateGiftItemDropdown() {
        const sel = document.getElementById('kv-gift-item-id');
        if (!sel) return;
        const prev = sel.value;
        const searchQ = String((document.getElementById('kv-gift-item-search') && document.getElementById('kv-gift-item-search').value) || '').trim().toLowerCase();
        const catFilter = String((document.getElementById('kv-gift-cat-filter') && document.getElementById('kv-gift-cat-filter').value) || 'ALL').toUpperCase();

        const all = getGiftCatalogOptions();
        const countBadge = document.getElementById('kv-gift-catalog-count');
        if (countBadge) countBadge.textContent = `${all.length} pilihan`;

        const filtered = all.filter(it => {
            const cat = String(it.category || 'ITEM').toUpperCase();
            if (catFilter !== 'ALL' && cat !== catFilter) return false;
            if (searchQ) {
                const hay = `${it.id} ${it.name || ''} ${it.effect || ''} ${it.tier || ''} ${cat}`.toLowerCase();
                if (!hay.includes(searchQ)) return false;
            }
            return true;
        });

        const groups = {
            SPECIAL: { label: '✨ Hadiah Spesial, Poin, Scroll & Kosmetik', items: [] },
            POTION: { label: '🧪 Potion & Elixir', items: [] },
            WEAPON: { label: '⚔️ Senjata', items: [] },
            ARMOR: { label: '🛡️ Armor & Pelindung', items: [] },
            ITEM: { label: '🎒 Artefak, Material & Item', items: [] },
            SKILL: { label: '⚡ Semua Skill (Katalog, Grimoire, Boss & Job)', items: [] },
            BUFF: { label: '🔥 Semua Buff (Admin, Batuan & 56 Bantuan)', items: [] },
            SHOWROOM: { label: '🚗 Showroom (Kendaraan & Mekanik)', items: [] },
            TITLE: { label: '🏆 Gelar (Title) Permanen', items: [] },
            SHOP: { label: '🛒 Item Toko Resmi', items: [] }
        };
        filtered.forEach(it => {
            const cat = String(it.category || 'ITEM').toUpperCase();
            if (groups[cat]) groups[cat].items.push(it);
            else groups.ITEM.items.push(it);
        });
        let html = `<option value="">-- Tanpa Item (${filtered.length} cocok) --</option>`;
        Object.keys(groups).forEach(gk => {
            const g = groups[gk];
            if (!g.items.length) return;
            html += `<optgroup label="${escapeHtml(g.label)} (${g.items.length})">`;
            g.items.forEach(it => {
                html += `<option value="${escapeHtml(it.id)}">${escapeHtml(it.icon || '📦')} ${escapeHtml(it.name || it.id)} [${escapeHtml(it.id)}]</option>`;
            });
            html += '</optgroup>';
        });
        sel.innerHTML = html;
        if (prev && Array.from(sel.options).some(o => o.value === prev)) {
            sel.value = prev;
        } else if (searchQ && filtered.length > 0) {
            sel.value = filtered[0].id;
        }
    }

    function renderGiftBundleList() {
        const box = document.getElementById('kv-gift-bundle-box');
        const listEl = document.getElementById('kv-gift-bundle-list');
        const cntEl = document.getElementById('kv-gift-bundle-count');
        if (!box || !listEl || !cntEl) return;
        cntEl.textContent = String(kvGiftBundle.length);
        if (!kvGiftBundle.length) {
            box.classList.add('hidden');
            listEl.innerHTML = '';
            return;
        }
        box.classList.remove('hidden');
        listEl.innerHTML = kvGiftBundle.map((b, idx) => `
            <span class="item-chip">
                ${escapeHtml(b.itemIcon || '📦')} ${escapeHtml(b.itemName || b.itemId)} ×${Number(b.qty) || 1}
                <button type="button" onclick="removeGiftBundleAt(${idx})" title="Hapus">×</button>
            </span>
        `).join('');
    }

    function addGiftItemToBundle() {
        const sel = document.getElementById('kv-gift-item-id');
        const qtyInp = document.getElementById('kv-gift-item-qty');
        const itemId = sel ? String(sel.value || '').trim() : '';
        const qty = Math.max(1, Math.floor(Number(qtyInp && qtyInp.value) || 1));
        if (!itemId) return setMsg('kv-gift-msg', 'Pilih item/skill/buff terlebih dahulu sebelum ditambahkan ke paket.', true);

        const catEntry = getGiftCatalogOptions().find(x => String(x.id) === itemId);
        const existing = kvGiftBundle.find(x => x.itemId === itemId);
        if (existing) {
            existing.qty += qty;
        } else {
            kvGiftBundle.push({
                itemId,
                itemCode: itemId,
                itemName: catEntry ? (catEntry.name || itemId) : itemId,
                itemIcon: catEntry ? (catEntry.icon || '📦') : '📦',
                itemCategory: catEntry ? (catEntry.rawCategory || catEntry.category || 'ITEM') : 'ITEM',
                itemRarity: catEntry ? (catEntry.rarity || 'RARE') : 'RARE',
                effectType: catEntry ? (catEntry.effectType || 'NONE') : 'NONE',
                effectValue: catEntry ? (Number(catEntry.effectValue) || 0) : 0,
                activeDurationSec: catEntry ? (Number(catEntry.activeDurationSec) || 0) : 0,
                cooldownSec: catEntry ? (Number(catEntry.cooldownSec) || 0) : 0,
                itemDescription: catEntry ? (catEntry.effect || catEntry.description || '') : '',
                qty
            });
        }
        if (sel) sel.value = '';
        if (qtyInp) qtyInp.value = '1';
        renderGiftBundleList();
        setMsg('kv-gift-msg', `Ditambahkan ke paket (${kvGiftBundle.length} jenis item). Klik Kirim Hadiah jika sudah selesai.`, false);
    }

    function removeGiftBundleAt(idx) {
        if (idx >= 0 && idx < kvGiftBundle.length) {
            kvGiftBundle.splice(idx, 1);
            renderGiftBundleList();
        }
    }

    function clearGiftBundle() {
        kvGiftBundle = [];
        renderGiftBundleList();
    }

    async function refreshKvGiftsScreen() {
        const histBox = document.getElementById('kv-gifts-history');
        try {
            const [, , shopKeys] = await Promise.all([
                ensurePlayersLoadedForTargets(true),
                Object.keys(kvItemsMap).length === 0 ? refreshKvCatalog() : Promise.resolve(),
                workerKvList('shop:item:').catch(() => [])
            ]);
            const shopItems = [];
            await runPool(shopKeys, 6, async (sk) => {
                const sv = await workerKvGet(sk).catch(() => null);
                if (sv && typeof sv === 'object') shopItems.push(sv);
            });
            cachedShopGiftItems = shopItems;

            if (!cachedEconomyVault) {
                try {
                    const econRes = await adminWorkerFetch('/api/economy/status', { method: 'GET' });
                    if (econRes && econRes.vault) cachedEconomyVault = econRes.vault;
                } catch (_) {}
            }
            updateGlobalEconomyIndicators();

            populateTargetSelect('kv-gift-target-sel', 'kv-gift-target-id');
            populateGiftItemDropdown();

            const [giftKeys, claimKeys] = await Promise.all([
                workerKvList('gift:'),
                workerKvList('giftclaim:').catch(() => [])
            ]);
            const claimCounts = Object.create(null);
            claimKeys.forEach(ck => {
                const rest = ck.slice('giftclaim:'.length);
                const idx = rest.lastIndexOf(':');
                const gid = idx > 0 ? rest.slice(0, idx) : rest;
                if (gid) claimCounts[gid] = (claimCounts[gid] || 0) + 1;
            });

            const loaded = [];
            await runPool(giftKeys, 6, async (k) => {
                const val = await workerKvGet(k).catch(() => null);
                if (val && typeof val === 'object') {
                    const gid = val.giftId || k.split(':').slice(2).join(':');
                    loaded.push({ key: k, ...val, giftId: gid, claimCount: claimCounts[gid] || 0 });
                }
            });
            cachedKvGifts = loaded.sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));

            if (!cachedKvGifts.length) {
                histBox.innerHTML = '<div class="card status-text">Belum ada riwayat hadiah yang dikirim.</div>';
                return;
            }
            const ok = isAuthorized();
            histBox.innerHTML = cachedKvGifts.map(g => {
                const safeKey = escapeHtml(g.key);
                const tid = String(g.targetId || 'ALL').toUpperCase();
                const isAll = tid === 'ALL';
                const statusBadge = isAll
                    ? `<span class="pill pill-cyan">🌐 Diklaim ${g.claimCount || 0} pemain</span>`
                    : (g.claimed ? '<span class="pill pill-ok">✅ Diklaim</span>' : '<span class="pill pill-warn">⏳ Terkirim</span>');
                const parts = [];
                const displayGold = Math.max(0, Number(g.grantedGold || g.grantedGoldPerPlayer || g.gold || 0));
                if (displayGold > 0) {
                    parts.push(`🪙 +${displayGold.toLocaleString('id-ID')} Gold${g.grantedGold || g.grantedGoldPerPlayer ? ' (Brankas Admin)' : ''}`);
                }
                if (Array.isArray(g.items) && g.items.length > 0) {
                    g.items.forEach(it => {
                        if (it && it.itemId && Number(it.qty || 1) > 0) {
                            parts.push(`${escapeHtml(it.itemIcon || '📦')} ${escapeHtml(it.itemName || it.itemId)} ×${Number(it.qty || 1)}`);
                        }
                    });
                } else if (g.itemId && Number(g.itemQty) > 0) {
                    parts.push(`${escapeHtml(g.itemIcon || '📦')} ${escapeHtml(g.itemName || g.itemId)} ×${Number(g.itemQty)}`);
                }
                const ts = g.createdAt ? new Date(g.createdAt).toLocaleString('id-ID') : '-';

                return `
                    <div class="card">
                        <div class="row" style="margin-bottom:5px;">
                            <strong>🎁 ${escapeHtml(g.title || 'Hadiah Admin')}</strong>
                            ${statusBadge}
                        </div>
                        <div class="mono status-text" style="background:none;border:none;padding:0;margin-bottom:4px;font-size:0.74rem;color:#67e8f9;">Target: ${escapeHtml(g.targetName || resolveTargetDisplayName(tid))} · ${escapeHtml(ts)}</div>
                        <div class="status-text" style="background:none;border:none;padding:0;margin-bottom:5px;color:#fde68a;">${parts.join(' · ') || '-'}</div>
                        ${g.message ? `<div class="status-text" style="background:none;border:none;padding:0;margin-bottom:8px;font-size:0.78rem;">"${escapeHtml(g.message)}"</div>` : ''}
                        <div class="row-wrap">
                            <button type="button" class="btn btn-sm btn-danger" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="deleteKvGift('${safeKey}')">🗑️ Hapus</button>
                        </div>
                    </div>
                `;
            }).join('');
        } catch (err) {
            histBox.innerHTML = `<div class="card status-text status-err">Gagal memuat riwayat hadiah: ${escapeHtml(err.message)}</div>`;
        }
    }

    function resetKvGiftForm() {
        document.getElementById('kv-gift-gold').value = '0';
        const srch = document.getElementById('kv-gift-item-search');
        if (srch) srch.value = '';
        const cf = document.getElementById('kv-gift-cat-filter');
        if (cf) cf.value = 'ALL';
        populateGiftItemDropdown();
        document.getElementById('kv-gift-item-id').value = '';
        document.getElementById('kv-gift-item-qty').value = '1';
        document.getElementById('kv-gift-title').value = '';
        document.getElementById('kv-gift-message').value = '';
        clearGiftBundle();
    }

    async function sendKvGift() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        if (isBusy) return;
        const targetId = normalizeAdminTargetId(document.getElementById('kv-gift-target-id').value);
        if (!targetId) return setMsg('kv-gift-msg', 'ID Target harus ALL atau format ALTA-XXXXXX.', true);

        const gold = Math.max(0, Math.floor(Number(document.getElementById('kv-gift-gold').value) || 0));
        const selectedId = String(document.getElementById('kv-gift-item-id').value || '').trim();
        const selectedQty = selectedId ? Math.max(1, Math.floor(Number(document.getElementById('kv-gift-item-qty').value) || 1)) : 0;

        const itemsToSend = kvGiftBundle.map(b => ({ ...b }));
        if (selectedId && selectedQty > 0) {
            const catEntry = getGiftCatalogOptions().find(x => String(x.id) === selectedId);
            const dup = itemsToSend.find(x => x.itemId === selectedId);
            if (dup) {
                dup.qty += selectedQty;
            } else {
                itemsToSend.push({
                    itemId: selectedId,
                    itemCode: selectedId,
                    itemName: catEntry ? (catEntry.name || selectedId) : selectedId,
                    itemIcon: catEntry ? (catEntry.icon || '📦') : '📦',
                    itemCategory: catEntry ? (catEntry.rawCategory || catEntry.category || 'ITEM') : 'ITEM',
                    itemRarity: catEntry ? (catEntry.rarity || 'RARE') : 'RARE',
                    effectType: catEntry ? (catEntry.effectType || 'NONE') : 'NONE',
                    effectValue: catEntry ? (Number(catEntry.effectValue) || 0) : 0,
                    activeDurationSec: catEntry ? (Number(catEntry.activeDurationSec) || 0) : 0,
                    cooldownSec: catEntry ? (Number(catEntry.cooldownSec) || 0) : 0,
                    itemDescription: catEntry ? (catEntry.effect || catEntry.description || '') : '',
                    qty: selectedQty
                });
            }
        }

        if (gold <= 0 && itemsToSend.length === 0) {
            return setMsg('kv-gift-msg', 'Isi minimal satu hadiah: Gold (Brankas Admin) atau Item/Skill/Buff.', true);
        }

        const firstItem = itemsToSend[0] || null;
        const giftId = 'GFT_' + Date.now().toString(36).toUpperCase() + '_' + Math.random().toString(36).slice(2, 6).toUpperCase();
        const title = String(document.getElementById('kv-gift-title').value || '').trim() || 'Hadiah Spesial dari Admin ALTA';
        const message = String(document.getElementById('kv-gift-message').value || '').trim() || 'Selamat! Hadiah dari Admin telah tiba di akunmu.';
        const targetName = resolveTargetDisplayName(targetId);

        isBusy = true;
        try {
            let goldGrantedSuccess = 0;
            if (gold > 0) {
                if (targetId === 'ALL') {
                    await ensurePlayersLoadedForTargets(true);
                    const validAccounts = cachedPlayerRecords
                        .map(p => String(p.accountId || '').trim().toUpperCase())
                        .filter(aid => /^ALTA-[A-Z0-9]{4,16}$/.test(aid));
                    if (!validAccounts.length) {
                        throw new Error('Belum ada akun pemain terdaftar untuk distribusi Gold ALL.');
                    }
                    const totalNeeded = gold * validAccounts.length;
                    const availVault = Number((cachedEconomyVault && cachedEconomyVault.adminVaultGold) || 0);
                    if (availVault < totalNeeded) {
                        throw new Error(`Brankas Admin (${availVault.toLocaleString('id-ID')} Gold) tidak cukup untuk ${validAccounts.length} akun × ${gold.toLocaleString('id-ID')} = ${totalNeeded.toLocaleString('id-ID')} Gold.`);
                    }
                    setMsg('kv-gift-msg', `Mentransfer ${gold.toLocaleString('id-ID')} Gold ke ${validAccounts.length} akun...`, false, true);
                    for (const aid of validAccounts) {
                        const grantRes = await adminWorkerFetch('/api/economy/grant', {
                            method: 'POST',
                            body: { accountId: aid, amount: gold }
                        });
                        if (grantRes && grantRes.vault) cachedEconomyVault = grantRes.vault;
                    }
                    goldGrantedSuccess = gold;
                } else {
                    const grantRes = await adminWorkerFetch('/api/economy/grant', {
                        method: 'POST',
                        body: { accountId: targetId, amount: gold }
                    });
                    if (grantRes && grantRes.vault) cachedEconomyVault = grantRes.vault;
                    goldGrantedSuccess = gold;
                }
                updateGlobalEconomyIndicators();
                if (typeof renderGoldVaultScreen === 'function') renderGoldVaultScreen();
            }

            const payload = {
                giftId,
                nonce: giftId,
                targetId,
                targetName,
                gold: 0,
                grantedGold: targetId !== 'ALL' ? goldGrantedSuccess : 0,
                grantedGoldPerPlayer: targetId === 'ALL' ? goldGrantedSuccess : 0,
                goldVault: 0,
                kasRp: 0,
                rp: 0,
                itemId: firstItem ? firstItem.itemId : '',
                itemCode: firstItem ? firstItem.itemCode : '',
                itemName: firstItem ? firstItem.itemName : '',
                itemIcon: firstItem ? firstItem.itemIcon : '📦',
                itemCategory: firstItem ? firstItem.itemCategory : 'ITEM',
                itemRarity: firstItem ? firstItem.itemRarity : 'RARE',
                effectType: firstItem ? firstItem.effectType : 'NONE',
                effectValue: firstItem ? firstItem.effectValue : 0,
                activeDurationSec: firstItem ? firstItem.activeDurationSec : 0,
                cooldownSec: firstItem ? firstItem.cooldownSec : 0,
                itemDescription: firstItem ? firstItem.itemDescription : '',
                itemQty: firstItem ? firstItem.qty : 0,
                items: itemsToSend,
                title,
                message: goldGrantedSuccess > 0
                    ? `${message} [🪙 +${goldGrantedSuccess.toLocaleString('id-ID')} Gold langsung dari Brankas Admin]`
                    : message,
                claimed: false,
                createdAt: Date.now(),
                updatedAt: Date.now()
            };

            await workerKvSet(`gift:${targetId}:${giftId}`, payload);
            broadcastAltaSync('GIFT_SENT', { targetId, giftId });
            setMsg('kv-gift-msg', `🎁 Hadiah "${title}" (${goldGrantedSuccess > 0 ? `+${goldGrantedSuccess.toLocaleString('id-ID')} Gold · ` : ''}${itemsToSend.length} item) berhasil dikirim ke ${targetName}!`);
            resetKvGiftForm();
            await refreshKvGiftsScreen();
            syncAdminBootstrap({ silent: true }).catch(() => {});
        } catch (err) {
            setMsg('kv-gift-msg', 'Gagal mengirim hadiah: ' + err.message, true);
        } finally {
            isBusy = false;
        }
    }

    async function deleteKvGift(kvKey) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            await workerKvDelete(kvKey);
            setMsg('kv-gift-msg', 'Riwayat hadiah dihapus dari KV.', false, true);
            await refreshKvGiftsScreen();
        } catch (err) {
            setMsg('kv-gift-msg', 'Gagal menghapus hadiah: ' + err.message, true);
        }
    }

    function populateAdminBuffDropdown() {
        const sel = document.getElementById('kv-buff-type');
        if (!sel) return;
        const prev = sel.value;
        const q = String((document.getElementById('kv-buff-search') && document.getElementById('kv-buff-search').value) || '').trim().toLowerCase();
        const filtered = ADMIN_BUFF_CATALOG.filter(b => {
            if (!q) return true;
            return `${b.id} ${b.name} ${b.desc} ${b.group}`.toLowerCase().includes(q);
        });
        const countEl = document.getElementById('kv-buff-catalog-count');
        if (countEl) countEl.textContent = `${ADMIN_BUFF_CATALOG.length} Buff`;

        const groupOrder = [
            { key: 'ADMIN', label: '⚡ Buff Inti Admin (Stat / Gold / EXP / Kebal)' },
            { key: 'STONE', label: '🪨 Buff Batuan Eksklusif (Kegelapan & Cahaya Ilahi)' },
            { key: 'bantuan_agresi', label: '⚔️ Bantuan Kategori Agresi' },
            { key: 'bantuan_pertahanan', label: '🛡️ Bantuan Kategori Pertahanan' },
            { key: 'bantuan_regenerasi', label: '💚 Bantuan Kategori Regenerasi' },
            { key: 'bantuan_progresi', label: '💰 Bantuan Kategori Progresi' },
            { key: 'bantuan_taktis', label: '🎯 Bantuan Kategori Taktis' }
        ];
        let html = '';
        groupOrder.forEach(gr => {
            const list = filtered.filter(b => b.group === gr.key);
            if (!list.length) return;
            html += `<optgroup label="${escapeHtml(gr.label)} (${list.length})">`;
            list.forEach(b => {
                html += `<option value="${escapeHtml(b.id)}">${escapeHtml(b.icon)} ${escapeHtml(b.name)}</option>`;
            });
            html += '</optgroup>';
        });
        if (!html) html = '<option value="BUFF_ALL_STATS">🌟 BUFF_ALL_STATS (Tidak ada yang cocok)</option>';
        sel.innerHTML = html;
        if (prev && Array.from(sel.options).some(o => o.value === prev)) {
            sel.value = prev;
        }
        onAdminBuffTypeChange(false);
    }

    function onAdminBuffTypeChange(applyDefaults = true) {
        const sel = document.getElementById('kv-buff-type');
        const valInp = document.getElementById('kv-buff-value');
        const valLbl = document.getElementById('kv-buff-value-label');
        const descEl = document.getElementById('kv-buff-desc-preview');
        if (!sel) return;
        const entry = ADMIN_BUFF_CATALOG.find(b => b.id === sel.value);
        if (!entry) return;
        const isNative = entry.group !== 'ADMIN';
        if (valLbl) {
            valLbl.textContent = isNative ? 'Skala Efek (%)' : 'Nilai Buff (%)';
        }
        if (applyDefaults && valInp) {
            valInp.value = String(entry.defaultVal);
            if (entry.durationSec > 0) setDhmsInputs('kv-buff-dur', entry.durationSec);
        }
        if (descEl) {
            descEl.textContent = isNative
                ? `${entry.icon} ${entry.desc} (100% = kekuatan asli, 200% = 2× lipat!)`
                : `${entry.icon} ${entry.desc}`;
        }
    }

    async function refreshKvBuffScreen() {
        const listBox = document.getElementById('kv-buff-active-list');
        try {
            await ensurePlayersLoadedForTargets(true);
            populateTargetSelect('kv-buff-target-sel', 'kv-buff-target-id');
            populateAdminBuffDropdown();
            updateDhmsPreview('kv-buff-dur');

            const keys = await workerKvList('buff:');
            const loaded = [];
            await runPool(keys, 6, async (k) => {
                const val = await workerKvGet(k).catch(() => null);
                if (val && typeof val === 'object') loaded.push({ key: k, ...val });
            });
            cachedKvBuffs = loaded.sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));

            const now = Date.now();
            const activeTimed = cachedKvBuffs.filter(b => b.kind !== 'INSTANT' && b.active !== false && Number(b.expiresAt) > now);
            const recentInstant = cachedKvBuffs.filter(b => b.kind === 'INSTANT').slice(0, 12);

            if (!activeTimed.length && !recentInstant.length) {
                listBox.innerHTML = '<div class="card status-text">Belum ada buff aktif atau riwayat bantuan instan di KV.</div>';
                return;
            }
            const ok = isAuthorized();
            const cards = [];
            activeTimed.forEach(b => {
                const remSec = Math.max(1, Math.ceil((Number(b.expiresAt) - now) / 1000));
                const meta = BUFF_META_MAP[b.buffType] || { icon: '⚡', label: b.buffType };
                const isNativeBuff = String(b.buffType || '').startsWith('BANTUAN:') || String(b.buffType || '').startsWith('STONE:');
                const valText = b.buffType === 'INVULNERABLE' || String(b.buffType).toLowerCase() === 'bantuan:divine_shield'
                    ? 'Kebal 100% DMG'
                    : (isNativeBuff ? `Skala ${Number(b.value || 100)}% (${meta.desc || 'Efek Aktif'})` : `+${Number(b.value || 0)}%`);
                cards.push(`
                    <div class="card" style="border-color:rgba(251,191,36,0.45);">
                        <div class="row" style="margin-bottom:5px;">
                            <strong>${escapeHtml(b.icon || meta.icon)} ${escapeHtml(b.title || meta.label)}</strong>
                            <span class="pill pill-ok">AKTIF · ${escapeHtml(formatDurationHuman(remSec))}</span>
                        </div>
                        <div class="mono status-text" style="background:none;border:none;padding:0;margin-bottom:4px;font-size:0.74rem;color:#67e8f9;">Target: ${escapeHtml(b.targetName || resolveTargetDisplayName(b.targetId || 'ALL'))}</div>
                        <div class="status-text" style="background:none;border:none;padding:0;margin-bottom:8px;color:#fde68a;">${escapeHtml(b.buffType)} · Efek: ${escapeHtml(valText)}</div>
                        <div class="row-wrap">
                            <button type="button" class="btn btn-sm btn-danger" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="revokeKvBuff('${escapeHtml(b.key)}')">🚫 Cabut Buff</button>
                        </div>
                    </div>
                `);
            });
            recentInstant.forEach(b => {
                const meta = INSTANT_ASSIST_META[b.action] || { icon: '⚡', label: b.action };
                const ts = b.createdAt ? new Date(b.createdAt).toLocaleString('id-ID') : '-';
                cards.push(`
                    <div class="card">
                        <div class="row" style="margin-bottom:4px;">
                            <strong>${escapeHtml(b.icon || meta.icon)} ${escapeHtml(b.label || meta.label)}</strong>
                            <span class="pill ${b.executed ? 'pill-ok' : 'pill-cyan'}">${b.executed ? '✅ Dieksekusi' : 'INSTAN'}</span>
                        </div>
                        <div class="mono status-text" style="background:none;border:none;padding:0;margin-bottom:8px;font-size:0.72rem;">Target: ${escapeHtml(b.targetName || resolveTargetDisplayName(b.targetId || 'ALL'))} · ${escapeHtml(ts)}</div>
                        <div class="row-wrap">
                            <button type="button" class="btn btn-sm" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="revokeKvBuff('${escapeHtml(b.key)}')">🗑️ Hapus Log</button>
                        </div>
                    </div>
                `);
            });
            listBox.innerHTML = cards.join('');
        } catch (err) {
            listBox.innerHTML = `<div class="card status-text status-err">Gagal memuat daftar buff: ${escapeHtml(err.message)}</div>`;
        }
    }

    async function sendKvInstantAssist(action) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        if (isBusy) return;
        const targetId = normalizeAdminTargetId(document.getElementById('kv-buff-target-id').value);
        if (!targetId) return setMsg('kv-buff-instant-msg', 'ID Target harus ALL atau format ALTA-XXXXXX.', true);

        const meta = INSTANT_ASSIST_META[action];
        if (!meta) return;
        const buffId = 'INS_' + Date.now().toString(36).toUpperCase() + '_' + Math.random().toString(36).slice(2, 6).toUpperCase();
        const targetName = resolveTargetDisplayName(targetId);
        const now = Date.now();

        isBusy = true;
        try {
            await workerKvSet(`buff:${targetId}:${buffId}`, {
                buffId,
                kind: 'INSTANT',
                action,
                icon: meta.icon,
                label: meta.label,
                targetId,
                targetName,
                executed: false,
                createdAt: now,
                updatedAt: now
            });
            setMsg('kv-buff-instant-msg', `${meta.icon} ${meta.label} dikirim ke ${targetName}!`);
            await refreshKvBuffScreen();
        } catch (err) {
            setMsg('kv-buff-instant-msg', 'Gagal mengirim bantuan instan: ' + err.message, true);
        } finally {
            isBusy = false;
        }
    }

    async function sendKvTimedBuff() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        if (isBusy) return;
        const targetId = normalizeAdminTargetId(document.getElementById('kv-buff-target-id').value);
        if (!targetId) return setMsg('kv-buff-timed-msg', 'ID Target harus ALL atau format ALTA-XXXXXX.', true);

        const buffType = document.getElementById('kv-buff-type').value;
        const meta = BUFF_META_MAP[buffType] || { icon: '⚡', label: buffType };
        const value = buffType === 'INVULNERABLE' || buffType.toLowerCase() === 'bantuan:divine_shield'
            ? 100
            : Math.max(1, Number(document.getElementById('kv-buff-value').value) || 0);
        const durationSec = combineDhmsToSeconds('kv-buff-dur');
        if (durationSec <= 0) return setMsg('kv-buff-timed-msg', 'Durasi buff harus lebih dari 0 detik.', true);

        const buffId = 'BUF_' + Date.now().toString(36).toUpperCase() + '_' + Math.random().toString(36).slice(2, 6).toUpperCase();
        const targetName = resolveTargetDisplayName(targetId);
        const title = String(document.getElementById('kv-buff-title').value || '').trim() || meta.label;
        const now = Date.now();
        const expiresAt = now + Math.round(durationSec * 1000);

        isBusy = true;
        try {
            await workerKvSet(`buff:${targetId}:${buffId}`, {
                buffId,
                kind: 'TIMED',
                buffType,
                buffLabel: meta.label,
                icon: meta.icon,
                title,
                value,
                durationSec,
                targetId,
                targetName,
                active: true,
                createdAt: now,
                expiresAt,
                updatedAt: now
            });
            setMsg('kv-buff-timed-msg', `${meta.icon} ${meta.label} (${value}%) aktif selama ${formatDurationHuman(durationSec)} untuk ${targetName}!`);
            await refreshKvBuffScreen();
        } catch (err) {
            setMsg('kv-buff-timed-msg', 'Gagal mengaktifkan buff: ' + err.message, true);
        } finally {
            isBusy = false;
        }
    }

    async function revokeKvBuff(kvKey) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            await workerKvDelete(kvKey);
            setMsg('kv-buff-timed-msg', 'Buff berhasil dicabut dari server KV.');
            await refreshKvBuffScreen();
        } catch (err) {
            setMsg('kv-buff-timed-msg', 'Gagal mencabut buff: ' + err.message, true);
        }
    }

    // --- 9. BRANKAS TIKET EKSKLUSIF ('artifacts:unique_tickets' · EXPIRE 24 JAM) ---
    const UNIQUE_TICKET_META = {
        EMAS: {
            icon: '🏆',
            title: 'Tiket Legendaris EMAS',
            color: '#facc15',
            border: 'rgba(250, 204, 21, 0.45)',
            bg: 'rgba(113, 63, 18, 0.22)',
            effect: 'Tier EMAS · +5 Level / +10 Lantai / Bonus Gold / VIP'
        },
        PERAK: {
            icon: '🥈',
            title: 'Tiket Legendaris PERAK',
            color: '#e2e8f0',
            border: 'rgba(203, 213, 225, 0.45)',
            bg: 'rgba(51, 65, 85, 0.30)',
            effect: 'Tier PERAK · Hadiah Eksklusif / Musik VIP'
        },
        KAYU: {
            icon: '🪵',
            title: 'Tiket Artefak KAYU',
            color: '#fb923c',
            border: 'rgba(251, 146, 60, 0.45)',
            bg: 'rgba(124, 45, 18, 0.22)',
            effect: 'Tier KAYU · Paket Item / Diskon Khusus'
        }
    };

    let cachedUniqueTicketsList = [];
    let cachedTicketsExpiredReturned = 0;

    async function refreshUniqueTicketsAdmin(forcePlayers = false) {
        const listEl = document.getElementById('utk-cards-list');
        if (!isAuthorized()) {
            if (listEl) listEl.innerHTML = '<div class="card status-text">Buka Kunci Master terlebih dahulu untuk mengelola Brankas Tiket Eksklusif.</div>';
            return;
        }
        if (listEl && !cachedUniqueTicketsList.length) {
            listEl.innerHTML = '<div class="status-text">Memuat Brankas Tiket Eksklusif dari server...</div>';
        }
        try {
            const [res] = await Promise.all([
                adminWorkerFetch('/api/tickets/list', { method: 'GET' }),
                ensurePlayersLoadedForTargets(forcePlayers)
            ]);
            cachedUniqueTicketsList = Array.isArray(res && res.tickets) ? res.tickets : [];
            cachedTicketsExpiredReturned = Number(res && res.expiredReturnedCount) || 0;
            renderUniqueTicketsAdmin();
            if (cachedTicketsExpiredReturned > 0) {
                setMsg('utk-msg', `⏱️ ${cachedTicketsExpiredReturned} tiket kedaluwarsa (>24 jam) otomatis ditarik kembali ke Brankas Admin.`);
            }
        } catch (err) {
            if (listEl) listEl.innerHTML = `<div class="card status-text status-err">Gagal memuat Brankas Tiket Eksklusif: ${escapeHtml(err.message)}</div>`;
        }
    }

    function renderUniqueTicketsAdmin() {
        const listEl = document.getElementById('utk-cards-list');
        const histEl = document.getElementById('utk-history-list');
        if (!listEl) return;

        const ok = isAuthorized();
        const playerOptsHtml = cachedPlayerRecords.map(p => {
            const aid = String(p.accountId || '').trim().toUpperCase();
            if (!aid) return '';
            const sd = (p.saveData && p.saveData.player) ? p.saveData.player : {};
            const pname = p.playerName || sd.name || 'Petualang ALTA';
            const lv = p.level || sd.level || 1;
            const keyMark = p.activeKey ? '🔑' : '⚠️';
            return `<option value="${escapeHtml(aid)}">${keyMark} ${escapeHtml(pname)} (${escapeHtml(aid)} · Lv.${lv})</option>`;
        }).filter(Boolean).join('');

        const findPlayerKeyStatusBadge = (accId) => {
            const clean = String(accId || '').trim().toUpperCase();
            if (!clean) return '<span class="pill">TANPA TARGET</span>';
            const found = cachedPlayerRecords.find(p => String(p.accountId || '').trim().toUpperCase() === clean);
            if (!found) return `<span class="pill pill-warn">❓ Akun ${escapeHtml(clean)} Belum Terdaftar</span>`;
            return found.activeKey
                ? '<span class="pill pill-ok">✅ ALTA-KEY Aktif</span>'
                : '<span class="pill pill-err">⚠️ Belum Punya ALTA-KEY</span>';
        };

        const createCardHtml = `
            <div class="card" style="border-color:rgba(245,158,11,0.45);">
                <div class="row" style="margin-bottom:8px;">
                    <strong style="color:#fbbf24;">➕ Cetak Tiket Eksklusif Baru (Expire 24 Jam Saat Terkunci)</strong>
                    <span class="pill pill-cyan">${cachedUniqueTicketsList.length} Total Tiket</span>
                </div>
                <div class="stat-grid-2">
                    <div>
                        <label class="lbl" for="utk-create-tier">Tier Tiket</label>
                        <select id="utk-create-tier">
                            <option value="EMAS">🏆 EMAS (Legendaris)</option>
                            <option value="PERAK">🥈 PERAK</option>
                            <option value="KAYU">🪵 KAYU</option>
                        </select>
                    </div>
                    <div>
                        <label class="lbl" for="utk-create-rtype">Jenis Hadiah</label>
                        <select id="utk-create-rtype">
                            <option value="item">🎒 Paket Tiket / Item</option>
                            <option value="gold">🪙 Gold (Brankas Admin)</option>
                            <option value="vip_music">🎵 Buka VIP Musik MP3</option>
                        </select>
                    </div>
                </div>
                <div class="stat-grid-2">
                    <div>
                        <label class="lbl" for="utk-create-gold">Bonus Gold (Opsional · Brankas Admin)</label>
                        <input type="number" id="utk-create-gold" min="0" value="0">
                    </div>
                    <div>
                        <label class="lbl" for="utk-create-note">Catatan Hadiah (Opsional)</label>
                        <input type="text" id="utk-create-note" placeholder="Hadiah Pemenang Event">
                    </div>
                </div>
                <div class="stat-grid-2">
                    <div>
                        <label class="lbl" for="utk-create-sel">Kunci Langsung ke Pemain (Opsional)</label>
                        <select id="utk-create-sel" onchange="const inp=document.getElementById('utk-create-acc'); if(inp) inp.value=this.value;">
                            <option value="">-- Simpan di Brankas Admin dulu --</option>
                            ${playerOptsHtml}
                        </select>
                    </div>
                    <div>
                        <label class="lbl" for="utk-create-acc">Atau Ketik ID Akun (ALTA-XXXXXX)</label>
                        <input type="text" id="utk-create-acc" class="mono" placeholder="Kosongkan jika AVAILABLE" style="text-transform:uppercase;">
                    </div>
                </div>
                <button type="button" class="btn btn-primary btn-full" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="createUniqueTicketAdmin()">🏆 Terbitkan Tiket Eksklusif Sekarang</button>
            </div>
        `;

        const activeTickets = cachedUniqueTicketsList.filter(t => t && t.status !== 'REDEEMED');
        const historyTickets = cachedUniqueTicketsList.filter(t => t && (t.status === 'REDEEMED' || Number(t.returnCount) > 0));

        const activeCardsHtml = activeTickets.length ? activeTickets.map(t => {
            const tier = String(t.tier || 'KAYU').toUpperCase();
            const meta = UNIQUE_TICKET_META[tier] || UNIQUE_TICKET_META.KAYU;
            const tid = escapeHtml(t.ticketId || '');
            const code = escapeHtml(t.code || tid);
            const isAssigned = t.status === 'ASSIGNED' && t.assignedAccountId;
            const expMs = Number(t.expiresAt) || 0;
            const remMs = Math.max(0, expMs - Date.now());
            const statusPill = isAssigned
                ? `<span class="pill pill-warn">🔒 TERKUNCI · ${escapeHtml(t.assignedAccountId)}</span>`
                : '<span class="pill pill-ok">AVAILABLE (Di Brankas Admin)</span>';
            const retBadge = Number(t.returnCount) > 0
                ? `<span class="pill pill-cyan">↩️ Kembali ${Number(t.returnCount)}×</span>`
                : '';
            const rewardGold = Math.max(0, Number(t.rewardData && t.rewardData.gold) || 0);
            const rewardNote = (t.rewardData && t.rewardData.note) ? String(t.rewardData.note) : '';

            return `
                <div style="border:1px solid ${meta.border};background:${meta.bg};border-radius:12px;padding:12px;margin-bottom:10px;">
                    <div class="row" style="margin-bottom:6px;">
                        <strong style="color:${meta.color};font-size:0.94rem;">${meta.icon} ${code} (${escapeHtml(tier)})</strong>
                        <div class="row-wrap" style="gap:4px;">${statusPill}${retBadge}</div>
                    </div>
                    <div style="font-size:0.76rem;color:#cbd5e1;margin-bottom:6px;">
                        Tipe: <strong>${escapeHtml(t.rewardType || 'item')}</strong>
                        ${rewardGold > 0 ? ` · Bonus: 🪙 ${rewardGold.toLocaleString('id-ID')} Gold` : ''}
                        ${rewardNote ? ` · ${escapeHtml(rewardNote)}` : ''}
                    </div>
                    ${isAssigned ? `
                        <div class="row" style="margin-bottom:8px;">
                            <div>${findPlayerKeyStatusBadge(t.assignedAccountId)}</div>
                            <span class="pill pill-warn mono" data-ticket-expiry="${expMs}">${expMs > Date.now() ? formatHmsClock(remMs) : '00:00:00'}</span>
                        </div>
                    ` : ''}
                    <div class="stat-grid-2" style="margin-top:6px;">
                        <div>
                            <select id="utk-sel-${tid}" onchange="const inp=document.getElementById('utk-inp-${tid}'); if(inp) inp.value=this.value;">
                                <option value="">-- Pilih Pemain (${isAssigned ? 'Alihkan' : 'Kirim'}) --</option>
                                ${playerOptsHtml}
                            </select>
                        </div>
                        <div>
                            <input type="text" id="utk-inp-${tid}" class="mono" placeholder="ALTA-XXXXXX" value="${isAssigned ? escapeHtml(t.assignedAccountId) : ''}" style="text-transform:uppercase;">
                        </div>
                    </div>
                    <button type="button" class="btn btn-cyan btn-sm" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="assignUniqueTicketAdmin('${tid}')">
                        🎁 ${isAssigned ? 'Kunci Ulang / Perpanjang 24 Jam' : 'Kirim & Kunci ke Pemain (24 Jam)'}
                    </button>
                </div>
            `;
        }).join('') : '<div class="card status-text">Belum ada tiket aktif/tersedia. Terbitkan tiket baru di atas.</div>';

        listEl.innerHTML = createCardHtml + activeCardsHtml;

        if (histEl) {
            if (!historyTickets.length) {
                histEl.innerHTML = '';
            } else {
                histEl.innerHTML = `
                    <div class="card">
                        <strong style="color:#34d399;font-size:0.9rem;">📜 Riwayat Klaim &amp; Pengembalian Otomatis (${historyTickets.length})</strong>
                        <div style="margin-top:8px;">
                            ${historyTickets.slice(0, 20).map(h => {
                                const isRedeemed = h.status === 'REDEEMED';
                                const ts = isRedeemed && h.redeemedAt
                                    ? (typeof formatWitaDateTime === 'function' ? formatWitaDateTime(h.redeemedAt) : new Date(h.redeemedAt).toLocaleString('id-ID'))
                                    : (h.returnedToAdminAt ? (typeof formatWitaDateTime === 'function' ? formatWitaDateTime(h.returnedToAdminAt) : new Date(h.returnedToAdminAt).toLocaleString('id-ID')) : '-');
                                return `
                                    <div class="row" style="padding:7px 0;border-bottom:1px solid rgba(148,163,184,0.14);">
                                        <div>
                                            <span class="mono" style="font-size:0.78rem;color:#f8fafc;">${escapeHtml(h.code || h.ticketId)}</span>
                                            <span style="font-size:0.72rem;color:#94a3b8;"> (${escapeHtml(h.tier || 'KAYU')})</span>
                                            <div style="font-size:0.71rem;color:#cbd5e1;">
                                                ${isRedeemed ? `Diklaim oleh ${escapeHtml(h.redeemedBy || h.assignedAccountId || '-')}` : `Dikembalikan ke Admin ${Number(h.returnCount || 0)}×`} · ${escapeHtml(ts)}
                                            </div>
                                        </div>
                                        <span class="pill ${isRedeemed ? 'pill-ok' : 'pill-warn'}">${isRedeemed ? 'REDEEMED' : 'DIKEMBALIKAN'}</span>
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    </div>
                `;
            }
        }
    }

    async function createUniqueTicketAdmin() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        if (isBusy) return;
        const tier = String(document.getElementById('utk-create-tier')?.value || 'KAYU').toUpperCase();
        const rewardType = String(document.getElementById('utk-create-rtype')?.value || 'item').trim();
        const rewardGold = Math.max(0, Math.floor(Number(document.getElementById('utk-create-gold')?.value) || 0));
        const note = String(document.getElementById('utk-create-note')?.value || '').trim();
        const rawAcc = String(document.getElementById('utk-create-acc')?.value || document.getElementById('utk-create-sel')?.value || '').trim().toUpperCase();
        if (rawAcc && !/^ALTA-[A-Z0-9]{4,16}$/.test(rawAcc)) {
            return setMsg('utk-msg', 'ID Akun penerima harus berformat ALTA-XXXXXX atau kosong.', true);
        }

        const rewardData = {};
        if (rewardGold > 0) rewardData.gold = rewardGold;
        if (note) rewardData.note = note;
        if (rewardType === 'vip_music') rewardData.customMusicUnlocked = true;

        isBusy = true;
        try {
            const res = await adminWorkerFetch('/api/tickets/create', {
                method: 'POST',
                body: {
                    tier,
                    assignedAccountId: rawAcc || '',
                    rewardType,
                    rewardData
                }
            });
            setMsg('utk-msg', `✅ Tiket ${res.ticket ? res.ticket.code : tier} berhasil diterbitkan!`);
            const noteEl = document.getElementById('utk-create-note');
            if (noteEl) noteEl.value = '';
            const goldEl = document.getElementById('utk-create-gold');
            if (goldEl) goldEl.value = '0';
            await refreshUniqueTicketsAdmin(false);
        } catch (err) {
            setMsg('utk-msg', 'Gagal membuat tiket eksklusif: ' + err.message, true);
        } finally {
            isBusy = false;
        }
    }

    async function assignUniqueTicketAdmin(ticketId) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        if (isBusy) return;
        const inp = document.getElementById('utk-inp-' + ticketId);
        const sel = document.getElementById('utk-sel-' + ticketId);
        const rawTarget = (inp && inp.value.trim()) ? inp.value.trim() : (sel ? sel.value.trim() : '');
        const assignedAccountId = String(rawTarget || '').trim().toUpperCase();
        if (!/^ALTA-[A-Z0-9]{4,16}$/.test(assignedAccountId)) {
            return setMsg('utk-msg', 'Pilih atau ketik ID Akun pemain yang valid (format ALTA-XXXXXX).', true);
        }
        isBusy = true;
        setMsg('utk-msg', `Mengunci tiket ${ticketId} ke ${assignedAccountId} (24 jam)...`, false, true);
        try {
            const res = await adminWorkerFetch('/api/tickets/assign', {
                method: 'POST',
                body: { ticketId, assignedAccountId }
            });
            setMsg('utk-msg', `✅ Tiket ${(res.ticket && res.ticket.code) || ticketId} dikunci ke ${assignedAccountId} selama 24 jam!`);
            await refreshUniqueTicketsAdmin(false);
        } catch (err) {
            setMsg('utk-msg', 'Gagal mengunci tiket eksklusif: ' + err.message, true);
        } finally {
            isBusy = false;
        }
    }

    // --- 9B. LAYAR BLOCKCHAIN "RATA KANAN" v17 (AES-256-GCM + HMAC-SHA256 + WITA) ---
    let cachedChainLedger = null;

    async function refreshBlockchainAdminScreen() {
        const listEl = document.getElementById('chain-ledger-list');
        const pillEl = document.getElementById('chain-integrity-pill');
        if (!isAuthorized()) {
            if (pillEl) {
                pillEl.textContent = 'BUTUH KUNCI MASTER';
                pillEl.className = 'pill pill-warn mono';
            }
            if (listEl) listEl.innerHTML = '<div class="card status-text" style="text-align:right;">Buka Kunci Master terlebih dahulu untuk mengakses ledger Blockchain v17 lengkap &amp; dekripsi payload.</div>';
            return;
        }
        if (listEl && !cachedChainLedger) {
            listEl.innerHTML = '<div class="card status-text" style="text-align:right;">Memuat ledger Blockchain v17...</div>';
        }
        try {
            const res = await workerApiFetch('/api/chain/ledger?full=1', { method: 'GET' });
            cachedChainLedger = res && res.ledger ? res.ledger : { blocks: [] };
            renderChainLedgerList(cachedChainLedger);
            await verifyChainIntegrityAdmin(true);
        } catch (err) {
            if (listEl) listEl.innerHTML = `<div class="card status-text status-err" style="text-align:right;">Gagal memuat Blockchain: ${escapeHtml(err.message)}</div>`;
        }
    }

    function renderChainLedgerList(ledger) {
        const listEl = document.getElementById('chain-ledger-list');
        const totalEl = document.getElementById('chain-total-blocks');
        const hashEl = document.getElementById('chain-latest-hash');
        const witaEl = document.getElementById('chain-updated-wita');
        const blocks = Array.isArray(ledger && ledger.blocks) ? ledger.blocks : [];
        const latest = blocks.length ? blocks[blocks.length - 1] : null;
        if (totalEl) totalEl.textContent = String(blocks.length);
        if (hashEl) hashEl.textContent = latest && latest.hash ? `${String(latest.hash).slice(0, 14)}...` : 'GENESIS';
        if (witaEl) witaEl.textContent = (ledger && ledger.updatedAtWita) || (latest && latest.witaTime) || (typeof formatWitaDateTime === 'function' ? formatWitaDateTime(Date.now()) : '-');

        if (!listEl) return;
        if (!blocks.length) {
            listEl.innerHTML = '<div class="card status-text" style="text-align:right;">Belum ada blok tercatat. Klik "🔐 Segel Blok Baru" untuk mencetak blok pertama.</div>';
            return;
        }
        const ok = isAuthorized();
        const reversed = blocks.slice().reverse();
        listEl.innerHTML = reversed.slice(0, 40).map(b => {
            const idx = Number(b.index ?? 0);
            const hShort = b.hash ? String(b.hash).slice(0, 18) : '-';
            const pShort = b.prevHash ? String(b.prevHash).slice(0, 14) : 'GENESIS';
            const witaStr = b.witaTime || (b.timestamp ? (typeof formatWitaDateTime === 'function' ? formatWitaDateTime(b.timestamp) : new Date(b.timestamp).toLocaleString('id-ID')) : '-');
            return `
                <div class="card" style="text-align:right;border-right:3px solid #22d3ee;">
                    <div class="row" style="flex-direction:row-reverse;margin-bottom:5px;">
                        <strong class="mono" style="color:#fde047;">BLOK #${idx} · ${escapeHtml(b.actionType || b.type || 'SEAL')}</strong>
                        <span class="pill pill-cyan mono">${escapeHtml(b.protocol || 'ALTA_CHAIN_V17')}</span>
                    </div>
                    <div class="mono" style="font-size:0.72rem;color:#67e8f9;margin-bottom:3px;">HASH: ${escapeHtml(hShort)}... · PREV: ${escapeHtml(pShort)}...</div>
                    <div style="font-size:0.72rem;color:#94a3b8;margin-bottom:8px;">🕒 ${escapeHtml(witaStr)}</div>
                    <div class="row-wrap" style="justify-content:flex-end;">
                        <button type="button" class="btn btn-sm btn-cyan" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="decryptChainBlockAdmin(${idx})">🔓 Dekripsi Blok #${idx}</button>
                    </div>
                </div>
            `;
        }).join('');
    }

    async function verifyChainIntegrityAdmin(silent = false) {
        const pillEl = document.getElementById('chain-integrity-pill');
        try {
            const res = await workerApiFetch('/api/chain/verify', { method: 'GET' });
            const intact = Boolean(res && res.intact !== false);
            if (pillEl) {
                pillEl.textContent = intact ? `UTUH (${Number(res.totalBlocks) || 0} BLOK)` : `RUSAK BLOK #${res.brokenIndex ?? '?'}`;
                pillEl.className = `pill mono ${intact ? 'pill-ok' : 'pill-err'}`;
            }
            if (!silent) {
                setMsg('chain-msg', intact
                    ? `✅ Integritas Blockchain v17 terverifikasi utuh (${Number(res.totalBlocks) || 0} blok).`
                    : `⚠️ Terdeteksi inkonsistensi chain di blok #${res.brokenIndex ?? '?'}!`, !intact);
            }
        } catch (err) {
            if (pillEl) {
                pillEl.textContent = 'GAGAL CEK';
                pillEl.className = 'pill pill-err mono';
            }
            if (!silent) setMsg('chain-msg', 'Gagal verifikasi chain: ' + err.message, true);
        }
    }

    async function sealNewChainBlockAdmin() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            setMsg('chain-msg', 'Menyegel blok baru ALTA_CHAIN_V17 (AES-256-GCM + HMAC-SHA256)...', false, true);
            const res = await workerApiFetch('/api/chain/seal', {
                method: 'POST',
                body: {
                    actionType: 'ADMIN_MANUAL_SEAL',
                    details: {
                        sealedBy: 'ADMIN_PANEL',
                        witaTime: typeof formatWitaDateTime === 'function' ? formatWitaDateTime(Date.now()) : new Date().toISOString()
                    }
                }
            });
            if (res && res.ledger) cachedChainLedger = res.ledger;
            await refreshBlockchainAdminScreen();
            broadcastAltaSync('CHAIN_SEALED', { index: res && res.block ? res.block.index : null });
            setMsg('chain-msg', `🔐 Blok baru #${res && res.block ? res.block.index : '?'} berhasil disegel ke Blockchain v17!`);
        } catch (err) {
            setMsg('chain-msg', 'Gagal menyegel blok: ' + err.message, true);
        }
    }

    async function decryptChainBlockAdmin(index) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const viewer = document.getElementById('chain-decrypt-viewer');
        const titleEl = document.getElementById('chain-dec-title');
        const hmacEl = document.getElementById('chain-dec-hmac');
        const jsonEl = document.getElementById('chain-dec-json');
        try {
            const res = await workerApiFetch('/api/chain/decrypt', {
                method: 'POST',
                body: { index }
            });
            if (viewer) viewer.classList.remove('hidden');
            if (titleEl) titleEl.textContent = `🔓 Payload Blok #${res.index ?? index} (${String(res.hash || '').slice(0, 14)}...)`;
            if (hmacEl) {
                const valid = res.hmacValid !== false;
                hmacEl.textContent = valid ? 'HMAC VALID' : 'HMAC INVALID';
                hmacEl.className = `pill mono ${valid ? 'pill-ok' : 'pill-err'}`;
            }
            if (jsonEl) jsonEl.textContent = JSON.stringify(res.decrypted || res, null, 2);
            setMsg('chain-msg', `🔓 Payload Blok #${res.index ?? index} berhasil didekripsi.`, false, true);
        } catch (err) {
            setMsg('chain-msg', 'Gagal dekripsi blok: ' + err.message, true);
        }
    }

    // --- 2H. MODUL ⚖️ HUKUMAN BERTINGKAT & COMPACT 3D PREVIEW (.glb ALLOWLIST) ---
    let lastPunishLookupPlayer = null;
    let lastPunishDryRunPlan = null;
    let adm3dState = { raf: 0, renderer: null, scene: null };

    async function refreshPunishmentScreen() {
        await ensureEcosystemLoaded(false).catch(() => {});
        const rankSel = document.getElementById('pun-demote-rank');
        if (rankSel && typeof populateRankDropdown === 'function') {
            populateRankDropdown(rankSel, rankSel.value || '', true, '-- Tidak Ubah Rank --');
        }
        if (!isAuthorized()) return;
        try {
            const res = await adminWorkerFetch('/api/admin/punish/audit', { method: 'GET' });
            renderPunishmentIncidents(res.incidents || []);
            renderPunishmentAuditCases(res.cases || []);
        } catch (err) {
            const b = document.getElementById('pun-audit-list');
            if (b) b.textContent = err.message;
        }
    }

    function renderPunishmentIncidents(incidents) {
        const box = document.getElementById('pun-incidents-list');
        const badge = document.getElementById('menu-punish-inc-badge');
        const openCount = (incidents || []).filter(i => i && i.status === 'OPEN').length;
        if (badge) {
            badge.textContent = String(openCount);
            badge.classList.toggle('hidden', openCount <= 0);
        }
        if (!box) return;
        if (!incidents || !incidents.length) {
            box.innerHTML = '<div style="font-size:0.74rem;color:#94a3b8;">Belum ada insiden anti-cheat tercatat.</div>';
            return;
        }
        box.innerHTML = incidents.slice(0, 20).map(inc => `
            <div class="feed-card-row" style="border-left-color:${inc.status === 'OPEN' ? '#f59e0b' : '#34d399'};">
                <div class="row">
                    <strong class="mono" style="font-size:0.76rem;color:#fde047;">${escapeHtml(inc.accountId)}</strong>
                    <span class="pill ${inc.status === 'OPEN' ? 'pill-warn' : 'pill-ok'}">${escapeHtml(inc.status)}</span>
                </div>
                <div style="font-size:0.72rem;color:#e2e8f0;margin-top:2px;">${escapeHtml(inc.reason)} (Klaim: ${Number(inc.reportedGold || 0).toLocaleString('id-ID')} · Server: ${Number(inc.authGold || 0).toLocaleString('id-ID')})</div>
                <div class="row" style="margin-top:4px;">
                    <span style="font-size:0.66rem;color:#94a3b8;">${escapeHtml(inc.witaTime || '')}</span>
                    <button type="button" class="btn btn-sm btn-cyan" onclick="document.getElementById('pun-acc-id').value='${escapeHtml(inc.accountId)}';lookupPunishmentTarget();">🔎 Periksa Target</button>
                </div>
            </div>
        `).join('');
    }

    function renderPunishmentAuditCases(cases) {
        const box = document.getElementById('pun-audit-list');
        if (!box) return;
        if (!cases || !cases.length) {
            box.innerHTML = '<div style="font-size:0.74rem;color:#94a3b8;">Belum ada kasus hukuman tereksekusi.</div>';
            return;
        }
        const ok = isAuthorized();
        box.innerHTML = cases.slice(0, 25).map(c => `
            <div class="feed-card-row" style="border-left-color:${c.status === 'PARDONED' ? '#34d399' : '#fb7185'};">
                <div class="row">
                    <strong style="font-size:0.78rem;color:#f8fafc;">${escapeHtml(c.playerName || c.accountId)} <span class="mono" style="color:#67e8f9;">(${escapeHtml(c.accountId)})</span></strong>
                    <span class="pill ${c.status === 'PARDONED' ? 'pill-ok' : 'pill-err'}">${escapeHtml(c.status)}</span>
                </div>
                <div style="font-size:0.72rem;color:#cbd5e1;margin-top:2px;">Kasus: <span class="mono">${escapeHtml(c.caseId)}</span> · ${escapeHtml(c.reason || '')}</div>
                <div style="font-size:0.7rem;color:#fde68a;margin-top:2px;">${(c.sanctionsList || []).map(s => escapeHtml(s)).join(' • ')}</div>
                <div class="row" style="margin-top:6px;">
                    <span style="font-size:0.66rem;color:#94a3b8;">${escapeHtml(c.witaTime || '')}${c.pardonedAtWita ? ` · Dicabut: ${escapeHtml(c.pardonedAtWita)}` : ''}</span>
                    ${c.status === 'ACTIVE' ? `<button type="button" class="btn btn-sm btn-emerald" data-kv-admin-btn ${ok ? '' : 'disabled'} onclick="pardonPunishmentCase('${escapeHtml(c.caseId)}')">🕊️ Cabut / Undo (Pardon)</button>` : ''}
                </div>
            </div>
        `).join('');
    }

    async function lookupPunishmentTarget() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const accId = String(document.getElementById('pun-acc-id')?.value || '').trim().toUpperCase();
        if (!accId) return setMsg('pun-msg', 'Masukkan ID akun target terlebih dahulu.', true);
        try {
            const res = await adminWorkerFetch(`/api/admin/punish/lookup?accountId=${encodeURIComponent(accId)}`, { method: 'GET' });
            const p = res.player;
            lastPunishLookupPlayer = p;
            const box = document.getElementById('pun-target-summary');
            if (box) {
                box.innerHTML = `
                    <div style="color:#f8fafc;font-weight:800;">${escapeHtml(p.playerName)} (${escapeHtml(p.accountId)}) — Lv.${p.level} ${escapeHtml(p.job)}</div>
                    <div class="mono" style="font-size:0.74rem;color:#fde047;margin-top:3px;">🪙 ${Number(p.gold).toLocaleString('id-ID')} Gold · Rank ${escapeHtml(p.rankTier)} (${p.rankStars}⭐) · SP: ${p.sp} · Tiket: ${p.assignedTicketsCount}</div>
                    <div style="font-size:0.7rem;color:#94a3b8;margin-top:2px;">VIP Musik: ${p.customMusicUnlocked ? 'Aktif' : 'Tidak'} · Skorsing: ${p.suspendedUntilWita || 'Tidak'}${p.cheatFlagged ? ' · ⚠️ Flag Lama Aktif' : ''}</div>
                `;
            }
            const chips = document.getElementById('pun-inv-chips');
            if (chips) {
                const items = Array.isArray(p.inventoryItems) ? p.inventoryItems : [];
                chips.innerHTML = items.slice(0, 12).map(it => `<button type="button" class="adm-quick-chip" onclick="appendPunishSeizeItem('${escapeHtml(it)}')">+ ${escapeHtml(it)}</button>`).join('');
            }
            setMsg('pun-msg', `✓ Data akun ${p.accountId} berhasil dimuat.`);
        } catch (err) {
            setMsg('pun-msg', err.message, true);
        }
    }

    function appendPunishSeizeItem(itemId) {
        const inp = document.getElementById('pun-seize-items');
        if (!inp || !itemId) return;
        const cur = inp.value.split(',').map(s => s.trim()).filter(Boolean);
        if (!cur.includes(itemId)) cur.push(itemId);
        inp.value = cur.join(', ');
    }

    function collectPunishmentFormPayload() {
        return {
            accountId: String(document.getElementById('pun-acc-id')?.value || '').trim().toUpperCase(),
            reason: String(document.getElementById('pun-reason')?.value || '').trim(),
            seizeGoldAmount: Math.max(0, Math.floor(Number(document.getElementById('pun-seize-gold')?.value) || 0)),
            seizeGoldTarget: document.getElementById('pun-seize-gold-target')?.value || 'vault',
            seizeItemIds: String(document.getElementById('pun-seize-items')?.value || '').trim(),
            seizeItemTarget: document.getElementById('pun-seize-item-target')?.value || 'shop_stock',
            timedDebuff: {
                label: String(document.getElementById('pun-debuff-label')?.value || '').trim(),
                stat: document.getElementById('pun-debuff-stat')?.value || 'all_stats',
                valuePct: Number(document.getElementById('pun-debuff-pct')?.value) || 0,
                durationMinutes: Math.max(0, Math.floor(Number(document.getElementById('pun-debuff-mins')?.value) || 0))
            },
            revokeTickets: Boolean(document.getElementById('pun-revoke-tickets')?.checked),
            demoteRankTier: String(document.getElementById('pun-demote-rank')?.value || '').trim().toUpperCase(),
            deductStars: Math.max(0, Math.floor(Number(document.getElementById('pun-deduct-stars')?.value) || 0)),
            revokeTitles: Boolean(document.getElementById('pun-revoke-titles')?.checked),
            resetJobToAdventurer: Boolean(document.getElementById('pun-reset-job')?.checked),
            trimSpPercent: Math.max(0, Math.min(100, Math.round(Number(document.getElementById('pun-trim-sp')?.value) || 0))),
            revokeMusicVip: Boolean(document.getElementById('pun-revoke-music')?.checked),
            suspendMinutes: Math.max(0, Math.floor(Number(document.getElementById('pun-suspend-mins')?.value) || 0)),
            clearCheatFlag: Boolean(document.getElementById('pun-clear-flag')?.checked),
            announceFeed: Boolean(document.getElementById('pun-announce-feed')?.checked),
            confirmText: String(document.getElementById('pun-confirm-text')?.value || '').trim()
        };
    }

    async function previewPunishmentDryRun() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const payload = collectPunishmentFormPayload();
        if (!payload.accountId) return setMsg('pun-msg', 'ID akun target wajib diisi.', true);
        try {
            const res = await adminWorkerFetch('/api/admin/punish/preview', { method: 'POST', body: payload });
            lastPunishDryRunPlan = res.plan;
            const box = document.getElementById('pun-preview-box');
            if (box && res.plan) {
                const pl = res.plan;
                box.innerHTML = pl.sanctionsList.length
                    ? `<div style="color:#67e8f9;font-weight:800;">DRY-RUN ${escapeHtml(pl.playerName)} (${escapeHtml(pl.accountId)}) · ${escapeHtml(pl.witaTime)}</div>
                       <div style="color:#fde68a;margin-top:3px;">${pl.sanctionsList.map(s => `• ${escapeHtml(s)}`).join('<br>')}</div>
                       <div class="mono" style="font-size:0.7rem;color:#cbd5e1;margin-top:4px;">Gold Pemain: ${pl.before.gold.toLocaleString('id-ID')} → ${pl.after.gold.toLocaleString('id-ID')} | Vault: ${pl.before.adminVaultGold.toLocaleString('id-ID')} → ${pl.after.adminVaultGold.toLocaleString('id-ID')}</div>`
                    : '<span style="color:#fbbf24;">Belum ada perubahan sanksi yang dipilih.</span>';
            }
        } catch (err) {
            setMsg('pun-msg', err.message, true);
        }
    }

    function exportPunishmentSnapshotJson() {
        const data = { exportedAt: new Date().toISOString(), lookup: lastPunishLookupPlayer, dryRunPlan: lastPunishDryRunPlan, draftPayload: collectPunishmentFormPayload() };
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `ALTA_PUNISH_SNAPSHOT_${(data.draftPayload.accountId || 'TARGET')}_${Date.now()}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    async function executePunishmentPlan() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const payload = collectPunishmentFormPayload();
        if (!payload.accountId) return setMsg('pun-msg', 'ID akun target wajib diisi.', true);
        if (payload.confirmText.toUpperCase() !== 'EKSEKUSI HUKUMAN') {
            return setMsg('pun-msg', 'Konfirmasi ketik wajib persis "EKSEKUSI HUKUMAN".', true);
        }
        try {
            const res = await adminWorkerFetch('/api/admin/punish/execute', { method: 'POST', body: payload });
            document.getElementById('pun-confirm-text').value = '';
            setMsg('pun-msg', `⚖️ Hukuman ${res.caseId} dieksekusi & snapshot ${res.backupKey} tersimpan!`);
            await Promise.all([refreshPunishmentScreen(), lookupPunishmentTarget().catch(() => {})]);
        } catch (err) {
            setMsg('pun-msg', err.message, true);
        }
    }

    async function pardonPunishmentCase(caseId) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        try {
            const res = await adminWorkerFetch('/api/admin/punish/pardon', { method: 'POST', body: { caseId } });
            setMsg('pun-msg', `🕊️ Kasus ${caseId} dicabut (Undo 1-Klik). Gold dikembalikan: ${Number(res.goldRestored || 0).toLocaleString('id-ID')}.`);
            await refreshPunishmentScreen();
        } catch (err) {
            setMsg('pun-msg', err.message, true);
        }
    }

    let _admThreePromise = null;
    async function loadAdminThreeModules() {
        if (_admThreePromise) return _admThreePromise;
        _admThreePromise = Promise.all([
            import('https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js'),
            import('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/environments/RoomEnvironment.js'),
            import('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/loaders/GLTFLoader.js')
        ]).then(([THREE, envMod, gltfMod]) => ({
            THREE,
            RoomEnvironment: envMod.RoomEnvironment,
            GLTFLoader: gltfMod.GLTFLoader
        }));
        return _admThreePromise;
    }

    function closeAdmin3dPreview() {
        if (adm3dState.raf) cancelAnimationFrame(adm3dState.raf);
        adm3dState.raf = 0;
        if (adm3dState.scene) {
            adm3dState.scene.traverse(obj => {
                if (obj.geometry) obj.geometry.dispose();
                if (obj.material) {
                    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
                    mats.forEach(m => m && m.dispose && m.dispose());
                }
            });
        }
        if (adm3dState.renderer) {
            adm3dState.renderer.dispose();
            adm3dState.renderer = null;
        }
        adm3dState.scene = null;
        const m = document.getElementById('adm-3d-preview-modal');
        if (m) m.style.display = 'none';
    }

    async function openAdmin3dPreview(opts = {}) {
        const modal = document.getElementById('adm-3d-preview-modal');
        const stage = document.getElementById('adm-3d-prev-stage');
        const titleEl = document.getElementById('adm-3d-prev-title');
        const metaEl = document.getElementById('adm-3d-prev-meta');
        if (!modal || !stage) return;
        closeAdmin3dPreview();
        modal.style.display = 'flex';
        if (titleEl) titleEl.textContent = `👁️ 3D Preview: ${opts.title || 'Model ALTA'}`;
        if (metaEl) metaEl.textContent = opts.glbUrl ? `Memuat .glb: ${opts.glbUrl}` : 'Menampilkan model prosedural PBR ALTA (Three.js 0.170.0).';
        stage.innerHTML = 'Memuat WebGL 3D...';
        try {
            const { THREE, RoomEnvironment, GLTFLoader } = await loadAdminThreeModules();
            const w = Math.max(260, stage.clientWidth || 380);
            const h = Math.max(220, stage.clientHeight || 260);
            const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' });
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
            renderer.setSize(w, h);
            renderer.toneMapping = THREE.ACESFilmicToneMapping;
            renderer.toneMappingExposure = 1.05;
            stage.innerHTML = '';
            stage.appendChild(renderer.domElement);

            const scene = new THREE.Scene();
            scene.background = new THREE.Color('#090d16');
            scene.fog = new THREE.FogExp2('#090d16', 0.045);
            const pmrem = new THREE.PMREMGenerator(renderer);
            scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
            pmrem.dispose();

            const camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 100);
            camera.position.set(0, 1.8, 4.2);
            camera.lookAt(0, 0.85, 0);

            scene.add(new THREE.HemisphereLight('#bae6fd', '#1e293b', 0.9));
            const key = new THREE.DirectionalLight('#fffbeb', 1.8);
            key.position.set(3, 5, 3);
            scene.add(key);
            const rim = new THREE.DirectionalLight(opts.accent || '#38bdf8', 1.1);
            rim.position.set(-3, 2, -3);
            scene.add(rim);

            const floor = new THREE.Mesh(
                new THREE.CylinderGeometry(1.6, 1.75, 0.12, 24),
                new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.72, metalness: 0.25 })
            );
            floor.position.y = -0.06;
            scene.add(floor);

            const group = new THREE.Group();
            const accentCol = new THREE.Color(opts.accent || '#f5c542');
            if (opts.mode === 'city') {
                const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 1.8, 8), new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.45, metalness: 0.65 }));
                tower.position.y = 0.9;
                const spire = new THREE.Mesh(new THREE.ConeGeometry(0.48, 0.7, 8), new THREE.MeshStandardMaterial({ color: accentCol, roughness: 0.25, metalness: 0.85, emissive: accentCol, emissiveIntensity: 0.3 }));
                spire.position.y = 2.15;
                const ring = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.05, 10, 32), new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.2, metalness: 0.8, emissive: '#38bdf8', emissiveIntensity: 0.45 }));
                ring.rotation.x = Math.PI / 2;
                ring.position.y = 0.08;
                group.add(tower, spire, ring);
            } else {
                const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 0.65, 8, 16), new THREE.MeshStandardMaterial({ color: opts.isBoss ? '#7f1d1d' : '#1e293b', roughness: 0.55, metalness: 0.35 }));
                body.position.y = 0.78;
                const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 1), new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.3, metalness: 0.7 }));
                head.position.y = 1.48;
                const halo = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.04, 10, 28), new THREE.MeshStandardMaterial({ color: accentCol, roughness: 0.2, metalness: 0.85, emissive: accentCol, emissiveIntensity: 0.55 }));
                halo.position.y = 1.25;
                halo.rotation.x = Math.PI / 3;
                const blade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.05, 0.16), new THREE.MeshStandardMaterial({ color: accentCol, roughness: 0.22, metalness: 0.9 }));
                blade.position.set(0.58, 0.95, 0);
                blade.rotation.z = -0.35;
                group.add(body, head, halo, blade);
            }
            scene.add(group);

            if (opts.glbUrl) {
                const loader = new GLTFLoader();
                loader.setCrossOrigin('anonymous');
                loader.load(opts.glbUrl, (gltf) => {
                    if (!adm3dState.scene) return;
                    group.clear();
                    const model = gltf.scene;
                    const box = new THREE.Box3().setFromObject(model);
                    const sz = new THREE.Vector3();
                    box.getSize(sz);
                    const maxDim = Math.max(0.01, sz.x, sz.y, sz.z);
                    model.scale.setScalar(1.8 / maxDim);
                    const box2 = new THREE.Box3().setFromObject(model);
                    const center = new THREE.Vector3();
                    box2.getCenter(center);
                    model.position.set(-center.x, -box2.min.y, -center.z);
                    group.add(model);
                    if (metaEl) metaEl.textContent = '✓ Model .glb berhasil dimuat!';
                }, undefined, (err) => {
                    if (metaEl) metaEl.textContent = '⚠️ Gagal memuat .glb (CORS/URL), menampilkan model prosedural fallback: ' + (err && err.message ? err.message : '');
                });
            }

            adm3dState.renderer = renderer;
            adm3dState.scene = scene;
            let t = 0;
            const animate = () => {
                if (!adm3dState.renderer) return;
                t += 0.016;
                group.rotation.y = t * 0.7;
                renderer.render(scene, camera);
                adm3dState.raf = requestAnimationFrame(animate);
            };
            animate();
        } catch (err) {
            stage.innerHTML = `<div style="padding:12px;text-align:center;">Mode 2D Fallback (${escapeHtml(err && err.message ? err.message : 'WebGL tidak tersedia')})</div>`;
        }
    }

    window.addEventListener('DOMContentLoaded', () => {
        const replyInp = document.getElementById('adm-chat-reply-input');
        if (replyInp) {
            replyInp.addEventListener('input', () => {
                if (admSelectedChatAccountId) {
                    admChatDrafts[admSelectedChatAccountId] = replyInp.value;
                }
            });
        }
        document.querySelectorAll('#adm-chat-quick-chips [data-quick-reply]').forEach(chip => {
            chip.addEventListener('click', () => {
                const inp = document.getElementById('adm-chat-reply-input');
                if (inp) {
                    inp.value = chip.getAttribute('data-quick-reply') || '';
                    if (admSelectedChatAccountId) {
                        admChatDrafts[admSelectedChatAccountId] = inp.value;
                    }
                    inp.focus();
                }
            });
        });

        hydrateBootstrapCacheInstant();
        startOneSecondLiveTicker();
        syncAdminUiState();
        syncVaultDirtyIndicator();

        const gdOriginEl = document.getElementById('gd-origin-hint');
        if (gdOriginEl && window.location && window.location.origin && window.location.origin !== 'null') {
            gdOriginEl.textContent = window.location.origin;
        }
        const gdInp = document.getElementById('gd-client-id');
        try {
            if (!localStorage.getItem(GD_CLIENT_STORAGE_KEY)) {
                localStorage.setItem(GD_CLIENT_STORAGE_KEY, DEFAULT_GD_CLIENT_ID);
            }
        } catch (_) {}
        if (gdInp && !gdInp.value.trim()) {
            gdInp.value = getActiveGdClientId();
        }
        loadGoogleDriveConfigFromKv().catch(() => {});

        populateGiftItemDropdown();
        populateAdminBuffDropdown();
        setDhmsInputs('kv-shop-dur', 0);
        setDhmsInputs('kv-shop-cd', 0);
        setDhmsInputs('f-dur', 0);
        setDhmsInputs('f-cd', 0);
        setDhmsInputs('rel-ttl', 120);
        setDhmsInputs('rel-cd', 15);
        setDhmsInputs('rel-hb', 90);
        setDhmsInputs('kv-buff-dur', 600);
        renderReleaseOutput();

        const targetScreen = getSavedScreenId();
        if (!isAuthorized()) {
            openScreen('sec-auth', '🔑 Kunci Master', { skipScroll: true });
        } else {
            openScreen(targetScreen, SCREEN_TITLES[targetScreen], { skipScroll: true });
            syncAdminBootstrap({ silent: true }).catch(() => {});
        }
        checkMasterStatusOnBoot().catch(() => {});
        checkAdminServerConnectivity(false).catch(() => {});
        startOnlineBadgePolling();

        if (window.ALTA_UPDATER) {
            window.ALTA_UPDATER.onVersionChange((st) => syncSystemVersionCardUi(st));
            loadAdminSystemVersionCard(true).catch(() => {});
        }

        if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
            navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
                .then(reg => { if (reg && typeof reg.update === 'function') reg.update().catch(() => {}); })
                .catch(() => {});
        }
        (function initAdminPwaInstall() {
            const btn = document.getElementById('btn-adm-pwa-install');
            if (!btn || typeof window === 'undefined') return;
            const isStandalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
            const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent || '');
            let deferredAdmPrompt = null;
            if (!isStandalone && isIos) btn.classList.remove('hidden');
            window.addEventListener('beforeinstallprompt', (e) => {
                e.preventDefault();
                deferredAdmPrompt = e;
                if (!isStandalone) btn.classList.remove('hidden');
            });
            window.addEventListener('appinstalled', () => {
                deferredAdmPrompt = null;
                btn.classList.add('hidden');
            });
            btn.addEventListener('click', async () => {
                if (deferredAdmPrompt) {
                    deferredAdmPrompt.prompt();
                    await deferredAdmPrompt.userChoice.catch(() => null);
                    deferredAdmPrompt = null;
                    btn.classList.add('hidden');
                    return;
                }
                if (isIos && !isStandalone) {
                    const m = document.getElementById('adm-ios-guide-modal');
                    if (m) m.classList.remove('hidden');
                }
            });
        })();
    });
