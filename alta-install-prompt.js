/* SISTEM - ALTA Universal Cross-Browser PWA Install Prompt (100% Client-Side • 0 Worker Load) */
(function (global) {
    'use strict';

    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    // Jangan pernah tampil otomatis di halaman Admin agar tidak mengganggu login 3 lapis & audit
    try {
        const path = String(window.location.pathname || '').toLowerCase();
        if (path.endsWith('/admin.html') || path.endsWith('/admin') || path.includes('/admin/')) {
            return;
        }
    } catch (_) {}

    const STORAGE_KEY = 'alta_pwa_install_choice';
    const ICON_SRC = './icon-512.png';
    const STYLE_ID = 'alta-install-prompt-style';
    const MODAL_ID = 'alta-install-prompt-modal';
    const SHOW_DELAY_MS = 2500;
    const RETRY_INTERVAL_MS = 4000;
    const MAX_RETRIES = 5;

    let deferredPrompt = (global.__ALTA_DEFERRED_INSTALL_PROMPT && typeof global.__ALTA_DEFERRED_INSTALL_PROMPT.prompt === 'function')
        ? global.__ALTA_DEFERRED_INSTALL_PROMPT
        : null;
    let showTimer = null;
    let retryCount = 0;
    let modalMode = 'prompt'; // 'prompt' | 'webview' | 'ios' | 'firefox_android' | 'safari_mac' | 'manual'
    let hasShownThisLoad = false;

    function getUserAgent() {
        try {
            return String((window.navigator && window.navigator.userAgent) || '');
        } catch (_) {
            return '';
        }
    }

    function isStandaloneMode() {
        const modes = ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'];
        try {
            if (window.matchMedia) {
                for (let i = 0; i < modes.length; i++) {
                    if (window.matchMedia('(display-mode: ' + modes[i] + ')').matches) return true;
                }
            }
        } catch (_) {}
        try {
            if (window.navigator && window.navigator.standalone === true) return true;
        } catch (_) {}
        try {
            if (document.referrer && String(document.referrer).indexOf('android-app://') === 0) return true;
        } catch (_) {}
        return false;
    }

    function detectPlatform() {
        const ua = getUserAgent();
        const uaLower = ua.toLowerCase();
        const maxTouch = (function () {
            try { return Number(window.navigator.maxTouchPoints) || 0; } catch (_) { return 0; }
        })();

        // 1) In-App Browser / WebView (WhatsApp, Instagram, TikTok, Facebook, Telegram, Line, Twitter/X)
        const isWebView = /whatsapp|instagram|fbav|fban|fb_iab|fb4a|tiktok|bytedance|musical_ly|telegram|\bline\/|twitter|\bx\/[0-9]|snapchat|; wv\)/i.test(ua);
        if (isWebView) return 'webview';

        // 2) iOS / iPadOS (Safari, Chrome iOS, Edge iOS, Firefox iOS, Brave iOS, termasuk iPadOS mode desktop)
        const isIos = /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && maxTouch > 1);
        if (isIos) return 'ios';

        // 3) Firefox Android
        const isAndroid = /android/i.test(uaLower);
        const isFirefox = /firefox|fennec|focus/i.test(uaLower);
        if (isAndroid && isFirefox) return 'firefox_android';

        // 4) Safari macOS (desktop)
        const isMac = /macintosh|mac os x/i.test(uaLower) && maxTouch <= 1;
        const isSafari = /safari/i.test(uaLower) && !/chrome|chromium|crios|edg|opr|opera|brave|vivaldi|firefox|fxios|duckduckgo/i.test(uaLower);
        if (isMac && isSafari) return 'safari_mac';

        // 5) Browser desktop / lainnya tanpa prompt otomatis
        return 'manual';
    }

    function readChoice() {
        try {
            if (!window.localStorage) return null;
            const raw = window.localStorage.getItem(STORAGE_KEY);
            if (!raw) return null;
            if (raw === 'dismissed' || raw === 'installed') {
                return { status: raw, at: 0 };
            }
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object' && (parsed.status === 'dismissed' || parsed.status === 'installed')) {
                return { status: parsed.status, at: Number(parsed.at) || 0 };
            }
        } catch (_) {}
        return null;
    }

    function saveChoice(status) {
        try {
            if (!window.localStorage) return;
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
                status: String(status || 'dismissed'),
                at: Date.now()
            }));
        } catch (_) {}
    }

    function shouldSuppressAutoShow() {
        if (isStandaloneMode()) return true;
        const choice = readChoice();
        if (choice && (choice.status === 'dismissed' || choice.status === 'installed')) return true;
        return false;
    }

    function isElementActuallyVisible(el) {
        if (!el) return false;
        try {
            if (el.classList && el.classList.contains('hidden')) return false;
            const cs = window.getComputedStyle ? window.getComputedStyle(el) : null;
            if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0)) {
                return false;
            }
            if (el.getBoundingClientRect) {
                const rect = el.getBoundingClientRect();
                if (rect && rect.width === 0 && rect.height === 0) return false;
            }
        } catch (_) {
            return false;
        }
        return true;
    }

    function isBlockedByUiOverlay() {
        const updateIds = ['alta-updater-banner', 'alta-ui-update-banner', 'qz-update-banner'];
        for (let i = 0; i < updateIds.length; i++) {
            const banner = document.getElementById(updateIds[i]);
            if (isElementActuallyVisible(banner)) return true;
        }
        try {
            const dialogs = document.querySelectorAll('[role="dialog"], [aria-modal="true"]');
            for (let i = 0; i < dialogs.length; i++) {
                const d = dialogs[i];
                if (!d || d.id === MODAL_ID) continue;
                if (isElementActuallyVisible(d)) return true;
            }
        } catch (_) {}
        return false;
    }

    function getDeferredPrompt() {
        if (deferredPrompt && typeof deferredPrompt.prompt === 'function') return deferredPrompt;
        if (global.__ALTA_DEFERRED_INSTALL_PROMPT && typeof global.__ALTA_DEFERRED_INSTALL_PROMPT.prompt === 'function') {
            deferredPrompt = global.__ALTA_DEFERRED_INSTALL_PROMPT;
            return deferredPrompt;
        }
        return null;
    }

    function clearDeferredPrompt() {
        deferredPrompt = null;
        try { global.__ALTA_DEFERRED_INSTALL_PROMPT = null; } catch (_) {}
    }

    async function copyCurrentUrl(btnEl) {
        const urlText = (function () {
            try { return String(window.location.href || ''); } catch (_) { return 'https://konhi-px.github.io/SISTEM_ALTA/'; }
        })();
        let copied = false;
        try {
            if (window.navigator && window.navigator.clipboard && typeof window.navigator.clipboard.writeText === 'function') {
                await window.navigator.clipboard.writeText(urlText);
                copied = true;
            }
        } catch (_) {}

        if (!copied) {
            try {
                const ta = document.createElement('textarea');
                ta.value = urlText;
                ta.setAttribute('readonly', '');
                ta.style.position = 'fixed';
                ta.style.left = '-9999px';
                ta.style.top = '0';
                document.body.appendChild(ta);
                ta.focus();
                ta.select();
                if (ta.setSelectionRange) ta.setSelectionRange(0, urlText.length);
                copied = Boolean(document.execCommand && document.execCommand('copy'));
                document.body.removeChild(ta);
            } catch (_) {}
        }

        if (btnEl) {
            btnEl.textContent = copied ? '✓ Link Tersalin!' : 'Salin Manual';
            if (copied) {
                btnEl.disabled = true;
                setTimeout(() => {
                    try {
                        btnEl.disabled = false;
                        btnEl.textContent = 'Salin Link';
                    } catch (_) {}
                }, 2200);
            }
        }
        return copied;
    }

    function injectStyles() {
        if (document.getElementById(STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = [
            '.alta-ip-backdrop {',
            '  position: fixed;',
            '  top: 0; right: 0; bottom: 0; left: 0;',
            '  inset: 0;',
            '  z-index: 160;',
            '  display: -webkit-box;',
            '  display: -webkit-flex;',
            '  display: flex;',
            '  -webkit-box-align: center;',
            '  -webkit-align-items: center;',
            '  align-items: center;',
            '  -webkit-box-pack: center;',
            '  -webkit-justify-content: center;',
            '  justify-content: center;',
            '  min-height: 100vh;',
            '  min-height: 100dvh;',
            '  background: rgba(5, 7, 12, 0.8);',
            '  -webkit-backdrop-filter: blur(4px);',
            '  backdrop-filter: blur(4px);',
            '  padding: 16px;',
            '  padding: max(16px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));',
            '  -webkit-box-sizing: border-box;',
            '  box-sizing: border-box;',
            '  -webkit-animation: altaIpFadeIn 180ms ease-out;',
            '  animation: altaIpFadeIn 180ms ease-out;',
            '}',
            '.alta-ip-backdrop.hidden { display: none !important; }',
            '.alta-ip-card {',
            '  width: 100%;',
            '  max-width: 372px;',
            '  border-radius: 18px;',
            '  background: #121316;',
            '  background: linear-gradient(165deg, #171920 0%, #121316 55%, #0c0e13 100%);',
            '  border: 1px solid rgba(245, 197, 66, 0.42);',
            '  box-shadow: 0 20px 48px rgba(0, 0, 0, 0.62), 0 0 0 1px rgba(245, 197, 66, 0.08) inset;',
            '  padding: 20px 18px 18px;',
            '  color: #f3ecd8;',
            '  text-align: center;',
            '  font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;',
            '  -webkit-box-sizing: border-box;',
            '  box-sizing: border-box;',
            '  -webkit-animation: altaIpPopIn 200ms cubic-bezier(0.2, 0.9, 0.3, 1);',
            '  animation: altaIpPopIn 200ms cubic-bezier(0.2, 0.9, 0.3, 1);',
            '}',
            '.alta-ip-icon {',
            '  width: 64px;',
            '  height: 64px;',
            '  border-radius: 16px;',
            '  display: block;',
            '  margin: 0 auto 12px;',
            '  border: 1px solid rgba(245, 197, 66, 0.45);',
            '  background: #121316;',
            '  object-fit: cover;',
            '  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.45);',
            '}',
            '.alta-ip-title {',
            '  margin: 0 0 8px;',
            '  font-size: 16px;',
            '  font-weight: 800;',
            '  line-height: 1.3;',
            '  color: #fde68a;',
            '  letter-spacing: 0.01em;',
            '}',
            '.alta-ip-desc {',
            '  margin: 0 0 18px;',
            '  font-size: 13px;',
            '  line-height: 1.5;',
            '  color: #cbd5e1;',
            '}',
            '.alta-ip-guide {',
            '  margin: 0 0 18px;',
            '  padding: 12px;',
            '  border-radius: 12px;',
            '  background: rgba(255, 255, 255, 0.04);',
            '  border: 1px solid rgba(148, 163, 184, 0.22);',
            '  font-size: 13px;',
            '  line-height: 1.55;',
            '  color: #e2e8f0;',
            '  text-align: left;',
            '}',
            '.alta-ip-actions {',
            '  display: grid;',
            '  grid-template-columns: 1fr 1fr;',
            '  gap: 10px;',
            '}',
            '.alta-ip-actions.single {',
            '  grid-template-columns: 1fr;',
            '}',
            '.alta-ip-btn {',
            '  min-height: 44px;',
            '  border-radius: 12px;',
            '  font-size: 14px;',
            '  font-weight: 800;',
            '  cursor: pointer;',
            '  padding: 10px 14px;',
            '  -webkit-transition: -webkit-transform 120ms ease, filter 120ms ease, background 120ms ease;',
            '  transition: transform 120ms ease, filter 120ms ease, background 120ms ease;',
            '  touch-action: manipulation;',
            '  -webkit-tap-highlight-color: transparent;',
            '  -webkit-appearance: none;',
            '  appearance: none;',
            '}',
            '.alta-ip-btn:active { -webkit-transform: scale(0.97); transform: scale(0.97); }',
            '.alta-ip-btn:disabled { opacity: 0.78; cursor: default; }',
            '.alta-ip-btn-primary {',
            '  background: #f5c542;',
            '  background: linear-gradient(135deg, #f5c542 0%, #d99b1e 100%);',
            '  color: #161103;',
            '  border: 1px solid rgba(254, 240, 138, 0.72);',
            '  box-shadow: 0 4px 14px rgba(245, 197, 66, 0.28);',
            '}',
            '.alta-ip-btn-primary:hover { filter: brightness(1.05); }',
            '.alta-ip-btn-secondary {',
            '  background: rgba(30, 34, 43, 0.94);',
            '  color: #cbd5e1;',
            '  border: 1px solid rgba(148, 163, 184, 0.28);',
            '}',
            '.alta-ip-btn-secondary:hover { background: rgba(45, 51, 64, 0.96); }',
            '@media (max-width: 340px) {',
            '  .alta-ip-card { padding: 16px 14px 14px; }',
            '  .alta-ip-title { font-size: 15px; }',
            '  .alta-ip-desc, .alta-ip-guide { font-size: 12.5px; }',
            '  .alta-ip-btn { min-height: 42px; font-size: 13px; }',
            '}',
            '@-webkit-keyframes altaIpFadeIn { from { opacity: 0; } to { opacity: 1; } }',
            '@keyframes altaIpFadeIn { from { opacity: 0; } to { opacity: 1; } }',
            '@-webkit-keyframes altaIpPopIn { from { opacity: 0; -webkit-transform: translateY(8px) scale(0.97); } to { opacity: 1; -webkit-transform: translateY(0) scale(1); } }',
            '@keyframes altaIpPopIn { from { opacity: 0; transform: translateY(8px) scale(0.97); } to { opacity: 1; transform: translateY(0) scale(1); } }',
            '@media (prefers-reduced-motion: reduce) {',
            '  .alta-ip-backdrop, .alta-ip-card { -webkit-animation: none; animation: none; }',
            '  .alta-ip-btn { -webkit-transition: none; transition: none; }',
            '}'
        ].join('\n');
        document.head.appendChild(style);
    }

    function ensureModal() {
        injectStyles();
        let backdrop = document.getElementById(MODAL_ID);
        if (backdrop) return backdrop;

        backdrop = document.createElement('div');
        backdrop.id = MODAL_ID;
        backdrop.className = 'alta-ip-backdrop hidden';
        backdrop.setAttribute('role', 'dialog');
        backdrop.setAttribute('aria-modal', 'true');
        backdrop.setAttribute('aria-labelledby', 'alta-ip-title');

        const card = document.createElement('div');
        card.className = 'alta-ip-card';

        const icon = document.createElement('img');
        icon.className = 'alta-ip-icon';
        icon.src = ICON_SRC;
        icon.width = 64;
        icon.height = 64;
        icon.alt = 'Ikon SISTEM ALTA';
        icon.decoding = 'async';

        const title = document.createElement('h2');
        title.id = 'alta-ip-title';
        title.className = 'alta-ip-title';

        const body = document.createElement('p');
        body.id = 'alta-ip-body';
        body.className = 'alta-ip-desc';

        const actions = document.createElement('div');
        actions.id = 'alta-ip-actions';
        actions.className = 'alta-ip-actions';

        card.appendChild(icon);
        card.appendChild(title);
        card.appendChild(body);
        card.appendChild(actions);
        backdrop.appendChild(card);

        backdrop.addEventListener('click', (ev) => {
            if (ev && ev.target === backdrop) dismissModal();
        });

        document.body.appendChild(backdrop);
        return backdrop;
    }

    function appendOkButton(actions, label) {
        const okBtn = document.createElement('button');
        okBtn.type = 'button';
        okBtn.id = 'alta-ip-btn-ok';
        okBtn.className = 'alta-ip-btn alta-ip-btn-primary';
        okBtn.textContent = label || 'Mengerti';
        okBtn.addEventListener('click', dismissModal);
        actions.appendChild(okBtn);
    }

    function renderModalContent(mode) {
        modalMode = mode || 'prompt';
        const backdrop = ensureModal();
        const title = backdrop.querySelector('#alta-ip-title');
        const body = backdrop.querySelector('#alta-ip-body');
        const actions = backdrop.querySelector('#alta-ip-actions');
        if (!title || !body || !actions) return;

        actions.innerHTML = '';

        if (modalMode === 'webview') {
            title.textContent = 'Buka di Browser Utama';
            body.className = 'alta-ip-guide';
            body.textContent = 'Untuk menginstal, buka link ini dulu di browser utama HP (Chrome / Safari).';
            actions.className = 'alta-ip-actions';

            const copyBtn = document.createElement('button');
            copyBtn.type = 'button';
            copyBtn.id = 'alta-ip-btn-copy';
            copyBtn.className = 'alta-ip-btn alta-ip-btn-primary';
            copyBtn.textContent = 'Salin Link';
            copyBtn.addEventListener('click', () => { copyCurrentUrl(copyBtn); });

            const okBtn = document.createElement('button');
            okBtn.type = 'button';
            okBtn.id = 'alta-ip-btn-ok';
            okBtn.className = 'alta-ip-btn alta-ip-btn-secondary';
            okBtn.textContent = 'Mengerti';
            okBtn.addEventListener('click', dismissModal);

            actions.appendChild(okBtn);
            actions.appendChild(copyBtn);
            return;
        }

        if (modalMode === 'ios') {
            title.textContent = 'Pasang di iPhone / iPad';
            body.className = 'alta-ip-guide';
            body.textContent = 'Ketuk ikon Bagikan (Share) → pilih Tambah ke Layar Utama (Add to Home Screen).';
            actions.className = 'alta-ip-actions single';
            appendOkButton(actions, 'Mengerti');
            return;
        }

        if (modalMode === 'firefox_android') {
            title.textContent = 'Pasang di Firefox Android';
            body.className = 'alta-ip-guide';
            body.textContent = 'Ketuk menu ⋮ → pilih Instal / Tambahkan ke layar utama.';
            actions.className = 'alta-ip-actions single';
            appendOkButton(actions, 'Mengerti');
            return;
        }

        if (modalMode === 'safari_mac') {
            title.textContent = 'Pasang di Safari macOS';
            body.className = 'alta-ip-guide';
            body.textContent = 'Ketuk menu File / Bagikan → pilih Tambahkan ke Dock (Add to Dock).';
            actions.className = 'alta-ip-actions single';
            appendOkButton(actions, 'Mengerti');
            return;
        }

        if (modalMode === 'manual') {
            title.textContent = 'Instal Lewat Menu Browser';
            body.className = 'alta-ip-guide';
            body.textContent = 'Ketuk menu ⋮ atau ≡ di browser lalu pilih Instal aplikasi / Tambahkan ke layar utama / Buat pintasan.';
            actions.className = 'alta-ip-actions single';
            appendOkButton(actions, 'Mengerti');
            return;
        }

        title.textContent = 'Instal Aplikasi SISTEM ALTA?';
        body.className = 'alta-ip-desc';
        body.textContent = 'Main lebih cepat layar penuh langsung dari layar utama. Data & progres game tetap aman.';
        actions.className = 'alta-ip-actions';

        const noBtn = document.createElement('button');
        noBtn.type = 'button';
        noBtn.id = 'alta-ip-btn-dismiss';
        noBtn.className = 'alta-ip-btn alta-ip-btn-secondary';
        noBtn.textContent = 'Tidak';
        noBtn.addEventListener('click', dismissModal);

        const yesBtn = document.createElement('button');
        yesBtn.type = 'button';
        yesBtn.id = 'alta-ip-btn-install';
        yesBtn.className = 'alta-ip-btn alta-ip-btn-primary';
        yesBtn.textContent = 'Instal';
        yesBtn.addEventListener('click', handleInstallClick);

        actions.appendChild(noBtn);
        actions.appendChild(yesBtn);
    }

    function openModal(mode) {
        if (isStandaloneMode()) return false;
        const backdrop = ensureModal();
        renderModalContent(mode || 'prompt');
        backdrop.classList.remove('hidden');
        hasShownThisLoad = true;
        return true;
    }

    function closeModal() {
        const backdrop = document.getElementById(MODAL_ID);
        if (backdrop) backdrop.classList.add('hidden');
    }

    function dismissModal() {
        saveChoice('dismissed');
        closeModal();
    }

    async function handleInstallClick() {
        // 1) Browser pendukung prompt otomatis (Chrome, Brave, Edge, Samsung Internet, Opera, Vivaldi)
        const promptEvent = getDeferredPrompt();
        if (promptEvent) {
            clearDeferredPrompt();
            try {
                await promptEvent.prompt();
                const choice = await (promptEvent.userChoice ? promptEvent.userChoice.catch(() => null) : null);
                if (choice && choice.outcome === 'accepted') {
                    saveChoice('installed');
                } else {
                    saveChoice('dismissed');
                }
            } catch (_) {
                saveChoice('dismissed');
            }
            closeModal();
            return;
        }

        // 2–6) Panduan sesuai platform/browser
        renderModalContent(detectPlatform());
    }

    function scheduleAutoShow(delayMs) {
        if (showTimer) clearTimeout(showTimer);
        if (shouldSuppressAutoShow() || hasShownThisLoad) return;

        showTimer = setTimeout(() => {
            showTimer = null;
            if (shouldSuppressAutoShow() || hasShownThisLoad) return;
            if (isBlockedByUiOverlay()) {
                if (retryCount < MAX_RETRIES) {
                    retryCount++;
                    scheduleAutoShow(RETRY_INTERVAL_MS);
                }
                return;
            }
            openModal('prompt');
        }, Math.max(0, Number(delayMs) || SHOW_DELAY_MS));
    }

    window.addEventListener('beforeinstallprompt', (e) => {
        if (e && typeof e.preventDefault === 'function') e.preventDefault();
        deferredPrompt = e;
        try { global.__ALTA_DEFERRED_INSTALL_PROMPT = e; } catch (_) {}
    });

    window.addEventListener('appinstalled', () => {
        clearDeferredPrompt();
        if (showTimer) {
            clearTimeout(showTimer);
            showTimer = null;
        }
        saveChoice('installed');
        closeModal();
    });

    window.addEventListener('keydown', (e) => {
        if (!e || e.key !== 'Escape') return;
        const backdrop = document.getElementById(MODAL_ID);
        if (backdrop && !backdrop.classList.contains('hidden')) {
            dismissModal();
        }
    });

    function boot() {
        if (shouldSuppressAutoShow()) return;
        scheduleAutoShow(SHOW_DELAY_MS);
    }

    if (document.readyState === 'complete') {
        boot();
    } else {
        window.addEventListener('load', boot, { once: true });
    }

    function openManual() {
        return openModal('prompt');
    }

    global.ALTA_openInstallPrompt = openManual;
    global.ALTA_INSTALL_PROMPT = {
        open: openManual,
        close: closeModal,
        dismiss: dismissModal,
        isStandalone: isStandaloneMode,
        detectPlatform,
        copyCurrentUrl,
        getState: () => ({
            standalone: isStandaloneMode(),
            platform: detectPlatform(),
            hasDeferredPrompt: Boolean(getDeferredPrompt()),
            choice: readChoice(),
            mode: modalMode
        })
    };
})(typeof window !== 'undefined' ? window : globalThis);
