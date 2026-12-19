        (function () {
            'use strict';

            const API_BASE = 'https://alta-social-backend.opguwehmc.workers.dev';
            const UI_VERSION_CODE = '2.13.0';
            function formatUiVersion(ver) {
                return 'v' + String(ver || UI_VERSION_CODE).replace(/^v+/i, '').trim();
            }
            let custMergedConfig = null;
            const GITHUB_RAW_BASE = 'https://raw.githubusercontent.com/konhi-px/SISTEM_ALTA/main';
            const STORAGE_KEY = 'SISTEM_ALTA_CANON_V6';
            const STORAGE_BACKUP_KEY = 'SISTEM_ALTA_CANON_BACKUP';
            const STORAGE_RECOVERY_KEY = 'SISTEM_ALTA_CANON_RECOVERY';
            const IDB_NAME = 'SISTEM_ALTA_IDB_V1';
            const IDB_STORE = 'saves';
            const IDB_DEVICE_KEY_ID = '__alta_device_key__';
            const IDB_VERIFIED_SNAPSHOT_ID = '__alta_verified_snapshot__';
            const SAVE_SCHEMA = 20;
            const MEMORY_SYSTEM_VERSION = 13;
            const MAX_LEVEL = 120;
            const EXCLUSIVE_JOBS = ['Hero', 'Raja Iblis', 'Saint'];
            const SYNC_CHANNEL_NAME = 'alta_realtime_sync_v1';

            const DEFAULT_TIERS = [
                { id: 'F', name: 'Rank F', order: 0, starsRequired: 4, icon: '🪨', color: '#94a3b8' },
                { id: 'E', name: 'Rank E', order: 1, starsRequired: 5, icon: '🥉', color: '#cd7f32' },
                { id: 'D', name: 'Rank D', order: 2, starsRequired: 6, icon: '🛡️', color: '#38bdf8' },
                { id: 'C', name: 'Rank C', order: 3, starsRequired: 7, icon: '⚔️', color: '#34d399' },
                { id: 'B', name: 'Rank B', order: 4, starsRequired: 8, icon: '💎', color: '#a78bfa' },
                { id: 'A', name: 'Rank A', order: 5, starsRequired: 10, icon: '🔥', color: '#f97316' },
                { id: 'S', name: 'Rank S', order: 6, starsRequired: 0, icon: '👑', color: '#facc15' }
            ];

            const FALLBACK_LEVELS = [
                {
                    id: 'quiz_default_1',
                    level: 1,
                    question: 'Apa nama halaman resmi tempat pemain menaklukkan Ujian Lantai Menara di SISTEM - ALTA?',
                    options: ['Menara Ujian ALTA', 'Gudang Artefak', 'Pelabuhan Selatan', 'Lembah Senyap'],
                    correctIndex: 0,
                    rewardGold: 150,
                    rewardExp: 50,
                    starReward: 1,
                    requiredRank: 'F'
                },
                {
                    id: 'quiz_default_2',
                    level: 2,
                    question: 'Berapa batas minimum persentase HP agar Gerbang Menara ALTA tidak tersegel?',
                    options: ['15%', '25%', '35%', '50%'],
                    correctIndex: 2,
                    rewardGold: 200,
                    rewardExp: 75,
                    starReward: 1,
                    requiredRank: 'F'
                },
                {
                    id: 'quiz_default_3',
                    level: 3,
                    question: 'Apa konsekuensi pada Bintang Rank jika tumbang (KO Darurat) melawan Boss Menara?',
                    options: ['Tidak ada perubahan', 'Berkurang 1 Bintang', 'Berkurang 2 Bintang', 'Naik Rank otomatis'],
                    correctIndex: 2,
                    rewardGold: 250,
                    rewardExp: 100,
                    starReward: 1,
                    requiredRank: 'F'
                },
                {
                    id: 'quiz_default_4',
                    level: 4,
                    question: 'Bagaimana alur progres KUIS ALTA berjalan setelah pemain menjawab benar?',
                    options: ['Bisa diulang tanpa batas', 'Bertahap satu arah & level lama terkunci selesai', 'Kembali ke Level 1 tiap hari', 'Acak tanpa urutan'],
                    correctIndex: 1,
                    rewardGold: 300,
                    rewardExp: 120,
                    starReward: 1,
                    requiredRank: 'F'
                },
                {
                    id: 'quiz_default_5',
                    level: 5,
                    question: 'Ketika Kolam Hadiah Menara & Kuis sedang 0 Gold, apa yang tetap diterima pemain saat menaklukkan Menara/Kuis?',
                    options: ['Tidak dapat apa-apa', 'EXP & Bintang Rank tetap cair', 'Gold dicetak bebas dari client', 'Akun langsung direset'],
                    correctIndex: 1,
                    rewardGold: 400,
                    rewardExp: 150,
                    starReward: 2,
                    requiredRank: 'F'
                }
            ];

            let worldState = null;
            let ecosystemData = null;
            let quizLevelsData = null;
            let towerPoolGold = 0;
            let onlineCount = 0;
            let isServerOnline = (typeof navigator === 'undefined') ? true : (navigator.onLine !== false);
            let submitInProgress = false;
            let toastTimer = null;
            let syncChannel = null;
            let deferredInstallPrompt = null;
            let chainPublicSummary = Object.freeze({ mode: 'Zero-Leak Summary', status: 'loading', txCount: 0, blockPreview: '-' });

            function escapeHtml(str) {
                return String(str == null ? '' : str)
                    .replace(/&/g, '&amp;')
                    .replace(/</g, '&lt;')
                    .replace(/>/g, '&gt;')
                    .replace(/"/g, '&quot;')
                    .replace(/'/g, '&#39;');
            }

            function formatNumber(n) {
                const num = Math.floor(Number(n) || 0);
                return num.toLocaleString('id-ID');
            }

            function formatWitaClock(nowMs) {
                try {
                    const fmt = new Intl.DateTimeFormat('id-ID', {
                        timeZone: 'Asia/Makassar',
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                        hour12: false
                    });
                    return fmt.format(new Date(nowMs || Date.now())).replace(/\./g, ':') + ' WITA';
                } catch (e) {
                    return '--:-- WITA';
                }
            }

            function showToast(msg, isError) {
                const el = document.getElementById('qz-toast');
                if (!el) return;
                el.textContent = String(msg || '');
                el.classList.toggle('err', Boolean(isError));
                el.classList.add('show');
                if (toastTimer) clearTimeout(toastTimer);
                toastTimer = setTimeout(() => {
                    el.classList.remove('show');
                }, 3600);
            }

            function isValidAltaAccountId(val) {
                return typeof val === 'string' && /^ALTA-[A-Z0-9]{6}$/.test(val.trim().toUpperCase());
            }

            function normalizeAltaAccountId(val) {
                return String(val == null ? '' : val).trim().toUpperCase();
            }

            // =========================================================================
            // PENYIMPANAN & SEGEL ALTA-CHAIN IDENTIK DENGAN index.html (ZERO-RESET)
            // =========================================================================
            function idbOpen() {
                return new Promise((resolve, reject) => {
                    try {
                        if (typeof indexedDB === 'undefined') {
                            reject(new Error('IndexedDB tidak tersedia'));
                            return;
                        }
                        const req = indexedDB.open(IDB_NAME, 1);
                        req.onupgradeneeded = (ev) => {
                            const db = ev.target.result;
                            if (!db.objectStoreNames.contains(IDB_STORE)) {
                                db.createObjectStore(IDB_STORE, { keyPath: 'id' });
                            }
                        };
                        req.onsuccess = () => resolve(req.result);
                        req.onerror = () => reject(req.error || new Error('Gagal membuka IndexedDB'));
                    } catch (e) {
                        reject(e);
                    }
                });
            }

            async function idbGetRecord(id) {
                try {
                    const db = await idbOpen();
                    return await new Promise((resolve) => {
                        const tx = db.transaction(IDB_STORE, 'readonly');
                        const req = tx.objectStore(IDB_STORE).get(id);
                        req.onsuccess = () => resolve(req.result || null);
                        req.onerror = () => resolve(null);
                    });
                } catch (e) {
                    return null;
                }
            }

            async function idbPutRecord(record) {
                try {
                    const db = await idbOpen();
                    return await new Promise((resolve) => {
                        const tx = db.transaction(IDB_STORE, 'readwrite');
                        tx.objectStore(IDB_STORE).put(Object.assign({}, record, { updatedAt: Date.now() }));
                        tx.oncomplete = () => resolve(true);
                        tx.onerror = () => resolve(false);
                    });
                } catch (e) {
                    return false;
                }
            }

            function canonicalStringify(value) {
                if (value === null) return 'null';
                const t = typeof value;
                if (t === 'boolean' || t === 'string') return JSON.stringify(value);
                if (t === 'number') {
                    if (!Number.isFinite(value)) return 'null';
                    return Object.is(value, -0) ? '0' : JSON.stringify(value);
                }
                if (t === 'undefined' || t === 'function' || t === 'symbol') return 'null';
                if (Array.isArray(value)) {
                    const items = new Array(value.length);
                    for (let i = 0; i < value.length; i++) {
                        const v = value[i];
                        items[i] = (v === undefined || typeof v === 'function' || typeof v === 'symbol') ? 'null' : canonicalStringify(v);
                    }
                    return '[' + items.join(',') + ']';
                }
                const keys = Object.keys(value).sort();
                const parts = [];
                for (let i = 0; i < keys.length; i++) {
                    const k = keys[i];
                    const v = value[k];
                    if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
                    parts.push(JSON.stringify(k) + ':' + canonicalStringify(v));
                }
                return '{' + parts.join(',') + '}';
            }

            function bytesToHex(uint8) {
                let s = '';
                for (let i = 0; i < uint8.length; i++) s += uint8[i].toString(16).padStart(2, '0');
                return s;
            }

            async function sha256HexAsync(str) {
                if (typeof crypto === 'undefined' || !crypto.subtle) return '';
                const bytes = new TextEncoder().encode(String(str));
                const digest = await crypto.subtle.digest('SHA-256', bytes);
                return bytesToHex(new Uint8Array(digest));
            }

            async function getOrCreateDeviceKey() {
                if (typeof crypto === 'undefined' || !crypto.subtle) return null;
                const existing = await idbGetRecord(IDB_DEVICE_KEY_ID);
                if (existing && existing.cryptoKey && existing.cryptoKey.extractable === false) {
                    try {
                        await crypto.subtle.sign('HMAC', existing.cryptoKey, new Uint8Array([1]));
                        return existing.cryptoKey;
                    } catch (e) {}
                }
                const generated = await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
                await idbPutRecord({ id: IDB_DEVICE_KEY_ID, cryptoKey: generated });
                return generated;
            }

            function extractFourPillars(state) {
                const s = (state && typeof state === 'object') ? state : {};
                const p = (s.player && typeof s.player === 'object') ? s.player : {};
                const sr = (s.showroom && typeof s.showroom === 'object') ? s.showroom : {};
                const mats = (p.materials && typeof p.materials === 'object') ? p.materials : {};
                const eq = (p.equip && typeof p.equip === 'object') ? p.equip : {};
                const pots = (p.potions && typeof p.potions === 'object') ? p.potions : {};

                const userPillar = {
                    level: Math.max(1, parseInt(p.level, 10) || 1),
                    exp: Math.max(0, parseInt(p.exp, 10) || 0),
                    job: String(p.job || 'Warrior'),
                    maxFloor: Math.max(1, parseInt(p.highestFloor, 10) || 1),
                    unlockedFloor: Math.max(1, parseInt(p.unlockedFloor, 10) || 1),
                    clearedFloors: Array.isArray(p.clearedFloors) ? p.clearedFloors.slice().map(n => parseInt(n, 10) || 0).sort((a, b) => a - b) : [],
                    stats: {
                        sp: Math.max(0, parseInt(p.sp, 10) || 0),
                        alloc: {
                            atk: Math.max(0, parseInt(p.alloc && p.alloc.atk, 10) || 0),
                            def: Math.max(0, parseInt(p.alloc && p.alloc.def, 10) || 0),
                            agi: Math.max(0, parseInt(p.alloc && p.alloc.agi, 10) || 0),
                            int: Math.max(0, parseInt(p.alloc && p.alloc.int, 10) || 0),
                            vit: Math.max(0, parseInt(p.alloc && p.alloc.vit, 10) || 0),
                            luk: Math.max(0, parseInt(p.alloc && p.alloc.luk, 10) || 0)
                        }
                    },
                    showroomRating: Number.isFinite(Number(sr.rating)) ? Math.round(Number(sr.rating) * 100) / 100 : 3.0,
                    showroomRep: Math.max(0, parseInt(sr.reputasiXp, 10) || 0),
                    redeemedLocks: Array.isArray(s.redeemedHashes) ? s.redeemedHashes.slice().map(x => String(x)) : []
                };
                const mergedHelpLocks = (Array.isArray(s.helpRedeemedLocks) ? s.helpRedeemedLocks : [])
                    .concat(Array.isArray(sr.helpRedeemedLocks) ? sr.helpRedeemedLocks : []);
                const helpRedeemedLocks = Array.from(new Set(mergedHelpLocks.map(x => String(x).trim().toLowerCase()).filter(Boolean))).sort();
                if (helpRedeemedLocks.length > 0) userPillar.helpRedeemedLocks = helpRedeemedLocks;
                if (isValidAltaAccountId(s.accountId)) userPillar.accountId = normalizeAltaAccountId(s.accountId);

                const rawDisc = Number(p.shopDiscount1x);
                const validDisc = [20, 50, 100].includes(rawDisc) ? rawDisc : 0;
                const goldPillar = {
                    goldAlta: Math.max(0, parseInt(p.gold, 10) || 0),
                    shopDiscount1x: validDisc,
                    poinWarisan: Math.max(0, parseInt(p.legacyMarks, 10) || 0)
                };

                const uangPillar = {
                    kasRp: Math.max(0, Math.round(Number(sr.kasRp) || 0)),
                    hariBisnis: Math.max(1, parseInt(sr.hariBisnis, 10) || 1),
                    dailyExchangeCount: (sr.dailyExchangeCount && typeof sr.dailyExchangeCount === 'object') ? sr.dailyExchangeCount : {},
                    riwayatTransaksi: Array.isArray(sr.riwayatTransaksi) ? sr.riwayatTransaksi.slice(0, 80) : []
                };

                const itemPillar = {
                    inventory: {
                        items: Array.isArray(p.items) ? p.items.slice().map(x => String(x)) : [],
                        potions: {
                            hp: Math.max(0, parseInt(pots.hp, 10) || 0),
                            mp: Math.max(0, parseInt(pots.mp, 10) || 0),
                            o2: Math.max(0, parseInt(pots.o2, 10) || 0),
                            elixir: Math.max(0, parseInt(pots.elixir, 10) || 0)
                        },
                        consumables: (p.consumables && typeof p.consumables === 'object') ? p.consumables : {},
                        materials: {
                            elemShards: Math.max(0, parseInt(mats.elemShards, 10) || 0),
                            appraisalLock: Math.max(0, parseInt(mats.appraisalLock, 10) || 0)
                        },
                        sealed: Math.max(0, parseInt(p.sealed, 10) || 0),
                        fused: (p.fused && typeof p.fused === 'object') ? p.fused : {},
                        aetherMutations: (p.aetherMutations && typeof p.aetherMutations === 'object') ? p.aetherMutations : {},
                        skills: Array.isArray(p.skills) ? p.skills.map(sk => ({
                            id: sk && sk.id !== undefined ? sk.id : null,
                            catalogId: sk && sk.catalogId ? String(sk.catalogId) : null,
                            name: String((sk && sk.name) || ''),
                            tier: String((sk && sk.tier) || ''),
                            type: String((sk && sk.type) || '')
                        })) : [],
                        legacyOwned: Array.isArray(p.legacyOwned) ? p.legacyOwned.slice().map(x => String(x)) : []
                    },
                    equippedItems: {
                        equip: {
                            weapon: eq.weapon ? String(eq.weapon) : null,
                            artifact: eq.artifact ? String(eq.artifact) : null
                        },
                        skillComboSlots: Array.isArray(p.skillComboSlots) ? p.skillComboSlots.map(x => String(x)) : []
                    },
                    showroomGarasi: Array.isArray(sr.garasi) ? sr.garasi : []
                };
                if (Array.isArray(p.customInventory) && p.customInventory.length > 0) {
                    itemPillar.inventory.customInventory = p.customInventory.map(it => ({
                        id: String((it && it.id) || ''),
                        name: String((it && it.name) || ''),
                        qty: Math.max(0, parseInt(it && it.qty, 10) || 0)
                    }));
                }
                return { userPillar, goldPillar, uangPillar, itemPillar };
            }

            async function sealAndPersistWorldState(reasonText) {
                if (!worldState || !worldState.player) return false;
                worldState.schemaVersion = SAVE_SCHEMA;
                worldState.memoryVersion = MEMORY_SYSTEM_VERSION;
                const snapshot = JSON.parse(JSON.stringify(worldState));

                const key = await getOrCreateDeviceKey();
                if (key && typeof crypto !== 'undefined' && crypto.subtle) {
                    const { userPillar, goldPillar, uangPillar, itemPillar } = extractFourPillars(snapshot);
                    const [userHash, goldHash, uangHash, itemHash] = await Promise.all([
                        sha256HexAsync(canonicalStringify(userPillar)),
                        sha256HexAsync(canonicalStringify(goldPillar)),
                        sha256HexAsync(canonicalStringify(uangPillar)),
                        sha256HexAsync(canonicalStringify(itemPillar))
                    ]);
                    const merkleRoot = await sha256HexAsync(`${userHash}|${goldHash}|${uangHash}|${itemHash}`);
                    const prevSeal = (snapshot.altaChainSeal && typeof snapshot.altaChainSeal === 'object') ? snapshot.altaChainSeal : null;
                    const isGenesis = !prevSeal || !prevSeal.blockHash;
                    const txCount = isGenesis ? 1 : (Math.max(1, parseInt(prevSeal.txCount, 10) || 1) + 1);
                    const prevBlockHash = isGenesis ? 'GENESIS_ALTA_V13' : String(prevSeal.blockHash);
                    const timestamp = Date.now();
                    const blockHash = await sha256HexAsync(`${prevBlockHash}|${merkleRoot}|${txCount}|${timestamp}`);
                    const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(blockHash));
                    const hmacSignature = bytesToHex(new Uint8Array(sigBuf));

                    const newSeal = {
                        version: 1,
                        txCount,
                        prevBlockHash,
                        userHash,
                        goldHash,
                        uangHash,
                        itemHash,
                        merkleRoot,
                        blockHash,
                        hmacSignature,
                        timestamp,
                        lastPillar: 'quiz',
                        lastReason: String(reasonText || 'Progres KUIS ALTA')
                    };
                    snapshot.altaChainSeal = newSeal;
                    worldState.altaChainSeal = JSON.parse(JSON.stringify(newSeal));

                    const serialized = JSON.stringify(snapshot);
                    try {
                        const prev = window.localStorage.getItem(STORAGE_KEY);
                        if (prev && prev !== serialized) window.localStorage.setItem(STORAGE_BACKUP_KEY, prev);
                        window.localStorage.setItem(STORAGE_KEY, serialized);
                    } catch (e) {}

                    await idbPutRecord({
                        id: IDB_VERIFIED_SNAPSHOT_ID,
                        raw: serialized,
                        userHash,
                        goldHash,
                        uangHash,
                        itemHash,
                        merkleRoot,
                        blockHash,
                        txCount
                    });
                    await idbPutRecord({ id: 'primary', raw: serialized });
                    updateChainPublicSummary(newSeal);
                    return true;
                }

                const serialized = JSON.stringify(snapshot);
                try {
                    window.localStorage.setItem(STORAGE_KEY, serialized);
                    return true;
                } catch (e) {
                    return false;
                }
            }

            async function loadBestSavedWorldState() {
                const rawCandidates = [];
                try {
                    [STORAGE_KEY, STORAGE_BACKUP_KEY, STORAGE_RECOVERY_KEY].forEach(k => {
                        const raw = window.localStorage.getItem(k);
                        if (raw) rawCandidates.push(raw);
                    });
                } catch (e) {}
                try {
                    const idbSnap = await idbGetRecord(IDB_VERIFIED_SNAPSHOT_ID);
                    if (idbSnap && idbSnap.raw) rawCandidates.push(idbSnap.raw);
                    const idbPrim = await idbGetRecord('primary');
                    if (idbPrim && idbPrim.raw) rawCandidates.push(idbPrim.raw);
                } catch (e) {}

                let best = null;
                let bestTx = -1;
                let bestQuiz = -1;
                for (const raw of rawCandidates) {
                    try {
                        const parsed = JSON.parse(raw);
                        if (!parsed || typeof parsed !== 'object' || !parsed.player) continue;
                        const tx = (parsed.altaChainSeal && parseInt(parsed.altaChainSeal.txCount, 10)) || 0;
                        const qLv = parseInt(parsed.quizCurrentLevel, 10) || 1;
                        if (!best || tx > bestTx || (tx === bestTx && qLv > bestQuiz)) {
                            best = parsed;
                            bestTx = tx;
                            bestQuiz = qLv;
                        }
                    } catch (e) {}
                }
                return best;
            }

            function updateChainPublicSummary(seal) {
                const s = (seal && typeof seal === 'object') ? seal : (worldState && worldState.altaChainSeal);
                chainPublicSummary = Object.freeze({
                    mode: 'Zero-Leak Summary',
                    protocol: 'ALTA-Chain v17',
                    status: s && s.blockHash ? 'verified' : 'pending',
                    txCount: s ? Math.max(0, parseInt(s.txCount, 10) || 0) : 0,
                    blockPreview: s && s.blockHash ? `${String(s.blockHash).slice(0, 12)}…` : '-'
                });
                const el = document.getElementById('qz-chain-summary');
                if (el) {
                    el.textContent = `⛓️ ALTA-Chain v17 · Segel Akun: ${chainPublicSummary.status === 'verified' ? 'Terverifikasi' : 'Menunggu'} · Tx #${chainPublicSummary.txCount} (${chainPublicSummary.blockPreview})`;
                }
            }

            // =========================================================================
            // LOGIKA LEVEL, EXP & RANK IDENTIK DENGAN index.html
            // =========================================================================
            function reqExp(level) {
                const lv = Math.min(MAX_LEVEL, Math.max(1, level));
                if (lv >= MAX_LEVEL) return 0;
                return 50 * lv + 10 * Math.pow(lv - 1, 2);
            }

            function getSpConfig() {
                const raw = (ecosystemData && ecosystemData.spConfig && typeof ecosystemData.spConfig === 'object') ? ecosystemData.spConfig : {};
                const clampInt = (v, min, max, fb) => {
                    const n = Number(v);
                    return Number.isFinite(n) ? Math.floor(Math.min(max, Math.max(min, n))) : fb;
                };
                return {
                    spTier1Gain: clampInt(raw.spTier1Gain, 0, 20, 1),
                    spTier2Gain: clampInt(raw.spTier2Gain, 0, 20, 2),
                    spTier3Gain: clampInt(raw.spTier3Gain, 0, 20, 3),
                    spTier4Gain: clampInt(raw.spTier4Gain, 0, 30, 5),
                    uniqueJobBonusSp: clampInt(raw.uniqueJobBonusSp, 0, 10, 1),
                    milestoneEveryLevels: clampInt(raw.milestoneEveryLevels, 0, 50, 0),
                    milestoneBonusSp: clampInt(raw.milestoneBonusSp, 0, 20, 0)
                };
            }

            function getSpGainForLevel(newLevel) {
                const lv = Math.max(1, parseInt(newLevel, 10) || 1);
                const cfg = getSpConfig();
                let base = cfg.spTier1Gain;
                if (lv >= 101) base = cfg.spTier4Gain;
                else if (lv >= 51) base = cfg.spTier3Gain;
                else if (lv >= 21) base = cfg.spTier2Gain;
                const milestone = (cfg.milestoneEveryLevels > 0 && cfg.milestoneBonusSp > 0 && (lv % cfg.milestoneEveryLevels === 0))
                    ? cfg.milestoneBonusSp
                    : 0;
                return Math.max(0, base + milestone);
            }

            function grantExpLocal(char, amount) {
                if (!char || char.level >= MAX_LEVEL) {
                    if (char) char.exp = 0;
                    return false;
                }
                char.exp = Math.max(0, Math.floor(Number(char.exp) || 0) + Math.floor(Number(amount) || 0));
                let leveled = false;
                const isUniqueJob = EXCLUSIVE_JOBS.includes(char.job);
                const uniqueBonus = getSpConfig().uniqueJobBonusSp;
                while (char.level < MAX_LEVEL && char.exp >= reqExp(char.level)) {
                    char.exp -= reqExp(char.level);
                    char.level += 1;
                    char.sp = (Number(char.sp) || 0) + getSpGainForLevel(char.level) + (isUniqueJob ? uniqueBonus : 0);
                    leveled = true;
                }
                if (char.level >= MAX_LEVEL) {
                    char.level = MAX_LEVEL;
                    char.exp = 0;
                }
                return leveled;
            }

            function getRankTiers() {
                const tiers = ecosystemData && ecosystemData.rankConfig && Array.isArray(ecosystemData.rankConfig.tiers) && ecosystemData.rankConfig.tiers.length > 0
                    ? ecosystemData.rankConfig.tiers
                    : DEFAULT_TIERS;
                return tiers;
            }

            function getRankOrder(tierId) {
                const tiers = getRankTiers();
                const norm = String(tierId || 'F').trim().toUpperCase();
                const idx = tiers.findIndex(t => String(t.id || '').trim().toUpperCase() === norm);
                return idx >= 0 ? idx : 0;
            }

            function getRankInfo(tierId) {
                const tiers = getRankTiers();
                return tiers[getRankOrder(tierId)] || DEFAULT_TIERS[0];
            }

            function meetsRankGate(requiredRank, playerRank) {
                const req = String(requiredRank || '').trim().toUpperCase();
                if (!req) return true;
                const rc = (ecosystemData && ecosystemData.rankConfig) || {};
                if (rc.towerRankGateEnabled === false) return true;
                return getRankOrder(playerRank || 'F') >= getRankOrder(req);
            }

            function normalizePlayerRankStars(char) {
                if (!char) return;
                const tiers = getRankTiers();
                let idx = getRankOrder(char.rankTier || 'F');
                let stars = Math.max(0, parseInt(char.rankStars, 10) || 0);
                while (idx < tiers.length - 1) {
                    const req = Math.max(0, parseInt(tiers[idx].starsRequired, 10) || 0);
                    if (req > 0 && stars >= req) {
                        stars -= req;
                        idx++;
                    } else break;
                }
                char.rankTier = String((tiers[idx] && tiers[idx].id) || 'F').toUpperCase();
                char.rankStars = stars;
            }

            // =========================================================================
            // PENGAMBILAN DATA HYBRID (GITHUB JSON + WORKER)
            // =========================================================================
            async function fetchJsonSafe(url) {
                try {
                    const res = await fetch(url, { cache: 'no-store' });
                    if (!res.ok) return null;
                    return await res.json().catch(() => null);
                } catch (e) {
                    return null;
                }
            }

            async function syncAllData() {
                const ts = Date.now();
                const [ecoSrv, ecoGh, quizLocal, quizGh, vaultRes, onlineRes, custLiveRes, custBaseRes] = await Promise.all([
                    fetchJsonSafe(`${API_BASE}/api/ecosystem?t=${ts}`),
                    fetchJsonSafe(`${GITHUB_RAW_BASE}/ecosystem.json?t=${ts}`),
                    fetchJsonSafe(`./quiz.json?t=${ts}`),
                    fetchJsonSafe(`${GITHUB_RAW_BASE}/quiz.json?t=${ts}`),
                    fetchJsonSafe(`${API_BASE}/api/economy/status?t=${ts}`),
                    fetchJsonSafe(`${API_BASE}/api/online/count?t=${ts}`),
                    fetchJsonSafe(`${API_BASE}/api/customization/live`),
                    fetchJsonSafe(`./customization-config.json?t=${ts}`)
                ]);

                if (ecoSrv && ecoSrv.ecosystem) ecosystemData = ecoSrv.ecosystem;
                else if (ecoGh && typeof ecoGh === 'object') ecosystemData = ecoGh;

                if (custLiveRes && custLiveRes.ok && custLiveRes.merged) custMergedConfig = custLiveRes.merged;
                else if (custBaseRes && custBaseRes.prices) custMergedConfig = custBaseRes;

                if (ecosystemData && ecosystemData.quiz && Array.isArray(ecosystemData.quiz.levels) && ecosystemData.quiz.levels.length > 0) {
                    quizLevelsData = ecosystemData.quiz.levels;
                } else if (quizGh && Array.isArray(quizGh.levels) && quizGh.levels.length > 0) {
                    quizLevelsData = quizGh.levels;
                } else if (quizLocal && Array.isArray(quizLocal.levels) && quizLocal.levels.length > 0) {
                    quizLevelsData = quizLocal.levels;
                }

                if (vaultRes && vaultRes.vault) {
                    towerPoolGold = Math.max(0, Math.floor(Number(vaultRes.vault.towerPoolGold) || 0));
                }
                if (onlineRes && onlineRes.ok && Number.isFinite(Number(onlineRes.onlineCount))) {
                    onlineCount = Math.max(0, parseInt(onlineRes.onlineCount, 10) || 0);
                    isServerOnline = (typeof navigator === 'undefined') ? true : (navigator.onLine !== false);
                } else if ((typeof navigator !== 'undefined' && navigator.onLine === false) || (!ecoSrv && !vaultRes && !onlineRes)) {
                    isServerOnline = false;
                }
            }

            function updateConnectivityPill() {
                const pill = document.getElementById('qz-live-pill');
                if (!pill) return;
                const onlineNow = isServerOnline && (typeof navigator === 'undefined' || navigator.onLine !== false);
                if (onlineNow) {
                    pill.className = 'badge-chip live';
                    pill.innerHTML = `🟢 <span id="qz-online-count">${onlineCount}</span> Online Live`;
                } else {
                    pill.className = 'badge-chip';
                    pill.style.borderColor = 'rgba(251, 191, 36, 0.55)';
                    pill.style.color = '#fde68a';
                    pill.style.background = 'rgba(120, 53, 15, 0.32)';
                    pill.textContent = '🟡 OFFLINE (Mode Lokal)';
                }
            }

            async function checkServerConnectivity() {
                if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                    isServerOnline = false;
                    updateConnectivityPill();
                    return false;
                }
                try {
                    const res = await fetch(`${API_BASE}/api/online/count?ping=1&t=${Date.now()}`, { cache: 'no-store' });
                    if (!res.ok) {
                        isServerOnline = false;
                        updateConnectivityPill();
                        return false;
                    }
                    const data = await res.json().catch(() => null);
                    if (data && data.ok && Number.isFinite(Number(data.onlineCount))) {
                        onlineCount = Math.max(0, parseInt(data.onlineCount, 10) || 0);
                    }
                    isServerOnline = true;
                    updateConnectivityPill();
                    return true;
                } catch (_) {
                    isServerOnline = false;
                    updateConnectivityPill();
                    return false;
                }
            }

            function getConfiguredLevels() {
                const ecoLevels = ecosystemData && ecosystemData.quiz && Array.isArray(ecosystemData.quiz.levels) && ecosystemData.quiz.levels.length > 0
                    ? ecosystemData.quiz.levels
                    : null;
                const rawList = (quizLevelsData && quizLevelsData.length > 0)
                    ? quizLevelsData
                    : (ecoLevels || FALLBACK_LEVELS);
                return rawList
                    .filter(q => q && q.active !== false)
                    .map((q, idx) => ({
                        id: String(q.id || q.quizId || `quiz_lv_${q.level || idx + 1}`),
                        level: Math.max(1, parseInt(q.level || (idx + 1), 10) || (idx + 1)),
                        question: String(q.question || q.prompt || q.title || 'Pertanyaan Kuis'),
                        options: Array.isArray(q.options) ? q.options.map(o => String(o)) : ['Ya', 'Tidak'],
                        correctIndex: Math.max(0, parseInt(q.correctIndex ?? q.answerIndex ?? q.correct ?? 0, 10) || 0),
                        rewardGold: Math.max(0, Math.floor(Number(q.rewardGold ?? q.gold ?? 100) || 0)),
                        rewardExp: Math.max(0, Math.floor(Number(q.rewardExp ?? q.exp ?? 50) || 0)),
                        starReward: Math.max(1, Math.floor(Number(q.starReward ?? q.stars ?? 1) || 1)),
                        requiredRank: String(q.requiredRank || '').trim().toUpperCase()
                    }))
                    .sort((a, b) => a.level - b.level);
            }

            function render() {
                updateConnectivityPill();
                const poolEl = document.getElementById('qz-pool-badge');
                if (poolEl) {
                    const onlineNow = isServerOnline && (typeof navigator === 'undefined' || navigator.onLine !== false);
                    poolEl.textContent = onlineNow
                        ? `Kas Menara & Kuis: 🪙 ${formatNumber(towerPoolGold)}`
                        : 'Mode Offline: EXP & ⭐ tetap cair (0 Gold)';
                }

                const stage = document.getElementById('qz-stage-container');
                if (!stage) return;

                if (!worldState || !worldState.player) {
                    stage.innerHTML = `
                        <div class="quiz-card" style="text-align:center;">
                            <div style="font-size:28px;">🗝️</div>
                            <div style="font-size:14px; font-weight:900; color:#fcd34d;">AKUN GAME BELUM DITEMUKAN DI PERANGKAT INI</div>
                            <div class="note-muted">Silakan buka Game Utama terlebih dahulu agar identitas karakter &amp; brankas tersinkron otomatis sebelum mengikuti Kuis ALTA.</div>
                            <a href="./index.html" class="btn-back-main" style="justify-content:center; margin-top:4px;">⬅️ Buka Game Utama</a>
                        </div>
                    `;
                    return;
                }

                const char = worldState.player;
                const accId = isValidAltaAccountId(worldState.accountId) ? normalizeAltaAccountId(worldState.accountId) : 'BELUM TERDAFTAR';
                const avEl = document.getElementById('qz-player-avatar');
                const avEmoji = char.avatar || '⚔️';
                document.getElementById('qz-player-name').textContent = char.name || 'Petualang';
                const metaEl = document.getElementById('qz-player-meta');
                if (metaEl) {
                    const parts = [];
                    if (char.job) parts.push(char.job);
                    if (char.title) parts.push(`"${char.title}"`);
                    metaEl.textContent = parts.length ? `(${parts.join(' · ')})` : '';
                }
                const sid = String(char.activeSkinId || '').toUpperCase();
                const skinsPool = (custMergedConfig && Array.isArray(custMergedConfig.skins))
                    ? custMergedConfig.skins
                    : ((ecosystemData && Array.isArray(ecosystemData.skinsCatalog)) ? ecosystemData.skinsCatalog : []);
                const actSkin = sid ? skinsPool.find(s => s && String(s.id || '').toUpperCase() === sid) : null;
                if (avEl) {
                    const fxKey = `${avEmoji}|${actSkin ? `${actSkin.id}|${actSkin.fxMode || 'preset'}|${actSkin.fxHash || ''}|${actSkin.accentColor || ''}` : 'NONE'}`;
                    if (avEl.dataset.altaFxMountKey !== fxKey) {
                        avEl.dataset.altaFxMountKey = fxKey;
                        avEl.textContent = avEmoji;
                        if (typeof AltaFxGuard !== 'undefined' && AltaFxGuard.mountSafeFxShadow) {
                            AltaFxGuard.mountSafeFxShadow(avEl, actSkin);
                        }
                    }
                }
                const skinPillEl = document.getElementById('qz-player-skin-pill');
                if (skinPillEl) {
                    if (actSkin) {
                        skinPillEl.textContent = `${actSkin.icon || '🧥'} ${actSkin.name}`;
                        skinPillEl.classList.remove('hidden');
                    } else if (sid) {
                        skinPillEl.textContent = `🧥 ${sid}`;
                        skinPillEl.classList.remove('hidden');
                    } else {
                        skinPillEl.classList.add('hidden');
                    }
                }
                document.getElementById('qz-account-id').textContent = accId;
                document.getElementById('qz-player-gold').textContent = `🪙 ${formatNumber(char.gold || 0)}`;

                const tier = getRankInfo(char.rankTier || 'F');
                const stars = Math.max(0, parseInt(char.rankStars, 10) || 0);
                const reqStars = Math.max(0, parseInt(tier.starsRequired, 10) || 0);
                document.getElementById('qz-player-rank').textContent = `${tier.icon || '🪨'} ${tier.id}`;
                document.getElementById('qz-player-stars').textContent = `⭐ ${stars}${reqStars > 0 ? '/' + reqStars : ''}`;

                const levels = getConfiguredLevels();
                const solved = Array.isArray(worldState.solvedQuizIds) ? worldState.solvedQuizIds : [];
                const curLv = Math.max(1, parseInt(worldState.quizCurrentLevel, 10) || 1);
                const activeQ = levels.find(q => q.level >= curLv && !solved.includes(q.id)) || null;

                const progBadge = document.getElementById('qz-progress-badge');
                if (progBadge) progBadge.textContent = activeQ ? `LEVEL ${activeQ.level}` : `SELESAI (${solved.length}/${levels.length})`;

                if (worldState.cheatFlagged) {
                    stage.innerHTML = `
                        <div class="quiz-card">
                            <div class="gate-warn">🔒 Akun Anda sedang dalam status peninjauan/penguncian sistem. Silakan kembali ke Game Utama untuk sinkronisasi resmi.</div>
                        </div>
                    `;
                    return;
                }

                if (!activeQ) {
                    stage.innerHTML = `
                        <div class="quiz-card" style="text-align:center;">
                            <div style="font-size:32px;">🎓</div>
                            <div style="font-size:15px; font-weight:900; color:#6ee7b7;">SEMUA LEVEL KUIS SAAT INI SELESAI!</div>
                            <div class="note-muted">
                                Kamu sudah menuntaskan <strong>${solved.length}</strong> soal Kuis Berjenjang satu arah (Posisi saat ini: Level ${curLv}). Soal baru yang diterbitkan Admin akan otomatis muncul di sini.
                            </div>
                        </div>
                    `;
                    return;
                }

                const rankOk = meetsRankGate(activeQ.requiredRank, char.rankTier || 'F');
                const poolMsg = towerPoolGold > 0
                    ? `🪙 +${Math.min(towerPoolGold, activeQ.rewardGold)} Gold`
                    : '🪙 0 Gold (Kas Kuis Kosong — EXP & ⭐ tetap cair)';
                const optsHtml = activeQ.options.map((opt, idx) => `
                    <button type="button" data-quiz-opt="${idx}" data-quiz-level="${activeQ.level}" ${submitInProgress || !rankOk ? 'disabled' : ''} class="quiz-opt-btn">
                        <span class="opt-prefix">${String.fromCharCode(65 + idx)}.</span>${escapeHtml(opt)}
                    </button>
                `).join('');

                stage.innerHTML = `
                    <div class="quiz-card">
                        <div class="quiz-meta mono">
                            <span class="tag-mode">LEVEL ${activeQ.level} • SATU ARAH</span>
                            <span class="tag-reward">${escapeHtml(poolMsg)} • +${activeQ.rewardExp} EXP • +${activeQ.starReward}⭐</span>
                        </div>
                        ${activeQ.requiredRank && !rankOk ? `<div class="gate-warn">🔒 Butuh minimal Rank ${escapeHtml(activeQ.requiredRank)} untuk menjawab Level ${activeQ.level}.</div>` : ''}
                        <div class="question-text">${escapeHtml(activeQ.question)}</div>
                        <div class="options-list">${optsHtml}</div>
                        <div class="note-muted">Catatan: Menjawab benar akan langsung mengklaim hadiah resmi dari kas dan mengunci Level ${activeQ.level} secara permanen.</div>
                    </div>
                `;

                stage.querySelectorAll('button[data-quiz-opt]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const lv = Number(btn.getAttribute('data-quiz-level'));
                        const idx = Number(btn.getAttribute('data-quiz-opt'));
                        submitAnswer(lv, idx);
                    });
                });
            }

            async function submitAnswer(levelNum, optionIdx) {
                if (submitInProgress || !worldState || !worldState.player) return false;
                if (worldState.cheatFlagged) {
                    showToast('Akun sedang terkunci sistem.', true);
                    return false;
                }
                const levels = getConfiguredLevels();
                const q = levels.find(x => x.level === Number(levelNum));
                if (!q) return false;
                const char = worldState.player;
                if (!meetsRankGate(q.requiredRank, char.rankTier || 'F')) {
                    showToast(`Butuh minimal Rank ${q.requiredRank} untuk Kuis Level ${q.level}!`, true);
                    return false;
                }
                if (Number(optionIdx) !== Number(q.correctIndex)) {
                    showToast('❌ Jawaban kurang tepat! Coba periksa lagi.', true);
                    return false;
                }

                const accId = isValidAltaAccountId(worldState.accountId) ? normalizeAltaAccountId(worldState.accountId) : '';
                if (!accId) {
                    showToast('ID Akun belum siap. Buka Game Utama terlebih dahulu.', true);
                    return false;
                }

                submitInProgress = true;
                render();

                async function settleOfflineQuizPass(reasonLabel) {
                    if (!Array.isArray(worldState.solvedQuizIds)) worldState.solvedQuizIds = [];
                    if (!worldState.solvedQuizIds.includes(q.id)) worldState.solvedQuizIds.push(q.id);
                    worldState.quizCurrentLevel = Math.max((parseInt(worldState.quizCurrentLevel, 10) || 1) + 1, q.level + 1);
                    worldState.stateRevision = Math.max(0, parseInt(worldState.stateRevision, 10) || 0) + 1;
                    if (q.rewardExp > 0) grantExpLocal(char, q.rewardExp);
                    char.rankStars = Math.max(0, (parseInt(char.rankStars, 10) || 0) + Math.max(1, Number(q.starReward) || 1));
                    normalizePlayerRankStars(char);
                    if (!Array.isArray(worldState.logs)) worldState.logs = [];
                    worldState.logs.unshift({
                        at: Date.now(),
                        witaTime: formatWitaClock(Date.now()),
                        type: 'system',
                        msg: `[KUIS LV.${q.level} OFFLINE] ${char.name || 'Petualang'} menyelesaikan level secara lokal (0 Gold offline, +${q.rewardExp} EXP, +${q.starReward}⭐) [${reasonLabel}].`
                    });
                    if (worldState.logs.length > 150) worldState.logs = worldState.logs.slice(0, 150);
                    await sealAndPersistWorldState(`Kuis Lv.${q.level} Selesai (Offline)`);
                    broadcastProgress(accId);
                    showToast(`🧠 BENAR (Mode Offline)! +0 Gold • +${q.rewardExp} EXP • +${q.starReward}⭐`);
                    return true;
                }

                try {
                    const offlineNow = !isServerOnline || (typeof navigator !== 'undefined' && navigator.onLine === false);
                    if (offlineNow) {
                        return await settleOfflineQuizPass('Perangkat Offline');
                    }

                    const quizTxId = `QZTX-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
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
                            claimedGold: q.rewardGold,
                            txId: quizTxId
                        })
                    });
                    const data = await res.json().catch(() => ({}));
                    if (data && (data.cheatDetected || data.cheatFlagged)) {
                        worldState.cheatFlagged = true;
                        char.gold = 0;
                        await sealAndPersistWorldState('Sanksi Sistem ALTA');
                        showToast(data.error || 'Akun dikunci oleh verifikasi server.', true);
                        render();
                        return false;
                    }
                    if (!res.ok || !data.ok) {
                        showToast(data.error || `Gagal mengklaim Kuis (${res.status}).`, true);
                        return false;
                    }

                    const awardedGold = Math.max(0, Math.floor(Number(data.awardedGold) || 0));
                    char.gold = Math.max(0, Math.floor(Number(data.gold) || 0));
                    if (Number.isFinite(Number(data.stateRevision))) {
                        worldState.stateRevision = Math.max(parseInt(worldState.stateRevision, 10) || 0, Math.floor(Number(data.stateRevision)));
                    } else {
                        worldState.stateRevision = (parseInt(worldState.stateRevision, 10) || 0) + 1;
                    }
                    if (data.rankTier) char.rankTier = String(data.rankTier).toUpperCase();
                    if (data.rankStars !== undefined) char.rankStars = Math.max(0, parseInt(data.rankStars, 10) || 0);
                    if (Number.isFinite(Number(data.towerPoolGold))) {
                        towerPoolGold = Math.max(0, Math.floor(Number(data.towerPoolGold) || 0));
                    }

                    if (!Array.isArray(worldState.solvedQuizIds)) worldState.solvedQuizIds = [];
                    if (!worldState.solvedQuizIds.includes(q.id)) worldState.solvedQuizIds.push(q.id);
                    worldState.quizCurrentLevel = Math.max((parseInt(worldState.quizCurrentLevel, 10) || 1) + 1, parseInt(data.quizCurrentLevel, 10) || (q.level + 1));

                    if (q.rewardExp > 0) grantExpLocal(char, q.rewardExp);
                    normalizePlayerRankStars(char);

                    if (!Array.isArray(worldState.logs)) worldState.logs = [];
                    const goldText = awardedGold > 0 ? `+${awardedGold} Gold` : '0 Gold (Kas Kuis kosong)';
                    worldState.logs.unshift({
                        at: Date.now(),
                        witaTime: formatWitaClock(Date.now()),
                        type: 'system',
                        msg: `[KUIS LV.${q.level}] ${char.name || 'Petualang'} menjawab benar (${goldText}, +${q.rewardExp} EXP, +${q.starReward}⭐).`
                    });
                    if (worldState.logs.length > 150) worldState.logs = worldState.logs.slice(0, 150);

                    await sealAndPersistWorldState(`Kuis Lv.${q.level} Selesai`);
                    broadcastProgress(accId);
                    showToast(`🧠 BENAR! ${goldText} • +${q.rewardExp} EXP • +${q.starReward}⭐`);
                    return true;
                } catch (err) {
                    if (err && err.name === 'TypeError') {
                        isServerOnline = false;
                        return await settleOfflineQuizPass('Server Tidak Terjangkau');
                    }
                    showToast('Koneksi gagal saat klaim Kuis.', true);
                    return false;
                } finally {
                    submitInProgress = false;
                    render();
                }
            }

            function broadcastProgress(accId) {
                if (!worldState || !worldState.player) return;
                const payload = {
                    type: 'QUIZ_PROGRESS_UPDATED',
                    at: Date.now(),
                    accountId: accId || worldState.accountId,
                    quizCurrentLevel: worldState.quizCurrentLevel,
                    solvedQuizIds: worldState.solvedQuizIds,
                    gold: worldState.player.gold,
                    rankTier: worldState.player.rankTier,
                    rankStars: worldState.player.rankStars,
                    level: worldState.player.level,
                    exp: worldState.player.exp,
                    sp: worldState.player.sp
                };
                try {
                    if (syncChannel) syncChannel.postMessage(payload);
                } catch (e) {}
            }

            function initRealtimeSync() {
                try {
                    if (typeof BroadcastChannel !== 'undefined') {
                        syncChannel = new BroadcastChannel(SYNC_CHANNEL_NAME);
                        syncChannel.addEventListener('message', async (ev) => {
                            const d = ev && ev.data;
                            if (!d || typeof d !== 'object') return;
                            if (d.type === 'ECOSYSTEM_UPDATED' || d.type === 'QUIZ_UPDATED') {
                                await syncAllData();
                                render();
                            } else if (d.type === 'WORLD_SAVE_UPDATED') {
                                worldState = await loadBestSavedWorldState();
                                updateChainPublicSummary();
                                render();
                            }
                        });
                        const custCh = new BroadcastChannel('alta_config_sync');
                        custCh.addEventListener('message', async (ev) => {
                            const d = ev && ev.data;
                            if (!d || typeof d !== 'object') return;
                            if (d.type === 'PLAYER_IDENTITY_UPDATED') {
                                worldState = await loadBestSavedWorldState();
                                updateChainPublicSummary();
                                render();
                            } else if (d.type === 'CUSTOMIZATION_CONFIG_UPDATED') {
                                const liveRes = await fetchJsonSafe(`${API_BASE}/api/customization/live`);
                                if (liveRes && liveRes.ok && liveRes.merged) custMergedConfig = liveRes.merged;
                                render();
                            }
                        });
                    }
                } catch (e) {}

                window.addEventListener('storage', async (ev) => {
                    if (ev && ev.key === STORAGE_KEY) {
                        worldState = await loadBestSavedWorldState();
                        updateChainPublicSummary();
                        render();
                    }
                });
            }

            let waitingSwWorker = null;
            let remoteUiVer = '';
            let lastUiVerCheckAt = 0;

            function showUiUpdateBanner(ver) {
                const raw = String(ver == null ? '' : ver).trim();
                const banner = document.getElementById('qz-update-banner');
                if (!raw || raw === '-' || !/^v?\d+\.\d+\.\d+/.test(raw)) {
                    remoteUiVer = '';
                    if (banner) banner.classList.add('hidden');
                    return;
                }
                remoteUiVer = raw;
                const verEl = document.getElementById('qz-remote-ver');
                if (verEl) verEl.textContent = remoteUiVer;
                if (banner) banner.classList.remove('hidden');
            }

            async function checkUiVersion(force) {
                const now = Date.now();
                if (!force && (now - lastUiVerCheckAt) < 30000) return false;
                if (typeof window === 'undefined' || window.location.protocol === 'file:') return false;
                lastUiVerCheckAt = now;
                try {
                    const res = await fetch(`./ui-version.json?t=${now}`, { cache: 'no-store' });
                    if (!res.ok) return false;
                    const data = await res.json().catch(() => null);
                    const rVerRaw = data && data.version ? String(data.version).trim() : '';
                    const rVerNorm = rVerRaw.replace(/^v+/i, '').trim();
                    if (!rVerNorm || rVerNorm === '-' || !/^\d+\.\d+\.\d+/.test(rVerNorm)) return false;
                    const badgeEl = document.getElementById('qz-version-pill');
                    if (badgeEl) badgeEl.textContent = formatUiVersion(rVerNorm);
                    if (rVerNorm !== UI_VERSION_CODE.replace(/^v+/i, '').trim()) {
                        showUiUpdateBanner(formatUiVersion(rVerNorm));
                        return true;
                    }
                } catch (_) {}
                return false;
            }

            function initPwa() {
                if ('serviceWorker' in navigator && window.location && window.location.protocol !== 'file:') {
                    navigator.serviceWorker.addEventListener('controllerchange', () => {
                        if (window.__altaQuizSwReloading) return;
                        window.__altaQuizSwReloading = true;
                        window.location.reload();
                    });
                    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
                        if (!reg) return;
                        if (reg.waiting) {
                            waitingSwWorker = reg.waiting;
                            showUiUpdateBanner(remoteUiVer || 'Baru');
                        }
                        reg.addEventListener('updatefound', () => {
                            const nw = reg.installing;
                            if (!nw) return;
                            nw.addEventListener('statechange', () => {
                                if (nw.state === 'installed' && navigator.serviceWorker.controller) {
                                    waitingSwWorker = nw;
                                    showUiUpdateBanner(remoteUiVer || 'Baru');
                                }
                            });
                        });
                        try { reg.update(); } catch (_) {}
                    }).catch(() => {});
                }
                const applyBtn = document.getElementById('qz-btn-apply-update');
                if (applyBtn) {
                    applyBtn.addEventListener('click', () => {
                        if (waitingSwWorker) {
                            try { waitingSwWorker.postMessage({ type: 'SKIP_WAITING' }); } catch (_) {}
                        }
                        setTimeout(() => { window.location.reload(); }, 180);
                    });
                }
                const installBtn = document.getElementById('btn-pwa-install');
                window.addEventListener('beforeinstallprompt', (e) => {
                    e.preventDefault();
                    deferredInstallPrompt = e;
                    if (installBtn) installBtn.classList.remove('hidden');
                });
                if (installBtn) {
                    installBtn.addEventListener('click', async () => {
                        if (!deferredInstallPrompt) return;
                        deferredInstallPrompt.prompt();
                        await deferredInstallPrompt.userChoice.catch(() => null);
                        deferredInstallPrompt = null;
                        installBtn.classList.add('hidden');
                    });
                }
            }

            async function boot() {
                initPwa();
                initRealtimeSync();
                checkUiVersion(true);

                if (typeof window !== 'undefined') {
                    window.addEventListener('online', () => { checkServerConnectivity().then(() => render()); });
                    window.addEventListener('offline', () => {
                        isServerOnline = false;
                        updateConnectivityPill();
                        render();
                    });
                    window.addEventListener('focus', () => { checkUiVersion(false); });
                    document.addEventListener('visibilitychange', () => {
                        if (!document.hidden) checkUiVersion(false);
                    });
                    setInterval(() => {
                        if (typeof document !== 'undefined' && document.hidden) return;
                        checkServerConnectivity();
                        checkUiVersion(false);
                    }, 25000);
                }

                const clockEl = document.getElementById('qz-wita-clock');
                if (clockEl) {
                    clockEl.textContent = formatWitaClock(Date.now());
                    setInterval(() => { clockEl.textContent = formatWitaClock(Date.now()); }, 1000);
                }

                const refBtn = document.getElementById('btn-refresh-quiz');
                if (refBtn) {
                    refBtn.addEventListener('click', async () => {
                        refBtn.disabled = true;
                        await checkServerConnectivity();
                        await syncAllData();
                        checkUiVersion(true);
                        render();
                        refBtn.disabled = false;
                        showToast(isServerOnline ? '🔄 Soal & status kas diperbarui.' : '🟡 Mode Offline: soal lokal tetap aktif.');
                    });
                }

                worldState = await loadBestSavedWorldState();
                updateChainPublicSummary();
                await checkServerConnectivity();
                await syncAllData();
                if (worldState && worldState.player) {
                    normalizePlayerRankStars(worldState.player);
                }
                render();
            }

            boot();
        })();
    