import { test, expect } from '@playwright/test';
import config from '../../src/config/index.js';
import { createDefaultSave } from '../../src/systems/SaveManager.js';

const SAVE_KEY = 'top-down-racing.save';
const TRACK_IDS = [
  'industrial-circuit',
  'city-circuit',
  'desert-speedway',
  'night-circuit',
  'technical-raceway',
];
const TRACK_NAMES = {
  'industrial-circuit': 'Industrial Circuit',
  'city-circuit': 'City Circuit',
  'desert-speedway': 'Desert Speedway',
  'night-circuit': 'Night Circuit',
  'technical-raceway': 'Technical Raceway',
};
const TRACK_DIFFICULTY = {
  'industrial-circuit': 1,
  'city-circuit': 2,
  'desert-speedway': 3,
  'night-circuit': 4,
  'technical-raceway': 5,
};
const TRACK_UNLOCK_LEVEL = {
  'industrial-circuit': 1,
  'city-circuit': 2,
  'desert-speedway': 4,
  'night-circuit': 6,
  'technical-raceway': 8,
};
const VEHICLE_IDS = ['starter-gt', 'drifter', 'vortex', 'titan', 'phantom'];
const UPGRADE_CATEGORIES = ['engine', 'tires', 'handling', 'brakes', 'nitro', 'boost'];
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

test.describe('T032 boot smoke and navigation shell', () => {
  test('page loads without console/page errors, canvas and UI root exist, Main Menu renders saved defaults', async ({
    page,
  }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`console: ${message.text()}`);
    });

    await page.goto('/?e2e=1');
    await expect(page.getByTestId('game-canvas')).toBeVisible();
    await expect(page.locator('#ui-root')).toBeAttached();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();

    const title = page.getByTestId('main-title');
    await expect(title).toContainText('TOP-DOWN RACING');
    await expect(title).toContainText('Circuit Championship');

    await expect(page.getByTestId('main-level')).toHaveText('Level 1');
    await expect(page.getByTestId('main-level')).toHaveAttribute('data-value', '1');
    await expect(page.getByTestId('main-xp')).toHaveText('0 XP · next level at 100 XP');
    await expect(page.getByTestId('main-xp')).toHaveAttribute('data-value', '0');
    await expect(page.getByTestId('main-xp')).toHaveAttribute('data-next', '100');
    await expect(page.getByTestId('main-coins')).toHaveText('Coins: 0');
    await expect(page.getByTestId('main-coins')).toHaveAttribute('data-value', '0');

    const canvasBox = await page.getByTestId('game-canvas').evaluate((canvas) => ({
      width: canvas.width,
      height: canvas.height,
      clientWidth: canvas.clientWidth,
      clientHeight: canvas.clientHeight,
    }));
    expect(canvasBox.width).toBeGreaterThan(0);
    expect(canvasBox.height).toBeGreaterThan(0);
    expect(canvasBox.clientWidth).toBeGreaterThan(0);
    expect(canvasBox.clientHeight).toBeGreaterThan(0);

    expect(errors).toEqual([]);
  });

  test('only implemented destinations are visible; visible entries navigate with real actions', async ({
    page,
  }) => {
    await page.goto('/?e2e=1');
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();

    // Implemented navigation in this phase.
    await expect(page.getByTestId('main-play')).toBeVisible();
    await expect(page.getByTestId('main-championship')).toBeVisible();
    await expect(page.getByTestId('main-championship')).toHaveText('Championship');
    await expect(page.getByTestId('main-track-selection')).toBeVisible();
    await expect(page.getByTestId('main-time-trial')).toBeVisible();
    await expect(page.getByTestId('main-time-trial')).toHaveText('Time Trial');
    await expect(page.getByTestId('main-profile')).toBeVisible();
    await expect(page.getByTestId('main-profile')).toContainText('Level 1');
    await expect(page.getByTestId('main-profile')).toContainText('Coins: 0');

    // Destinations whose phases have not landed are not rendered at all, and
    // Standings stays hidden until a championship run exists.
    await expect(page.getByTestId('main-garage')).toBeVisible();
    await expect(page.getByTestId('main-garage')).toHaveText('Garage');
    await expect(page.getByTestId('main-car-selection')).toBeVisible();
    await expect(page.getByTestId('main-car-selection')).toHaveText('Car Selection');
    await expect(page.getByTestId('main-settings')).toBeVisible();
    await expect(page.getByTestId('main-settings')).toHaveText('Settings');
    await expect(page.getByTestId('main-standings')).toHaveCount(0);

    // Player Profile overlay opens from the Main Menu and closes back to it.
    await page.getByTestId('main-profile').click();
    await expect(page.locator('.overlay-scrim[data-overlay="player-profile"]')).toBeVisible();
    await expect(page.getByTestId('screen-profile')).toBeVisible();
    await page.getByTestId('profile-back').click();
    await expect(page.locator('.overlay-scrim[data-overlay="player-profile"]')).toHaveCount(0);
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();

    // Main Menu -> Mode Selection.
    await page.getByTestId('main-play').click();
    await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
    await expect(page.getByTestId('screen-main-menu')).toBeHidden();
    await expect(page.getByTestId('mode-coins')).toHaveText('Coins: 0');
    await expect(page.getByTestId('mode-circuit-card')).toBeVisible();
    await expect(page.getByTestId('mode-circuit-card')).toContainText('5 laps');
    await expect(page.getByTestId('mode-circuit-card')).toContainText('5 AI rivals');
    await expect(page.getByTestId('mode-circuit-select')).toBeVisible();
    await expect(page.getByTestId('mode-time-trial-card')).toBeVisible();
    await expect(page.getByTestId('mode-time-trial-card')).toContainText(
      'Time Trial — 3 solo timed laps; set track records and earn rewards',
    );
    await expect(page.getByTestId('mode-time-trial-select')).toBeVisible();
    await expect(page.getByTestId('mode-time-trial-select')).toHaveText('Select Track');
    await expect(page.getByTestId('mode-championship-card')).toBeVisible();
    await expect(page.getByTestId('mode-championship-card')).toContainText(
      'Championship — Nova Championship: 3 events, points standings, championship rewards',
    );
    await expect(page.getByTestId('mode-championship-summary')).toHaveText(
      'No active championship',
    );
    await expect(page.getByTestId('mode-championship-start')).toBeVisible();
    await expect(page.getByTestId('mode-championship-start')).toHaveText('Start Championship');
    await expect(page.getByTestId('mode-championship-resume')).toHaveCount(0);
    await expect(page.getByTestId('mode-championship-standings')).toHaveCount(0);
    await expect(page.getByTestId('mode-back')).toBeVisible();

    // Mode Selection -> Time Trial Track Selection has no difficulty controls.
    await page.getByTestId('mode-time-trial-select').click();
    await expect(page.getByTestId('screen-track-selection')).toBeVisible();
    await expect(page.getByTestId('screen-track-selection')).toContainText(
      'Select Track — Time Trial',
    );
    await expect(page.getByTestId('track-mode-note')).toHaveText(
      'Solo timed run — difficulty does not apply',
    );
    await expect(page.getByTestId('track-difficulty-easy')).toHaveCount(0);
    await expect(page.getByTestId('track-difficulty-normal')).toHaveCount(0);
    await expect(page.getByTestId('track-difficulty-hard')).toHaveCount(0);
    await expect(page.getByTestId('track-start')).toHaveText('Start Time Trial');
    await expect(page.getByTestId('track-start')).toBeEnabled();
    await page.getByTestId('track-back').click();
    await expect(page.getByTestId('screen-mode-selection')).toBeVisible();

    // Mode Selection -> Track Selection.
    await page.getByTestId('mode-circuit-select').click();
    await expect(page.getByTestId('screen-track-selection')).toBeVisible();
    await expect(page.getByTestId('track-coins')).toHaveText('Coins: 0');

    for (const trackId of TRACK_IDS) {
      await expect(page.getByTestId(`track-card-${trackId}`)).toBeVisible();
      await expect(page.getByTestId(`track-name-${trackId}`)).not.toBeEmpty();
      await expect(page.getByTestId(`track-preview-${trackId}`)).toBeVisible();
      await expect(page.getByTestId(`track-preview-${trackId}`)).toHaveAttribute(
        'aria-label',
        /preview$/,
      );
      await expect(page.getByTestId(`track-difficulty-${trackId}`)).toHaveAttribute(
        'data-value',
        /^[1-5]$/,
      );
      await expect(page.getByTestId(`track-best-${trackId}`)).toHaveText('No record yet');
    }

    // Fixed order check.
    const order = await page
      .locator('[data-testid^="track-card-"]')
      .evaluateAll((cards) => cards.map((card) => card.dataset.trackId));
    expect(order).toEqual(TRACK_IDS);

    await expect(page.getByTestId('track-card-industrial-circuit')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('track-unlocked-industrial-circuit')).toBeVisible();
    await expect(page.getByTestId('track-lock-industrial-circuit')).toBeHidden();
    await expect(page.getByTestId('track-lock-city-circuit')).toBeVisible();
    await expect(page.getByTestId('track-lock-city-circuit')).toContainText('Level 2');
    await expect(page.getByTestId('track-unlocked-city-circuit')).toBeHidden();

    // Preview canvases contain a real rendered image, not a blank fill.
    const distinctColours = await page
      .getByTestId('track-preview-industrial-circuit')
      .evaluate((canvas) => {
        const ctx = canvas.getContext('2d');
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const seen = new Set();
        for (let i = 0; i < data.length; i += 4 * 89) {
          seen.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
        }
        return seen.size;
      });
    expect(distinctColours).toBeGreaterThan(2);

    // Clicking a locked card selects it and shows its requirement.
    await page.getByTestId('track-card-desert-speedway').click();
    await expect(page.getByTestId('track-card-desert-speedway')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('track-card-industrial-circuit')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expect(page.getByTestId('track-lock-desert-speedway')).toContainText('Level 4');

    // Start controls are wired; a locked selection blocks start with a visible reason.
    await expect(page.getByTestId('track-start')).toBeVisible();
    await expect(page.getByTestId('track-start')).toBeDisabled();
    await expect(page.getByTestId('track-start-reason')).toBeVisible();
    await expect(page.getByTestId('track-start-reason')).toContainText('Level 4');
    for (const difficulty of ['easy', 'normal', 'hard']) {
      await expect(page.getByTestId(`track-difficulty-${difficulty}`)).toBeVisible();
    }
    await expect(page.getByTestId('track-difficulty-normal')).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Track Selection -> Back -> Mode Selection -> Back -> Main Menu.
    await page.getByTestId('track-back').click();
    await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
    await page.getByTestId('mode-back').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();

    // Main Menu -> Track Selection direct entry, then back to Main Menu.
    await page.getByTestId('main-track-selection').click();
    await expect(page.getByTestId('screen-track-selection')).toBeVisible();
    await expect(page.getByTestId('screen-track-selection')).toContainText(
      'Select Track — Circuit Racing',
    );
    // Previously highlighted track stays highlighted while valid.
    await expect(page.getByTestId('track-card-desert-speedway')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByTestId('track-back').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await expect(page.getByTestId('screen-track-selection')).toBeHidden();

    // Main Menu -> Time Trial direct entry, then back to Main Menu.
    await page.getByTestId('main-time-trial').click();
    await expect(page.getByTestId('screen-track-selection')).toBeVisible();
    await expect(page.getByTestId('screen-track-selection')).toContainText(
      'Select Track — Time Trial',
    );
    await expect(page.getByTestId('track-mode-note')).toBeVisible();
    await expect(page.getByTestId('track-start')).toHaveText('Start Time Trial');
    await page.getByTestId('track-back').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
  });

  test('debug API is exposed only with ?e2e=1 and reports state, snapshot and saved defaults', async ({
    page,
  }) => {
    await page.goto('/?e2e=1');
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();

    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('MAIN_MENU');
    const snapshot = await page.evaluate(() => window.__racingGame.getSnapshot());
    expect(snapshot.state).toBe('MAIN_MENU');
    expect(snapshot.overlays).toEqual([]);
    expect(snapshot.race).toBeNull();
    expect(snapshot.lastResult).toBeNull();
    expect(snapshot.nextRace).toBeNull();
    expect(snapshot.save).toMatchObject({
      version: 1,
      player: { coins: 0, xp: 0, level: 1, totalRaces: 0, totalWins: 0 },
      garage: { ownedCars: ['starter-gt'], selectedCar: 'starter-gt' },
      tracks: { unlocked: ['industrial-circuit'] },
      championship: { active: null, lastCompleted: null },
      records: { bestLaps: {} },
      transactions: [],
      claimedRewards: [],
    });
    expect(Object.keys(snapshot.save.garage.upgrades['starter-gt'])).toEqual([
      'engine',
      'tires',
      'handling',
      'brakes',
      'nitro',
      'boost',
    ]);

    // Navigation is reflected in the debug API.
    await page.getByTestId('main-play').click();
    await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('MODE_SELECTION');

    // The debug API and overrides are absent without ?e2e=1.
    await page.goto('/');
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    expect(await page.evaluate(() => typeof window.__racingGame)).toBe('undefined');
  });

  test('saved values load from LocalStorage, normalize, and render after reload', async ({
    page,
  }) => {
    await page.goto('/?e2e=1');
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();

    await page.evaluate(() => {
      localStorage.setItem(
        'top-down-racing.save',
        JSON.stringify({
          version: 1,
          player: { coins: 345, xp: 120, level: 1, totalRaces: 3, totalWins: 1 },
          garage: { ownedCars: ['starter-gt'], selectedCar: 'starter-gt' },
        }),
      );
    });
    await page.reload();

    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await expect(page.getByTestId('main-coins')).toHaveText('Coins: 345');
    await expect(page.getByTestId('main-coins')).toHaveAttribute('data-value', '345');
    // 120 XP crosses the level-2 threshold (100); stored level 1 is re-derived.
    await expect(page.getByTestId('main-level')).toHaveText('Level 2');
    await expect(page.getByTestId('main-level')).toHaveAttribute('data-value', '2');
    await expect(page.getByTestId('main-xp')).toHaveText('120 XP · next level at 250 XP');
    await expect(page.getByTestId('main-xp')).toHaveAttribute('data-value', '120');
    await expect(page.getByTestId('main-xp')).toHaveAttribute('data-next', '250');
  });
});

// ---------------------------------------------------------------------------
// US8 — All-screen navigation walkthrough (T114)
// ---------------------------------------------------------------------------

function collectErrors(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  return errors;
}

async function boot(page, { overrides = null, seed = null } = {}) {
  if (overrides) {
    await page.addInitScript((value) => {
      window.__RACE_TEST_OVERRIDES__ = value;
    }, overrides);
  }
  if (seed) {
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

async function readSnapshot(page) {
  return page.evaluate(() => window.__racingGame.getSnapshot());
}

async function readSaved(page) {
  return page.evaluate((key) => {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  }, SAVE_KEY);
}

async function enableAutopilot(page) {
  await page.evaluate(() => window.__racingGame.test.setPlayerAutopilot(true));
  const snapshot = await readSnapshot(page);
  expect(snapshot.autopilot).toBe(true);
}

async function waitForRacing(page, timeout = 15000) {
  await page.waitForFunction(
    () => {
      const snapshot = window.__racingGame?.getSnapshot?.();
      return (
        snapshot?.state === 'RACING' &&
        snapshot?.race?.status === 'racing' &&
        (snapshot.race.elapsedMs || 0) >= 50
      );
    },
    null,
    { timeout },
  );
  return readSnapshot(page);
}

async function waitForPaused(page, timeout = 5000) {
  await page.waitForFunction(
    () => window.__racingGame.getSnapshot().state === 'PAUSED',
    null,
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

function overlayScrim(page, view) {
  return page.locator(`.overlay-scrim[data-overlay="${view}"]`);
}

async function assertBaseInert(page, testId) {
  const base = page.getByTestId(testId);
  await expect(base).toHaveAttribute('inert', '');
  await expect(base).toHaveAttribute('aria-hidden', 'true');
}

async function assertBaseActive(page, testId) {
  const base = page.getByTestId(testId);
  await expect(base).not.toHaveAttribute('inert', '');
  await expect(base).not.toHaveAttribute('aria-hidden', 'true');
}

async function assertNoInertControls(page) {
  const report = await page.evaluate(() => {
    const isVisible = (el) => {
      if (!el || el.hidden) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };
    const nameOf = (el) => {
      const aria = el.getAttribute('aria-label');
      if (aria && aria.trim()) return aria.trim();
      const labelledBy = el.getAttribute('aria-labelledby');
      if (labelledBy) {
        const text = labelledBy
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent || '')
          .join(' ')
          .trim();
        if (text) return text;
      }
      if (el.labels && el.labels.length) {
        const text = Array.from(el.labels)
          .map((label) => label.textContent || '')
          .join(' ')
          .trim();
        if (text) return text;
      }
      return (el.textContent || '').trim();
    };
    const controls = Array.from(
      document.querySelectorAll('button, input, select, textarea, a[href]'),
    ).filter(isVisible);
    const unnamed = [];
    const disabledWithoutReason = [];
    for (const el of controls) {
      if (!nameOf(el)) unnamed.push(el.outerHTML.slice(0, 140));
      if (el.disabled) {
        const scope = el.closest('[data-testid^="screen-"]') || document;
        const reasons = Array.from(
          scope.querySelectorAll('[data-testid$="-reason"], [data-testid="results-next-reason"]'),
        ).filter(isVisible);
        if (reasons.length === 0) {
          disabledWithoutReason.push(el.getAttribute('data-testid') || el.outerHTML.slice(0, 140));
        }
      }
    }
    return { count: controls.length, unnamed, disabledWithoutReason };
  });
  expect(
    report.unnamed,
    `visible controls without accessible names: ${report.unnamed.join(' | ')}`,
  ).toEqual([]);
  expect(
    report.disabledWithoutReason,
    `disabled controls without a visible reason: ${report.disabledWithoutReason.join(' | ')}`,
  ).toEqual([]);
  return report.count;
}

function makeSeededSave({
  coins = 0,
  xp = 0,
  level = 1,
  totalRaces = 0,
  totalWins = 0,
  unlockedTracks = ['industrial-circuit'],
  bestLaps = {},
  championship = null,
  difficulty = 'normal',
} = {}) {
  const save = createDefaultSave(config);
  save.player = { coins, xp, level, totalRaces, totalWins };
  save.tracks.unlocked = unlockedTracks.slice();
  save.records.bestLaps = JSON.parse(JSON.stringify(bestLaps));
  save.settings.difficulty = difficulty;
  if (championship) save.championship = JSON.parse(JSON.stringify(championship));
  return save;
}

function formatTimeMs(ms) {
  const total = Math.max(0, Math.round(Number(ms)));
  const minutes = Math.floor(total / 60000);
  const seconds = Math.floor((total % 60000) / 1000);
  const millis = total % 1000;
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

test.describe('US8 all-screen navigation walkthrough (T114)', () => {
  test('walks all eleven screens from Main Menu using visible controls and returns every non-race screen to Main Menu', async ({
    page,
  }) => {
    test.setTimeout(240000);
    const errors = collectErrors(page);
    await boot(page, { overrides: FAST_SOLO });
    await enableAutopilot(page);

    // ---- 1. Main Menu ----
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await expect(page.getByTestId('main-title')).toContainText('TOP-DOWN RACING');
    await expect(page.getByTestId('main-title')).toContainText('Circuit Championship');
    for (const id of [
      'main-play',
      'main-garage',
      'main-car-selection',
      'main-championship',
      'main-time-trial',
      'main-track-selection',
      'main-profile',
      'main-settings',
    ]) {
      await expect(page.getByTestId(id)).toBeVisible();
    }
    await expect(page.getByTestId('main-standings')).toHaveCount(0);
    await assertNoInertControls(page);
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('MAIN_MENU');

    // ---- 2. Player Profile overlay ----
    await page.getByTestId('main-profile').click();
    const profileOverlay = overlayScrim(page, 'player-profile');
    await expect(profileOverlay).toBeVisible();
    await expect(profileOverlay.getByTestId('screen-profile')).toBeVisible();
    await expect(profileOverlay.getByTestId('profile-title')).toHaveText('Player Profile');
    await assertBaseInert(page, 'screen-main-menu');
    await expect(profileOverlay.getByTestId('profile-back')).toBeFocused();
    await assertNoInertControls(page);
    await page.keyboard.press('Escape');
    await expect(profileOverlay).toHaveCount(0);
    await assertBaseActive(page, 'screen-main-menu');
    await expect(page.getByTestId('main-profile')).toBeFocused();
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('MAIN_MENU');

    // ---- 3. Settings overlay ----
    await page.getByTestId('main-settings').click();
    const settingsOverlay = overlayScrim(page, 'settings');
    await expect(settingsOverlay).toBeVisible();
    await expect(settingsOverlay.getByTestId('screen-settings')).toBeVisible();
    await expect(settingsOverlay.getByTestId('screen-settings')).toHaveAttribute(
      'data-mode',
      'overlay',
    );
    await assertBaseInert(page, 'screen-main-menu');
    await expect(settingsOverlay.getByTestId('settings-back')).toBeFocused();
    for (const [key, expected] of [
      ['master', 80],
      ['music', 70],
      ['sfx', 80],
    ]) {
      await expect(settingsOverlay.getByTestId(`settings-${key}-volume`)).toHaveValue(
        String(expected),
      );
      await expect(settingsOverlay.getByTestId(`settings-${key}-value`)).toHaveText(
        `${expected}%`,
      );
      await expect(settingsOverlay.getByTestId(`settings-${key}-value`)).toHaveAttribute(
        'data-value',
        String(expected),
      );
    }
    await expect(settingsOverlay.getByTestId('settings-music-enabled')).toBeChecked();
    await expect(settingsOverlay.getByTestId('settings-sfx-enabled')).toBeChecked();
    await expect(settingsOverlay.getByTestId('settings-reset')).toBeVisible();
    await assertNoInertControls(page);
    await settingsOverlay.getByTestId('settings-master-volume').evaluate((el) => {
      el.value = '55';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(settingsOverlay.getByTestId('settings-master-value')).toHaveText('55%');
    await settingsOverlay.getByTestId('settings-music-enabled').uncheck();
    let saved = await readSaved(page);
    expect(saved.settings.masterVolume).toBeCloseTo(0.55, 5);
    expect(saved.settings.musicEnabled).toBe(false);
    await settingsOverlay.getByTestId('settings-music-enabled').check();
    await settingsOverlay.getByTestId('settings-back').click();
    await expect(settingsOverlay).toHaveCount(0);
    await assertBaseActive(page, 'screen-main-menu');
    await expect(page.getByTestId('main-settings')).toBeFocused();
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('MAIN_MENU');

    // ---- 4. Garage ----
    await page.getByTestId('main-garage').click();
    await expect(page.getByTestId('screen-garage')).toBeVisible();
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('GARAGE');
    await expect(page.getByTestId('garage-coins')).toHaveText('Coins: 0');
    for (const vehicleId of VEHICLE_IDS) {
      await expect(page.getByTestId(`garage-car-${vehicleId}`)).toBeVisible();
    }
    await expect(page.getByTestId('garage-car-starter-gt')).toHaveAttribute(
      'data-focused',
      'true',
    );
    await expect(page.getByTestId('garage-selected-badge')).toHaveText('Selected Vehicle');
    for (const category of UPGRADE_CATEGORIES) {
      await expect(page.getByTestId(`upgrade-row-${category}`)).toBeVisible();
    }
    await assertNoInertControls(page);
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('GARAGE');
    await page.getByTestId('garage-back').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('MAIN_MENU');

    // ---- 5. Vehicle Selection ----
    await page.getByTestId('main-car-selection').click();
    await expect(page.getByTestId('screen-vehicle-selection')).toBeVisible();
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('CAR_SELECTION');
    await expect(page.getByTestId('vehicle-coins')).toHaveText('Coins: 0');
    await expect(page.getByTestId('vehicle-current-selected')).toHaveText('Rookie GT');
    for (const vehicleId of VEHICLE_IDS) {
      await expect(page.getByTestId(`vehicle-card-${vehicleId}`)).toBeVisible();
      await expect(page.getByTestId(`vehicle-preview-${vehicleId}`)).toBeVisible();
      await expect(page.getByTestId(`vehicle-name-${vehicleId}`)).not.toBeEmpty();
      for (const stat of ['speed', 'accel', 'handling', 'braking', 'nitro']) {
        await expect(page.getByTestId(`vehicle-stat-${stat}-${vehicleId}`)).toHaveAttribute(
          'data-value',
          /^\d+(\.\d+)?$/,
        );
      }
    }
    await expect(page.getByTestId('vehicle-card-starter-gt')).toHaveAttribute(
      'data-selected',
      'true',
    );
    await expect(page.getByTestId('vehicle-selected-starter-gt')).toHaveText('Selected');
    await assertNoInertControls(page);
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('CAR_SELECTION');
    await page.getByTestId('vehicle-back').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();

    // ---- 6. Mode Selection ----
    await page.getByTestId('main-play').click();
    await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('MODE_SELECTION');
    await expect(page.getByTestId('screen-mode-selection')).toContainText('Select Mode');
    await expect(page.getByTestId('mode-coins')).toHaveText('Coins: 0');
    await expect(page.getByTestId('mode-difficulty-normal')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('mode-circuit-card')).toContainText('Circuit Racing —');
    await expect(page.getByTestId('mode-circuit-card')).toContainText('laps against');
    await expect(page.getByTestId('mode-time-trial-card')).toContainText(
      'Time Trial — 3 solo timed laps',
    );
    await expect(page.getByTestId('mode-championship-card')).toContainText(
      'Nova Championship: 3 events',
    );
    await expect(page.getByTestId('mode-championship-summary')).toHaveText(
      'No active championship',
    );
    await expect(page.getByTestId('mode-championship-start')).toHaveText('Start Championship');
    await expect(page.getByTestId('mode-championship-resume')).toHaveCount(0);
    await expect(page.getByTestId('mode-championship-standings')).toHaveCount(0);
    await assertNoInertControls(page);
    await page.getByTestId('mode-difficulty-hard').click();
    await expect(page.getByTestId('mode-difficulty-hard')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('mode-difficulty-normal')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect((await readSaved(page)).settings.difficulty).toBe('hard');
    await page.getByTestId('mode-difficulty-normal').click();
    await expect(page.getByTestId('mode-difficulty-normal')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect((await readSaved(page)).settings.difficulty).toBe('normal');
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('MODE_SELECTION');
    await page.getByTestId('mode-back').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();

    // Main Menu Championship entry highlights and focuses the championship card.
    await page.getByTestId('main-championship').click();
    await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
    await expect(page.getByTestId('mode-championship-card')).toHaveAttribute(
      'data-autofocus',
      '',
    );
    await expect(page.getByTestId('mode-championship-card')).toHaveClass(/is-highlighted/);
    await expect(page.getByTestId('mode-championship-card')).toBeFocused();
    await page.getByTestId('mode-back').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();

    // ---- 7. Track Selection (Circuit) ----
    await page.getByTestId('main-track-selection').click();
    await expect(page.getByTestId('screen-track-selection')).toBeVisible();
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('TRACK_SELECTION');
    await expect(page.getByTestId('screen-track-selection')).toContainText(
      'Select Track — Circuit Racing',
    );
    await expect(page.getByTestId('track-coins')).toHaveText('Coins: 0');
    const trackOrder = await page
      .locator('[data-testid^="track-card-"]')
      .evaluateAll((cards) => cards.map((card) => card.dataset.trackId));
    expect(trackOrder).toEqual(TRACK_IDS);
    for (const trackId of TRACK_IDS) {
      await expect(page.getByTestId(`track-name-${trackId}`)).toHaveText(TRACK_NAMES[trackId]);
      await expect(page.getByTestId(`track-preview-${trackId}`)).toHaveAttribute(
        'aria-label',
        `${TRACK_NAMES[trackId]} preview`,
      );
      await expect(page.getByTestId(`track-difficulty-${trackId}`)).toHaveAttribute(
        'data-value',
        String(TRACK_DIFFICULTY[trackId]),
      );
      await expect(page.getByTestId(`track-best-${trackId}`)).toHaveText('No record yet');
    }
    const previewSignatures = await page
      .locator('[data-testid^="track-preview-"]')
      .evaluateAll((canvases) =>
        canvases.map((canvas) => {
          const ctx = canvas.getContext('2d');
          const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const seen = new Set();
          let hash = 0;
          for (let i = 0; i < data.length; i += 4 * 53) {
            seen.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
            hash = (hash * 31 + data[i] + data[i + 1] * 3 + data[i + 2] * 7) >>> 0;
          }
          return { distinct: seen.size, hash };
        }),
      );
    expect(previewSignatures).toHaveLength(5);
    for (const signature of previewSignatures) expect(signature.distinct).toBeGreaterThan(2);
    expect(new Set(previewSignatures.map((signature) => signature.hash)).size).toBe(5);
    await expect(page.getByTestId('track-card-industrial-circuit')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('track-unlocked-industrial-circuit')).toBeVisible();
    await expect(page.getByTestId('track-lock-industrial-circuit')).toBeHidden();
    await expect(page.getByTestId('track-start')).toBeEnabled();
    await expect(page.getByTestId('track-start')).toHaveText('Start Race');
    for (const trackId of ['city-circuit', 'desert-speedway', 'night-circuit', 'technical-raceway']) {
      const level = TRACK_UNLOCK_LEVEL[trackId];
      await expect(page.getByTestId(`track-lock-${trackId}`)).toBeVisible();
      await expect(page.getByTestId(`track-lock-${trackId}`)).toHaveText(
        `Locked — reach Level ${level}`,
      );
      await expect(page.getByTestId(`track-unlocked-${trackId}`)).toBeHidden();
      await page.getByTestId(`track-card-${trackId}`).click();
      await expect(page.getByTestId(`track-card-${trackId}`)).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId('track-start')).toBeDisabled();
      await expect(page.getByTestId('track-start-reason')).toBeVisible();
      await expect(page.getByTestId('track-start-reason')).toHaveText(
        `Locked — reach Level ${level} to unlock ${TRACK_NAMES[trackId]}`,
      );
      await assertNoInertControls(page);
    }
    await page.getByTestId('track-difficulty-hard').click();
    await expect(page.getByTestId('track-difficulty-hard')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect((await readSaved(page)).settings.difficulty).toBe('hard');
    await page.getByTestId('track-difficulty-easy').click();
    await expect(page.getByTestId('track-difficulty-easy')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect((await readSaved(page)).settings.difficulty).toBe('easy');
    await page.getByTestId('track-difficulty-normal').click();
    await expect(page.getByTestId('track-difficulty-normal')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect((await readSaved(page)).settings.difficulty).toBe('normal');
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('TRACK_SELECTION');
    await page.getByTestId('track-back').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('MAIN_MENU');

    // ---- 7b. Track Selection (Time Trial) ----
    await page.getByTestId('main-time-trial').click();
    await expect(page.getByTestId('screen-track-selection')).toBeVisible();
    await expect(page.getByTestId('screen-track-selection')).toContainText(
      'Select Track — Time Trial',
    );
    await expect(page.getByTestId('track-mode-note')).toHaveText(
      'Solo timed run — difficulty does not apply',
    );
    for (const difficulty of ['easy', 'normal', 'hard']) {
      await expect(page.getByTestId(`track-difficulty-${difficulty}`)).toHaveCount(0);
    }
    await expect(page.getByTestId('track-start')).toHaveText('Start Time Trial');
    await expect(page.getByTestId('track-card-technical-raceway')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('track-start')).toBeDisabled();
    await expect(page.getByTestId('track-start-reason')).toContainText('Technical Raceway');
    await page.getByTestId('track-card-industrial-circuit').click();
    await expect(page.getByTestId('track-start')).toBeEnabled();
    await assertNoInertControls(page);
    await page.getByTestId('track-back').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();

    // ---- 8. Racing screen, Pause Menu, Settings overlay and confirm dialog ----
    await page.getByTestId('main-play').click();
    await page.getByTestId('mode-circuit-select').click();
    await expect(page.getByTestId('screen-track-selection')).toBeVisible();
    await page.getByTestId('track-card-industrial-circuit').click();
    await page.getByTestId('track-start').click();
    await expect(page.getByTestId('game-view')).toBeVisible();
    await expect(page.getByTestId('screen-track-selection')).toBeHidden();
    expect(
      await page.evaluate(
        () =>
          document.activeElement === document.body ||
          !document.activeElement?.closest?.('button'),
      ),
    ).toBe(true);
    await expect(page.locator('#ui-root button:visible')).toHaveCount(0);
    const firstRace = await waitForRacing(page);
    expect(firstRace.state).toBe('RACING');
    expect(firstRace.race.mode).toBe('circuit');
    expect(firstRace.race.trackId).toBe('industrial-circuit');
    await expect(page.locator('#ui-root button:visible')).toHaveCount(0);

    await page.keyboard.press('Escape');
    await waitForPaused(page);
    await expect(page.getByTestId('screen-pause')).toBeVisible();
    await expect(page.getByTestId('screen-pause')).toContainText('Paused');
    await expect(page.getByTestId('pause-subtitle')).toHaveText(
      'Circuit Racing — Industrial Circuit',
    );
    for (const id of ['pause-resume', 'pause-restart', 'pause-settings', 'pause-return-menu']) {
      await expect(page.getByTestId(id)).toBeVisible();
    }
    await expect(page.getByTestId('pause-standings')).toHaveCount(0);
    await expect(page.getByTestId('pause-resume')).toBeFocused();
    await assertNoInertControls(page);

    const pausedBeforeSettings = await readSnapshot(page);
    await page.getByTestId('pause-settings').click();
    const pauseSettingsOverlay = overlayScrim(page, 'settings');
    await expect(pauseSettingsOverlay).toBeVisible();
    await expect(pauseSettingsOverlay.getByTestId('screen-settings')).toBeVisible();
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('PAUSED');
    await assertBaseInert(page, 'screen-pause');
    await expect(pauseSettingsOverlay.getByTestId('settings-back')).toBeFocused();
    await page.waitForTimeout(150);
    const pausedDuringSettings = await readSnapshot(page);
    expect(pausedDuringSettings.state).toBe('PAUSED');
    expect(pausedDuringSettings.race.elapsedMs).toBe(pausedBeforeSettings.race.elapsedMs);
    expect(pausedDuringSettings.race.vehicles.map((vehicle) => [vehicle.x, vehicle.y])).toEqual(
      pausedBeforeSettings.race.vehicles.map((vehicle) => [vehicle.x, vehicle.y]),
    );
    await page.keyboard.press('Escape');
    await expect(pauseSettingsOverlay).toHaveCount(0);
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('PAUSED');
    await assertBaseActive(page, 'screen-pause');
    await expect(page.getByTestId('pause-settings')).toBeFocused();
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__racingGame.getSnapshot().state === 'RACING', null, {
      timeout: 5000,
    });
    await expect(page.getByTestId('screen-pause')).toBeHidden();

    // Pause Restart starts a fresh attempt with a new raceId.
    await page.keyboard.press('Escape');
    await waitForPaused(page);
    const beforeRestart = await readSnapshot(page);
    await page.getByTestId('pause-restart').click();
    await expect(page.getByTestId('screen-pause')).toBeHidden();
    await page.waitForFunction(
      (previousId) => {
        const snapshot = window.__racingGame.getSnapshot();
        return (
          snapshot.state === 'RACING' &&
          snapshot.race?.status === 'racing' &&
          (snapshot.race.elapsedMs || 0) >= 50 &&
          snapshot.race.raceId !== previousId
        );
      },
      beforeRestart.race.raceId,
      { timeout: 15000 },
    );
    const restarted = await readSnapshot(page);
    expect(restarted.race.raceId).not.toBe(beforeRestart.race.raceId);
    expect(restarted.race.mode).toBe('circuit');
    expect(restarted.race.trackId).toBe('industrial-circuit');

    // Return to Menu confirm dialog: focus trap, Escape/Cancel no-op, Confirm abandons with no save changes.
    await page.keyboard.press('Escape');
    await waitForPaused(page);
    const saveBeforeAbandon = await readSaved(page);
    await page.getByTestId('pause-return-menu').click();
    const dialog = page.getByTestId('confirm-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('role', 'alertdialog');
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect(page.getByTestId('confirm-title')).toHaveText('Abandon Race?');
    await expect(page.getByTestId('confirm-message')).toHaveText(
      'Return to the menu? This unfinished race will not award coins, XP or championship progress.',
    );
    await expect(page.getByTestId('confirm-ok')).toHaveText('Abandon');
    await expect(page.getByTestId('confirm-cancel')).toHaveText('Stay');
    await expect(page.getByTestId('confirm-cancel')).toBeFocused();
    await assertBaseInert(page, 'screen-pause');
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('confirm-ok')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('confirm-cancel')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByTestId('confirm-ok')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('PAUSED');
    await assertBaseActive(page, 'screen-pause');
    await expect(page.getByTestId('pause-return-menu')).toBeFocused();
    await page.getByTestId('pause-return-menu').click();
    await page.getByTestId('confirm-cancel').click();
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('PAUSED');
    await page.getByTestId('pause-return-menu').click();
    await page.getByTestId('confirm-ok').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('MAIN_MENU');
    expect(await readSaved(page)).toEqual(saveBeforeAbandon);

    // ---- 9. Race Results ----
    await page.getByTestId('main-play').click();
    await page.getByTestId('mode-circuit-select').click();
    await expect(page.getByTestId('screen-track-selection')).toBeVisible();
    await page.getByTestId('track-card-industrial-circuit').click();
    await page.getByTestId('track-start').click();
    await waitForRacing(page);
    const finished = await waitForResults(page);
    expect(finished.lastResult.mode).toBe('circuit');
    expect(finished.lastResult.trackId).toBe('industrial-circuit');
    await expect(page.getByTestId('screen-results')).toBeVisible();
    await expect(page.getByTestId('results-title')).toHaveText('Race Complete');
    await expect(page.getByTestId('results-subtitle')).toContainText(
      'Industrial Circuit · Circuit Racing · 1 lap',
    );
    await expect(page.getByTestId('results-position')).toHaveAttribute('data-value', '1');
    await expect(page.getByTestId('results-total-time')).toHaveAttribute('data-ms', /^\d+$/);
    await expect(page.getByTestId('results-best-lap')).toHaveAttribute('data-ms', /^\d+$/);
    await expect(
      page.getByTestId('results-laps').locator('[data-testid^="results-lap-"]'),
    ).toHaveCount(1);
    await expect(page.getByTestId('results-coins-total')).toHaveAttribute(
      'data-value',
      String(finished.lastResult.rewards.totalCoins),
    );
    await expect(page.getByTestId('results-coins-balance')).toHaveAttribute(
      'data-value',
      String(finished.save.player.coins),
    );
    await expect(page.getByTestId('results-xp-total')).toHaveAttribute(
      'data-value',
      String(finished.lastResult.rewards.totalXp),
    );
    // Winning the first race grants 100 XP (level 2), unlocking City Circuit,
    // so Next Race is available and targets the next unlocked track.
    expect(finished.lastResult.nextRace).toMatchObject({
      available: true,
      mode: 'circuit',
      trackId: 'city-circuit',
      label: 'Next Race',
    });
    await expect(page.getByTestId('results-retry')).toBeVisible();
    await expect(page.getByTestId('results-next-race')).toBeVisible();
    await expect(page.getByTestId('results-next-race')).toBeEnabled();
    await expect(page.getByTestId('results-next-race')).toHaveText('Next Race');
    await expect(page.getByTestId('results-next-reason')).toBeHidden();
    await expect(page.getByTestId('results-standings')).toHaveCount(0);
    await expect(page.getByTestId('results-menu')).toBeVisible();
    await assertNoInertControls(page);
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('RESULTS');

    // Retry starts a fresh attempt; pausing and abandoning writes nothing.
    const savedAfterFirstRace = await readSaved(page);
    const beforeRetry = await readSnapshot(page);
    await page.getByTestId('results-retry').click();
    await page.waitForFunction(
      (previousId) => {
        const snapshot = window.__racingGame.getSnapshot();
        return (
          snapshot.state === 'RACING' &&
          snapshot.race?.status === 'racing' &&
          (snapshot.race.elapsedMs || 0) >= 50 &&
          snapshot.race.raceId !== previousId
        );
      },
      beforeRetry.race.raceId,
      { timeout: 15000 },
    );
    const retried = await readSnapshot(page);
    expect(retried.race.mode).toBe('circuit');
    expect(retried.race.trackId).toBe('industrial-circuit');
    await page.keyboard.press('Escape');
    await waitForPaused(page);
    await page.getByTestId('pause-return-menu').click();
    await page.getByTestId('confirm-ok').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('MAIN_MENU');
    expect(await readSaved(page)).toEqual(savedAfterFirstRace);

    // Finish another race and use Next Race to reach City Circuit directly.
    await page.getByTestId('main-play').click();
    await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
    await page.getByTestId('mode-circuit-select').click();
    await expect(page.getByTestId('screen-track-selection')).toBeVisible();
    await page.getByTestId('track-card-industrial-circuit').click();
    await page.getByTestId('track-start').click();
    await waitForRacing(page);
    const secondFinished = await waitForResults(page);
    expect(secondFinished.lastResult.mode).toBe('circuit');
    expect(secondFinished.lastResult.trackId).toBe('industrial-circuit');
    expect(secondFinished.lastResult.nextRace).toMatchObject({
      available: true,
      mode: 'circuit',
      trackId: 'city-circuit',
      label: 'Next Race',
    });
    await expect(page.getByTestId('results-next-race')).toBeEnabled();
    await expect(page.getByTestId('results-next-race')).toHaveText('Next Race');
    const beforeNext = await readSnapshot(page);
    await page.getByTestId('results-next-race').click();
    await page.waitForFunction(
      (previousId) => {
        const snapshot = window.__racingGame.getSnapshot();
        return (
          snapshot.state === 'RACING' &&
          snapshot.race?.status === 'racing' &&
          (snapshot.race.elapsedMs || 0) >= 50 &&
          snapshot.race.raceId !== previousId
        );
      },
      beforeNext.race.raceId,
      { timeout: 15000 },
    );
    const nextRace = await readSnapshot(page);
    expect(nextRace.race.mode).toBe('circuit');
    expect(nextRace.race.trackId).toBe('city-circuit');
    await expect(page.getByTestId('screen-results')).toBeHidden();
    await page.keyboard.press('Escape');
    await waitForPaused(page);
    await expect(page.getByTestId('pause-subtitle')).toHaveText('Circuit Racing — City Circuit');
    await page.getByTestId('pause-return-menu').click();
    await page.getByTestId('confirm-ok').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('MAIN_MENU');

    // Results Return to Menu returns to the Main Menu.
    await page.getByTestId('main-play').click();
    await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
    await page.getByTestId('mode-circuit-select').click();
    await expect(page.getByTestId('screen-track-selection')).toBeVisible();
    await page.getByTestId('track-card-city-circuit').click();
    await page.getByTestId('track-start').click();
    await waitForRacing(page);
    const thirdFinished = await waitForResults(page);
    expect(thirdFinished.lastResult.trackId).toBe('city-circuit');
    await page.getByTestId('results-menu').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('MAIN_MENU');
    expect(errors).toEqual([]);
  });

  test('championship navigation covers conditional Standings entries, overlay access, forfeit confirm, final standings and Start New Championship', async ({
    page,
  }) => {
    test.setTimeout(300000);
    const errors = collectErrors(page);
    await boot(page, { overrides: FAST_CHAMPIONSHIP });
    await enableAutopilot(page);

    await expect(page.getByTestId('main-standings')).toHaveCount(0);
    await page.getByTestId('main-play').click();
    await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
    await expect(page.getByTestId('mode-championship-card')).toContainText(
      'Nova Championship: 1 events',
    );
    await expect(page.getByTestId('mode-championship-summary')).toHaveText(
      'No active championship',
    );
    await expect(page.getByTestId('mode-championship-start')).toHaveText('Start Championship');
    await expect(page.getByTestId('mode-championship-resume')).toHaveCount(0);
    await expect(page.getByTestId('mode-championship-standings')).toHaveCount(0);
    await assertNoInertControls(page);

    await page.getByTestId('mode-championship-start').click();
    await expect(page.getByTestId('screen-mode-selection')).toBeHidden();
    const started = await waitForRacing(page);
    expect(started.race.mode).toBe('championship');
    expect(started.race.trackId).toBe('industrial-circuit');
    const firstRunId = started.save.championship.active.runId;
    expect(started.save.championship.active.currentEventIndex).toBe(0);

    await page.keyboard.press('Escape');
    await waitForPaused(page);
    await expect(page.getByTestId('pause-subtitle')).toHaveText(
      'Championship — Round 1 of 1 — Industrial Circuit',
    );
    await expect(page.getByTestId('pause-standings')).toBeVisible();
    await assertNoInertControls(page);
    await page.getByTestId('pause-standings').click();
    const pauseStandings = overlayScrim(page, 'championship-standings');
    await expect(pauseStandings).toBeVisible();
    await expect(pauseStandings.getByTestId('screen-standings')).toHaveAttribute(
      'data-mode',
      'overlay',
    );
    await expect(pauseStandings.getByTestId('standings-title')).toHaveText(
      'Championship Standings',
    );
    await expect(pauseStandings.getByTestId('standings-status')).toHaveText(
      'In Progress — Round 1 of 1',
    );
    await expect(pauseStandings.getByTestId('standings-back')).toBeVisible();
    await expect(pauseStandings.getByTestId('standings-new-championship')).toHaveCount(0);
    await expect(pauseStandings.getByTestId('standings-menu')).toHaveCount(0);
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('PAUSED');
    await assertBaseInert(page, 'screen-pause');
    await expect(pauseStandings.getByTestId('standings-back')).toBeFocused();
    await pauseStandings.getByTestId('standings-back').click();
    await expect(pauseStandings).toHaveCount(0);
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('PAUSED');
    await assertBaseActive(page, 'screen-pause');
    await expect(page.getByTestId('pause-standings')).toBeFocused();

    await page.getByTestId('pause-return-menu').click();
    await expect(page.getByTestId('confirm-title')).toHaveText('Abandon Race?');
    await page.getByTestId('confirm-ok').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    const afterAbandon = await readSnapshot(page);
    expect(afterAbandon.save.championship.active.runId).toBe(firstRunId);
    expect(afterAbandon.save.championship.active.currentEventIndex).toBe(0);
    expect(afterAbandon.save.player.totalRaces).toBe(0);
    expect(afterAbandon.save.player.coins).toBe(0);
    await expect(page.getByTestId('main-standings')).toBeVisible();
    await expect(page.getByTestId('main-standings')).toHaveText('Championship Standings');
    await assertNoInertControls(page);

    await page.getByTestId('main-standings').click();
    const mainStandings = overlayScrim(page, 'championship-standings');
    await expect(mainStandings).toBeVisible();
    await expect(mainStandings.getByTestId('standings-status')).toHaveText(
      'In Progress — Round 1 of 1',
    );
    await expect(mainStandings.getByTestId('standings-run-info')).toContainText(
      'Nova Championship · Difficulty Normal · 1 event',
    );
    await expect(mainStandings.getByTestId('standings-event-0')).toHaveText(
      '1. Industrial Circuit — 1 laps — Next',
    );
    await expect(mainStandings.getByTestId('standings-rewards')).toContainText(
      'Final rewards: 1st 500 coins + 150 XP',
    );
    await expect(mainStandings.getByTestId('standings-coins')).toHaveAttribute('data-value', '0');
    await expect(mainStandings.getByTestId('standings-back')).toBeFocused();
    await assertBaseInert(page, 'screen-main-menu');
    await assertNoInertControls(page);
    await page.keyboard.press('Escape');
    await expect(mainStandings).toHaveCount(0);
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('MAIN_MENU');
    await expect(page.getByTestId('main-standings')).toBeFocused();

    await page.getByTestId('main-play').click();
    await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
    await expect(page.getByTestId('mode-championship-summary')).toHaveText(
      'Round 1 of 1 — next: Industrial Circuit',
    );
    await expect(page.getByTestId('mode-championship-resume')).toHaveText(
      'Resume Championship — Round 1/1: Industrial Circuit',
    );
    await expect(page.getByTestId('mode-championship-start')).toHaveText('New Championship');
    await expect(page.getByTestId('mode-championship-standings')).toBeVisible();
    await assertNoInertControls(page);

    await page.getByTestId('mode-championship-standings').click();
    const modeStandings = overlayScrim(page, 'championship-standings');
    await expect(modeStandings).toBeVisible();
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('MODE_SELECTION');
    await assertBaseInert(page, 'screen-mode-selection');
    await expect(modeStandings.getByTestId('standings-back')).toBeFocused();
    await modeStandings.getByTestId('standings-back').click();
    await expect(modeStandings).toHaveCount(0);
    await assertBaseActive(page, 'screen-mode-selection');
    await expect(page.getByTestId('mode-championship-standings')).toBeFocused();

    await page.getByTestId('mode-championship-start').click();
    const forfeitDialog = page.getByTestId('confirm-dialog');
    await expect(forfeitDialog).toBeVisible();
    await expect(page.getByTestId('confirm-title')).toHaveText('Restart Championship?');
    await expect(page.getByTestId('confirm-message')).toHaveText(
      'Starting a new championship will forfeit your current progress (Round 1 of 1). This cannot be undone.',
    );
    await expect(page.getByTestId('confirm-ok')).toHaveText('Start New');
    await expect(page.getByTestId('confirm-cancel')).toHaveText('Cancel');
    await expect(page.getByTestId('confirm-cancel')).toBeFocused();
    await assertBaseInert(page, 'screen-mode-selection');
    await page.keyboard.press('Escape');
    await expect(forfeitDialog).toHaveCount(0);
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('MODE_SELECTION');
    expect((await readSnapshot(page)).save.championship.active.runId).toBe(firstRunId);
    await page.getByTestId('mode-championship-start').click();
    await page.getByTestId('confirm-cancel').click();
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
    expect((await readSnapshot(page)).save.championship.active.runId).toBe(firstRunId);

    await page.getByTestId('mode-championship-start').click();
    await page.getByTestId('confirm-ok').click();
    await expect(page.getByTestId('screen-mode-selection')).toBeHidden();
    const newRunRace = await waitForRacing(page);
    const secondRunId = newRunRace.save.championship.active.runId;
    expect(secondRunId).not.toBe(firstRunId);
    expect(newRunRace.save.championship.active.currentEventIndex).toBe(0);
    expect(newRunRace.race.mode).toBe('championship');

    const eventResult = await waitForResults(page);
    expect(eventResult.lastResult.mode).toBe('championship');
    expect(eventResult.lastResult.scored).toBe(true);
    expect(eventResult.lastResult.championship.isFinalEvent).toBe(true);
    await expect(page.getByTestId('results-title')).toHaveText('Championship Event Complete');
    await expect(page.getByTestId('results-subtitle')).toContainText(
      'Industrial Circuit · Championship · 1 lap · Normal difficulty',
    );
    await expect(page.getByTestId('results-retry')).toBeVisible();
    await expect(page.getByTestId('results-retry-note')).toHaveText(
      'Championship retry is unscored — official points and rewards are unchanged.',
    );
    await expect(page.getByTestId('results-next-race')).toHaveText('Final Standings');
    await expect(page.getByTestId('results-next-race')).toBeEnabled();
    await expect(page.getByTestId('results-standings')).toBeVisible();
    await expect(page.getByTestId('results-menu')).toBeVisible();
    await assertNoInertControls(page);

    await page.getByTestId('results-standings').click();
    const resultsStandings = overlayScrim(page, 'championship-standings');
    await expect(resultsStandings).toBeVisible();
    await expect(resultsStandings.getByTestId('standings-status')).toHaveText(
      'Completed — Final Position: 1st',
    );
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('RESULTS');
    await assertBaseInert(page, 'screen-results');
    await expect(resultsStandings.getByTestId('standings-back')).toBeFocused();
    await resultsStandings.getByTestId('standings-back').click();
    await expect(resultsStandings).toHaveCount(0);
    await assertBaseActive(page, 'screen-results');
    await expect(page.getByTestId('results-standings')).toBeFocused();

    await page.getByTestId('results-next-race').click();
    await expect(page.getByTestId('screen-results')).toBeHidden();
    const finalScreen = page.locator('.ui-screens [data-testid="screen-standings"]');
    await expect(finalScreen).toBeVisible();
    await expect(finalScreen).toHaveAttribute('data-mode', 'final');
    await expect(finalScreen.getByTestId('standings-title')).toHaveText(
      'Championship Complete — Final Standings',
    );
    await expect(finalScreen.getByTestId('standings-status')).toContainText('Champion: You');
    await expect(finalScreen.getByTestId('standings-status')).toContainText(
      'Final Position: 1st of 1',
    );
    await expect(finalScreen.getByTestId('standings-back')).toHaveCount(0);
    await expect(finalScreen.getByTestId('standings-new-championship')).toBeVisible();
    await expect(finalScreen.getByTestId('standings-new-championship')).toBeFocused();
    await expect(finalScreen.getByTestId('standings-menu')).toBeVisible();
    await expect(finalScreen.getByTestId('standings-rewards')).toHaveAttribute(
      'data-coins',
      '500',
    );
    await expect(finalScreen.getByTestId('standings-rewards')).toHaveAttribute('data-xp', '150');
    await expect(finalScreen.getByTestId('standings-rewards')).toContainText(
      'Championship rewards: 500 coins, 150 XP — claimed',
    );
    await assertNoInertControls(page);
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('CHAMPIONSHIP_RESULTS');
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('CHAMPIONSHIP_RESULTS');

    await finalScreen.getByTestId('standings-menu').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('MAIN_MENU');
    await expect(page.getByTestId('main-standings')).toBeVisible();
    await page.getByTestId('main-standings').click();
    const completedStandings = overlayScrim(page, 'championship-standings');
    await expect(completedStandings).toBeVisible();
    await expect(completedStandings.getByTestId('standings-status')).toHaveText(
      'Completed — Final Position: 1st',
    );
    await expect(completedStandings.getByTestId('standings-rewards')).toContainText(
      'Championship rewards: 500 coins, 150 XP — claimed',
    );
    await expect(completedStandings.getByTestId('standings-event-0')).toHaveText(
      '1. Industrial Circuit — 1 laps — Completed',
    );
    await completedStandings.getByTestId('standings-back').click();
    await expect(completedStandings).toHaveCount(0);

    await page.getByTestId('main-play').click();
    await expect(page.getByTestId('mode-championship-summary')).toHaveText(
      'Completed — Final position: 1st',
    );
    await expect(page.getByTestId('mode-championship-start')).toHaveText('Start Championship');
    await expect(page.getByTestId('mode-championship-resume')).toHaveCount(0);
    await expect(page.getByTestId('mode-championship-standings')).toBeVisible();
    await page.getByTestId('mode-championship-start').click();
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
    await expect(page.getByTestId('screen-mode-selection')).toBeHidden();
    const thirdRunRace = await waitForRacing(page);
    expect(thirdRunRace.save.championship.active).not.toBeNull();
    expect(thirdRunRace.save.championship.lastCompleted).toBeNull();
    const thirdRunId = thirdRunRace.save.championship.active.runId;
    expect(thirdRunId).not.toBe(secondRunId);

    await waitForResults(page);
    await page.getByTestId('results-next-race').click();
    const finalScreen2 = page.locator('.ui-screens [data-testid="screen-standings"]');
    await expect(finalScreen2).toBeVisible();
    await expect(finalScreen2).toHaveAttribute('data-mode', 'final');
    await expect(finalScreen2.getByTestId('standings-new-championship')).toBeFocused();
    await finalScreen2.getByTestId('standings-new-championship').click();
    await expect(finalScreen2).toBeHidden();
    const fourthRunRace = await waitForRacing(page);
    expect(fourthRunRace.race.mode).toBe('championship');
    expect(fourthRunRace.save.championship.active).not.toBeNull();
    expect(fourthRunRace.save.championship.active.runId).not.toBe(thirdRunId);
    expect(fourthRunRace.save.championship.active.currentEventIndex).toBe(0);
    expect(fourthRunRace.save.championship.lastCompleted).toBeNull();

    await page.keyboard.press('Escape');
    await waitForPaused(page);
    await page.getByTestId('pause-return-menu').click();
    await page.getByTestId('confirm-ok').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await expect(page.getByTestId('main-standings')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('overlay access, focus/inert handling, Escape precedence and the Settings Reset dialog', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    const activeChampionship = {
      active: {
        runId: 'champ-nav-active',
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
            ],
          },
          {
            index: 1,
            trackId: 'city-circuit',
            laps: 5,
            status: 'upcoming',
            classification: null,
          },
          {
            index: 2,
            trackId: 'desert-speedway',
            laps: 5,
            status: 'upcoming',
            classification: null,
          },
        ],
        currentEventIndex: 1,
        startedAt: 1000,
        completedAt: null,
        finalPosition: null,
        rewards: null,
      },
      lastCompleted: null,
    };
    const seed = makeSeededSave({
      coins: 5000,
      xp: 450,
      level: 4,
      totalRaces: 12,
      totalWins: 5,
      unlockedTracks: ['industrial-circuit', 'city-circuit', 'desert-speedway'],
      championship: activeChampionship,
    });
    await boot(page, { seed });

    await expect(page.getByTestId('main-level')).toHaveText('Level 4');
    await expect(page.getByTestId('main-xp')).toHaveText('450 XP · next level at 700 XP');
    await expect(page.getByTestId('main-coins')).toHaveText('Coins: 5000');
    await expect(page.getByTestId('main-standings')).toBeVisible();
    await assertNoInertControls(page);

    // Profile overlay: focus moves in, base is inert, Escape closes and restores focus.
    await page.getByTestId('main-profile').click();
    const profileOverlay = overlayScrim(page, 'player-profile');
    await expect(profileOverlay).toBeVisible();
    await expect(page.locator('.overlay-scrim')).toHaveCount(1);
    await expect(profileOverlay.getByTestId('profile-back')).toBeFocused();
    await assertBaseInert(page, 'screen-main-menu');
    await page.keyboard.press('Escape');
    await expect(profileOverlay).toHaveCount(0);
    await assertBaseActive(page, 'screen-main-menu');
    await expect(page.getByTestId('main-profile')).toBeFocused();
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('MAIN_MENU');

    // Settings overlay: focus moves in, base is inert, Escape closes and restores focus.
    await page.getByTestId('main-settings').click();
    const settingsOverlay = overlayScrim(page, 'settings');
    await expect(settingsOverlay).toBeVisible();
    await expect(settingsOverlay.getByTestId('settings-back')).toBeFocused();
    await assertBaseInert(page, 'screen-main-menu');
    await page.keyboard.press('Escape');
    await expect(settingsOverlay).toHaveCount(0);
    await assertBaseActive(page, 'screen-main-menu');
    await expect(page.getByTestId('main-settings')).toBeFocused();

    // Standings overlay from Main Menu: active run, focus in, Escape closes and restores focus.
    await page.getByTestId('main-standings').click();
    const standingsOverlay = overlayScrim(page, 'championship-standings');
    await expect(standingsOverlay).toBeVisible();
    await expect(standingsOverlay.getByTestId('standings-status')).toHaveText(
      'In Progress — Round 2 of 3',
    );
    await expect(standingsOverlay.getByTestId('standings-back')).toBeFocused();
    await assertBaseInert(page, 'screen-main-menu');
    await page.keyboard.press('Escape');
    await expect(standingsOverlay).toHaveCount(0);
    await assertBaseActive(page, 'screen-main-menu');
    await expect(page.getByTestId('main-standings')).toBeFocused();
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('MAIN_MENU');

    // Settings Reset dialog: exact copy, Cancel/Escape no-op, focus trap, Confirm resets everything.
    const savedBeforeReset = await readSaved(page);
    await page.getByTestId('main-settings').click();
    await expect(settingsOverlay).toBeVisible();
    await settingsOverlay.getByTestId('settings-reset').click();
    const resetDialog = page.getByTestId('confirm-dialog');
    await expect(resetDialog).toBeVisible();
    await expect(resetDialog).toHaveAttribute('role', 'alertdialog');
    await expect(resetDialog).toHaveAttribute('aria-modal', 'true');
    await expect(page.getByTestId('confirm-title')).toHaveText('Reset Progress?');
    await expect(page.getByTestId('confirm-message')).toHaveText(
      'This will permanently erase all coins, XP, levels, vehicles, upgrades, records, championship progress and settings, returning to a fresh profile. This cannot be undone.',
    );
    await expect(page.getByTestId('confirm-ok')).toHaveText('Reset Progress');
    await expect(page.getByTestId('confirm-cancel')).toHaveText('Cancel');
    await expect(page.getByTestId('confirm-cancel')).toBeFocused();
    await assertBaseInert(page, 'screen-main-menu');
    await expect(page.getByTestId('screen-settings')).toHaveAttribute('inert', '');
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('confirm-ok')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('confirm-cancel')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(resetDialog).toHaveCount(0);
    await expect(settingsOverlay).toBeVisible();
    await expect(page.getByTestId('screen-settings')).not.toHaveAttribute('inert', '');
    await assertBaseInert(page, 'screen-main-menu');
    await expect(settingsOverlay.getByTestId('settings-reset')).toBeFocused();
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('MAIN_MENU');
    expect(await readSaved(page)).toEqual(savedBeforeReset);
    await settingsOverlay.getByTestId('settings-reset').click();
    await page.getByTestId('confirm-cancel').click();
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
    await expect(settingsOverlay).toBeVisible();
    expect(await readSaved(page)).toEqual(savedBeforeReset);
    await settingsOverlay.getByTestId('settings-reset').click();
    await page.getByTestId('confirm-ok').click();
    await expect(settingsOverlay).toHaveCount(0);
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('MAIN_MENU');
    await expect(page.getByTestId('main-coins')).toHaveText('Coins: 0');
    await expect(page.getByTestId('main-level')).toHaveText('Level 1');
    await expect(page.getByTestId('main-xp')).toHaveText('0 XP · next level at 100 XP');
    await expect(page.getByTestId('main-standings')).toHaveCount(0);
    await expect(page.locator('[data-testid="toast"]').last()).toHaveText(
      'Progress reset to a fresh profile.',
    );
    await expect(page.locator('[data-testid="toast"]').last()).toHaveAttribute(
      'data-kind',
      'success',
    );
    expect(await readSaved(page)).toEqual(createDefaultSave(config));
    await page.getByTestId('main-settings').click();
    await expect(settingsOverlay).toBeVisible();
    await expect(settingsOverlay.getByTestId('settings-master-volume')).toHaveValue('80');
    await expect(settingsOverlay.getByTestId('settings-music-volume')).toHaveValue('70');
    await expect(settingsOverlay.getByTestId('settings-sfx-volume')).toHaveValue('80');
    await expect(settingsOverlay.getByTestId('settings-music-enabled')).toBeChecked();
    await expect(settingsOverlay.getByTestId('settings-sfx-enabled')).toBeChecked();
    await settingsOverlay.getByTestId('settings-back').click();
    await expect(settingsOverlay).toHaveCount(0);

    // Escape never closes a non-race menu; no overlay entry points exist outside the access matrix.
    await page.getByTestId('main-play').click();
    await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
    await expect(page.getByTestId('mode-championship-standings')).toHaveCount(0);
    await expect(page.getByTestId('main-settings')).toBeHidden();
    await expect(page.locator('.overlay-scrim')).toHaveCount(0);
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('MODE_SELECTION');
    await page.getByTestId('mode-circuit-select').click();
    await expect(page.getByTestId('screen-track-selection')).toBeVisible();
    await expect(page.getByTestId('main-settings')).toBeHidden();
    await expect(page.getByTestId('pause-settings')).toHaveCount(0);
    await expect(page.locator('.overlay-scrim')).toHaveCount(0);
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('TRACK_SELECTION');
    await page.getByTestId('track-back').click();
    await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
    await page.getByTestId('mode-back').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await page.getByTestId('main-car-selection').click();
    await expect(page.getByTestId('screen-vehicle-selection')).toBeVisible();
    await expect(page.locator('.overlay-scrim')).toHaveCount(0);
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('CAR_SELECTION');
    await page.getByTestId('vehicle-back').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await page.getByTestId('main-garage').click();
    await expect(page.getByTestId('screen-garage')).toBeVisible();
    await expect(page.locator('.overlay-scrim')).toHaveCount(0);
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.__racingGame.getState())).toBe('GARAGE');
    await page.getByTestId('garage-back').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('all five tracks show previews, difficulty, unlock requirements, best times and lock blocking with synced difficulty', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    const bestLaps = {
      'industrial-circuit': {
        timeMs: 57200,
        vehicleId: 'starter-gt',
        mode: 'time-trial',
        achievedAt: 1797395000000,
      },
      'city-circuit': {
        timeMs: 81450,
        vehicleId: 'starter-gt',
        mode: 'circuit',
        achievedAt: 1797396000000,
      },
      'desert-speedway': {
        timeMs: 90000,
        vehicleId: 'starter-gt',
        mode: 'circuit',
        achievedAt: 1797397000000,
      },
    };
    const seed = makeSeededSave({
      coins: 1234,
      xp: 450,
      level: 4,
      totalRaces: 6,
      totalWins: 2,
      unlockedTracks: ['industrial-circuit', 'city-circuit', 'desert-speedway'],
      bestLaps,
      difficulty: 'normal',
    });
    await boot(page, { seed });

    await expect(page.getByTestId('main-level')).toHaveText('Level 4');
    await expect(page.getByTestId('main-coins')).toHaveText('Coins: 1234');
    await page.getByTestId('main-track-selection').click();
    await expect(page.getByTestId('screen-track-selection')).toBeVisible();
    await expect(page.getByTestId('screen-track-selection')).toContainText(
      'Select Track — Circuit Racing',
    );
    await expect(page.getByTestId('track-coins')).toHaveText('Coins: 1234');

    const trackOrder = await page
      .locator('[data-testid^="track-card-"]')
      .evaluateAll((cards) => cards.map((card) => card.dataset.trackId));
    expect(trackOrder).toEqual(TRACK_IDS);
    const previewSignatures = await page
      .locator('[data-testid^="track-preview-"]')
      .evaluateAll((canvases) =>
        canvases.map((canvas) => {
          const ctx = canvas.getContext('2d');
          const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const seen = new Set();
          let hash = 0;
          for (let i = 0; i < data.length; i += 4 * 53) {
            seen.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
            hash = (hash * 31 + data[i] + data[i + 1] * 3 + data[i + 2] * 7) >>> 0;
          }
          return { distinct: seen.size, hash };
        }),
      );
    expect(previewSignatures).toHaveLength(5);
    for (const signature of previewSignatures) expect(signature.distinct).toBeGreaterThan(2);
    expect(new Set(previewSignatures.map((signature) => signature.hash)).size).toBe(5);

    for (const trackId of TRACK_IDS) {
      await expect(page.getByTestId(`track-name-${trackId}`)).toHaveText(TRACK_NAMES[trackId]);
      await expect(page.getByTestId(`track-preview-${trackId}`)).toHaveAttribute(
        'aria-label',
        `${TRACK_NAMES[trackId]} preview`,
      );
      await expect(page.getByTestId(`track-difficulty-${trackId}`)).toHaveText(
        `Difficulty ${TRACK_DIFFICULTY[trackId]}/5`,
      );
      await expect(page.getByTestId(`track-difficulty-${trackId}`)).toHaveAttribute(
        'data-value',
        String(TRACK_DIFFICULTY[trackId]),
      );
      const record = bestLaps[trackId];
      if (record) {
        await expect(page.getByTestId(`track-best-${trackId}`)).toHaveText(
          formatTimeMs(record.timeMs),
        );
        await expect(page.getByTestId(`track-best-${trackId}`)).toHaveAttribute(
          'data-ms',
          String(record.timeMs),
        );
      } else {
        await expect(page.getByTestId(`track-best-${trackId}`)).toHaveText('No record yet');
        expect(await page.getByTestId(`track-best-${trackId}`).getAttribute('data-ms')).toBeNull();
      }
      if (seed.tracks.unlocked.includes(trackId)) {
        await expect(page.getByTestId(`track-unlocked-${trackId}`)).toBeVisible();
        await expect(page.getByTestId(`track-lock-${trackId}`)).toBeHidden();
      } else {
        await expect(page.getByTestId(`track-unlocked-${trackId}`)).toBeHidden();
        await expect(page.getByTestId(`track-lock-${trackId}`)).toBeVisible();
        await expect(page.getByTestId(`track-lock-${trackId}`)).toHaveText(
          `Locked — reach Level ${TRACK_UNLOCK_LEVEL[trackId]}`,
        );
      }
    }

    await expect(page.getByTestId('track-card-industrial-circuit')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('track-start')).toBeEnabled();
    await expect(page.getByTestId('track-start-reason')).toBeHidden();
    await page.getByTestId('track-card-city-circuit').click();
    await expect(page.getByTestId('track-card-city-circuit')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('track-start')).toBeEnabled();
    await page.getByTestId('track-card-night-circuit').click();
    await expect(page.getByTestId('track-start')).toBeDisabled();
    await expect(page.getByTestId('track-start-reason')).toBeVisible();
    await expect(page.getByTestId('track-start-reason')).toHaveText(
      'Locked — reach Level 6 to unlock Night Circuit',
    );
    await assertNoInertControls(page);
    await page.getByTestId('track-card-technical-raceway').click();
    await expect(page.getByTestId('track-start-reason')).toHaveText(
      'Locked — reach Level 8 to unlock Technical Raceway',
    );
    await page.getByTestId('track-card-desert-speedway').click();
    await expect(page.getByTestId('track-start')).toBeEnabled();
    await expect(page.getByTestId('track-start-reason')).toBeHidden();

    // Difficulty toggles sync with and persist to settings across Mode Selection and Track Selection.
    await expect(page.getByTestId('track-difficulty-normal')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByTestId('track-difficulty-hard').click();
    await expect(page.getByTestId('track-difficulty-hard')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect((await readSaved(page)).settings.difficulty).toBe('hard');
    await page.getByTestId('track-back').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await page.getByTestId('main-play').click();
    await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
    await expect(page.getByTestId('mode-difficulty-hard')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByTestId('mode-difficulty-easy').click();
    expect((await readSaved(page)).settings.difficulty).toBe('easy');
    await page.getByTestId('mode-circuit-select').click();
    await expect(page.getByTestId('screen-track-selection')).toBeVisible();
    await expect(page.getByTestId('track-difficulty-easy')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('track-card-desert-speedway')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByTestId('track-difficulty-normal').click();
    expect((await readSaved(page)).settings.difficulty).toBe('normal');
    await page.getByTestId('track-back').click();
    await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
    await expect(page.getByTestId('mode-difficulty-normal')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByTestId('mode-back').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();

    // Time Trial Track Selection: no difficulty toggles, locked tracks still blocked, Back returns to Main Menu.
    const savedBeforeTimeTrial = await readSaved(page);
    await page.getByTestId('main-time-trial').click();
    await expect(page.getByTestId('screen-track-selection')).toBeVisible();
    await expect(page.getByTestId('screen-track-selection')).toContainText(
      'Select Track — Time Trial',
    );
    await expect(page.getByTestId('track-mode-note')).toHaveText(
      'Solo timed run — difficulty does not apply',
    );
    for (const difficulty of ['easy', 'normal', 'hard']) {
      await expect(page.getByTestId(`track-difficulty-${difficulty}`)).toHaveCount(0);
    }
    await expect(page.getByTestId('track-start')).toHaveText('Start Time Trial');
    await expect(page.getByTestId('track-card-desert-speedway')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('track-start')).toBeEnabled();
    await page.getByTestId('track-card-night-circuit').click();
    await expect(page.getByTestId('track-start')).toBeDisabled();
    await expect(page.getByTestId('track-start-reason')).toHaveText(
      'Locked — reach Level 6 to unlock Night Circuit',
    );
    await page.getByTestId('track-card-city-circuit').click();
    await expect(page.getByTestId('track-start')).toBeEnabled();
    await assertNoInertControls(page);
    await page.getByTestId('track-back').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    expect(await readSaved(page)).toEqual(savedBeforeTimeTrial);
    expect(errors).toEqual([]);
  });
});
