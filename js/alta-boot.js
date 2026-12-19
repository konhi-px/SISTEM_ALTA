        /* ==========================================================================
           1. HUKUM KANON DUNIA ALTA (KONSTANTA, LEVEL MAX 120 & MENARA 35 GELOMBANG)
           ========================================================================== */
        // KUNCI PENYIMPANAN PERMANEN — JANGAN DIGANTI SAAT UPDATE (mengganti kunci = progres pemain ter-reset)
        const STORAGE_KEY = 'SISTEM_ALTA_CANON_V6';
        const STORAGE_BACKUP_KEY = 'SISTEM_ALTA_CANON_BACKUP';
        const STORAGE_RECOVERY_KEY = 'SISTEM_ALTA_CANON_RECOVERY';
        const LEGACY_KEYS = ['SISTEM_ALTA_CANON_V5', 'SISTEM_ALTA_CANON_V4'];
        const BASE_EXCLUSIVE_SCROLL_CATALOG = Object.freeze([
            {
                id: 'scroll_badai_petir',
                name: 'Sihir Scroll - Badai Petir',
                icon: '⚡',
                element: 'Petir',
                atkFlat: 500,
                durationSec: 120,
                durationMs: 120000,
                exclusiveRedeemOnly: true,
                noSell: true,
                protected: true,
                desc: 'Gulungan sihir petir sekali pakai. Memberikan +500 ATK selama 2 menit waktu tempur, lalu lenyap selamanya.',
                shortDesc: '+500 ATK langsung ke serangan (durasi hanya berkurang saat bertempur)'
            }
        ]);
        let EXCLUSIVE_SCROLL_CATALOG = BASE_EXCLUSIVE_SCROLL_CATALOG.map(x => ({ ...x }));
        const ADMIN_PUBLIC_KEY_SPKI = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEAKsNkeGYgcsJDVZ1vFiTtofHhYZMFtoBjqp9Zbc+EGJ7cp/u/hGfw1JUqa+8xH0avqI3/+nZ09pF1EikHAvU5w==';
        const IDB_ACCOUNT_KEY_ID = '__alta_account_id__';
        const ACCOUNT_ID_CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

        function isValidAltaAccountId(val) {
            return typeof val === 'string' && /^ALTA-[A-Z0-9]{6}$/.test(val.trim().toUpperCase());
        }

        function normalizeAltaAccountId(val) {
            return String(val == null ? '' : val).trim().toUpperCase();
        }

        function generateAltaAccountId() {
            let suffix = '';
            try {
                if (typeof crypto !== 'undefined' && crypto && typeof crypto.getRandomValues === 'function') {
                    const arr = new Uint8Array(6);
                    crypto.getRandomValues(arr);
                    for (let i = 0; i < 6; i++) {
                        suffix += ACCOUNT_ID_CHARSET[arr[i] % ACCOUNT_ID_CHARSET.length];
                    }
                    return `ALTA-${suffix}`;
                }
            } catch (e) {}
            for (let i = 0; i < 6; i++) {
                suffix += ACCOUNT_ID_CHARSET[Math.floor(Math.random() * ACCOUNT_ID_CHARSET.length)];
            }
            return `ALTA-${suffix}`;
        }
        const IDB_NAME = 'SISTEM_ALTA_IDB_V1';
        const IDB_STORE = 'saves';
        const BUILD_VERSION = 'v2.11.1';
        const UI_VERSION_CODE = '2.11.1';
        function formatAltaVersion(raw) {
            return 'v' + String(raw || UI_VERSION_CODE).replace(/^v+/i, '').trim();
        }
        const MEMORY_SYSTEM_VERSION = 13;
        const SAVE_SCHEMA = 20;
        const PRE_V19_BACKUP_KEY = 'ALTA_SAVE_BACKUP_PRE_V19';
        const PRE_V20_BACKUP_KEY = 'ALTA_SAVE_BACKUP_PRE_V20';
        const BACKUP_INTERVAL_MS = 30000;
        let lastBackupAt = 0;

        // Hadiah Login Harian (1x / Hari) — 0 Gold (Ekonomi Tertutup 1:1)
        const DAILY_LOGIN_REWARDS = {
            gold: 0,
            exp: 20,
            hpPotion: 1,
            mpPotion: 1
        };

        // Biaya MP Skill Monster (Konsumsi MP Aktif)
        const MONSTER_SKILL_COST_HEAVY = 25;
        const MONSTER_SKILL_COST_BURST = 20;
        const MONSTER_SKILL_COST_GUARD = 15;

        const STAT_KEYS = ['atk', 'def', 'agi', 'int', 'vit', 'luk'];
        const EXCLUSIVE_JOBS = ['Hero', 'Raja Iblis', 'Saint'];
        const ELEMENT_ORDER = ['Api', 'Air', 'Tanah', 'Angin', 'Petir', 'Es', 'Cahaya', 'Gelap'];
        const MAX_LEVEL = 120;
        const WAVES_PER_FLOOR = 35;
        // Batas akhir tiap kasta monster dalam 1 lantai (gelombang terakhir = Penguasa Lantai)
        const WAVE_COMMON_END = 17;   // Gelombang 1-17: Umum
        const WAVE_SOLDIER_END = 30;  // Gelombang 18-30: Prajurit
        const WAVE_ELITE_END = 34;    // Gelombang 31-34: Elite (35 = Penguasa Lantai)
        const LOCK_NOTICE_DURATION_MS = 5000;
        const DUNGEON_SEAL_HP_RATIO = 0.35; // Menara disegel saat HP < 35%, terbuka otomatis saat HP >= 35%
        const HP_REGEN_INTERVAL_MS = 35000; // Buff HP: +1 HP setiap 35 detik real-time
        const MP_BASE_RATE_PER_SEC = 0.40;  // Buff MP: +0.40 MP setiap detik real-time
        const MP_EXHAUST_RATE_PER_SEC = 0.04; // Saat Kelelahan: +0.04 MP/s hingga pulih 25% Max MP

        const ALTA_NETWORK = (() => {
            const PING_URL = 'https://alta-social-backend.opguwehmc.workers.dev/api/online/count';
            let online = (typeof navigator === 'undefined') ? true : (navigator.onLine !== false);
            let knownOnlineCount = 0;
            let checking = false;

            function updateBadge() {
                if (typeof document === 'undefined') return;
                const pill = document.getElementById('ui-online-pill');
                if (!pill) return;
                if (online && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
                    pill.className = 'px-1.5 py-0.5 rounded bg-emerald-950/80 border border-emerald-500/40 font-mono text-[9px] font-bold text-emerald-300 shrink-0';
                    pill.innerHTML = `🟢 <span id="ui-online-count">${knownOnlineCount}</span> Player Online`;
                } else {
                    pill.className = 'px-1.5 py-0.5 rounded bg-rose-950/85 border border-rose-500/50 font-mono text-[9px] font-bold text-rose-200 shrink-0';
                    pill.textContent = '🔴 OFFLINE (Mode Lokal)';
                }
            }

            function notifyUiChanged() {
                updateBadge();
                try {
                    if (typeof activeTab !== 'undefined' && activeTab === 'toko' && typeof renderTokoView === 'function') {
                        renderTokoView();
                    }
                    if (typeof window !== 'undefined' && window.AltaSocial && typeof window.AltaSocial.renderPortalBody === 'function') {
                        window.AltaSocial.renderPortalBody();
                    }
                } catch (_) {}
            }

            function setOnline(nextState, countOpt) {
                const prev = online;
                online = Boolean(nextState) && (typeof navigator === 'undefined' || navigator.onLine !== false);
                if (Number.isFinite(Number(countOpt))) {
                    knownOnlineCount = Math.max(0, parseInt(countOpt, 10) || 0);
                }
                if (prev !== online) notifyUiChanged();
                else updateBadge();
            }

            function isOnline() {
                if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
                return online;
            }

            function requireOnline(featureLabel = 'Fitur ini') {
                if (isOnline()) return true;
                try { if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error'); } catch (_) {}
                try {
                    if (typeof showToast === 'function') {
                        showToast(`🔴 Mode Offline: ${featureLabel} dikunci hingga koneksi internet aktif.`, true);
                    }
                } catch (_) {}
                return false;
            }

            async function checkNow() {
                if (checking) return isOnline();
                if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                    setOnline(false);
                    return false;
                }
                checking = true;
                try {
                    const res = await fetch(`${PING_URL}?ping=1&t=${Date.now()}`, { cache: 'no-store' });
                    if (!res.ok) {
                        setOnline(false);
                        return false;
                    }
                    const data = await res.json().catch(() => null);
                    const cnt = (data && data.ok && Number.isFinite(Number(data.onlineCount))) ? Number(data.onlineCount) : knownOnlineCount;
                    setOnline(true, cnt);
                    return true;
                } catch (_) {
                    setOnline(false);
                    return false;
                } finally {
                    checking = false;
                }
            }

            if (typeof window !== 'undefined') {
                window.addEventListener('online', () => { checkNow(); });
                window.addEventListener('offline', () => { setOnline(false); });
                setInterval(() => {
                    if (typeof document !== 'undefined' && document.hidden) return;
                    checkNow();
                }, 25000);
                setTimeout(() => { checkNow(); }, 400);
            }

            return { isOnline, setOnline, checkNow, requireOnline, updateBadge };
        })();
        if (typeof window !== 'undefined') window.ALTA_NETWORK = ALTA_NETWORK;

        // Rentang Biaya MP Proporsional per Kasta Kemurnian Skill
        const TIER_MP_RANGES = {
            'Skill':          { min: 15, max: 25,  defaultMp: 20,  mult: 1.35 },
            'Unique Skill':   { min: 45, max: 65,  defaultMp: 55,  mult: 1.90 },
            'Ultimate Skill': { min: 90, max: 130, defaultMp: 110, mult: 2.75 }
        };

        // Matriks Kelemahan & Keunggulan Simetris 8 Elemen Murni
        const ELEMENTS = {
            Api:    { strong: ['Angin', 'Es'],     weak: ['Air', 'Tanah'] },
            Air:    { strong: ['Api', 'Tanah'],    weak: ['Petir', 'Es'] },
            Tanah:  { strong: ['Api', 'Petir'],    weak: ['Air', 'Angin'] },
            Angin:  { strong: ['Tanah', 'Petir'],  weak: ['Api', 'Es'] },
            Petir:  { strong: ['Air', 'Es'],       weak: ['Tanah', 'Angin'] },
            Es:     { strong: ['Air', 'Angin'],    weak: ['Api', 'Petir'] },
            Cahaya: { strong: ['Gelap'],           weak: ['Gelap'] },
            Gelap:  { strong: ['Cahaya'],          weak: ['Cahaya'] }
        };

        // Efek Debuff Elemen Saat Monster Menyerang Karakter
        const ELEMENT_DEBUFFS = {
            Api:    { name: 'Terbakar',      stat: 'def', pct: 0.20, turns: 2, desc: 'DEF -20%' },
            Air:    { name: 'Basah',         stat: 'agi', pct: 0.15, turns: 2, desc: 'AGI & ATK -15%', stat2: 'atk', pct2: 0.15 },
            Tanah:  { name: 'Terhimpit',     stat: 'agi', pct: 0.25, turns: 2, desc: 'AGI -25%' },
            Angin:  { name: 'Sesak Oksigen', stat: 'mpRegen', flat: 0.04, turns: 2, desc: 'Regen MP -0.04/s' },
            Petir:  { name: 'Lumpuh Statis', stat: 'agi', pct: 0.20, turns: 2, desc: 'AGI & DEF -20%', stat2: 'def', pct2: 0.20 },
            Es:     { name: 'Membeku',       stat: 'agi', pct: 0.25, turns: 2, desc: 'AGI & ATK -25%', stat2: 'atk', pct2: 0.20 },
            Cahaya: { name: 'Silau Suci',    stat: 'atk', pct: 0.15, turns: 2, desc: 'ATK & AGI -15%', stat2: 'agi', pct2: 0.15 },
            Gelap:  { name: 'Kutukan Kelam', stat: 'def', pct: 0.20, turns: 2, desc: 'DEF & LUK -20%', stat2: 'luk', pct2: 0.20 }
        };

        // Blueprint Job Umum + 3 Job Tunggal Dunia ALTA
        const JOBS = {
            Adventurer: {
                role: 'Seimbang Semua Stat (Penjelajah Bebas)',
                passiveDesc: 'Pasif: +15% EXP & Gold penyelesaian lantai Menara (1x pencairan)',
                base:   { atk: 12, def: 11, agi: 12, int: 11, vit: 12, luk: 12 },
                growth: { atk: 2,  def: 2,  agi: 2,  int: 2,  vit: 2,  luk: 3 }
            },
            Warrior: {
                role: 'Dominan ATK & VIT (Petarung Garis Depan)',
                passiveDesc: 'Pasif: +20% Physical DMG (+28% saat HP > 60%), +20% Max HP, +15% DEF, & +5% Lifesteal dasar',
                base:   { atk: 16, def: 12, agi: 11, int: 6,  vit: 15, luk: 8 },
                growth: { atk: 4,  def: 2,  agi: 2,  int: 1,  vit: 3,  luk: 1 }
            },
            Knight: {
                role: 'Dominan DEF & VIT (Perisai Besi)',
                passiveDesc: 'Pasif: -12% damage masuk tambahan saat bertahan (maks. mitigasi 75%)',
                base:   { atk: 11, def: 18, agi: 8,  int: 7,  vit: 18, luk: 8 },
                growth: { atk: 2,  def: 4,  agi: 1,  int: 1,  vit: 4,  luk: 1 }
            },
            Mage: {
                role: 'Dominan INT & Kapasitas MP (Pengendali Sihir)',
                passiveDesc: 'Pasif: +35% Max MP, +40% Regen MP (skala INT), -15% Biaya MP, & +30% Skill DMG (+10% jika Resonansi Elemen aktif); -15% Max HP & -10% DEF',
                base:   { atk: 6,  def: 7,  agi: 10, int: 20, vit: 8,  luk: 10 },
                growth: { atk: 1,  def: 1,  agi: 2,  int: 5,  vit: 1,  luk: 2 }
            },
            Archer: {
                role: 'Dominan AGI & LUK (Penembak Jitu)',
                passiveDesc: 'Pasif: +15% Crit Rate (maks. 75%), +20% AGI, & +25% DEF Pierce',
                base:   { atk: 14, def: 8,  agi: 17, int: 9,  vit: 9,  luk: 13 },
                growth: { atk: 3,  def: 1,  agi: 4,  int: 1,  vit: 2,  luk: 2 }
            },
            Assassin: {
                role: 'Dominan AGI & ATK Kritikal (Bayangan)',
                passiveDesc: 'Pasif: Base Crit DMG 1.95x (maks. 2.25x), +15% AGI, 18% Double Strike, & +25% DMG Eksekusi (HP musuh < 35%)',
                base:   { atk: 15, def: 7,  agi: 20, int: 8,  vit: 8,  luk: 14 },
                growth: { atk: 3,  def: 1,  agi: 5,  int: 1,  vit: 1,  luk: 3 }
            },
            Healer: {
                role: 'Dominan INT & VIT (Pemulih Vitalitas)',
                passiveDesc: 'Pasif: +35% Efektivitas Heal & Shield, +25% Max MP, +2% Max HP Regen/gelombang, & +25% pemulihan ramuan Alkimia',
                base:   { atk: 6,  def: 10, agi: 10, int: 18, vit: 14, luk: 11 },
                growth: { atk: 1,  def: 2,  agi: 2,  int: 4,  vit: 3,  luk: 2 }
            },
            Blacksmith: {
                role: 'Dominan VIT & DEF (Penempa Relik)',
                passiveDesc: 'Pasif: Diskon 20% biaya Gold Fusi & Appraisal (min. 10 Gold)',
                base:   { atk: 14, def: 15, agi: 8,  int: 11, vit: 16, luk: 10 },
                growth: { atk: 3,  def: 3,  agi: 1,  int: 2,  vit: 3,  luk: 2 }
            },
            Hero: {
                role: '[TUNGGAL DUNIA] Puncak All-Rounder Cahaya',
                passiveDesc: 'Pasif: +25% DMG vs Unik/Bos & ketahanan penalti medan',
                base:   { atk: 22, def: 18, agi: 20, int: 18, vit: 20, luk: 18 },
                growth: { atk: 5,  def: 4,  agi: 4,  int: 4,  vit: 4,  luk: 3 }
            },
            'Raja Iblis': {
                role: '[TUNGGAL DUNIA] Dominasi Mutlak ATK, INT & MP',
                passiveDesc: 'Pasif: Lifesteal 12% HP & 4% MP dari DMG (DMG masuk +10%)',
                base:   { atk: 24, def: 17, agi: 19, int: 24, vit: 19, luk: 15 },
                growth: { atk: 5,  def: 3,  agi: 4,  int: 5,  vit: 4,  luk: 2 }
            },
            Saint: {
                role: '[TUNGGAL DUNIA] Keajaiban INT, VIT & Pemulihan',
                passiveDesc: 'Pasif: Regen +45% & Penyelamatan Mutlak +35% HP (1x/pertempuran)',
                base:   { atk: 12, def: 18, agi: 17, int: 25, vit: 22, luk: 20 },
                growth: { atk: 2,  def: 4,  agi: 3,  int: 6,  vit: 5,  luk: 4 }
            }
        };

        // Grimoire Skill Awal (Tanpa Level & Biaya MP Proporsional Kasta)
        const PRESET_SKILLS = [
            { name: 'Pernapasan Mana Oksigen', tier: 'Skill', type: 'Pasif', passiveStat: 'mpRegen', passiveVal: 1, desc: 'Menyerap oksigen bermana lebih efisien (+0.05 Regen MP/s)' },
            { name: 'Tebasan Elemen', tier: 'Skill', type: 'Aktif', effectKind: 'dmg_phys', mp: 20, desc: 'Serangan fisik dialiri elemen bawaan (20 MP)' },
            { name: 'Panah Sihir Murni', tier: 'Skill', type: 'Aktif', effectKind: 'dmg_mag', mp: 24, desc: 'Tembakan mana terkonsentrasi berbasis INT (24 MP)' },
            { name: 'Sirkulasi Vitalitas', tier: 'Skill', type: 'Aktif', effectKind: 'heal', mp: 25, desc: 'Memulihkan HP & menetralkan 1 debuff elemen (25 MP)' },
            { name: 'Regenerasi Tubuh Alta', tier: 'Unique Skill', type: 'Pasif', passiveStat: 'hpRegen', passiveVal: 1, desc: 'Mempercepat pemulihan luka alami (+1 HP/35s ekstra)' },
            { name: 'Ledakan Inti Elemen', tier: 'Unique Skill', type: 'Aktif', effectKind: 'dmg_mag', mp: 55, desc: 'Ledakan mana kasta langka berbasis INT (55 MP)' },
            { name: 'Otoritas Hukum Alam', tier: 'Ultimate Skill', type: 'Aktif', effectKind: 'dmg_phys', mp: 105, desc: 'Tebasan puncak kasta tertinggi yang menggetarkan ruang (105 MP)' }
        ];

        // Skill Kebangkitan Hadiah Penguasa Lantai (Kelipatan 10)
        const BOSS_AWAKENED_SKILLS = [
            { floor: 10, name: 'Resonansi Inti Elemen', tier: 'Unique Skill', type: 'Pasif', passiveStat: 'int', passiveVal: 8 },
            { floor: 20, name: 'Serangan Penghancur Jiwa', tier: 'Unique Skill', type: 'Aktif', effectKind: 'dmg_phys', mp: 55 },
            { floor: 30, name: 'Baju Zirah Mana Oksigen', tier: 'Unique Skill', type: 'Pasif', passiveStat: 'def', passiveVal: 12 },
            { floor: 40, name: 'Badai Sihir Mutlak', tier: 'Unique Skill', type: 'Aktif', effectKind: 'dmg_mag', mp: 60 },
            { floor: 50, name: 'Dominasi Hukum Alam ALTA', tier: 'Ultimate Skill', type: 'Aktif', effectKind: 'dmg_mag', mp: 100 },
            { floor: 60, name: 'Keabadian Vitalitas', tier: 'Ultimate Skill', type: 'Pasif', passiveStat: 'hpRegen', passiveVal: 2 },
            { floor: 70, name: 'Langkah Melampaui Cahaya', tier: 'Ultimate Skill', type: 'Pasif', passiveStat: 'agi', passiveVal: 20 },
            { floor: 80, name: 'Tebasan Pemutus Takdir', tier: 'Ultimate Skill', type: 'Aktif', effectKind: 'dmg_phys', mp: 110 },
            { floor: 90, name: 'Paru-Paru Dunia', tier: 'Ultimate Skill', type: 'Pasif', passiveStat: 'mpRegen', passiveVal: 2 },
            { floor: 100, name: 'Otoritas Penguasa Puncak ALTA', tier: 'Ultimate Skill', type: 'Aktif', effectKind: 'dmg_mag', mp: 125 }
        ];

        // Hierarki 35 Gelombang per Lantai:
        // Gelombang 1-17 (17): Umum | 18-30 (13): Prajurit | 31-34 (4): Elite | 35 (1): Penguasa Lantai
        const FLOOR_ROSTER_TIERS = [
            // Lantai 1 (Kanon: Slime, Goblin, Jendral Goblin, Lord Goblin)
            { minFloor: 1,  maxFloor: 1,   common: 'Slime',          soldier: 'Goblin',           elite: 'Jendral Goblin',     boss: 'Lord Goblin' },
            { minFloor: 2,  maxFloor: 10,  common: 'Slime Hutan',    soldier: 'Serigala Kelabu',  elite: 'Dire Wolf Alpha',    boss: 'Raja Serigala Fenrir' },
            { minFloor: 11, maxFloor: 20,  common: 'Kobold Penjaga', soldier: 'Prajurit Orc',     elite: 'Panglima Orc',       boss: 'Overlord Orc' },
            { minFloor: 21, maxFloor: 30,  common: 'Kerangka Tua',   soldier: 'Ksatria Tulang',   elite: 'Jendral Death Knight', boss: 'Lich Penguasa Makam' },
            { minFloor: 31, maxFloor: 40,  common: 'Kadal Magma',    soldier: 'Wyvern Muda',      elite: 'Komandan Wyvern',    boss: 'Naga Api Ignis' },
            { minFloor: 41, maxFloor: 50,  common: 'Golem Tanah',    soldier: 'Golem Granit',     elite: 'Golem Penjaga Inti', boss: 'Titan Batu Purba' },
            { minFloor: 51, maxFloor: 60,  common: 'Roh Angin',      soldier: 'Harpy Badai',      elite: 'Valkyrie Topan',     boss: 'Penguasa Langit Zephyr' },
            { minFloor: 61, maxFloor: 70,  common: 'Serigala Salju', soldier: 'Ksatria Gletser',  elite: 'Jendral Beku',       boss: 'Ratu Musim Dingin' },
            { minFloor: 71, maxFloor: 80,  common: 'Imp Jurang',     soldier: 'Ksatria Iblis',    elite: 'Adipati Iblis',      boss: 'Archdemon Abyss' },
            { minFloor: 81, maxFloor: 90,  common: 'Gargoyle Kuil',  soldier: 'Penjaga Seraph',   elite: 'Komandan Cahaya',    boss: 'Avatar Matahari Suci' },
            { minFloor: 91, maxFloor: 100, common: 'Naga Muda Alta', soldier: 'Naga Purba',       elite: 'Jendral Naga Kuno',  boss: 'Kaisar Naga Puncak ALTA' }
        ];

        const AI_TEMPERAMENTS = [
            { id: 'predator', name: 'Predator Agresif', desc: 'Mengincar mangsa yang terluka atau kehabisan napas.' },
            { id: 'tactician', name: 'Taktis Cerdik', desc: 'Membaca pola bertahan lawan dan menghimpun mana.' },
            { id: 'berserker', name: 'Berserker Ganas', desc: 'Semakin brutal saat darahnya menipis.' },
            { id: 'guardian', name: 'Penjaga Elemen', desc: 'Menguasai aliran mana elemen murni secara stabil.' }
        ];

        // Katalog 56 Buff Bantuan (6 Klasik + 50 Buff Baru dalam 5 Kategori & Tier I-V; Maks. 2 Buff Unik / Hari)
        const DAILY_BUFF_LIMIT = 2;
        const BANTUAN_CATEGORIES = [
            { id: 'agresi', name: 'Kategori Agresi', icon: '⚔️' },
            { id: 'pertahanan', name: 'Kategori Pertahanan', icon: '🛡️' },
            { id: 'regenerasi', name: 'Kategori Regenerasi', icon: '💚' },
            { id: 'progresi', name: 'Kategori Progresi', icon: '💰' },
            { id: 'taktis', name: 'Kategori Taktis', icon: '🎯' }
        ];
        const BANTUAN_BUFFS = [
            // --- 6 BUFF KLASIK ---
            {
                id: 'divine_shield',
                name: 'Perisai Ilahi',
                tier: 'Tier V • ILAHI',
                tierNum: 5,
                category: 'pertahanan',
                isClassic: true,
                durationSec: 600,
                cooldownSec: 18000,
                durationLabel: '10 Menit',
                cdLabel: '5 Jam',
                effectSummary: 'Kebal 100% Serangan & Debuff Elemen',
                shortDesc: 'Perlindungan Mutlak: Kebal 100% seluruh serangan monster (0 DMG) & kebal debuff elemen.',
                isDivine: true
            },
            {
                id: 'overdrive_all',
                name: 'Overdrive Tempur',
                tier: 'Tier IV',
                tierNum: 4,
                category: 'taktis',
                isClassic: true,
                durationSec: 120,
                cooldownSec: 120,
                durationLabel: '2 Menit',
                cdLabel: '2 Menit',
                effectSummary: '+50% Semua Stat Tempur',
                shortDesc: 'Seluruh stat tempur (ATK, DEF, AGI, INT, VIT, LUK) meningkat ↑ 50% secara real-time.',
                statMultAll: 0.50
            },
            {
                id: 'wrath_offense',
                name: 'Amukan Serangan',
                tier: 'Tier III',
                tierNum: 3,
                category: 'agresi',
                isClassic: true,
                durationSec: 120,
                cooldownSec: 120,
                durationLabel: '2 Menit',
                cdLabel: '2 Menit',
                effectSummary: '+75% ATK & INT',
                shortDesc: 'Daya serang fisik & sihir (ATK & INT) melonjak ↑ 75% untuk menembus pertahanan lawan.',
                statMultMap: { atk: 0.75, int: 0.75 }
            },
            {
                id: 'iron_bastion',
                name: 'Zirah Baja',
                tier: 'Tier III',
                tierNum: 3,
                category: 'pertahanan',
                isClassic: true,
                durationSec: 180,
                cooldownSec: 120,
                durationLabel: '3 Menit',
                cdLabel: '2 Menit',
                effectSummary: '+75% DEF & VIT',
                shortDesc: 'Pertahanan & ketahanan tubuh (DEF & VIT) meningkat ↑ 75% menahan gempuran elite/boss.',
                statMultMap: { def: 0.75, vit: 0.75 }
            },
            {
                id: 'element_resonance',
                name: 'Resonansi Elemen',
                tier: 'Tier IV',
                tierNum: 4,
                category: 'taktis',
                isClassic: true,
                durationSec: 180,
                cooldownSec: 120,
                durationLabel: '3 Menit',
                cdLabel: '2 Menit',
                effectSummary: 'Keunggulan Elemen 1.5x → 2.0x',
                shortDesc: 'Pengali keunggulan elemen murni naik dari 1.5x menjadi 2.0x terhadap elemen lemah.',
                elementBoostMult: 2.0
            },
            {
                id: 'pure_oxygen',
                name: 'Aliran Oksigen Murni',
                tier: 'Tier IV',
                tierNum: 4,
                category: 'regenerasi',
                isClassic: true,
                durationSec: 120,
                cooldownSec: 180,
                durationLabel: '2 Menit',
                cdLabel: '3 Menit',
                effectSummary: '+0.5 MP/s & Kebal Kelelahan',
                shortDesc: 'Regenerasi MP oksigen naik +0.5/s dan tubuh kebal terhadap status Kelelahan.',
                mpRegenBonus: 0.5
            },
            // --- 1. KATEGORI AGRESI (10 BUFF BARU) ---
            { id: 'wolf_fang', name: 'Taring Serigala', tier: 'Tier I', tierNum: 1, category: 'agresi', durationSec: 1500, cooldownSec: 5400, durationLabel: '25 Menit', cdLabel: '1,5 Jam', effectSummary: '+15% ATK', shortDesc: 'Meningkatkan ATK tempur sebesar +15%.', statMultMap: { atk: 0.15 } },
            { id: 'eagle_eye', name: 'Mata Elang', tier: 'Tier I', tierNum: 1, category: 'agresi', durationSec: 1500, cooldownSec: 7200, durationLabel: '25 Menit', cdLabel: '2 Jam', effectSummary: '+18% Crit Rate', shortDesc: 'Meningkatkan peluang serangan kritis sebesar +18%.', critRateBonus: 18 },
            { id: 'flash_slash', name: 'Tebasan Kilat', tier: 'Tier II', tierNum: 2, category: 'agresi', durationSec: 1200, cooldownSec: 14400, durationLabel: '20 Menit', cdLabel: '4 Jam', effectSummary: '+15% Kecepatan Serang', shortDesc: 'Meningkatkan AGI +15% dan +15% peluang tebasan tambahan saat menyerang.', statMultMap: { agi: 0.15 }, doubleHitChance: 0.15 },
            { id: 'ember_wrath', name: 'Bara Amarah', tier: 'Tier II', tierNum: 2, category: 'agresi', durationSec: 1200, cooldownSec: 18000, durationLabel: '20 Menit', cdLabel: '5 Jam', effectSummary: '+12% ATK & +10% Crit Rate', shortDesc: 'Meningkatkan ATK +12% dan Crit Rate +10%.', statMultMap: { atk: 0.12 }, critRateBonus: 10 },
            { id: 'berserker_rage', name: 'Amukan Berserker', tier: 'Tier II', tierNum: 2, category: 'agresi', durationSec: 1200, cooldownSec: 21600, durationLabel: '20 Menit', cdLabel: '6 Jam', effectSummary: '+30% ATK, -10% DEF', shortDesc: 'Mengorbankan 10% DEF demi lonjakan +30% ATK.', statMultMap: { atk: 0.30, def: -0.10 } },
            { id: 'fatal_exec', name: 'Eksekusi Fatal', tier: 'Tier III', tierNum: 3, category: 'agresi', durationSec: 900, cooldownSec: 28800, durationLabel: '15 Menit', cdLabel: '8 Jam', effectSummary: '+45% Crit Damage', shortDesc: 'Memperkuat pengali kerusakan serangan kritis sebesar +45%.', critDmgBonus: 0.45 },
            { id: 'killer_instinct', name: 'Naluri Pembunuh', tier: 'Tier III', tierNum: 3, category: 'agresi', durationSec: 900, cooldownSec: 36000, durationLabel: '15 Menit', cdLabel: '10 Jam', effectSummary: '+35% DMG ke Musuh HP < 30%', shortDesc: 'Memberikan +35% damage ekstra kepada musuh dengan HP di bawah 30%.', executeDmgBonus: 0.35 },
            { id: 'armor_breaker', name: 'Pemecah Zirah', tier: 'Tier III', tierNum: 3, category: 'agresi', durationSec: 900, cooldownSec: 43200, durationLabel: '15 Menit', cdLabel: '12 Jam', effectSummary: 'Menembus 20% DEF Musuh', shortDesc: 'Serangan mengabaikan 20% pertahanan (DEF) monster.', defPenPct: 0.20 },
            { id: 'king_hunter', name: 'Pemburu Raja', tier: 'Tier IV', tierNum: 4, category: 'agresi', durationSec: 720, cooldownSec: 64800, durationLabel: '12 Menit', cdLabel: '18 Jam', effectSummary: '+30% DMG ke Penguasa Lantai (Boss)', shortDesc: 'Memberikan +30% damage tambahan saat melawan Penguasa Lantai (Boss).', bossDmgBonus: 0.30 },
            { id: 'crit_overdrive', name: 'Overdrive Kritis', tier: 'Tier V', tierNum: 5, category: 'agresi', durationSec: 480, cooldownSec: 129600, durationLabel: '8 Menit', cdLabel: '36 Jam', effectSummary: '+25% Crit Rate & +55% Crit Damage', shortDesc: 'Kombinasi puncak: +25% Crit Rate dan +55% Crit Damage.', critRateBonus: 25, critDmgBonus: 0.55 },
            // --- 2. KATEGORI PERTAHANAN (10 BUFF BARU) ---
            { id: 'steel_skin', name: 'Kulit Baja', tier: 'Tier I', tierNum: 1, category: 'pertahanan', durationSec: 1500, cooldownSec: 5400, durationLabel: '25 Menit', cdLabel: '1,5 Jam', effectSummary: '+20% DEF', shortDesc: 'Meningkatkan pertahanan fisik & sihir (DEF) sebesar +20%.', statMultMap: { def: 0.20 } },
            { id: 'giant_heart', name: 'Jantung Raksasa', tier: 'Tier I', tierNum: 1, category: 'pertahanan', durationSec: 1500, cooldownSec: 7200, durationLabel: '25 Menit', cdLabel: '2 Jam', effectSummary: '+25% Max HP', shortDesc: 'Meningkatkan kapasitas Max HP sebesar +25%.', maxHpMultBonus: 0.25 },
            { id: 'shadow_reflex', name: 'Refleks Bayangan', tier: 'Tier II', tierNum: 2, category: 'pertahanan', durationSec: 1200, cooldownSec: 14400, durationLabel: '20 Menit', cdLabel: '4 Jam', effectSummary: '+12% Evasion (Menghindar)', shortDesc: 'Meningkatkan peluang menghindar (Dodge) sebesar +12%.', evasionBonus: 12 },
            { id: 'thorn_armor', name: 'Zirah Duri', tier: 'Tier II', tierNum: 2, category: 'pertahanan', durationSec: 1200, cooldownSec: 18000, durationLabel: '20 Menit', cdLabel: '5 Jam', effectSummary: 'Memantulkan 15% Damage Masuk', shortDesc: 'Memantulkan kembali 15% damage yang diterima ke monster penyerang.', reflectPct: 0.15 },
            { id: 'turtle_shell', name: 'Tempurung Kura-Kura', tier: 'Tier II', tierNum: 2, category: 'pertahanan', durationSec: 1200, cooldownSec: 21600, durationLabel: '20 Menit', cdLabel: '6 Jam', effectSummary: '+35% DEF, -10% Speed', shortDesc: 'Meningkatkan DEF +35% dengan pengurangan AGI -10%.', statMultMap: { def: 0.35, agi: -0.10 } },
            { id: 'aether_shield', name: 'Perisai Aether', tier: 'Tier III', tierNum: 3, category: 'pertahanan', durationSec: 900, cooldownSec: 36000, durationLabel: '15 Menit', cdLabel: '10 Jam', effectSummary: 'Reduksi 18% Semua Damage', shortDesc: 'Mengurangi seluruh damage masuk dari monster sebesar 18%.', dmgReductionPct: 0.18 },
            { id: 'eternal_bastion', name: 'Benteng Abadi', tier: 'Tier III', tierNum: 3, category: 'pertahanan', durationSec: 900, cooldownSec: 43200, durationLabel: '15 Menit', cdLabel: '12 Jam', effectSummary: '+25% DEF & +20% Max HP', shortDesc: 'Meningkatkan DEF +25% dan Max HP +20%.', statMultMap: { def: 0.25 }, maxHpMultBonus: 0.20 },
            { id: 'boss_ward', name: 'Penangkal Boss', tier: 'Tier IV', tierNum: 4, category: 'pertahanan', durationSec: 720, cooldownSec: 64800, durationLabel: '12 Menit', cdLabel: '18 Jam', effectSummary: '-30% Damage dari Boss', shortDesc: 'Mengurangi damage yang diterima dari Penguasa Lantai (Boss) sebesar 30%.', bossDmgReductionPct: 0.30 },
            { id: 'iron_will', name: 'Tekad Baja', tier: 'Tier IV', tierNum: 4, category: 'pertahanan', durationSec: 600, cooldownSec: 86400, durationLabel: '10 Menit', cdLabel: '24 Jam', effectSummary: 'Kebal 1x Serangan Mematikan', shortDesc: 'Menahan 1x serangan mematikan per pertempuran dan menyisakan 1 HP.', lethalSaveOnce: true },
            { id: 'divine_aegis', name: 'Aegis Ilahi', tier: 'Tier V', tierNum: 5, category: 'pertahanan', durationSec: 480, cooldownSec: 129600, durationLabel: '8 Menit', cdLabel: '36 Jam', effectSummary: '-30% Damage Masuk & +25% DEF', shortDesc: 'Mengurangi seluruh damage masuk -30% dan menambah +25% DEF.', dmgReductionPct: 0.30, statMultMap: { def: 0.25 } },
            // --- 3. KATEGORI REGENERASI (10 BUFF BARU) ---
            { id: 'breath_of_life', name: 'Napas Kehidupan', tier: 'Tier I', tierNum: 1, category: 'regenerasi', durationSec: 1500, cooldownSec: 5400, durationLabel: '25 Menit', cdLabel: '1,5 Jam', effectSummary: '+35% HP Regen Tempur', shortDesc: 'Mempercepat pemulihan HP alami sebesar +35%.', hpRegenMultBonus: 0.35 },
            { id: 'mana_spring', name: 'Mata Air Mana', tier: 'Tier I', tierNum: 1, category: 'regenerasi', durationSec: 1500, cooldownSec: 5400, durationLabel: '25 Menit', cdLabel: '1,5 Jam', effectSummary: '+40% MP Regen Tempur', shortDesc: 'Meningkatkan laju pemulihan MP oksigen sebesar +40%.', mpRegenMultBonus: 0.40 },
            { id: 'astral_efficiency', name: 'Efisiensi Astral', tier: 'Tier II', tierNum: 2, category: 'regenerasi', durationSec: 1200, cooldownSec: 14400, durationLabel: '20 Menit', cdLabel: '4 Jam', effectSummary: '-20% Konsumsi MP Skill', shortDesc: 'Menghemat biaya MP seluruh Skill & Skill Job sebesar 20%.', skillMpDiscount: 0.20 },
            { id: 'harmony_flow', name: 'Aliran Harmoni', tier: 'Tier II', tierNum: 2, category: 'regenerasi', durationSec: 1200, cooldownSec: 18000, durationLabel: '20 Menit', cdLabel: '5 Jam', effectSummary: '+25% HP & MP Regen', shortDesc: 'Meningkatkan pemulihan HP & MP secara bersamaan sebesar +25%.', hpRegenMultBonus: 0.25, mpRegenMultBonus: 0.25 },
            { id: 'sacred_dew', name: 'Tetes Embun Suci', tier: 'Tier II', tierNum: 2, category: 'regenerasi', durationSec: 1200, cooldownSec: 21600, durationLabel: '20 Menit', cdLabel: '6 Jam', effectSummary: 'Pulih +3% Max HP per Kill', shortDesc: 'Memulihkan +3% Max HP setiap kali berhasil menumbangkan monster.', onKillHpPct: 0.03 },
            { id: 'soul_siphon', name: 'Penyerap Jiwa', tier: 'Tier II', tierNum: 2, category: 'regenerasi', durationSec: 1200, cooldownSec: 21600, durationLabel: '20 Menit', cdLabel: '6 Jam', effectSummary: 'Pulih +5% Max MP per Kill', shortDesc: 'Memulihkan +5% Max MP setiap kali berhasil menumbangkan monster.', onKillMpPct: 0.05 },
            { id: 'minor_vampirism', name: 'Vampirisme Minor', tier: 'Tier III', tierNum: 3, category: 'regenerasi', durationSec: 900, cooldownSec: 36000, durationLabel: '15 Menit', cdLabel: '10 Jam', effectSummary: 'Lifesteal 6% dari Serangan', shortDesc: 'Menyerap 6% damage serangan sebagai pemulihan HP.', lifestealPct: 0.06 },
            { id: 'ocean_core', name: 'Inti Samudra', tier: 'Tier III', tierNum: 3, category: 'regenerasi', durationSec: 900, cooldownSec: 43200, durationLabel: '15 Menit', cdLabel: '12 Jam', effectSummary: '+60% MP Regen & -15% Biaya MP', shortDesc: 'Meningkatkan MP Regen +60% sekaligus memangkas biaya MP skill 15%.', mpRegenMultBonus: 0.60, skillMpDiscount: 0.15 },
            { id: 'dragon_blood', name: 'Darah Naga', tier: 'Tier IV', tierNum: 4, category: 'regenerasi', durationSec: 720, cooldownSec: 86400, durationLabel: '12 Menit', cdLabel: '24 Jam', effectSummary: '+50% HP Regen & +8% Lifesteal', shortDesc: 'Meningkatkan HP Regen +50% dan menambah +8% Lifesteal serangan.', hpRegenMultBonus: 0.50, lifestealPct: 0.08 },
            { id: 'rebirth_blessing', name: 'Kelahiran Kembali', tier: 'Tier V', tierNum: 5, category: 'regenerasi', durationSec: 480, cooldownSec: 129600, durationLabel: '8 Menit', cdLabel: '36 Jam', effectSummary: '+45% HP/MP Regen & +10% Lifesteal', shortDesc: 'Pemulihan tertinggi: +45% HP/MP Regen dan +10% Lifesteal.', hpRegenMultBonus: 0.45, mpRegenMultBonus: 0.45, lifestealPct: 0.10 },
            // --- 4. KATEGORI PROGRESI (10 BUFF BARU) ---
            { id: 'scholar_mind', name: 'Nalar Cendekia', tier: 'Tier I', tierNum: 1, category: 'progresi', durationSec: 1500, cooldownSec: 7200, durationLabel: '25 Menit', cdLabel: '2 Jam', effectSummary: '+25% EXP', shortDesc: 'Meningkatkan perolehan EXP monster sebesar +25%.', expMultBonus: 0.25 },
            { id: 'gold_pouch', name: 'Kantung Emas', tier: 'Tier I', tierNum: 1, category: 'progresi', durationSec: 1500, cooldownSec: 7200, durationLabel: '25 Menit', cdLabel: '2 Jam', effectSummary: '+25% Gold', shortDesc: 'Meningkatkan perolehan Gold penyelesaian lantai sebesar +25%.', goldMultBonus: 0.25 },
            { id: 'scavenger_eye', name: 'Mata Pemulung', tier: 'Tier II', tierNum: 2, category: 'progresi', durationSec: 1200, cooldownSec: 18000, durationLabel: '20 Menit', cdLabel: '5 Jam', effectSummary: '+15% Drop Item & Material', shortDesc: 'Meningkatkan peluang drop item Potion & Artefak dari monster sebesar +15%.', dropRateBonus: 0.15 },
            { id: 'midas_touch', name: 'Sentuhan Midas', tier: 'Tier II', tierNum: 2, category: 'progresi', durationSec: 1200, cooldownSec: 21600, durationLabel: '20 Menit', cdLabel: '6 Jam', effectSummary: '+20% Gold & +15% EXP', shortDesc: 'Meningkatkan perolehan Gold +20% dan EXP +15%.', goldMultBonus: 0.20, expMultBonus: 0.15 },
            { id: 'stone_seeker', name: 'Pencari Batuan', tier: 'Tier III', tierNum: 3, category: 'progresi', durationSec: 900, cooldownSec: 36000, durationLabel: '15 Menit', cdLabel: '10 Jam', effectSummary: '+25% Peluang Drop Fragmen', shortDesc: 'Meningkatkan peluang drop Artefak Tersegel / Fragmen dari Elite, Unik & Boss sebesar +25%.', fragmentDropBonus: 0.25 },
            { id: 'merchant_instinct', name: 'Insting Saudagar', tier: 'Tier III', tierNum: 3, category: 'progresi', durationSec: 900, cooldownSec: 43200, durationLabel: '15 Menit', cdLabel: '12 Jam', effectSummary: '+40% Gold', shortDesc: 'Melipatgandakan perolehan Gold Menara sebesar +40%.', goldMultBonus: 0.40 },
            { id: 'fortune_blessing', name: 'Berkah Keberuntungan', tier: 'Tier III', tierNum: 3, category: 'progresi', durationSec: 900, cooldownSec: 43200, durationLabel: '15 Menit', cdLabel: '12 Jam', effectSummary: '+20% Drop Rate & Gold', shortDesc: 'Meningkatkan Drop Rate +20% sekaligus bonus Gold +20%.', dropRateBonus: 0.20, goldMultBonus: 0.20 },
            { id: 'rankup_catalyst', name: 'Katalis Naik Kelas', tier: 'Tier IV', tierNum: 4, category: 'progresi', durationSec: 720, cooldownSec: 64800, durationLabel: '12 Menit', cdLabel: '18 Jam', effectSummary: '+35% EXP & +15% Drop Rate', shortDesc: 'Mempercepat naik level dengan +35% EXP dan +15% Drop Rate.', expMultBonus: 0.35, dropRateBonus: 0.15 },
            { id: 'season_accel', name: 'Akselerasi Season', tier: 'Tier IV', tierNum: 4, category: 'progresi', durationSec: 600, cooldownSec: 86400, durationLabel: '10 Menit', cdLabel: '24 Jam', effectSummary: '+50% EXP', shortDesc: 'Lonjakan +50% EXP dari setiap monster yang dikalahkan.', expMultBonus: 0.50 },
            { id: 'tower_treasure', name: 'Harta Karun Menara', tier: 'Tier V', tierNum: 5, category: 'progresi', durationSec: 480, cooldownSec: 172800, durationLabel: '8 Menit', cdLabel: '48 Jam', effectSummary: '+50% Gold, +35% EXP & +20% Drop', shortDesc: 'Berkah progresi puncak: +50% Gold, +35% EXP, dan +20% Drop Rate.', goldMultBonus: 0.50, expMultBonus: 0.35, dropRateBonus: 0.20 },
            // --- 5. KATEGORI TAKTIS (10 BUFF BARU) ---
            { id: 'auto_focus', name: 'Fokus Otomatis', tier: 'Tier I', tierNum: 1, category: 'taktis', durationSec: 1800, cooldownSec: 7200, durationLabel: '30 Menit', cdLabel: '2 Jam', effectSummary: '+15% Damage Auto-Serang', shortDesc: 'Menambah +15% damage selama mode Auto-Serang Gelombang aktif.', autoWaveDmgBonus: 0.15 },
            { id: 'machine_efficiency', name: 'Efisiensi Mesin', tier: 'Tier I', tierNum: 1, category: 'taktis', durationSec: 1800, cooldownSec: 7200, durationLabel: '30 Menit', cdLabel: '2 Jam', effectSummary: '+20% Regen & +10% DEF', shortDesc: 'Meningkatkan HP/MP Regen +20% dan DEF +10%.', hpRegenMultBonus: 0.20, mpRegenMultBonus: 0.20, statMultMap: { def: 0.10 } },
            { id: 'survival_instinct', name: 'Insting Bertahan', tier: 'Tier II', tierNum: 2, category: 'taktis', durationSec: 1200, cooldownSec: 18000, durationLabel: '20 Menit', cdLabel: '5 Jam', effectSummary: '+30% DEF & Regen saat HP < 40%', shortDesc: 'Aktif otomatis saat HP < 40%: menambah +30% DEF dan +30% HP/MP Regen.', lowHpDefBonus: 0.30, lowHpRegenBonus: 0.30 },
            { id: 'phantom_step', name: 'Langkah Hantu', tier: 'Tier II', tierNum: 2, category: 'taktis', durationSec: 1200, cooldownSec: 21600, durationLabel: '20 Menit', cdLabel: '6 Jam', effectSummary: '+15% SPD & +10% Evasion', shortDesc: 'Meningkatkan AGI (Speed) +15% dan Evasion +10%.', statMultMap: { agi: 0.15 }, evasionBonus: 10 },
            { id: 'chain_combo', name: 'Kombo Berantai', tier: 'Tier III', tierNum: 3, category: 'taktis', durationSec: 900, cooldownSec: 28800, durationLabel: '15 Menit', cdLabel: '8 Jam', effectSummary: '+2% Damage per Hit Beruntun', shortDesc: 'Setiap serangan beruntun menambah +2% damage (maks. +50%).', comboPerHitBonus: 0.02 },
            { id: 'climber_protocol', name: 'Protokol Pendaki', tier: 'Tier III', tierNum: 3, category: 'taktis', durationSec: 900, cooldownSec: 36000, durationLabel: '15 Menit', cdLabel: '10 Jam', effectSummary: '+25% Damage di Lantai Baru', shortDesc: 'Memberikan +25% damage saat menaklukkan lantai yang belum pernah diselesaikan.', newFloorDmgBonus: 0.25 },
            { id: 'yinyang_balance', name: 'Keseimbangan Yin-Yang', tier: 'Tier III', tierNum: 3, category: 'taktis', durationSec: 900, cooldownSec: 43200, durationLabel: '15 Menit', cdLabel: '12 Jam', effectSummary: '+15% Semua Stat Dasar', shortDesc: 'Menyeimbangkan aliran energi untuk meningkatkan seluruh stat tempur +15%.', statMultAll: 0.15 },
            { id: 'darkness_resonance', name: 'Resonansi Kegelapan', tier: 'Tier IV', tierNum: 4, category: 'taktis', durationSec: 720, cooldownSec: 86400, durationLabel: '12 Menit', cdLabel: '24 Jam', effectSummary: '+25% Efek Batuan Kegelapan', shortDesc: 'Memperkuat efek Buff Batuan Kegelapan sebesar +25% saat aktif.', stoneDarknessBoost: 0.25 },
            { id: 'light_resonance', name: 'Resonansi Cahaya', tier: 'Tier IV', tierNum: 4, category: 'taktis', durationSec: 720, cooldownSec: 86400, durationLabel: '12 Menit', cdLabel: '24 Jam', effectSummary: '+25% Efek Batuan Cahaya Ilahi', shortDesc: 'Memperkuat efek Buff Batuan Cahaya Ilahi sebesar +25% saat aktif.', stoneDivineBoost: 0.25 },
            { id: 'system_singularity', name: 'Singularity Sistem', tier: 'Tier V', tierNum: 5, category: 'taktis', durationSec: 360, cooldownSec: 172800, durationLabel: '6 Menit', cdLabel: '48 Jam', effectSummary: '+25% Semua Stat, EXP & Gold', shortDesc: 'Puncak taktis Sistem ALTA: +25% semua stat tempur, EXP, dan Gold.', statMultAll: 0.25, expMultBonus: 0.25, goldMultBonus: 0.25 }
        ];

        // Katalog Sistem Buff Batuan (Eksklusif: Tidak Bisa Ditumpuk, CD Real-Time Setelah Durasi Habis)
        const STONE_BUFFS = [
            {
                id: 'stone_darkness',
                name: 'Buff Kegelapan',
                icon: '🌑',
                statMultAll: 0.99,
                durationSec: 1200, // 20 Menit
                cooldownSec: 7200, // 2 Jam Real-Time setelah durasi habis
                durationLabel: '20 Menit',
                cdLabel: '2 Jam',
                weaknessEl: 'Cahaya',
                weaknessLabel: 'Cahaya',
                cardClass: 'stone-card-darkness',
                shortDesc: 'Stat ↑ +99% selama 20 Menit (CD 2 Jam Real-Time setelah durasi habis). Kelemahan terhadap elemen Cahaya.'
            },
            {
                id: 'stone_divine',
                name: 'Buff Cahaya Ilahi',
                icon: '✨',
                statMultAll: 1.00,
                durationSec: 900, // 15 Menit
                cooldownSec: 10440, // 2,9 Jam (2j 54m) Real-Time setelah durasi habis
                durationLabel: '15 Menit',
                cdLabel: '2,9 Jam',
                weaknessEl: 'Gelap',
                weaknessLabel: 'Kegelapan',
                cardClass: 'stone-card-divine',
                shortDesc: 'Status ↑ +100% selama 15 Menit (CD 2,9 Jam Real-Time setelah durasi habis). Kelemahan terhadap elemen Kegelapan.'
            }
        ];

        // KATALOG TOKO: satu sumber data untuk toko & drop skill acak Monster Unik
        const GOLD_CAP = 999999;
        const POTION_CAP = 99;
        const BASE_POTIONS = Object.freeze([
            { id: 'hp', name: 'Potion HP', icon: '🧪', price: 80, effectType: 'hp_pct', effectValue: 40, desc: 'Pulihkan 40% HP maks. Bisa membuka Segel Menara.' },
            { id: 'mp', name: 'Potion MP', icon: '🧪', price: 80, effectType: 'mp_pct', effectValue: 40, desc: 'Pulihkan 40% MP maks dan cabut Kelelahan bila MP ≥ 25%.' }
        ]);
        let POTIONS = BASE_POTIONS.map(x => ({ ...x }));
        const BASE_ALCHEMY_POTIONS = Object.freeze([
            { id: 'o2', name: 'Potion Oksigen Prima', icon: '🫧', price: 100, effectType: 'mp_pct', effectValue: 80, activeDurationSec: 12, desc: 'Pulihkan 80% MP. Resep: 2 Potion MP + 100 Gold' },
            { id: 'elixir', name: 'Elixir Pemurni', icon: '✨', price: 200, effectType: 'heal', effectValue: 25, activeDurationSec: 0, desc: 'Pulihkan +25% HP & MP serta hapus semua debuff. Resep: 1 Potion HP + 1 Potion MP + 200 Gold' }
        ]);
        let ALCHEMY_POTIONS = BASE_ALCHEMY_POTIONS.map(x => ({ ...x }));
        const BASE_SKILL_CATALOG = Object.freeze([
            { id: 'k1', name: 'Pukulan Meteor', tier: 'Skill', type: 'Aktif', effectKind: 'dmg_phys', mp: 22, price: 300, desc: 'Serangan fisik berat (22 MP)' },
            { id: 'k2', name: 'Panah Cahaya', tier: 'Skill', type: 'Aktif', effectKind: 'dmg_mag', mp: 24, price: 300, desc: 'Tembakan sihir presisi (24 MP)' },
            { id: 'k3', name: 'Napas Penyembuh', tier: 'Skill', type: 'Aktif', effectKind: 'heal', mp: 25, price: 350, desc: 'Pulihkan HP & hapus 1 debuff (25 MP)' },
            { id: 'k4', name: 'Penghancur Baja', tier: 'Unique Skill', type: 'Aktif', effectKind: 'dmg_phys', mp: 55, price: 1200, desc: 'Tebasan kasta langka (55 MP)' },
            { id: 'k5', name: 'Badai Mana', tier: 'Unique Skill', type: 'Aktif', effectKind: 'dmg_mag', mp: 60, price: 1200, desc: 'Ledakan sihir kasta langka (60 MP)' },
            { id: 'k6', name: 'Kulit Naga', tier: 'Unique Skill', type: 'Pasif', passiveStat: 'def', passiveVal: 10, price: 1300, desc: 'Pasif: +10 DEF' },
            { id: 'k7', name: 'Raja Tebasan', tier: 'Ultimate Skill', type: 'Aktif', effectKind: 'dmg_phys', mp: 110, price: 4000, desc: 'Tebasan puncak (110 MP)' },
            { id: 'k8', name: 'Ledakan Semesta', tier: 'Ultimate Skill', type: 'Aktif', effectKind: 'dmg_mag', mp: 120, price: 4200, desc: 'Sihir puncak (120 MP)' },
            // TIER I (S01 - S11)
            { id: 'S01', code: 'S01', tierCode: 't1', tier: 'Tier I', skillKind: 'Aktif', type: 'Aktif', effectKind: 'dmg_phys', mp: 8, cdSec: 3, price: 200, name: 'Tebasan Cepat', meta: 'Aktif • 8 MP • CD 3s', desc: 'Menebas musuh dengan 130% ATK fisik.', spec: { atkMult: 1.30 } },
            { id: 'S02', code: 'S02', tierCode: 't1', tier: 'Tier I', skillKind: 'Aktif', type: 'Aktif', effectKind: 'dmg_phys', mp: 10, cdSec: 4, price: 230, name: 'Tusukan Presisi', meta: 'Aktif • 10 MP • CD 4s', desc: 'Serangan 125% ATK dengan +15% Crit Rate.', spec: { atkMult: 1.25, critRateBonus: 15 } },
            { id: 'S03', code: 'S03', tierCode: 't1', tier: 'Tier I', skillKind: 'Buff', type: 'Aktif', effectKind: 'buff', mp: 12, cdSec: 8, price: 220, name: 'Perisai Batu', meta: 'Buff • 12 MP • CD 8s', desc: 'Meningkatkan +20% DEF selama 6 detik.', spec: { buffTurns: 2, statMultMap: { def: 0.20 } } },
            { id: 'S04', code: 'S04', tierCode: 't1', tier: 'Tier I', skillKind: 'Aktif', type: 'Aktif', effectKind: 'dmg_phys', mp: 12, cdSec: 4, price: 240, name: 'Bola Api Kecil', meta: 'Aktif • 12 MP • CD 4s', desc: 'Melontarkan api sebesar 140% ATK.', spec: { atkMult: 1.40, applyBurn: true } },
            { id: 'S05', code: 'S05', tierCode: 't1', tier: 'Tier I', skillKind: 'Heal', type: 'Aktif', effectKind: 'heal', mp: 15, cdSec: 10, price: 260, name: 'Pemulihan Ringan', meta: 'Heal • 15 MP • CD 10s', desc: 'Memulihkan 15% HP maksimal secara instan.', spec: { healPct: 0.15 } },
            { id: 'S06', code: 'S06', tierCode: 't1', tier: 'Tier I', skillKind: 'Buff', type: 'Aktif', effectKind: 'buff', mp: 10, cdSec: 9, price: 240, name: 'Langkah Angin', meta: 'Buff • 10 MP • CD 9s', desc: 'Menambah +18% AGI selama 8 detik.', spec: { buffTurns: 3, statMultMap: { agi: 0.18 } } },
            { id: 'S07', code: 'S07', tierCode: 't1', tier: 'Tier I', skillKind: 'Aktif', type: 'Aktif', effectKind: 'dmg_phys', mp: 14, cdSec: 5, price: 280, name: 'Hantaman Gada', meta: 'Aktif • 14 MP • CD 5s', desc: 'Serangan 145% ATK dan menurunkan 10% DEF musuh.', spec: { atkMult: 1.45, defBreakPct: 0.10, defBreakTurns: 3 } },
            { id: 'S08', code: 'S08', tierCode: 't1', tier: 'Tier I', skillKind: 'Aktif', type: 'Aktif', effectKind: 'dmg_phys', mp: 11, cdSec: 3.5, price: 250, name: 'Panah Cahaya', meta: 'Aktif • 11 MP • CD 3.5s', desc: 'Tembakan cepat 135% ATK yang tidak bisa dihindari.', spec: { atkMult: 1.35, unavoidable: true } },
            { id: 'S09', code: 'S09', tierCode: 't1', tier: 'Tier I', skillKind: 'Pasif', type: 'Pasif', mp: 0, cdSec: 0, price: 320, name: 'Fokus Tempur', meta: 'Pasif • Permanen', desc: 'Meningkatkan +6% ATK dasar secara permanen.', spec: { statMultMap: { atk: 0.06 } } },
            { id: 'S10', code: 'S10', tierCode: 't1', tier: 'Tier I', skillKind: 'Pasif', type: 'Pasif', mp: 0, cdSec: 0, price: 320, name: 'Kulit Baja', meta: 'Pasif • Permanen', desc: 'Meningkatkan +6% DEF dasar secara permanen.', spec: { statMultMap: { def: 0.06 } } },
            { id: 'S11', code: 'S11', tierCode: 't1', tier: 'Tier I', skillKind: 'Pasif', type: 'Pasif', mp: 0, cdSec: 0, price: 340, name: 'Meditasi Dasar', meta: 'Pasif • Permanen', desc: 'Menambah regenerasi +0.15 MP/detik.', spec: { mpRegenPerSec: 0.15 } },
            // TIER II (S12 - S22)
            { id: 'S12', code: 'S12', tierCode: 't2', tier: 'Tier II', skillKind: 'Aktif', type: 'Aktif', effectKind: 'dmg_phys', mp: 18, cdSec: 5, price: 680, name: 'Tebasan Ganda', meta: 'Aktif • 18 MP • CD 5s', desc: 'Menyerang 2 kali beruntun masing-masing 95% ATK.', spec: { atkMult: 0.95, hits: 2 } },
            { id: 'S13', code: 'S13', tierCode: 't2', tier: 'Tier II', skillKind: 'Aktif', type: 'Aktif', effectKind: 'dmg_phys', mp: 20, cdSec: 6, price: 740, name: 'Sengatan Petir', meta: 'Aktif • 20 MP • CD 6s', desc: 'Memberi 175% ATK dan efek stun 1 detik.', spec: { atkMult: 1.75, stunTurns: 1 } },
            { id: 'S14', code: 'S14', tierCode: 't2', tier: 'Tier II', skillKind: 'Buff', type: 'Aktif', effectKind: 'buff', mp: 22, cdSec: 12, price: 780, name: 'Aura Pemburu', meta: 'Buff • 22 MP • CD 12s', desc: 'Menambah +15% ATK dan +10% Crit Rate selama 10 detik.', spec: { buffTurns: 3, statMultMap: { atk: 0.15 }, critRateBonus: 10 } },
            { id: 'S15', code: 'S15', tierCode: 't2', tier: 'Tier II', skillKind: 'Buff', type: 'Aktif', effectKind: 'buff', mp: 20, cdSec: 11, price: 750, name: 'Dinding Duri', meta: 'Buff • 20 MP • CD 11s', desc: 'Memantulkan 20% damage diterima selama 8 detik.', spec: { buffTurns: 3, reflectPct: 0.20 } },
            { id: 'S16', code: 'S16', tierCode: 't2', tier: 'Tier II', skillKind: 'Aktif', type: 'Aktif', effectKind: 'dmg_phys', mp: 18, cdSec: 6, price: 760, name: 'Taring Racun', meta: 'Aktif • 18 MP • CD 6s', desc: '130% ATK + racun 25% ATK/detik selama 4 detik.', spec: { atkMult: 1.30, poisonTurns: 2, poisonPower: 0.25 } },
            { id: 'S17', code: 'S17', tierCode: 't2', tier: 'Tier II', skillKind: 'Aktif', type: 'Aktif', effectKind: 'dmg_phys', mp: 22, cdSec: 7, price: 790, name: 'Gelombang Es', meta: 'Aktif • 22 MP • CD 7s', desc: '165% ATK dan memperlambat kecepatan serang musuh.', spec: { atkMult: 1.65, slowTurns: 2 } },
            { id: 'S18', code: 'S18', tierCode: 't2', tier: 'Tier II', skillKind: 'Aktif', type: 'Aktif', effectKind: 'dmg_phys', mp: 16, cdSec: 7, price: 820, name: 'Siphon Energi', meta: 'Aktif • 16 MP • CD 7s', desc: '140% ATK dan memulihkan 12% MP maksimal.', spec: { atkMult: 1.40, restoreMpPct: 0.12 } },
            { id: 'S19', code: 'S19', tierCode: 't2', tier: 'Tier II', skillKind: 'Heal', type: 'Aktif', effectKind: 'heal', mp: 26, cdSec: 12, price: 840, name: 'Doa Kesembuhan', meta: 'Heal • 26 MP • CD 12s', desc: 'Memulihkan 25% HP maksimal.', spec: { healPct: 0.25 } },
            { id: 'S20', code: 'S20', tierCode: 't2', tier: 'Tier II', skillKind: 'Pasif', type: 'Pasif', mp: 0, cdSec: 0, price: 900, name: 'Naluri Kritis', meta: 'Pasif • Permanen', desc: 'Menambah +8% Crit Rate secara permanen.', spec: { critRateBonus: 8 } },
            { id: 'S21', code: 'S21', tierCode: 't2', tier: 'Tier II', skillKind: 'Pasif', type: 'Pasif', mp: 0, cdSec: 0, price: 880, name: 'Vitalitas Pejuang', meta: 'Pasif • Permanen', desc: 'Meningkatkan +12% Max HP secara permanen.', spec: { maxHpMultBonus: 0.12 } },
            { id: 'S22', code: 'S22', tierCode: 't2', tier: 'Tier II', skillKind: 'Pasif', type: 'Pasif', mp: 0, cdSec: 0, price: 950, name: 'Pemburu Emas', meta: 'Pasif • Permanen', desc: 'Menambah perolehan Gold sebesar +10%.', spec: { goldMultBonus: 0.10 } },
            // TIER III (S23 - S32)
            { id: 'S23', code: 'S23', tierCode: 't3', tier: 'Tier III', skillKind: 'Aktif', type: 'Aktif', effectKind: 'dmg_phys', mp: 32, cdSec: 7, price: 1750, name: 'Amukan Badai Pedang', meta: 'Aktif • 32 MP • CD 7s', desc: '3 tebasan cepat masing-masing 85% ATK.', spec: { atkMult: 0.85, hits: 3 } },
            { id: 'S24', code: 'S24', tierCode: 't3', tier: 'Tier III', skillKind: 'Aktif', type: 'Aktif', effectKind: 'dmg_phys', mp: 30, cdSec: 7, price: 1850, name: 'Tombak Penghancur Zirah', meta: 'Aktif • 30 MP • CD 7s', desc: '210% ATK dan mengabaikan 35% DEF target.', spec: { atkMult: 2.10, defPenPct: 0.35 } },
            { id: 'S25', code: 'S25', tierCode: 't3', tier: 'Tier III', skillKind: 'Aktif', type: 'Aktif', effectKind: 'dmg_phys', mp: 35, cdSec: 8, price: 1900, name: 'Ledakan Magma', meta: 'Aktif • 35 MP • CD 8s', desc: '235% ATK disertai luka bakar selama 3 detik.', spec: { atkMult: 2.35, burnTurns: 2, burnPower: 0.30 } },
            { id: 'S26', code: 'S26', tierCode: 't3', tier: 'Tier III', skillKind: 'Buff', type: 'Aktif', effectKind: 'buff', mp: 30, cdSec: 14, price: 1800, name: 'Benteng Besi Mutlak', meta: 'Buff • 30 MP • CD 14s', desc: 'Mengurangi 35% damage masuk selama 8 detik.', spec: { buffTurns: 3, dmgReductionPct: 0.35 } },
            { id: 'S27', code: 'S27', tierCode: 't3', tier: 'Tier III', skillKind: 'Aktif', type: 'Aktif', effectKind: 'dmg_phys', mp: 28, cdSec: 8, price: 1950, name: 'Hisapan Darah Malam', meta: 'Aktif • 28 MP • CD 8s', desc: '185% ATK dan menyembuhkan 40% dari damage.', spec: { atkMult: 1.85, skillLifesteal: 0.40 } },
            { id: 'S28', code: 'S28', tierCode: 't3', tier: 'Tier III', skillKind: 'Buff', type: 'Aktif', effectKind: 'buff', mp: 28, cdSec: 13, price: 1880, name: 'Langkah Bayangan', meta: 'Buff • 28 MP • CD 13s', desc: '+30% AGI dan +20% Evasion selama 9 detik.', spec: { buffTurns: 3, statMultMap: { agi: 0.30 }, evasionBonus: 20 } },
            { id: 'S29', code: 'S29', tierCode: 't3', tier: 'Tier III', skillKind: 'Heal', type: 'Aktif', effectKind: 'heal', mp: 38, cdSec: 14, price: 2000, name: 'Cahaya Pemurni', meta: 'Heal • 38 MP • CD 14s', desc: 'Pulihkan 35% HP dan hapus debuff aktif.', spec: { healPct: 0.35, cleanseAll: true } },
            { id: 'S30', code: 'S30', tierCode: 't3', tier: 'Tier III', skillKind: 'Pasif', type: 'Pasif', mp: 0, cdSec: 0, price: 2200, name: 'Penguasaan Senjata', meta: 'Pasif • Permanen', desc: 'Meningkatkan +14% ATK dan +10% Crit DMG.', spec: { statMultMap: { atk: 0.14 }, critDmgBonus: 0.10 } },
            { id: 'S31', code: 'S31', tierCode: 't3', tier: 'Tier III', skillKind: 'Pasif', type: 'Pasif', mp: 0, cdSec: 0, price: 2150, name: 'Aliran Mana Deras', meta: 'Pasif • Permanen', desc: 'Menambah +18% Max MP dan +0.3 MP/detik.', spec: { maxMpMultBonus: 0.18, mpRegenPerSec: 0.30 } },
            { id: 'S32', code: 'S32', tierCode: 't3', tier: 'Tier III', skillKind: 'Pasif', type: 'Pasif', mp: 0, cdSec: 0, price: 2300, name: 'Penakluk Menara', meta: 'Pasif • Permanen', desc: 'Bonus +12% total damage saat bertarung di Menara.', spec: { towerDmgBonus: 0.12 } },
            // TIER IV (S33 - S42)
            { id: 'S33', code: 'S33', tierCode: 't4', tier: 'Tier IV', skillKind: 'Aktif', type: 'Aktif', effectKind: 'dmg_phys', mp: 46, cdSec: 8, price: 3700, name: 'Tebasan Bulan Sabit', meta: 'Aktif • 46 MP • CD 8s', desc: '290% ATK dengan jaminan serangan kritis.', spec: { atkMult: 2.90, guaranteedCrit: true } },
            { id: 'S34', code: 'S34', tierCode: 't4', tier: 'Tier IV', skillKind: 'Aktif', type: 'Aktif', effectKind: 'dmg_phys', mp: 52, cdSec: 10, price: 3950, name: 'Meteor Jatuh', meta: 'Aktif • 52 MP • CD 10s', desc: '330% ATK dahsyat dan stun musuh 1.5 detik.', spec: { atkMult: 3.30, stunTurns: 1 } },
            { id: 'S35', code: 'S35', tierCode: 't4', tier: 'Tier IV', skillKind: 'Buff', type: 'Aktif', effectKind: 'buff', mp: 45, cdSec: 16, price: 4100, name: 'Amukan Raja Iblis', meta: 'Buff • 45 MP • CD 16s', desc: '+35% ATK dan +25% Atk Speed selama 10 detik.', spec: { buffTurns: 3, statMultMap: { atk: 0.35 }, doubleHitChance: 0.25 } },
            { id: 'S36', code: 'S36', tierCode: 't4', tier: 'Tier IV', skillKind: 'Buff', type: 'Aktif', effectKind: 'buff', mp: 48, cdSec: 18, price: 4000, name: 'Perisai Suci Malaikat', meta: 'Buff • 48 MP • CD 18s', desc: 'Menyerap damage setara 45% Max HP selama 10 detik.', spec: { buffTurns: 3, shieldMaxHpPct: 0.45 } },
            { id: 'S37', code: 'S37', tierCode: 't4', tier: 'Tier IV', skillKind: 'Aktif', type: 'Aktif', effectKind: 'dmg_phys', mp: 44, cdSec: 9, price: 4200, name: 'Eksekusi Bayangan', meta: 'Aktif • 44 MP • CD 9s', desc: '260% ATK, menjadi 390% ATK jika HP musuh < 35%.', spec: { atkMult: 2.60, executeThreshold: 0.35, executeAtkMult: 3.90 } },
            { id: 'S38', code: 'S38', tierCode: 't4', tier: 'Tier IV', skillKind: 'Heal', type: 'Aktif', effectKind: 'heal', mp: 55, cdSec: 18, price: 4150, name: 'Regenerasi Phoenix', meta: 'Heal • 55 MP • CD 18s', desc: 'Pulihkan 50% HP instan + 5% HP/detik selama 4 detik.', spec: { healPct: 0.50, hotTurns: 4, hotPct: 0.05 } },
            { id: 'S39', code: 'S39', tierCode: 't4', tier: 'Tier IV', skillKind: 'Aktif', type: 'Aktif', effectKind: 'dmg_phys', mp: 48, cdSec: 9, price: 3900, name: 'Rantai Petir Langit', meta: 'Aktif • 48 MP • CD 9s', desc: '4 sambaran beruntun masing-masing 80% ATK.', spec: { atkMult: 0.80, hits: 4 } },
            { id: 'S40', code: 'S40', tierCode: 't4', tier: 'Tier IV', skillKind: 'Pasif', type: 'Pasif', mp: 0, cdSec: 0, price: 4300, name: 'Jiwa Tak Tergoyahkan', meta: 'Pasif • Permanen', desc: 'Menambah +20% DEF dan +20% Max HP permanen.', spec: { statMultMap: { def: 0.20 }, maxHpMultBonus: 0.20 } },
            { id: 'S41', code: 'S41', tierCode: 't4', tier: 'Tier IV', skillKind: 'Pasif', type: 'Pasif', mp: 0, cdSec: 0, price: 4400, name: 'Keahlian Kronos', meta: 'Pasif • Permanen', desc: 'Mengurangi cooldown semua skill sebesar 12%.', spec: { cdrPct: 0.12 } },
            { id: 'S42', code: 'S42', tierCode: 't4', tier: 'Tier IV', skillKind: 'Pasif', type: 'Pasif', mp: 0, cdSec: 0, price: 4350, name: 'Insting Pembunuh Boss', meta: 'Pasif • Permanen', desc: 'Meningkatkan +20% damage terhadap Boss.', spec: { bossDmgBonus: 0.20 } },
            // TIER V (S43 - S52)
            { id: 'S43', code: 'S43', tierCode: 't5', tier: 'Tier V', skillKind: 'Aktif', type: 'Aktif', effectKind: 'dmg_phys', mp: 68, cdSec: 11, price: 6500, name: 'Penghakiman Surya', meta: 'Aktif • 68 MP • CD 11s', desc: 'Ledakan cahaya 420% ATK yang menembus 50% DEF.', spec: { atkMult: 4.20, defPenPct: 0.50 } },
            { id: 'S44', code: 'S44', tierCode: 't5', tier: 'Tier V', skillKind: 'Aktif', type: 'Aktif', effectKind: 'dmg_phys', mp: 65, cdSec: 10, price: 6600, name: 'Tebasan Dimensi Nol', meta: 'Aktif • 65 MP • CD 10s', desc: '5 tebasan kilat masing-masing 90% ATK.', spec: { atkMult: 0.90, hits: 5 } },
            { id: 'S45', code: 'S45', tierCode: 't5', tier: 'Tier V', skillKind: 'Buff', type: 'Aktif', effectKind: 'buff', mp: 70, cdSec: 20, price: 7000, name: 'Avatar Dewa Perang', meta: 'Buff • 70 MP • CD 20s', desc: '+45% ATK, +30% DEF, dan +20% Crit Rate selama 12 detik.', spec: { buffTurns: 4, statMultMap: { atk: 0.45, def: 0.30 }, critRateBonus: 20 } },
            { id: 'S46', code: 'S46', tierCode: 't5', tier: 'Tier V', skillKind: 'Heal', type: 'Aktif', effectKind: 'heal', mp: 75, cdSec: 22, price: 6800, name: 'Keabadian Jiwa ALTA', meta: 'Heal • 75 MP • CD 22s', desc: 'Memulihkan 75% HP dan kebal damage selama 2.5 detik.', spec: { healPct: 0.75, invulnTurns: 1 } },
            { id: 'S47', code: 'S47', tierCode: 't5', tier: 'Tier V', skillKind: 'Aktif', type: 'Aktif', effectKind: 'dmg_phys', mp: 72, cdSec: 12, price: 6750, name: 'Napas Naga Primordial', meta: 'Aktif • 72 MP • CD 12s', desc: '450% ATK elemen murni dengan efek bakar besar.', spec: { atkMult: 4.50, burnTurns: 3, burnPower: 0.45 } },
            { id: 'S48', code: 'S48', tierCode: 't5', tier: 'Tier V', skillKind: 'Buff', type: 'Aktif', effectKind: 'buff', mp: 60, cdSec: 18, price: 6900, name: 'Distorsi Ruang & Waktu', meta: 'Buff • 60 MP • CD 18s', desc: 'Mereset cooldown skill lain dan +35% AGI selama 10 detik.', spec: { buffTurns: 3, statMultMap: { agi: 0.35 }, resetOtherCds: true } },
            { id: 'S49', code: 'S49', tierCode: 't5', tier: 'Tier V', skillKind: 'Aktif', type: 'Aktif', effectKind: 'dmg_phys', mp: 80, cdSec: 14, price: 7200, name: 'Hukuman Langit Terakhir', meta: 'Aktif • 80 MP • CD 14s', desc: 'Serangan pemungkas sebesar 500% ATK.', spec: { atkMult: 5.00 } },
            { id: 'S50', code: 'S50', tierCode: 't5', tier: 'Tier V', skillKind: 'Pasif', type: 'Pasif', mp: 0, cdSec: 0, price: 7400, name: 'Otoritas Kaisar Emas', meta: 'Pasif • Permanen', desc: '+22% ATK, +25% Gold Drop, dan +20% EXP permanen.', spec: { statMultMap: { atk: 0.22 }, goldMultBonus: 0.25, expMultBonus: 0.20 } },
            { id: 'S51', code: 'S51', tierCode: 't5', tier: 'Tier V', skillKind: 'Pasif', type: 'Pasif', mp: 0, cdSec: 0, price: 7100, name: 'Inti Keabadian', meta: 'Pasif • Permanen', desc: '+30% Max HP, +25% Max MP, dan +5% Lifesteal.', spec: { maxHpMultBonus: 0.30, maxMpMultBonus: 0.25, lifestealPct: 0.05 } },
            { id: 'S52', code: 'S52', tierCode: 't5', tier: 'Tier V', skillKind: 'Pasif', type: 'Pasif', mp: 0, cdSec: 0, price: 7600, name: 'Warisan Pendiri ALTA', meta: 'Pasif • Permanen', desc: '+18% All Stats dan -15% Cooldown seluruh skill.', spec: { statMultAll: 0.18, cdrPct: 0.15 } }
        ]);
        let SKILL_CATALOG = BASE_SKILL_CATALOG.map(x => JSON.parse(JSON.stringify(x)));
        function hasCatalogSkill(char, k) {
            if (!char || !Array.isArray(char.skills) || !k) return false;
            return char.skills.some(x => {
                if (x.catalogId && k.id) return x.catalogId === k.id;
                if (k.tierCode) return x.tierCode === k.tierCode && (x.name === k.name || String(x.name || '').replace(/\bATLA\b/g, 'ALTA') === k.name);
                return !x.tierCode && x.name === k.name;
            });
        }
        // SENJATA & ARTEFAK: 1 slot Senjata + 1 slot Artefak, bonus stat aktif selama dipasang
        const BASE_ITEM_CATALOG = Object.freeze([
            { id: 'w1', slot: 'weapon', name: 'Pedang Besi Alta', stats: { atk: 8 }, price: 600, desc: 'Pedang tempaan standar prajurit' },
            { id: 'w2', slot: 'weapon', name: 'Tongkat Kristal Mana', stats: { int: 10 }, price: 600, desc: 'Kristal pengikat aliran mana' },
            { id: 'w3', slot: 'weapon', name: 'Bilah Penjaga Naga', stats: { atk: 20, agi: 5 }, price: 2500, desc: 'Ditempa dari sisik naga muda' },
            { id: 'w4', slot: 'weapon', name: 'Tongkat Arcane Agung', stats: { int: 22, vit: 5 }, price: 2500, desc: 'Peninggalan penyihir istana' },
            { id: 'w5', slot: 'weapon', tier: 'Puncak', name: 'Pedang Kaisar Matahari', stats: { atk: 45, agi: 12 }, price: 7500, desc: 'Senjata Tier Puncak bermandi bara surya' },
            { id: 'w6', slot: 'weapon', tier: 'Puncak', name: 'Tongkat Kosmos Alta', stats: { int: 48, vit: 15 }, price: 7800, desc: 'Tongkat Tier Puncak pengikat gugus mana' },
            { id: 'a1', slot: 'artifact', name: 'Jimat Perisai Tua', stats: { def: 8 }, price: 600, desc: 'Jimat pelindung penjelajah lama' },
            { id: 'a2', slot: 'artifact', name: 'Cincin Napas Oksigen', stats: { vit: 8, int: 4 }, price: 700, desc: 'Menstabilkan napas & mana' },
            { id: 'a3', slot: 'artifact', name: 'Anting Angin Cepat', stats: { agi: 12 }, price: 900, desc: 'Meringankan langkah pemakainya' },
            { id: 'a4', slot: 'artifact', name: 'Liontin Keberuntungan', stats: { luk: 15 }, price: 900, desc: 'Menarik keberuntungan di medan tempur' },
            { id: 'a5', slot: 'artifact', tier: 'Puncak', name: 'Perisai Aegis Abadi', stats: { def: 35, vit: 20 }, price: 7200, desc: 'Artefak Tier Puncak pertahanan absolut' },
            { id: 'a6', slot: 'artifact', tier: 'Puncak', name: 'Mahkota Roh Oksigen', stats: { int: 25, luk: 20 }, price: 7400, desc: 'Artefak Tier Puncak pemurni napas & takdir' },
            // 50 ARTEFAK BARU v12.7 (#A01 - #A50, Tier I - Tier V)
            // Tier I (A01 - A10)
            { id: 'A01', code: 'A01', slot: 'artifact', tierCode: 't1', tier: 'Tier I', name: 'Cincin Besi Pemula', statLabel: '+6 ATK', stats: { atk: 6 }, price: 180, desc: 'Menambah daya serang dasar karakter.' },
            { id: 'A02', code: 'A02', slot: 'artifact', tierCode: 't1', tier: 'Tier I', name: 'Jimat Kulit Serigala', statLabel: '+5 DEF, +30 HP', stats: { def: 5 }, bonus: { maxHpFlat: 30 }, price: 200, desc: 'Memberi perlindungan fisik awal saat menjelajah.' },
            { id: 'A03', code: 'A03', slot: 'artifact', tierCode: 't1', tier: 'Tier I', name: 'Liontin Embun Pagi', statLabel: '+25 MP, +0.1/s MP Reg', stats: {}, bonus: { maxMpFlat: 25, mpRegenPerSec: 0.1 }, price: 220, desc: 'Mempercepat pemulihan mana ringan.' },
            { id: 'A04', code: 'A04', slot: 'artifact', tierCode: 't1', tier: 'Tier I', name: 'Batu Asah Kuno', statLabel: '+4% Crit Rate', stats: {}, bonus: { critRateBonus: 4 }, price: 250, desc: 'Meningkatkan ketajaman serangan kritis.' },
            { id: 'A05', code: 'A05', slot: 'artifact', tierCode: 't1', tier: 'Tier I', name: 'Gelang Akar Tua', statLabel: '+60 HP', stats: {}, bonus: { maxHpFlat: 60 }, price: 210, desc: 'Menambah kapasitas darah maksimal.' },
            { id: 'A06', code: 'A06', slot: 'artifact', tierCode: 't1', tier: 'Tier I', name: 'Sepatu Kulit Ringan', statLabel: '+5 AGI', stats: { agi: 5 }, price: 240, desc: 'Meningkatkan kelincahan dan kecepatan gerak.' },
            { id: 'A07', code: 'A07', slot: 'artifact', tierCode: 't1', tier: 'Tier I', name: 'Koin Keberuntungan', statLabel: '+5% Gold Drop', stats: {}, bonus: { goldMultBonus: 0.05 }, price: 300, desc: 'Menambah perolehan Gold dari monster.' },
            { id: 'A08', code: 'A08', slot: 'artifact', tierCode: 't1', tier: 'Tier I', name: 'Lentera Redup', statLabel: '+5% EXP', stats: {}, bonus: { expMultBonus: 0.05 }, price: 320, desc: 'Membantu penyerapan pengalaman tempur.' },
            { id: 'A09', code: 'A09', slot: 'artifact', tierCode: 't1', tier: 'Tier I', name: 'Perisai Kayu Ek', statLabel: '+8 DEF', stats: { def: 8 }, price: 230, desc: 'Mengurangi kerusakan serangan jarak dekat.' },
            { id: 'A10', code: 'A10', slot: 'artifact', tierCode: 't1', tier: 'Tier I', name: 'Buku Catatan Petualang', statLabel: '+3 All Stats', stats: { atk: 3, def: 3, agi: 3, int: 3, vit: 3, luk: 3 }, price: 350, desc: 'Memberi peningkatan seimbang pada semua atribut.' },
            // Tier II (A11 - A20)
            { id: 'A11', code: 'A11', slot: 'artifact', tierCode: 't2', tier: 'Tier II', name: 'Taring Ganas Rimba', statLabel: '+14 ATK, +3% Crit', stats: { atk: 14 }, bonus: { critRateBonus: 3 }, price: 650, desc: 'Serangan lebih agresif terhadap monster elite.' },
            { id: 'A12', code: 'A12', slot: 'artifact', tierCode: 't2', tier: 'Tier II', name: 'Zirah Rantai Baja', statLabel: '+15 DEF, +90 HP', stats: { def: 15 }, bonus: { maxHpFlat: 90 }, price: 680, desc: 'Pertahanan kokoh untuk lantai Menara menengah.' },
            { id: 'A13', code: 'A13', slot: 'artifact', tierCode: 't2', tier: 'Tier II', name: 'Kristal Mana Biru', statLabel: '+70 MP, +0.25/s MP Reg', stats: {}, bonus: { maxMpFlat: 70, mpRegenPerSec: 0.25 }, price: 720, desc: 'Menjaga ketersediaan MP untuk rotasi skill.' },
            { id: 'A14', code: 'A14', slot: 'artifact', tierCode: 't2', tier: 'Tier II', name: 'Sarung Tangan Bayangan', statLabel: '+12 AGI, +6% Crit Rate', stats: { agi: 12 }, bonus: { critRateBonus: 6 }, price: 780, desc: 'Mempercepat tempo serangan berturut-turut.' },
            { id: 'A15', code: 'A15', slot: 'artifact', tierCode: 't2', tier: 'Tier II', name: 'Kalung Darah Rubah', statLabel: '+160 HP, +2% Lifesteal', stats: {}, bonus: { maxHpFlat: 160, lifestealPct: 0.02 }, price: 850, desc: 'Memulihkan sedikit HP setiap kali menyerang.' },
            { id: 'A16', code: 'A16', slot: 'artifact', tierCode: 't2', tier: 'Tier II', name: 'Cincin Api Bara', statLabel: '+18 ATK', stats: { atk: 18 }, price: 750, desc: 'Membakar target dengan tambahan daya pukul.' },
            { id: 'A17', code: 'A17', slot: 'artifact', tierCode: 't2', tier: 'Tier II', name: 'Jubah Angin Lembah', statLabel: '+14 AGI, +8% Evasion', stats: { agi: 14 }, bonus: { evasionBonus: 8 }, price: 800, desc: 'Meningkatkan peluang menghindar dari serangan.' },
            { id: 'A18', code: 'A18', slot: 'artifact', tierCode: 't2', tier: 'Tier II', name: 'Kompas Pemburu Harta', statLabel: '+12% Gold Drop', stats: {}, bonus: { goldMultBonus: 0.12 }, price: 900, desc: 'Memperbesar hasil jarahan emas setiap pertarungan.' },
            { id: 'A19', code: 'A19', slot: 'artifact', tierCode: 't2', tier: 'Tier II', name: 'Gulungan Latihan Tempur', statLabel: '+10% EXP', stats: {}, bonus: { expMultBonus: 0.10 }, price: 920, desc: 'Mempercepat kenaikan level karakter.' },
            { id: 'A20', code: 'A20', slot: 'artifact', tierCode: 't2', tier: 'Tier II', name: 'Medali Penjaga Gerbang', statLabel: '+12 DEF, +12 ATK', stats: { def: 12, atk: 12 }, price: 880, desc: 'Keseimbangan serangan dan pertahanan garis depan.' },
            // Tier III (A21 - A30)
            { id: 'A21', code: 'A21', slot: 'artifact', tierCode: 't3', tier: 'Tier III', name: 'Belati Racun Viper', statLabel: '+26 ATK, +15% Crit DMG', stats: { atk: 26 }, bonus: { critDmgBonus: 0.15 }, price: 1650, desc: 'Memperparah kerusakan serangan kritis.' },
            { id: 'A22', code: 'A22', slot: 'artifact', tierCode: 't3', tier: 'Tier III', name: 'Perisai Kristal Es', statLabel: '+26 DEF, +180 HP', stats: { def: 26 }, bonus: { maxHpFlat: 180 }, price: 1700, desc: 'Membekukan momentum serangan musuh.' },
            { id: 'A23', code: 'A23', slot: 'artifact', tierCode: 't3', tier: 'Tier III', name: 'Mahkota Sihir Bulan', statLabel: '+140 MP, +12% Skill DMG', stats: {}, bonus: { maxMpFlat: 140, skillDmgBonus: 0.12 }, price: 1850, desc: 'Memperkuat seluruh damage berbasis skill.' },
            { id: 'A24', code: 'A24', slot: 'artifact', tierCode: 't3', tier: 'Tier III', name: 'Sepatu Kilat Badai', statLabel: '+24 AGI, +10% Atk Speed', stats: { agi: 24 }, bonus: { doubleHitChance: 0.10 }, price: 1900, desc: 'Menambah kecepatan serang secara signifikan.' },
            { id: 'A25', code: 'A25', slot: 'artifact', tierCode: 't3', tier: 'Tier III', name: 'Jantung Golem Batu', statLabel: '+350 HP, +18 DEF', stats: { def: 18 }, bonus: { maxHpFlat: 350 }, price: 1950, desc: 'Daya tahan ekstra tinggi menghadapi boss.' },
            { id: 'A26', code: 'A26', slot: 'artifact', tierCode: 't3', tier: 'Tier III', name: 'Cincin Vampir Kuno', statLabel: '+20 ATK, +5% Lifesteal', stats: { atk: 20 }, bonus: { lifestealPct: 0.05 }, price: 2100, desc: 'Menyerap energi kehidupan dari setiap tebasan.' },
            { id: 'A27', code: 'A27', slot: 'artifact', tierCode: 't3', tier: 'Tier III', name: 'Mata Elang Astral', statLabel: '+12% Crit Rate, +20% Crit DMG', stats: {}, bonus: { critRateBonus: 12, critDmgBonus: 0.20 }, price: 2200, desc: 'Fokus penuh pada ledakan serangan kritis.' },
            { id: 'A28', code: 'A28', slot: 'artifact', tierCode: 't3', tier: 'Tier III', name: 'Piala Kemakmuran', statLabel: '+20% Gold Drop, +8 All Stats', stats: { atk: 8, def: 8, agi: 8, int: 8, vit: 8, luk: 8 }, bonus: { goldMultBonus: 0.20 }, price: 2300, desc: 'Artefak ekonomi favorit untuk farming panjang.' },
            { id: 'A29', code: 'A29', slot: 'artifact', tierCode: 't3', tier: 'Tier III', name: 'Kitab Kebijaksanaan', statLabel: '+18% EXP, +100 MP', stats: {}, bonus: { expMultBonus: 0.18, maxMpFlat: 100 }, price: 2250, desc: 'Mempercepat progres level dan kapasitas energi.' },
            { id: 'A30', code: 'A30', slot: 'artifact', tierCode: 't3', tier: 'Tier III', name: 'Segel Ksatria Menara', statLabel: '+15% DMG vs Boss', stats: {}, bonus: { bossDmgBonus: 0.15 }, price: 2400, desc: 'Memberi bonus kerusakan khusus melawan Boss.' },
            // Tier IV (A31 - A40)
            { id: 'A31', code: 'A31', slot: 'artifact', tierCode: 't4', tier: 'Tier IV', name: 'Pedang Jiwa Terkutuk', statLabel: '+36 ATK, +25% Crit DMG', stats: { atk: 36 }, bonus: { critDmgBonus: 0.25, defPctPenalty: 0.05 }, price: 3600, desc: 'Mengorbankan 5% DEF demi kekuatan serangan tinggi.' },
            { id: 'A32', code: 'A32', slot: 'artifact', tierCode: 't4', tier: 'Tier IV', name: 'Baju Zirah Naga Hitam', statLabel: '+34 DEF, +420 HP', stats: { def: 34 }, bonus: { maxHpFlat: 420 }, price: 3750, desc: 'Sisik naga yang meredam serangan mematikan.' },
            { id: 'A33', code: 'A33', slot: 'artifact', tierCode: 't4', tier: 'Tier IV', name: 'Orb Samudra Tak Terbatas', statLabel: '+240 MP, -15% Cooldown', stats: {}, bonus: { maxMpFlat: 240, cdrPct: 0.15 }, price: 3900, desc: 'Mempercepat waktu pemulihan semua skill aktif.' },
            { id: 'A34', code: 'A34', slot: 'artifact', tierCode: 't4', tier: 'Tier IV', name: 'Sayap Phoenix Merah', statLabel: '+32 AGI, +1x Revive (20% HP)', stats: { agi: 32 }, bonus: { reviveOncePct: 0.20 }, price: 4200, desc: 'Bangkit kembali sekali saat tumbang di pertarungan.' },
            { id: 'A35', code: 'A35', slot: 'artifact', tierCode: 't4', tier: 'Tier IV', name: 'Cincin Penguasa Bayangan', statLabel: '+30 ATK, +15% Double Strike', stats: { atk: 30 }, bonus: { doubleHitChance: 0.15 }, price: 4000, desc: 'Peluang melancarkan serangan ganda otomatis.' },
            { id: 'A36', code: 'A36', slot: 'artifact', tierCode: 't4', tier: 'Tier IV', name: 'Totem Keabadian', statLabel: '+550 HP, +1.5% HP Regen/s', stats: {}, bonus: { maxHpFlat: 550, hpRegenPctPerSec: 0.015 }, price: 3850, desc: 'Regenerasi darah terus-menerus selama bertarung.' },
            { id: 'A37', code: 'A37', slot: 'artifact', tierCode: 't4', tier: 'Tier IV', name: 'Mahkota Raja Emas', statLabel: '+30% Gold Drop, +15 All Stats', stats: { atk: 15, def: 15, agi: 15, int: 15, vit: 15, luk: 15 }, bonus: { goldMultBonus: 0.30 }, price: 4300, desc: 'Meningkatkan kekayaan dan seluruh atribut dasar.' },
            { id: 'A38', code: 'A38', slot: 'artifact', tierCode: 't4', tier: 'Tier IV', name: 'Lentera Jiwa Kuno', statLabel: '+28% EXP, +18% Skill DMG', stats: {}, bonus: { expMultBonus: 0.28, skillDmgBonus: 0.18 }, price: 4100, desc: 'Menyerap esensi musuh untuk pertumbuhan cepat.' },
            { id: 'A39', code: 'A39', slot: 'artifact', tierCode: 't4', tier: 'Tier IV', name: 'Perisai Pantulan Cahaya', statLabel: '+30 DEF, +15% Thorns DMG', stats: { def: 30 }, bonus: { reflectPct: 0.15 }, price: 3800, desc: 'Memantulkan sebagian kerusakan kembali ke penyerang.' },
            { id: 'A40', code: 'A40', slot: 'artifact', tierCode: 't4', tier: 'Tier IV', name: 'Cawan Darah Abyss', statLabel: '+28 ATK, +8% Lifesteal', stats: { atk: 28 }, bonus: { lifestealPct: 0.08 }, price: 4150, desc: 'Pemulihan HP agresif untuk pertarungan bertahan.' },
            // Tier V (A41 - A50)
            { id: 'A41', code: 'A41', slot: 'artifact', tierCode: 't5', tier: 'Tier V', name: 'Pedang Kaisar Matahari', statLabel: '+45 ATK, +35% Crit DMG', stats: { atk: 45 }, bonus: { critDmgBonus: 0.35 }, price: 6500, desc: 'Senjata legendaris dengan pancaran api surya.' },
            { id: 'A42', code: 'A42', slot: 'artifact', tierCode: 't5', tier: 'Tier V', name: 'Perisai Aegis Abadi', statLabel: '+35 DEF, +650 HP', stats: { def: 35 }, bonus: { maxHpFlat: 650 }, price: 5800, desc: 'Benteng absolut yang menahan gempuran terberat.' },
            { id: 'A43', code: 'A43', slot: 'artifact', tierCode: 't5', tier: 'Tier V', name: 'Jantung Dunia ALTA', statLabel: '+28 All Stats, +400 HP', stats: { atk: 28, def: 28, agi: 28, int: 28, vit: 28, luk: 28 }, bonus: { maxHpFlat: 400 }, price: 6800, desc: 'Inti energi murni yang membangkitkan potensi penuh.' },
            { id: 'A44', code: 'A44', slot: 'artifact', tierCode: 't5', tier: 'Tier V', name: 'Mahkota Dewa Perang', statLabel: '+42 ATK, +18% Crit Rate', stats: { atk: 42 }, bonus: { critRateBonus: 18 }, price: 6400, desc: 'Dominasi penuh di medan pertempuran Menara.' },
            { id: 'A45', code: 'A45', slot: 'artifact', tierCode: 't5', tier: 'Tier V', name: 'Cincin Waktu Kronos', statLabel: '-25% Cooldown, +35 AGI', stats: { agi: 35 }, bonus: { cdrPct: 0.25 }, price: 6600, desc: 'Memanipulasi alur waktu demi rotasi skill tanpa jeda.' },
            { id: 'A46', code: 'A46', slot: 'artifact', tierCode: 't5', tier: 'Tier V', name: 'Jubah Astral Tanpa Batas', statLabel: '+32 DEF, +20% Evasion, +300 MP', stats: { def: 32 }, bonus: { evasionBonus: 20, maxMpFlat: 300 }, price: 6100, desc: 'Menyatukan pertahanan fisik dan kelincahan dimensi.' },
            { id: 'A47', code: 'A47', slot: 'artifact', tierCode: 't5', tier: 'Tier V', name: 'Singgasana Emas Abadi', statLabel: '+45% Gold Drop, +35% EXP', stats: {}, bonus: { goldMultBonus: 0.45, expMultBonus: 0.35 }, price: 7000, desc: 'Artefak puncak untuk efisiensi progres dan kekayaan.' },
            { id: 'A48', code: 'A48', slot: 'artifact', tierCode: 't5', tier: 'Tier V', name: 'Taring Naga Primordial', statLabel: '+40 ATK, +25% Armor Pierce', stats: { atk: 40 }, bonus: { defPenPct: 0.25 }, price: 6550, desc: 'Menembus pertahanan musuh berlapis baja sekalipun.' },
            { id: 'A49', code: 'A49', slot: 'artifact', tierCode: 't5', tier: 'Tier V', name: 'Cawan Keabadian Surga', statLabel: '+800 HP, +10% Lifesteal', stats: {}, bonus: { maxHpFlat: 800, lifestealPct: 0.10 }, price: 6300, desc: 'Menjaga karakter tetap hidup di tengah badai serangan.' },
            { id: 'A50', code: 'A50', slot: 'artifact', tierCode: 't5', tier: 'Tier V', name: 'Relik Jiwa ALTA', statLabel: '+35 All Stats, +25% Boss DMG', stats: { atk: 35, def: 35, agi: 35, int: 35, vit: 35, luk: 35 }, bonus: { bossDmgBonus: 0.25 }, price: 7500, desc: 'Artefak tertinggi peninggalan pendiri dunia ALTA.' }
        ]);
        let ITEM_CATALOG = BASE_ITEM_CATALOG.map(x => JSON.parse(JSON.stringify(x)));
        function formatItemStatsSummary(it) {
            if (!it) return '';
            if (it.statLabel) return it.statLabel;
            const parts = [];
            const keys = Object.keys(it.stats || {});
            keys.forEach(k => { parts.push(`+${it.stats[k]} ${k.toUpperCase()}`); });
            if (it.bonus && typeof it.bonus === 'object') {
                if (it.bonus.maxHpFlat) parts.push(`+${it.bonus.maxHpFlat} HP`);
                if (it.bonus.maxMpFlat) parts.push(`+${it.bonus.maxMpFlat} MP`);
                if (it.bonus.critRateBonus) parts.push(`+${it.bonus.critRateBonus}% Crit`);
                if (it.bonus.critDmgBonus) parts.push(`+${Math.round(it.bonus.critDmgBonus * 100)}% Crit DMG`);
                if (it.bonus.evasionBonus) parts.push(`+${it.bonus.evasionBonus}% Evasion`);
                if (it.bonus.goldMultBonus) parts.push(`+${Math.round(it.bonus.goldMultBonus * 100)}% Gold`);
                if (it.bonus.expMultBonus) parts.push(`+${Math.round(it.bonus.expMultBonus * 100)}% EXP`);
                if (it.bonus.lifestealPct) parts.push(`+${Math.round(it.bonus.lifestealPct * 100)}% Lifesteal`);
                if (it.bonus.cdrPct) parts.push(`-${Math.round(it.bonus.cdrPct * 100)}% CD`);
            }
            return parts.join(', ');
        }
        const UNIQUE_AFFIXES = [
            { id: 'iron_skin', name: 'Kulit Baja', desc: 'Damage fisik masuk -20% (serangan sihir tetap 100%)' },
            { id: 'mana_drain', name: 'Penyerap Mana', desc: 'Setiap serangan yang mengenai target menguras -3 MP' },
            { id: 'wild_regen', name: 'Regenerasi Liar', desc: 'Pulih 5% HP maks di akhir giliran (mati saat Terbakar / Retak Elemen)' }
        ];
        const SPARRING_OPPONENTS = [
            { id: 'alden',   name: 'Alden',   job: 'Hero',       level: 42, element: 'Cahaya', title: 'Pedang Fajar Alta',    rewardGold: 450, rewardItems: { hp: 2, mp: 1 }, desc: 'Pemegang Job Tunggal Hero — ahli elemen Cahaya.' },
            { id: 'selene',  name: 'Selene',  job: 'Saint',      level: 39, element: 'Air',    title: 'Perawan Suci Katedral', rewardGold: 400, rewardItems: { hp: 1, mp: 2 }, desc: 'Pemegang Job Tunggal Saint — pertahanan & pemulihan tinggi.' },
            { id: 'malakor', name: 'Malakor', job: 'Raja Iblis', level: 48, element: 'Gelap',  title: 'Penguasa Kastil Abyss', rewardGold: 600, rewardItems: { elixir: 1 },    desc: 'Pemegang Job Tunggal Raja Iblis — serangan Gelap destruktif.' },
            { id: 'mirror',  name: 'Cermin Bayangan', job: 'Mirror', level: 0, element: 'Gelap', title: 'Refleksi Sempurna ALTA', rewardGold: 500, rewardItems: { elixir: 1 }, isMirror: true, desc: 'Duplikat penuh Level, Job, Elemen, Gear, Fusi, Mutasi Aether, & Skill Combo milikmu sendiri.' }
        ];

        // ALTA v13.0: HUKUM 8 ELEMEN, ANOMALI LANTAI, MUTASI AETHER, PASAR GELAP & WARISAN
        function normalizeElementName(el) {
            if (el === 'Bayangan') return 'Gelap';
            return (ELEMENT_ORDER.includes(el) && ELEMENTS[el]) ? el : 'Api';
        }
        function inferElementFromText(text, fallback = null) {
            const t = String(text || '').toLowerCase();
            if (/(\bapi\b|bara|magma|phoenix|surya|matahari|ignis|lava)/.test(t)) return 'Api';
            if (/(\bair\b|samudra|embun|ocean|hujan|pasang)/.test(t)) return 'Air';
            if (/(tanah|batu|granit|golem|akar|kayu|baja|besi|perisai)/.test(t)) return 'Tanah';
            if (/(angin|badai|topan|zephyr|sayap|langkah|harpy)/.test(t)) return 'Angin';
            if (/(petir|sengatan|statis|halilintar|kilat)/.test(t)) return 'Petir';
            if (/(\bes\b|beku|salju|gletser|kristal)/.test(t)) return 'Es';
            if (/(cahaya|suci|malaikat|ilahi|surga|penghakiman|fajar|seraph)/.test(t)) return 'Cahaya';
            if (/(gelap|bayangan|abyss|iblis|terkutuk|malam|racun|viper|gerhana|dimensi|kelam)/.test(t)) return 'Gelap';
            return fallback;
        }
        function getItemElement(item) {
            if (!item) return 'Tanah';
            if (item.element) return normalizeElementName(item.element);
            const inferred = inferElementFromText(`${item.name || ''} ${item.desc || ''}`, null);
            if (inferred) return inferred;
            const hex = crc32(String(item.id || item.name || 'alta'));
            const idx = parseInt(hex.slice(0, 4), 16) % ELEMENT_ORDER.length;
            return ELEMENT_ORDER[idx];
        }
        function getSkillElement(sk, char = null) {
            if (!sk) return char ? normalizeElementName(char.element) : 'Api';
            if (sk.element) return normalizeElementName(sk.element);
            const nm = String(sk.name || '').toLowerCase();
            if (/tebasan elemen|ledakan inti elemen|resonansi inti elemen/.test(nm) && char) {
                return normalizeElementName(char.element);
            }
            const inferred = inferElementFromText(`${sk.name || ''} ${sk.desc || ''}`, null);
            if (inferred) return inferred;
            return char ? normalizeElementName(char.element) : 'Api';
        }
        const ELEMENT_SYNERGY_PAIRS = [
            ['Api', 'Angin'], ['Air', 'Es'], ['Tanah', 'Api'], ['Petir', 'Angin'],
            ['Cahaya', 'Api'], ['Gelap', 'Es'], ['Air', 'Tanah'], ['Cahaya', 'Air'], ['Gelap', 'Petir']
        ];
        function isElementSynergyPair(elA, elB) {
            const a = normalizeElementName(elA);
            const b = normalizeElementName(elB);
            if (a === b) return true;
            return ELEMENT_SYNERGY_PAIRS.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
        }

        const FLOOR_ANOMALIES = [
            { id: 'badai_mana', name: 'Badai Mana Oksigen', icon: '🌀', desc: 'Regen MP +35%, tetapi biaya MP skill +15%.', mpRegenMultBonus: 0.35, mpCostMult: 1.15 },
            { id: 'medan_berat', name: 'Medan Gravitasi Berat', icon: '🪨', desc: 'DEF tempur +20%, namun AGI berkurang -15%.', defMult: 0.20, agiMult: -0.15 },
            { id: 'bara_abadi', name: 'Bara Abadi Menara', icon: '🔥', desc: 'ATK & INT +15%, namun DMG masuk +10%.', atkMult: 0.15, intMult: 0.15, incomingDmgMult: 1.10 },
            { id: 'kristal_beku', name: 'Kristal Beku Resonan', icon: '❄️', desc: 'Crit DMG +25%, namun HP Regen -20%.', critDmgBonus: 0.25, hpRegenMult: -0.20 },
            { id: 'gerhana_aether', name: 'Gerhana Aether', icon: '🌒', desc: 'Skill DMG +18%, namun Evasion -10%.', skillDmgBonus: 0.18, evasionPenalty: 10 }
        ];

        const AETHER_MUTATIONS = {
            overclock_aether: { id: 'overclock_aether', name: 'Mutasi Aether Overclock', desc: '+8% ATK & INT, +5% Crit Rate', statMultMap: { atk: 0.08, int: 0.08 }, critRateBonus: 5 },
            bastion_aether: { id: 'bastion_aether', name: 'Mutasi Zirah Aether', desc: '+12% DEF, -6% DMG Masuk', statMultMap: { def: 0.12 }, dmgReductionPct: 0.06 },
            chrono_aether: { id: 'chrono_aether', name: 'Mutasi Gema Kronos', desc: '-10% Cooldown Skill, +0.25 MP/s', cdrPct: 0.10, mpRegenPerSec: 0.25 },
            vampiric_aether: { id: 'vampiric_aether', name: 'Mutasi Nadi Abyss', desc: '+5% Lifesteal, +10% Crit DMG', lifestealPct: 0.05, critDmgBonus: 0.10 },
            guardian_aether: { id: 'guardian_aether', name: 'Mutasi Napas Suci', desc: '+12% Max HP, +25% HP Regen', maxHpMultBonus: 0.12, hpRegenMultBonus: 0.25 },
            sovereign_aether: { id: 'sovereign_aether', name: 'Mutasi Tahta ALTA', desc: '+10% Boss DMG, +12% Gold Drop', bossDmgBonus: 0.10, goldMultBonus: 0.12 }
        };
        const AETHER_MUTATION_KEYS = Object.keys(AETHER_MUTATIONS);

        const APPRAISAL_LOCK_TARGETS = {
            combat: { id: 'combat', label: 'Agresi (ATK / INT / Crit)', stats: ['atk', 'int', 'luk'] },
            vital: { id: 'vital', label: 'Pertahanan (DEF / VIT)', stats: ['def', 'vit'] },
            tempo: { id: 'tempo', label: 'Kecepatan (AGI / LUK)', stats: ['agi', 'luk'] },
            fortune: { id: 'fortune', label: 'Seimbang (All Stat +)', stats: ['atk', 'def', 'agi', 'int', 'vit', 'luk'] }
        };

        const BASE_LEGACY_SHOP_ITEMS = Object.freeze([
            { id: 'cosmetic_aurora', name: 'Aura Bingkai Aurora', cost: 3, kind: 'cosmetic', className: 'v13-cosmetic-aurora', desc: 'Kosmetik permanen bingkai Status bercahaya biru-emas Aurora ALTA.' },
            { id: 'cosmetic_abyss', name: 'Aura Bingkai Abyss', cost: 5, kind: 'cosmetic', className: 'v13-cosmetic-abyss', desc: 'Kosmetik permanen bingkai Status berenergi ungu AbyssALTA.' },
            { id: 'legacy_catalyst', name: 'Katalis Pengunci Appraisal ×1', cost: 2, kind: 'material', key: 'appraisalLock', qty: 1, desc: 'Mengunci kategori atribut Appraisal berikutnya agar tidak terbuang sia-sia.' },
            { id: 'legacy_shards', name: 'Paket 3 Serpihan Elemen', cost: 1, kind: 'material', key: 'elemShards', qty: 3, desc: 'Menambah +3 Serpihan Elemen untuk menyelaraskan elemen karakter.' }
        ]);
        let LEGACY_SHOP_ITEMS = BASE_LEGACY_SHOP_ITEMS.map(x => ({ ...x }));

        const WORLD_DECREES = {
            'Hero': { name: 'Dekrit Fajar Sang Hero', desc: '+8% ATK & DEF, +10% DMG vs Boss', statMultMap: { atk: 0.08, def: 0.08 }, bossDmgBonus: 0.10 },
            'Saint': { name: 'Dekrit Suci Sang Saint', desc: '+10% VIT & INT, +15% HP/MP Regen', statMultMap: { vit: 0.10, int: 0.10 }, hpRegenMultBonus: 0.15, mpRegenMultBonus: 0.15 },
            'Raja Iblis': { name: 'Dekrit Abyss Raja Iblis', desc: '+12% ATK & INT, +12% Crit DMG', statMultMap: { atk: 0.12, int: 0.12 }, critDmgBonus: 0.12 },
            'ALTA': { name: 'Dekrit Keseimbangan Dewan ALTA', desc: '+5% All Stats untuk seluruh penantang Menara', statMultAll: 0.05 }
        };

        const BASE_BLACK_MARKET_CATALOG = Object.freeze([
            { id: 'bm_elem_shard', name: 'Serpihan Elemen Murni', basePrice: 280, maxStock: 3, rewardKind: 'material', key: 'elemShards', qty: 1, desc: 'Gunakan 1 Serpihan untuk mengubah Elemen Bawaan secara instan (+35% bebas biaya MP).' },
            { id: 'bm_appraisal_lock', name: 'Katalis Pengunci Appraisal', basePrice: 450, maxStock: 2, rewardKind: 'material', key: 'appraisalLock', qty: 1, desc: 'Mengunci kategori stat saat melakukan Appraisal Relik agar hasil terarah.' },
            { id: 'bm_elixir', name: 'Elixir Gelap Selundupan', basePrice: 260, maxStock: 3, rewardKind: 'potion', key: 'elixir', qty: 1, desc: 'Elixir penuh (100% HP & MP) dengan harga Pasar Gelap terbatas.' }
        ]);
        let BLACK_MARKET_CATALOG = BASE_BLACK_MARKET_CATALOG.map(x => ({ ...x }));
        let CUSTOM_CONSUMABLE_CATALOG = [];

