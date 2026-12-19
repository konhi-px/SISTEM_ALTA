        /* ==========================================================================
           ALTA SOCIAL & KILL-SWITCH CONFIG SYNC (CLOUDFLARE WORKERS KV LIVE)
           ========================================================================== */
        const ALTA_SOCIAL_CONFIG = (() => {
            const KV_BASE_URL = 'https://alta-social-backend.opguwehmc.workers.dev';
            const CONFIG_KEY = 'config:release';
            const ANNOUNCEMENT_KEY = 'config:announcement';
            const DISMISSED_ANN_KEY = 'ALTA_DISMISSED_ANNOUNCEMENT_ID';
            const APPLIED_BAN_TS_PREFIX = 'ALTA_APPLIED_BAN_TS_';
            const REQUEST_TIMEOUT_MS = 8000;
            const RETRY_DELAYS_MS = [1000, 2000];
            const BACKGROUND_REFRESH_MS = 8000;

            let activeConfig = null;
            let banInfo = null;
            let activeAnnouncement = null;
            let syncedFromKv = false;
            let connectionState = 'syncing'; // 'syncing' | 'online' | 'offline'
            let lastSyncAt = 0;
            let lastError = '';
            let syncPromise = null;
            let bgRetryTimer = null;
            let pollTimer = null;

            function parseSemver(verRaw) {
                if (verRaw === null || verRaw === undefined) return null;
                let s = String(verRaw).trim();
                if (!s) return null;
                s = s.replace(/^[vV]+/, '').split(/[+-]/)[0].trim();
                if (!/^\d+(\.\d+){0,2}$/.test(s)) return null;
                const parts = s.split('.').map(n => parseInt(n, 10));
                if (parts.some(n => !Number.isFinite(n) || n < 0)) return null;
                while (parts.length < 3) parts.push(0);
                return parts.slice(0, 3);
            }

            function compareSemver(aRaw, bRaw) {
                const a = parseSemver(aRaw);
                const b = parseSemver(bRaw);
                if (!a || !b) return null;
                for (let i = 0; i < 3; i++) {
                    if (a[i] > b[i]) return 1;
                    if (a[i] < b[i]) return -1;
                }
                return 0;
            }

            function normalizeReleaseConfig(rawDoc, sourceLabel) {
                if (!rawDoc || typeof rawDoc !== 'object' || Array.isArray(rawDoc)) {
                    throw new Error(`Payload ${sourceLabel} bukan objek JSON yang valid.`);
                }
                const ss = rawDoc.social_system;
                if (!ss || typeof ss !== 'object' || Array.isArray(ss)) {
                    throw new Error(`Field "social_system" hilang atau tidak valid pada ${sourceLabel}.`);
                }
                if (typeof ss.enabled !== 'boolean') {
                    throw new Error(`Field "social_system.enabled" harus boolean pada ${sourceLabel}.`);
                }
                const minVer = String(ss.min_client_version || rawDoc.version || '1.0.0').trim();
                if (!parseSemver(minVer)) {
                    throw new Error(`Format "min_client_version" (${minVer}) bukan semver valid pada ${sourceLabel}.`);
                }
                const maxLobbyRaw = parseInt(ss.max_lobby_size, 10);
                const maxLobby = Number.isFinite(maxLobbyRaw) ? Math.max(2, Math.min(4, maxLobbyRaw)) : 4;
                const maxFriendsRaw = parseInt(ss.max_friends, 10);
                const maxFriends = Number.isFinite(maxFriendsRaw) && maxFriendsRaw >= 1 ? Math.min(200, maxFriendsRaw) : 50;
                const inviteTtlRaw = parseInt(ss.invite_ttl_seconds, 10);
                const inviteTtl = Number.isFinite(inviteTtlRaw) && inviteTtlRaw >= 15 ? inviteTtlRaw : 120;
                const inviteCdRaw = parseInt(ss.invite_cooldown_seconds, 10);
                const inviteCd = Number.isFinite(inviteCdRaw) && inviteCdRaw >= 3 ? inviteCdRaw : 15;
                const hbRaw = parseInt(ss.heartbeat_interval_seconds, 10);
                const hbSec = Number.isFinite(hbRaw) ? Math.max(90, Math.min(120, hbRaw)) : 90;

                return {
                    version: String(rawDoc.version || minVer).trim(),
                    updatedAt: Number(rawDoc.updatedAt) || Date.now(),
                    source: sourceLabel,
                    social_system: {
                        enabled: ss.enabled === true,
                        friend_requests_enabled: ss.friend_requests_enabled !== false,
                        invite_enabled: ss.invite_enabled !== false,
                        lobby_creation_enabled: ss.lobby_creation_enabled !== false,
                        max_friends: maxFriends,
                        max_lobby_size: maxLobby,
                        invite_ttl_seconds: inviteTtl,
                        invite_cooldown_seconds: inviteCd,
                        heartbeat_interval_seconds: hbSec,
                        min_client_version: minVer
                    }
                };
            }

            async function fetchJsonNoStore(url, timeoutMs = REQUEST_TIMEOUT_MS) {
                const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
                const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
                try {
                    const resp = await fetch(url, {
                        method: 'GET',
                        cache: 'no-store',
                        signal: controller ? controller.signal : undefined
                    });
                    const text = await resp.text();
                    let json = null;
                    try {
                        json = text ? JSON.parse(text) : null;
                    } catch (parseErr) {
                        console.error('[ALTA_SOCIAL_CONFIG] Respons server bukan JSON valid:', url, parseErr, text.slice(0, 200));
                        throw new Error(`Respons bukan JSON valid (HTTP ${resp.status})`);
                    }
                    if (!resp.ok) {
                        console.error('[ALTA_SOCIAL_CONFIG] HTTP error saat memuat config:', url, resp.status, json);
                        throw new Error(`HTTP ${resp.status}`);
                    }
                    return json;
                } finally {
                    if (timer) clearTimeout(timer);
                }
            }

            async function fetchConfigFromKvOnce() {
                const url = `${KV_BASE_URL}/get?key=${encodeURIComponent(CONFIG_KEY)}&t=${Date.now()}`;
                const json = await fetchJsonNoStore(url);
                if (!json || typeof json !== 'object' || json.ok === false) {
                    console.error('[ALTA_SOCIAL_CONFIG] Format respons Worker KV tidak valid:', json);
                    throw new Error((json && (json.error || json.message)) || 'Respons Worker KV tidak valid.');
                }
                let rawDoc = Object.prototype.hasOwnProperty.call(json, 'value') ? json.value : json;
                if (typeof rawDoc === 'string') {
                    try {
                        rawDoc = JSON.parse(rawDoc);
                    } catch (e) {
                        console.error('[ALTA_SOCIAL_CONFIG] Field value string config:release gagal di-parse JSON:', rawDoc, e);
                        throw new Error('Field value config:release bukan JSON valid.');
                    }
                }
                if (rawDoc === null || rawDoc === undefined) {
                    console.error('[ALTA_SOCIAL_CONFIG] Key config:release bernilai null/kosong di Worker KV:', json);
                    throw new Error('config:release belum tersedia di Worker KV.');
                }
                try {
                    return normalizeReleaseConfig(rawDoc, 'worker-kv');
                } catch (normErr) {
                    console.error('[ALTA_SOCIAL_CONFIG] Skema config:release dari Worker KV tidak valid:', normErr.message, rawDoc);
                    throw normErr;
                }
            }

            function getClientVersion() {
                return typeof BUILD_VERSION === 'string' ? BUILD_VERSION : 'v15.0.0';
            }

            function isVersionAllowed(cfg = activeConfig) {
                if (!cfg || !cfg.social_system) return false;
                const cmp = compareSemver(getClientVersion(), cfg.social_system.min_client_version);
                if (cmp === null) {
                    console.error('[ALTA_SOCIAL_CONFIG] Gagal membandingkan semver:', getClientVersion(), cfg.social_system.min_client_version);
                    return false;
                }
                return cmp >= 0;
            }

            function isSocialVisible() {
                if (!activeConfig || !activeConfig.social_system) return false;
                return activeConfig.social_system.enabled === true && isVersionAllowed(activeConfig);
            }

            function isSocialBanned() {
                if (!banInfo || typeof banInfo !== 'object') return false;
                const mode = String(banInfo.mode || '').toUpperCase();
                return Boolean(banInfo.social_ban || ['BAN', 'FREEZE', 'SOCIAL_BAN', 'DEDUCT', 'WIPE_ALL'].includes(mode));
            }

            function getPolicy() {
                return activeConfig;
            }

            function showServerAnnouncementModal(ann) {
                if (typeof document === 'undefined' || !ann || !ann.active) return;
                const annId = String(ann.id || ann.updatedAt || '');
                if (!annId) return;
                try {
                    if (window.localStorage && window.localStorage.getItem(DISMISSED_ANN_KEY) === annId) return;
                } catch (e) {}

                let modal = document.getElementById('modal-server-announcement');
                if (!modal) {
                    modal = document.createElement('div');
                    modal.id = 'modal-server-announcement';
                    modal.className = 'fixed inset-0 z-[80] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3';
                    document.body.appendChild(modal);
                }
                const lvl = String(ann.level || 'info').toLowerCase();
                const isImp = lvl === 'important' || lvl === 'warning' || lvl === 'urgent';
                const safeTitle = String(ann.title || 'Pengumuman Server ALTA').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                const safeMsg = String(ann.message || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
                modal.innerHTML = `
                    <div class="status-frame rounded-xl w-full max-w-[440px] p-4 sm:p-5 space-y-3 font-mono text-xs border-2 ${isImp ? 'border-amber-400' : 'border-cyan-400/70'}">
                        <div class="flex items-center justify-between gap-2 pb-2 border-b ${isImp ? 'border-amber-400/40' : 'border-cyan-500/30'}">
                            <span class="sys-title font-bold text-sm tracking-wider ${isImp ? 'text-amber-300' : 'text-cyan-300'}">${isImp ? '📢 PENGUMUMAN PENTING' : '📣 INFO SERVER ALTA'}</span>
                            <button type="button" id="btn-close-server-ann-x" class="text-slate-400 hover:text-white text-base px-1">✕</button>
                        </div>
                        <div class="text-sm font-extrabold text-white">${safeTitle}</div>
                        <div class="rounded-lg bg-slate-950/85 border border-slate-800 p-3 text-[12px] text-slate-200 leading-relaxed">${safeMsg}</div>
                        <button type="button" id="btn-close-server-ann" class="sys-btn w-full py-2.5 rounded font-bold text-xs tracking-wider ${isImp ? 'text-amber-200 border-amber-400/80' : 'text-cyan-200 border-cyan-400/70'}">Mengerti &amp; Tutup</button>
                    </div>
                `;
                modal.classList.remove('hidden');
                const dismiss = () => {
                    try { if (window.localStorage) window.localStorage.setItem(DISMISSED_ANN_KEY, annId); } catch (e) {}
                    modal.classList.add('hidden');
                };
                const btnOk = modal.querySelector('#btn-close-server-ann');
                const btnX = modal.querySelector('#btn-close-server-ann-x');
                if (btnOk) btnOk.onclick = dismiss;
                if (btnX) btnX.onclick = dismiss;
            }

            async function checkAnnouncement() {
                try {
                    const url = `${KV_BASE_URL}/get?key=${encodeURIComponent(ANNOUNCEMENT_KEY)}&t=${Date.now()}`;
                    const json = await fetchJsonNoStore(url, 6000);
                    const val = (json && Object.prototype.hasOwnProperty.call(json, 'value')) ? json.value : null;
                    if (val && typeof val === 'object' && val.active === true && String(val.message || '').trim()) {
                        activeAnnouncement = val;
                        showServerAnnouncementModal(val);
                    } else {
                        activeAnnouncement = null;
                        const modal = typeof document !== 'undefined' ? document.getElementById('modal-server-announcement') : null;
                        if (modal) modal.classList.add('hidden');
                    }
                } catch (e) {}
                return activeAnnouncement;
            }

            const ADMIN_NOTIFY_QUEUE = [];
            let adminNotifyActive = false;

            function escAdminNotifyHtml(s) {
                return String(s == null ? '' : s)
                    .replace(/&/g, '&amp;')
                    .replace(/</g, '&lt;')
                    .replace(/>/g, '&gt;')
                    .replace(/"/g, '&quot;')
                    .replace(/'/g, '&#39;');
            }

            function renderNextAdminBigNotify() {
                if (typeof document === 'undefined') return;
                if (adminNotifyActive) return;
                const next = ADMIN_NOTIFY_QUEUE.shift();
                if (!next) return;
                adminNotifyActive = true;

                let modal = document.getElementById('modal-admin-big-notify');
                if (!modal) {
                    modal = document.createElement('div');
                    modal.id = 'modal-admin-big-notify';
                    modal.className = 'fixed inset-0 z-[88] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3';
                    document.body.appendChild(modal);
                }

                const tone = String(next.tone || 'gold');
                const borderCls = tone === 'emerald'
                    ? 'border-emerald-400'
                    : (tone === 'cyan' ? 'border-cyan-400' : 'border-amber-400');
                const headerBorderCls = tone === 'emerald'
                    ? 'border-emerald-400/40'
                    : (tone === 'cyan' ? 'border-cyan-400/40' : 'border-amber-400/40');
                const badgeCls = tone === 'emerald'
                    ? 'text-emerald-300'
                    : (tone === 'cyan' ? 'text-cyan-300' : 'text-amber-300');
                const btnCls = tone === 'emerald'
                    ? 'text-emerald-100 border-emerald-400/80'
                    : (tone === 'cyan' ? 'text-cyan-100 border-cyan-400/80' : 'text-amber-100 border-amber-400/80');

                const highlights = Array.isArray(next.highlights) ? next.highlights.filter(Boolean) : [];
                const highlightsHtml = highlights.length
                    ? `<div class="space-y-1.5">${highlights.map(h => `<div class="rounded-lg bg-slate-900/90 border border-slate-700/80 px-3 py-2 text-[12px] font-bold text-amber-200">${escAdminNotifyHtml(h)}</div>`).join('')}</div>`
                    : '';

                modal.innerHTML = `
                    <div class="status-frame rounded-xl w-full max-w-[440px] p-4 sm:p-5 space-y-3 font-mono text-xs border-2 ${borderCls} shadow-[0_0_32px_rgba(245,158,11,0.28)]">
                        <div class="flex items-center justify-between gap-2 pb-2 border-b ${headerBorderCls}">
                            <span class="sys-title font-extrabold text-sm tracking-wider ${badgeCls}">${escAdminNotifyHtml(next.badge || '🎁 NOTIFIKASI ADMIN ALTA')}</span>
                            <button type="button" id="btn-close-admin-big-x" class="text-slate-400 hover:text-white text-base px-1">✕</button>
                        </div>
                        <div class="flex items-center gap-2.5">
                            <span class="text-3xl leading-none shrink-0">${escAdminNotifyHtml(next.icon || '🎁')}</span>
                            <div class="text-base font-extrabold text-white leading-snug">${escAdminNotifyHtml(next.title || 'Kabar Baik dari Admin!')}</div>
                        </div>
                        ${next.message ? `<div class="rounded-lg bg-slate-950/85 border border-slate-800 p-3 text-[12px] text-slate-200 leading-relaxed">${escAdminNotifyHtml(next.message).replace(/\n/g, '<br>')}</div>` : ''}
                        ${highlightsHtml}
                        <button type="button" id="btn-close-admin-big-ok" class="sys-btn w-full py-2.5 rounded font-bold text-xs tracking-wider ${btnCls}">Mengerti &amp; Lanjutkan</button>
                    </div>
                `;
                modal.classList.remove('hidden');
                try { if (typeof ALTA_SFX !== 'undefined' && typeof ALTA_SFX.playUi === 'function') ALTA_SFX.playUi('unlock'); } catch (e) {}

                const closeNow = () => {
                    modal.classList.add('hidden');
                    adminNotifyActive = false;
                    setTimeout(renderNextAdminBigNotify, 160);
                };
                const btnOk = modal.querySelector('#btn-close-admin-big-ok');
                const btnX = modal.querySelector('#btn-close-admin-big-x');
                if (btnOk) btnOk.onclick = closeNow;
                if (btnX) btnX.onclick = closeNow;
            }

            window.showAdminBigNotify = function (payload) {
                if (!payload || typeof payload !== 'object') return;
                if (ADMIN_NOTIFY_QUEUE.length >= 12) return;
                ADMIN_NOTIFY_QUEUE.push(payload);
                renderNextAdminBigNotify();
            };

            function syncNavAndFeatureVisibility() {
                if (typeof document === 'undefined') return;
                const visible = isSocialVisible();
                const dockGrid = document.getElementById('menara-dock-grid');
                const friendsTabBtn = document.getElementById('nav-tab-friends');
                if (friendsTabBtn) {
                    friendsTabBtn.classList.toggle('hidden', !visible);
                }
                if (dockGrid) {
                    dockGrid.classList.toggle('dock-grid-5', visible);
                    dockGrid.classList.toggle('dock-grid-4', !visible);
                }
                const banner = document.getElementById('friends-killswitch-banner');
                if (banner) {
                    const ss = activeConfig && activeConfig.social_system ? activeConfig.social_system : null;
                    const msgs = [];
                    if (isSocialBanned()) {
                        msgs.push(`⛔ Akses sosial dibekukan Admin: ${(banInfo && banInfo.reason) || 'Pelanggaran aturan sosial.'}`);
                    } else if (ss) {
                        if (!ss.friend_requests_enabled) msgs.push('Permintaan Pertemanan & Gold dinonaktifkan Admin.');
                        if (!ss.invite_enabled) msgs.push('Undangan Room Live dinonaktifkan Admin.');
                        if (!ss.lobby_creation_enabled) msgs.push('Pembuatan Room baru dinonaktifkan Admin.');
                    }
                    if (msgs.length > 0) {
                        banner.textContent = msgs.join(' • ');
                        banner.classList.remove('hidden');
                    } else {
                        banner.textContent = '';
                        banner.classList.add('hidden');
                    }
                }
                const liveBadge = document.getElementById('friends-live-badge');
                if (liveBadge) {
                    if (connectionState === 'online' && syncedFromKv) {
                        liveBadge.textContent = 'ONLINE LIVE';
                        liveBadge.className = 'font-mono text-[10px] px-2 py-0.5 rounded bg-emerald-950/90 border border-emerald-500/45 text-emerald-300 font-bold shrink-0';
                    } else if (connectionState === 'syncing') {
                        liveBadge.textContent = 'SINKRON...';
                        liveBadge.className = 'font-mono text-[10px] px-2 py-0.5 rounded bg-amber-950/90 border border-amber-400/50 text-amber-200 font-bold shrink-0';
                    } else {
                        liveBadge.textContent = 'OFFLINE';
                        liveBadge.className = 'font-mono text-[10px] px-2 py-0.5 rounded bg-rose-950/90 border border-rose-500/50 text-rose-300 font-bold shrink-0';
                    }
                }
                if (typeof window !== 'undefined' && window.AltaSocial && typeof window.AltaSocial.setSocialConfig === 'function') {
                    window.AltaSocial.setSocialConfig(activeConfig, banInfo);
                }
                if (!visible && typeof activeTab !== 'undefined' && activeTab === 'friends' && typeof switchView === 'function') {
                    const verOk = isVersionAllowed(activeConfig);
                    if (typeof showToast === 'function' && activeConfig) {
                        showToast(
                            !verOk
                                ? `Fitur Sosial memerlukan versi minimal ${activeConfig.social_system.min_client_version}.`
                                : 'Fitur Sosial & Teman dinonaktifkan oleh Admin.',
                            true
                        );
                    }
                    switchView('status');
                }
            }

            async function applyGoldSanctionIfNeeded(accId, info) {
                if (!info || !worldState || !worldState.player) return;
                const mode = String(info.mode || '').toUpperCase();
                if (mode !== 'DEDUCT' && mode !== 'WIPE_ALL') return;
                const banTs = Number(info.bannedAt) || 0;
                if (!banTs) return;
                const key = APPLIED_BAN_TS_PREFIX + accId;
                try {
                    if (window.localStorage && Number(window.localStorage.getItem(key) || 0) >= banTs) return;
                } catch (e) {}

                const curGold = Math.max(0, Math.floor(Number(worldState.player.gold) || 0));
                const rawDeduct = parseInt(info.gold, 10);
                if (mode === 'WIPE_ALL' || rawDeduct === -1) {
                    worldState.player.gold = 0;
                } else if (Number.isFinite(rawDeduct) && rawDeduct > 0) {
                    worldState.player.gold = Math.max(0, curGold - rawDeduct);
                }
                try {
                    if (window.localStorage) window.localStorage.setItem(key, String(banTs));
                } catch (e) {}
                if (typeof ALTA_VAULT !== 'undefined' && ALTA_VAULT.isBootVerified()) {
                    await ALTA_VAULT.sealCommit('gold', `Sanksi Admin ALTA (${mode})`, { forceOverwrite: true, forceBackup: true });
                }
                if (typeof renderStatic === 'function') renderStatic();
                if (typeof showToast === 'function') showToast(`⛔ Sanksi Admin (${mode}) diterapkan: ${info.reason || ''}`, true);
            }

            async function checkBanStatus() {
                try {
                    const accId = (typeof worldState !== 'undefined' && worldState && worldState.accountId)
                        ? String(worldState.accountId).trim().toUpperCase()
                        : '';
                    if (!accId || !/^ALTA-[A-Z0-9]{4,16}$/.test(accId)) return banInfo;
                    const url = `${KV_BASE_URL}/get?key=${encodeURIComponent('banlist:' + accId)}&t=${Date.now()}`;
                    const json = await fetchJsonNoStore(url, 6000);
                    const val = (json && Object.prototype.hasOwnProperty.call(json, 'value')) ? json.value : null;
                    banInfo = (val && typeof val === 'object') ? val : null;
                    if (banInfo) await applyGoldSanctionIfNeeded(accId, banInfo);
                    syncNavAndFeatureVisibility();
                } catch (e) {}
                return banInfo;
            }

            function scheduleBackgroundRetry() {
                if (bgRetryTimer || typeof setTimeout !== 'function') return;
                bgRetryTimer = setTimeout(() => {
                    bgRetryTimer = null;
                    if (!syncedFromKv || connectionState === 'offline') {
                        syncConfig({ force: true, fromRetry: true });
                    }
                }, 6000);
            }

            async function syncConfig(opts = {}) {
                if (syncPromise && !opts.force) return syncPromise;
                const minInterval = opts.minIntervalMs || 0;
                if (!opts.force && minInterval > 0 && lastSyncAt > 0 && (Date.now() - lastSyncAt) < minInterval) {
                    return activeConfig;
                }

                if (!syncedFromKv) {
                    connectionState = 'syncing';
                    syncNavAndFeatureVisibility();
                }

                syncPromise = (async () => {
                    const totalAttempts = 1 + RETRY_DELAYS_MS.length;
                    let kvSucceeded = false;
                    for (let attempt = 0; attempt < totalAttempts; attempt++) {
                        try {
                            const cfg = await fetchConfigFromKvOnce();
                            activeConfig = cfg;
                            syncedFromKv = true;
                            connectionState = 'online';
                            lastSyncAt = Date.now();
                            lastError = '';
                            kvSucceeded = true;
                            break;
                        } catch (err) {
                            lastError = (err && err.message) || 'Gagal memuat config:release dari KV.';
                            if (attempt < RETRY_DELAYS_MS.length) {
                                await new Promise(r => setTimeout(r, RETRY_DELAYS_MS[attempt]));
                            }
                        }
                    }

                    if (!kvSucceeded) {
                        connectionState = 'offline';
                        console.warn('[ALTA_SOCIAL_CONFIG] Server Cloudflare KV belum dapat dihubungi:', lastError);
                        scheduleBackgroundRetry();
                    } else {
                        checkBanStatus().catch(() => {});
                        checkAnnouncement().catch(() => {});
                    }

                    syncNavAndFeatureVisibility();
                    return activeConfig;
                })();

                try {
                    return await syncPromise;
                } finally {
                    syncPromise = null;
                }
            }

            function init() {
                syncNavAndFeatureVisibility();
                syncConfig({ force: true });
                if (typeof setInterval === 'function' && !pollTimer) {
                    pollTimer = setInterval(() => {
                        if (typeof document !== 'undefined' && document.hidden) return;
                        syncConfig({ minIntervalMs: 6000 });
                    }, BACKGROUND_REFRESH_MS);
                }
            }

            return {
                KV_BASE_URL,
                CONFIG_KEY,
                ANNOUNCEMENT_KEY,
                parseSemver,
                compareSemver,
                normalizeReleaseConfig,
                syncConfig,
                checkBanStatus,
                checkAnnouncement,
                init,
                getPolicy,
                getAnnouncement: () => activeAnnouncement,
                getConnectionState: () => connectionState,
                getBanInfo: () => banInfo,
                getLastError: () => lastError,
                isSyncedFromKv: () => syncedFromKv,
                isVersionAllowed,
                isSocialVisible,
                isSocialBanned,
                syncNavAndFeatureVisibility
            };
        })();

        window.isAccountLockedNow = function () {
            const keyLocked = typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.isLocked === 'function'
                ? Boolean(ALTA_CLOUD_KEY.isLocked())
                : false;
            const banned = typeof ALTA_SOCIAL_CONFIG !== 'undefined' && typeof ALTA_SOCIAL_CONFIG.isSocialBanned === 'function'
                ? Boolean(ALTA_SOCIAL_CONFIG.isSocialBanned())
                : false;
            return keyLocked || banned;
        };

        window.grantDynamicCatalogEntryToState = function (entry, qtyArg) {
            if (typeof worldState === 'undefined' || !worldState || !worldState.player || !entry || !entry.id) {
                return { ok: false };
            }
            const c = worldState.player;
            const qty = Math.max(1, parseInt(qtyArg, 10) || 1);
            const id = String(entry.id).trim();
            const cat = String(entry.category || 'ITEM').toUpperCase();
            if (cat === 'POTION') {
                if (!c.potions || typeof c.potions !== 'object') c.potions = { hp: 0, mp: 0, o2: 0, elixir: 0 };
                c.potions[id] = Math.min(POTION_CAP, Math.max(0, parseInt(c.potions[id], 10) || 0) + qty);
                return { ok: true };
            }
            if (cat === 'SKILL') {
                if (!Array.isArray(c.skills)) c.skills = [];
                if (!c.skills.some(s => s && (s.catalogId === id || s.name === entry.name)) && c.skills.length < 3) {
                    c.skills.push({
                        catalogId: id,
                        name: String(entry.name || id),
                        icon: entry.icon || '⚡',
                        element: 'Netral',
                        mpCost: 12,
                        mult: 1.8,
                        desc: entry.description || 'Skill Eksklusif ALTA'
                    });
                    return { ok: true };
                }
            }
            if (!Array.isArray(c.customInventory)) c.customInventory = [];
            const ex = c.customInventory.find(x => x && String(x.id).toLowerCase() === id.toLowerCase());
            if (ex) {
                ex.qty = Math.min(999999, (parseInt(ex.qty, 10) || 0) + qty);
            } else {
                c.customInventory.push({ id, name: String(entry.name || id), qty: Math.min(999999, qty) });
            }
            return { ok: true };
        };

        window.getAltaSocialHostBridge = function () {
            return {
                get worldState() { return typeof worldState !== 'undefined' ? worldState : null; },
                GOLD_CAP: typeof GOLD_CAP !== 'undefined' ? GOLD_CAP : 999999,
                POTION_CAP: typeof POTION_CAP !== 'undefined' ? POTION_CAP : 99,
                get ITEM_CATALOG() { return typeof ITEM_CATALOG !== 'undefined' ? ITEM_CATALOG : []; },
                get EXCLUSIVE_SCROLL_CATALOG() { return typeof EXCLUSIVE_SCROLL_CATALOG !== 'undefined' ? EXCLUSIVE_SCROLL_CATALOG : []; },
                get PRESET_SKILLS() { return typeof PRESET_SKILLS !== 'undefined' ? PRESET_SKILLS : []; },
                get BOSS_AWAKENED_SKILLS() { return typeof BOSS_AWAKENED_SKILLS !== 'undefined' ? BOSS_AWAKENED_SKILLS : []; },
                get JOB_SKILLS() { return typeof JOB_SKILLS !== 'undefined' ? JOB_SKILLS : {}; },
                get TITLE_CATALOG() { return typeof TITLE_CATALOG !== 'undefined' ? TITLE_CATALOG : []; },
                get BANTUAN_BUFFS() { return typeof BANTUAN_BUFFS !== 'undefined' ? BANTUAN_BUFFS : []; },
                get STONE_BUFFS() { return typeof STONE_BUFFS !== 'undefined' ? STONE_BUFFS : []; },
                grantExp: (...args) => (typeof grantExp === 'function' ? grantExp(...args) : false),
                hasCatalogSkill: (...args) => (typeof hasCatalogSkill === 'function' ? hasCatalogSkill(...args) : false),
                addCatalogSkill: (...args) => (typeof addCatalogSkill === 'function' ? addCatalogSkill(...args) : false),
                markUserTouched: () => { try { userTouchedState = true; } catch (e) {} }
            };
        };

        /* ==========================================================================
           ALTA SOCIAL PORTAL ENGINE (INLINE SYNCED WITH ALTA-SOCIAL.JS)
           ========================================================================== */
        (function (globalScope) {
            'use strict';

            const WORKER_BASE_URL = 'https://alta-social-backend.opguwehmc.workers.dev';
            const REQUEST_TIMEOUT_MS = 10000;
            const ROOM_POLL_INTERVAL_MS = 1000;
            const CHAT_POLL_INTERVAL_MS = 3500;
            const BACKGROUND_INBOX_INTERVAL_MS = 20000;
            const PRESENCE_HEARTBEAT_MS = 90000;
            const PRESENCE_ONLINE_MS = 180000;
            const PRESENCE_FETCH_COOLDOWN_MS = 18000;
            const PIGGYBACK_MIN_GAP_MS = 10000;
            const PREFS_STORAGE_KEY = 'ALTA_KV_SOCIAL_PREFS_V1';
            const CLAIMED_TX_STORAGE_PREFIX = 'ALTA_SOCIAL_CLAIMED_TX_V1_';
            const ADMIN_GIFT_CLAIMED_STORAGE_PREFIX = 'ALTA_ADMIN_GIFT_CLAIMED_V1_';
            const ADMIN_BUFF_ACT_STORAGE_PREFIX = 'ALTA_ADMIN_BUFF_ACT_V1_';
            const ADMIN_BUFF_NOTIF_STORAGE_PREFIX = 'ALTA_ADMIN_BUFF_NOTIF_V1_';
            const ADMIN_SYNC_MIN_GAP_MS = 8000;
            const ADMIN_FOREGROUND_POLL_MS = 30000;
            const ACTIVE_ROOM_SESSION_KEY = 'ALTA_SOCIAL_ACTIVE_ROOM_V1';

            const SCREEN_META = {
                goldreq: { id: 'goldreq', label: 'Teman & Gold', icon: '🤝', subtitle: 'Daftar Teman, Chat & Kirim Gold' },
                adminchat: { id: 'adminchat', label: 'Chat Admin', icon: '💬', subtitle: 'Pesan Langsung 2-Arah ke Admin ALTA' },
                room: { id: 'room', label: 'Room Live & Mabar', icon: '🚪', subtitle: 'Undangan mabar & sinkronisasi 1 detik' },
                market: { id: 'market', label: 'Marketplace', icon: '🏛️', subtitle: 'Jual beli item antar pemain' },
                shop: { id: 'shop', label: 'Pasar Resmi', icon: '🛒', subtitle: 'Beli item di Pasar -> Toko' },
                events: { id: 'events', label: 'Event Live', icon: '📣', subtitle: 'Daftar event dunia ALTA' }
            };

            const state = {
                initialized: false,
                modalOpen: false,
                menuOpen: false,
                inlineContainerId: '',
                activeScreen: 'goldreq',
                goldReqSubTab: 'friends', // 'friends' | 'incoming' | 'send'
                marketSubTab: 'browse',   // 'browse' | 'sell'
                loading: false,
                busyAction: false,
                inboxSyncing: false,
                adminSyncing: false,
                lastAdminSyncAt: 0,
                adminSyncTimer: null,
                lastError: '',
                backendStatus: null,
                showEndedEvents: false,
                shopItems: [],
                friends: [],
                presenceMap: {},
                presenceFetchedAtById: {},
                lastFriendsPresenceFetchAt: 0,
                friendLookupPreview: null,
                goldRequests: [],
                roomInvites: [],
                inboxEntries: [],
                marketListings: [],
                availableRooms: [],
                activeRoomId: '',
                activeRoom: null,
                activeRoomDigest: '',
                events: [],
                recentTxNotes: [],
                adminProfile: {
                    adminName: 'Admin ALTA',
                    adminTitle: 'Game Master',
                    mode: 'auto',
                    lastSeen: 0,
                    online: false
                },
                activeChatFriendId: '',
                friendChatMessages: [],
                friendChatDigest: '',
                lastChatDigest: '',
                friendUnreadMap: {},
                adminChatMessages: [],
                adminChatDigest: '',
                lastAdminChatDigest: '',
                adminTickets: [],
                lastAdminTicketsDigest: '',
                ticketFormOpen: false,
                ticketDraft: { category: 'Request Hadiah', detail: '' },
                ticketBusy: false,
                adminUnreadCount: 0,
                adminChatTag: '',
                drafts: {},
                chatRoomScrolledInit: {},
                chatScrollTopMap: {},
                lastSocialConfigSig: '',
                chatSending: false,
                roomPollTimer: null,
                chatPollTimer: null,
                inboxPollTimer: null,
                heartbeatTimer: null,
                lastHeartbeatAt: 0,
                lastClaimBroadcastAt: 0,
                lastInviteSentAt: 0,
                socialConfig: null,
                socialBan: null
            };

            function getChatRoomKeyForScreen(screenId, friendId) {
                if (screenId === 'adminchat') return 'admin';
                if (screenId === 'goldreq' && friendId) return normalizeAccountId(friendId);
                return '';
            }

            function getActiveChatRoomKey() {
                return getChatRoomKeyForScreen(state.activeScreen, state.activeChatFriendId);
            }

            function getChatShellKey(roomKey) {
                if (!roomKey) return '';
                return roomKey === 'admin' ? 'admin' : `friend:${roomKey}`;
            }

            function getChatDraft(roomKey) {
                if (!roomKey || !state.drafts || typeof state.drafts !== 'object') return '';
                return typeof state.drafts[roomKey] === 'string' ? state.drafts[roomKey] : '';
            }

            function setChatDraft(roomKey, val) {
                if (!roomKey) return;
                if (!state.drafts || typeof state.drafts !== 'object') state.drafts = {};
                state.drafts[roomKey] = String(val == null ? '' : val);
            }

            function clearChatDraft(roomKey) {
                if (!roomKey || !state.drafts || typeof state.drafts !== 'object') return;
                delete state.drafts[roomKey];
            }

            function getActiveChatContainers() {
                const list = [];
                if (typeof document === 'undefined') return list;
                const modalBody = document.getElementById('akv-body');
                if (modalBody && state.modalOpen) list.push(modalBody);
                if (state.inlineContainerId) {
                    const inlineBody = document.getElementById(state.inlineContainerId);
                    if (inlineBody) list.push(inlineBody);
                }
                return list;
            }

            function hasMountedChatShell(shellKey, targetBody) {
                if (!shellKey || typeof document === 'undefined') return false;
                const sel = `.akv-chat-shell[data-chat-shell-key="${shellKey}"]`;
                if (targetBody) return Boolean(targetBody.querySelector(sel));
                return getActiveChatContainers().some(c => Boolean(c.querySelector(sel)));
            }

            function isChatTypingOrDraftActive(targetBody) {
                if (typeof document === 'undefined') return false;
                const containers = targetBody ? [targetBody] : getActiveChatContainers();
                for (let i = 0; i < containers.length; i++) {
                    const c = containers[i];
                    if (!c) continue;
                    const inp = c.querySelector('#akv-chat-input');
                    if (inp && (document.activeElement === inp || String(inp.value || '').trim() !== '')) {
                        return true;
                    }
                    const tkInp = c.querySelector('#akv-ticket-detail');
                    if (tkInp && (document.activeElement === tkInp || String(tkInp.value || '').trim() !== '')) {
                        return true;
                    }
                }
                const activeRoomKey = getActiveChatRoomKey();
                if (activeRoomKey && getChatDraft(activeRoomKey).trim() !== '') {
                    return true;
                }
                if (state.ticketDraft && String(state.ticketDraft.detail || '').trim() !== '') {
                    return true;
                }
                return false;
            }

            function isSocialPortalInputBusy(targetBody) {
                if (isChatTypingOrDraftActive(targetBody)) return true;
                if (typeof document === 'undefined') return false;
                const activeEl = document.activeElement;
                if (!activeEl) return false;
                const tag = String(activeEl.tagName || '').toUpperCase();
                if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') return false;
                const containers = targetBody ? [targetBody] : getActiveChatContainers();
                return containers.some(c => c && c.contains(activeEl));
            }

            function escapeHtml(str) {
                return String(str == null ? '' : str)
                    .replace(/&/g, '&amp;')
                    .replace(/</g, '&lt;')
                    .replace(/>/g, '&gt;')
                    .replace(/"/g, '&quot;')
                    .replace(/'/g, '&#39;');
            }

            function safeToast(msg, isError) {
                try {
                    if (typeof globalScope.showToast === 'function') {
                        globalScope.showToast(msg, Boolean(isError));
                        return;
                    }
                } catch (e) {}
            }

            function safeLog(msg) {
                try {
                    if (typeof globalScope.addLog === 'function') {
                        globalScope.addLog(msg, 'system');
                    }
                } catch (e) {}
            }

            function safeSfx(kind) {
                try {
                    if (typeof globalScope.ALTA_SFX !== 'undefined' && globalScope.ALTA_SFX) {
                        if (typeof globalScope.ALTA_SFX.playUi === 'function') {
                            globalScope.ALTA_SFX.playUi(kind || 'click');
                        }
                    }
                } catch (e) {}
            }

            function formatNumber(n) {
                const num = Math.max(0, Math.floor(Number(n) || 0));
                return num.toLocaleString('id-ID');
            }

            function formatTimeAgo(ts) {
                const t = Number(ts) || 0;
                if (!t) return '-';
                const diffSec = Math.max(0, Math.floor((Date.now() - t) / 1000));
                if (diffSec < 60) return `${diffSec}d lalu`;
                if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m lalu`;
                if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}j lalu`;
                return new Date(t).toLocaleDateString('id-ID');
            }

            function generateShortId(prefix) {
                const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
                let code = '';
                if (globalScope.crypto && typeof globalScope.crypto.getRandomValues === 'function') {
                    const arr = new Uint8Array(6);
                    globalScope.crypto.getRandomValues(arr);
                    for (let i = 0; i < arr.length; i++) code += chars[arr[i] % chars.length];
                } else {
                    for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
                }
                const tsPart = Date.now().toString(36).toUpperCase().slice(-4);
                return `${prefix}-${tsPart}${code}`;
            }

            function generateRoomCode() {
                const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
                let out = '';
                if (globalScope.crypto && typeof globalScope.crypto.getRandomValues === 'function') {
                    const arr = new Uint8Array(6);
                    globalScope.crypto.getRandomValues(arr);
                    for (let i = 0; i < arr.length; i++) out += chars[arr[i] % chars.length];
                } else {
                    for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
                }
                return `RM-${out}`;
            }

            function normalizeAccountId(raw) {
                return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
            }

            function isValidTargetAccountId(id) {
                return /^ALTA-[A-Z0-9]{4,16}$/.test(id);
            }

            function loadPrefs() {
                try {
                    const raw = globalScope.localStorage ? globalScope.localStorage.getItem(PREFS_STORAGE_KEY) : null;
                    if (!raw) return;
                    const obj = JSON.parse(raw);
                    if (obj && typeof obj === 'object') {
                        state.showEndedEvents = Boolean(obj.showEndedEvents);
                        if (obj.activeScreen && SCREEN_META[obj.activeScreen]) {
                            state.activeScreen = obj.activeScreen;
                        }
                    }
                } catch (e) {}
            }

            function savePrefs() {
                try {
                    if (!globalScope.localStorage) return;
                    globalScope.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify({
                        showEndedEvents: state.showEndedEvents,
                        activeScreen: state.activeScreen
                    }));
                } catch (e) {}
            }

            function saveActiveRoomSession(roomId) {
                try {
                    if (!globalScope.sessionStorage) return;
                    if (roomId) globalScope.sessionStorage.setItem(ACTIVE_ROOM_SESSION_KEY, roomId);
                    else globalScope.sessionStorage.removeItem(ACTIVE_ROOM_SESSION_KEY);
                } catch (e) {}
            }

            function loadActiveRoomSession() {
                try {
                    if (!globalScope.sessionStorage) return '';
                    return String(globalScope.sessionStorage.getItem(ACTIVE_ROOM_SESSION_KEY) || '').trim().toUpperCase();
                } catch (e) {
                    return '';
                }
            }

            // ---------- WORKER KV CLIENT ----------
            async function kvFetch(path, options) {
                const opts = options || {};
                const method = String(opts.method || 'GET').toUpperCase();
                const allowCache = Boolean(opts.allowCache);
                const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
                const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;
                try {
                    let fullUrl = `${WORKER_BASE_URL}${path}`;
                    if ((method === 'GET' || method === 'HEAD') && !allowCache) {
                        fullUrl += (fullUrl.includes('?') ? '&' : '?') + `t=${Date.now()}`;
                    }
                    const resp = await fetch(fullUrl, {
                        method,
                        headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
                        body: opts.body ? JSON.stringify(opts.body) : undefined,
                        cache: allowCache ? 'default' : 'no-store',
                        keepalive: Boolean(opts.keepalive),
                        signal: controller ? controller.signal : undefined
                    });
                    const text = await resp.text();
                    let json = null;
                    try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
                    if (!resp.ok || (json && json.ok === false)) {
                        const rawMsg = (json && (json.error || json.message)) || `HTTP ${resp.status}`;
                        const msgStr = typeof rawMsg === 'string' ? rawMsg : JSON.stringify(rawMsg);
                        if (msgStr.includes('10000') || /authentication error/i.test(msgStr)) {
                            const authErr = new Error('Backend Cloudflare Worker gagal menulis ke KV (Authentication error 10000). Periksa izin KV Write pada token Worker.');
                            authErr.status = resp.status;
                            throw authErr;
                        }
                        const errObj = new Error(msgStr);
                        errObj.status = resp.status;
                        throw errObj;
                    }
                    return json;
                } finally {
                    if (timer) clearTimeout(timer);
                }
            }

            async function kvStatus() {
                return kvFetch('/status', { method: 'GET' });
            }

            async function kvGet(key) {
                const res = await kvFetch(`/get?key=${encodeURIComponent(String(key))}`, { method: 'GET' });
                if (!res) return null;
                if (Object.prototype.hasOwnProperty.call(res, 'value')) return res.value;
                return res;
            }

            async function kvSet(key, value) {
                const keyStr = String(key);
                const snap = getPlayerSnapshot();
                const now = Date.now();
                const lastWrite = Math.max(state.lastHeartbeatAt || 0, Number(globalScope.__ALTA_LAST_PRESENCE_WRITE_AT || 0));
                const canPiggyback = !keyStr.startsWith('presence:') && snap.ready && !snap.locked && (now - lastWrite) >= PIGGYBACK_MIN_GAP_MS;
                const body = { key: keyStr, value };
                if (canPiggyback) {
                    body.presence = buildPresencePayload(false);
                } else {
                    body.skipPresencePiggyback = true;
                }
                const res = await kvFetch('/set', {
                    method: 'POST',
                    body
                });
                if (canPiggyback) {
                    markPresencePiggybackWritten(body.presence);
                }
                return res;
            }

            async function kvDelete(key) {
                return kvFetch('/delete', {
                    method: 'POST',
                    body: { key: String(key) }
                });
            }

            async function kvList(prefix) {
                const res = await kvFetch(`/list?prefix=${encodeURIComponent(String(prefix || ''))}`, { method: 'GET' });
                const rawKeys = (res && Array.isArray(res.keys)) ? res.keys : [];
                return rawKeys
                    .map(entry => (typeof entry === 'string' ? entry : (entry && entry.name ? String(entry.name) : '')))
                    .filter(Boolean);
            }

            async function kvGetMany(keys, concurrency) {
                const list = Array.isArray(keys) ? keys : [];
                const limit = Math.max(1, Math.min(8, concurrency || 5));
                const results = new Array(list.length);
                let cursor = 0;

                async function worker() {
                    while (cursor < list.length) {
                        const idx = cursor++;
                        const k = list[idx];
                        try {
                            const val = await kvGet(k);
                            results[idx] = { key: k, value: val };
                        } catch (e) {
                            results[idx] = { key: k, value: null, error: e };
                        }
                    }
                }

                const runners = [];
                for (let i = 0; i < Math.min(limit, list.length); i++) {
                    runners.push(worker());
                }
                await Promise.all(runners);
                return results;
            }

            // ---------- SAVE-COMPATIBLE GAME STATE BRIDGE & VAULT SEALING ----------
            function getWorldState() {
                try {
                    if (typeof globalScope.getAltaSocialHostBridge === 'function') {
                        const bridged = globalScope.getAltaSocialHostBridge();
                        if (bridged && bridged.worldState) return bridged.worldState;
                    }
                    if (typeof worldState !== 'undefined' && worldState) return worldState;
                } catch (e) {}
                return null;
            }

            function getHostBridge() {
                if (typeof globalScope.getAltaSocialHostBridge === 'function') {
                    return globalScope.getAltaSocialHostBridge();
                }
                return null;
            }

            function getGoldCap() {
                const br = getHostBridge();
                if (br && Number.isFinite(br.GOLD_CAP)) return br.GOLD_CAP;
                try {
                    if (typeof GOLD_CAP !== 'undefined' && Number.isFinite(GOLD_CAP)) return GOLD_CAP;
                } catch (e) {}
                return 999999;
            }

            function getPotionCap() {
                const br = getHostBridge();
                if (br && Number.isFinite(br.POTION_CAP)) return br.POTION_CAP;
                try {
                    if (typeof POTION_CAP !== 'undefined' && Number.isFinite(POTION_CAP)) return POTION_CAP;
                } catch (e) {}
                return 99;
            }

            function getSocialPolicy() {
                let cfg = state.socialConfig;
                if (!cfg && globalScope.ALTA_SOCIAL_CONFIG && typeof globalScope.ALTA_SOCIAL_CONFIG.getPolicy === 'function') {
                    cfg = globalScope.ALTA_SOCIAL_CONFIG.getPolicy();
                }
                const ss = (cfg && cfg.social_system && typeof cfg.social_system === 'object')
                    ? cfg.social_system
                    : (cfg && typeof cfg === 'object' ? cfg : {});
                const maxLobbyRaw = parseInt(ss.max_lobby_size, 10);
                const maxLobby = Number.isFinite(maxLobbyRaw) ? Math.max(2, Math.min(4, maxLobbyRaw)) : 4;
                const maxFriendsRaw = parseInt(ss.max_friends, 10);
                const maxFriends = Number.isFinite(maxFriendsRaw) && maxFriendsRaw > 0 ? Math.min(200, maxFriendsRaw) : 50;
                const inviteTtlRaw = parseInt(ss.invite_ttl_seconds, 10);
                const inviteTtl = Number.isFinite(inviteTtlRaw) && inviteTtlRaw >= 15 ? inviteTtlRaw : 120;
                const inviteCdRaw = parseInt(ss.invite_cooldown_seconds, 10);
                const inviteCd = Number.isFinite(inviteCdRaw) && inviteCdRaw >= 3 ? inviteCdRaw : 15;
                let versionAllowed = true;
                if (globalScope.ALTA_SOCIAL_CONFIG && typeof globalScope.ALTA_SOCIAL_CONFIG.isVersionAllowed === 'function') {
                    versionAllowed = globalScope.ALTA_SOCIAL_CONFIG.isVersionAllowed();
                }
                let socialBan = state.socialBan;
                if (!socialBan && globalScope.ALTA_SOCIAL_CONFIG && typeof globalScope.ALTA_SOCIAL_CONFIG.getBanInfo === 'function') {
                    socialBan = globalScope.ALTA_SOCIAL_CONFIG.getBanInfo();
                }
                const heartbeatRaw = parseInt(ss.heartbeat_interval_seconds, 10);
                const heartbeatSec = Number.isFinite(heartbeatRaw) ? Math.max(90, Math.min(120, heartbeatRaw)) : 90;
                const isSocialBanned = Boolean(socialBan && (
                    socialBan.social_ban ||
                    socialBan.mode === 'BAN' ||
                    socialBan.mode === 'FREEZE' ||
                    socialBan.mode === 'SOCIAL_BAN' ||
                    socialBan.mode === 'DEDUCT' ||
                    socialBan.mode === 'WIPE_ALL'
                ));
                return {
                    enabled: ss.enabled !== false && versionAllowed,
                    rawEnabled: ss.enabled !== false,
                    versionAllowed,
                    friend_requests_enabled: ss.friend_requests_enabled !== false,
                    invite_enabled: ss.invite_enabled !== false,
                    lobby_creation_enabled: ss.lobby_creation_enabled !== false,
                    max_friends: maxFriends,
                    max_lobby_size: maxLobby,
                    invite_ttl_seconds: inviteTtl,
                    invite_cooldown_seconds: inviteCd,
                    heartbeat_interval_seconds: heartbeatSec,
                    min_client_version: String(ss.min_client_version || '15.0.0').trim(),
                    isSocialBanned,
                    banReason: (socialBan && socialBan.reason) ? String(socialBan.reason) : ''
                };
            }

            function setSocialConfig(cfg, banInfo) {
                if (cfg && typeof cfg === 'object') state.socialConfig = cfg;
                if (banInfo !== undefined) state.socialBan = banInfo;
                const nextSig = JSON.stringify({
                    ss: state.socialConfig && state.socialConfig.social_system ? state.socialConfig.social_system : null,
                    ban: state.socialBan || null
                });
                if (nextSig === state.lastSocialConfigSig) return;
                state.lastSocialConfigSig = nextSig;
                const pol = getSocialPolicy();
                if (!pol.enabled || pol.isSocialBanned) {
                    if (state.modalOpen || isInlineHostActive()) {
                        renderPortal();
                    }
                    return;
                }
                if (isSocialPortalInputBusy()) return;
                const roomKey = getActiveChatRoomKey();
                if (roomKey && hasMountedChatShell(getChatShellKey(roomKey))) return;
                if (state.modalOpen || isInlineHostActive()) {
                    renderPortal();
                }
            }

            function isInlineHostActive() {
                if (!state.inlineContainerId || typeof document === 'undefined') return false;
                const el = document.getElementById(state.inlineContainerId);
                if (!el) return false;
                const view = document.getElementById('view-friends');
                if (view && view.classList.contains('hidden')) return false;
                return true;
            }

            function getPlayerSnapshot() {
                const ws = getWorldState();
                const p = ws && ws.player ? ws.player : null;
                let accId = ws && ws.accountId ? normalizeAccountId(ws.accountId) : '';
                if (!accId && typeof globalScope.ensureSyncAccountId === 'function') {
                    try { accId = normalizeAccountId(globalScope.ensureSyncAccountId()); } catch (e) {}
                }
                const pol = getSocialPolicy();
                const bridgeLocked = typeof globalScope.isAccountLockedNow === 'function'
                    ? Boolean(globalScope.isAccountLockedNow())
                    : false;
                return {
                    ready: Boolean(ws && p && accId),
                    accountId: accId || 'ALTA-GUEST',
                    name: (p && p.name) ? String(p.name) : 'Petualang',
                    gold: p ? Math.max(0, Math.floor(Number(p.gold) || 0)) : 0,
                    level: p ? Math.max(1, parseInt(p.level, 10) || 1) : 1,
                    job: (p && p.job) ? String(p.job) : 'Adventurer',
                    locked: bridgeLocked || pol.isSocialBanned
                };
            }

            function ensureSocialMetaOnState(ws) {
                if (!ws || typeof ws !== 'object') {
                    return { claimedTxIds: [], claimedGiftIds: [], claimedBuffActionIds: [], notifiedAdminBuffIds: [] };
                }
                if (!ws.altaSocial || typeof ws.altaSocial !== 'object') {
                    ws.altaSocial = {
                        claimedTxIds: [],
                        claimedGiftIds: [],
                        claimedBuffActionIds: [],
                        notifiedAdminBuffIds: [],
                        updatedAt: Date.now()
                    };
                }
                if (!Array.isArray(ws.altaSocial.claimedTxIds)) ws.altaSocial.claimedTxIds = [];
                if (!Array.isArray(ws.altaSocial.claimedGiftIds)) ws.altaSocial.claimedGiftIds = [];
                if (!Array.isArray(ws.altaSocial.claimedBuffActionIds)) ws.altaSocial.claimedBuffActionIds = [];
                if (!Array.isArray(ws.altaSocial.notifiedAdminBuffIds)) ws.altaSocial.notifiedAdminBuffIds = [];
                return ws.altaSocial;
            }

            function readScopedLedgerSet(storagePrefix, metaField, accountId) {
                const out = new Set();
                try {
                    if (globalScope.localStorage && accountId) {
                        const raw = globalScope.localStorage.getItem(storagePrefix + accountId);
                        if (raw) {
                            const arr = JSON.parse(raw);
                            if (Array.isArray(arr)) arr.forEach(x => { if (x) out.add(String(x)); });
                        }
                    }
                } catch (e) {}
                const ws = getWorldState();
                if (ws && ws.altaSocial && Array.isArray(ws.altaSocial[metaField])) {
                    ws.altaSocial[metaField].forEach(x => { if (x) out.add(String(x)); });
                }
                return out;
            }

            function markScopedLedgerId(storagePrefix, metaField, accountId, entryId) {
                if (!entryId) return;
                const clean = String(entryId);
                const ws = getWorldState();
                if (ws) {
                    const meta = ensureSocialMetaOnState(ws);
                    if (!meta[metaField].includes(clean)) {
                        meta[metaField].push(clean);
                        if (meta[metaField].length > 250) {
                            meta[metaField] = meta[metaField].slice(-250);
                        }
                    }
                    meta.updatedAt = Date.now();
                }
                try {
                    if (globalScope.localStorage && accountId) {
                        const set = readScopedLedgerSet(storagePrefix, metaField, accountId);
                        set.add(clean);
                        const list = Array.from(set).slice(-250);
                        globalScope.localStorage.setItem(storagePrefix + accountId, JSON.stringify(list));
                    }
                } catch (e) {}
            }

            function readClaimedStorageSet(accountId) {
                return readScopedLedgerSet(CLAIMED_TX_STORAGE_PREFIX, 'claimedTxIds', accountId);
            }

            function isTxClaimed(accountId, txId) {
                if (!txId) return false;
                return readClaimedStorageSet(accountId).has(String(txId));
            }

            function markTxClaimed(accountId, txId) {
                markScopedLedgerId(CLAIMED_TX_STORAGE_PREFIX, 'claimedTxIds', accountId, txId);
            }

            function refreshGameViews() {
                try { if (typeof globalScope.renderStatic === 'function') globalScope.renderStatic(); } catch (e) {}
                try { if (typeof globalScope.renderCharsExtra === 'function') globalScope.renderCharsExtra(); } catch (e) {}
                try { if (typeof globalScope.renderTokoView === 'function') globalScope.renderTokoView(); } catch (e) {}
                try { if (typeof globalScope.ALTA_ECOSYSTEM !== 'undefined') globalScope.ALTA_ECOSYSTEM.renderRankBadges(); } catch (e) {}
                try { if (typeof globalScope.renderQuizView === 'function' && globalScope.appMode === 'quiz') globalScope.renderQuizView(); } catch (e) {}
                try { if (typeof globalScope.updateRealtimeVitals === 'function') globalScope.updateRealtimeVitals(); } catch (e) {}
            }

            async function sealAndSaveStrict(pillar, reason) {
                const ws = getWorldState();
                if (!ws || !ws.player) return { ok: false, reason: 'Save game belum siap.' };
                const br = getHostBridge();
                if (br && typeof br.markUserTouched === 'function') {
                    br.markUserTouched();
                }
                try {
                    if (typeof globalScope.flushSaveStrict === 'function') {
                        const res = globalScope.flushSaveStrict({
                            userAction: true,
                            pillar: pillar || 'gold',
                            reason: reason || 'Transaksi Sosial ALTA'
                        });
                        if (res && res.sealPromise) {
                            await res.sealPromise;
                        }
                        refreshGameViews();
                        return res || { ok: true };
                    }
                    if (typeof globalScope.ALTA_VAULT !== 'undefined' && globalScope.ALTA_VAULT && typeof globalScope.ALTA_VAULT.sealCommit === 'function') {
                        await globalScope.ALTA_VAULT.sealCommit(pillar || 'gold', reason || 'Transaksi Sosial ALTA', { forceOverwrite: true, forceBackup: true });
                        refreshGameViews();
                        return { ok: true };
                    }
                    if (typeof globalScope.flushSave === 'function') {
                        globalScope.flushSave({ userAction: true, forceOverwrite: true });
                        refreshGameViews();
                        return { ok: true };
                    }
                } catch (e) {
                    return { ok: false, reason: (e && e.message) || 'Gagal menyimpan state.' };
                }
                return { ok: true };
            }

            async function debitGoldExact(amount, reason) {
                const ws = getWorldState();
                if (!ws || !ws.player) return { ok: false, message: 'Data pemain belum siap.' };
                const snap = getPlayerSnapshot();
                if (snap.locked) return { ok: false, message: 'Akun sedang terkunci/dibekukan.' };
                const amt = Math.floor(Number(amount));
                if (!Number.isSafeInteger(amt) || amt <= 0) {
                    return { ok: false, message: 'Nominal Gold tidak valid.' };
                }
                const curGold = Math.max(0, Math.floor(Number(ws.player.gold) || 0));
                if (curGold < amt) {
                    return { ok: false, message: `Gold kurang! Dibutuhkan ${formatNumber(amt)} Gold.` };
                }
                ws.player.gold = curGold - amt;
                const saveRes = await sealAndSaveStrict('gold', reason || `Debit (-${amt} Gold)`);
                if (!saveRes || !saveRes.ok) {
                    ws.player.gold = curGold;
                    return { ok: false, message: (saveRes && saveRes.reason) || 'Gagal mengunci transaksi Gold.' };
                }
                return { ok: true, amount: amt, newGold: ws.player.gold };
            }

            async function creditGoldExact(amount, reason) {
                const ws = getWorldState();
                if (!ws || !ws.player) return { ok: false, message: 'Data pemain belum siap.' };
                const amt = Math.floor(Number(amount));
                if (!Number.isSafeInteger(amt) || amt <= 0) {
                    return { ok: false, message: 'Nominal Gold masuk tidak valid.' };
                }
                const curGold = Math.max(0, Math.floor(Number(ws.player.gold) || 0));
                const cap = getGoldCap();
                if (curGold + amt > cap) {
                    return {
                        ok: false,
                        capFull: true,
                        message: `Batas Gold (${formatNumber(cap)}) penuh! Belanjakan sebagian Gold untuk menerima +${formatNumber(amt)} Gold.`
                    };
                }
                ws.player.gold = curGold + amt;
                const saveRes = await sealAndSaveStrict('gold', reason || `Kredit (+${amt} Gold)`);
                if (!saveRes || !saveRes.ok) {
                    ws.player.gold = curGold;
                    return { ok: false, message: (saveRes && saveRes.reason) || 'Gagal menyimpan Gold masuk.' };
                }
                return { ok: true, amount: amt, newGold: ws.player.gold };
            }

            async function refundGoldExact(amount, reason) {
                const ws = getWorldState();
                if (!ws || !ws.player) return false;
                const amt = Math.floor(Number(amount));
                if (!Number.isSafeInteger(amt) || amt <= 0) return false;
                const curGold = Math.max(0, Math.floor(Number(ws.player.gold) || 0));
                ws.player.gold = Math.min(getGoldCap(), curGold + amt);
                await sealAndSaveStrict('gold', reason || `Refund (+${amt} Gold)`);
                return true;
            }

            // ---------- INVENTORY BRIDGE (SHOP GRANTS + MARKETPLACE ESCROW) ----------
            function getCatalogPools() {
                const br = getHostBridge();
                return {
                    ITEM_CATALOG: (br && Array.isArray(br.ITEM_CATALOG)) ? br.ITEM_CATALOG : [],
                    EXCLUSIVE_SCROLL_CATALOG: (br && Array.isArray(br.EXCLUSIVE_SCROLL_CATALOG)) ? br.EXCLUSIVE_SCROLL_CATALOG : []
                };
            }

            function grantItemToPlayer(itemData, qtyArg) {
                const ws = getWorldState();
                if (!ws || !ws.player || !itemData) return { ok: false, message: 'State belum siap.' };
                const c = ws.player;
                const qty = Math.max(1, parseInt(qtyArg || itemData.qty, 10) || 1);
                const itemId = String(itemData.itemId || itemData.id || '').trim();
                const itemName = String(itemData.name || itemId || 'Item ALTA').trim();
                const kind = String(itemData.nativeKind || '').toLowerCase();
                const { ITEM_CATALOG, EXCLUSIVE_SCROLL_CATALOG } = getCatalogPools();

                if (kind === 'potion' || ['hp', 'mp', 'o2', 'elixir'].includes(itemId.toLowerCase())) {
                    const pKey = (itemData.nativeKey || itemId).toLowerCase();
                    if (!c.potions || typeof c.potions !== 'object') c.potions = { hp: 0, mp: 0, o2: 0, elixir: 0 };
                    c.potions[pKey] = Math.min(getPotionCap(), Math.max(0, parseInt(c.potions[pKey], 10) || 0) + qty);
                    return { ok: true, label: `${itemName} x${qty}` };
                }

                const scrollMatch = EXCLUSIVE_SCROLL_CATALOG.find(sc => sc.id === itemId || sc.id === itemData.nativeKey);
                if (kind === 'scroll' || scrollMatch) {
                    const sId = scrollMatch ? scrollMatch.id : String(itemData.nativeKey || itemId);
                    if (!c.consumables || typeof c.consumables !== 'object') c.consumables = {};
                    c.consumables[sId] = Math.min(99, Math.max(0, parseInt(c.consumables[sId], 10) || 0) + qty);
                    return { ok: true, label: `${itemName} x${qty}` };
                }

                if (kind === 'material' && ['elemShards', 'appraisalLock'].includes(itemData.nativeKey)) {
                    if (!c.materials || typeof c.materials !== 'object') {
                        c.materials = { elemShards: 0, appraisalLock: 0 };
                    }
                    const mKey = itemData.nativeKey;
                    const mCap = mKey === 'elemShards' ? 999 : 99;
                    c.materials[mKey] = Math.min(mCap, Math.max(0, parseInt(c.materials[mKey], 10) || 0) + qty);
                    return { ok: true, label: `${itemName} x${qty}` };
                }

                if (kind === 'sealed' || itemId === 'sealed') {
                    c.sealed = Math.max(0, (parseInt(c.sealed, 10) || 0) + qty);
                    return { ok: true, label: `Artefak Tersegel x${qty}` };
                }

                const eqMatch = ITEM_CATALOG.find(it => it.id === itemId || it.id === itemData.nativeKey);
                if (kind === 'equip' || eqMatch) {
                    const eq = eqMatch || { id: itemId, name: itemName };
                    if (!Array.isArray(c.items)) c.items = [];
                    let remaining = qty;
                    if (!c.items.includes(eq.id)) {
                        c.items.push(eq.id);
                        remaining -= 1;
                    }
                    if (remaining > 0) {
                        if (!Array.isArray(c.customInventory)) c.customInventory = [];
                        const ex = c.customInventory.find(x => x && String(x.id).toLowerCase() === eq.id.toLowerCase());
                        if (ex) ex.qty = Math.min(999999, (parseInt(ex.qty, 10) || 0) + remaining);
                        else c.customInventory.push({ id: eq.id, name: `${eq.name} (Cadangan)`, qty: remaining });
                    }
                    return { ok: true, label: `${eq.name} x${qty}` };
                }

                const hasDynamicEffect = itemData.effectType && String(itemData.effectType).toUpperCase() !== 'NONE';
                if ((kind === 'dynamic' || hasDynamicEffect || itemData.category === 'POTION' || itemData.category === 'SKILL')
                    && typeof globalScope.grantDynamicCatalogEntryToState === 'function') {
                    const dynRes = globalScope.grantDynamicCatalogEntryToState({
                        id: itemId,
                        category: itemData.category || 'ITEM',
                        name: itemName,
                        icon: itemData.icon || '📦',
                        rarity: itemData.rarity || 'RARE',
                        effectType: itemData.effectType || 'NONE',
                        effectValue: Number(itemData.effectValue) || 0,
                        activeDurationSec: Math.max(0, Number(itemData.activeDurationSec) || 0),
                        cooldownSec: Math.max(0, Number(itemData.cooldownSec) || 0),
                        description: itemData.description || ''
                    }, qty);
                    if (dynRes && dynRes.ok) {
                        return { ok: true, label: itemData.category === 'SKILL' ? `Skill ${itemName}` : `${itemName} x${qty}` };
                    }
                }

                if (!Array.isArray(c.customInventory)) c.customInventory = [];
                const existing = c.customInventory.find(x => x && String(x.id).toLowerCase() === itemId.toLowerCase());
                if (existing) {
                    existing.qty = Math.min(999999, (parseInt(existing.qty, 10) || 0) + qty);
                    if (!existing.name && itemName) existing.name = itemName;
                } else {
                    c.customInventory.push({
                        id: itemId,
                        name: itemName,
                        qty: Math.min(999999, qty)
                    });
                }
                return { ok: true, label: `${itemName} x${qty}` };
            }

            function collectSellableInventory() {
                const ws = getWorldState();
                if (!ws || !ws.player) return [];
                const c = ws.player;
                const { ITEM_CATALOG, EXCLUSIVE_SCROLL_CATALOG } = getCatalogPools();
                const list = [];

                // 1. Custom inventory items (including spare equipment copies & custom limited shop items)
                if (Array.isArray(c.customInventory)) {
                    c.customInventory.forEach(ci => {
                        const q = Math.max(0, parseInt(ci && ci.qty, 10) || 0);
                        if (!ci || !ci.id || q <= 0) return;
                        list.push({
                            uid: `custom:${ci.id}`,
                            nativeKind: 'custom',
                            nativeKey: String(ci.id),
                            itemId: String(ci.id),
                            name: String(ci.name || ci.id),
                            icon: '📦',
                            qtyAvailable: q,
                            category: 'ITEM',
                            description: 'Item Koleksi / Inventori'
                        });
                    });
                }

                // 2. Dynamic catalog consumables / items
                if (ws.dynamicCatalog && Array.isArray(ws.dynamicCatalog.items)) {
                    ws.dynamicCatalog.items.forEach(di => {
                        const q = Math.max(0, parseInt(di && di.qty, 10) || 0);
                        if (!di || !di.id || q <= 0) return;
                        list.push({
                            uid: `dyn:${di.id}`,
                            nativeKind: 'dynamic',
                            nativeKey: String(di.id),
                            itemId: String(di.id),
                            name: String(di.name || di.id),
                            icon: di.icon || '✨',
                            rarity: di.rarity || 'RARE',
                            effectType: di.effectType || 'NONE',
                            effectValue: Number(di.effectValue) || 0,
                            activeDurationSec: Number(di.activeDurationSec) || 0,
                            cooldownSec: Number(di.cooldownSec) || 0,
                            qtyAvailable: q,
                            category: di.category || 'ITEM',
                            description: di.description || 'Item Katalog ALTA'
                        });
                    });
                }

                // 3. Potions
                const pots = c.potions || {};
                const potMeta = [
                    { key: 'hp', name: 'Potion HP', icon: '❤️', desc: 'Memulihkan HP di Menara' },
                    { key: 'mp', name: 'Potion MP', icon: '💧', desc: 'Memulihkan MP di Menara' },
                    { key: 'o2', name: 'Potion O2', icon: '🫧', desc: 'Perlindungan Zona Hampa Oksigen' },
                    { key: 'elixir', name: 'Elixir Pemurni', icon: '🧪', desc: 'Memulihkan HP & MP secara penuh' }
                ];
                potMeta.forEach(pm => {
                    const q = Math.max(0, parseInt(pots[pm.key], 10) || 0);
                    if (q > 0) {
                        list.push({
                            uid: `potion:${pm.key}`,
                            nativeKind: 'potion',
                            nativeKey: pm.key,
                            itemId: pm.key,
                            name: pm.name,
                            icon: pm.icon,
                            qtyAvailable: q,
                            category: 'POTION',
                            description: pm.desc
                        });
                    }
                });

                // 4. Scrolls
                if (c.consumables && typeof c.consumables === 'object') {
                    EXCLUSIVE_SCROLL_CATALOG.forEach(sc => {
                        const q = Math.max(0, parseInt(c.consumables[sc.id], 10) || 0);
                        if (q > 0) {
                            list.push({
                                uid: `scroll:${sc.id}`,
                                nativeKind: 'scroll',
                                nativeKey: sc.id,
                                itemId: sc.id,
                                name: sc.name,
                                icon: sc.icon || '📜',
                                qtyAvailable: q,
                                category: 'ITEM',
                                description: sc.desc || 'Gulungan Eksklusif'
                            });
                        }
                    });
                }

                // 5. Materials & Sealed Artifacts
                const mats = c.materials || {};
                const matMeta = [
                    { key: 'elemShards', name: 'Serpihan Elemen Murni', icon: '💎', desc: 'Ubah elemen bawaan secara instan' },
                    { key: 'appraisalLock', name: 'Katalis Kunci Appraisal', icon: '🔑', desc: 'Mengunci kategori stat Appraisal' }
                ];
                matMeta.forEach(mm => {
                    const q = Math.max(0, parseInt(mats[mm.key], 10) || 0);
                    if (q > 0) {
                        list.push({
                            uid: `mat:${mm.key}`,
                            nativeKind: 'material',
                            nativeKey: mm.key,
                            itemId: mm.key,
                            name: mm.name,
                            icon: mm.icon,
                            qtyAvailable: q,
                            category: 'ITEM',
                            description: mm.desc
                        });
                    }
                });

                const sealedCount = Math.max(0, parseInt(c.sealed, 10) || 0);
                if (sealedCount > 0) {
                    list.push({
                        uid: 'sealed:sealed',
                        nativeKind: 'sealed',
                        nativeKey: 'sealed',
                        itemId: 'sealed',
                        name: 'Artefak Tersegel',
                        icon: '📦',
                        qtyAvailable: sealedCount,
                        category: 'ITEM',
                        description: 'Artefak misterius siap appraisal'
                    });
                }

                // 6. Equipment (exclude currently equipped slots for safety, or mark clearly)
                if (Array.isArray(c.items)) {
                    c.items.forEach(eqId => {
                        const isEquipped = c.equip && (c.equip.weapon === eqId || c.equip.artifact === eqId);
                        if (isEquipped) return; // Require unequipping first before selling on marketplace
                        const cat = ITEM_CATALOG.find(it => it.id === eqId);
                        if (!cat) return;
                        list.push({
                            uid: `equip:${cat.id}`,
                            nativeKind: 'equip',
                            nativeKey: cat.id,
                            itemId: cat.id,
                            name: cat.name,
                            icon: cat.slot === 'weapon' ? '⚔️' : '🧿',
                            qtyAvailable: 1,
                            category: 'ITEM',
                            description: cat.desc || 'Perlengkapan ALTA'
                        });
                    });
                }

                return list;
            }

            function escrowRemoveItemForListing(sellEntry) {
                const ws = getWorldState();
                if (!ws || !ws.player || !sellEntry) return { ok: false, message: 'Item tidak valid.' };
                const c = ws.player;
                const kind = sellEntry.nativeKind;
                const key = sellEntry.nativeKey;

                if (kind === 'potion') {
                    const cur = Math.max(0, parseInt(c.potions && c.potions[key], 10) || 0);
                    if (cur < 1) return { ok: false, message: 'Stok potion tidak cukup.' };
                    c.potions[key] = cur - 1;
                    return { ok: true };
                }
                if (kind === 'scroll') {
                    const cur = Math.max(0, parseInt(c.consumables && c.consumables[key], 10) || 0);
                    if (cur < 1) return { ok: false, message: 'Stok gulungan tidak cukup.' };
                    if (cur - 1 <= 0) delete c.consumables[key];
                    else c.consumables[key] = cur - 1;
                    return { ok: true };
                }
                if (kind === 'material') {
                    const cur = Math.max(0, parseInt(c.materials && c.materials[key], 10) || 0);
                    if (cur < 1) return { ok: false, message: 'Stok material tidak cukup.' };
                    c.materials[key] = cur - 1;
                    return { ok: true };
                }
                if (kind === 'sealed') {
                    const cur = Math.max(0, parseInt(c.sealed, 10) || 0);
                    if (cur < 1) return { ok: false, message: 'Stok artefak tersegel kosong.' };
                    c.sealed = cur - 1;
                    return { ok: true };
                }
                if (kind === 'equip') {
                    if (!Array.isArray(c.items) || !c.items.includes(key)) {
                        return { ok: false, message: 'Item perlengkapan tidak ditemukan.' };
                    }
                    if (c.equip && (c.equip.weapon === key || c.equip.artifact === key)) {
                        return { ok: false, message: 'Lepas perlengkapan terlebih dahulu sebelum dijual.' };
                    }
                    c.items = c.items.filter(id => id !== key);
                    if (c.fused && c.fused[key]) delete c.fused[key];
                    if (c.aetherMutations && c.aetherMutations[key]) delete c.aetherMutations[key];
                    if (Array.isArray(c.buildPresets)) {
                        c.buildPresets = c.buildPresets.map(pr => (pr && typeof pr === 'object') ? {
                            ...pr,
                            weapon: pr.weapon === key ? null : pr.weapon,
                            artifact: pr.artifact === key ? null : pr.artifact
                        } : pr);
                    }
                    return { ok: true };
                }
                if (kind === 'dynamic') {
                    if (!ws.dynamicCatalog || !Array.isArray(ws.dynamicCatalog.items)) {
                        return { ok: false, message: 'Item katalog tidak ditemukan.' };
                    }
                    const idx = ws.dynamicCatalog.items.findIndex(x => x && String(x.id) === String(key));
                    if (idx < 0) return { ok: false, message: 'Item katalog tidak ditemukan.' };
                    const cur = Math.max(0, parseInt(ws.dynamicCatalog.items[idx].qty, 10) || 0);
                    if (cur < 1) return { ok: false, message: 'Stok item habis.' };
                    if (cur - 1 <= 0) ws.dynamicCatalog.items.splice(idx, 1);
                    else ws.dynamicCatalog.items[idx].qty = cur - 1;
                    return { ok: true };
                }
                if (kind === 'custom') {
                    if (!Array.isArray(c.customInventory)) return { ok: false, message: 'Item tidak ditemukan.' };
                    const idx = c.customInventory.findIndex(x => x && String(x.id) === String(key));
                    if (idx < 0) return { ok: false, message: 'Item tidak ditemukan.' };
                    const cur = Math.max(0, parseInt(c.customInventory[idx].qty, 10) || 0);
                    if (cur < 1) return { ok: false, message: 'Stok item habis.' };
                    if (cur - 1 <= 0) c.customInventory.splice(idx, 1);
                    else c.customInventory[idx].qty = cur - 1;
                    return { ok: true };
                }
                return { ok: false, message: 'Jenis item tidak didukung.' };
            }

            // ---------- FEATURE LOGIC ----------

            // INBOX AUTO-CLAIM (1:1 Strict Conservation)
            async function syncAndClaimInbox(showSummaryToast) {
                if (state.inboxSyncing) return { claimedCount: 0, claimedGold: 0 };
                const snap = getPlayerSnapshot();
                if (!snap.ready || snap.locked) return { claimedCount: 0, claimedGold: 0 };

                state.inboxSyncing = true;
                let claimedCount = 0;
                let claimedGold = 0;
                let capBlocked = false;

                try {
                    const prefix = `inbox:${snap.accountId}:`;
                    const keys = await kvList(prefix);
                    if (keys.length === 0) {
                        state.inboxEntries = [];
                        return { claimedCount: 0, claimedGold: 0 };
                    }
                    const items = await kvGetMany(keys, 4);
                    const remaining = [];

                    for (let i = 0; i < items.length; i++) {
                        const rec = items[i];
                        const val = rec && rec.value;
                        if (!val || typeof val !== 'object') {
                            // Clean orphan null key if needed
                            continue;
                        }
                        const txId = String(val.txId || rec.key.slice(prefix.length));
                        const toId = normalizeAccountId(val.toId || snap.accountId);
                        const amount = Math.floor(Number(val.amount) || 0);

                        if (toId !== snap.accountId || !Number.isSafeInteger(amount) || amount <= 0) {
                            continue;
                        }
                        if (isTxClaimed(snap.accountId, txId)) {
                            // Already claimed safely in local ledger; delete stale KV key
                            try { await kvDelete(rec.key); } catch (e) {}
                            continue;
                        }

                        // Delete KV inbox entry first to guarantee atomic single consumption before crediting
                        try {
                            await kvDelete(rec.key);
                        } catch (delErr) {
                            remaining.push({ key: rec.key, ...val });
                            continue;
                        }

                        const creditRes = await creditGoldExact(amount, `Inbox (${val.kind || 'TRANSFER'} • ${txId})`);
                        if (!creditRes.ok) {
                            // Restore inbox entry if Gold cap prevented claim
                            try { await kvSet(rec.key, val); } catch (e) {}
                            remaining.push({ key: rec.key, ...val });
                            if (creditRes.capFull) {
                                capBlocked = true;
                                safeToast(creditRes.message, true);
                            }
                            continue;
                        }

                        markTxClaimed(snap.accountId, txId);
                        await sealAndSaveStrict('gold', `Klaim Inbox ${txId}`);
                        claimedCount += 1;
                        claimedGold += amount;
                        const desc = val.kind === 'MARKET_SALE'
                            ? `+${formatNumber(amount)} Gold hasil penjualan "${val.itemName || 'Item'}" ke ${val.fromName || val.fromId}`
                            : `+${formatNumber(amount)} Gold dikirim oleh ${val.fromName || val.fromId}`;
                        state.recentTxNotes.unshift({ text: desc, at: Date.now() });
                        if (state.recentTxNotes.length > 12) state.recentTxNotes.length = 12;
                        safeLog(`[SOSIAL] ${desc}`);
                    }

                    state.inboxEntries = remaining;
                    if (claimedCount > 0) {
                        safeSfx('unlock');
                        safeToast(`🪙 Klaim otomatis berhasil: +${formatNumber(claimedGold)} Gold!`);
                        updateBadgeIndicators();
                        const activeRoomKey = getActiveChatRoomKey();
                        const keepChatDom = Boolean(activeRoomKey && hasMountedChatShell(getChatShellKey(activeRoomKey))) || isSocialPortalInputBusy();
                        if (state.modalOpen && !keepChatDom) renderPortalBody();
                    } else if (showSummaryToast && !capBlocked) {
                        safeToast('Tidak ada Gold baru di inbox.');
                    }
                    return { claimedCount, claimedGold };
                } catch (e) {
                    return { claimedCount, claimedGold, error: e && e.message };
                } finally {
                    state.inboxSyncing = false;
                }
            }

            function applyAdminGiftToPlayer(doc) {
                const ws = getWorldState();
                if (!ws || !ws.player || !doc) return { ok: false, parts: [], needsServerGoldSync: false };
                const br = getHostBridge() || {};
                const c = ws.player;
                const parts = [];
                let needsServerGoldSync = false;

                const goldAmt = Math.max(0, Math.floor(Number(doc.gold) || 0));
                if (goldAmt > 0) {
                    // Gold 1:1 dikreditkan dari Brankas Server Admin; jangan cetak lokal agar anti-cheat 1:1 tetap utuh
                    needsServerGoldSync = true;
                    parts.push(`🪙 +${formatNumber(goldAmt)} Gold ALTA (Dari Brankas Server)`);
                }

                const ensureMats = () => {
                    if (!c.materials || typeof c.materials !== 'object') {
                        c.materials = { elemShards: 0, appraisalLock: 0 };
                    }
                };

                const giftEntries = [];
                if (Array.isArray(doc.items) && doc.items.length > 0) {
                    doc.items.forEach(entry => {
                        if (entry && String(entry.itemId || entry.itemCode || entry.id || '').trim()) {
                            giftEntries.push(entry);
                        }
                    });
                } else {
                    const legacyId = String(doc.itemId || doc.itemCode || '').trim();
                    if (legacyId && legacyId.toUpperCase() !== 'NONE') {
                        giftEntries.push({
                            itemId: legacyId,
                            itemName: doc.itemName || legacyId,
                            itemIcon: doc.itemIcon || '📦',
                            itemCategory: doc.itemCategory || 'ITEM',
                            itemRarity: doc.itemRarity || 'RARE',
                            effectType: doc.effectType || 'NONE',
                            effectValue: Number(doc.effectValue) || 0,
                            activeDurationSec: Number(doc.activeDurationSec) || 0,
                            cooldownSec: Number(doc.cooldownSec) || 0,
                            itemDescription: doc.itemDescription || '',
                            qty: Math.max(1, Math.floor(Number(doc.itemQty) || 1))
                        });
                    }
                }

                for (let gi = 0; gi < giftEntries.length; gi++) {
                    const entry = giftEntries[gi];
                    const rawItemId = String(entry.itemId || entry.itemCode || entry.id || '').trim();
                    const itemQty = Math.max(1, Math.floor(Number(entry.qty || entry.itemQty) || 1));
                    if (!rawItemId || rawItemId.toUpperCase() === 'NONE') continue;
                    const upId = rawItemId.toUpperCase();
                    const entryName = String(entry.itemName || entry.name || rawItemId);
                    const entryIcon = String(entry.itemIcon || entry.icon || '📦');

                    if (upId === 'POIN_WARISAN') {
                        c.legacyMarks = Math.max(0, (parseInt(c.legacyMarks, 10) || 0) + itemQty);
                        parts.push(`👑 +${formatNumber(itemQty)} Poin Warisan`);
                    } else if (upId === 'SP_POINT') {
                        c.sp = Math.max(0, (parseInt(c.sp, 10) || 0) + itemQty);
                        parts.push(`✨ +${formatNumber(itemQty)} Stat Point (SP)`);
                    } else if (upId === 'EXP_POINT') {
                        if (typeof br.grantExp === 'function') br.grantExp(c, itemQty);
                        else c.exp = Math.max(0, (Number(c.exp) || 0) + itemQty);
                        parts.push(`📈 +${formatNumber(itemQty)} EXP`);
                    } else if (upId === 'O2_TURNS') {
                        c.o2Turns = Math.min(999, Math.max(0, (parseInt(c.o2Turns, 10) || 0) + itemQty));
                        parts.push(`🫧 +${formatNumber(itemQty)} Turn Oksigen Menara`);
                    } else if (upId === 'SCROLL_PETIR' || upId === 'SCROLL_BADAI_PETIR') {
                        if (!c.consumables || typeof c.consumables !== 'object') c.consumables = {};
                        c.consumables.scroll_badai_petir = Math.min(99, Math.max(0, parseInt(c.consumables.scroll_badai_petir, 10) || 0) + itemQty);
                        parts.push(`📜 +${itemQty}x Sihir Scroll - Badai Petir`);
                    } else if (upId === 'COSMETIC_AURORA' || upId === 'COSMETIC_ABYSS') {
                        const cosId = upId === 'COSMETIC_AURORA' ? 'cosmetic_aurora' : 'cosmetic_abyss';
                        const cosLabel = cosId === 'cosmetic_aurora' ? '🌌 Aura Bingkai Aurora' : '🕳️ Aura Bingkai Abyss';
                        if (!Array.isArray(c.legacyOwned)) c.legacyOwned = [];
                        if (!c.legacyOwned.includes(cosId)) c.legacyOwned.push(cosId);
                        if (!c.activeCosmetic) c.activeCosmetic = cosId;
                        parts.push(cosLabel);
                    } else if (upId === 'SEALED') {
                        c.sealed = Math.max(0, (parseInt(c.sealed, 10) || 0) + itemQty);
                        parts.push(`📦 Artefak Tersegel ×${itemQty}`);
                    } else if (['ELEMSHARDS', 'APPRAISALLOCK'].includes(upId)) {
                        ensureMats();
                        const matKeyMap = {
                            ELEMSHARDS: ['elemShards', '💎 Serpihan Elemen Murni', 999],
                            APPRAISALLOCK: ['appraisalLock', '🔑 Katalis Kunci Appraisal', 99]
                        };
                        const [mKey, mLabel, mCap] = matKeyMap[upId];
                        c.materials[mKey] = Math.min(mCap, Math.max(0, parseInt(c.materials[mKey], 10) || 0) + itemQty);
                        parts.push(`${mLabel} ×${itemQty}`);
                    } else if (upId.startsWith('TITLE:')) {
                        const tId = rawItemId.slice(6).trim().toLowerCase();
                        const titlesPool = Array.isArray(br.TITLE_CATALOG) ? br.TITLE_CATALOG : [];
                        const tObj = titlesPool.find(x => String(x.id).toLowerCase() === tId);
                        if (tObj) {
                            if (!Array.isArray(c.titles)) c.titles = [];
                            if (!c.titles.includes(tObj.id)) c.titles.push(tObj.id);
                            parts.push(`🏆 Gelar: ${tObj.name}`);
                        }
                    } else if (upId.startsWith('BUFF:')) {
                        const rawBuffKey = rawItemId.slice(5).trim();
                        if (!Array.isArray(ws.adminBuffs)) ws.adminBuffs = [];
                        const baseDur = Math.max(60, Number(entry.activeDurationSec) || 600);
                        const durTotal = baseDur * itemQty;
                        const nowB = Date.now();
                        const gftBuffId = 'GFTBUF_' + nowB.toString(36).toUpperCase() + '_' + gi + '_' + Math.random().toString(36).slice(2, 5).toUpperCase();
                        ws.adminBuffs.push({
                            buffId: gftBuffId,
                            buffType: rawBuffKey.toUpperCase(),
                            buffLabel: entryName.replace(/^Buff:\s*/i, ''),
                            icon: entryIcon || '⚡',
                            title: entryName.replace(/^Buff:\s*/i, ''),
                            value: Math.max(1, Number(entry.effectValue) || 100),
                            durationSec: durTotal,
                            targetId: String(doc.targetId || 'ALL').toUpperCase(),
                            createdAt: nowB,
                            expiresAt: nowB + (durTotal * 1000)
                        });
                        parts.push(`${entryIcon} ${entryName} (${Math.round(durTotal / 60)}m)`);
                    } else if (upId.startsWith('PRESET:') || upId.startsWith('BOSS:') || upId.startsWith('JOB:')) {
                        let skObj = null;
                        if (upId.startsWith('PRESET:')) {
                            const pName = rawItemId.slice(7).trim();
                            const pool = Array.isArray(br.PRESET_SKILLS) ? br.PRESET_SKILLS : [];
                            skObj = pool.find(p => p.name.toLowerCase() === pName.toLowerCase()) || null;
                        } else if (upId.startsWith('BOSS:')) {
                            const flNum = parseInt(rawItemId.slice(5).replace(/[^0-9]/g, ''), 10) || 0;
                            const pool = Array.isArray(br.BOSS_AWAKENED_SKILLS) ? br.BOSS_AWAKENED_SKILLS : [];
                            skObj = pool.find(b => b.floor === flNum) || null;
                        } else if (upId.startsWith('JOB:')) {
                            const jName = rawItemId.slice(4).trim();
                            const map = (br.JOB_SKILLS && typeof br.JOB_SKILLS === 'object') ? br.JOB_SKILLS : {};
                            const foundKey = Object.keys(map).find(k => k.toLowerCase() === jName.toLowerCase());
                            if (foundKey) {
                                const js = map[foundKey];
                                skObj = {
                                    name: js.name,
                                    tier: `Job ${foundKey}`,
                                    type: 'Aktif',
                                    effectKind: 'dmg_phys',
                                    mp: js.mp || 45,
                                    cdSec: js.cd || 3,
                                    desc: `Skill eksklusif Job ${foundKey}: ${js.name}`
                                };
                            }
                        }
                        if (skObj) {
                            if (!Array.isArray(c.skills)) c.skills = [];
                            const already = c.skills.some(s => s && (String(s.catalogId || '').toLowerCase() === rawItemId.toLowerCase() || s.name === skObj.name));
                            if (!already) {
                                c.skills.push({
                                    id: Date.now() + gi + Math.floor(Math.random() * 100000),
                                    catalogId: rawItemId,
                                    name: skObj.name,
                                    icon: entryIcon || '⚡',
                                    tier: skObj.tier || 'Skill',
                                    type: skObj.type || 'Aktif',
                                    effectKind: skObj.effectKind || 'dmg_phys',
                                    mp: skObj.type === 'Aktif' ? (Number(skObj.mp) || 20) : 0,
                                    cdSec: Number(skObj.cdSec) || 0,
                                    passiveStat: skObj.passiveStat || 'atk',
                                    passiveVal: Number(skObj.passiveVal) || 5,
                                    desc: skObj.desc || entry.itemDescription || `Skill Hadiah Admin: ${skObj.name}`
                                });
                                parts.push(`${entryIcon} Skill ${skObj.name}`);
                            } else {
                                if (!Array.isArray(c.customInventory)) c.customInventory = [];
                                const ex = c.customInventory.find(x => x && String(x.id).toLowerCase() === rawItemId.toLowerCase());
                                if (ex) ex.qty = Math.min(999999, (parseInt(ex.qty, 10) || 0) + itemQty);
                                else c.customInventory.push({ id: rawItemId, name: `${skObj.name} (Scroll Skill)`, qty: itemQty });
                                parts.push(`${entryIcon} ${skObj.name} ×${itemQty}`);
                            }
                        }
                    } else {
                        const skillList = (typeof globalScope.ALTA_KV_CATALOG !== 'undefined' && typeof globalScope.ALTA_KV_CATALOG.getSkills === 'function')
                            ? globalScope.ALTA_KV_CATALOG.getSkills()
                            : (typeof globalScope.SKILL_CATALOG !== 'undefined' && Array.isArray(globalScope.SKILL_CATALOG) ? globalScope.SKILL_CATALOG : []);
                        const skMatch = skillList.find(sk => String(sk.id || '').toLowerCase() === rawItemId.toLowerCase());
                        const isSkillCat = String(entry.itemCategory || '').toUpperCase() === 'SKILL' || Boolean(skMatch);

                        if (isSkillCat) {
                            if (!Array.isArray(c.skills)) c.skills = [];
                            const targetName = (skMatch && skMatch.name) || entryName;
                            const alreadyOwned = skMatch && typeof br.hasCatalogSkill === 'function'
                                ? br.hasCatalogSkill(c, skMatch)
                                : c.skills.some(s => s && (String(s.catalogId || '').toLowerCase() === rawItemId.toLowerCase() || s.name === targetName));
                            if (!alreadyOwned) {
                                if (skMatch && typeof br.addCatalogSkill === 'function') {
                                    br.addCatalogSkill(c, skMatch);
                                } else {
                                    c.skills.push({
                                        id: Date.now() + gi + Math.floor(Math.random() * 100000),
                                        catalogId: rawItemId,
                                        name: String(targetName),
                                        icon: entryIcon || '⚡',
                                        tier: 'Admin Gift',
                                        type: String(entry.effectType || '').toLowerCase() === 'passive' ? 'Pasif' : 'Aktif',
                                        effectKind: String(entry.effectType || 'dmg_phys'),
                                        mp: 12,
                                        desc: entry.itemDescription || 'Skill Hadiah Admin ALTA'
                                    });
                                }
                                parts.push(`${entryIcon || '⚡'} Skill ${targetName}`);
                            } else {
                                if (!Array.isArray(c.customInventory)) c.customInventory = [];
                                const ex = c.customInventory.find(x => x && String(x.id).toLowerCase() === rawItemId.toLowerCase());
                                if (ex) ex.qty = Math.min(999999, (parseInt(ex.qty, 10) || 0) + itemQty);
                                else c.customInventory.push({ id: rawItemId, name: `${targetName} (Scroll Skill)`, qty: itemQty });
                                parts.push(`${entryIcon || '⚡'} ${targetName} ×${itemQty}`);
                            }
                        } else {
                            const grantRes = grantItemToPlayer({
                                itemId: rawItemId,
                                id: rawItemId,
                                name: entryName,
                                icon: entryIcon,
                                category: entry.itemCategory || 'ITEM',
                                rarity: entry.itemRarity || 'RARE',
                                effectType: entry.effectType || 'NONE',
                                effectValue: Number(entry.effectValue) || 0,
                                activeDurationSec: Number(entry.activeDurationSec) || 0,
                                cooldownSec: Number(entry.cooldownSec) || 0,
                                description: entry.itemDescription || ''
                            }, itemQty);
                            parts.push(`${entryIcon} ${(grantRes && grantRes.label) ? grantRes.label : (entryName + ' ×' + itemQty)}`);
                        }
                    }
                }

                return { ok: parts.length > 0, parts, needsServerGoldSync };
            }

            function applyInstantAssistAction(doc) {
                const ws = getWorldState();
                if (!ws || !ws.player || !doc) return { ok: false, summary: '' };
                const c = ws.player;
                const action = String(doc.action || '').toUpperCase();
                const st = typeof globalScope.computeStats === 'function' ? globalScope.computeStats(c) : { maxHp: 100, maxMp: 50 };

                if (action === 'FULL_HEAL') {
                    c.hp = st.maxHp;
                    c.mp = st.maxMp;
                    c.debuffs = [];
                    c.exhausted = false;
                    if (typeof globalScope.wasDungeonSealed !== 'undefined') globalScope.wasDungeonSealed = false;
                    return {
                        ok: true,
                        icon: doc.icon || '💖',
                        title: 'Full Heal dari Admin ALTA!',
                        message: 'Admin ALTA memulihkan seluruh kondisimu secara instan di tengah petualangan!',
                        highlights: [
                            `❤️ HP penuh 100% (${formatNumber(st.maxHp)}/${formatNumber(st.maxHp)})`,
                            `💧 MP penuh 100% (${formatNumber(st.maxMp)}/${formatNumber(st.maxMp)})`,
                            '✨ Semua debuff & kelelahan dihapus'
                        ]
                    };
                }
                if (action === 'FULL_ENERGY') {
                    c.hp = st.maxHp;
                    c.mp = st.maxMp;
                    c.debuffs = [];
                    c.exhausted = false;
                    c.o2Turns = Math.max(parseInt(c.o2Turns, 10) || 0, 5);
                    if (ws.bantuan && typeof ws.bantuan === 'object') ws.bantuan.cooldowns = {};
                    if (ws.batuan && typeof ws.batuan === 'object') ws.batuan.cooldowns = {};
                    if (ws.activeBattle && typeof ws.activeBattle === 'object') ws.activeBattle.skillCds = {};
                    if (typeof globalScope.wasDungeonSealed !== 'undefined') globalScope.wasDungeonSealed = false;
                    return {
                        ok: true,
                        icon: doc.icon || '⚡',
                        title: 'Energi Menara Dipulihkan Penuh!',
                        message: 'Seluruh energi bertarung, cadangan oksigen, dan cooldown bantuan/skill telah di-reset oleh Admin.',
                        highlights: [
                            '❤️ HP & 💧 MP 100% Penuh',
                            '🫧 Cadangan O2 aktif & Kelelahan dihapus',
                            '❄️ Semua Cooldown Skill & Bantuan di-reset'
                        ]
                    };
                }
                if (action === 'INSTANT_REVIVE') {
                    c.hp = st.maxHp;
                    c.mp = st.maxMp;
                    c.debuffs = [];
                    c.exhausted = false;
                    if (typeof globalScope.wasDungeonSealed !== 'undefined') globalScope.wasDungeonSealed = false;
                    return {
                        ok: true,
                        icon: doc.icon || '👼',
                        title: 'Karakter Dibangkitkan (Instant Revive)!',
                        message: 'Admin ALTA mengangkat kembali karaktermu dengan vitalitas sempurna dan membuka segel Menara.',
                        highlights: [
                            '👼 Kebangkitan Penuh — Segel Menara terbuka',
                            `❤️ HP ${formatNumber(st.maxHp)} & 💧 MP ${formatNumber(st.maxMp)} Penuh`,
                            '🛡️ Status Kelelahan & Debuff dibersihkan'
                        ]
                    };
                }
                return { ok: false, summary: '' };
            }

            function normalizeTimedAdminBuffEntry(doc, keyFallback) {
                if (!doc || typeof doc !== 'object') return null;
                if (doc.kind === 'INSTANT') return null;
                if (doc.active === false) return null;
                const expiresAt = Number(doc.expiresAt) || 0;
                if (expiresAt <= Date.now()) return null;
                const buffId = String(doc.buffId || keyFallback || '').trim();
                const buffType = String(doc.buffType || '').trim().toUpperCase();
                if (!buffId || !buffType) return null;
                return {
                    buffId,
                    buffType,
                    buffLabel: String(doc.buffLabel || doc.title || buffType),
                    icon: String(doc.icon || '⚡'),
                    title: String(doc.title || doc.buffLabel || buffType),
                    value: Math.max(0, Number(doc.value) || 0),
                    durationSec: Math.max(0, Number(doc.durationSec) || 0),
                    targetId: String(doc.targetId || 'ALL').toUpperCase(),
                    createdAt: Number(doc.createdAt) || Date.now(),
                    expiresAt
                };
            }

            async function syncAdminGiftsAndBuffs(opts = {}) {
                const force = Boolean(opts && opts.force);
                if (state.adminSyncing) return { gifts: 0, buffsUpdated: false };
                const snap = getPlayerSnapshot();
                if (!snap.ready || snap.locked) return { gifts: 0, buffsUpdated: false };
                const nowMs = Date.now();
                if (!force && (nowMs - state.lastAdminSyncAt) < ADMIN_SYNC_MIN_GAP_MS) {
                    return { gifts: 0, buffsUpdated: false, skipped: true };
                }

                state.adminSyncing = true;
                state.lastAdminSyncAt = nowMs;
                let giftsClaimedNow = 0;
                let instantDoneNow = 0;
                let timedChanged = false;

                try {
                    const [ownGiftKeys, allGiftKeys, ownBuffKeys, allBuffKeys] = await Promise.all([
                        kvList(`gift:${snap.accountId}:`).catch(() => []),
                        kvList('gift:ALL:').catch(() => []),
                        kvList(`buff:${snap.accountId}:`).catch(() => []),
                        kvList('buff:ALL:').catch(() => [])
                    ]);

                    const allGiftListKeys = Array.from(new Set([...ownGiftKeys, ...allGiftKeys]));
                    const allBuffListKeys = Array.from(new Set([...ownBuffKeys, ...allBuffKeys]));

                    const [giftRecords, buffRecords] = await Promise.all([
                        allGiftListKeys.length ? kvGetMany(allGiftListKeys, 4) : Promise.resolve([]),
                        allBuffListKeys.length ? kvGetMany(allBuffListKeys, 4) : Promise.resolve([])
                    ]);

                    let needsServerGoldSync = false;
                    const claimedGiftsSet = readScopedLedgerSet(ADMIN_GIFT_CLAIMED_STORAGE_PREFIX, 'claimedGiftIds', snap.accountId);
                    for (let i = 0; i < giftRecords.length; i++) {
                        const rec = giftRecords[i];
                        const val = rec && rec.value;
                        if (!val || typeof val !== 'object') continue;
                        const isAll = String(val.targetId || '').toUpperCase() === 'ALL' || rec.key.startsWith('gift:ALL:');
                        const giftId = String(val.giftId || rec.key.split(':').slice(2).join(':')).trim();
                        if (!giftId) continue;
                        if (claimedGiftsSet.has(giftId)) continue;
                        if (!isAll && val.claimed === true) {
                            markScopedLedgerId(ADMIN_GIFT_CLAIMED_STORAGE_PREFIX, 'claimedGiftIds', snap.accountId, giftId);
                            claimedGiftsSet.add(giftId);
                            continue;
                        }

                        const applied = applyAdminGiftToPlayer(val);
                        if (!applied.ok) continue;
                        if (applied.needsServerGoldSync) needsServerGoldSync = true;

                        markScopedLedgerId(ADMIN_GIFT_CLAIMED_STORAGE_PREFIX, 'claimedGiftIds', snap.accountId, giftId);
                        claimedGiftsSet.add(giftId);
                        giftsClaimedNow += 1;

                        try {
                            if (isAll) {
                                await kvSet(`giftclaim:${giftId}:${snap.accountId}`, {
                                    giftId,
                                    accountId: snap.accountId,
                                    playerName: snap.name || 'Petualang',
                                    claimedAt: Date.now()
                                });
                            } else {
                                await kvSet(rec.key, {
                                    ...val,
                                    claimed: true,
                                    claimedAt: Date.now(),
                                    claimedBy: snap.accountId,
                                    updatedAt: Date.now()
                                });
                            }
                        } catch (e) {}

                        safeLog(`[HADIAH ADMIN] ${val.title || 'Hadiah Admin'}: ${applied.parts.join(', ')}`);
                        if (typeof globalScope.showAdminBigNotify === 'function') {
                            globalScope.showAdminBigNotify({
                                badge: '🎁 HADIAH DARI ADMIN ALTA',
                                icon: '🎁',
                                title: val.title || 'Hadiah Spesial dari Admin!',
                                message: val.message || 'Hadiah telah langsung masuk ke akunmu.',
                                highlights: applied.parts,
                                tone: 'gold'
                            });
                        }
                    }

                    if (needsServerGoldSync) {
                        try {
                            const srvPlayer = await kvGet(`player:${snap.accountId}`);
                            const wsNow = getWorldState();
                            if (srvPlayer && typeof srvPlayer === 'object' && wsNow && wsNow.player) {
                                const srvGold = Math.max(0, Math.floor(Number(srvPlayer.gold !== undefined ? srvPlayer.gold : (srvPlayer.saveData && srvPlayer.saveData.player ? srvPlayer.saveData.player.gold : 0)) || 0));
                                wsNow.player.gold = srvGold;
                            }
                        } catch (e) {}
                    }

                    const claimedBuffActs = readScopedLedgerSet(ADMIN_BUFF_ACT_STORAGE_PREFIX, 'claimedBuffActionIds', snap.accountId);
                    const notifiedBuffs = readScopedLedgerSet(ADMIN_BUFF_NOTIF_STORAGE_PREFIX, 'notifiedAdminBuffIds', snap.accountId);
                    const activeTimedMap = new Map();

                    for (let i = 0; i < buffRecords.length; i++) {
                        const rec = buffRecords[i];
                        const val = rec && rec.value;
                        if (!val || typeof val !== 'object') continue;
                        const isAll = String(val.targetId || '').toUpperCase() === 'ALL' || rec.key.startsWith('buff:ALL:');
                        const buffId = String(val.buffId || rec.key.split(':').slice(2).join(':')).trim();
                        if (!buffId) continue;

                        if (val.kind === 'INSTANT') {
                            if (claimedBuffActs.has(buffId)) continue;
                            if (!isAll && val.executed === true) {
                                markScopedLedgerId(ADMIN_BUFF_ACT_STORAGE_PREFIX, 'claimedBuffActionIds', snap.accountId, buffId);
                                claimedBuffActs.add(buffId);
                                continue;
                            }
                            const res = applyInstantAssistAction(val);
                            if (!res.ok) continue;
                            markScopedLedgerId(ADMIN_BUFF_ACT_STORAGE_PREFIX, 'claimedBuffActionIds', snap.accountId, buffId);
                            claimedBuffActs.add(buffId);
                            instantDoneNow += 1;

                            if (!isAll) {
                                try {
                                    await kvSet(rec.key, {
                                        ...val,
                                        executed: true,
                                        executedAt: Date.now(),
                                        executedBy: snap.accountId,
                                        updatedAt: Date.now()
                                    });
                                } catch (e) {}
                            }

                            safeLog(`[BANTUAN ADMIN] ${res.title}`);
                            if (typeof globalScope.showAdminBigNotify === 'function') {
                                globalScope.showAdminBigNotify({
                                    badge: '⚡ BANTUAN INSTAN ADMIN ALTA',
                                    icon: res.icon,
                                    title: res.title,
                                    message: res.message,
                                    highlights: res.highlights,
                                    tone: 'emerald'
                                });
                            }
                        } else {
                            const normalized = normalizeTimedAdminBuffEntry(val, buffId);
                            if (normalized) {
                                activeTimedMap.set(normalized.buffId, normalized);
                            }
                        }
                    }

                    const nextTimedList = Array.from(activeTimedMap.values())
                        .sort((a, b) => a.createdAt - b.createdAt);

                    const ws = getWorldState();
                    if (ws) {
                        const prevList = Array.isArray(ws.adminBuffs) ? ws.adminBuffs : [];
                        const nowMergeMs = Date.now();
                        prevList.forEach(gb => {
                            if (gb && String(gb.buffId || '').startsWith('GFTBUF_') && gb.active !== false && Number(gb.expiresAt) > nowMergeMs) {
                                if (!activeTimedMap.has(gb.buffId)) {
                                    activeTimedMap.set(gb.buffId, gb);
                                }
                            }
                        });
                        const mergedTimedList = Array.from(activeTimedMap.values())
                            .sort((a, b) => a.createdAt - b.createdAt);
                        const prevSig = prevList
                            .filter(x => x && Number(x.expiresAt) > nowMergeMs)
                            .map(x => `${x.buffId}:${x.buffType}:${x.value}:${x.expiresAt}`)
                            .sort()
                            .join('|');
                        const nextSig = mergedTimedList
                            .map(x => `${x.buffId}:${x.buffType}:${x.value}:${x.expiresAt}`)
                            .sort()
                            .join('|');

                        if (prevSig !== nextSig || prevList.length !== mergedTimedList.length) {
                            ws.adminBuffs = mergedTimedList;
                            timedChanged = true;
                        }

                        nextTimedList.forEach(nb => {
                            if (!notifiedBuffs.has(nb.buffId)) {
                                markScopedLedgerId(ADMIN_BUFF_NOTIF_STORAGE_PREFIX, 'notifiedAdminBuffIds', snap.accountId, nb.buffId);
                                notifiedBuffs.add(nb.buffId);
                                const remSec = Math.max(1, Math.ceil((nb.expiresAt - Date.now()) / 1000));
                                const remText = typeof globalScope.formatAdminBuffRemaining === 'function'
                                    ? globalScope.formatAdminBuffRemaining(remSec)
                                    : `${remSec} dtk`;
                                const effText = nb.buffType === 'INVULNERABLE'
                                    ? 'Kebal 100% Damage & Debuff'
                                    : `+${nb.value}% ${nb.buffLabel}`;
                                safeLog(`[BUFF ADMIN] ${nb.title} (${effText}, Durasi ${remText})`);
                                if (typeof globalScope.showAdminBigNotify === 'function') {
                                    globalScope.showAdminBigNotify({
                                        badge: '⚡ BUFF LIVE DARI ADMIN ALTA',
                                        icon: nb.icon || '⚡',
                                        title: nb.title || nb.buffLabel,
                                        message: 'Buff spesial dari Admin telah aktif secara real-time di karaktermu!',
                                        highlights: [
                                            `✨ Efek: ${effText}`,
                                            `⏱️ Sisa Durasi: ${remText}`
                                        ],
                                        tone: 'cyan'
                                    });
                                }
                            }
                        });
                    }

                    if (giftsClaimedNow > 0 || instantDoneNow > 0 || timedChanged) {
                        if (typeof globalScope.userTouchedState !== 'undefined') globalScope.userTouchedState = true;
                        try {
                            await sealAndSaveStrict(
                                giftsClaimedNow > 0 ? 'all' : 'state',
                                giftsClaimedNow > 0 ? 'Klaim Hadiah Admin' : 'Sinkronisasi Buff Admin'
                            );
                        } catch (e) {
                            if (typeof globalScope.saveState === 'function') globalScope.saveState();
                        }
                        if (giftsClaimedNow > 0 && typeof globalScope.ALTA_CLOUD_KEY !== 'undefined' && typeof globalScope.ALTA_CLOUD_KEY.markUrgent === 'function') {
                            globalScope.ALTA_CLOUD_KEY.markUrgent('admin_gift');
                        }
                        refreshGameViews();
                    }

                    return { gifts: giftsClaimedNow, instant: instantDoneNow, buffsUpdated: timedChanged };
                } catch (e) {
                    return { gifts: giftsClaimedNow, buffsUpdated: timedChanged, error: e && e.message };
                } finally {
                    state.adminSyncing = false;
                }
            }

            // A. TOKO TERBATAS
            async function loadLimitedShop() {
                const keys = await kvList('shop:item:');
                if (keys.length === 0) {
                    state.shopItems = [];
                    return;
                }
                const entries = await kvGetMany(keys, 5);
                state.shopItems = entries
                    .filter(e => e && e.value && typeof e.value === 'object')
                    .map(e => ({
                        key: e.key,
                        id: e.value.id || e.key.replace(/^shop:item:/, ''),
                        ...e.value
                    }))
                    .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
                if (typeof globalScope.ALTA_ECOSYSTEM !== 'undefined' && typeof globalScope.ALTA_ECOSYSTEM.fetchEconomyStatus === 'function') {
                    globalScope.ALTA_ECOSYSTEM.fetchEconomyStatus().catch(() => {});
                }
            }

            async function buyLimitedShopItem(itemKey) {
                if (state.busyAction) return;
                const snap = getPlayerSnapshot();
                if (!snap.ready) return safeToast('Save karakter belum siap.', true);
                if (snap.locked) return safeToast('Akun sedang terkunci.', true);
                const ws = getWorldState();
                const eco = globalScope.ALTA_ECOSYSTEM;
                if (!eco || typeof eco.buyFromOfficialShop !== 'function') {
                    return safeToast('Modul ekonomi belum siap.', true);
                }

                state.busyAction = true;
                renderPortalBody();
                try {
                    const latest = await kvGet(itemKey);
                    const itemId = (latest && latest.id) || String(itemKey || '').replace(/^shop:item:/, '');
                    if (!latest || typeof latest !== 'object' || !eco.isItemVisibleInShop(itemId, latest)) {
                        safeToast('Item tidak tersedia, sedang draft, atau stok habis.', true);
                        await loadLimitedShop();
                        return;
                    }
                    const ov = eco.getItemOverride(itemId);
                    const reqRank = (ov && ov.requiredRank) || latest.requiredRank || '';
                    if (!eco.meetsRankGate(reqRank, (ws && ws.player && ws.player.rankTier) || 'F', 'shop')) {
                        safeSfx('error');
                        safeToast(`🔒 Membutuhkan minimal Rank ${reqRank}!`, true);
                        return;
                    }
                    const price = eco.getCanonicalShopPrice(itemId, latest.price);
                    if (snap.gold < price) {
                        safeSfx('error');
                        safeToast(`Gold kurang! Butuh ${formatNumber(price)} Gold.`, true);
                        return;
                    }

                    // Transaksi Atomik via Worker (/api/economy/shop-buy) dengan txId idempotency
                    const buyRes = await eco.buyFromOfficialShop({
                        itemId,
                        quantity: 1,
                        fallbackPrice: price
                    });
                    if (!buyRes || !buyRes.ok) {
                        safeSfx('error');
                        safeToast((buyRes && buyRes.error) || 'Pembelian Toko gagal.', true);
                        await loadLimitedShop();
                        return;
                    }

                    const granted = grantItemToPlayer(latest, 1);
                    const totalCost = Math.max(0, Math.floor(Number(buyRes.data?.totalCost ?? price) || 0));
                    if (ws && ws.player && ws.player.stats && !buyRes.goldSpentUpdated) {
                        ws.player.stats.goldSpent = (ws.player.stats.goldSpent || 0) + totalCost;
                    }
                    await sealAndSaveStrict('shop', `Item Toko: ${latest.name || itemId}`);
                    if (globalScope.ALTA_CLOUD_KEY && typeof globalScope.ALTA_CLOUD_KEY.uploadSaveToKv === 'function') {
                        await globalScope.ALTA_CLOUD_KEY.uploadSaveToKv({ immediate: true, economyMutation: true }).catch(() => {});
                    }
                    if (typeof globalScope.ALTA_GDRIVE_SYNC !== 'undefined') globalScope.ALTA_GDRIVE_SYNC.notifyMilestone('transaction');
                    safeSfx('unlock');
                    const remStock = buyRes.data && buyRes.data.remainingStock !== undefined ? buyRes.data.remainingStock : eco.getShopStock(itemId);
                    safeLog(`[TOKO] Membeli ${latest.name || itemId} (-${formatNumber(totalCost)} Gold). Sisa stok: ${remStock}.`);
                    safeToast(`✓ ${granted.label || latest.name} dibeli! (-${formatNumber(totalCost)} Gold)`);
                    await loadLimitedShop();
                } catch (err) {
                    safeToast((err && err.message) || 'Terjadi kesalahan saat membeli item.', true);
                } finally {
                    state.busyAction = false;
                    renderPortal();
                }
            }

            // B. TEMAN, PRESENCE ONLINE REAL-TIME, ADMIN PROFILE & CHAT 1:1
            function getAvatarInitials(name, fallbackId) {
                const clean = String(name || fallbackId || 'AL').trim();
                const words = clean.split(/\s+/).filter(Boolean);
                if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
                return clean.slice(0, 2).toUpperCase();
            }

            function formatClockTime(ts) {
                const t = Number(ts) || 0;
                if (!t) return '';
                try {
                    return new Date(t).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
                } catch (e) {
                    return '';
                }
            }

            function getFriendThreadPair(a, b) {
                return [normalizeAccountId(a), normalizeAccountId(b)].sort();
            }

            function getFriendChatKvKey(a, b) {
                const pair = getFriendThreadPair(a, b);
                return `chat:friend:${pair[0]}:${pair[1]}`;
            }

            function getPresenceBadgeMeta(accountId) {
                const aid = normalizeAccountId(accountId);
                const p = aid && state.presenceMap ? state.presenceMap[aid] : null;
                const lastSeen = Number(p && p.lastSeen) || 0;
                if (!p || !lastSeen) {
                    return { online: false, status: 'OFFLINE', dotColor: '#64748b', label: 'Offline', color: '#94a3b8' };
                }
                if (p.online === false) {
                    return { online: false, status: 'OFFLINE', dotColor: '#64748b', label: `Offline · ${formatTimeAgo(lastSeen)}`, color: '#94a3b8' };
                }
                const age = Math.max(0, Date.now() - lastSeen);
                if (age <= PRESENCE_ONLINE_MS) {
                    if (p.inRoom) {
                        return { online: true, status: 'IN_ROOM', dotColor: '#fbbf24', label: p.roomId ? `Online · Room ${p.roomId}` : 'Online · Dalam Room', color: '#fcd34d' };
                    }
                    return { online: true, status: 'ONLINE', dotColor: '#22c55e', label: 'Online', color: '#34d399' };
                }
                return { online: false, status: 'OFFLINE', dotColor: '#64748b', label: `Offline · ${formatTimeAgo(lastSeen)}`, color: '#94a3b8' };
            }

            function getAdminPresenceMeta() {
                const prof = state.adminProfile || {};
                const mode = ['auto', 'online', 'offline'].includes(prof.mode) ? prof.mode : 'auto';
                const lastSeen = Number(prof.lastSeen) || 0;
                let online = false;
                if (mode === 'online') online = true;
                else if (mode === 'offline') online = false;
                else online = Boolean(prof.online) || (lastSeen > 0 && (Date.now() - lastSeen) <= PRESENCE_ONLINE_MS);
                return {
                    adminName: String(prof.adminName || 'Admin ALTA').trim() || 'Admin ALTA',
                    adminTitle: String(prof.adminTitle || 'Game Master').trim() || 'Game Master',
                    online,
                    dotColor: online ? '#22c55e' : '#64748b',
                    color: online ? '#34d399' : '#94a3b8',
                    label: online ? 'Admin Online' : (lastSeen ? `Offline · ${formatTimeAgo(lastSeen)}` : 'Offline')
                };
            }

            function getFriendLiveMeta(friendObj) {
                const fid = normalizeAccountId(friendObj && friendObj.id);
                const pres = fid && state.presenceMap ? state.presenceMap[fid] : null;
                const name = String((pres && pres.playerName) || (friendObj && friendObj.name) || fid).trim().slice(0, 32) || fid;
                const level = Math.max(1, parseInt((pres && pres.level) || (friendObj && friendObj.level), 10) || 1);
                const job = String((pres && pres.job) || (friendObj && friendObj.job) || 'Adventurer').trim().slice(0, 32) || 'Adventurer';
                const unlockedFloor = Math.max(1, parseInt((pres && pres.unlockedFloor) || (friendObj && friendObj.unlockedFloor), 10) || 1);
                const presMeta = getPresenceBadgeMeta(fid);
                return { id: fid, name, level, job, unlockedFloor, presMeta };
            }

            async function loadAdminProfile() {
                try {
                    const res = await kvFetch('/admin/presence', { method: 'GET' });
                    if (res && res.profile && typeof res.profile === 'object') {
                        state.adminProfile = res.profile;
                        return state.adminProfile;
                    }
                } catch (err) {
                    if (err && err.status !== 404) return state.adminProfile;
                }
                try {
                    const doc = await kvGet('config:admin_profile');
                    if (doc && typeof doc === 'object') {
                        const mode = ['auto', 'online', 'offline'].includes(doc.mode) ? doc.mode : 'auto';
                        const lastSeen = Number(doc.lastSeen) || 0;
                        const online = mode === 'online' ? true : (mode === 'offline' ? false : (lastSeen > 0 && (Date.now() - lastSeen) <= PRESENCE_ONLINE_MS));
                        state.adminProfile = {
                            adminName: String(doc.adminName || 'Admin ALTA').trim() || 'Admin ALTA',
                            adminTitle: String(doc.adminTitle || 'Game Master').trim() || 'Game Master',
                            mode,
                            lastSeen,
                            online
                        };
                    }
                } catch (e) {}
                return state.adminProfile;
            }

            function isPresenceFetchContextAllowed(opts) {
                if (typeof document !== 'undefined' && document.hidden) return false;
                if (opts && (opts.onDemand || opts.force)) {
                    return Boolean(state.modalOpen || isInlineHostActive() || state.activeScreen === 'goldreq' || state.activeScreen === 'room');
                }
                return Boolean(state.modalOpen || isInlineHostActive());
            }

            async function fetchPresenceMap(accountIds, opts) {
                const unique = Array.from(new Set((Array.isArray(accountIds) ? accountIds : []).map(normalizeAccountId).filter(isValidTargetAccountId)))
                    .sort()
                    .slice(0, 60);
                if (unique.length === 0) return state.presenceMap;
                if (!isPresenceFetchContextAllowed(opts)) return state.presenceMap;

                const now = Date.now();
                const allFresh = unique.every(id => (now - (Number(state.presenceFetchedAtById[id]) || 0)) < PRESENCE_FETCH_COOLDOWN_MS);
                if (allFresh) {
                    return state.presenceMap;
                }

                try {
                    const res = await kvFetch(`/presence?ids=${encodeURIComponent(unique.join(','))}`, {
                        method: 'GET',
                        allowCache: true
                    });
                    if (res && res.presence && typeof res.presence === 'object') {
                        const stampedAt = Date.now();
                        for (let i = 0; i < unique.length; i++) {
                            const id = unique[i];
                            state.presenceFetchedAtById[id] = stampedAt;
                            if (res.presence[id]) state.presenceMap[id] = res.presence[id];
                        }
                        state.lastFriendsPresenceFetchAt = stampedAt;
                        return state.presenceMap;
                    }
                } catch (err) {
                    if (err && err.status !== 404) return state.presenceMap;
                }

                const presKeys = unique.map(id => `presence:${id}`);
                const playerKeys = unique.map(id => `player:${id}`);
                const [presEntries, playerEntries] = await Promise.all([
                    kvGetMany(presKeys, 5),
                    kvGetMany(playerKeys, 5).catch(() => [])
                ]);
                const fallbackAt = Date.now();
                for (let i = 0; i < unique.length; i++) {
                    const id = unique[i];
                    state.presenceFetchedAtById[id] = fallbackAt;
                    const presVal = presEntries[i] && presEntries[i].value && typeof presEntries[i].value === 'object' ? presEntries[i].value : null;
                    const pVal = playerEntries[i] && playerEntries[i].value && typeof playerEntries[i].value === 'object' ? playerEntries[i].value : null;
                    const sd = (pVal && pVal.saveData && pVal.saveData.player) ? pVal.saveData.player : {};
                    if (presVal || pVal) {
                        state.presenceMap[id] = {
                            ...(presVal || {}),
                            accountId: id,
                            playerName: (presVal && presVal.playerName) || (pVal && pVal.playerName) || sd.name || id,
                            level: Math.max(1, parseInt((presVal && presVal.level) || (pVal && pVal.level) || sd.level, 10) || 1),
                            job: (presVal && presVal.job) || (pVal && pVal.job) || sd.job || 'Adventurer',
                            unlockedFloor: Math.max(1, parseInt((presVal && presVal.unlockedFloor) || (pVal && pVal.unlockedFloor) || sd.unlockedFloor, 10) || 1),
                            lastSeen: Number(presVal && presVal.lastSeen) || Number(pVal && pVal.updatedAt) || 0,
                            online: presVal ? (presVal.online !== false) : false
                        };
                    }
                }
                state.lastFriendsPresenceFetchAt = fallbackAt;
                return state.presenceMap;
            }

            function buildPresencePayload(isOfflineBeacon) {
                const snap = getPlayerSnapshot();
                const now = Date.now();
                const ws = getWorldState();
                const p = ws && ws.player ? ws.player : {};
                return {
                    accountId: snap.accountId,
                    playerName: snap.name,
                    level: snap.level,
                    job: snap.job,
                    unlockedFloor: Math.max(1, Number(p.unlockedFloor) || 1),
                    inRoom: isOfflineBeacon ? false : Boolean(state.activeRoomId),
                    roomId: isOfflineBeacon ? '' : (state.activeRoomId || ''),
                    online: !isOfflineBeacon,
                    lastSeen: isOfflineBeacon ? (now - PRESENCE_ONLINE_MS - 1000) : now
                };
            }

            function getHeartbeatIntervalMs() {
                const pol = getSocialPolicy();
                const cfgMs = (Number(pol.heartbeat_interval_seconds) || 90) * 1000;
                return Math.max(90000, Math.min(120000, cfgMs));
            }

            function stopPresenceHeartbeat() {
                if (state.heartbeatTimer) {
                    clearTimeout(state.heartbeatTimer);
                    state.heartbeatTimer = null;
                }
            }

            function resetPresenceHeartbeatTimer(alsoTouchTimestamp) {
                if (alsoTouchTimestamp) {
                    const now = Date.now();
                    state.lastHeartbeatAt = now;
                    globalScope.__ALTA_LAST_PRESENCE_WRITE_AT = now;
                }
                stopPresenceHeartbeat();
                if (typeof document !== 'undefined' && document.hidden) return;
                const ms = getHeartbeatIntervalMs();
                state.heartbeatTimer = setTimeout(() => {
                    state.heartbeatTimer = null;
                    if (typeof document !== 'undefined' && document.hidden) return;
                    publishPresenceHeartbeat(false).finally(() => {
                        if (typeof document === 'undefined' || !document.hidden) {
                            resetPresenceHeartbeatTimer(false);
                        }
                    });
                }, ms);
            }

            function markPresencePiggybackWritten(presenceObj) {
                const snap = getPlayerSnapshot();
                const now = Date.now();
                state.lastHeartbeatAt = now;
                globalScope.__ALTA_LAST_PRESENCE_WRITE_AT = now;
                if (snap.ready && presenceObj && typeof presenceObj === 'object') {
                    state.presenceMap[snap.accountId] = { ...presenceObj, lastSeen: now, online: true };
                }
                resetPresenceHeartbeatTimer(false);
            }

            function startPresenceHeartbeat() {
                resetPresenceHeartbeatTimer(false);
            }

            async function publishPresenceHeartbeat(force, explicitOnline) {
                const snap = getPlayerSnapshot();
                const pol = getSocialPolicy();
                if (!snap.ready || snap.locked || !pol.enabled) return false;
                if (typeof document !== 'undefined' && document.hidden && explicitOnline !== false) return false;
                const now = Date.now();
                const isOfflineBeacon = explicitOnline === false;
                const minMs = Math.max(60000, getHeartbeatIntervalMs() - 5000);
                if (!force && !isOfflineBeacon && (now - state.lastHeartbeatAt) < minMs) return false;
                state.lastHeartbeatAt = now;
                globalScope.__ALTA_LAST_PRESENCE_WRITE_AT = now;
                const payload = buildPresencePayload(isOfflineBeacon);
                try {
                    const res = await kvFetch('/presence/heartbeat', {
                        method: 'POST',
                        body: payload,
                        keepalive: isOfflineBeacon
                    });
                    if (res && res.presence) {
                        state.presenceMap[snap.accountId] = res.presence;
                    } else {
                        state.presenceMap[snap.accountId] = payload;
                    }
                    if (res && res.pvaRecruitment && globalScope.ALTA_PT_CLIENT && typeof globalScope.ALTA_PT_CLIENT.handleRecruitmentSignal === 'function') {
                        globalScope.ALTA_PT_CLIENT.handleRecruitmentSignal(res.pvaRecruitment);
                    }
                    resetPresenceHeartbeatTimer(false);
                    return true;
                } catch (err) {
                    if (err && err.status === 404) {
                        try {
                            await kvFetch('/set', {
                                method: 'POST',
                                body: { key: `presence:${snap.accountId}`, value: payload, skipPresencePiggyback: true },
                                keepalive: isOfflineBeacon
                            });
                            state.presenceMap[snap.accountId] = payload;
                            resetPresenceHeartbeatTimer(false);
                            return true;
                        } catch (e2) {}
                    }
                    return false;
                }
            }

            async function lookupFriendPreview(targetIdRaw) {
                const targetId = normalizeAccountId(targetIdRaw);
                if (!isValidTargetAccountId(targetId)) {
                    safeSfx('error');
                    return safeToast('Format ID Teman harus seperti ALTA-XXXXXX.', true);
                }
                state.busyAction = true;
                renderPortalBody();
                try {
                    const [pDoc, presDoc] = await Promise.all([
                        kvGet(`player:${targetId}`).catch(() => null),
                        kvGet(`presence:${targetId}`).catch(() => null)
                    ]);
                    if (presDoc && typeof presDoc === 'object') {
                        state.presenceMap[targetId] = presDoc;
                    }
                    if (pDoc && typeof pDoc === 'object') {
                        const sd = pDoc.saveData && pDoc.saveData.player ? pDoc.saveData.player : {};
                        state.friendLookupPreview = {
                            found: true,
                            id: targetId,
                            name: String((presDoc && presDoc.playerName) || pDoc.playerName || sd.name || targetId).trim().slice(0, 32),
                            level: Number((presDoc && presDoc.level) || pDoc.level || sd.level) || 1,
                            job: String((presDoc && presDoc.job) || sd.job || pDoc.job || 'Adventurer'),
                            unlockedFloor: Number((presDoc && presDoc.unlockedFloor) || sd.unlockedFloor || pDoc.unlockedFloor) || 1
                        };
                    } else if (presDoc && typeof presDoc === 'object') {
                        state.friendLookupPreview = {
                            found: true,
                            id: targetId,
                            name: String(presDoc.playerName || targetId).trim().slice(0, 32),
                            level: Number(presDoc.level) || 1,
                            job: String(presDoc.job || 'Adventurer'),
                            unlockedFloor: Number(presDoc.unlockedFloor) || 1
                        };
                    } else {
                        state.friendLookupPreview = { found: false, id: targetId };
                    }
                } catch (e) {
                    state.friendLookupPreview = { found: false, id: targetId };
                } finally {
                    state.busyAction = false;
                    renderPortalBody();
                }
            }

            async function loadUnreadSocialSummary() {
                const snap = getPlayerSnapshot();
                if (!snap.ready) {
                    state.friendUnreadMap = {};
                    state.adminUnreadCount = 0;
                    updateBadgeIndicators();
                    return;
                }
                try {
                    const [frRes, admRes] = await Promise.all([
                        kvFetch(`/chat/friend/unread?accountId=${encodeURIComponent(snap.accountId)}`, { method: 'GET' }).catch(async (err) => {
                            if (!err || err.status !== 404) return null;
                            const keys = await kvList('chat:friend:').catch(() => []);
                            const mine = keys.filter(k => k.includes(`:${snap.accountId}`));
                            const entries = await kvGetMany(mine, 5);
                            const byFriend = {};
                            entries.forEach(e => {
                                const doc = e && e.value;
                                if (!doc || typeof doc !== 'object') return;
                                const c = Math.max(0, parseInt(doc.unreadBy && doc.unreadBy[snap.accountId], 10) || 0);
                                if (c > 0 && Array.isArray(doc.participants)) {
                                    const other = doc.participants.find(p => normalizeAccountId(p) !== snap.accountId);
                                    if (other) byFriend[other] = c;
                                }
                            });
                            return { ok: true, byFriend };
                        }),
                        kvFetch(`/chat/admin/history?accountId=${encodeURIComponent(snap.accountId)}&viewer=player&markRead=0`, { method: 'GET' }).catch(async (err) => {
                            if (!err || err.status !== 404) return null;
                            const doc = await kvGet(`chat:admin:${snap.accountId}`).catch(() => null);
                            return doc ? {
                                ok: true,
                                unreadForPlayer: Number(doc.unreadForPlayer) || 0,
                                customMusicUnlocked: doc.customMusicUnlocked
                            } : null;
                        })
                    ]);
                    if (frRes && frRes.byFriend && typeof frRes.byFriend === 'object') {
                        state.friendUnreadMap = frRes.byFriend;
                    }
                    if (admRes) {
                        if (typeof admRes.unreadForPlayer === 'number') {
                            state.adminUnreadCount = Math.max(0, admRes.unreadForPlayer);
                        }
                        if (admRes.customMusicUnlocked !== undefined) {
                            syncMusicPermissionFromAdminChat(Boolean(admRes.customMusicUnlocked));
                        }
                    }
                    updateBadgeIndicators();
                } catch (e) {}
            }

            async function loadFriendsList(opts) {
                const snap = getPlayerSnapshot();
                if (!snap.ready) {
                    state.friends = [];
                    return;
                }
                try {
                    const doc = await kvGet(`friends:${snap.accountId}`);
                    const list = (doc && Array.isArray(doc.friends)) ? doc.friends : [];
                    state.friends = list
                        .filter(f => f && isValidTargetAccountId(normalizeAccountId(f.id)))
                        .map(f => ({
                            id: normalizeAccountId(f.id),
                            name: String(f.name || f.id).trim().slice(0, 32),
                            addedAt: Number(f.addedAt) || Date.now()
                        }));
                    const tasks = [loadAdminProfile(), loadUnreadSocialSummary()];
                    const shouldFetchPresence = Boolean(
                        state.friends.length > 0 && ((opts && opts.onDemand) || state.modalOpen || isInlineHostActive())
                    );
                    if (shouldFetchPresence) {
                        tasks.push(fetchPresenceMap(state.friends.map(f => f.id), { onDemand: Boolean(opts && opts.onDemand) }));
                    }
                    await Promise.all(tasks).catch(() => {});
                } catch (e) {
                    state.friends = state.friends || [];
                }
            }

            async function loadFriendChatHistory(friendIdRaw, opts) {
                const snap = getPlayerSnapshot();
                const friendId = normalizeAccountId(friendIdRaw);
                if (!snap.ready || !isValidTargetAccountId(friendId)) return [];
                const silent = Boolean(opts && opts.silent);
                const markRead = !(opts && opts.markRead === false);
                let msgs = null;
                try {
                    const res = await kvFetch(`/chat/friend/history?a=${encodeURIComponent(snap.accountId)}&b=${encodeURIComponent(friendId)}&viewer=${encodeURIComponent(snap.accountId)}&markRead=${markRead ? '1' : '0'}`, { method: 'GET' });
                    if (res && Array.isArray(res.messages)) {
                        msgs = res.messages;
                    }
                } catch (err) {
                    if (err && err.status === 404) {
                        const kvKey = getFriendChatKvKey(snap.accountId, friendId);
                        const doc = await kvGet(kvKey).catch(() => null);
                        msgs = (doc && Array.isArray(doc.messages)) ? doc.messages : [];
                        if (doc && markRead && doc.unreadBy && Number(doc.unreadBy[snap.accountId]) > 0) {
                            const nextDoc = { ...doc, unreadBy: { ...(doc.unreadBy || {}), [snap.accountId]: 0 } };
                            kvSet(kvKey, nextDoc).catch(() => {});
                        }
                    } else if (!silent) {
                        throw err;
                    }
                }
                if (Array.isArray(msgs)) {
                    state.friendChatMessages = msgs;
                    if (markRead && state.friendUnreadMap && state.friendUnreadMap[friendId]) {
                        delete state.friendUnreadMap[friendId];
                        updateBadgeIndicators();
                    }
                }
                return state.friendChatMessages;
            }

            async function sendFriendChatMessage(friendIdRaw, textRaw, kind, roomIdOpt) {
                const snap = getPlayerSnapshot();
                const pol = getSocialPolicy();
                if (!pol.enabled) { safeToast('Fitur Sosial sedang dinonaktifkan Admin.', true); return false; }
                if (!snap.ready || snap.locked) { safeToast('Akun tidak siap / terkunci.', true); return false; }
                const friendId = normalizeAccountId(friendIdRaw);
                const text = String(textRaw || '').trim().slice(0, 500);
                if (!isValidTargetAccountId(friendId)) { safeToast('ID teman tidak valid.', true); return false; }
                if (!text) return false;
                if (state.chatSending) return false;

                state.chatSending = true;
                try {
                    const ws = getWorldState();
                    const p = ws && ws.player ? ws.player : {};
                    const body = {
                        fromId: snap.accountId,
                        toId: friendId,
                        fromName: snap.name,
                        fromLevel: snap.level,
                        fromJob: snap.job,
                        unlockedFloor: Math.max(1, Number(p.unlockedFloor) || 1),
                        inRoom: Boolean(state.activeRoomId),
                        text,
                        kind: kind || 'text',
                        roomId: roomIdOpt || ''
                    };
                    let sentRes = null;
                    try {
                        sentRes = await kvFetch('/chat/friend/send', { method: 'POST', body });
                    } catch (err) {
                        if (!err || err.status !== 404) throw err;
                        const kvKey = getFriendChatKvKey(snap.accountId, friendId);
                        const pair = getFriendThreadPair(snap.accountId, friendId);
                        const existing = (await kvGet(kvKey).catch(() => null)) || {};
                        const prevMsgs = Array.isArray(existing.messages) ? existing.messages : [];
                        const now = Date.now();
                        const msg = {
                            id: generateShortId('FC'),
                            fromId: snap.accountId,
                            fromName: snap.name,
                            fromLevel: snap.level,
                            text,
                            kind: kind || 'text',
                            roomId: roomIdOpt || '',
                            createdAt: now
                        };
                        const unreadBy = { ...(existing.unreadBy || {}) };
                        unreadBy[friendId] = Math.max(0, parseInt(unreadBy[friendId], 10) || 0) + 1;
                        unreadBy[snap.accountId] = 0;
                        const thread = {
                            threadId: `${pair[0]}:${pair[1]}`,
                            participants: pair,
                            lastMessageAt: now,
                            lastPreview: text.slice(0, 90),
                            unreadBy,
                            messages: prevMsgs.concat([msg]).slice(-100)
                        };
                        await kvSet(kvKey, thread);
                        sentRes = { ok: true, thread };
                    }
                    markPresencePiggybackWritten(buildPresencePayload(false));
                    if (sentRes && sentRes.thread && Array.isArray(sentRes.thread.messages)) {
                        state.friendChatMessages = sentRes.thread.messages;
                    } else {
                        await loadFriendChatHistory(friendId, { silent: true });
                    }
                    clearChatDraft(friendId);
                    safeSfx('click');
                    updateChatViewIncremental(true);
                    return true;
                } catch (err) {
                    safeSfx('error');
                    safeToast((err && err.message) || 'Gagal mengirim pesan.', true);
                    return false;
                } finally {
                    state.chatSending = false;
                }
            }

            function syncMusicPermissionFromAdminChat(unlockedVal) {
                const ws = getWorldState();
                if (!ws || !ws.player) return;
                const nextVal = Boolean(unlockedVal);
                const prevVal = Boolean(ws.player.customMusicUnlocked);
                if (prevVal !== nextVal) {
                    ws.player.customMusicUnlocked = nextVal;
                    try { if (typeof globalScope.saveState === 'function') globalScope.saveState({ silentInit: true }); } catch (e) {}
                    if (nextVal) {
                        safeToast('🎵 Admin ALTA mengaktifkan fitur Musik MP3 Lokal VIP di Tab Sistem!');
                    }
                }
                try {
                    if (globalScope.ALTA_CUSTOM_MUSIC && typeof globalScope.ALTA_CUSTOM_MUSIC.syncVisibility === 'function') {
                        globalScope.ALTA_CUSTOM_MUSIC.syncVisibility();
                    }
                } catch (e) {}
            }

            async function loadAdminChatHistory(opts) {
                const snap = getPlayerSnapshot();
                if (!snap.ready) return [];
                const silent = Boolean(opts && opts.silent);
                const markRead = !(opts && opts.markRead === false);
                let msgs = null;
                let reqs = null;
                let musicUnlockedFlag = undefined;
                try {
                    const res = await kvFetch(`/chat/admin/history?accountId=${encodeURIComponent(snap.accountId)}&viewer=player&markRead=${markRead ? '1' : '0'}`, { method: 'GET' });
                    if (res) {
                        if (Array.isArray(res.messages)) msgs = res.messages;
                        if (Array.isArray(res.requests)) reqs = res.requests;
                        if (res.customMusicUnlocked !== undefined) musicUnlockedFlag = Boolean(res.customMusicUnlocked);
                        if (markRead && Array.isArray(res.messages)) state.adminUnreadCount = 0;
                    }
                } catch (err) {
                    if (err && err.status === 404) {
                        const kvKey = `chat:admin:${snap.accountId}`;
                        const doc = await kvGet(kvKey).catch(() => null);
                        msgs = (doc && Array.isArray(doc.messages)) ? doc.messages : [];
                        reqs = (doc && Array.isArray(doc.requests)) ? doc.requests : [];
                        if (doc && doc.customMusicUnlocked !== undefined) {
                            musicUnlockedFlag = Boolean(doc.customMusicUnlocked);
                        }
                        if (doc && markRead && Number(doc.unreadForPlayer) > 0) {
                            kvSet(kvKey, { ...doc, unreadForPlayer: 0 }).catch(() => {});
                            state.adminUnreadCount = 0;
                        }
                    } else if (!silent) {
                        throw err;
                    }
                }
                if (musicUnlockedFlag !== undefined) {
                    syncMusicPermissionFromAdminChat(musicUnlockedFlag);
                }
                if (Array.isArray(reqs)) {
                    state.adminTickets = reqs;
                }
                if (Array.isArray(msgs)) {
                    state.adminChatMessages = msgs;
                    updateBadgeIndicators();
                }
                if (state.activeScreen === 'adminchat') {
                    updateAdminTicketsIncremental();
                }
                return state.adminChatMessages;
            }

            async function sendAdminChatMessage(textRaw, tagOpt) {
                const snap = getPlayerSnapshot();
                const pol = getSocialPolicy();
                if (!pol.enabled) { safeToast('Fitur Sosial sedang dinonaktifkan Admin.', true); return false; }
                if (!snap.ready || snap.locked) { safeToast('Akun tidak siap / terkunci.', true); return false; }
                const text = String(textRaw || '').trim().slice(0, 800);
                if (!text) return false;
                if (state.chatSending) return false;

                const tag = String(tagOpt || state.adminChatTag || '').trim().slice(0, 32);
                state.chatSending = true;
                try {
                    const body = {
                        accountId: snap.accountId,
                        senderRole: 'player',
                        senderId: snap.accountId,
                        senderName: snap.name,
                        playerName: snap.name,
                        playerLevel: snap.level,
                        playerJob: snap.job,
                        tag,
                        text
                    };
                    let res = null;
                    try {
                        res = await kvFetch('/chat/admin/send', { method: 'POST', body });
                    } catch (err) {
                        if (!err || err.status !== 404) throw err;
                        const kvKey = `chat:admin:${snap.accountId}`;
                        const existing = (await kvGet(kvKey).catch(() => null)) || {};
                        const prevMsgs = Array.isArray(existing.messages) ? existing.messages : [];
                        const now = Date.now();
                        const msg = {
                            id: generateShortId('AC'),
                            senderRole: 'player',
                            senderId: snap.accountId,
                            senderName: snap.name,
                            playerLevel: snap.level,
                            tag,
                            text,
                            createdAt: now
                        };
                        const thread = {
                            accountId: snap.accountId,
                            playerName: snap.name,
                            playerLevel: snap.level,
                            playerJob: snap.job,
                            unreadForAdmin: Math.max(0, parseInt(existing.unreadForAdmin, 10) || 0) + 1,
                            unreadForPlayer: 0,
                            lastMessageAt: now,
                            lastSenderRole: 'player',
                            lastPreview: text.slice(0, 100),
                            customMusicUnlocked: Boolean(existing.customMusicUnlocked),
                            customMusicUpdatedAt: Number(existing.customMusicUpdatedAt) || 0,
                            requests: Array.isArray(existing.requests) ? existing.requests : [],
                            messages: prevMsgs.concat([msg]).slice(-120)
                        };
                        await kvSet(kvKey, thread);
                        res = { ok: true, thread };
                    }
                    markPresencePiggybackWritten(buildPresencePayload(false));
                    if (res && res.thread && Array.isArray(res.thread.messages)) {
                        state.adminChatMessages = res.thread.messages;
                        if (Array.isArray(res.thread.requests)) state.adminTickets = res.thread.requests;
                    } else {
                        await loadAdminChatHistory({ silent: true });
                    }
                    clearChatDraft('admin');
                    state.adminChatTag = '';
                    safeSfx('click');
                    updateChatViewIncremental(true);
                    return true;
                } catch (err) {
                    safeSfx('error');
                    safeToast((err && err.message) || 'Gagal mengirim pesan ke Admin.', true);
                    return false;
                } finally {
                    state.chatSending = false;
                }
            }

            async function createAdminTicket(categoryRaw, detailRaw) {
                const snap = getPlayerSnapshot();
                const pol = getSocialPolicy();
                if (!pol.enabled) { safeToast('Fitur Sosial sedang dinonaktifkan Admin.', true); return false; }
                if (!snap.ready || snap.locked) { safeToast('Akun tidak siap / terkunci.', true); return false; }
                const category = String(categoryRaw || 'Request Hadiah').trim().slice(0, 48) || 'Request Hadiah';
                const detail = String(detailRaw || '').trim().slice(0, 500);
                if (!detail) {
                    safeSfx('error');
                    safeToast('Tuliskan detail permintaan terlebih dahulu.', true);
                    return false;
                }
                if (state.ticketBusy) return false;
                state.ticketBusy = true;
                try {
                    let res = null;
                    try {
                        res = await kvFetch('/chat/admin/ticket/create', {
                            method: 'POST',
                            body: {
                                accountId: snap.accountId,
                                playerName: snap.name,
                                playerLevel: snap.level,
                                playerJob: snap.job,
                                category,
                                detail
                            }
                        });
                    } catch (err) {
                        if (!err || err.status !== 404) throw err;
                        const kvKey = `chat:admin:${snap.accountId}`;
                        const existing = (await kvGet(kvKey).catch(() => null)) || {};
                        const prevRequests = Array.isArray(existing.requests) ? existing.requests : [];
                        const now = Date.now();
                        const ticket = {
                            id: generateShortId('TK'),
                            category,
                            detail,
                            status: 'pending',
                            rewardGold: 0,
                            rewardItemId: '',
                            rewardItemName: '',
                            rewardItemCategory: '',
                            rewardItemIcon: '',
                            rewardQty: 1,
                            claimed: false,
                            adminNote: '',
                            createdAt: now,
                            updatedAt: now
                        };
                        const nextRequests = [ticket].concat(prevRequests).slice(0, 30);
                        const thread = {
                            accountId: snap.accountId,
                            playerName: snap.name,
                            playerLevel: snap.level,
                            playerJob: snap.job,
                            unreadForAdmin: Math.max(0, parseInt(existing.unreadForAdmin, 10) || 0) + 1,
                            unreadForPlayer: Math.max(0, parseInt(existing.unreadForPlayer, 10) || 0),
                            lastMessageAt: now,
                            lastSenderRole: 'player',
                            lastPreview: `[Tiket: ${category}] ${detail}`.slice(0, 100),
                            customMusicUnlocked: Boolean(existing.customMusicUnlocked),
                            customMusicUpdatedAt: Number(existing.customMusicUpdatedAt) || 0,
                            requests: nextRequests,
                            messages: Array.isArray(existing.messages) ? existing.messages : []
                        };
                        await kvSet(kvKey, thread);
                        res = { ok: true, ticket, requests: nextRequests };
                    }
                    markPresencePiggybackWritten(buildPresencePayload(false));
                    if (res && Array.isArray(res.requests)) {
                        state.adminTickets = res.requests;
                    }
                    state.ticketDraft = { category, detail: '' };
                    state.ticketFormOpen = false;
                    safeSfx('unlock');
                    safeToast('✓ Tiket request terkirim ke Admin ALTA!');
                    updateAdminTicketsIncremental(true);
                    return true;
                } catch (err) {
                    safeSfx('error');
                    safeToast((err && err.message) || 'Gagal mengirim tiket request.', true);
                    return false;
                } finally {
                    state.ticketBusy = false;
                }
            }

            async function claimAdminTicketReward(ticketId) {
                const snap = getPlayerSnapshot();
                if (!snap.ready || snap.locked) return safeToast('Akun tidak siap / terkunci.', true);
                if (!ticketId || state.ticketBusy) return;
                const localTicket = (state.adminTickets || []).find(t => t && String(t.id) === String(ticketId));
                if (!localTicket || localTicket.status !== 'completed' || localTicket.claimed) return;

                state.ticketBusy = true;
                try {
                    let res = null;
                    try {
                        res = await kvFetch('/chat/admin/ticket/claim', {
                            method: 'POST',
                            body: { accountId: snap.accountId, ticketId }
                        });
                    } catch (err) {
                        if (!err || err.status !== 404) throw err;
                        const kvKey = `chat:admin:${snap.accountId}`;
                        const existing = (await kvGet(kvKey).catch(() => null)) || {};
                        const prevRequests = Array.isArray(existing.requests) ? existing.requests : [];
                        const now = Date.now();
                        let targetTicket = null;
                        const nextRequests = prevRequests.map(r => {
                            if (!r || String(r.id) !== String(ticketId)) return r;
                            if (r.claimed) {
                                targetTicket = r;
                                return r;
                            }
                            if (r.status !== 'completed') return r;
                            targetTicket = { ...r, claimed: true, claimedAt: now, updatedAt: now };
                            return targetTicket;
                        });
                        if (!targetTicket || targetTicket.status !== 'completed') {
                            throw new Error('Tiket belum selesai atau tidak ditemukan.');
                        }
                        if (targetTicket.claimed && localTicket.claimed) {
                            throw new Error('Hadiah tiket sudah diklaim.');
                        }
                        await kvSet(kvKey, {
                            ...existing,
                            requests: nextRequests
                        });
                        res = { ok: true, ticket: targetTicket, requests: nextRequests };
                    }

                    const ticket = (res && res.ticket) ? res.ticket : localTicket;
                    const giftPayload = {
                        targetId: snap.accountId,
                        gold: Math.max(0, Math.floor(Number(ticket.rewardGold) || 0)),
                        items: ticket.rewardItemId ? [{
                            itemId: ticket.rewardItemId,
                            itemName: ticket.rewardItemName || ticket.rewardItemId,
                            itemIcon: ticket.rewardItemIcon || '🎁',
                            itemCategory: ticket.rewardItemCategory || 'ITEM',
                            qty: Math.max(1, Math.floor(Number(ticket.rewardQty) || 1))
                        }] : []
                    };
                    const applyRes = applyAdminGiftToPlayer(giftPayload);
                    await sealAndSaveStrict('reward', `Klaim Hadiah Tiket ${ticket.id}`);
                    if (typeof globalScope.ALTA_GDRIVE_SYNC !== 'undefined') globalScope.ALTA_GDRIVE_SYNC.notifyMilestone('transaction');

                    if (res && Array.isArray(res.requests)) {
                        state.adminTickets = res.requests;
                    } else {
                        state.adminTickets = (state.adminTickets || []).map(t => (t && String(t.id) === String(ticketId)) ? { ...t, claimed: true } : t);
                    }
                    markPresencePiggybackWritten(buildPresencePayload(false));
                    safeSfx('unlock');
                    const summary = (applyRes && applyRes.parts && applyRes.parts.length > 0)
                        ? applyRes.parts.join(' · ')
                        : 'Tiket ditandai selesai';
                    safeLog(`[TIKET ADMIN] Klaim ${ticket.category}: ${summary}.`);
                    safeToast(`🎁 Hadiah tiket diklaim: ${summary}!`);
                    updateAdminTicketsIncremental(true);
                } catch (err) {
                    safeSfx('error');
                    safeToast((err && err.message) || 'Gagal mengklaim hadiah tiket.', true);
                } finally {
                    state.ticketBusy = false;
                }
            }

            function stopChatPolling() {
                if (state.chatPollTimer) {
                    clearInterval(state.chatPollTimer);
                    state.chatPollTimer = null;
                }
            }

            function startChatPolling() {
                stopChatPolling();
                if (typeof document !== 'undefined' && document.hidden) return;
                if (!(state.modalOpen || isInlineHostActive())) return;
                const inFriendChat = state.activeScreen === 'goldreq' && Boolean(state.activeChatFriendId);
                const inAdminChat = state.activeScreen === 'adminchat';
                if (!inFriendChat && !inAdminChat) return;
                state.chatPollTimer = setInterval(() => {
                    if (!(state.modalOpen || isInlineHostActive())) return;
                    if (typeof document !== 'undefined' && document.hidden) return;
                    pollActiveChatOnce();
                }, CHAT_POLL_INTERVAL_MS);
            }

            async function pollActiveChatOnce() {
                try {
                    if (state.activeScreen === 'adminchat') {
                        await Promise.all([
                            loadAdminProfile(),
                            loadAdminChatHistory({ silent: true })
                        ]);
                        updateChatViewIncremental(false);
                    } else if (state.activeScreen === 'goldreq' && state.activeChatFriendId) {
                        await loadFriendChatHistory(state.activeChatFriendId, { silent: true });
                        updateChatViewIncremental(false);
                    }
                } catch (e) {}
            }

            async function addFriendById(targetIdRaw, aliasRaw) {
                if (state.busyAction) return;
                const pol = getSocialPolicy();
                if (!pol.enabled) return safeToast('Fitur Sosial sedang dinonaktifkan Admin.', true);
                if (!pol.friend_requests_enabled) return safeToast('Permintaan Pertemanan & Gold dinonaktifkan Admin.', true);
                const snap = getPlayerSnapshot();
                if (!snap.ready) return safeToast('Save karakter belum siap.', true);
                if (snap.locked) return safeToast('Akun sedang terkunci atau dibekukan sosial.', true);

                const targetId = normalizeAccountId(targetIdRaw);
                if (!isValidTargetAccountId(targetId)) {
                    safeSfx('error');
                    return safeToast('Format ID Teman harus seperti ALTA-XXXXXX.', true);
                }
                if (targetId === snap.accountId) {
                    safeSfx('error');
                    return safeToast('Tidak dapat menambahkan ID Anda sendiri.', true);
                }
                if (state.friends.some(f => f.id === targetId)) {
                    return safeToast(`${targetId} sudah ada di daftar teman.`, true);
                }
                if (state.friends.length >= pol.max_friends) {
                    safeSfx('error');
                    return safeToast(`Batas maksimal teman (${pol.max_friends}) tercapai.`, true);
                }

                state.busyAction = true;
                renderPortalBody();
                try {
                    let resolvedName = String(aliasRaw || '').trim().slice(0, 32);
                    if (!resolvedName) {
                        try {
                            const pDoc = await kvGet(`player:${targetId}`);
                            if (pDoc && pDoc.playerName) resolvedName = String(pDoc.playerName).trim().slice(0, 32);
                        } catch (e) {}
                    }
                    const nextList = [{ id: targetId, name: resolvedName || targetId, addedAt: Date.now() }, ...state.friends].slice(0, pol.max_friends);
                    await kvSet(`friends:${snap.accountId}`, {
                        accountId: snap.accountId,
                        friends: nextList,
                        updatedAt: Date.now()
                    });
                    state.friends = nextList;
                    safeSfx('unlock');
                    safeToast(`✓ ${resolvedName || targetId} ditambahkan ke daftar teman!`);
                } catch (err) {
                    safeSfx('error');
                    safeToast((err && err.message) || 'Gagal menambah teman.', true);
                } finally {
                    state.busyAction = false;
                    renderPortal();
                }
            }

            async function removeFriendById(targetIdRaw) {
                if (state.busyAction) return;
                const snap = getPlayerSnapshot();
                if (!snap.ready) return;
                const targetId = normalizeAccountId(targetIdRaw);
                state.busyAction = true;
                renderPortalBody();
                try {
                    const nextList = state.friends.filter(f => f.id !== targetId);
                    await kvSet(`friends:${snap.accountId}`, {
                        accountId: snap.accountId,
                        friends: nextList,
                        updatedAt: Date.now()
                    });
                    state.friends = nextList;
                    safeSfx('click');
                    safeToast(`Teman ${targetId} dihapus dari daftar.`);
                } catch (err) {
                    safeToast((err && err.message) || 'Gagal menghapus teman.', true);
                } finally {
                    state.busyAction = false;
                    renderPortal();
                }
            }

            async function loadGoldRequests() {
                const snap = getPlayerSnapshot();
                if (!snap.ready) {
                    state.goldRequests = [];
                    return;
                }
                const prefix = `goldreq:${snap.accountId}:`;
                const keys = await kvList(prefix);
                if (keys.length === 0) {
                    state.goldRequests = [];
                    updateBadgeIndicators();
                    return;
                }
                const entries = await kvGetMany(keys, 5);
                state.goldRequests = entries
                    .filter(e => e && e.value && typeof e.value === 'object')
                    .map(e => ({ key: e.key, ...e.value }))
                    .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
                updateBadgeIndicators();
            }

            async function sendGoldRequest(targetIdRaw, amountRaw, noteRaw) {
                if (state.busyAction) return;
                const pol = getSocialPolicy();
                if (!pol.enabled) return safeToast('Fitur Sosial sedang dinonaktifkan Admin.', true);
                if (!pol.friend_requests_enabled) return safeToast('Permintaan Gold sedang dinonaktifkan oleh Admin.', true);
                const snap = getPlayerSnapshot();
                if (!snap.ready) return safeToast('Save karakter belum siap.', true);
                if (snap.locked) return safeToast('Akun sedang terkunci atau dibekukan sosial.', true);
                const targetId = normalizeAccountId(targetIdRaw);
                const amount = Math.floor(Number(amountRaw) || 0);
                const note = String(noteRaw || '').trim().slice(0, 80);

                if (!isValidTargetAccountId(targetId)) {
                    safeSfx('error');
                    return safeToast('Format ID Teman harus seperti ALTA-XXXXXX.', true);
                }
                if (targetId === snap.accountId) {
                    safeSfx('error');
                    return safeToast('Tidak bisa meminta Gold ke ID Anda sendiri.', true);
                }
                if (!Number.isSafeInteger(amount) || amount <= 0 || amount > getGoldCap()) {
                    safeSfx('error');
                    return safeToast(`Nominal harus 1 – ${formatNumber(getGoldCap())} Gold.`, true);
                }

                state.busyAction = true;
                renderPortalBody();
                try {
                    const reqId = generateShortId('GR');
                    const key = `goldreq:${targetId}:${reqId}`;
                    await kvSet(key, {
                        reqId,
                        fromId: snap.accountId,
                        fromName: snap.name,
                        toId: targetId,
                        amount,
                        note,
                        createdAt: Date.now()
                    });
                    safeSfx('unlock');
                    safeToast(`✓ Permintaan ${formatNumber(amount)} Gold terkirim ke ${targetId}.`);
                    state.goldReqSubTab = 'incoming';
                } catch (err) {
                    safeSfx('error');
                    safeToast((err && err.message) || 'Gagal mengirim permintaan Gold.', true);
                } finally {
                    state.busyAction = false;
                    renderPortal();
                }
            }

            async function acceptGoldRequest(reqKey) {
                if (state.busyAction) return;
                const snap = getPlayerSnapshot();
                if (!snap.ready || snap.locked) return safeToast('Akun tidak siap / terkunci.', true);

                state.busyAction = true;
                renderPortalBody();
                try {
                    const req = await kvGet(reqKey);
                    if (!req || typeof req !== 'object') {
                        safeToast('Permintaan ini sudah tidak berlaku.', true);
                        await loadGoldRequests();
                        return;
                    }
                    const requesterId = normalizeAccountId(req.fromId);
                    const amount = Math.floor(Number(req.amount) || 0);
                    if (!isValidTargetAccountId(requesterId) || requesterId === snap.accountId || !Number.isSafeInteger(amount) || amount <= 0) {
                        safeToast('Data permintaan tidak valid.', true);
                        return;
                    }
                    if (snap.gold < amount) {
                        safeSfx('error');
                        safeToast(`Gold Anda tidak cukup! Butuh ${formatNumber(amount)} Gold.`, true);
                        return;
                    }

                    // 1. Deduct sender gold 1:1
                    const debit = await debitGoldExact(amount, `Kirim Gold ke ${requesterId}`);
                    if (!debit.ok) {
                        safeSfx('error');
                        safeToast(debit.message, true);
                        return;
                    }

                    // 2. Write exact gold credit to requester's inbox
                    const txId = generateShortId('TX');
                    const inboxKey = `inbox:${requesterId}:${txId}`;
                    try {
                        await kvSet(inboxKey, {
                            txId,
                            kind: 'FRIEND_GOLD',
                            fromId: snap.accountId,
                            fromName: snap.name,
                            toId: requesterId,
                            amount,
                            note: req.note || '',
                            createdAt: Date.now()
                        });
                    } catch (kvErr) {
                        await refundGoldExact(amount, 'Rollback gagal tulis inbox teman');
                        safeSfx('error');
                        safeToast('Gagal mengirim ke server. Gold dikembalikan.', true);
                        return;
                    }

                    // 3. Delete request key
                    try { await kvDelete(reqKey); } catch (e) {}
                    safeSfx('unlock');
                    safeLog(`[MINTA GOLD] ${snap.name} mengirim ${formatNumber(amount)} Gold ke ${req.fromName || requesterId}.`);
                    safeToast(`✓ Terkirim ${formatNumber(amount)} Gold ke ${req.fromName || requesterId}!`);
                    await loadGoldRequests();
                } catch (err) {
                    safeToast((err && err.message) || 'Gagal memproses pengiriman Gold.', true);
                } finally {
                    state.busyAction = false;
                    renderPortal();
                }
            }

            async function rejectGoldRequest(reqKey) {
                if (state.busyAction) return;
                state.busyAction = true;
                try {
                    await kvDelete(reqKey);
                    safeSfx('click');
                    safeToast('Permintaan Gold ditolak.');
                    await loadGoldRequests();
                } catch (err) {
                    safeToast((err && err.message) || 'Gagal menolak permintaan.', true);
                } finally {
                    state.busyAction = false;
                    renderPortal();
                }
            }

            // C. MARKETPLACE ANTAR PEMAIN
            async function loadMarketplace() {
                const keys = await kvList('market:');
                if (keys.length === 0) {
                    state.marketListings = [];
                    return;
                }
                const entries = await kvGetMany(keys, 5);
                state.marketListings = entries
                    .filter(e => e && e.value && typeof e.value === 'object')
                    .map(e => ({ key: e.key, ...e.value }))
                    .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
            }

            async function createMarketListing(sellUid, priceRaw) {
                if (state.busyAction) return;
                const snap = getPlayerSnapshot();
                if (!snap.ready || snap.locked) return safeToast('Akun tidak siap / terkunci.', true);

                const price = Math.floor(Number(priceRaw) || 0);
                if (!Number.isSafeInteger(price) || price <= 0 || price > getGoldCap()) {
                    safeSfx('error');
                    return safeToast(`Harga harus 1 – ${formatNumber(getGoldCap())} Gold.`, true);
                }

                const inventory = collectSellableInventory();
                const item = inventory.find(x => x.uid === sellUid);
                if (!item) {
                    safeSfx('error');
                    return safeToast('Item tidak ditemukan di inventori Anda.', true);
                }

                state.busyAction = true;
                renderPortalBody();
                try {
                    // Escrow: deduct 1 unit from seller inventory before publishing
                    const rem = escrowRemoveItemForListing(item);
                    if (!rem.ok) {
                        safeSfx('error');
                        safeToast(rem.message, true);
                        return;
                    }
                    const saveRes = await sealAndSaveStrict('item', `Escrow Marketplace: ${item.name}`);
                    if (!saveRes || !saveRes.ok) {
                        grantItemToPlayer(item, 1);
                        safeToast('Gagal menyimpan status escrow item.', true);
                        return;
                    }

                    const listingId = generateShortId('MK');
                    const key = `market:${listingId}`;
                    const payload = {
                        listingId,
                        sellerId: snap.accountId,
                        sellerName: snap.name,
                        price,
                        itemId: item.itemId,
                        name: item.name,
                        icon: item.icon || '📦',
                        category: item.category || 'ITEM',
                        rarity: item.rarity || '',
                        effectType: item.effectType || 'NONE',
                        effectValue: Number(item.effectValue) || 0,
                        activeDurationSec: Number(item.activeDurationSec) || 0,
                        cooldownSec: Number(item.cooldownSec) || 0,
                        description: item.description || '',
                        nativeKind: item.nativeKind,
                        nativeKey: item.nativeKey,
                        qty: 1,
                        createdAt: Date.now()
                    };

                    try {
                        await kvSet(key, payload);
                    } catch (kvErr) {
                        grantItemToPlayer(item, 1);
                        await sealAndSaveStrict('item', `Rollback Escrow Marketplace: ${item.name}`);
                        safeSfx('error');
                        safeToast('Gagal mengunggah listing ke Marketplace. Item dikembalikan ke inventori.', true);
                        return;
                    }

                    safeSfx('unlock');
                    safeLog(`[MARKETPLACE] ${snap.name} memasang ${item.name} seharga ${formatNumber(price)} Gold.`);
                    safeToast(`✓ ${item.name} dipasang di Marketplace (${formatNumber(price)} Gold)!`);
                    state.marketSubTab = 'browse';
                    await loadMarketplace();
                } catch (err) {
                    safeToast((err && err.message) || 'Gagal memasang item.', true);
                } finally {
                    state.busyAction = false;
                    renderPortal();
                }
            }

            async function cancelMarketListing(listingKey) {
                if (state.busyAction) return;
                const snap = getPlayerSnapshot();
                if (!snap.ready) return;

                state.busyAction = true;
                renderPortalBody();
                try {
                    const listing = await kvGet(listingKey);
                    if (!listing || typeof listing !== 'object') {
                        safeToast('Listing sudah terjual atau dibatalkan.', true);
                        await loadMarketplace();
                        return;
                    }
                    if (normalizeAccountId(listing.sellerId) !== snap.accountId) {
                        safeToast('Anda hanya dapat membatalkan listing milik sendiri.', true);
                        return;
                    }
                    await kvDelete(listingKey);
                    grantItemToPlayer(listing, listing.qty || 1);
                    await sealAndSaveStrict('item', `Batal Listing Marketplace: ${listing.name}`);
                    safeSfx('click');
                    safeToast(`✓ Listing dibatalkan. ${listing.name} dikembalikan ke inventori.`);
                    await loadMarketplace();
                } catch (err) {
                    safeToast((err && err.message) || 'Gagal membatalkan listing.', true);
                } finally {
                    state.busyAction = false;
                    renderPortal();
                }
            }

            async function buyMarketListing(listingKey) {
                if (state.busyAction) return;
                const snap = getPlayerSnapshot();
                if (!snap.ready || snap.locked) return safeToast('Akun tidak siap / terkunci.', true);

                state.busyAction = true;
                renderPortalBody();
                try {
                    const listing = await kvGet(listingKey);
                    if (!listing || typeof listing !== 'object') {
                        safeToast('Listing sudah dibeli pemain lain atau dibatalkan.', true);
                        await loadMarketplace();
                        return;
                    }
                    const sellerId = normalizeAccountId(listing.sellerId);
                    if (sellerId === snap.accountId) {
                        safeToast('Tidak bisa membeli item milik sendiri.', true);
                        return;
                    }
                    const price = Math.floor(Number(listing.price) || 0);
                    if (!Number.isSafeInteger(price) || price <= 0) {
                        safeToast('Harga listing tidak valid.', true);
                        return;
                    }
                    if (snap.gold < price) {
                        safeSfx('error');
                        safeToast(`Gold kurang! Butuh ${formatNumber(price)} Gold.`, true);
                        return;
                    }

                    // 1. Deduct buyer gold 1:1 strictly
                    const debit = await debitGoldExact(price, `Beli Marketplace: ${listing.name}`);
                    if (!debit.ok) {
                        safeSfx('error');
                        safeToast(debit.message, true);
                        return;
                    }

                    // 2. Delete listing immediately to prevent double purchase
                    try {
                        await kvDelete(listingKey);
                    } catch (delErr) {
                        await refundGoldExact(price, 'Rollback gagal hapus listing Marketplace');
                        safeSfx('error');
                        safeToast('Gagal mengunci pembelian di server. Gold dikembalikan.', true);
                        return;
                    }

                    // 3. Deliver Gold to seller's inbox
                    const txId = generateShortId('MKTX');
                    const inboxKey = `inbox:${sellerId}:${txId}`;
                    try {
                        await kvSet(inboxKey, {
                            txId,
                            kind: 'MARKET_SALE',
                            fromId: snap.accountId,
                            fromName: snap.name,
                            toId: sellerId,
                            amount: price,
                            itemName: listing.name || listing.itemId,
                            listingId: listing.listingId || listingKey,
                            createdAt: Date.now()
                        });
                    } catch (inbErr) {
                        // Restore listing and refund buyer if seller inbox write failed
                        try { await kvSet(listingKey, listing); } catch (e) {}
                        await refundGoldExact(price, 'Rollback gagal kirim Gold penjual');
                        safeSfx('error');
                        safeToast('Gagal mengirim pembayaran ke penjual. Transaksi dibatalkan.', true);
                        return;
                    }

                    // 4. Grant item to buyer & seal vault
                    const granted = grantItemToPlayer(listing, listing.qty || 1);
                    await sealAndSaveStrict('item', `Terima Item Marketplace: ${listing.name}`);
                    if (typeof globalScope.ALTA_GDRIVE_SYNC !== 'undefined') globalScope.ALTA_GDRIVE_SYNC.notifyMilestone('transaction');
                    safeSfx('unlock');
                    safeLog(`[MARKETPLACE] Membeli ${listing.name} dari ${listing.sellerName || sellerId} (-${formatNumber(price)} Gold).`);
                    safeToast(`✓ ${granted.label || listing.name} dibeli! (-${formatNumber(price)} Gold)`);
                    await loadMarketplace();
                } catch (err) {
                    safeToast((err && err.message) || 'Terjadi kesalahan saat membeli di Marketplace.', true);
                } finally {
                    state.busyAction = false;
                    renderPortal();
                }
            }

            // D. LIVE INVITATION ROOM & UNDANGAN MABAR (1-SECOND POLLING)
            async function loadRoomInvites() {
                const snap = getPlayerSnapshot();
                if (!snap.ready) {
                    state.roomInvites = [];
                    updateBadgeIndicators();
                    return;
                }
                const prefix = `invite:${snap.accountId}:`;
                const keys = await kvList(prefix);
                if (keys.length === 0) {
                    state.roomInvites = [];
                    updateBadgeIndicators();
                    return;
                }
                const entries = await kvGetMany(keys, 5);
                const now = Date.now();
                const pol = getSocialPolicy();
                const defaultTtlMs = pol.invite_ttl_seconds * 1000;
                const valid = [];
                for (let i = 0; i < entries.length; i++) {
                    const e = entries[i];
                    if (!e || !e.value || typeof e.value !== 'object') continue;
                    const v = e.value;
                    const expAt = Number(v.expiresAt) || ((Number(v.createdAt) || 0) + defaultTtlMs);
                    if (expAt <= now) {
                        try { kvDelete(e.key).catch(() => {}); } catch (err) {}
                        continue;
                    }
                    valid.push({ key: e.key, ...v, expiresAt: expAt });
                }
                state.roomInvites = valid.sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
                updateBadgeIndicators();
            }

            async function sendRoomInvite(targetIdRaw) {
                if (state.busyAction) return;
                const pol = getSocialPolicy();
                if (!pol.enabled) return safeToast('Fitur Sosial sedang dinonaktifkan Admin.', true);
                if (!pol.invite_enabled) return safeToast('Undangan Room Live sedang dinonaktifkan oleh Admin.', true);
                const snap = getPlayerSnapshot();
                if (!snap.ready || snap.locked) return safeToast('Akun tidak siap / terkunci.', true);
                if (!state.activeRoom || !state.activeRoomId) {
                    return safeToast('Buat atau gabung ke Room terlebih dahulu untuk mengundang teman.', true);
                }
                const targetId = normalizeAccountId(targetIdRaw);
                if (!isValidTargetAccountId(targetId)) {
                    safeSfx('error');
                    return safeToast('Format ID Teman harus seperti ALTA-XXXXXX.', true);
                }
                if (targetId === snap.accountId) {
                    return safeToast('Tidak dapat mengundang ID Anda sendiri.', true);
                }
                const now = Date.now();
                const cdMs = pol.invite_cooldown_seconds * 1000;
                const remCd = Math.ceil((state.lastInviteSentAt + cdMs - now) / 1000);
                if (remCd > 0) {
                    return safeToast(`Tunggu ${remCd} detik sebelum mengirim undangan lagi.`, true);
                }

                state.busyAction = true;
                renderPortalBody();
                try {
                    const invId = generateShortId('INV');
                    const expiresAt = now + pol.invite_ttl_seconds * 1000;
                    await kvSet(`invite:${targetId}:${invId}`, {
                        inviteId: invId,
                        roomId: state.activeRoomId,
                        roomTitle: state.activeRoom.title || state.activeRoomId,
                        fromId: snap.accountId,
                        fromName: snap.name,
                        toId: targetId,
                        createdAt: now,
                        expiresAt
                    });
                    state.lastInviteSentAt = now;
                    safeSfx('unlock');
                    safeToast(`✓ Undangan Room ${state.activeRoomId} dikirim ke ${targetId}!`);
                } catch (err) {
                    safeSfx('error');
                    safeToast((err && err.message) || 'Gagal mengirim undangan Room.', true);
                } finally {
                    state.busyAction = false;
                    renderPortalBody();
                }
            }

            async function dismissRoomInvite(invKey) {
                if (!invKey) return;
                try {
                    await kvDelete(invKey);
                    state.roomInvites = state.roomInvites.filter(x => x.key !== invKey);
                    updateBadgeIndicators();
                    renderPortalBody();
                } catch (e) {}
            }

            async function loadRoomList() {
                const keys = await kvList('room:');
                if (keys.length === 0) {
                    state.availableRooms = [];
                    return;
                }
                const entries = await kvGetMany(keys.slice(-20), 5);
                const now = Date.now();
                state.availableRooms = entries
                    .filter(e => e && e.value && typeof e.value === 'object')
                    .map(e => ({ key: e.key, ...e.value }))
                    .filter(r => String(r.status || '').trim().toUpperCase() !== 'CLOSED' && (now - (Number(r.updatedAt) || Number(r.createdAt) || now)) < 6 * 3600 * 1000)
                    .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
            }

            function stopRoomPolling() {
                if (state.roomPollTimer) {
                    clearInterval(state.roomPollTimer);
                    state.roomPollTimer = null;
                }
            }

            function startRoomPolling() {
                stopRoomPolling();
                if (!state.activeRoomId) return;
                state.roomPollTimer = setInterval(() => {
                    if (!(state.modalOpen || isInlineHostActive()) || state.activeScreen !== 'room' || !state.activeRoomId) return;
                    if (typeof document !== 'undefined' && document.hidden) return;
                    pollActiveRoomOnce(false);
                }, ROOM_POLL_INTERVAL_MS);
            }

            async function pollActiveRoomOnce(forceRender) {
                if (!state.activeRoomId) return;
                try {
                    const room = await kvGet(`room:${state.activeRoomId}`);
                    const roomStatusUpper = room && room.status ? String(room.status).trim().toUpperCase() : '';
                    if (!room || typeof room !== 'object' || roomStatusUpper === 'CLOSED') {
                        const closedReason = room && room.closedReason ? String(room.closedReason).trim() : '';
                        state.activeRoom = null;
                        state.activeRoomId = '';
                        state.activeRoomDigest = '';
                        saveActiveRoomSession('');
                        stopRoomPolling();
                        safeToast(closedReason ? `Room ditutup Admin: ${closedReason}` : 'Room telah ditutup oleh Host/Admin.', true);
                        await loadRoomList();
                        renderPortalBody();
                        return;
                    }
                    const digest = JSON.stringify(room);
                    if (forceRender || digest !== state.activeRoomDigest) {
                        state.activeRoom = room;
                        state.activeRoomDigest = digest;
                        if (Array.isArray(room.members) && room.members.length > 0) {
                            fetchPresenceMap(room.members.map(m => m.id)).then(() => {
                                if ((state.modalOpen || isInlineHostActive()) && state.activeScreen === 'room') {
                                    renderPortalBody();
                                }
                            }).catch(() => {});
                        }
                        if ((state.modalOpen || isInlineHostActive()) && state.activeScreen === 'room') {
                            renderPortalBody();
                        }
                    }
                } catch (e) {}
            }

            async function createLiveRoom(titleRaw, maxPlayersRaw) {
                if (state.busyAction) return;
                const pol = getSocialPolicy();
                if (!pol.enabled) return safeToast('Fitur Sosial sedang dinonaktifkan Admin.', true);
                if (!pol.lobby_creation_enabled) return safeToast('Pembuatan Room baru sedang dinonaktifkan oleh Admin.', true);
                const snap = getPlayerSnapshot();
                if (!snap.ready) return safeToast('Save karakter belum siap.', true);
                if (snap.locked) return safeToast('Akun sedang terkunci atau dibekukan sosial.', true);

                const title = String(titleRaw || '').trim().slice(0, 40) || `Room ${snap.name}`;
                const maxPlayers = Math.max(2, Math.min(pol.max_lobby_size, parseInt(maxPlayersRaw, 10) || pol.max_lobby_size));
                const roomId = generateRoomCode();
                const now = Date.now();
                const payload = {
                    roomId,
                    title,
                    hostId: snap.accountId,
                    hostName: snap.name,
                    status: 'WAITING',
                    maxPlayers,
                    members: [
                        {
                            id: snap.accountId,
                            name: snap.name,
                            level: snap.level,
                            job: snap.job,
                            ready: true,
                            joinedAt: now
                        }
                    ],
                    createdAt: now,
                    updatedAt: now
                };

                state.busyAction = true;
                renderPortalBody();
                try {
                    await kvSet(`room:${roomId}`, payload);
                    state.activeRoomId = roomId;
                    state.activeRoom = payload;
                    state.activeRoomDigest = JSON.stringify(payload);
                    saveActiveRoomSession(roomId);
                    startRoomPolling();
                    safeSfx('unlock');
                    safeToast(`✓ Room ${roomId} dibuat!`);
                } catch (err) {
                    safeSfx('error');
                    safeToast((err && err.message) || 'Gagal membuat Room.', true);
                } finally {
                    state.busyAction = false;
                    renderPortal();
                }
            }

            async function joinLiveRoom(roomIdRaw, invKey) {
                if (state.busyAction) return;
                const pol = getSocialPolicy();
                if (!pol.enabled) return safeToast('Fitur Sosial sedang dinonaktifkan Admin.', true);
                if (!pol.invite_enabled && invKey) return safeToast('Undangan Room sedang dinonaktifkan Admin.', true);
                const snap = getPlayerSnapshot();
                if (!snap.ready) return safeToast('Save karakter belum siap.', true);
                if (snap.locked) return safeToast('Akun sedang terkunci atau dibekukan sosial.', true);
                const roomId = String(roomIdRaw || '').trim().toUpperCase().replace(/^ROOM:/, '');
                if (!roomId) return safeToast('Masukkan kode Room tujuan.', true);

                state.busyAction = true;
                renderPortalBody();
                try {
                    const room = await kvGet(`room:${roomId}`);
                    if (!room || typeof room !== 'object') {
                        safeSfx('error');
                        return safeToast(`Room ${roomId} tidak ditemukan.`, true);
                    }
                    const roomStatusUpper = String(room.status || '').trim().toUpperCase();
                    if (roomStatusUpper === 'CLOSED') {
                        safeSfx('error');
                        return safeToast(room.closedReason ? `Room ditutup: ${room.closedReason}` : 'Room ini sudah ditutup.', true);
                    }
                    const members = Array.isArray(room.members) ? room.members.slice() : [];
                    const existingIdx = members.findIndex(m => normalizeAccountId(m.id) === snap.accountId);
                    if (existingIdx < 0) {
                        if (roomStatusUpper !== 'WAITING') {
                            safeSfx('error');
                            return safeToast('Room sudah dimulai.', true);
                        }
                        const maxP = Math.max(2, Math.min(pol.max_lobby_size, parseInt(room.maxPlayers, 10) || pol.max_lobby_size));
                        if (members.length >= maxP) {
                            safeSfx('error');
                            return safeToast('Room sudah penuh.', true);
                        }
                        members.push({
                            id: snap.accountId,
                            name: snap.name,
                            level: snap.level,
                            job: snap.job,
                            ready: false,
                            joinedAt: Date.now()
                        });
                    } else {
                        members[existingIdx] = {
                            ...members[existingIdx],
                            name: snap.name,
                            level: snap.level,
                            job: snap.job
                        };
                    }
                    const nextRoom = { ...room, members, updatedAt: Date.now() };
                    await kvSet(`room:${roomId}`, nextRoom);
                    if (invKey) {
                        try { await kvDelete(invKey); } catch (e) {}
                        state.roomInvites = state.roomInvites.filter(x => x.key !== invKey);
                        updateBadgeIndicators();
                    }
                    state.activeRoomId = roomId;
                    state.activeRoom = nextRoom;
                    state.activeRoomDigest = JSON.stringify(nextRoom);
                    saveActiveRoomSession(roomId);
                    startRoomPolling();
                    safeSfx('unlock');
                    safeToast(`✓ Bergabung ke Room ${roomId}!`);
                } catch (err) {
                    safeToast((err && err.message) || 'Gagal bergabung ke Room.', true);
                } finally {
                    state.busyAction = false;
                    renderPortal();
                }
            }

            async function toggleRoomReady() {
                if (!state.activeRoomId || state.busyAction) return;
                const snap = getPlayerSnapshot();
                state.busyAction = true;
                try {
                    const room = await kvGet(`room:${state.activeRoomId}`);
                    if (!room || !Array.isArray(room.members)) return;
                    const members = room.members.map(m => {
                        if (normalizeAccountId(m.id) === snap.accountId) {
                            return { ...m, ready: !m.ready };
                        }
                        return m;
                    });
                    const next = { ...room, members, updatedAt: Date.now() };
                    await kvSet(`room:${state.activeRoomId}`, next);
                    state.activeRoom = next;
                    state.activeRoomDigest = JSON.stringify(next);
                    safeSfx('click');
                } catch (err) {
                    safeToast((err && err.message) || 'Gagal memperbarui status siap.', true);
                } finally {
                    state.busyAction = false;
                    renderPortalBody();
                }
            }

            async function startLiveRoom() {
                if (!state.activeRoomId || state.busyAction) return;
                const snap = getPlayerSnapshot();
                state.busyAction = true;
                try {
                    const room = await kvGet(`room:${state.activeRoomId}`);
                    if (!room || normalizeAccountId(room.hostId) !== snap.accountId) {
                        return safeToast('Hanya Host yang dapat memulai Room.', true);
                    }
                    const next = { ...room, status: 'STARTED', startedAt: Date.now(), updatedAt: Date.now() };
                    await kvSet(`room:${state.activeRoomId}`, next);
                    state.activeRoom = next;
                    state.activeRoomDigest = JSON.stringify(next);
                    safeSfx('unlock');
                    safeToast('⚔️ Room dimulai! Semua anggota tersinkronisasi.');
                } catch (err) {
                    safeToast((err && err.message) || 'Gagal memulai Room.', true);
                } finally {
                    state.busyAction = false;
                    renderPortalBody();
                }
            }

            async function leaveLiveRoom() {
                if (!state.activeRoomId || state.busyAction) return;
                const snap = getPlayerSnapshot();
                const roomId = state.activeRoomId;
                state.busyAction = true;
                stopRoomPolling();
                try {
                    const room = await kvGet(`room:${roomId}`);
                    if (room && Array.isArray(room.members)) {
                        const remaining = room.members.filter(m => normalizeAccountId(m.id) !== snap.accountId);
                        if (remaining.length === 0 || normalizeAccountId(room.hostId) === snap.accountId) {
                            if (remaining.length === 0) {
                                await kvDelete(`room:${roomId}`);
                            } else {
                                const newHost = remaining[0];
                                await kvSet(`room:${roomId}`, {
                                    ...room,
                                    hostId: newHost.id,
                                    hostName: newHost.name,
                                    members: remaining,
                                    updatedAt: Date.now()
                                });
                            }
                        } else {
                            await kvSet(`room:${roomId}`, {
                                ...room,
                                members: remaining,
                                updatedAt: Date.now()
                            });
                        }
                    }
                } catch (e) {}
                state.activeRoomId = '';
                state.activeRoom = null;
                state.activeRoomDigest = '';
                saveActiveRoomSession('');
                state.busyAction = false;
                await loadRoomList();
                renderPortal();
            }

            // E. EVENT LIVE
            async function loadLiveEvents() {
                const keys = await kvList('event:');
                if (keys.length === 0) {
                    state.events = [];
                    return;
                }
                const entries = await kvGetMany(keys, 5);
                state.events = entries
                    .filter(e => e && e.value && typeof e.value === 'object')
                    .map(e => ({ key: e.key, ...e.value }))
                    .sort((a, b) => {
                        const aAct = a.active !== false ? 1 : 0;
                        const bAct = b.active !== false ? 1 : 0;
                        if (aAct !== bAct) return bAct - aAct;
                        return (Number(b.updatedAt) || Number(b.createdAt) || 0) - (Number(a.updatedAt) || Number(a.createdAt) || 0);
                    });
            }

            // ---------- SCREEN LOADER ----------
            async function loadScreenData(screenId, opts) {
                const forceStatus = opts && opts.withStatus;
                const silent = Boolean(opts && opts.silent);
                const targetRoomKey = getChatRoomKeyForScreen(screenId, state.activeChatFriendId);
                const shellAlreadyMounted = Boolean(targetRoomKey && hasMountedChatShell(getChatShellKey(targetRoomKey)));
                if (!silent && !shellAlreadyMounted) {
                    state.loading = true;
                    state.lastError = '';
                    renderPortalBody();
                }
                try {
                    if (forceStatus) {
                        state.backendStatus = await kvStatus();
                    }
                    if (screenId === 'shop') {
                        await loadLimitedShop();
                    } else if (screenId === 'goldreq') {
                        await syncAndClaimInbox(false);
                        await Promise.all([loadGoldRequests(), loadFriendsList({ onDemand: true })]);
                        if (state.activeChatFriendId) {
                            await Promise.all([
                                fetchPresenceMap([state.activeChatFriendId], { onDemand: true }),
                                loadFriendChatHistory(state.activeChatFriendId, { silent: true })
                            ]);
                            startChatPolling();
                        }
                    } else if (screenId === 'adminchat') {
                        await Promise.all([loadAdminProfile(), loadAdminChatHistory({ silent: true })]);
                        startChatPolling();
                    } else if (screenId === 'market') {
                        await syncAndClaimInbox(false);
                        await loadMarketplace();
                    } else if (screenId === 'room') {
                        await Promise.all([loadRoomInvites(), loadFriendsList({ onDemand: true })]);
                        const savedRoom = state.activeRoomId || loadActiveRoomSession();
                        if (savedRoom) {
                            state.activeRoomId = savedRoom;
                            await pollActiveRoomOnce(!silent);
                            if (state.activeRoomId) startRoomPolling();
                        } else {
                            await loadRoomList();
                        }
                    } else if (screenId === 'events') {
                        await loadLiveEvents();
                    }
                    state.lastError = '';
                } catch (err) {
                    if (!silent && !shellAlreadyMounted) {
                        state.lastError = (err && err.message) || 'Tidak dapat terhubung ke server Cloudflare Workers.';
                    }
                } finally {
                    if (!silent && !shellAlreadyMounted) {
                        state.loading = false;
                    }
                    const currentRoomKey = getActiveChatRoomKey();
                    const currentShellMounted = Boolean(currentRoomKey && hasMountedChatShell(getChatShellKey(currentRoomKey)));
                    if (currentShellMounted || isChatTypingOrDraftActive()) {
                        const isFirstRoomInit = currentRoomKey && !state.chatRoomScrolledInit[currentRoomKey];
                        if (isFirstRoomInit) state.chatRoomScrolledInit[currentRoomKey] = true;
                        updateChatViewIncremental(Boolean(isFirstRoomInit));
                        updateBadgeIndicators();
                    } else {
                        renderPortal();
                    }
                }
            }

            function updateBadgeIndicators() {
                const goldReqCount = state.goldRequests ? state.goldRequests.length : 0;
                const roomInvCount = state.roomInvites ? state.roomInvites.length : 0;
                const friendUnreadTotal = Object.values(state.friendUnreadMap || {}).reduce((acc, v) => acc + Math.max(0, parseInt(v, 10) || 0), 0);
                const adminUnread = Math.max(0, parseInt(state.adminUnreadCount, 10) || 0);
                const totalBadge = goldReqCount + roomInvCount + friendUnreadTotal + adminUnread;
                const badgeEls = document.querySelectorAll('[data-alta-kv-badge]');
                badgeEls.forEach(el => {
                    if (totalBadge > 0) {
                        el.textContent = String(totalBadge);
                        el.classList.remove('hidden');
                    } else {
                        el.classList.add('hidden');
                    }
                });
                const grSubBadge = document.getElementById('fr-badge-goldreq');
                if (grSubBadge) {
                    const grTotal = goldReqCount + friendUnreadTotal;
                    if (grTotal > 0) {
                        grSubBadge.textContent = String(grTotal);
                        grSubBadge.classList.remove('hidden');
                    } else {
                        grSubBadge.classList.add('hidden');
                    }
                }
                const admSubBadge = document.getElementById('fr-badge-adminchat');
                if (admSubBadge) {
                    if (adminUnread > 0) {
                        admSubBadge.textContent = String(adminUnread);
                        admSubBadge.classList.remove('hidden');
                    } else {
                        admSubBadge.classList.add('hidden');
                    }
                }
            }

            // ---------- STYLES & DOM SHELL ----------
            function ensureStylesInjected() {
                if (document.getElementById('alta-kv-portal-styles')) return;
                const style = document.createElement('style');
                style.id = 'alta-kv-portal-styles';
                style.textContent = `
                    #alta-kv-portal {
                        position: fixed;
                        inset: 0;
                        z-index: 65;
                        background: rgba(2, 6, 16, 0.88);
                        backdrop-filter: blur(8px);
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        padding: 12px;
                        font-family: 'JetBrains Mono', ui-monospace, monospace;
                    }
                    #alta-kv-portal.hidden {
                        display: none !important;
                    }
                    .akv-shell {
                        position: relative;
                        width: 100%;
                        max-width: 520px;
                        max-height: 92dvh;
                        background: linear-gradient(175deg, #0b1120 0%, #070b14 100%);
                        border: 1px solid rgba(245, 197, 66, 0.45);
                        border-radius: 14px;
                        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.78), 0 0 28px rgba(34, 211, 238, 0.12);
                        display: flex;
                        flex-direction: column;
                        overflow: hidden;
                        color: #f1f5f9;
                    }
                    .akv-header {
                        display: flex;
                        align-items: center;
                        justify-content: space-between;
                        gap: 8px;
                        padding: 12px 14px;
                        border-bottom: 1px solid rgba(148, 163, 184, 0.18);
                        background: rgba(15, 23, 42, 0.72);
                        flex-shrink: 0;
                    }
                    .akv-title-wrap {
                        min-width: 0;
                        flex: 1;
                    }
                    .akv-title {
                        font-size: 14px;
                        font-weight: 800;
                        color: #fef3c7;
                        letter-spacing: 0.04em;
                        white-space: nowrap;
                        overflow: hidden;
                        text-overflow: ellipsis;
                    }
                    .akv-sub {
                        font-size: 11px;
                        color: #94a3b8;
                        white-space: nowrap;
                        overflow: hidden;
                        text-overflow: ellipsis;
                    }
                    .akv-header-actions {
                        display: flex;
                        align-items: center;
                        gap: 6px;
                        flex-shrink: 0;
                    }
                    .akv-gold-readout {
                        font-size: 12px;
                        font-weight: 800;
                        color: #fcd34d;
                        background: rgba(69, 26, 3, 0.75);
                        border: 1px solid rgba(251, 191, 36, 0.48);
                        border-radius: 8px;
                        padding: 6px 9px;
                        font-variant-numeric: tabular-nums;
                        white-space: nowrap;
                    }
                    .akv-icon-btn {
                        min-width: 44px;
                        min-height: 44px;
                        display: inline-flex;
                        align-items: center;
                        justify-content: center;
                        border-radius: 10px;
                        border: 1px solid rgba(148, 163, 184, 0.28);
                        background: rgba(15, 23, 42, 0.9);
                        color: #e2e8f0;
                        font-size: 17px;
                        cursor: pointer;
                        position: relative;
                        touch-action: manipulation;
                        transition: background 0.15s ease, border-color 0.15s ease;
                    }
                    .akv-icon-btn:hover {
                        border-color: rgba(251, 191, 36, 0.65);
                        background: rgba(30, 41, 59, 0.95);
                    }
                    .akv-gear-dot {
                        position: absolute;
                        top: 6px;
                        right: 6px;
                        width: 8px;
                        height: 8px;
                        border-radius: 999px;
                        background: #f59e0b;
                        border: 1px solid #090d16;
                    }
                    .akv-menu-popover {
                        position: absolute;
                        top: 64px;
                        right: 12px;
                        width: min(300px, calc(100% - 24px));
                        max-height: calc(92dvh - 82px);
                        overflow-y: auto;
                        background: #0f172a;
                        border: 1px solid rgba(251, 191, 36, 0.55);
                        border-radius: 12px;
                        box-shadow: 0 20px 44px rgba(0, 0, 0, 0.85);
                        padding: 8px;
                        z-index: 20;
                    }
                    .akv-menu-popover.hidden {
                        display: none !important;
                    }
                    .akv-menu-section {
                        font-size: 10px;
                        font-weight: 800;
                        color: #94a3b8;
                        letter-spacing: 0.1em;
                        text-transform: uppercase;
                        padding: 6px 8px 4px;
                    }
                    .akv-menu-item {
                        width: 100%;
                        min-height: 44px;
                        display: flex;
                        align-items: center;
                        justify-content: space-between;
                        gap: 8px;
                        padding: 8px 10px;
                        border-radius: 8px;
                        border: 1px solid transparent;
                        background: transparent;
                        color: #e2e8f0;
                        font-size: 12px;
                        font-weight: 700;
                        text-align: left;
                        cursor: pointer;
                        touch-action: manipulation;
                    }
                    .akv-menu-item:hover {
                        background: rgba(30, 41, 59, 0.85);
                    }
                    .akv-menu-item.is-active {
                        background: rgba(245, 158, 11, 0.16);
                        border-color: rgba(251, 191, 36, 0.55);
                        color: #fef3c7;
                    }
                    .akv-menu-sep {
                        height: 1px;
                        background: rgba(148, 163, 184, 0.16);
                        margin: 6px 4px;
                    }
                    .akv-body {
                        padding: 14px;
                        overflow-y: auto;
                        flex: 1;
                        display: flex;
                        flex-direction: column;
                        gap: 12px;
                    }
                    .akv-card {
                        background: rgba(15, 23, 42, 0.82);
                        border: 1px solid rgba(148, 163, 184, 0.22);
                        border-radius: 10px;
                        padding: 12px;
                        display: flex;
                        flex-direction: column;
                        gap: 8px;
                    }
                    .akv-seg {
                        display: grid;
                        grid-template-columns: 1fr 1fr;
                        gap: 6px;
                        background: rgba(2, 6, 23, 0.85);
                        padding: 4px;
                        border-radius: 10px;
                        border: 1px solid rgba(148, 163, 184, 0.18);
                    }
                    .akv-seg-btn {
                        min-height: 44px;
                        border-radius: 8px;
                        font-size: 12px;
                        font-weight: 700;
                        color: #94a3b8;
                        background: transparent;
                        border: 1px solid transparent;
                        cursor: pointer;
                    }
                    .akv-seg-btn.is-active {
                        background: rgba(245, 158, 11, 0.2);
                        border-color: rgba(251, 191, 36, 0.55);
                        color: #fef3c7;
                    }
                    .akv-input, .akv-select {
                        width: 100%;
                        min-height: 44px;
                        background: #020617;
                        border: 1px solid rgba(148, 163, 184, 0.3);
                        border-radius: 8px;
                        padding: 10px 12px;
                        color: #f8fafc;
                        font-size: 13px;
                        outline: none;
                    }
                    .akv-input:focus, .akv-select:focus {
                        border-color: #22d3ee;
                    }
                    .akv-btn {
                        min-height: 44px;
                        padding: 10px 14px;
                        border-radius: 8px;
                        font-size: 12px;
                        font-weight: 800;
                        cursor: pointer;
                        border: 1px solid rgba(148, 163, 184, 0.32);
                        background: rgba(30, 41, 59, 0.9);
                        color: #f1f5f9;
                        display: inline-flex;
                        align-items: center;
                        justify-content: center;
                        gap: 6px;
                        touch-action: manipulation;
                    }
                    .akv-btn:disabled {
                        opacity: 0.45;
                        cursor: not-allowed;
                    }
                    .akv-btn-gold {
                        background: linear-gradient(135deg, #d97706 0%, #b45309 100%);
                        border-color: #fbbf24;
                        color: #fffbeb;
                    }
                    .akv-btn-emerald {
                        background: rgba(6, 78, 59, 0.85);
                        border-color: rgba(52, 211, 153, 0.6);
                        color: #d1fae5;
                    }
                    .akv-btn-rose {
                        background: rgba(136, 19, 55, 0.65);
                        border-color: rgba(251, 113, 133, 0.55);
                        color: #ffe4e6;
                    }
                    .akv-btn-cyan {
                        background: rgba(8, 51, 68, 0.85);
                        border-color: rgba(34, 211, 238, 0.55);
                        color: #cffafe;
                    }
                    .akv-row-between {
                        display: flex;
                        align-items: center;
                        justify-content: space-between;
                        gap: 8px;
                    }
                    .akv-empty {
                        text-align: center;
                        padding: 24px 12px;
                        color: #94a3b8;
                        font-size: 12px;
                    }
                    .akv-num {
                        font-variant-numeric: tabular-nums;
                    }
                    .akv-label {
                        font-size: 11px;
                        font-weight: 700;
                        color: #94a3b8;
                        margin-bottom: 4px;
                        display: block;
                    }
                    .akv-admin-card {
                        background: linear-gradient(135deg, rgba(15, 23, 42, 0.96) 0%, rgba(28, 25, 23, 0.94) 100%);
                        border: 1px solid rgba(251, 191, 36, 0.48);
                        border-radius: 12px;
                        padding: 12px;
                        display: flex;
                        align-items: center;
                        justify-content: space-between;
                        gap: 10px;
                    }
                    .akv-friend-card {
                        background: linear-gradient(160deg, rgba(11, 20, 38, 0.94) 0%, rgba(7, 13, 25, 0.98) 100%);
                        border: 1px solid rgba(34, 211, 238, 0.25);
                        border-radius: 12px;
                        padding: 12px;
                        display: flex;
                        flex-direction: column;
                        gap: 10px;
                        transition: border-color 0.16s ease;
                    }
                    .akv-friend-card.is-online {
                        border-color: rgba(52, 211, 153, 0.42);
                    }
                    .akv-avatar {
                        width: 42px;
                        height: 42px;
                        border-radius: 11px;
                        display: inline-flex;
                        align-items: center;
                        justify-content: center;
                        font-weight: 900;
                        font-size: 13px;
                        letter-spacing: 0.04em;
                        flex-shrink: 0;
                        position: relative;
                        background: linear-gradient(145deg, rgba(14, 116, 144, 0.45), rgba(15, 23, 42, 0.95));
                        border: 1px solid rgba(34, 211, 238, 0.45);
                        color: #cffafe;
                    }
                    .akv-avatar.is-admin {
                        background: linear-gradient(145deg, rgba(180, 83, 9, 0.55), rgba(30, 27, 20, 0.95));
                        border-color: rgba(251, 191, 36, 0.65);
                        color: #fef3c7;
                    }
                    .akv-status-dot {
                        display: inline-block;
                        width: 8px;
                        height: 8px;
                        border-radius: 999px;
                        flex-shrink: 0;
                    }
                    .akv-avatar-dot {
                        position: absolute;
                        right: -3px;
                        bottom: -3px;
                        width: 11px;
                        height: 11px;
                        border-radius: 999px;
                        border: 2px solid #070d19;
                    }
                    .akv-friend-actions {
                        display: grid;
                        grid-template-columns: 1fr 1fr auto;
                        gap: 6px;
                    }
                    @media (max-width: 360px) {
                        .akv-friend-actions {
                            grid-template-columns: 1fr 1fr;
                        }
                    }
                    .akv-chat-shell {
                        background: rgba(8, 14, 28, 0.94);
                        border: 1px solid rgba(34, 211, 238, 0.3);
                        border-radius: 12px;
                        overflow: hidden;
                        display: flex;
                        flex-direction: column;
                    }
                    .akv-chat-head {
                        padding: 10px 12px;
                        background: rgba(15, 23, 42, 0.88);
                        border-bottom: 1px solid rgba(148, 163, 184, 0.18);
                        display: flex;
                        align-items: center;
                        justify-content: space-between;
                        gap: 8px;
                    }
                    .akv-chat-scroll {
                        height: 290px;
                        max-height: 48dvh;
                        overflow-y: auto;
                        padding: 12px;
                        display: flex;
                        flex-direction: column;
                        gap: 8px;
                        background: rgba(2, 6, 23, 0.65);
                    }
                    .akv-msg-row {
                        display: flex;
                        flex-direction: column;
                        max-width: 84%;
                    }
                    .akv-msg-row.is-me {
                        align-self: flex-end;
                        align-items: flex-end;
                    }
                    .akv-msg-row.is-other {
                        align-self: flex-start;
                        align-items: flex-start;
                    }
                    .akv-msg-bubble {
                        padding: 8px 11px;
                        border-radius: 11px;
                        font-size: 12px;
                        line-height: 1.45;
                        word-break: break-word;
                    }
                    .akv-msg-row.is-me .akv-msg-bubble {
                        background: rgba(8, 51, 68, 0.92);
                        border: 1px solid rgba(34, 211, 238, 0.45);
                        color: #ecfeff;
                        border-bottom-right-radius: 3px;
                    }
                    .akv-msg-row.is-other .akv-msg-bubble {
                        background: rgba(30, 41, 59, 0.92);
                        border: 1px solid rgba(148, 163, 184, 0.28);
                        color: #f1f5f9;
                        border-bottom-left-radius: 3px;
                    }
                    .akv-msg-row.is-admin-msg .akv-msg-bubble {
                        background: rgba(69, 26, 3, 0.85);
                        border: 1px solid rgba(251, 191, 36, 0.52);
                        color: #fef3c7;
                        border-bottom-left-radius: 3px;
                    }
                    .akv-msg-meta {
                        font-size: 10px;
                        color: #94a3b8;
                        margin-top: 2px;
                        font-variant-numeric: tabular-nums;
                    }
                    .akv-chat-chips {
                        display: flex;
                        flex-wrap: wrap;
                        gap: 6px;
                        padding: 8px 10px;
                        border-top: 1px solid rgba(148, 163, 184, 0.14);
                        background: rgba(15, 23, 42, 0.55);
                    }
                    .akv-chip-btn {
                        min-height: 32px;
                        padding: 4px 10px;
                        border-radius: 8px;
                        font-size: 11px;
                        font-weight: 700;
                        border: 1px solid rgba(34, 211, 238, 0.35);
                        background: rgba(8, 51, 68, 0.55);
                        color: #cffafe;
                        cursor: pointer;
                    }
                    .akv-chip-btn.is-selected {
                        border-color: #fbbf24;
                        background: rgba(180, 83, 9, 0.45);
                        color: #fef3c7;
                    }
                    .akv-chat-compose {
                        display: flex;
                        gap: 8px;
                        padding: 10px;
                        border-top: 1px solid rgba(148, 163, 184, 0.18);
                        background: rgba(15, 23, 42, 0.9);
                    }
                    .akv-ticket-panel {
                        background: rgba(7, 13, 26, 0.92);
                        border-bottom: 1px solid rgba(56, 189, 248, 0.2);
                        padding: 8px 10px;
                        display: flex;
                        flex-direction: column;
                        gap: 8px;
                    }
                    .akv-ticket-head {
                        display: flex;
                        align-items: center;
                        justify-content: space-between;
                        gap: 8px;
                        flex-wrap: wrap;
                    }
                    .akv-ticket-form {
                        display: flex;
                        flex-direction: column;
                        gap: 6px;
                        padding: 8px;
                        border-radius: 10px;
                        background: rgba(15, 23, 42, 0.85);
                        border: 1px solid rgba(34, 211, 238, 0.28);
                    }
                    .akv-ticket-list {
                        display: flex;
                        flex-direction: column;
                        gap: 6px;
                        max-height: 155px;
                        overflow-y: auto;
                    }
                    .akv-ticket-card {
                        padding: 8px 10px;
                        border-radius: 10px;
                        background: rgba(15, 23, 42, 0.78);
                        border: 1px solid rgba(148, 163, 184, 0.22);
                        display: flex;
                        flex-direction: column;
                        gap: 4px;
                    }
                    .akv-ticket-status {
                        display: inline-flex;
                        align-items: center;
                        padding: 2px 7px;
                        border-radius: 6px;
                        font-size: 10px;
                        font-weight: 800;
                        border: 1px solid transparent;
                    }
                    .akv-ticket-status.is-pending { background: rgba(180, 83, 9, 0.25); color: #fcd34d; border-color: rgba(245, 158, 11, 0.4); }
                    .akv-ticket-status.is-processing { background: rgba(14, 116, 144, 0.3); color: #67e8f9; border-color: rgba(34, 211, 238, 0.45); }
                    .akv-ticket-status.is-completed { background: rgba(6, 95, 70, 0.35); color: #6ee7b7; border-color: rgba(16, 185, 129, 0.5); }
                    .akv-ticket-status.is-rejected { background: rgba(136, 19, 55, 0.35); color: #fda4af; border-color: rgba(244, 63, 94, 0.45); }
                `;
                document.head.appendChild(style);
            }

            function ensureModalMounted() {
                ensureStylesInjected();
                let root = document.getElementById('alta-kv-portal');
                if (root) return root;

                root = document.createElement('div');
                root.id = 'alta-kv-portal';
                root.className = 'hidden';
                root.setAttribute('role', 'dialog');
                root.setAttribute('aria-modal', 'true');
                root.innerHTML = `
                    <div class="akv-shell" id="akv-shell">
                        <header class="akv-header">
                            <div class="akv-title-wrap">
                                <div class="akv-title" id="akv-hdr-title">🛒 Pasar Resmi</div>
                                <div class="akv-sub" id="akv-hdr-sub">ID: -</div>
                            </div>
                            <div class="akv-header-actions">
                                <div class="akv-gold-readout" id="akv-hdr-gold">🪙 0</div>
                                <button type="button" id="akv-btn-gear" class="akv-icon-btn" aria-label="Menu dan Pengaturan" aria-expanded="false" title="Menu & Pengaturan">
                                    <span>⚙️</span>
                                    <span class="akv-gear-dot hidden" data-alta-kv-badge></span>
                                </button>
                                <button type="button" id="akv-btn-close" class="akv-icon-btn" aria-label="Tutup" title="Tutup">✕</button>
                            </div>
                        </header>
                        <nav id="akv-menu-popover" class="akv-menu-popover hidden" aria-label="Navigasi Fitur & Pengaturan"></nav>
                        <div id="akv-body" class="akv-body"></div>
                    </div>
                `;
                document.body.appendChild(root);

                root.addEventListener('click', (e) => {
                    if (e.target === root) closePortal();
                });
                document.getElementById('akv-btn-close').addEventListener('click', () => closePortal());
                document.getElementById('akv-btn-gear').addEventListener('click', (e) => {
                    e.stopPropagation();
                    state.menuOpen = !state.menuOpen;
                    renderPortalMenu();
                });
                document.getElementById('akv-shell').addEventListener('click', (e) => {
                    const pop = document.getElementById('akv-menu-popover');
                    const gear = document.getElementById('akv-btn-gear');
                    if (state.menuOpen && pop && !pop.contains(e.target) && gear && !gear.contains(e.target)) {
                        state.menuOpen = false;
                        renderPortalMenu();
                    }
                });
                return root;
            }

            // ---------- RENDERING ----------
            function renderPortalHeader() {
                const meta = SCREEN_META[state.activeScreen] || SCREEN_META.goldreq;
                const snap = getPlayerSnapshot();
                const titleEl = document.getElementById('akv-hdr-title');
                const subEl = document.getElementById('akv-hdr-sub');
                const goldEl = document.getElementById('akv-hdr-gold');
                if (titleEl) titleEl.textContent = `${meta.icon} ${meta.label}`;
                if (subEl) subEl.textContent = `${snap.name} • ${snap.accountId}`;
                if (goldEl) goldEl.textContent = `🪙 ${formatNumber(snap.gold)}`;
                updateBadgeIndicators();
            }

            function renderPortalMenu() {
                const pop = document.getElementById('akv-menu-popover');
                const gear = document.getElementById('akv-btn-gear');
                if (!pop || !gear) return;
                gear.setAttribute('aria-expanded', state.menuOpen ? 'true' : 'false');
                if (!state.menuOpen) {
                    pop.classList.add('hidden');
                    return;
                }
                pop.classList.remove('hidden');
                const snap = getPlayerSnapshot();
                const reqBadge = state.goldRequests.length > 0
                    ? `<span style="background:#f59e0b;color:#090d16;border-radius:999px;padding:1px 7px;font-size:10px;font-weight:900;">${state.goldRequests.length}</span>`
                    : '';
                const admBadge = state.adminUnreadCount > 0
                    ? `<span style="background:#f59e0b;color:#090d16;border-radius:999px;padding:1px 7px;font-size:10px;font-weight:900;">${state.adminUnreadCount}</span>`
                    : '';

                const navOrder = ['goldreq', 'adminchat', 'market', 'room', 'events'];
                const navHtml = navOrder.map(k => {
                    const m = SCREEN_META[k];
                    const active = state.activeScreen === k ? ' is-active' : '';
                    const extra = k === 'goldreq' ? reqBadge : (k === 'adminchat' ? admBadge : '');
                    return `<button type="button" class="akv-menu-item${active}" data-akv-nav="${k}">
                        <span>${m.icon} ${escapeHtml(m.label)}</span>
                        ${extra}
                    </button>`;
                }).join('');

                const connTxt = state.backendStatus && state.backendStatus.connected
                    ? '<span style="color:#34d399;font-size:11px;">Online</span>'
                    : '<span style="color:#94a3b8;font-size:11px;">Cek</span>';

                pop.innerHTML = `
                    <div class="akv-menu-section">Pilih Fitur (1 Layar)</div>
                    ${navHtml}
                    <div class="akv-menu-sep"></div>
                    <div class="akv-menu-section">Pengaturan Sekunder</div>
                    <button type="button" class="akv-menu-item" data-akv-action="sync">
                        <span>🔄 Segarkan &amp; Klaim Inbox</span>
                    </button>
                    <button type="button" class="akv-menu-item" data-akv-action="status">
                        <span>📡 Status Server Workers</span>
                        ${connTxt}
                    </button>
                    <button type="button" class="akv-menu-item" data-akv-action="copyid">
                        <span>📋 Salin ID (${escapeHtml(snap.accountId)})</span>
                    </button>
                    <button type="button" class="akv-menu-item" data-akv-action="toggle-ended">
                        <span>👁️ Event Selesai: ${state.showEndedEvents ? 'Tampil' : 'Sembunyi'}</span>
                    </button>
                `;

                pop.querySelectorAll('[data-akv-nav]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const target = btn.getAttribute('data-akv-nav');
                        switchScreen(target);
                    });
                });
                pop.querySelectorAll('[data-akv-action]').forEach(btn => {
                    btn.addEventListener('click', async () => {
                        const act = btn.getAttribute('data-akv-action');
                        state.menuOpen = false;
                        renderPortalMenu();
                        if (act === 'sync') {
                            await syncAndClaimInbox(true);
                            await loadScreenData(state.activeScreen);
                        } else if (act === 'status') {
                            try {
                                const st = await kvStatus();
                                state.backendStatus = st;
                                safeToast(st && st.connected ? '✓ Cloudflare Workers terhubung!' : 'Server merespons tanpa status aktif.', !(st && st.connected));
                            } catch (e) {
                                safeToast('Gagal menghubungi Cloudflare Workers.', true);
                            }
                            renderPortalMenu();
                        } else if (act === 'copyid') {
                            try {
                                await navigator.clipboard.writeText(snap.accountId);
                                safeToast(`✓ ID ${snap.accountId} disalin!`);
                            } catch (e) {
                                safeToast(`ID Akun Anda: ${snap.accountId}`);
                            }
                        } else if (act === 'toggle-ended') {
                            state.showEndedEvents = !state.showEndedEvents;
                            savePrefs();
                            renderPortalBody();
                        }
                    });
                });
            }

            function renderShopScreen(body) {
                body.innerHTML = `
                    <div class="akv-card akv-empty" style="gap:10px;">
                        <div style="font-weight:800;color:#fde68a;">Toko telah digabung ke Pasar &rarr; Toko!</div>
                        <div style="font-size:11px;color:#94a3b8;">Seluruh item resmi kini tersedia terpusat dalam 1 layar Pasar agar stok selalu sinkron.</div>
                        <button type="button" id="akv-go-main-toko" class="akv-btn akv-btn-gold">🛒 Buka Pasar &rarr; Toko</button>
                    </div>
                `;
                const goBtn = document.getElementById('akv-go-main-toko');
                if (goBtn) {
                    goBtn.addEventListener('click', () => {
                        closePortal();
                        if (typeof globalScope.selectScreenFromDropdown === 'function') globalScope.selectScreenFromDropdown('menara:toko:shop');
                        else if (typeof globalScope.switchView === 'function') globalScope.switchView('toko');
                    });
                }
            }

            function buildAdminSummaryCardHtml() {
                const adm = getAdminPresenceMeta();
                const unread = Math.max(0, parseInt(state.adminUnreadCount, 10) || 0);
                const unreadBadge = unread > 0
                    ? `<span style="background:#f59e0b;color:#090d16;border-radius:999px;padding:1px 6px;font-size:10px;font-weight:900;">${unread}</span>`
                    : '';
                return `
                    <div class="akv-admin-card">
                        <div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1;">
                            <div class="akv-avatar is-admin">
                                <span>GM</span>
                                <span class="akv-avatar-dot" style="background:${adm.dotColor};${adm.online ? 'box-shadow:0 0 8px #22c55e;' : ''}"></span>
                            </div>
                            <div style="min-width:0;">
                                <div style="font-size:13px;font-weight:800;color:#fef3c7;word-break:break-word;">${escapeHtml(adm.adminName)}</div>
                                <div style="font-size:11px;color:#cbd5e1;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                                    <span>${escapeHtml(adm.adminTitle)}</span>
                                    <span aria-hidden="true">·</span>
                                    <span style="display:inline-flex;align-items:center;gap:4px;color:${adm.color};font-weight:700;">
                                        <span class="akv-status-dot" style="background:${adm.dotColor};${adm.online ? 'box-shadow:0 0 6px #22c55e;' : ''}"></span>
                                        ${escapeHtml(adm.label)}
                                    </span>
                                </div>
                            </div>
                        </div>
                        <button type="button" id="akv-btn-open-adminchat" class="akv-btn akv-btn-gold" style="min-height:42px;padding:8px 12px;flex-shrink:0;">
                            <span>💬 Chat Admin</span>${unreadBadge}
                        </button>
                    </div>
                `;
            }

            function renderMessagesHtml(msgs, myId, isAdminThread) {
                if (!Array.isArray(msgs) || msgs.length === 0) {
                    return `<div class="akv-empty" style="margin:auto;">${isAdminThread ? 'Belum ada pesan dengan Admin. Pilih tag di bawah atau tulis pesan Anda.' : 'Belum ada riwayat chat. Kirim sapaan pertama ke teman Anda!'}</div>`;
                }
                return msgs.map(m => {
                    const isMe = isAdminThread
                        ? (m.senderRole !== 'admin')
                        : (normalizeAccountId(m.fromId) === myId);
                    const rowClass = isMe ? 'is-me' : (isAdminThread ? 'is-other is-admin-msg' : 'is-other');
                    const senderLbl = isMe
                        ? 'Anda'
                        : escapeHtml(m.senderName || m.fromName || (isAdminThread ? getAdminPresenceMeta().adminName : m.fromId || 'Teman'));
                    const tagPrefix = (isAdminThread && m.tag)
                        ? `<div style="font-size:10px;font-weight:800;color:#fbbf24;margin-bottom:2px;">[${escapeHtml(m.tag)}]</div>`
                        : '';
                    return `
                        <div class="akv-msg-row ${rowClass}">
                            <div class="akv-msg-bubble">
                                ${tagPrefix}
                                <div>${escapeHtml(m.text || '')}</div>
                            </div>
                            <div class="akv-msg-meta">${senderLbl} · ${escapeHtml(formatClockTime(m.createdAt) || formatTimeAgo(m.createdAt))}</div>
                        </div>
                    `;
                }).join('');
            }

            function computeMessagesDigest(msgs) {
                if (!Array.isArray(msgs) || msgs.length === 0) return '0:empty';
                const last = msgs[msgs.length - 1] || {};
                return `${msgs.length}:${last.id || ''}:${last.createdAt || ''}`;
            }

            function updateChatViewIncremental(forceScrollBottom) {
                const containers = getActiveChatContainers();
                if (!containers.length) return;
                const snap = getPlayerSnapshot();
                const isAdminThread = state.activeScreen === 'adminchat';
                const roomKey = isAdminThread ? 'admin' : normalizeAccountId(state.activeChatFriendId);
                const msgs = isAdminThread ? state.adminChatMessages : state.friendChatMessages;
                const digest = computeMessagesDigest(msgs);
                const prevDigest = isAdminThread ? state.lastAdminChatDigest : state.lastChatDigest;
                const msgBoxId = isAdminThread ? 'adminChatMessages' : 'friendChatMessages';

                containers.forEach(container => {
                    const msgBox = container.querySelector('#' + msgBoxId) || container.querySelector('.akv-chat-scroll');
                    if (!msgBox) return;
                    const prevScrollTop = msgBox.scrollTop;
                    const prevScrollDiff = msgBox.scrollHeight - msgBox.scrollTop - msgBox.clientHeight;
                    const wasNearBottom = prevScrollDiff <= 64;

                    if (digest !== prevDigest) {
                        msgBox.innerHTML = renderMessagesHtml(msgs, snap.accountId, isAdminThread);
                        if (forceScrollBottom || wasNearBottom) {
                            msgBox.scrollTop = msgBox.scrollHeight;
                        } else {
                            msgBox.scrollTop = prevScrollTop;
                        }
                        if (roomKey) state.chatScrollTopMap[roomKey] = msgBox.scrollTop;
                    } else if (forceScrollBottom) {
                        msgBox.scrollTop = msgBox.scrollHeight;
                        if (roomKey) state.chatScrollTopMap[roomKey] = msgBox.scrollTop;
                    }

                    const statusEl = container.querySelector('#akv-chat-status-line');
                    const nameEl = container.querySelector('#akv-chat-peer-name');
                    if (isAdminThread) {
                        const adm = getAdminPresenceMeta();
                        const nextStatusHtml = `<span class="akv-status-dot" style="background:${adm.dotColor};${adm.online ? 'box-shadow:0 0 6px #22c55e;' : ''}"></span> <span style="color:${adm.color};font-weight:700;">${escapeHtml(adm.label)}</span> · ${escapeHtml(adm.adminTitle)}`;
                        if (statusEl && statusEl.innerHTML !== nextStatusHtml) statusEl.innerHTML = nextStatusHtml;
                        if (nameEl && nameEl.textContent !== adm.adminName) nameEl.textContent = adm.adminName;
                    } else if (state.activeChatFriendId) {
                        const fObj = state.friends.find(x => x.id === state.activeChatFriendId) || { id: state.activeChatFriendId };
                        const fm = getFriendLiveMeta(fObj);
                        const nextStatusHtml = `<span class="akv-status-dot" style="background:${fm.presMeta.dotColor};${fm.presMeta.online ? 'box-shadow:0 0 6px #22c55e;' : ''}"></span> <span style="color:${fm.presMeta.color};font-weight:700;">${escapeHtml(fm.presMeta.label)}</span> · Lv.${fm.level} ${escapeHtml(fm.job)} · ${escapeHtml(fm.id)}`;
                        if (statusEl && statusEl.innerHTML !== nextStatusHtml) statusEl.innerHTML = nextStatusHtml;
                        if (nameEl && nameEl.textContent !== fm.name) nameEl.textContent = fm.name;
                    }
                });

                if (digest !== prevDigest) {
                    if (isAdminThread) state.lastAdminChatDigest = digest;
                    else state.lastChatDigest = digest;
                }
                if (isAdminThread) {
                    updateAdminTicketsIncremental();
                }
            }

            function computeTicketsDigest(tickets) {
                if (!Array.isArray(tickets) || tickets.length === 0) return '0:empty';
                return tickets.map(t => `${t.id || ''}:${t.status || ''}:${t.claimed ? 1 : 0}:${t.rewardGold || 0}:${t.rewardItemId || ''}:${t.updatedAt || 0}`).join('|');
            }

            function renderTicketListHtml(tickets) {
                const list = Array.isArray(tickets) ? tickets : [];
                if (list.length === 0) {
                    return `<div style="font-size:11px;color:#94a3b8;">Belum ada tiket request. Klik "+ Buat Tiket" untuk mengirim permintaan terstruktur.</div>`;
                }
                const statusMeta = {
                    pending: { cls: 'is-pending', label: 'Menunggu Admin' },
                    processing: { cls: 'is-processing', label: 'Sedang Diproses' },
                    completed: { cls: 'is-completed', label: 'Selesai' },
                    rejected: { cls: 'is-rejected', label: 'Ditolak' }
                };
                return list.map(t => {
                    const sm = statusMeta[t.status] || statusMeta.pending;
                    const rewardParts = [];
                    if (Number(t.rewardGold) > 0) rewardParts.push(`🪙 ${formatNumber(t.rewardGold)} Gold`);
                    if (t.rewardItemId) rewardParts.push(`${escapeHtml(t.rewardItemIcon || '🎁')} ${escapeHtml(t.rewardItemName || t.rewardItemId)} ×${Math.max(1, parseInt(t.rewardQty, 10) || 1)}`);
                    const rewardLine = rewardParts.length > 0
                        ? `<div style="font-size:11px;color:#fcd34d;font-weight:700;">Hadiah: ${rewardParts.join(' · ')}</div>`
                        : '';
                    const noteLine = t.adminNote
                        ? `<div style="font-size:11px;color:#cbd5e1;">Catatan Admin: ${escapeHtml(t.adminNote)}</div>`
                        : '';
                    const canClaim = t.status === 'completed' && !t.claimed && (Number(t.rewardGold) > 0 || Boolean(t.rewardItemId));
                    const claimBtn = canClaim
                        ? `<button type="button" class="akv-btn akv-btn-gold" style="min-height:36px;padding:4px 10px;font-size:11px;align-self:flex-start;" data-claim-ticket="${escapeHtml(t.id)}" ${state.ticketBusy ? 'disabled' : ''}>🎁 Klaim Hadiah</button>`
                        : (t.claimed ? `<span style="font-size:10px;font-weight:800;color:#34d399;">✓ Hadiah Sudah Diklaim</span>` : '');
                    return `
                        <div class="akv-ticket-card">
                            <div class="akv-row-between">
                                <span style="font-size:11px;font-weight:800;color:#67e8f9;">${escapeHtml(t.category || 'Request')}</span>
                                <span class="akv-ticket-status ${sm.cls}">${sm.label}</span>
                            </div>
                            <div style="font-size:12px;color:#f1f5f9;line-height:1.35;word-break:break-word;">${escapeHtml(t.detail || '')}</div>
                            ${rewardLine}
                            ${noteLine}
                            ${claimBtn}
                        </div>
                    `;
                }).join('');
            }

            function bindTicketClaimButtons(container) {
                if (!container) return;
                container.querySelectorAll('[data-claim-ticket]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        claimAdminTicketReward(btn.getAttribute('data-claim-ticket'));
                    });
                });
            }

            function updateAdminTicketsIncremental(forceUpdate = false) {
                const containers = getActiveChatContainers();
                if (!containers.length) return;
                const tickets = Array.isArray(state.adminTickets) ? state.adminTickets : [];
                const digest = computeTicketsDigest(tickets);
                if (!forceUpdate && digest === state.lastAdminTicketsDigest) return;

                let updatedAny = false;
                containers.forEach(c => {
                    const listEl = c.querySelector('#akv-ticket-list');
                    const countEl = c.querySelector('#akv-ticket-count');
                    const formEl = c.querySelector('#akv-ticket-form');
                    const toggleBtn = c.querySelector('#akv-ticket-toggle-form');
                    if (formEl) formEl.classList.toggle('hidden', !state.ticketFormOpen);
                    if (toggleBtn) toggleBtn.textContent = state.ticketFormOpen ? '✕ Tutup Form' : '➕ Buat Tiket';
                    if (countEl) countEl.textContent = `(${tickets.length})`;
                    if (!listEl) return;
                    if (typeof document !== 'undefined' && document.activeElement && listEl.contains(document.activeElement)) return;
                    listEl.innerHTML = renderTicketListHtml(tickets);
                    bindTicketClaimButtons(listEl);
                    updatedAny = true;
                });
                if (updatedAny) {
                    state.lastAdminTicketsDigest = digest;
                }
            }

            function renderFriendChatRoom(body) {
                const snap = getPlayerSnapshot();
                const friendObj = state.friends.find(x => x.id === state.activeChatFriendId) || { id: state.activeChatFriendId, name: state.activeChatFriendId };
                const fm = getFriendLiveMeta(friendObj);
                const roomKey = fm.id;
                const shellKey = getChatShellKey(roomKey);

                const existingShell = body.querySelector(`.akv-chat-shell[data-chat-shell-key="${shellKey}"]`);
                if (existingShell) {
                    const existingInp = existingShell.querySelector('#akv-chat-input');
                    const savedDraft = getChatDraft(roomKey);
                    if (existingInp && document.activeElement !== existingInp && existingInp.value === '' && savedDraft) {
                        existingInp.value = savedDraft;
                    }
                    const isFirstScroll = !state.chatRoomScrolledInit[roomKey];
                    if (isFirstScroll) state.chatRoomScrolledInit[roomKey] = true;
                    updateChatViewIncremental(isFirstScroll);
                    return;
                }

                const msgHtml = renderMessagesHtml(state.friendChatMessages, snap.accountId, false);
                state.lastChatDigest = computeMessagesDigest(state.friendChatMessages);

                body.innerHTML = `
                    <div class="akv-chat-shell" data-chat-shell-key="${escapeHtml(shellKey)}">
                        <div class="akv-chat-head">
                            <div style="display:flex;align-items:center;gap:9px;min-width:0;flex:1;">
                                <button type="button" id="akv-chat-back" class="akv-btn" style="min-height:40px;min-width:40px;padding:6px 10px;">←</button>
                                <div class="akv-avatar" style="width:38px;height:38px;">
                                    <span>${escapeHtml(getAvatarInitials(fm.name, fm.id))}</span>
                                    <span class="akv-avatar-dot" style="background:${fm.presMeta.dotColor};"></span>
                                </div>
                                <div style="min-width:0;">
                                    <div id="akv-chat-peer-name" style="font-size:13px;font-weight:800;color:#fef3c7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(fm.name)}</div>
                                    <div id="akv-chat-status-line" style="font-size:11px;color:#94a3b8;display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                                        <span class="akv-status-dot" style="background:${fm.presMeta.dotColor};${fm.presMeta.online ? 'box-shadow:0 0 6px #22c55e;' : ''}"></span>
                                        <span style="color:${fm.presMeta.color};font-weight:700;">${escapeHtml(fm.presMeta.label)}</span>
                                        <span>· Lv.${fm.level} ${escapeHtml(fm.job)} · ${escapeHtml(fm.id)}</span>
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div id="friendChatMessages" class="akv-chat-scroll">${msgHtml}</div>
                        <div class="akv-chat-chips">
                            <button type="button" class="akv-chip-btn" data-fchat-quick="invite">[Ajak Mabar Room]</button>
                            <button type="button" class="akv-chip-btn" data-fchat-quick="gold">[Minta Gold]</button>
                            <button type="button" class="akv-chip-btn" data-fchat-quick="halo">[Halo!]</button>
                        </div>
                        <div class="akv-chat-compose">
                            <input id="akv-chat-input" type="text" maxlength="500" class="akv-input" style="flex:1;min-height:44px;font-size:14px;" placeholder="Tulis pesan ke ${escapeHtml(fm.name)}..." autocomplete="off">
                            <button type="button" id="akv-chat-send" class="akv-btn akv-btn-gold" style="min-height:44px;padding:8px 14px;">Kirim</button>
                        </div>
                    </div>
                `;

                const msgBox = body.querySelector('#friendChatMessages');
                if (msgBox) {
                    msgBox.scrollTop = msgBox.scrollHeight;
                    state.chatRoomScrolledInit[roomKey] = true;
                    state.chatScrollTopMap[roomKey] = msgBox.scrollTop;
                    msgBox.addEventListener('scroll', () => {
                        state.chatScrollTopMap[roomKey] = msgBox.scrollTop;
                    }, { passive: true });
                }

                const backBtn = body.querySelector('#akv-chat-back');
                if (backBtn) {
                    backBtn.addEventListener('click', () => {
                        state.activeChatFriendId = '';
                        stopChatPolling();
                        renderPortalBody();
                    });
                }

                const inp = body.querySelector('#akv-chat-input');
                const sendBtn = body.querySelector('#akv-chat-send');
                if (inp) {
                    const restored = getChatDraft(roomKey);
                    if (restored) inp.value = restored;
                    inp.addEventListener('input', () => {
                        setChatDraft(roomKey, inp.value);
                    });
                }
                const handleSend = async () => {
                    if (!inp || state.chatSending) return;
                    const rawVal = inp.value;
                    const val = rawVal.trim();
                    if (!val) return;
                    setChatDraft(roomKey, rawVal);
                    if (sendBtn) sendBtn.disabled = true;
                    const ok = await sendFriendChatMessage(fm.id, val, 'text');
                    if (sendBtn) sendBtn.disabled = false;
                    if (ok) {
                        clearChatDraft(roomKey);
                        if (inp.value === rawVal) inp.value = '';
                        updateChatViewIncremental(true);
                    } else {
                        setChatDraft(roomKey, inp.value);
                    }
                };
                if (sendBtn) sendBtn.addEventListener('click', handleSend);
                if (inp) {
                    inp.addEventListener('keydown', (e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            handleSend();
                        }
                    });
                }

                body.querySelectorAll('[data-fchat-quick]').forEach(btn => {
                    btn.addEventListener('click', async () => {
                        const mode = btn.getAttribute('data-fchat-quick');
                        if (mode === 'halo') {
                            await sendFriendChatMessage(fm.id, `Halo ${fm.name}! Ayo lanjut petualangan di Menara ALTA!`, 'text');
                        } else if (mode === 'invite') {
                            const rCode = state.activeRoomId || '';
                            const msgTxt = rCode
                                ? `Ayo mabar bareng di Room Live [${rCode}]!`
                                : 'Ayo mabar Room Live bareng sekarang! Buka tab Room Live ya.';
                            await sendFriendChatMessage(fm.id, msgTxt, 'room_invite', rCode);
                        } else if (mode === 'gold') {
                            state.activeChatFriendId = '';
                            stopChatPolling();
                            state.goldReqSubTab = 'send';
                            renderPortalBody();
                            const reqInp = document.getElementById('akv-req-friend-id');
                            if (reqInp) reqInp.value = fm.id;
                        }
                    });
                });
            }

            function renderAdminChatScreen(body) {
                const snap = getPlayerSnapshot();
                const adm = getAdminPresenceMeta();
                const roomKey = 'admin';
                const shellKey = getChatShellKey(roomKey);
                const tags = ['Request Item', 'Request Skill', 'Request Gold', 'Lapor Bug'];
                const ticketCats = ['Request Hadiah', 'Request Item', 'Tambah Item Toko', 'Request Izin Musik MP3'];

                const existingShell = body.querySelector(`.akv-chat-shell[data-chat-shell-key="${shellKey}"]`);
                if (existingShell) {
                    existingShell.querySelectorAll('[data-adm-tag]').forEach(b => {
                        b.classList.toggle('is-selected', b.getAttribute('data-adm-tag') === state.adminChatTag);
                    });
                    const existingInp = existingShell.querySelector('#akv-chat-input');
                    if (existingInp) {
                        const targetPh = state.adminChatTag ? `Tulis detail ${state.adminChatTag}...` : 'Tulis pesan ke Admin ALTA...';
                        if (existingInp.placeholder !== targetPh) existingInp.placeholder = targetPh;
                        const savedDraft = getChatDraft(roomKey);
                        if (document.activeElement !== existingInp && existingInp.value === '' && savedDraft) {
                            existingInp.value = savedDraft;
                        }
                    }
                    const existingTkInp = existingShell.querySelector('#akv-ticket-detail');
                    if (existingTkInp && document.activeElement !== existingTkInp && existingTkInp.value === '' && state.ticketDraft && state.ticketDraft.detail) {
                        existingTkInp.value = state.ticketDraft.detail;
                    }
                    const isFirstScroll = !state.chatRoomScrolledInit[roomKey];
                    if (isFirstScroll) state.chatRoomScrolledInit[roomKey] = true;
                    updateChatViewIncremental(isFirstScroll);
                    return;
                }

                const msgHtml = renderMessagesHtml(state.adminChatMessages, snap.accountId, true);
                state.lastAdminChatDigest = computeMessagesDigest(state.adminChatMessages);
                const ticketsHtml = renderTicketListHtml(state.adminTickets);
                state.lastAdminTicketsDigest = computeTicketsDigest(state.adminTickets);
                const curTkCat = (state.ticketDraft && state.ticketDraft.category) || 'Request Hadiah';

                body.innerHTML = `
                    <div class="akv-chat-shell" data-chat-shell-key="${shellKey}">
                        <div class="akv-chat-head">
                            <div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1;">
                                <div class="akv-avatar is-admin" style="width:40px;height:40px;">
                                    <span>GM</span>
                                    <span class="akv-avatar-dot" style="background:${adm.dotColor};${adm.online ? 'box-shadow:0 0 8px #22c55e;' : ''}"></span>
                                </div>
                                <div style="min-width:0;">
                                    <div id="akv-chat-peer-name" style="font-size:13px;font-weight:800;color:#fef3c7;">${escapeHtml(adm.adminName)}</div>
                                    <div id="akv-chat-status-line" style="font-size:11px;color:#94a3b8;display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                                        <span class="akv-status-dot" style="background:${adm.dotColor};${adm.online ? 'box-shadow:0 0 6px #22c55e;' : ''}"></span>
                                        <span style="color:${adm.color};font-weight:700;">${escapeHtml(adm.label)}</span>
                                        <span>· ${escapeHtml(adm.adminTitle)}</span>
                                    </div>
                                </div>
                            </div>
                            <button type="button" id="akv-admchat-refresh" class="akv-btn" style="min-height:40px;min-width:40px;padding:6px 10px;">🔄</button>
                        </div>
                        <div style="padding:7px 12px;background:rgba(15,23,42,0.7);border-bottom:1px solid rgba(148,163,184,0.14);font-size:11px;color:#cbd5e1;">
                            Info terlampir otomatis: <strong style="color:#fcd34d;">${escapeHtml(snap.name)}</strong> (${escapeHtml(snap.accountId)} · Lv.${snap.level} ${escapeHtml(snap.job)})
                        </div>
                        <div id="akv-ticket-panel" class="akv-ticket-panel">
                            <div class="akv-ticket-head">
                                <span style="font-size:12px;font-weight:800;color:#67e8f9;">📋 Tiket Request Saya <span id="akv-ticket-count">(${(state.adminTickets || []).length})</span></span>
                                <button type="button" id="akv-ticket-toggle-form" class="akv-btn akv-btn-cyan" style="min-height:32px;padding:4px 10px;font-size:11px;">${state.ticketFormOpen ? '✕ Tutup Form' : '➕ Buat Tiket'}</button>
                            </div>
                            <div id="akv-ticket-form" class="akv-ticket-form ${state.ticketFormOpen ? '' : 'hidden'}">
                                <div style="display:flex;gap:5px;flex-wrap:wrap;">
                                    ${ticketCats.map(cat => `<button type="button" class="akv-chip-btn ${curTkCat === cat ? 'is-selected' : ''}" data-tk-cat="${escapeHtml(cat)}">${escapeHtml(cat)}</button>`).join('')}
                                </div>
                                <div style="display:flex;gap:6px;">
                                    <input id="akv-ticket-detail" type="text" maxlength="500" class="akv-input" style="flex:1;min-height:40px;font-size:12px;" placeholder="Jelaskan request kamu untuk Admin..." value="${escapeHtml((state.ticketDraft && state.ticketDraft.detail) || '')}" autocomplete="off">
                                    <button type="button" id="akv-ticket-submit" class="akv-btn akv-btn-gold" style="min-height:40px;padding:6px 12px;font-size:12px;">Kirim</button>
                                </div>
                            </div>
                            <div id="akv-ticket-list" class="akv-ticket-list">${ticketsHtml}</div>
                        </div>
                        <div id="adminChatMessages" class="akv-chat-scroll">${msgHtml}</div>
                        <div class="akv-chat-chips">
                            ${tags.map(t => `<button type="button" class="akv-chip-btn ${state.adminChatTag === t ? 'is-selected' : ''}" data-adm-tag="${escapeHtml(t)}">[${escapeHtml(t)}]</button>`).join('')}
                        </div>
                        <div class="akv-chat-compose">
                            <input id="akv-chat-input" type="text" maxlength="800" class="akv-input" style="flex:1;min-height:44px;font-size:14px;" placeholder="${state.adminChatTag ? `Tulis detail ${escapeHtml(state.adminChatTag)}...` : 'Tulis pesan ke Admin ALTA...'}" autocomplete="off">
                            <button type="button" id="akv-chat-send" class="akv-btn akv-btn-gold" style="min-height:44px;padding:8px 14px;">Kirim</button>
                        </div>
                    </div>
                `;

                const tkToggle = body.querySelector('#akv-ticket-toggle-form');
                const tkForm = body.querySelector('#akv-ticket-form');
                const tkDetailInp = body.querySelector('#akv-ticket-detail');
                const tkSubmitBtn = body.querySelector('#akv-ticket-submit');
                const tkListEl = body.querySelector('#akv-ticket-list');
                bindTicketClaimButtons(tkListEl);

                if (tkToggle && tkForm) {
                    tkToggle.addEventListener('click', () => {
                        state.ticketFormOpen = !state.ticketFormOpen;
                        tkForm.classList.toggle('hidden', !state.ticketFormOpen);
                        tkToggle.textContent = state.ticketFormOpen ? '✕ Tutup Form' : '➕ Buat Tiket';
                        if (state.ticketFormOpen && tkDetailInp) tkDetailInp.focus();
                    });
                }
                body.querySelectorAll('[data-tk-cat]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const cat = btn.getAttribute('data-tk-cat') || 'Request Hadiah';
                        if (!state.ticketDraft) state.ticketDraft = { category: cat, detail: '' };
                        state.ticketDraft.category = cat;
                        body.querySelectorAll('[data-tk-cat]').forEach(b => b.classList.toggle('is-selected', b.getAttribute('data-tk-cat') === cat));
                    });
                });
                if (tkDetailInp) {
                    tkDetailInp.addEventListener('input', () => {
                        if (!state.ticketDraft) state.ticketDraft = { category: 'Request Hadiah', detail: '' };
                        state.ticketDraft.detail = tkDetailInp.value;
                    });
                    tkDetailInp.addEventListener('keydown', (e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            if (tkSubmitBtn) tkSubmitBtn.click();
                        }
                    });
                }
                if (tkSubmitBtn) {
                    tkSubmitBtn.addEventListener('click', async () => {
                        if (!tkDetailInp || state.ticketBusy) return;
                        const cat = (state.ticketDraft && state.ticketDraft.category) || 'Request Hadiah';
                        const val = tkDetailInp.value.trim();
                        if (!val) return safeToast('Tulis detail permintaan dulu.', true);
                        tkSubmitBtn.disabled = true;
                        const ok = await createAdminTicket(cat, val);
                        tkSubmitBtn.disabled = false;
                        if (ok) {
                            tkDetailInp.value = '';
                        }
                    });
                }

                const msgBox = body.querySelector('#adminChatMessages');
                if (msgBox) {
                    msgBox.scrollTop = msgBox.scrollHeight;
                    state.chatRoomScrolledInit[roomKey] = true;
                    state.chatScrollTopMap[roomKey] = msgBox.scrollTop;
                    msgBox.addEventListener('scroll', () => {
                        state.chatScrollTopMap[roomKey] = msgBox.scrollTop;
                    }, { passive: true });
                }

                const refBtn = body.querySelector('#akv-admchat-refresh');
                if (refBtn) refBtn.addEventListener('click', () => pollActiveChatOnce());

                body.querySelectorAll('[data-adm-tag]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const tag = btn.getAttribute('data-adm-tag');
                        state.adminChatTag = (state.adminChatTag === tag) ? '' : tag;
                        body.querySelectorAll('[data-adm-tag]').forEach(b => b.classList.toggle('is-selected', b.getAttribute('data-adm-tag') === state.adminChatTag));
                        const inpEl = body.querySelector('#akv-chat-input');
                        if (inpEl) {
                            inpEl.placeholder = state.adminChatTag ? `Tulis detail ${state.adminChatTag}...` : 'Tulis pesan ke Admin ALTA...';
                            inpEl.focus();
                        }
                    });
                });

                const inp = body.querySelector('#akv-chat-input');
                const sendBtn = body.querySelector('#akv-chat-send');
                if (inp) {
                    const restored = getChatDraft(roomKey);
                    if (restored) inp.value = restored;
                    inp.addEventListener('input', () => {
                        setChatDraft(roomKey, inp.value);
                    });
                }
                const handleSend = async () => {
                    if (!inp || state.chatSending) return;
                    const rawVal = inp.value;
                    const val = rawVal.trim();
                    if (!val) return;
                    setChatDraft(roomKey, rawVal);
                    if (sendBtn) sendBtn.disabled = true;
                    const ok = await sendAdminChatMessage(val, state.adminChatTag);
                    if (sendBtn) sendBtn.disabled = false;
                    if (ok) {
                        clearChatDraft(roomKey);
                        if (inp.value === rawVal) inp.value = '';
                        body.querySelectorAll('[data-adm-tag]').forEach(b => b.classList.remove('is-selected'));
                        inp.placeholder = 'Tulis pesan ke Admin ALTA...';
                        updateChatViewIncremental(true);
                    } else {
                        setChatDraft(roomKey, inp.value);
                    }
                };
                if (sendBtn) sendBtn.addEventListener('click', handleSend);
                if (inp) {
                    inp.addEventListener('keydown', (e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            handleSend();
                        }
                    });
                }
            }

            async function openFriendChat(friendIdRaw) {
                const friendId = normalizeAccountId(friendIdRaw);
                if (!isValidTargetAccountId(friendId)) return;
                state.activeScreen = 'goldreq';
                state.activeChatFriendId = friendId;
                state.friendChatMessages = [];
                state.lastChatDigest = '';
                state.chatRoomScrolledInit[friendId] = false;
                renderPortalBody();
                try {
                    await Promise.all([
                        fetchPresenceMap([friendId], { onDemand: true }),
                        loadFriendChatHistory(friendId, { silent: false })
                    ]);
                } catch (e) {}
                const isFirstScroll = !state.chatRoomScrolledInit[friendId];
                state.chatRoomScrolledInit[friendId] = true;
                if (hasMountedChatShell(getChatShellKey(friendId))) {
                    updateChatViewIncremental(true);
                } else {
                    renderPortalBody();
                }
                startChatPolling();
            }

            function openAdminChat() {
                if (state.inlineContainerId && typeof globalScope.setFriendsSubTab === 'function') {
                    globalScope.setFriendsSubTab('adminchat');
                    return;
                }
                switchScreen('adminchat');
            }

            function renderGoldReqScreen(body) {
                if (state.activeChatFriendId) {
                    renderFriendChatRoom(body);
                    return;
                }
                const snap = getPlayerSnapshot();
                const pol = getSocialPolicy();
                const adminCardHtml = buildAdminSummaryCardHtml();
                const segHtml = `
                    <div class="akv-seg" style="grid-template-columns:1fr 1fr 1fr;">
                        <button type="button" id="akv-gr-tab-friends" class="akv-seg-btn ${state.goldReqSubTab === 'friends' ? 'is-active' : ''}">Teman (${state.friends.length})</button>
                        <button type="button" id="akv-gr-tab-in" class="akv-seg-btn ${state.goldReqSubTab === 'incoming' ? 'is-active' : ''}">Masuk (${state.goldRequests.length})</button>
                        <button type="button" id="akv-gr-tab-send" class="akv-seg-btn ${state.goldReqSubTab === 'send' ? 'is-active' : ''}">Minta Gold</button>
                    </div>
                `;

                const disabledBanner = !pol.friend_requests_enabled
                    ? `<div class="akv-card" style="border-color:rgba(244,63,94,0.45);color:#fecdd3;font-size:11px;">⛔ Permintaan Pertemanan &amp; Gold sedang dinonaktifkan oleh Admin.</div>`
                    : '';

                if (state.goldReqSubTab === 'friends') {
                    const friendRows = state.friends.length === 0
                        ? `<div class="akv-card akv-empty">Belum ada teman tersimpan. Tambahkan ID Teman (ALTA-XXXXXX) di bawah.</div>`
                        : state.friends.map(f => {
                            const fm = getFriendLiveMeta(f);
                            const pres = fm.presMeta;
                            const unread = Math.max(0, parseInt((state.friendUnreadMap && state.friendUnreadMap[fm.id]) || 0, 10) || 0);
                            const chatBadge = unread > 0
                                ? `<span style="background:#f59e0b;color:#090d16;border-radius:999px;padding:1px 6px;font-size:10px;font-weight:900;">${unread}</span>`
                                : '';
                            return `
                            <div class="akv-friend-card ${pres.online ? 'is-online' : ''}">
                                <div style="display:flex;align-items:center;gap:10px;min-width:0;">
                                    <div class="akv-avatar">
                                        <span>${escapeHtml(getAvatarInitials(fm.name, fm.id))}</span>
                                        <span class="akv-avatar-dot" style="background:${pres.dotColor};${pres.online ? 'box-shadow:0 0 8px #22c55e;' : ''}"></span>
                                    </div>
                                    <div style="min-width:0;flex:1;">
                                        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
                                            <span style="font-size:14px;font-weight:800;color:#fef3c7;word-break:break-word;">${escapeHtml(fm.name)}</span>
                                            <span style="font-size:11px;font-weight:700;color:#67e8f9;font-variant-numeric:tabular-nums;">Lv.${fm.level} · ${escapeHtml(fm.job)}</span>
                                        </div>
                                        <div style="font-size:11px;color:#94a3b8;display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:2px;">
                                            <span>${escapeHtml(fm.id)}</span>
                                            <span aria-hidden="true">·</span>
                                            <span style="display:inline-flex;align-items:center;gap:4px;color:${pres.color};font-weight:700;">
                                                <span class="akv-status-dot" style="background:${pres.dotColor};${pres.online ? 'box-shadow:0 0 6px #22c55e;' : ''}"></span>
                                                ${escapeHtml(pres.label)}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                                <div class="akv-friend-actions">
                                    <button type="button" class="akv-btn akv-btn-emerald" style="min-height:42px;padding:6px 10px;" data-friend-chat="${escapeHtml(fm.id)}">💬 Chat${chatBadge}</button>
                                    <button type="button" class="akv-btn akv-btn-cyan" style="min-height:42px;padding:6px 10px;" data-friend-askgold="${escapeHtml(fm.id)}" ${!pol.friend_requests_enabled ? 'disabled' : ''}>🪙 Minta Gold</button>
                                    <button type="button" class="akv-btn akv-btn-rose" style="min-height:42px;padding:6px 12px;" data-friend-del="${escapeHtml(fm.id)}" ${state.busyAction ? 'disabled' : ''}>Hapus</button>
                                </div>
                            </div>
                        `;
                        }).join('');

                    const pv = state.friendLookupPreview;
                    const lookupHtml = pv
                        ? (pv.found
                            ? (() => {
                                const pvPres = getPresenceBadgeMeta(pv.id);
                                return `<div style="padding:8px 10px;border-radius:8px;background:#020617;border:1px solid rgba(52,211,153,0.45);font-size:11px;color:#e2e8f0;">
                                    <div style="font-weight:800;color:#6ee7b7;">${escapeHtml(pv.name)} (${escapeHtml(pv.id)})</div>
                                    <div>Lv.${pv.level} · ${escapeHtml(pv.job)} · Lantai ${pv.unlockedFloor} · <span style="display:inline-flex;align-items:center;gap:4px;color:${pvPres.color};font-weight:700;"><span class="akv-status-dot" style="background:${pvPres.dotColor};"></span>${escapeHtml(pvPres.label)}</span></div>
                                </div>`;
                            })()
                            : `<div style="padding:8px 10px;border-radius:8px;background:#020617;border:1px solid rgba(251,191,36,0.35);font-size:11px;color:#fcd34d;">ID ${escapeHtml(pv.id)} belum tercatat aktif di server ALTA (masih bisa ditambahkan jika benar).</div>`)
                        : '';

                    body.innerHTML = adminCardHtml + segHtml + disabledBanner + friendRows + `
                        <div class="akv-card">
                            <div class="akv-row-between">
                                <span style="font-size:12px;font-weight:800;color:#67e8f9;">Tambah Teman ALTA</span>
                                <span class="akv-num" style="font-size:11px;color:#94a3b8;">${state.friends.length}/${pol.max_friends}</span>
                            </div>
                            <div>
                                <label class="akv-label" for="akv-add-friend-id">ID Akun Teman</label>
                                <div style="display:flex;gap:6px;">
                                    <input id="akv-add-friend-id" type="text" class="akv-input" placeholder="ALTA-XXXXXX" autocomplete="off" style="flex:1;" value="${pv && pv.id ? escapeHtml(pv.id) : ''}">
                                    <button type="button" id="akv-btn-lookup-friend" class="akv-btn akv-btn-cyan" style="min-height:44px;padding:6px 12px;white-space:nowrap;" ${state.busyAction ? 'disabled' : ''}>🔍 Cek</button>
                                </div>
                            </div>
                            ${lookupHtml}
                            <div>
                                <label class="akv-label" for="akv-add-friend-name">Nama Panggilan (Opsional)</label>
                                <input id="akv-add-friend-name" type="text" maxlength="32" class="akv-input" placeholder="Otomatis dari server jika kosong" value="${pv && pv.found ? escapeHtml(pv.name) : ''}">
                            </div>
                            <button type="button" id="akv-btn-add-friend" class="akv-btn akv-btn-gold" ${state.busyAction || !pol.friend_requests_enabled ? 'disabled' : ''}>➕ Tambah Teman</button>
                        </div>
                    `;
                } else if (state.goldReqSubTab === 'send') {
                    const friendQuickChips = state.friends.length > 0
                        ? `<div style="display:flex;gap:6px;flex-wrap:wrap;padding-top:2px;">
                            ${state.friends.slice(0, 8).map(f => {
                                const fm = getFriendLiveMeta(f);
                                return `<button type="button" class="akv-btn" style="min-height:36px;padding:4px 10px;font-size:11px;" data-pick-friend="${escapeHtml(fm.id)}">${escapeHtml(fm.name)} (${escapeHtml(fm.id)})</button>`;
                            }).join('')}
                           </div>`
                        : '';
                    body.innerHTML = adminCardHtml + segHtml + disabledBanner + `
                        <div class="akv-card">
                            <div style="font-size:12px;font-weight:800;color:#67e8f9;">Minta Gold ke Teman</div>
                            <div style="font-size:11px;color:#94a3b8;">ID Anda: <strong style="color:#fcd34d;">${escapeHtml(snap.accountId)}</strong></div>
                            ${friendQuickChips}
                            <div>
                                <label class="akv-label" for="akv-req-friend-id">ID Teman Tujuan</label>
                                <input id="akv-req-friend-id" type="text" class="akv-input" placeholder="ALTA-XXXXXX" autocomplete="off">
                            </div>
                            <div>
                                <label class="akv-label" for="akv-req-amount">Nominal Gold</label>
                                <input id="akv-req-amount" type="number" min="1" max="${getGoldCap()}" class="akv-input" placeholder="Contoh: 150">
                            </div>
                            <div>
                                <label class="akv-label" for="akv-req-note">Catatan (Opsional)</label>
                                <input id="akv-req-note" type="text" maxlength="80" class="akv-input" placeholder="Beli potion menara">
                            </div>
                            <button type="button" id="akv-btn-send-goldreq" class="akv-btn akv-btn-gold" ${state.busyAction || !pol.friend_requests_enabled ? 'disabled' : ''}>Kirim Permintaan Gold</button>
                        </div>
                    `;
                } else {
                    const reqCards = state.goldRequests.length === 0
                        ? `<div class="akv-card akv-empty">Belum ada permintaan Gold masuk untuk ${escapeHtml(snap.accountId)}.</div>`
                        : state.goldRequests.map(req => {
                            const amt = Math.floor(Number(req.amount) || 0);
                            const canSend = snap.gold >= amt && !state.busyAction;
                            return `
                                <div class="akv-card">
                                    <div class="akv-row-between">
                                        <div>
                                            <div style="font-size:13px;font-weight:800;color:#f8fafc;">${escapeHtml(req.fromName || 'Teman')}</div>
                                            <div style="font-size:11px;color:#94a3b8;">${escapeHtml(req.fromId)} · ${formatTimeAgo(req.createdAt)}</div>
                                        </div>
                                        <div class="akv-num" style="font-size:14px;font-weight:900;color:#fcd34d;">🪙 ${formatNumber(amt)}</div>
                                    </div>
                                    ${req.note ? `<div style="font-size:11px;color:#cbd5e1;">"${escapeHtml(req.note)}"</div>` : ''}
                                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;padding-top:4px;">
                                        <button type="button" class="akv-btn akv-btn-emerald" data-accept-req="${escapeHtml(req.key)}" ${canSend ? '' : 'disabled'}>${snap.gold < amt ? 'Gold Kurang' : 'Kirim Gold'}</button>
                                        <button type="button" class="akv-btn akv-btn-rose" data-reject-req="${escapeHtml(req.key)}" ${state.busyAction ? 'disabled' : ''}>Tolak</button>
                                    </div>
                                </div>
                            `;
                        }).join('');

                    const notesHtml = state.recentTxNotes.length > 0
                        ? `<div class="akv-card">
                                <div style="font-size:11px;font-weight:800;color:#6ee7b7;">Riwayat Klaim Inbox Terbaru</div>
                                ${state.recentTxNotes.slice(0, 4).map(n => `<div style="font-size:11px;color:#cbd5e1;">• ${escapeHtml(n.text)}</div>`).join('')}
                           </div>`
                        : '';

                    body.innerHTML = adminCardHtml + segHtml + disabledBanner + reqCards + notesHtml;
                }

                const openAdmBtn = document.getElementById('akv-btn-open-adminchat');
                if (openAdmBtn) openAdmBtn.addEventListener('click', () => openAdminChat());

                const tabIn = document.getElementById('akv-gr-tab-in');
                const tabSend = document.getElementById('akv-gr-tab-send');
                const tabFriends = document.getElementById('akv-gr-tab-friends');
                if (tabIn) tabIn.addEventListener('click', () => { state.goldReqSubTab = 'incoming'; renderPortalBody(); });
                if (tabSend) tabSend.addEventListener('click', () => { state.goldReqSubTab = 'send'; renderPortalBody(); });
                if (tabFriends) tabFriends.addEventListener('click', () => { state.goldReqSubTab = 'friends'; renderPortalBody(); });

                const lookupFriendBtn = document.getElementById('akv-btn-lookup-friend');
                if (lookupFriendBtn) {
                    lookupFriendBtn.addEventListener('click', () => {
                        const fid = (document.getElementById('akv-add-friend-id') || {}).value;
                        lookupFriendPreview(fid);
                    });
                }

                const addFriendBtn = document.getElementById('akv-btn-add-friend');
                if (addFriendBtn) {
                    addFriendBtn.addEventListener('click', () => {
                        const fid = (document.getElementById('akv-add-friend-id') || {}).value;
                        const fname = (document.getElementById('akv-add-friend-name') || {}).value;
                        state.friendLookupPreview = null;
                        addFriendById(fid, fname);
                    });
                }
                body.querySelectorAll('[data-friend-chat]').forEach(b => {
                    b.addEventListener('click', () => openFriendChat(b.getAttribute('data-friend-chat')));
                });
                body.querySelectorAll('[data-friend-del]').forEach(b => {
                    b.addEventListener('click', () => removeFriendById(b.getAttribute('data-friend-del')));
                });
                body.querySelectorAll('[data-friend-askgold]').forEach(b => {
                    b.addEventListener('click', () => {
                        const fid = b.getAttribute('data-friend-askgold');
                        state.goldReqSubTab = 'send';
                        renderPortalBody();
                        const inp = document.getElementById('akv-req-friend-id');
                        if (inp) inp.value = fid;
                    });
                });
                body.querySelectorAll('[data-pick-friend]').forEach(b => {
                    b.addEventListener('click', () => {
                        const inp = document.getElementById('akv-req-friend-id');
                        if (inp) inp.value = b.getAttribute('data-pick-friend') || '';
                    });
                });

                const sendBtn = document.getElementById('akv-btn-send-goldreq');
                if (sendBtn) {
                    sendBtn.addEventListener('click', () => {
                        const fid = (document.getElementById('akv-req-friend-id') || {}).value;
                        const amt = (document.getElementById('akv-req-amount') || {}).value;
                        const note = (document.getElementById('akv-req-note') || {}).value;
                        sendGoldRequest(fid, amt, note);
                    });
                }

                body.querySelectorAll('[data-accept-req]').forEach(b => {
                    b.addEventListener('click', () => acceptGoldRequest(b.getAttribute('data-accept-req')));
                });
                body.querySelectorAll('[data-reject-req]').forEach(b => {
                    b.addEventListener('click', () => rejectGoldRequest(b.getAttribute('data-reject-req')));
                });
            }

            function renderMarketScreen(body) {
                const snap = getPlayerSnapshot();
                const segHtml = `
                    <div class="akv-seg">
                        <button type="button" id="akv-mk-tab-browse" class="akv-seg-btn ${state.marketSubTab === 'browse' ? 'is-active' : ''}">Bursa (${state.marketListings.length})</button>
                        <button type="button" id="akv-mk-tab-sell" class="akv-seg-btn ${state.marketSubTab === 'sell' ? 'is-active' : ''}">Jual Item</button>
                    </div>
                `;

                if (state.marketSubTab === 'sell') {
                    const sellable = collectSellableInventory();
                    if (sellable.length === 0) {
                        body.innerHTML = segHtml + `
                            <div class="akv-card akv-empty">
                                Tidak ada item yang siap dijual saat ini (perlengkapan terpasang harus dilepas terlebih dahulu).
                            </div>
                        `;
                    } else {
                        const options = sellable.map(it =>
                            `<option value="${escapeHtml(it.uid)}">${escapeHtml(it.icon)} ${escapeHtml(it.name)} (Stok: ${it.qtyAvailable})</option>`
                        ).join('');
                        body.innerHTML = segHtml + `
                            <div class="akv-card">
                                <div style="font-size:12px;font-weight:800;color:#fcd34d;">Pasang Item ke Marketplace</div>
                                <div style="font-size:11px;color:#94a3b8;">Item akan dititipkan di bursa hingga terjual atau Anda batalkan.</div>
                                <div>
                                    <label class="akv-label" for="akv-mk-sell-item">Pilih Item dari Inventori</label>
                                    <select id="akv-mk-sell-item" class="akv-select">${options}</select>
                                </div>
                                <div>
                                    <label class="akv-label" for="akv-mk-sell-price">Harga Jual (Gold)</label>
                                    <input id="akv-mk-sell-price" type="number" min="1" max="${getGoldCap()}" class="akv-input" placeholder="Contoh: 300">
                                </div>
                                <button type="button" id="akv-btn-mk-list" class="akv-btn akv-btn-gold" ${state.busyAction ? 'disabled' : ''}>Pasang ke Marketplace</button>
                            </div>
                        `;
                    }
                } else {
                    if (state.marketListings.length === 0) {
                        body.innerHTML = segHtml + `
                            <div class="akv-card akv-empty">
                                <div>Belum ada item dijual di Marketplace.</div>
                                <button type="button" id="akv-mk-refresh" class="akv-btn" style="margin-top:8px;">🔄 Muat Ulang</button>
                            </div>
                        `;
                    } else {
                        body.innerHTML = segHtml + state.marketListings.map(item => {
                            const isMine = normalizeAccountId(item.sellerId) === snap.accountId;
                            const price = Math.max(1, Math.floor(Number(item.price) || 0));
                            const canBuy = !isMine && snap.gold >= price && !state.busyAction;
                            return `
                                <div class="akv-card">
                                    <div class="akv-row-between">
                                        <div style="font-size:13px;font-weight:800;color:#f8fafc;">${escapeHtml(item.icon || '📦')} ${escapeHtml(item.name || item.itemId)}</div>
                                        <div class="akv-num" style="font-size:13px;font-weight:900;color:#fcd34d;">🪙 ${formatNumber(price)}</div>
                                    </div>
                                    <div style="font-size:11px;color:#94a3b8;">Penjual: ${escapeHtml(item.sellerName || item.sellerId)}${isMine ? ' (Anda)' : ''} · ${formatTimeAgo(item.createdAt)}</div>
                                    ${item.description ? `<div style="font-size:11px;color:#cbd5e1;">${escapeHtml(item.description)}</div>` : ''}
                                    <div style="padding-top:4px;display:flex;justify-content:flex-end;">
                                        ${isMine
                                            ? `<button type="button" class="akv-btn akv-btn-rose" data-cancel-market="${escapeHtml(item.key)}" ${state.busyAction ? 'disabled' : ''}>Batalkan &amp; Tarik Item</button>`
                                            : `<button type="button" class="akv-btn akv-btn-emerald" data-buy-market="${escapeHtml(item.key)}" ${canBuy ? '' : 'disabled'}>${snap.gold < price ? 'Gold Kurang' : 'Beli Item'}</button>`
                                        }
                                    </div>
                                </div>
                            `;
                        }).join('');
                    }
                }

                const tabBrowse = document.getElementById('akv-mk-tab-browse');
                const tabSell = document.getElementById('akv-mk-tab-sell');
                if (tabBrowse) tabBrowse.addEventListener('click', () => { state.marketSubTab = 'browse'; renderPortalBody(); });
                if (tabSell) tabSell.addEventListener('click', () => { state.marketSubTab = 'sell'; renderPortalBody(); });

                const listBtn = document.getElementById('akv-btn-mk-list');
                if (listBtn) {
                    listBtn.addEventListener('click', () => {
                        const uid = (document.getElementById('akv-mk-sell-item') || {}).value;
                        const price = (document.getElementById('akv-mk-sell-price') || {}).value;
                        createMarketListing(uid, price);
                    });
                }
                const refBtn = document.getElementById('akv-mk-refresh');
                if (refBtn) refBtn.addEventListener('click', () => loadScreenData('market'));

                body.querySelectorAll('[data-buy-market]').forEach(b => {
                    b.addEventListener('click', () => buyMarketListing(b.getAttribute('data-buy-market')));
                });
                body.querySelectorAll('[data-cancel-market]').forEach(b => {
                    b.addEventListener('click', () => cancelMarketListing(b.getAttribute('data-cancel-market')));
                });
            }

            function renderRoomScreen(body) {
                const snap = getPlayerSnapshot();
                const pol = getSocialPolicy();
                const room = state.activeRoom;

                if (room && state.activeRoomId) {
                    const members = Array.isArray(room.members) ? room.members : [];
                    const isHost = normalizeAccountId(room.hostId) === snap.accountId;
                    const me = members.find(m => normalizeAccountId(m.id) === snap.accountId);
                    const statusColor = room.status === 'STARTED' ? '#34d399' : '#67e8f9';
                    const friendInviteBtns = pol.invite_enabled && state.friends.length > 0
                        ? `<div style="display:flex;gap:6px;flex-wrap:wrap;padding-top:4px;">
                            ${state.friends.slice(0, 6).map(f => `<button type="button" class="akv-btn akv-btn-cyan" style="min-height:32px;padding:4px 8px;font-size:11px;" data-invite-friend="${escapeHtml(f.id)}" ${state.busyAction ? 'disabled' : ''}>📨 Undang ${escapeHtml(f.name)}</button>`).join('')}
                           </div>`
                        : '';

                    body.innerHTML = `
                        <div class="akv-card">
                            <div class="akv-row-between">
                                <div>
                                    <div style="font-size:14px;font-weight:800;color:#fef3c7;">${escapeHtml(room.title || room.roomId)}</div>
                                    <div style="font-size:11px;color:#94a3b8;">Kode: <strong style="color:#67e8f9;">${escapeHtml(room.roomId)}</strong> · Sync 1s Aktif</div>
                                </div>
                                <span style="font-size:11px;font-weight:800;color:${statusColor};">${escapeHtml(room.status || 'WAITING')}</span>
                            </div>
                            <div style="display:flex;gap:8px;flex-wrap:wrap;">
                                <button type="button" id="akv-room-copy" class="akv-btn akv-btn-cyan" style="flex:1;">📋 Salin Kode</button>
                                <button type="button" id="akv-room-ready" class="akv-btn" style="flex:1;" ${room.status !== 'WAITING' || state.busyAction ? 'disabled' : ''}>${me && me.ready ? 'Batal Siap' : 'Konfirmasi Siap'}</button>
                            </div>
                        </div>
                        <div class="akv-card">
                            <div style="font-size:12px;font-weight:800;color:#67e8f9;">Undang Teman Mabar</div>
                            ${pol.invite_enabled
                                ? `<div style="display:flex;gap:8px;">
                                        <input id="akv-invite-target-inp" type="text" class="akv-input" placeholder="ID Teman (ALTA-XXXXXX)" style="flex:1;" autocomplete="off">
                                        <button type="button" id="akv-btn-send-invite" class="akv-btn akv-btn-cyan" ${state.busyAction ? 'disabled' : ''}>Undang</button>
                                   </div>${friendInviteBtns}`
                                : `<div style="font-size:11px;color:#fda4af;">⛔ Undangan Room Live sedang dinonaktifkan Admin.</div>`
                            }
                        </div>
                        <div class="akv-card">
                            <div class="akv-row-between">
                                <span style="font-size:12px;font-weight:800;color:#cbd5e1;">Anggota Room (${members.length}/${room.maxPlayers || pol.max_lobby_size})</span>
                            </div>
                            ${members.map(m => {
                                const hostTag = normalizeAccountId(m.id) === normalizeAccountId(room.hostId) ? ' · HOST' : '';
                                const mPres = getPresenceBadgeMeta(m.id);
                                return `
                                    <div class="akv-row-between" style="padding:8px 10px;border-radius:8px;background:#020617;border:1px solid rgba(148,163,184,0.16);">
                                        <div style="min-width:0;">
                                            <div style="font-size:12px;font-weight:700;color:#f8fafc;">${mPres.dot} ${escapeHtml(m.name)}${hostTag}</div>
                                            <div style="font-size:11px;color:#94a3b8;">${escapeHtml(m.id)} · Lv.${m.level || 1} ${escapeHtml(m.job || '')}</div>
                                        </div>
                                        <span style="font-size:11px;font-weight:800;color:${m.ready ? '#34d399' : '#94a3b8'};">${m.ready ? 'SIAP' : 'MENUNGGU'}</span>
                                    </div>
                                `;
                            }).join('')}
                            <div style="display:grid;grid-template-columns:${isHost ? '1fr 1fr' : '1fr'};gap:8px;padding-top:4px;">
                                ${isHost ? `<button type="button" id="akv-room-start" class="akv-btn akv-btn-emerald" ${room.status !== 'WAITING' || state.busyAction ? 'disabled' : ''}>Mulai Room</button>` : ''}
                                <button type="button" id="akv-room-leave" class="akv-btn akv-btn-rose" ${state.busyAction ? 'disabled' : ''}>Keluar Room</button>
                            </div>
                        </div>
                    `;

                    const copyBtn = document.getElementById('akv-room-copy');
                    if (copyBtn) {
                        copyBtn.addEventListener('click', async () => {
                            try {
                                await navigator.clipboard.writeText(room.roomId);
                                safeToast(`✓ Kode Room ${room.roomId} disalin!`);
                            } catch (e) {
                                safeToast(`Kode Room: ${room.roomId}`);
                            }
                        });
                    }
                    const sendInvBtn = document.getElementById('akv-btn-send-invite');
                    if (sendInvBtn) {
                        sendInvBtn.addEventListener('click', () => {
                            sendRoomInvite((document.getElementById('akv-invite-target-inp') || {}).value);
                        });
                    }
                    body.querySelectorAll('[data-invite-friend]').forEach(b => {
                        b.addEventListener('click', () => sendRoomInvite(b.getAttribute('data-invite-friend')));
                    });
                    const readyBtn = document.getElementById('akv-room-ready');
                    if (readyBtn) readyBtn.addEventListener('click', () => toggleRoomReady());
                    const startBtn = document.getElementById('akv-room-start');
                    if (startBtn) startBtn.addEventListener('click', () => startLiveRoom());
                    const leaveBtn = document.getElementById('akv-room-leave');
                    if (leaveBtn) leaveBtn.addEventListener('click', () => leaveLiveRoom());
                    return;
                }

                const invitesHtml = state.roomInvites.length > 0
                    ? `<div class="akv-card" style="border-color:rgba(34,211,238,0.55);">
                        <div style="font-size:12px;font-weight:800;color:#67e8f9;">📨 Undangan Mabar Masuk (${state.roomInvites.length})</div>
                        ${state.roomInvites.map(inv => {
                            const secLeft = Math.max(0, Math.ceil(((Number(inv.expiresAt) || 0) - Date.now()) / 1000));
                            return `
                                <div class="akv-row-between" style="padding:8px 10px;border-radius:8px;background:#020617;border:1px solid rgba(34,211,238,0.25);">
                                    <div style="min-width:0;">
                                        <div style="font-size:12px;font-weight:700;color:#fef3c7;">${escapeHtml(inv.roomTitle || inv.roomId)}</div>
                                        <div style="font-size:11px;color:#94a3b8;">Dari ${escapeHtml(inv.fromName || inv.fromId)} · Kode ${escapeHtml(inv.roomId)} · ${secLeft}d</div>
                                    </div>
                                    <div style="display:flex;gap:6px;">
                                        <button type="button" class="akv-btn akv-btn-emerald" style="min-height:36px;padding:6px 10px;" data-accept-inv-room="${escapeHtml(inv.roomId)}" data-accept-inv-key="${escapeHtml(inv.key)}" ${state.busyAction || !pol.invite_enabled ? 'disabled' : ''}>Gabung</button>
                                        <button type="button" class="akv-btn akv-btn-rose" style="min-height:36px;padding:6px 10px;" data-dismiss-inv="${escapeHtml(inv.key)}">Tolak</button>
                                    </div>
                                </div>
                            `;
                        }).join('')}
                       </div>`
                    : '';

                const maxOptions = [2, 3, 4].filter(n => n <= pol.max_lobby_size).map(n =>
                    `<option value="${n}" ${n === pol.max_lobby_size ? 'selected' : ''}>${n} Pemain</option>`
                ).join('');

                const roomsListHtml = state.availableRooms.length === 0
                    ? '<div style="font-size:11px;color:#94a3b8;">Belum ada room terbuka saat ini.</div>'
                    : state.availableRooms.map(r => {
                        const memCount = Array.isArray(r.members) ? r.members.length : 0;
                        const maxP = Math.min(pol.max_lobby_size, r.maxPlayers || pol.max_lobby_size);
                        return `
                            <div class="akv-row-between" style="padding:8px 10px;border-radius:8px;background:#020617;border:1px solid rgba(148,163,184,0.16);">
                                <div style="min-width:0;">
                                    <div style="font-size:12px;font-weight:700;color:#f8fafc;">${escapeHtml(r.title || r.roomId)}</div>
                                    <div style="font-size:11px;color:#94a3b8;">${escapeHtml(r.roomId)} · ${memCount}/${maxP} · ${escapeHtml(r.status || 'WAITING')}</div>
                                </div>
                                <button type="button" class="akv-btn akv-btn-cyan" data-join-room="${escapeHtml(r.roomId)}" ${state.busyAction ? 'disabled' : ''}>Gabung</button>
                            </div>
                        `;
                    }).join('');

                body.innerHTML = invitesHtml + `
                    <div class="akv-card">
                        <div style="font-size:12px;font-weight:800;color:#67e8f9;">Gabung Room via Kode Undangan</div>
                        <div style="display:flex;gap:8px;">
                            <input id="akv-room-code-inp" type="text" class="akv-input" placeholder="RM-XXXXXX" style="flex:1;" autocomplete="off">
                            <button type="button" id="akv-btn-join-room" class="akv-btn akv-btn-cyan" ${state.busyAction ? 'disabled' : ''}>Gabung</button>
                        </div>
                    </div>
                    <div class="akv-card">
                        <div style="font-size:12px;font-weight:800;color:#fcd34d;">Buat Room Baru (Maks ${pol.max_lobby_size} Pemain)</div>
                        ${pol.lobby_creation_enabled
                            ? `<input id="akv-room-title-inp" type="text" maxlength="40" class="akv-input" placeholder="Nama Room (mis. Menara Co-op)">
                               <div style="display:flex;gap:8px;align-items:center;">
                                   <select id="akv-room-max-inp" class="akv-select" style="flex:1;">${maxOptions}</select>
                                   <button type="button" id="akv-btn-create-room" class="akv-btn akv-btn-gold" ${state.busyAction ? 'disabled' : ''}>Buat Room</button>
                               </div>`
                            : `<div style="font-size:11px;color:#fda4af;">⛔ Pembuatan Room baru sedang dinonaktifkan oleh Admin.</div>`
                        }
                    </div>
                    <div class="akv-card">
                        <div class="akv-row-between">
                            <span style="font-size:12px;font-weight:800;color:#cbd5e1;">Room Aktif</span>
                            <button type="button" id="akv-room-refresh" class="akv-btn" style="min-height:36px;padding:6px 10px;">🔄</button>
                        </div>
                        ${roomsListHtml}
                    </div>
                `;

                body.querySelectorAll('[data-accept-inv-room]').forEach(b => {
                    b.addEventListener('click', () => {
                        joinLiveRoom(b.getAttribute('data-accept-inv-room'), b.getAttribute('data-accept-inv-key'));
                    });
                });
                body.querySelectorAll('[data-dismiss-inv]').forEach(b => {
                    b.addEventListener('click', () => dismissRoomInvite(b.getAttribute('data-dismiss-inv')));
                });

                const joinBtn = document.getElementById('akv-btn-join-room');
                if (joinBtn) {
                    joinBtn.addEventListener('click', () => {
                        joinLiveRoom((document.getElementById('akv-room-code-inp') || {}).value);
                    });
                }
                const createBtn = document.getElementById('akv-btn-create-room');
                if (createBtn) {
                    createBtn.addEventListener('click', () => {
                        const title = (document.getElementById('akv-room-title-inp') || {}).value;
                        const maxP = (document.getElementById('akv-room-max-inp') || {}).value;
                        createLiveRoom(title, maxP);
                    });
                }
                const refBtn = document.getElementById('akv-room-refresh');
                if (refBtn) refBtn.addEventListener('click', () => loadScreenData('room'));

                body.querySelectorAll('[data-join-room]').forEach(b => {
                    b.addEventListener('click', () => joinLiveRoom(b.getAttribute('data-join-room')));
                });
            }

            function renderEventsScreen(body) {
                const list = state.showEndedEvents
                    ? state.events
                    : state.events.filter(ev => ev.active !== false);

                if (list.length === 0) {
                    body.innerHTML = `
                        <div class="akv-card akv-empty">
                            <div>${state.showEndedEvents ? 'Belum ada Event dari server.' : 'Tidak ada Event aktif saat ini.'}</div>
                            <button type="button" id="akv-ev-refresh" class="akv-btn" style="margin-top:8px;">🔄 Muat Ulang</button>
                        </div>
                    `;
                    const r = document.getElementById('akv-ev-refresh');
                    if (r) r.addEventListener('click', () => loadScreenData('events'));
                    return;
                }

                body.innerHTML = list.map(ev => {
                    const isActive = ev.active !== false;
                    return `
                        <div class="akv-card" style="border-color:${isActive ? 'rgba(52,211,153,0.45)' : 'rgba(148,163,184,0.22)'};">
                            <div class="akv-row-between">
                                <div style="font-size:13px;font-weight:800;color:${isActive ? '#fef3c7' : '#cbd5e1'};">${escapeHtml(ev.title || ev.id)}</div>
                                <span style="font-size:11px;font-weight:800;color:${isActive ? '#34d399' : '#94a3b8'};">${isActive ? 'AKTIF' : 'SELESAI'}</span>
                            </div>
                            ${ev.description ? `<div style="font-size:12px;color:#e2e8f0;line-height:1.45;">${escapeHtml(ev.description)}</div>` : ''}
                            ${ev.rewardText ? `<div style="font-size:11px;color:#fcd34d;">Hadiah: ${escapeHtml(ev.rewardText)}</div>` : ''}
                            <div style="font-size:10px;color:#94a3b8;">Diperbarui: ${formatTimeAgo(ev.updatedAt || ev.createdAt)}</div>
                        </div>
                    `;
                }).join('');
            }

            function renderScreenInto(body) {
                if (!body) return;
                const pol = getSocialPolicy();
                if (!pol.enabled) {
                    body.innerHTML = `<div class="akv-card akv-empty">${
                        !pol.versionAllowed
                            ? `Versi klien belum memenuhi syarat minimum server (${escapeHtml(pol.min_client_version)}).`
                            : 'Fitur Sosial & Kill-Switch sedang dinonaktifkan oleh Admin.'
                    }</div>`;
                    return;
                }
                if (pol.isSocialBanned) {
                    body.innerHTML = `<div class="akv-card" style="border-color:rgba(244,63,94,0.55);">
                        <div style="font-size:12px;font-weight:800;color:#fda4af;">Akses Sosial Dibekukan Admin</div>
                        <div style="font-size:11px;color:#fecdd3;">${escapeHtml(pol.banReason || 'Akun Anda dibatasi dari fitur sosial.')}</div>
                    </div>`;
                    return;
                }
                const activeRoomKey = getActiveChatRoomKey();
                const chatShellMounted = Boolean(activeRoomKey && hasMountedChatShell(getChatShellKey(activeRoomKey), body));
                if (state.loading && !(state.activeScreen === 'room' && state.activeRoom) && !chatShellMounted) {
                    body.innerHTML = '<div class="akv-card akv-empty">Memuat data dari Cloudflare Workers...</div>';
                    return;
                }
                if (state.lastError && !chatShellMounted) {
                    body.innerHTML = `
                        <div class="akv-card" style="border-color:rgba(244,63,94,0.55);">
                            <div style="font-size:12px;font-weight:800;color:#fda4af;">Koneksi Server Bermasalah</div>
                            <div style="font-size:11px;color:#fecdd3;">${escapeHtml(state.lastError)}</div>
                            <button type="button" class="akv-btn akv-btn-gold" data-akv-retry>Coba Lagi</button>
                        </div>
                    `;
                    const retry = body.querySelector('[data-akv-retry]');
                    if (retry) retry.addEventListener('click', () => loadScreenData(state.activeScreen));
                    return;
                }

                if (state.activeScreen === 'shop') renderShopScreen(body);
                else if (state.activeScreen === 'goldreq') renderGoldReqScreen(body);
                else if (state.activeScreen === 'adminchat') renderAdminChatScreen(body);
                else if (state.activeScreen === 'market') renderMarketScreen(body);
                else if (state.activeScreen === 'room') renderRoomScreen(body);
                else if (state.activeScreen === 'events') renderEventsScreen(body);
            }

            function renderPortalBody() {
                const modalBody = document.getElementById('akv-body');
                if (modalBody && state.modalOpen) {
                    renderPortalHeader();
                    renderScreenInto(modalBody);
                }
                if (state.inlineContainerId) {
                    const inlineBody = document.getElementById(state.inlineContainerId);
                    if (inlineBody) {
                        ensureStylesInjected();
                        renderScreenInto(inlineBody);
                    }
                }
                updateBadgeIndicators();
            }

            function renderPortal() {
                if (state.modalOpen) {
                    renderPortalHeader();
                    renderPortalMenu();
                }
                renderPortalBody();
            }

            // ---------- PUBLIC NAVIGATION ----------
            function switchScreen(screenId) {
                if (screenId === 'shop') {
                    closePortal();
                    if (typeof globalScope.selectScreenFromDropdown === 'function') globalScope.selectScreenFromDropdown('menara:toko:shop');
                    else if (typeof globalScope.switchView === 'function') globalScope.switchView('toko');
                    return;
                }
                if (!SCREEN_META[screenId]) return;
                const prevScreen = state.activeScreen;
                state.activeScreen = screenId;
                if (screenId !== 'goldreq') state.activeChatFriendId = '';
                state.menuOpen = false;
                savePrefs();
                if (screenId !== 'room') stopRoomPolling();
                if (screenId !== 'adminchat' && !(screenId === 'goldreq' && state.activeChatFriendId)) stopChatPolling();
                if (screenId === 'adminchat' && prevScreen !== 'adminchat') {
                    state.chatRoomScrolledInit.admin = false;
                }
                renderPortal();
                const roomKey = getActiveChatRoomKey();
                const shellMounted = Boolean(roomKey && hasMountedChatShell(getChatShellKey(roomKey)));
                loadScreenData(screenId, { silent: shellMounted });
            }

            function mountInline(containerId, screenId) {
                if (screenId === 'shop') {
                    if (typeof globalScope.selectScreenFromDropdown === 'function') globalScope.selectScreenFromDropdown('menara:toko:shop');
                    else if (typeof globalScope.switchView === 'function') globalScope.switchView('toko');
                    return;
                }
                ensureStylesInjected();
                state.inlineContainerId = String(containerId || '');
                const prevScreen = state.activeScreen;
                if (screenId && SCREEN_META[screenId]) {
                    if (state.activeScreen !== screenId) {
                        state.activeChatFriendId = '';
                        if (screenId === 'adminchat') state.chatRoomScrolledInit.admin = false;
                    }
                    state.activeScreen = screenId;
                    savePrefs();
                }
                if (state.activeScreen !== 'adminchat' && !(state.activeScreen === 'goldreq' && state.activeChatFriendId)) {
                    stopChatPolling();
                }
                init();
                renderPortalBody();
                const roomKey = getActiveChatRoomKey();
                const shellMounted = Boolean(roomKey && hasMountedChatShell(getChatShellKey(roomKey)));
                syncAndClaimInbox(false).then(() => loadScreenData(state.activeScreen, { silent: shellMounted && prevScreen === state.activeScreen }));
            }

            function openPortal(screenId) {
                if (screenId === 'shop') {
                    closePortal();
                    if (typeof globalScope.selectScreenFromDropdown === 'function') globalScope.selectScreenFromDropdown('menara:toko:shop');
                    else if (typeof globalScope.switchView === 'function') globalScope.switchView('toko');
                    return;
                }
                ensureModalMounted();
                const root = document.getElementById('alta-kv-portal');
                if (screenId && SCREEN_META[screenId]) {
                    state.activeScreen = screenId;
                    savePrefs();
                }
                state.modalOpen = true;
                state.menuOpen = false;
                if (root) root.classList.remove('hidden');
                safeSfx('click');
                renderPortal();
                syncAndClaimInbox(false).then(() => loadScreenData(state.activeScreen));
            }

            function closePortal() {
                const root = document.getElementById('alta-kv-portal');
                state.modalOpen = false;
                state.menuOpen = false;
                if (!isInlineHostActive() || state.activeScreen !== 'room') {
                    stopRoomPolling();
                }
                if (root) root.classList.add('hidden');
                safeSfx('click');
            }

            function pauseSocialActivity() {
                stopChatPolling();
                stopRoomPolling();
            }

            function init() {
                if (state.initialized) return;
                state.initialized = true;
                loadPrefs();

                setTimeout(() => {
                    if (typeof document !== 'undefined' && document.hidden) return;
                    syncAndClaimInbox(false);
                    syncAdminGiftsAndBuffs({ force: true }).catch(() => {});
                    loadGoldRequests().catch(() => {});
                    loadRoomInvites().catch(() => {});
                    loadUnreadSocialSummary().catch(() => {});
                    loadAdminProfile().catch(() => {});
                    publishPresenceHeartbeat(true);
                }, 900);

                if (typeof document === 'undefined' || !document.hidden) {
                    startPresenceHeartbeat();
                }

                if (!state.inboxPollTimer) {
                    state.inboxPollTimer = setInterval(() => {
                        if (typeof document !== 'undefined' && document.hidden) return;
                        if (!(state.modalOpen || isInlineHostActive())) return;
                        syncAndClaimInbox(false);
                        loadGoldRequests().catch(() => {});
                        loadRoomInvites().catch(() => {});
                        loadUnreadSocialSummary().catch(() => {});
                    }, BACKGROUND_INBOX_INTERVAL_MS);
                }

                if (!state.adminSyncTimer) {
                    state.adminSyncTimer = setInterval(() => {
                        if (typeof document !== 'undefined' && document.hidden) return;
                        syncAdminGiftsAndBuffs({ force: false }).catch(() => {});
                    }, ADMIN_FOREGROUND_POLL_MS);
                }

                if (typeof document !== 'undefined') {
                    document.addEventListener('visibilitychange', () => {
                        if (document.hidden) {
                            stopPresenceHeartbeat();
                            stopChatPolling();
                            stopRoomPolling();
                            return;
                        }
                        resetPresenceHeartbeatTimer(false);
                        if ((Date.now() - state.lastHeartbeatAt) > 60000) {
                            publishPresenceHeartbeat(true, true);
                        }
                        syncAdminGiftsAndBuffs({ force: false }).catch(() => {});
                        if (state.modalOpen || isInlineHostActive()) {
                            syncAndClaimInbox(false);
                            loadUnreadSocialSummary().catch(() => {});
                            if (state.activeScreen === 'room' && state.activeRoomId) {
                                pollActiveRoomOnce(false);
                                startRoomPolling();
                            }
                            if (state.activeScreen === 'adminchat' || (state.activeScreen === 'goldreq' && state.activeChatFriendId)) {
                                pollActiveChatOnce();
                                startChatPolling();
                            }
                        }
                    });
                    document.addEventListener('keydown', (e) => {
                        if (e.key === 'Escape' && state.modalOpen) {
                            if (state.menuOpen) {
                                state.menuOpen = false;
                                renderPortalMenu();
                            } else {
                                closePortal();
                            }
                        }
                    });
                }
                if (typeof globalScope !== 'undefined' && typeof globalScope.addEventListener === 'function') {
                    globalScope.addEventListener('focus', () => {
                        if (typeof document !== 'undefined' && document.hidden) return;
                        resetPresenceHeartbeatTimer(false);
                        if ((Date.now() - state.lastHeartbeatAt) > 60000) {
                            publishPresenceHeartbeat(true, true);
                        }
                    });
                }
            }

            const AltaSocial = {
                WORKER_BASE_URL,
                init,
                mountInline,
                open: openPortal,
                close: closePortal,
                switchScreen,
                openFriendChat,
                openAdminChat,
                setSocialConfig,
                getSocialPolicy,
                syncInbox: syncAndClaimInbox,
                syncAdminGiftsAndBuffs,
                resetHeartbeatTimer: resetPresenceHeartbeatTimer,
                pauseSocialActivity,
                renderShopScreen: () => {
                    if (state.activeScreen === 'shop' && (state.modalOpen || isInlineHostActive())) renderPortalBody();
                },
                getShopItems: () => (Array.isArray(state.shopItems) ? state.shopItems.slice() : []),
                loadLimitedShop,
                buyLimitedShopItem,
                kv: {
                    status: kvStatus,
                    get: kvGet,
                    set: kvSet,
                    delete: kvDelete,
                    list: kvList
                },
                _internal: {
                    debitGoldExact,
                    creditGoldExact,
                    grantItemToPlayer,
                    collectSellableInventory,
                    escrowRemoveItemForListing,
                    isTxClaimed,
                    markTxClaimed,
                    syncAdminGiftsAndBuffs,
                    loadFriendsList,
                    loadRoomInvites,
                    lookupFriendPreview,
                    publishPresenceHeartbeat,
                    resetPresenceHeartbeatTimer,
                    fetchPresenceMap,
                    loadAdminProfile,
                    loadFriendChatHistory,
                    sendFriendChatMessage,
                    loadAdminChatHistory,
                    sendAdminChatMessage
                }
            };

            globalScope.AltaSocial = AltaSocial;
        })(typeof window !== 'undefined' ? window : globalThis);


        function sanitizeGear(pRaw) {
            const items = Array.isArray(pRaw.items)
                ? Array.from(new Set(pRaw.items.filter(id => typeof id === 'string' && id.trim().length > 0)))
                : [];
            const eqRaw = (pRaw.equip && typeof pRaw.equip === 'object') ? pRaw.equip : {};
            const ok = (slot) => {
                const eqId = eqRaw[slot];
                if (!eqId || !items.includes(eqId)) return null;
                const it = ALTA_KV_CATALOG.getGearDef(eqId, true);
                if (it && it.slot) return it.slot === slot ? eqId : null;
                return eqId;
            };
            const n = (v) => Math.max(0, parseInt(v, 10) || 0);
            const fused = {};
            if (pRaw.fused && typeof pRaw.fused === 'object') {
                Object.keys(pRaw.fused).forEach(id => { if (items.includes(id) && ['hpRegen', 'mpRegen'].includes(pRaw.fused[id])) fused[id] = pRaw.fused[id]; });
            }
            const aetherMutations = {};
            if (pRaw.aetherMutations && typeof pRaw.aetherMutations === 'object') {
                Object.keys(pRaw.aetherMutations).forEach(id => {
                    const mutKey = pRaw.aetherMutations[id];
                    if (items.includes(id) && AETHER_MUTATIONS[mutKey]) {
                        aetherMutations[id] = mutKey;
                    }
                });
            }
            const bRaw = (pRaw.bounty && typeof pRaw.bounty === 'object') ? pRaw.bounty : null;
            const bounty = bRaw && BOUNTY_BOARD.some(x => x.id === bRaw.id) ? { id: bRaw.id, kills: n(bRaw.kills) } : null;
            const cRaw = pRaw.coat;
            const coat = cRaw && typeof cRaw === 'object' && ELEMENT_ORDER.includes(normalizeElementName(cRaw.el)) && ELEMENTS[normalizeElementName(cRaw.el)] && n(cRaw.turns) > 0
                ? { el: normalizeElementName(cRaw.el), turns: Math.min(10, n(cRaw.turns)) }
                : null;
            const sRaw = (pRaw.stats && typeof pRaw.stats === 'object') ? pRaw.stats : {};
            const mRaw = (pRaw.materials && typeof pRaw.materials === 'object') ? pRaw.materials : {};
            const titles = Array.isArray(pRaw.titles) ? Array.from(new Set(pRaw.titles.filter(id => TITLE_CATALOG.some(t => t.id === id) || (typeof id === 'string' && id.trim().length > 0)))) : [];
            const consumables = {};
            if (pRaw.consumables && typeof pRaw.consumables === 'object' && !Array.isArray(pRaw.consumables)) {
                Object.keys(pRaw.consumables).forEach(k => {
                    if (typeof k === 'string' && k.trim().length > 0) {
                        const qty = Math.min(99, Math.max(0, parseInt(pRaw.consumables[k], 10) || 0));
                        if (qty > 0) consumables[k] = qty;
                    }
                });
            }
            const customInventory = [];
            if (Array.isArray(pRaw.customInventory)) {
                const seenCustom = new Map();
                pRaw.customInventory.forEach(entry => {
                    if (!entry || typeof entry !== 'object') return;
                    const id = String(entry.id || '').trim();
                    if (!id) return;
                    const name = String(entry.name || id).trim();
                    const qty = Math.min(999999, Math.max(0, parseInt(entry.qty, 10) || 0));
                    if (qty <= 0) return;
                    const key = id.toLowerCase();
                    if (seenCustom.has(key)) {
                        seenCustom.get(key).qty = Math.min(999999, seenCustom.get(key).qty + qty);
                    } else {
                        const cleanEntry = { id, name: name || id, qty };
                        seenCustom.set(key, cleanEntry);
                        customInventory.push(cleanEntry);
                    }
                });
            }
            return {
                items, equip: { weapon: ok('weapon'), artifact: ok('artifact') },
                sealed: n(pRaw.sealed), o2Turns: Math.min(12, n(pRaw.o2Turns)), fused, aetherMutations, bounty, coat,
                consumables,
                customInventory,
                materials: {
                    elemShards: Math.min(999, n(mRaw.elemShards)),
                    appraisalLock: Math.min(99, n(mRaw.appraisalLock))
                },
                appraisalLockNext: Boolean(pRaw.appraisalLockNext),
                appraisalLockTarget: APPRAISAL_LOCK_TARGETS[pRaw.appraisalLockTarget] ? pRaw.appraisalLockTarget : 'combat',
                titles,
                stats: { uniqueKills: n(sRaw.uniqueKills), goldSpent: n(sRaw.goldSpent) }
            };
        }

        const RANK_ORDER = ['F', 'E', 'D', 'C', 'B', 'A', 'S', 'SS', 'SSS'];
        const BOUNTY_BOARD = [
            { id: 'b1', rank: 'F', need: 1, gold: 150 }, { id: 'b2', rank: 'E', need: 2, gold: 350 },
            { id: 'b3', rank: 'D', need: 3, gold: 700 }, { id: 'b4', rank: 'C', need: 4, gold: 1200 },
            { id: 'b5', rank: 'B', need: 5, gold: 2000 }, { id: 'b6', rank: 'A', need: 6, gold: 3200 }
        ];
        const TITLE_CATALOG = [
            { id: 't1', name: 'Pemula Menara', desc: 'Selesaikan Lantai 1', stats: { luk: 2 }, ok: p => p.clearedFloors.includes(1) },
            { id: 't2', name: 'Pemburu Unik', desc: 'Kalahkan 5 Monster Unik', stats: { atk: 3 }, ok: p => p.stats.uniqueKills >= 5 },
            { id: 't3', name: 'Penakluk Lantai 10', desc: 'Selesaikan 10 lantai', stats: { vit: 5 }, ok: p => p.clearedFloors.length >= 10 },
            { id: 't4', name: 'Kolektor Skill', desc: 'Miliki 8 skill', stats: { int: 5 }, ok: p => p.skills.length >= 8 },
            { id: 't5', name: 'Saudagar Alta', desc: 'Belanja total 5.000 Gold', stats: { luk: 5 }, ok: p => p.stats.goldSpent >= 5000 },
            { id: 't6', name: 'Penguasa Menara', desc: 'Selesaikan Lantai 100', stats: { atk: 8, def: 8, int: 8 }, ok: p => p.clearedFloors.includes(100) }
        ];
        const WORLD_JOB_PATHS = [
            { job: 'Hero', titles: ['t2', 't3'], lv: 50 },
            { job: 'Saint', titles: ['t4', 't5'], lv: 50 },
            { job: 'Raja Iblis', titles: ['t6'], lv: 101 }
        ];
        function crc32(str) {
            let h = 0x811c9dc5;
            for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
            return (h >>> 0).toString(16).padStart(8, '0');
        }
        function getAtkEl(c) { return c.coat && c.coat.turns > 0 ? c.coat.el : c.element; }
        const JOB_SKILLS = {
            'Hero': { name: 'Tebasan Pahlawan', mp: 45, cd: 3 },
            'Saint': { name: 'Penghakiman Suci', mp: 55, cd: 4 },
            'Raja Iblis': { name: 'Gerhana Kehancuran', mp: 65, cd: 4 }
        };
        const TERRAIN_NAMES = { normal: 'Zona Normal', hampa: 'Zona Hampa Oksigen', distorsi: 'Zona Distorsi Elemen', abyss: 'Zona Tekanan Abyss' };
        function jobSkill(c) { return JOB_SKILLS[c.job] || null; }
        let selectedTowerId = 'main';
        function selectTowerProfile(towerId) {
            selectedTowerId = String(towerId || 'main');
            lastFloorPreviewKey = '';
            if (typeof renderDungeonView === 'function') renderDungeonView();
        }
        function getTowerFloorCfg(f) {
            if (typeof ALTA_ECOSYSTEM === 'undefined' || !ALTA_ECOSYSTEM.getTowerFloorConfig) return null;
            return ALTA_ECOSYSTEM.getTowerFloorConfig(f, selectedTowerId);
        }
        function getFloorWavesCount(f) {
            const cfg = getTowerFloorCfg(f);
            const wc = cfg ? parseInt(cfg.wavesCount, 10) : 0;
            return (Number.isFinite(wc) && wc >= 1 && wc <= 50) ? wc : WAVES_PER_FLOOR;
        }
        function getTowerAutoMinHpPct(f) {
            const cfg = getTowerFloorCfg(f);
            if (cfg && Number.isFinite(Number(cfg.autoAttackMinHpPct))) {
                return Math.max(10, Math.min(90, Math.floor(Number(cfg.autoAttackMinHpPct))));
            }
            const tCfg = (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.getActiveTowerConfig) ? ALTA_ECOSYSTEM.getActiveTowerConfig(selectedTowerId) : null;
            if (tCfg && Number.isFinite(Number(tCfg.autoAttackMinHpPct))) {
                return Math.max(10, Math.min(90, Math.floor(Number(tCfg.autoAttackMinHpPct))));
            }
            return 35;
        }
        function getTerrain(f) {
            const cfg = f > 0 ? getTowerFloorCfg(f) : null;
            if (cfg && cfg.terrainOverride && cfg.terrainOverride !== 'auto' && TERRAIN_NAMES[cfg.terrainOverride]) {
                return cfg.terrainOverride;
            }
            return f >= 81 ? 'abyss' : f >= 61 ? 'distorsi' : f >= 41 ? 'hampa' : 'normal';
        }
        function terrainFloor() { const b = worldState && worldState.activeBattle; return b && !b.finished ? b.floor : 0; }
        function hasFusedEquipped(c) { const e = c.equip || {}, f = c.fused || {}; return [e.weapon, e.artifact].some(id => id && f[id]); }
        function skillMpCost(c, base, effectKind = null, opts = {}) {
            const fl = terrainFloor();
            const hampa = !opts.ignoreTerrain && getTerrain(fl) === 'hampa' && !((c.o2Turns || 0) > 0);
            let cost = base * (hampa ? (c.job === 'Hero' ? 1.1 : 1.2) : 1);
            const anom = (!opts.ignoreTerrain && fl > 0 && typeof getFloorAnomaly === 'function') ? getFloorAnomaly(fl) : null;
            if (anom && anom.mpCostMult) cost *= anom.mpCostMult;
            const mageDisc = (c && c.job === 'Mage') ? 0.15 : 0;
            const activeBuffs = getActiveBantuanBuffs();
            const bantuanDisc = activeBuffs.reduce((sum, b) => sum + (b.skillMpDiscount || 0), 0);
            const synDisc = (typeof getSkillSynergyChain === 'function') ? (getSkillSynergyChain(c).mpDiscount || 0) : 0;
            const evMods = (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.getActiveEventModifiers) ? ALTA_ECOSYSTEM.getActiveEventModifiers() : null;
            const evMpDelta = evMods ? (Number(evMods.skill_mp_cost) || 0) / 100 : 0;
            const discount = Math.min(0.75, mageDisc + bantuanDisc + synDisc - evMpDelta);
            if (discount !== 0) cost *= Math.max(0.25, 1 - discount);
            return Math.max(1, Math.floor(cost));
        }
        function effEnemyDef(b, m, elMult, opts = {}) {
            let d = m.def;
            if (b && b.enemyDebuffs && b.enemyDebuffs.retakTurns > 0) d *= 0.8;
            if (b && b.enemyDebuffs && b.enemyDebuffs.defBreakTurns > 0 && b.enemyDebuffs.defBreakPct > 0) {
                d *= Math.max(0.1, 1 - b.enemyDebuffs.defBreakPct);
            }
            if (b && b.floor && getTerrain(b.floor) === 'distorsi' && elMult === 1) d *= 1.25;
            const st = opts.stats;
            const baseDefPen = st ? (st.defPenPct || 0) : getActiveBantuanBuffs().reduce((sum, x) => sum + (x.defPenPct || 0), 0);
            const totalDefPen = Math.min(0.90, baseDefPen + (opts.extraDefPenPct || 0));
            if (totalDefPen > 0) d *= Math.max(0.1, 1 - totalDefPen);
            return d;
        }
        function jobDmgMult(c, m, opts = {}) {
            let mult = 1;
            if (c.job === 'Hero' && (m.isUnique || m.isBoss)) mult *= 1.25;
            if (c.job === 'Warrior' && opts.isPhysical) {
                const st = opts.stats || computeStats(c);
                mult *= (c.hp > Math.floor(st.maxHp * 0.60)) ? 1.28 : 1.20;
            }
            return mult;
        }
        function getPlayerDamageMultipliers(char, b, m, st, opts = {}) {
            let mult = 1.0;
            if (st.executeDmgBonus > 0 && m && m.maxHp > 0 && (m.hp / m.maxHp) < 0.30) {
                mult *= (1 + st.executeDmgBonus);
            }
            if (char && char.job === 'Assassin' && m && m.maxHp > 0 && (m.hp / m.maxHp) < 0.35) {
                mult *= 1.25;
            }
            if (st.bossDmgBonus > 0 && m && m.isBoss) {
                mult *= (1 + st.bossDmgBonus);
            }
            if (st.towerDmgBonus > 0 && b && b.floor) {
                mult *= (1 + st.towerDmgBonus);
            }
            if (opts.isSkill && st.skillDmgBonus > 0) {
                mult *= (1 + st.skillDmgBonus);
            }
            if (!opts.isPhysical && st.elemDmgBonus > 0) {
                mult *= (1 + st.elemDmgBonus);
            }
            if (st.autoWaveDmgBonus > 0 && typeof isAutoWaveActive !== 'undefined' && isAutoWaveActive) {
                mult *= (1 + st.autoWaveDmgBonus);
            }
            if (st.newFloorDmgBonus > 0 && b && (!Array.isArray(char.clearedFloors) || !char.clearedFloors.includes(b.floor))) {
                mult *= (1 + st.newFloorDmgBonus);
            }
            if (st.comboPerHitBonus > 0 && b && (b.hitStreak || 0) > 0) {
                const comboBonus = Math.min(0.50, (b.hitStreak || 0) * st.comboPerHitBonus);
                mult *= (1 + comboBonus);
            }
            return mult;
        }
        function calcEffectiveHeal(char, baseHeal) {
            const amt = Math.max(0, Math.round(Number(baseHeal) || 0));
            if (amt <= 0) return 0;
            return (char && char.job === 'Healer') ? Math.round(amt * 1.35) : amt;
        }
        function calcEffectiveShield(char, baseShield) {
            const amt = Math.max(0, Math.round(Number(baseShield) || 0));
            if (amt <= 0) return 0;
            return (char && char.job === 'Healer') ? Math.round(amt * 1.35) : amt;
        }
        function calcAlchemyMpRecovery(char, baseMp) {
            const amt = Math.max(0, Math.round(Number(baseMp) || 0));
            if (amt <= 0) return 0;
            return (char && char.job === 'Healer') ? Math.round(amt * 1.25) : amt;
        }
        function getCritChance(char, st) {
            const baseCap = 55;
            const rawBase = Math.min(baseCap, 5 + st.effective.luk * 0.45);
            const bonusPp = (char && char.job === 'Archer') ? 15 : 0;
            const buffBonus = st ? (st.critRateBonus || 0) : 0;
            return Math.min(75, Math.round((rawBase + bonusPp + buffBonus) * 10) / 10);
        }
        function getCritDamageMult(char, st = null) {
            const baseCritDmg = (char && char.job === 'Assassin') ? 1.95 : 1.50;
            const buffBonus = st ? (st.critDmgBonus || 0) : getActiveBantuanBuffs().reduce((sum, x) => sum + (x.critDmgBonus || 0), 0);
            return Math.min(2.25, Number((baseCritDmg + buffBonus).toFixed(2)));
        }
        function getServiceGoldCost(char, baseCost) {
            const raw = Math.max(0, Math.round(Number(baseCost) || 0));
            if (char && char.job === 'Blacksmith') {
                return Math.max(10, Math.round(raw * 0.80));
            }
            return raw;
        }
        function applyHpChange(char, delta, opts = {}) {
            if (!char) return 0;
            const st = opts.stats || computeStats(char);
            const maxHp = st.maxHp;
            const prevHp = Math.min(maxHp, Math.max(0, Number(char.hp) || 0));
            const nextHp = Math.min(maxHp, Math.max(0, Math.round(prevHp + (Number(delta) || 0))));
            char.hp = nextHp;

            const b = opts.battle !== undefined ? opts.battle : (worldState && worldState.activeBattle);
            if (b && !b.finished && delta < 0 && !opts.skipRescue && char.hp > 0 && char.job === 'Saint' && !b.rescueUsed) {
                if (char.hp < Math.ceil(maxHp * 0.25)) {
                    b.rescueUsed = true;
                    const rescueHeal = Math.max(1, Math.floor(maxHp * 0.35));
                    char.hp = Math.min(maxHp, char.hp + rescueHeal);
                    const logFn = opts.logFn || appendBattleLog;
                    logFn(`✨ [Berkah Keabadian] Penyelamatan Mutlak memulihkan +${rescueHeal} HP!`, 'text-emerald-300 font-bold');
                }
            }
            const actualDelta = char.hp - prevHp;
            if (actualDelta > 0 && worldState && char === worldState.player && b && b === worldState.activeBattle && worldState.telemetry) {
                worldState.telemetry.hpHealed = (Number(worldState.telemetry.hpHealed) || 0) + actualDelta;
            }
            if (actualDelta !== 0 && char === (worldState && worldState.player) && (parseInt(char.overdriveStreak, 10) || 0) > 0) {
                const postRatio = maxHp > 0 ? char.hp / maxHp : 1;
                if (postRatio > 0.25 || postRatio < 0.15) {
                    char.overdriveStreak = 0;
                }
            }
            return actualDelta;
        }
        function applyLifesteal(c, dmg, opts = {}) {
            if (dmg <= 0) return;
            const st = opts.stats || computeStats(c);
            const lsPct = (c.job === 'Raja Iblis' ? 0.12 : 0) + (st.lifestealPct || 0);
            if (lsPct > 0) {
                const lsHeal = Math.max(1, Math.floor(dmg * lsPct));
                applyHpChange(c, lsHeal, { stats: st, battle: opts.battle, logFn: opts.logFn });
            }
            if (c.job === 'Raja Iblis') {
                c.mp = Math.min(st.maxMp, Number((c.mp + Math.floor(dmg * 0.04)).toFixed(2)));
            }
        }
        // ELEMENTAL BREAK: sekali per serangan, hanya saat UNGGUL + Pelapis Elemen aktif (+0.3x di satu tempat)
        function applyElementalBreak(c, b, m, el, opts = {}) {
            let out = el;
            const logFn = opts.logFn || appendBattleLog;
            const atkEl = opts.atkEl || getAtkEl(c);
            if (el.mult > 1 && c.coat && c.coat.turns > 0) {
                const mult = Number((el.mult + 0.3).toFixed(2));
                b.enemyDebuffs = { ...(b.enemyDebuffs || {}), retakTurns: 2 };
                logFn(`💥 ELEMENTAL BREAK! Pengali ${mult}x & [Retak Elemen] DEF ${m.name} -20% (1 giliran).`, 'text-amber-300 font-bold');
                out = { mult, label: `BREAK ${mult}x`, short: `${mult}x` };
            }
            if (atkEl === 'Api' && !opts.skipBurn) {
                b.enemyDebuffs = { ...(b.enemyDebuffs || {}), burnTurns: 2 };
                if (m.affix === 'wild_regen') {
                    logFn(`🔥 [Terbakar] Serangan Api membakar ${m.name} & menahan Regenerasi Liar!`, 'text-amber-300');
                }
            }
            if (c.coat && !opts.keepCoat) { c.coat.turns -= 1; if (c.coat.turns <= 0) c.coat = null; }
            return out;
        }
        let invFilter = 'all';
        function setInvFilter(f) { invFilter = f; renderCharsExtra(); }
        let worldState = null;
        let appMode = 'menara'; // 'menara' | 'quiz'
        let quizPausedAutoWave = false;
        if (typeof window !== 'undefined') window.appMode = appMode;
        let activeTab = 'status';
        let charSubTab = 'status';
        let dungeonSubTab = 'tower';
        let marketSubTab = 'shop';
        let systemSubTab = 'guild';
        let logFilter = 'all';
        let logPanel = 'update';
        let selectedFloor = 1;
        let lockBannerTimer = null;
        let autoWaveTimer = null;
        let isAutoWaveActive = false;
        let autoWaveTactics = { autoPotion: false, autoElemSkill: false };
        let sparringSession = null;
        let wasDungeonSealed = false;
        let memoryFallbackStorage = null;
        let migrationAborted = false;
        let higherSchemaBlocked = false;
        let userTouchedState = false;
        let isStateReady = false;
        let unloadFlushDone = false;
        let idbReady = false;

        function isStateFullyReadyForSave(state = worldState) {
            if (!isStateReady) return false;
            if (!state || typeof state !== 'object' || migrationAborted || higherSchemaBlocked) return false;
            const p = state.player;
            if (!p || typeof p !== 'object') return false;
            if (typeof p.name !== 'string' || !p.name.trim()) return false;
            if (!Number.isFinite(Number(p.level)) || Number(p.level) < 1) return false;
            if (!Number.isFinite(Number(p.gold)) || Number(p.gold) < 0) return false;
            if (typeof ALTA_VAULT !== 'undefined') {
                const seal = state.altaChainSeal;
                if (!seal || typeof seal !== 'object' || typeof seal.merkleRoot !== 'string' || !seal.merkleRoot || typeof seal.blockHash !== 'string' || !seal.blockHash || typeof seal.hmacSignature !== 'string' || !seal.hmacSignature) {
                    return false;
                }
            }
            return true;
        }

