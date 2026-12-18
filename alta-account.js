/* SISTEM - ALTA Per-User Account Onboarding, Token Auth & Backup/Restore (Zero-KV) */
(function (global) {
    'use strict';

    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const API_BASE = 'https://alta-social-backend.opguwehmc.workers.dev';
    const LEGACY_STORAGE_KEYS = ['SISTEM_ALTA_CANON_V6', 'SISTEM_ALTA_CANON_BACKUP', 'SISTEM_ALTA_CANON_RECOVERY', 'SISTEM_ALTA_CANON_V5', 'SISTEM_ALTA_CANON_V4'];
    const ACTIVE_ID_KEY = 'ALTA_ACTIVE_ACCOUNT_ID';
    const SECRET_KEY_PREFIX = 'ALTA_PLAYER_SECRET_';
    const SCOPED_SAVE_PREFIX = 'SISTEM_ALTA_SAVE_';
    const SCOPED_BACKUP_PREFIX = 'SISTEM_ALTA_BACKUP_';
    const SCOPED_RECOVERY_PREFIX = 'SISTEM_ALTA_RECOVERY_';
    const SCOPED_IDB_SAVE_PREFIX = 'save:';
    const SCOPED_IDB_SNAP_PREFIX = '__alta_verified_snapshot__:';
    const PENDING_GENESIS_PREFIX = 'ALTA_PENDING_GENESIS_';
    const IDB_NAME = 'SISTEM_ALTA_IDB_V1';
    const IDB_STORE = 'saves';
    const LEGACY_IDB_KEYS = ['__alta_verified_snapshot__', 'primary', '__alta_account_id__', 'save:' + ('ALTA-' + 'TN7XK9'), '__alta_verified_snapshot__:' + ('ALTA-' + 'TN7XK9')];
    const BACKUP_FORMAT = 'ALTA_ACCOUNT_KEY_V1';
    const ACCOUNT_CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const STARTER_JOBS = [
        { id: 'Warrior', label: 'Warrior', desc: 'HP & DEF seimbang, serangan jarak dekat' },
        { id: 'Mage', label: 'Mage', desc: 'INT & MP tinggi, sihir elemen kuat' },
        { id: 'Archer', label: 'Archer', desc: 'AGI & Crit cepat, serangan presisi' },
        { id: 'Assassin', label: 'Assassin', desc: 'Burst damage & kelincahan tinggi' },
        { id: 'Tank', label: 'Tank', desc: 'Pertahanan kokoh, daya tahan tinggi' },
        { id: 'Cleric', label: 'Cleric', desc: 'Pemulihan & dukungan sihir stabil' }
    ];
    const STYLE_ID = 'alta-account-style';
    const MODAL_ID = 'alta-account-modal';
    const REMOVED_TEMPLATE_ID = 'ALTA-' + 'TN7XK9';

    function lsGet(k) {
        try { return window.localStorage ? window.localStorage.getItem(k) : null; } catch (_) { return null; }
    }
    function lsSet(k, v) {
        try { if (window.localStorage) window.localStorage.setItem(k, String(v)); return true; } catch (_) { return false; }
    }
    function lsDel(k) {
        try { if (window.localStorage) window.localStorage.removeItem(k); return true; } catch (_) { return false; }
    }

    function normalizeAccountId(raw) {
        return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    }

    function isValidAccountId(id) {
        return /^ALTA-[A-Z0-9]{4,16}$/.test(normalizeAccountId(id));
    }

    function isValidSecret(secret) {
        if (typeof secret !== 'string') return false;
        const s = secret.trim();
        return s.length >= 43 && s.length <= 256 && /^[A-Za-z0-9\-_]+$/.test(s);
    }

    function generateAccountId() {
        const arr = new Uint8Array(6);
        crypto.getRandomValues(arr);
        let code = '';
        for (let i = 0; i < 6; i++) code += ACCOUNT_CHARSET[arr[i] % ACCOUNT_CHARSET.length];
        return 'ALTA-' + code;
    }

    function generateSecretBase64Url() {
        const arr = new Uint8Array(32);
        crypto.getRandomValues(arr);
        let bin = '';
        for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
        return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    }

    function getActiveAccountId() {
        const id = normalizeAccountId(lsGet(ACTIVE_ID_KEY) || '');
        if (!isValidAccountId(id) || id === REMOVED_TEMPLATE_ID) return '';
        return id;
    }

    function getAccountSecret(accId) {
        const id = normalizeAccountId(accId || getActiveAccountId());
        if (!isValidAccountId(id) || id === REMOVED_TEMPLATE_ID) return '';
        const sec = String(lsGet(SECRET_KEY_PREFIX + id) || '').trim();
        return isValidSecret(sec) ? sec : '';
    }

    function getScopedSaveKey(accId) {
        const id = normalizeAccountId(accId || getActiveAccountId());
        return isValidAccountId(id) ? (SCOPED_SAVE_PREFIX + id) : '';
    }

    function getScopedBackupKey(accId) {
        const id = normalizeAccountId(accId || getActiveAccountId());
        return isValidAccountId(id) ? (SCOPED_BACKUP_PREFIX + id) : '';
    }

    function getScopedRecoveryKey(accId) {
        const id = normalizeAccountId(accId || getActiveAccountId());
        return isValidAccountId(id) ? (SCOPED_RECOVERY_PREFIX + id) : '';
    }

    function getScopedIdbSaveKey(accId) {
        const id = normalizeAccountId(accId || getActiveAccountId());
        return isValidAccountId(id) ? (SCOPED_IDB_SAVE_PREFIX + id) : '';
    }

    function getScopedIdbSnapshotKey(accId) {
        const id = normalizeAccountId(accId || getActiveAccountId());
        return isValidAccountId(id) ? (SCOPED_IDB_SNAP_PREFIX + id) : '';
    }

    function hasPendingGenesis(accId) {
        const id = normalizeAccountId(accId || getActiveAccountId());
        return isValidAccountId(id) && lsGet(PENDING_GENESIS_PREFIX + id) === '1';
    }

    function setPendingGenesis(accId) {
        const id = normalizeAccountId(accId || getActiveAccountId());
        if (isValidAccountId(id)) lsSet(PENDING_GENESIS_PREFIX + id, '1');
    }

    function clearPendingGenesis(accId) {
        const id = normalizeAccountId(accId || getActiveAccountId());
        if (isValidAccountId(id)) lsDel(PENDING_GENESIS_PREFIX + id);
    }

    function deleteIdbKeysSafe(keysToDelete) {
        return new Promise((resolve) => {
            try {
                if (typeof indexedDB === 'undefined' || !Array.isArray(keysToDelete) || keysToDelete.length === 0) {
                    resolve(false);
                    return;
                }
                const req = indexedDB.open(IDB_NAME, 1);
                req.onupgradeneeded = (ev) => {
                    try {
                        const db = ev.target.result;
                        if (!db.objectStoreNames.contains(IDB_STORE)) {
                            db.createObjectStore(IDB_STORE, { keyPath: 'id' });
                        }
                    } catch (_) {}
                };
                req.onerror = () => resolve(false);
                req.onsuccess = () => {
                    try {
                        const db = req.result;
                        if (!db.objectStoreNames.contains(IDB_STORE)) {
                            try { db.close(); } catch (_) {}
                            resolve(false);
                            return;
                        }
                        const tx = db.transaction(IDB_STORE, 'readwrite');
                        const store = tx.objectStore(IDB_STORE);
                        for (let i = 0; i < keysToDelete.length; i++) {
                            try { store.delete(keysToDelete[i]); } catch (_) {}
                        }
                        tx.oncomplete = () => {
                            try { db.close(); } catch (_) {}
                            resolve(true);
                        };
                        tx.onerror = () => {
                            try { db.close(); } catch (_) {}
                            resolve(false);
                        };
                    } catch (_) {
                        resolve(false);
                    }
                };
            } catch (_) {
                resolve(false);
            }
        });
    }

    function clearLegacyGlobalChainStorage(targetAccId) {
        const activeId = normalizeAccountId(targetAccId || getActiveAccountId());
        // Hapus slot backup/recovery global agar blok lama (mis. #3 ALTA-TN7XK9) tidak pernah bocor ke akun baru
        lsDel('SISTEM_ALTA_CANON_BACKUP');
        lsDel('SISTEM_ALTA_CANON_RECOVERY');
        lsDel('SISTEM_ALTA_CANON_V5');
        lsDel('SISTEM_ALTA_CANON_V4');
        lsDel(SCOPED_SAVE_PREFIX + REMOVED_TEMPLATE_ID);
        lsDel(SCOPED_BACKUP_PREFIX + REMOVED_TEMPLATE_ID);
        lsDel(SCOPED_RECOVERY_PREFIX + REMOVED_TEMPLATE_ID);
        lsDel(SECRET_KEY_PREFIX + REMOVED_TEMPLATE_ID);
        lsDel(PENDING_GENESIS_PREFIX + REMOVED_TEMPLATE_ID);
        const canonRaw = lsGet('SISTEM_ALTA_CANON_V6');
        if (canonRaw) {
            try {
                const parsed = JSON.parse(canonRaw);
                const saveId = normalizeAccountId(parsed && parsed.accountId);
                if (!saveId || saveId === REMOVED_TEMPLATE_ID || (activeId && saveId !== activeId)) {
                    lsDel('SISTEM_ALTA_CANON_V6');
                }
            } catch (_) {
                lsDel('SISTEM_ALTA_CANON_V6');
            }
        }
        return deleteIdbKeysSafe(LEGACY_IDB_KEYS);
    }

    function getDriveScopedKey(baseKey, accId) {
        const id = normalizeAccountId(accId || getActiveAccountId());
        return isValidAccountId(id) ? (String(baseKey) + '_' + id) : String(baseKey);
    }

    function getAuthHeaders(accId) {
        const id = normalizeAccountId(accId || getActiveAccountId());
        const sec = getAccountSecret(id);
        if (!id || !sec) return {};
        return {
            'X-Alta-Account-Id': id,
            'Authorization': 'Bearer ' + sec
        };
    }

    function hasValidLocalSession() {
        const id = getActiveAccountId();
        if (!id) return false;
        const sec = getAccountSecret(id);
        if (!sec) return false;
        return true;
    }

    function clearTemplateOrUnauthLocalState() {
        const activeId = normalizeAccountId(lsGet(ACTIVE_ID_KEY) || '');
        let foundLegacy = false;

        if (activeId === REMOVED_TEMPLATE_ID || (activeId && !getAccountSecret(activeId))) {
            foundLegacy = true;
            lsDel(ACTIVE_ID_KEY);
            if (activeId) lsDel(SECRET_KEY_PREFIX + activeId);
        }

        for (let i = 0; i < LEGACY_STORAGE_KEYS.length; i++) {
            const k = LEGACY_STORAGE_KEYS[i];
            const raw = lsGet(k);
            if (!raw) continue;
            try {
                const parsed = JSON.parse(raw);
                const saveId = normalizeAccountId((parsed && parsed.accountId) || (parsed && parsed.player && parsed.player.accountId) || '');
                if (saveId === REMOVED_TEMPLATE_ID || (saveId && !getAccountSecret(saveId)) || (!saveId && !hasValidLocalSession())) {
                    lsDel(k);
                    foundLegacy = true;
                }
            } catch (_) {
                lsDel(k);
                foundLegacy = true;
            }
        }
        lsDel(SECRET_KEY_PREFIX + REMOVED_TEMPLATE_ID);
        lsDel(SCOPED_SAVE_PREFIX + REMOVED_TEMPLATE_ID);
        lsDel(SCOPED_BACKUP_PREFIX + REMOVED_TEMPLATE_ID);
        lsDel(SCOPED_RECOVERY_PREFIX + REMOVED_TEMPLATE_ID);
        lsDel(PENDING_GENESIS_PREFIX + REMOVED_TEMPLATE_ID);
        if (foundLegacy) {
            clearLegacyGlobalChainStorage('');
        } else {
            // Tetap bersihkan sisa slot global ALTA-TN7XK9 jika pernah tertulis di IndexedDB tanpa localStorage
            deleteIdbKeysSafe(['save:' + REMOVED_TEMPLATE_ID, '__alta_verified_snapshot__:' + REMOVED_TEMPLATE_ID]);
        }
        return foundLegacy;
    }

    function persistAuthenticatedAccount(accountId, playerSecret, saveObj, opts) {
        const id = normalizeAccountId(accountId);
        const sec = String(playerSecret || '').trim();
        const isNewReg = Boolean(opts && opts.isNewRegistration);
        const isAccountSwitch = Boolean(opts && opts.isAccountSwitch);
        if (!isValidAccountId(id) || id === REMOVED_TEMPLATE_ID || !isValidSecret(sec)) {
            return false;
        }
        lsSet(ACTIVE_ID_KEY, id);
        lsSet(SECRET_KEY_PREFIX + id, sec);
        if (isNewReg || isAccountSwitch) {
            // Lepas slot backup/recovery global lama & tandai transisi Genesis atomik agar ALTA-Chain tidak rollback ke blok lama
            lsDel('SISTEM_ALTA_CANON_BACKUP');
            lsDel('SISTEM_ALTA_CANON_RECOVERY');
            lsDel(SCOPED_BACKUP_PREFIX + id);
            lsDel(SCOPED_RECOVERY_PREFIX + id);
            setPendingGenesis(id);
        }
        if (saveObj && typeof saveObj === 'object') {
            const copy = JSON.parse(JSON.stringify(saveObj));
            copy.accountId = id;
            delete copy.playerSecret;
            delete copy.secretHash;
            delete copy.secretSalt;
            if (isNewReg || isAccountSwitch) {
                copy.altaChainSeal = null;
            }
            const jsonStr = JSON.stringify(copy);
            lsSet(SCOPED_SAVE_PREFIX + id, jsonStr);
            if (isNewReg || isAccountSwitch) {
                lsDel('SISTEM_ALTA_CANON_V6');
            }
        }
        return true;
    }

    function syncActiveSaveSnapshot(saveObj) {
        const id = getActiveAccountId();
        if (!id || !saveObj || typeof saveObj !== 'object') return false;
        try {
            const copy = JSON.parse(JSON.stringify(saveObj));
            copy.accountId = id;
            delete copy.playerSecret;
            delete copy.secretHash;
            delete copy.secretSalt;
            const jsonStr = JSON.stringify(copy);
            lsSet(SCOPED_SAVE_PREFIX + id, jsonStr);
            return true;
        } catch (_) {
            return false;
        }
    }

    function loadActiveScopedSave() {
        const id = getActiveAccountId();
        if (!id || !getAccountSecret(id)) return null;
        const scopedRaw = lsGet(SCOPED_SAVE_PREFIX + id);
        if (scopedRaw) {
            try {
                const p = JSON.parse(scopedRaw);
                if (p && typeof p === 'object' && normalizeAccountId(p.accountId) === id) {
                    return p;
                }
            } catch (_) {}
        }
        const canonRaw = lsGet('SISTEM_ALTA_CANON_V6');
        if (canonRaw) {
            try {
                const p = JSON.parse(canonRaw);
                if (p && typeof p === 'object' && normalizeAccountId(p.accountId) === id) {
                    return p;
                }
            } catch (_) {}
        }
        return null;
    }

    function buildBackupPayload(accId) {
        const id = normalizeAccountId(accId || getActiveAccountId());
        const sec = getAccountSecret(id);
        if (!id || !sec) return null;
        return {
            format: BACKUP_FORMAT,
            accountId: id,
            playerSecret: sec,
            createdAt: Date.now()
        };
    }

    function encodeRecoveryCode(payload) {
        const json = JSON.stringify(payload);
        const bytes = new TextEncoder().encode(json);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return 'ALTAKEY-' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    }

    function parseRecoveryInput(rawText) {
        const clean = String(rawText || '').trim();
        if (!clean) return null;
        if (clean.startsWith('ALTAKEY-')) {
            try {
                let b64 = clean.slice(8).replace(/-/g, '+').replace(/_/g, '/');
                while (b64.length % 4 !== 0) b64 += '=';
                const bin = atob(b64);
                const bytes = new Uint8Array(bin.length);
                for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                const parsed = JSON.parse(new TextDecoder().decode(bytes));
                if (parsed && isValidAccountId(parsed.accountId) && isValidSecret(parsed.playerSecret)) {
                    return { accountId: normalizeAccountId(parsed.accountId), playerSecret: parsed.playerSecret.trim() };
                }
            } catch (_) {
                return null;
            }
        }
        try {
            const parsed = JSON.parse(clean);
            if (parsed && isValidAccountId(parsed.accountId) && isValidSecret(parsed.playerSecret)) {
                return { accountId: normalizeAccountId(parsed.accountId), playerSecret: parsed.playerSecret.trim() };
            }
        } catch (_) {}
        return null;
    }

    async function registerNewAccount(name, job, element) {
        const cleanName = String(name || '').trim().slice(0, 24);
        if (cleanName.length < 2) {
            return { ok: false, error: 'Nama karakter minimal 2 karakter.' };
        }
        const preferredAccountId = generateAccountId();
        const playerSecret = generateSecretBase64Url();
        const res = await fetch(API_BASE + '/api/account/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            cache: 'no-store',
            body: JSON.stringify({
                name: cleanName,
                job: String(job || 'Warrior'),
                element: String(element || 'Api'),
                preferredAccountId,
                playerSecret
            })
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data || !data.ok) {
            return { ok: false, error: (data && data.error) || ('Gagal mendaftar (HTTP ' + res.status + ').') };
        }
        const finalId = normalizeAccountId(data.accountId || preferredAccountId);
        const finalSecret = (data.playerSecret && isValidSecret(data.playerSecret)) ? data.playerSecret.trim() : playerSecret;
        const starterSave = buildCleanStarterWorldSave(finalId, cleanName, job, element, null);
        persistAuthenticatedAccount(finalId, finalSecret, starterSave, { isNewRegistration: true });
        await clearLegacyGlobalChainStorage(finalId);
        await deleteIdbKeysSafe([getScopedIdbSaveKey(finalId), getScopedIdbSnapshotKey(finalId)]);
        return { ok: true, accountId: finalId, playerSecret: finalSecret, saveData: starterSave, player: data.player };
    }

    async function verifyAndRestoreAccount(accountId, playerSecret) {
        const id = normalizeAccountId(accountId);
        const sec = String(playerSecret || '').trim();
        if (!isValidAccountId(id) || id === REMOVED_TEMPLATE_ID) {
            return { ok: false, error: 'Format ID Akun tidak valid (contoh: ALTA-XXXXXX).' };
        }
        if (!isValidSecret(sec)) {
            return { ok: false, error: 'Format Token Rahasia akun tidak valid.' };
        }
        const res = await fetch(API_BASE + '/api/account/verify', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Alta-Account-Id': id,
                'Authorization': 'Bearer ' + sec
            },
            cache: 'no-store',
            body: JSON.stringify({ accountId: id })
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data || !data.ok) {
            return { ok: false, error: (data && data.error) || ('Verifikasi akun gagal (HTTP ' + res.status + ').') };
        }
        const srvPlayer = data.player || {};
        const restoredSave = (srvPlayer.saveData && typeof srvPlayer.saveData === 'object' && srvPlayer.saveData.player)
            ? srvPlayer.saveData
            : buildCleanStarterWorldSave(id, srvPlayer.playerName || 'Petualang', srvPlayer.job || 'Warrior', srvPlayer.element || 'Api', srvPlayer.saveData);
        restoredSave.accountId = id;
        restoredSave.player = restoredSave.player || {};
        restoredSave.player.gold = Math.max(0, Math.floor(Number(srvPlayer.gold) || 0));
        restoredSave.player.rankTier = String(srvPlayer.rankTier || restoredSave.player.rankTier || 'F').toUpperCase();
        restoredSave.player.rankStars = Math.max(0, parseInt(srvPlayer.rankStars, 10) || 0);
        restoredSave.player.level = Math.max(1, parseInt(srvPlayer.level || restoredSave.player.level, 10) || 1);
        restoredSave.quizCurrentLevel = Math.max(1, parseInt(srvPlayer.quizCurrentLevel || restoredSave.quizCurrentLevel, 10) || 1);
        restoredSave.solvedQuizIds = Array.isArray(srvPlayer.solvedQuizIds) ? srvPlayer.solvedQuizIds.slice() : [];
        persistAuthenticatedAccount(id, sec, restoredSave, { isAccountSwitch: true });
        await clearLegacyGlobalChainStorage(id);
        return { ok: true, accountId: id, playerSecret: sec, saveData: restoredSave, player: srvPlayer };
    }

    function buildCleanStarterWorldSave(accountId, name, job, element, existingSave) {
        const now = Date.now();
        const base = (existingSave && typeof existingSave === 'object') ? JSON.parse(JSON.stringify(existingSave)) : {};
        const p = (base.player && typeof base.player === 'object') ? base.player : {};
        return Object.assign({}, base, {
            schemaVersion: 20,
            memoryVersion: 13,
            accountId: normalizeAccountId(accountId),
            quizCurrentLevel: 1,
            solvedQuizIds: [],
            cheatFlagged: false,
            stateRevision: 1,
            player: Object.assign({}, p, {
                name: String(name || 'Petualang').trim().slice(0, 24),
                job: String(job || 'Warrior'),
                element: String(element || 'Api'),
                level: 1,
                exp: 0,
                sp: 10,
                gold: 0,
                rankTier: 'F',
                rankStars: 0,
                unlockedFloor: 1,
                highestFloor: 1,
                alloc: p.alloc || { atk: 0, def: 0, agi: 0, int: 0, vit: 0, luk: 0 },
                potions: p.potions || { hp: 0, mp: 0, o2: 0, elixir: 0 },
                items: Array.isArray(p.items) ? p.items : [],
                consumables: p.consumables || {},
                equip: p.equip || { weapon: null, artifact: null },
                lastTickAt: now
            })
        });
    }

    function injectStyles() {
        if (document.getElementById(STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = [
            '.alta-acc-backdrop {',
            '  position: fixed; top: 0; right: 0; bottom: 0; left: 0; inset: 0;',
            '  z-index: 250;',
            '  display: -webkit-box; display: -webkit-flex; display: flex;',
            '  -webkit-box-align: center; -webkit-align-items: center; align-items: center;',
            '  -webkit-box-pack: center; -webkit-justify-content: center; justify-content: center;',
            '  min-height: 100vh; min-height: 100dvh;',
            '  background: rgba(8, 10, 14, 0.94);',
            '  -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px);',
            '  padding: max(16px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));',
            '  box-sizing: border-box; overflow-y: auto;',
            '}',
            '.alta-acc-backdrop.hidden { display: none !important; }',
            '.alta-acc-card {',
            '  width: 100%; max-width: 420px; border-radius: 20px;',
            '  background: linear-gradient(165deg, #191c24 0%, #121316 58%, #0b0d12 100%);',
            '  border: 1px solid rgba(245, 197, 66, 0.45);',
            '  box-shadow: 0 24px 60px rgba(0,0,0,0.72);',
            '  padding: 20px 18px; color: #f3ecd8; box-sizing: border-box;',
            '  font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;',
            '}',
            '.alta-acc-head { text-align: center; margin-bottom: 14px; }',
            '.alta-acc-icon { width: 52px; height: 52px; border-radius: 14px; border: 1px solid rgba(245,197,66,0.45); display: block; margin: 0 auto 10px; }',
            '.alta-acc-title { margin: 0; font-size: 18px; font-weight: 900; color: #fde68a; }',
            '.alta-acc-sub { margin: 4px 0 0; font-size: 12.5px; color: #cbd5e1; line-height: 1.45; }',
            '.alta-acc-tabs { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-bottom: 14px; }',
            '.alta-acc-tab { min-height: 38px; border-radius: 10px; border: 1px solid rgba(148,163,184,0.28); background: rgba(30,34,43,0.9); color: #cbd5e1; font-size: 12.5px; font-weight: 800; cursor: pointer; }',
            '.alta-acc-tab.active { background: rgba(245,197,66,0.18); border-color: rgba(245,197,66,0.7); color: #fde68a; }',
            '.alta-acc-label { display: block; font-size: 11.5px; font-weight: 800; color: #e2e8f0; margin: 10px 0 4px; text-transform: uppercase; letter-spacing: 0.04em; }',
            '.alta-acc-input, .alta-acc-select, .alta-acc-textarea { width: 100%; box-sizing: border-box; border-radius: 11px; border: 1px solid rgba(148,163,184,0.34); background: #0c0e13; color: #f8fafc; font-size: 14px; padding: 10px 12px; outline: none; }',
            '.alta-acc-input:focus, .alta-acc-select:focus, .alta-acc-textarea:focus { border-color: #f5c542; }',
            '.alta-acc-textarea { min-height: 76px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; word-break: break-all; }',
            '.alta-acc-jobs { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; margin-top: 4px; }',
            '.alta-acc-job-btn { border-radius: 10px; padding: 8px 10px; border: 1px solid rgba(148,163,184,0.26); background: rgba(20,24,32,0.92); color: #e2e8f0; text-align: left; cursor: pointer; }',
            '.alta-acc-job-btn.active { border-color: #f5c542; background: rgba(245,197,66,0.16); color: #fef08a; }',
            '.alta-acc-job-name { font-size: 13px; font-weight: 800; display: block; }',
            '.alta-acc-job-desc { font-size: 10.5px; color: #94a3b8; display: block; margin-top: 2px; line-height: 1.25; }',
            '.alta-acc-meta { margin: 12px 0; padding: 9px 11px; border-radius: 10px; background: rgba(16,185,129,0.09); border: 1px solid rgba(16,185,129,0.3); font-size: 11.5px; color: #a7f3d0; line-height: 1.45; }',
            '.alta-acc-msg { margin-top: 10px; font-size: 12px; font-weight: 700; min-height: 18px; color: #fda4af; }',
            '.alta-acc-msg.ok { color: #6ee7b7; }',
            '.alta-acc-btn { width: 100%; min-height: 44px; margin-top: 12px; border-radius: 12px; font-size: 14px; font-weight: 900; cursor: pointer; border: none; }',
            '.alta-acc-btn-primary { background: linear-gradient(135deg, #f5c542 0%, #d99b1e 100%); color: #161103; }',
            '.alta-acc-btn-sec { background: rgba(30,34,43,0.95); color: #e2e8f0; border: 1px solid rgba(148,163,184,0.3); }',
            '.alta-acc-btn:disabled { opacity: 0.65; cursor: wait; }',
            '.alta-acc-row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 8px; }'
        ].join('\n');
        document.head.appendChild(style);
    }

    function clearEl(el) {
        while (el && el.firstChild) el.removeChild(el.firstChild);
    }

    function makeEl(tag, cls, text) {
        const el = document.createElement(tag);
        if (cls) el.className = cls;
        if (text !== undefined) el.textContent = String(text);
        return el;
    }

    function downloadBackupFile(accId) {
        const payload = buildBackupPayload(accId);
        if (!payload) return false;
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'ALTA-BACKUP-' + payload.accountId + '.json';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        return true;
    }

    async function copyText(text) {
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(text);
                return true;
            }
        } catch (_) {}
        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed';
            ta.style.left = '-9999px';
            document.body.appendChild(ta);
            ta.select();
            const ok = Boolean(document.execCommand && document.execCommand('copy'));
            document.body.removeChild(ta);
            return ok;
        } catch (_) {
            return false;
        }
    }

    function openModal(initialMode, opts) {
        injectStyles();
        const options = opts || {};
        const allowClose = Boolean(options.allowClose);
        let backdrop = document.getElementById(MODAL_ID);
        if (!backdrop) {
            backdrop = makeEl('div', 'alta-acc-backdrop');
            backdrop.id = MODAL_ID;
            backdrop.setAttribute('role', 'dialog');
            backdrop.setAttribute('aria-modal', 'true');
            document.body.appendChild(backdrop);
        }
        clearEl(backdrop);

        const card = makeEl('div', 'alta-acc-card');
        backdrop.appendChild(card);

        const head = makeEl('div', 'alta-acc-head');
        const icon = document.createElement('img');
        icon.className = 'alta-acc-icon';
        icon.src = './icon-512.png';
        icon.width = 52;
        icon.height = 52;
        icon.alt = 'SISTEM ALTA';
        head.appendChild(icon);

        const title = makeEl('h2', 'alta-acc-title', initialMode === 'backup' ? 'Backup / Pulihkan Kunci Akun' : 'Buat Akun Baru');
        const sub = makeEl('p', 'alta-acc-sub', initialMode === 'backup'
            ? 'Simpan kunci akun pribadimu agar progres selalu aman dan tidak tertukar.'
            : 'Mulai petualangan dengan ID unik & token rahasia pribadi.');
        head.appendChild(title);
        head.appendChild(sub);
        card.appendChild(head);

        const bodyWrap = makeEl('div');
        card.appendChild(bodyWrap);

        let selectedJob = 'Warrior';

        function renderBackupView() {
            clearEl(bodyWrap);
            title.textContent = 'Backup / Pulihkan Kunci Akun';
            const curId = getActiveAccountId();
            const payload = curId ? buildBackupPayload(curId) : null;
            const msg = makeEl('div', 'alta-acc-msg', '');

            if (payload) {
                const code = encodeRecoveryCode(payload);
                const info = makeEl('div', 'alta-acc-meta', 'Akun Aktif: ' + payload.accountId + ' — Simpan kode/file ini di tempat aman. Jangan bagikan ke orang lain.');
                bodyWrap.appendChild(info);
                bodyWrap.appendChild(makeEl('label', 'alta-acc-label', 'Kode Pemulihan Akun'));
                const ta = makeEl('textarea', 'alta-acc-textarea');
                ta.readOnly = true;
                ta.value = code;
                bodyWrap.appendChild(ta);

                const row = makeEl('div', 'alta-acc-row');
                const copyBtn = makeEl('button', 'alta-acc-btn alta-acc-btn-primary', 'Salin Kode');
                copyBtn.type = 'button';
                copyBtn.style.marginTop = '0';
                copyBtn.addEventListener('click', async () => {
                    const ok = await copyText(code);
                    msg.className = 'alta-acc-msg' + (ok ? ' ok' : '');
                    msg.textContent = ok ? '✓ Kode pemulihan tersalin!' : 'Salin manual dari kotak di atas.';
                });
                const dlBtn = makeEl('button', 'alta-acc-btn alta-acc-btn-sec', 'Unduh .JSON');
                dlBtn.type = 'button';
                dlBtn.style.marginTop = '0';
                dlBtn.addEventListener('click', () => {
                    downloadBackupFile(payload.accountId);
                    msg.className = 'alta-acc-msg ok';
                    msg.textContent = '✓ File backup diunduh.';
                });
                row.appendChild(copyBtn);
                row.appendChild(dlBtn);
                bodyWrap.appendChild(row);
            }

            const switchBtn = makeEl('button', 'alta-acc-btn alta-acc-btn-sec', 'Pulihkan / Ganti ke Akun Lain');
            switchBtn.type = 'button';
            switchBtn.addEventListener('click', () => renderAuthTabs('restore'));
            bodyWrap.appendChild(switchBtn);

            if (allowClose || hasValidLocalSession()) {
                const closeBtn = makeEl('button', 'alta-acc-btn alta-acc-btn-primary', 'Tutup & Lanjutkan');
                closeBtn.type = 'button';
                closeBtn.addEventListener('click', () => {
                    backdrop.classList.add('hidden');
                    if (typeof options.onReady === 'function') options.onReady(getActiveAccountId());
                });
                bodyWrap.appendChild(closeBtn);
            }
            bodyWrap.appendChild(msg);
        }

        function renderAuthTabs(activeTab) {
            clearEl(bodyWrap);
            title.textContent = activeTab === 'restore' ? 'Pulihkan Kunci Akun' : 'Buat Akun Baru';

            const tabs = makeEl('div', 'alta-acc-tabs');
            const tabNew = makeEl('button', 'alta-acc-tab' + (activeTab === 'register' ? ' active' : ''), 'Daftar Baru');
            tabNew.type = 'button';
            const tabRes = makeEl('button', 'alta-acc-tab' + (activeTab === 'restore' ? ' active' : ''), 'Pulihkan Kunci');
            tabRes.type = 'button';
            tabNew.addEventListener('click', () => renderAuthTabs('register'));
            tabRes.addEventListener('click', () => renderAuthTabs('restore'));
            tabs.appendChild(tabNew);
            tabs.appendChild(tabRes);
            bodyWrap.appendChild(tabs);

            const msg = makeEl('div', 'alta-acc-msg', '');

            if (activeTab === 'register') {
                bodyWrap.appendChild(makeEl('label', 'alta-acc-label', 'Nama Karakter'));
                const nameInput = makeEl('input', 'alta-acc-input');
                nameInput.type = 'text';
                nameInput.maxLength = 24;
                nameInput.placeholder = 'Masukkan nama petualangmu...';
                bodyWrap.appendChild(nameInput);

                bodyWrap.appendChild(makeEl('label', 'alta-acc-label', 'Pilih Job Awal'));
                const jobGrid = makeEl('div', 'alta-acc-jobs');
                const jobBtns = [];
                STARTER_JOBS.forEach(j => {
                    const b = makeEl('button', 'alta-acc-job-btn' + (j.id === selectedJob ? ' active' : ''));
                    b.type = 'button';
                    b.appendChild(makeEl('span', 'alta-acc-job-name', j.label));
                    b.appendChild(makeEl('span', 'alta-acc-job-desc', j.desc));
                    b.addEventListener('click', () => {
                        selectedJob = j.id;
                        jobBtns.forEach(x => x.el.classList.toggle('active', x.id === j.id));
                    });
                    jobBtns.push({ id: j.id, el: b });
                    jobGrid.appendChild(b);
                });
                bodyWrap.appendChild(jobGrid);

                bodyWrap.appendChild(makeEl('div', 'alta-acc-meta', 'Status awal bersih: 0 G • Rank F • 0 Bintang • Lv. 1. ID unik & token rahasia dibuat otomatis di perangkatmu.'));

                const submitBtn = makeEl('button', 'alta-acc-btn alta-acc-btn-primary', 'Buat Akun & Mulai');
                submitBtn.type = 'button';
                submitBtn.addEventListener('click', async () => {
                    msg.className = 'alta-acc-msg';
                    msg.textContent = '';
                    const nm = String(nameInput.value || '').trim();
                    if (nm.length < 2) {
                        msg.textContent = 'Nama karakter minimal 2 karakter.';
                        nameInput.focus();
                        return;
                    }
                    submitBtn.disabled = true;
                    submitBtn.textContent = 'Mendaftarkan Akun...';
                    try {
                        const res = await registerNewAccount(nm, selectedJob, 'Api');
                        if (!res.ok) {
                            msg.textContent = res.error;
                            submitBtn.disabled = false;
                            submitBtn.textContent = 'Buat Akun & Mulai';
                            return;
                        }
                        renderBackupView();
                        if (typeof options.onCreated === 'function') options.onCreated(res);
                    } catch (e) {
                        msg.textContent = 'Tidak bisa terhubung ke server. Periksa internet lalu coba lagi.';
                        submitBtn.disabled = false;
                        submitBtn.textContent = 'Buat Akun & Mulai';
                    }
                });
                bodyWrap.appendChild(submitBtn);
            } else {
                bodyWrap.appendChild(makeEl('label', 'alta-acc-label', 'Tempel Kode Pemulihan atau JSON Backup'));
                const ta = makeEl('textarea', 'alta-acc-textarea');
                ta.placeholder = 'ALTAKEY-... atau isi file ALTA-BACKUP-ALTA-XXXXXX.json';
                bodyWrap.appendChild(ta);

                const fileInput = document.createElement('input');
                fileInput.type = 'file';
                fileInput.accept = '.json,application/json';
                fileInput.style.marginTop = '8px';
                fileInput.style.fontSize = '12px';
                fileInput.addEventListener('change', () => {
                    const f = fileInput.files && fileInput.files[0];
                    if (!f) return;
                    const reader = new FileReader();
                    reader.onload = () => { ta.value = String(reader.result || ''); };
                    reader.readAsText(f);
                });
                bodyWrap.appendChild(fileInput);

                const restoreBtn = makeEl('button', 'alta-acc-btn alta-acc-btn-primary', 'Verifikasi & Pulihkan Akun');
                restoreBtn.type = 'button';
                restoreBtn.addEventListener('click', async () => {
                    msg.className = 'alta-acc-msg';
                    const parsed = parseRecoveryInput(ta.value);
                    if (!parsed) {
                        msg.textContent = 'Kode atau file backup tidak valid.';
                        return;
                    }
                    restoreBtn.disabled = true;
                    restoreBtn.textContent = 'Memverifikasi Kunci...';
                    try {
                        const res = await verifyAndRestoreAccount(parsed.accountId, parsed.playerSecret);
                        if (!res.ok) {
                            msg.textContent = res.error;
                            restoreBtn.disabled = false;
                            restoreBtn.textContent = 'Verifikasi & Pulihkan Akun';
                            return;
                        }
                        msg.className = 'alta-acc-msg ok';
                        msg.textContent = '✓ Akun ' + res.accountId + ' berhasil dipulihkan!';
                        setTimeout(() => { window.location.reload(); }, 600);
                    } catch (_) {
                        msg.textContent = 'Gagal menghubungi server untuk verifikasi kunci.';
                        restoreBtn.disabled = false;
                        restoreBtn.textContent = 'Verifikasi & Pulihkan Akun';
                    }
                });
                bodyWrap.appendChild(restoreBtn);
            }

            if (allowClose && hasValidLocalSession()) {
                const cancelBtn = makeEl('button', 'alta-acc-btn alta-acc-btn-sec', 'Batal');
                cancelBtn.type = 'button';
                cancelBtn.addEventListener('click', () => backdrop.classList.add('hidden'));
                bodyWrap.appendChild(cancelBtn);
            }

            bodyWrap.appendChild(msg);
        }

        if (initialMode === 'backup') {
            renderBackupView();
        } else {
            renderAuthTabs(initialMode === 'restore' ? 'restore' : 'register');
        }
        backdrop.classList.remove('hidden');
        return backdrop;
    }

    function openBackupModal() {
        return openModal('backup', { allowClose: true });
    }

    function openRegisterModal(opts) {
        return openModal('register', opts || {});
    }

    async function ensureAuthenticatedOnBoot(opts) {
        clearTemplateOrUnauthLocalState();
        if (hasValidLocalSession()) {
            const id = getActiveAccountId();
            const sec = getAccountSecret(id);
            if (opts && opts.skipServerVerify) {
                return { ok: true, accountId: id, playerSecret: sec, saveData: loadActiveScopedSave() };
            }
            return { ok: true, accountId: id, playerSecret: sec, saveData: loadActiveScopedSave() };
        }
        return new Promise((resolve) => {
            openRegisterModal({
                allowClose: false,
                onReady: () => {
                    const id = getActiveAccountId();
                    const sec = getAccountSecret(id);
                    if (id && sec) {
                        resolve({ ok: true, accountId: id, playerSecret: sec, saveData: loadActiveScopedSave(), reloaded: true });
                        if (opts && opts.reloadOnCreate) {
                            window.location.reload();
                        }
                    }
                }
            });
        });
    }

    // Bersihkan template lama segera saat skrip dimuat
    clearTemplateOrUnauthLocalState();

    global.ALTA_ACCOUNT = {
        getActiveAccountId,
        getAccountSecret,
        getScopedSaveKey,
        getScopedBackupKey,
        getScopedRecoveryKey,
        getScopedIdbSaveKey,
        getScopedIdbSnapshotKey,
        getDriveScopedKey,
        getAuthHeaders,
        hasValidLocalSession,
        hasPendingGenesis,
        setPendingGenesis,
        clearPendingGenesis,
        clearLegacyGlobalChainStorage,
        clearTemplateOrUnauthLocalState,
        persistAuthenticatedAccount,
        syncActiveSaveSnapshot,
        loadActiveScopedSave,
        buildBackupPayload,
        encodeRecoveryCode,
        parseRecoveryInput,
        registerNewAccount,
        verifyAndRestoreAccount,
        ensureAuthenticatedOnBoot,
        openBackupModal,
        openRegisterModal,
        isLegacyTemplateId: (id) => normalizeAccountId(id) === REMOVED_TEMPLATE_ID
    };
})(typeof window !== 'undefined' ? window : globalThis);
