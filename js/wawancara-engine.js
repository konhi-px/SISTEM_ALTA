/* ==========================================================================
   ALTA INTERVIEW ENGINE v2.8.1 — Antrean Hidup, Smart Local v2 Multi-Turn AI,
   Duel 2 Pelamar, Hybrid Auto-Switch AFK Timer, dan Transaksi Server Otoritatif.
   ========================================================================== */
(function (global) {
    'use strict';

    const HRD_QUESTIONS = (global.ALTA_INTERVIEW_AI && Array.isArray(global.ALTA_INTERVIEW_AI.QUESTION_BANK))
        ? global.ALTA_INTERVIEW_AI.QUESTION_BANK.map(q => q.text)
        : [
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
        currentQuestionObj: null,
        turnIndex: 1,
        prevAnswers: [],
        awaitingFollowUp: false,
        lastReason: '',
        lastModeUsed: 'smart_local',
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

    function nextQuestionObj() {
        const ai = global.ALTA_INTERVIEW_AI;
        if (ai && typeof ai.pickQuestion === 'function') {
            const prevId = state.currentQuestionObj ? state.currentQuestionObj.id : '';
            const qObj = ai.pickQuestion(prevId);
            state.currentQuestionObj = qObj;
            state.question = qObj.text;
            return qObj;
        }
        const txt = pickRandom(HRD_QUESTIONS, HRD_QUESTIONS[0]);
        state.question = txt;
        state.currentQuestionObj = { id: 'Q_LEGACY', topic: 'umum', text: txt, keywords: [] };
        return state.currentQuestionObj;
    }

    function nextQuestion() {
        return nextQuestionObj().text;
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

    function evaluateAnswer(rawAnswer, opts) {
        const data = global.ALTA_INTERVIEW_DATA;
        const ai = global.ALTA_INTERVIEW_AI;
        const cfg = data.getConfig();
        const chaos = data.getActiveChaosEvent();
        const o = opts || {};

        if (ai && typeof ai.analyzeAnswer === 'function' && typeof ai.composeSmartLocalReply === 'function') {
            const qObj = o.questionObj || state.currentQuestionObj || ai.findQuestionByText(state.question);
            const analysis = ai.analyzeAnswer(rawAnswer, qObj, o.prevAnswers || state.prevAnswers, cfg.blockedWords);
            const cvSkills = (global.ALTA_PROFILE && typeof global.ALTA_PROFILE.getCvSummaryForInterview === 'function')
                ? (global.ALTA_PROFILE.getCvSummaryForInterview().skills || [])
                : [];
            const res = ai.composeSmartLocalReply(analysis, {
                cfg,
                chaos,
                turnIndex: o.turnIndex || state.turnIndex || 1,
                forceVerdict: Boolean(o.forceVerdict),
                cvSkills: o.cvSkills || cvSkills
            });
            return {
                cleanText: analysis.cleanText,
                isFollowUp: Boolean(res.isFollowUp),
                followUpQuestion: res.followUpQuestion || '',
                verdict: res.verdict,
                mood: res.mood,
                reply: res.reply,
                reason: res.reason || '',
                title: res.title || (res.verdict ? findTitleByVerdict(res.verdict, chaos) : null),
                score: res.score,
                flagged: Boolean(analysis.flagged),
                modeUsed: res.modeUsed || 'smart_local',
                analysis
            };
        }

        // Minimal defensive fallback if AI script failed to load
        const masked = data.maskBlockedWords(rawAnswer, cfg.blockedWords);
        const verdict = masked.flagged ? 'DIUSIR' : 'MAGANG';
        return {
            cleanText: masked.text,
            isFollowUp: false,
            followUpQuestion: '',
            verdict,
            mood: VERDICT_META[verdict].mood,
            reply: masked.flagged
                ? 'Bahasa Anda memicu alarm ruangan — silakan keluar dulu.'
                : `"${masked.text.slice(0, 30)}" saya catat. Mari lanjut dari jalur magang dulu.`,
            reason: 'Penilaian cadangan lokal.',
            title: findTitleByVerdict(verdict, chaos),
            score: masked.flagged ? 5 : 55,
            flagged: masked.flagged,
            modeUsed: 'smart_local'
        };
    }

    async function evaluateAnswerSmart(rawAnswer, opts) {
        const data = global.ALTA_INTERVIEW_DATA;
        const ai = global.ALTA_INTERVIEW_AI;
        const cfg = data.getConfig();
        const chaos = data.getActiveChaosEvent();
        const o = opts || {};

        if (ai && typeof ai.callHybridLlmOrLocal === 'function') {
            const player = data.readLocalPlayerContext();
            const qObj = o.questionObj || state.currentQuestionObj || ai.findQuestionByText(state.question);
            const cvSkills = (global.ALTA_PROFILE && typeof global.ALTA_PROFILE.getCvSummaryForInterview === 'function')
                ? (global.ALTA_PROFILE.getCvSummaryForInterview().skills || [])
                : [];
            const res = await ai.callHybridLlmOrLocal({
                rawText: rawAnswer,
                questionObj: qObj,
                prevAnswers: o.prevAnswers || state.prevAnswers,
                cfg,
                chaos,
                player,
                turnIndex: o.turnIndex || state.turnIndex || 1,
                forceVerdict: Boolean(o.forceVerdict),
                cvSkills: o.cvSkills || cvSkills
            });
            return {
                cleanText: (res.analysis && res.analysis.cleanText) || data.maskBlockedWords(rawAnswer, cfg.blockedWords).text,
                isFollowUp: Boolean(res.isFollowUp),
                followUpQuestion: res.followUpQuestion || '',
                verdict: res.verdict,
                mood: res.mood,
                reply: res.reply,
                reason: res.reason || '',
                title: res.title || (res.verdict ? findTitleByVerdict(res.verdict, chaos) : null),
                score: res.score,
                flagged: Boolean(res.analysis && res.analysis.flagged),
                modeUsed: res.modeUsed || 'smart_local',
                analysis: res.analysis
            };
        }
        return evaluateAnswer(rawAnswer, opts);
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

    function resetRoundState() {
        stopHrdTimer();
        state.currentApplicant = null;
        state.lastAnswer = '';
        state.prevAnswers = [];
        state.turnIndex = 1;
        state.awaitingFollowUp = false;
        state.lastReason = '';
        state.lastModeUsed = 'smart_local';
        state.lastVerdict = null;
        state.lastReply = '';
        state.lastTitle = null;
        state.lastGoldDelta = 0;
        state.lastAutoSwitched = false;
        state.activeTxId = '';
        state.ticketPaidForRound = false;
        state.duelApplicants = [];
        state.duelTurnIdx = 0;
        return state;
    }

    function getVerdictMeta(verdict) {
        return VERDICT_META[String(verdict || 'MAGANG').toUpperCase()] || VERDICT_META.MAGANG;
    }

    async function submitForcedAppeal(verdict, reasonText) {
        const v = String(verdict || '').toUpperCase();
        if (v !== 'DITOLAK' && v !== 'DIUSIR') return { ok: false, skipped: true };
        const data = global.ALTA_INTERVIEW_DATA;
        const player = data.readLocalPlayerContext();
        if (!player.hasServerAuth) {
            return {
                ok: true,
                localGuest: true,
                notice: 'CV kamu sedang dilempar ke jendela Bos... (Mode Tamu Lokal — tidak dikirim ke server).'
            };
        }
        const pubCv = (global.ALTA_PROFILE && typeof global.ALTA_PROFILE.getPublicProfile === 'function')
            ? global.ALTA_PROFILE.getPublicProfile()
            : { nickname: player.playerName, roleStatus: 'Pelanggan', skills: [], memberCode: '' };
        try {
            const res = await fetch(`${data.API_BASE}/studio/appeal`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    accountId: player.accountId,
                    playerSecret: player.playerSecret,
                    verdict: v,
                    lastAnswer: String(state.lastAnswer || '').slice(0, 180),
                    reason: String(reasonText || state.lastReason || 'Keputusan otomatis HRD').slice(0, 180),
                    cv: pubCv
                })
            });
            const body = await res.json().catch(() => null);
            if (!res.ok || !body || !body.ok) {
                return { ok: false, cooldown: res.status === 429, error: (body && body.error) || `HTTP ${res.status}` };
            }
            return { ok: true, notice: '🚨 BANDING PAKSA terkirim! CV kamu sedang dilempar ke meja Bos Admin.', appeal: body.appeal };
        } catch (_) {
            return { ok: false, error: 'Gagal mengirim Banding Paksa ke server.' };
        }
    }

    const WELCOME_KEY = 'ALTA_PT_WELCOME_PENDING_V1';

    function isActiveEmployeeLocal() {
        if (global.ALTA_PROFILE && typeof global.ALTA_PROFILE.isActiveEmployee === 'function') {
            return Boolean(global.ALTA_PROFILE.isActiveEmployee());
        }
        return false;
    }

    function promoteEmployeeLocal(verdict, opts) {
        const v = String(verdict || '').toUpperCase();
        if (v !== 'DITERIMA' && v !== 'MAGANG') return null;
        const roleStatus = v === 'DITERIMA' ? 'Karyawan Tetap' : 'Magang';
        const companyTitle = (opts && opts.companyTitle) || (v === 'DITERIMA' ? 'Staff Studio' : 'Karyawan Magang');
        let updated = null;
        if (global.ALTA_PROFILE && typeof global.ALTA_PROFILE.syncCompanyBadge === 'function') {
            updated = global.ALTA_PROFILE.syncCompanyBadge({
                roleStatus,
                companyTitle
            });
            try {
                if (typeof global.ALTA_PROFILE.syncProfileToServer === 'function') {
                    global.ALTA_PROFILE.syncProfileToServer().catch(() => {});
                }
            } catch (_) {}
        }
        try {
            if (global.localStorage) {
                global.localStorage.setItem(WELCOME_KEY, JSON.stringify({
                    roleStatus,
                    companyTitle,
                    at: Date.now()
                }));
            }
        } catch (_) {}
        return { roleStatus, companyTitle, profile: updated };
    }

    global.ALTA_INTERVIEW_ENGINE = {
        HRD_QUESTIONS,
        VERDICT_META,
        getState,
        resetRoundState,
        getVerdictMeta,
        nextQuestion,
        nextQuestionObj,
        buildQueue,
        evaluateAnswer,
        evaluateAnswerSmart,
        findTitleByVerdict,
        startHrdTimer,
        stopHrdTimer,
        canSubmitNow,
        applySubmitCooldown,
        newTxId,
        sendWorkerTx,
        submitForcedAppeal,
        isActiveEmployeeLocal,
        promoteEmployeeLocal
    };
})(window);
