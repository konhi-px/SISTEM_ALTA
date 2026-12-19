/* ==========================================================================
   ALTA INTERVIEW ENGINE — Antrean Hidup, Roasting Kata Kunci, Duel 2 Pelamar,
   Hybrid Auto-Switch AFK Timer, dan Transaksi Server Otoritatif.
   ========================================================================== */
(function (global) {
    'use strict';

    const HRD_QUESTIONS = [
        'Kenapa Anda ingin bekerja di Divisi ALTA?',
        'Ceritakan satu kelebihan Anda yang paling tidak biasa.',
        'Jika besok ada lembur mendadak saat hujan deras, apa rencana Anda?',
        'Berapa ekspektasi gaji atau tunjangan yang menurut Anda masuk akal?',
        'Apa alasan paling jujur Anda meninggalkan tempat sebelumnya?',
        'Kalau disuruh memilih: kopi sachet, tidur siang, atau target KPI?'
    ];

    const VERDICT_META = {
        DITERIMA: { stamp: 'DITERIMA', mood: 'ramah', color: '#34d399', sfx: 'accepted' },
        MAGANG: { stamp: 'MAGANG', mood: 'curiga', color: '#fbbf24', sfx: 'intern' },
        DITOLAK: { stamp: 'DITOLAK', mood: 'judes', color: '#fb7185', sfx: 'reject' },
        DIUSIR: { stamp: 'DIUSIR', mood: 'panik', color: '#ef4444', sfx: 'reject' }
    };

    let state = {
        mode: 'soloApplicant', // 'soloApplicant' | 'soloHrd' | 'passAndPlay' | 'duelAi' | 'room2Tab' | 'onlineRoom'
        phase: 'idle', // 'idle' | 'answering' | 'hrd_turn' | 'result' | 'cutscene' | 'curtain'
        question: HRD_QUESTIONS[0],
        queue: [],
        currentApplicant: null,
        duelApplicants: [],
        duelTurnIdx: 0,
        lastAnswer: '',
        lastVerdict: null,
        lastReply: '',
        lastTitle: null,
        lastMood: 'judes',
        lastGoldDelta: 0,
        lastAutoSwitched: false,
        hrdSecondsLeft: 0,
        hrdTimerId: null,
        submitLockedUntil: 0,
        activeTxId: '',
        ticketPaidForRound: false,
        pendingCallback: null
    };

    function pickRandom(arr, fallback) {
        if (!Array.isArray(arr) || !arr.length) return fallback;
        return arr[Math.floor(Math.random() * arr.length)];
    }

    function nextQuestion() {
        return pickRandom(HRD_QUESTIONS, HRD_QUESTIONS[0]);
    }

    function buildQueue() {
        const cfg = global.ALTA_INTERVIEW_DATA.getConfig();
        const npcs = Array.isArray(cfg.npcApplicants) && cfg.npcApplicants.length
            ? cfg.npcApplicants
            : [{ id: 'NPC_DEF', name: 'Pelamar Misterius', avatar: '🧑‍💼', role: 'Tamu', pitch: 'Saya siap bekerja keras.', preferredVerdict: 'MAGANG' }];
        const copy = npcs.slice().sort(() => Math.random() - 0.5);
        return copy.slice(0, 5);
    }

    function findTitleById(id) {
        const cfg = global.ALTA_INTERVIEW_DATA.getConfig();
        const titles = (cfg.titles || []).filter(t => t && t.enabled !== false);
        return titles.find(t => t.id === id) || null;
    }

    function findTitleByVerdict(verdict, chaosActive) {
        const cfg = global.ALTA_INTERVIEW_DATA.getConfig();
        const titles = (cfg.titles || []).filter(t => t && t.enabled !== false);
        if (chaosActive && chaosActive.id === 'meteor') {
            const meteorTitle = titles.find(t => t.id === 'TTL_KORBAN_METEOR');
            if (meteorTitle) return meteorTitle;
        }
        const matching = titles.filter(t => String(t.verdictType || '').toUpperCase() === verdict);
        if (matching.length) return pickRandom(matching, matching[0]);
        return titles[0] || {
            id: 'TTL_PENYINTAS_INTERVIEW',
            name: 'Saksi Ruang Wawancara',
            rarity: 'Umum',
            icon: '🎤',
            verdictType: verdict,
            description: 'Berhasil melewati sesi wawancara ALTA.'
        };
    }

    function evaluateAnswer(rawAnswer) {
        const data = global.ALTA_INTERVIEW_DATA;
        const cfg = data.getConfig();
        const masked = data.maskBlockedWords(rawAnswer, cfg.blockedWords);
        const text = masked.text;
        const lower = text.toLowerCase();
        const words = text ? text.split(/\s+/).filter(Boolean) : [];
        const chaos = data.getActiveChaosEvent();

        let verdict = 'MAGANG';
        let mood = cfg.persona.defaultMood || 'judes';
        let reply = '';
        let titleObj = null;

        // 1. Jika ada kata terlarang
        if (masked.flagged) {
            verdict = 'DIUSIR';
            mood = 'panik';
            reply = 'Waduh, bahasa Anda bikin sensor ruangan menyala! Satpam, silakan antar tamu ini keluar gedung!';
            titleObj = findTitleById('TTL_BURONAN_SATPAM') || findTitleByVerdict('DIUSIR', chaos);
            return { cleanText: text, verdict, mood, reply, title: titleObj, score: -30, flagged: true };
        }

        // 2. Jawaban kosong / 1 kata super irit
        if (words.length <= 1 || text.length < 4) {
            verdict = 'DITOLAK';
            mood = 'judes';
            reply = words.length === 0
                ? 'Hening sekali... apa CV Anda ketinggalan di halte? Silakan ulangi di kesempatan lain.'
                : `"${text}"? Hemat kata sekali seperti kuota sekarat! Ruang wawancara butuh kalimat, bukan kode sandi.`;
            titleObj = findTitleById('TTL_PELAMAR_IRIT') || findTitleByVerdict('DITOLAK', chaos);
            return { cleanText: text, verdict, mood, reply, title: titleObj, score: 8, flagged: false };
        }

        // 3. Cek bank aturan kata kunci roasting dari config
        const rules = (cfg.roastRules || []).filter(r => r && r.enabled !== false);
        let matchedRule = null;
        let bestHits = 0;
        for (let i = 0; i < rules.length; i++) {
            const r = rules[i];
            const kws = Array.isArray(r.keywords) ? r.keywords : [];
            let hits = 0;
            for (let j = 0; j < kws.length; j++) {
                const kw = String(kws[j] || '').toLowerCase().trim();
                if (kw && lower.includes(kw)) hits += 1;
            }
            if (hits > bestHits) {
                bestHits = hits;
                matchedRule = r;
            }
        }

        let score = Math.min(85, 30 + words.length * 2.5);
        if (matchedRule) {
            verdict = String(matchedRule.verdict || 'MAGANG').toUpperCase();
            if (!VERDICT_META[verdict]) verdict = 'MAGANG';
            mood = String(matchedRule.mood || VERDICT_META[verdict].mood).toLowerCase();
            reply = pickRandom(matchedRule.replies, 'Menarik sekali jawaban Anda.');
            titleObj = matchedRule.titleId ? findTitleById(matchedRule.titleId) : null;
            if (verdict === 'DITERIMA') score += 35;
            else if (verdict === 'MAGANG') score += 10;
            else if (verdict === 'DITOLAK') score -= 18;
            else score -= 32;
        } else if (words.length >= 28) {
            // Jawaban terlalu panjang & ngelantur
            verdict = 'DITOLAK';
            mood = 'curiga';
            reply = 'Wah, panjang sekali seperti novel tiga jilid. Saya cuma tanya alasan melamar, bukan kisah perjalanan hidup sejak SD.';
            titleObj = findTitleById('TTL_RAJA_NGELANTUR') || findTitleByVerdict('DITOLAK', chaos);
            score = 22;
        } else {
            // Netral — dipengaruhi panjang & sedikit keacakan
            const boost = chaos ? Number(chaos.acceptChanceBoost) || 0 : 0;
            const roll = Math.random() * 100 + boost;
            if (roll >= 72) {
                verdict = 'DITERIMA';
                mood = 'ramah';
                reply = 'Jawaban yang unik dan berani. Mood saya lagi bagus hari ini — selamat bergabung!';
                score += 22;
            } else if (roll >= 34) {
                verdict = 'MAGANG';
                mood = 'curiga';
                reply = 'Hmm, belum cukup bikin terpesona, tapi masih ada harapan. Masuk jalur magang dulu ya.';
            } else {
                verdict = 'DITOLAK';
                mood = 'judes';
                reply = 'Terima kasih sudah mampir. Berkas Anda kami simpan di laci paling bawah dekat dispenser.';
                score -= 10;
            }
        }

        // Pengaruh Chaos Event aktif!
        if (chaos) {
            if (chaos.id === 'orang_dalam' && verdict !== 'DITERIMA' && Math.random() * 100 < 60) {
                verdict = 'DITERIMA';
                mood = 'ramah';
                reply = `✨ [EVENT ORANG DALAM] ${reply} Tapi tunggu... aura jalur khusus Anda menyilaukan! Saya ubah jadi DITERIMA!`;
                titleObj = findTitleById('TTL_SULTAN_ORANG_DALAM') || findTitleByVerdict('DITERIMA', chaos);
                score += 40;
            } else if (chaos.id === 'party' && verdict === 'DITOLAK') {
                verdict = 'MAGANG';
                mood = 'ramah';
                reply = '🎉 [PARTY KANTOR] Harusnya ditolak sih, tapi karena lagi ada confetti dan kue ulang tahun, masuk magang dulu!';
                titleObj = findTitleById('TTL_DUKUN_EXCEL') || findTitleByVerdict('MAGANG', chaos);
                score += 20;
            } else if (chaos.id === 'kebakaran') {
                mood = 'panik';
                reply = `🔥 [KEBAKARAN] ${reply} — Tolong cepat, dapur lantai dua berasap!`;
            } else if (chaos.id === 'ceo_lewat') {
                mood = 'panik';
                if (verdict === 'DIUSIR') verdict = 'DITOLAK';
                reply = `👔 [CEO LEWAT] Ssht, bicara pelan! ${reply}`;
            } else if (chaos.id === 'meteor') {
                mood = 'panik';
                titleObj = findTitleById('TTL_KORBAN_METEOR') || titleObj;
                reply = `☄️ [METEOR] Gedung bergoyang! ${reply}`;
            }
        }

        if (!titleObj) titleObj = findTitleByVerdict(verdict, chaos);
        return { cleanText: text, verdict, mood, reply, title: titleObj, score: Math.round(score), flagged: false };
    }

    function stopHrdTimer() {
        if (state.hrdTimerId) {
            clearInterval(state.hrdTimerId);
            state.hrdTimerId = null;
        }
        state.hrdSecondsLeft = 0;
    }

    function startHrdTimer(onTick, onAutoSwitch) {
        stopHrdTimer();
        const cfg = global.ALTA_INTERVIEW_DATA.getConfig();
        const total = Math.max(10, Math.min(60, parseInt(cfg.timers.hrdTurnSeconds, 10) || 25));
        state.hrdSecondsLeft = total;
        if (typeof onTick === 'function') onTick(state.hrdSecondsLeft, total);

        state.hrdTimerId = setInterval(() => {
            state.hrdSecondsLeft = Math.max(0, state.hrdSecondsLeft - 1);
            if (typeof onTick === 'function') onTick(state.hrdSecondsLeft, total);
            if (state.hrdSecondsLeft > 0 && state.hrdSecondsLeft <= 5 && global.ALTA_INTERVIEW_AUDIO) {
                global.ALTA_INTERVIEW_AUDIO.playSfx('tick');
            }
            if (state.hrdSecondsLeft <= 0) {
                stopHrdTimer();
                if (typeof onAutoSwitch === 'function') onAutoSwitch();
            }
        }, 1000);
    }

    function canSubmitNow() {
        return Date.now() >= state.submitLockedUntil;
    }

    function applySubmitCooldown() {
        const cfg = global.ALTA_INTERVIEW_DATA.getConfig();
        const sec = Math.max(1, Math.min(30, parseInt(cfg.timers.submitCooldownSeconds, 10) || 3));
        state.submitLockedUntil = Date.now() + sec * 1000;
        return sec;
    }

    function newTxId() {
        return `INT_${Date.now().toString(36).toUpperCase()}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    }

    async function sendWorkerTx(action, extra) {
        const data = global.ALTA_INTERVIEW_DATA;
        const cfg = data.getConfig();
        const player = data.readLocalPlayerContext();
        const fee = Number(cfg.economy.entryFeeGold) || 0;
        const rewAcc = Number(cfg.economy.rewardAcceptedGold) || 0;
        const rewInt = Number(cfg.economy.rewardInternGold) || 0;

        // Jika offline / tamu tanpa kunci server, skip server tx saat biaya & hadiah 0 G
        if (!player.hasServerAuth) {
            if (fee > 0 && action === 'enter') {
                return { ok: false, offlineGuest: true, error: 'Tiket berbayar memerlukan akun yang sudah disinkronkan di game utama.' };
            }
            return { ok: true, localOnly: true, goldDelta: 0 };
        }

        try {
            const payload = Object.assign({
                action,
                accountId: player.accountId,
                playerSecret: player.playerSecret,
                txId: state.activeTxId || newTxId(),
                expectedEntryFee: fee,
                expectedRewardAccepted: rewAcc,
                expectedRewardIntern: rewInt,
                expectedLiveVersion: cfg.liveVersion || 1
            }, extra || {});

            const res = await fetch(`${data.API_BASE}/api/interview/tx`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const body = await res.json().catch(() => null);
            if (res.status === 409 && body && body.code === 'CONFIG_CHANGED') {
                await data.loadLiveOverride({ force: true, reason: 'config_changed_409' });
                return { ok: false, status: 409, code: 'CONFIG_CHANGED', error: body.error || 'Pengaturan wawancara baru saja diperbarui Admin. Silakan konfirmasi ulang.' };
            }
            if (!res.ok || !body || !body.ok) {
                return { ok: false, status: res.status, error: (body && body.error) || `HTTP ${res.status}` };
            }
            if (Number.isFinite(Number(body.gold))) {
                data.updateLocalGoldMirrored(Number(body.gold));
            }
            if (Array.isArray(body.interviewTitles)) {
                data.mergeUnlockedTitlesFromServer(player.accountId, body.interviewTitles);
            }
            return body;
        } catch (_) {
            if (fee > 0 && action === 'enter') {
                return { ok: false, error: 'Server tidak terjangkau untuk membayar tiket masuk.' };
            }
            return { ok: true, localOnly: true, goldDelta: 0 };
        }
    }

    function getState() {
        return state;
    }

    function getVerdictMeta(verdict) {
        return VERDICT_META[String(verdict || 'MAGANG').toUpperCase()] || VERDICT_META.MAGANG;
    }

    global.ALTA_INTERVIEW_ENGINE = {
        HRD_QUESTIONS,
        VERDICT_META,
        getState,
        getVerdictMeta,
        nextQuestion,
        buildQueue,
        evaluateAnswer,
        findTitleByVerdict,
        startHrdTimer,
        stopHrdTimer,
        canSubmitNow,
        applySubmitCooldown,
        newTxId,
        sendWorkerTx
    };
})(window);
