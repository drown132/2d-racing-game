import { test, expect } from '@playwright/test';
import config from '../../src/config/index.js';
import { MUSIC_PATTERNS } from '../../src/systems/AudioManager.js';
import { createDefaultSave, normalizeSaveData } from '../../src/systems/SaveManager.js';

const SAVE_KEY = 'top-down-racing.save';

const FAST_SOLO = {
  gameplay: {
    race: { laps: 1, aiCount: 0 },
    countdown: { stepSeconds: 0.05, goDisplaySeconds: 0.05 },
  },
};

const FAST_CHAMPIONSHIP = {
  gameplay: {
    race: { aiCount: 0 },
    countdown: { stepSeconds: 0.05, goDisplaySeconds: 0.05 },
  },
  economy: {
    championship: { events: ['industrial-circuit'], laps: 1 },
  },
};

// ---------------------------------------------------------------------------
// Instrumented Web Audio mock injected before the app loads. It exercises the
// real AudioManager / GameEngine / SettingsMenu code and records the created
// graph so tests can assert routing, gains, notes and trigger effects.
// ---------------------------------------------------------------------------

function installAudioProbe() {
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
  }

  class FakeNode {
    constructor(kind) {
      this.kind = kind;
      this.connections = [];
    }
    connect(dest) {
      this.connections.push(dest);
      return dest;
    }
    disconnect() {
      this.connections.length = 0;
    }
  }

  class FakeGain extends FakeNode {
    constructor() {
      super('gain');
      this.gain = new FakeParam(1);
    }
  }

  class FakeOscillator extends FakeNode {
    constructor() {
      super('oscillator');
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
    constructor() {
      super('filter');
      this.type = 'lowpass';
      this.frequency = new FakeParam(350);
      this.Q = new FakeParam(1);
      this.gain = new FakeParam(0);
    }
  }

  class FakeBufferSource extends FakeNode {
    constructor() {
      super('bufferSource');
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

  const probe = {
    contexts: 0,
    resumeCalls: 0,
    closeCalls: 0,
    destination: null,
    gains: [],
    oscillators: [],
    filters: [],
    bufferSources: [],
    buffers: [],
  };

  class FakeAudioContext {
    constructor() {
      probe.contexts += 1;
      this.destination = { kind: 'destination' };
      probe.destination = this.destination;
      this.state = 'suspended';
      this.sampleRate = 44100;
      this._createdAt = performance.now();
    }
    get currentTime() {
      return Math.max(0, (performance.now() - this._createdAt) / 1000);
    }
    createGain() {
      const node = new FakeGain();
      probe.gains.push(node);
      return node;
    }
    createOscillator() {
      const node = new FakeOscillator();
      probe.oscillators.push(node);
      return node;
    }
    createBiquadFilter() {
      const node = new FakeFilter();
      probe.filters.push(node);
      return node;
    }
    createBufferSource() {
      const node = new FakeBufferSource();
      probe.bufferSources.push(node);
      return node;
    }
    createBuffer(channels, length, sampleRate) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      const buffer = {
        numberOfChannels: channels,
        length,
        sampleRate,
        getChannelData: (channel) => data[channel],
      };
      probe.buffers.push(buffer);
      return buffer;
    }
    resume() {
      probe.resumeCalls += 1;
      this.state = 'running';
      return Promise.resolve();
    }
    close() {
      probe.closeCalls += 1;
      this.state = 'closed';
      return Promise.resolve();
    }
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

  probe.read = () => {
    const master = probe.gains.find((g) => g.connections.includes(probe.destination)) || null;
    const buses = master ? probe.gains.filter((g) => g.connections.includes(master)) : [];
    const musicBus = buses[0] || null;
    const sfxBus = buses[1] || null;
    const sfxDirectGains = sfxBus
      ? probe.gains.filter((g) => g.connections.includes(sfxBus))
      : [];
    const musicNotes = musicBus
      ? probe.oscillators.filter(
          (o) => o.started && o.stopCalls.length > 0 && reaches(o, musicBus),
        )
      : [];
    const sfxNotes = sfxBus
      ? probe.oscillators.filter(
          (o) => o.started && o.stopCalls.length > 0 && reaches(o, sfxBus),
        )
      : [];
    const persistentOscillators = probe.oscillators.filter(
      (o) => o.started && o.stopCalls.length === 0,
    );
    const persistentSources = probe.bufferSources.filter(
      (s) => s.started && s.stopCalls.length === 0,
    );
    return {
      contexts: probe.contexts,
      resumeCalls: probe.resumeCalls,
      closeCalls: probe.closeCalls,
      masterGain: master ? master.gain.value : null,
      musicGain: musicBus ? musicBus.gain.value : null,
      sfxGain: sfxBus ? sfxBus.gain.value : null,
      engineGain: sfxDirectGains[0] ? sfxDirectGains[0].gain.value : null,
      brakeGain: sfxDirectGains[1] ? sfxDirectGains[1].gain.value : null,
      nitroGain: sfxDirectGains[2] ? sfxDirectGains[2].gain.value : null,
      persistentOscillators: persistentOscillators.length,
      persistentSources: persistentSources.length,
      musicNoteCount: musicNotes.length,
      musicNotes: musicNotes.slice(-20).map((o) => ({
        type: o.type,
        frequency: o.frequency.value,
        startTime: o.startTime,
      })),
      lastMusicTypes: musicNotes.slice(-2).map((o) => o.type),
      sfxNotes: sfxNotes.map((o) => ({
        type: o.type,
        frequency: o.frequency.value,
        startTime: o.startTime,
      })),
      bufferSourceCount: probe.bufferSources.length,
      bufferCount: probe.buffers.length,
      counts: {
        gains: probe.gains.length,
        oscillators: probe.oscillators.length,
        filters: probe.filters.length,
        bufferSources: probe.bufferSources.length,
        buffers: probe.buffers.length,
      },
    };
  };

  window.__audioProbe = probe;
  window.AudioContext = FakeAudioContext;
  window.webkitAudioContext = FakeAudioContext;
}

function collectErrors(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  return errors;
}

async function boot(page, { overrides = null, seed = null } = {}) {
  await page.addInitScript(installAudioProbe);
  if (overrides) {
    await page.addInitScript((value) => {
      window.__RACE_TEST_OVERRIDES__ = value;
    }, overrides);
  }
  if (seed) {
    // First-boot-only seed so reloads observe the persisted save.
    await page.addInitScript(
      ({ key, save }) => {
        try {
          if (window.localStorage.getItem(key) === null) {
            window.localStorage.setItem(key, JSON.stringify(save));
          }
        } catch {
          /* ignore */
        }
      },
      { key: SAVE_KEY, save: seed },
    );
  }
  await page.goto('/?e2e=1');
  await expect(page.getByTestId('screen-main-menu')).toBeVisible();
  await page.waitForFunction(() => !!window.__racingGame?.getSnapshot?.());
}

async function readAudio(page) {
  return page.evaluate(() => window.__audioProbe.read());
}

async function readSnapshot(page) {
  return page.evaluate(() => window.__racingGame.getSnapshot());
}

async function readSaved(page) {
  return page.evaluate((key) => {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  }, SAVE_KEY);
}

async function setRangeValue(page, testId, value) {
  await page.getByTestId(testId).evaluate((el, next) => {
    el.value = String(next);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

async function enableAutopilot(page) {
  await page.evaluate(() => window.__racingGame.test.setPlayerAutopilot(true));
}

async function waitForRacing(page, { minElapsedMs = 50, timeout = 15000 } = {}) {
  await page.waitForFunction(
    (minElapsed) => {
      const snapshot = window.__racingGame?.getSnapshot?.();
      return (
        snapshot?.state === 'RACING' &&
        snapshot?.race?.status === 'racing' &&
        (snapshot.race.elapsedMs || 0) >= minElapsed
      );
    },
    minElapsedMs,
    { timeout },
  );
  return readSnapshot(page);
}

async function waitForResults(page, timeout = 100000) {
  await page.waitForFunction(
    () => {
      const snapshot = window.__racingGame.getSnapshot();
      return (
        snapshot.state === 'RESULTS' &&
        snapshot.lastResult &&
        snapshot.race?.status === 'finished'
      );
    },
    null,
    { timeout },
  );
  await expect(page.getByTestId('screen-results')).toBeVisible();
  return readSnapshot(page);
}

async function launchSoloCircuit(page) {
  await page.getByTestId('main-track-selection').click();
  await expect(page.getByTestId('screen-track-selection')).toBeVisible();
  await page.getByTestId('track-start').click();
  return waitForRacing(page);
}

function lastTypesFor(context) {
  return [MUSIC_PATTERNS[context].leadType, MUSIC_PATTERNS[context].bassType];
}

// ---------------------------------------------------------------------------
// US9 — Audio and Settings (T101)
// ---------------------------------------------------------------------------

test.describe('US9 audio and settings', () => {
  test('no audio context or sound before the first gesture; first gesture unlocks once and starts menu music', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    test.setTimeout(60000);
    await boot(page);

    // Silence before any interaction.
    await page.waitForTimeout(350);
    const silent = await readAudio(page);
    expect(silent.contexts).toBe(0);
    expect(silent.resumeCalls).toBe(0);
    expect(silent.masterGain).toBeNull();
    expect(silent.counts).toEqual({
      gains: 0,
      oscillators: 0,
      filters: 0,
      bufferSources: 0,
      buffers: 0,
    });

    // First interaction (clicking a non-button heading) unlocks audio.
    await page.getByTestId('main-title').click();
    await expect
      .poll(async () => (await readAudio(page)).musicNoteCount, { timeout: 3000 })
      .toBeGreaterThan(0);
    const unlocked = await readAudio(page);
    expect(unlocked.contexts).toBe(1);
    expect(unlocked.resumeCalls).toBe(1);
    expect(unlocked.masterGain).toBeCloseTo(0.8, 5);
    expect(unlocked.musicGain).toBeCloseTo(0.7, 5);
    expect(unlocked.sfxGain).toBeCloseTo(0.8, 5);
    expect(unlocked.lastMusicTypes).toEqual(lastTypesFor('menu'));
    expect(unlocked.persistentOscillators).toBe(2);
    expect(unlocked.persistentSources).toBe(2);
    expect(unlocked.engineGain).toBe(0);
    expect(unlocked.nitroGain).toBe(0);

    // Subsequent gestures do not create another context or resume again.
    await page.getByTestId('main-title').click();
    await page.keyboard.press('Shift');
    const after = await readAudio(page);
    expect(after.contexts).toBe(1);
    expect(after.resumeCalls).toBe(1);

    expect(errors).toEqual([]);
  });

  test('Settings from Main Menu shows defaults, changes buses independently, keeps the muted music path running and persists across reload', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    test.setTimeout(60000);
    await boot(page);

    await page.getByTestId('main-settings').click();
    const overlay = page.locator('.overlay-scrim[data-overlay="settings"]');
    await expect(overlay).toBeVisible();
    await expect(page.getByTestId('screen-settings')).toBeVisible();
    await expect(
      page.getByTestId('screen-settings').getByRole('heading', { name: 'Settings' }),
    ).toBeVisible();

    // Defaults: 80% / 70% / 80% and both toggles on.
    await expect(page.getByTestId('settings-master-volume')).toHaveValue('80');
    await expect(page.getByTestId('settings-master-value')).toHaveText('80%');
    await expect(page.getByTestId('settings-music-volume')).toHaveValue('70');
    await expect(page.getByTestId('settings-music-value')).toHaveText('70%');
    await expect(page.getByTestId('settings-sfx-volume')).toHaveValue('80');
    await expect(page.getByTestId('settings-sfx-value')).toHaveText('80%');
    await expect(page.getByTestId('settings-music-enabled')).toBeChecked();
    await expect(page.getByTestId('settings-sfx-enabled')).toBeChecked();
    // No difficulty control in Settings.
    await expect(page.getByTestId('screen-settings')).not.toContainText('Difficulty');

    const initial = await readAudio(page);
    expect(initial.contexts).toBe(1);
    expect(initial.masterGain).toBeCloseTo(0.8, 5);
    expect(initial.musicGain).toBeCloseTo(0.7, 5);
    expect(initial.sfxGain).toBeCloseTo(0.8, 5);
    expect(initial.lastMusicTypes).toEqual(lastTypesFor('menu'));

    // Master volume scales both categories via the master gain only.
    await setRangeValue(page, 'settings-master-volume', 50);
    await expect(page.getByTestId('settings-master-value')).toHaveText('50%');
    let probe = await readAudio(page);
    expect(probe.masterGain).toBeCloseTo(0.5, 5);
    expect(probe.musicGain).toBeCloseTo(0.7, 5);
    expect(probe.sfxGain).toBeCloseTo(0.8, 5);
    let saved = await readSaved(page);
    expect(saved.settings.masterVolume).toBeCloseTo(0.5, 5);

    // Music volume affects only the music bus.
    await setRangeValue(page, 'settings-music-volume', 35);
    await expect(page.getByTestId('settings-music-value')).toHaveText('35%');
    probe = await readAudio(page);
    expect(probe.masterGain).toBeCloseTo(0.5, 5);
    expect(probe.musicGain).toBeCloseTo(0.35, 5);
    expect(probe.sfxGain).toBeCloseTo(0.8, 5);
    saved = await readSaved(page);
    expect(saved.settings.musicVolume).toBeCloseTo(0.35, 5);

    // SFX volume affects only the SFX bus.
    await setRangeValue(page, 'settings-sfx-volume', 65);
    await expect(page.getByTestId('settings-sfx-value')).toHaveText('65%');
    probe = await readAudio(page);
    expect(probe.masterGain).toBeCloseTo(0.5, 5);
    expect(probe.musicGain).toBeCloseTo(0.35, 5);
    expect(probe.sfxGain).toBeCloseTo(0.65, 5);
    saved = await readSaved(page);
    expect(saved.settings.sfxVolume).toBeCloseTo(0.65, 5);

    // Toggling Music off mutes only the music bus while its scheduler keeps
    // scheduling notes silently.
    const notesBeforeMute = probe.musicNoteCount;
    await page.getByTestId('settings-music-enabled').uncheck();
    probe = await readAudio(page);
    expect(probe.musicGain).toBe(0);
    expect(probe.sfxGain).toBeCloseTo(0.65, 5);
    expect(probe.masterGain).toBeCloseTo(0.5, 5);
    saved = await readSaved(page);
    expect(saved.settings.musicEnabled).toBe(false);
    await expect
      .poll(async () => (await readAudio(page)).musicNoteCount, { timeout: 4000 })
      .toBeGreaterThan(notesBeforeMute);
    probe = await readAudio(page);
    expect(probe.musicGain).toBe(0);

    // Toggling SFX off mutes only the SFX bus; the music toggle stays off.
    await page.getByTestId('settings-sfx-enabled').uncheck();
    probe = await readAudio(page);
    expect(probe.sfxGain).toBe(0);
    expect(probe.musicGain).toBe(0);
    expect(probe.masterGain).toBeCloseTo(0.5, 5);
    saved = await readSaved(page);
    expect(saved.settings.sfxEnabled).toBe(false);

    // Re-enabling restores each bus's stored volume without resetting the other.
    await page.getByTestId('settings-sfx-enabled').check();
    probe = await readAudio(page);
    expect(probe.sfxGain).toBeCloseTo(0.65, 5);
    expect(probe.musicGain).toBe(0);
    await page.getByTestId('settings-music-enabled').check();
    probe = await readAudio(page);
    expect(probe.musicGain).toBeCloseTo(0.35, 5);
    expect(probe.sfxGain).toBeCloseTo(0.65, 5);
    saved = await readSaved(page);
    expect(saved.settings.musicEnabled).toBe(true);
    expect(saved.settings.sfxEnabled).toBe(true);

    // Leave Music muted for the reload persistence check.
    await page.getByTestId('settings-music-enabled').uncheck();
    await expect(page.getByTestId('settings-music-enabled')).not.toBeChecked();

    // Back closes the overlay to the Main Menu.
    await page.getByTestId('settings-back').click();
    await expect(overlay).toHaveCount(0);
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();

    // Reload: audio stays locked until the next gesture, then uses saved values.
    await page.reload();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await page.waitForFunction(() => !!window.__racingGame?.getSnapshot?.());
    await page.waitForTimeout(250);
    const lockedAfterReload = await readAudio(page);
    expect(lockedAfterReload.contexts).toBe(0);
    expect(lockedAfterReload.resumeCalls).toBe(0);

    await page.getByTestId('main-settings').click();
    await expect(page.getByTestId('screen-settings')).toBeVisible();
    await expect(page.getByTestId('settings-master-volume')).toHaveValue('50');
    await expect(page.getByTestId('settings-master-value')).toHaveText('50%');
    await expect(page.getByTestId('settings-music-volume')).toHaveValue('35');
    await expect(page.getByTestId('settings-music-value')).toHaveText('35%');
    await expect(page.getByTestId('settings-sfx-volume')).toHaveValue('65');
    await expect(page.getByTestId('settings-sfx-value')).toHaveText('65%');
    await expect(page.getByTestId('settings-music-enabled')).not.toBeChecked();
    await expect(page.getByTestId('settings-sfx-enabled')).toBeChecked();

    const reloaded = await readAudio(page);
    expect(reloaded.contexts).toBe(1);
    expect(reloaded.resumeCalls).toBe(1);
    expect(reloaded.masterGain).toBeCloseTo(0.5, 5);
    expect(reloaded.musicGain).toBe(0);
    expect(reloaded.sfxGain).toBeCloseTo(0.65, 5);
    await expect
      .poll(async () => (await readAudio(page)).musicNoteCount, { timeout: 3000 })
      .toBeGreaterThan(0);
    expect((await readAudio(page)).lastMusicTypes).toEqual(lastTypesFor('menu'));

    // Re-enabling music restores its saved volume; SFX is untouched.
    await page.getByTestId('settings-music-enabled').check();
    const restored = await readAudio(page);
    expect(restored.musicGain).toBeCloseTo(0.35, 5);
    expect(restored.sfxGain).toBeCloseTo(0.65, 5);
    expect(restored.masterGain).toBeCloseTo(0.5, 5);

    expect(errors).toEqual([]);
  });

  test('Settings from Pause keeps the race frozen, preserves racing music and returns to PAUSED; abandoning plays no completion jingle', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    test.setTimeout(90000);
    await boot(page, { overrides: FAST_SOLO });
    await enableAutopilot(page);

    await launchSoloCircuit(page);
    const racing = await readAudio(page);
    expect(racing.lastMusicTypes).toEqual(lastTypesFor('racing'));
    expect(racing.engineGain).toBeGreaterThan(0);

    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__racingGame.getSnapshot().state === 'PAUSED', null, {
      timeout: 5000,
    });
    await expect(page.getByTestId('screen-pause')).toBeVisible();
    await expect(page.getByTestId('pause-settings')).toBeVisible();
    await expect(page.getByTestId('pause-settings')).toHaveText('Settings');
    const paused = await readSnapshot(page);
    const pausedAudio = await readAudio(page);
    expect(pausedAudio.lastMusicTypes).toEqual(lastTypesFor('racing'));
    // Engine loop is held (not reset or re-created) while paused.
    expect(pausedAudio.engineGain).toBeGreaterThan(0);
    expect(pausedAudio.persistentOscillators).toBe(2);

    await page.getByTestId('pause-settings').click();
    const overlay = page.locator('.overlay-scrim[data-overlay="settings"]');
    await expect(overlay).toBeVisible();
    await expect(page.getByTestId('screen-settings')).toBeVisible();
    await expect(page.getByTestId('screen-pause')).toHaveAttribute('inert', '');
    await expect(page.getByTestId('screen-pause')).toHaveAttribute('aria-hidden', 'true');

    // The race stays completely frozen while Settings is open.
    await page.waitForTimeout(500);
    const stillPaused = await readSnapshot(page);
    expect(stillPaused.state).toBe('PAUSED');
    expect(stillPaused.race.raceId).toBe(paused.race.raceId);
    expect(stillPaused.race.elapsedMs).toBe(paused.race.elapsedMs);
    expect((await readAudio(page)).lastMusicTypes).toEqual(lastTypesFor('racing'));

    // Adjusting a setting from Pause applies immediately and persists.
    await setRangeValue(page, 'settings-master-volume', 40);
    await expect(page.getByTestId('settings-master-value')).toHaveText('40%');
    const changed = await readAudio(page);
    expect(changed.masterGain).toBeCloseTo(0.4, 5);
    expect(changed.lastMusicTypes).toEqual(lastTypesFor('racing'));
    expect((await readSaved(page)).settings.masterVolume).toBeCloseTo(0.4, 5);

    // Back closes the overlay and returns to the still-frozen PAUSED screen.
    await page.getByTestId('settings-back').click();
    await expect(overlay).toHaveCount(0);
    await expect(page.getByTestId('screen-pause')).toBeVisible();
    const afterBack = await readSnapshot(page);
    expect(afterBack.state).toBe('PAUSED');
    expect(afterBack.race.elapsedMs).toBe(paused.race.elapsedMs);

    // Resume continues the same race with racing music and active engine audio.
    await page.getByTestId('pause-resume').click();
    await page.waitForFunction(
      (baseline) => {
        const snapshot = window.__racingGame.getSnapshot();
        return (
          snapshot.state === 'RACING' &&
          snapshot.race?.status === 'racing' &&
          snapshot.race.elapsedMs > baseline + 200
        );
      },
      paused.race.elapsedMs,
      { timeout: 5000 },
    );
    const resumedAudio = await readAudio(page);
    expect(resumedAudio.lastMusicTypes).toEqual(lastTypesFor('racing'));
    expect(resumedAudio.engineGain).toBeGreaterThan(0);

    // Abandoning an unfinished race returns to menu music without a completion jingle.
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__racingGame.getSnapshot().state === 'PAUSED', null, {
      timeout: 5000,
    });
    await page.getByTestId('pause-return-menu').click();
    await expect(page.getByTestId('confirm-dialog')).toBeVisible();
    await page.getByTestId('confirm-ok').click();
    await page.waitForFunction(() => window.__racingGame.getSnapshot().state === 'MAIN_MENU', null, {
      timeout: 5000,
    });
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await expect
      .poll(async () => (await readAudio(page)).lastMusicTypes.join('|'), { timeout: 3000 })
      .toBe(lastTypesFor('menu').join('|'));
    const abandoned = await readAudio(page);
    expect(abandoned.engineGain).toBe(0);
    expect(abandoned.nitroGain).toBe(0);
    // Completion fanfare's signature top note (1046.5 Hz) must not have played.
    expect(abandoned.sfxNotes.some((note) => Math.abs(note.frequency - 1046.5) < 0.01)).toBe(false);

    expect(errors).toEqual([]);
  });

  test('Circuit race plays countdown/GO and engine SFX with racing music, then completion fanfare and menu music on Results', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    test.setTimeout(120000);
    await boot(page, { overrides: FAST_SOLO });
    await enableAutopilot(page);

    await launchSoloCircuit(page);
    await expect
      .poll(async () => (await readAudio(page)).sfxNotes.length, { timeout: 3000 })
      .toBeGreaterThanOrEqual(5);
    const inRace = await readAudio(page);
    expect(inRace.contexts).toBe(1);
    expect(inRace.lastMusicTypes).toEqual(lastTypesFor('racing'));
    expect(inRace.persistentOscillators).toBe(2);
    expect(inRace.engineGain).toBeGreaterThan(0);
    expect(inRace.nitroGain).toBe(0);

    // Countdown ticks 3/2/1 (ascending 392, 523.25, 659.25) and GO (880 + 1318.51).
    const sfxFreqs = inRace.sfxNotes.map((note) => note.frequency);
    for (const expected of [392, 523.25, 659.25, 880, 1318.51]) {
      expect(sfxFreqs.some((freq) => Math.abs(freq - expected) < 0.05)).toBe(true);
    }
    const tickNotes = inRace.sfxNotes.filter((note) =>
      [392, 523.25, 659.25].some((freq) => Math.abs(note.frequency - freq) < 0.05),
    );
    expect(tickNotes).toHaveLength(3);
    const tickOrder = tickNotes.map((note) => note.startTime);
    for (let i = 1; i < tickOrder.length; i += 1) {
      expect(tickOrder[i]).toBeGreaterThanOrEqual(tickOrder[i - 1]);
    }

    const resultSnapshot = await waitForResults(page);
    expect(resultSnapshot.lastResult.mode).toBe('circuit');

    // Free-play Results uses menu music, the engine/nitro loops are silent and
    // the completion fanfare has played through the SFX bus.
    await expect
      .poll(async () => (await readAudio(page)).lastMusicTypes.join('|'), { timeout: 3000 })
      .toBe(lastTypesFor('menu').join('|'));
    const finished = await readAudio(page);
    expect(finished.engineGain).toBe(0);
    expect(finished.nitroGain).toBe(0);
    const finishedFreqs = finished.sfxNotes.map((note) => note.frequency);
    expect(finishedFreqs.some((freq) => Math.abs(freq - 783.99) < 0.05)).toBe(true);
    expect(finishedFreqs.some((freq) => Math.abs(freq - 1046.5) < 0.05)).toBe(true);
    const fanfare = finished.sfxNotes.filter((note) => note.type === 'triangle');
    expect(fanfare.length).toBeGreaterThanOrEqual(5); // GO tone + four fanfare notes
    const fanfareStarts = fanfare.slice(-4).map((note) => note.startTime);
    for (let i = 1; i < fanfareStarts.length; i += 1) {
      expect(fanfareStarts[i]).toBeGreaterThanOrEqual(fanfareStarts[i - 1]);
    }
    expect(fanfareStarts[fanfareStarts.length - 1]).toBeGreaterThan(fanfareStarts[0]);

    expect(errors).toEqual([]);
  });

  test('Championship event uses the championship music context through countdown, racing and pause', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    test.setTimeout(60000);
    await boot(page, { overrides: FAST_CHAMPIONSHIP });
    await enableAutopilot(page);

    await page.getByTestId('main-championship').click();
    await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
    await page.getByTestId('mode-championship-start').click();
    const racing = await waitForRacing(page);
    expect(racing.race.mode).toBe('championship');

    const racingAudio = await readAudio(page);
    expect(racingAudio.lastMusicTypes).toEqual(lastTypesFor('championship'));
    expect(racingAudio.engineGain).toBeGreaterThan(0);

    // Pause keeps the championship context and Settings is available from Pause.
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__racingGame.getSnapshot().state === 'PAUSED', null, {
      timeout: 5000,
    });
    await expect(page.getByTestId('pause-settings')).toBeVisible();
    const pausedAudio = await readAudio(page);
    expect(pausedAudio.lastMusicTypes).toEqual(lastTypesFor('championship'));

    // Opening Settings from pause does not change the music context.
    await page.getByTestId('pause-settings').click();
    await expect(page.getByTestId('screen-settings')).toBeVisible();
    await page.waitForTimeout(400);
    const pausedSnapshot = await readSnapshot(page);
    expect(pausedSnapshot.state).toBe('PAUSED');
    expect((await readAudio(page)).lastMusicTypes).toEqual(lastTypesFor('championship'));
    await page.getByTestId('settings-back').click();
    await expect(page.getByTestId('screen-settings')).toBeHidden();
    expect((await readSnapshot(page)).state).toBe('PAUSED');

    expect(errors).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// US10 — Save, Restore, Reset and Recovery (T108)
// ---------------------------------------------------------------------------

function makeRichRawSave() {
  const save = createDefaultSave(config);
  save.player = { coins: 5000, xp: 450, level: 4, totalRaces: 12, totalWins: 5 };
  save.garage = {
    ownedCars: ['starter-gt', 'drifter', 'vortex', 'titan'],
    selectedCar: 'drifter',
    upgrades: {
      'starter-gt': { engine: 4, tires: 2, handling: 1, brakes: 0, nitro: 1, boost: 0 },
      drifter: { engine: 2, tires: 1, handling: 3, brakes: 0, nitro: 2, boost: 1 },
      vortex: { engine: 1, tires: 0, handling: 0, brakes: 2, nitro: 0, boost: 0 },
      titan: { engine: 0, tires: 0, handling: 0, brakes: 0, nitro: 0, boost: 0 },
    },
    damage: { 'starter-gt': 0, drifter: 24.5, vortex: 12.34, titan: 0 },
  };
  save.tracks.unlocked = ['industrial-circuit', 'city-circuit', 'desert-speedway'];
  save.championship.active = {
    runId: 'champ-rich-1',
    definitionId: config.economy.championship.id,
    difficulty: 'normal',
    status: 'active',
    events: [
      {
        index: 0,
        trackId: 'industrial-circuit',
        laps: 5,
        status: 'completed',
        classification: [
          { competitorId: 'player', position: 1, points: 10, totalTimeMs: 300000 },
          { competitorId: 'rival-voss', position: 2, points: 8, totalTimeMs: 301000 },
          { competitorId: 'rival-reyes', position: 3, points: 6, totalTimeMs: 302000 },
        ],
      },
      { index: 1, trackId: 'city-circuit', laps: 5, status: 'upcoming', classification: null },
      { index: 2, trackId: 'desert-speedway', laps: 5, status: 'upcoming', classification: null },
    ],
    currentEventIndex: 1,
    startedAt: 1000,
    completedAt: null,
    finalPosition: null,
    rewards: null,
  };
  save.records.bestLaps = {
    'industrial-circuit': {
      timeMs: 57200,
      vehicleId: 'starter-gt',
      mode: 'time-trial',
      achievedAt: 1797395000000,
    },
    'city-circuit': {
      timeMs: 81450,
      vehicleId: 'drifter',
      mode: 'circuit',
      achievedAt: 1797396000000,
    },
  };
  save.transactions = [
    {
      id: 'tx-seed-1',
      type: 'award',
      amount: 30,
      category: 'race-completion',
      refId: 'race:race-old:completion',
      balanceAfter: 30,
      timestamp: 1797390000000,
    },
    {
      id: 'tx-seed-2',
      type: 'spend',
      amount: 800,
      category: 'purchase-vehicle',
      refId: 'vehicle:drifter',
      balanceAfter: 4700,
      timestamp: 1797390000001,
    },
  ];
  save.claimedRewards = ['race:race-old:completion', 'race:race-old:xp', 'level:2'];
  save.settings = {
    masterVolume: 0.5,
    musicVolume: 0.35,
    sfxVolume: 0.65,
    musicEnabled: false,
    sfxEnabled: true,
    difficulty: 'hard',
  };
  return save;
}

function makeRichSave() {
  return normalizeSaveData(makeRichRawSave(), config);
}

function makeProgressRawSave() {
  const save = createDefaultSave(config);
  save.player = { coins: 500, xp: 100, level: 2, totalRaces: 2, totalWins: 1 };
  save.garage = {
    ownedCars: ['starter-gt', 'drifter'],
    selectedCar: 'starter-gt',
    upgrades: {
      'starter-gt': { engine: 1, tires: 0, handling: 0, brakes: 0, nitro: 0, boost: 0 },
      drifter: { engine: 0, tires: 0, handling: 0, brakes: 0, nitro: 0, boost: 0 },
    },
    damage: { 'starter-gt': 12, drifter: 0 },
  };
  save.tracks.unlocked = ['industrial-circuit', 'city-circuit'];
  save.records.bestLaps = {
    'industrial-circuit': {
      timeMs: 90000,
      vehicleId: 'starter-gt',
      mode: 'circuit',
      achievedAt: 1797390000000,
    },
  };
  save.transactions = [
    {
      id: 'tx-progress-1',
      type: 'award',
      amount: 30,
      category: 'race-completion',
      refId: 'race:race-old:completion',
      balanceAfter: 30,
      timestamp: 1797390000000,
    },
  ];
  save.claimedRewards = ['race:race-old:completion'];
  return save;
}

async function reloadApp(page) {
  await page.reload();
  await expect(page.getByTestId('screen-main-menu')).toBeVisible();
  await page.waitForFunction(() => !!window.__racingGame?.getSnapshot?.());
}

async function setStoredRaw(page, raw) {
  await page.evaluate(
    ({ key, value }) => {
      window.localStorage.setItem(key, value);
    },
    { key: SAVE_KEY, value: raw },
  );
}

const RESET_TITLE = 'Reset Progress?';
const RESET_MESSAGE =
  'This will permanently erase all coins, XP, levels, vehicles, upgrades, records, championship progress and settings, returning to a fresh profile. This cannot be undone.';

test.describe('US10 save, restore, reset and recovery', () => {
  test('rich saved progress restores every category and real UI mutations persist across reload', async ({
    page,
  }) => {
    test.setTimeout(120000);
    const errors = collectErrors(page);
    const seed = makeRichSave();
    await boot(page, { seed });

    let snapshot = await readSnapshot(page);
    expect(snapshot.save).toEqual(seed);
    expect(await readSaved(page)).toEqual(seed);

    // Main Menu readouts come from the restored save.
    await expect(page.getByTestId('main-level')).toHaveText('Level 4');
    await expect(page.getByTestId('main-level')).toHaveAttribute('data-value', '4');
    await expect(page.getByTestId('main-xp')).toHaveText('450 XP · next level at 700 XP');
    await expect(page.getByTestId('main-xp')).toHaveAttribute('data-value', '450');
    await expect(page.getByTestId('main-coins')).toHaveText('Coins: 5000');
    await expect(page.getByTestId('main-coins')).toHaveAttribute('data-value', '5000');
    await expect(page.getByTestId('main-standings')).toBeVisible();

    // Profile overlay: stats and best-lap records.
    await page.getByTestId('main-profile').click();
    const profileOverlay = page.locator('.overlay-scrim[data-overlay="player-profile"]');
    await expect(profileOverlay).toBeVisible();
    await expect(page.getByTestId('profile-level')).toHaveAttribute('data-value', '4');
    await expect(page.getByTestId('profile-xp')).toHaveAttribute('data-value', '450');
    await expect(page.getByTestId('profile-races')).toHaveAttribute('data-value', '12');
    await expect(page.getByTestId('profile-wins')).toHaveAttribute('data-value', '5');
    await expect(page.getByTestId('profile-coins')).toHaveAttribute('data-value', '5000');
    await expect(page.getByTestId('profile-best-industrial-circuit')).toHaveText('0:57.200');
    await expect(page.getByTestId('profile-best-industrial-circuit')).toHaveAttribute(
      'data-ms',
      '57200',
    );
    await expect(page.getByTestId('profile-best-city-circuit')).toHaveText('1:21.450');
    await expect(page.getByTestId('profile-best-desert-speedway')).toHaveText('No record yet');
    await page.getByTestId('profile-back').click();
    await expect(profileOverlay).toHaveCount(0);

    // Championship standings overlay.
    await page.getByTestId('main-standings').click();
    const standingsOverlay = page.locator('.overlay-scrim[data-overlay="championship-standings"]');
    await expect(standingsOverlay).toBeVisible();
    await expect(standingsOverlay.getByTestId('standings-status')).toHaveText(
      'In Progress — Round 2 of 3',
    );
    await expect(standingsOverlay.getByTestId('standings-points-player')).toHaveAttribute(
      'data-value',
      '10',
    );
    await expect(standingsOverlay.getByTestId('standings-points-rival-voss')).toHaveAttribute(
      'data-value',
      '8',
    );
    await expect(standingsOverlay.getByTestId('standings-name-player')).toHaveText('You');
    await standingsOverlay.getByTestId('standings-back').click();
    await expect(standingsOverlay).toHaveCount(0);

    // Garage seeded state: ownership, selection, upgrades, damage.
    await page.getByTestId('main-garage').click();
    await expect(page.getByTestId('screen-garage')).toBeVisible();
    await expect(page.getByTestId('garage-coins')).toHaveAttribute('data-value', '5000');
    await expect(page.getByTestId('garage-car-drifter')).toHaveAttribute('data-focused', 'true');
    await expect(page.getByTestId('garage-owner-drifter')).toHaveText('Selected');
    await expect(page.getByTestId('garage-owner-starter-gt')).toHaveText('Owned');
    await expect(page.getByTestId('garage-owner-titan')).toHaveText('Owned');
    await expect(page.getByTestId('garage-owner-phantom')).toHaveText('Locked — 3200 coins');
    await expect(page.getByTestId('garage-selected-badge')).toHaveText('Selected Vehicle');
    await expect(page.getByTestId('garage-damage-value')).toHaveAttribute('data-value', '25');
    await expect(page.getByTestId('garage-repair-cost')).toHaveAttribute('data-value', '50');
    await expect(page.getByTestId('upgrade-level-engine')).toHaveAttribute('data-level', '2');
    await expect(page.getByTestId('upgrade-level-engine')).toHaveText('Level 2 / 4');

    // Real mutations: selection, vehicle purchase, repair and upgrade each save.
    const phantomCost = config.vehicles.phantom.unlock.cost;
    const engineCost = config.upgrades.categories.engine.costs[0];

    await page.getByTestId('garage-car-vortex').click();
    await expect(page.getByTestId('garage-car-vortex')).toHaveAttribute('data-focused', 'true');
    await page.getByTestId('garage-select-vortex').click();
    await expect(page.getByTestId('garage-message')).toHaveText('Selected Vortex X.');
    snapshot = await readSnapshot(page);
    expect(snapshot.save.garage.selectedCar).toBe('vortex');
    expect((await readSaved(page)).garage.selectedCar).toBe('vortex');

    await page.getByTestId('garage-car-phantom').click();
    await expect(page.getByTestId('garage-buy-phantom')).toBeEnabled();
    await page.getByTestId('garage-buy-phantom').click();
    await expect(page.getByTestId('garage-message')).toHaveText(
      `Purchased Phantom RS for ${phantomCost} coins.`,
    );
    snapshot = await readSnapshot(page);
    expect(snapshot.save.player.coins).toBe(5000 - phantomCost);
    expect(snapshot.save.garage.ownedCars).toContain('phantom');
    expect((await readSaved(page)).player.coins).toBe(5000 - phantomCost);

    await page.getByTestId('garage-car-drifter').click();
    await page.getByTestId('garage-repair').click();
    await expect(page.getByTestId('garage-message')).toHaveText('Repaired Drift Fox for 50 coins.');
    await expect(page.getByTestId('garage-damage-value')).toHaveAttribute('data-value', '0');
    snapshot = await readSnapshot(page);
    expect(snapshot.save.player.coins).toBe(5000 - phantomCost - 50);
    expect(snapshot.save.garage.damage.drifter).toBe(0);

    await page.getByTestId('garage-car-phantom').click();
    await expect(page.getByTestId('upgrade-level-engine')).toHaveAttribute('data-level', '0');
    await page.getByTestId('upgrade-buy-engine').click();
    await expect(page.getByTestId('garage-message')).toHaveText(
      `Upgraded Engine to Level 1 for ${engineCost} coins.`,
    );
    await expect(page.getByTestId('upgrade-level-engine')).toHaveAttribute('data-level', '1');
    await page.getByTestId('garage-select-phantom').click();
    await expect(page.getByTestId('garage-message')).toHaveText('Selected Phantom RS.');

    const expectedCoins = 5000 - phantomCost - 50 - engineCost;
    snapshot = await readSnapshot(page);
    expect(snapshot.save.player.coins).toBe(expectedCoins);
    expect(snapshot.save.garage.selectedCar).toBe('phantom');
    expect(snapshot.save.garage.upgrades.phantom.engine).toBe(1);
    expect(snapshot.save.transactions).toHaveLength(5);
    await expect(page.getByTestId('garage-coins')).toHaveAttribute(
      'data-value',
      String(expectedCoins),
    );
    await page.getByTestId('garage-back').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();

    // Settings mutations.
    await page.getByTestId('main-settings').click();
    const settingsOverlay = page.locator('.overlay-scrim[data-overlay="settings"]');
    await expect(settingsOverlay).toBeVisible();
    await expect(page.getByTestId('settings-master-volume')).toHaveValue('50');
    await expect(page.getByTestId('settings-music-volume')).toHaveValue('35');
    await expect(page.getByTestId('settings-sfx-volume')).toHaveValue('65');
    await expect(page.getByTestId('settings-music-enabled')).not.toBeChecked();
    await expect(page.getByTestId('settings-sfx-enabled')).toBeChecked();
    await setRangeValue(page, 'settings-master-volume', 45);
    await setRangeValue(page, 'settings-music-volume', 20);
    await setRangeValue(page, 'settings-sfx-volume', 75);
    await page.getByTestId('settings-music-enabled').check();
    await page.getByTestId('settings-sfx-enabled').uncheck();
    await page.getByTestId('settings-back').click();
    await expect(settingsOverlay).toHaveCount(0);

    // Difficulty mutation through Track Selection.
    await page.getByTestId('main-track-selection').click();
    await expect(page.getByTestId('screen-track-selection')).toBeVisible();
    await expect(page.getByTestId('track-best-industrial-circuit')).toHaveText('0:57.200');
    await expect(page.getByTestId('track-best-industrial-circuit')).toHaveAttribute(
      'data-ms',
      '57200',
    );
    await expect(page.getByTestId('track-best-city-circuit')).toHaveText('1:21.450');
    await expect(page.getByTestId('track-best-desert-speedway')).toHaveText('No record yet');
    await expect(page.getByTestId('track-unlocked-desert-speedway')).toBeVisible();
    await expect(page.getByTestId('track-lock-night-circuit')).toBeVisible();
    await expect(page.getByTestId('track-difficulty-hard')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('track-difficulty-easy').click();
    await expect(page.getByTestId('track-difficulty-easy')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    snapshot = await readSnapshot(page);
    expect(snapshot.save.settings).toEqual({
      masterVolume: 0.45,
      musicVolume: 0.2,
      sfxVolume: 0.75,
      musicEnabled: true,
      sfxEnabled: false,
      difficulty: 'easy',
    });
    await page.getByTestId('track-back').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();

    const beforeReload = (await readSnapshot(page)).save;
    expect(beforeReload.player.coins).toBe(expectedCoins);
    expect(beforeReload.player.level).toBe(4);
    expect(beforeReload.player.xp).toBe(450);
    expect(beforeReload.garage.selectedCar).toBe('phantom');
    expect(beforeReload.garage.upgrades.phantom.engine).toBe(1);
    expect(beforeReload.garage.damage.drifter).toBe(0);
    expect(beforeReload.tracks.unlocked).toEqual([
      'industrial-circuit',
      'city-circuit',
      'desert-speedway',
    ]);
    expect(beforeReload.records.bestLaps['industrial-circuit'].timeMs).toBe(57200);
    expect(beforeReload.records.bestLaps['city-circuit'].timeMs).toBe(81450);
    expect(beforeReload.championship.active.runId).toBe('champ-rich-1');
    expect(beforeReload.claimedRewards).toEqual(seed.claimedRewards);
    expect(beforeReload.transactions).toHaveLength(5);
    expect(await readSaved(page)).toEqual(beforeReload);

    // Reload restores every saved category exactly.
    await reloadApp(page);
    const afterReload = await readSnapshot(page);
    expect(afterReload.save).toEqual(beforeReload);
    expect(await readSaved(page)).toEqual(beforeReload);

    await expect(page.getByTestId('main-level')).toHaveAttribute('data-value', '4');
    await expect(page.getByTestId('main-xp')).toHaveAttribute('data-value', '450');
    await expect(page.getByTestId('main-coins')).toHaveAttribute(
      'data-value',
      String(expectedCoins),
    );
    await expect(page.getByTestId('main-standings')).toBeVisible();

    await page.getByTestId('main-garage').click();
    await expect(page.getByTestId('garage-car-phantom')).toHaveAttribute('data-focused', 'true');
    await expect(page.getByTestId('garage-owner-phantom')).toHaveText('Selected');
    await expect(page.getByTestId('garage-selected-badge')).toBeVisible();
    await expect(page.getByTestId('upgrade-level-engine')).toHaveAttribute('data-level', '1');
    await expect(page.getByTestId('garage-coins')).toHaveAttribute(
      'data-value',
      String(expectedCoins),
    );
    await page.getByTestId('garage-car-drifter').click();
    await expect(page.getByTestId('garage-damage-value')).toHaveAttribute('data-value', '0');
    await page.getByTestId('garage-back').click();

    await page.getByTestId('main-settings').click();
    await expect(page.getByTestId('settings-master-volume')).toHaveValue('45');
    await expect(page.getByTestId('settings-music-volume')).toHaveValue('20');
    await expect(page.getByTestId('settings-sfx-volume')).toHaveValue('75');
    await expect(page.getByTestId('settings-music-enabled')).toBeChecked();
    await expect(page.getByTestId('settings-sfx-enabled')).not.toBeChecked();
    await page.getByTestId('settings-back').click();

    await page.getByTestId('main-track-selection').click();
    await expect(page.getByTestId('track-difficulty-easy')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('track-best-industrial-circuit')).toHaveAttribute(
      'data-ms',
      '57200',
    );
    await expect(page.getByTestId('track-best-city-circuit')).toHaveAttribute('data-ms', '81450');
    await expect(page.getByTestId('track-unlocked-desert-speedway')).toBeVisible();
    await expect(page.getByTestId('track-lock-night-circuit')).toBeVisible();
    await page.getByTestId('track-back').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('blank, corrupt, partial and newer saves start safely with recovered defaults', async ({
    page,
  }) => {
    test.setTimeout(120000);
    const errors = collectErrors(page);
    const defaults = createDefaultSave(config);
    await boot(page);

    // Blank key: fresh profile, nothing written until a mutation occurs.
    expect(await readSaved(page)).toBeNull();
    let snapshot = await readSnapshot(page);
    expect(snapshot.save).toEqual(defaults);
    await expect(page.getByTestId('main-level')).toHaveAttribute('data-value', '1');
    await expect(page.getByTestId('main-xp')).toHaveAttribute('data-value', '0');
    await expect(page.getByTestId('main-coins')).toHaveAttribute('data-value', '0');
    await expect(page.getByTestId('main-standings')).toHaveCount(0);

    const invalidPayloads = [
      ['corrupt JSON', '{not valid json'],
      ['truncated JSON', '{"version":1,"player":'],
      ['JSON array', '[]'],
      ['JSON null', 'null'],
      ['JSON string', '"hello"'],
      ['JSON number', '42'],
      ['missing version', JSON.stringify({ player: { coins: 999 } })],
      ['non-integer version', JSON.stringify({ version: 1.5, player: { coins: 999 } })],
      [
        'newer version',
        JSON.stringify({
          version: 99,
          player: { coins: 9999, xp: 5000 },
          garage: { ownedCars: ['phantom'], selectedCar: 'phantom' },
          settings: { masterVolume: 0.2 },
        }),
      ],
    ];
    for (const [label, raw] of invalidPayloads) {
      await setStoredRaw(page, raw);
      await reloadApp(page);
      snapshot = await readSnapshot(page);
      expect(snapshot.save, `${label} should recover fresh defaults`).toEqual(defaults);
      await expect(page.getByTestId('main-level')).toHaveAttribute('data-value', '1');
      await expect(page.getByTestId('main-xp')).toHaveAttribute('data-value', '0');
      await expect(page.getByTestId('main-coins')).toHaveAttribute('data-value', '0');
      await expect(page.getByTestId('main-standings')).toHaveCount(0);
    }

    // Partial save: valid fields survive, invalid fields recover per §4.
    const partialRaw = JSON.stringify({
      version: 1,
      player: { coins: 300, xp: 100, level: 9, totalRaces: 2, totalWins: 5 },
      garage: {
        ownedCars: ['bogus', 'drifter', 'drifter', 7],
        selectedCar: 'phantom',
        upgrades: {
          drifter: { engine: 2.5, tires: 2, handling: 9, brakes: -1, nitro: 'x', boost: 1.9 },
          phantom: { engine: 4 },
        },
        damage: { drifter: 150.678, phantom: 40, starter: 20 },
      },
      tracks: { unlocked: ['moon-base', 'city-circuit', 'city-circuit'] },
      championship: {
        active: { runId: 'bad', status: 'active' },
        lastCompleted: { runId: 'bad', status: 'completed' },
      },
      records: {
        bestLaps: {
          'industrial-circuit': {
            timeMs: 50000.5,
            vehicleId: 'starter-gt',
            mode: 'circuit',
            achievedAt: 1,
          },
          'city-circuit': {
            timeMs: 61000,
            vehicleId: 'drifter',
            mode: 'circuit',
            achievedAt: 1234,
          },
          'moon-base': { timeMs: 1000, vehicleId: 'starter-gt', mode: 'circuit', achievedAt: 1 },
        },
      },
      transactions: [
        {
          id: '',
          type: 'award',
          amount: 5,
          category: 'race-win',
          refId: 'r',
          balanceAfter: 5,
          timestamp: 1,
        },
        {
          id: 'tx-valid',
          type: 'award',
          amount: 30,
          category: 'race-completion',
          refId: 'race:r:completion',
          balanceAfter: 30,
          timestamp: 10,
        },
        {
          id: 'tx-bad',
          type: 'award',
          amount: 5,
          category: 'unknown',
          refId: 'r',
          balanceAfter: 30,
          timestamp: 11,
        },
      ],
      claimedRewards: ['a', 'a', '', 5, 'b'],
      settings: {
        masterVolume: 5,
        musicVolume: 'loud',
        sfxVolume: -1,
        musicEnabled: 'yes',
        sfxEnabled: false,
        difficulty: 'impossible',
      },
    });
    await setStoredRaw(page, partialRaw);
    await reloadApp(page);
    snapshot = await readSnapshot(page);
    const expected = createDefaultSave(config);
    expected.player = { coins: 300, xp: 100, level: 2, totalRaces: 2, totalWins: 2 };
    expected.garage = {
      ownedCars: ['starter-gt', 'drifter'],
      selectedCar: 'starter-gt',
      upgrades: {
        'starter-gt': { engine: 0, tires: 0, handling: 0, brakes: 0, nitro: 0, boost: 0 },
        drifter: { engine: 0, tires: 2, handling: 4, brakes: 0, nitro: 0, boost: 0 },
      },
      damage: { 'starter-gt': 0, drifter: 100 },
    };
    expected.tracks.unlocked = ['industrial-circuit', 'city-circuit'];
    expected.records.bestLaps = {
      'city-circuit': { timeMs: 61000, vehicleId: 'drifter', mode: 'circuit', achievedAt: 1234 },
    };
    expected.transactions = [
      {
        id: 'tx-valid',
        type: 'award',
        amount: 30,
        category: 'race-completion',
        refId: 'race:r:completion',
        balanceAfter: 30,
        timestamp: 10,
      },
    ];
    expected.claimedRewards = ['a', 'b'];
    expected.settings = {
      masterVolume: 1,
      musicVolume: 0.7,
      sfxVolume: 0,
      musicEnabled: true,
      sfxEnabled: false,
      difficulty: 'normal',
    };
    expect(snapshot.save).toEqual(expected);
    await expect(page.getByTestId('main-coins')).toHaveAttribute('data-value', '300');
    await expect(page.getByTestId('main-level')).toHaveAttribute('data-value', '2');
    await expect(page.getByTestId('main-xp')).toHaveAttribute('data-value', '100');
    await expect(page.getByTestId('main-standings')).toHaveCount(0);

    // A newer-version document is replaced by the next save with version 1 data.
    await setStoredRaw(
      page,
      JSON.stringify({
        version: 99,
        player: { coins: 9999, xp: 5000 },
        settings: { masterVolume: 0.2 },
      }),
    );
    await reloadApp(page);
    expect((await readSnapshot(page)).save).toEqual(defaults);
    await page.getByTestId('main-settings').click();
    await expect(page.getByTestId('settings-master-volume')).toHaveValue('80');
    await setRangeValue(page, 'settings-master-volume', 40);
    const savedAfterNewer = await readSaved(page);
    expect(savedAfterNewer.version).toBe(1);
    expect(savedAfterNewer.player.coins).toBe(0);
    expect(savedAfterNewer.settings.masterVolume).toBeCloseTo(0.4, 5);
    await reloadApp(page);
    snapshot = await readSnapshot(page);
    expect(snapshot.save.settings.masterVolume).toBeCloseTo(0.4, 5);
    expect(snapshot.save.player.coins).toBe(0);

    expect(errors).toEqual([]);
  });

  test('unwritable storage keeps the session playable in memory and reports save failures non-fatally', async ({
    page,
  }) => {
    test.setTimeout(120000);
    const errors = collectErrors(page);
    const seed = normalizeSaveData(makeProgressRawSave(), config);

    await page.addInitScript(installAudioProbe);
    await page.addInitScript((value) => {
      window.__RACE_TEST_OVERRIDES__ = value;
    }, FAST_SOLO);
    await page.addInitScript(
      ({ key, save }) => {
        const originalSetItem = Storage.prototype.setItem;
        // Seed the persisted document, then make every save write fail (quota).
        originalSetItem.call(window.localStorage, key, JSON.stringify(save));
        window.__blockedSaveWrites = 0;
        Storage.prototype.setItem = function patchedSetItem(storageKey, value) {
          if (storageKey === key) {
            window.__blockedSaveWrites += 1;
            throw new DOMException('Quota exceeded', 'QuotaExceededError');
          }
          return originalSetItem.call(this, storageKey, value);
        };
      },
      { key: SAVE_KEY, save: seed },
    );
    await page.goto('/?e2e=1');
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await page.waitForFunction(() => !!window.__racingGame?.getSnapshot?.());

    await expect(page.getByTestId('main-coins')).toHaveAttribute('data-value', '500');
    await expect(page.getByTestId('main-level')).toHaveAttribute('data-value', '2');
    await enableAutopilot(page);

    // A settings change fails to persist but updates in-memory state and warns.
    await page.getByTestId('main-settings').click();
    await setRangeValue(page, 'settings-master-volume', 50);
    await expect(page.getByTestId('settings-master-value')).toHaveText('50%');
    const errorToast = page.locator('[data-testid="toast"][data-kind="error"]').last();
    await expect(errorToast).toHaveText(
      'Could not save progress — the game will keep running in memory.',
    );
    let snapshot = await readSnapshot(page);
    expect(snapshot.save.settings.masterVolume).toBeCloseTo(0.5, 5);
    expect(snapshot.state).toBe('MAIN_MENU');
    expect(await readSaved(page)).toEqual(seed);
    expect(await page.evaluate(() => window.__blockedSaveWrites)).toBeGreaterThanOrEqual(1);
    await page.getByTestId('settings-back').click();
    await expect(page.locator('.overlay-scrim[data-overlay="settings"]')).toHaveCount(0);

    // A full scored race still runs and awards in-memory rewards.
    await launchSoloCircuit(page);
    const resultSnapshot = await waitForResults(page);
    expect(resultSnapshot.state).toBe('RESULTS');
    expect(resultSnapshot.lastResult.mode).toBe('circuit');
    const inMemoryCoins = resultSnapshot.save.player.coins;
    expect(inMemoryCoins).toBeGreaterThan(500);
    expect(resultSnapshot.save.player.totalRaces).toBe(3);
    expect(resultSnapshot.save.player.xp).toBeGreaterThan(100);
    await expect(page.getByTestId('results-coins-balance')).toHaveAttribute(
      'data-value',
      String(inMemoryCoins),
    );
    await expect(errorToast).toHaveText(
      'Could not save progress — the game will keep running in memory.',
    );
    // The persisted document was never overwritten by the failed writes.
    expect(await readSaved(page)).toEqual(seed);
    await page.getByTestId('results-menu').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await expect(page.getByTestId('main-coins')).toHaveAttribute(
      'data-value',
      String(inMemoryCoins),
    );

    // Reset with unwritable storage still restores fresh in-memory state and warns.
    await page.getByTestId('main-settings').click();
    await page.getByTestId('settings-reset').click();
    await expect(page.getByTestId('confirm-dialog')).toBeVisible();
    await page.getByTestId('confirm-ok').click();
    await expect(page.locator('.overlay-scrim[data-overlay="settings"]')).toHaveCount(0);
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await expect(
      page.locator('[data-testid="toast"][data-kind="success"]').last(),
    ).toHaveText('Progress reset to a fresh profile.');
    await expect(
      page.locator('[data-testid="toast"][data-kind="error"]').last(),
    ).toHaveText('Could not save progress — the game will keep running in memory.');
    snapshot = await readSnapshot(page);
    expect(snapshot.save).toEqual(createDefaultSave(config));
    expect(snapshot.state).toBe('MAIN_MENU');
    await expect(page.getByTestId('main-coins')).toHaveAttribute('data-value', '0');
    await expect(page.getByTestId('main-level')).toHaveAttribute('data-value', '1');
    await expect(page.getByTestId('main-standings')).toHaveCount(0);
    // The previous stored document remains intact because the reset write failed too.
    expect(await readSaved(page)).toEqual(seed);
    expect(await page.evaluate(() => window.__blockedSaveWrites)).toBeGreaterThanOrEqual(3);

    expect(errors).toEqual([]);
  });

  test('storage read failure boots with fresh in-memory defaults and warns on write', async ({
    page,
  }) => {
    test.setTimeout(60000);
    const errors = collectErrors(page);
    await page.addInitScript(installAudioProbe);
    await page.addInitScript((key) => {
      const originalGetItem = Storage.prototype.getItem;
      const originalSetItem = Storage.prototype.setItem;
      Storage.prototype.getItem = function patchedGetItem(storageKey) {
        if (storageKey === key) {
          throw new DOMException('Storage disabled', 'SecurityError');
        }
        return originalGetItem.call(this, storageKey);
      };
      Storage.prototype.setItem = function patchedSetItem(storageKey, value) {
        if (storageKey === key) {
          throw new DOMException('Storage disabled', 'SecurityError');
        }
        return originalSetItem.call(this, storageKey, value);
      };
    }, SAVE_KEY);
    await page.goto('/?e2e=1');
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await page.waitForFunction(() => !!window.__racingGame?.getSnapshot?.());

    const defaults = createDefaultSave(config);
    expect((await readSnapshot(page)).save).toEqual(defaults);
    await expect(page.getByTestId('main-coins')).toHaveAttribute('data-value', '0');
    await expect(page.getByTestId('main-level')).toHaveAttribute('data-value', '1');

    await page.getByTestId('main-settings').click();
    await setRangeValue(page, 'settings-music-volume', 60);
    await expect(
      page.locator('[data-testid="toast"][data-kind="error"]').last(),
    ).toHaveText('Could not save progress — the game will keep running in memory.');
    const snapshot = await readSnapshot(page);
    expect(snapshot.save.settings.musicVolume).toBeCloseTo(0.6, 5);
    await expect(page.getByTestId('settings-music-value')).toHaveText('60%');
    await page.getByTestId('settings-back').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('Reset Progress from Main Menu Settings: exact confirm copy, Cancel/Escape no-op, Confirm restores fresh defaults everywhere and persists', async ({
    page,
  }) => {
    test.setTimeout(120000);
    const errors = collectErrors(page);
    const seed = makeRichSave();
    const defaults = createDefaultSave(config);
    await boot(page, { seed });

    await expect(page.getByTestId('main-coins')).toHaveAttribute('data-value', '5000');
    await expect(page.getByTestId('main-standings')).toBeVisible();
    const seedRaw = await page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY);

    await page.getByTestId('main-settings').click();
    const settingsOverlay = page.locator('.overlay-scrim[data-overlay="settings"]');
    await expect(settingsOverlay).toBeVisible();
    await expect(page.getByTestId('settings-master-volume')).toHaveValue('50');

    // Escape cancels the dialog without touching progress.
    await page.getByTestId('settings-reset').click();
    const dialog = page.getByTestId('confirm-dialog');
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId('confirm-title')).toHaveText(RESET_TITLE);
    await expect(page.getByTestId('confirm-message')).toHaveText(RESET_MESSAGE);
    await expect(page.getByTestId('confirm-ok')).toHaveText('Reset Progress');
    await expect(page.getByTestId('confirm-cancel')).toHaveText('Cancel');
    await expect(page.getByTestId('confirm-cancel')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(settingsOverlay).toBeVisible();
    expect((await readSnapshot(page)).save).toEqual(seed);
    expect(await page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY)).toBe(
      seedRaw,
    );

    // Cancel button is a no-op as well.
    await page.getByTestId('settings-reset').click();
    await expect(dialog).toBeVisible();
    await page.getByTestId('confirm-cancel').click();
    await expect(dialog).toHaveCount(0);
    await expect(settingsOverlay).toBeVisible();
    expect((await readSnapshot(page)).save).toEqual(seed);
    expect(await page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY)).toBe(
      seedRaw,
    );

    // Confirm resets in-memory + storage and closes overlays.
    await page.getByTestId('settings-reset').click();
    await expect(dialog).toBeVisible();
    await page.getByTestId('confirm-ok').click();
    await expect(dialog).toHaveCount(0);
    await expect(settingsOverlay).toHaveCount(0);
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await expect(
      page.locator('[data-testid="toast"][data-kind="success"]').last(),
    ).toHaveText('Progress reset to a fresh profile.');
    let snapshot = await readSnapshot(page);
    expect(snapshot.state).toBe('MAIN_MENU');
    expect(snapshot.overlays).toEqual([]);
    expect(snapshot.save).toEqual(defaults);
    expect(await readSaved(page)).toEqual(defaults);
    await expect(page.getByTestId('main-coins')).toHaveAttribute('data-value', '0');
    await expect(page.getByTestId('main-xp')).toHaveAttribute('data-value', '0');
    await expect(page.getByTestId('main-level')).toHaveAttribute('data-value', '1');
    await expect(page.getByTestId('main-standings')).toHaveCount(0);

    // Settings, Profile, Garage and Track Selection all show fresh defaults.
    await page.getByTestId('main-settings').click();
    await expect(page.getByTestId('settings-master-volume')).toHaveValue('80');
    await expect(page.getByTestId('settings-music-volume')).toHaveValue('70');
    await expect(page.getByTestId('settings-sfx-volume')).toHaveValue('80');
    await expect(page.getByTestId('settings-music-enabled')).toBeChecked();
    await expect(page.getByTestId('settings-sfx-enabled')).toBeChecked();
    await page.getByTestId('settings-back').click();

    await page.getByTestId('main-profile').click();
    await expect(page.getByTestId('profile-level')).toHaveAttribute('data-value', '1');
    await expect(page.getByTestId('profile-xp')).toHaveAttribute('data-value', '0');
    await expect(page.getByTestId('profile-races')).toHaveAttribute('data-value', '0');
    await expect(page.getByTestId('profile-wins')).toHaveAttribute('data-value', '0');
    await expect(page.getByTestId('profile-coins')).toHaveAttribute('data-value', '0');
    await expect(page.getByTestId('profile-best-industrial-circuit')).toHaveText(
      'No record yet',
    );
    expect(
      await page.getByTestId('profile-best-industrial-circuit').getAttribute('data-ms'),
    ).toBeNull();
    await page.getByTestId('profile-back').click();

    await page.getByTestId('main-garage').click();
    await expect(page.getByTestId('garage-coins')).toHaveAttribute('data-value', '0');
    await expect(page.getByTestId('garage-car-starter-gt')).toHaveAttribute(
      'data-focused',
      'true',
    );
    await expect(page.getByTestId('garage-owner-starter-gt')).toHaveText('Selected');
    await expect(page.getByTestId('garage-owner-drifter')).toHaveText('Locked — 800 coins');
    await expect(page.getByTestId('garage-owner-titan')).toHaveText('Unlocks at Level 3');
    await expect(page.getByTestId('garage-damage-value')).toHaveAttribute('data-value', '0');
    await expect(page.getByTestId('upgrade-level-engine')).toHaveAttribute('data-level', '0');
    await page.getByTestId('garage-back').click();

    await page.getByTestId('main-track-selection').click();
    await expect(page.getByTestId('track-unlocked-industrial-circuit')).toBeVisible();
    await expect(page.getByTestId('track-lock-city-circuit')).toBeVisible();
    await expect(page.getByTestId('track-best-industrial-circuit')).toHaveText('No record yet');
    await expect(page.getByTestId('track-difficulty-normal')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByTestId('track-back').click();

    // Reload keeps the reset profile.
    await reloadApp(page);
    snapshot = await readSnapshot(page);
    expect(snapshot.save).toEqual(defaults);
    expect(await readSaved(page)).toEqual(defaults);
    await expect(page.getByTestId('main-coins')).toHaveAttribute('data-value', '0');
    await expect(page.getByTestId('main-standings')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('Reset Progress from Pause discards the active race and restores fresh defaults', async ({
    page,
  }) => {
    test.setTimeout(120000);
    const errors = collectErrors(page);
    const seed = makeRichSave();
    const defaults = createDefaultSave(config);
    await boot(page, { seed, overrides: FAST_SOLO });
    await enableAutopilot(page);

    await launchSoloCircuit(page);
    const racing = await readSnapshot(page);
    expect(racing.state).toBe('RACING');
    expect(racing.race.raceId).toBeTruthy();
    const raceId = racing.race.raceId;
    // No storage writes happen during the race.
    expect(await readSaved(page)).toEqual(seed);

    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__racingGame.getSnapshot().state === 'PAUSED', null, {
      timeout: 5000,
    });
    await expect(page.getByTestId('screen-pause')).toBeVisible();
    await page.getByTestId('pause-settings').click();
    const settingsOverlay = page.locator('.overlay-scrim[data-overlay="settings"]');
    await expect(settingsOverlay).toBeVisible();
    await expect(page.getByTestId('screen-pause')).toHaveAttribute('inert', '');

    // Cancel keeps the race frozen in PAUSED with progress untouched.
    const paused = await readSnapshot(page);
    await page.getByTestId('settings-reset').click();
    await expect(page.getByTestId('confirm-dialog')).toBeVisible();
    await expect(page.getByTestId('confirm-title')).toHaveText(RESET_TITLE);
    await page.getByTestId('confirm-cancel').click();
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
    await expect(settingsOverlay).toBeVisible();
    await page.waitForTimeout(150);
    const stillPaused = await readSnapshot(page);
    expect(stillPaused.state).toBe('PAUSED');
    expect(stillPaused.race.raceId).toBe(raceId);
    expect(stillPaused.race.elapsedMs).toBe(paused.race.elapsedMs);
    expect(stillPaused.save).toEqual(seed);
    expect(await readSaved(page)).toEqual(seed);

    // Confirm aborts the race, closes overlays and returns to a fresh Main Menu.
    await page.getByTestId('settings-reset').click();
    await expect(page.getByTestId('confirm-dialog')).toBeVisible();
    await page.getByTestId('confirm-ok').click();
    await page.waitForFunction(() => window.__racingGame.getSnapshot().state === 'MAIN_MENU', null, {
      timeout: 5000,
    });
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await expect(page.getByTestId('screen-pause')).toBeHidden();
    await expect(settingsOverlay).toHaveCount(0);
    await expect(
      page.locator('[data-testid="toast"][data-kind="success"]').last(),
    ).toHaveText('Progress reset to a fresh profile.');
    let snapshot = await readSnapshot(page);
    expect(snapshot.state).toBe('MAIN_MENU');
    expect(snapshot.race).toBeNull();
    expect(snapshot.lastResult).toBeNull();
    expect(snapshot.overlays).toEqual([]);
    expect(snapshot.save).toEqual(defaults);
    expect(await readSaved(page)).toEqual(defaults);
    await expect(page.getByTestId('main-coins')).toHaveAttribute('data-value', '0');
    await expect(page.getByTestId('main-level')).toHaveAttribute('data-value', '1');
    await expect(page.getByTestId('main-standings')).toHaveCount(0);

    // Nothing from the aborted race can land after the reset.
    await page.waitForTimeout(400);
    snapshot = await readSnapshot(page);
    expect(snapshot.state).toBe('MAIN_MENU');
    expect(snapshot.race).toBeNull();
    expect(snapshot.save).toEqual(defaults);
    expect(await readSaved(page)).toEqual(defaults);

    await reloadApp(page);
    expect((await readSnapshot(page)).save).toEqual(defaults);
    await expect(page.getByTestId('main-coins')).toHaveAttribute('data-value', '0');
    expect(errors).toEqual([]);
  });

  test('closing mid-race or abandoning from Pause writes nothing and preserves previous progress', async ({
    page,
  }) => {
    test.setTimeout(120000);
    const errors = collectErrors(page);
    const seed = normalizeSaveData(makeProgressRawSave(), config);
    await boot(page, { seed, overrides: FAST_SOLO });
    await enableAutopilot(page);

    expect((await readSnapshot(page)).save).toEqual(seed);
    const seedRaw = await page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY);
    expect(JSON.parse(seedRaw)).toEqual(seed);

    // (a) Reload mid-race: the unfinished race awards nothing and writes nothing.
    await launchSoloCircuit(page);
    await page.waitForFunction(
      () => {
        const snapshot = window.__racingGame.getSnapshot();
        return snapshot.state === 'RACING' && (snapshot.race?.elapsedMs || 0) >= 150;
      },
      null,
      { timeout: 15000 },
    );
    expect(await page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY)).toBe(
      seedRaw,
    );
    await reloadApp(page);
    let snapshot = await readSnapshot(page);
    expect(snapshot.state).toBe('MAIN_MENU');
    expect(snapshot.save).toEqual(seed);
    expect(await page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY)).toBe(
      seedRaw,
    );
    await expect(page.getByTestId('screen-results')).toHaveCount(0);
    await expect(page.getByTestId('main-coins')).toHaveAttribute('data-value', '500');
    await expect(page.getByTestId('main-level')).toHaveAttribute('data-value', '2');
    await expect(page.getByTestId('main-xp')).toHaveAttribute('data-value', '100');

    // (b) Abandon from Pause: confirm dialog, no rewards, no writes, progress preserved.
    await launchSoloCircuit(page);
    await page.waitForFunction(
      () => {
        const snapshot = window.__racingGame.getSnapshot();
        return snapshot.state === 'RACING' && (snapshot.race?.elapsedMs || 0) >= 150;
      },
      null,
      { timeout: 15000 },
    );
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__racingGame.getSnapshot().state === 'PAUSED', null, {
      timeout: 5000,
    });
    await page.getByTestId('pause-return-menu').click();
    await expect(page.getByTestId('confirm-dialog')).toBeVisible();
    await expect(page.getByTestId('confirm-title')).toHaveText('Abandon Race?');
    await expect(page.getByTestId('confirm-message')).toHaveText(
      'Return to the menu? This unfinished race will not award coins, XP or championship progress.',
    );
    await expect(page.getByTestId('confirm-ok')).toHaveText('Abandon');
    await expect(page.getByTestId('confirm-cancel')).toHaveText('Stay');
    await page.getByTestId('confirm-ok').click();
    await page.waitForFunction(() => window.__racingGame.getSnapshot().state === 'MAIN_MENU', null, {
      timeout: 5000,
    });
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    snapshot = await readSnapshot(page);
    expect(snapshot.race).toBeNull();
    expect(snapshot.lastResult).toBeNull();
    expect(snapshot.save).toEqual(seed);
    expect(await page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY)).toBe(
      seedRaw,
    );
    await page.waitForTimeout(300);
    expect((await readSnapshot(page)).save).toEqual(seed);
    expect(await page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY)).toBe(
      seedRaw,
    );
    await expect(page.getByTestId('screen-results')).toHaveCount(0);
    await expect(page.getByTestId('main-coins')).toHaveAttribute('data-value', '500');
    await expect(page.getByTestId('main-level')).toHaveAttribute('data-value', '2');

    // Reload after abandoning still shows the untouched progress.
    await reloadApp(page);
    snapshot = await readSnapshot(page);
    expect(snapshot.save).toEqual(seed);
    expect(await page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY)).toBe(
      seedRaw,
    );
    await expect(page.getByTestId('main-coins')).toHaveAttribute('data-value', '500');
    await expect(page.getByTestId('main-xp')).toHaveAttribute('data-value', '100');
    await expect(page.getByTestId('main-level')).toHaveAttribute('data-value', '2');
    expect(errors).toEqual([]);
  });
});
