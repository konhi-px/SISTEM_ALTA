        /* ==========================================================================
           5A. MESIN AUDIO PROSEDURAL (ALTA_SFX) & SISTEM v13.1
           ========================================================================== */
        const ALTA_SFX = {
            ctx: null,
            masterGainNode: null,
            compressorNode: null,
            baseBoost: 2.6,
            ambientGainLevel: 0, // Dengung latar frekuensi rendah dinonaktifkan permanen
            ambientNodes: null,
            ambientZone: null,
            activeVoices: 0,
            maxVoices: 14,
            activeVoiceEntries: new Set(),
            idleCleanupTimer: null,
            getAudioCfg() {
                const raw = (typeof worldState !== 'undefined' && worldState && worldState.audio) ? worldState.audio : null;
                return raw || { muted: false, volume: 0.7, ambientEnabled: false };
            },
            setupMasterBus(ctx) {
                if (!ctx) return null;
                if (!this.compressorNode && typeof ctx.createDynamicsCompressor === 'function') {
                    const comp = ctx.createDynamicsCompressor();
                    const t0 = ctx.currentTime || 0;
                    if (comp.threshold && typeof comp.threshold.setValueAtTime === 'function') comp.threshold.setValueAtTime(-14, t0);
                    if (comp.knee && typeof comp.knee.setValueAtTime === 'function') comp.knee.setValueAtTime(12, t0);
                    if (comp.ratio && typeof comp.ratio.setValueAtTime === 'function') comp.ratio.setValueAtTime(8, t0);
                    if (comp.attack && typeof comp.attack.setValueAtTime === 'function') comp.attack.setValueAtTime(0.003, t0);
                    if (comp.release && typeof comp.release.setValueAtTime === 'function') comp.release.setValueAtTime(0.15, t0);
                    comp.connect(ctx.destination);
                    this.compressorNode = comp;
                }
                if (!this.masterGainNode && typeof ctx.createGain === 'function') {
                    const mg = ctx.createGain();
                    mg.connect(this.compressorNode || ctx.destination);
                    this.masterGainNode = mg;
                }
                this.syncMasterGain();
                return this.masterGainNode;
            },
            syncMasterGain() {
                if (!this.ctx || !this.masterGainNode) return;
                const cfg = this.getAudioCfg();
                const volNorm = cfg.muted ? 0 : Math.max(0, Math.min(1, Number(cfg.volume) ?? 0.7));
                const targetMaster = volNorm * this.baseBoost;
                try {
                    if (this.masterGainNode.gain && typeof this.masterGainNode.gain.setValueAtTime === 'function') {
                        this.masterGainNode.gain.setValueAtTime(targetMaster, this.ctx.currentTime || 0);
                    }
                } catch (e) {}
            },
            ensureCtx(allowZeroVolume = false) {
                const cfg = this.getAudioCfg();
                if (cfg.muted || (!allowZeroVolume && cfg.volume <= 0.001)) return null;
                const Ctor = (typeof window !== 'undefined') ? (window.AudioContext || window.webkitAudioContext) : null;
                if (!Ctor) return null;
                try {
                    if (!this.ctx) {
                        this.ctx = new Ctor();
                        this.masterGainNode = null;
                        this.compressorNode = null;
                    }
                    if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
                        this.ctx.resume().catch(() => {});
                    }
                    this.setupMasterBus(this.ctx);
                    return this.ctx;
                } catch (e) {
                    return null;
                }
            },
            unlockGesture() {
                this.stopAmbient();
                return this.ensureCtx();
            },
            scheduleIdleCleanup(delayMs = 1700) {
                if (typeof clearTimeout === 'function' && this.idleCleanupTimer) {
                    clearTimeout(this.idleCleanupTimer);
                }
                if (typeof setTimeout === 'function') {
                    this.idleCleanupTimer = setTimeout(() => {
                        this.idleCleanupTimer = null;
                        const nowMs = Date.now();
                        this.activeVoiceEntries.forEach((entry) => {
                            if (nowMs >= entry.endAtMs) entry.cleanup(true);
                        });
                    }, Math.max(200, delayMs));
                }
            },
            playTone(opts = {}) {
                this.stopAmbient();
                const fullVol = Boolean(opts.fullVolume);
                const ctx = this.ensureCtx(fullVol);
                if (!ctx || this.activeVoices >= this.maxVoices) return false;
                const baseGain = Math.max(0.01, Math.min(0.85, Number(opts.gain) || 0.36));
                const dur = Math.max(0.03, Math.min(1.5, Number(opts.dur) || 0.14));
                const delay = Math.max(0, Math.min(1.0, Number(opts.delay) || 0));
                try {
                    const t0 = (ctx.currentTime || 0) + delay;
                    const osc = ctx.createOscillator();
                    const gain = ctx.createGain();
                    const fullBoostGain = fullVol ? ctx.createGain() : null;
                    const filter = (opts.filterFreq && typeof ctx.createBiquadFilter === 'function') ? ctx.createBiquadFilter() : null;
                    osc.type = opts.type || 'triangle';
                    osc.frequency.setValueAtTime(Math.max(40, Number(opts.freq) || 440), t0);
                    if (opts.freqEnd && typeof osc.frequency.exponentialRampToValueAtTime === 'function') {
                        osc.frequency.exponentialRampToValueAtTime(Math.max(40, Number(opts.freqEnd)), t0 + dur);
                    }
                    gain.gain.setValueAtTime(0.0001, t0);
                    gain.gain.linearRampToValueAtTime(baseGain, t0 + Math.min(0.014, dur * 0.2));
                    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
                    if (filter) {
                        filter.type = opts.filterType || 'lowpass';
                        filter.frequency.setValueAtTime(Math.max(600, Math.min(2400, Number(opts.filterFreq) || 1400)), t0);
                        osc.connect(filter);
                        filter.connect(gain);
                    } else {
                        osc.connect(gain);
                    }
                    if (fullBoostGain) {
                        fullBoostGain.gain.setValueAtTime(this.baseBoost, t0);
                        gain.connect(fullBoostGain);
                        fullBoostGain.connect(this.compressorNode || ctx.destination);
                    } else {
                        gain.connect(this.masterGainNode || this.compressorNode || ctx.destination);
                    }
                    this.activeVoices += 1;
                    let cleaned = false;
                    const entry = {
                        endAtMs: Date.now() + Math.ceil((delay + dur + 0.06) * 1000),
                        cleanup: (forceStop = false) => {
                            if (cleaned) return;
                            cleaned = true;
                            if (entry.fallbackTimer) clearTimeout(entry.fallbackTimer);
                            this.activeVoiceEntries.delete(entry);
                            this.activeVoices = Math.max(0, this.activeVoices - 1);
                            if (forceStop) {
                                try { osc.stop(); } catch (e) {}
                            }
                            try { osc.onended = null; } catch (e) {}
                            try { osc.disconnect(); } catch (e) {}
                            try { if (filter) filter.disconnect(); } catch (e) {}
                            try { gain.disconnect(); } catch (e) {}
                            try { if (fullBoostGain) fullBoostGain.disconnect(); } catch (e) {}
                        }
                    };
                    entry.fallbackTimer = (typeof setTimeout === 'function')
                        ? setTimeout(() => entry.cleanup(true), Math.ceil((delay + dur + 0.12) * 1000))
                        : null;
                    this.activeVoiceEntries.add(entry);
                    osc.onended = () => entry.cleanup(false);
                    osc.start(t0);
                    osc.stop(t0 + dur + 0.02);
                    this.scheduleIdleCleanup(Math.ceil((delay + dur + 0.18) * 1000));
                    return true;
                } catch (e) {
                    return false;
                }
            },
            playTestChime() {
                const cfg = this.getAudioCfg();
                if (cfg.muted) {
                    if (typeof showToast === 'function') showToast('🔇 Suara sedang BISU. Aktifkan dulu untuk uji speaker.', true);
                    return false;
                }
                const a = this.playTone({ type: 'triangle', freq: 523.25, freqEnd: 523.25, dur: 0.14, gain: 0.42, filterType: 'lowpass', filterFreq: 2100, fullVolume: true });
                const b = this.playTone({ type: 'triangle', freq: 659.25, freqEnd: 659.25, dur: 0.16, delay: 0.11, gain: 0.44, filterType: 'lowpass', filterFreq: 2200, fullVolume: true });
                const c = this.playTone({ type: 'triangle', freq: 783.99, freqEnd: 1046.5, dur: 0.24, delay: 0.22, gain: 0.45, filterType: 'lowpass', filterFreq: 2400, fullVolume: true });
                return Boolean(a || b || c);
            },
            playUi(kind = 'click') {
                if (kind === 'tab') {
                    return this.playTone({ type: 'triangle', freq: 540, freqEnd: 780, dur: 0.07, gain: 0.35, filterType: 'bandpass', filterFreq: 1600 });
                }
                if (kind === 'buy' || kind === 'sell') {
                    this.playTone({ type: 'triangle', freq: 660, freqEnd: 880, dur: 0.08, gain: 0.40, filterType: 'lowpass', filterFreq: 2000 });
                    return this.playTone({ type: 'triangle', freq: 990, freqEnd: 1320, dur: 0.12, delay: 0.06, gain: 0.42, filterType: 'lowpass', filterFreq: 2400 });
                }
                if (kind === 'unlock' || kind === 'checkpoint') {
                    this.playTone({ type: 'triangle', freq: 523.25, freqEnd: 659.25, dur: 0.12, gain: 0.40, filterType: 'lowpass', filterFreq: 2000 });
                    this.playTone({ type: 'triangle', freq: 659.25, freqEnd: 783.99, dur: 0.14, delay: 0.08, gain: 0.42, filterType: 'lowpass', filterFreq: 2200 });
                    return this.playTone({ type: 'triangle', freq: 783.99, freqEnd: 1046.5, dur: 0.18, delay: 0.16, gain: 0.45, filterType: 'lowpass', filterFreq: 2400 });
                }
                if (kind === 'preset') {
                    this.playTone({ type: 'triangle', freq: 500, freqEnd: 740, dur: 0.09, gain: 0.38, filterType: 'lowpass', filterFreq: 1850 });
                    return this.playTone({ type: 'triangle', freq: 740, freqEnd: 980, dur: 0.11, delay: 0.06, gain: 0.40, filterType: 'lowpass', filterFreq: 2150 });
                }
                if (kind === 'error') {
                    return this.playTone({ type: 'sawtooth', freq: 240, freqEnd: 150, dur: 0.16, gain: 0.40, filterType: 'lowpass', filterFreq: 900 });
                }
                return this.playTone({ type: 'triangle', freq: 440, freqEnd: 600, dur: 0.06, gain: 0.36, filterType: 'bandpass', filterFreq: 1400 });
            },
            playCombat(kind = 'slash') {
                if (kind === 'crit') {
                    this.playTone({ type: 'sawtooth', freq: 340, freqEnd: 140, dur: 0.16, gain: 0.68, filterType: 'lowpass', filterFreq: 1900 });
                    return this.playTone({ type: 'square', freq: 860, freqEnd: 1380, dur: 0.13, delay: 0.03, gain: 0.54, filterType: 'bandpass', filterFreq: 2200 });
                }
                if (kind === 'defend') {
                    this.playTone({ type: 'triangle', freq: 320, freqEnd: 520, dur: 0.16, gain: 0.56, filterType: 'bandpass', filterFreq: 1050 });
                    return this.playTone({ type: 'square', freq: 640, freqEnd: 780, dur: 0.12, delay: 0.02, gain: 0.50, filterType: 'lowpass', filterFreq: 1500 });
                }
                if (kind === 'heal') {
                    this.playTone({ type: 'triangle', freq: 523.25, freqEnd: 659.25, dur: 0.15, gain: 0.52, filterType: 'lowpass', filterFreq: 1850 });
                    return this.playTone({ type: 'triangle', freq: 659.25, freqEnd: 880, dur: 0.18, delay: 0.08, gain: 0.55, filterType: 'lowpass', filterFreq: 2150 });
                }
                if (kind === 'overdrive') {
                    this.playTone({ type: 'sawtooth', freq: 240, freqEnd: 480, dur: 0.18, gain: 0.62, filterType: 'bandpass', filterFreq: 1600 });
                    this.playTone({ type: 'triangle', freq: 480, freqEnd: 960, dur: 0.22, delay: 0.09, gain: 0.66, filterType: 'lowpass', filterFreq: 2200 });
                    return this.playTone({ type: 'square', freq: 960, freqEnd: 1440, dur: 0.24, delay: 0.18, gain: 0.68, filterType: 'lowpass', filterFreq: 2400 });
                }
                if (kind === 'victory') {
                    this.playTone({ type: 'triangle', freq: 523.25, freqEnd: 523.25, dur: 0.12, gain: 0.56, filterType: 'lowpass', filterFreq: 1900 });
                    this.playTone({ type: 'triangle', freq: 659.25, freqEnd: 659.25, dur: 0.12, delay: 0.10, gain: 0.58, filterType: 'lowpass', filterFreq: 2100 });
                    return this.playTone({ type: 'sawtooth', freq: 783.99, freqEnd: 1046.5, dur: 0.28, delay: 0.20, gain: 0.64, filterType: 'lowpass', filterFreq: 2400 });
                }
                if (kind === 'defeat') {
                    this.playTone({ type: 'sawtooth', freq: 280, freqEnd: 180, dur: 0.22, gain: 0.56, filterType: 'lowpass', filterFreq: 950 });
                    return this.playTone({ type: 'triangle', freq: 190, freqEnd: 120, dur: 0.32, delay: 0.18, gain: 0.58, filterType: 'lowpass', filterFreq: 720 });
                }
                this.playTone({ type: 'triangle', freq: 460, freqEnd: 190, dur: 0.11, gain: 0.58, filterType: 'bandpass', filterFreq: 1450 });
                return this.playTone({ type: 'sawtooth', freq: 920, freqEnd: 320, dur: 0.07, gain: 0.50, filterType: 'lowpass', filterFreq: 2100 });
            },
            playElement(el) {
                const key = normalizeElementName(el);
                const profiles = {
                    Api:    { type: 'sawtooth', freq: 310, freqEnd: 620, dur: 0.18, gain: 0.60, filterType: 'lowpass',  filterFreq: 1650 },
                    Air:    { type: 'triangle', freq: 420, freqEnd: 310, dur: 0.20, gain: 0.56, filterType: 'bandpass', filterFreq: 1100 },
                    Tanah:  { type: 'sawtooth', freq: 180, freqEnd: 115, dur: 0.22, gain: 0.68, filterType: 'lowpass',  filterFreq: 680  },
                    Angin:  { type: 'triangle', freq: 640, freqEnd: 980, dur: 0.16, gain: 0.52, filterType: 'bandpass', filterFreq: 1850 },
                    Petir:  { type: 'square',   freq: 980, freqEnd: 380, dur: 0.12, gain: 0.62, filterType: 'bandpass', filterFreq: 2350 },
                    Es:     { type: 'triangle', freq: 1120, freqEnd: 840, dur: 0.18, gain: 0.54, filterType: 'bandpass', filterFreq: 2200 },
                    Cahaya: { type: 'triangle', freq: 760, freqEnd: 1220, dur: 0.20, gain: 0.58, filterType: 'lowpass',  filterFreq: 2400 },
                    Gelap:  { type: 'sawtooth', freq: 210, freqEnd: 135, dur: 0.22, gain: 0.64, filterType: 'lowpass',  filterFreq: 780  }
                };
                return this.playTone(profiles[key] || profiles.Api);
            },
            updateAmbientZone() {
                // Generator dengung/hum frekuensi rendah Menara dihapus permanen
                this.stopAmbient();
                return false;
            },
            stopAmbient() {
                if (!this.ambientNodes) {
                    this.ambientZone = null;
                    return;
                }
                const { osc, gain, filter } = this.ambientNodes;
                try { osc.stop(); } catch (e) {}
                try { osc.disconnect(); } catch (e) {}
                try { if (filter) filter.disconnect(); } catch (e) {}
                try { gain.disconnect(); } catch (e) {}
                this.ambientNodes = null;
                this.ambientZone = null;
            },
            cleanupAudio(reason = 'manual') {
                this.stopAmbient();
                if (this.idleCleanupTimer) {
                    clearTimeout(this.idleCleanupTimer);
                    this.idleCleanupTimer = null;
                }
                const entries = Array.from(this.activeVoiceEntries || []);
                entries.forEach((entry) => {
                    try { entry.cleanup(true); } catch (e) {}
                });
                this.activeVoiceEntries.clear();
                this.activeVoices = 0;
                if (this.ctx && (reason === 'visibility_hidden' || reason === 'pagehide' || reason === 'beforeunload') && this.ctx.state === 'running' && typeof this.ctx.suspend === 'function') {
                    this.ctx.suspend().catch(() => {});
                }
            },
            stopAll() {
                this.cleanupAudio('stop_all');
            },
            playShowroom(kind = 'pop-chime') {
                if (kind === 'cash-register') {
                    this.playTone({ type: 'triangle', freq: 1046.5, freqEnd: 1318.5, dur: 0.09, gain: 0.44, filterType: 'lowpass', filterFreq: 2400 });
                    return this.playTone({ type: 'square', freq: 1567.98, freqEnd: 2093.0, dur: 0.18, delay: 0.07, gain: 0.42, filterType: 'bandpass', filterFreq: 2200 });
                }
                if (kind === 'wrench-ratchet') {
                    this.playTone({ type: 'sawtooth', freq: 320, freqEnd: 460, dur: 0.07, gain: 0.46, filterType: 'bandpass', filterFreq: 1400 });
                    this.playTone({ type: 'square', freq: 480, freqEnd: 620, dur: 0.07, delay: 0.08, gain: 0.44, filterType: 'bandpass', filterFreq: 1600 });
                    return this.playTone({ type: 'sawtooth', freq: 620, freqEnd: 880, dur: 0.09, delay: 0.16, gain: 0.48, filterType: 'lowpass', filterFreq: 1900 });
                }
                if (kind === 'auction-bell') {
                    this.playTone({ type: 'triangle', freq: 880, freqEnd: 880, dur: 0.28, gain: 0.50, filterType: 'lowpass', filterFreq: 2400 });
                    return this.playTone({ type: 'triangle', freq: 1318.5, freqEnd: 1174.6, dur: 0.34, delay: 0.05, gain: 0.45, filterType: 'bandpass', filterFreq: 2300 });
                }
                // 'pop-chime' default untuk chat bubble / pesan masuk
                this.playTone({ type: 'triangle', freq: 587.33, freqEnd: 880.0, dur: 0.08, gain: 0.38, filterType: 'lowpass', filterFreq: 2100 });
                return this.playTone({ type: 'triangle', freq: 880.0, freqEnd: 1174.66, dur: 0.10, delay: 0.05, gain: 0.36, filterType: 'lowpass', filterFreq: 2300 });
            }
        };

        function syncAudioUI() {
            const cfg = (worldState && worldState.audio) ? worldState.audio : createDefaultAudioState();
            const muted = Boolean(cfg.muted);
            const volPct = Math.round((Number(cfg.volume) || 0) * 100);
            const ambOn = Boolean(cfg.ambientEnabled);

            const hdrBtn = document.getElementById('btn-audio-toggle');
            if (hdrBtn) hdrBtn.classList.toggle('is-muted', muted);
            setText('btn-audio-icon', muted ? '🔇' : '🔊');
            setText('btn-audio-label', muted ? 'MUTE' : 'SFX');

            setText('sys-audio-state-badge', muted ? 'BISU' : 'AKTIF');
            const badgeEl = document.getElementById('sys-audio-state-badge');
            if (badgeEl) {
                badgeEl.className = muted
                    ? 'text-[10px] px-2 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-700 font-bold'
                    : 'text-[10px] px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-500/40 font-bold';
            }
            setText('btn-sys-audio-mute', muted ? '🔇 Suara: BISU' : '🔊 Suara: AKTIF');
            setText('btn-sys-ambient-toggle', '🔕 Dengung Latar: NONAKTIF');
            setText('sys-audio-vol-text', `${volPct}%`);
            const rng = document.getElementById('inp-audio-volume');
            if (rng && Number(rng.value) !== volPct) rng.value = String(volPct);
            if (typeof ALTA_CUSTOM_MUSIC !== 'undefined') ALTA_CUSTOM_MUSIC.syncVisibility();
        }

        function toggleAudioMute() {
            if (!worldState) return;
            if (!worldState.audio) worldState.audio = createDefaultAudioState();
            worldState.audio.muted = !worldState.audio.muted;
            ALTA_SFX.syncMasterGain();
            if (worldState.audio.muted) {
                ALTA_SFX.cleanupAudio('mute');
            } else {
                ALTA_SFX.stopAmbient();
                ALTA_SFX.playUi('click');
            }
            syncAudioUI();
            saveState();
        }

        function toggleAudioAmbient() {
            if (!worldState) return;
            if (!worldState.audio) worldState.audio = createDefaultAudioState();
            worldState.audio.ambientEnabled = false;
            ALTA_SFX.stopAmbient();
            ALTA_SFX.playUi('click');
            if (typeof showToast === 'function') showToast('🔕 Dengung latar Menara telah dinonaktifkan permanen (hanya SFX pendek).');
            syncAudioUI();
            saveState();
        }

        function setAudioVolume(pctVal) {
            if (!worldState) return;
            if (!worldState.audio) worldState.audio = createDefaultAudioState();
            const v = Math.max(0, Math.min(100, Number(pctVal) || 0)) / 100;
            worldState.audio.volume = Number(v.toFixed(2));
            ALTA_SFX.syncMasterGain();
            syncAudioUI();
            saveState();
        }

        function getElementResonance(char) {
            if (!char) return { tier: 0, element: 'Api', count: 0, label: 'Netral', statMultMap: {}, elemDmgBonus: 0, mpRegenPerSec: 0 };
            const eq = char.equip || {};
            const owned = Array.isArray(char.items) ? char.items : [];
            const sources = [normalizeElementName(char.element)];
            const wItem = eq.weapon && owned.includes(eq.weapon) ? (typeof ALTA_KV_CATALOG !== 'undefined' ? ALTA_KV_CATALOG.getGearDef(eq.weapon, true) : ITEM_CATALOG.find(i => i.id === eq.weapon)) : null;
            const aItem = eq.artifact && owned.includes(eq.artifact) ? (typeof ALTA_KV_CATALOG !== 'undefined' ? ALTA_KV_CATALOG.getGearDef(eq.artifact, true) : ITEM_CATALOG.find(i => i.id === eq.artifact)) : null;
            if (wItem) sources.push(getItemElement(wItem));
            if (aItem) sources.push(getItemElement(aItem));
            const comboEls = (Array.isArray(char.skillComboSlots) ? char.skillComboSlots : [])
                .map(id => (char.skills || []).find(s => String(s.id) === String(id)))
                .filter(Boolean)
                .map(s => getSkillElement(s, char));
            if (comboEls.length > 0) {
                const cCounts = {};
                comboEls.forEach(e => { cCounts[e] = (cCounts[e] || 0) + 1; });
                const domComboEl = Object.keys(cCounts).sort((a, b) => cCounts[b] - cCounts[a])[0];
                if (domComboEl) sources.push(domComboEl);
            }
            const counts = {};
            sources.forEach(e => { counts[e] = (counts[e] || 0) + 1; });
            const bestEl = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] || normalizeElementName(char.element);
            const bestCount = counts[bestEl] || 1;
            if (bestCount >= 3) {
                return {
                    tier: 3, element: bestEl, count: bestCount,
                    label: `Resonansi Agung ${bestEl} (${bestCount}/4)`,
                    desc: '+15% ATK/INT/DEF, +8% DMG Elemen, +0.25 MP/s',
                    statMultMap: { atk: 0.15, int: 0.15, def: 0.15 },
                    elemDmgBonus: 0.08,
                    mpRegenPerSec: 0.25
                };
            }
            if (bestCount === 2) {
                return {
                    tier: 2, element: bestEl, count: bestCount,
                    label: `Resonansi Harmoni ${bestEl} (2/4)`,
                    desc: '+7% ATK/INT, +4% DMG Elemen, +0.10 MP/s',
                    statMultMap: { atk: 0.07, int: 0.07 },
                    elemDmgBonus: 0.04,
                    mpRegenPerSec: 0.10
                };
            }
            return {
                tier: 0, element: bestEl, count: bestCount,
                label: 'Belum Selaras (1/4)',
                desc: 'Pasang Senjata/Artefak/Skill berelemen sama untuk Resonansi.',
                statMultMap: {},
                elemDmgBonus: 0,
                mpRegenPerSec: 0
            };
        }

        function getSkillSynergyChain(char) {
            if (!char || !Array.isArray(char.skillComboSlots) || char.skillComboSlots.length < 2) {
                return { active: false, tier: 0, label: 'Belum Terbentuk', desc: 'Isi 2–3 slot Skill Combo aktif untuk memicu Rantai Sinergi.', mpDiscount: 0, defPenPct: 0, skillDmgBonus: 0, elements: [] };
            }
            const slots = char.skillComboSlots
                .map(id => (char.skills || []).find(s => String(s.id) === String(id) && s.type === 'Aktif'))
                .filter(Boolean)
                .slice(0, 3);
            if (slots.length < 2) {
                return { active: false, tier: 0, label: 'Belum Terbentuk', desc: 'Butuh minimal 2 skill aktif terpasang pada Combo.', mpDiscount: 0, defPenPct: 0, skillDmgBonus: 0, elements: [] };
            }
            const els = slots.map(s => getSkillElement(s, char));
            const uniqueCount = new Set(els).size;
            if (slots.length === 3 && uniqueCount === 1) {
                return {
                    active: true, tier: 3, elements: els,
                    label: `Rantai Monoelemen (${els[0]} ×3)`,
                    desc: '-20% Biaya MP, +20% DEF Pierce, +12% Skill DMG',
                    mpDiscount: 0.20, defPenPct: 0.20, skillDmgBonus: 0.12
                };
            }
            if (slots.length === 3 && uniqueCount === 3) {
                return {
                    active: true, tier: 2, elements: els,
                    label: `Rantai Tri-Elemen (${els.join('→')})`,
                    desc: '-8% Biaya MP, +12% DEF Pierce, +6% Skill DMG',
                    mpDiscount: 0.08, defPenPct: 0.12, skillDmgBonus: 0.06
                };
            }
            const hasPair = (els.length >= 2 && isElementSynergyPair(els[0], els[1]))
                || (els.length >= 3 && (isElementSynergyPair(els[1], els[2]) || isElementSynergyPair(els[0], els[2])));
            if (hasPair) {
                return {
                    active: true, tier: 2, elements: els,
                    label: `Sinergi Harmonis (${els.join('•')})`,
                    desc: '-10% Biaya MP, +10% DEF Pierce, +6% Skill DMG',
                    mpDiscount: 0.10, defPenPct: 0.10, skillDmgBonus: 0.06
                };
            }
            return { active: false, tier: 1, elements: els, label: 'Kombo Standar', desc: 'Padukan elemen sama atau berpasangan untuk bonus MP & Pierce.', mpDiscount: 0, defPenPct: 0, skillDmgBonus: 0 };
        }

        function getFloorAnomaly(floor, seasonKey = null) {
            const f = parseInt(floor, 10) || 0;
            if (f < 10 || f % 10 !== 0) return null;
            const sKey = isValidMonthKey(seasonKey)
                ? seasonKey
                : ((typeof worldState !== 'undefined' && worldState && isValidMonthKey(worldState.seasonKey)) ? worldState.seasonKey : getCurrentMonthKey());
            const [y, m] = sKey.split('-').map(n => parseInt(n, 10) || 0);
            const idx = (Math.floor(f / 10) + y * 12 + m) % FLOOR_ANOMALIES.length;
            return FLOOR_ANOMALIES[idx];
        }

        function getGlobalWorldDecree(state = null) {
            const ws = state || (typeof worldState !== 'undefined' ? worldState : null);
            const p = ws && ws.player;
            if (p && WORLD_DECREES[p.job]) {
                return { holderName: p.name, job: p.job, ...WORLD_DECREES[p.job] };
            }
            const npcs = ws && Array.isArray(ws.inhabitants) ? ws.inhabitants : [];
            const sovereign = npcs.find(n => n && WORLD_DECREES[n.job]);
            if (sovereign) {
                return { holderName: sovereign.name, job: sovereign.job, ...WORLD_DECREES[sovereign.job] };
            }
            return { holderName: 'Dewan ALTA', job: 'ALTA', ...WORLD_DECREES.ALTA };
        }

        function getFeatureUnlockState(char) {
            if (!char) return { alchemy: true, appraisal: true, mutation: true };
            const lv = Math.max(1, parseInt(char.level, 10) || 1);
            const fl = Math.max(1, parseInt(char.unlockedFloor, 10) || 1);
            const cleared = Array.isArray(char.clearedFloors) ? char.clearedFloors : [];
            const pot = char.potions || {};
            const mats = char.materials || {};
            const goldSpent = (char.stats && char.stats.goldSpent) || 0;
            const hasFused = char.fused && Object.keys(char.fused).length > 0;
            const hasMutated = char.aetherMutations && Object.keys(char.aetherMutations).length > 0;

            return {
                alchemy: lv >= 3 || fl >= 2 || cleared.includes(2) || (pot.o2 || 0) > 0 || (pot.elixir || 0) > 0 || Boolean(char.coat) || (mats.elemShards || 0) > 0,
                appraisal: lv >= 5 || fl >= 3 || cleared.includes(3) || goldSpent >= 500 || hasFused || (char.sealed || 0) > 0 || (mats.appraisalLock || 0) > 0,
                mutation: lv >= 7 || fl >= 5 || cleared.includes(5) || hasFused || hasMutated
            };
        }

        function isOverdriveActive(char, hpRatio = null) {
            if (!char) return false;
            const streak = parseInt(char.overdriveStreak, 10) || 0;
            if (streak < 5) return false;
            if (hpRatio === null) {
                const stNoOd = computeStats(char, { ignoreOverdrive: true });
                hpRatio = stNoOd.maxHp > 0 ? (Number(char.hp) || 0) / stNoOd.maxHp : 1;
            }
            return hpRatio >= 0.15 && hpRatio <= 0.25;
        }

        function updateOverdriveStatus(char, hpRatio) {
            if (!char) return { active: false, triggeredNow: false };
            const inZone = hpRatio >= 0.15 && hpRatio <= 0.25;
            const wasActive = isOverdriveActive(char, hpRatio);
            if (inZone) {
                char.overdriveStreak = (parseInt(char.overdriveStreak, 10) || 0) + 1;
                const nowActive = char.overdriveStreak >= 5;
                if (nowActive && !wasActive) {
                    ALTA_SFX.playCombat('overdrive');
                    return { active: true, triggeredNow: true };
                }
                return { active: nowActive, triggeredNow: false };
            }
            char.overdriveStreak = 0;
            return { active: false, triggeredNow: false };
        }

        function renderCheckpointStatus() {
            const box = document.getElementById('sys-checkpoint-status');
            if (!box) return;
            const cp = worldState && worldState.checkpoint;
            if (!cp) {
                setText('sys-checkpoint-status', '🛡️ Auto-Checkpoint Strategis: Siap merekam otomatis sebelum Boss & Ujian Puncak.');
                return;
            }
            setText('sys-checkpoint-status', `🛡️ Checkpoint Tersimpan: Lantai ${cp.floor} • Gelombang ${cp.wave}/35 (${cp.reason}) • ${formatClock(cp.savedAt)}`);
        }

        function createStrategicCheckpoint(reason = 'Pra-Boss') {
            if (!worldState || !worldState.player) return false;
            const ab = worldState.activeBattle;
            const floor = (ab && ab.floor) ? ab.floor : selectedFloor;
            const wave = (ab && ab.wave) ? ab.wave : ((worldState.player.floorWaves || {})[floor] || 1);
            worldState.checkpoint = {
                floor,
                wave,
                apexTrialEnabled: Boolean(worldState.player.apexTrialEnabled),
                reason: String(reason || 'Pra-Boss'),
                savedAt: Date.now()
            };
            const res = flushSaveStrict({ userAction: true });
            if (res && res.ok) {
                ALTA_SFX.playUi('checkpoint');
                addLog(`[CHECKPOINT v13] Snapshot atomik tersimpan sebelum ${reason} (Lt. ${floor} • Gelombang ${wave}).`, 'system');
                renderCheckpointStatus();
                return true;
            }
            return false;
        }

        function computeStats(char, opts = {}) {
            const jobData = JOBS[char.job] || JOBS.Warrior;
            const lvOffset = Math.max(0, (char.level || 1) - 1);
            const activeBuffs = opts.ignoreBantuan ? [] : getActiveBantuanBuffs();
            const activeAdminBuffs = opts.ignoreBantuan ? [] : getActiveAdminBuffs();
            const activeStone = opts.ignoreBatuan ? null : getActiveStoneBuff();
            const activeScrollBuffs = opts.ignoreScrollBuffs ? [] : getActiveScrollBuffs();
            const activeBuff = activeBuffs.length > 0 ? (activeBuffs.find(b => b.isDivine) || activeBuffs[0]) : null;
            const hasDivineShield = activeBuffs.some(b => b.id === 'divine_shield') || activeAdminBuffs.some(ab => {
                const u = String(ab.buffType || '').toUpperCase();
                return u === 'INVULNERABLE' || u === 'BANTUAN:DIVINE_SHIELD';
            });
            const curTerrainFloor = opts.ignoreTerrain ? 0 : terrainFloor();
            const terr = opts.ignoreTerrain ? 'normal' : getTerrain(curTerrainFloor), isHeroJ = char.job === 'Hero', o2On = (char.o2Turns || 0) > 0;
            const abyssPen = terr === 'abyss' && !hasFusedEquipped(char) ? ((isHeroJ || o2On) ? 0.05 : 0.15) : 0;
            const hampaRegen = terr === 'hampa' && !o2On ? (isHeroJ ? 0.75 : 0.5) : 1;
            const saintRegen = char.job === 'Saint' ? 1.45 : 1;
            const activeAnomaly = (!opts.ignoreTerrain && curTerrainFloor > 0) ? getFloorAnomaly(curTerrainFloor) : null;
            const resonance = opts.ignoreResonance ? { tier: 0, statMultMap: {}, elemDmgBonus: 0, mpRegenPerSec: 0 } : getElementResonance(char);
            const synergy = opts.ignoreSynergy ? { active: false, mpDiscount: 0, defPenPct: 0, skillDmgBonus: 0 } : getSkillSynergyChain(char);
            const decree = opts.ignoreDecree ? null : getGlobalWorldDecree(typeof worldState !== 'undefined' ? worldState : null);

            const basePlusSp = {};
            const passiveBonus = { atk: 0, def: 0, agi: 0, int: 0, vit: 0, luk: 0, mpRegen: 0, hpRegen: 0 };

            (char.skills || []).forEach(sk => {
                if (sk.type !== 'Pasif') return;
                if (sk.stats && typeof sk.stats === 'object' && Object.keys(sk.stats).length > 0) {
                    Object.keys(sk.stats).forEach(k => {
                        if (passiveBonus.hasOwnProperty(k)) passiveBonus[k] += (Number(sk.stats[k]) || 0);
                    });
                } else if (!sk.spec && passiveBonus.hasOwnProperty(sk.passiveStat)) {
                    passiveBonus[sk.passiveStat] += (Number(sk.passiveVal) || 0);
                }
            });

            (char.titles || []).forEach(id => {
                const t = TITLE_CATALOG.find(x => x.id === id);
                if (t) Object.keys(t.stats).forEach(k => { passiveBonus[k] += t.stats[k]; });
            });
            const eq = char.equip || {};
            [eq.weapon, eq.artifact].forEach(id => {
                const it = typeof ALTA_KV_CATALOG !== 'undefined' ? ALTA_KV_CATALOG.getGearDef(id, true) : ITEM_CATALOG.find(x => x.id === id);
                if (it && (char.items || []).includes(id)) {
                    const fz = (char.fused || {})[id];
                    Object.keys(it.stats || {}).forEach(k => { passiveBonus[k] += fz ? Math.ceil(it.stats[k] * 1.5) : it.stats[k]; });
                    if (fz) passiveBonus[fz] += 1;
                }
            });

            STAT_KEYS.forEach(k => {
                const jobVal = jobData.base[k] + (jobData.growth[k] * lvOffset);
                const spVal = (char.alloc && char.alloc[k]) ? char.alloc[k] : 0;
                basePlusSp[k] = jobVal + spVal + passiveBonus[k];
            });

            // Hitung pengali seluruh buff Bantuan + Buff Batuan + Artefak + Mutasi Aether + Resonansi + Sinergi + Dekrit + Anomali
            const bantuanMult = { atk: 1, def: 1, agi: 1, int: 1, vit: 1, luk: 1 };
            let maxHpFlat = 0;
            let maxMpFlat = 0;
            let maxHpMultBonus = 0;
            let maxMpMultBonus = 0;
            let mpRegenFlatPerSec = 0;
            let hpRegenPctPerSec = 0;
            let critRateBonus = 0;
            let critDmgBonus = 0;
            let evasionBonus = 0;
            let dmgReductionPct = 0;
            let bossDmgReductionPct = 0;
            let reflectPct = 0;
            let lifestealPct = 0;
            let skillMpDiscount = 0;
            let defPenPct = 0;
            let defPctPenalty = 0;
            let executeDmgBonus = 0;
            let bossDmgBonus = 0;
            let towerDmgBonus = 0;
            let skillDmgBonus = 0;
            let elemDmgBonus = 0;
            let autoWaveDmgBonus = 0;
            let comboPerHitBonus = 0;
            let newFloorDmgBonus = 0;
            let expMultBonus = 0;
            let goldMultBonus = 0;
            let dropRateBonus = 0;
            let fragmentDropBonus = 0;
            let onKillHpPct = 0;
            let onKillMpPct = 0;
            let doubleHitChance = 0;
            let cdrPct = 0;
            let reviveOncePct = 0;
            let hasLethalSave = false;
            let hpRegenMultBonus = 0;
            let mpRegenMultBonus = 0;
            let lowHpDefBonus = 0;
            let lowHpRegenBonus = 0;
            let stoneDarknessBoost = 0;
            let stoneDivineBoost = 0;

            const applySpecBonuses = (src, mult = 1) => {
                if (!src || typeof src !== 'object') return;
                if (src.statMultAll) {
                    STAT_KEYS.forEach(k => { bantuanMult[k] += src.statMultAll * mult; });
                }
                if (src.statMultMap) {
                    Object.keys(src.statMultMap).forEach(k => {
                        if (bantuanMult.hasOwnProperty(k)) {
                            const v = src.statMultMap[k];
                            bantuanMult[k] += (v > 0 ? v * mult : v);
                        }
                    });
                }
                if (src.maxHpFlat) maxHpFlat += src.maxHpFlat * mult;
                if (src.maxMpFlat) maxMpFlat += src.maxMpFlat * mult;
                if (src.maxHpMultBonus) maxHpMultBonus += src.maxHpMultBonus * mult;
                if (src.maxMpMultBonus) maxMpMultBonus += src.maxMpMultBonus * mult;
                if (src.mpRegenPerSec) mpRegenFlatPerSec += src.mpRegenPerSec * mult;
                if (src.hpRegenPctPerSec) hpRegenPctPerSec += src.hpRegenPctPerSec * mult;
                if (src.critRateBonus) critRateBonus += src.critRateBonus * mult;
                if (src.critDmgBonus) critDmgBonus += src.critDmgBonus * mult;
                if (src.evasionBonus) evasionBonus += src.evasionBonus * mult;
                if (src.dmgReductionPct) dmgReductionPct += src.dmgReductionPct * mult;
                if (src.bossDmgReductionPct) bossDmgReductionPct += src.bossDmgReductionPct * mult;
                if (src.reflectPct) reflectPct += src.reflectPct * mult;
                if (src.lifestealPct) lifestealPct += src.lifestealPct * mult;
                if (src.skillMpDiscount) skillMpDiscount += src.skillMpDiscount * mult;
                if (src.defPenPct) defPenPct += src.defPenPct * mult;
                if (src.defPctPenalty) defPctPenalty += src.defPctPenalty;
                if (src.executeDmgBonus) executeDmgBonus += src.executeDmgBonus * mult;
                if (src.bossDmgBonus) bossDmgBonus += src.bossDmgBonus * mult;
                if (src.towerDmgBonus) towerDmgBonus += src.towerDmgBonus * mult;
                if (src.skillDmgBonus) skillDmgBonus += src.skillDmgBonus * mult;
                if (src.elemDmgBonus) elemDmgBonus += src.elemDmgBonus * mult;
                if (src.autoWaveDmgBonus) autoWaveDmgBonus += src.autoWaveDmgBonus * mult;
                if (src.comboPerHitBonus) comboPerHitBonus += src.comboPerHitBonus * mult;
                if (src.newFloorDmgBonus) newFloorDmgBonus += src.newFloorDmgBonus * mult;
                if (src.expMultBonus) expMultBonus += src.expMultBonus * mult;
                if (src.goldMultBonus) goldMultBonus += src.goldMultBonus * mult;
                if (src.dropRateBonus) dropRateBonus += src.dropRateBonus * mult;
                if (src.fragmentDropBonus) fragmentDropBonus += src.fragmentDropBonus * mult;
                if (src.onKillHpPct) onKillHpPct += src.onKillHpPct * mult;
                if (src.onKillMpPct) onKillMpPct += src.onKillMpPct * mult;
                if (src.doubleHitChance) doubleHitChance += src.doubleHitChance * mult;
                if (src.cdrPct) cdrPct += src.cdrPct * mult;
                if (src.reviveOncePct) reviveOncePct = Math.max(reviveOncePct, src.reviveOncePct);
                if (src.lethalSaveOnce) hasLethalSave = true;
                if (src.hpRegenMultBonus) hpRegenMultBonus += src.hpRegenMultBonus * mult;
                if (src.mpRegenMultBonus) mpRegenMultBonus += src.mpRegenMultBonus * mult;
                if (src.lowHpDefBonus) lowHpDefBonus += src.lowHpDefBonus * mult;
                if (src.lowHpRegenBonus) lowHpRegenBonus += src.lowHpRegenBonus * mult;
                if (src.stoneDarknessBoost) stoneDarknessBoost += src.stoneDarknessBoost * mult;
                if (src.stoneDivineBoost) stoneDivineBoost += src.stoneDivineBoost * mult;
                if (src.mpRegenBonus) mpRegenFlatPerSec += src.mpRegenBonus * mult;
            };

            [eq.weapon, eq.artifact].forEach(id => {
                const it = typeof ALTA_KV_CATALOG !== 'undefined' ? ALTA_KV_CATALOG.getGearDef(id, true) : ITEM_CATALOG.find(x => x.id === id);
                if (it && it.bonus && (char.items || []).includes(id)) {
                    const fz = (char.fused || {})[id];
                    applySpecBonuses(it.bonus, fz ? 1.5 : 1.0);
                }
                if (id && (char.items || []).includes(id) && char.aetherMutations && char.aetherMutations[id]) {
                    const mut = AETHER_MUTATIONS[char.aetherMutations[id]];
                    if (mut) applySpecBonuses(mut, 1.0);
                }
            });

            if (resonance.tier > 0) applySpecBonuses(resonance, 1.0);
            if (synergy.active) {
                skillMpDiscount += synergy.mpDiscount || 0;
                defPenPct += synergy.defPenPct || 0;
                skillDmgBonus += synergy.skillDmgBonus || 0;
            }
            if (decree) applySpecBonuses(decree, 1.0);
            if (activeAnomaly) {
                if (activeAnomaly.atkMult) bantuanMult.atk += activeAnomaly.atkMult;
                if (activeAnomaly.intMult) bantuanMult.int += activeAnomaly.intMult;
                if (activeAnomaly.defMult) bantuanMult.def += activeAnomaly.defMult;
                if (activeAnomaly.agiMult) bantuanMult.agi += activeAnomaly.agiMult;
                if (activeAnomaly.mpRegenMultBonus) mpRegenMultBonus += activeAnomaly.mpRegenMultBonus;
                if (activeAnomaly.hpRegenMult) hpRegenMultBonus += activeAnomaly.hpRegenMult;
                if (activeAnomaly.critDmgBonus) critDmgBonus += activeAnomaly.critDmgBonus;
                if (activeAnomaly.skillDmgBonus) skillDmgBonus += activeAnomaly.skillDmgBonus;
                if (activeAnomaly.evasionPenalty) evasionBonus -= activeAnomaly.evasionPenalty;
            }

            (char.skills || []).forEach(sk => {
                if (sk.type === 'Pasif' && sk.spec) {
                    applySpecBonuses(sk.spec, 1.0);
                }
            });

            activeBuffs.forEach(b => applySpecBonuses(b, 1.0));

            let adminInvulnerable = false;
            activeAdminBuffs.forEach(ab => {
                const pctVal = Math.max(0, Number(ab.value) || 0);
                const multFrac = pctVal / 100;
                const btRaw = String(ab.buffType || '').trim();
                const btUp = btRaw.toUpperCase();

                if (btUp.startsWith('BANTUAN:')) {
                    const subId = btRaw.slice(8).trim().toLowerCase();
                    const nativeDef = typeof BANTUAN_BUFFS !== 'undefined'
                        ? BANTUAN_BUFFS.find(x => String(x.id).toLowerCase() === subId)
                        : null;
                    if (nativeDef) {
                        const scale = Math.max(0.1, (pctVal || 100) / 100);
                        applySpecBonuses(nativeDef, scale);
                        if (nativeDef.isDivine) adminInvulnerable = true;
                    }
                    return;
                }
                if (btUp.startsWith('STONE:')) {
                    const subId = btRaw.slice(6).trim().toLowerCase();
                    const stoneDef = typeof STONE_BUFFS !== 'undefined'
                        ? STONE_BUFFS.find(x => String(x.id).toLowerCase() === subId)
                        : null;
                    if (stoneDef) {
                        const scale = Math.max(0.1, (pctVal || 100) / 100);
                        applySpecBonuses(stoneDef, scale);
                    }
                    return;
                }

                switch (btUp) {
                    case 'BUFF_ALL_STATS':
                        STAT_KEYS.forEach(k => { bantuanMult[k] += multFrac; });
                        break;
                    case 'BUFF_ATK':
                        bantuanMult.atk += multFrac;
                        break;
                    case 'BUFF_DEF':
                        bantuanMult.def += multFrac;
                        break;
                    case 'BUFF_AGI':
                        bantuanMult.agi += multFrac;
                        break;
                    case 'BUFF_HP':
                        maxHpMultBonus += multFrac;
                        break;
                    case 'BUFF_MP':
                        maxMpMultBonus += multFrac;
                        break;
                    case 'BUFF_CRIT':
                        critRateBonus += pctVal;
                        critDmgBonus += multFrac;
                        break;
                    case 'BOOST_GOLD':
                        goldMultBonus += multFrac;
                        break;
                    case 'BOOST_EXP':
                        expMultBonus += multFrac;
                        break;
                    case 'INVULNERABLE':
                        adminInvulnerable = true;
                        break;
                    default:
                        break;
                }
            });

            // Modifier Event Live Server (WITA)
            if (typeof ALTA_ECOSYSTEM !== 'undefined' && typeof ALTA_ECOSYSTEM.getActiveEventModifiers === 'function') {
                const evMods = ALTA_ECOSYSTEM.getActiveEventModifiers();
                if (evMods) {
                    if (evMods.all_stats) STAT_KEYS.forEach(k => { bantuanMult[k] += (evMods.all_stats / 100); });
                    ['atk', 'def', 'agi', 'int', 'vit', 'luk'].forEach(k => {
                        if (evMods[k]) bantuanMult[k] += (evMods[k] / 100);
                    });
                    if (evMods.exp_rate) expMultBonus += (evMods.exp_rate / 100);
                    if (evMods.drop_rate) dropRateBonus += (evMods.drop_rate / 100);
                    if (evMods.crit_rate) critRateBonus += evMods.crit_rate;
                    if (evMods.skill_mp_cost) skillMpDiscount -= (evMods.skill_mp_cost / 100);
                }
            }

            // Modifier Skin Karakter Aktif & Global World Buffs
            if (typeof ALTA_ECOSYSTEM !== 'undefined') {
                const activeSkin = ALTA_ECOSYSTEM.getActiveSkin ? ALTA_ECOSYSTEM.getActiveSkin(char) : null;
                if (activeSkin && activeSkin.buffs) {
                    const sb = activeSkin.buffs;
                    STAT_KEYS.forEach(k => {
                        const pct = Number(sb[`${k}Pct`]) || 0;
                        if (pct) bantuanMult[k] += (pct / 100);
                    });
                    if (sb.hpPct) maxHpMultBonus += (Number(sb.hpPct) / 100);
                    if (sb.mpPct) maxMpMultBonus += (Number(sb.mpPct) / 100);
                    if (sb.critPct) critRateBonus += Number(sb.critPct);
                }
                const ecoGlobal = ALTA_ECOSYSTEM.getEcosystem ? ALTA_ECOSYSTEM.getEcosystem() : null;
                const worldBuffs = (ecoGlobal && ecoGlobal.buffs && typeof ecoGlobal.buffs === 'object' && !Array.isArray(ecoGlobal.buffs)) ? ecoGlobal.buffs : {};
                Object.values(worldBuffs).forEach(wb => {
                    if (!wb || wb.active === false) return;
                    const val = Number(wb.value) || 0;
                    if (!val) return;
                    const frac = val / 100;
                    const tgt = String(wb.stat || 'all_stats').toLowerCase();
                    if (tgt === 'all_stats') STAT_KEYS.forEach(k => { bantuanMult[k] += frac; });
                    else if (STAT_KEYS.includes(tgt)) bantuanMult[tgt] += frac;
                    else if (tgt === 'hp') maxHpMultBonus += frac;
                    else if (tgt === 'mp') maxMpMultBonus += frac;
                    else if (tgt === 'crit') critRateBonus += val;
                    else if (tgt === 'exp') expMultBonus += frac;
                    else if (tgt === 'drop') dropRateBonus += frac;
                });
            }

            const battleCtx = opts.ignoreBattleBuffs
                ? null
                : (opts.battle !== undefined
                    ? opts.battle
                    : ((typeof worldState !== 'undefined' && worldState && worldState.activeBattle && !worldState.activeBattle.finished)
                        ? worldState.activeBattle
                        : null));
            if (battleCtx && Array.isArray(battleCtx.combatBuffs)) {
                battleCtx.combatBuffs.forEach(cb => {
                    if (cb && cb.turns > 0 && cb.spec) applySpecBonuses(cb.spec, 1.0);
                });
            }

            let effectiveActiveStone = activeStone;
            if (activeStone && activeStone.statMultAll) {
                const resonanceMult = activeStone.id === 'stone_darkness'
                    ? (1 + stoneDarknessBoost)
                    : (activeStone.id === 'stone_divine' ? (1 + stoneDivineBoost) : 1);
                const boostedStoneMult = activeStone.statMultAll * resonanceMult;
                STAT_KEYS.forEach(k => { bantuanMult[k] += boostedStoneMult; });
                if (resonanceMult !== 1) {
                    effectiveActiveStone = { ...activeStone, statMultAll: boostedStoneMult };
                }
            }

            // ALTA v13.2: Pasif 5 Job (Mage, Warrior, Archer, Assassin, Healer)
            if (char.job === 'Mage') {
                maxMpMultBonus += 0.35;
                mpRegenMultBonus += 0.40;
                skillMpDiscount += 0.15;
                skillDmgBonus += 0.30 + (resonance.tier > 0 ? 0.10 : 0);
                maxHpMultBonus -= 0.15;
                defPctPenalty += 0.10;
            } else if (char.job === 'Warrior') {
                maxHpMultBonus += 0.20;
                bantuanMult.def += 0.15;
                lifestealPct += 0.05;
            } else if (char.job === 'Archer') {
                bantuanMult.agi += 0.20;
                defPenPct += 0.25;
            } else if (char.job === 'Assassin') {
                bantuanMult.agi += 0.15;
                doubleHitChance += 0.18;
            } else if (char.job === 'Healer') {
                maxMpMultBonus += 0.25;
            }

            if (defPctPenalty > 0) bantuanMult.def -= defPctPenalty;
            STAT_KEYS.forEach(k => { bantuanMult[k] = Math.max(0.25, bantuanMult[k]); });

            const buffedVit = Math.round(basePlusSp.vit * bantuanMult.vit);
            const buffedInt = Math.round(basePlusSp.int * bantuanMult.int);
            if (char.job === 'Mage') {
                mpRegenFlatPerSec += Number((buffedInt * 0.005).toFixed(2));
            }

            const maxHp = Math.max(50, Math.round((60 + buffedVit * 14 + char.level * 12) * Math.max(0.25, 1 + maxHpMultBonus)) + Math.round(maxHpFlat));
            const maxMp = Math.max(30, Math.round((40 + buffedInt * 12 + char.level * 8) * Math.max(0.25, 1 + maxMpMultBonus)) + Math.round(maxMpFlat));

            const curHp = Math.min(maxHp, Math.max(0, Number(char.hp) ?? maxHp));
            const hpRatio = curHp / maxHp;

            // Insting Bertahan: +DEF & +Regen saat HP < 40%
            if (hpRatio < 0.40) {
                if (lowHpDefBonus > 0) bantuanMult.def += lowHpDefBonus;
                if (lowHpRegenBonus > 0) {
                    hpRegenMultBonus += lowHpRegenBonus;
                    mpRegenMultBonus += lowHpRegenBonus;
                }
            }

            // Status Overdrive v13.0: Bertahan 5 gelombang berturut-turut di 15%–25% HP -> 2x MP regen & +25% Crit Rate (+15% Crit DMG)
            const overdriveActive = !opts.ignoreOverdrive && (parseInt(char.overdriveStreak, 10) || 0) >= 5 && hpRatio >= 0.15 && hpRatio <= 0.25;
            if (overdriveActive) {
                critRateBonus += 25;
                critDmgBonus += 0.15;
            }

            const sealThresholdHp = Math.ceil(maxHp * DUNGEON_SEAL_HP_RATIO);
            const isDungeonSealed = curHp < sealThresholdHp;
            const hpNeededToUnseal = Math.max(0, sealThresholdHp - curHp);

            let woundMult = 1.0;
            let woundLabel = 'TUBUH PRIMA';
            let vitalZone = 'normal';

            if (curHp <= 0) {
                woundMult = 0.35;
                woundLabel = 'KO / PINGSAN';
                vitalZone = 'critical';
            } else if (hpRatio <= 0.25) {
                woundMult = 0.65;
                woundLabel = 'SEKARAT (-35% STAT)';
                vitalZone = 'critical';
            } else if (isDungeonSealed) {
                woundMult = 0.85;
                woundLabel = 'VITALITAS RENDAH (-15%)';
                vitalZone = 'low';
            }

            const isImmuneExhaust = activeBuffs.some(b => b.id === 'pure_oxygen') || activeAdminBuffs.some(ab => String(ab.buffType || '').toLowerCase() === 'bantuan:pure_oxygen');
            const exhaustMult = (char.exhausted && !isImmuneExhaust) ? 0.60 : 1.0;

            const debuffPct = { atk: 0, def: 0, agi: 0, int: 0, vit: 0, luk: 0 };
            let debuffMpRegen = 0;

            (char.debuffs || []).forEach(d => {
                if (d.stat === 'mpRegen') {
                    debuffMpRegen += (d.flat || 0);
                } else if (debuffPct.hasOwnProperty(d.stat)) {
                    debuffPct[d.stat] += (d.pct || 0);
                }
                if (d.stat2 && debuffPct.hasOwnProperty(d.stat2)) {
                    debuffPct[d.stat2] += (d.pct2 || 0);
                }
            });

            const activePunishEffects = (typeof worldState !== 'undefined' && worldState && Array.isArray(worldState.adminDebuffs))
                ? worldState.adminDebuffs.filter(e => e && (!e.expiresAt || Number(e.expiresAt) > Date.now()))
                : [];
            activePunishEffects.forEach(e => {
                const stKey = String(e.stat || 'all').toLowerCase();
                const frac = Math.min(0.95, Math.max(0.01, (Number(e.pct) || 0) / 100));
                const isBuff = String(e.kind || 'debuff').toLowerCase() === 'buff';
                if (stKey === 'all') {
                    STAT_KEYS.forEach(k => {
                        if (isBuff) bantuanMult[k] += frac;
                        else debuffPct[k] += frac;
                    });
                } else if (debuffPct.hasOwnProperty(stKey)) {
                    if (isBuff) bantuanMult[stKey] += frac;
                    else debuffPct[stKey] += frac;
                }
            });

            const effective = {};
            const deltas = {};
            const flatScrollAtkBonus = activeScrollBuffs.reduce((sum, sb) => sum + (Number(sb.atkFlat) || 0), 0);

            STAT_KEYS.forEach(k => {
                let val = basePlusSp[k] * bantuanMult[k] * woundMult;
                if (abyssPen && (k === 'atk' || k === 'def' || k === 'int')) val *= (1 - abyssPen);
                if (['atk', 'def', 'agi'].includes(k)) {
                    val *= exhaustMult;
                }
                val *= Math.max(0.25, 1 - debuffPct[k]);
                effective[k] = Math.max(1, Math.round(val) + (k === 'atk' ? flatScrollAtkBonus : 0));
                deltas[k] = effective[k] - basePlusSp[k];
            });

            const vc = (typeof ALTA_ECOSYSTEM !== 'undefined' && typeof ALTA_ECOSYSTEM.getVitalConfig === 'function')
                ? ALTA_ECOSYSTEM.getVitalConfig()
                : {
                    hpRegenAmount: 1,
                    hpRegenIntervalSec: 35,
                    mpBaseRatePerSec: MP_BASE_RATE_PER_SEC,
                    mpExhaustRatePerSec: MP_EXHAUST_RATE_PER_SEC,
                    criticalRegenMultiplier: 1.0,
                    exhaustedRegenMultiplier: 1.0
                };
            const isExhaustActive = Boolean(char.exhausted && !isImmuneExhaust);
            const baseMpRate = isExhaustActive ? vc.mpExhaustRatePerSec : vc.mpBaseRatePerSec;
            const overdriveMpMult = overdriveActive ? 2.0 : 1.0;
            const criticalRegenMult = vitalZone === 'critical' ? vc.criticalRegenMultiplier : 1.0;
            const exhaustedRegenMult = isExhaustActive ? vc.exhaustedRegenMultiplier : 1.0;
            const curFloorCfg = (!opts.ignoreTerrain && curTerrainFloor > 0 && typeof getTowerFloorCfg === 'function') ? getTowerFloorCfg(curTerrainFloor) : null;
            const floorHpRegenFactor = curFloorCfg && Number.isFinite(Number(curFloorCfg.hpRegenModPct)) ? Math.max(0, 1 + (Number(curFloorCfg.hpRegenModPct) / 100)) : 1;
            const floorMpRegenFactor = curFloorCfg && Number.isFinite(Number(curFloorCfg.mpRegenModPct)) ? Math.max(0, 1 + (Number(curFloorCfg.mpRegenModPct) / 100)) : 1;
            const mpPerSec = Number((Math.max(0.01, baseMpRate + mpRegenFlatPerSec + (passiveBonus.mpRegen * 0.05) - debuffMpRegen) * hampaRegen * saintRegen * Math.max(0.2, 1 + mpRegenMultBonus) * overdriveMpMult * criticalRegenMult * exhaustedRegenMult * floorMpRegenFactor).toFixed(2));
            const hpRegenRateMult = Math.max(0.1, (1 + hpRegenMultBonus) * floorHpRegenFactor * criticalRegenMult * exhaustedRegenMult);
            const hpRegenIntervalSec = Math.max(5, Math.floor(Number(vc.hpRegenIntervalSec) || 35));
            const hpRegenIntervalMs = hpRegenIntervalSec * 1000;
            const hpPer35Sec = Math.max(0, Math.floor(Number(vc.hpRegenAmount) || 0) + passiveBonus.hpRegen);

            let secondsToUnseal = 0;
            if (hpNeededToUnseal > 0 && hpPer35Sec > 0) {
                const ticksNeeded = Math.ceil(hpNeededToUnseal / hpPer35Sec);
                const remCurrentTickMs = Math.max(0, hpRegenIntervalMs - (char.hpAccumMs || 0));
                const speedMult = hpRegenRateMult * (char.job === 'Saint' ? 1.45 : 1);
                const totalMs = (remCurrentTickMs + Math.max(0, ticksNeeded - 1) * hpRegenIntervalMs) / speedMult;
                secondsToUnseal = Math.max(1, Math.ceil(totalMs / 1000));
            }

            return {
                basePlusSp,
                effective,
                deltas,
                maxHp,
                maxMp,
                maxHpFlat: Math.round(maxHpFlat),
                maxMpFlat: Math.round(maxMpFlat),
                hpRatio,
                vitalZone,
                woundLabel,
                sealThresholdHp,
                isDungeonSealed,
                hpNeededToUnseal,
                secondsToUnseal,
                mpPerSec,
                hpPer35Sec,
                hpRegenIntervalSec,
                hpRegenRateMult,
                hpRegenPctPerSec,
                activeBuff,
                activeBuffs,
                activeAdminBuffs,
                activeStone: effectiveActiveStone,
                activeScrollBuffs,
                hasDivineShield,
                adminInvulnerable,
                resonance,
                synergy,
                decree,
                activeAnomaly,
                overdriveActive,
                overdriveStreak: parseInt(char.overdriveStreak, 10) || 0,
                elemDmgBonus,
                critRateBonus,
                critDmgBonus,
                evasionBonus: Math.max(0, evasionBonus),
                dmgReductionPct: Math.min(0.75, dmgReductionPct),
                bossDmgReductionPct: Math.min(0.75, bossDmgReductionPct),
                reflectPct,
                lifestealPct,
                skillMpDiscount: Math.min(0.75, skillMpDiscount),
                defPenPct: Math.min(0.85, defPenPct),
                defPctPenalty,
                executeDmgBonus,
                bossDmgBonus,
                towerDmgBonus,
                skillDmgBonus,
                autoWaveDmgBonus,
                comboPerHitBonus,
                newFloorDmgBonus,
                expMultBonus,
                goldMultBonus,
                dropRateBonus,
                fragmentDropBonus,
                onKillHpPct,
                onKillMpPct,
                doubleHitChance: Math.min(0.75, doubleHitChance),
                cdrPct: Math.min(0.65, cdrPct),
                reviveOncePct,
                hasLethalSave
            };
        }

        function formatDurationShort(totalSec) {
            const s = Math.max(0, Math.ceil(totalSec));
            const mins = Math.floor(s / 60);
            const secs = s % 60;
            return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
        }

        // Rank Guild (administratif) ala isekai, tersebar di Lv. 1-120.
        // S dimulai setelah Menara Lantai 100 tamat (Lv. 101+), SSS hanya untuk Lv. MAX (120).
        function computeGuildRank(level) {
            const lv = Math.max(1, parseInt(level, 10) || 1);
            if (lv >= MAX_LEVEL) return 'SSS';
            if (lv >= 115) return 'SS';
            if (lv >= 101) return 'S';
            if (lv >= 85) return 'A';
            if (lv >= 65) return 'B';
            if (lv >= 45) return 'C';
            if (lv >= 25) return 'D';
            if (lv >= 10) return 'E';
            return 'F';
        }

        function formatMpVal(val) {
            const num = Number(val) || 0;
            return num.toFixed(1);
        }

        function processRealtimeRegen(char, nowMs) {
            const last = char.lastTickAt || nowMs;
            const deltaMs = Math.max(0, nowMs - last);
            char.lastTickAt = nowMs;

            if (deltaMs <= 0) return false;

            const stBefore = computeStats(char);
            let changed = false;

            // 1. Akumulator MP Oksigen (+0.40/s + pengali buff)
            if (char.mp < stBefore.maxMp) {
                char.mpAccumMs = (char.mpAccumMs || 0) + deltaMs;
                if (char.mpAccumMs >= 1000) {
                    const secs = Math.floor(char.mpAccumMs / 1000);
                    char.mpAccumMs %= 1000;
                    const nextMp = Math.min(stBefore.maxMp, Number((char.mp + secs * stBefore.mpPerSec).toFixed(2)));
                    if (nextMp !== char.mp) {
                        char.mp = nextMp;
                        changed = true;
                    }
                }
            } else {
                char.mpAccumMs = 0;
            }

            if (char.exhausted && char.mp >= Math.ceil(stBefore.maxMp * 0.25)) {
                char.exhausted = false;
                addLog(`[OTAK AI] Aliran mana oksigen ${char.name} mencapai 25%. Status KELELAHAN dicabut.`, 'ai');
                changed = true;
            }

            // 2. Akumulator HP Alami (terhubung Vital Global Admin + pengali buff + regen %/detik dari Artefak)
            const hpIntervalMs = Math.max(5000, (stBefore.hpRegenIntervalSec || 35) * 1000);
            if (char.hp < stBefore.maxHp) {
                char.hpAccumMs = (char.hpAccumMs || 0) + deltaMs * (char.job === 'Saint' ? 1.45 : 1) * (stBefore.hpRegenRateMult || 1);
                if (char.hpAccumMs >= hpIntervalMs) {
                    const cycles = Math.floor(char.hpAccumMs / hpIntervalMs);
                    char.hpAccumMs %= hpIntervalMs;
                    const deltaHp = applyHpChange(char, cycles * stBefore.hpPer35Sec, { stats: stBefore });
                    if (deltaHp !== 0) {
                        changed = true;
                    }
                }
                if (stBefore.hpRegenPctPerSec > 0) {
                    char.pctHpAccumMs = (char.pctHpAccumMs || 0) + deltaMs;
                    if (char.pctHpAccumMs >= 1000) {
                        const pSecs = Math.floor(char.pctHpAccumMs / 1000);
                        char.pctHpAccumMs %= 1000;
                        const pctHeal = Math.max(1, Math.round(stBefore.maxHp * stBefore.hpRegenPctPerSec * pSecs));
                        const deltaPctHp = applyHpChange(char, pctHeal, { stats: stBefore });
                        if (deltaPctHp !== 0) changed = true;
                    }
                } else {
                    char.pctHpAccumMs = 0;
                }
            } else {
                char.hpAccumMs = 0;
                char.pctHpAccumMs = 0;
            }

            const stAfter = changed ? computeStats(char) : stBefore;
            if (wasDungeonSealed && !stAfter.isDungeonSealed) {
                wasDungeonSealed = false;
                addLog(`[OTAK AI] Vitalitas ${char.name} pulih ke ambang 35% (${char.hp}/${stAfter.maxHp} HP). Segel sementara MENARA ALTA dibuka kembali!`, 'ai');
                showToast('SEGEL MENARA TERBUKA! (HP ≥ 35%)');
                changed = true;
            } else if (stAfter.isDungeonSealed) {
                wasDungeonSealed = true;
            }

            return changed;
        }

        /* ==========================================================================
           5. LOGIKA BANNER KUNCI PERMANEN 5 DETIK (AUTO-DISMISS TOTAL)
           ========================================================================== */
        function syncLockNotificationState() {
            const editBanner = document.getElementById('edit-mode-banner');
            const lockBanner = document.getElementById('lock-warning-banner');
            const sealNote = document.getElementById('ui-soul-seal-note');
            const lockWrapper = document.getElementById('lock-action-wrapper');

            if (!worldState.locked) {
                editBanner.classList.remove('hidden');
                lockBanner.classList.add('hidden');
                sealNote.classList.remove('hidden');
                sealNote.textContent = 'Dapat diubah 1x sebelum dikunci';
                lockWrapper.classList.remove('hidden');
                return;
            }

            editBanner.classList.add('hidden');
            lockWrapper.classList.add('hidden');

            const elapsed = worldState.lockedAt ? (Date.now() - worldState.lockedAt) : LOCK_NOTICE_DURATION_MS + 1;
            const remaining = LOCK_NOTICE_DURATION_MS - elapsed;

            if (remaining <= 0) {
                lockBanner.classList.add('hidden');
                sealNote.classList.add('hidden');
                if (lockBannerTimer) {
                    clearInterval(lockBannerTimer);
                    lockBannerTimer = null;
                }
                return;
            }

            lockBanner.classList.remove('hidden');
            lockBanner.style.opacity = '1';
            sealNote.classList.remove('hidden');
            sealNote.textContent = '🔒 Terkunci Permanen di Lokal';
            sealNote.className = 'font-mono text-[10px] text-amber-300 font-bold';

            if (!lockBannerTimer) {
                lockBannerTimer = setInterval(() => {
                    const rem = LOCK_NOTICE_DURATION_MS - (Date.now() - worldState.lockedAt);
                    if (rem <= 0) {
                        clearInterval(lockBannerTimer);
                        lockBannerTimer = null;
                        lockBanner.style.opacity = '0';
                        sealNote.classList.add('hidden');
                        setTimeout(() => {
                            lockBanner.classList.add('hidden');
                        }, 450);
                    } else {
                        const secText = (rem / 1000).toFixed(1) + 's';
                        const pct = Math.max(0, Math.min(100, (rem / LOCK_NOTICE_DURATION_MS) * 100));
                        setText('lock-countdown-text', secText);
                        document.getElementById('lock-countdown-bar').style.width = pct + '%';
                    }
                }, 100);
            }
        }

        /* ==========================================================================
           6. RENDER JENDELA STATUS UTAMA (HALAMAN 1)
           ========================================================================== */
        function renderStatic() {
            const char = worldState.player;
            const isLocked = Boolean(worldState.locked);
            const st = computeStats(char);

            if (char.hp > st.maxHp) char.hp = st.maxHp;
            if (char.mp > st.maxMp) char.mp = st.maxMp;

            syncLockNotificationState();
            syncEventNotifDot();
            const ecoVer = (typeof window !== 'undefined' && window.__ALTA_UI_VERSION_LABEL) ? window.__ALTA_UI_VERSION_LABEL : formatAltaVersion(BUILD_VERSION);
            const ecoObj = (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.getEcosystem()) || null;
            const ecoSeason = ecoObj && ecoObj.season ? ecoObj.season : null;
            const seasonDisplay = (ecoSeason && (ecoSeason.name || (ecoSeason.number ? `Season ${ecoSeason.number}` : ''))) || `Season ${Math.max(2, Number(worldState.seasonNumber) || 2)}`;
            setText('ui-season-badge', seasonDisplay);
            setText('ui-build-version', ecoVer);
            setText('ui-build-version-top', ecoVer);
            setText('sys-save-version-badge', ecoVer);
            if (typeof ALTA_ECOSYSTEM !== 'undefined' && typeof ALTA_ECOSYSTEM.renderRankBadges === 'function') ALTA_ECOSYSTEM.renderRankBadges();
            if (typeof syncHelpRedeemUIs === 'function') syncHelpRedeemUIs();
            if (typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.renderUi === 'function') ALTA_CLOUD_KEY.renderUi();
            if (typeof ALTA_UNIQUE_TICKETS !== 'undefined') ALTA_UNIQUE_TICKETS.renderStatusBox();

            ['inp-name', 'inp-age', 'inp-title'].forEach(id => {
                document.getElementById(id).disabled = isLocked;
            });
            if (document.activeElement !== document.getElementById('inp-name')) {
                document.getElementById('inp-name').value = char.name;
            }
            if (document.activeElement !== document.getElementById('inp-age')) {
                document.getElementById('inp-age').value = char.age;
            }
            if (document.activeElement !== document.getElementById('inp-title')) {
                document.getElementById('inp-title').value = char.title;
            }

            const btnJob = document.getElementById('btn-select-job');
            btnJob.disabled = isLocked;
            setText('ui-job-display', char.job);
            document.getElementById('ui-job-chevron').classList.toggle('hidden', isLocked);
            const actSk = (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.getActiveSkin) ? ALTA_ECOSYSTEM.getActiveSkin(char) : null;
            const avBadgeEl = document.getElementById('ui-avatar-badge');
            const avEmoji = char.avatar || '⚔️';
            const fxMountKey = `${avEmoji}|${actSk ? `${actSk.id}|${actSk.fxMode || 'preset'}|${actSk.fxHash || ''}|${actSk.accentColor || ''}` : 'NONE'}`;
            if (avBadgeEl) {
                if (avBadgeEl.dataset.altaFxMountKey !== fxMountKey) {
                    avBadgeEl.dataset.altaFxMountKey = fxMountKey;
                    avBadgeEl.textContent = avEmoji;
                    if (typeof AltaFxGuard !== 'undefined' && AltaFxGuard.mountSafeFxShadow) {
                        AltaFxGuard.mountSafeFxShadow(avBadgeEl, actSk);
                    } else if (!actSk) {
                        avBadgeEl.style.boxShadow = '';
                        avBadgeEl.style.borderColor = '';
                    }
                }
            } else {
                setText('ui-avatar-badge', avEmoji);
            }
            const skinPill = document.getElementById('ui-active-skin-pill');
            if (skinPill) {
                if (actSk) {
                    skinPill.textContent = `${actSk.icon || '🧥'} ${actSk.name}`;
                    skinPill.classList.remove('hidden');
                } else {
                    skinPill.classList.add('hidden');
                }
            }

            // LEVEL & EXP (MAX LV. 120)
            const isMaxLevel = char.level >= MAX_LEVEL;
            const resetLvBtn = document.getElementById('btn-reset-level');
            resetLvBtn.classList.toggle('hidden', !isMaxLevel);
            if (!isMaxLevel) disarmResetLevelButton();
            if (isMaxLevel) {
                setText('ui-level', `Lv. ${MAX_LEVEL} (MAX)`);
                setText('ui-exp-text', `(BATAS PUNCAK)`);
                document.getElementById('ui-exp-bar').style.width = '100%';
            } else {
                const needed = reqExp(char.level);
                const expPct = Math.min(100, Math.max(0, (char.exp / needed) * 100));
                setText('ui-level', `Lv. ${char.level}`);
                setText('ui-exp-text', `(${char.exp} / ${needed})`);
                document.getElementById('ui-exp-bar').style.width = expPct + '%';
            }

            const spBadge = document.getElementById('ui-sp-badge');
            const spInitBanner = document.getElementById('ui-sp-initial-banner');
            const resetSpBtn = document.getElementById('btn-reset-sp');
            const hasAllocated = STAT_KEYS.some(k => (char.alloc[k] || 0) > 0);

            if (char.sp > 0) {
                spBadge.textContent = `SP: ${char.sp}`;
                spBadge.classList.remove('hidden');
                spInitBanner.classList.remove('hidden');
                setText('ui-sp-initial-count', `${char.sp} Poin`);
            } else {
                spBadge.classList.add('hidden');
                spInitBanner.classList.add('hidden');
            }

            if (!isLocked && hasAllocated) {
                resetSpBtn.classList.remove('hidden');
            } else {
                resetSpBtn.classList.add('hidden');
            }

            const btnEl = document.getElementById('btn-select-element');
            btnEl.disabled = isLocked;
            setText('ui-element-display', char.element);
            document.getElementById('ui-element-chevron').classList.toggle('hidden', isLocked);

            const elData = ELEMENTS[char.element] || ELEMENTS.Api;
            setText('ui-el-strong', elData.strong.join(', '));
            setText('ui-el-weak', elData.weak.join(', '));

            const addSkillBtn = document.getElementById('btn-add-skill');
            addSkillBtn.classList.toggle('hidden', isLocked || (char.skills.length >= 3));

            const skList = document.getElementById('ui-skills-list');
            if (!char.skills || char.skills.length === 0) {
                skList.innerHTML = `<div class="text-slate-500 py-1 font-mono text-xs">Belum ada skill terdaftar.</div>`;
            } else {
                skList.innerHTML = char.skills.map(sk => {
                    const isPassive = sk.type === 'Pasif';
                    const tierColor = (sk.tier === 'Ultimate Skill' || sk.tierCode === 't5') ? 'text-amber-300'
                        : (sk.tier === 'Unique Skill' || sk.tierCode === 't4') ? 'text-purple-300'
                        : sk.tierCode === 't3' ? 'text-cyan-300'
                        : sk.tierCode === 't2' ? 'text-emerald-300'
                        : sk.tierCode === 't1' ? 'text-slate-300'
                        : 'text-cyan-300';
                    const kindLabel = sk.skillKind || sk.type;
                    let detail = '';
                    let rightAction = '';

                    if (isPassive) {
                        if (sk.spec && sk.desc) {
                            detail = ` — <span class="text-emerald-300">${escapeHtml(sk.desc)}</span>`;
                        } else if (sk.stats && typeof sk.stats === 'object' && Object.keys(sk.stats).length > 0) {
                            const statTxt = Object.keys(sk.stats).map(k => `+${sk.stats[k]} ${k.toUpperCase()}`).join(', ');
                            detail = ` — <span class="text-emerald-300">${escapeHtml(statTxt)}${sk.desc ? ' (' + escapeHtml(sk.desc) + ')' : ''}</span>`;
                        } else {
                            const pValDisplay = sk.passiveStat === 'mpRegen'
                                ? `+${(sk.passiveVal * 0.05).toFixed(2)} Regen MP/s`
                                : sk.passiveStat === 'hpRegen'
                                    ? `+${sk.passiveVal} HP/35s`
                                    : `+${sk.passiveVal || 0} ${(sk.passiveStat || '').toUpperCase()}`;
                            detail = ` — <span class="text-emerald-300">${pValDisplay}</span>`;
                        }
                    } else {
                        const mpShow = skillMpCost(char, sk.mp, sk.effectKind);
                        const cdTxt = sk.cdSec ? ` • CD ${sk.cdSec}s` : '';
                        detail = ` — <span class="text-cyan-300">${mpShow} MP${cdTxt}</span>`;
                        if (sk.effectKind === 'heal') {
                            const canCastField = !char.exhausted && char.mp >= mpShow && (char.hp < st.maxHp || (char.debuffs && char.debuffs.length > 0));
                            rightAction = `<button type="button" onclick="castFieldHealSkill(${sk.id})" ${canCastField ? '' : 'disabled'} class="sys-btn px-2 py-0.5 rounded text-[11px] text-emerald-300 border-emerald-500/40 shrink-0">Gunakan</button>`;
                        }
                    }

                    if (!isLocked) {
                        rightAction += `<button type="button" onclick="deleteSkill(${sk.id})" class="text-slate-500 hover:text-rose-400 px-1.5 py-0.5 text-xs shrink-0">✕</button>`;
                    }

                    return `
                        <div class="flex items-start sm:items-center justify-between gap-2 bg-slate-950/85 border border-slate-800/90 rounded px-2.5 py-2">
                            <div class="min-w-0 flex-1 break-words leading-snug">
                                <span class="${tierColor} font-bold">[${escapeHtml(sk.tier)}]</span>
                                <span class="text-slate-400">[${escapeHtml(kindLabel)}]</span>
                                <span class="text-white font-bold">${escapeHtml(sk.name)}</span>${detail}
                            </div>
                            <div class="flex items-center gap-1 shrink-0">${rightAction}</div>
                        </div>
                    `;
                }).join('');
            }

            renderCharsExtra();
            updateRealtimeVitals();
        }

        function updateRealtimeVitals(flashStatKeys = []) {
            const char = worldState.player;
            const isLocked = Boolean(worldState.locked);
            const st = computeStats(char);

            if (char.hp > st.maxHp) char.hp = st.maxHp;
            if (char.mp > st.maxMp) char.mp = st.maxMp;

            const wantGoldAscended = (char.level || 1) >= 50;
            if (document.body.classList.contains('golden-ascended-state') !== wantGoldAscended) {
                document.body.classList.toggle('golden-ascended-state', wantGoldAscended);
            }
            const mainFrame = document.getElementById('main-frame');
            if (mainFrame && mainFrame.classList.contains('has-ancient-runes') !== wantGoldAscended) {
                mainFrame.classList.toggle('has-ancient-runes', wantGoldAscended);
            }
            const ancLeft = document.getElementById('status-ancient-left');
            const ancRight = document.getElementById('status-ancient-right');
            const lv50Badge = document.getElementById('ui-level-50-badge');
            if (ancLeft) ancLeft.classList.toggle('hidden', !wantGoldAscended);
            if (ancRight) ancRight.classList.toggle('hidden', !wantGoldAscended);
            if (lv50Badge) lv50Badge.classList.toggle('hidden', !wantGoldAscended);

            const wantCrit = st.vitalZone === 'critical';
            const wantLow = st.vitalZone === 'low';
            if (document.body.classList.contains('critical-state') !== wantCrit) {
                document.body.classList.toggle('critical-state', wantCrit);
            }
            if (document.body.classList.contains('low-vital-state') !== wantLow) {
                document.body.classList.toggle('low-vital-state', wantLow);
            }
            const wantAurora = char.activeCosmetic === 'cosmetic_aurora';
            const wantAbyss = char.activeCosmetic === 'cosmetic_abyss';
            if (document.body.classList.contains('v13-cosmetic-aurora') !== wantAurora) {
                document.body.classList.toggle('v13-cosmetic-aurora', wantAurora);
            }
            if (document.body.classList.contains('v13-cosmetic-abyss') !== wantAbyss) {
                document.body.classList.toggle('v13-cosmetic-abyss', wantAbyss);
            }
            if (typeof syncAudioUI === 'function') syncAudioUI();

            renderDailyLoginUI();

            const navDungeonBtn = document.getElementById('nav-tab-dungeon');
            if (navDungeonBtn) {
                const nextNavTxt = st.isDungeonSealed ? '🔒 Menara' : 'Menara';
                if (navDungeonBtn.textContent !== nextNavTxt) navDungeonBtn.textContent = nextNavTxt;
            }

            // Sinkronisasi Banner Buff Batuan, Bantuan, Sihir Scroll & Admin Buff Aktif di Jendela Status Utama
            const statusBuffBanner = document.getElementById('status-active-buff-banner');
            const stBuffs = Array.isArray(st.activeBuffs) ? st.activeBuffs : (st.activeBuff ? [st.activeBuff] : []);
            const stAdminBuffs = Array.isArray(st.activeAdminBuffs) ? st.activeAdminBuffs : [];
            const stStone = st.activeStone;
            const stScrolls = Array.isArray(st.activeScrollBuffs) ? st.activeScrollBuffs : [];
            if (stStone || stBuffs.length > 0 || stScrolls.length > 0 || stAdminBuffs.length > 0) {
                const pausePrefix = isBantuanTimeRunning() ? '' : '⏸ ';
                const adminSummary = stAdminBuffs.map(ab => {
                    const u = String(ab.buffType || '').toUpperCase();
                    const isInv = u === 'INVULNERABLE' || u === 'BANTUAN:DIVINE_SHIELD';
                    const isNative = u.startsWith('BANTUAN:') || u.startsWith('STONE:');
                    const valTxt = isInv ? 'Kebal 100%' : (isNative ? `Skala ${Number(ab.value) || 100}%` : `+${Number(ab.value) || 0}%`);
                    return `${ab.icon || '⚡'} ${ab.title || ab.buffLabel || ab.buffType} (${valTxt} • ${formatAdminBuffRemaining(ab.remainingSec)})`;
                }).join(' • ');
                const adminSuffix = adminSummary ? ` • Admin: ${adminSummary}` : '';
                statusBuffBanner.classList.remove('hidden');
                if (!stStone && stBuffs.length === 0 && stScrolls.length === 0 && stAdminBuffs.length > 0) {
                    const primaryAb = stAdminBuffs[0];
                    setText('status-buff-title', stAdminBuffs.length > 1
                        ? `⚡ ${stAdminBuffs.length} BUFF ADMIN AKTIF`
                        : `⚡ BUFF ADMIN AKTIF: ${(primaryAb.title || primaryAb.buffLabel || primaryAb.buffType).toUpperCase()}`);
                    setText('status-buff-timer', formatAdminBuffRemaining(primaryAb.remainingSec));
                    setText('status-buff-desc', adminSummary);
                } else if (!stStone && stBuffs.length === 0 && stScrolls.length > 0) {
                    const sc = stScrolls[0];
                    const scRem = Math.ceil(sc.remainingMs / 1000);
                    setText('status-buff-title', `${sc.icon} ${sc.name.toUpperCase()} (+${sc.atkFlat} ATK)${stAdminBuffs.length > 0 ? ' + BUFF ADMIN' : ''}`);
                    setText('status-buff-timer', pausePrefix + formatHms(scRem));
                    setText('status-buff-desc', sc.shortDesc + adminSuffix);
                } else if (stStone && stBuffs.length > 0) {
                    const stoneRem = Math.ceil(stStone.remainingMs / 1000);
                    const stonePct = Math.round((stStone.statMultAll || 0) * 100);
                    const scNote = stScrolls.length > 0 ? ` • Scroll: ${stScrolls.map(s => `${s.icon} ${s.name} +${s.atkFlat} ATK (${pausePrefix}${formatHms(Math.ceil(s.remainingMs / 1000))})`).join(', ')}` : '';
                    setText('status-buff-title', `${stStone.icon} ${stStone.name.toUpperCase()} + ${stBuffs.length} BANTUAN${stScrolls.length > 0 ? ' + SCROLL' : ''}${stAdminBuffs.length > 0 ? ' + ADMIN' : ''}`);
                    setText('status-buff-timer', pausePrefix + formatHms(stoneRem));
                    setText('status-buff-desc', `Batuan (+${stonePct}%, Lemah ${stStone.weaknessLabel}) • Bantuan: ${stBuffs.map(b => `${b.name} (${pausePrefix}${formatHms(Math.ceil(b.remainingMs / 1000))})`).join(', ')}${scNote}${adminSuffix}`);
                } else if (stStone) {
                    const stoneRem = Math.ceil(stStone.remainingMs / 1000);
                    const scNote = stScrolls.length > 0 ? ` • Scroll: ${stScrolls.map(s => `${s.icon} ${s.name} +${s.atkFlat} ATK (${pausePrefix}${formatHms(Math.ceil(s.remainingMs / 1000))})`).join(', ')}` : '';
                    setText('status-buff-title', `${stStone.icon} BATUAN: ${stStone.name.toUpperCase()}${stScrolls.length > 0 ? ' + SCROLL' : ''}${stAdminBuffs.length > 0 ? ' + ADMIN' : ''}`);
                    setText('status-buff-timer', pausePrefix + formatHms(stoneRem));
                    setText('status-buff-desc', stStone.shortDesc + scNote + adminSuffix);
                } else {
                    const primary = st.activeBuff || stBuffs[0];
                    const remSec = Math.ceil(primary.remainingMs / 1000);
                    const scNote = stScrolls.length > 0 ? ` • Scroll: ${stScrolls.map(s => `${s.icon} ${s.name} +${s.atkFlat} ATK (${pausePrefix}${formatHms(Math.ceil(s.remainingMs / 1000))})`).join(', ')}` : '';
                    setText('status-buff-title', stBuffs.length > 1
                        ? `✨ ${stBuffs.length} BANTUAN DITUMPUK AKTIF${stScrolls.length > 0 ? ' + SCROLL' : ''}${stAdminBuffs.length > 0 ? ' + ADMIN' : ''}`
                        : `✨ BANTUAN AKTIF: ${primary.name.toUpperCase()}${stScrolls.length > 0 ? ' + SCROLL' : ''}${stAdminBuffs.length > 0 ? ' + ADMIN' : ''}`);
                    setText('status-buff-timer', pausePrefix + formatHms(remSec));
                    setText('status-buff-desc', (stBuffs.length > 1
                        ? stBuffs.map(b => `${b.name} (${pausePrefix}${formatHms(Math.ceil(b.remainingMs / 1000))})`).join(' • ')
                        : primary.shortDesc) + scNote + adminSuffix);
                }
            } else {
                statusBuffBanner.classList.add('hidden');
            }

            // ALTA v13.0: Ringkasan Resonansi 8 Elemen, Rantai Sinergi, Overdrive, & Dekrit Global
            const v13BadgesBox = document.getElementById('status-v13-badges');
            if (v13BadgesBox) {
                const badgeRows = [];
                if (st.overdriveActive) {
                    badgeRows.push(`<div class="v13-overdrive-banner text-[11px] text-amber-100"><span class="font-extrabold text-amber-200">⚡ OVERDRIVE AKTIF!</span> Regen MP 2x • Crit Rate +25% • Crit DMG +15%</div>`);
                }
                const chips = [];
                if (st.resonance && st.resonance.tier > 0) {
                    chips.push(`<span class="v13-chip" title="${escapeHtml(st.resonance.desc)}">🔮 ${escapeHtml(st.resonance.label)}</span>`);
                }
                if (st.synergy && st.synergy.active) {
                    chips.push(`<span class="v13-chip" title="${escapeHtml(st.synergy.desc)}">⛓️ ${escapeHtml(st.synergy.label)}</span>`);
                }
                if (st.decree) {
                    chips.push(`<span class="v13-chip" title="${escapeHtml(st.decree.desc)}">⚜️ ${escapeHtml(st.decree.name)}</span>`);
                }
                if (chips.length > 0) {
                    badgeRows.push(`<div class="flex flex-wrap gap-1.5">${chips.join('')}</div>`);
                }
                if (badgeRows.length > 0) {
                    v13BadgesBox.classList.remove('hidden');
                    setHtmlIfChanged(v13BadgesBox, badgeRows.join(''));
                } else {
                    v13BadgesBox.classList.add('hidden');
                    setHtmlIfChanged(v13BadgesBox, '');
                }
            }

            // Panel Peringatan Tegas & Segel Menara Sementara (HP < 35%)
            const warnPanel = document.getElementById('vital-warning-panel');
            const warnTop = document.getElementById('vital-hazard-top');
            const warnBot = document.getElementById('vital-hazard-bottom');
            const warnBody = document.getElementById('vital-warning-body');
            const warnTitle = document.getElementById('vital-warning-title');
            const warnPct = document.getElementById('vital-warning-pct');
            const warnSub = document.getElementById('vital-warning-sub');
            const sealNeed = document.getElementById('vital-seal-need');
            const sealEta = document.getElementById('vital-seal-eta');

            if (st.isDungeonSealed) {
                warnPanel.classList.remove('hidden');
                const pctDisplay = Math.max(0, Math.round(st.hpRatio * 100));
                setText('vital-warning-pct', `${pctDisplay}% HP`);
                setText('vital-seal-need', `Butuh +${st.hpNeededToUnseal} HP lagi (${char.hp}/${st.sealThresholdHp} HP)`);
                setText('vital-seal-eta', `Buka segel (+${st.hpPer35Sec}/35s): ~${formatDurationShort(st.secondsToUnseal)}`);

                if (st.vitalZone === 'critical') {
                    warnPanel.className = 'rounded-lg overflow-hidden border-2 border-rose-500 shadow-[0_0_25px_rgba(255,30,66,0.45)]';
                    warnTop.className = 'h-2 w-full hazard-bar-critical';
                    warnBot.className = 'h-2 w-full hazard-bar-critical';
                    warnBody.className = 'p-3 space-y-1.5 font-mono bg-rose-950/95';
                    warnTitle.className = 'text-xs sm:text-sm font-extrabold tracking-wider text-rose-100 animate-pulse';
                    setText('vital-warning-title', char.hp <= 0
                        ? '[ ⚠ ] PERINGATAN KRITIS DARURAT: TUBUH LUMPUH (0 HP)'
                        : '[ ⚠ ] PERINGATAN KRITIS DARURAT: KONDISI SEKARAT');
                    warnPct.className = 'text-xs font-extrabold px-2 py-0.5 rounded bg-rose-900 text-rose-100 border border-rose-400 shrink-0';
                    warnSub.className = 'text-[11px] text-rose-200 leading-snug';
                    setText('vital-warning-sub', 'MENARA ALTA 100 LANTAI DISEGEL SEMENTARA! Segel otomatis terbuka saat HP pulih mencapai 35%.');
                } else {
                    warnPanel.className = 'rounded-lg overflow-hidden border-2 border-rose-500 shadow-[0_0_25px_rgba(255,30,66,0.45)]';
                    warnTop.className = 'h-2 w-full hazard-bar-low';
                    warnBot.className = 'h-2 w-full hazard-bar-low';
                    warnBody.className = 'p-3 space-y-1.5 font-mono bg-rose-950/95';
                    warnTitle.className = 'text-xs sm:text-sm font-extrabold tracking-wider text-rose-100';
                    setText('vital-warning-title', '[ ! ] PERINGATAN SISTEM: VITALITAS RENDAH');
                    warnPct.className = 'text-xs font-extrabold px-2 py-0.5 rounded bg-rose-900 text-rose-100 border border-rose-400 shrink-0';
                    warnSub.className = 'text-[11px] text-rose-200 leading-snug';
                    setText('vital-warning-sub', 'MENARA ALTA 100 LANTAI DISEGEL SEMENTARA! Segel otomatis terbuka saat HP mencapai 35%.');
                }
            } else {
                warnPanel.classList.add('hidden');
            }

            const woundBadge = document.getElementById('ui-wound-badge');
            setText('ui-wound-badge', st.woundLabel);
            if (st.vitalZone === 'critical') {
                woundBadge.className = 'font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-rose-950 text-rose-200 border border-rose-500 animate-pulse';
            } else if (st.vitalZone === 'low') {
                woundBadge.className = 'font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-rose-950 text-rose-200 border border-rose-500';
            } else {
                woundBadge.className = 'font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-500/40';
            }

            const hpPct = Math.min(100, Math.max(0, st.hpRatio * 100));
            setText('ui-hp-text', `${char.hp} / ${st.maxHp}`);
            const hpBar = document.getElementById('ui-hp-bar');
            const hpW = hpPct + '%';
            if (hpBar.style.width !== hpW) hpBar.style.width = hpW;
            const hpIntSec = Math.max(5, Number(st.hpRegenIntervalSec) || 35);
            const hpIntMs = hpIntSec * 1000;
            setText('ui-hp-rate', `+${st.hpPer35Sec}/${hpIntSec}s`);
            if (char.hp >= st.maxHp) {
                setText('ui-hp-timer', '(PENUH)');
            } else {
                const remSec = Math.min(hpIntSec, Math.max(1, Math.ceil((hpIntMs - (char.hpAccumMs || 0)) / 1000)));
                setText('ui-hp-timer', `(${remSec}s)`);
            }

            const mpPct = Math.min(100, Math.max(0, (char.mp / Math.max(1, st.maxMp)) * 100));
            setText('ui-mp-text', `${formatMpVal(char.mp)} / ${st.maxMp}`);
            const mpBar = document.getElementById('ui-mp-bar');
            const mpW = mpPct + '%';
            if (mpBar.style.width !== mpW) mpBar.style.width = mpW;
            setText('ui-mp-rate', `+${st.mpPerSec.toFixed(2)}/s`);

            const mpStatus = document.getElementById('ui-mp-status');
            if (char.exhausted) {
                setText('ui-mp-status', 'KELELAHAN');
                mpStatus.className = 'text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500 animate-pulse';
            } else {
                setText('ui-mp-status', 'NORMAL');
                mpStatus.className = 'text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-500/50';
            }

            const debuffsBox = document.getElementById('ui-active-debuffs');
            if (char.debuffs && char.debuffs.length > 0) {
                debuffsBox.classList.remove('hidden');
                setHtmlIfChanged(debuffsBox, char.debuffs.map(d =>
                    `<span class="px-2 py-0.5 rounded bg-rose-950/90 border border-rose-500/60 text-rose-200">[${escapeHtml(d.name)} • ${d.turns} Giliran] ${escapeHtml(d.desc)}</span>`
                ).join(''));
            } else {
                debuffsBox.classList.add('hidden');
                setHtmlIfChanged(debuffsBox, '');
            }

            const hasAnyDrop = STAT_KEYS.some(k => st.deltas[k] < 0);
            const hasAnyBoost = STAT_KEYS.some(k => st.deltas[k] > 0);
            const condNote = document.getElementById('ui-stat-condition-note');
            if (hasAnyDrop) {
                condNote.textContent = 'TERPENGARUH LUKA / DEBUFF';
                condNote.className = 'font-mono text-[10px] text-rose-400 font-bold';
            } else if (st.activeStone && st.activeBuff) {
                condNote.textContent = 'DIPERKUAT BATUAN & BANTUAN';
                condNote.className = 'font-mono text-[10px] text-amber-300 font-bold';
            } else if (st.activeStone) {
                condNote.textContent = 'DIPERKUAT ENERGI BATUAN';
                condNote.className = 'font-mono text-[10px] text-amber-300 font-bold';
            } else if (hasAnyBoost || st.activeBuff) {
                condNote.textContent = 'DIPERKUAT BANTUAN SISTEM';
                condNote.className = 'font-mono text-[10px] text-amber-300 font-bold';
            } else {
                condNote.textContent = 'KONDISI OPTIMAL';
                condNote.className = 'font-mono text-[10px] text-emerald-400';
            }

            const statsGrid = document.getElementById('ui-stats-grid');
            setHtmlIfChanged(statsGrid, STAT_KEYS.map(k => {
                const label = k.toUpperCase();
                const val = st.effective[k];
                const baseVal = st.basePlusSp[k];
                const spAlloc = (char.alloc && char.alloc[k]) ? char.alloc[k] : 0;
                const delta = st.deltas[k];
                const shouldFlash = flashStatKeys.includes(k);

                let deltaHtml = '';
                let valClass = 'text-white font-bold';
                let cardBorder = 'border-slate-800/90';

                if (delta < 0) {
                    valClass = 'text-rose-400 font-bold';
                    cardBorder = 'border-rose-500/65';
                    deltaHtml = `<span class="text-[11px] text-rose-400 font-bold">(${delta})</span>`;
                } else if (delta > 0) {
                    valClass = 'text-emerald-300 font-bold';
                    deltaHtml = `<span class="text-[11px] text-emerald-400 font-bold">(+${delta})</span>`;
                }

                const canPlus = char.sp > 0;
                const canMinus = !isLocked && spAlloc > 0;
                const spControls = (canPlus || canMinus) ? `
                    <div class="flex items-center gap-1 shrink-0">
                        ${canMinus ? `<button type="button" onclick="deallocateSp('${k}')" class="sys-btn w-5 h-5 rounded text-xs leading-none flex items-center justify-center text-rose-300 border-rose-500/40">-</button>` : ''}
                        ${canPlus ? `<button type="button" onclick="allocateSp('${k}')" class="sys-btn w-5 h-5 rounded text-xs leading-none flex items-center justify-center">+</button>` : ''}
                    </div>
                ` : '';

                return `
                    <div class="flex flex-col justify-between bg-slate-950/85 border ${cardBorder} rounded px-2.5 py-1.5 ${shouldFlash ? 'stat-flash-red' : ''}">
                        <div class="flex items-center justify-between gap-1">
                            <div class="flex items-center gap-1 min-w-0">
                                <span class="text-slate-400 text-xs">${label}</span>
                                <span class="text-cyan-400">:</span>
                                <span class="${valClass}">${val}</span>
                                ${deltaHtml}
                            </div>
                            ${spControls}
                        </div>
                        <div class="text-[10px] text-slate-500 mt-0.5">Base ${baseVal - spAlloc}${spAlloc > 0 ? ` + SP ${spAlloc}` : ''}</div>
                    </div>
                `;
            }).join(''));

            if (worldState.activeBattle && !worldState.activeBattle.finished) {
                syncBattleVitalsUI(flashStatKeys);
            } else if (activeTab === 'dungeon' && dungeonSubTab === 'tower') {
                previewFloor(selectedFloor);
            }
            if (activeTab === 'dungeon' && dungeonSubTab === 'bantuan') {
                renderBantuanView();
            } else if (activeTab === 'chars' && systemSubTab === 'log') {
                updateAiSystemBrainPanel();
            }
        }

        /* ==========================================================================
           7. HALAMAN KARAKTER USER & PENGHUNI ALTA (HALAMAN 3)
           ========================================================================== */
        function renderCharsView() {
            renderDailyLoginUI();
            renderCharsExtra();
            const p = worldState.player;
            const st = computeStats(p);
            const clearedCount = (p.clearedFloors || []).length;
            const myGuildRank = computeGuildRank(p.level);
            const uniqueKills = (p.stats && p.stats.uniqueKills) || 0;
            const goldSpent = (p.stats && p.stats.goldSpent) || 0;

            setText('chars-seal-status', worldState.locked ? '🔒 TERKUNCI' : '🔓 1x EDIT');
            const lockBadge = document.getElementById('chars-user-lock-badge');
            lockBadge.textContent = worldState.locked ? '🔒 PERMANEN DI LOKAL' : '🔓 BELUM DIKUNCI';

            document.getElementById('ui-user-archive-card').innerHTML = `
                <div class="flex flex-wrap items-start justify-between gap-2">
                    <div class="min-w-0">
                        <div class="flex flex-wrap items-center gap-1.5">
                            <span class="text-base font-bold text-white">${escapeHtml(p.name)}</span>
                            <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-400/50">RANK ${escapeHtml(myGuildRank)}</span>
                            <span class="text-xs text-amber-300 font-normal">(${escapeHtml(p.title)})</span>
                        </div>
                        <div class="text-slate-300 text-[11px] mt-0.5">${escapeHtml(p.age)} • Job: <span class="text-cyan-300 font-bold">${escapeHtml(p.job)}</span> • Elemen: <span class="text-emerald-300 font-bold">${escapeHtml(p.element)}</span></div>
                        ${JOBS[p.job] && JOBS[p.job].passiveDesc ? `<div class="text-[10px] text-emerald-300 mt-0.5">Pasif: ${escapeHtml(JOBS[p.job].passiveDesc)}</div>` : ''}
                    </div>
                    <div class="text-right shrink-0">
                        <div class="px-2 py-0.5 rounded bg-slate-950 border border-amber-400/40 text-amber-200 font-bold text-xs">${p.level >= MAX_LEVEL ? `Lv. ${MAX_LEVEL} (MAX)` : `Lv. ${p.level} / ${MAX_LEVEL}`}</div>
                        <div class="text-[10px] text-slate-400 mt-0.5">Unik: ${uniqueKills} • Belanja: 🪙 ${goldSpent}</div>
                    </div>
                </div>
                <div class="grid grid-cols-3 gap-2 pt-2 gold-divider text-[11px]">
                    <div class="bg-slate-950/90 border border-amber-400/25 rounded p-1.5 text-center">
                        <div class="text-slate-400 text-[10px]">VITAL HP</div>
                        <div class="text-emerald-300 font-bold">${p.hp} / ${st.maxHp}</div>
                    </div>
                    <div class="bg-slate-950/90 border border-amber-400/25 rounded p-1.5 text-center">
                        <div class="text-slate-400 text-[10px]">MANA OKSIGEN</div>
                        <div class="text-cyan-300 font-bold">${formatMpVal(p.mp)} / ${st.maxMp}</div>
                    </div>
                    <div class="bg-slate-950/90 border border-amber-400/25 rounded p-1.5 text-center">
                        <div class="text-slate-400 text-[10px]">MENARA &amp; GUILD</div>
                        <div class="text-amber-300 font-bold">${clearedCount}/100 Lt</div>
                    </div>
                </div>
            `;

            const holdersBox = document.getElementById('ui-exclusive-holders');
            holdersBox.innerHTML = EXCLUSIVE_JOBS.map(j => {
                const h = getExclusiveHolder(j);
                return `
                    <div class="bg-slate-950 border border-amber-400/25 rounded p-2 text-center">
                        <div class="text-amber-300 font-bold">${j}</div>
                        <div class="text-slate-300 truncate mt-0.5">${h ? escapeHtml(h) : 'Kosong'}</div>
                    </div>
                `;
            }).join('');

            const listBox = document.getElementById('ui-chars-list');
            const allEntries = [
                {
                    name: p.name,
                    job: p.job,
                    level: p.level,
                    element: p.element,
                    title: p.title,
                    guildRank: myGuildRank,
                    contribution: `${clearedCount} Lt • ${uniqueKills} Monster Unik`,
                    isUser: true
                },
                ...worldState.inhabitants.map(n => ({
                    ...n,
                    contribution: n.job === 'Hero' ? 'Garda Depan Menara' : n.job === 'Saint' ? 'Pemulih Katedral' : 'Pengawas Abyss'
                }))
            ];

            listBox.innerHTML = allEntries.map(c => `
                <div class="rounded-lg border p-2.5 flex items-center justify-between gap-2 ${c.isUser ? 'border-amber-400/75 bg-amber-950/20' : 'border-slate-800 bg-slate-950/80'}">
                    <div class="min-w-0 flex-1">
                        <div class="flex flex-wrap items-center gap-1.5">
                            <span class="font-bold text-sm text-white break-words">${escapeHtml(c.name)}</span>
                            <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-900 border border-amber-400/40 text-amber-200">Rank ${escapeHtml(c.guildRank || computeGuildRank(c.level))}</span>
                            <span class="text-xs text-amber-300/90 font-normal">(${escapeHtml(c.title)})</span>
                        </div>
                        <div class="font-mono text-[11px] text-slate-300 mt-0.5">${escapeHtml(c.job)} • Lv. ${c.level} • Elemen ${escapeHtml(c.element)}</div>
                        <div class="font-mono text-[10px] text-slate-400 mt-0.5">Kontribusi: <span class="text-cyan-300">${escapeHtml(c.contribution)}</span></div>
                    </div>
                    ${c.isUser ? `<span class="font-mono text-[10px] text-amber-200 bg-amber-500/20 border border-amber-400/50 px-2 py-0.5 rounded shrink-0 font-bold">JIWA USER</span>` : ''}
                </div>
            `).join('');
        }

        /* ==========================================================================
           8. HALAMAN OTAK AI SISTEM - ALTA & SISTEM LOG (HALAMAN 4)
           ========================================================================== */
        function updateAiSystemBrainPanel() {
            const char = worldState.player;
            const st = computeStats(char);
            const elData = ELEMENTS[char.element] || ELEMENTS.Api;

            const vitalTag = document.getElementById('ai-sys-vital-tag');
            if (st.vitalZone === 'critical') {
                vitalTag.textContent = 'KRITIS / SEGEL AKTIF';
                vitalTag.className = 'text-[10px] font-bold px-2 py-0.5 rounded bg-rose-950 text-rose-200 border border-rose-500 animate-pulse';
            } else if (st.vitalZone === 'low') {
                vitalTag.textContent = 'VITALITAS < 35%';
                vitalTag.className = 'text-[10px] font-bold px-2 py-0.5 rounded bg-rose-950 text-rose-200 border border-rose-500';
            } else {
                vitalTag.textContent = 'OPTIMAL';
                vitalTag.className = 'text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-500/40';
            }

            setText('ai-metric-hp', `+${st.hpPer35Sec} HP / 35s`);
            setText('ai-metric-hp-sub', `${char.hp}/${st.maxHp} (${Math.round(st.hpRatio * 100)}%)`);
            setText('ai-metric-mp', `+${st.mpPerSec.toFixed(2)} MP / 1s`);
            setText('ai-metric-mp-sub', `${formatMpVal(char.mp)}/${st.maxMp} (${char.exhausted ? 'Kelelahan' : 'Normal'})`);
            setText('ai-metric-el', `${char.element} (1.5x)`);
            setText('ai-metric-el-sub', `vs ${elData.strong.join(', ')}`);

            let narrative = '';
            if (st.isDungeonSealed) {
                narrative = `Kesadaran ALTA mendeteksi penurunan vitalitas pada ${char.name} (${char.hp}/${st.maxHp} HP). Gerbang Menara ALTA disegel otomatis hingga pemulihan alami (+${st.hpPer35Sec} HP/35s) menutup kekurangan +${st.hpNeededToUnseal} HP dalam ~${formatDurationShort(st.secondsToUnseal)}.`;
            } else if (char.exhausted) {
                narrative = `Cadangan mana oksigen ${char.name} terkuras habis. Laju pernapasan melambat ke +${st.mpPerSec.toFixed(2)} MP/s dan stat tempur dipangkas 40% hingga aliran oksigen menyentuh ambang 25% Max MP.`;
            } else if (char.level >= MAX_LEVEL) {
                narrative = `Jiwa ${char.name} telah mencapai batas tertinggi Dunia ALTA: Lv. ${MAX_LEVEL} (MAX). Seluruh hukum elemen ${char.element} dan kapasitas mana oksigen berada pada titik puncak.`;
            } else {
                const remExp = Math.max(0, reqExp(char.level) - char.exp);
                narrative = `Jiwa ${char.name} (${char.job} • Lv. ${char.level}/${MAX_LEVEL}) membutuhkan ${remExp} EXP lagi menuju Lv. ${char.level + 1}. Menara Lantai ${char.unlockedFloor} menyediakan ${WAVES_PER_FLOOR} gelombang monster (${char.unlockedFloor} EXP/ekor).`;
            }
            setText('ai-sys-narrative', narrative);

            // ALTA v13.0: Telemetri Pertempuran
            const telGrid = document.getElementById('ai-telemetry-grid');
            if (telGrid) {
                const t = (worldState && worldState.telemetry) ? worldState.telemetry : createDefaultTelemetryState();
                const critPct = t.totalHits > 0 ? Math.round((t.totalCrits / t.totalHits) * 100) : 0;
                const mpPerWave = t.wavesFought > 0 ? (t.mpSpent / t.wavesFought).toFixed(1) : '0.0';
                setHtmlIfChanged(telGrid, `
                    <div class="bg-slate-950 border border-slate-800 rounded p-2 text-center">
                        <div class="text-slate-400 text-[10px]">DMG NORMAL</div>
                        <div class="text-white font-bold">${t.normalDmg}</div>
                    </div>
                    <div class="bg-slate-950 border border-slate-800 rounded p-2 text-center">
                        <div class="text-slate-400 text-[10px]">DMG KRITIS (${critPct}%)</div>
                        <div class="text-amber-300 font-bold">${t.critDmg}</div>
                    </div>
                    <div class="bg-slate-950 border border-slate-800 rounded p-2 text-center">
                        <div class="text-slate-400 text-[10px]">DMG SKILL</div>
                        <div class="text-cyan-300 font-bold">${t.skillDmg}</div>
                    </div>
                    <div class="bg-slate-950 border border-slate-800 rounded p-2 text-center">
                        <div class="text-slate-400 text-[10px]">MP / GELOMBANG</div>
                        <div class="text-sky-300 font-bold">${mpPerWave} MP</div>
                    </div>
                    <div class="bg-slate-950 border border-slate-800 rounded p-2 text-center">
                        <div class="text-slate-400 text-[10px]">DMG DITERIMA / REDUKSI</div>
                        <div class="text-rose-300 font-bold">${t.dmgTaken} / ${t.dmgMitigated}</div>
                    </div>
                    <div class="bg-slate-950 border border-slate-800 rounded p-2 text-center">
                        <div class="text-slate-400 text-[10px]">HP PULIH (${t.wavesFought} Wv)</div>
                        <div class="text-emerald-300 font-bold">${t.hpHealed}</div>
                    </div>
                `);
            }
        }

        function resetCombatTelemetry() {
            if (!worldState) return;
            worldState.telemetry = createDefaultTelemetryState();
            saveState();
            updateAiSystemBrainPanel();
            showToast('📊 Telemetri pertempuran di-reset.');
        }

        /* ==========================================================================
           LOG UPDATE (CATATAN PEMBARUAN RESMI DUNIA ALTA — VERSI TERBARU v13.0)
           ========================================================================== */
        const UPDATE_LOG = [
            {
                version: 'v13.0',
                badge: '★ MAJOR UPDATE • v13.0',
                date: '7 Desember 2026',
                title: 'Audio Prosedural ALTA_SFX, Resonansi 8 Elemen, Overdrive & Ekspansi Ekonomi'
            }
        ];

        function renderUpdateLog() {
            const box = document.getElementById('ui-update-list');
            if (!box) return;
            const eco = (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.getEcosystem) ? ALTA_ECOSYSTEM.getEcosystem() : null;
            const srvLogs = (eco && Array.isArray(eco.updateLogs) && eco.updateLogs.length > 0) ? eco.updateLogs : null;
            const ecoVer = (typeof window !== 'undefined' && window.__ALTA_UI_VERSION_LABEL) ? window.__ALTA_UI_VERSION_LABEL : formatAltaVersion(BUILD_VERSION);

            if (srvLogs) {
                setHtmlIfChanged(box, `
                    <div class="update-portal-shell">
                        <div class="update-portal-header">
                            <div class="update-portal-runes">✦ ❖ ✦</div>
                            <div class="update-portal-title">ALTA UPDATE LOG</div>
                            <div class="update-portal-subtitle">Catatan Pembaruan Resmi Dunia ALTA (${escapeHtml(ecoVer)})</div>
                        </div>
                        <div class="space-y-3">
                            ${srvLogs.slice(0, 12).map(l => {
                                const bullets = Array.isArray(l.bullets) && l.bullets.length ? l.bullets : (l.note ? [l.note] : []);
                                return `
                                    <article class="update-portal-card">
                                        <div class="update-portal-meta">
                                            <span class="update-portal-ver">★ ${escapeHtml(l.tag || 'MAJOR')} • v${escapeHtml(String(l.version || '').replace(/^v/i, ''))}</span>
                                            <span class="update-portal-date">${escapeHtml(l.witaDate || (l.releasedAt ? ALTA_ECOSYSTEM.formatWitaDateTime(l.releasedAt) : '-'))}</span>
                                        </div>
                                        <h3 class="update-portal-headline">${escapeHtml(l.title || l.note || `Pembaruan v${l.version || ''}`)}</h3>
                                        ${bullets.length ? `
                                            <section class="update-feature-block">
                                                <div class="update-feature-header"><span>📌 Rincian Pembaruan</span></div>
                                                <ul class="update-feature-list">
                                                    ${bullets.map(b => `<li>${escapeHtml(b)}</li>`).join('')}
                                                </ul>
                                            </section>
                                        ` : ''}
                                    </article>
                                `;
                            }).join('')}
                        </div>
                        <div class="update-portal-footer">
                            ALTA Dev Team • Pembaruan <button type="button" onclick="openUpdateLogsModal()" class="underline text-cyan-300 font-bold"><span id="ui-build-version">${escapeHtml(ecoVer)}</span></button>
                        </div>
                    </div>
                `);
                setText('ui-build-version', ecoVer);
                return;
            }

            const current = UPDATE_LOG[0];
            setHtmlIfChanged(box, `
                <div class="update-portal-shell">
                    <div class="update-portal-header">
                        <div class="update-portal-runes">✦ ❖ ✦</div>
                        <div class="update-portal-title">ALTA UPDATE LOG</div>
                        <div class="update-portal-subtitle">Catatan Pembaruan Resmi Dunia ALTA</div>
                    </div>

                    <article class="update-portal-card">
                        <div class="update-portal-meta">
                            <span class="update-portal-ver">${escapeHtml(current.badge)}</span>
                            <span class="update-portal-date">${escapeHtml(current.date)}</span>
                        </div>
                        <h3 class="update-portal-headline">${escapeHtml(current.title)}</h3>

                        <section class="update-feature-block">
                            <div class="update-feature-header"><span>🎵 Mesin Audio Prosedural (ALTA_SFX)</span></div>
                            <ul class="update-feature-list">
                                <li><span class="update-hl">Web Audio API Murni (Zero-Latency):</span> Efek suara UI, tebasan, kritikal, penyembuhan, Overdrive, profil gelombang <span class="update-hl">8 Elemen Murni</span>, dan ambien zona Menara tanpa file audio eksternal.</li>
                                <li><span class="update-hl">Kontrol Audio Memori v13:</span> Tombol Mute/Bisu cepat di header, pengaturan volume, serta toggle Ambien Menara tersimpan persisten.</li>
                            </ul>
                        </section>

                        <section class="update-feature-block">
                            <div class="update-feature-header"><span>⚡ Pertempuran, Hukum 8 Elemen &amp; Anomali Medan</span></div>
                            <ul class="update-feature-list">
                                <li><span class="update-hl">Resonansi 8 Elemen &amp; Rantai Sinergi 3-Slot:</span> Menyelaraskan Elemen Karakter, Gear, dan Skill Combo memicu pasif ATK/INT/DEF, penghematan biaya MP hingga -20%, serta tembus DEF.</li>
                                <li><span class="update-hl">Status Overdrive &amp; Anomali Lantai:</span> Bertahan 5 gelombang pada 15%–25% HP memicu Overdrive (2x MP Regen &amp; +25% Crit Rate). Lantai kelipatan 10 menghadirkan Anomali Medan bulanan.</li>
                            </ul>
                        </section>

                        <section class="update-feature-block">
                            <div class="update-feature-header"><span>🧠 Memori v13, QoL, Cermin Bayangan &amp; Pasar Gelap</span></div>
                            <ul class="update-feature-list">
                                <li><span class="update-hl">3 Slot Build Preset, Auto-Checkpoint &amp; Telemetri AI:</span> Simpan kombinasi Senjata/Artefak/Combo, rekam snapshot pra-Boss, dan pantau statistik tempur di Otak AI.</li>
                                <li><span class="update-hl">Cermin Bayangan, Pasar Gelap &amp; Mutasi Aether:</span> Tantang refleksi dirimu sendiri di Latih Tanding, tukar Serpihan Kupon Emas, fusi 3 Artefak, dan raih <span class="update-hl">Poin Warisan</span> tiap ganti musim.</li>
                            </ul>
                        </section>
                    </article>

                    <div class="update-portal-footer">
                        ALTA Dev Team • Pembaruan <button type="button" onclick="openUpdateLogsModal()" class="underline text-cyan-300 font-bold"><span id="ui-build-version">${escapeHtml(ecoVer)}</span></button>
                    </div>
                </div>
            `);
            setText('ui-build-version', ecoVer);
        }

        function setLogPanel(key) {
            if (!['update', 'live', 'ai'].includes(key)) key = 'update';
            logPanel = key;
            ['update', 'live', 'ai'].forEach(k => {
                const pane = document.getElementById(`log-pane-${k}`);
                const btn = document.getElementById(`log-panel-${k}`);
                if (pane) pane.classList.toggle('hidden', k !== key);
                if (btn) {
                    btn.className = k === key
                        ? 'py-1.5 rounded bg-amber-500/20 text-amber-200 border border-amber-400'
                        : 'py-1.5 rounded bg-slate-900 text-slate-400 border border-slate-700';
                }
            });
            renderUpdateLog();
            renderLogListOnly();
            updateAiSystemBrainPanel();
        }

        function setLogFilter(filterKey) {
            logFilter = filterKey;
            ['all', 'ai', 'combat'].forEach(k => {
                const btn = document.getElementById(`log-filter-${k}`);
                if (!btn) return;
                if (k === filterKey) {
                    btn.className = 'px-2 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-400 font-bold';
                } else {
                    btn.className = 'px-2 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-700';
                }
            });
            renderLogListOnly();
        }

        function renderLogListOnly() {
            const box = document.getElementById('ui-log-list');
            const filtered = worldState.logs.filter(l => logFilter === 'all' || l.tag === logFilter);
            setHtmlIfChanged(box, filtered.length === 0
                ? `<div class="text-slate-500 text-center py-8">Belum ada catatan pada kategori ini.</div>`
                : filtered.map(l => {
                    const textColor = l.tag === 'ai' ? 'text-cyan-200' : l.tag === 'combat' ? 'text-amber-100' : 'text-slate-200';
                    return `<div class="border-b border-slate-900 pb-1.5"><span class="text-slate-500">[${l.time}]</span> <span class="${textColor}">${escapeHtml(l.text)}</span></div>`;
                }).join(''));
        }

        function renderLogView() {
            setLogPanel(logPanel);
        }

        /* ==========================================================================
           9. PENGATURAN KARAKTER 1x, SEGEL PERMANEN & PEMULIHAN LUAR ARENA
           ========================================================================== */
        function updateField(field, value) {
            if (worldState.locked) return;
            worldState.player[field] = value;
            saveState();
        }

        // Mengembalikan nama pemegang Job Tunggal (pemain atau NPC), atau null bila kosong
        function getExclusiveHolder(jobKey) {
            if (!EXCLUSIVE_JOBS.includes(jobKey)) return null;
            const p = worldState && worldState.player;
            if (p && p.job === jobKey) return p.name;
            const list = (worldState && Array.isArray(worldState.inhabitants)) ? worldState.inhabitants : [];
            const npc = list.find(n => n && n.job === jobKey);
            return npc ? npc.name : null;
        }

        function openJobSelectorModal() {
            if (worldState.locked) return;
            const char = worldState.player;
            const list = document.getElementById('ui-job-options-list');

            list.innerHTML = Object.keys(JOBS).map(jKey => {
                const j = JOBS[jKey];
                const isExclusive = EXCLUSIVE_JOBS.includes(jKey);
                const holder = getExclusiveHolder(jKey);
                const takenByOther = holder && char.job !== jKey;
                const isSelected = char.job === jKey;

                const statsSummary = STAT_KEYS
                    .map(k => `${k.toUpperCase()} ${j.base[k]}(+${j.growth[k]})`)
                    .join(' • ');

                let badgeHtml = '';
                if (isExclusive) {
                    badgeHtml = takenByOther
                        ? `<span class="text-[10px] font-mono px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500/50">[TERSEGEL - PEMEGANG: ${escapeHtml(holder)}]</span>`
                        : `<span class="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-500/50">1 DI ALTA</span>`;
                }

                return `
                    <button type="button" onclick="selectJobFromModal('${jKey}')" ${takenByOther ? 'disabled' : ''}
                        class="w-full text-left rounded-lg border p-3 transition flex flex-col gap-1 ${
                            isSelected
                                ? 'border-cyan-400 bg-cyan-950/45'
                                : takenByOther
                                    ? 'border-slate-800/70 bg-slate-950/40 opacity-45 cursor-not-allowed'
                                    : 'border-slate-800 bg-slate-950/85 hover:border-cyan-500/60 hover:bg-slate-900'
                        }">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <span class="font-bold text-base ${isExclusive ? 'text-amber-300' : 'text-white'}">${escapeHtml(jKey)} ${isSelected ? '✓' : ''}</span>
                            ${badgeHtml}
                        </div>
                        <div class="font-mono text-[11px] text-slate-300">${escapeHtml(j.role)}</div>
                        ${j.passiveDesc ? `<div class="font-mono text-[10px] text-emerald-300">✦ Pasif: ${escapeHtml(j.passiveDesc)}</div>` : ''}
                        <div class="font-mono text-[10px] text-cyan-300">${statsSummary}</div>
                    </button>
                `;
            }).join('');

            document.getElementById('modal-job-selector').classList.remove('hidden');
        }

        function selectJobFromModal(jobKey) {
            if (worldState.locked) { closeModal('modal-job-selector'); return; }
            if (!Object.prototype.hasOwnProperty.call(JOBS, jobKey)) {
                showToast('Job tidak valid. Coba buka pilihan Job lagi.', true);
                openJobSelectorModal();
                return;
            }
            closeModal('modal-job-selector');
            const char = worldState.player;
            const holder = getExclusiveHolder(jobKey);
            const custCfg = (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.getCustomizationConfig) ? ALTA_ECOSYSTEM.getCustomizationConfig() : { canonSingleJobLock: true };
            if (custCfg.canonSingleJobLock && EXCLUSIVE_JOBS.includes(char.job) && jobKey !== char.job) {
                showToast(`Job Tunggal Dunia (${char.job}) terkunci oleh Hukum Canon ALTA.`, true);
                return;
            }
            if (holder && char.job !== jobKey) {
                showToast(`${jobKey} sudah dipegang oleh ${holder}!`, true);
                return;
            }
            const oldJob = char.job;
            char.job = jobKey;
            const st = computeStats(char);
            char.hp = st.maxHp;
            char.mp = st.maxMp;
            wasDungeonSealed = false;
            addLog(`${char.name} memilih Job: ${oldJob} → ${jobKey}.`, 'system');
            saveState();
            renderStatic();
        }

        const ALTA_CUSTOMIZATION = (() => {
            const API_BASE = 'https://alta-social-backend.opguwehmc.workers.dev';
            const BASELINE_URL = './customization-config.json';
            const CHANNEL_NAME = 'alta_config_sync';
            const FOCUS_DEBOUNCE_MS = 15000;
            const DEFAULT_AVATARS = [
                { id: 'AV_SWORD', icon: '⚔️', label: 'Pedang', enabled: true, priceOverride: null, minRank: '' },
                { id: 'AV_SHIELD', icon: '🛡️', label: 'Perisai', enabled: true, priceOverride: null, minRank: '' },
                { id: 'AV_MAGE', icon: '🧙', label: 'Penyihir', enabled: true, priceOverride: null, minRank: '' },
                { id: 'AV_ARCHER', icon: '🏹', label: 'Pemanah', enabled: true, priceOverride: null, minRank: '' },
                { id: 'AV_WAND', icon: '🪄', label: 'Tongkat', enabled: true, priceOverride: null, minRank: '' },
                { id: 'AV_CROWN', icon: '👑', label: 'Mahkota', enabled: true, priceOverride: 750, minRank: 'D' },
                { id: 'AV_FIRE', icon: '🔥', label: 'Api', enabled: true, priceOverride: null, minRank: '' },
                { id: 'AV_ICE', icon: '❄️', label: 'Es', enabled: true, priceOverride: null, minRank: '' },
                { id: 'AV_BOLT', icon: '⚡', label: 'Petir', enabled: true, priceOverride: null, minRank: '' },
                { id: 'AV_DRAGON', icon: '🐉', label: 'Naga', enabled: true, priceOverride: 1000, minRank: 'C' },
                { id: 'AV_MOON', icon: '🌙', label: 'Bulan', enabled: true, priceOverride: null, minRank: '' },
                { id: 'AV_SUN', icon: '☀️', label: 'Mentari', enabled: true, priceOverride: 600, minRank: 'E' }
            ];
            let baseline = {
                schemaVersion: 1,
                version: '1.0.0',
                prices: { name: 500, age: 250, title: 400, job: 1000, avatarDefault: 300 },
                toggles: { name: true, age: true, title: true, job: true, avatar: true, skins: true, canonSingleJobLock: true },
                rules: { maxNameLen: 28, maxTitleLen: 40, minAge: 1, maxAge: 9999, cooldownSeconds: 10, blockedWords: ['admin', 'moderator', 'system', 'owner', 'gm'] },
                avatars: DEFAULT_AVATARS.map(a => ({ ...a })),
                skins: []
            };
            let live = null;
            let merged = mergeDeterministic(baseline, null);
            let lastLiveFetchAt = 0;
            let lastFocusFetchAt = 0;
            let inflightLive = null;
            let pendingPriceNotice = '';
            let syncBc = null;

            function mergeDeterministic(baseDoc, liveDoc) {
                const b = (baseDoc && typeof baseDoc === 'object') ? baseDoc : baseline;
                const l = (liveDoc && typeof liveDoc === 'object') ? liveDoc : {};
                const prices = { ...(b.prices || {}) };
                if (l.prices && typeof l.prices === 'object') {
                    ['name', 'age', 'title', 'job', 'avatarDefault'].forEach(k => {
                        if (l.prices[k] !== undefined && Number.isFinite(Number(l.prices[k]))) {
                            prices[k] = Math.max(0, Math.floor(Number(l.prices[k])));
                        }
                    });
                }
                const toggles = { ...(b.toggles || {}) };
                if (l.toggles && typeof l.toggles === 'object') {
                    ['name', 'age', 'title', 'job', 'avatar', 'skins', 'canonSingleJobLock'].forEach(k => {
                        if (l.toggles[k] !== undefined) toggles[k] = Boolean(l.toggles[k]);
                    });
                }
                const rules = { ...(b.rules || {}) };
                if (l.rules && typeof l.rules === 'object') {
                    ['maxNameLen', 'maxTitleLen', 'minAge', 'maxAge', 'cooldownSeconds'].forEach(k => {
                        if (l.rules[k] !== undefined && Number.isFinite(Number(l.rules[k]))) rules[k] = Math.floor(Number(l.rules[k]));
                    });
                    if (Array.isArray(l.rules.blockedWords)) rules.blockedWords = l.rules.blockedWords.slice();
                }
                const avOv = (l.avatarOverrides && typeof l.avatarOverrides === 'object') ? l.avatarOverrides : {};
                const avatars = (Array.isArray(b.avatars) && b.avatars.length ? b.avatars : DEFAULT_AVATARS).map(av => {
                    const ov = avOv[av.id] || avOv[av.icon];
                    if (!ov || typeof ov !== 'object') return { ...av };
                    return {
                        ...av,
                        enabled: ov.enabled !== undefined ? Boolean(ov.enabled) : av.enabled,
                        priceOverride: ov.priceOverride !== undefined ? (ov.priceOverride === null ? null : Math.max(0, Math.floor(Number(ov.priceOverride) || 0))) : av.priceOverride,
                        minRank: ov.minRank !== undefined ? String(ov.minRank || '').toUpperCase() : av.minRank
                    };
                });
                const skOv = (l.skinOverrides && typeof l.skinOverrides === 'object') ? l.skinOverrides : {};
                const skinMap = new Map();
                (Array.isArray(b.skins) ? b.skins : []).forEach(sk => {
                    if (!sk || !sk.id) return;
                    const ov = skOv[sk.id];
                    if (ov && ov.deleted === true) return;
                    skinMap.set(sk.id, ov ? { ...sk, ...ov, id: sk.id } : { ...sk });
                });
                (Array.isArray(l.extraSkins) ? l.extraSkins : []).forEach(sk => {
                    if (!sk || !sk.id) return;
                    const ov = skOv[sk.id];
                    if (ov && ov.deleted === true) { skinMap.delete(sk.id); return; }
                    skinMap.set(sk.id, ov ? { ...sk, ...ov, id: sk.id } : { ...sk });
                });
                return {
                    schemaVersion: 1,
                    version: b.version || '1.0.0',
                    liveVersion: Math.max(1, parseInt(l.liveVersion, 10) || 1),
                    prices,
                    toggles,
                    rules,
                    avatars,
                    skins: Array.from(skinMap.values())
                };
            }

            async function fetchBaseline() {
                if (typeof window !== 'undefined' && window.location.protocol === 'file:') return baseline;
                try {
                    const res = await fetch(`${BASELINE_URL}?t=${Date.now()}`, { cache: 'no-store' });
                    if (res.ok) {
                        const data = await res.json().catch(() => null);
                        if (data && typeof data === 'object' && data.prices) {
                            baseline = data;
                            merged = mergeDeterministic(baseline, live);
                        }
                    }
                } catch (_) {}
                return baseline;
            }

            async function fetchLive({ force = false, reason = 'manual' } = {}) {
                const now = Date.now();
                if (reason === 'focus' && !force && (now - lastFocusFetchAt) < FOCUS_DEBOUNCE_MS) return merged;
                if (inflightLive) return inflightLive;
                if (reason === 'focus') lastFocusFetchAt = now;
                inflightLive = (async () => {
                    try {
                        const res = await fetch(`${API_BASE}/api/customization/live`, { cache: 'no-store' });
                        if (res.ok) {
                            const data = await res.json().catch(() => null);
                            if (data && data.ok) {
                                if (data.baseline && typeof data.baseline === 'object' && data.baseline.prices) baseline = data.baseline;
                                if (data.live && typeof data.live === 'object') live = data.live;
                                merged = data.merged ? data.merged : mergeDeterministic(baseline, live);
                                lastLiveFetchAt = Date.now();
                                if (typeof renderStatic === 'function') renderStatic();
                            }
                        }
                    } catch (_) {}
                    finally { inflightLive = null; }
                    return merged;
                })();
                return inflightLive;
            }

            function applyServerConfig(nextMerged, nextLiveVersion) {
                if (nextMerged && typeof nextMerged === 'object' && nextMerged.prices) {
                    merged = nextMerged;
                    if (nextLiveVersion) merged.liveVersion = Number(nextLiveVersion);
                    if (live && nextLiveVersion) live.liveVersion = Number(nextLiveVersion);
                }
            }

            function handlePingVersion(srvVer) {
                const n = Math.max(1, parseInt(srvVer, 10) || 1);
                const cur = Math.max(1, parseInt(merged && merged.liveVersion, 10) || 1);
                if (n !== cur) fetchLive({ force: true, reason: 'ping_mismatch' }).then(() => {
                    const modal = document.getElementById('modal-customize-skin');
                    if (modal && !modal.classList.contains('hidden')) openCustomizeSkinModal({ skipFetch: true });
                });
            }

            function emitIdentitySync() {
                try {
                    if (!syncBc && typeof BroadcastChannel === 'function') syncBc = new BroadcastChannel(CHANNEL_NAME);
                    if (syncBc) syncBc.postMessage({ type: 'PLAYER_IDENTITY_UPDATED', ts: Date.now() });
                } catch (_) {}
                try {
                    if (typeof BroadcastChannel === 'function') {
                        const rbc = new BroadcastChannel('alta_realtime_sync_v1');
                        rbc.postMessage({ type: 'WORLD_SAVE_UPDATED', ts: Date.now() });
                        rbc.close();
                    }
                } catch (_) {}
            }

            function initOnBoot() {
                fetchBaseline().then(() => fetchLive({ reason: 'boot' }));
                try {
                    if (typeof BroadcastChannel === 'function' && !syncBc) {
                        syncBc = new BroadcastChannel(CHANNEL_NAME);
                        syncBc.onmessage = (ev) => {
                            const d = ev && ev.data;
                            if (!d || typeof d !== 'object') return;
                            if (d.type === 'CUSTOMIZATION_CONFIG_UPDATED') {
                                fetchLive({ force: true, reason: 'broadcast' }).then(() => {
                                    const modal = document.getElementById('modal-customize-skin');
                                    if (modal && !modal.classList.contains('hidden')) openCustomizeSkinModal({ skipFetch: true });
                                });
                            }
                        };
                    }
                } catch (_) {}
            }

            function getSafePreviewStyle(raw) {
                const s = String(raw || '').trim();
                if (!s || /url\s*\(|expression\s*\(|@import|javascript:|data:|<|>|"/i.test(s)) return '';
                return s;
            }

            function getSafeImageUrl(raw) {
                const s = String(raw || '').trim();
                if (!s) return '';
                try { const u = new URL(s); return u.protocol === 'https:' ? u.href : ''; } catch (_) { return ''; }
            }

            return {
                API_BASE,
                initOnBoot,
                fetchBaseline,
                fetchLive,
                applyServerConfig,
                handlePingVersion,
                emitIdentitySync,
                getMerged: () => merged,
                getLiveVersion: () => Math.max(1, parseInt(merged && merged.liveVersion, 10) || 1),
                getSkinById: (id) => {
                    const target = String(id || '').toUpperCase();
                    if (!target) return null;
                    return (Array.isArray(merged.skins) ? merged.skins : []).find(s => s && String(s.id || '').toUpperCase() === target) || null;
                },
                setPriceNotice: (msg) => { pendingPriceNotice = String(msg || ''); },
                consumePriceNotice: () => { const m = pendingPriceNotice; pendingPriceNotice = ''; return m; },
                getSafePreviewStyle,
                getSafeImageUrl
            };
        })();
        window.ALTA_CUSTOMIZATION = ALTA_CUSTOMIZATION;

        const AVATAR_PRESETS = ['⚔️', '🛡️', '🧙', '🏹', '🪄', '👑', '🔥', '❄️', '⚡', '🐉', '🌙', '☀️'];

        function validateCustomizeFieldUi(field, rawVal) {
            const char = worldState && worldState.player;
            if (!char) return { ok: false, reason: 'Profil belum siap' };
            const cfg = ALTA_CUSTOMIZATION.getMerged();
            const tg = cfg.toggles || {};
            const rl = cfg.rules || {};
            if (tg[field] === false) return { ok: false, reason: 'Tutup' };
            const val = String(rawVal || '').trim();
            if (!val) return { ok: false, reason: 'Kosong' };
            const curVal = String(char[field] || '').trim();
            if (val === curVal) return { ok: false, reason: 'Sama' };
            if (field === 'name' && val.length > Number(rl.maxNameLen || 28)) return { ok: false, reason: `Maks ${rl.maxNameLen || 28}` };
            if (field === 'title' && val.length > Number(rl.maxTitleLen || 40)) return { ok: false, reason: `Maks ${rl.maxTitleLen || 40}` };
            if (field === 'name' || field === 'title') {
                const lv = val.toLowerCase();
                const hit = (Array.isArray(rl.blockedWords) ? rl.blockedWords : []).find(w => w && lv.includes(String(w).toLowerCase()));
                if (hit) return { ok: false, reason: 'Terlarang' };
            }
            if (field === 'age') {
                const n = Number(val);
                const minA = Number(rl.minAge ?? 1);
                const maxA = Number(rl.maxAge ?? 9999);
                if (!Number.isInteger(n) || n < minA || n > maxA) return { ok: false, reason: `${minA}-${maxA}` };
            }
            return { ok: true, reason: '' };
        }

        function refreshCustomizeButtonStates() {
            const cfg = ALTA_CUSTOMIZATION.getMerged();
            const pr = cfg.prices || {};
            const map = [
                { field: 'name', inp: 'cust-inp-name', btn: 'cust-btn-name', label: 'Ubah', fee: Number(pr.name ?? 500) },
                { field: 'age', inp: 'cust-inp-age', btn: 'cust-btn-age', label: 'Umur', fee: Number(pr.age ?? 250) },
                { field: 'title', inp: 'cust-inp-title', btn: 'cust-btn-title', label: 'Titel', fee: Number(pr.title ?? 400) },
                { field: 'job', inp: 'cust-inp-job', btn: 'cust-btn-job', label: 'Job', fee: Number(pr.job ?? 1000) }
            ];
            const playerGold = worldState && worldState.player ? Math.floor(Number(worldState.player.gold) || 0) : 0;
            map.forEach(m => {
                const inpEl = document.getElementById(m.inp);
                const btnEl = document.getElementById(m.btn);
                if (!inpEl || !btnEl) return;
                const check = validateCustomizeFieldUi(m.field, inpEl.value);
                const lowGold = check.ok && playerGold < m.fee;
                btnEl.disabled = !check.ok || lowGold;
                if (!check.ok) btnEl.textContent = check.reason === 'Tutup' ? 'Tutup' : `${m.label} (${check.reason})`;
                else if (lowGold) btnEl.textContent = `Gold Kurang (${formatNumber(m.fee)}G)`;
                else btnEl.textContent = `${m.label} (${formatNumber(m.fee)}G)`;
            });
        }

        function meetsCustRank(minRank, playerRank) {
            if (!minRank) return true;
            if (typeof ALTA_ECOSYSTEM !== 'undefined' && typeof ALTA_ECOSYSTEM.meetsRankGate === 'function') {
                return ALTA_ECOSYSTEM.meetsRankGate(minRank, playerRank || 'F', 'shop');
            }
            const order = ['F', 'E', 'D', 'C', 'B', 'A', 'S', 'SS', 'SSS'];
            return order.indexOf(String(playerRank || 'F').toUpperCase()) >= order.indexOf(String(minRank).toUpperCase());
        }

        function openCustomizeSkinModal(opts = {}) {
            const box = document.getElementById('cust-modal-body');
            if (!box || !worldState || !worldState.player) return;
            const char = worldState.player;
            const cfg = ALTA_CUSTOMIZATION.getMerged();
            const pr = cfg.prices || {};
            const tg = cfg.toggles || {};
            const rl = cfg.rules || {};
            const avatars = Array.isArray(cfg.avatars) ? cfg.avatars : [];
            const skins = Array.isArray(cfg.skins) ? cfg.skins : [];
            const ownedAvatars = Array.from(new Set(Array.isArray(char.ownedAvatars) ? char.ownedAvatars : []));
            const ownedSkins = Array.from(new Set([].concat(Array.isArray(char.ownedSkins) ? char.ownedSkins : []).concat(Array.isArray(char.unlockedSkins) ? char.unlockedSkins : [])));
            const playerRank = String(char.rankTier || 'F').toUpperCase();
            const playerGold = Math.floor(Number(char.gold) || 0);
            const jobOptions = Object.keys(JOBS).filter(j => !(tg.canonSingleJobLock !== false && EXCLUSIVE_JOBS.includes(j) && char.job !== j));
            const notice = ALTA_CUSTOMIZATION.consumePriceNotice();

            box.innerHTML = `
                ${notice ? `<div class="rounded border border-amber-400/70 bg-amber-950/60 px-2.5 py-1.5 text-[11px] text-amber-200 font-bold">⚠️ ${escapeHtml(notice)}</div>` : ''}
                <div class="rounded-lg bg-slate-950/85 border border-cyan-500/35 p-3 space-y-2">
                    <div class="flex items-center justify-between">
                        <span class="text-cyan-300 font-bold text-xs">🪪 UBAH IDENTITAS &amp; JOB (KE BRANKAS)</span>
                        <span class="text-amber-300 font-bold">🪙 ${formatNumber(playerGold)}</span>
                    </div>
                    <div class="text-[10px] text-slate-400">vLive ${Number(cfg.liveVersion || 1)} · Maks Nama ${Number(rl.maxNameLen || 28)} · Maks Titel ${Number(rl.maxTitleLen || 40)} · Umur ${Number(rl.minAge ?? 1)}–${Number(rl.maxAge ?? 9999)}</div>
                    <div class="space-y-1.5 text-[11px]">
                        <div class="flex items-center gap-1.5">
                            <input id="cust-inp-name" type="text" maxlength="${Number(rl.maxNameLen || 28)}" oninput="refreshCustomizeButtonStates()" value="${escapeHtml(char.name || '')}" class="sys-input flex-1 rounded px-2 py-1 text-white" ${tg.name === false ? 'disabled' : ''}>
                            <button id="cust-btn-name" type="button" onclick="submitCustomizeField('name', document.getElementById('cust-inp-name').value)" class="sys-btn px-2 py-1 rounded text-[10px] font-bold shrink-0">Ubah (${formatNumber(pr.name ?? 500)}G)</button>
                        </div>
                        <div class="flex items-center gap-1.5">
                            <input id="cust-inp-age" type="number" min="${Number(rl.minAge ?? 1)}" max="${Number(rl.maxAge ?? 9999)}" oninput="refreshCustomizeButtonStates()" value="${escapeHtml(String(char.age || ''))}" class="sys-input flex-1 rounded px-2 py-1 text-white" ${tg.age === false ? 'disabled' : ''}>
                            <button id="cust-btn-age" type="button" onclick="submitCustomizeField('age', document.getElementById('cust-inp-age').value)" class="sys-btn px-2 py-1 rounded text-[10px] font-bold shrink-0">Umur (${formatNumber(pr.age ?? 250)}G)</button>
                        </div>
                        <div class="flex items-center gap-1.5">
                            <input id="cust-inp-title" type="text" maxlength="${Number(rl.maxTitleLen || 40)}" oninput="refreshCustomizeButtonStates()" value="${escapeHtml(char.title || '')}" class="sys-input flex-1 rounded px-2 py-1 text-amber-300" ${tg.title === false ? 'disabled' : ''}>
                            <button id="cust-btn-title" type="button" onclick="submitCustomizeField('title', document.getElementById('cust-inp-title').value)" class="sys-btn px-2 py-1 rounded text-[10px] font-bold shrink-0">Titel (${formatNumber(pr.title ?? 400)}G)</button>
                        </div>
                        <div class="flex items-center gap-1.5">
                            <select id="cust-inp-job" onchange="refreshCustomizeButtonStates()" class="sys-input flex-1 rounded px-2 py-1 text-cyan-200" ${tg.job === false ? 'disabled' : ''}>
                                ${jobOptions.map(j => `<option value="${escapeHtml(j)}" ${char.job === j ? 'selected' : ''}>${escapeHtml(j)}</option>`).join('')}
                            </select>
                            <button id="cust-btn-job" type="button" onclick="submitCustomizeField('job', document.getElementById('cust-inp-job').value)" class="sys-btn px-2 py-1 rounded text-[10px] font-bold shrink-0">Job (${formatNumber(pr.job ?? 1000)}G)</button>
                        </div>
                    </div>
                    <div class="pt-1">
                        <div class="text-[10px] text-slate-400 mb-1">12 Avatar Resmi (${tg.avatar === false ? 'Dinonaktifkan' : `Default ${formatNumber(pr.avatarDefault ?? 300)}G`}):</div>
                        <div class="grid grid-cols-4 gap-1.5">
                            ${avatars.map(av => {
                                const isEquipped = char.avatar === av.icon;
                                const isOwned = ownedAvatars.includes(av.id) || ownedAvatars.includes(av.icon) || isEquipped;
                                const avPrice = av.priceOverride !== null && av.priceOverride !== undefined ? Math.max(0, Number(av.priceOverride) || 0) : Math.max(0, Number(pr.avatarDefault ?? 300));
                                const rankLocked = !isOwned && av.minRank && !meetsCustRank(av.minRank, playerRank);
                                const offLocked = !isOwned && (tg.avatar === false || av.enabled === false);
                                const goldLocked = !isOwned && !offLocked && !rankLocked && playerGold < avPrice;
                                const disabled = isEquipped || offLocked || rankLocked || goldLocked;
                                const badge = isEquipped ? 'Dipakai' : isOwned ? 'Pakai' : offLocked ? 'OFF' : rankLocked ? `R:${av.minRank}` : `${formatNumber(avPrice)}G`;
                                return `<button type="button" ${disabled ? 'disabled' : ''} onclick="submitCustomizeField('avatar', '${escapeHtml(av.id)}', ${isOwned ? 0 : avPrice})" class="px-1.5 py-1.5 rounded border text-center transition ${isEquipped ? 'border-emerald-400 bg-emerald-950/50 text-emerald-200' : isOwned ? 'border-cyan-400/60 bg-slate-900 text-cyan-200' : disabled ? 'border-slate-800 bg-slate-950 text-slate-500 opacity-60' : 'border-amber-500/40 bg-slate-900 text-amber-200'}"><div class="text-base leading-none">${escapeHtml(av.icon)}</div><div class="text-[9px] font-bold mt-0.5">${escapeHtml(badge)}</div></button>`;
                            }).join('')}
                        </div>
                    </div>
                </div>

                <div class="rounded-lg bg-slate-950/85 border border-amber-500/35 p-3 space-y-2">
                    <div class="flex items-center justify-between">
                        <span class="text-amber-300 font-bold text-xs">🧥 STUDIO SKIN KARAKTER</span>
                        ${char.activeSkinId ? `<button type="button" onclick="buyOrEquipSkin('', 'unequip', 0)" class="text-[10px] px-2 py-0.5 rounded border border-rose-500/50 text-rose-300">Lepas Skin</button>` : ''}
                    </div>
                    ${skins.filter(s => s && (s.published !== false || ownedSkins.includes(s.id))).length ? skins.filter(s => s && (s.published !== false || ownedSkins.includes(s.id))).map(sk => {
                        const isOwned = ownedSkins.includes(sk.id);
                        const isEquipped = String(char.activeSkinId || '').toUpperCase() === String(sk.id || '').toUpperCase();
                        const price = Math.max(0, Math.floor(Number(sk.price ?? sk.priceGold ?? 0)));
                        const shopOff = !isOwned && tg.skins === false;
                        const rankLocked = !isOwned && sk.minRank && !meetsCustRank(sk.minRank, playerRank);
                        const jobLocked = !isOwned && Array.isArray(sk.allowedJobs) && sk.allowedJobs.length > 0 && !sk.allowedJobs.includes(char.job);
                        const outOfStock = !isOwned && sk.stock === 0;
                        const goldLocked = !isOwned && !shopOff && !rankLocked && !jobLocked && !outOfStock && playerGold < price;
                        const locked = shopOff || rankLocked || jobLocked || outOfStock || goldLocked;
                        const lockReason = shopOff ? 'STUDIO NONAKTIF' : outOfStock ? 'STOK HABIS' : rankLocked ? `MIN RANK ${sk.minRank}` : jobLocked ? `KHUSUS ${sk.allowedJobs.join('/')}` : goldLocked ? `GOLD KURANG (${formatNumber(price)}G)` : '';
                        const buffStr = Object.entries(sk.buffs || {}).filter(([, v]) => Number(v) !== 0).map(([k, v]) => `${k.replace('Pct', '').toUpperCase()} ${v > 0 ? '+' : ''}${v}%`).join(' · ');
                        const safeStyle = ALTA_CUSTOMIZATION.getSafePreviewStyle(sk.previewStyle || '');
                        const safeImg = ALTA_CUSTOMIZATION.getSafeImageUrl(sk.imageUrl || '');
                        return `
                            <div class="rounded border p-2.5 space-y-1" style="${safeStyle ? `background:${escapeHtml(safeStyle)}` : 'border-color:rgba(148,163,184,0.25);background:rgba(15,23,42,0.92);'}">
                                ${safeImg ? `<img src="${escapeHtml(safeImg)}" alt="${escapeHtml(sk.name)}" class="w-full h-24 object-cover rounded border border-slate-700/60 mb-1">` : ''}
                                <div class="flex items-center justify-between gap-2">
                                    <strong class="text-white text-xs">${escapeHtml(sk.icon || '🧥')} ${escapeHtml(sk.name)} <span class="text-[10px] text-amber-300">[${escapeHtml(sk.rarity || sk.tier || 'Epik')}]</span></strong>
                                    <span class="text-amber-300 font-bold text-[11px]">${isOwned ? 'DIMILIKI' : `🪙 ${formatNumber(price)}`}</span>
                                </div>
                                ${sk.description ? `<div class="text-[10px] text-slate-300">${escapeHtml(sk.description)}</div>` : ''}
                                <div class="text-[9px] text-slate-400">Stok: ${sk.stock === undefined || sk.stock < 0 ? '∞' : sk.stock}${sk.minRank ? ` · Min Rank ${escapeHtml(sk.minRank)}` : ''}${Array.isArray(sk.allowedJobs) && sk.allowedJobs.length ? ` · Job: ${escapeHtml(sk.allowedJobs.join(', '))}` : ''}</div>
                                ${buffStr ? `<div class="text-[10px] text-emerald-300 font-bold">${escapeHtml(buffStr)}</div>` : ''}
                                <button type="button" ${(isEquipped || locked) ? 'disabled' : ''} onclick="buyOrEquipSkin('${escapeHtml(sk.id)}', '${isOwned ? 'equip' : 'buy'}', ${isOwned ? 0 : price})"
                                    class="sys-btn w-full py-1.5 rounded text-[11px] font-bold ${isEquipped ? 'border-emerald-400 text-emerald-300' : locked ? 'border-slate-700 text-slate-500 opacity-70' : 'border-amber-400/70 text-amber-200'}">
                                    ${isEquipped ? '✓ DIPAKAI' : isOwned ? 'Pakai' : locked ? escapeHtml(lockReason) : `Beli & Pakai (${formatNumber(price)} Gold)`}
                                </button>
                            </div>
                        `;
                    }).join('') : '<div class="text-[11px] text-slate-400">Belum ada Skin yang dirilis Admin.</div>'}
                </div>
            `;
            refreshCustomizeButtonStates();
            if (!opts.skipFetch) {
                openModal('modal-customize-skin');
                const prevVer = ALTA_CUSTOMIZATION.getLiveVersion();
                ALTA_CUSTOMIZATION.fetchLive({ force: true, reason: 'modal_open' }).then((nextCfg) => {
                    const modal = document.getElementById('modal-customize-skin');
                    if (modal && !modal.classList.contains('hidden') && Number(nextCfg.liveVersion || 1) !== prevVer) {
                        openCustomizeSkinModal({ skipFetch: true });
                    }
                }).catch(() => {});
            }
        }

        async function submitCustomizeField(field, value, explicitExpectedPrice = null) {
            if (!worldState || !worldState.player) return;
            const accId = typeof ensureSyncAccountId === 'function' ? ensureSyncAccountId() : '';
            if (!isValidAltaAccountId(accId)) return showToast('Akun cloud belum aktif.', true);
            const playerSecret = (typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.getLocalPlayerKey === 'function')
                ? ALTA_CLOUD_KEY.getLocalPlayerKey()
                : '';
            const cfg = ALTA_CUSTOMIZATION.getMerged();
            const pr = cfg.prices || {};
            const expectedPrice = explicitExpectedPrice !== null ? Number(explicitExpectedPrice) : Math.max(0, Math.floor(Number(pr[field] ?? 0)));
            try {
                if (typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.uploadSaveToKv === 'function') {
                    await ALTA_CLOUD_KEY.uploadSaveToKv({ immediate: true, forceKv: true }).catch(() => {});
                }
                const res = await fetch(`${ALTA_CUSTOMIZATION.API_BASE}/api/customization/purchase`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ accountId: accId, playerSecret, type: field, field, value, expectedPrice })
                });
                const data = await res.json().catch(() => ({}));
                if (res.status === 409 && data && data.code === 'PRICE_CHANGED') {
                    ALTA_CUSTOMIZATION.applyServerConfig(data.config, data.liveVersion);
                    ALTA_CUSTOMIZATION.setPriceNotice(data.error || `Harga berubah menjadi ${formatNumber(data.serverPrice)} Gold. Silakan konfirmasi ulang.`);
                    openCustomizeSkinModal({ skipFetch: true });
                    showToast(data.error || 'Harga berubah, silakan konfirmasi ulang.', true);
                    return;
                }
                if (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.checkCheatResponse(data, res.status)) return;
                if (!res.ok || !data.ok) return showToast(data.error || 'Gagal memperbarui identitas.', true);
                worldState.player[field] = data.value;
                worldState.player.gold = Math.max(0, Math.floor(Number(data.gold) || 0));
                if (Array.isArray(data.ownedAvatars)) worldState.player.ownedAvatars = data.ownedAvatars;
                if (Number.isFinite(Number(data.stateRevision))) worldState.stateRevision = Number(data.stateRevision);
                if (data.vault && typeof ALTA_ECOSYSTEM !== 'undefined') ALTA_ECOSYSTEM.setVault(data.vault);
                if (data.config) ALTA_CUSTOMIZATION.applyServerConfig(data.config, data.liveVersion);
                saveState({ userAction: true });
                renderStatic();
                ALTA_CUSTOMIZATION.emitIdentitySync();
                openCustomizeSkinModal({ skipFetch: true });
                showToast(`✓ ${field.toUpperCase()} diperbarui (${data.feeGold ? `-${formatNumber(data.feeGold)} Gold` : 'Dipakai'})!`);
            } catch (err) {
                showToast('Gagal terhubung ke server untuk kustomisasi.', true);
            }
        }

        async function buyOrEquipSkin(skinId, action = 'buy', explicitExpectedPrice = null) {
            if (!worldState || !worldState.player) return;
            const accId = typeof ensureSyncAccountId === 'function' ? ensureSyncAccountId() : '';
            if (!isValidAltaAccountId(accId)) return showToast('Akun cloud belum aktif.', true);
            const playerSecret = (typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.getLocalPlayerKey === 'function')
                ? ALTA_CLOUD_KEY.getLocalPlayerKey()
                : '';
            let expectedPrice = explicitExpectedPrice;
            if (expectedPrice === null && action !== 'unequip') {
                const owned = [].concat(Array.isArray(worldState.player.ownedSkins) ? worldState.player.ownedSkins : []).concat(Array.isArray(worldState.player.unlockedSkins) ? worldState.player.unlockedSkins : []);
                if (owned.includes(skinId)) expectedPrice = 0;
                else {
                    const sk = ALTA_CUSTOMIZATION.getSkinById(skinId);
                    expectedPrice = sk ? Math.max(0, Math.floor(Number(sk.price ?? sk.priceGold ?? 0))) : 0;
                }
            }
            try {
                if (typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.uploadSaveToKv === 'function') {
                    await ALTA_CLOUD_KEY.uploadSaveToKv({ immediate: true, forceKv: true }).catch(() => {});
                }
                const res = await fetch(`${ALTA_CUSTOMIZATION.API_BASE}/api/customization/purchase`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ accountId: accId, playerSecret, type: 'skin', skinId, action, expectedPrice })
                });
                const data = await res.json().catch(() => ({}));
                if (res.status === 409 && data && data.code === 'PRICE_CHANGED') {
                    ALTA_CUSTOMIZATION.applyServerConfig(data.config, data.liveVersion);
                    ALTA_CUSTOMIZATION.setPriceNotice(data.error || `Harga skin berubah menjadi ${formatNumber(data.serverPrice)} Gold. Silakan konfirmasi ulang.`);
                    openCustomizeSkinModal({ skipFetch: true });
                    showToast(data.error || 'Harga skin berubah, silakan konfirmasi ulang.', true);
                    return;
                }
                if (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.checkCheatResponse(data, res.status)) return;
                if (!res.ok || !data.ok) return showToast(data.error || 'Gagal memproses skin.', true);
                worldState.player.activeSkinId = data.activeSkinId || '';
                if (Array.isArray(data.ownedSkins)) {
                    worldState.player.ownedSkins = data.ownedSkins;
                    worldState.player.unlockedSkins = data.ownedSkins;
                } else if (Array.isArray(data.unlockedSkins)) {
                    worldState.player.ownedSkins = data.unlockedSkins;
                    worldState.player.unlockedSkins = data.unlockedSkins;
                }
                worldState.player.gold = Math.max(0, Math.floor(Number(data.gold) || 0));
                if (Number.isFinite(Number(data.stateRevision))) worldState.stateRevision = Number(data.stateRevision);
                if (data.vault && typeof ALTA_ECOSYSTEM !== 'undefined') ALTA_ECOSYSTEM.setVault(data.vault);
                if (data.config) ALTA_CUSTOMIZATION.applyServerConfig(data.config, data.liveVersion);
                saveState({ userAction: true });
                renderStatic();
                ALTA_CUSTOMIZATION.emitIdentitySync();
                openCustomizeSkinModal({ skipFetch: true });
                showToast(action === 'unequip' ? 'Skin dilepas.' : '🧥 Skin aktif terpasang!');
            } catch (err) {
                showToast('Koneksi gagal saat memproses skin.', true);
            }
        }

        function openElementSelectorModal() {
            if (worldState.locked) return;
            const char = worldState.player;
            const list = document.getElementById('ui-element-options-list');

            list.innerHTML = ELEMENT_ORDER.map(eKey => {
                const el = ELEMENTS[eKey];
                const isSelected = char.element === eKey;
                return `
                    <button type="button" onclick="selectElementFromModal('${eKey}')"
                        class="w-full text-left rounded-lg border p-3 transition flex flex-col gap-1 ${
                            isSelected
                                ? 'border-cyan-400 bg-cyan-950/45'
                                : 'border-slate-800 bg-slate-950/85 hover:border-cyan-500/60 hover:bg-slate-900'
                        }">
                        <div class="flex items-center justify-between">
                            <span class="font-bold text-base text-white">${eKey}</span>
                            ${isSelected ? '<span class="font-mono text-xs text-cyan-300 font-bold">AKTIF ✓</span>' : ''}
                        </div>
                        <div class="font-mono text-[11px] text-emerald-300">Unggul 1.5x: ${el.strong.join(', ')}</div>
                        <div class="font-mono text-[11px] text-rose-300">Lemah 1.5x: ${el.weak.join(', ')}</div>
                    </button>
                `;
            }).join('');

            document.getElementById('modal-element-selector').classList.remove('hidden');
        }

        function selectElementFromModal(elKey) {
            closeModal('modal-element-selector');
            if (worldState.locked) return;
            const char = worldState.player;
            char.element = elKey;
            addLog(`${char.name} menetapkan Elemen Bawaan: ${elKey}.`, 'system');
            saveState();
            renderStatic();
        }

        function allocateSp(statKey) {
            const char = worldState.player;
            if (char.sp <= 0) return;
            const before = computeStats(char);
            char.alloc[statKey] = (char.alloc[statKey] || 0) + 1;
            char.sp -= 1;
            const after = computeStats(char);
            if (after.maxHp > before.maxHp) applyHpChange(char, after.maxHp - before.maxHp, { stats: after });
            if (after.maxMp > before.maxMp) char.mp += (after.maxMp - before.maxMp);
            addLog(`${char.name} mengalokasikan +1 SP ke ${statKey.toUpperCase()} (Sisa SP: ${char.sp}).`, 'system');
            saveState();
            renderStatic();
        }

        function deallocateSp(statKey) {
            if (worldState.locked) return;
            const char = worldState.player;
            if ((char.alloc[statKey] || 0) <= 0) return;
            char.alloc[statKey] -= 1;
            char.sp += 1;
            const after = computeStats(char);
            if (char.hp > after.maxHp) char.hp = after.maxHp;
            if (char.mp > after.maxMp) char.mp = after.maxMp;
            saveState();
            renderStatic();
        }

        function resetSp() {
            if (worldState.locked) return;
            const char = worldState.player;
            let refunded = 0;
            STAT_KEYS.forEach(k => {
                refunded += (char.alloc[k] || 0);
                char.alloc[k] = 0;
            });
            if (refunded === 0) return;
            char.sp += refunded;
            const st = computeStats(char);
            char.hp = st.maxHp;
            char.mp = st.maxMp;
            wasDungeonSealed = false;
            addLog(`${char.name} mereset alokasi SP awal (+${refunded} SP).`, 'system');
            saveState();
            renderStatic();
        }

        function castFieldHealSkill(skillId) {
            const char = worldState.player;
            const sk = (char.skills || []).find(s => s.id === skillId);
            if (!sk || sk.type !== 'Aktif' || sk.effectKind !== 'heal') return;
            const mpCost = skillMpCost(char, sk.mp, sk.effectKind);
            if (char.exhausted || char.mp < mpCost) {
                showToast('MP tidak cukup atau tubuh sedang Kelelahan!', true);
                return;
            }
            const stBefore = computeStats(char);
            if (char.hp >= stBefore.maxHp && (!char.debuffs || char.debuffs.length === 0)) return;

            consumePlayerMp(char, mpCost);
            const tierCfg = TIER_MP_RANGES[sk.tier] || TIER_MP_RANGES['Skill'];
            const rawHeal = (sk.spec && sk.spec.healPct)
                ? Math.max(15, Math.round(stBefore.maxHp * sk.spec.healPct))
                : Math.max(15, Math.round((stBefore.effective.int * 2.2 + stBefore.effective.vit) * tierCfg.mult));
            const healAmt = calcEffectiveHeal(char, rawHeal);
            applyHpChange(char, healAmt, { stats: stBefore });

            if (char.debuffs && char.debuffs.length > 0) {
                if (sk.spec && sk.spec.cleanseAll) {
                    const cnt = char.debuffs.length;
                    char.debuffs = [];
                    addLog(`${char.name} menggunakan [${sk.tier}] ${sk.name} (+${healAmt} HP, menghapus ${cnt} debuff).`, 'system');
                    showToast(`+${healAmt} HP & ${cnt} debuff hilang!`);
                } else {
                    const cured = char.debuffs.shift();
                    addLog(`${char.name} menggunakan [${sk.tier}] ${sk.name} (+${healAmt} HP, menghapus [${cured.name}]).`, 'system');
                    showToast(`+${healAmt} HP & [${cured.name}] hilang!`);
                }
            } else {
                addLog(`${char.name} menggunakan [${sk.tier}] ${sk.name} (+${healAmt} HP).`, 'system');
                showToast(`+${healAmt} HP dipulihkan!`);
            }

            const stAfter = computeStats(char);
            if (wasDungeonSealed && !stAfter.isDungeonSealed) {
                wasDungeonSealed = false;
                addLog(`[OTAK AI] HP ${char.name} mencapai 35% (${char.hp}/${stAfter.maxHp}). Segel sementara MENARA ALTA dibuka kembali!`, 'ai');
                showToast('SEGEL MENARA TERBUKA! (HP ≥ 35%)');
            }

            saveState();
            renderStatic();
        }

        function syncCustomSkillMpRange() {
            const tier = document.getElementById('sk-tier').value;
            const cfg = TIER_MP_RANGES[tier] || TIER_MP_RANGES['Skill'];
            const mpInput = document.getElementById('sk-mp');
            mpInput.min = cfg.min;
            mpInput.max = cfg.max;
            mpInput.value = cfg.defaultMp;
            setText('sk-mp-hint', `Rentang ${tier}: ${cfg.min}-${cfg.max} MP`);
        }

        function openSkillModal() {
            if (worldState.locked) return;
            if (worldState.player.skills.length >= 3) {
                showToast('Maksimal 3 skill awal sebelum dikunci!', true);
                return;
            }

            const presetBox = document.getElementById('sk-preset-list');
            presetBox.innerHTML = PRESET_SKILLS.map((ps, idx) => {
                const already = worldState.player.skills.some(s => s.name === ps.name);
                return `
                    <button type="button" onclick="addPresetSkill(${idx})" ${already ? 'disabled' : ''}
                        class="w-full text-left rounded border px-2.5 py-2 transition flex items-center justify-between gap-2 font-mono text-xs ${
                            already
                                ? 'border-slate-800 bg-slate-950/40 opacity-45 cursor-not-allowed'
                                : 'border-slate-800 bg-slate-950/90 hover:border-cyan-500/60'
                        }">
                        <div class="min-w-0">
                            <div class="font-bold text-white break-words">[${ps.tier}] [${ps.type}] ${escapeHtml(ps.name)}</div>
                            <div class="text-[10px] text-slate-400">${escapeHtml(ps.desc)}</div>
                        </div>
                        <span class="text-cyan-300 shrink-0">${already ? 'ADA' : '+PILIH'}</span>
                    </button>
                `;
            }).join('');

            document.getElementById('sk-name').value = '';
            document.getElementById('sk-tier').value = 'Skill';
            document.getElementById('sk-type').value = 'Aktif';
            document.getElementById('sk-effect-kind').value = 'dmg_phys';
            syncCustomSkillMpRange();
            document.getElementById('sk-passive-stat').value = 'mpRegen';
            document.getElementById('sk-passive-val').value = 1;
            toggleSkillForm();
            document.getElementById('modal-skill').classList.remove('hidden');
        }

        function toggleSkillForm() {
            const isPassive = document.getElementById('sk-type').value === 'Pasif';
            document.getElementById('sk-active-fields').classList.toggle('hidden', isPassive);
            document.getElementById('sk-passive-fields').classList.toggle('hidden', !isPassive);
        }

        function addPresetSkill(index) {
            if (worldState.locked) return;
            const char = worldState.player;
            if (char.skills.length >= 3) {
                showToast('Maksimal 3 skill awal!', true);
                return;
            }
            const ps = PRESET_SKILLS[index];
            if (!ps) return;
            char.skills.push({
                id: Date.now(),
                name: ps.name,
                tier: ps.tier,
                type: ps.type,
                effectKind: ps.effectKind || 'dmg_phys',
                mp: ps.type === 'Aktif' ? enforceSkillMpByTier(ps.tier, ps.mp) : 0,
                passiveStat: ps.passiveStat || 'mpRegen',
                passiveVal: ps.passiveVal || 1
            });
            addLog(`${char.name} mempelajari skill awal [${ps.tier}] ${ps.name}.`, 'system');
            saveState();
            closeModal('modal-skill');
            renderStatic();
        }

        function addCustomSkill() {
            if (worldState.locked) return;
            const char = worldState.player;
            if (char.skills.length >= 3) {
                showToast('Maksimal 3 skill awal!', true);
                return;
            }
            const name = document.getElementById('sk-name').value.trim();
            if (!name) {
                showToast('Isi nama skill terlebih dahulu!', true);
                return;
            }
            const tier = document.getElementById('sk-tier').value;
            const type = document.getElementById('sk-type').value;

            if (type === 'Pasif') {
                const passiveStat = document.getElementById('sk-passive-stat').value;
                const passiveVal = Math.min(50, Math.max(1, parseInt(document.getElementById('sk-passive-val').value, 10) || 1));
                char.skills.push({ id: Date.now(), name, tier, type, passiveStat, passiveVal });
            } else {
                const effectKind = document.getElementById('sk-effect-kind').value;
                const rawMp = parseInt(document.getElementById('sk-mp').value, 10);
                const mp = enforceSkillMpByTier(tier, rawMp);
                char.skills.push({ id: Date.now(), name, tier, type, effectKind, mp });
            }

            addLog(`${char.name} menciptakan skill awal [${tier}] ${name}.`, 'system');
            saveState();
            closeModal('modal-skill');
            renderStatic();
        }

        function deleteSkill(id) {
            if (worldState.locked) return;
            const char = worldState.player;
            const sk = char.skills.find(s => s.id === id);
            char.skills = char.skills.filter(s => s.id !== id);
            if (sk) addLog(`${char.name} menghapus skill awal ${sk.name}.`, 'system');
            saveState();
            renderStatic();
        }

        function openLockConfirmModal() {
            if (worldState.locked) return;
            const c = worldState.player;
            if (!c.name.trim()) {
                showToast('Isi NAMA karakter sebelum mengunci permanen!', true);
                return;
            }
            document.getElementById('lock-summary-box').innerHTML = `
                <div>NAMA   : <span class="text-white font-bold">${escapeHtml(c.name)}</span></div>
                <div>UMUR   : <span class="text-white font-bold">${escapeHtml(c.age)}</span></div>
                <div>TITEL  : <span class="text-amber-300 font-bold">${escapeHtml(c.title)}</span></div>
                <div>JOB    : <span class="text-cyan-300 font-bold">${escapeHtml(c.job)}</span></div>
                <div>ELEMEN : <span class="text-emerald-300 font-bold">${escapeHtml(c.element)}</span></div>
                <div>SKILL  : <span class="text-slate-200">${c.skills.length} Kemampuan Terdaftar</span></div>
            `;
            document.getElementById('modal-lock-confirm').classList.remove('hidden');
        }

        function confirmPermanentLock() {
            if (worldState.locked) return;
            worldState.locked = true;
            worldState.lockedAt = Date.now();
            addLog(`🔒 Jiwa [${worldState.player.name}] (${worldState.player.job} / ${worldState.player.element}) dikunci permanen di ALTA.`, 'ai');
            saveState();
            closeModal('modal-lock-confirm');
            renderStatic();
        }

        /* ==========================================================================
           10. MENARA ALTA 100 LANTAI (35 GELOMBANG / LANTAI, PENGUNCIAN & OTAK AI)
           ========================================================================== */
        function getFloorRoster(floor) {
            const f = Math.min(100, Math.max(1, floor));
            const base = FLOOR_ROSTER_TIERS.find(r => f >= r.minFloor && f <= r.maxFloor) || FLOOR_ROSTER_TIERS[0];
            const cfg = getTowerFloorCfg(f);
            if (cfg && Array.isArray(cfg.monsterPool) && cfg.monsterPool.length > 0) {
                const pool = cfg.monsterPool.map(x => String(x || '').trim()).filter(Boolean);
                if (pool.length > 0) {
                    return {
                        ...base,
                        common: pool[0] || base.common,
                        soldier: pool[1] || pool[0] || base.soldier,
                        elite: pool[2] || pool[pool.length - 1] || base.elite,
                        boss: (cfg.bossName && String(cfg.bossName).trim()) || pool[pool.length - 1] || base.boss
                    };
                }
            }
            if (cfg && cfg.bossName && String(cfg.bossName).trim()) {
                return { ...base, boss: String(cfg.bossName).trim() };
            }
            return base;
        }

        function getWaveTierInfo(floor, wave) {
            const roster = getFloorRoster(floor);
            const totalWaves = getFloorWavesCount(floor);
            const w = Math.min(totalWaves, Math.max(1, wave));
            const commonEnd = totalWaves <= 1 ? 0 : Math.max(1, Math.round(totalWaves * 0.48));
            const soldierEnd = totalWaves <= 2 ? commonEnd : Math.max(commonEnd + 1, Math.round(totalWaves * 0.85));
            const eliteEnd = totalWaves <= 3 ? soldierEnd : Math.max(soldierEnd, totalWaves - 1);
            const cfg = getTowerFloorCfg(floor);
            const temperMap = {
                predator: { id: 'predator', name: 'Predator Agresif' },
                berserker: { id: 'berserker', name: 'Prajurit Agresif' },
                tactician: { id: 'tactician', name: 'Komandan Taktis' },
                guardian: { id: 'guardian', name: 'Penjaga Benteng' }
            };
            const customTemper = cfg && cfg.aiTemperament && temperMap[cfg.aiTemperament] ? temperMap[cfg.aiTemperament] : null;

            if (totalWaves > 1 && w <= commonEnd) {
                return {
                    rankKey: 'common',
                    rankLabel: `UMUM (1–${commonEnd})`,
                    name: roster.common,
                    hpMult: 0.72,
                    atkMult: 0.78,
                    defMult: 0.72,
                    agiMult: 0.85,
                    temperament: customTemper || { id: 'predator', name: 'Naluri Dasar' }
                };
            }
            if (totalWaves > 2 && w <= soldierEnd) {
                return {
                    rankKey: 'soldier',
                    rankLabel: `PRAJURIT (${commonEnd + 1}–${soldierEnd})`,
                    name: roster.soldier,
                    hpMult: 1.0,
                    atkMult: 1.0,
                    defMult: 1.0,
                    agiMult: 1.05,
                    temperament: customTemper || { id: 'berserker', name: 'Prajurit Agresif' }
                };
            }
            if (w <= eliteEnd && w < totalWaves) {
                return {
                    rankKey: 'elite',
                    rankLabel: `ELITE (${soldierEnd + 1}–${eliteEnd})`,
                    name: roster.elite,
                    hpMult: 1.55,
                    atkMult: 1.28,
                    defMult: 1.25,
                    agiMult: 1.20,
                    temperament: customTemper || { id: 'tactician', name: 'Komandan Taktis' }
                };
            }
            return {
                rankKey: 'boss',
                rankLabel: `PENGUASA LANTAI (${totalWaves}/${totalWaves})`,
                name: roster.boss,
                hpMult: 2.65,
                atkMult: 1.55,
                defMult: 1.48,
                agiMult: 1.32,
                temperament: customTemper || { id: 'tactician', name: 'Penguasa Mutlak Lantai' }
            };
        }

        const uniqueCountCache = {};
        function getUniqueCount(f) {
            const totalWaves = getFloorWavesCount(f);
            const key = `${f}:${totalWaves}`;
            if (uniqueCountCache[key] === undefined) {
                let n = 0;
                for (let w = 1; w <= totalWaves; w++) if (isUniqueWave(f, w)) n++;
                uniqueCountCache[key] = n;
            }
            return uniqueCountCache[key];
        }

        function isUniqueWave(f, w) {
            const totalWaves = getFloorWavesCount(f);
            return w >= 5 && w < totalWaves && ((f * 7 + w * 13) % 17 === 0);
        }

        function generateWaveMonster(floor, wave) {
            const m = generateWaveMonsterBase(floor, wave);
            if (m.rankKey !== 'boss' && isUniqueWave(m.floor, m.wave)) {
                m.isUnique = true;
                m.name = `[UNIK] ${m.name}`;
                m.rankLabel += ' • UNIK';
                m.maxHp = Math.round(m.maxHp * 1.8);
                m.hp = m.maxHp;
                m.atk = Math.round(m.atk * 1.25);
                m.def = Math.round(m.def * 1.2);
                m.expReward *= 2;
                if (m.floor >= 20) {
                    m.affix = rnd(UNIQUE_AFFIXES).id;
                }
            }
            return m;
        }

        function generateWaveMonsterBase(floor, wave) {
            const f = Math.min(100, Math.max(1, floor));
            const totalWaves = getFloorWavesCount(f);
            const w = Math.min(totalWaves, Math.max(1, wave));
            const char = worldState?.player;
            const cfg = getTowerFloorCfg(f);
            const useApex = f === 100 && char && char.apexTrialEnabled && (char.clearedFloors || []).includes(100) && char.level > 100;
            const customLv = cfg && Number(cfg.level) > 0 ? Math.floor(Number(cfg.level)) : f;
            const effectiveLv = useApex ? Math.min(MAX_LEVEL, char.level) : customLv;

            const tier = getWaveTierInfo(f, w);
            // Elemen bervariasi antar gelombang pada lantai yang sama agar strategi elemen hidup
            const element = ELEMENT_ORDER[(f - 1 + Math.floor((w - 1) / 10)) % ELEMENT_ORDER.length];

            const statScale = tier.rankKey === 'boss' ? 1 : (tier.rankKey === 'elite' ? 0.65 : (tier.rankKey === 'soldier' ? 0.42 : 0.30));
            const maxHp = (cfg && Number(cfg.hp) > 0 && !useApex)
                ? Math.max(24, Math.round(Number(cfg.hp) * statScale))
                : Math.max(24, Math.round((34 + effectiveLv * 22 + Math.pow(effectiveLv, 1.28) * 3.5) * tier.hpMult));
            const maxMp = Math.max(25, Math.round((30 + effectiveLv * 11) * (tier.rankKey === 'boss' ? 1.6 : 1.0)));
            const atk = (cfg && Number(cfg.atk) > 0 && !useApex)
                ? Math.max(6, Math.round(Number(cfg.atk) * (tier.rankKey === 'boss' ? 1 : Math.max(0.5, statScale + 0.25))))
                : Math.max(6, Math.round((16 + effectiveLv * 3.2) * tier.atkMult));
            const def = (cfg && Number(cfg.def) > 0 && !useApex)
                ? Math.max(3, Math.round(Number(cfg.def) * (tier.rankKey === 'boss' ? 1 : Math.max(0.45, statScale + 0.2))))
                : Math.max(3, Math.round((4 + effectiveLv * 2.1) * tier.defMult));
            const agi = Math.max(6, Math.round((7 + effectiveLv * 2.1) * tier.agiMult));

            // Nerf EXP: Monster Lv. N menjatuhkan tepat N EXP (Lv. 1 = 1 EXP per monster)
            const expReward = effectiveLv;

            return {
                floor: f,
                wave: w,
                totalWaves,
                rankKey: tier.rankKey,
                rankLabel: tier.rankLabel,
                name: tier.name,
                level: effectiveLv,
                element,
                isBoss: tier.rankKey === 'boss',
                temperamentId: tier.temperament.id,
                temperamentName: tier.temperament.name,
                maxHp,
                hp: maxHp,
                maxMp,
                mp: maxMp,
                atk,
                def,
                agi,
                expReward
            };
        }

        function evaluateMonsterBrain(battle) {
            const m = battle.monster;
            const ai = battle.aiState;
            const char = worldState.player;
            const st = computeStats(char);
            const mHpRatio = m.hp / Math.max(1, m.maxHp);

            if (mHpRatio <= 0.35 && !ai.enraged && (m.rankKey === 'elite' || m.rankKey === 'boss' || m.temperamentId === 'berserker')) {
                ai.enraged = true;
                appendBattleLog(`Mata ${m.name} memerah! Naluri tempur memicu mode AMUK (+25% ATK)!`, 'text-rose-400 font-bold');
            }

            if (ai.chargingHeavy) {
                if (m.mp >= MONSTER_SKILL_COST_HEAVY) {
                    ai.nextIntentType = 'element_burst';
                    ai.nextIntentText = `SIAP MELEPASKAN LEDAKAN ${m.element.toUpperCase()} (${MONSTER_SKILL_COST_HEAVY} MP — menembus pertahanan & memicu debuff)!`;
                    return;
                }
                ai.chargingHeavy = false;
            }

            if (char.exhausted || st.hpRatio <= 0.25) {
                ai.nextIntentType = 'execute';
                ai.nextIntentText = char.exhausted
                    ? `Mencium napasmu terputus (KELELAHAN)! Bersiap menerkam titik buta!`
                    : `Mencium bau darahmu (SEKARAT)! Bersiap melancarkan serangan penghabisan!`;
                return;
            }

            if (ai.consecutiveDefends >= 2 && m.mp >= MONSTER_SKILL_COST_HEAVY && (m.rankKey === 'elite' || m.rankKey === 'boss')) {
                ai.chargingHeavy = true;
                ai.nextIntentType = 'charge';
                ai.nextIntentText = `Membaca kuda-kuda bertahanmu! Sedang menghimpun mana ${m.element} untuk menghancurkan perisaimu!`;
                return;
            }
            const pattern = ai.playerPattern || { attacks: 0, skills: 0, defends: 0 };

            // PERSONALITAS AI: tiap temperamen memiliki prioritas keputusan yang berbeda.
            if (m.temperamentId === 'predator' && st.hpRatio <= 0.55) {
                ai.nextIntentType = 'execute';
                ai.nextIntentText = 'Predator mencium kelemahan dan memilih memburu target yang terluka.';
                return;
            }
            if (m.temperamentId === 'tactician' && (m.rankKey === 'elite' || m.rankKey === 'boss')) {
                if (pattern.skills >= 2 && pattern.skills > pattern.attacks && m.mp >= MONSTER_SKILL_COST_BURST) {
                    ai.nextIntentType = 'element_burst';
                    ai.nextIntentText = `Taktisi membaca spam skill dan menyiapkan interupsi ledakan elemen (${MONSTER_SKILL_COST_BURST} MP).`;
                    return;
                }
                if (pattern.attacks >= 3 && pattern.attacks > pattern.skills && mHpRatio > 0.25 && m.mp >= MONSTER_SKILL_COST_GUARD) {
                    ai.nextIntentType = 'guard_counter';
                    ai.nextIntentText = `Taktisi memetakan serangan berulang dan memadatkan perisai mana (${MONSTER_SKILL_COST_GUARD} MP).`;
                    return;
                }
                if (pattern.defends >= 2 && m.mp >= MONSTER_SKILL_COST_HEAVY) {
                    ai.chargingHeavy = true;
                    ai.nextIntentType = 'charge';
                    ai.nextIntentText = 'Taktisi memancing pertahanan berulang lalu mengisi serangan penghancur.';
                    return;
                }
            }
            if (m.temperamentId === 'guardian' && mHpRatio <= 0.5 && m.mp >= MONSTER_SKILL_COST_GUARD) {
                ai.nextIntentType = 'guard_counter';
                ai.nextIntentText = `Guardian memasang benteng mana saat kondisi tubuhnya mulai kritis (${MONSTER_SKILL_COST_GUARD} MP).`;
                return;
            }

            if ((m.rankKey === 'elite' || m.rankKey === 'boss') && pattern.skills >= 3 && pattern.skills > pattern.attacks && m.mp >= MONSTER_SKILL_COST_BURST) {
                ai.nextIntentType = 'element_burst';
                ai.nextIntentText = `Menganalisis rentetan skill-mu (${pattern.skills} kali)! Mengganggu ritme sihir dengan ${m.element} (${MONSTER_SKILL_COST_BURST} MP).`;
                return;
            }
            if ((m.rankKey === 'elite' || m.rankKey === 'boss') && pattern.attacks >= 4 && pattern.attacks > pattern.skills && mHpRatio > 0.25 && m.mp >= MONSTER_SKILL_COST_GUARD) {
                ai.nextIntentType = 'guard_counter';
                ai.nextIntentText = `Membaca pola serangan fisik berulang. Memadatkan perisai mana (${MONSTER_SKILL_COST_GUARD} MP) untuk meredam tebasan berikutnya.`;
                return;
            }

            if (ai.hitByWeaknessCount >= 2 && mHpRatio < 0.65 && m.mp >= MONSTER_SKILL_COST_GUARD && m.rankKey !== 'common') {
                ai.nextIntentType = 'guard_counter';
                ai.nextIntentText = `Terdesak oleh elemen kelemahannya! Memperkuat pertahanan mana (${MONSTER_SKILL_COST_GUARD} MP, -35% DMG masuk)!`;
                return;
            }

            if (m.mp >= Math.max(MONSTER_SKILL_COST_BURST, Math.round(m.maxMp * 0.70)) && (m.rankKey === 'elite' || m.rankKey === 'boss')) {
                ai.nextIntentType = 'element_burst';
                ai.nextIntentText = `Mana penuh! Mengalirkan energi ${m.element} ke senjatanya (${MONSTER_SKILL_COST_BURST} MP).`;
                return;
            }

            ai.nextIntentType = 'normal';
            if (m.rankKey === 'common') {
                ai.nextIntentText = `Bergerak mengikuti insting dasar gelombang ${m.wave}/${WAVES_PER_FLOOR}.`;
            } else if (m.rankKey === 'soldier') {
                ai.nextIntentText = `Menyerang secara terorganisir bersama barisan ${m.name}.`;
            } else {
                ai.nextIntentText = m.mp < MONSTER_SKILL_COST_GUARD
                    ? `Mana monster menipis — bersiap melakukan serangan fisik biasa.`
                    : `Mengintai celah pertahananmu dan bersiap melancarkan tebasan fisik.`;
            }
        }

        function triggerArenaImpact(text, styleClass, shakeMonster = false) {
            const frame = document.getElementById('dungeon-frame');
            frame.classList.remove('arena-shake');
            void frame.offsetWidth;
            frame.classList.add('arena-shake');

            if (shakeMonster) {
                const mCard = document.getElementById('bt-monster-card');
                mCard.classList.remove('stat-flash-red');
                void mCard.offsetWidth;
                mCard.classList.add('stat-flash-red');
            }

            const layer = document.getElementById('bt-float-layer');
            const badge = document.createElement('div');
            badge.className = `px-3.5 py-1.5 rounded-lg font-mono text-xs font-extrabold shadow-xl border backdrop-blur-md float-dmg-anim ${styleClass}`;
            badge.textContent = text;
            layer.innerHTML = '';
            layer.appendChild(badge);
            setTimeout(() => {
                if (badge.parentNode) badge.remove();
            }, 1400);
        }

        function toggleApexTrial() {
            const char = worldState.player;
            if (!(char.clearedFloors || []).includes(100)) return;
            char.apexTrialEnabled = !char.apexTrialEnabled;
            saveState();
            previewFloor(selectedFloor);
        }

        function renderDungeonView() {
            const char = worldState.player;
            const st = computeStats(char);
            const towerProfiles = (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.getAllTowerProfiles)
                ? ALTA_ECOSYSTEM.getAllTowerProfiles().filter(t => t && t.open !== false)
                : [];
            const activeT = (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.getActiveTowerConfig)
                ? ALTA_ECOSYSTEM.getActiveTowerConfig(selectedTowerId)
                : null;
            if (activeT) selectedTowerId = activeT.id;
            const maxFloors = Math.min(100, Math.max(1, (activeT && parseInt(activeT.maxFloors, 10)) || 100));
            const selBox = document.getElementById('dg-tower-selector-box');
            const selList = document.getElementById('dg-tower-selector-list');
            const selModeBadge = document.getElementById('dg-tower-mode-badge');
            if (selBox && selList) {
                if (towerProfiles.length > 1) {
                    selBox.classList.remove('hidden');
                    if (selModeBadge && activeT) selModeBadge.textContent = `Auto-Stop HP <${activeT.autoAttackMinHpPct || 35}%`;
                    selList.innerHTML = towerProfiles.map(tp => {
                        const isCur = activeT && tp.id === activeT.id;
                        return `<button type="button" onclick="selectTowerProfile('${escapeHtml(tp.id)}')" class="filter-btn ${isCur ? 'active' : ''}">${escapeHtml(tp.name || tp.id)} (${tp.maxFloors || 100} Lt)</button>`;
                    }).join('');
                } else {
                    selBox.classList.add('hidden');
                }
            }
            const unlocked = Math.min(maxFloors, Math.max(1, char.unlockedFloor || 1));
            selectedFloor = Math.min(maxFloors, Math.max(1, selectedFloor || unlocked));

            const headerBadge = document.getElementById('dg-header-badge');
            if (st.isDungeonSealed) {
                headerBadge.textContent = '🔒 TERSEGEL';
                headerBadge.className = 'font-mono text-[10px] px-2 py-0.5 rounded bg-rose-950 border border-rose-500 text-rose-200 animate-pulse';
            } else {
                headerBadge.textContent = `LT. ${unlocked}/${maxFloors}`;
                headerBadge.className = 'font-mono text-[10px] px-2 py-0.5 rounded bg-cyan-950 border border-cyan-500/40 text-cyan-300';
            }

            if (worldState.activeBattle && !worldState.activeBattle.finished) {
                document.getElementById('dungeon-lobby').classList.add('hidden');
                document.getElementById('dungeon-arena').classList.remove('hidden');
                document.getElementById('bt-actions').classList.remove('hidden');
                document.getElementById('bt-post-actions').classList.add('hidden');
                restoreBattleArenaHeaders();
                syncBattleVitalsUI();
            } else {
                stopAutoWave();
                worldState.activeBattle = null;
                document.getElementById('dungeon-lobby').classList.remove('hidden');
                document.getElementById('dungeon-arena').classList.add('hidden');
                previewFloor(selectedFloor);
            }
        }

        let lastFloorPreviewKey = '';
        function previewFloor(val) {
            const char = worldState.player;
            const st = computeStats(char);
            const unlocked = computeSequentialUnlockedFloor(char.clearedFloors);
            char.unlockedFloor = unlocked;
            const f = Math.min(100, Math.max(1, parseInt(val, 10) || 1));
            selectedFloor = f;

            setText('dg-unlocked-text', `Lantai ${unlocked} / 100`);
            const floorInp = document.getElementById('dg-floor-input');
            if (document.activeElement !== floorInp) floorInp.value = f;

            // Tampilkan opsi Ujian Puncak Lv. 101-120 jika Lantai 100 sudah selesai dan sedang memilih Lantai 100
            const apexBox = document.getElementById('dg-apex-toggle-box');
            const apexBtn = document.getElementById('btn-toggle-apex');
            if ((char.clearedFloors || []).includes(100) && f === 100) {
                apexBox.classList.remove('hidden');
                setText('btn-toggle-apex', char.apexTrialEnabled ? 'AKTIF (LV. 101–120)' : 'NONAKTIF');
                apexBtn.className = char.apexTrialEnabled
                    ? 'px-2.5 py-1.5 rounded text-[11px] font-bold bg-amber-500/25 border border-amber-400 text-amber-200 shrink-0'
                    : 'sys-btn px-2.5 py-1.5 rounded text-[11px] shrink-0';
            } else {
                apexBox.classList.add('hidden');
            }

            const lobbySealAlert = document.getElementById('dg-lobby-seal-alert');
            if (st.isDungeonSealed) {
                lobbySealAlert.classList.remove('hidden');
                setText('dg-lobby-seal-detail', `HP saat ini ${char.hp}/${st.maxHp} (${Math.round(st.hpRatio * 100)}%). Butuh +${st.hpNeededToUnseal} HP lagi agar mencapai 35%.`);
                setText('dg-lobby-seal-eta', `Estimasi buka segel (+${st.hpPer35Sec} HP/35s): ~${formatDurationShort(st.secondsToUnseal)}`);
            } else {
                lobbySealAlert.classList.add('hidden');
            }

            const isFloorLocked = f > unlocked;
            const isFloorCleared = (char.clearedFloors || []).includes(f);
            const totalWaves = getFloorWavesCount(f);
            const savedWave = Math.min(totalWaves, Math.max(1, (char.floorWaves && char.floorWaves[f]) || 1));
            const anomaly = getFloorAnomaly(f);
            const vaultObj = typeof ALTA_ECOSYSTEM !== 'undefined' ? ALTA_ECOSYSTEM.getVault() : null;
            const floorCfg = getTowerFloorCfg(f);
            const reqFloorRank = floorCfg && floorCfg.requiredRank ? String(floorCfg.requiredRank).toUpperCase() : '';
            const rankGateOk = typeof ALTA_ECOSYSTEM !== 'undefined'
                ? ALTA_ECOSYSTEM.meetsRankGate(reqFloorRank, char.rankTier || 'F', 'tower')
                : true;
            const poolGold = vaultObj ? Math.max(0, Math.floor(Number(vaultObj.towerPoolGold) || 0)) : 0;
            const autoMinHp = getTowerAutoMinHpPct(f);
            const previewKey = `${selectedTowerId}|${f}|${unlocked}|${savedWave}|${totalWaves}|${isFloorCleared}|${Boolean(char.apexTrialEnabled)}|${anomaly ? anomaly.id : 'none'}|${worldState.seasonKey || ''}|${char.rankTier || 'F'}|${reqFloorRank}|${poolGold}|${(floorCfg && floorCfg.customName) || ''}|${(floorCfg && floorCfg.terrainOverride) || ''}|${autoMinHp}`;
            if (typeof ALTA_SFX !== 'undefined') {
                ALTA_SFX.stopAmbient();
            }
            if (previewKey !== lastFloorPreviewKey) {
                lastFloorPreviewKey = previewKey;
                const roster = getFloorRoster(f);
                const sampleMonster = generateWaveMonster(f, savedWave);
                const anomalyHtml = anomaly
                    ? `<div class="v13-anomaly-box">${escapeHtml(anomaly.icon)} <strong>ANOMALI MEDAN BULANAN: ${escapeHtml(anomaly.name)}</strong> — ${escapeHtml(anomaly.desc)}</div>`
                    : '';
                const customTitle = floorCfg && floorCfg.customName ? ` — ${escapeHtml(floorCfg.customName)}` : '';
                const rankBadgeHtml = reqFloorRank
                    ? `<span class="text-[10px] font-bold px-2 py-0.5 rounded ${rankGateOk ? 'bg-slate-900 text-amber-300 border border-amber-500/40' : 'bg-rose-950 text-rose-200 border border-rose-500/70'}">${rankGateOk ? '🏅 MIN ' : '🔒 BUTUH '}RANK ${escapeHtml(reqFloorRank)}</span>`
                    : '';
                const baseGoldPreview = floorCfg && Number(floorCfg.rewardGold) >= 0
                    ? Math.floor(Number(floorCfg.rewardGold))
                    : Math.round((50 + f * 25) * (isFloorCleared ? 0.5 : 1));
                const poolNote = poolGold > 0
                    ? `Hadiah Menara: 🪙 ${Math.min(poolGold, baseGoldPreview)} Gold (Kas Menara: ${formatNumber(poolGold)})`
                    : `Kas Menara kosong (0 Gold — tetap dapat EXP & ⭐ Bintang)`;
                const commonEnd = totalWaves <= 1 ? 0 : Math.max(1, Math.round(totalWaves * 0.48));
                const soldierEnd = totalWaves <= 2 ? commonEnd : Math.max(commonEnd + 1, Math.round(totalWaves * 0.85));
                const eliteEnd = totalWaves <= 3 ? soldierEnd : Math.max(soldierEnd, totalWaves - 1);
                const commonCnt = commonEnd;
                const soldierCnt = Math.max(0, soldierEnd - commonEnd);
                const eliteCnt = Math.max(0, eliteEnd - soldierEnd);
                const modNotes = [];
                if (floorCfg && Number(floorCfg.hpRegenModPct)) modNotes.push(`HP Regen ${floorCfg.hpRegenModPct > 0 ? '+' : ''}${floorCfg.hpRegenModPct}%`);
                if (floorCfg && Number(floorCfg.mpRegenModPct)) modNotes.push(`MP Regen ${floorCfg.mpRegenModPct > 0 ? '+' : ''}${floorCfg.mpRegenModPct}%`);
                if (autoMinHp !== 35) modNotes.push(`Auto-Stop HP <${autoMinHp}%`);
                if (floorCfg && floorCfg.bonusDropItemId) modNotes.push(`Drop Bonus: ${floorCfg.bonusDropItemId}`);
                if (floorCfg && Number(floorCfg.bonusTicketAmount) > 0) modNotes.push(`+${floorCfg.bonusTicketAmount} Tiket`);

                setHtmlIfChanged(document.getElementById('dg-monster-preview'), `
                <div class="flex flex-wrap items-center justify-between border-b border-slate-800 pb-2 gap-2">
                    <div class="flex flex-wrap items-center gap-2">
                        <span class="text-sm font-bold text-white">MENARA LANTAI ${f}${customTitle}</span>
                        ${isFloorCleared
                            ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-500/50">✓ SELESAI</span>'
                            : isFloorLocked
                                ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500/50">🔒 TERKUNCI</span>'
                                : '<span class="text-[10px] font-bold px-2 py-0.5 rounded bg-cyan-950 text-cyan-300 border border-cyan-500/50">AKTIF</span>'}
                        ${rankBadgeHtml}
                    </div>
                    <span class="text-[11px] text-amber-300 font-bold">Total: ${totalWaves} Monster • ✦${getUniqueCount(f)} Unik</span>
                </div>
                <div class="text-[10px] ${poolGold > 0 ? 'text-emerald-300' : 'text-amber-300'} font-bold">${escapeHtml(poolNote)}</div>
                ${modNotes.length ? `<div class="text-[10px] text-cyan-200 bg-cyan-950/35 border border-cyan-500/35 rounded px-2 py-1">⚙️ Aturan Lantai: ${escapeHtml(modNotes.join(' • '))}</div>` : ''}
                ${anomalyHtml}

                <!-- SUSUNAN MONSTER DI LANTAI INI -->
                <div class="space-y-1.5 text-[11px]">
                    <div class="text-slate-400">Penghuni Lantai ${f} (Lv. ${sampleMonster.level} • ${sampleMonster.expReward} EXP/ekor):</div>
                    <div class="grid grid-cols-2 gap-1.5">
                        <div class="bg-slate-950/90 border border-slate-800 rounded px-2.5 py-1.5 flex justify-between">
                            <span class="text-slate-300 truncate">${escapeHtml(roster.common)}</span>
                            <span class="text-slate-400 font-bold shrink-0">×${commonCnt}</span>
                        </div>
                        <div class="bg-slate-950/90 border border-slate-800 rounded px-2.5 py-1.5 flex justify-between">
                            <span class="text-cyan-200 truncate">${escapeHtml(roster.soldier)}</span>
                            <span class="text-cyan-400 font-bold shrink-0">×${soldierCnt}</span>
                        </div>
                        <div class="bg-slate-950/90 border border-purple-500/35 rounded px-2.5 py-1.5 flex justify-between">
                            <span class="text-purple-200 truncate">${escapeHtml(roster.elite)}</span>
                            <span class="text-purple-300 font-bold shrink-0">×${eliteCnt}</span>
                        </div>
                        <div class="bg-slate-950/90 border border-amber-500/45 rounded px-2.5 py-1.5 flex justify-between">
                            <span class="text-amber-300 font-bold truncate">${escapeHtml(roster.boss)}</span>
                            <span class="text-amber-300 font-bold shrink-0">×1</span>
                        </div>
                    </div>
                </div>

                <div class="pt-1.5 border-t border-slate-800/80 flex items-center justify-between text-[11px]">
                    <span class="text-slate-400">Checkpoint Gelombang:</span>
                    <span class="text-cyan-300 font-bold">Gelombang ${savedWave} / ${totalWaves} (${escapeHtml(sampleMonster.name)})</span>
                </div>
            `);
            }

            const enterBtn = document.getElementById('btn-enter-floor');
            const restartBtn = document.getElementById('btn-restart-floor');

            if (st.isDungeonSealed) {
                enterBtn.disabled = true;
                enterBtn.textContent = `🔒 DISEGEL SEMENTARA (BUTUH +${st.hpNeededToUnseal} HP LAGI)`;
                restartBtn.classList.add('hidden');
            } else if (isFloorLocked) {
                enterBtn.disabled = true;
                enterBtn.textContent = `🔒 TERKUNCI — SELESAIKAN LANTAI ${unlocked} DULU`;
                restartBtn.classList.add('hidden');
            } else if (!rankGateOk) {
                enterBtn.disabled = true;
                enterBtn.textContent = `🔒 BUTUH RANK ${reqFloorRank} UNTUK LANTAI ${f}`;
                restartBtn.classList.add('hidden');
            } else {
                enterBtn.disabled = false;
                enterBtn.textContent = savedWave > 1
                    ? `LANJUT LANTAI ${f} (GELOMBANG ${savedWave}/${totalWaves})`
                    : `MASUK LANTAI ${f} (GELOMBANG 1/${totalWaves})`;
                restartBtn.classList.toggle('hidden', savedWave <= 1);
            }
        }

        function stepFloor(delta) {
            const unlocked = computeSequentialUnlockedFloor(worldState.player.clearedFloors);
            previewFloor(Math.min(unlocked, Math.max(1, selectedFloor + delta)));
        }

        function jumpHighestFloor() {
            previewFloor(computeSequentialUnlockedFloor(worldState.player.clearedFloors));
        }

        function restoreBattleArenaHeaders() {
            const b = worldState.activeBattle;
            if (!b) return;
            const char = worldState.player;
            const m = b.monster;
            const totalWaves = b.totalWaves || getFloorWavesCount(b.floor);

            setText('bt-floor-badge', `LANTAI ${b.floor}`);
            setText('bt-wave-badge', `GELOMBANG ${b.wave} / ${totalWaves}`);
            setText('bt-wave-rank-tag', m.rankLabel || 'UMUM');
            document.getElementById('bt-wave-progress-bar').style.width = `${Math.round((b.wave / totalWaves) * 100)}%`;

            const rankTagEl = document.getElementById('bt-wave-rank-tag');
            if (m.rankKey === 'boss') {
                rankTagEl.className = 'text-[10px] font-bold px-2 py-0.5 rounded bg-amber-950 border border-amber-400 text-amber-200';
            } else if (m.rankKey === 'elite') {
                rankTagEl.className = 'text-[10px] font-bold px-2 py-0.5 rounded bg-purple-950 border border-purple-400 text-purple-200';
            } else if (m.rankKey === 'soldier') {
                rankTagEl.className = 'text-[10px] font-bold px-2 py-0.5 rounded bg-cyan-950 border border-cyan-500/50 text-cyan-200';
            } else {
                rankTagEl.className = 'text-[10px] font-bold px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300';
            }

            setText('bt-enemy-name', m.name);
            setText('bt-enemy-exp-tag', `+${m.expReward} EXP`);
            setText('bt-enemy-el', m.element);
            setText('bt-enemy-lv', `Lv. ${m.level} • ATK ${m.atk} / DEF ${m.def} / AGI ${m.agi}`);
            setText('bt-ai-temperament', m.temperamentName || 'Predator Agresif');

            const affixEl = document.getElementById('bt-enemy-affix');
            const affixDescEl = document.getElementById('bt-enemy-affix-desc');
            const affixData = m.affix ? UNIQUE_AFFIXES.find(x => x.id === m.affix) : null;
            if (affixEl && affixDescEl) {
                if (affixData) {
                    affixEl.textContent = `AFIKS: ${affixData.name.toUpperCase()}`;
                    affixEl.classList.remove('hidden');
                    affixDescEl.textContent = `✦ ${affixData.name}: ${affixData.desc}`;
                    affixDescEl.classList.remove('hidden');
                } else {
                    affixEl.classList.add('hidden');
                    affixDescEl.classList.add('hidden');
                }
            }

            const match = getElementMultiplier(getAtkEl(char), m.element, true);
            const matchEl = document.getElementById('bt-el-match');
            matchEl.textContent = match.label;
            matchEl.className = match.mult > 1
                ? 'font-bold text-emerald-300'
                : match.mult < 1
                    ? 'font-bold text-rose-300'
                    : 'font-bold text-cyan-300';

            const logBox = document.getElementById('bt-log');
            logBox.innerHTML = (b.battleLogs || []).map(item =>
                `<div class="${item.tone}">> ${escapeHtml(item.text)}</div>`
            ).join('');
            logBox.scrollTop = logBox.scrollHeight;
        }

        function getSkillCdRemainingMs(b, skillId, nowMs = Date.now()) {
            if (!b || !b.skillCds) return 0;
            const entry = b.skillCds[skillId];
            if (!entry) return 0;
            if (typeof entry === 'number') return Math.max(0, entry);
            const elapsed = Math.max(0, nowMs - (entry.lastAt || nowMs));
            return Math.max(0, Math.round((entry.remMs || 0) - elapsed));
        }

        function setSkillCd(b, sk, st, nowMs = Date.now()) {
            if (!b || !sk || !sk.cdSec || sk.cdSec <= 0) return;
            if (!b.skillCds) b.skillCds = {};
            const cdr = Math.min(0.65, (st && st.cdrPct) || 0);
            const durMs = Math.max(500, Math.round(sk.cdSec * (1 - cdr) * 1000));
            b.skillCds[sk.id] = { remMs: durMs, lastAt: nowMs };
        }

        function tickBattleSkillCdsOnTurn(b, stepMs = 1000, nowMs = Date.now()) {
            if (!b || !b.skillCds) return;
            Object.keys(b.skillCds).forEach(k => {
                const entry = b.skillCds[k];
                if (!entry) { delete b.skillCds[k]; return; }
                const elapsed = Math.max(stepMs, nowMs - (entry.lastAt || nowMs));
                const nextRem = Math.round((entry.remMs || 0) - elapsed);
                if (nextRem <= 0) {
                    delete b.skillCds[k];
                } else {
                    b.skillCds[k] = { remMs: nextRem, lastAt: nowMs };
                }
            });
        }

        function finishBattleTurnCounters(b) {
            if (!b) return;
            if (b.enemyDebuffs) {
                if (b.enemyDebuffs.retakTurns > 0) b.enemyDebuffs.retakTurns -= 1;
                if (b.enemyDebuffs.burnTurns > 0) b.enemyDebuffs.burnTurns -= 1;
                if (b.enemyDebuffs.poisonTurns > 0) b.enemyDebuffs.poisonTurns -= 1;
                if (b.enemyDebuffs.slowTurns > 0) b.enemyDebuffs.slowTurns -= 1;
                if (b.enemyDebuffs.defBreakTurns > 0) b.enemyDebuffs.defBreakTurns -= 1;
            }
            if (b.jobCd > 0) b.jobCd -= 1;
            if (b.shieldTurns > 0) {
                b.shieldTurns -= 1;
                if (b.shieldTurns <= 0) b.shieldHp = 0;
            }
            if (b.invulnTurns > 0) b.invulnTurns -= 1;
            if (Array.isArray(b.combatBuffs) && b.combatBuffs.length > 0) {
                b.combatBuffs.forEach(cb => { if (cb.turns > 0) cb.turns -= 1; });
                b.combatBuffs = b.combatBuffs.filter(cb => cb.turns > 0);
            }
            tickBattleSkillCdsOnTurn(b, 1000);
        }

        function startDungeonBattle(restartFromWaveOne = false) {
            const char = worldState.player;
            const st = computeStats(char);
            const unlocked = computeSequentialUnlockedFloor(char.clearedFloors);
            char.unlockedFloor = unlocked;

            if (worldState.cheatFlagged && typeof ALTA_ECOSYSTEM !== 'undefined') {
                ALTA_ECOSYSTEM.triggerAntiCheatLock('Akun terkunci Anti-Cheat.');
                return;
            }
            if (Number(worldState.suspendedUntil || 0) > Date.now()) {
                const untilTxt = (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.formatWitaDateTime)
                    ? ALTA_ECOSYSTEM.formatWitaDateTime(worldState.suspendedUntil)
                    : new Date(worldState.suspendedUntil).toLocaleString();
                showToast(`⛔ Akun sedang ditangguhkan sementara hingga ${untilTxt}.`, true);
                return;
            }
            if (st.isDungeonSealed) {
                showToast(`MENARA DISEGEL! Pulihkan HP hingga 35% (+${st.hpNeededToUnseal} HP).`, true);
                return;
            }
            if (selectedFloor > unlocked) {
                showToast(`Lantai ${selectedFloor} masih terkunci! Selesaikan Lantai ${unlocked} terlebih dahulu.`, true);
                return;
            }
            const floorCfg = getTowerFloorCfg(selectedFloor);
            const reqFloorRank = floorCfg && floorCfg.requiredRank ? String(floorCfg.requiredRank).toUpperCase() : '';
            if (reqFloorRank && typeof ALTA_ECOSYSTEM !== 'undefined' && !ALTA_ECOSYSTEM.meetsRankGate(reqFloorRank, char.rankTier || 'F', 'tower')) {
                showToast(`Lantai ${selectedFloor} membutuhkan minimal Rank ${reqFloorRank}!`, true);
                return;
            }

            if (!char.floorWaves) char.floorWaves = {};
            const totalWaves = getFloorWavesCount(selectedFloor);
            const startWave = restartFromWaveOne
                ? 1
                : Math.min(totalWaves, Math.max(1, char.floorWaves[selectedFloor] || 1));
            char.floorWaves[selectedFloor] = startWave;
            char.highestFloor = Math.max(char.highestFloor || 1, selectedFloor);

            const monster = generateWaveMonster(selectedFloor, startWave);
            worldState.activeBattle = {
                towerId: selectedTowerId || 'main',
                floor: selectedFloor,
                wave: startWave,
                totalWaves,
                monster,
                defending: false,
                finished: false,
                rescueUsed: false,
                ironWillUsed: false,
                artifactReviveUsed: false,
                hitStreak: 0,
                shieldHp: 0,
                shieldTurns: 0,
                invulnTurns: 0,
                skillCds: {},
                combatBuffs: [],
                autoPotionUsedThisTurn: false,
                jobCd: 0,
                enemyDebuffs: null,
                aiState: {
                    consecutiveDefends: 0,
                    hitByWeaknessCount: 0,
                    playerPattern: { attacks: 0, skills: 0, defends: 0, lastAction: 'none' },
                    enraged: false,
                    chargingHeavy: false,
                    nextIntentType: 'normal',
                    nextIntentText: 'Mengamati celah pertahananmu...'
                },
                battleLogs: []
            };

            evaluateMonsterBrain(worldState.activeBattle);

            const floatL = document.getElementById('bt-float-layer');
            if (floatL) floatL.innerHTML = '';
            const dgLobby = document.getElementById('dungeon-lobby');
            const dgArena = document.getElementById('dungeon-arena');
            const btAct = document.getElementById('bt-actions');
            const btPost = document.getElementById('bt-post-actions');
            if (dgLobby) dgLobby.classList.add('hidden');
            if (dgArena) dgArena.classList.remove('hidden');
            if (btAct) btAct.classList.remove('hidden');
            if (btPost) btPost.classList.add('hidden');
            if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
                window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
            }

            restoreBattleArenaHeaders();
            appendBattleLog(`Memasuki Menara Lantai ${selectedFloor} [Gelombang ${startWave}/${totalWaves}]. ${monster.name} (Lv. ${monster.level} • ${monster.element}) menghadang!`);
            addLog(`${char.name} memasuki Menara Lantai ${selectedFloor} (Gelombang ${startWave}/${totalWaves}: ${monster.name}).`, 'combat');

            // ALTA v13.0: Auto-Checkpoint strategis pra-Boss (Gelombang terakhir) & Ujian Puncak
            const curCp = worldState.checkpoint;
            if (startWave === totalWaves && (!curCp || curCp.floor !== selectedFloor || curCp.wave !== totalWaves || curCp.reason !== 'Pra-Boss')) {
                createStrategicCheckpoint('Pra-Boss');
            } else if (char.apexTrialEnabled && selectedFloor === 100 && (!curCp || curCp.floor !== 100 || curCp.reason !== 'Ujian Puncak')) {
                createStrategicCheckpoint('Ujian Puncak');
            }

            if (typeof ALTA_SFX !== 'undefined') {
                ALTA_SFX.stopAmbient();
                ALTA_SFX.playCombat('slash');
            }
            saveState();
            syncBattleVitalsUI();
        }

        function syncBattleVitalsUI(flashStatKeys = []) {
            const b = worldState.activeBattle;
            if (!b) return;
            const char = worldState.player;
            const st = computeStats(char);
            const m = b.monster;
            const ai = b.aiState;

            const prevEnemyHp = Number(m._lastRenderedHp);
            const prevPlayerHp = Number(char._lastRenderedHp);
            if (Number.isFinite(prevEnemyHp) && m.hp < prevEnemyHp && window.ALTA_3D && typeof window.ALTA_3D.triggerHit === 'function') {
                window.ALTA_3D.triggerHit('enemy');
            }
            if (Number.isFinite(prevPlayerHp) && char.hp < prevPlayerHp && window.ALTA_3D && typeof window.ALTA_3D.triggerHit === 'function') {
                window.ALTA_3D.triggerHit('player');
            }
            m._lastRenderedHp = m.hp;
            char._lastRenderedHp = char.hp;

            setText('bt-enemy-hp-text', `${m.hp} / ${m.maxHp}`);
            document.getElementById('bt-enemy-hp-bar').style.width = Math.max(0, (m.hp / m.maxHp) * 100) + '%';
            setText('bt-enemy-mp-text', `${m.mp}/${m.maxMp}`);
            document.getElementById('bt-enemy-mp-bar').style.width = Math.max(0, (m.mp / Math.max(1, m.maxMp)) * 100) + '%';
            document.getElementById('bt-enemy-enraged').classList.toggle('hidden', !ai.enraged);
            try { if (window.ALTA_3D && typeof window.ALTA_3D.syncMount === 'function') window.ALTA_3D.syncMount(); } catch (_) {}

            const initEl = document.getElementById('bt-ai-initiative');
            if (st.effective.agi >= m.agi + 4) {
                initEl.textContent = `Inisiatif: Unggul (AGI ${st.effective.agi} vs ${m.agi})`;
                initEl.className = 'text-emerald-300';
            } else if (m.agi >= st.effective.agi + 4) {
                initEl.textContent = `Inisiatif: Tertekan (AGI ${st.effective.agi} vs ${m.agi})`;
                initEl.className = 'text-rose-300';
            } else {
                initEl.textContent = `Inisiatif: Seimbang (AGI ${st.effective.agi} vs ${m.agi})`;
                initEl.className = 'text-cyan-300';
            }
            setText('bt-ai-intent', ai.nextIntentText);

            setText('bt-player-name', `${char.name} (${char.job} • Lv. ${char.level})`);
            setText('bt-player-hp-label', `HP (+${st.hpPer35Sec}/35s)`);
            setText('bt-player-hp-text', `${char.hp}/${st.maxHp}`);
            const btHpBar = document.getElementById('bt-player-hp-bar');
            const btHpW = Math.max(0, (char.hp / st.maxHp) * 100) + '%';
            if (btHpBar.style.width !== btHpW) btHpBar.style.width = btHpW;
            setText('bt-player-mp-text-label', `MP (+${st.mpPerSec.toFixed(2)}/s)`);
            setText('bt-player-mp-text', `${formatMpVal(char.mp)}/${st.maxMp}`);
            const btMpBar = document.getElementById('bt-player-mp-bar');
            const btMpW = Math.max(0, (char.mp / st.maxMp) * 100) + '%';
            if (btMpBar.style.width !== btMpW) btMpBar.style.width = btMpW;

            const pStatus = document.getElementById('bt-player-status');
            if (char.exhausted) {
                setText('bt-player-status', 'KELELAHAN');
                pStatus.className = 'text-[10px] px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500 animate-pulse shrink-0';
            } else if (st.vitalZone === 'critical') {
                setText('bt-player-status', 'SEKARAT');
                pStatus.className = 'text-[10px] px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500 animate-pulse shrink-0';
            } else if (st.vitalZone === 'low') {
                setText('bt-player-status', 'VITALITAS RENDAH');
                pStatus.className = 'text-[10px] px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500 shrink-0';
            } else {
                setText('bt-player-status', st.woundLabel);
                pStatus.className = 'text-[10px] px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-500/40 shrink-0';
            }

            const liveStatsBox = document.getElementById('bt-live-stats');
            setHtmlIfChanged(liveStatsBox, STAT_KEYS.map(k => {
                const val = st.effective[k];
                const delta = st.deltas[k];
                const flash = flashStatKeys.includes(k) ? 'stat-flash-red' : '';
                const dTxt = delta < 0 ? `<span class="text-rose-400">(${delta})</span>` : delta > 0 ? `<span class="text-emerald-400">(+${delta})</span>` : '';
                const cTxt = delta < 0 ? 'text-rose-400 font-bold' : 'text-white font-bold';
                return `<div class="bg-slate-950/90 border ${delta < 0 ? 'border-rose-500/60' : 'border-slate-800'} rounded px-1.5 py-0.5 flex justify-between ${flash}"><span class="text-slate-400">${k.toUpperCase()}</span><span class="${cTxt}">${val}${dTxt}</span></div>`;
            }).join(''));

            const btDebuffBox = document.getElementById('bt-live-debuffs');
            if (char.debuffs && char.debuffs.length > 0) {
                btDebuffBox.classList.remove('hidden');
                setHtmlIfChanged(btDebuffBox, char.debuffs.map(d =>
                    `<span class="px-1.5 py-0.5 rounded bg-rose-950 border border-rose-500/60 text-rose-200">${escapeHtml(d.name)} (${d.turns}t) • ${escapeHtml(d.desc)}</span>`
                ).join(''));
            } else {
                btDebuffBox.classList.add('hidden');
                setHtmlIfChanged(btDebuffBox, '');
            }

            syncBattleLiveBuffBoxOnly();

            setText('bt-potion-hp-n', char.potions.hp || 0);
            setText('bt-potion-mp-n', char.potions.mp || 0);
            setText('bt-potion-elixir-n', char.potions.elixir || 0);
            if (typeof ALTA_KV_CATALOG !== 'undefined') ALTA_KV_CATALOG.syncPotionButtonsUI();
            syncAutoTacticButtonsUI();
            const jb = document.getElementById('btn-job-skill'), js = jobSkill(char);
            if (js) {
                const cd = b.jobCd || 0, cost = skillMpCost(char, js.mp);
                jb.classList.remove('hidden');
                setText('btn-job-skill', cd > 0 ? `★ ${js.name} (CD: ${cd} Giliran)` : `★ ${js.name} (${cost} MP)`);
                jb.disabled = cd > 0 || char.exhausted || char.mp < cost;
            } else jb.classList.add('hidden');
            const terr = getTerrain(b.floor);
            const tNote = { normal: 'tanpa penalti', hampa: 'MP regen -50%, biaya MP skill +20%', distorsi: 'musuh +25% DEF vs serangan netral', abyss: 'ATK/INT/DEF -15%' }[terr];
            const ed = b.enemyDebuffs || {};
            const burnTag = ed.burnTurns > 0 ? ' • 🔥 Terbakar' : '';
            const poisonTag = ed.poisonTurns > 0 ? ' • ☠️ Racun' : '';
            const slowTag = ed.slowTurns > 0 ? ' • ❄️ Melambat' : '';
            const stunTag = ed.stunTurns > 0 ? ' • ⚡ Pingsan' : '';
            const defBreakTag = (ed.defBreakTurns > 0 && ed.defBreakPct > 0) ? ` • 🛡️ DEF -${Math.round(ed.defBreakPct * 100)}%` : '';
            setText('bt-terrain-row', `Medan: ${TERRAIN_NAMES[terr]} (${tNote})${char.o2Turns > 0 ? ` • 🫧 Oksigen ${char.o2Turns}` : ''}${char.coat ? ` • Pelapis ${char.coat.el} ${char.coat.turns}` : ''}${ed.retakTurns > 0 ? ' • Retak Elemen' : ''}${burnTag}${poisonTag}${slowTag}${stunTag}${defBreakTag}`);

            // ALTA v13.0: Banner Overdrive & Anomali Medan di Arena
            const odBanner = document.getElementById('bt-overdrive-banner');
            if (odBanner) {
                odBanner.classList.toggle('hidden', !st.overdriveActive);
                setText('bt-overdrive-streak', `STREAK ${st.overdriveStreak} WAVE`);
            }
            const anomBox = document.getElementById('bt-v13-anomaly-box');
            if (anomBox) {
                if (st.activeAnomaly) {
                    anomBox.classList.remove('hidden');
                    setHtmlIfChanged(anomBox, `${escapeHtml(st.activeAnomaly.icon)} <strong>ANOMALI LANTAI ${b.floor}: ${escapeHtml(st.activeAnomaly.name)}</strong> — ${escapeHtml(st.activeAnomaly.desc)}`);
                } else {
                    anomBox.classList.add('hidden');
                    setHtmlIfChanged(anomBox, '');
                }
            }

            const skContainer = document.getElementById('bt-skill-buttons');
            const activeSkills = (char.skills || []).filter(s => s.type === 'Aktif');
            const atkEl = getAtkEl(char);
            const elMatch = getElementMultiplier(atkEl, m.element, true);
            const guardMult = ai.nextIntentType === 'guard_counter' ? 0.65 : 1.0;

            setHtmlIfChanged(skContainer, activeSkills.map(sk => {
                const mpCost = skillMpCost(char, sk.mp, sk.effectKind);
                const cdRemMs = getSkillCdRemainingMs(b, sk.id);
                const onCd = cdRemMs > 0;
                const disabled = b.finished || onCd || char.exhausted || char.mp < mpCost;
                const tierTag = sk.tier === 'Ultimate Skill' ? 'ULTIMATE' : sk.tier === 'Unique Skill' ? 'UNIQUE' : (sk.tier || 'SKILL').toUpperCase();
                const tierCfg = TIER_MP_RANGES[sk.tier] || TIER_MP_RANGES['Skill'];
                const spec = sk.spec || null;
                const skEl = getSkillElement(sk, char);

                let estInfo = '';
                if (sk.skillKind === 'Buff' || sk.effectKind === 'buff') {
                    estInfo = escapeHtml(sk.desc || 'Buff Pertempuran');
                } else if (sk.effectKind === 'heal') {
                    const estHeal = spec && spec.healPct
                        ? calcEffectiveHeal(char, Math.max(10, Math.round(st.maxHp * spec.healPct)))
                        : calcEffectiveHeal(char, Math.max(15, Math.round((st.effective.int * 2.2 + st.effective.vit) * tierCfg.mult)));
                    estInfo = `Pulih ~${estHeal} HP${spec && spec.invulnTurns ? ' + Kebal' : ''}${spec && spec.hotPct ? ' + Regen' : ''}`;
                } else if (spec) {
                    const offStat = Math.max(st.effective.atk, st.effective.int);
                    const hits = Math.max(1, spec.hits || 1);
                    const isPhysPrimary = st.effective.atk >= st.effective.int;
                    const ironMult = (m.affix === 'iron_skin' && isPhysPrimary) ? 0.80 : 1.0;
                    const activeAtkMult = (spec.executeThreshold && m.maxHp > 0 && (m.hp / m.maxHp) < spec.executeThreshold)
                        ? (spec.executeAtkMult || spec.atkMult || 1.3)
                        : (spec.atkMult || 1.3);
                    const effGuard = spec.unavoidable ? 1.0 : guardMult;
                    const buffMult = getPlayerDamageMultipliers(char, b, m, st, { isSkill: true });
                    const perHit = Math.max(1, Math.round(Math.max(5, (offStat * activeAtkMult) - (effEnemyDef(b, m, elMatch.mult, { stats: st, extraDefPenPct: spec.defPenPct || 0 }) * 0.45)) * elMatch.mult * effGuard * jobDmgMult(char, m, { stats: st, isPhysical: isPhysPrimary }) * ironMult * buffMult));
                    estInfo = `Est. ${perHit * hits} DMG${hits > 1 ? ` (${hits}x)` : ''} (${atkEl} ${elMatch.short})`;
                } else {
                    const isPhys = sk.effectKind === 'dmg_phys';
                    const offStat = isPhys ? st.effective.atk : st.effective.int;
                    const ironMult = (m.affix === 'iron_skin' && isPhys) ? 0.80 : 1.0;
                    const buffMult = getPlayerDamageMultipliers(char, b, m, st, { isSkill: true });
                    const estDmg = Math.max(1, Math.round(Math.max(5, (offStat * 1.65 * tierCfg.mult) - (effEnemyDef(b, m, elMatch.mult, { stats: st }) * 0.45)) * elMatch.mult * guardMult * jobDmgMult(char, m, { stats: st, isPhysical: isPhys }) * ironMult * buffMult));
                    estInfo = `Est. ${estDmg} DMG (${atkEl} ${elMatch.short})`;
                }
                const cdTxt = onCd ? ` • CD ${Math.ceil(cdRemMs / 1000)}s` : (sk.cdSec > 0 ? ` • CD ${sk.cdSec}s` : '');

                const highlightClass = (sk.effectKind !== 'heal' && sk.effectKind !== 'buff' && elMatch.mult > 1)
                    ? 'border-emerald-400/70 bg-emerald-950/30'
                    : '';

                return `
                    <button type="button" onclick="battleUseSkill(${sk.id})" ${disabled ? 'disabled' : ''} class="sys-btn py-2 px-2.5 rounded text-left flex items-center justify-between gap-2 ${highlightClass}">
                        <div class="min-w-0 flex-1 break-words leading-tight">
                            <span class="text-amber-300 font-bold">[${escapeHtml(tierTag)}]</span>
                            <span class="text-white font-bold">${escapeHtml(sk.name)}</span>
                            <span class="text-[9px] px-1 py-0.2 rounded bg-slate-900 border border-slate-700 text-cyan-200 ml-1">${escapeHtml(skEl)}</span>
                            <span class="text-[10px] text-slate-300 block sm:inline sm:ml-1.5">• ${estInfo}${cdTxt}</span>
                        </div>
                        <span class="${onCd ? 'text-amber-300' : 'text-cyan-300'} font-bold shrink-0">${onCd ? `${Math.ceil(cdRemMs / 1000)}s` : `${mpCost} MP`}</span>
                    </button>
                `;
            }).join(''));
        }

        function appendBattleLog(msg, tone = 'text-slate-200') {
            if (worldState.activeBattle) {
                worldState.activeBattle.battleLogs.push({ text: msg, tone });
                if (worldState.activeBattle.battleLogs.length > 70) {
                    worldState.activeBattle.battleLogs.shift();
                }
                // Cerminkan ke Log Sistem agar tersinkron real-time
                const ab = worldState.activeBattle;
                addLog(`[Lt.${ab.floor} G${ab.wave}] ${msg}`, 'combat');
            }
            const box = document.getElementById('bt-log');
            const line = document.createElement('div');
            line.className = tone;
            line.textContent = '> ' + msg;
            box.appendChild(line);
            while (box.childElementCount > 70) box.removeChild(box.firstChild);
            box.scrollTop = box.scrollHeight;
        }

        function consumePlayerMp(char, amount) {
            char.mp = Math.max(0, Number((char.mp - amount).toFixed(2)));
            const isImmuneExhaust = hasActiveBantuanBuff('pure_oxygen');
            if (char.mp === 0 && !char.exhausted && !isImmuneExhaust) {
                char.exhausted = true;
                stopAutoWave();
                appendBattleLog('Napas terengah! MP menyentuh 0 — status KELELAHAN aktif (ATK/DEF/AGI anjlok -40% hingga MP pulih 25%).', 'text-rose-400 font-bold');
                addLog(`[OTAK AI] ${char.name} kehabisan mana oksigen dan memasuki status KELELAHAN.`, 'ai');
            }
        }

        function tickTurnDebuffs(char) {
            if (char.o2Turns > 0) char.o2Turns -= 1;
            if (!char.debuffs || char.debuffs.length === 0) return;
            char.debuffs.forEach(d => { d.turns -= 1; });
            char.debuffs = char.debuffs.filter(d => d.turns > 0);
        }

        /* ==========================================================================
           MODE AUTO-SERANG GELOMBANG (DENGAN PENGAMAN OTOMATIS HP < 35% & KELELAHAN)
           ========================================================================== */
        function toggleAutoTactic(key) {
            if (!worldState || (key !== 'autoPotion' && key !== 'autoElemSkill')) return;
            worldState.autoWaveTactics = worldState.autoWaveTactics || { autoPotion: false, autoElemSkill: false };
            worldState.autoWaveTactics[key] = !worldState.autoWaveTactics[key];
            syncAutoTacticButtonsUI();
            saveState();
            const label = key === 'autoPotion' ? 'Auto-Potion (HP < 55%)' : 'Auto-Skill (Elemen Unggul > 40% MP)';
            const statusTxt = worldState.autoWaveTactics[key] ? 'AKTIF' : 'NONAKTIF';
            if (worldState.activeBattle && !worldState.activeBattle.finished) {
                appendBattleLog(`⚙ Taktik Otomatis [${label}]: ${statusTxt}.`, 'text-cyan-300');
            }
        }

        function syncAutoTacticButtonsUI() {
            const t = (worldState && worldState.autoWaveTactics) || { autoPotion: false, autoElemSkill: false };
            const btnPot = document.getElementById('btn-tactic-potion');
            const btnSk = document.getElementById('btn-tactic-skill');
            if (btnPot) {
                setText('btn-tactic-potion', `🧪 Auto-Potion <55%: ${t.autoPotion ? 'ON' : 'OFF'}`);
                const nextPotCls = t.autoPotion
                    ? 'py-1 px-2 rounded border border-emerald-400 bg-emerald-950/40 text-emerald-200 font-bold transition'
                    : 'py-1 px-2 rounded border border-slate-700 bg-slate-900/80 text-slate-400 transition';
                if (btnPot.className !== nextPotCls) btnPot.className = nextPotCls;
            }
            if (btnSk) {
                setText('btn-tactic-skill', `✨ Auto-Skill Unggul: ${t.autoElemSkill ? 'ON' : 'OFF'}`);
                const nextSkCls = t.autoElemSkill
                    ? 'py-1 px-2 rounded border border-cyan-400 bg-cyan-500/25 text-cyan-200 font-bold transition'
                    : 'py-1 px-2 rounded border border-slate-700 bg-slate-900/80 text-slate-400 transition';
                if (btnSk.className !== nextSkCls) btnSk.className = nextSkCls;
            }
        }

        function toggleAutoWave() {
            if (isAutoWaveActive) {
                stopAutoWave();
                appendBattleLog('Mode Auto-Serang Gelombang dihentikan manual.', 'text-slate-400');
                return;
            }
            const b = worldState.activeBattle;
            if (!b || b.finished) return;

            isAutoWaveActive = true;
            syncAutoWaveButtonUI();
            const minHpStop = getTowerAutoMinHpPct(b.floor);
            const totalW = b.totalWaves || getFloorWavesCount(b.floor);
            appendBattleLog(`⚡ Mode Auto-Serang Gelombang diaktifkan (otomatis berhenti saat HP < ${minHpStop}%, MP habis, atau gelombang ${totalW} selesai).`, 'text-cyan-300 font-bold');
            runAutoWaveStep();
            autoWaveTimer = setInterval(runAutoWaveStep, 650);
        }

        function stopAutoWave() {
            isAutoWaveActive = false;
            if (autoWaveTimer) {
                clearInterval(autoWaveTimer);
                autoWaveTimer = null;
            }
            syncAutoWaveButtonUI();
        }

        function syncAutoWaveButtonUI() {
            const btn = document.getElementById('btn-auto-wave');
            if (!btn) return;
            if (isAutoWaveActive) {
                btn.className = 'w-full py-2 px-2.5 rounded font-mono text-xs font-bold tracking-wider border border-amber-400 bg-amber-500/25 text-amber-200 animate-pulse transition flex items-center justify-center gap-2';
                btn.innerHTML = '<span>⚡ AUTO-SERANG GELOMBANG: AKTIF (KLIK BERHENTI)</span>';
            } else {
                btn.className = 'w-full py-2 px-2.5 rounded font-mono text-xs font-bold tracking-wider border border-cyan-500/50 bg-cyan-950/40 text-cyan-200 hover:bg-cyan-900/50 transition flex items-center justify-center gap-2';
                btn.innerHTML = '<span>⚡ AUTO-SERANG GELOMBANG: NONAKTIF</span>';
            }
        }

        function runAutoWaveStep() {
            const b = worldState.activeBattle;
            if (!isAutoWaveActive || !b || b.finished) {
                stopAutoWave();
                return;
            }
            const char = worldState.player;
            const st = computeStats(char);
            const minHpStop = getTowerAutoMinHpPct(b.floor);
            const curHpPct = st.maxHp > 0 ? (char.hp / st.maxHp) * 100 : 0;

            // Pengaman 1: Hentikan jika HP jatuh di bawah ambang batas Menara/Lantai (default 35%)
            if (st.isDungeonSealed || curHpPct < minHpStop) {
                stopAutoWave();
                appendBattleLog(`⚠ Auto-Serang berhenti otomatis: HP di bawah ${minHpStop}%!`, 'text-amber-300 font-bold');
                return;
            }

            // Pengaman 2: Hentikan jika MP tidak cukup untuk Serang Fisik (4 MP) atau Kelelahan
            if (char.exhausted || char.mp < 4) {
                stopAutoWave();
                appendBattleLog('⚠ Auto-Serang berhenti otomatis: Mana oksigen habis/tidak cukup!', 'text-rose-300 font-bold');
                return;
            }

            const tactics = worldState.autoWaveTactics || { autoPotion: false, autoElemSkill: false };

            // Taktik 1: Auto-Potion HP (< 55% HP, maksimal 1x per giliran)
            if (tactics.autoPotion && char.hp < Math.ceil(st.maxHp * 0.55) && (char.potions.hp || 0) > 0 && !b.autoPotionUsedThisTurn) {
                b.autoPotionUsedThisTurn = true;
                battleUsePotion('hp');
                return;
            }

            // Taktik 2: Auto-Skill Elemen Unggul (MP > 40% & Elemen Unggul > 1.0x)
            if (tactics.autoElemSkill && char.mp > Math.floor(st.maxMp * 0.40)) {
                const elMatch = getElementMultiplier(getAtkEl(char), b.monster.element, true);
                if (elMatch.mult > 1) {
                    const tierPriority = { 'Tier V': 5, 'Tier IV': 4, 'Tier III': 3, 'Tier II': 2, 'Tier I': 1, 'Ultimate Skill': 3, 'Unique Skill': 2, 'Skill': 1 };
                    const candidates = (char.skills || []).filter(sk =>
                        sk.type === 'Aktif' &&
                        sk.effectKind !== 'heal' &&
                        sk.effectKind !== 'buff' &&
                        sk.skillKind !== 'Buff' &&
                        getSkillCdRemainingMs(b, sk.id) <= 0 &&
                        char.mp >= skillMpCost(char, sk.mp, sk.effectKind)
                    ).sort((x, y) => ((tierPriority[y.tier] || 0) - (tierPriority[x.tier] || 0)) || ((y.mp || 0) - (x.mp || 0)));
                    if (candidates.length > 0) {
                        battleUseSkill(candidates[0].id);
                        return;
                    }
                }
            }

            battleBasicAttack();
        }

        function recordCombatTelemetry(patch = {}) {
            if (!worldState || !worldState.telemetry) return;
            const t = worldState.telemetry;
            Object.keys(patch).forEach(k => {
                const v = Number(patch[k]) || 0;
                if (v > 0) t[k] = (Number(t[k]) || 0) + v;
            });
        }

        function syncBattleLiveBuffBoxOnly() {
            const b = worldState && worldState.activeBattle;
            const btBuffBox = document.getElementById('bt-live-buff-box');
            if (!b || !btBuffBox || !worldState || !worldState.player) return;
            const char = worldState.player;
            const st = computeStats(char);
            const btBuffs = Array.isArray(st.activeBuffs) ? st.activeBuffs : (st.activeBuff ? [st.activeBuff] : []);
            const btAdminBuffs = Array.isArray(st.activeAdminBuffs) ? st.activeAdminBuffs : [];
            const btStone = st.activeStone;
            const btScrolls = Array.isArray(st.activeScrollBuffs) ? st.activeScrollBuffs : [];
            const combatBuffTags = [];
            btAdminBuffs.forEach(ab => {
                const u = String(ab.buffType || '').toUpperCase();
                const isInv = u === 'INVULNERABLE' || u === 'BANTUAN:DIVINE_SHIELD';
                const isNative = u.startsWith('BANTUAN:') || u.startsWith('STONE:');
                const valTxt = isInv ? 'KEBAL 100%' : (isNative ? `Skala ${Number(ab.value) || 100}%` : `+${Number(ab.value) || 0}%`);
                combatBuffTags.push(`${ab.icon || '⚡'} ${ab.title || ab.buffType} (${valTxt} • ${formatAdminBuffRemaining(ab.remainingSec)})`);
            });
            btScrolls.forEach(sc => {
                const scSec = Math.ceil(sc.remainingMs / 1000);
                combatBuffTags.push(`${sc.icon} ${sc.name} (+${sc.atkFlat} ATK • ${formatHms(scSec)})`);
            });
            if (b.invulnTurns > 0) combatBuffTags.push(`🛡️ KEBAL MUTLAK (${b.invulnTurns}g)`);
            if (b.shieldHp > 0 && b.shieldTurns > 0) combatBuffTags.push(`🔰 Perisai ${b.shieldHp} HP (${b.shieldTurns}g)`);
            if (Array.isArray(b.combatBuffs)) {
                b.combatBuffs.forEach(cb => {
                    if (cb.turns > 0) combatBuffTags.push(`${cb.name} (${cb.turns}g)`);
                });
            }
            if (btStone || btBuffs.length > 0 || btScrolls.length > 0 || combatBuffTags.length > 0) {
                btBuffBox.classList.remove('hidden');
                const skillBannerTxt = combatBuffTags.length ? `⚡ AKTIF: ${combatBuffTags.join(' • ')}` : '';
                if (!btStone && btBuffs.length === 0 && btScrolls.length === 0 && btAdminBuffs.length > 0) {
                    const primaryAb = btAdminBuffs[0];
                    setText('bt-live-buff-name', skillBannerTxt);
                    setText('bt-live-buff-timer', formatAdminBuffRemaining(primaryAb.remainingSec));
                } else if (!btStone && btBuffs.length === 0 && btScrolls.length > 0) {
                    const primarySc = btScrolls[0];
                    const scSec = Math.ceil(primarySc.remainingMs / 1000);
                    setText('bt-live-buff-name', `${primarySc.icon} ${primarySc.name.toUpperCase()} (+${primarySc.atkFlat} ATK)${combatBuffTags.length > btScrolls.length ? ' • ' + combatBuffTags.filter((_, idx) => idx < btAdminBuffs.length || idx >= btAdminBuffs.length + btScrolls.length).join(' • ') : ''}`);
                    setText('bt-live-buff-timer', formatHms(scSec));
                } else if (btStone && btBuffs.length > 0) {
                    const stoneSec = Math.ceil(btStone.remainingMs / 1000);
                    const stonePct = Math.round((btStone.statMultAll || 0) * 100);
                    setText('bt-live-buff-name', `${btStone.icon} ${btStone.name.toUpperCase()} (+${stonePct}%) + ${btBuffs.map(x => x.name).join(' + ')}${skillBannerTxt ? ' • ' + skillBannerTxt : ''}`);
                    setText('bt-live-buff-timer', formatHms(stoneSec));
                } else if (btStone) {
                    const stoneSec = Math.ceil(btStone.remainingMs / 1000);
                    const stonePct = Math.round((btStone.statMultAll || 0) * 100);
                    setText('bt-live-buff-name', `${btStone.icon} ${btStone.name.toUpperCase()} (+${stonePct}% • Lemah ${btStone.weaknessLabel})${skillBannerTxt ? ' • ' + skillBannerTxt : ''}`);
                    setText('bt-live-buff-timer', formatHms(stoneSec));
                } else if (btBuffs.length > 0) {
                    const primary = st.activeBuff || btBuffs[0];
                    const remSec = Math.ceil(primary.remainingMs / 1000);
                    const baseLabel = btBuffs.length > 1
                        ? `✨ ${btBuffs.length} BANTUAN DITUMPUK: ${btBuffs.map(x => x.name).join(' + ')}`
                        : (primary.id === 'divine_shield'
                            ? '🛡️ PERISAI ILAHI — PERLINDUNGAN MUTLAK (0 DMG)'
                            : `✨ BANTUAN AKTIF: ${primary.name.toUpperCase()}`);
                    setText('bt-live-buff-name', skillBannerTxt ? `${baseLabel} • ${skillBannerTxt}` : baseLabel);
                    setText('bt-live-buff-timer', formatHms(remSec));
                } else {
                    setText('bt-live-buff-name', skillBannerTxt);
                    setText('bt-live-buff-timer', `${combatBuffTags.length} Efek`);
                }
            } else {
                btBuffBox.classList.add('hidden');
            }
        }

        function battleBasicAttack() {
            const b = worldState.activeBattle;
            if (!b || b.finished) return;
            const guard = (typeof ALTA_CombatGuard !== 'undefined')
                ? ALTA_CombatGuard.authorize({ mode: 'tower', action: 'attack', mpCost: 4, minIntervalMs: isAutoWaveActive ? 0 : 180 })
                : { ok: true, token: '' };
            if (!guard.ok) return;
            b.aiState.playerPattern = b.aiState.playerPattern || { attacks: 0, skills: 0, defends: 0, lastAction: 'none' };
            b.aiState.playerPattern.attacks += 1;
            b.aiState.playerPattern.lastAction = 'attacks';
            const char = worldState.player;
            const st = computeStats(char);
            const m = b.monster;
            const ai = b.aiState;

            const staminaCost = 4;
            if (char.mp < staminaCost) {
                stopAutoWave();
                appendBattleLog('Tenaga/MP terlalu rendah untuk menyerang! Gunakan Atur Napas & Bertahan.', 'text-amber-300');
                return;
            }

            b.defending = false;
            b.autoPotionUsedThisTurn = false;
            ai.consecutiveDefends = 0;
            consumePlayerMp(char, staminaCost);

            const elMatch = applyElementalBreak(char, b, m, getElementMultiplier(getAtkEl(char), m.element, true));
            if (elMatch.mult > 1) ai.hitByWeaknessCount += 1;

            const guardMult = ai.nextIntentType === 'guard_counter' ? 0.65 : 1.0;
            const ironMult = m.affix === 'iron_skin' ? 0.80 : 1.0;
            const isCrit = Math.random() * 100 < getCritChance(char, st);
            const critMult = isCrit ? getCritDamageMult(char, st) : 1.0;
            const buffDmgMult = getPlayerDamageMultipliers(char, b, m, st);
            const rawDmg = Math.max(3, (st.effective.atk * 1.35) - (effEnemyDef(b, m, elMatch.mult, { stats: st }) * 0.55));
            let dmg = Math.max(1, Math.round(rawDmg * elMatch.mult * guardMult * jobDmgMult(char, m, { stats: st, isPhysical: true }) * ironMult * critMult * buffDmgMult));
            let extraHitNote = '';
            if (st.doubleHitChance > 0 && Math.random() < st.doubleHitChance) {
                const extraDmg = Math.max(1, Math.round(dmg * 0.50));
                dmg += extraDmg;
                extraHitNote = ` + Tebasan Kilat (${extraDmg})`;
            }
            b.hitStreak = (b.hitStreak || 0) + 1;

            m.hp = Math.max(0, m.hp - dmg);
            applyLifesteal(char, dmg, { stats: st });
            recordCombatTelemetry({
                mpSpent: staminaCost,
                totalHits: 1,
                totalCrits: isCrit ? 1 : 0,
                normalDmg: isCrit ? 0 : dmg,
                critDmg: isCrit ? dmg : 0
            });
            if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playCombat(isCrit ? 'crit' : 'slash');
            if (typeof ALTA_VFX_HOST !== 'undefined' && char.equip && char.equip.weapon) {
                ALTA_VFX_HOST.play({ guardToken: guard.token, itemId: char.equip.weapon, label: `-${dmg} HP`, color: '#38bdf8' });
            }
            triggerArenaImpact(`-${dmg} HP (${elMatch.short})${isCrit ? ' • KRITIS!' : ''}`, 'bg-cyan-950/90 border-cyan-400 text-cyan-200', true);
            appendBattleLog(`Ayunan senjata menebas ${m.name}: -${dmg} HP [${elMatch.label}]${guardMult < 1 ? ' (Sisik Mana)' : ''}${ironMult < 1 ? ' (Kulit Baja -20%)' : ''}${isCrit ? ` SERANGAN KRITIS (${critMult}x)!` : ''}${extraHitNote}`, 'text-cyan-200');

            if (m.hp <= 0) {
                handleMonsterDefeated();
                return;
            }
            monsterTurn();
        }

        function battleUseSkill(skillId) {
            const b = worldState.activeBattle;
            if (!b || b.finished) return;
            const char = worldState.player;
            const guard = (typeof ALTA_CombatGuard !== 'undefined')
                ? ALTA_CombatGuard.authorize({ mode: 'tower', action: 'skill', skillId, minIntervalMs: isAutoWaveActive ? 0 : 180 })
                : { ok: true, token: '' };
            if (!guard.ok) return;
            const sk = (char.skills || []).find(s => s.id === skillId);
            if (!sk || sk.type !== 'Aktif') return;

            const cdRemMs = getSkillCdRemainingMs(b, sk.id);
            if (cdRemMs > 0) {
                appendBattleLog(`${sk.name} masih Cooldown (${Math.ceil(cdRemMs / 1000)}d)!`, 'text-amber-300');
                return;
            }

            const mpCost = skillMpCost(char, sk.mp, sk.effectKind);
            if (char.exhausted || char.mp < mpCost) {
                appendBattleLog('MP tidak cukup atau tubuh sedang Kelelahan!', 'text-rose-400');
                return;
            }

            b.aiState.playerPattern = b.aiState.playerPattern || { attacks: 0, skills: 0, defends: 0, lastAction: 'none' };
            b.aiState.playerPattern.skills += 1;
            b.aiState.playerPattern.lastAction = 'skills';
            b.defending = false;
            b.autoPotionUsedThisTurn = false;
            b.aiState.consecutiveDefends = 0;
            consumePlayerMp(char, mpCost);
            recordCombatTelemetry({ mpSpent: mpCost });
            const st = computeStats(char);
            const m = b.monster;
            const ai = b.aiState;
            const spec = sk.spec || null;
            const tierCfg = TIER_MP_RANGES[sk.tier] || TIER_MP_RANGES['Skill'];
            const skEl = getSkillElement(sk, char);

            if (sk.skillKind === 'Buff' || sk.effectKind === 'buff') {
                if (spec && spec.resetOtherCds) {
                    b.skillCds = {};
                }
                if (spec && spec.shieldMaxHpPct > 0) {
                    const shieldVal = calcEffectiveShield(char, Math.max(10, Math.round(st.maxHp * spec.shieldMaxHpPct)));
                    b.shieldHp = Math.max(b.shieldHp || 0, shieldVal);
                    b.shieldTurns = Math.max(b.shieldTurns || 0, spec.buffTurns || 3);
                }
                if (!Array.isArray(b.combatBuffs)) b.combatBuffs = [];
                const key = sk.catalogId || String(sk.id);
                b.combatBuffs = b.combatBuffs.filter(x => x.key !== key);
                b.combatBuffs.push({ key, name: sk.name, turns: (spec && spec.buffTurns) || 3, spec: spec || {} });
                setSkillCd(b, sk, st);
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('unlock');
                triggerArenaImpact(`⚡ [${sk.name}] AKTIF!`, 'bg-amber-950/90 border-amber-400 text-amber-200', false);
                appendBattleLog(`[${sk.tier}] ${sk.name} diaktifkan! (${sk.desc || 'Efek buff aktif'}) (-${mpCost} MP).`, 'text-amber-300 font-bold');
            } else if (sk.effectKind === 'heal') {
                const rawHeal = (spec && spec.healPct)
                    ? Math.max(10, Math.round(st.maxHp * spec.healPct))
                    : Math.max(15, Math.round((st.effective.int * 2.2 + st.effective.vit) * tierCfg.mult));
                const healAmt = calcEffectiveHeal(char, rawHeal);
                applyHpChange(char, healAmt, { stats: st });
                let extraParts = [];
                if (spec && spec.cleanseAll && char.debuffs.length > 0) {
                    const cnt = char.debuffs.length;
                    char.debuffs = [];
                    extraParts.push(`${cnt} debuff terhapus`);
                } else if (!spec && char.debuffs.length > 0) {
                    const cured = char.debuffs.shift();
                    extraParts.push(`[${cured.name}] HILANG`);
                }
                if (spec && spec.hotTurns > 0 && spec.hotPct > 0) {
                    if (!Array.isArray(b.combatBuffs)) b.combatBuffs = [];
                    const key = (sk.catalogId || String(sk.id)) + '_hot';
                    b.combatBuffs = b.combatBuffs.filter(x => x.key !== key);
                    b.combatBuffs.push({ key, name: `${sk.name} Regen`, turns: spec.hotTurns, spec: { hotPct: spec.hotPct } });
                    extraParts.push(`Regen ${Math.round(spec.hotPct * 100)}% HP/${spec.hotTurns}g`);
                }
                if (spec && spec.invulnTurns > 0) {
                    b.invulnTurns = Math.max(b.invulnTurns || 0, spec.invulnTurns);
                    extraParts.push(`Kebal ${spec.invulnTurns}g`);
                }
                setSkillCd(b, sk, st);
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playCombat('heal');
                const extraTxt = extraParts.length ? ` • ${extraParts.join(' & ')}` : '';
                triggerArenaImpact(`+${healAmt} HP${extraTxt}`, 'bg-emerald-950/90 border-emerald-400 text-emerald-200', false);
                appendBattleLog(`[${sk.tier}] ${sk.name} memulihkan +${healAmt} HP${extraTxt} (-${mpCost} MP).`, 'text-emerald-300');
            } else if (spec) {
                const elMatch = applyElementalBreak(char, b, m, getElementMultiplier(getAtkEl(char), m.element, true));
                if (elMatch.mult > 1) ai.hitByWeaknessCount += 1;

                const useExactKind = Boolean(spec.scaleByEffectKind || sk.effectKind === 'dmg_mag');
                const isPhys = useExactKind ? (sk.effectKind !== 'dmg_mag') : (st.effective.atk >= st.effective.int);
                const offStat = useExactKind ? (isPhys ? st.effective.atk : st.effective.int) : Math.max(st.effective.atk, st.effective.int);
                const guardMult = (spec.unavoidable || ai.nextIntentType !== 'guard_counter') ? 1.0 : 0.65;
                const ironMult = (m.affix === 'iron_skin' && isPhys) ? 0.80 : 1.0;
                const hits = Math.max(1, spec.hits || 1);
                const activeAtkMult = (spec.executeThreshold && m.maxHp > 0 && (m.hp / m.maxHp) < spec.executeThreshold)
                    ? (spec.executeAtkMult || spec.atkMult || 1.3)
                    : (spec.atkMult || 1.3);
                const critChance = spec.guaranteedCrit ? 100 : Math.min(75, Math.round((getCritChance(char, st) + (spec.critRateBonus || 0)) * 10) / 10);
                const isCrit = Math.random() * 100 < critChance;
                const critMult = isCrit ? Math.min(2.25, Number((getCritDamageMult(char, st) + (spec.critDmgBonus || 0)).toFixed(2))) : 1.0;
                const buffDmgMult = getPlayerDamageMultipliers(char, b, m, st, { isSkill: true });
                const effDef = effEnemyDef(b, m, elMatch.mult, { stats: st, extraDefPenPct: spec.defPenPct || 0 });
                const rawPerHit = Math.max(5, (offStat * activeAtkMult) - (effDef * 0.45));
                const perHitDmg = Math.max(1, Math.round(rawPerHit * elMatch.mult * guardMult * jobDmgMult(char, m, { stats: st, isPhysical: isPhys }) * ironMult * critMult * buffDmgMult));
                const totalDmg = perHitDmg * hits;
                b.hitStreak = (b.hitStreak || 0) + 1;
                m.hp = Math.max(0, m.hp - totalDmg);
                applyLifesteal(char, totalDmg, { stats: st });
                recordCombatTelemetry({ totalHits: hits, totalCrits: isCrit ? 1 : 0, skillDmg: totalDmg, critDmg: isCrit ? totalDmg : 0 });
                if (typeof ALTA_SFX !== 'undefined') {
                    ALTA_SFX.playElement(skEl);
                    if (isCrit) ALTA_SFX.playCombat('crit');
                }
                if (spec.skillLifesteal > 0) {
                    const skHeal = calcEffectiveHeal(char, Math.max(1, Math.round(totalDmg * spec.skillLifesteal)));
                    applyHpChange(char, skHeal, { stats: st });
                }
                if (spec.restoreMpPct > 0) {
                    const mpGain = Math.max(1, Math.round(st.maxMp * spec.restoreMpPct));
                    char.mp = Math.min(st.maxMp, Number((char.mp + mpGain).toFixed(2)));
                    if (char.exhausted && char.mp >= Math.ceil(st.maxMp * 0.25)) char.exhausted = false;
                }
                b.enemyDebuffs = b.enemyDebuffs || {};
                const notes = [];
                if (spec.applyBurn || spec.burnTurns > 0) {
                    const bTurns = spec.burnTurns || 2;
                    const bPow = spec.burnPower || 0.18;
                    b.enemyDebuffs.burnTurns = Math.max(b.enemyDebuffs.burnTurns || 0, bTurns);
                    b.enemyDebuffs.burnDmg = Math.max(b.enemyDebuffs.burnDmg || 0, Math.max(1, Math.round(offStat * bPow)));
                    notes.push('🔥 Bakar');
                }
                if (spec.poisonTurns > 0) {
                    b.enemyDebuffs.poisonTurns = Math.max(b.enemyDebuffs.poisonTurns || 0, spec.poisonTurns);
                    b.enemyDebuffs.poisonDmg = Math.max(b.enemyDebuffs.poisonDmg || 0, Math.max(1, Math.round(offStat * (spec.poisonPower || 0.25))));
                    notes.push('☠️ Racun');
                }
                if (spec.slowTurns > 0) {
                    b.enemyDebuffs.slowTurns = Math.max(b.enemyDebuffs.slowTurns || 0, spec.slowTurns);
                    notes.push('❄️ Melambat');
                }
                if (spec.stunTurns > 0) {
                    b.enemyDebuffs.stunTurns = Math.max(b.enemyDebuffs.stunTurns || 0, spec.stunTurns);
                    notes.push('⚡ Pingsan');
                }
                if (spec.defBreakPct > 0 && spec.defBreakTurns > 0) {
                    b.enemyDebuffs.defBreakPct = Math.max(b.enemyDebuffs.defBreakPct || 0, spec.defBreakPct);
                    b.enemyDebuffs.defBreakTurns = Math.max(b.enemyDebuffs.defBreakTurns || 0, spec.defBreakTurns);
                    notes.push(`🛡️ DEF -${Math.round(spec.defBreakPct * 100)}%`);
                }
                setSkillCd(b, sk, st);
                const noteTxt = notes.length ? ` [${notes.join(', ')}]` : '';
                if (typeof ALTA_VFX_HOST !== 'undefined') {
                    ALTA_VFX_HOST.play({ guardToken: guard.token, itemId: sk.catalogId || sk.id, label: `${sk.name} -${totalDmg}`, color: '#f5c542' });
                }
                triggerArenaImpact(`[${sk.name}] -${totalDmg} HP${hits > 1 ? ` (${hits}x)` : ''}${isCrit ? ' • KRITIS!' : ''}`, 'bg-amber-950/90 border-amber-400 text-amber-200', true);
                appendBattleLog(`[${sk.tier}] ${sk.name} menghantam ${m.name}: -${totalDmg} HP${hits > 1 ? ` (${hits} tebasan)` : ''} [${elMatch.label}]${noteTxt}${isCrit ? ` KRITIS (${critMult.toFixed(1)}x)!` : ''} (-${mpCost} MP).`, 'text-amber-300');

                if (m.hp <= 0) {
                    handleMonsterDefeated();
                    return;
                }
            } else {
                const elMatch = applyElementalBreak(char, b, m, getElementMultiplier(getAtkEl(char), m.element, true));
                if (elMatch.mult > 1) ai.hitByWeaknessCount += 1;

                const isPhys = sk.effectKind === 'dmg_phys';
                const guardMult = ai.nextIntentType === 'guard_counter' ? 0.65 : 1.0;
                const ironMult = (m.affix === 'iron_skin' && isPhys) ? 0.80 : 1.0;
                const offStat = isPhys ? st.effective.atk : st.effective.int;
                const isCrit = (st.critRateBonus > 0 || st.critDmgBonus > 0) && (Math.random() * 100 < getCritChance(char, st));
                const critMult = isCrit ? getCritDamageMult(char, st) : 1.0;
                const buffDmgMult = getPlayerDamageMultipliers(char, b, m, st, { isSkill: true });
                const rawDmg = Math.max(5, (offStat * 1.65 * tierCfg.mult) - (effEnemyDef(b, m, elMatch.mult, { stats: st }) * 0.45));
                const dmg = Math.max(1, Math.round(rawDmg * elMatch.mult * guardMult * jobDmgMult(char, m, { stats: st, isPhysical: isPhys }) * ironMult * critMult * buffDmgMult));
                b.hitStreak = (b.hitStreak || 0) + 1;
                m.hp = Math.max(0, m.hp - dmg);
                applyLifesteal(char, dmg, { stats: st });
                recordCombatTelemetry({ totalHits: 1, totalCrits: isCrit ? 1 : 0, skillDmg: dmg, critDmg: isCrit ? dmg : 0 });
                if (typeof ALTA_SFX !== 'undefined') {
                    ALTA_SFX.playElement(skEl);
                    if (isCrit) ALTA_SFX.playCombat('crit');
                }
                if (typeof ALTA_VFX_HOST !== 'undefined') {
                    ALTA_VFX_HOST.play({ guardToken: guard.token, itemId: sk.catalogId || sk.id, label: `${sk.name} -${dmg}`, color: '#f5c542' });
                }
                triggerArenaImpact(`[${sk.name}] -${dmg} HP (${elMatch.short})${isCrit ? ' • KRITIS!' : ''}`, 'bg-amber-950/90 border-amber-400 text-amber-200', true);
                appendBattleLog(`[${sk.tier}] ${sk.name} menghantam ${m.name}: -${dmg} HP [${elMatch.label}]${ironMult < 1 ? ' (Kulit Baja -20%)' : ''}${isCrit ? ` KRITIS (${critMult}x)!` : ''} (-${mpCost} MP).`, 'text-amber-300');

                if (m.hp <= 0) {
                    handleMonsterDefeated();
                    return;
                }
            }

            monsterTurn();
        }

        function battleJobSkill() {
            const b = worldState.activeBattle, c = worldState.player, js = jobSkill(c);
            if (!b || b.finished || !js) return;
            const guard = (typeof ALTA_CombatGuard !== 'undefined')
                ? ALTA_CombatGuard.authorize({ mode: 'tower', action: 'job_skill', minIntervalMs: isAutoWaveActive ? 0 : 180 })
                : { ok: true, token: '' };
            if (!guard.ok) return;
            if ((b.jobCd || 0) > 0) { appendBattleLog(`${js.name} masih cooldown (${b.jobCd} giliran).`, 'text-amber-300'); return; }
            const cost = skillMpCost(c, js.mp);
            if (c.exhausted || c.mp < cost) { appendBattleLog('MP tidak cukup atau tubuh Kelelahan!', 'text-rose-400'); return; }
            b.aiState.playerPattern = b.aiState.playerPattern || { attacks: 0, skills: 0, defends: 0, lastAction: 'none' };
            b.aiState.playerPattern.skills += 1;
            b.aiState.playerPattern.lastAction = 'skills';
            consumePlayerMp(c, cost);
            const st = computeStats(c), m = b.monster, ai = b.aiState;
            b.defending = false;
            b.autoPotionUsedThisTurn = false;
            ai.consecutiveDefends = 0;
            const guardMult = ai.nextIntentType === 'guard_counter' ? 0.65 : 1;
            const off = Math.max(st.effective.atk, st.effective.int);
            let chosenEl = getAtkEl(c);
            let el = getElementMultiplier(chosenEl, m.element, true), raw, defMult = 1, tail = '';
            let usedActiveEl = true;
            if (c.job === 'Hero') {
                if (el.mult <= 1) {
                    const e = ELEMENT_ORDER.find(x => ELEMENTS[x].strong.includes(m.element));
                    if (e) {
                        chosenEl = e;
                        el = getElementMultiplier(e, m.element, true);
                        usedActiveEl = false;
                    }
                }
                raw = st.effective.atk * 2.4;
            } else if (c.job === 'Saint') {
                raw = off * 1.9;
            } else { raw = off * 2.75; defMult = 0.75; }
            if (usedActiveEl) {
                el = applyElementalBreak(c, b, m, el, { atkEl: chosenEl });
            } else if (chosenEl === 'Api') {
                el = applyElementalBreak(c, b, m, el, { keepCoat: true, atkEl: chosenEl });
            }
            if (el.mult > 1) ai.hitByWeaknessCount += 1;
            const isHeroPhys = c.job === 'Hero';
            const ironMult = (m.affix === 'iron_skin' && isHeroPhys) ? 0.80 : 1.0;
            const buffDmgMult = getPlayerDamageMultipliers(c, b, m, st, { isSkill: true });
            const dmg = Math.max(1, Math.round(Math.max(5, raw - effEnemyDef(b, m, el.mult, { stats: st }) * defMult * 0.45) * el.mult * guardMult * jobDmgMult(c, m, { stats: st, isPhysical: isHeroPhys }) * ironMult * buffDmgMult));
            b.hitStreak = (b.hitStreak || 0) + 1;
            m.hp = Math.max(0, m.hp - dmg);
            applyLifesteal(c, dmg, { stats: st });
            recordCombatTelemetry({ mpSpent: cost, totalHits: 1, skillDmg: dmg });
            if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playElement(chosenEl);
            if (c.job === 'Saint') { const h = calcEffectiveHeal(c, Math.floor(st.maxHp * 0.15)); applyHpChange(c, h, { stats: st }); tail = ` & pulih +${h} HP`; }
            if (typeof ALTA_VFX_HOST !== 'undefined' && c.equip && c.equip.artifact) {
                ALTA_VFX_HOST.play({ guardToken: guard.token, itemId: c.equip.artifact, label: `★ ${js.name} -${dmg}`, color: '#facc15' });
            }
            triggerArenaImpact(`★ ${js.name} -${dmg} HP (${el.short})`, 'bg-amber-950/90 border-amber-400 text-amber-200', true);
            appendBattleLog(`★ ${js.name} menghantam ${m.name}: -${dmg} HP [${el.label}]${tail} (-${cost} MP).`, 'text-amber-300 font-bold');
            b.jobCd = js.cd + 1; // dikurangi 1 di monsterTurn → tepat 'cd' giliran aksi lain
            if (m.hp <= 0) { handleMonsterDefeated(); return; }
            monsterTurn();
        }

        function battleDefend() {
            const b = worldState.activeBattle;
            if (!b || b.finished) return;
            b.aiState.playerPattern = b.aiState.playerPattern || { attacks: 0, skills: 0, defends: 0, lastAction: 'none' };
            b.aiState.playerPattern.defends += 1;
            b.aiState.playerPattern.lastAction = 'defends';
            const char = worldState.player;
            const st = computeStats(char);

            b.defending = true;
            b.hitStreak = 0;
            b.autoPotionUsedThisTurn = false;
            b.aiState.consecutiveDefends += 1;

            const mitPct = Math.round(Math.min(0.75, 0.55 + (char.job === 'Knight' ? 0.12 : 0)) * 100);
            const oxygenBoost = Math.max(4, Math.round(st.maxMp * 0.12));
            char.mp = Math.min(st.maxMp, Number((char.mp + oxygenBoost).toFixed(2)));
            if (char.exhausted && char.mp >= Math.ceil(st.maxMp * 0.25)) {
                char.exhausted = false;
            }
            if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playCombat('defend');

            triggerArenaImpact(`BERTAHAN (-${mitPct}% DMG) • +${oxygenBoost} MP`, 'bg-emerald-950/90 border-emerald-400 text-emerald-200', false);
            appendBattleLog(`Kuda-kuda bertahan & menarik napas dalam (-${mitPct}% damage masuk, +${oxygenBoost} MP oksigen).`, 'text-emerald-300');
            monsterTurn();
        }

        function monsterTurn() {
            const b = worldState.activeBattle;
            if (!b || b.finished) return;
            const char = worldState.player;
            const m = b.monster;
            const ai = b.aiState;

            tickTurnDebuffs(char);
            const beforeSt = computeStats(char);

            // HoT dari skill (mis. Regenerasi Phoenix)
            if (Array.isArray(b.combatBuffs)) {
                b.combatBuffs.forEach(cb => {
                    if (cb.turns > 0 && cb.spec && cb.spec.hotPct > 0 && char.hp > 0 && char.hp < beforeSt.maxHp) {
                        const hotAmt = calcEffectiveHeal(char, Math.max(1, Math.round(beforeSt.maxHp * cb.spec.hotPct)));
                        applyHpChange(char, hotAmt, { stats: beforeSt, skipRescue: true });
                        appendBattleLog(`🔥 [${cb.name}] Memulihkan +${hotAmt} HP.`, 'text-emerald-300');
                    }
                });
            }

            // DoT Terbakar & Racun pada monster
            if (b.enemyDebuffs) {
                if (b.enemyDebuffs.burnTurns > 0 && (b.enemyDebuffs.burnDmg || 0) > 0 && m.hp > 0) {
                    const bDmg = Math.max(1, b.enemyDebuffs.burnDmg);
                    m.hp = Math.max(0, m.hp - bDmg);
                    appendBattleLog(`🔥 [Terbakar] ${m.name} menerima -${bDmg} DMG bakar!`, 'text-amber-300');
                }
                if (b.enemyDebuffs.poisonTurns > 0 && (b.enemyDebuffs.poisonDmg || 0) > 0 && m.hp > 0) {
                    const pDmg = Math.max(1, b.enemyDebuffs.poisonDmg);
                    m.hp = Math.max(0, m.hp - pDmg);
                    appendBattleLog(`☠️ [Racun] ${m.name} menerima -${pDmg} DMG racun!`, 'text-emerald-300');
                }
                if (m.hp <= 0) {
                    handleMonsterDefeated();
                    return;
                }
            }

            if (m.affix === 'wild_regen' && m.hp > 0 && m.hp < m.maxHp) {
                const hasBurn = b.enemyDebuffs && b.enemyDebuffs.burnTurns > 0;
                const hasRetak = b.enemyDebuffs && b.enemyDebuffs.retakTurns > 0;
                if (hasBurn || hasRetak) {
                    appendBattleLog(`🔥 [Regenerasi Liar] Pemulihan ${m.name} terhenti oleh efek ${hasBurn ? 'Terbakar' : 'Retak Elemen'}!`, 'text-amber-300');
                } else {
                    const regenAmt = Math.max(1, Math.round(m.maxHp * 0.05));
                    m.hp = Math.min(m.maxHp, m.hp + regenAmt);
                    appendBattleLog(`🌿 [Regenerasi Liar] ${m.name} memulihkan +${regenAmt} HP!`, 'text-purple-300');
                }
            }

            // Cek Stun pada monster (mis. Sengatan Petir, Meteor Jatuh)
            if (b.enemyDebuffs && b.enemyDebuffs.stunTurns > 0) {
                b.enemyDebuffs.stunTurns -= 1;
                triggerArenaImpact(`⚡ ${m.name.toUpperCase()} PINGSAN!`, 'bg-amber-950/90 border-amber-400 text-amber-200', false);
                appendBattleLog(`⚡ [Stun] ${m.name} pingsan dan gagal menyerang pada giliran ini!`, 'text-amber-300 font-bold');
                finishBattleTurnCounters(b);
                evaluateMonsterBrain(b);
                saveState();
                updateRealtimeVitals();
                return;
            }

            if (ai.nextIntentType === 'charge') {
                if (beforeSt.hasDivineShield || beforeSt.adminInvulnerable || b.invulnTurns > 0) {
                    ai.chargingHeavy = false;
                    const invLabel = beforeSt.adminInvulnerable ? 'BUFF KEBAL ADMIN' : (b.invulnTurns > 0 ? 'Keabadian Jiwa' : 'PERISAI ILAHI');
                    triggerArenaImpact(`🛡️ ${invLabel}: KEBAL (0 DMG)`, 'bg-amber-950/95 border-amber-400 text-amber-200', false);
                    appendBattleLog(`${invLabel} menggagalkan penghimpunan mana ${m.name}!`, 'text-amber-300 font-bold');
                } else {
                    appendBattleLog(`${m.name} berdiri kokoh menghimpun pusaran mana ${m.element} di sekeliling tubuhnya!`, 'text-amber-300 font-bold');
                }
                finishBattleTurnCounters(b);
                evaluateMonsterBrain(b);
                saveState();
                updateRealtimeVitals();
                return;
            }

            let actionMult = 1.0;
            let pierceDef = 0.60;
            let forceDebuff = false;
            let attackLabel = 'menyerang balik secara fisik';
            let mpSpent = 0;

            if (ai.chargingHeavy) {
                ai.chargingHeavy = false;
                if (m.mp >= MONSTER_SKILL_COST_HEAVY) {
                    mpSpent = MONSTER_SKILL_COST_HEAVY;
                    m.mp = Math.max(0, m.mp - mpSpent);
                    actionMult = 1.55;
                    pierceDef = 0.25;
                    forceDebuff = true;
                    attackLabel = `melepaskan LEDAKAN ${m.element.toUpperCase()} yang menembus pertahanan`;
                }
            } else if (ai.nextIntentType === 'element_burst') {
                if (m.mp >= MONSTER_SKILL_COST_BURST) {
                    mpSpent = MONSTER_SKILL_COST_BURST;
                    m.mp = Math.max(0, m.mp - mpSpent);
                    actionMult = 1.30;
                    forceDebuff = true;
                    attackLabel = `melepaskan semburan elemen ${m.element}`;
                }
            } else if (ai.nextIntentType === 'guard_counter') {
                if (m.mp >= MONSTER_SKILL_COST_GUARD) {
                    mpSpent = MONSTER_SKILL_COST_GUARD;
                    m.mp = Math.max(0, m.mp - mpSpent);
                    attackLabel = 'menghantam balik dengan perisai mana';
                }
            } else if (ai.nextIntentType === 'execute') {
                actionMult = 1.35;
                attackLabel = 'menerkam titik buta dengan naluri pemangsa';
            }

            const mpCostTag = mpSpent > 0 ? ` (-${mpSpent} MP)` : '';

            // PERISAI ILAHI, BUFF KEBAL ADMIN, atau Keabadian Jiwa ALTA (S46): Perlindungan Mutlak 100%
            if (beforeSt.hasDivineShield || beforeSt.adminInvulnerable || b.invulnTurns > 0) {
                const shieldTitle = beforeSt.adminInvulnerable
                    ? 'BUFF KEBAL ADMIN'
                    : (b.invulnTurns > 0 ? 'KEABADIAN JIWA' : 'PERISAI ILAHI');
                recordCombatTelemetry({ dmgMitigated: Math.max(1, Math.round(m.atk * actionMult)) });
                triggerArenaImpact(`🛡️ ${shieldTitle}: KEBAL (0 DMG)`, 'bg-amber-950/95 border-amber-400 text-amber-200', false);
                appendBattleLog(`${m.name} ${attackLabel}${mpCostTag}, namun ${shieldTitle} memantulkan seluruh kerusakan (0 DMG)!`, 'text-amber-300 font-bold');
                finishBattleTurnCounters(b);
                evaluateMonsterBrain(b);
                saveState();
                updateRealtimeVitals();
                return;
            }

            const isSlowed = b.enemyDebuffs && b.enemyDebuffs.slowTurns > 0;
            const effEnemyAgi = isSlowed ? Math.round(m.agi * 0.70) : m.agi;
            const agiDiff = beforeSt.effective.agi - effEnemyAgi;
            const dodgeChance = Math.min(75, Math.min(38, Math.max(3, agiDiff * 0.65 + beforeSt.effective.luk * 0.12)) + (beforeSt.evasionBonus || 0));
            if (Math.random() * 100 < dodgeChance) {
                recordCombatTelemetry({ dmgMitigated: Math.max(1, Math.round(m.atk * actionMult)) });
                triggerArenaImpact(`MENGHINDAR! (DODGE)`, 'bg-emerald-950/90 border-emerald-400 text-emerald-200', false);
                appendBattleLog(`${m.name} ${attackLabel}${mpCostTag}, namun kelincahanmu (AGI ${beforeSt.effective.agi} vs ${effEnemyAgi}) berhasil menghindarinya!`, 'text-emerald-300');
                finishBattleTurnCounters(b);
                evaluateMonsterBrain(b);
                saveState();
                updateRealtimeVitals();
                return;
            }

            if (isSlowed) actionMult *= 0.85;
            if (ai.enraged) actionMult *= 1.25;

            let elMatch = getElementMultiplier(m.element, char.element);
            const activeStone = beforeSt.activeStone;
            if (activeStone && activeStone.weaknessEl === m.element) {
                const stoneWeakMult = Math.max(elMatch.mult, 1.5);
                elMatch = {
                    mult: stoneWeakMult,
                    label: `LEMAH BATUAN ${stoneWeakMult.toFixed(1)}x (${m.element})`,
                    short: `${stoneWeakMult.toFixed(1)}x`
                };
            }
            const defendMit = b.defending ? Math.min(0.75, 0.55 + (char.job === 'Knight' ? 0.12 : 0)) : 0;
            const buffDmgRed = Math.min(0.75, (beforeSt.dmgReductionPct || 0) + (m.isBoss ? (beforeSt.bossDmgReductionPct || 0) : 0));
            const effDef = beforeSt.effective.def * (1 + defendMit);
            const rawDmg = Math.max(2, (m.atk * 1.15 * actionMult) - (effDef * pierceDef));
            const anomalyInMult = (beforeSt.activeAnomaly && beforeSt.activeAnomaly.incomingDmgMult) ? beforeSt.activeAnomaly.incomingDmgMult : 1;
            const dmg = Math.max(1, Math.round(rawDmg * elMatch.mult * (1 - defendMit) * (1 - buffDmgRed) * (char.job === 'Raja Iblis' ? 1.1 : 1) * anomalyInMult));

            let dmgAfterShield = dmg;
            let absorbed = 0;
            if (b.shieldHp > 0 && b.shieldTurns > 0 && dmgAfterShield > 0) {
                absorbed = Math.min(b.shieldHp, dmgAfterShield);
                b.shieldHp -= absorbed;
                dmgAfterShield -= absorbed;
                if (b.shieldHp <= 0) { b.shieldHp = 0; b.shieldTurns = 0; }
            }
            if (dmgAfterShield > 0) {
                applyHpChange(char, -dmgAfterShield, { stats: beforeSt });
            }
            const preMitEst = Math.max(dmg, Math.round(rawDmg * elMatch.mult * anomalyInMult));
            recordCombatTelemetry({
                dmgTaken: dmgAfterShield,
                dmgMitigated: Math.max(0, preMitEst - dmgAfterShield) + absorbed
            });
            appendBattleLog(`${m.name} ${attackLabel}${mpCostTag}: -${dmgAfterShield} HP [${elMatch.label}]${absorbed > 0 ? ` (Perisai menyerap ${absorbed})` : ''}${b.defending ? ` (Tertahan ${Math.round(defendMit * 100)}%)` : ''}${buffDmgRed > 0 ? ` (Reduksi -${Math.round(buffDmgRed * 100)}%)` : ''}.`, 'text-rose-300');

            // Zirah Duri / Dinding Duri / Perisai Pantulan Cahaya: memantulkan damage ke monster
            if (beforeSt.reflectPct > 0 && dmg > 0 && m.hp > 0) {
                const reflDmg = Math.max(1, Math.round(dmg * beforeSt.reflectPct));
                m.hp = Math.max(0, m.hp - reflDmg);
                appendBattleLog(`🛡️ [Pantulan Duri] Memantulkan ${reflDmg} DMG balik ke ${m.name}!`, 'text-amber-300');
                if (m.hp <= 0 && char.hp > 0) {
                    handleMonsterDefeated();
                    return;
                }
            }

            if (m.affix === 'mana_drain' && dmgAfterShield > 0) {
                consumePlayerMp(char, 3);
                appendBattleLog('🩸 [Penyerap Mana] Aura gelap menguras -3 MP!', 'text-purple-300');
            }

            const debuffTemplate = ELEMENT_DEBUFFS[m.element];
            let debuffMsg = '';
            const debuffChance = forceDebuff ? 0.80 : (m.isBoss ? 0.60 : (m.rankKey === 'elite' ? 0.45 : 0.25));
            if (dmgAfterShield > 0 && debuffTemplate && Math.random() < debuffChance) {
                char.debuffs = (char.debuffs || []).filter(d => d.name !== debuffTemplate.name);
                char.debuffs.push({ ...debuffTemplate });
                debuffMsg = ` + [${debuffTemplate.name}]`;
                appendBattleLog(`Efek elemen [${debuffTemplate.name}] menimpa tubuhmu (${debuffTemplate.desc}, ${debuffTemplate.turns} giliran)!`, 'text-rose-400 font-bold');
                addLog(`${char.name} terkena efek [${debuffTemplate.name}] (${debuffTemplate.desc}) akibat serangan ${m.name}.`, 'combat');
            }

            const afterSt = computeStats(char);
            const droppedKeys = STAT_KEYS.filter(k => afterSt.effective[k] < beforeSt.effective[k]);
            if (droppedKeys.length > 0) {
                const dropText = droppedKeys.map(k => `${k.toUpperCase()} ${beforeSt.effective[k]}→${afterSt.effective[k]}`).join(', ');
                appendBattleLog(`Stat menurun secara real-time: ${dropText}.`, 'text-rose-400');
            }

            triggerArenaImpact(`DISERANG: -${dmgAfterShield} HP${debuffMsg}`, 'bg-rose-950/95 border-rose-500 text-rose-200', false);

            // Tekad Baja: Kebal 1x Serangan Mematikan
            if (char.hp <= 0 && beforeSt.hasLethalSave && !b.ironWillUsed) {
                b.ironWillUsed = true;
                char.hp = 1;
                appendBattleLog('🛡️ [Tekad Baja] Menahan serangan mematikan dan bertahan dengan 1 HP!', 'text-amber-300 font-bold');
                triggerArenaImpact('🛡️ TEKAD BAJA (1 HP)', 'bg-amber-950/95 border-amber-400 text-amber-200', false);
            }

            // Sayap Phoenix Merah (A34): Revive 1x per pertarungan
            if (char.hp <= 0 && beforeSt.reviveOncePct > 0 && !b.artifactReviveUsed) {
                b.artifactReviveUsed = true;
                const revHp = Math.max(1, Math.round(beforeSt.maxHp * beforeSt.reviveOncePct));
                char.hp = revHp;
                appendBattleLog(`🔥 [Sayap Phoenix Merah] Bangkit kembali dari abu dengan +${revHp} HP (${Math.round(beforeSt.reviveOncePct * 100)}%)!`, 'text-amber-300 font-bold');
                triggerArenaImpact(`🔥 PHOENIX REVIVE (+${revHp} HP)`, 'bg-amber-950/95 border-amber-400 text-amber-200', false);
            }

            // Jika HP jatuh ke 0 -> KO Darurat: evakuasi paksa, checkpoint gelombang saat ini tetap tersimpan
            if (char.hp <= 0) {
                stopAutoWave();
                b.finished = true;
                char.hp = 1;
                char.mp = 0;
                char.exhausted = true;
                char.debuffs = [];
                char.overdriveStreak = 0;
                wasDungeonSealed = true;
                worldState.activeBattle = null;
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playCombat('defeat');

                const isBossDefeat = Boolean(m && (m.isBoss || b.floor % 10 === 0));
                const dem = typeof ALTA_ECOSYSTEM !== 'undefined'
                    ? ALTA_ECOSYSTEM.applyDefeatStarPenalty(isBossDefeat)
                    : { lostStars: 0, demoted: false };
                const demNote = dem && dem.lostStars > 0
                    ? ` (-${dem.lostStars}⭐ Bintang${dem.demoted ? `, Rank turun ${dem.prevTier}→${dem.nextTier}` : ''})`
                    : '';

                addLog(`[KO DARURAT] ${char.name} tumbang di Lantai ${b.floor} Gelombang ${b.wave}/${WAVES_PER_FLOOR} (${m.name})${demNote}! Dievakuasi dengan 1 HP (SEKARAT & KELELAHAN). Menara disegel hingga HP pulih ke 35%.`, 'combat');
                saveState();
                if (typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.uploadSaveToKv === 'function') {
                    ALTA_CLOUD_KEY.uploadSaveToKv({ immediate: true, forceKv: true }).catch(() => {});
                }
                switchView('status');
                setCharSubTab('status');
                updateRealtimeVitals(STAT_KEYS);
                showToast(`KO DARURAT!${demNote} — MENARA DISEGEL!`, true);
                return;
            }

            finishBattleTurnCounters(b);
            evaluateMonsterBrain(b);
            saveState();
            updateRealtimeVitals(droppedKeys);
        }

        function battleFlee() {
            const b = worldState.activeBattle;
            if (!b) return;
            stopAutoWave();
            const char = worldState.player;
            const st = computeStats(char);
            const m = b.monster;

            const fleeChance = Math.min(94, Math.max(40, 60 + (st.effective.agi - m.agi) * 1.3));
            if (Math.random() * 100 <= fleeChance) {
                char.overdriveStreak = 0;
                addLog(`${char.name} mundur dari Menara Lantai ${b.floor} (Checkpoint Gelombang ${b.wave}/${WAVES_PER_FLOOR} tersimpan).`, 'combat');
                worldState.activeBattle = null;
                if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.cleanupAudio('battle_flee');
                saveState();
                renderStatic();
                if (st.isDungeonSealed) {
                    switchView('status');
                    showToast(`Mundur berhasil. MENARA DISEGEL sementara (HP < 35%)!`, true);
                } else {
                    returnToDungeonLobby();
                }
            } else {
                appendBattleLog(`Gagal kabur! ${m.name} memotong jalur mundurmu!`, 'text-rose-400');
                monsterTurn();
            }
        }

        function grantExp(char, amount) {
            if (char.level >= MAX_LEVEL) {
                char.exp = 0;
                return false;
            }

            char.exp += amount;
            let leveled = false;
            let totalSpGained = 0;
            const isUniqueJob = EXCLUSIVE_JOBS.includes(char.job);

            while (char.level < MAX_LEVEL && char.exp >= reqExp(char.level)) {
                char.exp -= reqExp(char.level);
                char.level += 1;
                const spGain = getSpGainForLevel(char.level) + (isUniqueJob ? getUniqueJobBonusSp() : 0);
                char.sp += spGain;
                totalSpGained += spGain;
                leveled = true;
            }

            if (char.level >= MAX_LEVEL) {
                char.level = MAX_LEVEL;
                char.exp = 0;
            }

            if (leveled) {
                const st = computeStats(char);
                applyHpChange(char, st.maxHp - char.hp, { stats: st });
                char.mp = st.maxMp;
                char.exhausted = false;
                char.debuffs = [];
                wasDungeonSealed = false;
                const maxTag = char.level >= MAX_LEVEL ? ' (MAX)' : '';
                addLog(`${char.name} naik ke Lv. ${char.level}${maxTag} (+${totalSpGained} SP, stat Job bertambah otomatis).`, 'system');
                showToast(`LEVEL UP! Lv. ${char.level}${maxTag} (+${totalSpGained} SP)`);
                if (typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.markUrgent === 'function') {
                    ALTA_CLOUD_KEY.markUrgent('level_up');
                }
                if (typeof ALTA_GDRIVE_SYNC !== 'undefined') {
                    ALTA_GDRIVE_SYNC.notifyMilestone('level_up');
                }
            }
            return leveled;
        }

        async function handleMonsterDefeated() {
            const b = worldState.activeBattle;
            const char = worldState.player;
            const m = b.monster;
            const stKill = computeStats(char);
            char.highestFloor = Math.max(char.highestFloor || 1, b.floor);
            recordCombatTelemetry({ wavesFought: 1 });

            // On-kill pemulihan HP (Tetes Embun Suci) & MP (Penyerap Jiwa)
            if (stKill.onKillHpPct > 0) {
                const recHp = Math.max(1, Math.round(stKill.maxHp * stKill.onKillHpPct));
                applyHpChange(char, recHp, { stats: stKill });
                appendBattleLog(`💧 [On-Kill] Memulihkan +${recHp} HP!`, 'text-emerald-300');
            }
            if (char.job === 'Healer') {
                const waveHeal = Math.max(1, Math.round(stKill.maxHp * 0.02));
                const gainedWaveHp = applyHpChange(char, waveHeal, { stats: stKill });
                if (gainedWaveHp > 0) {
                    appendBattleLog(`🌿 [Pemulih Vitalitas] Regen gelombang memulihkan +${gainedWaveHp} HP!`, 'text-emerald-300');
                }
            }
            if (stKill.onKillMpPct > 0) {
                const recMp = Math.max(1, Math.round(stKill.maxMp * stKill.onKillMpPct));
                char.mp = Math.min(stKill.maxMp, Number((char.mp + recMp).toFixed(2)));
                if (char.exhausted && char.mp >= Math.ceil(stKill.maxMp * 0.25)) char.exhausted = false;
                appendBattleLog(`🔮 [On-Kill] Memulihkan +${recMp} MP!`, 'text-cyan-300');
            }

            const wrRates = (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.getWorldRates)
                ? ALTA_ECOSYSTEM.getWorldRates()
                : { expMultiplier: 1, dropMultiplier: 1, goldEventBonus: 0 };
            const worldDropMult = Math.max(0.1, Number(wrRates.dropMultiplier) || 1);
            const worldExpMult = Math.max(0.1, Number(wrRates.expMultiplier) || 1);

            // Bonus Drop Rate & Fragmen pada kill monster (+ World Drop Multiplier)
            if (stKill.dropRateBonus > 0 && Math.random() < Math.min(0.95, stKill.dropRateBonus * 0.50 * worldDropMult)) {
                const dropPool = ['hp', 'mp'].filter(k => ALTA_KV_CATALOG.isPotionActive(k));
                if (dropPool.length > 0) {
                    const potKind = dropPool[Math.floor(Math.random() * dropPool.length)];
                    if ((char.potions[potKind] || 0) < POTION_CAP) {
                        char.potions[potKind] = (char.potions[potKind] || 0) + 1;
                        appendBattleLog(`🎒 [Drop Rate] Menemukan +1 Potion ${potKind.toUpperCase()}!`, 'text-emerald-300');
                    }
                }
            }
            if (stKill.fragmentDropBonus > 0 && (m.rankKey === 'elite' || m.isBoss) && Math.random() < Math.min(0.95, stKill.fragmentDropBonus * worldDropMult)) {
                char.sealed = (char.sealed || 0) + 1;
                appendBattleLog(`💎 [Pencari Batuan] Memperoleh +1 Artefak Tersegel!`, 'text-amber-300 font-bold');
            }

            // Berikan EXP per monster (Monster Lv. N = N EXP) + Bonus EXP Buff Bantuan + World Rate
            const rawExp = char.level >= MAX_LEVEL ? 0 : m.expReward;
            const expGain = rawExp > 0 ? Math.max(1, Math.round(rawExp * (1 + (stKill.expMultBonus || 0)) * worldExpMult)) : 0;
            if (m.isUnique) { grantRandomSkill(char, m); onUniqueDefeated(char, m, stKill); }
            if (expGain > 0) {
                grantExp(char, expGain);
            }

            // ALTA v13.0: Cek & perbarui status Overdrive (HP 15%-25% selama 5 gelombang)
            const curStPostKill = computeStats(char, { ignoreOverdrive: true });
            const odRes = updateOverdriveStatus(char, curStPostKill.maxHp > 0 ? char.hp / curStPostKill.maxHp : 1);
            if (odRes.triggeredNow) {
                appendBattleLog('⚡ [OVERDRIVE AKTIF] Bertahan 5 gelombang di zona kritis (15%–25% HP)! Regen MP 2x & Crit Rate +25% aktif!', 'text-amber-300 font-bold');
                addLog(`[OVERDRIVE v13] ${char.name} mengaktifkan Overdrive di Lantai ${b.floor} Gelombang ${b.wave}!`, 'ai');
            }

            // Jika belum mencapai gelombang terakhir -> langsung lanjut ke gelombang berikutnya di lantai yang sama
            const totalWaves = b.totalWaves || getFloorWavesCount(b.floor);
            if (b.wave < totalWaves) {
                b.wave += 1;
                if (!char.floorWaves) char.floorWaves = {};
                char.floorWaves[b.floor] = b.wave;

                const nextMonster = generateWaveMonster(b.floor, b.wave);
                b.monster = nextMonster;
                b.defending = false;
                b.autoPotionUsedThisTurn = false;
                b.enemyDebuffs = null;
                b.hitStreak = 0;
                b.aiState = {
                    consecutiveDefends: 0,
                    hitByWeaknessCount: 0,
                    playerPattern: { attacks: 0, skills: 0, defends: 0, lastAction: 'none' },
                    enraged: false,
                    chargingHeavy: false,
                    nextIntentType: 'normal',
                    nextIntentText: 'Mengamati celah pertahananmu...'
                };

                evaluateMonsterBrain(b);
                if (b.wave === totalWaves) {
                    createStrategicCheckpoint('Pra-Boss');
                }
                triggerArenaImpact(`+${expGain} EXP • GELOMBANG ${b.wave}/${totalWaves}`, 'bg-emerald-950/95 border-emerald-400 text-emerald-200', true);
                restoreBattleArenaHeaders();
                appendBattleLog(`${m.name} tumbang (+${expGain} EXP)! Gelombang ${b.wave}/${totalWaves}: ${nextMonster.name} [${nextMonster.rankLabel}] muncul!`, 'text-amber-300 font-bold');

                saveState();
                renderStatic();
                return;
            }

            // GELOMBANG TERAKHIR (PENGUASA LANTAI) DIKALAHKAN -> KLAIM HADIAH 1:1 DARI KAS MENARA!
            stopAutoWave();
            b.finished = true;
            char.debuffs = [];
            if (!char.floorWaves) char.floorWaves = {};
            delete char.floorWaves[b.floor];

            if (!Array.isArray(char.clearedFloors)) char.clearedFloors = [];
            const firstTimeClear = !char.clearedFloors.includes(b.floor);
            const advMult = char.job === 'Adventurer' ? 1.15 : 1.0;
            let extraFloorExp = 0;
            if (char.job === 'Adventurer' && char.level < MAX_LEVEL && m.expReward > 0) {
                extraFloorExp = Math.max(1, Math.round(m.expReward * 0.15 * (1 + (stKill.expMultBonus || 0))));
                grantExp(char, extraFloorExp);
                appendBattleLog(`🧭 [Naluri Penjelajah] Bonus EXP penyelesaian lantai +${extraFloorExp} EXP!`, 'text-emerald-300');
            }

            const floorCfg = getTowerFloorCfg(b.floor);
            const goldMult = 1 + (stKill.goldMultBonus || 0);
            const fallbackIntended = Math.max(1, Math.round(((50 + b.floor * 25) * (firstTimeClear ? 1 : 0.5) * advMult - 2) * goldMult));
            const intendedGold = floorCfg && Number(floorCfg.rewardGold) >= 0
                ? Math.floor(Number(floorCfg.rewardGold))
                : fallbackIntended;
            const starReward = (floorCfg && Number(floorCfg.starReward) > 0)
                ? Math.floor(Number(floorCfg.starReward))
                : ((m.isBoss || b.floor % 10 === 0) ? 2 : 1);

            char.sealed = (char.sealed || 0) + 1;
            if (firstTimeClear) {
                char.clearedFloors.push(b.floor);
                char.clearedFloors.sort((a, z) => a - z);
            }
            char.unlockedFloor = computeSequentialUnlockedFloor(char.clearedFloors);

            let goldGain = 0;
            let poolDepleted = false;
            const accId = typeof ensureSyncAccountId === 'function' ? ensureSyncAccountId() : '';
            if (isValidAltaAccountId(accId)) {
                try {
                    if (typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.uploadSaveToKv === 'function') {
                        await ALTA_CLOUD_KEY.uploadSaveToKv({ immediate: true, forceKv: true }).catch(() => {});
                    }
                    const claimRes = await fetch('https://alta-social-backend.opguwehmc.workers.dev/api/tower/claim', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            accountId: accId,
                            towerId: b.towerId || selectedTowerId || 'main',
                            floor: b.floor,
                            rewardGold: intendedGold,
                            expReward: expGain + extraFloorExp,
                            starReward,
                            claimedGold: intendedGold
                        })
                    });
                    const claimData = await claimRes.json().catch(() => ({}));
                    if (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.checkCheatResponse(claimData, claimRes.status)) {
                        return;
                    }
                    if (claimRes.ok && claimData.ok) {
                        goldGain = Math.max(0, Math.floor(Number(claimData.awardedGold) || 0));
                        poolDepleted = Boolean(claimData.poolDepleted) || goldGain <= 0;
                        char.gold = Math.max(0, Math.floor(Number(claimData.gold) || 0));
                        if (claimData.rankTier) char.rankTier = String(claimData.rankTier).toUpperCase();
                        if (claimData.rankStars !== undefined) char.rankStars = Math.max(0, parseInt(claimData.rankStars, 10) || 0);
                        if (claimData.vault && typeof ALTA_ECOSYSTEM !== 'undefined') ALTA_ECOSYSTEM.setVault(claimData.vault);
                        if (typeof ALTA_ECOSYSTEM !== 'undefined') {
                            ALTA_ECOSYSTEM.normalizePlayerRankStars(char);
                            ALTA_ECOSYSTEM.renderRankBadges();
                        }
                    } else {
                        poolDepleted = true;
                        char.rankStars = Math.max(0, parseInt(char.rankStars, 10) || 0) + starReward;
                        if (typeof ALTA_ECOSYSTEM !== 'undefined') {
                            ALTA_ECOSYSTEM.normalizePlayerRankStars(char);
                            ALTA_ECOSYSTEM.renderRankBadges();
                        }
                    }
                } catch (err) {
                    poolDepleted = true;
                    char.rankStars = Math.max(0, parseInt(char.rankStars, 10) || 0) + starReward;
                    if (typeof ALTA_ECOSYSTEM !== 'undefined') {
                        ALTA_ECOSYSTEM.normalizePlayerRankStars(char);
                        ALTA_ECOSYSTEM.renderRankBadges();
                    }
                }
            }

            if (floorCfg && floorCfg.bonusDropItemId) {
                const bonusIt = ITEM_CATALOG.find(x => x.id === floorCfg.bonusDropItemId);
                if (bonusIt && !char.items.includes(bonusIt.id)) {
                    char.items.push(bonusIt.id);
                    appendBattleLog(`🎁 [Bonus Lantai] Memperoleh Relik: ${bonusIt.name}!`, 'text-amber-300 font-bold');
                }
            }
            if (poolDepleted || goldGain <= 0) {
                appendBattleLog(`🪙 Kas Menara kosong → 0 Gold! (+${expGain} EXP & +${starReward}⭐ Bintang Rank tetap cair!)`, 'text-amber-300 font-bold');
            } else {
                appendBattleLog(`🪙 +${goldGain} Gold & +${starReward}⭐ Bintang Rank diterima dari Kas Menara!`, 'text-amber-300 font-bold');
            }
            if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playCombat('victory');

            triggerArenaImpact(`🏆 LANTAI ${b.floor} SELESAI! (+${expGain} EXP • +${starReward}⭐)`, 'bg-amber-950/95 border-amber-400 text-amber-200', true);
            appendBattleLog(`PENGUASA LANTAI ${m.name} tumbang (+${expGain} EXP)! Seluruh ${totalWaves} monster Lantai ${b.floor} selesai & tersimpan permanen!`, 'text-amber-300 font-bold');
            addLog(`${char.name} menyelesaikan seluruh ${totalWaves} gelombang Menara Lantai ${b.floor} (${m.name}) (+${goldGain} Gold, +${starReward}⭐).`, 'combat');

            // Kebangkitan Skill Khusus tiap kelipatan Lantai 10
            if (firstTimeClear && b.floor % 10 === 0) {
                const rewardSk = BOSS_AWAKENED_SKILLS.find(s => s.floor === b.floor);
                if (rewardSk && !hasCatalogSkill(char, rewardSk)) {
                    addCatalogSkill(char, rewardSk);
                    appendBattleLog(`KEBANGKITAN PENGUASA LANTAI ${b.floor}: Memperoleh [${rewardSk.tier}] ${rewardSk.name}!`, 'text-purple-300 font-bold');
                    addLog(`[OTAK AI] ${char.name} membangkitkan [${rewardSk.tier}] ${rewardSk.name} setelah menaklukkan Lantai ${b.floor}!`, 'ai');
                }
            }

            const postSt = computeStats(char);
            if (postSt.isDungeonSealed) {
                wasDungeonSealed = true;
                appendBattleLog(`[PERINGATAN] HP di bawah 35% (${char.hp}/${postSt.maxHp}). Segel sementara Menara aktif setelah keluar arena!`, 'text-amber-300 font-bold');
            }

            flushSave({ userAction: true, pillar: 'combat_clear', reason: `Menaklukkan Penguasa Lantai ${b.floor}` });
            if (typeof ALTA_GDRIVE_SYNC !== 'undefined') ALTA_GDRIVE_SYNC.notifyMilestone('floor_clear');
            renderStatic();

            const btAct = document.getElementById('bt-actions');
            const btPost = document.getElementById('bt-post-actions');
            if (btAct) btAct.classList.add('hidden');
            if (btPost) btPost.classList.remove('hidden');

            const clearSub = document.getElementById('bt-floor-clear-sub');
            const nextBtn = document.getElementById('btn-next-floor');
            const goldSummary = goldGain > 0 ? `🪙 +${goldGain} Gold` : `🪙 0 Gold (Kas Menara kosong)`;

            if (b.floor < 100) {
                if (clearSub) clearSub.textContent = `${goldSummary} • +${starReward}⭐. Progres Lantai ${b.floor} tersimpan. Lantai ${b.floor + 1} kini terbuka!`;
                if (nextBtn) {
                    if (postSt.isDungeonSealed) {
                        nextBtn.classList.add('hidden');
                    } else {
                        nextBtn.classList.remove('hidden');
                        nextBtn.textContent = `⚔ Lanjut ke Lantai ${b.floor + 1} →`;
                    }
                }
            } else {
                if (clearSub) clearSub.textContent = `${goldSummary} • +${starReward}⭐. SELURUH 100 LANTAI MENARA ALTA TELAH DITAKLUKKAN! Ujian Puncak (Lv. 101–120) kini terbuka.`;
                if (nextBtn) nextBtn.classList.add('hidden');
            }
        }

        function returnToDungeonLobby() {
            stopAutoWave();
            if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.cleanupAudio('exit_menara_arena');
            const st = computeStats(worldState.player);
            worldState.activeBattle = null;
            saveState();
            if (st.isDungeonSealed) {
                switchView('status');
                showToast(`MENARA DISEGEL SEMENTARA! Pulihkan HP hingga 35%.`, true);
                return;
            }
            document.getElementById('dungeon-arena').classList.add('hidden');
            document.getElementById('dungeon-lobby').classList.remove('hidden');
            previewFloor(selectedFloor);
        }

        function advanceNextFloor() {
            const b = worldState.activeBattle;
            if (!b) return;
            const st = computeStats(worldState.player);
            if (st.isDungeonSealed) {
                returnToDungeonLobby();
                return;
            }
            selectedFloor = Math.min(100, b.floor + 1);
            startDungeonBattle(true);
        }

