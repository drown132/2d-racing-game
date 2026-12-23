import { describe, it, expect, vi, afterEach } from 'vitest';
import config from '../../src/config/index.js';
import { AudioManager, MUSIC_PATTERNS } from '../../src/systems/AudioManager.js';

// ---------------------------------------------------------------------------
// Minimal deterministic Web Audio mock (no real AudioContext in Node).
// ---------------------------------------------------------------------------

class FakeParam {
  constructor(value) {
    this.value = value;
    this.events = [];
  }
  setValueAtTime(value, time) {
    this.value = value;
    this.events.push({ type: 'set', value, time });
    return this;
  }
  linearRampToValueAtTime(value, time) {
    this.value = value;
    this.events.push({ type: 'linear', value, time });
    return this;
  }
  exponentialRampToValueAtTime(value, time) {
    this.value = value;
    this.events.push({ type: 'exponential', value, time });
    return this;
  }
  setTargetAtTime(value, time, constant) {
    this.value = value;
    this.events.push({ type: 'target', value, time, constant });
    return this;
  }
  cancelScheduledValues(time) {
    this.events.push({ type: 'cancel', time });
    return this;
  }
  peak() {
    return Math.max(this.value, ...this.events.map((event) => Number(event.value) || 0));
  }
}

class FakeNode {
  constructor(ctx, kind) {
    this.ctx = ctx;
    this.kind = kind;
    this.connections = [];
    this.disconnected = false;
  }
  connect(dest) {
    this.connections.push(dest);
    return dest;
  }
  disconnect() {
    this.disconnected = true;
  }
}

class FakeGain extends FakeNode {
  constructor(ctx) {
    super(ctx, 'gain');
    this.gain = new FakeParam(1);
  }
}

class FakeOscillator extends FakeNode {
  constructor(ctx) {
    super(ctx, 'oscillator');
    this.type = 'sine';
    this.frequency = new FakeParam(440);
    this.detune = new FakeParam(0);
    this.started = false;
    this.startTime = null;
    this.stopCalls = [];
  }
  start(time = 0) {
    this.started = true;
    this.startTime = time;
  }
  stop(time = 0) {
    this.stopCalls.push(time);
  }
}

class FakeFilter extends FakeNode {
  constructor(ctx) {
    super(ctx, 'filter');
    this.type = 'lowpass';
    this.frequency = new FakeParam(350);
    this.Q = new FakeParam(1);
    this.gain = new FakeParam(0);
  }
}

class FakeBufferSource extends FakeNode {
  constructor(ctx) {
    super(ctx, 'bufferSource');
    this.buffer = null;
    this.loop = false;
    this.playbackRate = new FakeParam(1);
    this.started = false;
    this.startTime = null;
    this.stopCalls = [];
  }
  start(time = 0) {
    this.started = true;
    this.startTime = time;
  }
  stop(time = 0) {
    this.stopCalls.push(time);
  }
}

class FakeAudioContext {
  constructor() {
    this.destination = { id: 'destination', kind: 'destination' };
    this.state = 'suspended';
    this.sampleRate = 44100;
    this.currentTime = 0;
    this.resumeCalls = 0;
    this.closeCalls = 0;
    this.created = {
      gain: [],
      oscillator: [],
      filter: [],
      bufferSource: [],
      buffer: [],
    };
  }
  createGain() {
    const node = new FakeGain(this);
    this.created.gain.push(node);
    return node;
  }
  createOscillator() {
    const node = new FakeOscillator(this);
    this.created.oscillator.push(node);
    return node;
  }
  createBiquadFilter() {
    const node = new FakeFilter(this);
    this.created.filter.push(node);
    return node;
  }
  createBufferSource() {
    const node = new FakeBufferSource(this);
    this.created.bufferSource.push(node);
    return node;
  }
  createBuffer(channels, length, sampleRate) {
    const channelData = Array.from({ length: channels }, () => new Float32Array(length));
    const buffer = {
      numberOfChannels: channels,
      length,
      sampleRate,
      getChannelData: (channel) => channelData[channel],
    };
    this.created.buffer.push(buffer);
    return buffer;
  }
  resume() {
    this.resumeCalls += 1;
    this.state = 'running';
    return Promise.resolve();
  }
  close() {
    this.closeCalls += 1;
    this.state = 'closed';
    return Promise.resolve();
  }
}

const managers = [];

function createHarness() {
  const ctx = new FakeAudioContext();
  const factory = vi.fn(() => ctx);
  const manager = new AudioManager({ config, audioContextFactory: factory });
  managers.push(manager);
  return { ctx, factory, manager };
}

afterEach(() => {
  while (managers.length > 0) {
    const manager = managers.pop();
    try {
      manager.dispose();
    } catch {
      /* ignore */
    }
  }
  vi.useRealTimers();
});

function findBuses(ctx) {
  const master = ctx.created.gain.find((node) => node.connections.includes(ctx.destination));
  expect(master).toBeTruthy();
  const buses = ctx.created.gain.filter((node) => node.connections.includes(master));
  expect(buses).toHaveLength(2);
  return { master, musicBus: buses[0], sfxBus: buses[1] };
}

function reaches(node, target, seen = new Set()) {
  if (!node || !Array.isArray(node.connections) || seen.has(node)) return false;
  seen.add(node);
  for (const dest of node.connections) {
    if (dest === target) return true;
    if (dest && typeof dest === 'object' && reaches(dest, target, seen)) return true;
  }
  return false;
}

function persistentOscillators(ctx) {
  return ctx.created.oscillator.filter((osc) => osc.started && osc.stopCalls.length === 0);
}

function persistentSfxGains(ctx) {
  const { sfxBus } = findBuses(ctx);
  return ctx.created.gain.filter((gain) => gain.connections.includes(sfxBus)).slice(0, 3);
}

function musicNotes(ctx) {
  const { musicBus } = findBuses(ctx);
  return ctx.created.oscillator.filter(
    (osc) => osc.started && osc.stopCalls.length > 0 && reaches(osc, musicBus),
  );
}

function sfxOscillators(ctx) {
  const { sfxBus } = findBuses(ctx);
  return ctx.created.oscillator.filter(
    (osc) => osc.started && osc.stopCalls.length > 0 && reaches(osc, sfxBus),
  );
}

function nodeCounts(ctx) {
  return {
    gain: ctx.created.gain.length,
    oscillator: ctx.created.oscillator.length,
    filter: ctx.created.filter.length,
    bufferSource: ctx.created.bufferSource.length,
    buffer: ctx.created.buffer.length,
  };
}

const DEFAULT_SETTINGS = {
  masterVolume: 0.8,
  musicVolume: 0.7,
  sfxVolume: 0.8,
  musicEnabled: true,
  sfxEnabled: true,
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('AudioManager', () => {
  it('creates no AudioContext or sound before unlock and starts pending music on the first unlock only', () => {
    const { ctx, factory, manager } = createHarness();

    manager.applySettings({
      masterVolume: 0.5,
      musicVolume: 0.4,
      sfxVolume: 0.3,
      musicEnabled: true,
      sfxEnabled: true,
    });
    manager.setMusicContext('menu');
    manager.setEngineState({ active: true, speedRatio: 0.8, throttle: 1, braking: 0 });
    manager.setNitroActive(true);

    expect(manager.isUnlocked()).toBe(false);
    expect(manager.playCollision(120)).toBe(false);
    expect(manager.playCountdownTick(3)).toBe(false);
    expect(manager.playRaceGo()).toBe(false);
    expect(manager.playRaceComplete()).toBe(false);
    expect(factory).not.toHaveBeenCalled();
    expect(ctx.created.gain).toHaveLength(0);
    expect(ctx.created.oscillator).toHaveLength(0);

    expect(manager.unlock()).toBe(true);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(ctx.resumeCalls).toBe(1);
    expect(manager.isUnlocked()).toBe(true);
    expect(manager.getMusicContext()).toBe('menu');

    const { master, musicBus, sfxBus } = findBuses(ctx);
    expect(master.gain.value).toBeCloseTo(0.5, 9);
    expect(musicBus.gain.value).toBeCloseTo(0.4, 9);
    expect(sfxBus.gain.value).toBeCloseTo(0.3, 9);

    // Pending menu context starts immediately and the stored engine/nitro state applies.
    expect(musicNotes(ctx).length).toBeGreaterThan(0);
    const [engineGain, brakeGain, nitroGain] = persistentSfxGains(ctx);
    expect(engineGain.gain.value).toBeGreaterThan(0);
    expect(brakeGain.gain.value).toBe(0);
    expect(nitroGain.gain.value).toBeGreaterThan(0);

    // First gesture only: later calls neither recreate the context nor resume again.
    expect(manager.unlock()).toBe(false);
    expect(manager.unlock()).toBe(false);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(ctx.resumeCalls).toBe(1);
  });

  it('routes category gains through master to destination and applies independent volumes and toggles', () => {
    const { ctx, manager } = createHarness();
    manager.unlock();
    const { master, musicBus, sfxBus } = findBuses(ctx);

    // Defaults from config.settings: master 0.8, music 0.7, SFX 0.8.
    expect(master.gain.value).toBeCloseTo(0.8, 9);
    expect(musicBus.gain.value).toBeCloseTo(0.7, 9);
    expect(sfxBus.gain.value).toBeCloseTo(0.8, 9);
    expect(master.connections).toEqual([ctx.destination]);

    // No non-master gain connects straight to the destination.
    const directToDestination = ctx.created.gain.filter(
      (gain) => gain !== master && gain.connections.includes(ctx.destination),
    );
    expect(directToDestination).toEqual([]);

    manager.applySettings({ ...DEFAULT_SETTINGS, masterVolume: 0.5 });
    expect(master.gain.value).toBeCloseTo(0.5, 9);
    expect(musicBus.gain.value).toBeCloseTo(0.7, 9);
    expect(sfxBus.gain.value).toBeCloseTo(0.8, 9);

    manager.applySettings({ ...DEFAULT_SETTINGS, masterVolume: 0.5, musicVolume: 0.25 });
    expect(master.gain.value).toBeCloseTo(0.5, 9);
    expect(musicBus.gain.value).toBeCloseTo(0.25, 9);
    expect(sfxBus.gain.value).toBeCloseTo(0.8, 9);

    manager.applySettings({ ...DEFAULT_SETTINGS, masterVolume: 0.5, musicVolume: 0.25, sfxVolume: 0.6 });
    expect(master.gain.value).toBeCloseTo(0.5, 9);
    expect(musicBus.gain.value).toBeCloseTo(0.25, 9);
    expect(sfxBus.gain.value).toBeCloseTo(0.6, 9);

    // Music toggle mutes only the music bus.
    manager.applySettings({
      ...DEFAULT_SETTINGS,
      masterVolume: 0.5,
      musicVolume: 0.25,
      sfxVolume: 0.6,
      musicEnabled: false,
    });
    expect(master.gain.value).toBeCloseTo(0.5, 9);
    expect(musicBus.gain.value).toBe(0);
    expect(sfxBus.gain.value).toBeCloseTo(0.6, 9);

    manager.applySettings({
      ...DEFAULT_SETTINGS,
      masterVolume: 0.5,
      musicVolume: 0.25,
      sfxVolume: 0.6,
      musicEnabled: true,
      sfxEnabled: false,
    });
    expect(musicBus.gain.value).toBeCloseTo(0.25, 9);
    expect(sfxBus.gain.value).toBe(0);

    manager.applySettings({
      ...DEFAULT_SETTINGS,
      masterVolume: 0.5,
      musicVolume: 0.25,
      sfxVolume: 0.6,
      musicEnabled: true,
      sfxEnabled: true,
    });
    expect(musicBus.gain.value).toBeCloseTo(0.25, 9);
    expect(sfxBus.gain.value).toBeCloseTo(0.6, 9);

    // Out-of-range values clamp; invalid/missing fields keep the previous valid value.
    manager.applySettings({ masterVolume: 2, musicVolume: -1, sfxVolume: Number.NaN });
    expect(master.gain.value).toBe(1);
    expect(musicBus.gain.value).toBe(0);
    expect(sfxBus.gain.value).toBeCloseTo(0.6, 9);
    expect(manager.getSettings()).toMatchObject({
      masterVolume: 1,
      musicVolume: 0,
      sfxVolume: 0.6,
      musicEnabled: true,
      sfxEnabled: true,
    });
  });

  it('updates persistent engine, braking and nitro loops in place with no per-frame node creation', () => {
    const { ctx, manager } = createHarness();
    manager.unlock();

    const { sfxBus } = findBuses(ctx);
    const [engineGain, brakeGain, nitroGain] = persistentSfxGains(ctx);
    const engineOscs = persistentOscillators(ctx);
    expect(engineOscs).toHaveLength(2);
    expect(engineGain.gain.value).toBe(0);
    expect(brakeGain.gain.value).toBe(0);
    expect(nitroGain.gain.value).toBe(0);

    const engineFilter = ctx.created.filter.find((filter) => filter.connections.includes(engineGain));
    expect(engineFilter).toBeTruthy();
    for (const osc of engineOscs) expect(osc.connections).toContain(engineFilter);
    expect(engineFilter.connections).toContain(engineGain);
    expect(engineGain.connections).toContain(sfxBus);

    const idleFreqs = engineOscs.map((osc) => osc.frequency.value);
    const idleGain = 0.04;

    manager.setEngineState({ active: true, speedRatio: 0, throttle: 0, braking: 0 });
    const idleEngineGain = engineGain.gain.value;
    expect(idleEngineGain).toBeGreaterThan(0);
    expect(brakeGain.gain.value).toBe(0);

    manager.setEngineState({ active: true, speedRatio: 0.5, throttle: 0.4, braking: 0 });
    const midEngineGain = engineGain.gain.value;
    const midFreqs = engineOscs.map((osc) => osc.frequency.value);
    expect(midEngineGain).toBeGreaterThan(idleEngineGain);
    expect(midFreqs[0]).toBeGreaterThan(idleFreqs[0]);
    expect(midFreqs[1]).toBeGreaterThan(idleFreqs[1]);

    manager.setEngineState({ active: true, speedRatio: 1, throttle: 1, braking: 0 });
    const fullEngineGain = engineGain.gain.value;
    const fullFreqs = engineOscs.map((osc) => osc.frequency.value);
    expect(fullEngineGain).toBeGreaterThan(midEngineGain);
    expect(fullFreqs[0]).toBeGreaterThan(midFreqs[0]);
    expect(fullFreqs[1]).toBeGreaterThan(midFreqs[1]);
    expect(engineFilter.frequency.value).toBeGreaterThan(0);

    // Braking adds a distinct brake layer and lowers engine load without new nodes.
    manager.setEngineState({ active: true, speedRatio: 1, throttle: 0, braking: 1 });
    expect(brakeGain.gain.value).toBeGreaterThan(0);
    expect(engineGain.gain.value).toBeLessThan(fullEngineGain);

    manager.setEngineState({ active: false, speedRatio: 1, throttle: 1, braking: 1 });
    expect(engineGain.gain.value).toBe(0);
    expect(brakeGain.gain.value).toBe(0);

    // Nitro loop toggles its persistent gain.
    manager.setNitroActive(true);
    expect(nitroGain.gain.value).toBeGreaterThan(0);
    manager.setNitroActive(false);
    expect(nitroGain.gain.value).toBe(0);

    const counts = nodeCounts(ctx);
    for (let i = 0; i < 240; i += 1) {
      manager.setEngineState({
        active: true,
        speedRatio: (i % 100) / 100,
        throttle: (i % 7) / 6,
        braking: i % 3 === 0 ? 1 : 0,
      });
      manager.setNitroActive(i % 2 === 0);
    }
    expect(nodeCounts(ctx)).toEqual(counts);
    expect(idleGain).toBeGreaterThan(0);
  });

  it('synthesizes countdown, GO, completion and collision effects routed through the SFX bus', () => {
    const { ctx, manager } = createHarness();
    manager.unlock();
    const { sfxBus } = findBuses(ctx);

    // Countdown ticks 3, 2, 1 use distinct ascending pitches.
    const tickFreqs = [];
    for (const tick of [3, 2, 1]) {
      const before = ctx.created.oscillator.length;
      expect(manager.playCountdownTick(tick)).toBe(true);
      const created = ctx.created.oscillator.slice(before);
      expect(created).toHaveLength(1);
      const [osc] = created;
      expect(osc.started).toBe(true);
      expect(osc.stopCalls).toHaveLength(1);
      expect(reaches(osc, sfxBus)).toBe(true);
      tickFreqs.push(osc.frequency.value);
    }
    expect(new Set(tickFreqs).size).toBe(3);
    expect(tickFreqs[0]).toBeLessThan(tickFreqs[1]);
    expect(tickFreqs[1]).toBeLessThan(tickFreqs[2]);

    // GO is a distinct start tone.
    const beforeGo = ctx.created.oscillator.length;
    expect(manager.playRaceGo()).toBe(true);
    const goOscs = ctx.created.oscillator.slice(beforeGo);
    expect(goOscs.length).toBeGreaterThanOrEqual(1);
    expect(goOscs.every((osc) => reaches(osc, sfxBus) && osc.stopCalls.length === 1)).toBe(true);
    expect(Math.max(...goOscs.map((osc) => osc.frequency.value))).toBeGreaterThan(tickFreqs[2]);

    // Race completion is a multi-note fanfare scheduled in sequence.
    const beforeComplete = ctx.created.oscillator.length;
    expect(manager.playRaceComplete()).toBe(true);
    const fanfare = ctx.created.oscillator.slice(beforeComplete);
    expect(fanfare.length).toBeGreaterThanOrEqual(4);
    expect(fanfare.every((osc) => reaches(osc, sfxBus))).toBe(true);
    const starts = fanfare.map((osc) => osc.startTime);
    for (let i = 1; i < starts.length; i += 1) {
      expect(starts[i]).toBeGreaterThanOrEqual(starts[i - 1]);
    }
    expect(Math.max(...starts)).toBeGreaterThan(Math.min(...starts));

    // Collision bursts scale with impact speed and use the shared noise buffer.
    const playCollision = (impactSpeed) => {
      const beforeSources = ctx.created.bufferSource.length;
      const beforeGains = ctx.created.gain.length;
      const beforeFilters = ctx.created.filter.length;
      expect(manager.playCollision(impactSpeed)).toBe(true);
      const source = ctx.created.bufferSource[beforeSources];
      const filter = ctx.created.filter[beforeFilters];
      const gain = ctx.created.gain[beforeGains];
      expect(source.buffer).toBe(ctx.created.buffer[0]);
      expect(reaches(source, sfxBus)).toBe(true);
      expect(source.started).toBe(true);
      expect(source.stopCalls).toHaveLength(1);
      return {
        peak: gain.gain.peak(),
        duration: source.stopCalls[0] - source.startTime,
        filterFrequency: filter.frequency.value,
      };
    };
    const soft = playCollision(60);
    const hard = playCollision(360);
    expect(soft.peak).toBeGreaterThan(0);
    expect(hard.peak).toBeGreaterThan(soft.peak);
    expect(hard.duration).toBeGreaterThan(soft.duration);
    expect(soft.filterFrequency).toBeGreaterThan(hard.filterFrequency);
  });

  it('sequences lookahead music loops for the three distinct contexts and switches immediately', () => {
    vi.useFakeTimers();
    const { ctx, factory, manager } = createHarness();

    manager.setMusicContext('racing');
    expect(factory).not.toHaveBeenCalled();
    manager.unlock();
    expect(manager.getMusicContext()).toBe('racing');

    const lookahead = 0.15;
    const initialNotes = musicNotes(ctx);
    expect(initialNotes.length).toBeGreaterThanOrEqual(2);
    expect(initialNotes.every((osc) => osc.startTime < lookahead + 1e-6)).toBe(true);
    expect(initialNotes.some((osc) => osc.type === MUSIC_PATTERNS.racing.leadType)).toBe(true);
    expect(initialNotes.some((osc) => osc.type === MUSIC_PATTERNS.racing.bassType)).toBe(true);

    // Lookahead timer schedules additional steps as the audio clock advances.
    ctx.currentTime = 0.5;
    const beforeAdvance = musicNotes(ctx).length;
    vi.advanceTimersByTime(50);
    const advancedNotes = musicNotes(ctx);
    expect(advancedNotes.length).toBeGreaterThan(beforeAdvance);
    const newNotes = advancedNotes.slice(beforeAdvance);
    expect(newNotes.every((osc) => osc.startTime < 0.5 + lookahead + 1e-6)).toBe(true);
    const previousMaxStart = Math.max(...initialNotes.map((osc) => osc.startTime));
    expect(newNotes.every((osc) => osc.startTime >= previousMaxStart)).toBe(true);

    // Switching context restarts the sequence with that loop's timbre and tempo.
    ctx.currentTime = 1.0;
    const beforeSwitch = ctx.created.oscillator.length;
    manager.setMusicContext('championship');
    expect(manager.getMusicContext()).toBe('championship');
    const switched = ctx.created.oscillator.slice(beforeSwitch);
    expect(switched.length).toBeGreaterThanOrEqual(2);
    expect(switched.some((osc) => osc.type === MUSIC_PATTERNS.championship.leadType)).toBe(true);
    expect(switched.some((osc) => osc.type === MUSIC_PATTERNS.championship.bassType)).toBe(true);
    expect(
      switched.every((osc) => osc.startTime >= 1.0 && osc.startTime < 1.0 + lookahead + 1e-6),
    ).toBe(true);

    // Re-requesting the same context is a no-op (no restart).
    const beforeSame = ctx.created.oscillator.length;
    manager.setMusicContext('championship');
    expect(ctx.created.oscillator.length).toBe(beforeSame);

    // null stops scheduling; switching again resumes.
    manager.setMusicContext(null);
    expect(manager.getMusicContext()).toBeNull();
    const beforeNull = ctx.created.oscillator.length;
    ctx.currentTime = 2.0;
    vi.advanceTimersByTime(200);
    expect(ctx.created.oscillator.length).toBe(beforeNull);

    ctx.currentTime = 2.1;
    const beforeMenu = ctx.created.oscillator.length;
    manager.setMusicContext('menu');
    const menuNotes = ctx.created.oscillator.slice(beforeMenu);
    expect(menuNotes.some((osc) => osc.type === MUSIC_PATTERNS.menu.leadType)).toBe(true);
    expect(menuNotes.some((osc) => osc.type === MUSIC_PATTERNS.menu.bassType)).toBe(true);

    // Three distinct loops (tempo and timbre).
    expect(Object.keys(MUSIC_PATTERNS).sort()).toEqual(['championship', 'menu', 'racing']);
    const durations = Object.values(MUSIC_PATTERNS).map((pattern) => pattern.stepDuration);
    expect(new Set(durations).size).toBe(3);
    const signatures = Object.values(MUSIC_PATTERNS).map(
      (pattern) => `${pattern.leadType}|${pattern.bassType}`,
    );
    expect(new Set(signatures).size).toBe(3);
  });

  it('silences only the toggled category while the muted music path keeps running', () => {
    vi.useFakeTimers();
    const { ctx, manager } = createHarness();
    manager.setMusicContext('menu');
    manager.unlock();
    const { master, musicBus, sfxBus } = findBuses(ctx);

    const musicBefore = musicNotes(ctx).length;
    manager.applySettings({ ...DEFAULT_SETTINGS, sfxEnabled: false });
    expect(sfxBus.gain.value).toBe(0);
    expect(musicBus.gain.value).toBeCloseTo(0.7, 9);
    expect(master.gain.value).toBeCloseTo(0.8, 9);

    const countsBefore = nodeCounts(ctx);
    expect(manager.playCollision(120)).toBe(false);
    expect(manager.playCountdownTick(3)).toBe(false);
    expect(manager.playRaceGo()).toBe(false);
    expect(manager.playRaceComplete()).toBe(false);
    expect(nodeCounts(ctx)).toEqual(countsBefore);

    // Music keeps scheduling while SFX is disabled.
    ctx.currentTime = 0.6;
    vi.advanceTimersByTime(50);
    expect(musicNotes(ctx).length).toBeGreaterThan(musicBefore);

    manager.applySettings({ ...DEFAULT_SETTINGS, sfxEnabled: true });
    expect(sfxBus.gain.value).toBeCloseTo(0.8, 9);
    expect(manager.playCountdownTick(3)).toBe(true);

    // Music off mutes only the music bus; its scheduler keeps running silently.
    const notesBeforeMuted = musicNotes(ctx).length;
    manager.applySettings({ ...DEFAULT_SETTINGS, musicEnabled: false });
    expect(musicBus.gain.value).toBe(0);
    expect(sfxBus.gain.value).toBeCloseTo(0.8, 9);
    expect(manager.playRaceGo()).toBe(true);

    ctx.currentTime = 1.4;
    vi.advanceTimersByTime(50);
    expect(musicNotes(ctx).length).toBeGreaterThan(notesBeforeMuted);
    expect(musicBus.gain.value).toBe(0);

    // Re-enabling restores the stored music volume without touching SFX.
    manager.applySettings({ ...DEFAULT_SETTINGS, musicEnabled: true });
    expect(musicBus.gain.value).toBeCloseTo(0.7, 9);
    expect(sfxBus.gain.value).toBeCloseTo(0.8, 9);
  });

  it('disposes cleanly: clears the scheduler, stops loops, closes the context and ignores later calls', () => {
    vi.useFakeTimers();
    const { ctx, factory, manager } = createHarness();
    manager.setMusicContext('menu');
    manager.unlock();

    ctx.currentTime = 0.7;
    vi.advanceTimersByTime(50);
    expect(musicNotes(ctx).length).toBeGreaterThan(0);

    const persistentOscs = persistentOscillators(ctx);
    const persistentSources = ctx.created.bufferSource.filter(
      (source) => source.started && source.stopCalls.length === 0,
    );
    expect(persistentOscs).toHaveLength(2);
    expect(persistentSources.length).toBeGreaterThanOrEqual(2);

    manager.dispose();
    expect(ctx.closeCalls).toBe(1);
    for (const osc of persistentOscs) expect(osc.stopCalls.length).toBeGreaterThan(0);
    for (const source of persistentSources) expect(source.stopCalls.length).toBeGreaterThan(0);
    expect(manager.isUnlocked()).toBe(false);

    const countsAfterDispose = nodeCounts(ctx);
    ctx.currentTime = 5;
    vi.advanceTimersByTime(1000);
    expect(nodeCounts(ctx)).toEqual(countsAfterDispose);

    // Idempotent disposal and inert post-dispose API.
    expect(() => manager.dispose()).not.toThrow();
    expect(manager.unlock()).toBe(false);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(manager.playCollision(100)).toBe(false);
    expect(manager.playCountdownTick(3)).toBe(false);
    expect(manager.playRaceGo()).toBe(false);
    expect(manager.playRaceComplete()).toBe(false);
    expect(() => manager.setEngineState({ active: true, speedRatio: 1, throttle: 1, braking: 0 })).not.toThrow();
    expect(() => manager.setNitroActive(true)).not.toThrow();
    expect(() => manager.applySettings(DEFAULT_SETTINGS)).not.toThrow();
    expect(() => manager.setMusicContext('racing')).not.toThrow();
    expect(nodeCounts(ctx)).toEqual(countsAfterDispose);
  });
});
