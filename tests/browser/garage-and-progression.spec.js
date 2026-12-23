import { test, expect } from '@playwright/test';
import config from '../../src/config/index.js';
import { createDefaultSave } from '../../src/systems/SaveManager.js';
import { computeCumulativeXpForLevel } from '../../src/systems/ProgressionManager.js';
import {
  getDisplayStats,
  formatUpgradeStat,
  computeEffectiveStats,
} from '../../src/systems/UpgradeManager.js';
import { getDamageStateFor, computeNitroMultipliers } from '../../src/entities/Vehicle.js';
import { TRACK_LIST } from '../../src/tracks/TrackData.js';

const SAVE_KEY = 'top-down-racing.save';
const TRACK_ORDER = config.economy.trackOrder.slice();
const TRACK_NAMES = Object.fromEntries(TRACK_LIST.map((track) => [track.id, track.name]));
const NO_NEXT_TRACK_REASON =
  'No next unlocked track — unlock another track or return to the menu.';

const ACHIEVEMENT_LABELS = {
  win: 'Race Winner',
  podium: 'Podium Finish',
  'clean-race': 'Clean Race',
  'new-track-record': 'New Track Record',
  'new-lap-record': 'New Personal Best Lap',
  'championship-complete': 'Championship Complete',
};

// Solo 1-lap Circuit: deterministic first place for the autopilot, quick countdown.
const SOLO_CIRCUIT = {
  gameplay: {
    race: { laps: 1, aiCount: 0 },
    countdown: { stepSeconds: 0.05, goDisplaySeconds: 0.05 },
  },
};
const SOLO_TIME_TRIAL = {
  gameplay: {
    timeTrial: { laps: 1 },
    countdown: { stepSeconds: 0.05, goDisplaySeconds: 0.05 },
  },
};

function formatTimeMs(ms) {
  const total = Math.max(0, Math.round(Number(ms)));
  const minutes = Math.floor(total / 60000);
  const seconds = Math.floor((total % 60000) / 1000);
  const millis = total % 1000;
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

function collectErrors(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  return errors;
}

async function bootWithOverrides(page, overrides = null, { seedSave = null } = {}) {
  if (overrides) {
    await page.addInitScript((value) => {
      window.__RACE_TEST_OVERRIDES__ = value;
    }, overrides);
  }
  if (seedSave) {
    await page.addInitScript(
      ({ key, save }) => {
        // Seed only the first boot; reloads must observe the persisted save.
        if (window.localStorage.getItem(key) === null) {
          window.localStorage.setItem(key, JSON.stringify(save));
        }
      },
      { key: SAVE_KEY, save: seedSave },
    );
  }
  await page.goto('/?e2e=1');
  await expect(page.getByTestId('screen-main-menu')).toBeVisible();
  await page.waitForFunction(() => !!window.__racingGame?.getSnapshot?.());
}

async function readSnapshot(page) {
  return page.evaluate(() => window.__racingGame.getSnapshot());
}

async function enableAutopilot(page) {
  await page.evaluate(() => {
    window.__racingGame.test.setPlayerAutopilot(true);
  });
  const snapshot = await readSnapshot(page);
  expect(snapshot.autopilot).toBe(true);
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

async function waitForRaceStart(page, { mode, previousRaceId = null, timeout = 10000 } = {}) {
  await page.waitForFunction(
    ({ expectedMode, previousId }) => {
      const snapshot = window.__racingGame?.getSnapshot?.();
      return (
        snapshot &&
        (snapshot.state === 'COUNTDOWN' || snapshot.state === 'RACING') &&
        snapshot.race &&
        snapshot.race.mode === expectedMode &&
        (previousId === null || snapshot.race.raceId !== previousId)
      );
    },
    { expectedMode: mode, previousId: previousRaceId },
    { timeout },
  );
  return readSnapshot(page);
}

async function launchSoloCircuit(page) {
  await page.getByTestId('main-play').click();
  await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
  await page.getByTestId('mode-circuit-select').click();
  await expect(page.getByTestId('screen-track-selection')).toBeVisible();
  await expect(page.getByTestId('track-start')).toHaveText('Start Race');
  await page.getByTestId('track-start').click();
  await expect(page.getByTestId('screen-track-selection')).toBeHidden();
  return waitForRaceStart(page, { mode: 'circuit' });
}

async function launchSoloTimeTrial(page) {
  await page.getByTestId('main-time-trial').click();
  await expect(page.getByTestId('screen-track-selection')).toBeVisible();
  await expect(page.getByTestId('track-start')).toHaveText('Start Time Trial');
  await page.getByTestId('track-start').click();
  await expect(page.getByTestId('screen-track-selection')).toBeHidden();
  return waitForRaceStart(page, { mode: 'time-trial' });
}

function playerProfileOverlay(page) {
  return page.locator('.overlay-scrim[data-overlay="player-profile"]');
}

async function openPlayerProfile(page) {
  await page.getByTestId('main-profile').click();
  const overlay = playerProfileOverlay(page);
  await expect(overlay).toBeVisible();
  await expect(overlay.getByTestId('screen-profile')).toBeVisible();
  return overlay;
}

async function assertMainMenuReadouts(page, save) {
  const { level, xp, coins } = save.player;
  const nextLevelXp = computeCumulativeXpForLevel(level + 1, config);
  await expect(page.getByTestId('main-level')).toHaveText(`Level ${level}`);
  await expect(page.getByTestId('main-level')).toHaveAttribute('data-value', String(level));
  await expect(page.getByTestId('main-xp')).toHaveText(
    `${xp} XP · next level at ${nextLevelXp} XP`,
  );
  await expect(page.getByTestId('main-xp')).toHaveAttribute('data-value', String(xp));
  await expect(page.getByTestId('main-xp')).toHaveAttribute('data-next', String(nextLevelXp));
  await expect(page.getByTestId('main-coins')).toHaveText(`Coins: ${coins}`);
  await expect(page.getByTestId('main-coins')).toHaveAttribute('data-value', String(coins));
}

async function assertProfile(overlay, save) {
  const player = save.player;
  const levelStartXp = computeCumulativeXpForLevel(player.level, config);
  const nextLevelXp = computeCumulativeXpForLevel(player.level + 1, config);
  const remainingXp = Math.max(0, nextLevelXp - player.xp);
  const xpIntoLevel = Math.max(0, player.xp - levelStartXp);
  const xpForNextLevel = nextLevelXp - levelStartXp;
  const progress = xpForNextLevel > 0 ? xpIntoLevel / xpForNextLevel : 0;

  await expect(overlay.getByTestId('profile-title')).toHaveText('Player Profile');

  await expect(overlay.getByTestId('profile-level')).toHaveText(`Level ${player.level}`);
  await expect(overlay.getByTestId('profile-level')).toHaveAttribute(
    'data-value',
    String(player.level),
  );
  await expect(overlay.getByTestId('profile-xp')).toHaveText(`Current XP: ${player.xp}`);
  await expect(overlay.getByTestId('profile-xp')).toHaveAttribute('data-value', String(player.xp));
  await expect(overlay.getByTestId('profile-xp-next')).toHaveText(
    `XP for next level: ${remainingXp} (Level ${player.level + 1} at ${nextLevelXp} XP)`,
  );
  await expect(overlay.getByTestId('profile-xp-next')).toHaveAttribute(
    'data-value',
    String(remainingXp),
  );
  await expect(overlay.getByTestId('profile-xp-next')).toHaveAttribute(
    'data-next',
    String(nextLevelXp),
  );

  const bar = overlay.getByTestId('profile-xp-bar');
  await expect(bar).toHaveAttribute('role', 'progressbar');
  await expect(bar).toHaveAttribute('aria-valuemin', '0');
  await expect(bar).toHaveAttribute('aria-valuemax', String(xpForNextLevel));
  await expect(bar).toHaveAttribute('aria-valuenow', String(xpIntoLevel));
  const fillWidth = await bar.locator('.profile-xp-fill').evaluate((el) => el.style.width);
  expect(parseFloat(fillWidth)).toBeCloseTo(progress * 100, 2);

  await expect(overlay.getByTestId('profile-races')).toHaveText(
    `Total races: ${player.totalRaces}`,
  );
  await expect(overlay.getByTestId('profile-races')).toHaveAttribute(
    'data-value',
    String(player.totalRaces),
  );
  await expect(overlay.getByTestId('profile-wins')).toHaveText(
    `Total wins: ${player.totalWins}`,
  );
  await expect(overlay.getByTestId('profile-wins')).toHaveAttribute(
    'data-value',
    String(player.totalWins),
  );
  await expect(overlay.getByTestId('profile-coins')).toHaveText(
    `Total coins: ${player.coins}`,
  );
  await expect(overlay.getByTestId('profile-coins')).toHaveAttribute(
    'data-value',
    String(player.coins),
  );

  const bestList = overlay.getByTestId('profile-best-list');
  await expect(bestList).toBeVisible();
  const bestIds = await bestList
    .locator('[data-testid^="profile-best-"]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-testid')));
  expect(bestIds).toEqual(TRACK_ORDER.map((trackId) => `profile-best-${trackId}`));
  const bestRows = bestList.locator('.profile-best-row');
  await expect(bestRows).toHaveCount(TRACK_ORDER.length);
  for (let index = 0; index < TRACK_ORDER.length; index += 1) {
    const trackId = TRACK_ORDER[index];
    const row = bestRows.nth(index);
    await expect(row).toContainText(TRACK_NAMES[trackId]);
    const valueEl = row.getByTestId(`profile-best-${trackId}`);
    const record = save.records.bestLaps[trackId];
    if (record) {
      await expect(valueEl).toHaveText(formatTimeMs(record.timeMs));
      await expect(valueEl).toHaveAttribute('data-ms', String(record.timeMs));
    } else {
      await expect(valueEl).toHaveText('No record yet');
      expect(await valueEl.getAttribute('data-ms')).toBeNull();
    }
  }
}

async function assertAchievements(page, expectedTokens) {
  const items = page.getByTestId('results-achievements').locator('li[data-achievement]');
  await expect(items).toHaveCount(expectedTokens.length);
  const rows = await items.evaluateAll((els) =>
    els.map((el) => ({
      token: el.dataset.achievement,
      text: el.textContent,
    })),
  );
  expect(rows).toEqual(
    expectedTokens.map((token) => ({ token, text: ACHIEVEMENT_LABELS[token] })),
  );
}

async function readRewardRows(page, prefix) {
  return page.locator(`[data-testid^="${prefix}"]`).evaluateAll((rows) =>
    rows.map((row) => ({
      category: row.dataset.category,
      amount: row.dataset.amount,
      text: row.textContent,
    })),
  );
}

test.describe('US5 profile and reward presentation', () => {
  test('fresh profile shows Main Menu readouts and a complete Player Profile overlay that preserves the Main Menu', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await bootWithOverrides(page);
    const initial = await readSnapshot(page);
    expect(initial.state).toBe('MAIN_MENU');
    expect(initial.save.player).toEqual({
      coins: 0,
      xp: 0,
      level: 1,
      totalRaces: 0,
      totalWins: 0,
    });
    expect(initial.save.records.bestLaps).toEqual({});

    const profileButton = page.getByTestId('main-profile');
    await expect(profileButton).toBeVisible();
    expect(await profileButton.evaluate((el) => el.tagName)).toBe('BUTTON');
    await assertMainMenuReadouts(page, initial.save);
    // The three readouts live inside the profile button.
    await expect(profileButton.getByTestId('main-level')).toBeVisible();
    await expect(profileButton.getByTestId('main-xp')).toBeVisible();
    await expect(profileButton.getByTestId('main-coins')).toBeVisible();

    // Open the Player Profile overlay from the Main Menu.
    const overlay = await openPlayerProfile(page);
    await expect(overlay.getByTestId('screen-profile')).toHaveAttribute('data-mode', 'overlay');
    await assertProfile(overlay, initial.save);
    // Fresh profile specifics spelled out explicitly.
    await expect(overlay.getByTestId('profile-xp-next')).toHaveText(
      'XP for next level: 100 (Level 2 at 100 XP)',
    );
    await expect(overlay.getByTestId('profile-xp-next')).toHaveAttribute('data-value', '100');
    await expect(overlay.getByTestId('profile-xp-next')).toHaveAttribute('data-next', '100');
    await expect(overlay.getByTestId('profile-xp-bar')).toHaveAttribute('aria-valuenow', '0');
    await expect(overlay.getByTestId('profile-xp-bar')).toHaveAttribute('aria-valuemax', '100');
    const fillWidth = await overlay
      .getByTestId('profile-xp-bar')
      .locator('.profile-xp-fill')
      .evaluate((el) => el.style.width);
    expect(parseFloat(fillWidth)).toBe(0);

    // Opening the overlay never replaces the base state, and the base screen is inert.
    const openSnap = await readSnapshot(page);
    expect(openSnap.state).toBe('MAIN_MENU');
    expect(openSnap.overlays).toEqual(['player-profile']);
    expect(openSnap.save).toEqual(initial.save);
    await expect(page.getByTestId('screen-main-menu')).toHaveAttribute('inert', '');
    await expect(page.getByTestId('screen-main-menu')).toHaveAttribute('aria-hidden', 'true');
    await expect(page.getByTestId('profile-back')).toHaveText('Back');
    expect(
      await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? null),
    ).toBe('profile-back');

    // Back closes the overlay and restores focus to the Main Menu opener.
    await overlay.getByTestId('profile-back').click();
    await expect(overlay).toHaveCount(0);
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await expect(page.getByTestId('screen-main-menu')).not.toHaveAttribute('inert', '');
    await expect(page.getByTestId('screen-main-menu')).not.toHaveAttribute('aria-hidden', 'true');
    const closedSnap = await readSnapshot(page);
    expect(closedSnap.state).toBe('MAIN_MENU');
    expect(closedSnap.overlays).toEqual([]);
    expect(closedSnap.save).toEqual(initial.save);
    expect(
      await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? null),
    ).toBe('main-profile');

    // Escape also closes the overlay without leaving the Main Menu.
    await profileButton.click();
    await expect(overlay).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(overlay).toHaveCount(0);
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    const afterEscape = await readSnapshot(page);
    expect(afterEscape.state).toBe('MAIN_MENU');
    expect(afterEscape.overlays).toEqual([]);
    expect(afterEscape.save).toEqual(initial.save);
    expect(errors).toEqual([]);
  });

  test('Circuit rewards settle once: Results breakdown, level-up and unlock notices, profile totals, retry without duplicates and reload persistence', async ({
    page,
  }) => {
    test.setTimeout(240000);
    const errors = collectErrors(page);
    await bootWithOverrides(page, SOLO_CIRCUIT);
    await assertMainMenuReadouts(page, (await readSnapshot(page)).save);
    await enableAutopilot(page);

    const startA = await launchSoloCircuit(page);
    expect(startA.race.mode).toBe('circuit');
    expect(startA.race.trackId).toBe('industrial-circuit');
    expect(startA.race.difficulty).toBe('normal');
    expect(startA.race.laps).toBe(1);
    expect(startA.race.aiCount).toBe(0);
    expect(startA.race.scored).toBe(true);
    await waitForRacing(page);

    const snapA = await waitForResults(page);
    const resultA = snapA.lastResult;
    const raceIdA = resultA.raceId;
    const lapTimeA = resultA.player.lapTimesMs[0];
    expect(resultA.mode).toBe('circuit');
    expect(resultA.trackId).toBe('industrial-circuit');
    expect(resultA.player.position).toBe(1);
    expect(resultA.player.lapTimesMs).toEqual([lapTimeA]);
    expect(resultA.player.bestLapMs).toBe(lapTimeA);
    expect(resultA.rewards.coins).toEqual([
      { category: 'race-completion', amount: 30, refId: `race:${raceIdA}:completion` },
      { category: 'race-lap', amount: 8, refId: `race:${raceIdA}:laps` },
      { category: 'race-win', amount: 60, refId: `race:${raceIdA}:win` },
      { category: 'level-up', amount: 50, refId: 'level:2' },
    ]);
    expect(resultA.rewards.xp).toEqual([
      { category: 'race-xp', amount: 100, refId: `race:${raceIdA}:xp` },
    ]);
    expect(resultA.rewards.totalCoins).toBe(148);
    expect(resultA.rewards.totalXp).toBe(100);
    expect(resultA.levelUps).toEqual([
      {
        previousLevel: 1,
        level: 2,
        coinReward: 50,
        unlockedTracks: ['city-circuit'],
        unlockedVehicles: [],
      },
    ]);
    expect(resultA.unlocks).toEqual({ tracks: ['city-circuit'], vehicles: [] });
    expect(resultA.achievements).toEqual(['win', 'podium', 'clean-race', 'new-track-record']);
    expect(resultA.newRecords).toEqual([
      { trackId: 'industrial-circuit', previousBestMs: null, newBestMs: lapTimeA },
    ]);

    // Level-up toast notification appears alongside the Results screen.
    const levelToast = page.locator('[data-testid="toast"][data-kind="levelup"]');
    await expect(levelToast).toContainText('Level 2 reached! +50 coins');
    await expect(levelToast).toContainText('Track unlocked: City Circuit');

    // ---- Results breakdown ----
    await expect(page.getByTestId('results-title')).toHaveText('Race Complete');
    await expect(page.getByTestId('results-coins-total')).toHaveText('148');
    await expect(page.getByTestId('results-coins-total')).toHaveAttribute('data-value', '148');
    const coinRowsA = await readRewardRows(page, 'results-coin-row-');
    expect(
      coinRowsA.map((row) => [row.category, row.amount]),
    ).toEqual([
      ['race-completion', '30'],
      ['race-lap', '8'],
      ['race-win', '60'],
      ['level-up', '50'],
    ]);
    expect(coinRowsA[0].text).toContain('Race Completion');
    expect(coinRowsA[1].text).toContain('Race Laps');
    expect(coinRowsA[2].text).toContain('Race Win');
    expect(coinRowsA[3].text).toContain('Level-up Reward');
    await expect(page.getByTestId('results-coins-balance')).toHaveText('Balance: 148 coins');
    await expect(page.getByTestId('results-coins-balance')).toHaveAttribute('data-value', '148');
    await expect(page.getByTestId('results-xp-total')).toHaveText('100');
    await expect(page.getByTestId('results-xp-total')).toHaveAttribute('data-value', '100');
    const xpRowsA = await readRewardRows(page, 'results-xp-row-');
    expect(xpRowsA.map((row) => [row.category, row.amount])).toEqual([['race-xp', '100']]);
    expect(xpRowsA[0].text).toContain('Race XP');

    // ---- Level-up and unlock notices ----
    await expect(page.getByTestId('results-level-up')).toBeVisible();
    await expect(page.getByTestId('results-levelup-2')).toHaveText(
      'Level 2 reached! +50 coins',
    );
    await expect(page.getByTestId('results-levelup-2')).toHaveAttribute('data-level', '2');
    await expect(page.getByTestId('results-unlocks')).toHaveText(
      'Track unlocked: City Circuit',
    );
    await expect(page.getByTestId('results-new-record')).toHaveText(
      `New track record — ${formatTimeMs(lapTimeA)}`,
    );
    await assertAchievements(page, ['win', 'podium', 'clean-race', 'new-track-record']);

    // ---- Saved state ----
    const saveA = snapA.save;
    expect(saveA.player).toEqual({
      coins: 148,
      xp: 100,
      level: 2,
      totalRaces: 1,
      totalWins: 1,
    });
    expect(saveA.tracks.unlocked).toEqual(['industrial-circuit', 'city-circuit']);
    expect(saveA.records.bestLaps['industrial-circuit']).toEqual({
      timeMs: lapTimeA,
      vehicleId: 'starter-gt',
      mode: 'circuit',
      achievedAt: expect.any(Number),
    });
    expect(
      saveA.transactions.map((tx) => [tx.category, tx.amount, tx.balanceAfter, tx.refId]),
    ).toEqual([
      ['race-completion', 30, 30, `race:${raceIdA}:completion`],
      ['race-lap', 8, 38, `race:${raceIdA}:laps`],
      ['race-win', 60, 98, `race:${raceIdA}:win`],
      ['level-up', 50, 148, 'level:2'],
    ]);
    expect(saveA.claimedRewards).toEqual([
      `race:${raceIdA}:completion`,
      `race:${raceIdA}:laps`,
      `race:${raceIdA}:win`,
      `race:${raceIdA}:xp`,
      'level:2',
    ]);
    expect(new Set(saveA.transactions.map((tx) => tx.refId)).size).toBe(4);
    expect(new Set(saveA.claimedRewards).size).toBe(5);

    // Results view stays idempotent while waiting and re-rendering.
    await page.waitForTimeout(500);
    await page.setViewportSize({ width: 1280, height: 760 });
    await page.waitForTimeout(200);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForTimeout(200);
    const afterWait = await readSnapshot(page);
    expect(afterWait.lastResult).toEqual(resultA);
    expect(afterWait.save).toEqual(saveA);

    // ---- Retry: new raceId, new settlement, no duplicate grants ----
    await page.getByTestId('results-retry').click();
    const retryStart = await waitForRaceStart(page, {
      mode: 'circuit',
      previousRaceId: raceIdA,
    });
    expect(retryStart.race.scored).toBe(true);
    expect(retryStart.race.laps).toBe(1);
    expect(retryStart.race.aiCount).toBe(0);
    expect(retryStart.save).toEqual(saveA);
    await waitForRacing(page);

    const snapB = await waitForResults(page);
    const resultB = snapB.lastResult;
    const raceIdB = resultB.raceId;
    expect(raceIdB).not.toBe(raceIdA);
    expect(resultB.player.position).toBe(1);
    expect(resultB.rewards.coins).toEqual([
      { category: 'race-completion', amount: 30, refId: `race:${raceIdB}:completion` },
      { category: 'race-lap', amount: 8, refId: `race:${raceIdB}:laps` },
      { category: 'race-win', amount: 60, refId: `race:${raceIdB}:win` },
    ]);
    expect(resultB.rewards.xp).toEqual([
      { category: 'race-xp', amount: 100, refId: `race:${raceIdB}:xp` },
    ]);
    expect(resultB.rewards.totalCoins).toBe(98);
    expect(resultB.rewards.totalXp).toBe(100);
    expect(resultB.levelUps).toEqual([]);
    expect(resultB.unlocks).toEqual({ tracks: [], vehicles: [] });
    const recordBeforeB = saveA.records.bestLaps['industrial-circuit'].timeMs;
    const improvedRecord = resultB.player.bestLapMs < recordBeforeB;
    const expectedRecordsB = improvedRecord
      ? [
          {
            trackId: 'industrial-circuit',
            previousBestMs: recordBeforeB,
            newBestMs: resultB.player.bestLapMs,
          },
        ]
      : [];
    const expectedAchievementsB = ['win', 'podium', 'clean-race'];
    if (improvedRecord) expectedAchievementsB.push('new-track-record');
    expect(resultB.newRecords).toEqual(expectedRecordsB);
    expect(resultB.achievements).toEqual(expectedAchievementsB);

    await expect(page.getByTestId('results-level-up')).toHaveCount(0);
    await expect(page.getByTestId('results-coins-total')).toHaveText('98');
    await expect(page.getByTestId('results-coins-balance')).toHaveText('Balance: 246 coins');
    await expect(page.getByTestId('results-coins-balance')).toHaveAttribute('data-value', '246');
    await expect(page.locator('[data-testid^="results-coin-row-"]')).toHaveCount(3);
    await expect(page.getByTestId('results-new-record')).toHaveCount(expectedRecordsB.length);
    await assertAchievements(page, expectedAchievementsB);

    const saveB = snapB.save;
    expect(saveB.player).toEqual({
      coins: 246,
      xp: 200,
      level: 2,
      totalRaces: 2,
      totalWins: 2,
    });
    expect(saveB.transactions).toHaveLength(7);
    expect(saveB.transactions.slice(0, 4)).toEqual(saveA.transactions);
    expect(
      saveB.transactions.slice(4).map((tx) => [tx.category, tx.amount, tx.balanceAfter, tx.refId]),
    ).toEqual([
      ['race-completion', 30, 178, `race:${raceIdB}:completion`],
      ['race-lap', 8, 186, `race:${raceIdB}:laps`],
      ['race-win', 60, 246, `race:${raceIdB}:win`],
    ]);
    expect(saveB.claimedRewards).toEqual([
      ...saveA.claimedRewards,
      `race:${raceIdB}:completion`,
      `race:${raceIdB}:laps`,
      `race:${raceIdB}:win`,
      `race:${raceIdB}:xp`,
    ]);
    expect(new Set(saveB.claimedRewards).size).toBe(saveB.claimedRewards.length);
    expect(saveB.records.bestLaps['industrial-circuit'].timeMs).toBe(
      Math.min(recordBeforeB, resultB.player.bestLapMs),
    );

    // ---- Main Menu readouts and Player Profile after two races ----
    await page.getByTestId('results-menu').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await assertMainMenuReadouts(page, saveB);
    const menuSnap = await readSnapshot(page);
    expect(menuSnap.state).toBe('MAIN_MENU');
    expect(menuSnap.save).toEqual(saveB);

    let overlay = await openPlayerProfile(page);
    await assertProfile(overlay, saveB);
    await expect(overlay.getByTestId('profile-xp-next')).toHaveText(
      'XP for next level: 50 (Level 3 at 250 XP)',
    );
    await expect(overlay.getByTestId('profile-xp-next')).toHaveAttribute('data-value', '50');
    await expect(overlay.getByTestId('profile-xp-next')).toHaveAttribute('data-next', '250');
    await expect(overlay.getByTestId('profile-xp-bar')).toHaveAttribute('aria-valuenow', '100');
    await expect(overlay.getByTestId('profile-xp-bar')).toHaveAttribute('aria-valuemax', '150');
    await overlay.getByTestId('profile-back').click();
    await expect(overlay).toHaveCount(0);
    // Opening and closing the profile never mutates or re-saves anything.
    expect((await readSnapshot(page)).save).toEqual(saveB);

    // ---- Reload: all profile values and records persist with no duplicate rewards ----
    await page.reload();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await page.waitForFunction(() => !!window.__racingGame?.getSnapshot?.());
    const reloaded = await readSnapshot(page);
    expect(reloaded.state).toBe('MAIN_MENU');
    expect(reloaded.save).toEqual(saveB);
    expect(reloaded.save.transactions).toHaveLength(7);
    expect(reloaded.save.claimedRewards).toHaveLength(9);
    expect(new Set(reloaded.save.transactions.map((tx) => tx.refId)).size).toBe(7);
    await assertMainMenuReadouts(page, saveB);

    overlay = await openPlayerProfile(page);
    await assertProfile(overlay, saveB);
    await overlay.getByTestId('profile-back').click();
    await expect(overlay).toHaveCount(0);
    expect((await readSnapshot(page)).save).toEqual(saveB);
    expect(errors).toEqual([]);
  });

  test('crossing into Level 3 shows the vehicle unlock notice and mid-level XP progress in Player Profile', async ({
    page,
  }) => {
    test.setTimeout(180000);
    const errors = collectErrors(page);
    const seeded = createDefaultSave(config);
    seeded.player = { coins: 0, xp: 240, level: 2, totalRaces: 4, totalWins: 2 };
    // A consistent Level 2 profile already has City Circuit unlocked.
    seeded.tracks.unlocked = ['industrial-circuit', 'city-circuit'];
    await bootWithOverrides(page, SOLO_CIRCUIT, { seedSave: seeded });

    const initial = await readSnapshot(page);
    expect(initial.save.player).toEqual({
      coins: 0,
      xp: 240,
      level: 2,
      totalRaces: 4,
      totalWins: 2,
    });
    await assertMainMenuReadouts(page, initial.save);
    await expect(page.getByTestId('main-xp')).toHaveText('240 XP · next level at 250 XP');

    // Profile before the race: 10 XP short of Level 3, bar at 140/150.
    let overlay = await openPlayerProfile(page);
    await assertProfile(overlay, initial.save);
    await expect(overlay.getByTestId('profile-xp-next')).toHaveText(
      'XP for next level: 10 (Level 3 at 250 XP)',
    );
    await expect(overlay.getByTestId('profile-xp-bar')).toHaveAttribute('aria-valuenow', '140');
    await expect(overlay.getByTestId('profile-xp-bar')).toHaveAttribute('aria-valuemax', '150');
    await overlay.getByTestId('profile-back').click();
    await expect(overlay).toHaveCount(0);

    await enableAutopilot(page);
    await launchSoloCircuit(page);
    await waitForRacing(page);
    const snap = await waitForResults(page);
    const result = snap.lastResult;
    const raceId = result.raceId;
    const lapTime = result.player.lapTimesMs[0];

    expect(result.player.position).toBe(1);
    expect(result.rewards.coins).toEqual([
      { category: 'race-completion', amount: 30, refId: `race:${raceId}:completion` },
      { category: 'race-lap', amount: 8, refId: `race:${raceId}:laps` },
      { category: 'race-win', amount: 60, refId: `race:${raceId}:win` },
      { category: 'level-up', amount: 50, refId: 'level:3' },
    ]);
    expect(result.rewards.xp).toEqual([
      { category: 'race-xp', amount: 100, refId: `race:${raceId}:xp` },
    ]);
    expect(result.rewards.totalCoins).toBe(148);
    expect(result.rewards.totalXp).toBe(100);
    expect(result.levelUps).toEqual([
      {
        previousLevel: 2,
        level: 3,
        coinReward: 50,
        unlockedTracks: [],
        unlockedVehicles: ['titan'],
      },
    ]);
    expect(result.unlocks).toEqual({ tracks: [], vehicles: ['titan'] });
    expect(result.achievements).toEqual(['win', 'podium', 'clean-race', 'new-track-record']);

    // Results UI: Level 3 row, vehicle unlock notice, coin breakdown and toast.
    const levelToast = page.locator('[data-testid="toast"][data-kind="levelup"]');
    await expect(levelToast).toContainText('Level 3 reached! +50 coins');
    await expect(levelToast).toContainText('Vehicle unlocked: Titan GT');
    await expect(page.getByTestId('results-coins-total')).toHaveText('148');
    await expect(page.getByTestId('results-coin-row-3')).toHaveAttribute('data-category', 'level-up');
    await expect(page.getByTestId('results-coin-row-3')).toHaveAttribute('data-amount', '50');
    await expect(page.getByTestId('results-coin-row-3')).toContainText('Level-up Reward');
    await expect(page.getByTestId('results-coins-balance')).toHaveText('Balance: 148 coins');
    await expect(page.getByTestId('results-xp-total')).toHaveText('100');
    await expect(page.getByTestId('results-level-up')).toBeVisible();
    await expect(page.getByTestId('results-levelup-3')).toHaveText(
      'Level 3 reached! +50 coins',
    );
    await expect(page.getByTestId('results-unlocks')).toHaveText(
      'Vehicle unlocked: Titan GT',
    );
    await expect(page.getByTestId('results-unlocks')).not.toContainText('Track unlocked');
    await expect(page.getByTestId('results-new-record')).toHaveText(
      `New track record — ${formatTimeMs(lapTime)}`,
    );
    await assertAchievements(page, ['win', 'podium', 'clean-race', 'new-track-record']);

    const save = snap.save;
    expect(save.player).toEqual({
      coins: 148,
      xp: 340,
      level: 3,
      totalRaces: 5,
      totalWins: 3,
    });
    expect(save.garage.ownedCars).toEqual(['starter-gt', 'titan']);
    expect(save.garage.selectedCar).toBe('starter-gt');
    expect(save.garage.upgrades.titan).toEqual({
      engine: 0,
      tires: 0,
      handling: 0,
      brakes: 0,
      nitro: 0,
      boost: 0,
    });
    expect(save.garage.damage.titan).toBe(0);
    expect(save.tracks.unlocked).toEqual(['industrial-circuit', 'city-circuit']);
    expect(save.records.bestLaps['industrial-circuit']).toMatchObject({
      timeMs: lapTime,
      vehicleId: 'starter-gt',
      mode: 'circuit',
    });
    expect(save.transactions).toHaveLength(4);
    expect(save.claimedRewards).toEqual([
      `race:${raceId}:completion`,
      `race:${raceId}:laps`,
      `race:${raceId}:win`,
      `race:${raceId}:xp`,
      'level:3',
    ]);

    // Main Menu and Profile after the race: mid-level progress at Level 3.
    await page.getByTestId('results-menu').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await assertMainMenuReadouts(page, save);
    await expect(page.getByTestId('main-xp')).toHaveText('340 XP · next level at 450 XP');
    overlay = await openPlayerProfile(page);
    await assertProfile(overlay, save);
    await expect(overlay.getByTestId('profile-xp-next')).toHaveText(
      'XP for next level: 110 (Level 4 at 450 XP)',
    );
    await expect(overlay.getByTestId('profile-xp-next')).toHaveAttribute('data-value', '110');
    await expect(overlay.getByTestId('profile-xp-next')).toHaveAttribute('data-next', '450');
    await expect(overlay.getByTestId('profile-xp-bar')).toHaveAttribute('aria-valuenow', '90');
    await expect(overlay.getByTestId('profile-xp-bar')).toHaveAttribute('aria-valuemax', '200');
    const fillWidth = await overlay
      .getByTestId('profile-xp-bar')
      .locator('.profile-xp-fill')
      .evaluate((el) => el.style.width);
    expect(parseFloat(fillWidth)).toBeCloseTo(45, 2);
    await expect(overlay.getByTestId('profile-best-industrial-circuit')).toHaveText(
      formatTimeMs(lapTime),
    );
    await expect(overlay.getByTestId('profile-best-industrial-circuit')).toHaveAttribute(
      'data-ms',
      String(lapTime),
    );
    await expect(overlay.getByTestId('profile-best-city-circuit')).toHaveText('No record yet');
    await overlay.getByTestId('profile-back').click();
    await expect(overlay).toHaveCount(0);

    // Reload persistence with the unlock and level reward granted exactly once.
    await page.reload();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await page.waitForFunction(() => !!window.__racingGame?.getSnapshot?.());
    const reloaded = await readSnapshot(page);
    expect(reloaded.save).toEqual(save);
    expect(reloaded.save.garage.ownedCars).toEqual(['starter-gt', 'titan']);
    expect(reloaded.save.claimedRewards.filter((ref) => ref === 'level:3')).toHaveLength(1);
    expect(reloaded.save.transactions.filter((tx) => tx.refId === 'level:3')).toHaveLength(1);
    await assertMainMenuReadouts(page, save);
    overlay = await openPlayerProfile(page);
    await assertProfile(overlay, save);
    await overlay.getByTestId('profile-back').click();
    await expect(overlay).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('Time Trial rewards and achievements present correctly and update profile XP progress and best laps', async ({
    page,
  }) => {
    test.setTimeout(180000);
    const errors = collectErrors(page);
    const seeded = createDefaultSave(config);
    seeded.player = { coins: 0, xp: 60, level: 1, totalRaces: 2, totalWins: 1 };
    seeded.records.bestLaps['industrial-circuit'] = {
      timeMs: 60000,
      vehicleId: 'starter-gt',
      mode: 'circuit',
      achievedAt: 1700000000000,
    };
    await bootWithOverrides(page, SOLO_TIME_TRIAL, { seedSave: seeded });

    const initial = await readSnapshot(page);
    expect(initial.save.player).toEqual({
      coins: 0,
      xp: 60,
      level: 1,
      totalRaces: 2,
      totalWins: 1,
    });
    await assertMainMenuReadouts(page, initial.save);
    await expect(page.getByTestId('main-xp')).toHaveText('60 XP · next level at 100 XP');

    // Profile before the run: 60/100 into Level 1, one stored best lap.
    let overlay = await openPlayerProfile(page);
    await assertProfile(overlay, initial.save);
    await expect(overlay.getByTestId('profile-xp-next')).toHaveText(
      'XP for next level: 40 (Level 2 at 100 XP)',
    );
    await expect(overlay.getByTestId('profile-xp-next')).toHaveAttribute('data-value', '40');
    await expect(overlay.getByTestId('profile-xp-next')).toHaveAttribute('data-next', '100');
    await expect(overlay.getByTestId('profile-xp-bar')).toHaveAttribute('aria-valuenow', '60');
    await expect(overlay.getByTestId('profile-xp-bar')).toHaveAttribute('aria-valuemax', '100');
    await expect(overlay.getByTestId('profile-best-industrial-circuit')).toHaveText('1:00.000');
    await expect(overlay.getByTestId('profile-best-industrial-circuit')).toHaveAttribute(
      'data-ms',
      '60000',
    );
    for (const trackId of TRACK_ORDER.slice(1)) {
      await expect(overlay.getByTestId(`profile-best-${trackId}`)).toHaveText('No record yet');
    }
    await overlay.getByTestId('profile-back').click();
    await expect(overlay).toHaveCount(0);

    await enableAutopilot(page);
    await launchSoloTimeTrial(page);
    await waitForRacing(page);
    const snap = await waitForResults(page);
    const result = snap.lastResult;
    const raceId = result.raceId;
    const lapTime = result.player.lapTimesMs[0];

    expect(result.mode).toBe('time-trial');
    expect(result.trackId).toBe('industrial-circuit');
    expect(result.laps).toBe(1);
    expect(result.scored).toBe(true);
    expect(lapTime).toBeGreaterThan(0);
    expect(lapTime).toBeLessThan(60000);
    expect(result.player.position).toBeNull();
    expect(result.player.bestLapMs).toBe(lapTime);
    expect(result.player.totalTimeMs).toBe(lapTime);
    expect(result.rewards.coins).toEqual([
      {
        category: 'time-trial-best',
        amount: 25,
        refId: `tt-best:industrial-circuit:${raceId}:L1`,
      },
    ]);
    expect(result.rewards.xp).toEqual([
      { category: 'time-trial-completion', amount: 15, refId: `tt-complete:${raceId}:xp` },
      {
        category: 'time-trial-best',
        amount: 10,
        refId: `tt-best:industrial-circuit:${raceId}:L1:xp`,
      },
    ]);
    expect(result.rewards.totalCoins).toBe(25);
    expect(result.rewards.totalXp).toBe(25);
    expect(result.levelUps).toEqual([]);
    expect(result.unlocks).toEqual({ tracks: [], vehicles: [] });
    expect(result.achievements).toEqual(['clean-race', 'new-track-record', 'new-lap-record']);
    expect(result.newRecords).toEqual([
      { trackId: 'industrial-circuit', previousBestMs: 60000, newBestMs: lapTime },
    ]);
    expect(result.nextRace).toEqual({
      available: false,
      mode: 'time-trial',
      trackId: null,
      difficulty: null,
      label: 'Next Race',
      reason: NO_NEXT_TRACK_REASON,
    });

    // ---- Results presentation ----
    await expect(page.getByTestId('results-title')).toHaveText('Time Trial Complete');
    await expect(page.getByTestId('results-subtitle')).toHaveText(
      'Industrial Circuit · Time Trial · 1 lap',
    );
    await expect(page.getByTestId('results-position')).toHaveText('Solo');
    await expect(page.getByTestId('results-coins-total')).toHaveText('25');
    await expect(page.getByTestId('results-coins-total')).toHaveAttribute('data-value', '25');
    const coinRows = await readRewardRows(page, 'results-coin-row-');
    expect(coinRows.map((row) => [row.category, row.amount])).toEqual([
      ['time-trial-best', '25'],
    ]);
    expect(coinRows[0].text).toContain('Time Trial Best Lap');
    expect(coinRows[0].text).toContain('+25');
    await expect(page.getByTestId('results-coins-balance')).toHaveText('Balance: 25 coins');
    await expect(page.getByTestId('results-coins-balance')).toHaveAttribute('data-value', '25');
    await expect(page.getByTestId('results-xp-total')).toHaveText('25');
    await expect(page.getByTestId('results-xp-total')).toHaveAttribute('data-value', '25');
    const xpRows = await readRewardRows(page, 'results-xp-row-');
    expect(xpRows.map((row) => [row.category, row.amount])).toEqual([
      ['time-trial-completion', '15'],
      ['time-trial-best', '10'],
    ]);
    expect(xpRows[0].text).toContain('Time Trial Completion');
    expect(xpRows[0].text).toContain('+15');
    expect(xpRows[1].text).toContain('Time Trial Best Lap');
    expect(xpRows[1].text).toContain('+10');
    await expect(page.getByTestId('results-level-up')).toHaveCount(0);
    await expect(page.getByTestId('results-new-record')).toHaveText(
      `New track record — ${formatTimeMs(lapTime)}`,
    );
    await expect(page.getByTestId('results-new-record')).toHaveAttribute(
      'data-ms',
      String(lapTime),
    );
    await assertAchievements(page, ['clean-race', 'new-track-record', 'new-lap-record']);
    await expect(page.getByTestId('results-next-race')).toBeDisabled();
    await expect(page.getByTestId('results-next-reason')).toBeVisible();
    await expect(page.getByTestId('results-next-reason')).toHaveText(NO_NEXT_TRACK_REASON);

    // ---- Saved state ----
    const save = snap.save;
    expect(save.player).toEqual({
      coins: 25,
      xp: 85,
      level: 1,
      totalRaces: 3,
      totalWins: 1,
    });
    expect(save.tracks.unlocked).toEqual(['industrial-circuit']);
    expect(save.records.bestLaps['industrial-circuit']).toEqual({
      timeMs: lapTime,
      vehicleId: 'starter-gt',
      mode: 'time-trial',
      achievedAt: expect.any(Number),
    });
    expect(save.transactions).toHaveLength(1);
    expect(save.transactions[0]).toMatchObject({
      type: 'award',
      amount: 25,
      category: 'time-trial-best',
      refId: `tt-best:industrial-circuit:${raceId}:L1`,
      balanceAfter: 25,
    });
    expect(save.claimedRewards).toEqual([
      `tt-best:industrial-circuit:${raceId}:L1`,
      `tt-complete:${raceId}:xp`,
      `tt-best:industrial-circuit:${raceId}:L1:xp`,
    ]);

    // ---- Main Menu and Profile after the run ----
    await page.getByTestId('results-menu').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await assertMainMenuReadouts(page, save);
    await expect(page.getByTestId('main-xp')).toHaveText('85 XP · next level at 100 XP');
    overlay = await openPlayerProfile(page);
    await assertProfile(overlay, save);
    await expect(overlay.getByTestId('profile-xp-next')).toHaveText(
      'XP for next level: 15 (Level 2 at 100 XP)',
    );
    await expect(overlay.getByTestId('profile-xp-next')).toHaveAttribute('data-value', '15');
    await expect(overlay.getByTestId('profile-xp-next')).toHaveAttribute('data-next', '100');
    await expect(overlay.getByTestId('profile-xp-bar')).toHaveAttribute('aria-valuenow', '85');
    await expect(overlay.getByTestId('profile-xp-bar')).toHaveAttribute('aria-valuemax', '100');
    const fillWidth = await overlay
      .getByTestId('profile-xp-bar')
      .locator('.profile-xp-fill')
      .evaluate((el) => el.style.width);
    expect(parseFloat(fillWidth)).toBeCloseTo(85, 2);
    await expect(overlay.getByTestId('profile-races')).toHaveText('Total races: 3');
    await expect(overlay.getByTestId('profile-wins')).toHaveText('Total wins: 1');
    await expect(overlay.getByTestId('profile-coins')).toHaveText('Total coins: 25');
    await expect(overlay.getByTestId('profile-best-industrial-circuit')).toHaveText(
      formatTimeMs(lapTime),
    );
    await expect(overlay.getByTestId('profile-best-industrial-circuit')).toHaveAttribute(
      'data-ms',
      String(lapTime),
    );
    for (const trackId of TRACK_ORDER.slice(1)) {
      await expect(overlay.getByTestId(`profile-best-${trackId}`)).toHaveText('No record yet');
    }
    await overlay.getByTestId('profile-back').click();
    await expect(overlay).toHaveCount(0);
    expect((await readSnapshot(page)).save).toEqual(save);

    // ---- Reload persistence ----
    await page.reload();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await page.waitForFunction(() => !!window.__racingGame?.getSnapshot?.());
    const reloaded = await readSnapshot(page);
    expect(reloaded.save).toEqual(save);
    expect(reloaded.save.transactions).toHaveLength(1);
    expect(reloaded.save.claimedRewards).toHaveLength(3);
    await assertMainMenuReadouts(page, save);
    overlay = await openPlayerProfile(page);
    await assertProfile(overlay, save);
    await overlay.getByTestId('profile-back').click();
    await expect(overlay).toHaveCount(0);
    expect((await readSnapshot(page)).save).toEqual(save);
    expect(errors).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// US7: Garage, Vehicle Selection, upgrades and repair
// ---------------------------------------------------------------------------

const VEHICLE_IDS = ['starter-gt', 'drifter', 'vortex', 'titan', 'phantom'];
const UPGRADE_ORDER = config.upgrades.order.slice();
const ALL_MAX_LEVELS = { engine: 4, tires: 4, handling: 4, brakes: 4, nitro: 4, boost: 4 };
const GARAGE_STAT_KEYS = [
  ['speed', 'topSpeed'],
  ['accel', 'acceleration'],
  ['handling', 'handling'],
  ['braking', 'braking'],
  ['nitro', 'nitro'],
];

function zeroLevels() {
  const out = {};
  for (const category of UPGRADE_ORDER) out[category] = 0;
  return out;
}

function unitText(stat) {
  if (!stat.unit) return String(stat.value);
  return stat.unit.startsWith('%')
    ? `${stat.value}${stat.unit}`
    : `${stat.value} ${stat.unit}`;
}

function expectedDisplay(vehicleId, levels = null, damage = 0) {
  return getDisplayStats(config.vehicles[vehicleId], levels || zeroLevels(), damage, config);
}

function barRounded(bar) {
  const clamped = Math.max(0, Math.min(1, bar));
  return Math.round(clamped * 10000) / 10000;
}

function repairPerPoint() {
  return config.economy.repair?.costPerPoint ?? 2;
}

function expectedUpgradePreview(vehicleId, category, levels, damage = 0) {
  const def = config.vehicles[vehicleId];
  const maxLevel = config.upgrades.maxLevel;
  const level = levels[category] ?? 0;
  const maxed = level >= maxLevel;
  const current = getDisplayStats(def, levels, damage, config);
  const next = maxed
    ? null
    : getDisplayStats(def, { ...levels, [category]: level + 1 }, damage, config);
  return {
    level,
    maxLevel,
    maxed,
    cost: maxed ? null : config.upgrades.categories[category].costs[level],
    currentText: formatUpgradeStat(category, current),
    nextText: maxed ? 'MAX' : formatUpgradeStat(category, next),
  };
}

async function openGarage(page) {
  await page.getByTestId('main-garage').click();
  await expect(page.getByTestId('screen-garage')).toBeVisible();
  await expect(page.getByTestId('screen-main-menu')).toBeHidden();
}

async function openVehicleSelection(page) {
  await page.getByTestId('main-car-selection').click();
  await expect(page.getByTestId('screen-vehicle-selection')).toBeVisible();
  await expect(page.getByTestId('screen-main-menu')).toBeHidden();
}

async function backToMainFromGarage(page) {
  await page.getByTestId('garage-back').click();
  await expect(page.getByTestId('screen-main-menu')).toBeVisible();
}

async function assertGarageStats(page, vehicleId, levels, damage = 0) {
  const stats = expectedDisplay(vehicleId, levels, damage);
  for (const [key, prop] of GARAGE_STAT_KEYS) {
    const valueEl = page.getByTestId(`garage-stat-${key}`);
    await expect(valueEl).toHaveText(unitText(stats[prop]));
    await expect(valueEl).toHaveAttribute('data-value', String(stats[prop].value));
    const barEl = page.getByTestId(`garage-bar-${key}`);
    await expect(barEl).toHaveAttribute('data-value', String(barRounded(stats[prop].bar)));
    const width = await barEl.evaluate((el) => el.style.width);
    expect(parseFloat(width)).toBeCloseTo(Math.max(0, Math.min(1, stats[prop].bar)) * 100, 2);
  }
}

async function assertVehicleStats(page, vehicleId, levels, damage = 0) {
  const stats = expectedDisplay(vehicleId, levels, damage);
  for (const [key, prop] of GARAGE_STAT_KEYS) {
    const valueEl = page.getByTestId(`vehicle-stat-${key}-${vehicleId}`);
    await expect(valueEl).toHaveText(unitText(stats[prop]));
    await expect(valueEl).toHaveAttribute('data-value', String(stats[prop].value));
  }
}

async function assertGarageOwnerBadges(page, save) {
  for (const id of VEHICLE_IDS) {
    const def = config.vehicles[id];
    let text;
    if (save.garage.selectedCar === id) text = 'Selected';
    else if (save.garage.ownedCars.includes(id)) text = 'Owned';
    else if (def.unlock.type === 'coins') text = `Locked — ${def.unlock.cost} coins`;
    else text = `Unlocks at Level ${def.unlock.level}`;
    await expect(page.getByTestId(`garage-owner-${id}`)).toHaveText(text);
  }
}

async function assertUpgradeRow(page, vehicleId, category, levels, { coins, owned = true, damage = 0 }) {
  const meta = config.upgrades.categories[category];
  const preview = expectedUpgradePreview(vehicleId, category, levels, damage);
  const levelEl = page.getByTestId(`upgrade-level-${category}`);
  await expect(levelEl).toHaveText(`Level ${preview.level} / ${preview.maxLevel}`);
  await expect(levelEl).toHaveAttribute('data-level', String(preview.level));
  await expect(page.getByTestId(`upgrade-effect-${category}`)).toHaveText(meta.effectLabel);
  await expect(page.getByTestId(`upgrade-current-${category}`)).toHaveText(preview.currentText);
  await expect(page.getByTestId(`upgrade-next-${category}`)).toHaveText(preview.nextText);

  const costEl = page.getByTestId(`upgrade-cost-${category}`);
  if (preview.maxed) {
    await expect(costEl).toHaveText('MAX');
    expect(await costEl.getAttribute('data-value')).toBeNull();
  } else {
    await expect(costEl).toHaveText(`${preview.cost} coins`);
    await expect(costEl).toHaveAttribute('data-value', String(preview.cost));
  }

  const buy = page.getByTestId(`upgrade-buy-${category}`);
  const reason = page.getByTestId(`upgrade-reason-${category}`);
  const shortfall = page.getByTestId(`upgrade-shortfall-${category}`);
  if (!owned) {
    await expect(buy).toBeDisabled();
    await expect(reason).toBeVisible();
    await expect(reason).toHaveText('Own this vehicle to upgrade');
    await expect(shortfall).toBeHidden();
  } else if (preview.maxed) {
    await expect(buy).toBeDisabled();
    await expect(reason).toBeVisible();
    await expect(reason).toHaveText('Max level reached');
    await expect(shortfall).toBeHidden();
  } else {
    await expect(buy).toBeEnabled();
    await expect(reason).toBeHidden();
    if (coins < preview.cost) {
      await expect(shortfall).toBeVisible();
      await expect(shortfall).toHaveText(`Need ${preview.cost - coins} more coins`);
    } else {
      await expect(shortfall).toBeHidden();
    }
  }
}

async function assertRepairBlock(page, vehicleId, save) {
  const owned = save.garage.ownedCars.includes(vehicleId);
  const damage = owned ? save.garage.damage[vehicleId] || 0 : 0;
  const rounded = Math.round(damage);
  const state = getDamageStateFor(damage, config);
  const stateLabel = `${state.charAt(0).toUpperCase()}${state.slice(1)}`;
  const dmgEl = page.getByTestId('garage-damage-value');
  await expect(dmgEl).toHaveText(`${rounded}% — ${stateLabel}`);
  await expect(dmgEl).toHaveAttribute('data-value', String(rounded));
  await expect(dmgEl).toHaveAttribute('data-state', state);

  const costEl = page.getByTestId('garage-repair-cost');
  const btn = page.getByTestId('garage-repair');
  const reason = page.getByTestId('garage-repair-reason');
  const shortfall = page.getByTestId('garage-repair-shortfall');
  if (!owned) {
    await expect(costEl).toHaveText('Own this vehicle to repair');
    expect(await costEl.getAttribute('data-value')).toBeNull();
    await expect(btn).toBeDisabled();
    await expect(reason).toBeVisible();
    await expect(reason).toHaveText('Own this vehicle to repair');
    await expect(shortfall).toBeHidden();
  } else if (!(damage > 0)) {
    await expect(costEl).toHaveText('No repairs needed');
    expect(await costEl.getAttribute('data-value')).toBeNull();
    await expect(btn).toBeDisabled();
    await expect(reason).toBeVisible();
    await expect(reason).toHaveText('No repairs needed');
    await expect(shortfall).toBeHidden();
  } else {
    const cost = Math.ceil(damage) * repairPerPoint();
    await expect(costEl).toHaveText(`Repair cost: ${cost} coins`);
    await expect(costEl).toHaveAttribute('data-value', String(cost));
    await expect(btn).toBeEnabled();
    await expect(reason).toBeHidden();
    if (save.player.coins < cost) {
      await expect(shortfall).toBeVisible();
      await expect(shortfall).toHaveText(`Need ${cost - save.player.coins} more coins`);
    } else {
      await expect(shortfall).toBeHidden();
    }
  }
}

test.describe('US7 garage, vehicle selection, upgrades and repair', () => {
  test('fresh roster, statuses, stock stats, locked-vehicle focus and shortfall refusals', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await bootWithOverrides(page);
    const fresh = await readSnapshot(page);
    expect(fresh.save.garage.ownedCars).toEqual(['starter-gt']);
    expect(fresh.save.garage.selectedCar).toBe('starter-gt');
    expect(fresh.save.player.coins).toBe(0);

    // ---- Garage fresh state ----
    await openGarage(page);
    expect((await readSnapshot(page)).state).toBe('GARAGE');
    await expect(page.getByTestId('garage-coins')).toHaveText('Coins: 0');
    await expect(page.getByTestId('garage-coins')).toHaveAttribute('data-value', '0');
    const rosterOrder = await page
      .locator('[data-testid^="garage-car-"]')
      .evaluateAll((els) => els.map((el) => el.getAttribute('data-testid')));
    expect(rosterOrder).toEqual(VEHICLE_IDS.map((id) => `garage-car-${id}`));
    await assertGarageOwnerBadges(page, fresh.save);

    await expect(page.getByTestId('garage-car-starter-gt')).toHaveAttribute('data-focused', 'true');
    for (const id of VEHICLE_IDS.slice(1)) {
      await expect(page.getByTestId(`garage-car-${id}`)).toHaveAttribute('data-focused', 'false');
    }
    await expect(page.getByTestId('garage-preview')).toBeVisible();
    await expect(page.getByTestId('garage-vehicle-name')).toHaveText('Rookie GT');
    await expect(page.getByTestId('garage-vehicle-desc')).toHaveText(
      config.vehicles['starter-gt'].description,
    );
    await expect(page.getByTestId('garage-selected-badge')).toHaveText('Selected Vehicle');
    await expect(page.getByTestId('garage-select-starter-gt')).toHaveCount(0);
    await assertGarageStats(page, 'starter-gt', null, 0);
    await expect(page.getByTestId('garage-stat-speed')).toHaveText('340 km/h');
    await expect(page.getByTestId('garage-stat-accel')).toHaveText('240');
    await expect(page.getByTestId('garage-stat-handling')).toHaveText('100');
    await expect(page.getByTestId('garage-stat-braking')).toHaveText('560');
    await expect(page.getByTestId('garage-stat-nitro')).toHaveText('3.6 s boost');
    await assertRepairBlock(page, 'starter-gt', fresh.save);

    // Six upgrade rows in order with exact labels, effects, current/next stats and costs.
    const upgradeOrder = await page
      .locator('[data-testid^="upgrade-row-"]')
      .evaluateAll((els) => els.map((el) => el.dataset.category));
    expect(upgradeOrder).toEqual(UPGRADE_ORDER);
    await expect(page.getByTestId('upgrade-row-boost')).toContainText('Boost Capacity');
    for (const category of UPGRADE_ORDER) {
      await assertUpgradeRow(page, 'starter-gt', category, zeroLevels(), { coins: 0 });
    }
    // Spot-check the contract's exact current/next strings.
    await expect(page.getByTestId('upgrade-effect-engine')).toHaveText(
      '+4% top speed, +7% acceleration',
    );
    await expect(page.getByTestId('upgrade-effect-tires')).toHaveText('+6% lateral grip');
    await expect(page.getByTestId('upgrade-effect-handling')).toHaveText('+6% steering rate');
    await expect(page.getByTestId('upgrade-effect-brakes')).toHaveText('+8% braking');
    await expect(page.getByTestId('upgrade-effect-nitro')).toHaveText('+15% nitro capacity');
    await expect(page.getByTestId('upgrade-effect-boost')).toHaveText('+5% boost power');
    await expect(page.getByTestId('upgrade-current-engine')).toHaveText(
      'Top Speed 340 km/h · Accel 240',
    );
    await expect(page.getByTestId('upgrade-current-tires')).toHaveText('Handling 100');
    await expect(page.getByTestId('upgrade-current-handling')).toHaveText('Handling 100');
    await expect(page.getByTestId('upgrade-current-brakes')).toHaveText('Braking 560');
    await expect(page.getByTestId('upgrade-current-nitro')).toHaveText('Nitro 3.6 s boost');
    await expect(page.getByTestId('upgrade-current-boost')).toHaveText('Boost power 100%');

    // ---- Focus locked coin vehicle: no selection, buy enabled, refusal keeps state ----
    await page.getByTestId('garage-car-drifter').click();
    await expect(page.getByTestId('garage-car-drifter')).toHaveAttribute('data-focused', 'true');
    await expect(page.getByTestId('garage-car-starter-gt')).toHaveAttribute('data-focused', 'false');
    await expect(page.getByTestId('garage-vehicle-name')).toHaveText('Drift Fox');
    await expect(page.getByTestId('garage-selected-badge')).toHaveCount(0);
    await expect(page.getByTestId('garage-select-drifter')).toHaveCount(0);
    await expect(page.getByTestId('garage-buy-drifter')).toBeEnabled();
    await expect(page.getByTestId('garage-buy-drifter')).toHaveText('Buy — 800 coins');
    await expect(page.getByTestId('garage-shortfall-drifter')).toHaveText('Need 800 more coins');
    await assertGarageStats(page, 'drifter', null, 0);
    await assertRepairBlock(page, 'drifter', fresh.save);
    for (const category of UPGRADE_ORDER) {
      await assertUpgradeRow(page, 'drifter', category, zeroLevels(), {
        coins: 0,
        owned: false,
      });
    }

    const beforeBuy = await readSnapshot(page);
    await page.getByTestId('garage-buy-drifter').click();
    await expect(page.getByTestId('garage-message')).toHaveText(
      'Not enough coins — need 800 more.',
    );
    await expect(page.locator('[data-testid="toast"][data-kind="error"]').last()).toContainText(
      'Not enough coins — need 800 more.',
    );
    const afterBuy = await readSnapshot(page);
    expect(afterBuy.save).toEqual(beforeBuy.save);
    await expect(page.getByTestId('garage-owner-starter-gt')).toHaveText('Selected');
    await expect(page.getByTestId('garage-owner-drifter')).toHaveText('Locked — 800 coins');

    // ---- Focus locked level vehicle ----
    await page.getByTestId('garage-car-titan').click();
    await expect(page.getByTestId('garage-vehicle-name')).toHaveText('Titan GT');
    await expect(page.getByTestId('garage-lock-titan')).toHaveText(
      'Unlocks at Level 3 — current Level 1',
    );
    await expect(page.getByTestId('garage-buy-titan')).toHaveCount(0);
    await expect(page.getByTestId('garage-select-titan')).toHaveCount(0);
    await expect(page.getByTestId('garage-selected-badge')).toHaveCount(0);
    await assertGarageStats(page, 'titan', null, 0);
    await assertRepairBlock(page, 'titan', fresh.save);
    for (const category of UPGRADE_ORDER) {
      await assertUpgradeRow(page, 'titan', category, zeroLevels(), {
        coins: 0,
        owned: false,
      });
    }

    // ---- Vehicle Selection fresh state ----
    await backToMainFromGarage(page);
    await openVehicleSelection(page);
    expect((await readSnapshot(page)).state).toBe('CAR_SELECTION');
    await expect(page.getByTestId('vehicle-coins')).toHaveText('Coins: 0');
    await expect(page.getByTestId('vehicle-coins')).toHaveAttribute('data-value', '0');
    await expect(page.getByTestId('vehicle-current-selected')).toHaveText('Rookie GT');
    const cardOrder = await page
      .locator('[data-testid^="vehicle-card-"]')
      .evaluateAll((els) => els.map((el) => el.getAttribute('data-testid')));
    expect(cardOrder).toEqual(VEHICLE_IDS.map((id) => `vehicle-card-${id}`));
    for (const id of VEHICLE_IDS) {
      await expect(page.getByTestId(`vehicle-preview-${id}`)).toBeVisible();
      await expect(page.getByTestId(`vehicle-name-${id}`)).toHaveText(config.vehicles[id].name);
      await assertVehicleStats(page, id, null, 0);
      await expect(page.getByTestId(`vehicle-card-${id}`)).toHaveAttribute(
        'data-selected',
        String(id === 'starter-gt'),
      );
    }
    await expect(page.getByTestId('vehicle-selected-starter-gt')).toHaveText('Selected');
    await expect(page.getByTestId('vehicle-select-starter-gt')).toHaveCount(0);
    await expect(page.getByTestId('vehicle-lock-drifter')).toHaveText('Locked — 800 coins');
    await expect(page.getByTestId('vehicle-buy-drifter')).toBeEnabled();
    await expect(page.getByTestId('vehicle-buy-drifter')).toHaveText('Buy — 800 coins');
    await expect(page.getByTestId('vehicle-shortfall-drifter')).toHaveText('Need 800 more coins');
    await expect(page.getByTestId('vehicle-lock-vortex')).toHaveText('Locked — 1500 coins');
    await expect(page.getByTestId('vehicle-buy-vortex')).toHaveText('Buy — 1500 coins');
    await expect(page.getByTestId('vehicle-shortfall-vortex')).toHaveText('Need 1500 more coins');
    await expect(page.getByTestId('vehicle-lock-titan')).toHaveText('Unlocks at Level 3');
    await expect(page.getByTestId('vehicle-buy-titan')).toHaveCount(0);
    await expect(page.getByTestId('vehicle-select-titan')).toHaveCount(0);
    await expect(page.getByTestId('vehicle-lock-phantom')).toHaveText('Locked — 3200 coins');
    await expect(page.getByTestId('vehicle-buy-phantom')).toHaveText('Buy — 3200 coins');
    await expect(page.getByTestId('vehicle-shortfall-phantom')).toHaveText('Need 3200 more coins');
    await expect(page.getByTestId('vehicle-message')).toHaveText('');

    const beforeVehicleBuy = await readSnapshot(page);
    await page.getByTestId('vehicle-buy-drifter').click();
    await expect(page.getByTestId('vehicle-message')).toHaveText(
      'Not enough coins — need 800 more.',
    );
    await expect(page.locator('[data-testid="toast"][data-kind="error"]').last()).toContainText(
      'Not enough coins — need 800 more.',
    );
    const afterVehicleBuy = await readSnapshot(page);
    expect(afterVehicleBuy.save).toEqual(beforeVehicleBuy.save);
    await expect(page.getByTestId('vehicle-card-drifter')).toHaveAttribute('data-selected', 'false');
    await expect(page.getByTestId('vehicle-select-drifter')).toHaveCount(0);
    await expect(page.getByTestId('vehicle-buy-drifter')).toBeVisible();

    await page.getByTestId('vehicle-back').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    expect((await readSnapshot(page)).state).toBe('MAIN_MENU');
    expect(errors).toEqual([]);
  });

  test('upgrading all six categories 0→4 shows exact current/next values, costs, deductions and max-level refusals', async ({
    page,
  }) => {
    test.setTimeout(120000);
    const errors = collectErrors(page);
    const seeded = createDefaultSave(config);
    seeded.player.coins = 10000;
    await bootWithOverrides(page, null, { seedSave: seeded });
    await openGarage(page);

    let expectedCoins = 10000;
    const levels = zeroLevels();
    let totalSpent = 0;

    for (const category of UPGRADE_ORDER) {
      const costs = config.upgrades.categories[category].costs;
      expect(costs).toHaveLength(4);
      for (let step = 0; step < 4; step += 1) {
        const cost = costs[step];
        const before = await readSnapshot(page);
        expect(before.save.player.coins).toBe(expectedCoins);
        expect(before.save.garage.upgrades['starter-gt']).toEqual(levels);
        await expect(page.getByTestId('garage-coins')).toHaveText(`Coins: ${expectedCoins}`);
        await expect(page.getByTestId('garage-coins')).toHaveAttribute(
          'data-value',
          String(expectedCoins),
        );
        await assertUpgradeRow(page, 'starter-gt', category, levels, { coins: expectedCoins });

        const buyBtn = page.getByTestId(`upgrade-buy-${category}`);
        await expect(buyBtn).toBeEnabled();
        await buyBtn.click();

        levels[category] = step + 1;
        expectedCoins -= cost;
        totalSpent += cost;
        const meta = config.upgrades.categories[category];
        const message = `Upgraded ${meta.label} to Level ${step + 1} for ${cost} coins.`;
        await expect(page.getByTestId('garage-message')).toHaveText(message);
        await expect(page.locator('[data-testid="toast"][data-kind="success"]').last()).toContainText(
          message,
        );
        await expect(page.getByTestId('garage-coins')).toHaveText(`Coins: ${expectedCoins}`);
        await expect(page.getByTestId('garage-coins')).toHaveAttribute(
          'data-value',
          String(expectedCoins),
        );
        const after = await readSnapshot(page);
        expect(after.save.player.coins).toBe(expectedCoins);
        expect(after.save.garage.upgrades['starter-gt']).toEqual(levels);
        expect(after.save.garage.upgrades['starter-gt'][category]).toBe(step + 1);
        await assertUpgradeRow(page, 'starter-gt', category, levels, { coins: expectedCoins });
        await assertGarageStats(page, 'starter-gt', levels, 0);
      }
      // Level 4: MAX display, disabled button and visible reason.
      await assertUpgradeRow(page, 'starter-gt', category, levels, { coins: expectedCoins });
      await expect(page.getByTestId(`upgrade-next-${category}`)).toHaveText('MAX');
      await expect(page.getByTestId(`upgrade-cost-${category}`)).toHaveText('MAX');
      await expect(page.getByTestId(`upgrade-buy-${category}`)).toBeDisabled();
      await expect(page.getByTestId(`upgrade-reason-${category}`)).toHaveText('Max level reached');
    }

    // Total spend across all six categories is 6350 coins; 10000 - 6350 = 3650.
    expect(totalSpent).toBe(6350);
    expect(expectedCoins).toBe(3650);
    expect(levels).toEqual(ALL_MAX_LEVELS);
    const finalSnap = await readSnapshot(page);
    expect(finalSnap.save.player.coins).toBe(3650);
    expect(finalSnap.save.garage.upgrades['starter-gt']).toEqual(ALL_MAX_LEVELS);

    // Distinct Nitro capacity vs Boost power displays and final stats.
    const finalStats = expectedDisplay('starter-gt', ALL_MAX_LEVELS, 0);
    expect(finalStats.topSpeed.value).toBe(394);
    expect(finalStats.acceleration.value).toBe(307);
    expect(finalStats.braking.value).toBe(739);
    expect(finalStats.nitro.value).toBe(5.7);
    expect(finalStats.boost.value).toBe(120);
    await assertGarageStats(page, 'starter-gt', ALL_MAX_LEVELS, 0);
    await expect(page.getByTestId('garage-stat-speed')).toHaveText('394 km/h');
    await expect(page.getByTestId('garage-stat-accel')).toHaveText('307');
    await expect(page.getByTestId('garage-stat-handling')).toHaveText('154');
    await expect(page.getByTestId('garage-stat-braking')).toHaveText('739');
    await expect(page.getByTestId('garage-stat-nitro')).toHaveText('5.7 s boost');
    await expect(page.getByTestId('upgrade-current-nitro')).toHaveText('Nitro 5.7 s boost');
    await expect(page.getByTestId('upgrade-current-boost')).toHaveText('Boost power 120%');
    await expect(page.getByTestId('garage-message')).toHaveText(
      'Upgraded Boost Capacity to Level 4 for 480 coins.',
    );

    // Reload: upgraded levels and coins persist and are shown again.
    await page.reload();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await page.waitForFunction(() => !!window.__racingGame?.getSnapshot?.());
    const reloaded = await readSnapshot(page);
    expect(reloaded.save.player.coins).toBe(3650);
    expect(reloaded.save.garage.upgrades['starter-gt']).toEqual(ALL_MAX_LEVELS);
    await openGarage(page);
    await expect(page.getByTestId('garage-coins')).toHaveText('Coins: 3650');
    await assertGarageStats(page, 'starter-gt', ALL_MAX_LEVELS, 0);
    for (const category of UPGRADE_ORDER) {
      await assertUpgradeRow(page, 'starter-gt', category, ALL_MAX_LEVELS, { coins: 3650 });
    }
    expect(errors).toEqual([]);
  });

  test('coin purchase, selection, insufficient-funds upgrade refusal and reload persistence', async ({
    page,
  }) => {
    test.setTimeout(120000);
    const errors = collectErrors(page);
    const seeded = createDefaultSave(config);
    seeded.player.coins = 1000;
    await bootWithOverrides(page, null, { seedSave: seeded });
    await openGarage(page);

    // ---- Buy Drift Fox for 800 coins ----
    await page.getByTestId('garage-car-drifter').click();
    await expect(page.getByTestId('garage-buy-drifter')).toBeEnabled();
    await expect(page.getByTestId('garage-shortfall-drifter')).toHaveCount(0);
    await page.getByTestId('garage-buy-drifter').click();
    await expect(page.getByTestId('garage-message')).toHaveText(
      'Purchased Drift Fox for 800 coins.',
    );
    await expect(page.locator('[data-testid="toast"][data-kind="success"]').last()).toContainText(
      'Purchased Drift Fox for 800 coins.',
    );
    let snap = await readSnapshot(page);
    expect(snap.save.player.coins).toBe(200);
    expect(snap.save.garage.ownedCars).toEqual(['starter-gt', 'drifter']);
    expect(snap.save.garage.selectedCar).toBe('starter-gt');
    await expect(page.getByTestId('garage-coins')).toHaveText('Coins: 200');
    await expect(page.getByTestId('garage-car-drifter')).toHaveAttribute('data-focused', 'true');
    await expect(page.getByTestId('garage-owner-drifter')).toHaveText('Owned');
    await expect(page.getByTestId('garage-owner-starter-gt')).toHaveText('Selected');
    await expect(page.getByTestId('garage-buy-drifter')).toHaveCount(0);
    await expect(page.getByTestId('garage-select-drifter')).toBeVisible();
    await expect(page.getByTestId('garage-select-drifter')).toHaveText('Select Vehicle');
    await expect(page.getByTestId('garage-selected-badge')).toHaveCount(0);
    await assertGarageStats(page, 'drifter', zeroLevels(), 0);

    // ---- Insufficient funds for Vortex keeps button enabled with shortfall hint ----
    await page.getByTestId('garage-car-vortex').click();
    await expect(page.getByTestId('garage-buy-vortex')).toBeEnabled();
    await expect(page.getByTestId('garage-buy-vortex')).toHaveText('Buy — 1500 coins');
    await expect(page.getByTestId('garage-shortfall-vortex')).toHaveText('Need 1300 more coins');
    const beforeRefusal = await readSnapshot(page);
    await page.getByTestId('garage-buy-vortex').click();
    await expect(page.getByTestId('garage-message')).toHaveText(
      'Not enough coins — need 1300 more.',
    );
    await expect(page.locator('[data-testid="toast"][data-kind="error"]').last()).toContainText(
      'Not enough coins — need 1300 more.',
    );
    expect((await readSnapshot(page)).save).toEqual(beforeRefusal.save);
    await expect(page.getByTestId('garage-buy-vortex')).toBeVisible();
    await expect(page.getByTestId('garage-owner-vortex')).toHaveText('Locked — 1500 coins');

    // ---- Select Drift Fox ----
    await page.getByTestId('garage-car-drifter').click();
    await page.getByTestId('garage-select-drifter').click();
    await expect(page.getByTestId('garage-message')).toHaveText('Selected Drift Fox.');
    snap = await readSnapshot(page);
    expect(snap.save.garage.selectedCar).toBe('drifter');
    await expect(page.getByTestId('garage-owner-drifter')).toHaveText('Selected');
    await expect(page.getByTestId('garage-owner-starter-gt')).toHaveText('Owned');
    await expect(page.getByTestId('garage-selected-badge')).toHaveText('Selected Vehicle');
    await expect(page.getByTestId('garage-select-drifter')).toHaveCount(0);

    // ---- Affordable upgrade then insufficient-funds upgrade refusal ----
    await assertUpgradeRow(page, 'drifter', 'engine', zeroLevels(), { coins: 200 });
    await page.getByTestId('upgrade-buy-engine').click();
    await expect(page.getByTestId('garage-message')).toHaveText(
      'Upgraded Engine to Level 1 for 120 coins.',
    );
    const levels = { ...zeroLevels(), engine: 1 };
    snap = await readSnapshot(page);
    expect(snap.save.player.coins).toBe(80);
    expect(snap.save.garage.upgrades['drifter']).toEqual(levels);
    await expect(page.getByTestId('garage-coins')).toHaveText('Coins: 80');
    await assertGarageStats(page, 'drifter', levels, 0);
    await assertUpgradeRow(page, 'drifter', 'engine', levels, { coins: 80 });
    await expect(page.getByTestId('upgrade-buy-engine')).toBeEnabled();
    await expect(page.getByTestId('upgrade-shortfall-engine')).toHaveText('Need 140 more coins');
    const beforeUpgradeRefusal = await readSnapshot(page);
    await page.getByTestId('upgrade-buy-engine').click();
    await expect(page.getByTestId('garage-message')).toHaveText(
      'Not enough coins — need 140 more.',
    );
    await expect(page.locator('[data-testid="toast"][data-kind="error"]').last()).toContainText(
      'Not enough coins — need 140 more.',
    );
    expect((await readSnapshot(page)).save).toEqual(beforeUpgradeRefusal.save);
    await expect(page.getByTestId('upgrade-level-engine')).toHaveText('Level 1 / 4');
    await expect(page.getByTestId('upgrade-level-engine')).toHaveAttribute('data-level', '1');
    await expect(page.getByTestId('garage-coins')).toHaveText('Coins: 80');

    // ---- Vehicle Selection reflects ownership, selection and purchase refusal ----
    await backToMainFromGarage(page);
    await openVehicleSelection(page);
    await expect(page.getByTestId('vehicle-coins')).toHaveText('Coins: 80');
    await expect(page.getByTestId('vehicle-current-selected')).toHaveText('Drift Fox');
    await expect(page.getByTestId('vehicle-card-drifter')).toHaveAttribute('data-selected', 'true');
    await expect(page.getByTestId('vehicle-card-starter-gt')).toHaveAttribute(
      'data-selected',
      'false',
    );
    await expect(page.getByTestId('vehicle-selected-drifter')).toHaveText('Selected');
    await expect(page.getByTestId('vehicle-select-drifter')).toHaveCount(0);
    await expect(page.getByTestId('vehicle-select-starter-gt')).toBeVisible();
    await expect(page.getByTestId('vehicle-select-starter-gt')).toHaveText('Select');
    await expect(page.getByTestId('vehicle-buy-drifter')).toHaveCount(0);
    await expect(page.getByTestId('vehicle-lock-drifter')).toHaveCount(0);
    await assertVehicleStats(page, 'drifter', levels, 0);

    // Select starter then Drift Fox again from Vehicle Selection.
    await page.getByTestId('vehicle-select-starter-gt').click();
    await expect(page.getByTestId('vehicle-current-selected')).toHaveText('Rookie GT');
    await expect(page.getByTestId('vehicle-card-starter-gt')).toHaveAttribute(
      'data-selected',
      'true',
    );
    await expect(page.getByTestId('vehicle-selected-starter-gt')).toHaveText('Selected');
    await expect(page.getByTestId('vehicle-select-drifter')).toBeVisible();
    snap = await readSnapshot(page);
    expect(snap.save.garage.selectedCar).toBe('starter-gt');
    await page.getByTestId('vehicle-select-drifter').click();
    await expect(page.getByTestId('vehicle-current-selected')).toHaveText('Drift Fox');
    snap = await readSnapshot(page);
    expect(snap.save.garage.selectedCar).toBe('drifter');

    // Vortex purchase refusal in Vehicle Selection.
    await expect(page.getByTestId('vehicle-buy-vortex')).toBeEnabled();
    await expect(page.getByTestId('vehicle-shortfall-vortex')).toHaveText('Need 1420 more coins');
    const beforeVehicleRefusal = await readSnapshot(page);
    await page.getByTestId('vehicle-buy-vortex').click();
    await expect(page.getByTestId('vehicle-message')).toHaveText(
      'Not enough coins — need 1420 more.',
    );
    await expect(page.locator('[data-testid="toast"][data-kind="error"]').last()).toContainText(
      'Not enough coins — need 1420 more.',
    );
    expect((await readSnapshot(page)).save).toEqual(beforeVehicleRefusal.save);
    await expect(page.getByTestId('vehicle-buy-vortex')).toBeVisible();
    await expect(page.getByTestId('vehicle-card-vortex')).toHaveAttribute('data-selected', 'false');

    // ---- Reload persistence ----
    const persisted = (await readSnapshot(page)).save;
    await page.reload();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await page.waitForFunction(() => !!window.__racingGame?.getSnapshot?.());
    await assertMainMenuReadouts(page, persisted);
    const reloaded = await readSnapshot(page);
    expect(reloaded.save.player.coins).toBe(80);
    expect(reloaded.save.garage.ownedCars).toEqual(['starter-gt', 'drifter']);
    expect(reloaded.save.garage.selectedCar).toBe('drifter');
    expect(reloaded.save.garage.upgrades['drifter']).toEqual(levels);

    await openGarage(page);
    await expect(page.getByTestId('garage-coins')).toHaveText('Coins: 80');
    // Focus resets to the selected vehicle on show.
    await expect(page.getByTestId('garage-car-drifter')).toHaveAttribute('data-focused', 'true');
    await expect(page.getByTestId('garage-vehicle-name')).toHaveText('Drift Fox');
    await expect(page.getByTestId('garage-selected-badge')).toHaveText('Selected Vehicle');
    await expect(page.getByTestId('garage-owner-drifter')).toHaveText('Selected');
    await expect(page.getByTestId('garage-owner-starter-gt')).toHaveText('Owned');
    await assertGarageStats(page, 'drifter', levels, 0);
    await assertUpgradeRow(page, 'drifter', 'engine', levels, { coins: 80 });
    await assertUpgradeRow(page, 'drifter', 'tires', levels, { coins: 80 });
    await backToMainFromGarage(page);
    await openVehicleSelection(page);
    await expect(page.getByTestId('vehicle-current-selected')).toHaveText('Drift Fox');
    await expect(page.getByTestId('vehicle-card-drifter')).toHaveAttribute('data-selected', 'true');
    await expect(page.getByTestId('vehicle-select-starter-gt')).toBeVisible();
    await assertVehicleStats(page, 'drifter', levels, 0);
    expect(errors).toEqual([]);
  });

  test('damage states, repair cost ceil(damage) × 2, insufficient refusal, clean restore and persistence', async ({
    page,
  }) => {
    test.setTimeout(120000);
    const errors = collectErrors(page);
    const seeded = createDefaultSave(config);
    seeded.player.coins = 100;
    seeded.garage.ownedCars = ['starter-gt', 'drifter', 'vortex'];
    seeded.garage.selectedCar = 'starter-gt';
    seeded.garage.upgrades = {
      'starter-gt': zeroLevels(),
      drifter: zeroLevels(),
      vortex: zeroLevels(),
    };
    seeded.garage.damage = { 'starter-gt': 34.4, drifter: 80, vortex: 50 };
    await bootWithOverrides(page, null, { seedSave: seeded });
    await openGarage(page);

    let snap = await readSnapshot(page);
    expect(snap.save.garage.damage).toEqual({ 'starter-gt': 34.4, drifter: 80, vortex: 50 });

    // Starter: 34.4 → 34% — Minor, cost ceil(34.4) * 2 = 70, affordable with 100 coins.
    await expect(page.getByTestId('garage-damage-value')).toHaveText('34% — Minor');
    await expect(page.getByTestId('garage-damage-value')).toHaveAttribute('data-value', '34');
    await expect(page.getByTestId('garage-damage-value')).toHaveAttribute('data-state', 'minor');
    await expect(page.getByTestId('garage-repair-cost')).toHaveText('Repair cost: 70 coins');
    await expect(page.getByTestId('garage-repair-cost')).toHaveAttribute('data-value', '70');
    await assertRepairBlock(page, 'starter-gt', snap.save);

    // Drifter: 80% — Critical, cost 160 > 100 coins → refusal leaves state unchanged.
    await page.getByTestId('garage-car-drifter').click();
    await expect(page.getByTestId('garage-damage-value')).toHaveText('80% — Critical');
    await expect(page.getByTestId('garage-damage-value')).toHaveAttribute('data-state', 'critical');
    await expect(page.getByTestId('garage-repair-cost')).toHaveText('Repair cost: 160 coins');
    await expect(page.getByTestId('garage-repair-cost')).toHaveAttribute('data-value', '160');
    await expect(page.getByTestId('garage-repair')).toBeEnabled();
    await expect(page.getByTestId('garage-repair-shortfall')).toHaveText('Need 60 more coins');
    await assertRepairBlock(page, 'drifter', snap.save);
    const beforeRepairRefusal = await readSnapshot(page);
    await page.getByTestId('garage-repair').click();
    await expect(page.getByTestId('garage-message')).toHaveText(
      'Not enough coins — need 60 more.',
    );
    await expect(page.locator('[data-testid="toast"][data-kind="error"]').last()).toContainText(
      'Not enough coins — need 60 more.',
    );
    expect((await readSnapshot(page)).save).toEqual(beforeRepairRefusal.save);
    await expect(page.getByTestId('garage-damage-value')).toHaveText('80% — Critical');
    await expect(page.getByTestId('garage-repair')).toBeEnabled();

    // Vortex: 50% — Heavy, cost 100 exactly affordable (no shortfall hint).
    await page.getByTestId('garage-car-vortex').click();
    await expect(page.getByTestId('garage-damage-value')).toHaveText('50% — Heavy');
    await expect(page.getByTestId('garage-damage-value')).toHaveAttribute('data-state', 'heavy');
    await expect(page.getByTestId('garage-repair-cost')).toHaveText('Repair cost: 100 coins');
    await expect(page.getByTestId('garage-repair-shortfall')).toBeHidden();
    await assertRepairBlock(page, 'vortex', snap.save);

    // Starter repair success: preview changes from damaged to clean and stays clean.
    await page.getByTestId('garage-car-starter-gt').click();
    const damagedPreview = await page
      .getByTestId('garage-preview')
      .evaluate((canvas) => canvas.toDataURL());
    await page.getByTestId('garage-repair').click();
    await expect(page.getByTestId('garage-message')).toHaveText(
      'Repaired Rookie GT for 70 coins.',
    );
    await expect(page.locator('[data-testid="toast"][data-kind="success"]').last()).toContainText(
      'Repaired Rookie GT for 70 coins.',
    );
    snap = await readSnapshot(page);
    expect(snap.save.player.coins).toBe(30);
    expect(snap.save.garage.damage['starter-gt']).toBe(0);
    await expect(page.getByTestId('garage-coins')).toHaveText('Coins: 30');
    await expect(page.getByTestId('garage-damage-value')).toHaveText('0% — Clean');
    await expect(page.getByTestId('garage-damage-value')).toHaveAttribute('data-value', '0');
    await expect(page.getByTestId('garage-damage-value')).toHaveAttribute('data-state', 'clean');
    await expect(page.getByTestId('garage-repair-cost')).toHaveText('No repairs needed');
    expect(await page.getByTestId('garage-repair-cost').getAttribute('data-value')).toBeNull();
    await expect(page.getByTestId('garage-repair')).toBeDisabled();
    await expect(page.getByTestId('garage-repair-reason')).toBeVisible();
    await expect(page.getByTestId('garage-repair-reason')).toHaveText('No repairs needed');
    await expect(page.getByTestId('garage-repair-shortfall')).toBeHidden();
    const cleanPreview = await page
      .getByTestId('garage-preview')
      .evaluate((canvas) => canvas.toDataURL());
    expect(cleanPreview).not.toBe(damagedPreview);
    // Redrawing after navigating away/back keeps the restored clean appearance.
    await page.getByTestId('garage-car-drifter').click();
    await page.getByTestId('garage-car-starter-gt').click();
    const redrawnPreview = await page
      .getByTestId('garage-preview')
      .evaluate((canvas) => canvas.toDataURL());
    expect(redrawnPreview).toBe(cleanPreview);
    await assertGarageStats(page, 'starter-gt', zeroLevels(), 0);

    // ---- Reload persistence ----
    await page.reload();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await page.waitForFunction(() => !!window.__racingGame?.getSnapshot?.());
    const reloaded = await readSnapshot(page);
    expect(reloaded.save.player.coins).toBe(30);
    expect(reloaded.save.garage.damage).toEqual({ 'starter-gt': 0, drifter: 80, vortex: 50 });
    await openGarage(page);
    await expect(page.getByTestId('garage-coins')).toHaveText('Coins: 30');
    await expect(page.getByTestId('garage-car-starter-gt')).toHaveAttribute('data-focused', 'true');
    await assertRepairBlock(page, 'starter-gt', reloaded.save);
    await page.getByTestId('garage-car-drifter').click();
    await expect(page.getByTestId('garage-damage-value')).toHaveText('80% — Critical');
    await expect(page.getByTestId('garage-repair-cost')).toHaveText('Repair cost: 160 coins');
    await expect(page.getByTestId('garage-repair-shortfall')).toHaveText('Need 130 more coins');
    expect(errors).toEqual([]);
  });

  test('Titan unlocks at Level 3, is automatically owned, selectable and persists', async ({
    page,
  }) => {
    test.setTimeout(120000);
    const errors = collectErrors(page);
    const seeded = createDefaultSave(config);
    seeded.player = { coins: 0, xp: 250, level: 3, totalRaces: 0, totalWins: 0 };
    seeded.garage.ownedCars = ['starter-gt'];
    seeded.garage.selectedCar = 'starter-gt';
    await bootWithOverrides(page, null, { seedSave: seeded });

    let snap = await readSnapshot(page);
    expect(snap.save.player.level).toBe(3);
    expect(snap.save.garage.ownedCars).toEqual(['starter-gt', 'titan']);
    expect(snap.save.garage.selectedCar).toBe('starter-gt');

    await openGarage(page);
    await assertGarageOwnerBadges(page, snap.save);
    await expect(page.getByTestId('garage-owner-titan')).toHaveText('Owned');

    // Focus Titan: owned, not selected → select button, no lock/buy text.
    await page.getByTestId('garage-car-titan').click();
    await expect(page.getByTestId('garage-vehicle-name')).toHaveText('Titan GT');
    await expect(page.getByTestId('garage-lock-titan')).toHaveCount(0);
    await expect(page.getByTestId('garage-buy-titan')).toHaveCount(0);
    await expect(page.getByTestId('garage-selected-badge')).toHaveCount(0);
    await expect(page.getByTestId('garage-select-titan')).toBeVisible();
    await expect(page.getByTestId('garage-select-titan')).toHaveText('Select Vehicle');
    await assertGarageStats(page, 'titan', null, 0);
    await expect(page.getByTestId('garage-stat-speed')).toHaveText('395 km/h');
    await expect(page.getByTestId('garage-stat-nitro')).toHaveText('3.8 s boost');

    await page.getByTestId('garage-select-titan').click();
    await expect(page.getByTestId('garage-selected-badge')).toHaveText('Selected Vehicle');
    await expect(page.getByTestId('garage-select-titan')).toHaveCount(0);
    await expect(page.getByTestId('garage-owner-titan')).toHaveText('Selected');
    await expect(page.getByTestId('garage-owner-starter-gt')).toHaveText('Owned');
    snap = await readSnapshot(page);
    expect(snap.save.garage.selectedCar).toBe('titan');

    // Vehicle Selection: Titan owned/selected with stock stats; starter selectable.
    await backToMainFromGarage(page);
    await openVehicleSelection(page);
    await expect(page.getByTestId('vehicle-current-selected')).toHaveText('Titan GT');
    await expect(page.getByTestId('vehicle-card-titan')).toHaveAttribute('data-selected', 'true');
    await expect(page.getByTestId('vehicle-selected-titan')).toHaveText('Selected');
    await expect(page.getByTestId('vehicle-lock-titan')).toHaveCount(0);
    await expect(page.getByTestId('vehicle-buy-titan')).toHaveCount(0);
    await expect(page.getByTestId('vehicle-select-titan')).toHaveCount(0);
    await expect(page.getByTestId('vehicle-select-starter-gt')).toBeVisible();
    await assertVehicleStats(page, 'titan', null, 0);

    // Reload persistence: still Level 3, owns and has selected Titan.
    await page.reload();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await page.waitForFunction(() => !!window.__racingGame?.getSnapshot?.());
    const reloaded = await readSnapshot(page);
    expect(reloaded.save.player.level).toBe(3);
    expect(reloaded.save.garage.ownedCars).toEqual(['starter-gt', 'titan']);
    expect(reloaded.save.garage.selectedCar).toBe('titan');
    await openVehicleSelection(page);
    await expect(page.getByTestId('vehicle-current-selected')).toHaveText('Titan GT');
    await expect(page.getByTestId('vehicle-card-titan')).toHaveAttribute('data-selected', 'true');
    await expect(page.getByTestId('vehicle-selected-titan')).toHaveText('Selected');
    await page.getByTestId('vehicle-back').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await openGarage(page);
    await expect(page.getByTestId('garage-car-titan')).toHaveAttribute('data-focused', 'true');
    await expect(page.getByTestId('garage-selected-badge')).toHaveText('Selected Vehicle');
    await expect(page.getByTestId('garage-owner-titan')).toHaveText('Selected');
    expect(errors).toEqual([]);
  });

  test('selected vehicle, upgrades and nitro/boost stats reach the race car on track', async ({
    page,
  }) => {
    test.setTimeout(150000);
    const errors = collectErrors(page);
    const seeded = createDefaultSave(config);
    seeded.garage.ownedCars = ['starter-gt', 'drifter'];
    seeded.garage.selectedCar = 'drifter';
    seeded.garage.upgrades = {
      'starter-gt': zeroLevels(),
      drifter: { ...ALL_MAX_LEVELS },
    };
    seeded.garage.damage = { 'starter-gt': 0, drifter: 0 };
    await bootWithOverrides(page, SOLO_CIRCUIT, { seedSave: seeded });

    await enableAutopilot(page);
    await launchSoloCircuit(page);
    await waitForRacing(page);
    const snap = await readSnapshot(page);
    const player = snap.race.vehicles.find((vehicle) => vehicle.isPlayer);
    expect(player).toBeTruthy();
    expect(player.vehicleId).toBe('drifter');
    expect(player.name).toBe('Drift Fox');
    expect(player.upgrades).toEqual(ALL_MAX_LEVELS);
    expect(player.damage).toBe(0);

    const def = config.vehicles.drifter;
    const expected = computeEffectiveStats(def, ALL_MAX_LEVELS, 0, config);
    const stock = computeEffectiveStats(def, zeroLevels(), 0, config);
    const multipliers = computeNitroMultipliers(expected, config);
    for (const key of ['maxSpeed', 'acceleration', 'braking', 'grip', 'turnRate', 'nitroCapacity', 'nitroPower']) {
      expect(player.effectiveStats[key]).toBeCloseTo(expected[key], 6);
      expect(player.effectiveStats[key]).toBeGreaterThan(stock[key]);
    }
    expect(player.nitro.capacity).toBeCloseTo(expected.nitroCapacity, 6);
    expect(player.nitro.capacity).toBeCloseTo(160, 6);
    expect(player.nitro.energy).toBeGreaterThan(0);
    expect(player.nitro.energy).toBeLessThanOrEqual(player.nitro.capacity);
    expect(player.nitro.accelMultiplier).toBeCloseTo(multipliers.accelMultiplier, 6);
    expect(player.nitro.maxSpeedMultiplier).toBeCloseTo(multipliers.maxSpeedMultiplier, 6);
    expect(player.nitro.accelMultiplier).toBeGreaterThan(
      computeNitroMultipliers(stock, config).accelMultiplier,
    );
    expect(player.nitro.maxSpeedMultiplier).toBeGreaterThan(
      computeNitroMultipliers(stock, config).maxSpeedMultiplier,
    );
    expect(errors).toEqual([]);
  });
});
