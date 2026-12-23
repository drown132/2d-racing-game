// Procedural Web Audio engine (contracts/module-contracts.md §7, research.md R-18).
// One lazily created AudioContext, unlocked only by the first user gesture.
// Graph: sources -> category gains (music / sfx, with toggle mutes) -> master
// gain -> destination. Engine, brake and nitro loops are persistent nodes
// whose parameters are updated in place; music is sequenced by a lightweight
// lookahead scheduler; event effects are synthesized on demand.

import defaultConfig from '../config/index.js';

export const MUSIC_LOOKAHEAD_SECONDS = 0.15;
export const MUSIC_SCHEDULER_INTERVAL_MS = 25;

// Three distinct procedural loops. Each context has its own tempo and
// lead/bass timbre pair so the active context is audibly and structurally
// distinguishable.
export const MUSIC_PATTERNS = {
  menu: {
    stepDuration: 0.3,
    leadType: 'triangle',
    bassType: 'sine',
    leadGain: 0.07,
    bassGain: 0.09,
    lead: [329.63, 392.0, 440.0, 392.0, 329.63, 293.66, 261.63, 293.66],
    bass: [164.81, 164.81, 196.0, 196.0, 130.81, 130.81, 146.83, 146.83],
  },
  racing: {
    stepDuration: 0.18,
    leadType: 'sawtooth',
    bassType: 'square',
    leadGain: 0.05,
    bassGain: 0.065,
    lead: [
      440.0, 523.25, 659.25, 523.25, 440.0, 392.0, 349.23, 392.0, 440.0, 523.25, 587.33,
      659.25, 587.33, 523.25, 440.0, 392.0,
    ],
    bass: [
      110.0, 110.0, 130.81, 130.81, 98.0, 98.0, 110.0, 110.0, 110.0, 110.0, 130.81, 130.81,
      146.83, 146.83, 110.0, 110.0,
    ],
  },
  championship: {
    stepDuration: 0.22,
    leadType: 'square',
    bassType: 'triangle',
    leadGain: 0.055,
    bassGain: 0.085,
    lead: [392.0, 493.88, 587.33, 783.99, 659.25, 587.33, 493.88, 587.33],
    bass: [98.0, 98.0, 123.47, 123.47, 130.81, 130.81, 98.0, 98.0],
  },
};

const VALID_CONTEXTS = new Set(['menu', 'racing', 'championship']);

const DEFAULT_AUDIO_SETTINGS = {
  masterVolume: 0.8,
  musicVolume: 0.7,
  sfxVolume: 0.8,
  musicEnabled: true,
  sfxEnabled: true,
};

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function clamp01(value) {
  return clamp(value, 0, 1);
}

function defaultAudioContextFactory() {
  const Ctor =
    typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;
  if (typeof Ctor !== 'function') {
    throw new Error('Web Audio API is not available');
  }
  return new Ctor();
}

export class AudioManager {
  constructor({ config: cfg = defaultConfig, audioContextFactory = null, eventBus = null } = {}) {
    this.config = cfg;
    this.eventBus = eventBus;
    this._factory =
      typeof audioContextFactory === 'function' ? audioContextFactory : defaultAudioContextFactory;

    const defaults = { ...DEFAULT_AUDIO_SETTINGS };
    const cfgSettings = cfg?.settings || {};
    this.settings = {
      masterVolume: Number.isFinite(cfgSettings.masterVolume)
        ? clamp01(cfgSettings.masterVolume)
        : defaults.masterVolume,
      musicVolume: Number.isFinite(cfgSettings.musicVolume)
        ? clamp01(cfgSettings.musicVolume)
        : defaults.musicVolume,
      sfxVolume: Number.isFinite(cfgSettings.sfxVolume)
        ? clamp01(cfgSettings.sfxVolume)
        : defaults.sfxVolume,
      musicEnabled:
        typeof cfgSettings.musicEnabled === 'boolean'
          ? cfgSettings.musicEnabled
          : defaults.musicEnabled,
      sfxEnabled:
        typeof cfgSettings.sfxEnabled === 'boolean' ? cfgSettings.sfxEnabled : defaults.sfxEnabled,
    };

    this.ctx = null;
    this.unlocked = false;
    this.disposed = false;
    this.lastError = null;

    this.masterGain = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.engineGain = null;
    this.brakeGain = null;
    this.nitroGain = null;
    this.engineFilter = null;
    this.brakeFilter = null;
    this.nitroFilter = null;
    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.brakeSource = null;
    this.nitroSource = null;
    this.noiseBuffer = null;

    this.engineState = {
      active: false,
      speedRatio: 0,
      throttle: 0,
      braking: 0,
    };
    this.nitroActive = false;

    this.musicContext = null;
    this._musicTimer = null;
    this._musicNextTime = 0;
    this._musicStepIndex = 0;
  }

  // ---- Public API ----

  isUnlocked() {
    return this.unlocked && !this.disposed;
  }

  getMusicContext() {
    return this.musicContext;
  }

  getSettings() {
    return { ...this.settings };
  }

  applySettings(settings = {}) {
    if (settings && typeof settings === 'object') {
      if (Number.isFinite(settings.masterVolume)) {
        this.settings.masterVolume = clamp01(settings.masterVolume);
      }
      if (Number.isFinite(settings.musicVolume)) {
        this.settings.musicVolume = clamp01(settings.musicVolume);
      }
      if (Number.isFinite(settings.sfxVolume)) {
        this.settings.sfxVolume = clamp01(settings.sfxVolume);
      }
      if (typeof settings.musicEnabled === 'boolean') {
        this.settings.musicEnabled = settings.musicEnabled;
      }
      if (typeof settings.sfxEnabled === 'boolean') {
        this.settings.sfxEnabled = settings.sfxEnabled;
      }
    }
    if (!this.disposed) this._applyGains();
    return this.getSettings();
  }

  unlock() {
    if (this.disposed || this.unlocked) return false;
    let ctx = null;
    try {
      ctx = this._factory();
    } catch (error) {
      this.lastError = error;
      return false;
    }
    if (!ctx) return false;

    this.ctx = ctx;
    this.unlocked = true;

    try {
      const resumed = ctx.resume?.();
      if (resumed && typeof resumed.catch === 'function') resumed.catch(() => {});
    } catch (error) {
      this.lastError = error;
    }

    this._setupGraph();
    this._applyGains();
    this._applyEngineState();
    this._applyNitro();

    if (this.musicContext) this._restartMusicScheduler();
    return true;
  }

  setMusicContext(context) {
    if (context !== null && !VALID_CONTEXTS.has(context)) return false;
    if (this.disposed) return false;
    if (this.musicContext === context) return false;
    this.musicContext = context;
    if (this.unlocked) this._restartMusicScheduler();
    return true;
  }

  setEngineState(state = {}) {
    const next = state && typeof state === 'object' ? state : {};
    this.engineState = {
      active: !!next.active,
      speedRatio: clamp(Number(next.speedRatio) || 0, 0, 1),
      throttle: clamp(Number(next.throttle) || 0, 0, 1),
      braking: clamp(Number(next.braking) || 0, 0, 1),
    };
    if (!this.disposed && this.unlocked) this._applyEngineState();
  }

  setNitroActive(active) {
    this.nitroActive = !!active;
    if (!this.disposed && this.unlocked) this._applyNitro();
  }

  playCollision(impactSpeed) {
    if (!this._canPlaySfx()) return false;
    const now = this._now();
    const speed = clamp(Number(impactSpeed) || 0, 0, 400);
    const intensity = speed / 400;

    const source = this.ctx.createBufferSource();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    source.buffer = this.noiseBuffer;
    source.loop = false;
    filter.type = 'lowpass';
    filter.frequency.value = 2000 - 1400 * intensity;
    filter.Q.value = 0.8;

    const peak = 0.12 + 0.5 * intensity;
    const duration = 0.12 + 0.3 * intensity;
    gain.gain.setValueAtTime(peak, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxBus);
    source.start(now);
    source.stop(now + duration);
    return true;
  }

  playCountdownTick(tick) {
    if (!this._canPlaySfx()) return false;
    const value = Number(tick);
    const frequency =
      value === 3 ? 392 : value === 2 ? 523.25 : value === 1 ? 659.25 : 440;
    this._playSfxTone({
      frequency,
      type: 'square',
      startTime: this._now(),
      duration: 0.16,
      peak: 0.16,
    });
    return true;
  }

  playRaceGo() {
    if (!this._canPlaySfx()) return false;
    const now = this._now();
    this._playSfxTone({
      frequency: 880,
      type: 'square',
      startTime: now,
      duration: 0.42,
      peak: 0.2,
    });
    this._playSfxTone({
      frequency: 1318.51,
      type: 'triangle',
      startTime: now,
      duration: 0.42,
      peak: 0.12,
    });
    return true;
  }

  playRaceComplete() {
    if (!this._canPlaySfx()) return false;
    const now = this._now();
    const notes = [
      { frequency: 523.25, offset: 0, duration: 0.22 },
      { frequency: 659.25, offset: 0.14, duration: 0.22 },
      { frequency: 783.99, offset: 0.28, duration: 0.22 },
      { frequency: 1046.5, offset: 0.42, duration: 0.5 },
    ];
    for (const note of notes) {
      this._playSfxTone({
        frequency: note.frequency,
        type: 'triangle',
        startTime: now + note.offset,
        duration: note.duration,
        peak: 0.18,
      });
    }
    return true;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.unlocked = false;
    this._clearMusicTimer();

    for (const osc of [this.engineOsc1, this.engineOsc2]) {
      try {
        osc?.stop?.();
      } catch {
        /* ignore */
      }
    }
    for (const source of [this.brakeSource, this.nitroSource]) {
      try {
        source?.stop?.();
      } catch {
        /* ignore */
      }
    }

    const ctx = this.ctx;
    try {
      const closed = ctx?.close?.();
      if (closed && typeof closed.catch === 'function') closed.catch(() => {});
    } catch {
      /* ignore */
    }

    this.ctx = null;
    this.masterGain = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.engineGain = null;
    this.brakeGain = null;
    this.nitroGain = null;
    this.engineFilter = null;
    this.brakeFilter = null;
    this.nitroFilter = null;
    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.brakeSource = null;
    this.nitroSource = null;
    this.noiseBuffer = null;
  }

  // ---- Internal: graph setup ----

  _setupGraph() {
    const ctx = this.ctx;

    const master = ctx.createGain();
    master.gain.value = this.settings.masterVolume;
    master.connect(ctx.destination);
    this.masterGain = master;

    const musicBus = ctx.createGain();
    musicBus.gain.value = this.settings.musicEnabled ? this.settings.musicVolume : 0;
    musicBus.connect(master);
    this.musicBus = musicBus;

    const sfxBus = ctx.createGain();
    sfxBus.gain.value = this.settings.sfxEnabled ? this.settings.sfxVolume : 0;
    sfxBus.connect(master);
    this.sfxBus = sfxBus;

    // Persistent SFX loop gains (created first so their routing is stable).
    const engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineGain.connect(sfxBus);
    this.engineGain = engineGain;

    const brakeGain = ctx.createGain();
    brakeGain.gain.value = 0;
    brakeGain.connect(sfxBus);
    this.brakeGain = brakeGain;

    const nitroGain = ctx.createGain();
    nitroGain.gain.value = 0;
    nitroGain.connect(sfxBus);
    this.nitroGain = nitroGain;

    // One shared noise buffer for collision bursts and looping brake/nitro noise.
    const sampleRate = Number.isFinite(ctx.sampleRate) ? ctx.sampleRate : 44100;
    const bufferLength = Math.max(1, Math.floor(sampleRate * 0.6));
    const noiseBuffer = ctx.createBuffer(1, bufferLength, sampleRate);
    const noiseData = noiseBuffer.getChannelData(0);
    let seed = 0x1a2b3c4d;
    for (let i = 0; i < noiseData.length; i += 1) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      noiseData[i] = seed / 2147483648 - 1;
    }
    this.noiseBuffer = noiseBuffer;

    // Engine: oscillator pair -> low-pass -> engine gain.
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 350;
    engineFilter.Q.value = 1.2;
    engineFilter.connect(engineGain);
    this.engineFilter = engineFilter;

    const now = this._now();
    const engineOsc1 = ctx.createOscillator();
    engineOsc1.type = 'sawtooth';
    engineOsc1.frequency.value = 55;
    engineOsc1.connect(engineFilter);
    engineOsc1.start(now);
    this.engineOsc1 = engineOsc1;

    const engineOsc2 = ctx.createOscillator();
    engineOsc2.type = 'square';
    engineOsc2.frequency.value = 84.5;
    engineOsc2.connect(engineFilter);
    engineOsc2.start(now);
    this.engineOsc2 = engineOsc2;

    // Brake: looping filtered noise -> brake gain.
    const brakeFilter = ctx.createBiquadFilter();
    brakeFilter.type = 'lowpass';
    brakeFilter.frequency.value = 900;
    brakeFilter.Q.value = 0.7;
    brakeFilter.connect(brakeGain);
    this.brakeFilter = brakeFilter;

    const brakeSource = ctx.createBufferSource();
    brakeSource.buffer = noiseBuffer;
    brakeSource.loop = true;
    brakeSource.connect(brakeFilter);
    brakeSource.start(now);
    this.brakeSource = brakeSource;

    // Nitro: looping band-passed noise -> nitro gain.
    const nitroFilter = ctx.createBiquadFilter();
    nitroFilter.type = 'bandpass';
    nitroFilter.frequency.value = 1400;
    nitroFilter.Q.value = 0.7;
    nitroFilter.connect(nitroGain);
    this.nitroFilter = nitroFilter;

    const nitroSource = ctx.createBufferSource();
    nitroSource.buffer = noiseBuffer;
    nitroSource.loop = true;
    nitroSource.connect(nitroFilter);
    nitroSource.start(now);
    this.nitroSource = nitroSource;
  }

  _applyGains() {
    if (!this.unlocked || !this.masterGain) return;
    this.masterGain.gain.value = this.settings.masterVolume;
    this.musicBus.gain.value = this.settings.musicEnabled ? this.settings.musicVolume : 0;
    this.sfxBus.gain.value = this.settings.sfxEnabled ? this.settings.sfxVolume : 0;
  }

  _applyEngineState() {
    if (!this.engineGain || !this.engineOsc1 || !this.engineOsc2 || !this.engineFilter) return;
    const { active, speedRatio, throttle, braking } = this.engineState;
    const engineLevel = active
      ? (0.05 + 0.12 * speedRatio + 0.1 * throttle) * (1 - 0.35 * braking)
      : 0;
    this.engineGain.gain.value = engineLevel;
    this.brakeGain.gain.value = active ? 0.16 * braking : 0;

    const baseFrequency = 55 + 130 * speedRatio + 30 * throttle;
    this.engineOsc1.frequency.value = baseFrequency;
    this.engineOsc2.frequency.value = baseFrequency * 1.5 + 2;
    this.engineFilter.frequency.value = 300 + 1400 * speedRatio + 400 * throttle;
  }

  _applyNitro() {
    if (!this.nitroGain) return;
    this.nitroGain.gain.value = this.nitroActive ? 0.14 : 0;
    if (this.nitroSource) {
      this.nitroSource.playbackRate.value = this.nitroActive ? 1.4 : 1;
    }
    if (this.nitroFilter) {
      this.nitroFilter.frequency.value = this.nitroActive ? 1800 : 1400;
    }
  }

  // ---- Internal: SFX ----

  _now() {
    const time = this.ctx?.currentTime;
    return Number.isFinite(time) ? time : 0;
  }

  _canPlaySfx() {
    return !this.disposed && this.unlocked && this.settings.sfxEnabled && !!this.sfxBus;
  }

  _playSfxTone({ frequency, type = 'sine', startTime, duration, peak }) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(peak, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(startTime);
    osc.stop(startTime + duration);
    return osc;
  }

  // ---- Internal: music lookahead scheduler ----

  _clearMusicTimer() {
    if (this._musicTimer !== null) {
      clearInterval(this._musicTimer);
      this._musicTimer = null;
    }
  }

  _restartMusicScheduler() {
    this._clearMusicTimer();
    if (this.disposed || !this.unlocked || !this.musicContext || !this.ctx) return;
    this._musicNextTime = this._now();
    this._musicStepIndex = 0;
    this._scheduleMusic();
    this._musicTimer = setInterval(
      () => this._scheduleMusic(),
      MUSIC_SCHEDULER_INTERVAL_MS,
    );
  }

  _scheduleMusic() {
    if (this.disposed || !this.unlocked || !this.musicContext || !this.ctx) return;
    const pattern = MUSIC_PATTERNS[this.musicContext];
    if (!pattern) return;
    const horizon = this._now() + MUSIC_LOOKAHEAD_SECONDS;
    let guard = 0;
    while (this._musicNextTime < horizon - 1e-9 && guard < 64) {
      this._scheduleMusicStep(pattern, this._musicStepIndex, this._musicNextTime);
      this._musicNextTime += pattern.stepDuration;
      const cycle = Math.max(pattern.lead.length, pattern.bass.length, 1);
      this._musicStepIndex = (this._musicStepIndex + 1) % cycle;
      guard += 1;
    }
  }

  _scheduleMusicStep(pattern, stepIndex, startTime) {
    const leadFrequency = pattern.lead[stepIndex % pattern.lead.length];
    const bassFrequency = pattern.bass[stepIndex % pattern.bass.length];
    if (leadFrequency) {
      this._scheduleMusicNote({
        frequency: leadFrequency,
        type: pattern.leadType,
        startTime,
        duration: pattern.stepDuration * 0.85,
        peak: pattern.leadGain,
      });
    }
    if (bassFrequency) {
      this._scheduleMusicNote({
        frequency: bassFrequency,
        type: pattern.bassType,
        startTime,
        duration: pattern.stepDuration * 0.95,
        peak: pattern.bassGain,
      });
    }
  }

  _scheduleMusicNote({ frequency, type, startTime, duration, peak }) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(peak, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    osc.connect(gain);
    gain.connect(this.musicBus);
    osc.start(startTime);
    osc.stop(startTime + duration);
  }
}

export default AudioManager;
