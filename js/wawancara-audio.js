/* ==========================================================================
   ALTA INTERVIEW AUDIO — Free Web Speech API (id-ID) + Short Web Audio SFX
   Auto-cleanup & zero looping drones/hums.
   ========================================================================== */
(function (global) {
    'use strict';

    const MUTE_KEY = 'ALTA_INTERVIEW_MUTE_V1';
    let muted = false;
    let audioCtx = null;

    try {
        const saved = global.localStorage && global.localStorage.getItem(MUTE_KEY);
        if (saved === '1') muted = true;
    } catch (_) {}

    function setDefaultEnabled(ttsEnabledDefault) {
        try {
            const saved = global.localStorage && global.localStorage.getItem(MUTE_KEY);
            if (saved === null) {
                muted = ttsEnabledDefault === false;
            }
        } catch (_) {}
    }

    function isMuted() {
        return muted;
    }

    function toggleMute() {
        muted = !muted;
        try {
            if (global.localStorage) global.localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
        } catch (_) {}
        if (muted) stopAll();
        return muted;
    }

    function getCtx() {
        if (muted) return null;
        try {
            const Ctx = global.AudioContext || global.webkitAudioContext;
            if (!Ctx) return null;
            if (!audioCtx || audioCtx.state === 'closed') {
                audioCtx = new Ctx();
            }
            if (audioCtx.state === 'suspended') {
                audioCtx.resume().catch(() => {});
            }
            return audioCtx;
        } catch (_) {
            return null;
        }
    }

    function playTone(freqStart, freqEnd, durationSec, type, volume) {
        const ctx = getCtx();
        if (!ctx) return;
        try {
            const now = ctx.currentTime;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = type || 'triangle';
            osc.frequency.setValueAtTime(freqStart, now);
            if (freqEnd && freqEnd !== freqStart) {
                osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durationSec);
            }
            gain.gain.setValueAtTime(Math.min(0.18, volume || 0.08), now);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now);
            osc.stop(now + durationSec + 0.02);
            osc.onended = () => {
                try { osc.disconnect(); gain.disconnect(); } catch (_) {}
            };
        } catch (_) {}
    }

    function playSfx(kind) {
        if (muted) return;
        switch (kind) {
            case 'bell':
                playTone(880, 880, 0.18, 'sine', 0.07);
                setTimeout(() => playTone(1174, 1174, 0.22, 'sine', 0.06), 90);
                break;
            case 'stamp':
                playTone(155, 52, 0.16, 'square', 0.13);
                setTimeout(() => playTone(110, 48, 0.09, 'sawtooth', 0.09), 40);
                break;
            case 'accepted':
                playTone(523.25, 523.25, 0.12, 'triangle', 0.09);
                setTimeout(() => playTone(659.25, 659.25, 0.14, 'triangle', 0.09), 110);
                setTimeout(() => playTone(783.99, 1046.5, 0.28, 'triangle', 0.1), 220);
                break;
            case 'intern':
                playTone(440, 493.88, 0.14, 'sine', 0.08);
                setTimeout(() => playTone(523.25, 440, 0.22, 'sine', 0.07), 130);
                break;
            case 'reject':
                playTone(310, 180, 0.24, 'sawtooth', 0.08);
                setTimeout(() => playTone(185, 110, 0.3, 'sawtooth', 0.07), 170);
                break;
            case 'siren':
                playTone(640, 920, 0.18, 'sawtooth', 0.06);
                setTimeout(() => playTone(920, 580, 0.22, 'sawtooth', 0.06), 190);
                break;
            case 'meteor':
                playTone(180, 45, 0.35, 'sawtooth', 0.14);
                break;
            case 'party':
                playTone(587, 880, 0.1, 'triangle', 0.08);
                setTimeout(() => playTone(783, 1174, 0.14, 'triangle', 0.08), 80);
                break;
            case 'tick':
                playTone(960, 820, 0.05, 'sine', 0.04);
                break;
            default:
                playTone(620, 540, 0.07, 'sine', 0.05);
        }
    }

    let speakStateCb = null;

    function setSpeakStateCallback(fn) {
        speakStateCb = typeof fn === 'function' ? fn : null;
    }

    function emitSpeakState(isSpeaking) {
        if (speakStateCb) {
            try { speakStateCb(Boolean(isSpeaking)); } catch (_) {}
        }
    }

    function speak(text, role, onSpeakState) {
        if (typeof onSpeakState === 'function') onSpeakState(false);
        if (muted) return;
        const clean = String(text || '').replace(/[\u{1F300}-\u{1FAFF}]/gu, '').trim().slice(0, 220);
        if (!clean) return;
        try {
            if (!('speechSynthesis' in global) || !global.SpeechSynthesisUtterance) return;
            global.speechSynthesis.cancel();
            const utt = new global.SpeechSynthesisUtterance(clean);
            utt.lang = 'id-ID';
            if (role === 'hrd') {
                utt.pitch = 0.88;
                utt.rate = 1.04;
            } else if (role === 'panik') {
                utt.pitch = 1.25;
                utt.rate = 1.18;
            } else {
                utt.pitch = 1.08;
                utt.rate = 0.98;
            }
            const notify = (flag) => {
                if (role === 'hrd' || role === 'panik') emitSpeakState(flag);
                if (typeof onSpeakState === 'function') {
                    try { onSpeakState(flag); } catch (_) {}
                }
            };
            utt.onstart = () => notify(true);
            utt.onend = () => notify(false);
            utt.onerror = () => notify(false);
            const voices = global.speechSynthesis.getVoices ? global.speechSynthesis.getVoices() : [];
            const idVoice = voices.find(v => String(v.lang || '').toLowerCase().startsWith('id'));
            if (idVoice) utt.voice = idVoice;
            global.speechSynthesis.speak(utt);
        } catch (_) {
            emitSpeakState(false);
        }
    }

    function stopAll() {
        emitSpeakState(false);
        try {
            if ('speechSynthesis' in global && global.speechSynthesis) {
                global.speechSynthesis.cancel();
            }
        } catch (_) {}
    }

    if (typeof global.addEventListener === 'function') {
        global.addEventListener('pagehide', stopAll);
        global.addEventListener('beforeunload', stopAll);
    }

    global.ALTA_INTERVIEW_AUDIO = {
        setDefaultEnabled,
        setSpeakStateCallback,
        isMuted,
        toggleMute,
        playSfx,
        speak,
        stopAll
    };
})(window);
