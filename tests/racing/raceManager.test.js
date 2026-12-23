import { describe, it, expect } from 'vitest';
import config from '../../src/config/index.js';
import {
  createRaceFixture,
  fastCountdownConfig,
  advanceToRacing,
  runUntil,
  drivePlayerAcrossFinish,
  stepRace,
  DT,
  ZERO_CONTROLS,
} from '../helpers/raceHelpers.js';

const NO_NEXT_TRACK_REASON =
  'No next unlocked track — unlock another track or return to the menu.';
const START_TIME = 1_700_000_000_000;

function playerOf(state) {
  return state.vehicles.find((vehicle) => vehicle.isPlayer);
}

function eventsNamed(fixture, name) {
  return fixture.events.filter((entry) => entry.event === name);
}

describe('RaceManager countdown and six-car setup', () => {
  it('spawns five rivals in order plus the player on slot 6 and freezes the field through 3-2-1-GO', () => {
    const fixture = createRaceFixture({ cfg: fastCountdownConfig() });
    const { raceManager, events, storage } = fixture;
    const state = raceManager.startRace({
      mode: 'circuit',
      trackId: 'industrial-circuit',
      difficulty: 'normal',
      laps: 1,
    });

    expect(state.mode).toBe('circuit');
    expect(state.trackId).toBe('industrial-circuit');
    expect(state.difficulty).toBe('normal');
    expect(state.laps).toBe(1);
    expect(state.aiCount).toBe(5);
    expect(state.playerVehicleId).toBe('player');
    expect(state.scored).toBe(true);
    expect(state.isUnscoredRetry).toBe(false);
    expect(state.status).toBe('countdown');
    expect(state.elapsedMs).toBe(0);
    expect(state.countdown).toMatchObject({ status: 'counting', tick: 3 });
    expect(state.result).toBeNull();
    expect(state.nextRace).toBeNull();
    expect(state.notifications).toEqual([]);
    expect(state.builtTrack.id).toBe('industrial-circuit');

    const built = state.builtTrack;
    const aiCars = state.vehicles.filter((vehicle) => vehicle.isAI);
    const player = playerOf(state);
    expect(state.vehicles).toHaveLength(6);
    expect(aiCars).toHaveLength(5);
    expect(player).toBeTruthy();
    for (let i = 0; i < config.economy.rivals.length; i += 1) {
      const rival = config.economy.rivals[i];
      const car = aiCars[i];
      expect(car.id).toBe(rival.id);
      expect(car.rivalId).toBe(rival.id);
      expect(car.competitorId).toBe(rival.id);
      expect(car.name).toBe(rival.name);
      expect(car.vehicleId).toBe(rival.vehicleId);
      expect(car.x).toBeCloseTo(built.gridSlots[i].x, 6);
      expect(car.y).toBeCloseTo(built.gridSlots[i].y, 6);
      expect(car.angle).toBeCloseTo(built.gridSlots[i].angle, 6);
      expect(car.nitro.energy).toBe(0);
      expect(car.upgrades).toEqual({
        engine: 0,
        tires: 0,
        handling: 0,
        brakes: 0,
        nitro: 0,
        boost: 0,
      });
      expect(car.damage).toBe(0);
      const base = config.vehicles[rival.vehicleId];
      expect(car.effectiveStats.maxSpeed).toBeCloseTo(base.maxSpeed, 6);
      expect(car.effectiveStats.acceleration).toBeCloseTo(base.acceleration, 6);
    }
    expect(player.x).toBeCloseTo(built.gridSlots[5].x, 6);
    expect(player.y).toBeCloseTo(built.gridSlots[5].y, 6);
    expect(player.angle).toBeCloseTo(built.gridSlots[5].angle, 6);
    expect(player.nitro.energy).toBe(player.nitro.capacity);
    expect(player.nitro.energy).toBeGreaterThan(0);
    expect(player.vehicleId).toBe('starter-gt');

    const started = eventsNamed(fixture, 'race:started');
    expect(started).toHaveLength(1);
    expect(started[0].payload).toMatchObject({
      raceId: state.raceId,
      mode: 'circuit',
      trackId: 'industrial-circuit',
      scored: true,
    });
    expect(eventsNamed(fixture, 'countdown:tick').map((e) => e.payload.tick)).toEqual([3]);

    const startPositions = new Map(
      state.vehicles.map((vehicle) => [vehicle.id, { x: vehicle.x, y: vehicle.y, angle: vehicle.angle }]),
    );
    const nitroAtStart = player.nitro.energy;
    const controls = { throttle: 1, brake: 0, steer: 1, nitro: true };

    const first = raceManager.update(0.05, controls);
    expect(first.status).toBe('countdown');
    expect(state.status).toBe('countdown');
    expect(state.countdown.tick).toBe(2);
    expect(state.elapsedMs).toBe(0);
    expect(eventsNamed(fixture, 'countdown:tick').map((e) => e.payload.tick)).toEqual([3, 2]);

    const second = raceManager.update(0.05, controls);
    expect(second.status).toBe('countdown');
    expect(state.countdown.tick).toBe(1);
    expect(state.elapsedMs).toBe(0);

    const go = raceManager.update(0.05, controls);
    expect(go).toMatchObject({ status: 'racing', tick: null, go: true });
    expect(state.status).toBe('racing');
    expect(state.elapsedMs).toBe(0);
    expect(state.countdown).toEqual({
      status: 'go',
      tick: null,
      stepRemainingMs: 0,
      goRemainingMs: 50,
    });
    expect(eventsNamed(fixture, 'countdown:tick').map((e) => e.payload.tick)).toEqual([3, 2, 1]);
    const goEvents = eventsNamed(fixture, 'race:go');
    expect(goEvents).toHaveLength(1);
    expect(goEvents[0].payload).toEqual({ raceId: state.raceId });

    for (const vehicle of state.vehicles) {
      const expected = startPositions.get(vehicle.id);
      expect(vehicle.x).toBeCloseTo(expected.x, 9);
      expect(vehicle.y).toBeCloseTo(expected.y, 9);
      expect(vehicle.angle).toBeCloseTo(expected.angle, 9);
      expect(vehicle.controls).toEqual({ throttle: 0, brake: 0, steer: 0, nitro: false });
    }
    expect(player.nitro.energy).toBe(nitroAtStart);
    expect(storage.setCalls).toBe(0);

    // The first racing step runs the pipeline with the timer starting at 0.
    const startX = player.x;
    const startY = player.y;
    const racing = raceManager.update(0.05, {
      throttle: 1,
      brake: 0,
      steer: 0,
      nitro: false,
    });
    expect(racing.status).toBe('racing');
    expect(state.elapsedMs).toBe(50);
    expect(state.countdown.goRemainingMs).toBe(0);
    expect(player.speed).toBeGreaterThan(0);
    expect(Math.hypot(player.x - startX, player.y - startY)).toBeGreaterThan(0);
    expect(eventsNamed(fixture, 'race:go')).toHaveLength(1);

    const telemetry = raceManager.getPlayerTelemetry();
    expect(telemetry.raceId).toBe(state.raceId);
    expect(telemetry.status).toBe('racing');
    expect(telemetry.elapsedMs).toBe(50);
    expect(telemetry.player.id).toBe('player');
  });
});

describe('RaceManager finish order, results and scored settlement', () => {
  it('finishes all AI cars in order, then settles a 6th-place finish exactly once with no record or level-up', () => {
    const fixture = createRaceFixture({ cfg: fastCountdownConfig() });
    const { raceManager, saveManager, storage } = fixture;
    saveManager.getSave().records.bestLaps['industrial-circuit'] = {
      timeMs: 1,
      vehicleId: 'starter-gt',
      mode: 'circuit',
      achievedAt: START_TIME,
    };

    raceManager.startRace({
      mode: 'circuit',
      trackId: 'industrial-circuit',
      difficulty: 'normal',
      laps: 1,
      aiCount: 5,
    });
    advanceToRacing(fixture);
    const aiDone = runUntil(
      raceManager,
      (state) => state.vehicles.filter((vehicle) => vehicle.isAI).every((vehicle) => vehicle.finished),
      { maxSeconds: 60 },
    );
    expect(aiDone.reached).toBe(true);

    const state = raceManager.getRaceState();
    const aiCars = state.vehicles.filter((vehicle) => vehicle.isAI);
    const ordered = aiCars.slice().sort((a, b) => a.finishOrder - b.finishOrder);
    expect(ordered.map((car) => car.finishOrder)).toEqual([1, 2, 3, 4, 5]);
    for (let i = 1; i < ordered.length; i += 1) {
      expect(ordered[i].finishTimeMs).toBeGreaterThanOrEqual(ordered[i - 1].finishTimeMs);
    }
    expect(ordered.map((car) => car.position)).toEqual([1, 2, 3, 4, 5]);
    for (const car of ordered) {
      expect(car.finished).toBe(true);
      expect(car.lapsCompleted).toBe(1);
      expect(car.lapTimesMs).toHaveLength(1);
      // AI cars never boost and end with no nitro energy.
      expect(car.nitro.active).toBe(false);
      expect(car.nitro.energy).toBe(0);
      // With the real DamageSystem wired, AI contact adds cumulative damage
      // within the 0..100 cap and the state matches the rounded percentage.
      expect(car.damage).toBeGreaterThanOrEqual(0);
      expect(car.damage).toBeLessThanOrEqual(100);
      expect(['clean', 'minor', 'heavy', 'critical']).toContain(car.damageState);
    }
    expect(playerOf(state).position).toBe(6);
    expect(state.status).toBe('racing');
    expect(state.result).toBeNull();
    expect(storage.setCalls).toBe(0);

    const finish = drivePlayerAcrossFinish(fixture, { laps: 1 });
    expect(finish.reached).toBe(true);
    expect(state.status).toBe('finished');

    const result = state.result;
    expect(result).toBeTruthy();
    expect(result.raceId).toBe(state.raceId);
    expect(result.mode).toBe('circuit');
    expect(result.trackId).toBe('industrial-circuit');
    expect(result.difficulty).toBe('normal');
    expect(result.laps).toBe(1);
    expect(result.scored).toBe(true);
    expect(result.isUnscoredRetry).toBe(false);
    expect(result.championship).toBeNull();

    const player = playerOf(state);
    // A six-car race with the real DamageSystem produces contact damage on the
    // player as well; the result reports the carried runtime damage verbatim
    // and the garage persists it rounded to two decimals at scored settlement.
    const damageAtEnd = player.damage;
    expect(damageAtEnd).toBeGreaterThan(0);
    expect(damageAtEnd).toBeLessThanOrEqual(100);
    expect(result.player).toEqual({
      position: 6,
      totalTimeMs: player.finishTimeMs,
      lapTimesMs: player.lapTimesMs,
      bestLapMs: player.lapTimesMs[0],
      damageAtEnd,
      vehicleId: 'starter-gt',
    });
    expect(saveManager.getSave().garage.damage['starter-gt']).toBe(
      Math.round(damageAtEnd * 100) / 100,
    );
    expect(result.player.lapTimesMs).toHaveLength(1);
    expect(result.player.bestLapMs).toBe(result.player.totalTimeMs);

    expect(result.standings).toHaveLength(6);
    expect(result.standings.map((row) => row.position)).toEqual([1, 2, 3, 4, 5, 6]);
    for (let i = 0; i < 5; i += 1) {
      const row = result.standings[i];
      expect(row.isPlayer).toBe(false);
      expect(row.competitorId).toBe(ordered[i].competitorId);
      expect(row.name).toBe(ordered[i].name);
      expect(row.vehicleId).toBe(ordered[i].vehicleId);
      expect(row.lapsCompleted).toBe(1);
      expect(row.totalTimeMs).toBe(ordered[i].finishTimeMs);
    }
    const playerRow = result.standings[5];
    expect(playerRow).toEqual({
      competitorId: 'player',
      name: config.vehicles['starter-gt'].name,
      vehicleId: 'starter-gt',
      position: 6,
      lapsCompleted: 1,
      totalTimeMs: player.finishTimeMs,
      isPlayer: true,
    });

    // Contact added damage, so the clean-race achievement is withheld.
    expect(result.achievements).toEqual([]);
    expect(result.levelUps).toEqual([]);
    expect(result.newRecords).toEqual([]);
    expect(result.unlocks).toEqual({ tracks: [], vehicles: [] });

    const completionRef = `race:${state.raceId}:completion`;
    const lapsRef = `race:${state.raceId}:laps`;
    const xpRef = `race:${state.raceId}:xp`;
    expect(result.rewards).toEqual({
      coins: [
        { category: 'race-completion', amount: 30, refId: completionRef },
        { category: 'race-lap', amount: 8, refId: lapsRef },
      ],
      xp: [{ category: 'race-xp', amount: 40, refId: xpRef }],
      totalCoins: 38,
      totalXp: 40,
    });
    expect(result.nextRace).toEqual({
      available: false,
      mode: 'circuit',
      trackId: null,
      difficulty: 'normal',
      label: 'Next Race',
      reason: NO_NEXT_TRACK_REASON,
    });

    const save = saveManager.getSave();
    expect(save.player.coins).toBe(38);
    expect(save.player.xp).toBe(40);
    expect(save.player.level).toBe(1);
    expect(save.player.totalRaces).toBe(1);
    expect(save.player.totalWins).toBe(0);
    expect(save.records.bestLaps['industrial-circuit'].timeMs).toBe(1);
    expect(save.claimedRewards).toEqual([completionRef, lapsRef, xpRef]);
    expect(save.transactions.map((tx) => [tx.category, tx.amount, tx.balanceAfter])).toEqual([
      ['race-completion', 30, 30],
      ['race-lap', 8, 38],
    ]);
    expect(storage.setCalls).toBe(1);

    const finishedEvents = eventsNamed(fixture, 'race:finished');
    expect(finishedEvents).toHaveLength(1);
    expect(finishedEvents[0].payload.result).toEqual(result);
    const playerLaps = eventsNamed(fixture, 'lap:completed').filter(
      (entry) => entry.payload.isPlayer,
    );
    expect(playerLaps).toHaveLength(1);

    // Idempotent by raceId: settling or updating again changes nothing.
    const repeat = raceManager.finishRace();
    expect(repeat).toEqual(result);
    expect(raceManager.update(DT, ZERO_CONTROLS)).toMatchObject({ status: 'finished' });
    expect(raceManager.getSnapshot().result).toEqual(result);
    expect(storage.setCalls).toBe(1);
    expect(eventsNamed(fixture, 'race:finished')).toHaveLength(1);
    expect(save.player.coins).toBe(38);
    expect(save.player.xp).toBe(40);
    expect(save.player.totalRaces).toBe(1);
    expect(save.claimedRewards).toEqual([completionRef, lapsRef, xpRef]);
    expect(save.transactions).toHaveLength(2);
  });

  it('settles a solo 5-lap Normal win with level-up coins, unlock, record, achievements and next race', () => {
    const fixture = createRaceFixture({ cfg: fastCountdownConfig() });
    const { raceManager, saveManager, storage } = fixture;
    const state = raceManager.startRace({
      mode: 'circuit',
      trackId: 'industrial-circuit',
      difficulty: 'normal',
      laps: 5,
      aiCount: 0,
      playerAutopilot: true,
    });
    expect(state.aiCount).toBe(0);
    expect(state.vehicles).toHaveLength(1);
    const player = playerOf(state);
    expect(player.x).toBeCloseTo(state.builtTrack.gridSlots[5].x, 6);
    expect(player.y).toBeCloseTo(state.builtTrack.gridSlots[5].y, 6);

    advanceToRacing(fixture);
    const done = runUntil(
      raceManager,
      (raceState, last) => raceState.status === 'finished' || (last && last.status === 'finished'),
      { maxSeconds: 200 },
    );
    expect(done.reached).toBe(true);
    expect(state.status).toBe('finished');

    const result = state.result;
    expect(result.raceId).toBe(state.raceId);
    expect(result.scored).toBe(true);
    expect(result.championship).toBeNull();
    expect(result.player.position).toBe(1);
    expect(result.player.vehicleId).toBe('starter-gt');
    expect(result.player.damageAtEnd).toBe(0);
    expect(result.player.totalTimeMs).toBe(player.finishTimeMs);
    expect(result.player.totalTimeMs).toBeGreaterThan(0);
    expect(result.player.lapTimesMs).toHaveLength(5);
    for (const lap of result.player.lapTimesMs) {
      expect(Number.isInteger(lap)).toBe(true);
      expect(lap).toBeGreaterThan(0);
    }
    expect(result.player.bestLapMs).toBe(Math.min(...result.player.lapTimesMs));

    expect(result.standings).toHaveLength(1);
    expect(result.standings[0]).toEqual({
      competitorId: 'player',
      name: config.vehicles['starter-gt'].name,
      vehicleId: 'starter-gt',
      position: 1,
      lapsCompleted: 5,
      totalTimeMs: result.player.totalTimeMs,
      isPlayer: true,
    });

    expect(result.achievements).toHaveLength(4);
    expect(result.achievements).toEqual(
      expect.arrayContaining(['win', 'podium', 'clean-race', 'new-track-record']),
    );

    const completionRef = `race:${state.raceId}:completion`;
    const lapsRef = `race:${state.raceId}:laps`;
    const winRef = `race:${state.raceId}:win`;
    const xpRef = `race:${state.raceId}:xp`;
    expect(result.rewards.coins).toEqual([
      { category: 'race-completion', amount: 30, refId: completionRef },
      { category: 'race-lap', amount: 40, refId: lapsRef },
      { category: 'race-win', amount: 60, refId: winRef },
      { category: 'level-up', amount: 50, refId: 'level:2' },
    ]);
    expect(result.rewards.xp).toEqual([{ category: 'race-xp', amount: 100, refId: xpRef }]);
    expect(result.rewards.totalCoins).toBe(180);
    expect(result.rewards.totalXp).toBe(100);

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
    expect(result.newRecords).toEqual([
      {
        trackId: 'industrial-circuit',
        previousBestMs: null,
        newBestMs: result.player.bestLapMs,
      },
    ]);
    expect(result.nextRace).toEqual({
      available: true,
      mode: 'circuit',
      trackId: 'city-circuit',
      difficulty: 'normal',
      label: 'Next Race',
      reason: null,
    });

    const save = saveManager.getSave();
    expect(save.player.coins).toBe(180);
    expect(save.player.xp).toBe(100);
    expect(save.player.level).toBe(2);
    expect(save.player.totalRaces).toBe(1);
    expect(save.player.totalWins).toBe(1);
    expect(save.tracks.unlocked).toEqual(['industrial-circuit', 'city-circuit']);
    expect(save.records.bestLaps['industrial-circuit']).toEqual({
      timeMs: result.player.bestLapMs,
      vehicleId: 'starter-gt',
      mode: 'circuit',
      achievedAt: START_TIME,
    });
    expect(save.claimedRewards).toEqual([completionRef, lapsRef, winRef, xpRef, 'level:2']);
    expect(
      save.transactions.map((tx) => [tx.category, tx.amount, tx.balanceAfter, tx.refId]),
    ).toEqual([
      ['race-completion', 30, 30, completionRef],
      ['race-lap', 40, 70, lapsRef],
      ['race-win', 60, 130, winRef],
      ['level-up', 50, 180, 'level:2'],
    ]);
    expect(storage.setCalls).toBe(1);

    expect(state.notifications).toEqual(Array(5).fill('LAP BONUS +8'));
    expect(eventsNamed(fixture, 'race:finished')).toHaveLength(1);
    expect(eventsNamed(fixture, 'race:go')).toHaveLength(1);
    expect(eventsNamed(fixture, 'lap:completed').filter((e) => e.payload.isPlayer)).toHaveLength(5);

    // Re-settling the same raceId cannot duplicate rewards.
    expect(raceManager.finishRace()).toEqual(result);
    expect(storage.setCalls).toBe(1);
    expect(save.player.coins).toBe(180);
    expect(save.player.xp).toBe(100);
    expect(save.transactions).toHaveLength(4);
    expect(eventsNamed(fixture, 'race:finished')).toHaveLength(1);
  }, 30000);
});

describe('RaceManager NextRaceInfo rules', () => {
  it('advances to the next unlocked track after the current one, skipping locked tracks', () => {
    const fixture = createRaceFixture({ cfg: fastCountdownConfig() });
    const { raceManager, saveManager, storage } = fixture;
    const save = saveManager.getSave();
    save.player.xp = 700;
    save.player.level = 5;
    save.tracks.unlocked = ['industrial-circuit', 'city-circuit', 'night-circuit'];

    raceManager.startRace({
      mode: 'circuit',
      trackId: 'city-circuit',
      difficulty: 'hard',
      laps: 1,
      aiCount: 0,
    });
    advanceToRacing(fixture);
    expect(drivePlayerAcrossFinish(fixture, { laps: 1 }).reached).toBe(true);
    const result = raceManager.getRaceState().result;
    expect(result.player.position).toBe(1);
    expect(result.levelUps).toEqual([]);
    expect(result.nextRace).toEqual({
      available: true,
      mode: 'circuit',
      trackId: 'night-circuit',
      difficulty: 'hard',
      label: 'Next Race',
      reason: null,
    });
    expect(storage.setCalls).toBe(1);
    expect(save.player.xp).toBe(825);
    expect(save.records.bestLaps['city-circuit'].timeMs).toBe(result.player.bestLapMs);
  });

  it('disables Next Race with a visible reason when no following track is unlocked', () => {
    const fixture = createRaceFixture({ cfg: fastCountdownConfig() });
    const { raceManager, saveManager, storage } = fixture;
    const save = saveManager.getSave();
    save.player.xp = 2200;
    save.player.level = 9;
    save.tracks.unlocked = config.economy.trackOrder.slice();

    raceManager.startRace({
      mode: 'circuit',
      trackId: 'technical-raceway',
      difficulty: 'easy',
      laps: 1,
      aiCount: 0,
    });
    advanceToRacing(fixture);
    expect(drivePlayerAcrossFinish(fixture, { laps: 1 }).reached).toBe(true);
    const result = raceManager.getRaceState().result;
    expect(result.player.position).toBe(1);
    expect(result.levelUps).toEqual([]);
    expect(result.nextRace).toEqual({
      available: false,
      mode: 'circuit',
      trackId: null,
      difficulty: 'easy',
      label: 'Next Race',
      reason: NO_NEXT_TRACK_REASON,
    });
    expect(storage.setCalls).toBe(1);
    expect(save.player.xp).toBe(2280);
  });
});

describe('RaceManager unscored retries, restart and abandonment', () => {
  it('writes nothing and awards nothing for an unscored championship retry, including restart and final event', () => {
    const fixture = createRaceFixture({ cfg: fastCountdownConfig() });
    const { raceManager, saveManager, storage } = fixture;
    const saveBefore = JSON.stringify(saveManager.getSave());

    const first = raceManager.startRace({
      mode: 'championship',
      trackId: 'industrial-circuit',
      difficulty: 'hard',
      laps: 1,
      aiCount: 0,
      unscoredRetry: true,
      championship: { runId: 'run-abc', eventIndex: 0, isFinalEvent: false },
      playerAutopilot: true,
    });
    expect(first.scored).toBe(false);
    expect(first.isUnscoredRetry).toBe(true);
    expect(first.championship).toEqual({ runId: 'run-abc', eventIndex: 0, isFinalEvent: false });

    const restarted = raceManager.restart();
    expect(restarted.raceId).not.toBe(first.raceId);
    expect(restarted.scored).toBe(false);
    expect(restarted.isUnscoredRetry).toBe(true);
    expect(restarted.mode).toBe('championship');
    expect(restarted.trackId).toBe('industrial-circuit');
    expect(restarted.difficulty).toBe('hard');
    expect(restarted.laps).toBe(1);
    expect(restarted.aiCount).toBe(0);
    expect(restarted.championship).toEqual({
      runId: 'run-abc',
      eventIndex: 0,
      isFinalEvent: false,
    });
    expect(eventsNamed(fixture, 'race:aborted')).toHaveLength(1);

    advanceToRacing(fixture);
    const finish = drivePlayerAcrossFinish(fixture, { laps: 1 });
    expect(finish.reached).toBe(true);
    const state = raceManager.getRaceState();
    const result = state.result;
    expect(result.scored).toBe(false);
    expect(result.isUnscoredRetry).toBe(true);
    expect(result.mode).toBe('championship');
    expect(result.championship).toEqual({
      runId: 'run-abc',
      eventIndex: 0,
      isFinalEvent: false,
    });
    expect(result.player.position).toBe(1);
    expect(result.player.totalTimeMs).toBeGreaterThan(0);
    expect(result.player.lapTimesMs).toHaveLength(1);
    expect(result.standings).toHaveLength(1);
    expect(result.rewards).toEqual({ coins: [], xp: [], totalCoins: 0, totalXp: 0 });
    expect(result.levelUps).toEqual([]);
    expect(result.newRecords).toEqual([]);
    expect(result.unlocks).toEqual({ tracks: [], vehicles: [] });
    expect(result.achievements).toEqual([]);
    expect(result.nextRace).toEqual({
      available: true,
      mode: 'championship',
      trackId: config.economy.championship.events[1],
      difficulty: 'hard',
      label: 'Next Race',
      reason: null,
    });
    expect(state.notifications).toEqual([]);
    expect(storage.setCalls).toBe(0);
    expect(JSON.stringify(saveManager.getSave())).toBe(saveBefore);

    // Unscored retry of the final event points at Final Standings.
    const finalEvent = raceManager.startRace({
      mode: 'championship',
      trackId: config.economy.championship.events[2],
      difficulty: 'normal',
      laps: 1,
      aiCount: 0,
      unscoredRetry: true,
      championship: { runId: 'run-abc', eventIndex: 2, isFinalEvent: true },
    });
    expect(finalEvent.isUnscoredRetry).toBe(true);
    advanceToRacing(fixture);
    expect(drivePlayerAcrossFinish(fixture, { laps: 1 }).reached).toBe(true);
    const finalResult = raceManager.getRaceState().result;
    expect(finalResult.scored).toBe(false);
    expect(finalResult.rewards.totalCoins).toBe(0);
    expect(finalResult.rewards.totalXp).toBe(0);
    expect(finalResult.nextRace).toEqual({
      available: true,
      mode: 'championship',
      trackId: null,
      difficulty: 'normal',
      label: 'Final Standings',
      reason: null,
    });
    expect(storage.setCalls).toBe(0);
    expect(JSON.stringify(saveManager.getSave())).toBe(saveBefore);
  });

  it('abandons an in-progress scored race without saving or awarding anything', () => {
    const fixture = createRaceFixture({ cfg: fastCountdownConfig() });
    const { raceManager, saveManager, storage } = fixture;
    raceManager.startRace({
      mode: 'circuit',
      trackId: 'industrial-circuit',
      difficulty: 'normal',
      laps: 1,
      aiCount: 5,
    });
    advanceToRacing(fixture);
    stepRace(raceManager, 0.5, ZERO_CONTROLS);
    expect(raceManager.getRaceState().elapsedMs).toBeGreaterThan(0);
    const saveBefore = JSON.stringify(saveManager.getSave());

    expect(raceManager.abort()).toBe(true);
    expect(raceManager.getRaceState()).toBeNull();
    expect(raceManager.getSnapshot()).toBeNull();
    expect(raceManager.getPlayerTelemetry()).toBeNull();
    expect(raceManager.update(DT, ZERO_CONTROLS)).toEqual({ status: 'idle' });
    expect(eventsNamed(fixture, 'race:aborted')).toHaveLength(1);
    expect(eventsNamed(fixture, 'race:finished')).toHaveLength(0);
    expect(storage.setCalls).toBe(0);
    expect(JSON.stringify(saveManager.getSave())).toBe(saveBefore);
  });
});
