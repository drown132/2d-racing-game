import { test, expect } from '@playwright/test';
import config from '../../src/config/index.js';
import { computeLevelForXp } from '../../src/systems/ProgressionManager.js';

const SAVE_KEY = 'top-down-racing.save';
const CHAMP_CFG = config.economy.championship;
const RIVAL_IDS = config.economy.rivals.map((rival) => rival.id);
const FIXED_ORDER = ['player', ...RIVAL_IDS];
const RIVAL_NAMES = Object.fromEntries(
  config.economy.rivals.map((rival) => [rival.id, rival.name]),
);
const TRACK_NAMES = {
  'industrial-circuit': 'Industrial Circuit',
  'city-circuit': 'City Circuit',
  'desert-speedway': 'Desert Speedway',
};
const CHAMP_EVENTS = ['industrial-circuit', 'city-circuit', 'desert-speedway'];
const CHAMP_LAPS = 1;
const DIFFICULTY = 'normal';

const CHAMP_OVERRIDES = {
  gameplay: {
    race: { aiCount: 5 },
    countdown: { stepSeconds: 0.05, goDisplaySeconds: 0.05 },
  },
  economy: {
    championship: { events: CHAMP_EVENTS, laps: CHAMP_LAPS },
  },
};
const ONE_EVENT_OVERRIDES = {
  gameplay: {
    race: { aiCount: 5 },
    countdown: { stepSeconds: 0.05, goDisplaySeconds: 0.05 },
  },
  economy: {
    championship: { events: ['industrial-circuit'], laps: CHAMP_LAPS },
  },
};

const ACHIEVEMENT_LABELS = {
  win: 'Race Winner',
  podium: 'Podium Finish',
  'clean-race': 'Clean Race',
  'new-track-record': 'New Track Record',
  'new-lap-record': 'New Personal Best Lap',
  'championship-complete': 'Championship Complete',
};

function ordinal(n) {
  const num = Math.trunc(Number(n));
  if (!Number.isFinite(num)) return '—';
  const abs = Math.abs(num);
  const mod100 = abs % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${num}th`;
  switch (abs % 10) {
    case 1:
      return `${num}st`;
    case 2:
      return `${num}nd`;
    case 3:
      return `${num}rd`;
    default:
      return `${num}th`;
  }
}

function collectErrors(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  return errors;
}

async function bootWithOverrides(page, overrides = null) {
  if (overrides) {
    await page.addInitScript((value) => {
      window.__RACE_TEST_OVERRIDES__ = value;
    }, overrides);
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

async function waitForRaceStart(page, timeout = 10000) {
  await page.waitForFunction(
    () => {
      const snapshot = window.__racingGame?.getSnapshot?.();
      return (
        snapshot &&
        (snapshot.state === 'COUNTDOWN' || snapshot.state === 'RACING') &&
        snapshot.race &&
        snapshot.race.mode === 'championship'
      );
    },
    null,
    { timeout },
  );
  return readSnapshot(page);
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

async function waitForPaused(page, timeout = 5000) {
  await page.waitForFunction(
    () => window.__racingGame.getSnapshot().state === 'PAUSED',
    null,
    { timeout },
  );
  return readSnapshot(page);
}

function standingsOverlay(page) {
  return page.locator('.overlay-scrim[data-overlay="championship-standings"]');
}

function finalStandingsScreen(page) {
  return page.locator('.ui-screens [data-testid="screen-standings"]');
}

// Mirrors SaveManager.deriveChampionshipStandings so the browser assertions
// stay independent of implementation details.
function deriveExpectedStandings(events) {
  const rows = new Map();
  const ensure = (id) => {
    if (!rows.has(id)) {
      rows.set(id, {
        competitorId: id,
        displayName: id === 'player' ? 'You' : RIVAL_NAMES[id] || id,
        points: 0,
        positions: new Array(events.length).fill(null),
        wins: 0,
        bestFinish: null,
      });
    }
    return rows.get(id);
  };
  events.forEach((event, eventIndex) => {
    if (!event || !Array.isArray(event.classification)) return;
    for (const entry of event.classification) {
      const row = ensure(entry.competitorId);
      row.points += entry.points;
      if (eventIndex < row.positions.length) row.positions[eventIndex] = entry.position;
      if (entry.position === 1) row.wins += 1;
      if (row.bestFinish === null || entry.position < row.bestFinish) {
        row.bestFinish = entry.position;
      }
    }
  });
  return [...rows.values()].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.wins !== a.wins) return b.wins - a.wins;
    const aBest = a.bestFinish ?? Number.MAX_SAFE_INTEGER;
    const bBest = b.bestFinish ?? Number.MAX_SAFE_INTEGER;
    if (aBest !== bBest) return aBest - bBest;
    return FIXED_ORDER.indexOf(a.competitorId) - FIXED_ORDER.indexOf(b.competitorId);
  });
}

async function readStandingsRows(scope) {
  return scope.locator('[data-testid^="standings-row-"]').evaluateAll((rows) =>
    rows.map((row) => {
      const id = row.dataset.competitorId;
      const get = (suffix) => row.querySelector(`[data-testid="standings-${suffix}-${id}"]`);
      const rankEl = get('rank');
      const nameEl = get('name');
      const pointsEl = get('points');
      const winsEl = get('wins');
      const positions = Array.from(row.querySelectorAll('.standings-pos')).map((el) => ({
        testId: el.getAttribute('data-testid'),
        text: el.textContent,
        position: el.dataset.position ?? null,
      }));
      return {
        id,
        rank: rankEl?.dataset.value ?? null,
        rankText: rankEl?.textContent ?? null,
        name: nameEl?.textContent ?? null,
        points: pointsEl?.dataset.value ?? null,
        pointsText: pointsEl?.textContent ?? null,
        wins: winsEl?.dataset.value ?? null,
        winsText: winsEl?.textContent ?? null,
        positions,
      };
    }),
  );
}

async function assertStandingsRows(scope, events) {
  const expected = deriveExpectedStandings(events);
  const rows = await readStandingsRows(scope);
  expect(rows.map((row) => row.id)).toEqual(expected.map((row) => row.competitorId));
  expect(rows).toHaveLength(expected.length);
  rows.forEach((row, index) => {
    const expectedRow = expected[index];
    expect(row.rank).toBe(String(index + 1));
    expect(row.rankText).toBe(String(index + 1));
    expect(row.name).toBe(expectedRow.displayName);
    expect(row.points).toBe(String(expectedRow.points));
    expect(row.pointsText).toBe(String(expectedRow.points));
    expect(row.wins).toBe(String(expectedRow.wins));
    expect(row.winsText).toBe(String(expectedRow.wins));
    expect(row.positions).toHaveLength(events.length);
    row.positions.forEach((cell, eventIndex) => {
      expect(cell.testId).toBe(
        `standings-position-${expectedRow.competitorId}-${eventIndex}`,
      );
      const position = expectedRow.positions[eventIndex];
      if (Number.isInteger(position)) {
        expect(cell.text).toBe(ordinal(position));
        expect(cell.position).toBe(String(position));
      } else {
        expect(cell.text).toBe('—');
        expect(cell.position).toBeNull();
      }
    });
  });
  return expected;
}

async function assertEventsList(scope, events, { currentEventIndex = null, completed = false } = {}) {
  const list = scope.getByTestId('standings-events');
  await expect(list.locator('[data-testid^="standings-event-"]')).toHaveCount(events.length);
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    let status = 'Upcoming';
    if (event.status === 'completed') status = 'Completed';
    else if (!completed && index === currentEventIndex) status = 'Next';
    const item = scope.getByTestId(`standings-event-${index}`);
    await expect(item).toHaveText(
      `${index + 1}. ${TRACK_NAMES[event.trackId]} — ${event.laps} laps — ${status}`,
    );
    await expect(item).toHaveAttribute('data-status', status.toLowerCase());
  }
}

function expectedRaceXp(position) {
  const rewards = config.economy.raceRewards;
  return (
    rewards.xpBase +
    (rewards.xpPosition[position - 1] ?? 0) +
    (position === 1 ? rewards.winXpBonus : 0)
  );
}

function expectedChampionshipRewardText() {
  return `Final rewards: ${CHAMP_CFG.coinRewards
    .map(
      (amount, index) =>
        `${ordinal(index + 1)} ${amount} coins + ${CHAMP_CFG.xpRewards[index] ?? 0} XP`,
    )
    .join(' · ')}`;
}

function assertScoredEventResult(result, { trackId, eventIndex, isFinalEvent, runId }) {
  expect(result.mode).toBe('championship');
  expect(result.trackId).toBe(trackId);
  expect(result.difficulty).toBe(DIFFICULTY);
  expect(result.laps).toBe(CHAMP_LAPS);
  expect(result.scored).toBe(true);
  expect(result.isUnscoredRetry).toBe(false);
  expect(result.championship).toMatchObject({ runId, eventIndex, isFinalEvent });
  expect(result.standings).toHaveLength(6);
  expect(result.standings.map((row) => row.position).sort((a, b) => a - b)).toEqual([
    1, 2, 3, 4, 5, 6,
  ]);
  const player = result.player;
  expect(player.position).toBeGreaterThanOrEqual(1);
  expect(player.position).toBeLessThanOrEqual(6);
  expect(player.vehicleId).toBe('starter-gt');
  expect(player.lapTimesMs).toHaveLength(CHAMP_LAPS);
  expect(player.lapTimesMs[0]).toBeGreaterThan(0);
  expect(player.bestLapMs).toBe(player.lapTimesMs[0]);
  expect(player.totalTimeMs).toBe(player.lapTimesMs[0]);
  const playerRow = result.standings.find((row) => row.isPlayer);
  expect(playerRow).toMatchObject({
    competitorId: 'player',
    vehicleId: 'starter-gt',
    position: player.position,
    lapsCompleted: CHAMP_LAPS,
    totalTimeMs: player.totalTimeMs,
  });
  const aiRows = result.standings.filter((row) => !row.isPlayer);
  expect(aiRows).toHaveLength(5);
  for (const row of aiRows) expect(RIVAL_IDS).toContain(row.competitorId);

  const pos = player.position;
  const coinRows = result.rewards.coins;
  expect(coinRows[0]).toMatchObject({
    category: 'race-completion',
    amount: config.economy.raceRewards.completion,
    refId: `race:${result.raceId}:completion`,
  });
  expect(coinRows[1]).toMatchObject({
    category: 'race-lap',
    amount: config.economy.raceRewards.perLap * CHAMP_LAPS,
    refId: `race:${result.raceId}:laps`,
  });
  let nextCoinIndex = 2;
  if (pos === 1) {
    expect(coinRows[nextCoinIndex]).toMatchObject({
      category: 'race-win',
      amount: config.economy.raceRewards.win,
      refId: `race:${result.raceId}:win`,
    });
    nextCoinIndex += 1;
  }
  expect(result.rewards.xp[0]).toEqual({
    category: 'race-xp',
    amount: expectedRaceXp(pos),
    refId: `race:${result.raceId}:xp`,
  });

  if (isFinalEvent) {
    const finalIndex = result.championship.finalPosition - 1;
    expect(result.championship.finalPosition).toBeGreaterThanOrEqual(1);
    expect(result.championship.finalPosition).toBeLessThanOrEqual(6);
    expect(coinRows[nextCoinIndex]).toEqual({
      category: 'championship',
      amount: CHAMP_CFG.coinRewards[finalIndex],
      refId: `championship:${runId}:final`,
    });
    expect(result.rewards.xp[1]).toEqual({
      category: 'championship-xp',
      amount: CHAMP_CFG.xpRewards[finalIndex],
      refId: `championship:${runId}:final:xp`,
    });
    expect(result.rewards.coins.slice(nextCoinIndex + 1).every((row) => row.category === 'level-up')).toBe(true);
    expect(result.rewards.xp).toHaveLength(2);
  } else {
    expect(coinRows.slice(nextCoinIndex).every((row) => row.category === 'level-up')).toBe(true);
    expect(result.rewards.xp).toHaveLength(1);
  }

  const levelUpCoinRows = coinRows.filter((row) => row.category === 'level-up');
  expect(levelUpCoinRows).toHaveLength(
    result.levelUps.filter((levelUp) => levelUp.coinReward > 0).length,
  );
  for (const row of levelUpCoinRows) {
    expect(row.amount).toBe(config.economy.levelUpReward);
    expect(row.refId).toMatch(/^level:\d+$/);
  }
  const unlockedTracks = new Set();
  const unlockedVehicles = new Set();
  for (const levelUp of result.levelUps) {
    for (const id of levelUp.unlockedTracks || []) unlockedTracks.add(id);
    for (const id of levelUp.unlockedVehicles || []) unlockedVehicles.add(id);
  }
  expect(new Set(result.unlocks.tracks)).toEqual(unlockedTracks);
  expect(new Set(result.unlocks.vehicles)).toEqual(unlockedVehicles);

  const expectedAchievements = [];
  if (pos === 1) expectedAchievements.push('win');
  if (pos <= 3) expectedAchievements.push('podium');
  if (player.damageAtEnd <= 1e-6) expectedAchievements.push('clean-race');
  expectedAchievements.push('new-track-record');
  if (isFinalEvent) expectedAchievements.push('championship-complete');
  expect(result.achievements).toEqual(expectedAchievements);

  expect(result.rewards.totalCoins).toBe(
    coinRows.reduce((sum, row) => sum + row.amount, 0),
  );
  expect(result.rewards.totalXp).toBe(
    result.rewards.xp.reduce((sum, row) => sum + row.amount, 0),
  );

  if (isFinalEvent) {
    expect(result.nextRace).toEqual({
      available: true,
      mode: 'championship',
      trackId: null,
      difficulty: DIFFICULTY,
      label: 'Final Standings',
      reason: null,
    });
  } else {
    expect(result.nextRace).toEqual({
      available: true,
      mode: 'championship',
      trackId: CHAMP_EVENTS[eventIndex + 1],
      difficulty: DIFFICULTY,
      label: 'Next Race',
      reason: null,
    });
  }
}

function assertSettlementSave(before, after, result, { final, runId, eventsLength }) {
  expect(after.player.coins).toBe(before.player.coins + result.rewards.totalCoins);
  expect(after.player.xp).toBe(before.player.xp + result.rewards.totalXp);
  expect(after.player.level).toBe(computeLevelForXp(after.player.xp));
  expect(after.player.totalRaces).toBe(before.player.totalRaces + 1);
  expect(after.player.totalWins).toBe(
    before.player.totalWins + (result.player.position === 1 ? 1 : 0),
  );
  expect(after.transactions).toHaveLength(
    before.transactions.length + result.rewards.coins.length,
  );
  expect(after.claimedRewards).toHaveLength(
    before.claimedRewards.length + result.rewards.coins.length + result.rewards.xp.length,
  );
  expect(new Set(after.claimedRewards).size).toBe(after.claimedRewards.length);
  const newTransactions = after.transactions.slice(before.transactions.length);
  expect(newTransactions.map((tx) => tx.refId)).toEqual(
    result.rewards.coins.map((row) => row.refId),
  );
  expect(newTransactions.map((tx) => tx.category)).toEqual(
    result.rewards.coins.map((row) => row.category),
  );
  expect(newTransactions.map((tx) => tx.amount)).toEqual(
    result.rewards.coins.map((row) => row.amount),
  );
  let balance = before.player.coins;
  for (const tx of newTransactions) {
    balance += tx.amount;
    expect(tx.balanceAfter).toBe(balance);
  }
  expect(after.player.coins).toBe(balance);
  for (const row of result.rewards.coins) {
    expect(after.claimedRewards).toContain(row.refId);
  }
  for (const row of result.rewards.xp) {
    expect(after.claimedRewards).toContain(row.refId);
  }

  const record = after.records.bestLaps[result.trackId];
  expect(record).toMatchObject({
    timeMs: Math.round(result.player.bestLapMs),
    vehicleId: 'starter-gt',
    mode: 'championship',
  });
  expect(Number.isInteger(record.achievedAt)).toBe(true);

  if (!final) {
    const active = after.championship.active;
    expect(active.runId).toBe(runId);
    expect(active.status).toBe('active');
    expect(active.currentEventIndex).toBe(result.championship.eventIndex + 1);
    expect(active.events[result.championship.eventIndex].status).toBe('completed');
    expect(active.events[result.championship.eventIndex].classification).toEqual(
      [...active.events[result.championship.eventIndex].classification].sort(
        (a, b) => a.position - b.position,
      ),
    );
    const classification = active.events[result.championship.eventIndex].classification;
    expect(classification.map((entry) => entry.position)).toEqual(
      Array.from({ length: classification.length }, (_, index) => index + 1),
    );
    expect(classification.map((entry) => entry.points)).toEqual(
      CHAMP_CFG.points.slice(0, classification.length),
    );
    expect(new Set(classification.map((entry) => entry.competitorId))).toEqual(
      new Set(['player', ...RIVAL_IDS]),
    );
    expect(active.events.slice(result.championship.eventIndex + 1).every((event) => event.status === 'upcoming')).toBe(true);
    expect(after.championship.lastCompleted).toBeNull();
  } else {
    expect(after.championship.active).toBeNull();
    const completed = after.championship.lastCompleted;
    expect(completed.runId).toBe(runId);
    expect(completed.status).toBe('completed');
    expect(completed.currentEventIndex).toBe(eventsLength);
    expect(completed.events.every((event) => event.status === 'completed')).toBe(true);
    expect(completed.finalPosition).toBe(result.championship.finalPosition);
    expect(completed.rewards).toEqual({
      coins: CHAMP_CFG.coinRewards[completed.finalPosition - 1],
      xp: CHAMP_CFG.xpRewards[completed.finalPosition - 1],
      refIds: [`championship:${runId}:final`, `championship:${runId}:final:xp`],
    });
    expect(completed.events.map((event) => event.classification.map((entry) => entry.position))).toEqual(
      completed.events.map(() => [1, 2, 3, 4, 5, 6]),
    );
  }
}

async function assertResultsRewardsUi(page, result, save) {
  await expect(page.getByTestId('results-coins-total')).toHaveAttribute(
    'data-value',
    String(result.rewards.totalCoins),
  );
  await expect(page.getByTestId('results-xp-total')).toHaveAttribute(
    'data-value',
    String(result.rewards.totalXp),
  );
  const coinRows = await page
    .locator('[data-testid^="results-coin-row-"]')
    .evaluateAll((rows) =>
      rows.map((row) => ({ category: row.dataset.category, amount: row.dataset.amount })),
    );
  expect(coinRows).toEqual(
    result.rewards.coins.map((row) => ({
      category: row.category,
      amount: String(row.amount),
    })),
  );
  const xpRows = await page
    .locator('[data-testid^="results-xp-row-"]')
    .evaluateAll((rows) =>
      rows.map((row) => ({ category: row.dataset.category, amount: row.dataset.amount })),
    );
  expect(xpRows).toEqual(
    result.rewards.xp.map((row) => ({
      category: row.category,
      amount: String(row.amount),
    })),
  );
  await expect(page.getByTestId('results-coins-balance')).toHaveAttribute(
    'data-value',
    String(save.player.coins),
  );
  await expect(page.getByTestId('results-coins-balance')).toHaveText(
    `Balance: ${save.player.coins} coins`,
  );
  const achievements = await page
    .locator('[data-achievement]')
    .evaluateAll((items) => items.map((item) => item.dataset.achievement));
  expect(achievements).toEqual(result.achievements);
  for (const token of achievements) {
    await expect(page.locator(`[data-achievement="${token}"]`)).toHaveText(
      ACHIEVEMENT_LABELS[token],
    );
  }
  if (result.levelUps.length > 0) {
    await expect(page.getByTestId('results-level-up')).toBeVisible();
    for (const levelUp of result.levelUps) {
      await expect(page.getByTestId(`results-levelup-${levelUp.level}`)).toHaveText(
        `Level ${levelUp.level} reached! +${levelUp.coinReward ?? 0} coins`,
      );
    }
  } else {
    await expect(page.getByTestId('results-level-up')).toHaveCount(0);
  }
}

test.describe('US4 Nova Championship browser flow', () => {
  test('completes a shortened three-event run with standings after each event, locked event tracks and exactly-once final rewards', async ({
    page,
  }) => {
    test.setTimeout(300000);
    const errors = collectErrors(page);
    await bootWithOverrides(page, CHAMP_OVERRIDES);

    // Fresh profile: no standings entry and no active run.
    await expect(page.getByTestId('main-standings')).toHaveCount(0);
    await enableAutopilot(page);

    // Main Menu -> Mode Selection with the championship card highlighted.
    await page.getByTestId('main-championship').click();
    await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
    await expect(page.getByTestId('mode-championship-card')).toHaveClass(/is-highlighted/);
    await expect(page.getByTestId('mode-championship-card')).toHaveAttribute(
      'data-autofocus',
      '',
    );
    await expect(page.getByTestId('mode-championship-summary')).toHaveText(
      'No active championship',
    );
    await expect(page.getByTestId('mode-championship-start')).toHaveText('Start Championship');
    await expect(page.getByTestId('mode-championship-resume')).toHaveCount(0);
    await expect(page.getByTestId('mode-championship-standings')).toHaveCount(0);
    await expect(page.getByTestId('mode-difficulty-normal')).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Start event 1.
    await page.getByTestId('mode-championship-start').click();
    const startSnap = await waitForRaceStart(page);
    const runId = startSnap.save.championship.active.runId;
    expect(typeof runId).toBe('string');
    expect(startSnap.save.championship.active).toMatchObject({
      runId,
      definitionId: 'nova-championship',
      difficulty: DIFFICULTY,
      status: 'active',
      currentEventIndex: 0,
      finalPosition: null,
      rewards: null,
    });
    expect(startSnap.save.championship.active.events).toEqual(
      CHAMP_EVENTS.map((trackId, index) => ({
        index,
        trackId,
        laps: CHAMP_LAPS,
        status: 'upcoming',
        classification: null,
      })),
    );
    expect(startSnap.race).toMatchObject({
      mode: 'championship',
      trackId: 'industrial-circuit',
      difficulty: DIFFICULTY,
      laps: CHAMP_LAPS,
      aiCount: 5,
      scored: true,
      isUnscoredRetry: false,
      championship: { runId, eventIndex: 0, isFinalEvent: false },
    });
    await waitForRacing(page);

    // ---- Event 1: Industrial Circuit ----
    let snap = await waitForResults(page);
    let result = snap.lastResult;
    assertScoredEventResult(result, {
      trackId: 'industrial-circuit',
      eventIndex: 0,
      isFinalEvent: false,
      runId,
    });
    assertSettlementSave(startSnap.save, snap.save, result, {
      final: false,
      runId,
      eventsLength: CHAMP_EVENTS.length,
    });
    await expect(page.getByTestId('results-title')).toHaveText('Championship Event Complete');
    await expect(page.getByTestId('results-subtitle')).toHaveText(
      'Industrial Circuit · Championship · 1 lap · Normal difficulty',
    );
    await expect(page.getByTestId('results-position')).toHaveText(
      `${ordinal(result.player.position)} / 6`,
    );
    await expect(page.getByTestId('results-unscored-notice')).toHaveCount(0);
    await expect(page.getByTestId('results-retry-note')).toHaveText(
      'Championship retry is unscored — official points and rewards are unchanged.',
    );
    await expect(page.getByTestId('results-next-race')).toBeEnabled();
    await expect(page.getByTestId('results-next-race')).toHaveText('Next Race');
    await expect(page.getByTestId('results-next-reason')).toBeHidden();
    await assertResultsRewardsUi(page, result, snap.save);

    // Standings overlay from Results after event 1.
    await page.getByTestId('results-standings').click();
    let overlay = standingsOverlay(page);
    await expect(overlay).toBeVisible();
    await expect(overlay.getByTestId('screen-standings')).toHaveAttribute(
      'data-mode',
      'overlay',
    );
    await expect(overlay.getByTestId('standings-title')).toHaveText('Championship Standings');
    await expect(overlay.getByTestId('standings-status')).toHaveText(
      'In Progress — Round 2 of 3',
    );
    await expect(overlay.getByTestId('standings-run-info')).toHaveText(
      'Nova Championship · Difficulty Normal · 3 events',
    );
    let expectedRows = await assertStandingsRows(
      overlay,
      snap.save.championship.active.events,
    );
    await assertEventsList(overlay, snap.save.championship.active.events, {
      currentEventIndex: 1,
    });
    await expect(overlay.getByTestId('standings-rewards')).toHaveText(
      expectedChampionshipRewardText(),
    );
    await expect(overlay.getByTestId('standings-coins')).toHaveAttribute(
      'data-value',
      String(snap.save.player.coins),
    );
    await expect(overlay.getByTestId('standings-coins')).toHaveText(
      `Coins: ${snap.save.player.coins}`,
    );
    await expect(overlay.getByTestId('standings-unlocks')).toHaveCount(0);
    await expect(overlay.getByTestId('standings-new-championship')).toHaveCount(0);
    await overlay.getByTestId('standings-back').click();
    await expect(overlay).toHaveCount(0);
    await expect(page.getByTestId('screen-results')).toBeVisible();

    // ---- Event 2: City Circuit (may still be locked in free play) ----
    const beforeEvent2 = snap.save;
    expect(beforeEvent2.championship.active.currentEventIndex).toBe(1);
    await page.getByTestId('results-next-race').click();
    const start2 = await waitForRaceStart(page);
    expect(start2.race.trackId).toBe('city-circuit');
    expect(start2.race.championship).toMatchObject({
      runId,
      eventIndex: 1,
      isFinalEvent: false,
    });
    expect(start2.race.scored).toBe(true);
    await waitForRacing(page);
    snap = await waitForResults(page);
    result = snap.lastResult;
    assertScoredEventResult(result, {
      trackId: 'city-circuit',
      eventIndex: 1,
      isFinalEvent: false,
      runId,
    });
    assertSettlementSave(beforeEvent2, snap.save, result, {
      final: false,
      runId,
      eventsLength: CHAMP_EVENTS.length,
    });
    await assertResultsRewardsUi(page, result, snap.save);
    await expect(page.getByTestId('results-next-race')).toHaveText('Next Race');

    await page.getByTestId('results-standings').click();
    overlay = standingsOverlay(page);
    await expect(overlay.getByTestId('standings-status')).toHaveText(
      'In Progress — Round 3 of 3',
    );
    expectedRows = await assertStandingsRows(
      overlay,
      snap.save.championship.active.events,
    );
    await assertEventsList(overlay, snap.save.championship.active.events, {
      currentEventIndex: 2,
    });
    await overlay.getByTestId('standings-back').click();

    // ---- Event 3: Desert Speedway, still locked for free play ----
    const beforeEvent3 = snap.save;
    expect(beforeEvent3.championship.active.currentEventIndex).toBe(2);
    expect(beforeEvent3.tracks.unlocked).not.toContain('desert-speedway');
    await page.getByTestId('results-next-race').click();
    const start3 = await waitForRaceStart(page);
    expect(start3.race.trackId).toBe('desert-speedway');
    expect(start3.race.championship).toMatchObject({
      runId,
      eventIndex: 2,
      isFinalEvent: true,
    });
    expect(start3.save.tracks.unlocked).not.toContain('desert-speedway');
    await waitForRacing(page);
    snap = await waitForResults(page);
    result = snap.lastResult;
    assertScoredEventResult(result, {
      trackId: 'desert-speedway',
      eventIndex: 2,
      isFinalEvent: true,
      runId,
    });
    assertSettlementSave(beforeEvent3, snap.save, result, {
      final: true,
      runId,
      eventsLength: CHAMP_EVENTS.length,
    });
    const completed = snap.save.championship.lastCompleted;
    expect(snap.save.championship.active).toBeNull();
    expect(completed.events.every((event) => event.status === 'completed')).toBe(true);
    await expect(page.getByTestId('results-next-race')).toBeEnabled();
    await expect(page.getByTestId('results-next-race')).toHaveText('Final Standings');
    await expect(page.getByTestId('results-next-reason')).toBeHidden();
    await expect(page.getByTestId('results-achievements')).toContainText(
      'Championship Complete',
    );
    await assertResultsRewardsUi(page, result, snap.save);

    // Championship rewards were credited exactly once in the save.
    const champTxs = snap.save.transactions.filter((tx) => tx.category === 'championship');
    expect(champTxs).toHaveLength(1);
    expect(champTxs[0]).toMatchObject({
      amount: CHAMP_CFG.coinRewards[completed.finalPosition - 1],
      refId: `championship:${runId}:final`,
    });
    expect(
      snap.save.claimedRewards.filter((ref) => ref.startsWith(`championship:${runId}:final`)),
    ).toEqual([`championship:${runId}:final`, `championship:${runId}:final:xp`]);
    expect(snap.save.player.coins).toBe(
      snap.save.transactions
        .filter((tx) => tx.type === 'award')
        .reduce((sum, tx) => sum + tx.amount, 0),
    );

    // Final Standings screen from the final event result.
    await page.getByTestId('results-next-race').click();
    let finalScreen = finalStandingsScreen(page);
    await expect(finalScreen).toBeVisible();
    await expect(finalScreen).toHaveAttribute('data-mode', 'final');
    await expect(finalScreen.getByTestId('standings-title')).toHaveText(
      'Championship Complete — Final Standings',
    );
    const finalRows = await assertStandingsRows(finalScreen, completed.events);
    await expect(finalScreen.getByTestId('standings-status')).toHaveText(
      `Champion: ${finalRows[0].displayName} · Final Position: ${ordinal(
        completed.finalPosition,
      )} of ${finalRows.length}`,
    );
    await expect(finalScreen.getByTestId('standings-run-info')).toHaveText(
      'Nova Championship · Difficulty Normal · 3 events',
    );
    await expect(finalScreen.getByTestId('standings-rewards')).toHaveText(
      `Championship rewards: ${CHAMP_CFG.coinRewards[completed.finalPosition - 1]} coins, ${
        CHAMP_CFG.xpRewards[completed.finalPosition - 1]
      } XP — claimed`,
    );
    await expect(finalScreen.getByTestId('standings-rewards')).toHaveAttribute(
      'data-coins',
      String(CHAMP_CFG.coinRewards[completed.finalPosition - 1]),
    );
    await expect(finalScreen.getByTestId('standings-rewards')).toHaveAttribute(
      'data-xp',
      String(CHAMP_CFG.xpRewards[completed.finalPosition - 1]),
    );
    await assertEventsList(finalScreen, completed.events, {
      currentEventIndex: completed.events.length,
      completed: true,
    });
    const unlockNames = [
      ...(result.unlocks.tracks || []).map((trackId) => TRACK_NAMES[trackId] || trackId),
      ...(result.unlocks.vehicles || []).map(
        (vehicleId) => config.vehicles[vehicleId]?.name || vehicleId,
      ),
    ];
    await expect(finalScreen.getByTestId('standings-unlocks')).toHaveText(
      unlockNames.length > 0 ? `Unlocked: ${unlockNames.join(' · ')}` : 'No new unlocks',
    );
    await expect(finalScreen.getByTestId('standings-coins')).toHaveAttribute(
      'data-value',
      String(snap.save.player.coins),
    );
    await expect(finalScreen.getByTestId('standings-back')).toHaveCount(0);
    await expect(finalScreen.getByTestId('standings-new-championship')).toBeVisible();
    await expect(finalScreen.getByTestId('standings-menu')).toBeVisible();

    // Completed run remains reviewable from the Main Menu and survives reload.
    await finalScreen.getByTestId('standings-menu').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await expect(page.getByTestId('main-standings')).toBeVisible();
    await page.getByTestId('main-standings').click();
    overlay = standingsOverlay(page);
    await expect(overlay.getByTestId('standings-status')).toHaveText(
      `Completed — Final Position: ${ordinal(completed.finalPosition)}`,
    );
    await expect(overlay.getByTestId('standings-rewards')).toHaveText(
      `Championship rewards: ${CHAMP_CFG.coinRewards[completed.finalPosition - 1]} coins, ${
        CHAMP_CFG.xpRewards[completed.finalPosition - 1]
      } XP — claimed`,
    );
    await assertEventsList(overlay, completed.events, {
      currentEventIndex: completed.events.length,
      completed: true,
    });
    await overlay.getByTestId('standings-back').click();
    await expect(overlay).toHaveCount(0);

    await page.reload();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await expect(page.getByTestId('main-standings')).toBeVisible();
    const reloaded = await readSnapshot(page);
    expect(reloaded.save.player).toEqual(snap.save.player);
    expect(reloaded.save.championship.active).toBeNull();
    expect(reloaded.save.championship.lastCompleted).toEqual(completed);
    expect(reloaded.save.claimedRewards).toEqual(snap.save.claimedRewards);
    expect(reloaded.save.transactions).toEqual(snap.save.transactions);

    await page.getByTestId('main-standings').click();
    overlay = standingsOverlay(page);
    await expect(overlay.getByTestId('standings-status')).toHaveText(
      `Completed — Final Position: ${ordinal(completed.finalPosition)}`,
    );
    await expect(overlay.getByTestId('standings-coins')).toHaveAttribute(
      'data-value',
      String(snap.save.player.coins),
    );
    await overlay.getByTestId('standings-back').click();

    await page.getByTestId('main-play').click();
    await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
    await expect(page.getByTestId('mode-championship-summary')).toHaveText(
      `Completed — Final position: ${ordinal(completed.finalPosition)}`,
    );
    await expect(page.getByTestId('mode-championship-start')).toHaveText('Start Championship');
    await expect(page.getByTestId('mode-championship-resume')).toHaveCount(0);
    await expect(page.getByTestId('mode-championship-standings')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('persists progress across reload, resumes the next event, and opens Standings from the Main Menu and Pause', async ({
    page,
  }) => {
    test.setTimeout(240000);
    const errors = collectErrors(page);
    await bootWithOverrides(page, CHAMP_OVERRIDES);
    await enableAutopilot(page);

    await page.getByTestId('main-championship').click();
    await page.getByTestId('mode-championship-start').click();
    const startSnap = await waitForRaceStart(page);
    const runId = startSnap.save.championship.active.runId;
    await waitForRacing(page);
    let snap = await waitForResults(page);
    expect(snap.lastResult.championship).toMatchObject({
      runId,
      eventIndex: 0,
      isFinalEvent: false,
    });
    const saveAfterEvent1 = snap.save;
    expect(saveAfterEvent1.championship.active.currentEventIndex).toBe(1);

    // Results -> Main Menu: the Standings entry appears only now.
    await page.getByTestId('results-menu').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await expect(page.getByTestId('main-standings')).toBeVisible();
    await expect(page.getByTestId('main-standings')).toHaveText('Championship Standings');
    await expect(page.getByTestId('main-coins')).toHaveAttribute(
      'data-value',
      String(saveAfterEvent1.player.coins),
    );
    await expect(page.getByTestId('main-level')).toHaveAttribute(
      'data-value',
      String(saveAfterEvent1.player.level),
    );
    await expect(page.getByTestId('main-xp')).toHaveAttribute(
      'data-value',
      String(saveAfterEvent1.player.xp),
    );
    await page.getByTestId('main-standings').click();
    let overlay = standingsOverlay(page);
    await expect(overlay.getByTestId('standings-status')).toHaveText(
      'In Progress — Round 2 of 3',
    );
    await assertStandingsRows(overlay, saveAfterEvent1.championship.active.events);
    await assertEventsList(overlay, saveAfterEvent1.championship.active.events, {
      currentEventIndex: 1,
    });
    await overlay.getByTestId('standings-back').click();
    await expect(overlay).toHaveCount(0);
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();

    // Reload: the active run, standings entry and profile persist.
    await page.reload();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await expect(page.getByTestId('main-standings')).toBeVisible();
    const reloaded = await readSnapshot(page);
    expect(reloaded.save.player).toEqual(saveAfterEvent1.player);
    expect(reloaded.save.championship.active).toEqual(
      saveAfterEvent1.championship.active,
    );
    expect(reloaded.save.championship.lastCompleted).toBeNull();
    expect(reloaded.save.claimedRewards).toEqual(saveAfterEvent1.claimedRewards);
    expect(reloaded.save.transactions).toEqual(saveAfterEvent1.transactions);
    // The E2E autopilot flag is in-memory only and must be re-enabled after reload.
    await enableAutopilot(page);

    // Mode Selection exposes resume + summary + standings for the active run.
    await page.getByTestId('main-play').click();
    await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
    await expect(page.getByTestId('mode-championship-summary')).toHaveText(
      'Round 2 of 3 — next: City Circuit',
    );
    await expect(page.getByTestId('mode-championship-resume')).toHaveText(
      'Resume Championship — Round 2/3: City Circuit',
    );
    await expect(page.getByTestId('mode-championship-start')).toHaveText(
      'New Championship',
    );
    await expect(page.getByTestId('mode-championship-standings')).toBeVisible();
    await page.getByTestId('mode-championship-standings').click();
    overlay = standingsOverlay(page);
    await expect(overlay.getByTestId('standings-status')).toHaveText(
      'In Progress — Round 2 of 3',
    );
    await overlay.getByTestId('standings-back').click();
    await expect(page.getByTestId('screen-mode-selection')).toBeVisible();

    // Resume event 2 (City Circuit).
    await page.getByTestId('mode-championship-resume').click();
    const start2 = await waitForRaceStart(page);
    expect(start2.race.trackId).toBe('city-circuit');
    expect(start2.race.championship).toMatchObject({
      runId,
      eventIndex: 1,
      isFinalEvent: false,
    });
    await waitForRacing(page);

    // Pause: Standings is present for championship races and freezes the race.
    await page.keyboard.press('Escape');
    const pausedBefore = await waitForPaused(page);
    await expect(page.getByTestId('screen-pause')).toBeVisible();
    await expect(page.getByTestId('pause-subtitle')).toHaveText(
      'Championship — Round 2 of 3 — City Circuit',
    );
    await expect(page.getByTestId('pause-standings')).toBeVisible();
    await expect(page.getByTestId('pause-standings')).toHaveText('Standings');
    await expect(page.getByTestId('pause-settings')).toBeVisible();
    await expect(page.getByTestId('pause-settings')).toHaveText('Settings');
    await page.getByTestId('pause-standings').click();
    overlay = standingsOverlay(page);
    await expect(overlay).toBeVisible();
    await expect(page.getByTestId('screen-pause')).toHaveAttribute('inert', '');
    await expect(page.getByTestId('screen-pause')).toHaveAttribute('aria-hidden', 'true');
    await expect(overlay.getByTestId('standings-status')).toHaveText(
      'In Progress — Round 2 of 3',
    );
    await assertStandingsRows(overlay, reloaded.save.championship.active.events);
    await assertEventsList(overlay, reloaded.save.championship.active.events, {
      currentEventIndex: 1,
    });
    await page.keyboard.press('Escape');
    await expect(overlay).toHaveCount(0);
    await expect(page.getByTestId('screen-pause')).toBeVisible();
    const pausedAfter = await readSnapshot(page);
    expect(pausedAfter.state).toBe('PAUSED');
    expect(pausedAfter.race.elapsedMs).toBe(pausedBefore.race.elapsedMs);

    // Resume and finish event 2.
    await page.getByTestId('pause-resume').click();
    await page.waitForFunction(
      () => {
        const snapshot = window.__racingGame.getSnapshot();
        return snapshot.state === 'RACING' && snapshot.race?.status === 'racing';
      },
      null,
      { timeout: 5000 },
    );
    snap = await waitForResults(page);
    expect(snap.lastResult.trackId).toBe('city-circuit');
    expect(snap.save.championship.active.currentEventIndex).toBe(2);
    await expect(page.getByTestId('results-next-race')).toHaveText('Next Race');
    expect(snap.save.tracks.unlocked).not.toContain('desert-speedway');

    // The next championship event launches even though its track is locked.
    await page.getByTestId('results-next-race').click();
    const start3 = await waitForRaceStart(page);
    expect(start3.race.trackId).toBe('desert-speedway');
    expect(start3.race.championship).toMatchObject({
      runId,
      eventIndex: 2,
      isFinalEvent: true,
    });
    expect(start3.save.tracks.unlocked).not.toContain('desert-speedway');
    await expect(page.getByTestId('game-view')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('forfeit confirmation cancels safely and replaces the active run only when confirmed', async ({
    page,
  }) => {
    test.setTimeout(60000);
    const errors = collectErrors(page);
    await bootWithOverrides(page, CHAMP_OVERRIDES);

    await page.getByTestId('main-championship').click();
    await expect(page.getByTestId('mode-championship-start')).toHaveText(
      'Start Championship',
    );
    await page.getByTestId('mode-championship-start').click();
    const startSnap = await waitForRaceStart(page);
    const runId = startSnap.save.championship.active.runId;

    // Abandon the launched attempt: the championship run stays active.
    await page.keyboard.press('Escape');
    await waitForPaused(page);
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
    await expect(page.getByTestId('main-standings')).toBeVisible();
    const afterAbandon = await readSnapshot(page);
    expect(afterAbandon.state).toBe('MAIN_MENU');
    expect(afterAbandon.race).toBeNull();
    expect(afterAbandon.save.championship.active.runId).toBe(runId);
    expect(afterAbandon.save.championship.active.currentEventIndex).toBe(0);
    expect(afterAbandon.save.championship.active.events.every((event) => event.status === 'upcoming')).toBe(true);
    expect(afterAbandon.save.player.coins).toBe(0);
    expect(afterAbandon.save.player.xp).toBe(0);
    expect(afterAbandon.save.claimedRewards).toEqual([]);

    // Active run controls.
    await page.getByTestId('main-play').click();
    await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
    await expect(page.getByTestId('mode-championship-summary')).toHaveText(
      'Round 1 of 3 — next: Industrial Circuit',
    );
    await expect(page.getByTestId('mode-championship-resume')).toHaveText(
      'Resume Championship — Round 1/3: Industrial Circuit',
    );
    await expect(page.getByTestId('mode-championship-start')).toHaveText(
      'New Championship',
    );

    // Cancel the forfeit confirmation: nothing changes.
    await page.getByTestId('mode-championship-start').click();
    await expect(page.getByTestId('confirm-dialog')).toBeVisible();
    await expect(page.getByTestId('confirm-title')).toHaveText('Restart Championship?');
    await expect(page.getByTestId('confirm-message')).toHaveText(
      'Starting a new championship will forfeit your current progress (Round 1 of 3). This cannot be undone.',
    );
    await expect(page.getByTestId('confirm-ok')).toHaveText('Start New');
    await expect(page.getByTestId('confirm-cancel')).toHaveText('Cancel');
    await page.getByTestId('confirm-cancel').click();
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
    await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
    const afterCancel = await readSnapshot(page);
    expect(afterCancel.state).toBe('MODE_SELECTION');
    expect(afterCancel.save.championship.active.runId).toBe(runId);
    expect(afterCancel.save.championship.active.currentEventIndex).toBe(0);
    expect(afterCancel.save.claimedRewards).toEqual([]);

    // Confirm the forfeit: a fresh run replaces the old one with no rewards.
    await page.getByTestId('mode-championship-start').click();
    await page.getByTestId('confirm-ok').click();
    const newStart = await waitForRaceStart(page);
    expect(newStart.save.championship.active.runId).not.toBe(runId);
    expect(newStart.save.championship.active).toMatchObject({
      definitionId: 'nova-championship',
      difficulty: DIFFICULTY,
      status: 'active',
      currentEventIndex: 0,
      finalPosition: null,
      rewards: null,
    });
    expect(newStart.save.championship.active.events.every((event) => event.status === 'upcoming')).toBe(true);
    expect(newStart.save.championship.lastCompleted).toBeNull();
    expect(newStart.save.player.coins).toBe(0);
    expect(newStart.save.player.xp).toBe(0);
    expect(newStart.save.claimedRewards).toEqual([]);
    expect(newStart.race.trackId).toBe('industrial-circuit');
    expect(newStart.race.championship).toMatchObject({
      runId: newStart.save.championship.active.runId,
      eventIndex: 0,
      isFinalEvent: false,
    });
    expect(errors).toEqual([]);
  });

  test('unscored retries award nothing, leave the save untouched, and stay unscored', async ({
    page,
  }) => {
    test.setTimeout(240000);
    const errors = collectErrors(page);
    await bootWithOverrides(page, CHAMP_OVERRIDES);
    await enableAutopilot(page);

    await page.getByTestId('main-championship').click();
    await page.getByTestId('mode-championship-start').click();
    await waitForRaceStart(page);
    await waitForRacing(page);
    let snap = await waitForResults(page);
    const scored = snap.lastResult;
    expect(scored.scored).toBe(true);
    expect(scored.championship.eventIndex).toBe(0);
    const savedAfterScored = snap.save;
    const runId = scored.championship.runId;
    await expect(page.getByTestId('results-retry-note')).toBeVisible();
    await expect(page.getByTestId('results-unscored-notice')).toHaveCount(0);

    // Start the unscored practice retry of the same event.
    await page.getByTestId('results-retry').click();
    let retryStart = await waitForRaceStart(page);
    expect(retryStart.race.scored).toBe(false);
    expect(retryStart.race.isUnscoredRetry).toBe(true);
    expect(retryStart.race.championship).toMatchObject({
      runId,
      eventIndex: 0,
      isFinalEvent: false,
    });
    expect(retryStart.save).toEqual(savedAfterScored);
    await waitForRacing(page);

    snap = await waitForResults(page);
    const retry = snap.lastResult;
    expect(retry.scored).toBe(false);
    expect(retry.isUnscoredRetry).toBe(true);
    expect(retry.rewards).toEqual({ coins: [], xp: [], totalCoins: 0, totalXp: 0 });
    expect(retry.achievements).toEqual([]);
    expect(retry.levelUps).toEqual([]);
    expect(retry.newRecords).toEqual([]);
    expect(retry.unlocks).toEqual({ tracks: [], vehicles: [] });
    expect(retry.nextRace).toEqual({
      available: true,
      mode: 'championship',
      trackId: 'city-circuit',
      difficulty: DIFFICULTY,
      label: 'Next Race',
      reason: null,
    });
    await expect(page.getByTestId('results-unscored-notice')).toHaveText(
      'Unscored retry — official championship result and rewards are unchanged.',
    );
    await expect(page.getByTestId('results-retry-note')).toBeVisible();
    await expect(page.getByTestId('results-coins-total')).toHaveAttribute(
      'data-value',
      '0',
    );
    await expect(page.getByTestId('results-xp-total')).toHaveAttribute('data-value', '0');
    await expect(page.locator('[data-testid^="results-coin-row-"]')).toHaveCount(0);
    await expect(page.locator('[data-testid^="results-xp-row-"]')).toHaveCount(0);
    await expect(page.getByTestId('results-coins-breakdown')).toContainText('None');
    await expect(page.getByTestId('results-xp-breakdown')).toContainText('None');
    await expect(page.getByTestId('results-achievements')).toContainText('No achievements');
    await expect(page.getByTestId('results-new-record')).toHaveCount(0);
    await expect(page.getByTestId('results-next-race')).toHaveText('Next Race');
    await expect(page.getByTestId('results-next-race')).toBeEnabled();
    expect(snap.save).toEqual(savedAfterScored);

    // Retrying an unscored retry stays unscored and writes nothing.
    await page.getByTestId('results-retry').click();
    retryStart = await waitForRaceStart(page);
    expect(retryStart.race.scored).toBe(false);
    expect(retryStart.race.isUnscoredRetry).toBe(true);
    expect(retryStart.race.championship).toMatchObject({ runId, eventIndex: 0 });
    expect(retryStart.save).toEqual(savedAfterScored);
    expect(errors).toEqual([]);
  });

  test('final-event unscored retry opens Final Standings and Start New Championship begins a fresh run without re-awarding', async ({
    page,
  }) => {
    test.setTimeout(240000);
    const errors = collectErrors(page);
    await bootWithOverrides(page, ONE_EVENT_OVERRIDES);
    await enableAutopilot(page);

    await page.getByTestId('main-championship').click();
    await page.getByTestId('mode-championship-start').click();
    await waitForRaceStart(page);
    await waitForRacing(page);
    let snap = await waitForResults(page);
    const finalResult = snap.lastResult;
    const runId = finalResult.championship.runId;
    expect(finalResult.scored).toBe(true);
    expect(finalResult.championship.isFinalEvent).toBe(true);
    expect(finalResult.championship.finalPosition).toBeGreaterThanOrEqual(1);
    expect(finalResult.championship.finalPosition).toBeLessThanOrEqual(6);
    expect(finalResult.nextRace).toEqual({
      available: true,
      mode: 'championship',
      trackId: null,
      difficulty: DIFFICULTY,
      label: 'Final Standings',
      reason: null,
    });
    await expect(page.getByTestId('results-next-race')).toHaveText('Final Standings');
    await expect(page.getByTestId('results-next-race')).toBeEnabled();
    const saveAfterFinal = snap.save;
    const finalIndex = finalResult.championship.finalPosition - 1;
    expect(saveAfterFinal.championship.active).toBeNull();
    expect(saveAfterFinal.championship.lastCompleted.runId).toBe(runId);
    expect(saveAfterFinal.championship.lastCompleted.rewards).toEqual({
      coins: CHAMP_CFG.coinRewards[finalIndex],
      xp: CHAMP_CFG.xpRewards[finalIndex],
      refIds: [`championship:${runId}:final`, `championship:${runId}:final:xp`],
    });
    expect(saveAfterFinal.transactions.filter((tx) => tx.category === 'championship')).toHaveLength(1);
    await assertResultsRewardsUi(page, finalResult, saveAfterFinal);

    // Unscored retry of the final event.
    await page.getByTestId('results-retry').click();
    let retryStart = await waitForRaceStart(page);
    expect(retryStart.race.scored).toBe(false);
    expect(retryStart.race.isUnscoredRetry).toBe(true);
    expect(retryStart.race.championship).toMatchObject({
      runId,
      eventIndex: 0,
      isFinalEvent: true,
    });
    await waitForRacing(page);
    snap = await waitForResults(page);
    const retry = snap.lastResult;
    expect(retry.scored).toBe(false);
    expect(retry.rewards.totalCoins).toBe(0);
    expect(retry.rewards.totalXp).toBe(0);
    await expect(page.getByTestId('results-unscored-notice')).toBeVisible();
    await expect(page.getByTestId('results-next-race')).toHaveText('Final Standings');
    await expect(page.getByTestId('results-next-race')).toBeEnabled();
    expect(snap.save).toEqual(saveAfterFinal);

    // Final Standings opens from the unscored retry result.
    await page.getByTestId('results-next-race').click();
    const finalScreen = finalStandingsScreen(page);
    await expect(finalScreen).toBeVisible();
    await expect(finalScreen).toHaveAttribute('data-mode', 'final');
    await expect(finalScreen.getByTestId('standings-title')).toHaveText(
      'Championship Complete — Final Standings',
    );
    const completed = saveAfterFinal.championship.lastCompleted;
    const rows = await assertStandingsRows(finalScreen, completed.events);
    await expect(finalScreen.getByTestId('standings-status')).toHaveText(
      `Champion: ${rows[0].displayName} · Final Position: ${ordinal(
        completed.finalPosition,
      )} of ${rows.length}`,
    );
    await expect(finalScreen.getByTestId('standings-run-info')).toHaveText(
      'Nova Championship · Difficulty Normal · 1 event',
    );
    await expect(finalScreen.getByTestId('standings-rewards')).toHaveText(
      `Championship rewards: ${CHAMP_CFG.coinRewards[finalIndex]} coins, ${
        CHAMP_CFG.xpRewards[finalIndex]
      } XP — claimed`,
    );
    await expect(finalScreen.getByTestId('standings-coins')).toHaveAttribute(
      'data-value',
      String(saveAfterFinal.player.coins),
    );
    await assertEventsList(finalScreen, completed.events, {
      currentEventIndex: completed.events.length,
      completed: true,
    });

    // Start New Championship from the final standings.
    await finalScreen.getByTestId('standings-new-championship').click();
    const newStart = await waitForRaceStart(page);
    expect(newStart.race.mode).toBe('championship');
    expect(newStart.race.trackId).toBe('industrial-circuit');
    expect(newStart.race.scored).toBe(true);
    expect(newStart.race.championship.isFinalEvent).toBe(true);
    expect(newStart.save.championship.active.runId).not.toBe(runId);
    expect(newStart.save.championship.active).toMatchObject({
      definitionId: 'nova-championship',
      difficulty: DIFFICULTY,
      status: 'active',
      currentEventIndex: 0,
      finalPosition: null,
      rewards: null,
    });
    expect(newStart.save.championship.active.events.every((event) => event.status === 'upcoming')).toBe(true);
    expect(newStart.save.championship.lastCompleted).toBeNull();
    expect(newStart.save.player.coins).toBe(saveAfterFinal.player.coins);
    expect(newStart.save.player.xp).toBe(saveAfterFinal.player.xp);
    expect(newStart.save.claimedRewards).toEqual(saveAfterFinal.claimedRewards);
    expect(newStart.save.transactions).toEqual(saveAfterFinal.transactions);
    expect(errors).toEqual([]);
  });
});
