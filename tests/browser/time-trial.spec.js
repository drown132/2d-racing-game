import { test, expect } from '@playwright/test';
import config from '../../src/config/index.js';
import { createDefaultSave } from '../../src/systems/SaveManager.js';
import { TrackManager } from '../../src/tracks/TrackManager.js';

const TRACK = 'industrial-circuit';
const SAVE_KEY = 'top-down-racing.save';
const NO_NEXT_TRACK_REASON =
  'No next unlocked track — unlock another track or return to the menu.';

const ONE_LAP_TT = {
  gameplay: {
    timeTrial: { laps: 1 },
    countdown: { stepSeconds: 0.2, goDisplaySeconds: 0.2 },
  },
};
const THREE_LAP_TT = {
  gameplay: {
    timeTrial: { laps: 3 },
    countdown: { stepSeconds: 0.2, goDisplaySeconds: 0.2 },
  },
};

const HUD_REGIONS = {
  topLeft: { xMin: 0, xMax: 420, yMin: 0, yMax: 140 },
  topCenter: { xMin: 420, xMax: 860, yMin: 0, yMax: 140 },
  topRight: { xMin: 860, xMax: 1280, yMin: 0, yMax: 140 },
  bottomLeft: { xMin: 0, xMax: 460, yMin: 540, yMax: 720 },
  bottomRight: { xMin: 860, xMax: 1280, yMin: 540, yMax: 720 },
};

const ACHIEVEMENT_LABELS = {
  win: 'Race Winner',
  podium: 'Podium Finish',
  'clean-race': 'Clean Race',
  'new-track-record': 'New Track Record',
  'new-lap-record': 'New Personal Best Lap',
  'championship-complete': 'Championship Complete',
};

const trackManager = new TrackManager();
const industrial = trackManager.getBuiltTrack(TRACK);
const city = trackManager.getBuiltTrack('city-circuit');

function formatTimeMs(ms) {
  const total = Math.max(0, Math.round(Number(ms)));
  const minutes = Math.floor(total / 60000);
  const seconds = Math.floor((total % 60000) / 1000);
  const millis = total % 1000;
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasHudText(calls, pattern, region) {
  return calls.some(
    (call) =>
      call.canvasId === 'game-canvas' &&
      pattern.test(call.text) &&
      call.x >= region.xMin &&
      call.x <= region.xMax &&
      call.y >= region.yMin &&
      call.y <= region.yMax,
  );
}

async function installCanvasTextRecorder(page) {
  await page.addInitScript(() => {
    window.__hudDrawCalls = [];
    const proto = CanvasRenderingContext2D.prototype;
    const original = proto.fillText;
    proto.fillText = function patchedFillText(text, x, y, ...rest) {
      try {
        const calls = window.__hudDrawCalls;
        calls.push({
          text: String(text),
          x,
          y,
          font: this.font || '',
          align: this.textAlign || 'start',
          canvasId: (this.canvas && this.canvas.id) || '',
        });
        if (calls.length > 4000) calls.splice(0, 2000);
      } catch {
        /* diagnostic only */
      }
      return original.call(this, text, x, y, ...rest);
    };
  });
}

async function sampleHudTexts(page, waitMs = 140) {
  await page.evaluate(() => {
    if (Array.isArray(window.__hudDrawCalls)) window.__hudDrawCalls.length = 0;
  });
  await page.waitForTimeout(waitMs);
  return page.evaluate(() =>
    Array.isArray(window.__hudDrawCalls) ? window.__hudDrawCalls.slice() : [],
  );
}

async function bootWithOverrides(page, overrides = null, { seedSave = null } = {}) {
  await installCanvasTextRecorder(page);
  if (overrides) {
    await page.addInitScript((value) => {
      window.__RACE_TEST_OVERRIDES__ = value;
    }, overrides);
  }
  if (seedSave) {
    await page.addInitScript(
      ({ key, save }) => {
        window.localStorage.setItem(key, JSON.stringify(save));
      },
      { key: SAVE_KEY, save: seedSave },
    );
  }
  await page.goto('/?e2e=1');
  await expect(page.getByTestId('screen-main-menu')).toBeVisible();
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

async function openTimeTrialTrackSelection(page) {
  await page.getByTestId('main-time-trial').click();
  await expect(page.getByTestId('screen-track-selection')).toBeVisible();
  await expect(page.getByTestId('screen-track-selection')).toContainText(
    'Select Track — Time Trial',
  );
}

async function launchTimeTrial(page, { trackId = TRACK, expectCountdown = true } = {}) {
  if (trackId !== TRACK) {
    await page.getByTestId(`track-card-${trackId}`).click();
  }
  await expect(page.getByTestId(`track-card-${trackId}`)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('track-start')).toHaveText('Start Time Trial');
  await expect(page.getByTestId('track-start')).toBeEnabled();
  await page.getByTestId('track-start').click();
  await expect(page.getByTestId('screen-track-selection')).toBeHidden();
  await expect(page.getByTestId('game-view')).toBeVisible();
  const countdownSnap = await page.waitForFunction(
    () => {
      const snapshot = window.__racingGame?.getSnapshot?.();
      return snapshot?.state === 'COUNTDOWN' && snapshot?.race ? snapshot : null;
    },
    null,
    { timeout: 8000 },
  ).then((handle) => handle.jsonValue());
  if (expectCountdown) {
    expect(countdownSnap.state).toBe('COUNTDOWN');
    expect(countdownSnap.race.elapsedMs).toBe(0);
  }
  return countdownSnap;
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

function expectedQualifying(lapTimesMs, baselineMs = null) {
  let effective = baselineMs;
  const qualifying = [];
  lapTimesMs.forEach((lapTimeMs, index) => {
    if (effective === null || lapTimeMs < effective) {
      effective = lapTimeMs;
      qualifying.push({ lapNumber: index + 1, lapTimeMs });
    }
  });
  return qualifying;
}

function expectedTtRewards({ raceId, trackId, lapTimesMs, baselineMs = null, firstCompletion }) {
  const qualifying = expectedQualifying(lapTimesMs, baselineMs);
  const coins = [];
  const xp = [];
  if (firstCompletion) {
    coins.push({
      category: 'time-trial',
      amount: config.economy.timeTrialRewards.firstCoins,
      refId: `tt-first:${trackId}`,
    });
    xp.push({
      category: 'time-trial-first',
      amount: config.economy.timeTrialRewards.firstXp,
      refId: `tt-first:${trackId}:xp`,
    });
  }
  xp.push({
    category: 'time-trial-completion',
    amount: config.economy.timeTrialRewards.completionXp,
    refId: `tt-complete:${raceId}:xp`,
  });
  for (const lap of qualifying) {
    const lapId = `${raceId}:L${lap.lapNumber}`;
    coins.push({
      category: 'time-trial-best',
      amount: config.economy.timeTrialRewards.bestLapCoins,
      refId: `tt-best:${trackId}:${lapId}`,
    });
    xp.push({
      category: 'time-trial-best',
      amount: config.economy.timeTrialRewards.bestLapXp,
      refId: `tt-best:${trackId}:${lapId}:xp`,
    });
  }
  return { qualifying, coins, xp };
}

async function readRows(page, testIdPrefix) {
  return page.locator(`[data-testid^="${testIdPrefix}"]`).evaluateAll((rows) =>
    rows.map((row) => ({
      testId: row.dataset.testid || row.getAttribute('data-testid'),
      category: row.dataset.category,
      amount: row.dataset.amount,
      ms: row.dataset.ms,
      best: row.dataset.best,
      achievement: row.dataset.achievement,
      text: row.textContent,
    })),
  );
}

async function assertLapRows(page, lapTimesMs) {
  const rows = await readRows(page, 'results-lap-');
  expect(rows).toHaveLength(lapTimesMs.length);
  const bestLapMs = Math.min(...lapTimesMs);
  let bestSeen = false;
  rows.forEach((row, index) => {
    expect(row.testId).toBe(`results-lap-${index + 1}`);
    expect(row.ms).toBe(String(lapTimesMs[index]));
    expect(row.text).toContain(`Lap ${index + 1}`);
    expect(row.text).toContain(formatTimeMs(lapTimesMs[index]));
    if (!bestSeen && lapTimesMs[index] === bestLapMs) {
      bestSeen = true;
      expect(row.best).toBe('true');
    } else {
      expect(row.best).toBeUndefined();
    }
  });
  await expect(page.locator('[data-testid^="results-lap-"][data-best="true"]')).toHaveCount(1);
  await expect(page.locator('[data-testid^="results-lap-"][data-best="true"]')).toHaveAttribute(
    'data-ms',
    String(bestLapMs),
  );
}

async function assertRewardRows(page, { coins, xp }) {
  const coinRows = await readRows(page, 'results-coin-row-');
  const xpRows = await readRows(page, 'results-xp-row-');
  expect(coinRows.map((row) => ({ category: row.category, amount: row.amount }))).toEqual(
    coins.map((entry) => ({ category: entry.category, amount: String(entry.amount) })),
  );
  expect(xpRows.map((row) => ({ category: row.category, amount: row.amount }))).toEqual(
    xp.map((entry) => ({ category: entry.category, amount: String(entry.amount) })),
  );
  const totalCoins = coins.reduce((sum, entry) => sum + entry.amount, 0);
  const totalXp = xp.reduce((sum, entry) => sum + entry.amount, 0);
  await expect(page.getByTestId('results-coins-total')).toHaveText(String(totalCoins));
  await expect(page.getByTestId('results-coins-total')).toHaveAttribute(
    'data-value',
    String(totalCoins),
  );
  await expect(page.getByTestId('results-xp-total')).toHaveText(String(totalXp));
  await expect(page.getByTestId('results-xp-total')).toHaveAttribute(
    'data-value',
    String(totalXp),
  );
}

test.describe('US3 solo Time Trial, records, rewards and persistence', () => {
  test('solo 3-lap run from main-time-trial shows lap HUD, lap history, new record, rewards and persists', async ({
    page,
  }) => {
    test.setTimeout(120000);
    await bootWithOverrides(page, THREE_LAP_TT);

    await expect(page.getByTestId('main-time-trial')).toBeVisible();
    await openTimeTrialTrackSelection(page);
    await expect(page.getByTestId('track-mode-note')).toHaveText(
      'Solo timed run — difficulty does not apply',
    );
    await expect(page.getByTestId('track-difficulty-easy')).toHaveCount(0);
    await expect(page.getByTestId('track-difficulty-normal')).toHaveCount(0);
    await expect(page.getByTestId('track-difficulty-hard')).toHaveCount(0);
    await expect(page.getByTestId('track-best-industrial-circuit')).toHaveText('No record yet');
    await expect(page.getByTestId('track-card-industrial-circuit')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await enableAutopilot(page);

    const countdownSnap = await launchTimeTrial(page);
    const countdownRaceId = countdownSnap.race.raceId;
    // The countdown snapshot may already have transitioned to RACING on a very
    // fast machine, but the race setup must still be solo and scored.
    expect(countdownSnap.race.mode).toBe('time-trial');
    expect(countdownSnap.race.trackId).toBe(TRACK);
    expect(countdownSnap.race.laps).toBe(3);
    expect(countdownSnap.race.aiCount).toBe(0);
    expect(countdownSnap.race.scored).toBe(true);
    expect(countdownSnap.race.vehicles).toHaveLength(1);
    const startPlayer = countdownSnap.race.vehicles[0];
    expect(startPlayer.isPlayer).toBe(true);
    expect(startPlayer.isAI).toBe(false);
    const gridSlot = industrial.gridSlots[0];
    expect(startPlayer.x).toBeCloseTo(gridSlot.x, 3);
    expect(startPlayer.y).toBeCloseTo(gridSlot.y, 3);
    if (countdownSnap.state === 'COUNTDOWN') {
      expect(countdownSnap.race.elapsedMs).toBe(0);
      expect(startPlayer.speed).toBe(0);
      expect(countdownSnap.race.status).toBe('countdown');
    }

    const early = await waitForRacing(page);
    expect(early.race.raceId).toBe(countdownRaceId);
    expect(early.race.vehicles).toHaveLength(1);
    expect(early.race.vehicles.some((vehicle) => vehicle.isAI)).toBe(false);
    expect(early.race.elapsedMs).toBeGreaterThan(0);

    // HUD before the first lap completes: SOLO, timer, current lap, empty best/last.
    const hudEarly = await sampleHudTexts(page);
    expect(hasHudText(hudEarly, /^SOLO$/, HUD_REGIONS.topLeft)).toBe(true);
    expect(hasHudText(hudEarly, /^POS /, HUD_REGIONS.topLeft)).toBe(false);
    expect(hasHudText(hudEarly, /^TIME \d{2}:\d{2}\.\d{2}$/, HUD_REGIONS.topCenter)).toBe(true);
    expect(hasHudText(hudEarly, /^LAP \d+:\d{2}\.\d{3}$/, HUD_REGIONS.topCenter)).toBe(true);
    expect(hasHudText(hudEarly, /^BEST —\s+LAST —$/, HUD_REGIONS.topCenter)).toBe(true);
    expect(hasHudText(hudEarly, /^LAP 1\/3$/, HUD_REGIONS.topRight)).toBe(true);
    expect(hasHudText(hudEarly, /^COINS 0\s+·\s+LV 1$/, HUD_REGIONS.topRight)).toBe(true);
    expect(hasHudText(hudEarly, /^NITRO$/, HUD_REGIONS.bottomLeft)).toBe(true);
    expect(hasHudText(hudEarly, /^\d+ KM\/H$/, HUD_REGIONS.bottomRight)).toBe(true);

    // Wait for the first validated lap: HUD updates best/last/lap counter and
    // emits the qualifying personal-best notification without mutating coins.
    await page.waitForFunction(
      () => {
        const snapshot = window.__racingGame.getSnapshot();
        return (
          snapshot.state === 'RACING' &&
          snapshot.race?.vehicles?.[0]?.lapsCompleted >= 1
        );
      },
      null,
      { timeout: 45000 },
    );
    const afterLap1 = await readSnapshot(page);
    const lap1Ms = afterLap1.race.vehicles[0].lapTimesMs[0];
    expect(Number.isInteger(lap1Ms)).toBe(true);
    expect(lap1Ms).toBeGreaterThan(0);
    expect(afterLap1.race.notifications).toEqual(['NEW BEST LAP +25']);
    expect(afterLap1.save.player.coins).toBe(0);
    expect(afterLap1.save.player.xp).toBe(0);

    const hudLap1 = await sampleHudTexts(page);
    expect(hasHudText(hudLap1, /^SOLO$/, HUD_REGIONS.topLeft)).toBe(true);
    expect(hasHudText(hudLap1, /^LAP 2\/3$/, HUD_REGIONS.topRight)).toBe(true);
    expect(
      hasHudText(
        hudLap1,
        new RegExp(
          `^BEST ${escapeRegExp(formatTimeMs(lap1Ms))}\\s+LAST ${escapeRegExp(formatTimeMs(lap1Ms))}$`,
        ),
        HUD_REGIONS.topCenter,
      ),
    ).toBe(true);
    expect(
      hasHudText(hudLap1, /^LAP \d+:\d{2}\.\d{3}$/, HUD_REGIONS.topCenter),
    ).toBe(true);
    expect(hasHudText(hudLap1, /^NEW BEST LAP \+25$/, HUD_REGIONS.topRight)).toBe(true);

    const finished = await waitForResults(page);
    const result = finished.lastResult;
    const save = finished.save;
    expect(result.raceId).toBe(countdownRaceId);
    expect(result.mode).toBe('time-trial');
    expect(result.trackId).toBe(TRACK);
    expect(result.laps).toBe(3);
    expect(result.scored).toBe(true);
    expect(result.isUnscoredRetry).toBe(false);
    expect(result.championship).toBeNull();
    expect(result.difficulty).toBe('normal');

    const lapTimes = result.player.lapTimesMs;
    expect(lapTimes).toHaveLength(3);
    lapTimes.forEach((lap) => {
      expect(Number.isInteger(lap)).toBe(true);
      expect(lap).toBeGreaterThan(0);
    });
    const bestLapMs = Math.min(...lapTimes);
    expect(result.player.position).toBeNull();
    expect(result.player.bestLapMs).toBe(bestLapMs);
    expect(result.player.totalTimeMs).toBe(lapTimes.reduce((sum, lap) => sum + lap, 0));
    expect(result.player.damageAtEnd).toBe(0);
    expect(result.player.vehicleId).toBe('starter-gt');
    expect(result.standings).toEqual([
      {
        competitorId: 'player',
        name: 'Rookie GT',
        vehicleId: 'starter-gt',
        position: 1,
        lapsCompleted: 3,
        totalTimeMs: result.player.totalTimeMs,
        isPlayer: true,
      },
    ]);

    const expected = expectedTtRewards({
      raceId: result.raceId,
      trackId: TRACK,
      lapTimesMs: lapTimes,
      baselineMs: null,
      firstCompletion: true,
    });
    expect(expected.qualifying.length).toBeGreaterThanOrEqual(1);
    expect(expected.qualifying[0].lapNumber).toBe(1);
    const totalCoins = expected.coins.reduce((sum, entry) => sum + entry.amount, 0);
    const totalXp = expected.xp.reduce((sum, entry) => sum + entry.amount, 0);
    expect(totalCoins).toBe(50 + 25 * expected.qualifying.length);
    expect(totalXp).toBe(50 + 10 * expected.qualifying.length);

    expect(result.rewards).toEqual({
      coins: expected.coins,
      xp: expected.xp,
      totalCoins,
      totalXp,
    });
    expect(result.levelUps).toEqual([]);
    expect(result.unlocks).toEqual({ tracks: [], vehicles: [] });
    expect(result.achievements).toEqual(['clean-race', 'new-track-record', 'new-lap-record']);
    expect(result.newRecords).toEqual([
      { trackId: TRACK, previousBestMs: null, newBestMs: bestLapMs },
    ]);
    expect(result.nextRace).toEqual({
      available: false,
      mode: 'time-trial',
      trackId: null,
      difficulty: null,
      label: 'Next Race',
      reason: NO_NEXT_TRACK_REASON,
    });
    expect(finished.race.notifications).toEqual(
      Array(expected.qualifying.length).fill('NEW BEST LAP +25'),
    );

    // ---- Results screen ----
    await expect(page.getByTestId('results-title')).toHaveText('Time Trial Complete');
    await expect(page.getByTestId('results-subtitle')).toHaveText(
      'Industrial Circuit · Time Trial · 3 laps',
    );
    await expect(page.getByTestId('results-unscored-notice')).toHaveCount(0);
    await expect(page.getByTestId('results-position')).toHaveText('Solo');
    expect(await page.getByTestId('results-position').getAttribute('data-value')).toBeNull();
    await expect(page.getByTestId('results-total-time')).toHaveAttribute(
      'data-ms',
      String(result.player.totalTimeMs),
    );
    await expect(page.getByTestId('results-total-time')).toHaveText(
      formatTimeMs(result.player.totalTimeMs),
    );
    await expect(page.getByTestId('results-best-lap')).toHaveAttribute(
      'data-ms',
      String(bestLapMs),
    );
    await expect(page.getByTestId('results-best-lap')).toHaveText(formatTimeMs(bestLapMs));
    await assertLapRows(page, lapTimes);

    await expect(page.getByTestId('results-new-record')).toBeVisible();
    await expect(page.getByTestId('results-new-record')).toHaveAttribute(
      'data-ms',
      String(bestLapMs),
    );
    await expect(page.getByTestId('results-new-record')).toHaveText(
      `New track record — ${formatTimeMs(bestLapMs)}`,
    );

    const achievementRows = await page
      .locator('[data-testid="results-achievements"] li')
      .evaluateAll((items) =>
        items.map((item) => ({
          token: item.dataset.achievement || null,
          text: item.textContent,
        })),
      );
    expect(achievementRows).toEqual(
      result.achievements.map((token) => ({
        token,
        text: ACHIEVEMENT_LABELS[token],
      })),
    );

    await assertRewardRows(page, { coins: expected.coins, xp: expected.xp });
    const coinRows = await readRows(page, 'results-coin-row-');
    expect(coinRows[0].text).toContain('Time Trial First Clear');
    for (const row of coinRows.slice(1)) {
      expect(row.text).toContain('Time Trial Best Lap');
    }
    const xpRows = await readRows(page, 'results-xp-row-');
    expect(xpRows[0].text).toContain('Time Trial First Clear');
    expect(xpRows[1].text).toContain('Time Trial Completion');
    for (const row of xpRows.slice(2)) {
      expect(row.text).toContain('Time Trial Best Lap');
    }
    await expect(page.getByTestId('results-coins-balance')).toHaveAttribute(
      'data-value',
      String(totalCoins),
    );
    await expect(page.getByTestId('results-coins-balance')).toHaveText(
      `Balance: ${totalCoins} coins`,
    );
    await expect(page.getByTestId('results-level-up')).toHaveCount(0);

    await expect(page.getByTestId('results-retry')).toBeVisible();
    await expect(page.getByTestId('results-retry')).toHaveText('Retry');
    await expect(page.getByTestId('results-next-race')).toBeVisible();
    await expect(page.getByTestId('results-next-race')).toBeDisabled();
    await expect(page.getByTestId('results-next-race')).toHaveText('Next Race');
    await expect(page.getByTestId('results-next-reason')).toBeVisible();
    await expect(page.getByTestId('results-next-reason')).toHaveText(NO_NEXT_TRACK_REASON);
    await expect(page.getByTestId('results-menu')).toHaveText('Return to Menu');

    // ---- Saved state ----
    expect(save.player).toEqual({
      coins: totalCoins,
      xp: totalXp,
      level: 1,
      totalRaces: 1,
      totalWins: 0,
    });
    expect(save.records.bestLaps[TRACK]).toMatchObject({
      timeMs: bestLapMs,
      vehicleId: 'starter-gt',
      mode: 'time-trial',
    });
    expect(Number.isInteger(save.records.bestLaps[TRACK].achievedAt)).toBe(true);
    expect(save.records.bestLaps[TRACK].achievedAt).toBeGreaterThanOrEqual(0);
    const expectedClaimed = [
      ...expected.coins.map((entry) => entry.refId),
      ...expected.xp.map((entry) => entry.refId),
    ];
    expect(save.claimedRewards).toEqual(expectedClaimed);
    expect(save.transactions).toHaveLength(expected.coins.length);
    let runningBalance = 0;
    save.transactions.forEach((tx, index) => {
      const entry = expected.coins[index];
      runningBalance += entry.amount;
      expect(tx).toMatchObject({
        type: 'award',
        amount: entry.amount,
        category: entry.category,
        refId: entry.refId,
        balanceAfter: runningBalance,
      });
      expect(Number.isInteger(tx.timestamp)).toBe(true);
    });
    expect(save.tracks.unlocked).toEqual([TRACK]);

    const storedRaw = await page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY);
    expect(storedRaw).toBeTruthy();
    const stored = JSON.parse(storedRaw);
    expect(stored.player.coins).toBe(totalCoins);
    expect(stored.player.xp).toBe(totalXp);
    expect(stored.records.bestLaps[TRACK].timeMs).toBe(bestLapMs);

    // ---- Exactly-once behavior on waiting and resizing ----
    await page.waitForTimeout(500);
    const afterWait = await readSnapshot(page);
    expect(afterWait.save).toEqual(save);
    expect(afterWait.lastResult.rewards).toEqual(result.rewards);
    await page.setViewportSize({ width: 1024, height: 700 });
    await page.waitForTimeout(250);
    const afterResize = await readSnapshot(page);
    expect(afterResize.save).toEqual(save);
    expect(afterResize.lastResult.raceId).toBe(result.raceId);
    expect(afterResize.save.claimedRewards).toEqual(expectedClaimed);
    expect(afterResize.save.transactions).toHaveLength(expected.coins.length);
    await expect(page.getByTestId('results-coins-total')).toHaveAttribute(
      'data-value',
      String(totalCoins),
    );
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForTimeout(200);
    expect((await readSnapshot(page)).save).toEqual(save);

    // ---- Reload persistence and Track Selection record display ----
    await page.reload();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    const reloaded = await readSnapshot(page);
    expect(reloaded.state).toBe('MAIN_MENU');
    expect(reloaded.race).toBeNull();
    expect(reloaded.save.player).toEqual(save.player);
    expect(reloaded.save.records.bestLaps[TRACK].timeMs).toBe(bestLapMs);
    expect(reloaded.save.claimedRewards).toEqual(expectedClaimed);
    await expect(page.getByTestId('main-coins')).toHaveText(`Coins: ${totalCoins}`);
    await expect(page.getByTestId('main-coins')).toHaveAttribute('data-value', String(totalCoins));
    await expect(page.getByTestId('main-level')).toHaveText('Level 1');
    await expect(page.getByTestId('main-xp')).toHaveAttribute('data-value', String(totalXp));

    await openTimeTrialTrackSelection(page);
    await expect(page.getByTestId('track-best-industrial-circuit')).toHaveText(
      formatTimeMs(bestLapMs),
    );
    await expect(page.getByTestId('track-best-industrial-circuit')).toHaveAttribute(
      'data-ms',
      String(bestLapMs),
    );
    await expect(page.getByTestId('track-best-city-circuit')).toHaveText('No record yet');
    await expect(page.getByTestId('track-card-industrial-circuit')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('track-start')).toBeEnabled();
  });

  test('Retry starts a new scored attempt and a repeat run without beating the record earns only completion XP', async ({
    page,
  }) => {
    test.setTimeout(120000);
    await bootWithOverrides(page, ONE_LAP_TT);
    await enableAutopilot(page);

    // Play -> Mode Selection -> Time Trial card -> Track Selection.
    await page.getByTestId('main-play').click();
    await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
    await expect(page.getByTestId('mode-time-trial-card')).toContainText(
      'Time Trial — 1 solo timed laps; set track records and earn rewards',
    );
    await page.getByTestId('mode-time-trial-select').click();
    await expect(page.getByTestId('screen-track-selection')).toBeVisible();
    await expect(page.getByTestId('screen-track-selection')).toContainText(
      'Select Track — Time Trial',
    );
    await expect(page.getByTestId('track-best-industrial-circuit')).toHaveText('No record yet');

    const countdownSnap = await launchTimeTrial(page);
    const firstCountdownRaceId = countdownSnap.race.raceId;
    expect(countdownSnap.race.laps).toBe(1);
    expect(countdownSnap.race.aiCount).toBe(0);
    expect(countdownSnap.race.mode).toBe('time-trial');

    const firstFinished = await waitForResults(page);
    const first = firstFinished.lastResult;
    expect(first.raceId).toBe(firstCountdownRaceId);
    expect(first.laps).toBe(1);
    const lapTime = first.player.lapTimesMs[0];
    expect(first.player.lapTimesMs).toEqual([lapTime]);
    expect(first.player.bestLapMs).toBe(lapTime);
    expect(first.achievements).toEqual(['clean-race', 'new-track-record', 'new-lap-record']);
    expect(first.rewards.coins).toEqual([
      { category: 'time-trial', amount: 50, refId: `tt-first:${TRACK}` },
      {
        category: 'time-trial-best',
        amount: 25,
        refId: `tt-best:${TRACK}:${first.raceId}:L1`,
      },
    ]);
    expect(first.rewards.xp).toEqual([
      { category: 'time-trial-first', amount: 35, refId: `tt-first:${TRACK}:xp` },
      {
        category: 'time-trial-completion',
        amount: 15,
        refId: `tt-complete:${first.raceId}:xp`,
      },
      {
        category: 'time-trial-best',
        amount: 10,
        refId: `tt-best:${TRACK}:${first.raceId}:L1:xp`,
      },
    ]);
    expect(first.rewards.totalCoins).toBe(75);
    expect(first.rewards.totalXp).toBe(60);
    expect(first.newRecords).toEqual([
      { trackId: TRACK, previousBestMs: null, newBestMs: lapTime },
    ]);
    expect(firstFinished.save.player).toEqual({
      coins: 75,
      xp: 60,
      level: 1,
      totalRaces: 1,
      totalWins: 0,
    });
    expect(firstFinished.save.records.bestLaps[TRACK].timeMs).toBe(lapTime);
    const firstClaimed = [...firstFinished.save.claimedRewards];
    expect(firstClaimed).toHaveLength(5);

    await expect(page.getByTestId('results-title')).toHaveText('Time Trial Complete');
    await expect(page.getByTestId('results-subtitle')).toHaveText(
      'Industrial Circuit · Time Trial · 1 lap',
    );
    await expect(page.getByTestId('results-new-record')).toBeVisible();
    await expect(page.getByTestId('results-new-record')).toHaveText(
      `New track record — ${formatTimeMs(lapTime)}`,
    );
    await assertLapRows(page, [lapTime]);
    await assertRewardRows(page, { coins: first.rewards.coins, xp: first.rewards.xp });
    await expect(page.getByTestId('results-coins-balance')).toHaveText('Balance: 75 coins');

    // ---- Retry: new scored attempt with a new raceId ----
    await page.getByTestId('results-retry').click();
    await expect(page.getByTestId('screen-results')).toBeHidden();
    await expect(page.getByTestId('game-view')).toBeVisible();
    const retryStart = await page
      .waitForFunction(
        (previousId) => {
          const snapshot = window.__racingGame.getSnapshot();
          if (
            snapshot.state === 'COUNTDOWN' &&
            snapshot.race &&
            snapshot.race.raceId !== previousId
          ) {
            return snapshot;
          }
          return null;
        },
        first.raceId,
        { timeout: 8000 },
      )
      .then((handle) => handle.jsonValue());
    expect(retryStart.race.raceId).not.toBe(first.raceId);
    expect(retryStart.race.mode).toBe('time-trial');
    expect(retryStart.race.trackId).toBe(TRACK);
    expect(retryStart.race.laps).toBe(1);
    expect(retryStart.race.aiCount).toBe(0);
    expect(retryStart.race.scored).toBe(true);
    expect(retryStart.race.isUnscoredRetry).toBe(false);
    expect(retryStart.race.vehicles).toHaveLength(1);
    expect(retryStart.race.vehicles[0].isPlayer).toBe(true);
    expect(retryStart.race.vehicles[0].x).toBeCloseTo(industrial.gridSlots[0].x, 3);
    expect(retryStart.race.vehicles[0].y).toBeCloseTo(industrial.gridSlots[0].y, 3);
    if (retryStart.state === 'COUNTDOWN') {
      expect(retryStart.race.elapsedMs).toBe(0);
    }
    expect(retryStart.autopilot).toBe(true);
    // Nothing is settled or re-awarded when the retry starts.
    expect(retryStart.save.player.coins).toBe(75);
    expect(retryStart.save.player.xp).toBe(60);
    expect(retryStart.save.player.totalRaces).toBe(1);
    expect(retryStart.save.claimedRewards).toEqual(firstClaimed);

    const secondFinished = await waitForResults(page);
    const second = secondFinished.lastResult;
    expect(second.raceId).toBe(retryStart.race.raceId);
    expect(second.raceId).not.toBe(first.raceId);
    expect(second.mode).toBe('time-trial');
    expect(second.trackId).toBe(TRACK);
    expect(second.laps).toBe(1);
    expect(second.player.lapTimesMs).toEqual([lapTime]);
    expect(second.rewards).toEqual({
      coins: [],
      xp: [
        {
          category: 'time-trial-completion',
          amount: 15,
          refId: `tt-complete:${second.raceId}:xp`,
        },
      ],
      totalCoins: 0,
      totalXp: 15,
    });
    expect(second.achievements).toEqual(['clean-race']);
    expect(second.newRecords).toEqual([]);
    expect(second.levelUps).toEqual([]);
    expect(second.unlocks).toEqual({ tracks: [], vehicles: [] });

    // Results reflect the zero-coin, completion-XP-only repeat.
    await expect(page.getByTestId('results-title')).toHaveText('Time Trial Complete');
    await expect(page.getByTestId('results-coins-total')).toHaveText('0');
    await expect(page.getByTestId('results-coins-total')).toHaveAttribute('data-value', '0');
    await expect(page.getByTestId('results-coins-breakdown')).toContainText('None');
    await expect(page.locator('[data-testid^="results-coin-row-"]')).toHaveCount(0);
    await expect(page.getByTestId('results-coins-balance')).toHaveAttribute('data-value', '75');
    await expect(page.getByTestId('results-coins-balance')).toHaveText('Balance: 75 coins');
    await expect(page.getByTestId('results-xp-total')).toHaveText('15');
    await expect(page.getByTestId('results-xp-total')).toHaveAttribute('data-value', '15');
    const repeatXpRows = await readRows(page, 'results-xp-row-');
    expect(repeatXpRows).toHaveLength(1);
    expect(repeatXpRows[0]).toMatchObject({
      testId: 'results-xp-row-0',
      category: 'time-trial-completion',
      amount: '15',
    });
    expect(repeatXpRows[0].text).toContain('Time Trial Completion');
    await expect(page.getByTestId('results-new-record')).toHaveCount(0);
    await assertLapRows(page, [lapTime]);
    const repeatAchievements = await page
      .locator('[data-testid="results-achievements"] li')
      .evaluateAll((items) =>
        items.map((item) => ({ token: item.dataset.achievement || null, text: item.textContent })),
      );
    expect(repeatAchievements).toEqual([{ token: 'clean-race', text: 'Clean Race' }]);

    const saveAfterRetry = secondFinished.save;
    expect(saveAfterRetry.player).toEqual({
      coins: 75,
      xp: 75,
      level: 1,
      totalRaces: 2,
      totalWins: 0,
    });
    expect(saveAfterRetry.records.bestLaps[TRACK].timeMs).toBe(lapTime);
    const expectedClaimed = [...firstClaimed, `tt-complete:${second.raceId}:xp`];
    expect(saveAfterRetry.claimedRewards).toEqual(expectedClaimed);
    expect(
      saveAfterRetry.transactions.map((tx) => [
        tx.category,
        tx.amount,
        tx.balanceAfter,
        tx.refId,
      ]),
    ).toEqual([
      ['time-trial', 50, 50, `tt-first:${TRACK}`],
      ['time-trial-best', 25, 75, `tt-best:${TRACK}:${first.raceId}:L1`],
    ]);

    // Waiting and refreshing the Results screen cannot duplicate the award.
    await page.waitForTimeout(400);
    await page.setViewportSize({ width: 1100, height: 700 });
    await page.waitForTimeout(200);
    const afterRefresh = await readSnapshot(page);
    expect(afterRefresh.save).toEqual(saveAfterRetry);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForTimeout(150);
    expect((await readSnapshot(page)).save).toEqual(saveAfterRetry);

    await page.getByTestId('results-menu').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await expect(page.getByTestId('main-coins')).toHaveText('Coins: 75');
    await expect(page.getByTestId('main-level')).toHaveText('Level 1');
    await expect(page.getByTestId('main-xp')).toHaveAttribute('data-value', '75');
    const menuSnap = await readSnapshot(page);
    expect(menuSnap.state).toBe('MAIN_MENU');
    expect(menuSnap.save.player.coins).toBe(75);
    expect(menuSnap.save.player.xp).toBe(75);
  });

  test('beating a stored record pays only qualifying laps and Next Race continues Time Trial on the next unlocked track', async ({
    page,
  }) => {
    test.setTimeout(120000);
    const seeded = createDefaultSave(config);
    seeded.player.coins = 10;
    seeded.tracks.unlocked = [TRACK, 'city-circuit'];
    seeded.records.bestLaps[TRACK] = {
      timeMs: 60000,
      vehicleId: 'starter-gt',
      mode: 'circuit',
      achievedAt: 1700000000000,
    };
    await bootWithOverrides(page, ONE_LAP_TT, { seedSave: seeded });
    await expect(page.getByTestId('main-coins')).toHaveText('Coins: 10');
    await enableAutopilot(page);

    await openTimeTrialTrackSelection(page);
    await expect(page.getByTestId('track-best-industrial-circuit')).toHaveText('1:00.000');
    await expect(page.getByTestId('track-best-industrial-circuit')).toHaveAttribute(
      'data-ms',
      '60000',
    );
    await expect(page.getByTestId('track-best-city-circuit')).toHaveText('No record yet');
    await expect(page.getByTestId('track-unlocked-city-circuit')).toBeVisible();
    await expect(page.getByTestId('track-lock-city-circuit')).toBeHidden();

    const countdownSnap = await launchTimeTrial(page);
    expect(countdownSnap.race.mode).toBe('time-trial');
    expect(countdownSnap.race.laps).toBe(1);
    expect(countdownSnap.race.aiCount).toBe(0);

    const finished = await waitForResults(page);
    const result = finished.lastResult;
    const lapTime = result.player.lapTimesMs[0];
    expect(lapTime).toBeLessThan(60000);
    expect(result.player.lapTimesMs).toEqual([lapTime]);
    expect(result.achievements).toEqual(['clean-race', 'new-track-record', 'new-lap-record']);
    expect(result.rewards.coins).toEqual([
      {
        category: 'time-trial-best',
        amount: 25,
        refId: `tt-best:${TRACK}:${result.raceId}:L1`,
      },
    ]);
    expect(result.rewards.xp).toEqual([
      {
        category: 'time-trial-completion',
        amount: 15,
        refId: `tt-complete:${result.raceId}:xp`,
      },
      {
        category: 'time-trial-best',
        amount: 10,
        refId: `tt-best:${TRACK}:${result.raceId}:L1:xp`,
      },
    ]);
    expect(result.rewards.totalCoins).toBe(25);
    expect(result.rewards.totalXp).toBe(25);
    expect(result.levelUps).toEqual([]);
    expect(result.newRecords).toEqual([
      { trackId: TRACK, previousBestMs: 60000, newBestMs: lapTime },
    ]);
    expect(result.nextRace).toEqual({
      available: true,
      mode: 'time-trial',
      trackId: 'city-circuit',
      difficulty: null,
      label: 'Next Race',
      reason: null,
    });

    await expect(page.getByTestId('results-title')).toHaveText('Time Trial Complete');
    await expect(page.getByTestId('results-new-record')).toBeVisible();
    await expect(page.getByTestId('results-new-record')).toHaveText(
      `New track record — ${formatTimeMs(lapTime)}`,
    );
    await expect(page.getByTestId('results-new-record')).toHaveAttribute(
      'data-ms',
      String(lapTime),
    );
    await assertLapRows(page, [lapTime]);
    await assertRewardRows(page, { coins: result.rewards.coins, xp: result.rewards.xp });
    const coinRows = await readRows(page, 'results-coin-row-');
    expect(coinRows[0].text).toContain('Time Trial Best Lap');
    const xpRows = await readRows(page, 'results-xp-row-');
    expect(xpRows[0].text).toContain('Time Trial Completion');
    expect(xpRows[1].text).toContain('Time Trial Best Lap');
    await expect(page.getByTestId('results-coins-balance')).toHaveText('Balance: 35 coins');
    await expect(page.getByTestId('results-coins-balance')).toHaveAttribute('data-value', '35');
    await expect(page.getByTestId('results-next-race')).toBeEnabled();
    await expect(page.getByTestId('results-next-race')).toHaveText('Next Race');
    await expect(page.getByTestId('results-next-reason')).toBeHidden();

    const save = finished.save;
    expect(save.player).toEqual({
      coins: 35,
      xp: 25,
      level: 1,
      totalRaces: 1,
      totalWins: 0,
    });
    expect(save.records.bestLaps[TRACK]).toMatchObject({
      timeMs: lapTime,
      vehicleId: 'starter-gt',
      mode: 'time-trial',
    });
    expect(save.records.bestLaps['city-circuit']).toBeUndefined();
    expect(save.claimedRewards).toEqual([
      `tt-best:${TRACK}:${result.raceId}:L1`,
      `tt-complete:${result.raceId}:xp`,
      `tt-best:${TRACK}:${result.raceId}:L1:xp`,
    ]);
    expect(save.transactions.map((tx) => [tx.category, tx.amount, tx.balanceAfter])).toEqual([
      ['time-trial-best', 25, 35],
    ]);

    // Next Race launches Time Trial on the next unlocked track.
    await page.getByTestId('results-next-race').click();
    await expect(page.getByTestId('screen-results')).toBeHidden();
    await expect(page.getByTestId('game-view')).toBeVisible();
    const nextStart = await page
      .waitForFunction(
        (previousId) => {
          const snapshot = window.__racingGame.getSnapshot();
          if (
            snapshot.state === 'COUNTDOWN' &&
            snapshot.race &&
            snapshot.race.raceId !== previousId
          ) {
            return snapshot;
          }
          return null;
        },
        result.raceId,
        { timeout: 8000 },
      )
      .then((handle) => handle.jsonValue());
    expect(nextStart.race.raceId).not.toBe(result.raceId);
    expect(nextStart.race.mode).toBe('time-trial');
    expect(nextStart.race.trackId).toBe('city-circuit');
    expect(nextStart.race.laps).toBe(1);
    expect(nextStart.race.aiCount).toBe(0);
    expect(nextStart.race.scored).toBe(true);
    expect(nextStart.race.isUnscoredRetry).toBe(false);
    expect(nextStart.race.vehicles).toHaveLength(1);
    const nextPlayer = nextStart.race.vehicles[0];
    expect(nextPlayer.isPlayer).toBe(true);
    expect(nextPlayer.x).toBeCloseTo(city.gridSlots[0].x, 3);
    expect(nextPlayer.y).toBeCloseTo(city.gridSlots[0].y, 3);
    if (nextStart.state === 'COUNTDOWN') {
      expect(nextStart.race.elapsedMs).toBe(0);
    }
    // Starting the next attempt does not award or overwrite anything yet.
    expect(nextStart.save.player).toEqual(save.player);
    expect(nextStart.save.records.bestLaps[TRACK].timeMs).toBe(lapTime);
    expect(nextStart.save.records.bestLaps['city-circuit']).toBeUndefined();
    expect(nextStart.save.claimedRewards).toEqual(save.claimedRewards);
    expect(nextStart.save.transactions).toEqual(save.transactions);

    // Abandon the city attempt: unfinished runs grant nothing and save nothing.
    await page.keyboard.press('Escape');
    await page.waitForFunction(
      () => window.__racingGame.getSnapshot().state === 'PAUSED',
      null,
      { timeout: 5000 },
    );
    await expect(page.getByTestId('pause-subtitle')).toHaveText(
      'Time Trial — City Circuit',
    );
    await page.getByTestId('pause-return-menu').click();
    await expect(page.getByTestId('confirm-dialog')).toBeVisible();
    await page.getByTestId('confirm-ok').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    const afterAbandon = await readSnapshot(page);
    expect(afterAbandon.state).toBe('MAIN_MENU');
    expect(afterAbandon.race).toBeNull();
    expect(afterAbandon.save.player).toEqual(save.player);
    expect(afterAbandon.save.records.bestLaps[TRACK].timeMs).toBe(lapTime);
    expect(afterAbandon.save.records.bestLaps['city-circuit']).toBeUndefined();
    expect(afterAbandon.save.claimedRewards).toEqual(save.claimedRewards);
    expect(afterAbandon.save.transactions).toEqual(save.transactions);
  });

  test('abandoning a Time Trial from Pause or reload grants no rewards or record', async ({
    page,
  }) => {
    test.setTimeout(60000);
    await bootWithOverrides(page, ONE_LAP_TT);
    await enableAutopilot(page);
    await openTimeTrialTrackSelection(page);

    // ---- Pause -> Return to Menu (confirmed) ----
    await launchTimeTrial(page);
    const racing = await waitForRacing(page, { minElapsedMs: 800 });
    expect(racing.race.mode).toBe('time-trial');
    expect(racing.race.laps).toBe(1);
    expect(racing.race.aiCount).toBe(0);
    expect(racing.race.vehicles).toHaveLength(1);
    expect(racing.state).toBe('RACING');

    await page.keyboard.press('Escape');
    await page.waitForFunction(
      () => window.__racingGame.getSnapshot().state === 'PAUSED',
      null,
      { timeout: 5000 },
    );
    await expect(page.getByTestId('screen-pause')).toBeVisible();
    await expect(page.getByTestId('pause-subtitle')).toHaveText(
      'Time Trial — Industrial Circuit',
    );
    await expect(page.getByTestId('pause-settings')).toBeVisible();
    await expect(page.getByTestId('pause-settings')).toHaveText('Settings');
    await expect(page.getByTestId('pause-standings')).toHaveCount(0);
    await expect(page.getByTestId('pause-resume')).toHaveText('Resume');
    await expect(page.getByTestId('pause-restart')).toHaveText('Restart Race');
    await expect(page.getByTestId('pause-return-menu')).toHaveText('Return to Menu');

    await page.getByTestId('pause-return-menu').click();
    await expect(page.getByTestId('confirm-dialog')).toBeVisible();
    await expect(page.getByTestId('confirm-title')).toHaveText('Abandon Race?');
    await expect(page.getByTestId('confirm-message')).toHaveText(
      'Return to the menu? This unfinished race will not award coins, XP or championship progress.',
    );
    await expect(page.getByTestId('confirm-ok')).toHaveText('Abandon');
    await expect(page.getByTestId('confirm-cancel')).toHaveText('Stay');
    await page.getByTestId('confirm-ok').click();

    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await expect(page.getByTestId('screen-pause')).toBeHidden();
    const afterMenu = await readSnapshot(page);
    expect(afterMenu.state).toBe('MAIN_MENU');
    expect(afterMenu.race).toBeNull();
    expect(afterMenu.lastResult).toBeNull();
    expect(afterMenu.save.player).toEqual({
      coins: 0,
      xp: 0,
      level: 1,
      totalRaces: 0,
      totalWins: 0,
    });
    expect(afterMenu.save.records.bestLaps).toEqual({});
    expect(afterMenu.save.claimedRewards).toEqual([]);
    expect(afterMenu.save.transactions).toEqual([]);
    expect(
      await page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY),
    ).toBeNull();
    await expect(page.getByTestId('main-coins')).toHaveText('Coins: 0');
    await expect(page.getByTestId('main-level')).toHaveText('Level 1');

    // ---- Reload while an attempt is still unfinished ----
    await openTimeTrialTrackSelection(page);
    await launchTimeTrial(page);
    await waitForRacing(page, { minElapsedMs: 500 });
    await page.reload();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    const afterReload = await readSnapshot(page);
    expect(afterReload.state).toBe('MAIN_MENU');
    expect(afterReload.race).toBeNull();
    expect(afterReload.save.player).toEqual({
      coins: 0,
      xp: 0,
      level: 1,
      totalRaces: 0,
      totalWins: 0,
    });
    expect(afterReload.save.records.bestLaps).toEqual({});
    expect(afterReload.save.claimedRewards).toEqual([]);
    expect(afterReload.save.transactions).toEqual([]);
    expect(
      await page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY),
    ).toBeNull();

    await openTimeTrialTrackSelection(page);
    await expect(page.getByTestId('track-best-industrial-circuit')).toHaveText('No record yet');
    await expect(page.getByTestId('track-start')).toBeEnabled();
  });
});
