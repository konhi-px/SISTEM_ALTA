/* SISTEM - ALTA Single-Source Version Synchronizer (Admin -> Game & Kuis)
 * 0-KV • Aman 100% terhadap localStorage save pemain, IndexedDB, & ALTA-Chain v17.
 */
(function (global) {
    'use strict';

    const API_BASE = 'https://alta-social-backend.opguwehmc.workers.dev';
    const CACHE_KEY = 'ALTA_SYSTEM_VERSION_STATE_V1';
    const FORCE_ACK_KEY = 'ALTA_SYSTEM_VERSION_FORCE_ACK_V1';
    const STATIC_DEPLOY_ACK_KEY = 'ALTA_STATIC_DEPLOY_SIG_V1';
    const BC_NAME = 'alta_realtime_sync_v1';
    const VERSION_REGEX = /^v?\d+\.\d+\.\d+(-[a-zA-Z0-9.]+)?$/;
    const POLL_INTERVAL_MS = 45000;
    const MIN_CHECK_GAP_MS = 12000;

    let currentState = null;
    let bootStaticSig = '';
    let waitingWorker = null;
    let swStaticUpdatePending = false;
    let lastCheckAt = 0;
    let inflightCheck = null;
    let pollTimer = null;
    let toastTimer = null;
    let bcChannel = null;
    const listeners = new Set();

    function isAdminPage() {
        try {
            const p = (global.location && global.location.pathname) ? global.location.pathname.toLowerCase() : '';
            return p.includes('admin') || Boolean(global.document && global.document.getElementById('card-system-version-control'));
        } catch (_) {
            return false;
        }
    }

    function normalizeVersion(raw) {
        const clean = String(raw || '').replace(/^v+/i, '').trim();
        if (!clean || clean.length > 24 || !VERSION_REGEX.test(clean)) return '';
        return `v${clean}`;
    }

    function formatWitaDateTime(tsMs) {
        const n = Number(tsMs);
        if (!Number.isFinite(n) || n <= 0) return '-';
        try {
            const parts = new Intl.DateTimeFormat('en-GB', {
                timeZone: 'Asia/Makassar',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
                hour12: false
            }).formatToParts(new Date(n));
            const get = (t) => (parts.find((p) => p.type === t) || {}).value || '00';
            return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')} WITA`;
        } catch (_) {
            return new Date(n + 8 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' WITA';
        }
    }

    function sanitizeState(raw, source = 'cache') {
        const obj = (raw && typeof raw === 'object') ? raw : {};
        const ver = normalizeVersion(obj.version || obj.uiVersion);
        if (!ver) return null;
        const updatedAt = Math.max(0, Number(obj.updatedAt) || 0);
        return {
            version: ver,
            buildId: String(obj.buildId || '').trim().slice(0, 32),
            note: String(obj.note || '').trim().slice(0, 160),
            forceReload: Boolean(obj.forceReload),
            updatedAt,
            updatedAtWita: obj.updatedAtWita || (updatedAt ? formatWitaDateTime(updatedAt) : '-'),
            source
        };
    }

    function readCachedState() {
        try {
            const raw = global.localStorage ? global.localStorage.getItem(CACHE_KEY) : null;
            if (!raw) return null;
            return sanitizeState(JSON.parse(raw), 'cache');
        } catch (_) {
            return null;
        }
    }

    function writeCachedState(state) {
        if (!state || !state.version) return;
        try {
            if (global.localStorage) {
                global.localStorage.setItem(CACHE_KEY, JSON.stringify({
                    version: state.version,
                    buildId: state.buildId || '',
                    note: state.note || '',
                    forceReload: Boolean(state.forceReload),
                    updatedAt: Number(state.updatedAt) || 0,
                    updatedAtWita: state.updatedAtWita || ''
                }));
            }
        } catch (_) {}
    }

    function getForceAckToken(state) {
        if (!state) return '';
        return `${state.version}|${Number(state.updatedAt) || 0}|${state.buildId || ''}`;
    }

    function readForceAck() {
        try {
            return (global.localStorage && global.localStorage.getItem(FORCE_ACK_KEY)) || '';
        } catch (_) {
            return '';
        }
    }

    function writeForceAck(state) {
        const token = getForceAckToken(state);
        if (!token) return;
        try {
            if (global.localStorage) global.localStorage.setItem(FORCE_ACK_KEY, token);
        } catch (_) {}
    }

    function readStaticDeployAck() {
        try {
            return (global.localStorage && global.localStorage.getItem(STATIC_DEPLOY_ACK_KEY)) || '';
        } catch (_) {
            return '';
        }
    }

    function writeStaticDeployAck(sig) {
        if (!sig) return;
        try {
            if (global.localStorage) global.localStorage.setItem(STATIC_DEPLOY_ACK_KEY, sig);
        } catch (_) {}
    }

    function getVersion() {
        return (currentState && currentState.version) || 'v2.13.0';
    }

    function getState() {
        return currentState ? { ...currentState } : {
            version: 'v2.13.0',
            buildId: '20261219-7',
            note: '',
            forceReload: false,
            updatedAt: 0,
            updatedAtWita: '-',
            source: 'fallback'
        };
    }

    function applyVersionToDom(state) {
        const ver = (state && state.version) || getVersion();
        if (typeof document === 'undefined') return;
        const nodes = document.querySelectorAll('[data-alta-version]');
        for (let i = 0; i < nodes.length; i++) {
            const el = nodes[i];
            if (el.textContent !== ver) {
                el.textContent = ver;
            }
        }
    }

    function notifyListeners(state, meta) {
        listeners.forEach((cb) => {
            try { cb(state, meta); } catch (_) {}
        });
    }

    function ensureStyleInjected() {
        if (typeof document === 'undefined' || document.getElementById('alta-updater-style')) return;
        const style = document.createElement('style');
        style.id = 'alta-updater-style';
        style.textContent = [
            '.alta-upd-banner{position:fixed;left:50%;transform:translateX(-50%);top:calc(8px + env(safe-area-inset-top,0px));z-index:9998;width:min(calc(100% - 20px),540px);display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 12px;border-radius:10px;background:rgba(8,47,73,0.96);border:1px solid rgba(34,211,238,0.72);color:#e0f2fe;font-family:"JetBrains Mono",ui-monospace,monospace;font-size:12px;font-weight:700;box-shadow:0 8px 24px rgba(0,0,0,0.45);backdrop-filter:blur(8px);}',
            '.alta-upd-banner.hidden{display:none!important;}',
            '.alta-upd-banner-txt{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
            '.alta-upd-banner-btn{flex-shrink:0;border:1px solid rgba(251,191,36,0.75);background:rgba(245,158,11,0.22);color:#fde68a;border-radius:7px;padding:5px 10px;font-family:inherit;font-size:11px;font-weight:800;cursor:pointer;white-space:nowrap;}',
            '.alta-upd-banner-btn:hover{background:rgba(245,158,11,0.35);}',
            '.alta-upd-toast{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:9997;max-width:min(calc(100% - 24px),440px);padding:8px 14px;border-radius:999px;background:rgba(15,23,42,0.95);border:1px solid rgba(52,211,153,0.6);color:#a7f3d0;font-family:"JetBrains Mono",ui-monospace,monospace;font-size:12px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 8px 24px rgba(0,0,0,0.45);transition:opacity 0.2s ease;}',
            '.alta-upd-toast.hidden{display:none!important;}'
        ].join('');
        (document.head || document.documentElement).appendChild(style);
    }

    function showSyncToast(versionStr) {
        if (typeof document === 'undefined' || !document.body || isAdminPage()) return;
        const ver = normalizeVersion(versionStr) || getVersion();
        ensureStyleInjected();
        let toast = document.getElementById('alta-updater-toast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'alta-updater-toast';
            toast.className = 'alta-upd-toast hidden';
            toast.setAttribute('role', 'status');
            document.body.appendChild(toast);
        }
        toast.textContent = `Versi sinkron: ${ver}`;
        toast.classList.remove('hidden');
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            toast.classList.add('hidden');
        }, 3400);
    }

    function hideAllUpdateBanners() {
        if (typeof document === 'undefined') return;
        const ids = ['alta-ui-update-banner', 'qz-update-banner', 'alta-updater-banner'];
        for (let i = 0; i < ids.length; i++) {
            const el = document.getElementById(ids[i]);
            if (el) el.classList.add('hidden');
        }
    }

    function isValidRemoteVersion(versionStr) {
        const raw = String(versionStr == null ? '' : versionStr).trim();
        if (!raw || raw === '-' || !/^v?\d+\.\d+\.\d+/.test(raw)) return '';
        return normalizeVersion(raw);
    }

    function showReloadBanner(versionStr) {
        if (typeof document === 'undefined' || !document.body || isAdminPage()) return;
        const ver = isValidRemoteVersion(versionStr);
        if (!ver) {
            hideAllUpdateBanners();
            return;
        }

        // Jika halaman punya banner statis legacy, sembunyikan agar tidak ganda
        const legacyGameBanner = document.getElementById('alta-ui-update-banner');
        if (legacyGameBanner) legacyGameBanner.classList.add('hidden');
        const legacyQuizBanner = document.getElementById('qz-update-banner');
        if (legacyQuizBanner) legacyQuizBanner.classList.add('hidden');

        ensureStyleInjected();
        let banner = document.getElementById('alta-updater-banner');
        if (!banner) {
            banner = document.createElement('div');
            banner.id = 'alta-updater-banner';
            banner.className = 'alta-upd-banner hidden';
            banner.setAttribute('role', 'region');
            banner.setAttribute('aria-label', 'Pembaruan Sistem');

            const span = document.createElement('span');
            span.id = 'alta-updater-banner-text';
            span.className = 'alta-upd-banner-txt';

            const btn = document.createElement('button');
            btn.type = 'button';
            btn.id = 'alta-updater-apply-btn';
            btn.className = 'alta-upd-banner-btn';
            btn.textContent = 'Perbarui';
            btn.addEventListener('click', () => {
                applyCleanUpdate();
            });

            banner.appendChild(span);
            banner.appendChild(btn);
            document.body.appendChild(banner);
        }
        const txtEl = document.getElementById('alta-updater-banner-text');
        if (txtEl) txtEl.textContent = `Update ${ver} • Data aman`;
        banner.classList.remove('hidden');
    }

    async function applyCleanUpdate() {
        try {
            if (typeof global.flushSave === 'function') {
                global.flushSave({ beforeUnload: true });
            }
        } catch (_) {}

        if (currentState) writeForceAck(currentState);
        if (bootStaticSig) writeStaticDeployAck(bootStaticSig);

        // Hapus HANYA Cache Storage (TIDAK PERNAH menyentuh localStorage save / IndexedDB / ALTA-Chain)
        try {
            if (typeof caches !== 'undefined' && caches.keys) {
                const keys = await caches.keys();
                await Promise.all(keys.map((k) => caches.delete(k).catch(() => false)));
            }
        } catch (_) {}

        try {
            if (waitingWorker && typeof waitingWorker.postMessage === 'function') {
                waitingWorker.postMessage({ type: 'SKIP_WAITING' });
            } else if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
                const reg = await navigator.serviceWorker.getRegistration().catch(() => null);
                if (reg) {
                    if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
                    if (typeof reg.update === 'function') await reg.update().catch(() => {});
                }
            }
        } catch (_) {}

        setTimeout(() => {
            try { global.location.reload(); } catch (_) {}
        }, 160);
    }

    function applyVersionState(rawState, opts = {}) {
        const next = sanitizeState(rawState, opts.source || 'backend');
        if (!next) return currentState;

        const prev = currentState;
        const prevVer = prev ? prev.version : '';
        const prevUpdatedAt = prev ? (Number(prev.updatedAt) || 0) : 0;

        // Jangan timpa versi backend dengan data statis/cache yang timestamp-nya lebih lama
        if (prev && opts.source === 'static' && prev.source === 'backend' && prevUpdatedAt >= next.updatedAt) {
            return prev;
        }
        if (prev && opts.source === 'static' && prevUpdatedAt > next.updatedAt) {
            return prev;
        }

        const versionChanged = Boolean(prevVer && prevVer !== next.version);
        const stampChanged = Boolean(prev && (next.updatedAt > prevUpdatedAt || next.buildId !== prev.buildId));

        currentState = next;
        writeCachedState(next);
        applyVersionToDom(next);

        if (opts.broadcast && bcChannel) {
            try {
                bcChannel.postMessage({ type: 'SYSTEM_VERSION_UPDATED', systemVersion: next });
            } catch (_) {}
        }

        if (!isAdminPage()) {
            const needForceReload = Boolean(next.forceReload && readForceAck() !== getForceAckToken(next));
            const remoteIsDifferent = Boolean(prevVer && prevVer !== next.version && next.source !== 'cache');
            const needAssetReload = Boolean(needForceReload || opts.staticDeployChanged || swStaticUpdatePending);

            if (needAssetReload && isValidRemoteVersion(next.version)) {
                showReloadBanner(next.version);
            } else {
                hideAllUpdateBanners();
                if ((versionChanged || (stampChanged && opts.fromLivePoll) || remoteIsDifferent) && !opts.silent) {
                    showSyncToast(next.version);
                }
            }
        }

        notifyListeners(next, {
            previousVersion: prevVer,
            versionChanged,
            stampChanged,
            source: next.source
        });
        return next;
    }

    async function fetchBackendVersion() {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 8000) : null;
        try {
            const res = await fetch(`${API_BASE}/system/version?t=${Date.now()}`, {
                cache: 'no-store',
                signal: controller ? controller.signal : undefined
            });
            if (!res.ok) return null;
            const json = await res.json().catch(() => null);
            if (!json || json.ok === false) return null;
            return sanitizeState(json, 'backend');
        } catch (_) {
            return null;
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    async function fetchStaticUiVersion() {
        if (typeof global.location !== 'undefined' && global.location.protocol === 'file:') return null;
        try {
            const res = await fetch(`./ui-version.json?t=${Date.now()}`, { cache: 'no-store' });
            if (!res.ok) return null;
            const json = await res.json().catch(() => null);
            const st = sanitizeState(json, 'static');
            if (!st) return null;
            return {
                state: st,
                sig: `${st.version}|${st.buildId}|${st.updatedAt}`
            };
        } catch (_) {
            return null;
        }
    }

    async function checkNow(opts = {}) {
        const now = Date.now();
        if (!opts.force && (now - lastCheckAt) < MIN_CHECK_GAP_MS && opts.reason !== 'visibility' && opts.reason !== 'online') {
            return currentState;
        }
        if (inflightCheck) return inflightCheck;
        lastCheckAt = now;

        inflightCheck = (async () => {
            const [backendState, staticRes] = await Promise.all([
                fetchBackendVersion(),
                fetchStaticUiVersion()
            ]);

            let staticDeployChanged = false;
            if (staticRes && staticRes.sig) {
                if (!bootStaticSig) {
                    bootStaticSig = staticRes.sig;
                    const lastAckSig = readStaticDeployAck();
                    if (lastAckSig && lastAckSig !== staticRes.sig && !isAdminPage()) {
                        staticDeployChanged = true;
                    } else if (!lastAckSig) {
                        writeStaticDeployAck(staticRes.sig);
                    }
                } else if (bootStaticSig !== staticRes.sig) {
                    bootStaticSig = staticRes.sig;
                    staticDeployChanged = true;
                }
            }

            const staticState = staticRes ? staticRes.state : null;
            if (staticState) {
                return applyVersionState(staticState, {
                    source: 'static',
                    staticDeployChanged,
                    fromLivePoll: opts.reason !== 'init_sync',
                    silent: Boolean(opts.silent)
                });
            }
            if (backendState) {
                return applyVersionState(backendState, {
                    source: 'backend',
                    staticDeployChanged,
                    fromLivePoll: opts.reason !== 'init_sync',
                    silent: Boolean(opts.silent)
                });
            }
            const cached = readCachedState();
            if (cached) {
                return applyVersionState(cached, { source: 'cache', staticDeployChanged, silent: Boolean(opts.silent) });
            }
            return currentState;
        })().finally(() => {
            inflightCheck = null;
        });

        return inflightCheck;
    }

    function acceptExternalPayload(systemVersionObj) {
        const incoming = sanitizeState(systemVersionObj, 'backend');
        if (!incoming) return currentState;
        const curTs = currentState ? (Number(currentState.updatedAt) || 0) : 0;
        if (!currentState || incoming.updatedAt >= curTs || incoming.version !== currentState.version) {
            return applyVersionState(incoming, { source: 'backend', fromLivePoll: true });
        }
        return currentState;
    }

    function bindServiceWorkerUpdates(reg) {
        if (!reg) return;
        try {
            if (reg.waiting) {
                waitingWorker = reg.waiting;
                swStaticUpdatePending = true;
                if (!isAdminPage()) showReloadBanner(getVersion());
            }
            reg.addEventListener('updatefound', () => {
                const nw = reg.installing;
                if (!nw) return;
                nw.addEventListener('statechange', () => {
                    if (nw.state === 'installed' && navigator.serviceWorker && navigator.serviceWorker.controller) {
                        waitingWorker = nw;
                        swStaticUpdatePending = true;
                        if (!isAdminPage()) showReloadBanner(getVersion());
                    }
                });
            });
        } catch (_) {}
    }

    function init() {
        const initialCached = readCachedState();
        if (initialCached) {
            currentState = initialCached;
        } else {
            currentState = sanitizeState({
                version: 'v2.13.0',
                buildId: '20261219-7',
                note: '',
                forceReload: false,
                updatedAt: 0
            }, 'fallback');
        }
        applyVersionToDom(currentState);
        hideAllUpdateBanners();

        if (typeof global.BroadcastChannel !== 'undefined' && !bcChannel) {
            try {
                bcChannel = new global.BroadcastChannel(BC_NAME);
                bcChannel.addEventListener('message', (ev) => {
                    const msg = ev && ev.data;
                    if (msg && msg.type === 'SYSTEM_VERSION_UPDATED' && msg.systemVersion) {
                        acceptExternalPayload(msg.systemVersion);
                    }
                });
            } catch (_) {}
        }

        if (typeof document !== 'undefined') {
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', () => {
                    applyVersionToDom(currentState);
                    checkNow({ reason: 'boot', force: true });
                }, { once: true });
            } else {
                checkNow({ reason: 'boot', force: true });
            }

            document.addEventListener('visibilitychange', () => {
                if (!document.hidden) {
                    checkNow({ reason: 'visibility', force: true });
                }
            });
        }

        if (typeof global.addEventListener === 'function') {
            global.addEventListener('online', () => {
                checkNow({ reason: 'online', force: true });
            });
            global.addEventListener('focus', () => {
                checkNow({ reason: 'focus' });
            });
        }

        if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && global.location && global.location.protocol !== 'file:') {
            try {
                navigator.serviceWorker.addEventListener('message', (ev) => {
                    const d = ev && ev.data;
                    if (d && d.type === 'ALTA_SW_UPDATED') {
                        swStaticUpdatePending = true;
                        checkNow({ reason: 'sw', force: true });
                    }
                });
                navigator.serviceWorker.getRegistration().then((reg) => {
                    if (reg) bindServiceWorkerUpdates(reg);
                }).catch(() => {});
            } catch (_) {}
        }

        if (!pollTimer) {
            pollTimer = setInterval(() => {
                if (typeof document !== 'undefined' && document.hidden) return;
                checkNow({ reason: 'poll' });
            }, POLL_INTERVAL_MS);
        }
    }

    function onVersionChange(cb) {
        if (typeof cb === 'function') {
            listeners.add(cb);
            return () => listeners.delete(cb);
        }
        return () => {};
    }

    const api = {
        API_BASE,
        init,
        checkNow,
        getVersion,
        getState,
        normalizeVersion,
        formatWitaDateTime,
        applyVersionToDom,
        applyVersionState,
        acceptExternalPayload,
        applyCleanUpdate,
        hideAllUpdateBanners,
        showReloadBanner,
        bindServiceWorkerUpdates,
        onVersionChange
    };

    global.ALTA_UPDATER = api;
    init();
})(typeof window !== 'undefined' ? window : self);
