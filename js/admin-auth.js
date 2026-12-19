    const WORKER_KV_BASE = 'https://alta-social-backend.opguwehmc.workers.dev';
    const TOKEN_STORAGE_KEY = 'ALTA_ADMIN_SESSION_TOKEN';
    const LAST_SCREEN_KEY = 'ALTA_ADMIN_LAST_SCREEN';
    const BOOTSTRAP_CACHE_KEY = 'ALTA_ADMIN_BOOTSTRAP_CACHE_V1';
    const GD_CLIENT_STORAGE_KEY = 'ALTA_GDRIVE_CLIENT_ID';
    const DEFAULT_GD_CLIENT_ID = '429974197115-is5k4938r57f62jkut29h38suis35lvv.apps.googleusercontent.com';
    const CAT_PREFIX = 'catalog:item:';
    const UNIVERSE_TOTAL_GOLD = 10000000;

    // Bersihkan token legacy dari localStorage (keamanan: token hanya di memori tab)
    try { localStorage.removeItem(TOKEN_STORAGE_KEY); } catch (_) {}

    const SCREEN_TITLES = {
        'sec-gold-vault': '💰 Brankas Gold',
        'sec-kv-events': '🌟 Season, Versi & Event',
        'sec-kv-shop': '🛒 Toko',
        'sec-kv-catalog': '🛒 Toko · Katalog 100%',
        'sec-tower': '🏰 Kelola Menara',
        'sec-rank': '🎖️ Kelola Rank',
        'sec-quiz': '🧠 Kelola Kuis',
        'sec-bugs': '🐞 Kunci Bug',
        'sec-bug-ai': '🤖 Bug AI',
        'sec-world-rules': '⚙️ Aturan Dunia',
        'sec-customization': '🎨 Kustomisasi, Skin & Tema',
        'sec-interview': '🎤 Ruang Wawancara & HRD',
        'sec-kv-gifts': '🎁 Kirim Hadiah',
        'sec-kv-buff': '⚡ BANTU - BUFF',
        'sec-unique-tickets': '🏆 Tiket Eksklusif',
        'sec-admin-chat': '📥 Inbox & Chat',
        'sec-player-keys': '🗝️ Kunci Player',
        'sec-release': '📡 Social & Kill-Switch',
        'sec-moderation': '🛡️ Ban & Sita Akun',
        'sec-punishment': '⚖️ Hukuman',
        'sec-lobbies': '🚪 Kontrol Room',
        'sec-kv-gdrive': '☁️ Kunci Google Drive',
        'sec-blockchain': '⛓️ Blockchain (Rata Kanan)',
        'sec-auth': '🔑 Kunci Master'
    };

    // --- HELPER KONVERSI WAKTU: DETIK, MENIT, JAM, HARI ---
    function splitSecondsToDhms(totalSec) {
        const clean = Math.max(0, Number(totalSec) || 0);
        const hari = Math.floor(clean / 86400);
        const remAfterDay = clean - (hari * 86400);
        const jam = Math.floor(remAfterDay / 3600);
        const remAfterHour = remAfterDay - (jam * 3600);
        const menit = Math.floor(remAfterHour / 60);
        const detikRaw = remAfterHour - (menit * 60);
        const detik = Math.round(detikRaw * 100) / 100;
        return { detik, menit, jam, hari };
    }

    function combineDhmsToSeconds(prefix) {
        const d = Math.max(0, Number(document.getElementById(`${prefix}-detik`)?.value) || 0);
        const m = Math.max(0, Math.floor(Number(document.getElementById(`${prefix}-menit`)?.value) || 0));
        const j = Math.max(0, Math.floor(Number(document.getElementById(`${prefix}-jam`)?.value) || 0));
        const h = Math.max(0, Math.floor(Number(document.getElementById(`${prefix}-hari`)?.value) || 0));
        const total = d + (m * 60) + (j * 3600) + (h * 86400);
        return Math.round(total * 100) / 100;
    }

    function formatDurationHuman(totalSec) {
        const clean = Math.max(0, Number(totalSec) || 0);
        if (clean <= 0) return '0 detik';
        const { detik, menit, jam, hari } = splitSecondsToDhms(clean);
        const parts = [];
        if (hari > 0) parts.push(`${hari} Hari`);
        if (jam > 0) parts.push(`${jam} Jam`);
        if (menit > 0) parts.push(`${menit} Menit`);
        if (detik > 0) parts.push(`${detik} Detik`);
        const readable = parts.join(' ') || '0 detik';
        return clean >= 60 ? `${readable} (${clean.toLocaleString('id-ID')} dtk)` : readable;
    }

    function updateDhmsPreview(prefix) {
        const total = combineDhmsToSeconds(prefix);
        const el = document.getElementById(`${prefix}-preview`);
        if (el) el.textContent = formatDurationHuman(total);
        return total;
    }

    function setDhmsInputs(prefix, totalSec) {
        const { detik, menit, jam, hari } = splitSecondsToDhms(totalSec);
        const elD = document.getElementById(`${prefix}-detik`);
        const elM = document.getElementById(`${prefix}-menit`);
        const elJ = document.getElementById(`${prefix}-jam`);
        const elH = document.getElementById(`${prefix}-hari`);
        if (elD) elD.value = detik;
        if (elM) elM.value = menit;
        if (elJ) elJ.value = jam;
        if (elH) elH.value = hari;
        updateDhmsPreview(prefix);
    }

    // Database 135 Item & Skill Bawaan Game ALTA
    const ALTA_LEGACY_CATALOG_SEED = [{"id":"hp","name":"Potion HP","icon":"🧪","category":"POTION","price":80,"effect":"Pulihkan 40% HP maks. Bisa membuka Segel Menara.","effectType":"hp_pct","effectValue":40,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"potion"},{"id":"mp","name":"Potion MP","icon":"🧪","category":"POTION","price":80,"effect":"Pulihkan 40% MP maks dan cabut Kelelahan bila MP ≥ 25%.","effectType":"mp_pct","effectValue":40,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"potion"},{"id":"o2","name":"Potion Oksigen Prima","icon":"🫧","category":"POTION","price":100,"effect":"Pulihkan 80% MP. Resep: 2 Potion MP + 100 Gold","effectType":"mp_pct","effectValue":80,"activeDurationSec":12,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"alchemy"},{"id":"elixir","name":"Elixir Pemurni","icon":"✨","category":"POTION","price":200,"effect":"Pulihkan +25% HP & MP serta hapus semua debuff. Resep: 1 Potion HP + 1 Potion MP + 200 Gold","effectType":"heal","effectValue":25,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"alchemy"},{"id":"k1","name":"Pukulan Meteor","icon":"⚡","category":"SKILL","price":300,"effect":"Serangan fisik berat (22 MP)","effectType":"dmg_phys","effectValue":130,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","tier":"Skill","type":"Aktif","effectKind":"dmg_phys","mp":22},{"id":"k2","name":"Panah Cahaya","icon":"⚡","category":"SKILL","price":300,"effect":"Tembakan sihir presisi (24 MP)","effectType":"dmg_mag","effectValue":130,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","tier":"Skill","type":"Aktif","effectKind":"dmg_mag","mp":24},{"id":"k3","name":"Napas Penyembuh","icon":"💚","category":"SKILL","price":350,"effect":"Pulihkan HP & hapus 1 debuff (25 MP)","effectType":"heal","effectValue":25,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","tier":"Skill","type":"Aktif","effectKind":"heal","mp":25},{"id":"k4","name":"Penghancur Baja","icon":"⚡","category":"SKILL","price":1200,"effect":"Tebasan kasta langka (55 MP)","effectType":"dmg_phys","effectValue":180,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","tier":"Unique Skill","type":"Aktif","effectKind":"dmg_phys","mp":55},{"id":"k5","name":"Badai Mana","icon":"⚡","category":"SKILL","price":1200,"effect":"Ledakan sihir kasta langka (60 MP)","effectType":"dmg_mag","effectValue":180,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","tier":"Unique Skill","type":"Aktif","effectKind":"dmg_mag","mp":60},{"id":"k6","name":"Kulit Naga","icon":"💠","category":"SKILL","price":1300,"effect":"Pasif: +10 DEF","effectType":"passive","effectValue":10,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","tier":"Unique Skill","type":"Pasif","mp":0,"passiveStat":"def","passiveVal":10},{"id":"k7","name":"Raja Tebasan","icon":"⚡","category":"SKILL","price":4000,"effect":"Tebasan puncak (110 MP)","effectType":"dmg_phys","effectValue":260,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","tier":"Ultimate Skill","type":"Aktif","effectKind":"dmg_phys","mp":110},{"id":"k8","name":"Ledakan Semesta","icon":"⚡","category":"SKILL","price":4200,"effect":"Sihir puncak (120 MP)","effectType":"dmg_mag","effectValue":260,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","tier":"Ultimate Skill","type":"Aktif","effectKind":"dmg_mag","mp":120},{"id":"S01","name":"Tebasan Cepat","icon":"⚡","category":"SKILL","price":200,"effect":"Menebas musuh dengan 130% ATK fisik.","effectType":"dmg_phys","effectValue":130,"activeDurationSec":0,"cooldownSec":3,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S01","tier":"Tier I","tierCode":"t1","skillKind":"Aktif","type":"Aktif","effectKind":"dmg_phys","mp":8,"meta":"Aktif • 8 MP • CD 3s","spec":{"atkMult":1.3}},{"id":"S02","name":"Tusukan Presisi","icon":"⚡","category":"SKILL","price":230,"effect":"Serangan 125% ATK dengan +15% Crit Rate.","effectType":"dmg_phys","effectValue":125,"activeDurationSec":0,"cooldownSec":4,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S02","tier":"Tier I","tierCode":"t1","skillKind":"Aktif","type":"Aktif","effectKind":"dmg_phys","mp":10,"meta":"Aktif • 10 MP • CD 4s","spec":{"atkMult":1.25,"critRateBonus":15}},{"id":"S03","name":"Perisai Batu","icon":"🔰","category":"SKILL","price":220,"effect":"Meningkatkan +20% DEF selama 6 detik.","effectType":"buff","effectValue":20,"activeDurationSec":6,"cooldownSec":8,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S03","tier":"Tier I","tierCode":"t1","skillKind":"Buff","type":"Aktif","effectKind":"buff","mp":12,"meta":"Buff • 12 MP • CD 8s","spec":{"buffTurns":2,"statMultMap":{"def":0.2}}},{"id":"S04","name":"Bola Api Kecil","icon":"⚡","category":"SKILL","price":240,"effect":"Melontarkan api sebesar 140% ATK.","effectType":"dmg_phys","effectValue":140,"activeDurationSec":0,"cooldownSec":4,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S04","tier":"Tier I","tierCode":"t1","skillKind":"Aktif","type":"Aktif","effectKind":"dmg_phys","mp":12,"meta":"Aktif • 12 MP • CD 4s","spec":{"atkMult":1.4,"applyBurn":true}},{"id":"S05","name":"Pemulihan Ringan","icon":"💚","category":"SKILL","price":260,"effect":"Memulihkan 15% HP maksimal secara instan.","effectType":"heal","effectValue":15,"activeDurationSec":0,"cooldownSec":10,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S05","tier":"Tier I","tierCode":"t1","skillKind":"Heal","type":"Aktif","effectKind":"heal","mp":15,"meta":"Heal • 15 MP • CD 10s","spec":{"healPct":0.15}},{"id":"S06","name":"Langkah Angin","icon":"🔰","category":"SKILL","price":240,"effect":"Menambah +18% AGI selama 8 detik.","effectType":"buff","effectValue":18,"activeDurationSec":9,"cooldownSec":9,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S06","tier":"Tier I","tierCode":"t1","skillKind":"Buff","type":"Aktif","effectKind":"buff","mp":10,"meta":"Buff • 10 MP • CD 9s","spec":{"buffTurns":3,"statMultMap":{"agi":0.18}}},{"id":"S07","name":"Hantaman Gada","icon":"⚡","category":"SKILL","price":280,"effect":"Serangan 145% ATK dan menurunkan 10% DEF musuh.","effectType":"dmg_phys","effectValue":145,"activeDurationSec":0,"cooldownSec":5,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S07","tier":"Tier I","tierCode":"t1","skillKind":"Aktif","type":"Aktif","effectKind":"dmg_phys","mp":14,"meta":"Aktif • 14 MP • CD 5s","spec":{"atkMult":1.45,"defBreakPct":0.1,"defBreakTurns":3}},{"id":"S08","name":"Panah Cahaya","icon":"⚡","category":"SKILL","price":250,"effect":"Tembakan cepat 135% ATK yang tidak bisa dihindari.","effectType":"dmg_phys","effectValue":135,"activeDurationSec":0,"cooldownSec":3.5,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S08","tier":"Tier I","tierCode":"t1","skillKind":"Aktif","type":"Aktif","effectKind":"dmg_phys","mp":11,"meta":"Aktif • 11 MP • CD 3.5s","spec":{"atkMult":1.35,"unavoidable":true}},{"id":"S09","name":"Fokus Tempur","icon":"💠","category":"SKILL","price":320,"effect":"Meningkatkan +6% ATK dasar secara permanen.","effectType":"passive","effectValue":6,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S09","tier":"Tier I","tierCode":"t1","skillKind":"Pasif","type":"Pasif","mp":0,"meta":"Pasif • Permanen","spec":{"statMultMap":{"atk":0.06}}},{"id":"S10","name":"Kulit Baja","icon":"💠","category":"SKILL","price":320,"effect":"Meningkatkan +6% DEF dasar secara permanen.","effectType":"passive","effectValue":6,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S10","tier":"Tier I","tierCode":"t1","skillKind":"Pasif","type":"Pasif","mp":0,"meta":"Pasif • Permanen","spec":{"statMultMap":{"def":0.06}}},{"id":"S11","name":"Meditasi Dasar","icon":"💠","category":"SKILL","price":340,"effect":"Menambah regenerasi +0.15 MP/detik.","effectType":"passive","effectValue":15,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S11","tier":"Tier I","tierCode":"t1","skillKind":"Pasif","type":"Pasif","mp":0,"meta":"Pasif • Permanen","spec":{"mpRegenPerSec":0.15}},{"id":"S12","name":"Tebasan Ganda","icon":"⚡","category":"SKILL","price":680,"effect":"Menyerang 2 kali beruntun masing-masing 95% ATK.","effectType":"dmg_phys","effectValue":95,"activeDurationSec":0,"cooldownSec":5,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S12","tier":"Tier II","tierCode":"t2","skillKind":"Aktif","type":"Aktif","effectKind":"dmg_phys","mp":18,"meta":"Aktif • 18 MP • CD 5s","spec":{"atkMult":0.95,"hits":2}},{"id":"S13","name":"Sengatan Petir","icon":"⚡","category":"SKILL","price":740,"effect":"Memberi 175% ATK dan efek stun 1 detik.","effectType":"dmg_phys","effectValue":175,"activeDurationSec":1,"cooldownSec":6,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S13","tier":"Tier II","tierCode":"t2","skillKind":"Aktif","type":"Aktif","effectKind":"dmg_phys","mp":20,"meta":"Aktif • 20 MP • CD 6s","spec":{"atkMult":1.75,"stunTurns":1}},{"id":"S14","name":"Aura Pemburu","icon":"🔰","category":"SKILL","price":780,"effect":"Menambah +15% ATK dan +10% Crit Rate selama 10 detik.","effectType":"buff","effectValue":15,"activeDurationSec":9,"cooldownSec":12,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S14","tier":"Tier II","tierCode":"t2","skillKind":"Buff","type":"Aktif","effectKind":"buff","mp":22,"meta":"Buff • 22 MP • CD 12s","spec":{"buffTurns":3,"statMultMap":{"atk":0.15},"critRateBonus":10}},{"id":"S15","name":"Dinding Duri","icon":"🔰","category":"SKILL","price":750,"effect":"Memantulkan 20% damage diterima selama 8 detik.","effectType":"buff","effectValue":20,"activeDurationSec":9,"cooldownSec":11,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S15","tier":"Tier II","tierCode":"t2","skillKind":"Buff","type":"Aktif","effectKind":"buff","mp":20,"meta":"Buff • 20 MP • CD 11s","spec":{"buffTurns":3,"reflectPct":0.2}},{"id":"S16","name":"Taring Racun","icon":"⚡","category":"SKILL","price":760,"effect":"130% ATK + racun 25% ATK/detik selama 4 detik.","effectType":"dmg_phys","effectValue":130,"activeDurationSec":4,"cooldownSec":6,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S16","tier":"Tier II","tierCode":"t2","skillKind":"Aktif","type":"Aktif","effectKind":"dmg_phys","mp":18,"meta":"Aktif • 18 MP • CD 6s","spec":{"atkMult":1.3,"poisonTurns":2,"poisonPower":0.25}},{"id":"S17","name":"Gelombang Es","icon":"⚡","category":"SKILL","price":790,"effect":"165% ATK dan memperlambat kecepatan serang musuh.","effectType":"dmg_phys","effectValue":165,"activeDurationSec":0,"cooldownSec":7,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S17","tier":"Tier II","tierCode":"t2","skillKind":"Aktif","type":"Aktif","effectKind":"dmg_phys","mp":22,"meta":"Aktif • 22 MP • CD 7s","spec":{"atkMult":1.65,"slowTurns":2}},{"id":"S18","name":"Siphon Energi","icon":"⚡","category":"SKILL","price":820,"effect":"140% ATK dan memulihkan 12% MP maksimal.","effectType":"dmg_phys","effectValue":140,"activeDurationSec":0,"cooldownSec":7,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S18","tier":"Tier II","tierCode":"t2","skillKind":"Aktif","type":"Aktif","effectKind":"dmg_phys","mp":16,"meta":"Aktif • 16 MP • CD 7s","spec":{"atkMult":1.4,"restoreMpPct":0.12}},{"id":"S19","name":"Doa Kesembuhan","icon":"💚","category":"SKILL","price":840,"effect":"Memulihkan 25% HP maksimal.","effectType":"heal","effectValue":25,"activeDurationSec":0,"cooldownSec":12,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S19","tier":"Tier II","tierCode":"t2","skillKind":"Heal","type":"Aktif","effectKind":"heal","mp":26,"meta":"Heal • 26 MP • CD 12s","spec":{"healPct":0.25}},{"id":"S20","name":"Naluri Kritis","icon":"💠","category":"SKILL","price":900,"effect":"Menambah +8% Crit Rate secara permanen.","effectType":"passive","effectValue":8,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S20","tier":"Tier II","tierCode":"t2","skillKind":"Pasif","type":"Pasif","mp":0,"meta":"Pasif • Permanen","spec":{"critRateBonus":8}},{"id":"S21","name":"Vitalitas Pejuang","icon":"💠","category":"SKILL","price":880,"effect":"Meningkatkan +12% Max HP secara permanen.","effectType":"passive","effectValue":12,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S21","tier":"Tier II","tierCode":"t2","skillKind":"Pasif","type":"Pasif","mp":0,"meta":"Pasif • Permanen","spec":{"maxHpMultBonus":0.12}},{"id":"S22","name":"Pemburu Emas","icon":"💠","category":"SKILL","price":950,"effect":"Menambah perolehan Gold sebesar +10%.","effectType":"passive","effectValue":10,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S22","tier":"Tier II","tierCode":"t2","skillKind":"Pasif","type":"Pasif","mp":0,"meta":"Pasif • Permanen","spec":{"goldMultBonus":0.1}},{"id":"S23","name":"Amukan Badai Pedang","icon":"⚡","category":"SKILL","price":1750,"effect":"3 tebasan cepat masing-masing 85% ATK.","effectType":"dmg_phys","effectValue":85,"activeDurationSec":0,"cooldownSec":7,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S23","tier":"Tier III","tierCode":"t3","skillKind":"Aktif","type":"Aktif","effectKind":"dmg_phys","mp":32,"meta":"Aktif • 32 MP • CD 7s","spec":{"atkMult":0.85,"hits":3}},{"id":"S24","name":"Tombak Penghancur Zirah","icon":"⚡","category":"SKILL","price":1850,"effect":"210% ATK dan mengabaikan 35% DEF target.","effectType":"dmg_phys","effectValue":210,"activeDurationSec":0,"cooldownSec":7,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S24","tier":"Tier III","tierCode":"t3","skillKind":"Aktif","type":"Aktif","effectKind":"dmg_phys","mp":30,"meta":"Aktif • 30 MP • CD 7s","spec":{"atkMult":2.1,"defPenPct":0.35}},{"id":"S25","name":"Ledakan Magma","icon":"⚡","category":"SKILL","price":1900,"effect":"235% ATK disertai luka bakar selama 3 detik.","effectType":"dmg_phys","effectValue":235,"activeDurationSec":4,"cooldownSec":8,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S25","tier":"Tier III","tierCode":"t3","skillKind":"Aktif","type":"Aktif","effectKind":"dmg_phys","mp":35,"meta":"Aktif • 35 MP • CD 8s","spec":{"atkMult":2.35,"burnTurns":2,"burnPower":0.3}},{"id":"S26","name":"Benteng Besi Mutlak","icon":"🔰","category":"SKILL","price":1800,"effect":"Mengurangi 35% damage masuk selama 8 detik.","effectType":"buff","effectValue":35,"activeDurationSec":9,"cooldownSec":14,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S26","tier":"Tier III","tierCode":"t3","skillKind":"Buff","type":"Aktif","effectKind":"buff","mp":30,"meta":"Buff • 30 MP • CD 14s","spec":{"buffTurns":3,"dmgReductionPct":0.35}},{"id":"S27","name":"Hisapan Darah Malam","icon":"⚡","category":"SKILL","price":1950,"effect":"185% ATK dan menyembuhkan 40% dari damage.","effectType":"dmg_phys","effectValue":185,"activeDurationSec":0,"cooldownSec":8,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S27","tier":"Tier III","tierCode":"t3","skillKind":"Aktif","type":"Aktif","effectKind":"dmg_phys","mp":28,"meta":"Aktif • 28 MP • CD 8s","spec":{"atkMult":1.85,"skillLifesteal":0.4}},{"id":"S28","name":"Langkah Bayangan","icon":"🔰","category":"SKILL","price":1880,"effect":"+30% AGI dan +20% Evasion selama 9 detik.","effectType":"buff","effectValue":30,"activeDurationSec":9,"cooldownSec":13,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S28","tier":"Tier III","tierCode":"t3","skillKind":"Buff","type":"Aktif","effectKind":"buff","mp":28,"meta":"Buff • 28 MP • CD 13s","spec":{"buffTurns":3,"statMultMap":{"agi":0.3},"evasionBonus":20}},{"id":"S29","name":"Cahaya Pemurni","icon":"💚","category":"SKILL","price":2000,"effect":"Pulihkan 35% HP dan hapus debuff aktif.","effectType":"heal","effectValue":35,"activeDurationSec":0,"cooldownSec":14,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S29","tier":"Tier III","tierCode":"t3","skillKind":"Heal","type":"Aktif","effectKind":"heal","mp":38,"meta":"Heal • 38 MP • CD 14s","spec":{"healPct":0.35,"cleanseAll":true}},{"id":"S30","name":"Penguasaan Senjata","icon":"💠","category":"SKILL","price":2200,"effect":"Meningkatkan +14% ATK dan +10% Crit DMG.","effectType":"passive","effectValue":14,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S30","tier":"Tier III","tierCode":"t3","skillKind":"Pasif","type":"Pasif","mp":0,"meta":"Pasif • Permanen","spec":{"statMultMap":{"atk":0.14},"critDmgBonus":0.1}},{"id":"S31","name":"Aliran Mana Deras","icon":"💠","category":"SKILL","price":2150,"effect":"Menambah +18% Max MP dan +0.3 MP/detik.","effectType":"passive","effectValue":30,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S31","tier":"Tier III","tierCode":"t3","skillKind":"Pasif","type":"Pasif","mp":0,"meta":"Pasif • Permanen","spec":{"maxMpMultBonus":0.18,"mpRegenPerSec":0.3}},{"id":"S32","name":"Penakluk Menara","icon":"💠","category":"SKILL","price":2300,"effect":"Bonus +12% total damage saat bertarung di Menara.","effectType":"passive","effectValue":12,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S32","tier":"Tier III","tierCode":"t3","skillKind":"Pasif","type":"Pasif","mp":0,"meta":"Pasif • Permanen","spec":{"towerDmgBonus":0.12}},{"id":"S33","name":"Tebasan Bulan Sabit","icon":"⚡","category":"SKILL","price":3700,"effect":"290% ATK dengan jaminan serangan kritis.","effectType":"dmg_phys","effectValue":290,"activeDurationSec":0,"cooldownSec":8,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S33","tier":"Tier IV","tierCode":"t4","skillKind":"Aktif","type":"Aktif","effectKind":"dmg_phys","mp":46,"meta":"Aktif • 46 MP • CD 8s","spec":{"atkMult":2.9,"guaranteedCrit":true}},{"id":"S34","name":"Meteor Jatuh","icon":"⚡","category":"SKILL","price":3950,"effect":"330% ATK dahsyat dan stun musuh 1.5 detik.","effectType":"dmg_phys","effectValue":330,"activeDurationSec":1,"cooldownSec":10,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S34","tier":"Tier IV","tierCode":"t4","skillKind":"Aktif","type":"Aktif","effectKind":"dmg_phys","mp":52,"meta":"Aktif • 52 MP • CD 10s","spec":{"atkMult":3.3,"stunTurns":1}},{"id":"S35","name":"Amukan Raja Iblis","icon":"🔰","category":"SKILL","price":4100,"effect":"+35% ATK dan +25% Atk Speed selama 10 detik.","effectType":"buff","effectValue":35,"activeDurationSec":9,"cooldownSec":16,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S35","tier":"Tier IV","tierCode":"t4","skillKind":"Buff","type":"Aktif","effectKind":"buff","mp":45,"meta":"Buff • 45 MP • CD 16s","spec":{"buffTurns":3,"statMultMap":{"atk":0.35},"doubleHitChance":0.25}},{"id":"S36","name":"Perisai Suci Malaikat","icon":"🔰","category":"SKILL","price":4000,"effect":"Menyerap damage setara 45% Max HP selama 10 detik.","effectType":"buff","effectValue":45,"activeDurationSec":9,"cooldownSec":18,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S36","tier":"Tier IV","tierCode":"t4","skillKind":"Buff","type":"Aktif","effectKind":"buff","mp":48,"meta":"Buff • 48 MP • CD 18s","spec":{"buffTurns":3,"shieldMaxHpPct":0.45}},{"id":"S37","name":"Eksekusi Bayangan","icon":"⚡","category":"SKILL","price":4200,"effect":"260% ATK, menjadi 390% ATK jika HP musuh < 35%.","effectType":"dmg_phys","effectValue":260,"activeDurationSec":0,"cooldownSec":9,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S37","tier":"Tier IV","tierCode":"t4","skillKind":"Aktif","type":"Aktif","effectKind":"dmg_phys","mp":44,"meta":"Aktif • 44 MP • CD 9s","spec":{"atkMult":2.6,"executeThreshold":0.35,"executeAtkMult":3.9}},{"id":"S38","name":"Regenerasi Phoenix","icon":"💚","category":"SKILL","price":4150,"effect":"Pulihkan 50% HP instan + 5% HP/detik selama 4 detik.","effectType":"heal","effectValue":50,"activeDurationSec":4,"cooldownSec":18,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S38","tier":"Tier IV","tierCode":"t4","skillKind":"Heal","type":"Aktif","effectKind":"heal","mp":55,"meta":"Heal • 55 MP • CD 18s","spec":{"healPct":0.5,"hotTurns":4,"hotPct":0.05}},{"id":"S39","name":"Rantai Petir Langit","icon":"⚡","category":"SKILL","price":3900,"effect":"4 sambaran beruntun masing-masing 80% ATK.","effectType":"dmg_phys","effectValue":80,"activeDurationSec":0,"cooldownSec":9,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S39","tier":"Tier IV","tierCode":"t4","skillKind":"Aktif","type":"Aktif","effectKind":"dmg_phys","mp":48,"meta":"Aktif • 48 MP • CD 9s","spec":{"atkMult":0.8,"hits":4}},{"id":"S40","name":"Jiwa Tak Tergoyahkan","icon":"💠","category":"SKILL","price":4300,"effect":"Menambah +20% DEF dan +20% Max HP permanen.","effectType":"passive","effectValue":20,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S40","tier":"Tier IV","tierCode":"t4","skillKind":"Pasif","type":"Pasif","mp":0,"meta":"Pasif • Permanen","spec":{"statMultMap":{"def":0.2},"maxHpMultBonus":0.2}},{"id":"S41","name":"Keahlian Kronos","icon":"💠","category":"SKILL","price":4400,"effect":"Mengurangi cooldown semua skill sebesar 12%.","effectType":"passive","effectValue":12,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S41","tier":"Tier IV","tierCode":"t4","skillKind":"Pasif","type":"Pasif","mp":0,"meta":"Pasif • Permanen","spec":{"cdrPct":0.12}},{"id":"S42","name":"Insting Pembunuh Boss","icon":"💠","category":"SKILL","price":4350,"effect":"Meningkatkan +20% damage terhadap Boss.","effectType":"passive","effectValue":20,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S42","tier":"Tier IV","tierCode":"t4","skillKind":"Pasif","type":"Pasif","mp":0,"meta":"Pasif • Permanen","spec":{"bossDmgBonus":0.2}},{"id":"S43","name":"Penghakiman Surya","icon":"⚡","category":"SKILL","price":6500,"effect":"Ledakan cahaya 420% ATK yang menembus 50% DEF.","effectType":"dmg_phys","effectValue":420,"activeDurationSec":0,"cooldownSec":11,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S43","tier":"Tier V","tierCode":"t5","skillKind":"Aktif","type":"Aktif","effectKind":"dmg_phys","mp":68,"meta":"Aktif • 68 MP • CD 11s","spec":{"atkMult":4.2,"defPenPct":0.5}},{"id":"S44","name":"Tebasan Dimensi Nol","icon":"⚡","category":"SKILL","price":6600,"effect":"5 tebasan kilat masing-masing 90% ATK.","effectType":"dmg_phys","effectValue":90,"activeDurationSec":0,"cooldownSec":10,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S44","tier":"Tier V","tierCode":"t5","skillKind":"Aktif","type":"Aktif","effectKind":"dmg_phys","mp":65,"meta":"Aktif • 65 MP • CD 10s","spec":{"atkMult":0.9,"hits":5}},{"id":"S45","name":"Avatar Dewa Perang","icon":"🔰","category":"SKILL","price":7000,"effect":"+45% ATK, +30% DEF, dan +20% Crit Rate selama 12 detik.","effectType":"buff","effectValue":45,"activeDurationSec":12,"cooldownSec":20,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S45","tier":"Tier V","tierCode":"t5","skillKind":"Buff","type":"Aktif","effectKind":"buff","mp":70,"meta":"Buff • 70 MP • CD 20s","spec":{"buffTurns":4,"statMultMap":{"atk":0.45,"def":0.3},"critRateBonus":20}},{"id":"S46","name":"Keabadian Jiwa ALTA","icon":"💚","category":"SKILL","price":6800,"effect":"Memulihkan 75% HP dan kebal damage selama 2.5 detik.","effectType":"heal","effectValue":75,"activeDurationSec":0,"cooldownSec":22,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S46","tier":"Tier V","tierCode":"t5","skillKind":"Heal","type":"Aktif","effectKind":"heal","mp":75,"meta":"Heal • 75 MP • CD 22s","spec":{"healPct":0.75,"invulnTurns":1}},{"id":"S47","name":"Napas Naga Primordial","icon":"⚡","category":"SKILL","price":6750,"effect":"450% ATK elemen murni dengan efek bakar besar.","effectType":"dmg_phys","effectValue":450,"activeDurationSec":6,"cooldownSec":12,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S47","tier":"Tier V","tierCode":"t5","skillKind":"Aktif","type":"Aktif","effectKind":"dmg_phys","mp":72,"meta":"Aktif • 72 MP • CD 12s","spec":{"atkMult":4.5,"burnTurns":3,"burnPower":0.45}},{"id":"S48","name":"Distorsi Ruang & Waktu","icon":"🔰","category":"SKILL","price":6900,"effect":"Mereset cooldown skill lain dan +35% AGI selama 10 detik.","effectType":"buff","effectValue":35,"activeDurationSec":9,"cooldownSec":18,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S48","tier":"Tier V","tierCode":"t5","skillKind":"Buff","type":"Aktif","effectKind":"buff","mp":60,"meta":"Buff • 60 MP • CD 18s","spec":{"buffTurns":3,"statMultMap":{"agi":0.35},"resetOtherCds":true}},{"id":"S49","name":"Hukuman Langit Terakhir","icon":"⚡","category":"SKILL","price":7200,"effect":"Serangan pemungkas sebesar 500% ATK.","effectType":"dmg_phys","effectValue":500,"activeDurationSec":0,"cooldownSec":14,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S49","tier":"Tier V","tierCode":"t5","skillKind":"Aktif","type":"Aktif","effectKind":"dmg_phys","mp":80,"meta":"Aktif • 80 MP • CD 14s","spec":{"atkMult":5}},{"id":"S50","name":"Otoritas Kaisar Emas","icon":"💠","category":"SKILL","price":7400,"effect":"+22% ATK, +25% Gold Drop, dan +20% EXP permanen.","effectType":"passive","effectValue":22,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S50","tier":"Tier V","tierCode":"t5","skillKind":"Pasif","type":"Pasif","mp":0,"meta":"Pasif • Permanen","spec":{"statMultMap":{"atk":0.22},"goldMultBonus":0.25,"expMultBonus":0.2}},{"id":"S51","name":"Inti Keabadian","icon":"💠","category":"SKILL","price":7100,"effect":"+30% Max HP, +25% Max MP, dan +5% Lifesteal.","effectType":"passive","effectValue":30,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S51","tier":"Tier V","tierCode":"t5","skillKind":"Pasif","type":"Pasif","mp":0,"meta":"Pasif • Permanen","spec":{"maxHpMultBonus":0.3,"maxMpMultBonus":0.25,"lifestealPct":0.05}},{"id":"S52","name":"Warisan Pendiri ALTA","icon":"💠","category":"SKILL","price":7600,"effect":"+18% All Stats dan -15% Cooldown seluruh skill.","effectType":"passive","effectValue":18,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"skill","code":"S52","tier":"Tier V","tierCode":"t5","skillKind":"Pasif","type":"Pasif","mp":0,"meta":"Pasif • Permanen","spec":{"statMultAll":0.18,"cdrPct":0.15}},{"id":"w1","name":"Pedang Besi Alta","icon":"⚔️","category":"WEAPON","price":600,"effect":"Pedang tempaan standar prajurit","effectType":"stats","effectValue":8,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","slot":"weapon","stats":{"atk":8}},{"id":"w2","name":"Tongkat Kristal Mana","icon":"⚔️","category":"WEAPON","price":600,"effect":"Kristal pengikat aliran mana","effectType":"stats","effectValue":10,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","slot":"weapon","stats":{"int":10}},{"id":"w3","name":"Bilah Penjaga Naga","icon":"⚔️","category":"WEAPON","price":2500,"effect":"Ditempa dari sisik naga muda","effectType":"stats","effectValue":25,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","slot":"weapon","stats":{"atk":20,"agi":5}},{"id":"w4","name":"Tongkat Arcane Agung","icon":"⚔️","category":"WEAPON","price":2500,"effect":"Peninggalan penyihir istana","effectType":"stats","effectValue":27,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","slot":"weapon","stats":{"int":22,"vit":5}},{"id":"w5","name":"Pedang Kaisar Matahari","icon":"⚔️","category":"WEAPON","price":7500,"effect":"Senjata Tier Puncak bermandi bara surya","effectType":"stats","effectValue":57,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","slot":"weapon","tier":"Puncak","stats":{"atk":45,"agi":12}},{"id":"w6","name":"Tongkat Kosmos Alta","icon":"⚔️","category":"WEAPON","price":7800,"effect":"Tongkat Tier Puncak pengikat gugus mana","effectType":"stats","effectValue":63,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","slot":"weapon","tier":"Puncak","stats":{"int":48,"vit":15}},{"id":"a1","name":"Jimat Perisai Tua","icon":"🧿","category":"ITEM","price":600,"effect":"Jimat pelindung penjelajah lama","effectType":"stats","effectValue":8,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","slot":"artifact","stats":{"def":8}},{"id":"a2","name":"Cincin Napas Oksigen","icon":"🧿","category":"ITEM","price":700,"effect":"Menstabilkan napas & mana","effectType":"stats","effectValue":12,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","slot":"artifact","stats":{"vit":8,"int":4}},{"id":"a3","name":"Anting Angin Cepat","icon":"🧿","category":"ITEM","price":900,"effect":"Meringankan langkah pemakainya","effectType":"stats","effectValue":12,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","slot":"artifact","stats":{"agi":12}},{"id":"a4","name":"Liontin Keberuntungan","icon":"🧿","category":"ITEM","price":900,"effect":"Menarik keberuntungan di medan tempur","effectType":"stats","effectValue":15,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","slot":"artifact","stats":{"luk":15}},{"id":"a5","name":"Perisai Aegis Abadi","icon":"🛡️","category":"ARMOR","price":7200,"effect":"Artefak Tier Puncak pertahanan absolut","effectType":"stats","effectValue":55,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","slot":"artifact","tier":"Puncak","stats":{"def":35,"vit":20}},{"id":"a6","name":"Mahkota Roh Oksigen","icon":"🧿","category":"ITEM","price":7400,"effect":"Artefak Tier Puncak pemurni napas & takdir","effectType":"stats","effectValue":45,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","slot":"artifact","tier":"Puncak","stats":{"int":25,"luk":20}},{"id":"A01","name":"Cincin Besi Pemula","icon":"🧿","category":"ITEM","price":180,"effect":"Menambah daya serang dasar karakter.","effectType":"stats","effectValue":6,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A01","slot":"artifact","tier":"Tier I","tierCode":"t1","statLabel":"+6 ATK","stats":{"atk":6}},{"id":"A02","name":"Jimat Kulit Serigala","icon":"🧿","category":"ITEM","price":200,"effect":"Memberi perlindungan fisik awal saat menjelajah.","effectType":"stats","effectValue":5,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A02","slot":"artifact","tier":"Tier I","tierCode":"t1","statLabel":"+5 DEF, +30 HP","stats":{"def":5},"bonus":{"maxHpFlat":30}},{"id":"A03","name":"Liontin Embun Pagi","icon":"🧿","category":"ITEM","price":220,"effect":"Mempercepat pemulihan mana ringan.","effectType":"stats","effectValue":25,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A03","slot":"artifact","tier":"Tier I","tierCode":"t1","statLabel":"+25 MP, +0.1/s MP Reg","stats":{},"bonus":{"maxMpFlat":25,"mpRegenPerSec":0.1}},{"id":"A04","name":"Batu Asah Kuno","icon":"🧿","category":"ITEM","price":250,"effect":"Meningkatkan ketajaman serangan kritis.","effectType":"stats","effectValue":4,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A04","slot":"artifact","tier":"Tier I","tierCode":"t1","statLabel":"+4% Crit Rate","stats":{},"bonus":{"critRateBonus":4}},{"id":"A05","name":"Gelang Akar Tua","icon":"🧿","category":"ITEM","price":210,"effect":"Menambah kapasitas darah maksimal.","effectType":"stats","effectValue":60,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A05","slot":"artifact","tier":"Tier I","tierCode":"t1","statLabel":"+60 HP","stats":{},"bonus":{"maxHpFlat":60}},{"id":"A06","name":"Sepatu Kulit Ringan","icon":"🛡️","category":"ARMOR","price":240,"effect":"Meningkatkan kelincahan dan kecepatan gerak.","effectType":"stats","effectValue":5,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A06","slot":"artifact","tier":"Tier I","tierCode":"t1","statLabel":"+5 AGI","stats":{"agi":5}},{"id":"A07","name":"Koin Keberuntungan","icon":"🧿","category":"ITEM","price":300,"effect":"Menambah perolehan Gold dari monster.","effectType":"stats","effectValue":5,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A07","slot":"artifact","tier":"Tier I","tierCode":"t1","statLabel":"+5% Gold Drop","stats":{},"bonus":{"goldMultBonus":0.05}},{"id":"A08","name":"Lentera Redup","icon":"🧿","category":"ITEM","price":320,"effect":"Membantu penyerapan pengalaman tempur.","effectType":"stats","effectValue":5,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A08","slot":"artifact","tier":"Tier I","tierCode":"t1","statLabel":"+5% EXP","stats":{},"bonus":{"expMultBonus":0.05}},{"id":"A09","name":"Perisai Kayu Ek","icon":"🛡️","category":"ARMOR","price":230,"effect":"Mengurangi kerusakan serangan jarak dekat.","effectType":"stats","effectValue":8,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A09","slot":"artifact","tier":"Tier I","tierCode":"t1","statLabel":"+8 DEF","stats":{"def":8}},{"id":"A10","name":"Buku Catatan Petualang","icon":"🧿","category":"ITEM","price":350,"effect":"Memberi peningkatan seimbang pada semua atribut.","effectType":"stats","effectValue":18,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A10","slot":"artifact","tier":"Tier I","tierCode":"t1","statLabel":"+3 All Stats","stats":{"atk":3,"def":3,"agi":3,"int":3,"vit":3,"luk":3}},{"id":"A11","name":"Taring Ganas Rimba","icon":"🧿","category":"ITEM","price":650,"effect":"Serangan lebih agresif terhadap monster elite.","effectType":"stats","effectValue":14,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A11","slot":"artifact","tier":"Tier II","tierCode":"t2","statLabel":"+14 ATK, +3% Crit","stats":{"atk":14},"bonus":{"critRateBonus":3}},{"id":"A12","name":"Zirah Rantai Baja","icon":"🛡️","category":"ARMOR","price":680,"effect":"Pertahanan kokoh untuk lantai Menara menengah.","effectType":"stats","effectValue":15,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A12","slot":"artifact","tier":"Tier II","tierCode":"t2","statLabel":"+15 DEF, +90 HP","stats":{"def":15},"bonus":{"maxHpFlat":90}},{"id":"A13","name":"Kristal Mana Biru","icon":"🧿","category":"ITEM","price":720,"effect":"Menjaga ketersediaan MP untuk rotasi skill.","effectType":"stats","effectValue":70,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A13","slot":"artifact","tier":"Tier II","tierCode":"t2","statLabel":"+70 MP, +0.25/s MP Reg","stats":{},"bonus":{"maxMpFlat":70,"mpRegenPerSec":0.25}},{"id":"A14","name":"Sarung Tangan Bayangan","icon":"🛡️","category":"ARMOR","price":780,"effect":"Mempercepat tempo serangan berturut-turut.","effectType":"stats","effectValue":12,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A14","slot":"artifact","tier":"Tier II","tierCode":"t2","statLabel":"+12 AGI, +6% Crit Rate","stats":{"agi":12},"bonus":{"critRateBonus":6}},{"id":"A15","name":"Kalung Darah Rubah","icon":"🧿","category":"ITEM","price":850,"effect":"Memulihkan sedikit HP setiap kali menyerang.","effectType":"stats","effectValue":160,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A15","slot":"artifact","tier":"Tier II","tierCode":"t2","statLabel":"+160 HP, +2% Lifesteal","stats":{},"bonus":{"maxHpFlat":160,"lifestealPct":0.02}},{"id":"A16","name":"Cincin Api Bara","icon":"🧿","category":"ITEM","price":750,"effect":"Membakar target dengan tambahan daya pukul.","effectType":"stats","effectValue":18,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A16","slot":"artifact","tier":"Tier II","tierCode":"t2","statLabel":"+18 ATK","stats":{"atk":18}},{"id":"A17","name":"Jubah Angin Lembah","icon":"🛡️","category":"ARMOR","price":800,"effect":"Meningkatkan peluang menghindar dari serangan.","effectType":"stats","effectValue":14,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A17","slot":"artifact","tier":"Tier II","tierCode":"t2","statLabel":"+14 AGI, +8% Evasion","stats":{"agi":14},"bonus":{"evasionBonus":8}},{"id":"A18","name":"Kompas Pemburu Harta","icon":"🧿","category":"ITEM","price":900,"effect":"Memperbesar hasil jarahan emas setiap pertarungan.","effectType":"stats","effectValue":12,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A18","slot":"artifact","tier":"Tier II","tierCode":"t2","statLabel":"+12% Gold Drop","stats":{},"bonus":{"goldMultBonus":0.12}},{"id":"A19","name":"Gulungan Latihan Tempur","icon":"🧿","category":"ITEM","price":920,"effect":"Mempercepat kenaikan level karakter.","effectType":"stats","effectValue":10,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A19","slot":"artifact","tier":"Tier II","tierCode":"t2","statLabel":"+10% EXP","stats":{},"bonus":{"expMultBonus":0.1}},{"id":"A20","name":"Medali Penjaga Gerbang","icon":"🧿","category":"ITEM","price":880,"effect":"Keseimbangan serangan dan pertahanan garis depan.","effectType":"stats","effectValue":24,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A20","slot":"artifact","tier":"Tier II","tierCode":"t2","statLabel":"+12 DEF, +12 ATK","stats":{"def":12,"atk":12}},{"id":"A21","name":"Belati Racun Viper","icon":"🧿","category":"ITEM","price":1650,"effect":"Memperparah kerusakan serangan kritis.","effectType":"stats","effectValue":26,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A21","slot":"artifact","tier":"Tier III","tierCode":"t3","statLabel":"+26 ATK, +15% Crit DMG","stats":{"atk":26},"bonus":{"critDmgBonus":0.15}},{"id":"A22","name":"Perisai Kristal Es","icon":"🛡️","category":"ARMOR","price":1700,"effect":"Membekukan momentum serangan musuh.","effectType":"stats","effectValue":26,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A22","slot":"artifact","tier":"Tier III","tierCode":"t3","statLabel":"+26 DEF, +180 HP","stats":{"def":26},"bonus":{"maxHpFlat":180}},{"id":"A23","name":"Mahkota Sihir Bulan","icon":"🧿","category":"ITEM","price":1850,"effect":"Memperkuat seluruh damage berbasis skill.","effectType":"stats","effectValue":140,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A23","slot":"artifact","tier":"Tier III","tierCode":"t3","statLabel":"+140 MP, +12% Skill DMG","stats":{},"bonus":{"maxMpFlat":140,"skillDmgBonus":0.12}},{"id":"A24","name":"Sepatu Kilat Badai","icon":"🛡️","category":"ARMOR","price":1900,"effect":"Menambah kecepatan serang secara signifikan.","effectType":"stats","effectValue":24,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A24","slot":"artifact","tier":"Tier III","tierCode":"t3","statLabel":"+24 AGI, +10% Atk Speed","stats":{"agi":24},"bonus":{"doubleHitChance":0.1}},{"id":"A25","name":"Jantung Golem Batu","icon":"🧿","category":"ITEM","price":1950,"effect":"Daya tahan ekstra tinggi menghadapi boss.","effectType":"stats","effectValue":18,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A25","slot":"artifact","tier":"Tier III","tierCode":"t3","statLabel":"+350 HP, +18 DEF","stats":{"def":18},"bonus":{"maxHpFlat":350}},{"id":"A26","name":"Cincin Vampir Kuno","icon":"🧿","category":"ITEM","price":2100,"effect":"Menyerap energi kehidupan dari setiap tebasan.","effectType":"stats","effectValue":20,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A26","slot":"artifact","tier":"Tier III","tierCode":"t3","statLabel":"+20 ATK, +5% Lifesteal","stats":{"atk":20},"bonus":{"lifestealPct":0.05}},{"id":"A27","name":"Mata Elang Astral","icon":"🧿","category":"ITEM","price":2200,"effect":"Fokus penuh pada ledakan serangan kritis.","effectType":"stats","effectValue":12,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A27","slot":"artifact","tier":"Tier III","tierCode":"t3","statLabel":"+12% Crit Rate, +20% Crit DMG","stats":{},"bonus":{"critRateBonus":12,"critDmgBonus":0.2}},{"id":"A28","name":"Piala Kemakmuran","icon":"🧿","category":"ITEM","price":2300,"effect":"Artefak ekonomi favorit untuk farming panjang.","effectType":"stats","effectValue":48,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A28","slot":"artifact","tier":"Tier III","tierCode":"t3","statLabel":"+20% Gold Drop, +8 All Stats","stats":{"atk":8,"def":8,"agi":8,"int":8,"vit":8,"luk":8},"bonus":{"goldMultBonus":0.2}},{"id":"A29","name":"Kitab Kebijaksanaan","icon":"🧿","category":"ITEM","price":2250,"effect":"Mempercepat progres level dan kapasitas energi.","effectType":"stats","effectValue":18,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A29","slot":"artifact","tier":"Tier III","tierCode":"t3","statLabel":"+18% EXP, +100 MP","stats":{},"bonus":{"expMultBonus":0.18,"maxMpFlat":100}},{"id":"A30","name":"Segel Ksatria Menara","icon":"🧿","category":"ITEM","price":2400,"effect":"Memberi bonus kerusakan khusus melawan Boss.","effectType":"stats","effectValue":15,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A30","slot":"artifact","tier":"Tier III","tierCode":"t3","statLabel":"+15% DMG vs Boss","stats":{},"bonus":{"bossDmgBonus":0.15}},{"id":"A31","name":"Pedang Jiwa Terkutuk","icon":"🧿","category":"ITEM","price":3600,"effect":"Mengorbankan 5% DEF demi kekuatan serangan tinggi.","effectType":"stats","effectValue":36,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A31","slot":"artifact","tier":"Tier IV","tierCode":"t4","statLabel":"+36 ATK, +25% Crit DMG","stats":{"atk":36},"bonus":{"critDmgBonus":0.25,"defPctPenalty":0.05}},{"id":"A32","name":"Baju Zirah Naga Hitam","icon":"🛡️","category":"ARMOR","price":3750,"effect":"Sisik naga yang meredam serangan mematikan.","effectType":"stats","effectValue":34,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A32","slot":"artifact","tier":"Tier IV","tierCode":"t4","statLabel":"+34 DEF, +420 HP","stats":{"def":34},"bonus":{"maxHpFlat":420}},{"id":"A33","name":"Orb Samudra Tak Terbatas","icon":"🧿","category":"ITEM","price":3900,"effect":"Mempercepat waktu pemulihan semua skill aktif.","effectType":"stats","effectValue":240,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A33","slot":"artifact","tier":"Tier IV","tierCode":"t4","statLabel":"+240 MP, -15% Cooldown","stats":{},"bonus":{"maxMpFlat":240,"cdrPct":0.15}},{"id":"A34","name":"Sayap Phoenix Merah","icon":"🧿","category":"ITEM","price":4200,"effect":"Bangkit kembali sekali saat tumbang di pertarungan.","effectType":"stats","effectValue":32,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A34","slot":"artifact","tier":"Tier IV","tierCode":"t4","statLabel":"+32 AGI, +1x Revive (20% HP)","stats":{"agi":32},"bonus":{"reviveOncePct":0.2}},{"id":"A35","name":"Cincin Penguasa Bayangan","icon":"🧿","category":"ITEM","price":4000,"effect":"Peluang melancarkan serangan ganda otomatis.","effectType":"stats","effectValue":30,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A35","slot":"artifact","tier":"Tier IV","tierCode":"t4","statLabel":"+30 ATK, +15% Double Strike","stats":{"atk":30},"bonus":{"doubleHitChance":0.15}},{"id":"A36","name":"Totem Keabadian","icon":"🧿","category":"ITEM","price":3850,"effect":"Regenerasi darah terus-menerus selama bertarung.","effectType":"stats","effectValue":550,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A36","slot":"artifact","tier":"Tier IV","tierCode":"t4","statLabel":"+550 HP, +1.5% HP Regen/s","stats":{},"bonus":{"maxHpFlat":550,"hpRegenPctPerSec":0.015}},{"id":"A37","name":"Mahkota Raja Emas","icon":"🧿","category":"ITEM","price":4300,"effect":"Meningkatkan kekayaan dan seluruh atribut dasar.","effectType":"stats","effectValue":90,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A37","slot":"artifact","tier":"Tier IV","tierCode":"t4","statLabel":"+30% Gold Drop, +15 All Stats","stats":{"atk":15,"def":15,"agi":15,"int":15,"vit":15,"luk":15},"bonus":{"goldMultBonus":0.3}},{"id":"A38","name":"Lentera Jiwa Kuno","icon":"🧿","category":"ITEM","price":4100,"effect":"Menyerap esensi musuh untuk pertumbuhan cepat.","effectType":"stats","effectValue":28,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A38","slot":"artifact","tier":"Tier IV","tierCode":"t4","statLabel":"+28% EXP, +18% Skill DMG","stats":{},"bonus":{"expMultBonus":0.28,"skillDmgBonus":0.18}},{"id":"A39","name":"Perisai Pantulan Cahaya","icon":"🛡️","category":"ARMOR","price":3800,"effect":"Memantulkan sebagian kerusakan kembali ke penyerang.","effectType":"stats","effectValue":30,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A39","slot":"artifact","tier":"Tier IV","tierCode":"t4","statLabel":"+30 DEF, +15% Thorns DMG","stats":{"def":30},"bonus":{"reflectPct":0.15}},{"id":"A40","name":"Cawan Darah Abyss","icon":"🧿","category":"ITEM","price":4150,"effect":"Pemulihan HP agresif untuk pertarungan bertahan.","effectType":"stats","effectValue":28,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A40","slot":"artifact","tier":"Tier IV","tierCode":"t4","statLabel":"+28 ATK, +8% Lifesteal","stats":{"atk":28},"bonus":{"lifestealPct":0.08}},{"id":"A41","name":"Pedang Kaisar Matahari","icon":"🧿","category":"ITEM","price":6500,"effect":"Senjata legendaris dengan pancaran api surya.","effectType":"stats","effectValue":45,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A41","slot":"artifact","tier":"Tier V","tierCode":"t5","statLabel":"+45 ATK, +35% Crit DMG","stats":{"atk":45},"bonus":{"critDmgBonus":0.35}},{"id":"A42","name":"Perisai Aegis Abadi","icon":"🛡️","category":"ARMOR","price":5800,"effect":"Benteng absolut yang menahan gempuran terberat.","effectType":"stats","effectValue":35,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A42","slot":"artifact","tier":"Tier V","tierCode":"t5","statLabel":"+35 DEF, +650 HP","stats":{"def":35},"bonus":{"maxHpFlat":650}},{"id":"A43","name":"Jantung Dunia ALTA","icon":"🧿","category":"ITEM","price":6800,"effect":"Inti energi murni yang membangkitkan potensi penuh.","effectType":"stats","effectValue":168,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A43","slot":"artifact","tier":"Tier V","tierCode":"t5","statLabel":"+28 All Stats, +400 HP","stats":{"atk":28,"def":28,"agi":28,"int":28,"vit":28,"luk":28},"bonus":{"maxHpFlat":400}},{"id":"A44","name":"Mahkota Dewa Perang","icon":"🧿","category":"ITEM","price":6400,"effect":"Dominasi penuh di medan pertempuran Menara.","effectType":"stats","effectValue":42,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A44","slot":"artifact","tier":"Tier V","tierCode":"t5","statLabel":"+42 ATK, +18% Crit Rate","stats":{"atk":42},"bonus":{"critRateBonus":18}},{"id":"A45","name":"Cincin Waktu Kronos","icon":"🧿","category":"ITEM","price":6600,"effect":"Memanipulasi alur waktu demi rotasi skill tanpa jeda.","effectType":"stats","effectValue":35,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A45","slot":"artifact","tier":"Tier V","tierCode":"t5","statLabel":"-25% Cooldown, +35 AGI","stats":{"agi":35},"bonus":{"cdrPct":0.25}},{"id":"A46","name":"Jubah Astral Tanpa Batas","icon":"🛡️","category":"ARMOR","price":6100,"effect":"Menyatukan pertahanan fisik dan kelincahan dimensi.","effectType":"stats","effectValue":32,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A46","slot":"artifact","tier":"Tier V","tierCode":"t5","statLabel":"+32 DEF, +20% Evasion, +300 MP","stats":{"def":32},"bonus":{"evasionBonus":20,"maxMpFlat":300}},{"id":"A47","name":"Singgasana Emas Abadi","icon":"🧿","category":"ITEM","price":7000,"effect":"Artefak puncak untuk efisiensi progres dan kekayaan.","effectType":"stats","effectValue":45,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A47","slot":"artifact","tier":"Tier V","tierCode":"t5","statLabel":"+45% Gold Drop, +35% EXP","stats":{},"bonus":{"goldMultBonus":0.45,"expMultBonus":0.35}},{"id":"A48","name":"Taring Naga Primordial","icon":"🧿","category":"ITEM","price":6550,"effect":"Menembus pertahanan musuh berlapis baja sekalipun.","effectType":"stats","effectValue":40,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A48","slot":"artifact","tier":"Tier V","tierCode":"t5","statLabel":"+40 ATK, +25% Armor Pierce","stats":{"atk":40},"bonus":{"defPenPct":0.25}},{"id":"A49","name":"Cawan Keabadian Surga","icon":"🧿","category":"ITEM","price":6300,"effect":"Menjaga karakter tetap hidup di tengah badai serangan.","effectType":"stats","effectValue":800,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A49","slot":"artifact","tier":"Tier V","tierCode":"t5","statLabel":"+800 HP, +10% Lifesteal","stats":{},"bonus":{"maxHpFlat":800,"lifestealPct":0.1}},{"id":"A50","name":"Relik Jiwa ALTA","icon":"🧿","category":"ITEM","price":7500,"effect":"Artefak tertinggi peninggalan pendiri dunia ALTA.","effectType":"stats","effectValue":210,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"gear","code":"A50","slot":"artifact","tier":"Tier V","tierCode":"t5","statLabel":"+35 All Stats, +25% Boss DMG","stats":{"atk":35,"def":35,"agi":35,"int":35,"vit":35,"luk":35},"bonus":{"bossDmgBonus":0.25}},{"id":"scroll_badai_petir","name":"Sihir Scroll - Badai Petir","icon":"⚡","category":"ITEM","price":0,"effect":"Gulungan sihir petir sekali pakai. Memberikan +500 ATK selama 2 menit waktu tempur, lalu lenyap selamanya.","effectType":"atk_flat","effectValue":500,"activeDurationSec":120,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"scroll","element":"Petir","shortDesc":"+500 ATK langsung ke serangan (durasi hanya berkurang saat bertempur)","exclusiveRedeemOnly":true,"noSell":true,"protected":true},{"id":"bm_elem_shard","name":"Serpihan Elemen Murni","icon":"🕶️","category":"ITEM","price":280,"effect":"Gunakan 1 Serpihan untuk mengubah Elemen Bawaan secara instan (+35% bebas biaya MP).","effectType":"special","effectValue":1,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"blackmarket","rewardKind":"material","key":"elemShards","qty":1,"maxStock":3},{"id":"bm_appraisal_lock","name":"Katalis Pengunci Appraisal","icon":"🕶️","category":"ITEM","price":450,"effect":"Mengunci kategori stat saat melakukan Appraisal Relik agar hasil terarah.","effectType":"special","effectValue":1,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"blackmarket","rewardKind":"material","key":"appraisalLock","qty":1,"maxStock":2},{"id":"bm_elixir","name":"Elixir Gelap Selundupan","icon":"🕶️","category":"ITEM","price":260,"effect":"Elixir penuh (100% HP & MP) dengan harga Pasar Gelap terbatas.","effectType":"special","effectValue":1,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"blackmarket","rewardKind":"potion","key":"elixir","qty":1,"maxStock":3},{"id":"cosmetic_aurora","name":"Aura Bingkai Aurora","icon":"🏛️","category":"ITEM","price":3,"effect":"Kosmetik permanen bingkai Status bercahaya biru-emas Aurora ALTA.","effectType":"special","effectValue":1,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"legacy","kind":"cosmetic","className":"v13-cosmetic-aurora"},{"id":"cosmetic_abyss","name":"Aura Bingkai Abyss","icon":"🏛️","category":"ITEM","price":5,"effect":"Kosmetik permanen bingkai Status berenergi ungu AbyssALTA.","effectType":"special","effectValue":1,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"legacy","kind":"cosmetic","className":"v13-cosmetic-abyss"},{"id":"legacy_catalyst","name":"Katalis Pengunci Appraisal ×1","icon":"🏛️","category":"ITEM","price":2,"effect":"Mengunci kategori atribut Appraisal berikutnya agar tidak terbuang sia-sia.","effectType":"special","effectValue":1,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"legacy","kind":"material","key":"appraisalLock","qty":1},{"id":"legacy_shards","name":"Paket 3 Serpihan Elemen","icon":"🏛️","category":"ITEM","price":1,"effect":"Menambah +3 Serpihan Elemen untuk menyelaraskan elemen karakter.","effectType":"special","effectValue":3,"activeDurationSec":0,"cooldownSec":0,"status":"active","updatedAt":"2026-01-01T00:00:00.000Z","sourceGroup":"legacy","kind":"material","key":"elemShards","qty":3}];

    const legacyById = Object.create(null);
    ALTA_LEGACY_CATALOG_SEED.forEach(item => { legacyById[item.id] = item; });

    let workerAdminToken = localStorage.getItem(TOKEN_STORAGE_KEY) || '';
    let cachedKvEvents = [];
    let cachedKvShopItems = [];
    let cachedPlayerRecords = [];
    let kvItemsMap = Object.create(null);
    let categoryFilter = 'ALL';
    let catalogAntiRespawnAll = false;
    let selectedCatalogIds = new Set();
    let isBusy = false;

    const ALTA_SYNC_CHANNEL_NAME = 'alta_realtime_sync_v1';
    let altaSyncBc = null;
    try {
        if (typeof BroadcastChannel === 'function') {
            altaSyncBc = new BroadcastChannel(ALTA_SYNC_CHANNEL_NAME);
        }
    } catch (_) {}
    function broadcastAltaSync(type, detail = {}) {
        try {
            if (!altaSyncBc && typeof BroadcastChannel === 'function') {
                altaSyncBc = new BroadcastChannel(ALTA_SYNC_CHANNEL_NAME);
            }
            if (altaSyncBc) {
                altaSyncBc.postMessage({
                    type: String(type || 'ADMIN_UPDATE'),
                    detail,
                    ts: Date.now(),
                    wita: typeof formatWitaDateTime === 'function' ? formatWitaDateTime(Date.now()) : ''
                });
            }
        } catch (_) {}
    }

    // State Master Key 3 Lapis & Ekonomi Internal (Cookie HttpOnly 2 Jam + Memori JS)
    const MASTER_SESSION_TTL_MS = 7200000; // 2 jam (7200 detik)
    let masterSessionToken = '';
    let masterSessionExpiresAt = 0;
    let masterCookieSessionActive = false;
    let masterAuthLayer = 'master_key';
    let masterKeyfileConfigured = false;
    let masterWebauthnConfigured = false;
    let staticAdminSecret = '';
    let masterConfigured = true;
    let masterVersion = 1;
    let masterLockoutUntil = 0;
    let masterLockoutAttempts = 0;

    let cachedEconomyVault = null;
    let cachedEconomyAudit = null;
    let cachedEcosystem = null;
    let cachedOnlineUsers = [];
    let cachedOnlineCount = 0;
    let cachedBugReports = { logs: [], autoHealHistory: [], lastScanAt: 0, lastScanSummary: null };
    let onlinePollTimer = null;
    let oneSecondTicker = null;
    let mintAutoSyncInFlight = false;

    // --- NOTIFIKASI BESAR & STATUS ---
    let bigNotifyTimer = null;
    function closeBigNotify() {
        const box = document.getElementById('alta-big-notify');
        if (box) box.classList.remove('show');
    }

    function showBigNotify(text, isErr = false) {
        if (window.ALTA_ADMIN_SHELL && typeof window.ALTA_ADMIN_SHELL.showToast === 'function') {
            window.ALTA_ADMIN_SHELL.showToast(String(text || ''), Boolean(isErr));
            return;
        }
        let overlay = document.getElementById('alta-big-notify');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'alta-big-notify';
            overlay.className = 'it-toast';
            overlay.setAttribute('role', 'status');
            document.body.appendChild(overlay);
        }
        overlay.textContent = String(text || '');
        overlay.classList.toggle('is-err', Boolean(isErr));
        overlay.classList.add('show');
        clearTimeout(bigNotifyTimer);
        bigNotifyTimer = setTimeout(() => overlay.classList.remove('show'), 3000);
    }

    function setMsg(id, text, isErr = false, silentPopup = false) {
        const el = document.getElementById(id);
        if (el) {
            // Keep login/release success notifications as floating 3s toast, not static box at bottom
            if (!isErr && (id === 'auth-msg' || id === 'sys-ver-msg')) {
                el.textContent = '';
                el.className = 'status-text';
            } else {
                el.textContent = text;
                el.className = 'status-text ' + (isErr ? 'status-err' : 'status-ok');
            }
        }
        if (text && !silentPopup) showBigNotify(text, isErr);
    }

    function formatHmsClock(msRemaining) {
        const totalSec = Math.max(0, Math.floor((Number(msRemaining) || 0) / 1000));
        const h = Math.floor(totalSec / 3600);
        const m = Math.floor((totalSec % 3600) / 60);
        const s = totalSec % 60;
        return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }

    function startOneSecondLiveTicker() {
        if (oneSecondTicker) return;
        oneSecondTicker = setInterval(() => {
            const now = Date.now();
            // 1. Update span hitung mundur Mesin Buat Gold 24 Jam
            const cdEl = document.getElementById('vault-mint-countdown');
            const progEl = document.getElementById('vault-mint-progress');
            if (cdEl && cachedEconomyVault && cachedEconomyVault.mintJob) {
                const job = cachedEconomyVault.mintJob;
                if (job.active && job.nextCompleteAt > 0) {
                    const remMs = Math.max(0, Number(job.nextCompleteAt) - now);
                    cdEl.textContent = formatHmsClock(remMs);
                    if (remMs <= 0 && !mintAutoSyncInFlight) {
                        mintAutoSyncInFlight = true;
                        fetch(`${WORKER_KV_BASE}/api/economy/status?t=${now}`, { credentials: 'include', cache: 'no-store' })
                            .then(r => r.json())
                            .then(j => {
                                if (j && j.vault) {
                                    cachedEconomyVault = j.vault;
                                    if (typeof renderGoldVaultScreen === 'function') renderGoldVaultScreen();
                                }
                            })
                            .catch(() => {})
                            .finally(() => { mintAutoSyncInFlight = false; });
                    }
                } else {
                    cdEl.textContent = '00:00:00';
                }
                if (progEl) {
                    progEl.textContent = `${Number(job.mintedCount) || 0} / ${Number(job.targetAmount) || 0} Gold`;
                }
            }

            // 2. Update span hitung mundur Tiket Eksklusif (24 jam) tanpa me-render ulang DOM
            document.querySelectorAll('[data-ticket-expiry]').forEach(sp => {
                const exp = Number(sp.getAttribute('data-ticket-expiry')) || 0;
                if (exp <= 0) {
                    sp.textContent = '-';
                } else if (now >= exp) {
                    sp.textContent = 'Kedaluwarsa (Kembali)';
                } else {
                    sp.textContent = formatHmsClock(exp - now);
                }
            });

            // 3. Update span blokir brute-force Kunci Master (15 menit) & Hitung Mundur Sesi 2 Jam
            const lockSpan = document.getElementById('master-lockout-countdown');
            const lockBanner = document.getElementById('master-lockout-banner');
            if (lockBanner && masterLockoutUntil > 0) {
                if (now >= masterLockoutUntil) {
                    masterLockoutUntil = 0;
                    lockBanner.classList.add('hidden');
                    lockBanner.innerHTML = '';
                } else if (lockSpan) {
                    lockSpan.textContent = formatHmsClock(masterLockoutUntil - now);
                }
            }

            // 4. Countdown Sesi Cookie HttpOnly 2 Jam (JJ:MM:DD) & Auto-Lock presisi
            const sessCd = document.getElementById('auth-session-countdown');
            if (masterSessionExpiresAt > 0) {
                const remSess = masterSessionExpiresAt - now;
                if (remSess <= 0) {
                    if (sessCd) sessCd.textContent = '00:00:00';
                    if (masterSessionToken || masterCookieSessionActive) {
                        logoutAdmin(true);
                    }
                } else if (sessCd) {
                    sessCd.textContent = formatHmsClock(remSess);
                }
            } else if (sessCd) {
                sessCd.textContent = '00:00:00';
            }
        }, 1000);
    }

    // --- NAVIGASI SINGLE-FOCUS & MENU POJOK KANAN ATAS (ANTI-RESET SAAT REFRESH) ---
    function toggleTopMenu() {
        document.getElementById('menuDrawer').classList.toggle('open');
        document.getElementById('menuBackdrop').classList.toggle('open');
    }

    function getSavedScreenId() {
        const hashId = (window.location.hash || '').replace(/^#/, '').trim();
        if (hashId === 'sec-kv-catalog') return 'sec-kv-catalog';
        if (hashId && SCREEN_TITLES[hashId] && document.getElementById(hashId)) {
            return hashId;
        }
        try {
            const ssId = (sessionStorage.getItem(LAST_SCREEN_KEY) || '').trim();
            if (ssId === 'sec-kv-catalog') return 'sec-kv-catalog';
            if (ssId && SCREEN_TITLES[ssId] && document.getElementById(ssId)) {
                return ssId;
            }
        } catch (_) {}
        const storedId = (localStorage.getItem(LAST_SCREEN_KEY) || '').trim();
        if (storedId === 'sec-kv-catalog') return 'sec-kv-catalog';
        if (storedId && SCREEN_TITLES[storedId] && document.getElementById(storedId)) {
            return storedId;
        }
        return 'sec-gold-vault';
    }

    function openScreen(screenId, titleText, opts = {}) {
        let targetId = screenId || 'sec-gold-vault';
        let forceShopCatalogTab = false;
        if (targetId === 'sec-kv-catalog') {
            targetId = 'sec-kv-shop';
            forceShopCatalogTab = true;
        }
        if (!document.getElementById(targetId)) {
            targetId = 'sec-gold-vault';
        }
        const resolvedTitle = titleText || SCREEN_TITLES[screenId] || SCREEN_TITLES[targetId] || '💰 Brankas Gold';

        document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
        document.getElementById(targetId).classList.add('active');

        document.querySelectorAll('.menu-item[data-nav]').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-nav') === targetId);
        });
        document.getElementById('topbar-title').textContent = resolvedTitle;

        if (targetId !== 'sec-auth') {
            const persistVal = forceShopCatalogTab ? 'sec-kv-catalog' : targetId;
            localStorage.setItem(LAST_SCREEN_KEY, persistVal);
            try { sessionStorage.setItem(LAST_SCREEN_KEY, persistVal); } catch (_) {}
        }
        if (window.history && window.history.replaceState) {
            window.history.replaceState(null, '', '#' + (forceShopCatalogTab ? 'sec-kv-catalog' : targetId));
        }

        document.getElementById('menuDrawer').classList.remove('open');
        document.getElementById('menuBackdrop').classList.remove('open');
        if (!opts.skipScroll) {
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }

        if (targetId === 'sec-auth') checkMasterStatusOnBoot().catch(() => {});
        if (targetId === 'sec-gold-vault') {
            if (typeof renderGoldVaultScreen === 'function') renderGoldVaultScreen();
            syncAdminBootstrap({ silent: true }).catch(() => {});
        }
        if (targetId === 'sec-kv-events') refreshKvEvents();
        if (targetId === 'sec-kv-shop') {
            if (forceShopCatalogTab && typeof switchShopSubTab === 'function') switchShopSubTab('catalog');
            if (typeof refreshUnifiedShopScreen === 'function') refreshUnifiedShopScreen();
        }
        if (targetId === 'sec-tower' && typeof refreshTowerAdminScreen === 'function') refreshTowerAdminScreen();
        if (targetId === 'sec-rank' && typeof refreshRankAdminScreen === 'function') refreshRankAdminScreen();
        if (targetId === 'sec-quiz' && typeof refreshQuizAdminScreen === 'function') refreshQuizAdminScreen();
        if (targetId === 'sec-bugs' && typeof refreshBugsScreen === 'function') refreshBugsScreen();
        if (targetId === 'sec-bug-ai' && typeof runBugAiAnalysis === 'function') runBugAiAnalysis(true);
        if (targetId === 'sec-world-rules' && typeof refreshWorldRulesScreen === 'function') refreshWorldRulesScreen();
        if (targetId === 'sec-customization' && typeof refreshCustomizationScreen === 'function') refreshCustomizationScreen();
        if (targetId === 'sec-interview' && typeof refreshInterviewAdminScreen === 'function') refreshInterviewAdminScreen();
        if (targetId === 'sec-kv-gifts') refreshKvGiftsScreen();
        if (targetId === 'sec-kv-buff') refreshKvBuffScreen();
        if (targetId === 'sec-unique-tickets') refreshUniqueTicketsAdmin();
        if (targetId === 'sec-admin-chat') {
            loadAdminProfileFromServer().catch(() => {});
            refreshAdminChatInbox().catch(() => {});
            startAdminChatPolling();
        } else {
            stopAdminChatPolling();
        }
        if (targetId === 'sec-player-keys') refreshPlayerKeys();
        if (targetId === 'sec-release') loadReleaseFromKv();
        if (targetId === 'sec-moderation') refreshBanList();
        if (targetId === 'sec-punishment' && typeof refreshPunishmentScreen === 'function') refreshPunishmentScreen();
        if (targetId === 'sec-lobbies') refreshKvRooms();
        if (targetId === 'sec-kv-gdrive') refreshGoogleDriveVaultScreen();
        if (targetId === 'sec-blockchain' && typeof refreshBlockchainAdminScreen === 'function') refreshBlockchainAdminScreen();
    }

    function isAuthorized() {
        const hasMasterMem = Boolean(masterSessionToken && masterSessionExpiresAt > Date.now());
        const hasMasterCookie = Boolean(masterCookieSessionActive && masterSessionExpiresAt > Date.now());
        const hasStatic = Boolean(staticAdminSecret && staticAdminSecret.length >= 4);
        return hasMasterMem || hasMasterCookie || hasStatic;
    }

    function syncAdminUiState() {
        const ok = isAuthorized();
        const stateLbl = document.getElementById('auth-state-label');
        const setupBox = document.getElementById('auth-setup-box');
        const loginBox = document.getElementById('auth-login-box');
        const activeBox = document.getElementById('auth-active-box');
        const cfgPill = document.getElementById('master-cfg-pill');
        const sessMeta = document.getElementById('auth-session-meta');
        const kfMeta = document.getElementById('keyfile-status-meta');
        const waMeta = document.getElementById('webauthn-status-meta');

        if (kfMeta) {
            kfMeta.textContent = masterKeyfileConfigured
                ? '✅ File Kunci .alta-key SUDAH terdaftar di server. Anda bisa mengunduh ulang / memperbarui kapan saja.'
                : '⚠️ File Kunci .alta-key belum didaftarkan di server.';
        }
        if (waMeta) {
            waMeta.textContent = masterWebauthnConfigured
                ? '✅ Passkey / Biometrik WebAuthn ES256 SUDAH terdaftar di server (Public Key Only).'
                : '⚠️ Passkey / Biometrik WebAuthn belum didaftarkan di server.';
        }

        if (cfgPill) {
            if (!masterConfigured) {
                cfgPill.textContent = 'PERLU SETUP';
                cfgPill.className = 'pill pill-warn';
                cfgPill.title = 'Kunci Master belum dikonfigurasi di server';
            } else if (ok) {
                cfgPill.textContent = `AKTIF · Kunci #${masterVersion}`;
                cfgPill.className = 'pill pill-ok';
                cfgPill.title = `Sesi Admin aktif (Rotasi Kunci Master #${masterVersion})`;
            } else {
                cfgPill.textContent = `TERKUNCI · Kunci #${masterVersion}`;
                cfgPill.className = 'pill pill-err';
                cfgPill.title = `Terkunci (Rotasi Kunci Master #${masterVersion})`;
            }
        }

        if (ok) {
            const remMs = Math.max(0, (Number(masterSessionExpiresAt) || 0) - Date.now());
            const expTxt = masterSessionExpiresAt > Date.now()
                ? `Sesi 2 Jam (${masterAuthLayer}) · Sisa ${formatHmsClock(remMs)}`
                : 'Sandi Statis Aktif';
            if (stateLbl) {
                stateLbl.textContent = '● AKTIF';
                stateLbl.className = 'it-pill is-ok';
                stateLbl.style.color = '';
                stateLbl.title = expTxt;
            }
            if (setupBox) setupBox.classList.add('hidden');
            if (loginBox) loginBox.classList.add('hidden');
            if (activeBox) activeBox.classList.remove('hidden');
            if (sessMeta) sessMeta.textContent = `Sesi Cookie HttpOnly aktif (${expTxt}). Akan terkunci otomatis saat waktu habis.`;
            const cdEl = document.getElementById('auth-session-countdown');
            if (cdEl && remMs > 0) cdEl.textContent = formatHmsClock(remMs);
            if (typeof startAdminHeartbeat === 'function') startAdminHeartbeat();
        } else {
            if (stateLbl) {
                stateLbl.textContent = '🔒 TERKUNCI';
                stateLbl.className = 'it-pill is-warn';
                stateLbl.style.color = '';
                stateLbl.title = 'Terkunci · Verifikasi 3-Lapis';
            }
            if (setupBox) setupBox.classList.toggle('hidden', masterConfigured);
            if (loginBox) loginBox.classList.toggle('hidden', !masterConfigured);
            if (activeBox) activeBox.classList.add('hidden');
            const cdEl = document.getElementById('auth-session-countdown');
            if (cdEl) cdEl.textContent = '00:00:00';
            if (typeof stopAdminHeartbeat === 'function') stopAdminHeartbeat();
        }

        document.querySelectorAll('[data-kv-admin-btn]').forEach(btn => {
            btn.disabled = !ok;
        });

        if (window.ALTA_ADMIN_SHELL && typeof window.ALTA_ADMIN_SHELL.setLocked === 'function') {
            window.ALTA_ADMIN_SHELL.setLocked(!ok);
        }
    }

    function updateLockoutBannerUi(lockedUntilMs) {
        const banner = document.getElementById('master-lockout-banner');
        if (!banner) return;
        if (lockedUntilMs && lockedUntilMs > Date.now()) {
            masterLockoutUntil = lockedUntilMs;
            banner.classList.remove('hidden');
            banner.innerHTML = `🚨 <strong>Terblokir 15 Menit (Anti Brute-Force)!</strong> Sisa waktu: <span id="master-lockout-countdown" class="mono">${formatHmsClock(lockedUntilMs - Date.now())}</span>`;
        } else {
            masterLockoutUntil = 0;
            banner.classList.add('hidden');
            banner.innerHTML = '';
        }
    }

    async function checkMasterStatusOnBoot() {
        try {
            const resp = await fetch(`${WORKER_KV_BASE}/api/master/status?t=${Date.now()}`, {
                headers: getWorkerHeaders(false),
                credentials: 'include',
                cache: 'no-store'
            });
            const json = await resp.json().catch(() => null);
            if (resp.ok && json) {
                updateAdminConnectivityState(true, 'online', '');
                masterConfigured = Boolean(json.configured);
                masterKeyfileConfigured = Boolean(json.keyfileConfigured);
                masterWebauthnConfigured = Boolean(json.webauthnConfigured);
                masterVersion = Number(json.version) || 1;
                if (json.sessionValid && json.sessionExpiresAt) {
                    masterCookieSessionActive = true;
                    masterSessionExpiresAt = Number(json.sessionExpiresAt);
                    masterAuthLayer = String(json.authLayer || 'master_key');
                } else {
                    masterCookieSessionActive = false;
                    if (!masterSessionToken) masterSessionExpiresAt = 0;
                    if (json.sessionExpired) {
                        masterSessionToken = '';
                        masterSessionExpiresAt = 0;
                    }
                }
                if (json.locked && json.remainingLockoutMs > 0) {
                    updateLockoutBannerUi(Date.now() + Number(json.remainingLockoutMs));
                } else {
                    updateLockoutBannerUi(0);
                }
            }
        } catch (_) {}
        syncAdminUiState();
    }

    async function setupMasterKeySession() {
        const inp = document.getElementById('inp-master-setup');
        const keyVal = String(inp ? inp.value : '').trim();
        if (!/^ALTA-MASTER-[A-Za-z0-9_-]{6,64}$/.test(keyVal)) {
            return setMsg('auth-msg', 'Format Kunci Master wajib ALTA-MASTER-XXXXXX (min 6 karakter setelah ALTA-MASTER-).', true);
        }
        try {
            const resp = await fetch(`${WORKER_KV_BASE}/api/master/setup`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ masterKey: keyVal })
            });
            const json = await resp.json().catch(() => null);
            if (!resp.ok || !json || !json.ok) {
                throw new Error((json && json.error) || 'Gagal menyiapkan Kunci Master.');
            }
            masterConfigured = true;
            masterVersion = Number(json.version) || 1;
            masterSessionToken = String(json.sessionToken || '');
            masterCookieSessionActive = true;
            masterAuthLayer = 'master_key';
            masterSessionExpiresAt = Number(json.expiresAt) || (Date.now() + MASTER_SESSION_TTL_MS);
            if (inp) inp.value = '';
            setMsg('auth-msg', 'Kunci Master berhasil dibuat & sesi Cookie 2 jam aktif!');
            syncAdminUiState();
            await syncAdminBootstrap({ silent: true });
            if (window.ALTA_ADMIN_SHELL && typeof window.ALTA_ADMIN_SHELL.goHome === 'function') {
                window.ALTA_ADMIN_SHELL.goHome({ refreshLive: true });
            } else {
                const restoreId = getSavedScreenId();
                openScreen(restoreId === 'sec-auth' ? 'sec-gold-vault' : restoreId);
            }
        } catch (err) {
            setMsg('auth-msg', err.message, true);
        }
    }

    async function unlockAdminSession() {
        const inp = document.getElementById('inp-worker-token');
        const val = String(inp ? inp.value : '').trim();
        if (!val || val.length < 6) {
            return setMsg('auth-msg', 'Masukkan Kunci Master (ALTA-MASTER-...) atau Sandi Admin.', true);
        }
        try {
            const resp = await fetch(`${WORKER_KV_BASE}/api/master/unlock`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ masterKey: val })
            });
            const json = await resp.json().catch(() => null);
            if (!resp.ok || !json || !json.ok) {
                if (json && json.locked && json.remainingLockoutMs) {
                    updateLockoutBannerUi(Date.now() + Number(json.remainingLockoutMs));
                }
                throw new Error((json && json.error) || 'Verifikasi Kunci Master gagal.');
            }
            masterConfigured = true;
            masterVersion = Number(json.version) || 1;
            masterSessionToken = String(json.sessionToken || '');
            masterCookieSessionActive = true;
            masterAuthLayer = 'master_key';
            masterSessionExpiresAt = Number(json.expiresAt) || (Date.now() + MASTER_SESSION_TTL_MS);
            updateLockoutBannerUi(0);
            if (inp) inp.value = '';
            setMsg('auth-msg', 'Verifikasi Lapis 1 SHA-256 berhasil! Sesi Cookie 2 jam aktif.');
            syncAdminUiState();
            await syncAdminBootstrap({ silent: true });
            if (window.ALTA_ADMIN_SHELL && typeof window.ALTA_ADMIN_SHELL.goHome === 'function') {
                window.ALTA_ADMIN_SHELL.goHome({ refreshLive: true });
            } else {
                const restoreId = getSavedScreenId();
                openScreen(restoreId === 'sec-auth' ? 'sec-gold-vault' : restoreId);
            }
        } catch (err) {
            setMsg('auth-msg', err.message, true);
        }
    }

    async function rotateMasterKeySession() {
        const curInp = document.getElementById('inp-master-cur');
        const newInp = document.getElementById('inp-master-new');
        const currentMasterKey = String(curInp ? curInp.value : '').trim();
        const newMasterKey = String(newInp ? newInp.value : '').trim();
        if (!/^ALTA-MASTER-[A-Za-z0-9_-]{6,64}$/.test(newMasterKey)) {
            return setMsg('auth-msg', 'Format Kunci Master baru wajib ALTA-MASTER-XXXXXX.', true);
        }
        try {
            const resp = await fetch(`${WORKER_KV_BASE}/api/master/rotate`, {
                method: 'POST',
                headers: getWorkerHeaders(true),
                credentials: 'include',
                body: JSON.stringify({ currentMasterKey, newMasterKey })
            });
            const json = await resp.json().catch(() => null);
            if (!resp.ok || !json || !json.ok) {
                throw new Error((json && json.error) || 'Gagal rotasi Kunci Master.');
            }
            masterVersion = Number(json.version) || (masterVersion + 1);
            masterSessionToken = String(json.sessionToken || '');
            masterCookieSessionActive = true;
            masterSessionExpiresAt = Number(json.expiresAt) || (Date.now() + MASTER_SESSION_TTL_MS);
            if (curInp) curInp.value = '';
            if (newInp) newInp.value = '';
            syncAdminUiState();
            setMsg('auth-msg', `Kunci Master berhasil dirotasi ke v${masterVersion} dan sesi 2 jam diperbarui!`);
        } catch (err) {
            setMsg('auth-msg', err.message, true);
        }
    }

    // --- LAPIS 2: FILE KUNCI .alta-key (PBKDF2-SHA256 + AES-256-GCM) ---
    function bytesToB64(bytes) {
        let bin = '';
        const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
        return btoa(bin);
    }
    function b64ToBytes(b64) {
        const bin = atob(String(b64 || ''));
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    }
    async function sha256HexClient(text) {
        const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text || '')));
        return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
    async function deriveAesKeyFromPassphrase(passphrase, saltBytes) {
        const baseKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
        return crypto.subtle.deriveKey(
            { name: 'PBKDF2', salt: saltBytes, iterations: 150000, hash: 'SHA-256' },
            baseKey,
            { name: 'AES-GCM', length: 256 },
            false,
            ['encrypt', 'decrypt']
        );
    }

    async function generateAndRegisterKeyFile() {
        if (!isAuthorized()) return setMsg('auth-msg', 'Buka sesi Lapis 1 terlebih dahulu untuk mendaftarkan File Kunci.', true);
        const pass = String(document.getElementById('inp-keyfile-new-pass')?.value || '').trim();
        if (pass.length < 8) return setMsg('auth-msg', 'Passphrase File Kunci minimal 8 karakter.', true);
        try {
            const secretBytes = crypto.getRandomValues(new Uint8Array(32));
            const salt = crypto.getRandomValues(new Uint8Array(16));
            const iv = crypto.getRandomValues(new Uint8Array(12));
            const keyId = 'KF-' + Array.from(crypto.getRandomValues(new Uint8Array(6))).map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
            const secretHex = Array.from(secretBytes).map(b => b.toString(16).padStart(2, '0')).join('');
            const proofHex = await sha256HexClient(`ALTA_KEYFILE_V1|${keyId}|${secretHex}`);

            const regRes = await workerApiFetch('/api/master/keyfile/register', {
                method: 'POST',
                body: { keyId, proofHex }
            });
            if (!regRes || !regRes.ok) throw new Error('Gagal mendaftarkan File Kunci di server.');

            const aesKey = await deriveAesKeyFromPassphrase(pass, salt);
            const plainBytes = new TextEncoder().encode(JSON.stringify({ keyId, secretHex, createdAt: Date.now() }));
            const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, plainBytes);
            const filePayload = {
                format: 'ALTA_KEYFILE_V1',
                kdf: 'PBKDF2-SHA256-150000',
                cipher: 'AES-256-GCM',
                keyId,
                saltB64: bytesToB64(salt),
                ivB64: bytesToB64(iv),
                ciphertextB64: bytesToB64(new Uint8Array(cipherBuf)),
                createdAtWita: typeof formatWitaDateTime === 'function' ? formatWitaDateTime(Date.now()) : new Date().toISOString()
            };
            const blob = new Blob([JSON.stringify(filePayload, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `ALTA_ADMIN_${keyId}.alta-key`;
            document.body.appendChild(a);
            a.click();
            setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 400);
            masterKeyfileConfigured = true;
            document.getElementById('inp-keyfile-new-pass').value = '';
            syncAdminUiState();
            setMsg('auth-msg', `🗝️ File Kunci ${keyId}.alta-key terdaftar & diunduh! Simpan file dan passphrase dengan aman.`);
        } catch (err) {
            setMsg('auth-msg', 'Gagal membuat .alta-key: ' + err.message, true);
        }
    }

    async function unlockWithAltaKeyFile() {
        const fileInp = document.getElementById('inp-keyfile-file');
        const pass = String(document.getElementById('inp-keyfile-pass')?.value || '').trim();
        const file = fileInp && fileInp.files && fileInp.files[0];
        if (!file) return setMsg('auth-msg', 'Pilih file .alta-key terlebih dahulu.', true);
        if (!pass) return setMsg('auth-msg', 'Masukkan passphrase file .alta-key.', true);
        try {
            const parsed = JSON.parse(await file.text());
            if (!parsed || parsed.format !== 'ALTA_KEYFILE_V1' || !parsed.saltB64 || !parsed.ivB64 || !parsed.ciphertextB64) {
                throw new Error('Format file .alta-key tidak dikenali.');
            }
            const aesKey = await deriveAesKeyFromPassphrase(pass, b64ToBytes(parsed.saltB64));
            const plainBuf = await crypto.subtle.decrypt(
                { name: 'AES-GCM', iv: b64ToBytes(parsed.ivB64) },
                aesKey,
                b64ToBytes(parsed.ciphertextB64)
            ).catch(() => { throw new Error('Passphrase dekripsi salah atau file korup.'); });
            const decrypted = JSON.parse(new TextDecoder().decode(plainBuf));
            const proofHex = await sha256HexClient(`ALTA_KEYFILE_V1|${decrypted.keyId}|${decrypted.secretHex}`);
            const resp = await fetch(`${WORKER_KV_BASE}/api/master/keyfile/verify`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ keyId: decrypted.keyId, proofHex })
            });
            const json = await resp.json().catch(() => null);
            if (!resp.ok || !json || !json.ok) {
                throw new Error((json && json.error) || 'Verifikasi File Kunci gagal.');
            }
            masterConfigured = true;
            masterSessionToken = String(json.sessionToken || '');
            masterCookieSessionActive = true;
            masterAuthLayer = 'keyfile_pbkdf2';
            masterSessionExpiresAt = Number(json.expiresAt) || (Date.now() + MASTER_SESSION_TTL_MS);
            document.getElementById('inp-keyfile-pass').value = '';
            setMsg('auth-msg', '🗝️ Verifikasi Lapis 2 (.alta-key) berhasil! Sesi Cookie 2 jam aktif.');
            syncAdminUiState();
            await syncAdminBootstrap({ silent: true });
            if (window.ALTA_ADMIN_SHELL && typeof window.ALTA_ADMIN_SHELL.goHome === 'function') {
                window.ALTA_ADMIN_SHELL.goHome({ refreshLive: true });
            } else {
                const restoreId = getSavedScreenId();
                openScreen(restoreId === 'sec-auth' ? 'sec-gold-vault' : restoreId);
            }
        } catch (err) {
            setMsg('auth-msg', err.message, true);
        }
    }

    // --- LAPIS 3: WEBAUTHN ES256 (ECDSA P-256 PUBLIC KEY ONLY DI SERVER) ---
    function bytesToB64u(bufOrArr) {
        return bytesToB64(new Uint8Array(bufOrArr)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    }
    function b64uToBytes(str) {
        let s = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
        while (s.length % 4) s += '=';
        return b64ToBytes(s);
    }

    async function registerWebAuthnPasskey() {
        if (!isAuthorized()) return setMsg('auth-msg', 'Buka sesi terlebih dahulu untuk mendaftarkan Passkey.', true);
        if (!window.PublicKeyCredential || !navigator.credentials || !navigator.credentials.create) {
            return setMsg('auth-msg', 'Browser ini tidak mendukung WebAuthn Passkey.', true);
        }
        try {
            const label = String(document.getElementById('inp-webauthn-label')?.value || 'Perangkat Admin').trim();
            const optRes = await workerApiFetch('/api/master/webauthn/options', { method: 'POST', body: {} });
            const challengeBytes = b64uToBytes(optRes.challengeB64u);
            const userIdBytes = crypto.getRandomValues(new Uint8Array(16));
            const cred = await navigator.credentials.create({
                publicKey: {
                    challenge: challengeBytes,
                    rp: { name: 'SISTEM ALTA Admin', id: window.location.hostname },
                    user: { id: userIdBytes, name: 'admin@sistem-alta', displayName: label },
                    pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
                    authenticatorSelection: { userVerification: 'preferred', residentKey: 'preferred' },
                    timeout: 60000
                }
            });
            if (!cred || !cred.response || typeof cred.response.getPublicKey !== 'function') {
                throw new Error('Perangkat tidak mengembalikan kunci publik ES256 (getPublicKey tidak tersedia).');
            }
            const spkiBuf = cred.response.getPublicKey();
            if (!spkiBuf) throw new Error('Gagal mengekstrak kunci publik SPKI ECDSA P-256.');
            const credentialIdB64u = bytesToB64u(cred.rawId);
            const publicKeySpkiB64u = bytesToB64u(spkiBuf);
            await workerApiFetch('/api/master/webauthn/register', {
                method: 'POST',
                body: { credentialIdB64u, publicKeySpkiB64u, label }
            });
            try { localStorage.setItem('ALTA_ADMIN_WEBAUTHN_CRED', credentialIdB64u); } catch (_) {}
            masterWebauthnConfigured = true;
            syncAdminUiState();
            setMsg('auth-msg', `🧬 Passkey WebAuthn ES256 "${label}" berhasil terdaftar (Public Key Only di server)!`);
        } catch (err) {
            setMsg('auth-msg', 'Gagal mendaftarkan WebAuthn: ' + err.message, true);
        }
    }

    async function unlockWithWebAuthnPasskey() {
        if (!window.PublicKeyCredential || !navigator.credentials || !navigator.credentials.get) {
            return setMsg('auth-msg', 'Browser ini tidak mendukung WebAuthn Passkey.', true);
        }
        try {
            const optRes = await fetch(`${WORKER_KV_BASE}/api/master/webauthn/options`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: '{}'
            }).then(r => r.json());
            if (!optRes || !optRes.ok || !optRes.challengeB64u) {
                throw new Error((optRes && optRes.error) || 'Gagal meminta challenge WebAuthn.');
            }
            const allowCredId = optRes.registeredCredentialId || (() => { try { return localStorage.getItem('ALTA_ADMIN_WEBAUTHN_CRED') || ''; } catch (_) { return ''; } })();
            const publicKeyOpts = {
                challenge: b64uToBytes(optRes.challengeB64u),
                rpId: window.location.hostname,
                userVerification: 'preferred',
                timeout: 60000
            };
            if (allowCredId) {
                publicKeyOpts.allowCredentials = [{ type: 'public-key', id: b64uToBytes(allowCredId) }];
            }
            const assertion = await navigator.credentials.get({ publicKey: publicKeyOpts });
            if (!assertion || !assertion.response) throw new Error('Autentikasi Passkey dibatalkan.');
            const resp = await fetch(`${WORKER_KV_BASE}/api/master/webauthn/verify`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({
                    challengeToken: optRes.challengeToken,
                    credentialIdB64u: bytesToB64u(assertion.rawId),
                    authenticatorDataB64u: bytesToB64u(assertion.response.authenticatorData),
                    clientDataJSONB64u: bytesToB64u(assertion.response.clientDataJSON),
                    signatureB64u: bytesToB64u(assertion.response.signature)
                })
            });
            const json = await resp.json().catch(() => null);
            if (!resp.ok || !json || !json.ok) {
                throw new Error((json && json.error) || 'Verifikasi WebAuthn ES256 gagal.');
            }
            masterConfigured = true;
            masterSessionToken = String(json.sessionToken || '');
            masterCookieSessionActive = true;
            masterAuthLayer = 'webauthn_es256';
            masterSessionExpiresAt = Number(json.expiresAt) || (Date.now() + MASTER_SESSION_TTL_MS);
            setMsg('auth-msg', '🧬 Verifikasi Lapis 3 (WebAuthn ES256) berhasil! Sesi Cookie 2 jam aktif.');
            syncAdminUiState();
            await syncAdminBootstrap({ silent: true });
            if (window.ALTA_ADMIN_SHELL && typeof window.ALTA_ADMIN_SHELL.goHome === 'function') {
                window.ALTA_ADMIN_SHELL.goHome({ refreshLive: true });
            } else {
                const restoreId = getSavedScreenId();
                openScreen(restoreId === 'sec-auth' ? 'sec-gold-vault' : restoreId);
            }
        } catch (err) {
            setMsg('auth-msg', err.message, true);
        }
    }

    function applyStaticAdminSecret() {
        const inp = document.getElementById('inp-static-secret');
        const val = String(inp ? inp.value : '').trim();
        if (!val) {
            staticAdminSecret = '';
            syncAdminUiState();
            return setMsg('auth-msg', 'Token statis dihapus dari memori.', false, true);
        }
        staticAdminSecret = val;
        if (inp) inp.value = '';
        syncAdminUiState();
        setMsg('auth-msg', 'Token ADMIN_SECRET diterapkan di memori tab ini.');
        syncAdminBootstrap({ silent: true }).catch(() => {});
    }

    function logoutAdmin(autoExpired = false) {
        if (typeof sendAdminHeartbeat === 'function') {
            sendAdminHeartbeat(true, false).catch(() => {});
        }
        if (typeof stopAdminHeartbeat === 'function') stopAdminHeartbeat();
        if (typeof stopAdminChatPolling === 'function') stopAdminChatPolling();
        masterSessionToken = '';
        masterSessionExpiresAt = 0;
        masterCookieSessionActive = false;
        staticAdminSecret = '';
        fetch(`${WORKER_KV_BASE}/api/master/logout`, {
            method: 'POST',
            credentials: 'include',
            cache: 'no-store'
        }).catch(() => {});
        setMsg('auth-msg', autoExpired ? '⏱️ Sesi 2 Jam kedaluwarsa. Panel Admin dikunci otomatis.' : 'Sesi Kunci Master dikunci & cookie dihapus.', Boolean(autoExpired), false);
        syncAdminUiState();
        if (window.ALTA_ADMIN_SHELL && typeof window.ALTA_ADMIN_SHELL.setLocked === 'function') {
            window.ALTA_ADMIN_SHELL.setLocked(true);
        } else if (autoExpired) {
            openScreen('sec-auth', '🔑 Kunci Master', { skipScroll: true });
        }
    }

    function escapeHtml(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    // --- UTILITAS WAKTU BALI (WITA / Asia/Makassar UTC+8) & INDIKATOR BUFF↑/NERFF↓ ---
    const ALTA_WITA_TZ = 'Asia/Makassar';

    function formatWitaDateTime(ts = Date.now()) {
        const t = Number(ts) || Date.now();
        try {
            return new Intl.DateTimeFormat('id-ID', {
                timeZone: ALTA_WITA_TZ,
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false
            }).format(new Date(t)) + ' WITA';
        } catch (_) {
            const d = new Date(t + 8 * 3600000);
            const p = (n) => String(n).padStart(2, '0');
            return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} WITA`;
        }
    }

    function tsToWitaInputValue(ts) {
        if (!ts || Number(ts) <= 0) return '';
        const d = new Date(Number(ts) + 8 * 3600000);
        const p = (n) => String(n).padStart(2, '0');
        return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
    }

    function witaInputValueToTs(str) {
        const s = String(str || '').trim();
        if (!s) return 0;
        const m = s.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
        if (!m) return 0;
        const utcMs = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), 0);
        return Math.max(0, utcMs - 8 * 3600000);
    }

    function classifyBuffNerfChange(oldVal, newVal, opts = {}) {
        const o = Number(oldVal);
        const n = Number(newVal);
        const inverseBetter = Boolean(opts.inverseBetter);
        if (!Number.isFinite(o) || !Number.isFinite(n) || o === n) {
            return { trend: 'INFO', delta: 0, pct: 0, label: opts.label || '' };
        }
        const delta = Number((n - o).toFixed(2));
        const pct = o !== 0 ? Number((((n - o) / Math.abs(o)) * 100).toFixed(1)) : (n > 0 ? 100 : -100);
        const isBuff = inverseBetter ? (n < o) : (n > o);
        return {
            trend: isBuff ? 'BUFF' : 'NERFF',
            delta,
            pct,
            oldVal: o,
            newVal: n,
            label: opts.label || ''
        };
    }

    function renderBuffNerfBadge(trendOrDiff, deltaText = '') {
        const trend = typeof trendOrDiff === 'object' && trendOrDiff
            ? String(trendOrDiff.trend || 'INFO').toUpperCase()
            : String(trendOrDiff || 'INFO').toUpperCase();
        const extra = deltaText ? ` ${escapeHtml(deltaText)}` : '';
        if (trend === 'BUFF') return `<span class="badge-buff">▲ (BUFF↑)${extra}</span>`;
        if (trend === 'NERFF' || trend === 'NERF') return `<span class="badge-nerf">▼ (NERFF↓)${extra}</span>`;
        return `<span class="badge-info-tag">• INFO${extra}</span>`;
    }

    // --- CLOUDFLARE WORKERS KV & BOOTSTRAP HELPERS ---
    function getWorkerHeaders(hasBody) {
        const h = {};
        if (hasBody) h['Content-Type'] = 'application/json';
        if (masterSessionToken && masterSessionExpiresAt > Date.now()) {
            h['X-Master-Token'] = masterSessionToken;
        }
        if (staticAdminSecret) {
            h['Authorization'] = 'Bearer ' + staticAdminSecret;
        }
        return h;
    }

    let adminOnlineState = (typeof navigator === 'undefined') ? true : (navigator.onLine !== false);
    let adminConnStatus = adminOnlineState ? 'online' : 'offline';
    let adminLastErrorCode = '';

    function updateAdminConnectivityState(isOnline, nextStatus, errCode = '') {
        const navOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
        if (navOffline) {
            adminOnlineState = false;
            adminConnStatus = 'offline';
            adminLastErrorCode = '';
        } else {
            adminOnlineState = Boolean(isOnline);
            adminConnStatus = adminOnlineState ? 'online' : (nextStatus || 'worker');
            adminLastErrorCode = adminOnlineState ? '' : String(errCode || '');
        }
        const pill = document.getElementById('adm-conn-pill');
        if (pill) {
            if (adminOnlineState) {
                pill.textContent = '🟢 ONLINE';
                pill.className = 'pill pill-emerald mono';
                pill.title = 'Koneksi ke server Worker aktif.';
            } else if (navOffline || adminConnStatus === 'offline') {
                pill.textContent = '🔴 OFFLINE (Terkunci)';
                pill.className = 'pill pill-danger mono';
                pill.title = 'Perangkat sedang offline (tidak ada internet).';
            } else {
                const codeLabel = adminLastErrorCode || 'ERR: WORKER';
                pill.textContent = `⚠️ ${codeLabel}`;
                pill.className = 'pill pill-warn mono';
                pill.title = `Internet aktif, namun API Worker bermasalah (${codeLabel}).`;
            }
        }
        const banner = document.getElementById('adm-offline-lock-banner');
        const bannerText = document.getElementById('adm-conn-banner-text');
        if (banner) {
            banner.classList.toggle('hidden', adminOnlineState);
        }
        if (bannerText && !adminOnlineState) {
            if (navOffline || adminConnStatus === 'offline') {
                bannerText.textContent = '🔴 KONEKSI OFFLINE — Perangkat tidak terhubung internet. Panel Admin bersifat Online-Only hingga koneksi pulih.';
            } else {
                const codeLabel = adminLastErrorCode || 'ERR: WORKER';
                bannerText.textContent = `⚠️ SERVER BERMASALAH (${codeLabel}) — Koneksi internet aktif, namun backend Worker belum merespons normal. Klik "↻ Cek Koneksi".`;
            }
        }
        document.querySelectorAll('[data-kv-admin-btn]').forEach(btn => {
            if (!btn) return;
            if (!adminOnlineState) {
                btn.dataset.offlineDisabled = '1';
                btn.disabled = true;
            } else if (btn.dataset.offlineDisabled === '1') {
                delete btn.dataset.offlineDisabled;
                btn.disabled = false;
            }
        });
    }

    async function probeAdminCorsVsWorker() {
        try {
            const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
            const timer = ctrl ? setTimeout(() => ctrl.abort(), 3500) : null;
            await fetch(`${WORKER_KV_BASE}/status?ping=1&t=${Date.now()}`, {
                mode: 'no-cors',
                cache: 'no-store',
                ...(ctrl ? { signal: ctrl.signal } : {})
            });
            if (timer) clearTimeout(timer);
            return 'ERR: CORS';
        } catch (_) {
            return 'ERR: WORKER';
        }
    }

    async function checkAdminServerConnectivity(showNotice = false) {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            updateAdminConnectivityState(false, 'offline', '');
            if (showNotice) setMsg('auth-msg', '🔴 Perangkat dalam mode Offline. Panel Admin butuh internet.', true);
            return false;
        }
        const checkBtn = document.getElementById('btn-adm-check-conn');
        if (checkBtn) checkBtn.disabled = true;
        try {
            const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
            const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
            let resp = await fetch(`${WORKER_KV_BASE}/api/online/count?ping=1&t=${Date.now()}`, {
                credentials: 'include',
                cache: 'no-store',
                ...(ctrl ? { signal: ctrl.signal } : {})
            });
            if (resp.status === 404) {
                resp = await fetch(`${WORKER_KV_BASE}/status?ping=1&t=${Date.now()}`, {
                    credentials: 'include',
                    cache: 'no-store',
                    ...(ctrl ? { signal: ctrl.signal } : {})
                });
            }
            if (timer) clearTimeout(timer);
            if (!resp.ok) {
                const code = `ERR: HTTP ${resp.status}`;
                updateAdminConnectivityState(false, 'http_error', code);
                if (showNotice) setMsg('auth-msg', `⚠️ ${code}: Server Worker mengembalikan status HTTP ${resp.status}.`, true);
                return false;
            }
            const json = await resp.json().catch(() => null);
            updateAdminConnectivityState(true, 'online', '');
            if (json && Number.isFinite(Number(json.onlineCount))) updateHeaderOnlineBadge(json.onlineCount);
            if (json && json.systemVersion && window.ALTA_UPDATER) {
                window.ALTA_UPDATER.acceptExternalPayload(json.systemVersion);
                syncSystemVersionCardUi(window.ALTA_UPDATER.getState());
            }
            if (showNotice) setMsg('auth-msg', '🟢 Koneksi server Admin aktif kembali.', false, true);
            return true;
        } catch (err) {
            if (err && err.name === 'AbortError') {
                updateAdminConnectivityState(false, 'timeout', 'ERR: TIMEOUT');
                if (showNotice) setMsg('auth-msg', '⚠️ ERR: TIMEOUT — Server Worker terlalu lama merespons.', true);
            } else if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                updateAdminConnectivityState(false, 'offline', '');
                if (showNotice) setMsg('auth-msg', '🔴 Perangkat dalam mode Offline. Panel Admin butuh internet.', true);
            } else {
                const diag = await probeAdminCorsVsWorker();
                updateAdminConnectivityState(false, diag === 'ERR: CORS' ? 'cors' : 'worker', diag);
                if (showNotice) setMsg('auth-msg', `⚠️ ${diag} — ${diag === 'ERR: CORS' ? 'Permintaan diblokir kebijakan CORS browser/Worker.' : 'Server Worker tidak terjangkau.'}`, true);
            }
            return false;
        } finally {
            if (checkBtn) checkBtn.disabled = false;
        }
    }

    async function workerApiFetch(path, opts = {}) {
        const method = String(opts.method || 'GET').toUpperCase();
        if (method !== 'GET' && !adminOnlineState) {
            throw new Error(adminLastErrorCode
                ? `⚠️ ${adminLastErrorCode}: Panel Admin menunggu koneksi server pulih.`
                : '🔴 OFFLINE: Panel Admin bersifat Online-Only. Hubungkan internet terlebih dahulu.');
        }
        const hasBody = opts.body !== undefined;
        const headers = getWorkerHeaders(hasBody);
        const fetchOpts = { method, headers, credentials: 'include', cache: 'no-store' };
        if (hasBody) {
            fetchOpts.body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
        }
        try {
            const resp = await fetch(`${WORKER_KV_BASE}${path}`, fetchOpts);
            updateAdminConnectivityState(true, 'online', '');
            const json = await resp.json().catch(() => null);
            if (resp.status === 401 && json && json.sessionExpired) {
                logoutAdmin(true);
            }
            if (!resp.ok || (json && json.ok === false)) {
                const err = new Error((json && json.error) || ('HTTP ' + resp.status));
                err.status = resp.status;
                err.data = json;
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

    async function workerKvGet(key) {
        const resp = await fetch(`${WORKER_KV_BASE}/get?key=${encodeURIComponent(key)}&t=${Date.now()}`, { credentials: 'include', cache: 'no-store' });
        const json = await resp.json();
        if (!resp.ok) throw new Error((json && json.error) || 'HTTP ' + resp.status);
        return json && Object.prototype.hasOwnProperty.call(json, 'value') ? json.value : json;
    }

    async function workerKvSet(key, value) {
        const resp = await fetch(`${WORKER_KV_BASE}/set`, {
            method: 'POST', headers: getWorkerHeaders(true), credentials: 'include',
            body: JSON.stringify({ key, value })
        });
        const json = await resp.json();
        if (resp.status === 401 && json && json.sessionExpired) logoutAdmin(true);
        if (!resp.ok) throw new Error((json && json.error) || 'HTTP ' + resp.status);
        return json;
    }

    async function workerKvDelete(key) {
        const resp = await fetch(`${WORKER_KV_BASE}/delete`, {
            method: 'POST', headers: getWorkerHeaders(true), credentials: 'include',
            body: JSON.stringify({ key })
        });
        const json = await resp.json();
        if (resp.status === 401 && json && json.sessionExpired) logoutAdmin(true);
        if (!resp.ok) throw new Error((json && json.error) || 'HTTP ' + resp.status);
        return json;
    }

    async function workerKvList(prefix) {
        const resp = await fetch(`${WORKER_KV_BASE}/list?prefix=${encodeURIComponent(prefix)}&t=${Date.now()}`, { credentials: 'include', cache: 'no-store' });
        const json = await resp.json();
        if (!resp.ok) throw new Error((json && json.error) || 'HTTP ' + resp.status);
        const raw = (json && Array.isArray(json.keys)) ? json.keys : [];
        return raw.map(k => (typeof k === 'string' ? k : (k && k.name ? String(k.name) : ''))).filter(Boolean);
    }

    async function runPool(items, limit, worker) {
        const q = items.slice();
        const runners = [];
        for (let i = 0; i < Math.min(limit, q.length); i++) {
            runners.push((async () => {
                while (q.length > 0) await worker(q.shift());
            })());
        }
        await Promise.all(runners);
    }

    // --- BOOTSTRAP CACHE-FIRST (<0.3 DETIK) & BADGE ONLINE REAL-TIME ---
    function updateHeaderOnlineBadge(count) {
        cachedOnlineCount = Math.max(0, parseInt(count, 10) || 0);
        const el = document.getElementById('topbar-online-count');
        if (el) el.textContent = String(cachedOnlineCount);
    }

    function updateGlobalEconomyIndicators() {
        const vault = cachedEconomyVault;
        const adminGold = vault ? Math.max(0, Number(vault.adminVaultGold) || 0) : 0;
        const towerGold = vault ? Math.max(0, Number(vault.towerPoolGold) || 0) : 0;
        const giftPill = document.getElementById('gift-admin-vault-pill');
        if (giftPill) giftPill.textContent = `${adminGold.toLocaleString('id-ID')} Gold`;
        const towerPill = document.getElementById('tower-pool-badge');
        if (towerPill) towerPill.textContent = `Kas: ${towerGold.toLocaleString('id-ID')} Gold`;

        const openBugs = (cachedBugReports && Array.isArray(cachedBugReports.logs))
            ? cachedBugReports.logs.filter(l => l && l.status === 'open').length
            : 0;
        const bugBadge = document.getElementById('menu-bugs-badge');
        if (bugBadge) {
            bugBadge.textContent = openBugs > 99 ? '99+' : String(openBugs);
            bugBadge.classList.toggle('hidden', openBugs <= 0);
        }
    }

    function applyBootstrapPayload(data) {
        if (!data || typeof data !== 'object') return;
        if (data.onlineCount !== undefined) updateHeaderOnlineBadge(data.onlineCount);
        if (Array.isArray(data.onlineUsers)) cachedOnlineUsers = data.onlineUsers;
        if (data.economy) {
            if (data.economy.vault) cachedEconomyVault = data.economy.vault;
            if (data.economy.audit) cachedEconomyAudit = data.economy.audit;
        }
        if (data.ecosystem && typeof data.ecosystem === 'object') {
            cachedEcosystem = data.ecosystem;
        }
        if (data.systemVersion && typeof data.systemVersion === 'object' && window.ALTA_UPDATER) {
            window.ALTA_UPDATER.acceptExternalPayload(data.systemVersion);
            if (typeof syncSystemVersionCardUi === 'function') syncSystemVersionCardUi(window.ALTA_UPDATER.getState());
        }
        if (data.ticketsVault && Array.isArray(data.ticketsVault.tickets)) {
            cachedUniqueTicketsDoc = data.ticketsVault.tickets;
        }
        if (data.bugSummary) {
            cachedBugReports = {
                logs: Array.isArray(data.bugSummary.recentLogs) ? data.bugSummary.recentLogs : [],
                lastScanAt: Number(data.bugSummary.lastScanAt) || 0,
                lastScanSummary: data.bugSummary.lastScanSummary || null
            };
        }
        if (Array.isArray(data.players) && data.players.length > 0) {
            const byId = Object.create(null);
            cachedPlayerRecords.forEach(p => { if (p && p.accountId) byId[p.accountId] = p; });
            data.players.forEach(p => {
                if (!p || !p.accountId) return;
                byId[p.accountId] = { ...(byId[p.accountId] || {}), ...p };
            });
            cachedPlayerRecords = Object.values(byId).sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
        }
        if (data.masterStatus) {
            masterConfigured = Boolean(data.masterStatus.configured);
            masterKeyfileConfigured = Boolean(data.masterStatus.keyfileConfigured);
            masterWebauthnConfigured = Boolean(data.masterStatus.webauthnConfigured);
            masterVersion = Number(data.masterStatus.version) || masterVersion;
        }
        updateGlobalEconomyIndicators();
    }

    function hydrateBootstrapCacheInstant() {
        try {
            const raw = localStorage.getItem(BOOTSTRAP_CACHE_KEY);
            if (!raw) return;
            const parsed = JSON.parse(raw);
            applyBootstrapPayload(parsed);
        } catch (_) {}
    }

    async function syncAdminBootstrap(opts = {}) {
        try {
            const data = await workerApiFetch('/api/admin/bootstrap', { method: 'GET' });
            applyBootstrapPayload(data);
            try {
                const compact = {
                    onlineCount: data.onlineCount,
                    onlineUsers: data.onlineUsers,
                    economy: data.economy,
                    ecosystem: data.ecosystem,
                    ticketsVault: data.ticketsVault,
                    bugSummary: data.bugSummary,
                    players: data.players,
                    masterStatus: data.masterStatus,
                    cachedAt: Date.now()
                };
                localStorage.setItem(BOOTSTRAP_CACHE_KEY, JSON.stringify(compact));
            } catch (_) {}
            // Segarkan tampilan layar yang sedang aktif tanpa mengganggu fokus ketik
            if (document.getElementById('sec-gold-vault')?.classList.contains('active') && typeof renderGoldVaultScreen === 'function') {
                renderGoldVaultScreen();
            }
            if (document.getElementById('sec-kv-events')?.classList.contains('active') && typeof renderEcosystemEventSection === 'function') {
                renderEcosystemEventSection();
            }
            if (document.getElementById('sec-kv-shop')?.classList.contains('active') && typeof renderKvShopItemsList === 'function') {
                renderKvShopItemsList();
            }
            if (document.getElementById('sec-unique-tickets')?.classList.contains('active') && typeof renderUniqueTicketsAdmin === 'function') {
                renderUniqueTicketsAdmin();
            }
            if (!opts.silent) {
                setMsg('vault-alloc-msg', '✓ Data ekosistem & status server diperbarui.', false, true);
            }
            return data;
        } catch (err) {
            // Fallback ringan jika belum login Master Key
            if (err && err.status === 401 && !opts.silent) {
                setMsg('auth-msg', err.message, true);
            }
            return null;
        }
    }

    function startOnlineBadgePolling() {
        if (onlinePollTimer) clearInterval(onlinePollTimer);
        if (typeof window !== 'undefined' && !window.__admConnHooked) {
            window.__admConnHooked = true;
            window.addEventListener('online', () => { checkAdminServerConnectivity(false); });
            window.addEventListener('offline', () => { updateAdminConnectivityState(false); });
        }
        onlinePollTimer = setInterval(() => {
            if (typeof document !== 'undefined' && document.hidden) return;
            checkAdminServerConnectivity(false);
            syncAdminBootstrap({ silent: true }).catch(() => {});
        }, 25000);
    }

    function showOnlinePlayersModal() {
        const existing = document.getElementById('alta-online-modal');
        if (existing) existing.remove();
        const overlay = document.createElement('div');
        overlay.id = 'alta-online-modal';
        overlay.className = 'big-notify-overlay show';
        overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
        const rowsHtml = cachedOnlineUsers.length
            ? cachedOnlineUsers.map(u => {
                const aid = escapeHtml(u.accountId || '');
                const agoSec = Math.max(0, Math.round((Date.now() - (Number(u.lastSeen) || 0)) / 1000));
                return `
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px;border:1px solid rgba(148,163,184,0.2);border-radius:10px;background:#0b1220;margin-bottom:6px;text-align:left;">
                        <div style="min-width:0;">
                            <div style="font-weight:700;color:#e2e8f0;font-size:0.84rem;">🟢 ${escapeHtml(u.playerName || aid)} <span class="pill pill-cyan">Rank ${escapeHtml(u.rankTier || 'F')}</span></div>
                            <div class="mono" style="font-size:0.71rem;color:#94a3b8;">${aid} · Lv.${Number(u.level) || 1} ${escapeHtml(u.job || 'Adventurer')} · ${agoSec}d lalu</div>
                        </div>
                        <button type="button" class="btn btn-sm btn-cyan" onclick="document.getElementById('alta-online-modal')?.remove();openScreen('sec-player-keys');loadPlayerForRecovery('${aid}');">👁️ Cek</button>
                    </div>
                `;
            }).join('')
            : '<div class="status-text">Belum ada pemain online dalam 5 menit terakhir.</div>';

        overlay.innerHTML = `
            <div class="big-notify-box" style="max-width:440px;text-align:left;">
                <div class="row" style="margin-bottom:8px;">
                    <strong style="color:#6ee7b7;font-size:1rem;">🟢 Player Online Real-Time (${cachedOnlineCount})</strong>
                    <button type="button" class="btn btn-sm" onclick="document.getElementById('alta-online-modal')?.remove()">✕</button>
                </div>
                <div style="max-height:52vh;overflow-y:auto;">${rowsHtml}</div>
                <button type="button" class="btn btn-primary btn-full" style="margin-top:8px;" onclick="syncAdminBootstrap({silent:true}).then(()=>showOnlinePlayersModal())">↻ Segarkan Daftar Online</button>
            </div>
        `;
        document.body.appendChild(overlay);
    }

    // --- PILAR 1 & 2: GOOGLE DRIVE ADMIN CLIENT, BRANKAS KUNCI & KATALOG MASTER ---
    const GD_DIRTY_FLAG_KEY = 'ALTA_ADMIN_VAULT_DIRTY_V1';
    const GD_SCOPE_DRIVE_FILE = 'https://www.googleapis.com/auth/drive.file';
    const GD_CATALOG_FILE_NAME = 'ALTA_MASTER_CATALOG.json';
    const GD_VAULT_FILE_NAME = 'ALTA_ADMIN_MASTER_VAULT.json';

    let gdClientId = localStorage.getItem(GD_CLIENT_STORAGE_KEY) || DEFAULT_GD_CLIENT_ID;
    let gdVaultFileId = '';
    let gdCatalogDrivePtr = null;
    let gdMasterShopCache = null;
    // Token OAuth Google Drive DISIMPAN HANYA DI MEMORI JS (tidak pernah di localStorage/sessionStorage)
    let gdAccessToken = '';
    let gdTokenExpiresAt = 0;
    let gdTokenClient = null;
    let gdTokenClientForId = '';
    let gdCachedVaultRecords = [];
    let autoBackupDriveTimer = null;

    function scheduleAutoDriveBackupIfConnected() {
        if (!hasActiveDriveToken()) {
            markVaultDirty(true);
            return;
        }
        clearTimeout(autoBackupDriveTimer);
        autoBackupDriveTimer = setTimeout(() => {
            if (hasActiveDriveToken() && isAuthorized() && !isBusy) {
                backupAllKeysToGoogleDrive(true).catch(() => {});
            }
        }, 4000);
    }

    function isVaultDirty() {
        return localStorage.getItem(GD_DIRTY_FLAG_KEY) === '1';
    }

    function syncVaultDirtyIndicator() {
        const dirty = isVaultDirty();
        const drawerBadge = document.getElementById('gd-drawer-dirty-badge');
        if (drawerBadge) {
            drawerBadge.classList.toggle('hidden', !dirty);
        }
        const syncPill = document.getElementById('gd-vault-sync-pill');
        if (syncPill) {
            if (dirty) {
                syncPill.textContent = 'Belum disinkron ke Drive';
                syncPill.className = 'pill pill-warn';
            } else if (gdVaultFileId || gdCachedVaultRecords.length > 0) {
                syncPill.textContent = 'Tersinkron ke Drive';
                syncPill.className = 'pill pill-ok';
            } else {
                syncPill.textContent = 'SIAP BACKUP';
                syncPill.className = 'pill';
            }
        }
    }

    function markVaultDirty(dirty) {
        if (dirty) {
            localStorage.setItem(GD_DIRTY_FLAG_KEY, '1');
        } else {
            localStorage.removeItem(GD_DIRTY_FLAG_KEY);
        }
        syncVaultDirtyIndicator();
    }

    function hasActiveDriveToken() {
        return Boolean(gdAccessToken && Date.now() < (gdTokenExpiresAt - 20000));
    }

    function getActiveGdClientId() {
        const inp = document.getElementById('gd-client-id');
        const val = inp ? String(inp.value || '').trim() : '';
        return val || gdClientId || localStorage.getItem(GD_CLIENT_STORAGE_KEY) || DEFAULT_GD_CLIENT_ID;
    }

    function updateGoogleDriveUiState() {
        const cid = getActiveGdClientId();
        const hasCid = Boolean(cid);
        const connected = hasActiveDriveToken();

        const inp = document.getElementById('gd-client-id');
        if (inp && !String(inp.value || '').trim() && cid) {
            inp.value = cid;
        }

        const pill = document.getElementById('gd-conn-pill');
        if (pill) {
            if (connected) {
                pill.textContent = 'TERHUBUNG';
                pill.className = 'pill pill-ok';
            } else if (hasCid) {
                pill.textContent = 'SIAP LOGIN';
                pill.className = 'pill pill-cyan';
            } else {
                pill.textContent = 'MODE FILE LOKAL';
                pill.className = 'pill pill-warn';
            }
        }
        const btnConn = document.getElementById('btn-gd-connect');
        const btnDisc = document.getElementById('btn-gd-disconnect');
        if (btnConn) {
            btnConn.disabled = !hasCid;
            btnConn.textContent = connected ? '🔄 Segarkan Token Drive' : '🔗 Hubungkan Google Drive Admin';
        }
        if (btnDisc) {
            btnDisc.classList.toggle('hidden', !connected);
        }
        syncVaultDirtyIndicator();
        renderCatalogDriveStatusCard();
    }

    async function loadGoogleDriveConfigFromKv() {
        const localCid = String(localStorage.getItem(GD_CLIENT_STORAGE_KEY) || '').trim();
        gdClientId = localCid || DEFAULT_GD_CLIENT_ID;
        const inp0 = document.getElementById('gd-client-id');
        if (inp0 && !inp0.value) inp0.value = gdClientId;
        try {
            const [gdCfg, catPtr] = await Promise.all([
                workerKvGet('config:google_drive').catch(() => null),
                workerKvGet('config:catalog_drive').catch(() => null)
            ]);
            if (gdCfg && typeof gdCfg === 'object') {
                const serverCid = String(gdCfg.clientId || '').trim();
                gdClientId = serverCid || localCid || DEFAULT_GD_CLIENT_ID;
                gdVaultFileId = String(gdCfg.vaultFileId || '').trim();
                const inp = document.getElementById('gd-client-id');
                if (inp && gdClientId) inp.value = gdClientId;
                if (serverCid) localStorage.setItem(GD_CLIENT_STORAGE_KEY, serverCid);
            }
            if (catPtr && typeof catPtr === 'object' && catPtr.driveFileId) {
                gdCatalogDrivePtr = catPtr;
            } else {
                gdCatalogDrivePtr = null;
            }
        } catch {}
        updateGoogleDriveUiState();
    }

    async function saveGoogleDriveConfigToKv() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const rawCid = String(document.getElementById('gd-client-id').value || '').trim();
        const cid = rawCid || DEFAULT_GD_CLIENT_ID;
        if (cid && !cid.includes('.apps.googleusercontent.com')) {
            return setMsg('gd-auth-msg', 'Format Google OAuth Client ID tidak valid (harus berakhiran .apps.googleusercontent.com).', true);
        }
        try {
            gdClientId = cid;
            localStorage.setItem(GD_CLIENT_STORAGE_KEY, cid);
            document.getElementById('gd-client-id').value = cid;
            await workerKvSet('config:google_drive', {
                clientId: cid,
                vaultFileId: gdVaultFileId || '',
                updatedAt: Date.now()
            });
            updateGoogleDriveUiState();
            setMsg('gd-auth-msg', '✓ Google OAuth Client ID tersimpan ke localStorage & KV server (otomatis aktif di game pemain).');
        } catch (err) {
            setMsg('gd-auth-msg', 'Gagal menyimpan konfigurasi Drive: ' + err.message, true);
        }
    }

    function ensureAdminDriveToken(interactive = true) {
        if (hasActiveDriveToken()) return Promise.resolve(gdAccessToken);
        const cid = getActiveGdClientId();
        if (!cid) {
            return Promise.reject(new Error('Google OAuth Client ID belum diisi. Isi Client ID di menu "☁️ Kunci Google Drive" atau gunakan tombol Ekspor/Impor file manual.'));
        }
        if (!interactive) {
            return Promise.reject(new Error('Sesi Google Drive belum aktif.'));
        }
        if (!window.google || !window.google.accounts || !window.google.accounts.oauth2) {
            return Promise.reject(new Error('Skrip Google Identity Services belum termuat. Periksa koneksi internet atau coba beberapa detik lagi.'));
        }
        return new Promise((resolve, reject) => {
            try {
                if (!gdTokenClient || gdTokenClientForId !== cid) {
                    gdTokenClient = window.google.accounts.oauth2.initTokenClient({
                        client_id: cid,
                        scope: GD_SCOPE_DRIVE_FILE,
                        callback: () => {}
                    });
                    gdTokenClientForId = cid;
                }
                gdTokenClient.callback = (resp) => {
                    if (!resp || resp.error) {
                        const msg = (resp && (resp.error_description || resp.error)) || 'Otorisasi Google Drive dibatalkan.';
                        return reject(new Error(msg));
                    }
                    gdAccessToken = String(resp.access_token || '');
                    const expSec = Math.max(60, parseInt(resp.expires_in, 10) || 3500);
                    gdTokenExpiresAt = Date.now() + (expSec * 1000);
                    updateGoogleDriveUiState();
                    resolve(gdAccessToken);
                };
                gdTokenClient.error_callback = (err) => {
                    reject(new Error((err && (err.message || err.type)) || 'Popup Google Drive diblokir atau ditutup.'));
                };
                gdTokenClient.requestAccessToken({ prompt: gdAccessToken ? '' : 'consent' });
            } catch (err) {
                reject(err);
            }
        });
    }

    async function connectAdminGoogleDrive() {
        try {
            await ensureAdminDriveToken(true);
            setMsg('gd-auth-msg', '✓ Google Drive Admin berhasil terhubung (token aman di memori).');
        } catch (err) {
            setMsg('gd-auth-msg', err.message, true);
        }
    }

    function disconnectAdminGoogleDrive() {
        const tok = gdAccessToken;
        gdAccessToken = '';
        gdTokenExpiresAt = 0;
        if (tok && window.google && window.google.accounts && window.google.accounts.oauth2 && typeof window.google.accounts.oauth2.revoke === 'function') {
            try { window.google.accounts.oauth2.revoke(tok, () => {}); } catch {}
        }
        updateGoogleDriveUiState();
        setMsg('gd-auth-msg', 'Sesi Google Drive Admin diputuskan dari memori.', false, true);
    }

    async function driveApiFetch(url, opts = {}) {
        const token = await ensureAdminDriveToken(true);
        const headers = Object.assign({}, opts.headers || {}, {
            'Authorization': 'Bearer ' + token
        });
        const resp = await fetch(url, { ...opts, headers });
        if (resp.status === 401) {
            gdAccessToken = '';
            gdTokenExpiresAt = 0;
            updateGoogleDriveUiState();
            throw new Error('Sesi Google Drive berakhir (401). Tekan Hubungkan Google Drive lagi.');
        }
        return resp;
    }

    async function driveFindFileByName(fileName) {
        const safeName = String(fileName || '').replace(/'/g, "\\'");
        const q = encodeURIComponent(`name='${safeName}' and trashed=false`);
        const url = `https://www.googleapis.com/drive/v3/files?q=${q}&spaces=drive&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc&pageSize=5`;
        const resp = await driveApiFetch(url, { cache: 'no-store' });
        const json = await resp.json();
        if (!resp.ok) throw new Error((json && json.error && json.error.message) || 'Drive search HTTP ' + resp.status);
        const files = Array.isArray(json.files) ? json.files : [];
        return files.length ? files[0] : null;
    }

    async function driveReadJson(fileId) {
        const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&t=${Date.now()}`;
        const resp = await driveApiFetch(url, { cache: 'no-store' });
        const text = await resp.text();
        if (!resp.ok) throw new Error('Drive read HTTP ' + resp.status + ': ' + text.slice(0, 140));
        return JSON.parse(text);
    }

    async function driveSetPublicReader(fileId) {
        const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions`;
        const resp = await driveApiFetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ role: 'reader', type: 'anyone' })
        });
        if (!resp.ok) {
            const errTxt = await resp.text().catch(() => '');
            throw new Error('Gagal memberi izin baca publik Google Drive: ' + (errTxt.slice(0, 140) || resp.status));
        }
    }

    async function driveUpsertJson(existingFileId, fileName, jsonObj, makePublicReader = false) {
        const boundary = 'alta_drive_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
        const metadata = existingFileId ? { name: fileName } : { name: fileName, mimeType: 'application/json' };
        const body = [
            `--${boundary}`,
            'Content-Type: application/json; charset=UTF-8',
            '',
            JSON.stringify(metadata),
            `--${boundary}`,
            'Content-Type: application/json; charset=UTF-8',
            '',
            JSON.stringify(jsonObj, null, 2),
            `--${boundary}--`,
            ''
        ].join('\r\n');

        let targetId = String(existingFileId || '').trim();
        if (!targetId) {
            const found = await driveFindFileByName(fileName).catch(() => null);
            if (found && found.id) targetId = found.id;
        }

        let resp;
        if (targetId) {
            resp = await driveApiFetch(
                `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(targetId)}?uploadType=multipart&fields=id,name,modifiedTime`,
                {
                    method: 'PATCH',
                    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
                    body
                }
            );
            if (resp.status === 404) {
                targetId = '';
            }
        }
        if (!targetId) {
            resp = await driveApiFetch(
                'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime',
                {
                    method: 'POST',
                    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
                    body
                }
            );
        }
        const json = await resp.json();
        if (!resp.ok || !json || !json.id) {
            throw new Error((json && json.error && json.error.message) || 'Drive upload HTTP ' + resp.status);
        }
        if (makePublicReader) {
            await driveSetPublicReader(json.id);
        }
        return json;
    }

    function downloadJsonBlob(filename, dataObj) {
        const text = JSON.stringify(dataObj, null, 2);
        const blob = new Blob([text], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
            a.remove();
            URL.revokeObjectURL(url);
        }, 400);
    }

    function renderCatalogDriveStatusCard() {
        const pill = document.getElementById('cat-drive-status-pill');
        const meta = document.getElementById('cat-drive-meta');
        const cleanBtn = document.getElementById('btn-cleanup-kv-cat');
        const ptr = gdCatalogDrivePtr;
        if (pill) {
            if (ptr && ptr.driveFileId) {
                pill.textContent = 'DRIVE AKTIF (0 KUOTA KV)';
                pill.className = 'pill pill-ok';
            } else {
                pill.textContent = 'KV LEGACY';
                pill.className = 'pill pill-warn';
            }
        }
        if (meta) {
            if (ptr && ptr.driveFileId) {
                const verStr = ptr.catalogVersion ? new Date(Number(ptr.catalogVersion)).toLocaleString('id-ID') : '-';
                meta.textContent = `File ID: ${ptr.driveFileId} · Versi ${ptr.catalogVersion || '-'} (${verStr}) · Katalog game otomatis dimuat dari Edge Cache Google Drive.`;
            } else {
                meta.textContent = 'Belum dimigrasi ke Google Drive. Klik "🚀 Migrasi 100% Item KV ke Google Drive" untuk mengaktifkan katalog 0-kuota KV.';
            }
        }
        if (cleanBtn) {
            cleanBtn.disabled = !(isAuthorized() && ptr && ptr.driveFileId);
        }
    }

    function buildMasterCatalogPayload(nextItemsMap, nextShopList) {
        const itemsMap = nextItemsMap || kvItemsMap || Object.create(null);
        const mapKeys = Object.keys(itemsMap);
        const shopArr = Array.isArray(nextShopList)
            ? nextShopList.map(it => {
                const clean = { ...it };
                delete clean.key;
                return clean;
            })
            : [];

        const emptyLocked = Boolean(catalogAntiRespawnAll && mapKeys.length === 0 && shopArr.length === 0);
        const items = [];
        if (!emptyLocked) {
            const ids = catalogAntiRespawnAll
                ? new Set(mapKeys)
                : new Set([...Object.keys(legacyById), ...mapKeys]);
            ids.forEach((id) => {
                const kv = itemsMap[id] || null;
                const leg = catalogAntiRespawnAll ? null : (legacyById[id] || null);
                const rec = kv ? { ...(leg || {}), ...kv, id } : (leg ? { ...leg, id } : null);
                if (rec) items.push(rec);
            });
            items.sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
        }

        const ver = Date.now();
        return {
            format: 'ALTA_MASTER_CATALOG_V1',
            antiRespawnAll: emptyLocked,
            catalogVersion: ver,
            updatedAt: new Date(ver).toISOString(),
            updatedAtWita: typeof formatWitaDateTime === 'function' ? formatWitaDateTime(ver) : '',
            totalItems: items.length,
            totalLimitedShop: shopArr.length,
            items,
            limitedShop: shopArr
        };
    }

    async function pushMasterCatalogToDriveAndEdge(nextItemsMap, nextShopList) {
        if (!isAuthorized()) throw new Error('Kunci Master belum aktif.');
        const masterPayload = buildMasterCatalogPayload(nextItemsMap, nextShopList);
        const existingId = (gdCatalogDrivePtr && gdCatalogDrivePtr.driveFileId) ? gdCatalogDrivePtr.driveFileId : '';
        const uploaded = await driveUpsertJson(existingId, GD_CATALOG_FILE_NAME, masterPayload, true);

        const nextPtr = {
            driveFileId: uploaded.id,
            antiRespawnAll: Boolean(masterPayload.antiRespawnAll),
            catalogVersion: masterPayload.catalogVersion,
            updatedAt: masterPayload.catalogVersion,
            fileName: GD_CATALOG_FILE_NAME,
            totalItems: masterPayload.totalItems,
            totalLimitedShop: masterPayload.totalLimitedShop
        };
        await workerKvSet('config:catalog_drive', nextPtr);
        gdCatalogDrivePtr = nextPtr;
        gdMasterShopCache = masterPayload.limitedShop.slice();

        await fetch(`${WORKER_KV_BASE}/api/catalog/purge`, {
            method: 'POST',
            headers: getWorkerHeaders(true),
            credentials: 'include',
            body: JSON.stringify({
                reason: masterPayload.antiRespawnAll ? 'admin_catalog_empty' : 'admin_catalog_update',
                antiRespawnAll: Boolean(masterPayload.antiRespawnAll),
                catalogVersion: nextPtr.catalogVersion
            })
        }).catch(() => {});

        renderCatalogDriveStatusCard();
        broadcastAltaSync('CATALOG_UPDATED', { catalogVersion: nextPtr.catalogVersion, antiRespawnAll: nextPtr.antiRespawnAll });
        return nextPtr;
    }

    async function migrateAllCatalogToGoogleDrive() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        if (isBusy) return;
        isBusy = true;
        const btn = document.getElementById('btn-migrate-cat-drive');
        if (btn) btn.disabled = true;
        try {
            setMsg('cat-msg', 'Mengumpulkan seluruh katalog item & daftar Toko aktif...', false, true);
            await loadGoogleDriveConfigFromKv();
            await ensureAdminDriveToken(true);

            const [catKeys, shopKeys] = await Promise.all([
                workerKvList(CAT_PREFIX).catch(() => []),
                workerKvList('shop:item:').catch(() => [])
            ]);

            const mergedMap = { ...kvItemsMap };
            if (catKeys.length) {
                await runPool(catKeys, 6, async (k) => {
                    const val = await workerKvGet(k).catch(() => null);
                    if (val && typeof val === 'object') {
                        const id = val.id || k.slice(CAT_PREFIX.length);
                        mergedMap[id] = { ...val, id };
                    }
                });
            }

            const shopMap = new Map();
            if (Array.isArray(gdMasterShopCache)) {
                gdMasterShopCache.forEach(it => {
                    if (it && it.id) shopMap.set(it.id, { ...it });
                });
            }
            if (shopKeys.length) {
                await runPool(shopKeys, 6, async (k) => {
                    const val = await workerKvGet(k).catch(() => null);
                    if (val && typeof val === 'object') {
                        const id = val.id || k.replace(/^shop:item:/, '');
                        shopMap.set(id, { ...val, id });
                    }
                });
            }

            if (!catalogAntiRespawnAll || Object.keys(mergedMap).length > 0) {
                ALTA_LEGACY_CATALOG_SEED.forEach(seed => {
                    if (!mergedMap[seed.id]) {
                        mergedMap[seed.id] = { ...seed };
                    } else {
                        mergedMap[seed.id] = { ...seed, ...mergedMap[seed.id], id: seed.id };
                    }
                });
            }

            setMsg('cat-msg', 'Mengunggah ALTA_MASTER_CATALOG.json ke Google Drive (izin baca publik)...', false, true);
            const ptr = await pushMasterCatalogToDriveAndEdge(mergedMap, Array.from(shopMap.values()));
            kvItemsMap = mergedMap;
            renderKvCatalogList();
            setMsg('cat-msg', `✓ Sinkronisasi berhasil! ${ptr.totalItems} item & ${ptr.totalLimitedShop} item Toko aktif via Google Drive Edge Cache (Versi ${ptr.catalogVersion}).`);
        } catch (err) {
            setMsg('cat-msg', 'Migrasi Google Drive gagal: ' + err.message, true);
        } finally {
            isBusy = false;
            if (btn) btn.disabled = false;
            updateGoogleDriveUiState();
        }
    }

    async function cleanupLegacyKvCatalogKeys() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        if (!gdCatalogDrivePtr || !gdCatalogDrivePtr.driveFileId) {
            return setMsg('cat-msg', 'Lakukan Sinkronisasi Katalog ke Google Drive terlebih dahulu sebelum membersihkan cache lama.', true);
        }
        const okConfirm = window.confirm('HAPUS PERMANEN cache lama (catalog:item:*) di server?\n\nPastikan ALTA_MASTER_CATALOG.json di Google Drive sudah tersinkron. Lanjutkan pembersihan?');
        if (!okConfirm) return;
        if (isBusy) return;
        isBusy = true;
        try {
            const keys = await workerKvList(CAT_PREFIX);
            if (!keys.length) {
                setMsg('cat-msg', 'Cache katalog lama sudah bersih (0 entri tersisa).');
                return;
            }
            let removed = 0;
            setMsg('cat-msg', `Membersihkan ${keys.length} entri cache katalog lama...`, false, true);
            await runPool(keys, 6, async (k) => {
                await workerKvDelete(k);
                removed++;
            });
            setMsg('cat-msg', `🧹 Pembersihan selesai! ${removed} entri cache katalog lama telah dibersihkan.`);
        } catch (err) {
            setMsg('cat-msg', 'Gagal membersihkan cache lama: ' + err.message, true);
        } finally {
            isBusy = false;
        }
    }

    async function exportMasterCatalogJsonFallback() {
        try {
            const shopList = Array.isArray(gdMasterShopCache) ? gdMasterShopCache : cachedKvShopItems;
            const payload = buildMasterCatalogPayload(kvItemsMap, shopList);
            downloadJsonBlob(GD_CATALOG_FILE_NAME, payload);
            setMsg('cat-msg', `📤 ${GD_CATALOG_FILE_NAME} (${payload.totalItems} item, ${payload.totalLimitedShop} toko terbatas) diekspor!`);
        } catch (err) {
            setMsg('cat-msg', 'Gagal ekspor JSON katalog: ' + err.message, true);
        }
    }

    function triggerImportMasterCatalogJson() {
        const inp = document.getElementById('inp-import-cat-json');
        if (inp) {
            inp.value = '';
            inp.click();
        }
    }

    async function handleImportMasterCatalogFile(ev) {
        const file = ev && ev.target && ev.target.files ? ev.target.files[0] : null;
        if (!file) return;
        try {
            const text = await file.text();
            const parsed = JSON.parse(text);
            const itemsArr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed && parsed.items) ? parsed.items : []);
            const shopArr = Array.isArray(parsed && parsed.limitedShop) ? parsed.limitedShop : [];
            if (!itemsArr.length && !shopArr.length) {
                return setMsg('cat-msg', 'File JSON katalog kosong atau format tidak dikenali.', true);
            }
            const nextMap = Object.create(null);
            itemsArr.forEach(it => {
                if (it && it.id) nextMap[String(it.id)] = { ...it, id: String(it.id) };
            });

            if (isAuthorized() && (getActiveGdClientId() || hasActiveDriveToken())) {
                const ptr = await pushMasterCatalogToDriveAndEdge(nextMap, shopArr);
                kvItemsMap = nextMap;
                renderKvCatalogList();
                setMsg('cat-msg', `📂 Impor berhasil! ${ptr.totalItems} item & ${ptr.totalLimitedShop} toko diunggah ke Google Drive & Edge Cache.`);
            } else {
                kvItemsMap = nextMap;
                if (shopArr.length) gdMasterShopCache = shopArr.slice();
                renderKvCatalogList();
                setMsg('cat-msg', `📂 ${Object.keys(nextMap).length} item dimuat ke memori editor. Sambungkan Google Drive lalu klik Migrasi untuk menerapkan ke pemain.`);
            }
        } catch (err) {
            setMsg('cat-msg', 'Gagal impor JSON katalog: ' + err.message, true);
        }
    }

    // --- BRANKAS KUNCI GOOGLE DRIVE ADMIN (0-KUOTA KV SAAT CARI) ---
    async function refreshGoogleDriveVaultScreen() {
        const hintEl = document.getElementById('gd-origin-hint');
        if (hintEl && window.location && window.location.origin && window.location.origin !== 'null') {
            hintEl.textContent = window.location.origin;
        }
        await loadGoogleDriveConfigFromKv();
        renderDriveVaultList();
    }

    function normalizeVaultRecord(rawPlayerDoc, pkeyDoc = null) {
        const d = rawPlayerDoc && typeof rawPlayerDoc === 'object' ? rawPlayerDoc : {};
        const sd = d.saveData && typeof d.saveData === 'object' ? d.saveData : {};
        const pl = sd.player && typeof sd.player === 'object' ? sd.player : {};
        const accountId = String(d.accountId || sd.accountId || '').trim().toUpperCase();
        const activeKey = String(d.activeKey || (pkeyDoc && pkeyDoc.key) || '').trim().toUpperCase();
        return {
            accountId,
            activeKey,
            playerName: String(d.playerName || pl.name || 'Petualang ALTA'),
            level: Math.max(1, parseInt(d.level ?? pl.level, 10) || 1),
            gold: Math.max(0, Math.floor(Number(d.gold ?? pl.gold ?? 0) || 0)),
            unlockedFloor: Math.max(1, parseInt(d.unlockedFloor ?? pl.unlockedFloor, 10) || 1),
            job: String(pl.job || d.job || 'Adventurer'),
            autoApplyNewKey: d.autoApplyNewKey !== false,
            pkeyActive: pkeyDoc ? (pkeyDoc.active !== false) : true,
            updatedAt: Number(d.updatedAt || sd.savedAt || Date.now()),
            playerDoc: d,
            pkeyDoc: pkeyDoc || (activeKey ? {
                accountId,
                playerName: String(d.playerName || pl.name || 'Petualang ALTA'),
                active: true,
                autoApply: d.autoApplyNewKey !== false,
                createdAt: Date.now()
            } : null)
        };
    }

    async function gatherVaultSnapshotFromKv() {
        const [playerKeys, pkeyKeys] = await Promise.all([
            workerKvList('player:'),
            workerKvList('pkey:').catch(() => [])
        ]);
        const pkeyByAccount = Object.create(null);
        await runPool(pkeyKeys, 6, async (k) => {
            const v = await workerKvGet(k).catch(() => null);
            if (v && v.accountId) {
                const aid = String(v.accountId).trim().toUpperCase();
                pkeyByAccount[aid] = { ...v, key: k.replace(/^pkey:/, '') };
            }
        });
        const records = [];
        await runPool(playerKeys, 6, async (k) => {
            const d = await workerKvGet(k).catch(() => null);
            if (d && typeof d === 'object') {
                const aid = String(d.accountId || k.replace(/^player:/, '')).trim().toUpperCase();
                records.push(normalizeVaultRecord({ ...d, accountId: aid }, pkeyByAccount[aid] || null));
            }
        });
        records.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
        return records;
    }

    async function backupAllKeysToGoogleDrive(silent = false) {
        if (!isAuthorized()) return silent ? null : openScreen('sec-auth', '🔑 Kunci Master');
        if (isBusy) return;
        isBusy = true;
        try {
            if (!silent) setMsg('gd-vault-msg', 'Mengumpulkan seluruh Kunci Player & Save Pemain dari server...', false, true);
            await ensureAdminDriveToken(!silent);
            const records = await gatherVaultSnapshotFromKv();
            const payload = {
                format: 'ALTA_ADMIN_MASTER_VAULT_V1',
                exportedAt: Date.now(),
                exportedAtIso: new Date().toISOString(),
                totalAccounts: records.length,
                records
            };
            const uploaded = await driveUpsertJson(gdVaultFileId, GD_VAULT_FILE_NAME, payload, false);
            gdVaultFileId = uploaded.id;
            await workerKvSet('config:google_drive', {
                clientId: getActiveGdClientId(),
                vaultFileId: gdVaultFileId,
                updatedAt: Date.now()
            });
            gdCachedVaultRecords = records;
            markVaultDirty(false);
            updateGoogleDriveUiState();
            renderDriveVaultList();
            setMsg('gd-vault-msg', `✓ Brankas Master (${records.length} akun) berhasil di-backup ke Google Drive (${GD_VAULT_FILE_NAME})!`, false, silent);
        } catch (err) {
            if (!silent) setMsg('gd-vault-msg', 'Gagal backup brankas ke Drive: ' + err.message, true);
        } finally {
            isBusy = false;
        }
    }

    async function loadVaultListFromGoogleDrive() {
        try {
            setMsg('gd-vault-msg', 'Memuat ALTA_ADMIN_MASTER_VAULT.json dari Google Drive (0 bacaan KV)...', false, true);
            await ensureAdminDriveToken(true);
            let targetId = gdVaultFileId;
            if (!targetId) {
                const found = await driveFindFileByName(GD_VAULT_FILE_NAME);
                if (found && found.id) targetId = found.id;
            }
            if (!targetId) {
                return setMsg('gd-vault-msg', `File ${GD_VAULT_FILE_NAME} belum ditemukan di Google Drive Admin. Tekan "☁️ Backup Semua Kunci ke Google Drive" terlebih dahulu.`, true);
            }
            const parsed = await driveReadJson(targetId);
            gdVaultFileId = targetId;
            const list = Array.isArray(parsed && parsed.records) ? parsed.records : (Array.isArray(parsed) ? parsed : []);
            gdCachedVaultRecords = list.map(r => normalizeVaultRecord(r.playerDoc || r, r.pkeyDoc || null));
            const meta = document.getElementById('gd-vault-meta');
            if (meta && parsed && parsed.exportedAt) {
                meta.textContent = `Terakhir dimuat dari Drive · Backup ${new Date(parsed.exportedAt).toLocaleString('id-ID')} · ${gdCachedVaultRecords.length} akun tersedia (0 Kuota KV saat mencari).`;
            }
            renderDriveVaultList();
            setMsg('gd-vault-msg', `✓ ${gdCachedVaultRecords.length} akun & kunci dimuat dari Google Drive tanpa membaca KV!`, false, true);
        } catch (err) {
            setMsg('gd-vault-msg', 'Gagal memuat brankas dari Drive: ' + err.message, true);
        }
    }

    async function exportAdminVaultFallbackFile() {
        try {
            let records = gdCachedVaultRecords.slice();
            if (!records.length && isAuthorized()) {
                setMsg('gd-vault-msg', 'Mengambil data akun dari server untuk file brankas...', false, true);
                records = await gatherVaultSnapshotFromKv();
                gdCachedVaultRecords = records;
                renderDriveVaultList();
            } else if (!records.length && cachedPlayerRecords.length) {
                records = cachedPlayerRecords.map(r => normalizeVaultRecord(r, null));
            }
            const payload = {
                format: 'ALTA_ADMIN_MASTER_VAULT_V1',
                exportedAt: Date.now(),
                exportedAtIso: new Date().toISOString(),
                totalAccounts: records.length,
                records
            };
            const fname = `ALTA_VAULT_BACKUP_${new Date().toISOString().slice(0, 10)}.alta-vault`;
            downloadJsonBlob(fname, payload);
            setMsg('gd-vault-msg', `📤 File brankas ${fname} (${records.length} akun) berhasil disimpan!`);
        } catch (err) {
            setMsg('gd-vault-msg', 'Gagal ekspor brankas: ' + err.message, true);
        }
    }

    function triggerImportAdminVaultFile() {
        const inp = document.getElementById('inp-gd-import-vault');
        if (inp) {
            inp.value = '';
            inp.click();
        }
    }

    async function handleImportAdminVaultFile(ev) {
        const file = ev && ev.target && ev.target.files ? ev.target.files[0] : null;
        if (!file) return;
        try {
            const text = await file.text();
            const parsed = JSON.parse(text);
            const list = Array.isArray(parsed && parsed.records) ? parsed.records : (Array.isArray(parsed) ? parsed : []);
            if (!list.length) return setMsg('gd-vault-msg', 'File brankas kosong atau tidak valid.', true);
            gdCachedVaultRecords = list.map(r => normalizeVaultRecord(r.playerDoc || r, r.pkeyDoc || null));
            renderDriveVaultList();
            setMsg('gd-vault-msg', `📂 ${gdCachedVaultRecords.length} akun dimuat dari file brankas ke layar!`);
        } catch (err) {
            setMsg('gd-vault-msg', 'Gagal membaca file brankas: ' + err.message, true);
        }
    }

    function renderDriveVaultList() {
        const box = document.getElementById('gd-vault-list');
        const cntEl = document.getElementById('gd-vault-count');
        const massBtn = document.getElementById('btn-gd-mass-restore');
        if (!box) return;
        if (cntEl) cntEl.textContent = String(gdCachedVaultRecords.length);
        if (massBtn) massBtn.disabled = !(isAuthorized() && gdCachedVaultRecords.length > 0);

        if (!gdCachedVaultRecords.length) {
            box.innerHTML = '<div class="status-text">Belum ada data brankas di memori. Muat dari Google Drive atau impor file <code>.alta-vault</code>.</div>';
            return;
        }
        const q = String((document.getElementById('gd-vault-search') && document.getElementById('gd-vault-search').value) || '').trim().toLowerCase();
        const filtered = gdCachedVaultRecords.filter(r => {
            if (!q) return true;
            const hay = `${r.accountId} ${r.playerName} ${r.job} ${r.activeKey}`.toLowerCase();
            return hay.includes(q);
        });
        if (!filtered.length) {
            box.innerHTML = '<div class="status-text">Tidak ada akun di brankas Drive yang cocok dengan pencarian.</div>';
            return;
        }
        const ok = isAuthorized();
        box.innerHTML = filtered.map(r => {
            const aid = escapeHtml(r.accountId);
            const pname = escapeHtml(r.playerName);
            const akey = escapeHtml(r.activeKey || 'BELUM ADA KUNCI');
            const dt = r.updatedAt ? new Date(r.updatedAt).toLocaleString('id-ID') : '-';
            const hasFull = Boolean(r.playerDoc && r.playerDoc.saveData && r.playerDoc.saveData.player);
            return `
                <div class="card">
                    <div class="row" style="margin-bottom:4px;">
                        <strong>🗝️ ${pname}</strong>
                        <span class="pill pill-ok">Lv.${r.level} · 🪙 ${Number(r.gold || 0).toLocaleString('id-ID')}</span>
                    </div>
                    <div class="mono status-text" style="background:none;border:none;padding:0;margin-bottom:4px;">
                        ID: ${aid} · ${escapeHtml(r.job)} · Lt.${r.unlockedFloor} · Sync: ${escapeHtml(dt)}
                    </div>
                    <code class="mono key-badge">${akey}</code>
                    <div class="row-wrap">
                        <button type="button" class="btn btn-sm btn-cyan" data-kv-admin-btn ${ok && r.activeKey ? '' : 'disabled'} data-gd-pull-key="${aid}">🔑 Tarik Kunci Saja</button>
                        <button type="button" class="btn btn-sm btn-emerald" data-kv-admin-btn ${ok && hasFull ? '' : 'disabled'} data-gd-pull-full="${aid}">♻️ Tarik Kunci + Full Data</button>
                    </div>
                </div>
            `;
        }).join('');

        box.querySelectorAll('[data-gd-pull-key]').forEach(b => b.addEventListener('click', () => pullVaultKeyOnly(b.getAttribute('data-gd-pull-key'))));
        box.querySelectorAll('[data-gd-pull-full]').forEach(b => b.addEventListener('click', () => pullVaultKeyAndFullData(b.getAttribute('data-gd-pull-full'))));
    }

    async function pullVaultKeyOnly(accountId) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const rec = gdCachedVaultRecords.find(r => r.accountId === accountId);
        if (!rec || !rec.activeKey) return setMsg('gd-vault-msg', `Kunci untuk ${accountId} tidak ditemukan di brankas.`, true);
        try {
            const existing = (await workerKvGet(`player:${accountId}`).catch(() => null)) || {};
            await workerKvSet(`pkey:${rec.activeKey}`, {
                ...(rec.pkeyDoc || {}),
                accountId,
                playerName: rec.playerName,
                active: rec.pkeyActive !== false,
                autoApply: true,
                restoredFromVaultAt: Date.now(),
                createdAt: (rec.pkeyDoc && rec.pkeyDoc.createdAt) || Date.now()
            });
            await workerKvSet(`player:${accountId}`, {
                ...existing,
                accountId,
                playerName: existing.playerName || rec.playerName,
                activeKey: rec.activeKey,
                autoApplyNewKey: true,
                keyRotatedAt: Date.now(),
                updatedAt: existing.updatedAt || Date.now()
            });
            broadcastAltaSync('PLAYER_KEY_RESTORED', { accountId });
            setMsg('gd-vault-msg', `🔑 Kunci (${rec.activeKey}) untuk ${accountId} berhasil ditarik & diterapkan ke server!`);
        } catch (err) {
            setMsg('gd-vault-msg', 'Gagal menarik kunci: ' + err.message, true);
        }
    }

    async function restoreSingleVaultRecordFull(rec) {
        const aid = rec.accountId;
        if (rec.activeKey) {
            await workerKvSet(`pkey:${rec.activeKey}`, {
                ...(rec.pkeyDoc || {}),
                accountId: aid,
                playerName: rec.playerName,
                active: rec.pkeyActive !== false,
                autoApply: true,
                restoredFromVaultAt: Date.now(),
                createdAt: (rec.pkeyDoc && rec.pkeyDoc.createdAt) || Date.now()
            });
        }
        const baseDoc = (rec.playerDoc && typeof rec.playerDoc === 'object') ? rec.playerDoc : {};
        const saveData = baseDoc.saveData ? JSON.parse(JSON.stringify(baseDoc.saveData)) : null;
        await workerKvSet(`player:${aid}`, {
            ...baseDoc,
            accountId: aid,
            playerName: rec.playerName,
            level: rec.level,
            gold: rec.gold,
            unlockedFloor: rec.unlockedFloor,
            activeKey: rec.activeKey || baseDoc.activeKey || '',
            autoApplyNewKey: true,
            saveData: saveData || baseDoc.saveData,
            forceCloudRestore: true,
            restoredAt: Date.now(),
            updatedAt: Date.now()
        });
    }

    async function pullVaultKeyAndFullData(accountId) {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        const rec = gdCachedVaultRecords.find(r => r.accountId === accountId);
        if (!rec) return;
        const okConfirm = window.confirm(`Pulihkan KUNCI dan SELURUH SAVE DATA milik ${rec.playerName} (${accountId}) dari brankas Drive ke server?`);
        if (!okConfirm) return;
        try {
            await restoreSingleVaultRecordFull(rec);
            setMsg('gd-vault-msg', `♻️ Akun ${accountId} (${rec.playerName}, Lv.${rec.level}) berhasil dipulihkan penuh ke server dengan Force Cloud Restore!`);
        } catch (err) {
            setMsg('gd-vault-msg', 'Gagal memulihkan full data: ' + err.message, true);
        }
    }

    async function massRestoreVaultToServer() {
        if (!isAuthorized()) return openScreen('sec-auth', '🔑 Kunci Master');
        if (!gdCachedVaultRecords.length) return;
        const okConfirm = window.confirm(`PERINGATAN MASS RESTORE:\n\nAnda akan menimpa & memulihkan ${gdCachedVaultRecords.length} akun beserta Kunci dan Full Save Data dari Brankas Drive ke server (Force Cloud Restore).\n\nYakin lanjutkan?`);
        if (!okConfirm) return;
        if (isBusy) return;
        isBusy = true;
        let done = 0;
        try {
            setMsg('gd-vault-msg', `Memulihkan massal ${gdCachedVaultRecords.length} akun ke server...`, false, true);
            await runPool(gdCachedVaultRecords, 4, async (rec) => {
                await restoreSingleVaultRecordFull(rec);
                done++;
                setMsg('gd-vault-msg', `Memulihkan akun... (${done}/${gdCachedVaultRecords.length})`, false, true);
            });
            setMsg('gd-vault-msg', `🚀 Mass Restore selesai! ${done} akun & kunci dipulihkan ke server.`);
        } catch (err) {
            setMsg('gd-vault-msg', `Mass Restore terhenti di ${done}/${gdCachedVaultRecords.length}: ${err.message}`, true);
        } finally {
            isBusy = false;
        }
    }

