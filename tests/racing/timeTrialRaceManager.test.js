import { describe, it, expect } from 'vitest';
import config from '../../src/config/index.js';
import {
  createRaceFixture,
  fastCountdownConfig,
  advanceToRacing,
  runUntil,
  seededRng,
  DT,
  ZERO_CONTROLS,
} from '../helpers/raceHelpers.js';

const TRACK = 'industrial-circuit';
const START_TIME = 1_700_000_000_000;

function oneLapConfig(extra = null) {
  return fastCountdownConfig((cfg) => {
    cfg.gameplay.timeTrial.laps = 1;
    if (typeof extra === 'function') extra(cfg);
  });
}

function ttFixture(cfg, options = {}) {
  return createRaceFixture({ cfg, rng: seededRng(424242), ...options });
}

function storedRecord(timeMs, overrides = {}) {
  return {
    timeMs,
    vehicleId: 'starter-gt',
    mode: 'time-trial',
    achievedAt: START_TIME,
    ...overrides,
  };
}

function playerOf(state) {
  return state.vehicles.find((vehicle) => vehicle.isPlayer);
}

function eventsNamed(fixture, name) {
  return fixture.events.filter((entry) => entry.event === name);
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

function runTimeTrialToFinish(fixture, setup = {}) {
  const { raceManager } = fixture;
  const state = raceManager.startRace({
    mode: 'time-trial',
    trackId: TRACK,
    playerAutopilot: true,
    ...setup,
  });
  advanceToRacing(fixture);
  const done = runUntil(
    raceManager,
    (raceState, last) =>
      raceState.status === 'finished' || (last && last.status === 'finished'),
    { maxSeconds: 200 },
  );
  expect(done.reached).toBe(true);
  expect(state.status).toBe('finished');
  return state.result;
}

describe('RaceManager Time Trial setup and solo grid', () => {
  it('starts a solo scored Time Trial with the player on grid slot 1, no AI and configured laps', () => {
    const fixture = ttFixture(config);
    const { raceManager, saveManager, storage } = fixture;
    const state = raceManager.startRace({
      mode: 'time-trial',
      trackId: TRACK,
      difficulty: 'hard',
      aiCount: 5,
    });

    expect(state.mode).toBe('time-trial');
    expect(state.trackId).toBe(TRACK);
    expect(state.laps).toBe(config.gameplay.timeTrial.laps);
    expect(state.laps).toBe(3);
    expect(state.aiCount).toBe(0);
    expect(state.scored).toBe(true);
    expect(state.isUnscoredRetry).toBe(false);
    expect(state.vehicles).toHaveLength(1);
    const player = playerOf(state);
    expect(player.isPlayer).toBe(true);
    expect(player.isAI).toBe(false);
    const slot = state.builtTrack.gridSlots[0];
    expect(player.x).toBeCloseTo(slot.x, 6);
    expect(player.y).toBeCloseTo(slot.y, 6);
    expect(player.angle).toBeCloseTo(slot.angle, 6);
    expect(player.nitro.energy).toBe(player.nitro.capacity);
    expect(state.vehicles.filter((vehicle) => vehicle.isAI)).toEqual([]);

    const started = eventsNamed(fixture, 'race:started');
    expect(started).toHaveLength(1);
    expect(started[0].payload).toMatchObject({
      raceId: state.raceId,
      mode: 'time-trial',
      trackId: TRACK,
      scored: true,
      laps: 3,
      aiCount: 0,
    });
    const ttRun = raceManager.timeTrialManager.getState();
    expect(ttRun.raceId).toBe(state.raceId);
    expect(ttRun.trackId).toBe(TRACK);
    expect(ttRun.laps).toBe(3);
    expect(ttRun.baselineBestMs).toBeNull();
    expect(ttRun.firstCompletion).toBe(true);
    expect(storage.setCalls).toBe(0);
    expect(saveManager.getSave().player.coins).toBe(0);
  });

  it('loads the stored track best lap as the Time Trial baseline when the run starts', () => {
    const fixture = ttFixture(oneLapConfig());
    const { raceManager, saveManager } = fixture;
    const save = saveManager.getSave();
    save.records.bestLaps[TRACK] = storedRecord(42000, { mode: 'circuit' });

    raceManager.startRace({ mode: 'time-trial', trackId: TRACK });
    const ttRun = raceManager.timeTrialManager.getState();
    expect(ttRun.baselineBestMs).toBe(42000);
    expect(ttRun.effectiveRecordMs).toBe(42000);
    expect(ttRun.firstCompletion).toBe(false);
  });
});

describe('RaceManager Time Trial settlement, rewards and records', () => {
  it('completes a 3-lap scored run with qualifying-lap rewards, lap evaluation and one atomic save', () => {
    const fixture = ttFixture(fastCountdownConfig());
    const { raceManager, saveManager, storage, clock } = fixture;
    const state = raceManager.startRace({
      mode: 'time-trial',
      trackId: TRACK,
      playerAutopilot: true,
    });
    advanceToRacing(fixture);
    const done = runUntil(
      raceManager,
      (raceState, last) =>
        raceState.status === 'finished' || (last && last.status === 'finished'),
      { maxSeconds: 200 },
    );
    expect(done.reached).toBe(true);
    expect(state.status).toBe('finished');

    const result = state.result;
    const player = playerOf(state);
    const lapTimes = result.player.lapTimesMs;
    expect(lapTimes).toHaveLength(3);
    const qualifying = expectedQualifying(lapTimes);
    expect(qualifying.length).toBeGreaterThanOrEqual(1);
    expect(qualifying[0].lapNumber).toBe(1);

    expect(result.raceId).toBe(state.raceId);
    expect(result.mode).toBe('time-trial');
    expect(result.trackId).toBe(TRACK);
    expect(result.laps).toBe(3);
    expect(result.scored).toBe(true);
    expect(result.isUnscoredRetry).toBe(false);
    expect(result.championship).toBeNull();
    expect(result.player).toEqual({
      position: null,
      totalTimeMs: player.finishTimeMs,
      lapTimesMs: lapTimes,
      bestLapMs: Math.min(...lapTimes),
      damageAtEnd: 0,
      vehicleId: 'starter-gt',
    });
    expect(result.standings).toEqual([
      {
        competitorId: 'player',
        name: config.vehicles['starter-gt'].name,
        vehicleId: 'starter-gt',
        position: 1,
        lapsCompleted: 3,
        totalTimeMs: player.finishTimeMs,
        isPlayer: true,
      },
    ]);

    const expectedCoins = [
      {
        category: 'time-trial',
        amount: 50,
        refId: `tt-first:${TRACK}`,
      },
      ...qualifying.map((lap) => ({
        category: 'time-trial-best',
        amount: 25,
        refId: `tt-best:${TRACK}:${state.raceId}:L${lap.lapNumber}`,
      })),
    ];
    const expectedXp = [
      {
        category: 'time-trial-first',
        amount: 35,
        refId: `tt-first:${TRACK}:xp`,
      },
      {
        category: 'time-trial-completion',
        amount: 15,
        refId: `tt-complete:${state.raceId}:xp`,
      },
      ...qualifying.map((lap) => ({
        category: 'time-trial-best',
        amount: 10,
        refId: `tt-best:${TRACK}:${state.raceId}:L${lap.lapNumber}:xp`,
      })),
    ];
    expect(result.rewards.coins).toEqual(expectedCoins);
    expect(result.rewards.xp).toEqual(expectedXp);
    expect(result.rewards.totalCoins).toBe(expectedCoins.reduce((sum, entry) => sum + entry.amount, 0));
    expect(result.rewards.totalXp).toBe(expectedXp.reduce((sum, entry) => sum + entry.amount, 0));
    expect(result.rewards.totalCoins).toBeLessThanOrEqual(50 + 25 * 3);
    expect(result.levelUps).toEqual([]);
    expect(result.unlocks).toEqual({ tracks: [], vehicles: [] });

    expect(result.achievements).toEqual(['clean-race', 'new-track-record', 'new-lap-record']);
    expect(result.newRecords).toEqual([
      {
        trackId: TRACK,
        previousBestMs: null,
        newBestMs: Math.min(...lapTimes),
      },
    ]);
    expect(result.nextRace).toEqual({
      available: false,
      mode: 'time-trial',
      trackId: null,
      difficulty: null,
      label: 'Next Race',
      reason: 'No next unlocked track — unlock another track or return to the menu.',
    });

    const save = saveManager.getSave();
    expect(save.player.coins).toBe(result.rewards.totalCoins);
    expect(save.player.xp).toBe(result.rewards.totalXp);
    expect(save.player.level).toBe(1);
    expect(save.player.totalRaces).toBe(1);
    expect(save.player.totalWins).toBe(0);
    expect(save.records.bestLaps[TRACK]).toEqual({
      timeMs: Math.min(...lapTimes),
      vehicleId: 'starter-gt',
      mode: 'time-trial',
      achievedAt: Math.floor(clock()),
    });
    expect(save.claimedRewards).toEqual([
      ...expectedCoins.map((entry) => entry.refId),
      ...expectedXp.map((entry) => entry.refId),
    ]);
    expect(
      save.transactions.map((tx) => [tx.category, tx.amount, tx.refId, tx.balanceAfter]),
    ).toEqual(
      expectedCoins.map((entry) => [
        entry.category,
        entry.amount,
        entry.refId,
        entry.amount,
      ]).map((row, index, rows) => [
        row[0],
        row[1],
        row[2],
        rows.slice(0, index + 1).reduce((sum, item) => sum + item[1], 0),
      ]),
    );
    expect(storage.setCalls).toBe(1);
    expect(state.notifications).toEqual(
      Array(qualifying.length).fill('NEW BEST LAP +25'),
    );
    expect(eventsNamed(fixture, 'race:finished')).toHaveLength(1);

    // Results and settlement are idempotent by raceId.
    expect(raceManager.finishRace()).toEqual(result);
    expect(raceManager.update(DT, ZERO_CONTROLS)).toMatchObject({ status: 'finished' });
    expect(storage.setCalls).toBe(1);
    expect(save.player.coins).toBe(result.rewards.totalCoins);
    expect(save.player.totalRaces).toBe(1);
    expect(eventsNamed(fixture, 'race:finished')).toHaveLength(1);
  }, 30000);

  it('pays no first-completion or best-lap rewards on a repeat run slower than the stored record', () => {
    const fixture = ttFixture(oneLapConfig());
    const { raceManager, saveManager, storage } = fixture;
    const save = saveManager.getSave();
    const originalRecord = storedRecord(1, { mode: 'circuit' });
    save.records.bestLaps[TRACK] = { ...originalRecord };

    const result = runTimeTrialToFinish(fixture);
    expect(result.player.lapTimesMs).toHaveLength(1);
    expect(result.player.position).toBeNull();
    expect(result.achievements).toEqual(['clean-race']);
    expect(result.rewards.coins).toEqual([]);
    expect(result.rewards.xp).toEqual([
      {
        category: 'time-trial-completion',
        amount: 15,
        refId: `tt-complete:${result.raceId}:xp`,
      },
    ]);
    expect(result.rewards.totalCoins).toBe(0);
    expect(result.rewards.totalXp).toBe(15);
    expect(result.newRecords).toEqual([]);
    expect(result.nextRace).toMatchObject({
      available: false,
      mode: 'time-trial',
      difficulty: null,
    });

    expect(save.player.coins).toBe(0);
    expect(save.player.xp).toBe(15);
    expect(save.player.totalRaces).toBe(1);
    expect(save.player.totalWins).toBe(0);
    expect(save.records.bestLaps[TRACK]).toEqual(originalRecord);
    expect(save.claimedRewards).toEqual([`tt-complete:${result.raceId}:xp`]);
    expect(save.transactions).toEqual([]);
    expect(storage.setCalls).toBe(1);
  }, 30000);

  it('rewards only qualifying laps faster than the stored baseline and updates the record', () => {
    const fixture = ttFixture(oneLapConfig());
    const { raceManager, saveManager, storage } = fixture;
    const save = saveManager.getSave();
    save.records.bestLaps[TRACK] = storedRecord(60000, { mode: 'circuit' });

    const result = runTimeTrialToFinish(fixture);
    const lapTime = result.player.lapTimesMs[0];
    expect(lapTime).toBeLessThan(60000);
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
    expect(result.newRecords).toEqual([
      { trackId: TRACK, previousBestMs: 60000, newBestMs: lapTime },
    ]);
    expect(save.player.coins).toBe(25);
    expect(save.player.xp).toBe(25);
    expect(save.player.totalRaces).toBe(1);
    expect(save.player.totalWins).toBe(0);
    expect(save.records.bestLaps[TRACK]).toEqual({
      timeMs: lapTime,
      vehicleId: 'starter-gt',
      mode: 'time-trial',
      achievedAt: START_TIME,
    });
    expect(save.claimedRewards).toEqual([
      `tt-best:${TRACK}:${result.raceId}:L1`,
      `tt-complete:${result.raceId}:xp`,
      `tt-best:${TRACK}:${result.raceId}:L1:xp`,
    ]);
    expect(save.transactions.map((tx) => [tx.category, tx.amount, tx.balanceAfter])).toEqual([
      ['time-trial-best', 25, 25],
    ]);
    expect(storage.setCalls).toBe(1);
  }, 30000);

  it('evaluates later laps against the effective record from earlier qualifying laps', () => {
    const fixture = ttFixture(fastCountdownConfig());
    const { raceManager, saveManager, storage } = fixture;
    const save = saveManager.getSave();
    // A baseline faster than the opening lap but slower than the best lap, so
    // the opening lap does not qualify and only genuinely faster later laps pay.
    save.records.bestLaps[TRACK] = storedRecord(15000, { mode: 'circuit' });
    const baselineBefore = { ...save.records.bestLaps[TRACK] };

    const result = runTimeTrialToFinish(fixture);
    const lapTimes = result.player.lapTimesMs;
    expect(lapTimes).toHaveLength(3);
    const qualifying = expectedQualifying(lapTimes, 15000);
    expect(qualifying.map((lap) => lap.lapNumber)).not.toContain(1);
    expect(qualifying.length).toBeGreaterThanOrEqual(1);

    expect(result.rewards.coins).toEqual(
      qualifying.map((lap) => ({
        category: 'time-trial-best',
        amount: 25,
        refId: `tt-best:${TRACK}:${result.raceId}:L${lap.lapNumber}`,
      })),
    );
    expect(result.rewards.xp).toEqual([
      {
        category: 'time-trial-completion',
        amount: 15,
        refId: `tt-complete:${result.raceId}:xp`,
      },
      ...qualifying.map((lap) => ({
        category: 'time-trial-best',
        amount: 10,
        refId: `tt-best:${TRACK}:${result.raceId}:L${lap.lapNumber}:xp`,
      })),
    ]);
    const bestLapMs = Math.min(...lapTimes);
    expect(result.newRecords).toEqual([
      { trackId: TRACK, previousBestMs: 15000, newBestMs: bestLapMs },
    ]);
    expect(save.records.bestLaps[TRACK].timeMs).toBe(bestLapMs);
    expect(save.records.bestLaps[TRACK].timeMs).toBeLessThan(baselineBefore.timeMs);
    expect(result.achievements).toEqual(['clean-race', 'new-track-record', 'new-lap-record']);
    expect(storage.setCalls).toBe(1);
    expect(result.rewards.totalCoins).toBe(qualifying.length * 25);
    expect(result.rewards.totalXp).toBe(15 + qualifying.length * 10);
  }, 30000);

  it('awards level-up coins and unlocks during Time Trial settlement in order', () => {
    const fixture = ttFixture(oneLapConfig());
    const { raceManager, saveManager, storage } = fixture;
    const save = saveManager.getSave();
    save.player.xp = 90;

    const result = runTimeTrialToFinish(fixture);
    expect(result.rewards.xp.map((entry) => entry.category)).toEqual([
      'time-trial-first',
      'time-trial-completion',
      'time-trial-best',
    ]);
    expect(result.rewards.coins.map((entry) => [entry.category, entry.amount])).toEqual([
      ['time-trial', 50],
      ['time-trial-best', 25],
      ['level-up', 50],
    ]);
    expect(result.rewards.totalCoins).toBe(125);
    expect(result.rewards.totalXp).toBe(60);
    expect(result.levelUps).toEqual([
      {
        previousLevel: 1,
        level: 2,
        coinReward: 50,
        unlockedTracks: ['city-circuit'],
        unlockedVehicles: [],
      },
    ]);
    expect(result.unlocks).toEqual({ tracks: ['city-circuit'], vehicles: [] });
    expect(result.achievements).toEqual(['clean-race', 'new-track-record', 'new-lap-record']);

    expect(save.player.coins).toBe(125);
    expect(save.player.xp).toBe(150);
    expect(save.player.level).toBe(2);
    expect(save.tracks.unlocked).toEqual([TRACK, 'city-circuit']);
    expect(save.player.totalRaces).toBe(1);
    expect(save.player.totalWins).toBe(0);
    expect(save.claimedRewards).toContain('level:2');
    expect(save.claimedRewards).toContain(`tt-first:${TRACK}`);
    expect(save.claimedRewards).toContain(`tt-first:${TRACK}:xp`);
    expect(save.claimedRewards).toContain(`tt-complete:${result.raceId}:xp`);
    expect(
      save.transactions.map((tx) => [tx.category, tx.amount, tx.balanceAfter]),
    ).toEqual([
      ['time-trial', 50, 50],
      ['time-trial-best', 25, 75],
      ['level-up', 50, 125],
    ]);
    expect(storage.setCalls).toBe(1);
    expect(result.nextRace).toEqual({
      available: true,
      mode: 'time-trial',
      trackId: 'city-circuit',
      difficulty: null,
      label: 'Next Race',
      reason: null,
    });
  }, 30000);
});

describe('RaceManager Time Trial unscored retries and abandonment', () => {
  it('writes nothing and awards nothing for an unscored Time Trial attempt', () => {
    const fixture = ttFixture(oneLapConfig());
    const { raceManager, saveManager, storage } = fixture;
    const save = saveManager.getSave();
    save.records.bestLaps[TRACK] = storedRecord(60000);

    const result = runTimeTrialToFinish(fixture, { unscoredRetry: true });
    expect(result.scored).toBe(false);
    expect(result.isUnscoredRetry).toBe(true);
    expect(result.achievements).toEqual([]);
    expect(result.rewards).toEqual({ coins: [], xp: [], totalCoins: 0, totalXp: 0 });
    expect(result.levelUps).toEqual([]);
    expect(result.newRecords).toEqual([]);
    expect(result.unlocks).toEqual({ tracks: [], vehicles: [] });
    expect(save.player).toMatchObject({
      coins: 0,
      xp: 0,
      level: 1,
      totalRaces: 0,
      totalWins: 0,
    });
    expect(save.records.bestLaps[TRACK].timeMs).toBe(60000);
    expect(save.claimedRewards).toEqual([]);
    expect(save.transactions).toEqual([]);
    expect(storage.setCalls).toBe(0);
  }, 30000);

  it('discards an unfinished Time Trial without saving, and a new run starts from a fresh baseline', () => {
    const fixture = ttFixture(fastCountdownConfig());
    const { raceManager, saveManager, storage } = fixture;
    const save = saveManager.getSave();
    const first = raceManager.startRace({
      mode: 'time-trial',
      trackId: TRACK,
      playerAutopilot: true,
    });
    advanceToRacing(fixture);
    runUntil(raceManager, (raceState) => raceState.elapsedMs > 1500, {
      maxSeconds: 5,
    });
    const midRun = raceManager.timeTrialManager.getState();
    expect(midRun.lapsEvaluated).toEqual([]);
    expect(raceManager.abort()).toBe(true);
    expect(raceManager.getRaceState()).toBeNull();
    expect(storage.setCalls).toBe(0);
    expect(save.player.coins).toBe(0);
    expect(save.player.xp).toBe(0);
    expect(save.player.totalRaces).toBe(0);
    expect(save.records.bestLaps[TRACK]).toBeUndefined();

    const second = raceManager.startRace({
      mode: 'time-trial',
      trackId: TRACK,
      playerAutopilot: true,
    });
    expect(second.raceId).not.toBe(first.raceId);
    const freshRun = raceManager.timeTrialManager.getState();
    expect(freshRun.raceId).toBe(second.raceId);
    expect(freshRun.lapsEvaluated).toEqual([]);
    expect(freshRun.lapsCompleted).toBe(0);
    expect(freshRun.baselineBestMs).toBeNull();
    expect(storage.setCalls).toBe(0);
  }, 30000);
});
