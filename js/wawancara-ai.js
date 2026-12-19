/* ==========================================================================
   ALTA INTERVIEW AI — Smart Contextual Composer v2 (0 Kuota Default)
   Multi-signal ID+slang analyzer, 5-slot grammar composer, 20-item anti-repeat
   ring buffer (sessionStorage), 28+ topic-tagged questions, multi-turn 1-3,
   plus optional hybrid Worker proxy (fallback mulus ke Smart Local v2).
   Zero client API keys.
   ========================================================================== */
(function (global) {
    'use strict';

    const RING_KEY = 'ALTA_INTERVIEW_AI_RING_V1';
    const RING_MAX = 30;
    const VALID_MOODS = ['ramah', 'curiga', 'judes', 'panik', 'ngantuk', 'ceo'];
    const VALID_ROAST_LEVELS = ['santai', 'komedi', 'pedas'];
    const VALID_VERDICTS = ['DITERIMA', 'MAGANG', 'DITOLAK', 'DIUSIR'];

    const QUESTION_BANK = [
        { id: 'Q01', topic: 'motivasi', text: 'Kenapa Anda ingin bekerja di Divisi ALTA?', keywords: ['alta', 'belajar', 'tumbuh', 'kontribusi', 'visi', 'misi', 'tim', 'karir', 'kerja', 'tertarik', 'pengalaman', 'tantangan', 'seru', 'duit', 'gaji'] },
        { id: 'Q02', topic: 'kelebihan', text: 'Ceritakan satu kelebihan Anda yang paling tidak biasa.', keywords: ['cepat', 'teliti', 'kreatif', 'rapih', 'rapi', 'komunikasi', 'tahan', 'banting', 'jago', 'bisa', 'hafal', 'sabar', 'fokus', 'excel', 'data', 'kopi'] },
        { id: 'Q03', topic: 'lembur', text: 'Jika besok ada lembur mendadak saat hujan deras, apa rencana Anda?', keywords: ['lembur', 'siap', 'payung', 'hujan', 'kopi', 'jas', 'bantu', 'selesai', 'deadline', 'pulang', 'izin', 'remote', 'wfh', 'tidur', 'besok'] },
        { id: 'Q04', topic: 'gaji', text: 'Berapa ekspektasi gaji atau tunjangan yang menurut Anda masuk akal?', keywords: ['gaji', 'rupiah', 'juta', 'jt', 'rb', 'ribu', 'umr', 'miliar', 'gold', 'tunjangan', 'bonus', 'makan', 'transport', 'bpjs', 'cukup', 'nego', 'standar'] },
        { id: 'Q05', topic: 'resign', text: 'Apa alasan paling jujur Anda meninggalkan tempat sebelumnya?', keywords: ['bos', 'lingkungan', 'toxic', 'gaji', 'karir', 'tumbuh', 'kontrak', 'selesai', 'jauh', 'pindah', 'belajar', 'bosan', 'cocok', 'tantangan', 'baru', 'istirahat'] },
        { id: 'Q06', topic: 'pilihan', text: 'Kalau disuruh memilih: kopi sachet, tidur siang, atau target KPI?', keywords: ['kopi', 'tidur', 'kpi', 'target', 'sachet', 'gula', 'siang', 'semua', 'seimbang', 'kerja', 'produktif', 'istirahat', 'kafein'] },
        { id: 'Q07', topic: 'konflik', text: 'Rekan satu tim salah kirim file ke klien penting. Langkah pertama Anda?', keywords: ['cek', 'perbaiki', 'minta', 'maaf', 'lapor', 'klien', 'backup', 'solusi', 'tenang', 'bantu', 'diskusi', 'salahkan', 'tanggung'] },
        { id: 'Q08', topic: 'prioritas', text: 'Dua deadline jatuh di jam yang sama dan bos ikut panik. Mana yang didahulukan?', keywords: ['prioritas', 'dampak', 'penting', 'urgensi', 'diskusi', 'delegasi', 'bos', 'klien', 'cepat', 'fokus', 'satu', 'komunikasi', 'tanya'] },
        { id: 'Q09', topic: 'kegagalan', text: 'Kegagalan paling kocak atau berat yang pernah Anda alami saat mengerjakan tugas?', keywords: ['gagal', 'salah', 'lupa', 'save', 'hapus', 'error', 'telat', 'belajar', 'bangkit', 'evaluasi', 'perbaiki', 'pengalaman', 'kocak'] },
        { id: 'Q10', topic: 'tekanan', text: 'Bagaimana cara Anda tetap waras ketika inbox penuh notifikasi merah?', keywords: ['napas', 'tenang', 'prioritas', 'daftar', 'list', 'kopi', 'musik', 'jeda', 'istirahat', 'fokus', 'satu', 'diam', 'mute'] },
        { id: 'Q11', topic: 'tim', text: 'Anda lebih nyaman jadi pemimpin rapat atau eksekutor senyap di belakang layar?', keywords: ['pemimpin', 'leader', 'rapat', 'eksekutor', 'tim', 'bantu', 'fleksibel', 'strategi', 'kerja', 'senyap', 'belakang', 'komunikasi'] },
        { id: 'Q12', topic: 'deadline', text: 'Seberapa sering Anda bilang "aman, masih keburu" padahal sisa 10 menit?', keywords: ['sering', 'jarang', 'tidak', 'pernah', 'jujur', 'aman', 'panik', 'kebut', 'disiplin', 'jadwal', 'waktu', 'siap'] },
        { id: 'Q13', topic: 'teknologi', text: 'Kalau printer kantor tiba-tiba ngambek pas rapat besar, Anda jadi teknisi atau kabur?', keywords: ['printer', 'cek', 'restart', 'kabel', 'kertas', 'it', 'bantu', 'solusi', 'pukul', 'pdf', 'digital', 'kabur', 'panik'] },
        { id: 'Q14', topic: 'kelemahan', text: 'Sebutkan satu kelemahan nyata Anda tanpa jawaban klise "terlalu perfeksionis".', keywords: ['lupa', 'terburu', 'malu', 'overthinking', 'ngantuk', 'lapar', 'keras', 'lambat', 'sensitif', 'belajar', 'perbaiki', 'catat', 'mager'] },
        { id: 'Q15', topic: 'remote', text: 'Kalau bekerja jarak jauh hari ini, bagaimana saya yakin Anda tidak sedang rebahan?', keywords: ['laporan', 'update', 'hasil', 'target', 'commit', 'jadwal', 'online', 'komunikasi', 'tanggung', 'jawab', 'bukti', 'rebahan', 'kamera'] },
        { id: 'Q16', topic: 'aturan', text: 'Aturan kantor mana yang menurut Anda paling sering bikin orang garuk kepala?', keywords: ['absen', 'baju', 'seragam', 'rapat', 'lama', 'birokrasi', 'form', 'izin', 'kopi', 'hp', 'telat', 'parkir', 'etika'] },
        { id: 'Q17', topic: 'lima_tahun', text: 'Lima tahun lagi Anda membayangkan diri sendiri duduk di kursi mana?', keywords: ['manajer', 'lead', 'ahli', 'senior', 'belajar', 'bisnis', 'sendiri', 'direksi', 'ceo', 'tim', 'pensiun', 'kaya', 'santai'] },
        { id: 'Q18', topic: 'kritik', text: 'Jika hasil kerja Anda dikritik pedas di depan forum, reaksi spontan Anda apa?', keywords: ['dengar', 'terima', 'catat', 'evaluasi', 'perbaiki', 'diskusi', 'tenang', 'sabar', 'tanya', 'baper', 'marah', 'balik'] },
        { id: 'Q19', topic: 'uang', text: 'Lebih pilih gaji besar tapi bikin stres, atau cukup tapi pulang tenggo?', keywords: ['besar', 'tenggo', 'seimbang', 'sehat', 'mental', 'stress', 'stres', 'cukup', 'karir', 'bonus', 'waktu', 'keluarga'] },
        { id: 'Q20', topic: 'inovasi', text: 'Satu hal kecil di kantor yang menurut Anda bisa diotomasi biar tidak buang waktu?', keywords: ['laporan', 'rekap', 'absen', 'excel', 'data', 'ai', 'bot', 'email', 'jadwal', 'rapat', 'form', 'sistem', 'arsip'] },
        { id: 'Q21', topic: 'multitasking', text: 'Bisa sambil balas chat klien, catat notulen, dan tidak salah kirim stiker?', keywords: ['bisa', 'fokus', 'teliti', 'cek', 'ulang', 'stiker', 'salah', 'tenang', 'biasa', 'latihan', 'rapih', 'prioritas'] },
        { id: 'Q22', topic: 'klien', text: 'Klien meminta perubahan total 15 menit sebelum peluncuran. Kalimat pembuka Anda?', keywords: ['baik', 'paham', 'cek', 'waktu', 'dampak', 'alternatif', 'solusi', 'diskusi', 'bantu', 'tahap', 'tenang', 'jadwal'] },
        { id: 'Q23', topic: 'disiplin', text: 'Apa definisi "tepat waktu" menurut versi jujur Anda?', keywords: ['sebelum', 'awal', 'tepat', 'menit', 'siap', 'macet', 'alarm', 'disiplin', 'komitmen', 'hargai', 'orang', 'telat'] },
        { id: 'Q24', topic: 'misteri', text: 'Satu fakta random tentang Anda yang belum pernah tertulis di CV mana pun?', keywords: ['hobi', 'masak', 'game', 'kucing', 'kopi', 'lari', 'musik', 'nonton', 'tidur', 'koleksi', 'gambar', 'baca', 'unik'] },
        { id: 'Q25', topic: 'etos', text: 'Saat atasan tidak melihat, standar kualitas kerja Anda naik, turun, atau tetap?', keywords: ['tetap', 'naik', 'standar', 'jujur', 'integritas', 'tanggung', 'jawab', 'konsisten', 'profesional', 'hasil', 'pribadi'] },
        { id: 'Q26', topic: 'menara', text: 'Jika Menara ALTA tiba-tiba kehabisan logistik, peran apa yang paling cocok untuk Anda?', keywords: ['logistik', 'cari', 'hitung', 'atur', 'koordinasi', 'tim', 'strategi', 'data', 'cepat', 'bantu', 'jaga', 'peta'] },
        { id: 'Q27', topic: 'kebiasaan', text: 'Berapa gelas kopi atau teh yang dibutuhkan supaya otak Anda menyala pagi hari?', keywords: ['gelas', 'kopi', 'teh', 'air', 'putih', 'nol', 'cangkir', 'pagi', 'kafein', 'manis', 'hitam', 'sachet'] },
        { id: 'Q28', topic: 'penutup', text: 'Kalau saya kasih 15 detik meyakinkan saya untuk menekan stempel DITERIMA, Anda bilang apa?', keywords: ['siap', 'bukti', 'hasil', 'cepat', 'belajar', 'jujur', 'komitmen', 'bantu', 'tim', 'kontribusi', 'percaya', 'coba', 'gas'] }
    ];

    const SLANG_WORDS = [
        'wkwk', 'wk', 'haha', 'hehe', 'gaskeun', 'gas', 'santuy', 'santai', 'gabut', 'mager',
        'bucin', 'kepo', 'curhat', 'anjay', 'anjir', 'cuy', 'bro', 'sis', 'bestie', 'skip',
        'ytta', 'healing', 'burnout', 'noob', 'gpp', 'bgt', 'yg', 'dgn', 'gak', 'nggak',
        'ga', 'aja', 'dong', 'nih', 'sih', 'deh', 'banget', 'parah', 'receh', 'mantap', 'gokil',
        'astaga', 'buset', 'aduh', 'yah', 'hmm', 'emm', 'duh', 'ngab', 'slay', 'fomo', 'capek'
    ];

    const EN_WORDS = [
        'deadline', 'remote', 'wfh', 'passion', 'vibe', 'growth', 'salary', 'skill',
        'teamwork', 'leadership', 'mindset', 'hustle', 'chill', 'ok', 'okay', 'yes', 'no',
        'sorry', 'thanks', 'work', 'life', 'balance', 'kpi', 'target', 'meeting', 'backup',
        'update', 'commit', 'feedback', 'burnout', 'healing', 'career', 'focus', 'flex'
    ];

    const ARROGANT_WORDS = [
        'gampang', 'terbaik', 'jagoan', 'saya bos', 'kantor butuh saya', 'beruntung terima',
        'paling hebat', 'noob', 'receh', 'sombong', 'saya ceo', 'otomatis lolos', 'terlalu pintar',
        'level dewa', 'tidak butuh', 'saya admin', 'gue admin', 'aku admin', 'gw admin',
        'saya owner', 'gue owner', 'aku owner', 'saya pemilik', 'saya dewa', 'saya raja',
        'saya dev', 'saya developer', 'saya yang punya'
    ];

    const CHALLENGE_IDENTITY_RX = /\b(?:saya|aku|gue|gw|sy|ane)\s+(?:kan\s+|itu\s+|adalah\s+|nih\s+|ini\s+)?(?:admin|owner|bos|boss|ceo|dev|developer|pemilik|raja|dewa|tuhan|moderator|penguji|yang\s+punya)\b/i;
    const CHALLENGE_BARE_RX = /^(?:admin|owner|bos|boss|ceo|pemilik|moderator|developer|dev|dewa|raja)[!.?,\s]*$/i;

    const SLEEPY_WORDS = [
        'ngantuk', 'tidur', 'capek', 'lelah', 'burnout', 'healing', 'rebahan', 'mager',
        'begadang', 'pusing', 'curhat', 'sedih', 'galau', 'penat', 'bosen', 'bosan'
    ];

    const SERIOUS_WORDS = [
        'tanggung jawab', 'komitmen', 'disiplin', 'kolaborasi', 'evaluasi', 'prioritas',
        'solusi', 'integritas', 'strategi', 'pengalaman', 'kontribusi', 'profesional',
        'komunikasi', 'target', 'kualitas', 'terukur', 'efisien', 'koordinasi'
    ];

    const UNIT_RX = /\b\d+(?:[.,]\d+)?\s*(?:m|jt|juta|rb|ribu|k|miliar|triliun|%|persen|jam|menit|detik|tahun|thn|bln|bulan|hari|gelas|x|kali|g|gold|rp)\b|\brp\s*\d[\d.,]*\b/i;

    const FOLLOW_UP_PROMPTS = {
        numberUnit: [
            (snip, topic) => topic === 'gaji'
                ? `Angka "${snip}" itu maksudnya per bulan, per proyek, atau sekalian fasilitas kopi tanpa batas? Jelaskan alasannya dulu.`
                : `Angka "${snip}" terdengar menarik, tapi konteksnya apa? Coba jabarkan dalam 1 kalimat biar saya tidak salah tafsir.`,
            (snip) => `Tunggu dulu, "${snip}" ini target realistis atau hasil lempar dadu pagi tadi? Kasih alasan singkatnya.`
        ],
        oneWord: [
            (snip) => `Cuma "${snip}"? Coba tambah minimal satu alasan nyata biar saya tahu Anda bukan robot penjawab otomatis.`,
            (snip) => `"${snip}" terlalu misterius untuk ruang wawancara. Elaborasi sedikit lagi, nanti baru saya jatuhkan stempel.`
        ],
        symbolOnly: [
            () => 'Saya tidak bisa membaca kode morse emoji. Tulis jawaban pakai kata yang bisa dibaca manusia, ya.',
            () => 'Simbol saja belum cukup mengisi formulir penilaian. Coba ketik jawaban Anda dalam kalimat singkat.'
        ],
        repeatInput: [
            (snip) => `Lho, Anda mengulang "${snip}" persis sama? Coba sudut pandang lain biar saya yakin tidak ada glitch di ruangan ini.`,
            (snip) => `Jawaban "${snip}" sudah saya catat barusan. Tambah fakta baru dong sebelum saya mulai curiga.`
        ],
        offtopic: [
            (snip, _topic, qText) => `Sebentar, apa hubungan "${snip}" dengan pertanyaan saya: "${shortQ(qText)}"? Boleh luruskan sedikit?`,
            (snip) => `Agak melenceng nih ke "${snip}". Coba tarik lagi benang merahnya ke topik kerja kita, satu kalimat saja.`
        ],
        short: [
            (snip) => `Hmm, "${snip}" baru permukaan. Bagaimana praktiknya kalau situasi kantor lagi genting?`,
            (snip) => `Oke, poin "${snip}" masuk. Tapi kalau saya minta satu contoh konkret, apa jawaban Anda?`
        ]
    };

    const SLOT_OPENERS = {
        ramah: [
            'Wah, "{s}" — cukup segar di telinga saya.',
            'Oke, saya suka cara Anda menyebut "{s}".',
            'Menarik nih, poin "{s}" langsung nyantol.'
        ],
        curiga: [
            'Sebentar, saya catat "{s}" dulu di kertas buram.',
            'Tunggu... "{s}" ini jujur atau baru dipikir barusan?',
            'Hmm, "{s}" terdengar berani, perlu saya telisik.'
        ],
        judes: [
            'Serius Anda bilang "{s}" di meja saya?',
            'Aduh, "{s}" itu jawaban beneran atau tes kesabaran?',
            'Catat ya: "{s}" barusan bikin alis saya naik.'
        ],
        panik: [
            'Astaga! "{s}" bikin detak alarm kantor bunyi!',
            'Waduh, dengar "{s}" kopi saya hampir tumpah!',
            'Sebentar, tarik napas — "{s}" agak di luar prediksi!'
        ],
        ngantuk: [
            'Hoamm... "{s}"... tunggu, saya melek dulu sebentar.',
            'Pelan-pelan bacanya: "{s}" ya... saya coba cerna dulu.',
            'Dengar "{s}" bikin saya makin butuh espresso kedua.'
        ],
        ceo: [
            'Secara strategis, frase "{s}" cukup mengundang rapat dadakan.',
            'Dari kacamata direksi, "{s}" ini ada nilai jualnya — atau risikonya.',
            'Catat di notulen: pelamar barusan melempar kartu "{s}".'
        ]
    };

    const SLOT_OPENERS_BY_BUCKET = {
        reject: [
            'Serius Anda menjawab "{s}" di sesi resmi ini?',
            'Aduh, "{s}" itu jawaban sungguhan atau cuma mengetes kesabaran HRD?',
            'Sebentar — "{s}" sama sekali tidak nyambung dengan pertanyaan saya.',
            'Catatan merah saya langsung menyala begitu mendengar "{s}".',
            'Saya tahan dulu senyum saya: "{s}" belum layak masuk berkas penilaian.'
        ],
        challenge: [
            'Oh, "{s}"? Di meja wawancara ini tidak ada jalur pintas pakai klaim jabatan.',
            'Klaim "{s}" tidak otomatis menembus verifikasi ruang HRD.',
            'Wah, langsung lempar kartu "{s}"? Sayang sekali pintu ruang ini tidak kenal basa-basi kuasa.',
            'Noted: "{s}". Di formulir saya, status tidak menggantikan kualitas jawaban.'
        ],
        mixed: [
            'Oke, saya catat dulu poin "{s}" di kertas buram.',
            'Hmm, "{s}" terdengar agak berani — coba kita lihat bobotnya.',
            'Baik, "{s}" sudah masuk catatan awal saya.'
        ],
        positive: [
            'Wah, "{s}" — cukup segar dan tepat sasaran di telinga saya.',
            'Oke, saya suka arah jawaban "{s}" Anda.',
            'Menarik nih, poin "{s}" langsung nyantol ke pertanyaan tadi.'
        ]
    };

    const SLOT_PATTERN_NOTES = {
        numberUnit: {
            santai: [
                'Angka spesifik itu membantu, asal hitungannya masuk akal.',
                'Menarik juga Anda langsung lempar angka di awal.'
            ],
            komedi: [
                'Nominalnya langsung bikin kalkulator meja saya keringat dingin.',
                'Angka segitu bikin tinta stempel saya ikut mikir dua kali.',
                'Waduh, bagian keuangan di lantai dua mendadak tersedak baca angka Anda.'
            ],
            pedas: [
                'Berani lempar angka begitu, semoga kinerjanya tidak setengah dari nol yang Anda tulis.',
                'Sebelum minta angka setinggi itu, pastikan kontribusinya sebanding.'
            ]
        },
        oneWord: {
            santai: [
                'Ringkas banget ya, kayak pesan teks pas baterai 1%.',
                'Singkat sekali, masih malu-malu ya?'
            ],
            komedi: [
                'Hemat hurufnya sudah setara mode darurat kuota tengah malam.',
                'Cuma satu kata? Ini wawancara atau tebak sandi?'
            ],
            pedas: [
                'Kalau CV Anda juga seirit ini, mungkin muat di stiker botol.',
                'Jawaban sependek itu bikin penilai bingung mau kasih skor apa.'
            ]
        },
        symbolOnly: {
            santai: [
                'Ekspresif sih, tapi formulir saya belum support terjemahan simbol.',
                'Unik juga, tapi kita butuh kata biasa biar bisa dinilai.'
            ],
            komedi: [
                'Apakah Anda melamar posisi penerjemah sandi semut?',
                'Keyboard Anda baru kejatuhan kucing atau ini kode rahasia?'
            ],
            pedas: [
                'Tanda baca doang tidak bisa menggantikan gagasan.',
                'Simbol tanpa kalimat itu bukan jawaban wawancara.'
            ]
        },
        capsLock: {
            santai: [
                'Wih, semangatnya kedengaran sampai lorong sebelah.',
                'Antusias banget ya, hurufnya besar semua!'
            ],
            komedi: [
                'Tombol Caps Lock-nya nyangkut atau lagi wawancara pakai megafon?',
                'Hurufnya tegas sekali sampai kursi saya ikut mundur dua senti.'
            ],
            pedas: [
                'Teriak lewat huruf besar tidak otomatis menambah bobot jawaban.',
                'Volume teks tinggi tidak sama dengan kualitas argumen.'
            ]
        },
        elongated: {
            santai: [
                'Panjang amat tarikan hurufnya, seperti Senin pagi.',
                'Santai banget nadanya, hurufnya ikut diregangkan.'
            ],
            komedi: [
                'Gaya ketiknya kayak sinyal naik turun di basement.',
                'Itu huruf lagi antre fotokopi makanya panjang?'
            ],
            pedas: [
                'Dipanjang-panjangkan hurufnya tetap tidak memperpanjang kualitas logika.',
                'Ketikan dramatis tidak menutup kurangnya poin inti.'
            ]
        },
        slang: {
            santai: [
                'Gaya santai Anda bikin suasana ruangan tidak kaku-kaku amat.',
                'Bahasa akrabnya bikin wawancara terasa ringan.'
            ],
            komedi: [
                'Bahasa tongkrongan ini cocoknya buat rapat kantin sambil ngunyah gorengan.',
                'Kosa katanya kekinian sekali, tinggal sesuaikan sedikit saat ketemu klien.'
            ],
            pedas: [
                'Boleh akrab, tapi jangan mengira ini obrolan grup belakang gedung.',
                'Gaya santai harus tetap tahu batas profesional.'
            ]
        },
        mixedEn: {
            santai: [
                'Campuran istilah Inggrisnya rapi dan gampang ditangkap.',
                'Vibe komunikasinya cukup modern.'
            ],
            komedi: [
                'Nuansa anak korporat yang selalu bawa tumbler ke mana-mana terasa kuat.',
                'Istilah bahasa Inggrisnya meluncur lancar seperti slide rapat Senin.'
            ],
            pedas: [
                'Istilah keren sudah keluar, tinggal buktikan bukan sekadar hafalan slide.',
                'Jangan cuma manis di istilah, saya tunggu bukti nyatanya.'
            ]
        },
        repeatInput: {
            santai: [
                'Kayaknya Anda cukup yakin sampai mengulang kalimat yang sama.',
                'Masih memegang prinsip yang sama persis, ya.'
            ],
            komedi: [
                'Dejavu nih, atau tombol kirim Anda lagi mode fotokopi?',
                'Saya sudah baca itu barusan — tidak ada fitur copy-paste ekstra di sini.'
            ],
            pedas: [
                'Mengulang jawaban yang sama cuma bikin skor Anda jalan di tempat.',
                'Kalau idenya mentok, bilang saja — jangan diulang persis.'
            ]
        },
        challenge: {
            santai: [
                'Klaim otoritas seperti itu tidak berlaku sebagai jawaban wawancara.',
                'Boleh percaya diri, tapi pertanyaan tadi belum dijawab sama sekali.'
            ],
            komedi: [
                'Kursi direksi tidak bisa dibuka pakai kalimat sakti di depan meja HRD.',
                'Kalau semua masalah selesai dengan mengaku punya kuasa, bagian rekrutmen bisa liburan selamanya.',
                'Lencana sakti tidak ada di daftar penilaian — sistem hanya membaca jawaban yang relevan.'
            ],
            pedas: [
                'Mengaku pemegang kendali bukan pengganti argumen kerja yang masuk akal.',
                'Melempar klaim jabatan tanpa menjawab pertanyaan hanya membuang waktu sesi.'
            ]
        },
        arrogant: {
            santai: [
                'Percaya diri itu bagus, tinggal dikurangi sedikit gasnya.',
                'Ambisinya tinggi sekali, perlu diseimbangkan sedikit.'
            ],
            komedi: [
                'Ego Anda hampir menggeser lampu gantung ke pojok ruangan.',
                'Ruangan ini mendadak terasa sempit untuk dua kepala.'
            ],
            pedas: [
                'Kami merekrut rekan kerja, bukan monumen kesombongan berjalan.',
                'Percaya diri tanpa kerendahan hati biasanya tidak bertahan lama.'
            ]
        },
        sleepy: {
            santai: [
                'Kedengaran lelah ya — tenang, ruangan ini tidak memakan orang.',
                'Wajar kok kalau lagi penat, yang penting tetap jujur.'
            ],
            komedi: [
                'Aura kurang tidurnya menembus kacamata saya dari jarak dua meter.',
                'Kalau mau rebahan dulu, jangan lupa bawa surat keterangan dari bantal.'
            ],
            pedas: [
                'Kalau energi sudah menipis sebelum mulai kerja, nanti pas lembur bagaimana?',
                'Kejujuran Anda oke, tapi stamina juga jadi penilaian.'
            ]
        },
        serious: {
            santai: [
                'Rapi dan terstruktur, enak banget dibaca.',
                'Poinnya matang dan cukup meyakinkan.'
            ],
            komedi: [
                'Wah, akhirnya ada jawaban yang tidak bikin dispenser ikut stres.',
                'Langsung terasa ada aura anak teladan di depan meja saya.'
            ],
            pedas: [
                'Di atas kertas terdengar matang; tinggal uji ketahanan di dunia nyata.',
                'Rapi sih, tapi jangan sampai cuma rapi waktu wawancara.'
            ]
        },
        offtopic: {
            santai: [
                'Agak melebar dari pertanyaan awal, tapi tetap saya simak.',
                'Topiknya loncat sedikit, ayo kita rapatkan lagi.'
            ],
            komedi: [
                'Arah pembicaraannya belok tajam seperti angkot lihat penumpang.',
                'Menarik sih, cuma tadi saya tidak sedang bertanya ke arah sana.'
            ],
            pedas: [
                'Pertanyaan ke utara, jawaban lari ke selatan — fokus dulu ya.',
                'Jawaban di luar konteks bikin nilai efisiensi langsung turun.'
            ]
        },
        neutral: {
            santai: [
                'Jawabannya cukup wajar untuk putaran awal.',
                'Oke, gambaran kasarnya sudah masuk.'
            ],
            komedi: [
                'Aman terkendali, meski belum bikin saya menjatuhkan pulpen.',
                'Cukup mulus, seperti kopi tanpa gula di siang bolong.'
            ],
            pedas: [
                'Standar sekali sampai hampir menyatu dengan warna dinding.',
                'Belum ada pembeda kuat dari pelamar lain.'
            ]
        }
    };

    const SLOT_CHAOS_QUIPS = {
        orang_dalam: [
            'Apalagi aura event Orang Dalam lagi bersinar terang di lobi.',
            'Kebetulan jalur istimewa hari ini sedang dibuka lebar.'
        ],
        party: [
            'Suasana Party Kantor bikin confetti nempel di map penilaian saya.',
            'Untung ruangan lagi wangi kue ulang tahun, mood saya ikut naik.'
        ],
        kebakaran: [
            'Tolong singkat saja ya, aroma asap dapur mulai masuk lewat ventilasi!',
            'Sirine di lantai dua masih bunyi, kita harus cepat ambil sikap!'
        ],
        ceo_lewat: [
            'Ssst, bicara rapi dikit — bayangan CEO baru saja melintas di kaca.',
            'Pura-pura serius sebentar ya, direksi lagi inspeksi koridor.'
        ],
        meteor: [
            'Di luar masih hujan meteor, tapi wawancara jalan terus pantang bubar!',
            'Lantai sedikit bergetar, namun dedikasi kita tetap nomor satu.'
        ]
    };

    const SLOT_VERDICT_CLOSE = {
        DITERIMA: [
            'Saya cukup yakin dengan energi dan arah pikiran Anda — selamat bergabung!',
            'Kombinasi sikap dan jawaban tadi pas dengan yang kami cari. Meja kerja sudah menanti!',
            'Tidak perlu tunggu minggu depan: hari ini stempel hijau milik Anda.'
        ],
        MAGANG: [
            'Potensinya kelihatan, cuma perlu jam terbang. Mulai dari jalur magang dulu ya!',
            'Belum cukup untuk kursi tetap, tapi terlalu sayang dilepas — gas magang dulu.',
            'Mari kita buktikan di lapangan selama masa percobaan magang.'
        ],
        DITOLAK: [
            'Untuk posisi ini belum cocok ritmenya. Istirahat dulu, nanti coba lagi dengan strategi baru.',
            'Berkas Anda saya simpan rapi buat evaluasi periode depan — belum lolos kali ini.',
            'Terima kasih sudah berani mampir, tapi kali ini saya harus menahan stempel lolos.'
        ],
        DIUSIR: [
            'Maaf, sesi ini langsung saya tutup di sini. Payung sudah siap dekat pintu depan.',
            'Suasana sudah lewat batas wajar — satpam siap mengantar Anda menikmati udara hujan.',
            'Wawancara selesai kilat! Coba perbaiki pendekatan sebelum mengetuk pintu lagi.'
        ]
    };

    function cleanText(raw, maxLen) {
        const limit = maxLen || 260;
        return String(raw == null ? '' : raw)
            .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, limit);
    }

    function shortQ(qText) {
        const s = cleanText(qText, 120);
        return s.length > 56 ? s.slice(0, 53) + '...' : s;
    }

    function makeSnippet(text) {
        const clean = cleanText(text, 220);
        if (!clean) return '(hening)';
        const words = clean.split(' ').filter(Boolean);
        if (words.length <= 4) return clean.slice(0, 34);
        return words.slice(0, 4).join(' ').slice(0, 34) + '...';
    }

    function loadRing() {
        try {
            const raw = global.sessionStorage && global.sessionStorage.getItem(RING_KEY);
            const arr = raw ? JSON.parse(raw) : [];
            return Array.isArray(arr) ? arr.slice(-RING_MAX) : [];
        } catch (_) {
            return [];
        }
    }

    function saveRing(arr) {
        try {
            if (global.sessionStorage) {
                global.sessionStorage.setItem(RING_KEY, JSON.stringify(arr.slice(-RING_MAX)));
            }
        } catch (_) {}
    }

    function normalizeSig(str) {
        return String(str || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 96);
    }

    function pickFresh(pool, ring) {
        if (!Array.isArray(pool) || !pool.length) return '';
        const fresh = pool.filter(item => !ring.includes(normalizeSig(item)));
        const source = fresh.length ? fresh : pool;
        return source[Math.floor(Math.random() * source.length)];
    }

    function rememberReply(reply, keyParts) {
        const ring = loadRing();
        const sig = normalizeSig(reply);
        if (sig) ring.push(sig);
        if (Array.isArray(keyParts)) {
            keyParts.forEach(p => {
                const ps = normalizeSig(p);
                if (ps) ring.push(ps);
            });
        }
        saveRing(ring.slice(-RING_MAX));
    }

    function pickQuestion(excludeId) {
        const pool = excludeId ? QUESTION_BANK.filter(q => q.id !== excludeId) : QUESTION_BANK;
        return pool[Math.floor(Math.random() * pool.length)] || QUESTION_BANK[0];
    }

    function findQuestionByText(text) {
        const clean = cleanText(text, 220).toLowerCase();
        return QUESTION_BANK.find(q => q.text.toLowerCase() === clean) || QUESTION_BANK[0];
    }

    function analyzeAnswer(rawText, questionObj, prevAnswers, blockedWords) {
        const data = global.ALTA_INTERVIEW_DATA;
        const masked = data && typeof data.maskBlockedWords === 'function'
            ? data.maskBlockedWords(rawText, blockedWords)
            : { text: cleanText(rawText, 260), flagged: false, hits: [] };

        const text = masked.text;
        const lower = text.toLowerCase();
        const tokens = lower.split(/[^a-z0-9%]+/).filter(Boolean);
        const words = text ? text.split(/\s+/).filter(Boolean) : [];
        const letters = text.replace(/[^a-zA-Z]/g, '');
        const upperCount = (text.match(/[A-Z]/g) || []).length;
        const prevList = Array.isArray(prevAnswers) ? prevAnswers.map(p => normalizeSig(p)).filter(Boolean) : [];
        const curSig = normalizeSig(text);

        const patterns = [];
        if (!text || /^[^\w]+$/u.test(text)) patterns.push('symbolOnly');
        if (text && (UNIT_RX.test(text) || /^\d[\d.,]*$/.test(text))) patterns.push('numberUnit');
        if (words.length === 1 && !patterns.includes('symbolOnly')) patterns.push('oneWord');
        if (letters.length >= 6 && (upperCount / letters.length) >= 0.72) patterns.push('capsLock');
        if (/([a-zA-Z])\1{2,}/.test(text)) patterns.push('elongated');
        if (tokens.some(t => SLANG_WORDS.includes(t))) patterns.push('slang');
        if (tokens.some(t => EN_WORDS.includes(t))) patterns.push('mixedEn');
        if (curSig && prevList.some(p => p === curSig || (p.length >= 6 && curSig.length >= 6 && (p.includes(curSig) || curSig.includes(p))))) {
            patterns.push('repeatInput');
        }
        if (CHALLENGE_IDENTITY_RX.test(text) || CHALLENGE_BARE_RX.test(text.trim())) {
            patterns.push('challenge');
            if (!patterns.includes('arrogant')) patterns.push('arrogant');
        }
        if (ARROGANT_WORDS.some(k => lower.includes(k)) && !patterns.includes('arrogant')) patterns.push('arrogant');
        if (SLEEPY_WORDS.some(k => lower.includes(k))) patterns.push('sleepy');
        if (SERIOUS_WORDS.some(k => lower.includes(k))) patterns.push('serious');

        const q = questionObj && typeof questionObj === 'object' ? questionObj : QUESTION_BANK[0];
        const qKws = Array.isArray(q.keywords) ? q.keywords : [];
        let topicHits = 0;
        for (let i = 0; i < qKws.length; i++) {
            const kw = String(qKws[i] || '').toLowerCase().trim();
            if (!kw) continue;
            const hit = (kw.length <= 4 && /^[a-z0-9]+$/.test(kw))
                ? new RegExp(`\\b${kw}\\b`, 'i').test(lower)
                : lower.includes(kw);
            if (hit) topicHits += 1;
        }

        let relevance = 'low';
        if (patterns.includes('challenge')) {
            relevance = 'offtopic';
        } else if (topicHits >= 2 || (topicHits >= 1 && words.length >= 5) || (q.topic === 'gaji' && patterns.includes('numberUnit'))) {
            relevance = 'high';
        } else if (topicHits === 1 || patterns.includes('serious')) {
            relevance = 'medium';
        } else if (patterns.includes('symbolOnly') || words.length <= 1) {
            relevance = 'low';
        } else {
            relevance = 'offtopic';
        }

        let sentiment = 'neutral';
        if (patterns.includes('challenge') || patterns.includes('arrogant') || masked.flagged) sentiment = 'chaotic';
        else if (patterns.includes('sleepy') || patterns.includes('symbolOnly') || relevance === 'offtopic' || relevance === 'low') sentiment = 'negative';
        else if (patterns.includes('serious') || topicHits >= 2) sentiment = 'positive';

        let confidence = 35;
        confidence += Math.min(30, words.length * 2.8);
        confidence += topicHits * 11;
        if (patterns.includes('serious')) confidence += 18;
        if (patterns.includes('numberUnit') && q.topic === 'gaji') confidence += 12;
        if (patterns.includes('oneWord')) confidence -= 24;
        if (patterns.includes('symbolOnly')) confidence -= 32;
        if (patterns.includes('repeatInput')) confidence -= 20;
        if (patterns.includes('challenge')) confidence -= 28;
        if (patterns.includes('arrogant')) confidence -= 18;
        if (relevance === 'offtopic' && !patterns.includes('serious')) confidence -= 18;
        confidence = Math.max(5, Math.min(98, Math.round(confidence)));

        return {
            cleanText: text,
            rawSnippet: makeSnippet(text),
            wordCount: words.length,
            patterns,
            relevance,
            sentiment,
            confidence,
            topic: q.topic || 'umum',
            questionText: q.text || QUESTION_BANK[0].text,
            flagged: Boolean(masked.flagged),
            hits: masked.hits || []
        };
    }

    function pickTitle(cfg, verdict, analysis, chaos) {
        const titles = ((cfg && cfg.titles) || []).filter(t => t && t.enabled !== false);
        const byId = (id) => titles.find(t => t.id === id) || null;
        if (analysis.flagged) return byId('TTL_BURONAN_SATPAM') || null;
        if (chaos && chaos.id === 'meteor') return byId('TTL_KORBAN_METEOR') || null;
        if (chaos && chaos.id === 'orang_dalam' && verdict === 'DITERIMA') return byId('TTL_SULTAN_ORANG_DALAM') || null;
        if (analysis.patterns.includes('arrogant') || analysis.patterns.includes('challenge')) return byId('TTL_SOMBONGCARE') || null;
        if (analysis.patterns.includes('oneWord') || analysis.patterns.includes('symbolOnly')) return byId('TTL_PELAMAR_IRIT') || null;
        if (analysis.patterns.includes('numberUnit') && analysis.topic === 'gaji' && verdict === 'DIUSIR') return byId('TTL_GAJI_MARS') || null;
        if (analysis.wordCount >= 28) return byId('TTL_RAJA_NGELANTUR') || null;
        const pool = titles.filter(t => String(t.verdictType || '').toUpperCase() === verdict);
        if (pool.length) return pool[Math.floor(Math.random() * pool.length)];
        return titles[0] || {
            id: 'TTL_PENYINTAS_INTERVIEW',
            name: 'Saksi Ruang Wawancara',
            rarity: 'Umum',
            icon: '🎤',
            verdictType: verdict,
            description: 'Berhasil melewati sesi wawancara ALTA.'
        };
    }

    function selectPrimaryPattern(analysis) {
        const priority = ['repeatInput', 'symbolOnly', 'challenge', 'arrogant', 'numberUnit', 'oneWord', 'capsLock', 'elongated', 'sleepy', 'serious', 'slang', 'mixedEn'];
        for (let i = 0; i < priority.length; i++) {
            if (analysis.patterns.includes(priority[i])) return priority[i];
        }
        return (analysis.relevance === 'offtopic' || analysis.relevance === 'low') ? 'offtopic' : 'neutral';
    }

    function composeSmartLocalReply(analysis, opts) {
        const o = opts || {};
        const cfg = o.cfg || (global.ALTA_INTERVIEW_DATA ? global.ALTA_INTERVIEW_DATA.getConfig() : {});
        const chaos = o.chaos || null;
        const turnIndex = Math.max(1, Math.min(3, parseInt(o.turnIndex, 10) || 1));
        const forceVerdict = Boolean(o.forceVerdict);
        const roastLevel = VALID_ROAST_LEVELS.includes(String(cfg.roastLevel || '').toLowerCase())
            ? String(cfg.roastLevel).toLowerCase()
            : 'komedi';
        const cvSkills = Array.isArray(o.cvSkills) ? o.cvSkills.map(s => cleanText(s, 28)).filter(Boolean).slice(0, 2) : [];
        const ring = loadRing();

        // 1. Blocked words — instant eject
        if (analysis.flagged) {
            const title = pickTitle(cfg, 'DIUSIR', analysis, chaos);
            const reply = 'Waduh, bahasa Anda bikin sensor ruangan menyala merah! Satpam, tolong antar tamu ini ke luar gedung sekarang.';
            rememberReply(reply, ['flagged']);
            return {
                isFollowUp: false,
                followUpQuestion: '',
                verdict: 'DIUSIR',
                mood: 'panik',
                reply,
                reason: 'Etika bahasa melewati batas sopan di ruang wawancara.',
                title,
                score: 5,
                modeUsed: 'smart_local',
                analysis
            };
        }

        function hasKeyword(haystack, kw) {
            const k = String(kw || '').toLowerCase().trim();
            if (!k) return false;
            if (k.length <= 3 && /^[a-z0-9]+$/.test(k)) {
                return new RegExp(`\\b${k}\\b`, 'i').test(haystack);
            }
            return haystack.includes(k);
        }

        // 2. Check roast rules from Admin config for exact keyword easter eggs
        const rules = ((cfg && cfg.roastRules) || []).filter(r => r && r.enabled !== false);
        const lower = analysis.cleanText.toLowerCase();
        let matchedRule = null;
        let bestHits = 0;
        for (let i = 0; i < rules.length; i++) {
            const r = rules[i];
            const kws = Array.isArray(r.keywords) ? r.keywords : [];
            let h = 0;
            for (let j = 0; j < kws.length; j++) {
                if (hasKeyword(lower, kws[j])) h += 1;
            }
            if (h > bestHits) {
                bestHits = h;
                matchedRule = r;
            }
        }

        const primaryPattern = selectPrimaryPattern(analysis);
        const isChallenge = analysis.patterns.includes('challenge');
        const isArrogant = analysis.patterns.includes('arrogant');
        const isRejectSignal = isChallenge || isArrogant
            || analysis.patterns.includes('symbolOnly')
            || analysis.patterns.includes('repeatInput')
            || analysis.relevance === 'offtopic'
            || analysis.relevance === 'low'
            || analysis.sentiment === 'negative'
            || analysis.sentiment === 'chaotic';

        // Decide whether to ask a multi-turn follow-up (turns 1..2 only; never stall challenge/arrogant)
        const needsFollowUp = !forceVerdict && turnIndex < 3 && !matchedRule && !isChallenge && !isArrogant && (
            analysis.patterns.includes('symbolOnly') ||
            analysis.patterns.includes('oneWord') ||
            analysis.patterns.includes('repeatInput') ||
            (analysis.patterns.includes('numberUnit') && analysis.wordCount <= 4) ||
            (analysis.relevance === 'offtopic' && turnIndex === 1) ||
            (analysis.wordCount <= 3 && turnIndex === 1)
        );

        // Determine mood based on signal + chaos + default (keep coherent with sentiment/relevance)
        let mood = (cfg.persona && VALID_MOODS.includes(String(cfg.persona.defaultMood).toLowerCase()))
            ? String(cfg.persona.defaultMood).toLowerCase()
            : 'judes';
        if (isChallenge || isArrogant || analysis.patterns.includes('capsLock')) mood = 'judes';
        else if (analysis.patterns.includes('symbolOnly') || analysis.patterns.includes('oneWord')) mood = 'curiga';
        else if (analysis.relevance === 'offtopic' || analysis.relevance === 'low') mood = 'judes';
        else if (analysis.patterns.includes('sleepy')) mood = 'ngantuk';
        else if (analysis.patterns.includes('serious')) mood = 'ceo';
        else if (analysis.relevance === 'high' && analysis.confidence >= 68) mood = 'ramah';

        if (chaos) {
            if (chaos.id === 'kebakaran' || chaos.id === 'meteor') mood = 'panik';
            else if (chaos.id === 'ceo_lewat') mood = 'ceo';
            else if (chaos.id === 'party' && !isRejectSignal && mood === 'judes') mood = 'ramah';
            else if (chaos.id === 'orang_dalam' && !isChallenge && mood !== 'ceo') mood = 'ramah';
        }
        if (matchedRule && matchedRule.mood && VALID_MOODS.includes(String(matchedRule.mood).toLowerCase())) {
            mood = String(matchedRule.mood).toLowerCase();
        }

        // Pre-compute final verdict BEFORE picking opener/middle/close so ALL slots share the exact same toneBucket
        let verdict = 'MAGANG';
        let score = analysis.confidence;
        let reason = '';
        let ruleReply = '';
        let ruleTitle = null;

        if (!needsFollowUp) {
            if (matchedRule) {
                verdict = VALID_VERDICTS.includes(String(matchedRule.verdict || '').toUpperCase())
                    ? String(matchedRule.verdict).toUpperCase()
                    : 'MAGANG';
                ruleReply = pickFresh(matchedRule.replies || [], ring);
                if (matchedRule.titleId && cfg.titles) {
                    ruleTitle = cfg.titles.find(t => t && t.id === matchedRule.titleId && t.enabled !== false) || null;
                }
                if (verdict === 'DITERIMA') score = Math.max(score, 82);
                else if (verdict === 'MAGANG') score = Math.max(52, Math.min(74, score));
                else if (verdict === 'DITOLAK') score = Math.min(44, score);
                else score = Math.min(24, score);
                reason = `Poin "${analysis.rawSnippet}" memicu evaluasi khusus (${matchedRule.name || 'Aturan HRD'}).`;
            } else if (analysis.wordCount >= 28) {
                verdict = 'DITOLAK';
                mood = 'ngantuk';
                score = 32;
                reason = `Jawaban terlalu panjang (${analysis.wordCount} kata) untuk satu pertanyaan singkat.`;
            } else if (analysis.patterns.includes('symbolOnly') || analysis.patterns.includes('repeatInput')) {
                verdict = roastLevel === 'pedas' ? 'DIUSIR' : 'DITOLAK';
                score = 18;
                reason = analysis.patterns.includes('repeatInput')
                    ? `Anda mengulang "${analysis.rawSnippet}" tanpa menambahkan alasan baru.`
                    : 'Tidak ditemukan kalimat bermakna untuk dinilai.';
            } else if (isChallenge) {
                verdict = roastLevel === 'santai' ? 'DITOLAK' : 'DIUSIR';
                mood = 'judes';
                score = 14;
                reason = `Klaim "${analysis.rawSnippet}" tidak menjawab pertanyaan dan bukan syarat lolos seleksi.`;
            } else if (isArrogant) {
                verdict = roastLevel === 'santai' ? 'DITOLAK' : 'DIUSIR';
                mood = 'judes';
                score = 22;
                reason = `Nada "${analysis.rawSnippet}" dinilai terlalu tinggi hati.`;
            } else if (analysis.relevance === 'offtopic' || analysis.relevance === 'low') {
                verdict = (roastLevel === 'pedas' && analysis.wordCount <= 2) ? 'DIUSIR' : 'DITOLAK';
                mood = analysis.wordCount <= 1 ? 'curiga' : 'judes';
                score = Math.min(34, score);
                reason = `Jawaban "${analysis.rawSnippet}" belum nyambung dengan pertanyaan topik ${analysis.topic}.`;
            } else {
                const boost = chaos ? Number(chaos.acceptChanceBoost) || 0 : 0;
                const total = score + boost * 0.65 + (Math.random() * 14 - 7);
                if (total >= 74) {
                    verdict = 'DITERIMA';
                    reason = analysis.relevance === 'high'
                        ? `Jawaban "${analysis.rawSnippet}" nyambung dengan topik ${analysis.topic} dan terdengar siap kerja.`
                        : `Sikap dan ritme jawaban "${analysis.rawSnippet}" berhasil mencuri simpati.`;
                } else if (total >= 46) {
                    verdict = 'MAGANG';
                    reason = analysis.patterns.includes('sleepy')
                        ? `Kejujuran soal "${analysis.rawSnippet}" patut diapresiasi, cocok mulai dari jalur magang.`
                        : `Poin "${analysis.rawSnippet}" punya potensi, tapi masih perlu pembuktian di jalur magang.`;
                } else {
                    verdict = 'DITOLAK';
                    reason = `Jawaban "${analysis.rawSnippet}" belum cukup menjawab kebutuhan topik ${analysis.topic}.`;
                }
            }

            // Apply active chaos twists softly (never let Orang Dalam override explicit blocked/challenge flags inconsistently without updating reason)
            if (chaos) {
                if (chaos.id === 'orang_dalam' && verdict !== 'DITERIMA' && !analysis.flagged && !isChallenge && Math.random() < 0.58) {
                    verdict = 'DITERIMA';
                    mood = 'ramah';
                    score = Math.max(score, 88);
                    reason = `Aura event Orang Dalam mengangkat jawaban "${analysis.rawSnippet}" langsung lolos!`;
                } else if (chaos.id === 'party' && verdict === 'DITOLAK' && !isChallenge) {
                    verdict = 'MAGANG';
                    mood = 'ramah';
                    reason = `Suasana Party Kantor menyelamatkan "${analysis.rawSnippet}" menjadi kesempatan magang.`;
                } else if (chaos.id === 'ceo_lewat' && verdict === 'DIUSIR') {
                    verdict = 'DITOLAK';
                    mood = 'panik';
                    reason = `Karena CEO sedang lewat, penolakan atas "${analysis.rawSnippet}" dibuat lebih halus.`;
                }
            }
        }

        // Lock ALL slots (opener, middle pattern note, closing line) to the SAME coherent toneBucket
        let toneBucket = 'mixed';
        if (isChallenge) toneBucket = 'challenge';
        else if (isRejectSignal || (!needsFollowUp && (verdict === 'DITOLAK' || verdict === 'DIUSIR'))) toneBucket = 'reject';
        else if (!needsFollowUp && verdict === 'DITERIMA') toneBucket = 'positive';
        else if (analysis.sentiment === 'positive' && analysis.relevance === 'high') toneBucket = 'positive';

        let openerPool = SLOT_OPENERS_BY_BUCKET[toneBucket] || SLOT_OPENERS_BY_BUCKET.mixed;
        if (toneBucket === 'mixed' && mood && SLOT_OPENERS[mood] && !isRejectSignal) {
            openerPool = SLOT_OPENERS[mood];
        }
        if (toneBucket === 'reject' && mood === 'ngantuk' && !needsFollowUp) {
            openerPool = SLOT_OPENERS.ngantuk;
        }
        const openerRaw = pickFresh(openerPool, ring);
        const opener = openerRaw.replace('{s}', analysis.rawSnippet);

        // Middle note: never allow neutral praise note ("Cukup mulus...") inside reject/challenge/offtopic buckets
        let safePatternKey = primaryPattern;
        if ((toneBucket === 'reject' || toneBucket === 'challenge') && safePatternKey === 'neutral') {
            safePatternKey = isChallenge ? 'challenge' : 'offtopic';
        }
        const patObj = SLOT_PATTERN_NOTES[safePatternKey] || (toneBucket === 'reject' ? SLOT_PATTERN_NOTES.offtopic : SLOT_PATTERN_NOTES.neutral);
        const patPool = patObj[roastLevel] || patObj.komedi;
        const patLine = Array.isArray(patPool) ? pickFresh(patPool, ring) : String(patPool || '');

        const chaosLine = (chaos && SLOT_CHAOS_QUIPS[chaos.id])
            ? pickFresh(SLOT_CHAOS_QUIPS[chaos.id], ring)
            : '';

        if (needsFollowUp) {
            let fKey = 'short';
            if (analysis.patterns.includes('symbolOnly')) fKey = 'symbolOnly';
            else if (analysis.patterns.includes('repeatInput')) fKey = 'repeatInput';
            else if (analysis.patterns.includes('numberUnit')) fKey = 'numberUnit';
            else if (analysis.patterns.includes('oneWord')) fKey = 'oneWord';
            else if (analysis.relevance === 'offtopic') fKey = 'offtopic';

            const fBuilders = FOLLOW_UP_PROMPTS[fKey] || FOLLOW_UP_PROMPTS.short;
            const followUpQuestion = fBuilders[Math.floor(Math.random() * fBuilders.length)](analysis.rawSnippet, analysis.topic, analysis.questionText);
            const parts = [opener, patLine, chaosLine, followUpQuestion].filter(Boolean);
            const reply = parts.join(' ');
            rememberReply(reply, [openerRaw, patLine, followUpQuestion]);
            return {
                isFollowUp: true,
                followUpQuestion,
                verdict: null,
                mood,
                reply,
                reason: '',
                title: null,
                score: analysis.confidence,
                modeUsed: 'smart_local',
                analysis
            };
        }

        // Optional subtle CV skill quip (only on non-challenge rounds)
        let cvQuip = '';
        if (cvSkills.length && toneBucket !== 'challenge' && Math.random() < 0.45) {
            const pickSkill = cvSkills[Math.floor(Math.random() * cvSkills.length)];
            const cvPool = [
                `Oh ya, di CV Anda tertulis "${pickSkill}" — menarik juga kalau nanti terpakai di PT SISTEM ALTA.`,
                `Ngomong-ngomong soal "${pickSkill}" di CV Anda, semoga tidak cuma pajangan ya.`,
                `Catatan tambahan: skill "${pickSkill}" Anda bikin tim HRD melirik dua kali.`
            ];
            cvQuip = pickFresh(cvPool, ring);
        }

        // Guarantee anti-repeat closing line matching final verdict
        const closeLine = ruleReply || pickFresh(SLOT_VERDICT_CLOSE[verdict] || SLOT_VERDICT_CLOSE.MAGANG, ring);
        let reply = [opener, patLine, chaosLine, cvQuip, closeLine].filter(Boolean).join(' ');

        // Collision guard against last RING_MAX replies
        if (ring.includes(normalizeSig(reply))) {
            const altClose = (SLOT_VERDICT_CLOSE[verdict] || ['Oke, cukup jelas.']).find(c => !ring.includes(normalizeSig(opener + ' ' + c))) || closeLine;
            reply = `${opener} ${patLine} ${altClose} (${analysis.wordCount} kata, fokus ${analysis.topic}).`;
        }
        rememberReply(reply, [openerRaw, patLine, closeLine]);

        const titleObj = ruleTitle || pickTitle(cfg, verdict, analysis, chaos);
        return {
            isFollowUp: false,
            followUpQuestion: '',
            verdict,
            mood,
            reply,
            reason,
            title: titleObj,
            score: Math.max(0, Math.min(100, Math.round(score))),
            modeUsed: 'smart_local',
            analysis
        };
    }

    async function callHybridLlmOrLocal(params) {
        const p = params || {};
        const cfg = p.cfg || (global.ALTA_INTERVIEW_DATA ? global.ALTA_INTERVIEW_DATA.getConfig() : {});
        const data = global.ALTA_INTERVIEW_DATA;
        const player = p.player || (data ? data.readLocalPlayerContext() : { hasServerAuth: false });
        const analysis = analyzeAnswer(p.rawText, p.questionObj, p.prevAnswers, cfg.blockedWords);

        // Default: Smart Local v2 (0 kuota)
        const localResult = () => composeSmartLocalReply(analysis, {
            cfg,
            chaos: p.chaos,
            turnIndex: p.turnIndex,
            forceVerdict: p.forceVerdict,
            cvSkills: Array.isArray(p.cvSkills) ? p.cvSkills : []
        });

        if (cfg.aiMode !== 'hybrid_llm' || !player.hasServerAuth || !data || !data.API_BASE || analysis.flagged) {
            return localResult();
        }

        const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), 6500) : null;
        try {
            const res = await fetch(`${data.API_BASE}/api/interview/ai`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: ctrl ? ctrl.signal : undefined,
                body: JSON.stringify({
                    accountId: player.accountId,
                    playerSecret: player.playerSecret,
                    question: analysis.questionText,
                    topic: analysis.topic,
                    answer: analysis.cleanText,
                    turnIndex: Math.max(1, Math.min(3, parseInt(p.turnIndex, 10) || 1)),
                    forceVerdict: Boolean(p.forceVerdict),
                    roastLevel: cfg.roastLevel || 'komedi',
                    chaosId: p.chaos ? p.chaos.id : ''
                })
            });
            if (timer) clearTimeout(timer);
            if (!res.ok) return localResult();
            const body = await res.json().catch(() => null);
            if (!body || !body.ok || body.fallback || !body.data) return localResult();

            const d = body.data;
            const mood = VALID_MOODS.includes(String(d.mood || '').toLowerCase()) ? String(d.mood).toLowerCase() : 'judes';
            const followUp = cleanText(d.followUp || '', 180);
            const verdictRaw = String(d.verdict || '').toUpperCase();
            const isFollowUp = Boolean(followUp && !p.forceVerdict && (parseInt(p.turnIndex, 10) || 1) < 3 && !VALID_VERDICTS.includes(verdictRaw));
            const verdict = VALID_VERDICTS.includes(verdictRaw) ? verdictRaw : 'MAGANG';
            const reply = cleanText(d.reply || '', 320);
            if (!reply) return localResult();

            rememberReply(reply, [d.reason || '']);
            const titleObj = isFollowUp ? null : pickTitle(cfg, verdict, analysis, p.chaos);
            return {
                isFollowUp,
                followUpQuestion: followUp,
                verdict: isFollowUp ? null : verdict,
                mood,
                reply,
                reason: cleanText(d.reason || `Penilaian atas "${analysis.rawSnippet}".`, 180),
                title: titleObj,
                score: analysis.confidence,
                modeUsed: 'hybrid_llm',
                analysis
            };
        } catch (_) {
            if (timer) clearTimeout(timer);
            return localResult();
        }
    }

    function clearRing() {
        saveRing([]);
    }

    global.ALTA_INTERVIEW_AI = {
        QUESTION_BANK,
        VALID_MOODS,
        VALID_ROAST_LEVELS,
        pickQuestion,
        findQuestionByText,
        analyzeAnswer,
        composeSmartLocalReply,
        callHybridLlmOrLocal,
        clearRing
    };
})(window);
