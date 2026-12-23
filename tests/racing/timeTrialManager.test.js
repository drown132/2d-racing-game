import { describe, it, expect } from 'vitest';
import config from '../../src/config/index.js';
import { TimeTrialManager } from '../../src/racing/TimeTrialManager.js';

const STORED_RECORD = Object.freeze({
  timeMs: 60000,
  vehicleId: 'starter-gt',
  mode: 'time-trial',
  achievedAt: 1_700_000_000_000,
});

function begin(manager, overrides = {}) {
  return manager.beginRun({
    raceId: 'race-tt-1',
    trackId: 'industrial-circuit',
    laps: 3,
    storedBestRecord: null,
    ...overrides,
  });
}

describe('TimeTrialManager baseline-record loading', () => {
  it('starts with no effective record and a first-completion flag when the track has no stored record', () => {
    const manager = new TimeTrialManager({ config });
    const state = begin(manager);

    expect(state.raceId).toBe('race-tt-1');
    expect(state.trackId).toBe('industrial-circuit');
    expect(state.laps).toBe(3);
    expect(state.baselineBestMs).toBeNull();
    expect(state.effectiveRecordMs).toBeNull();
    expect(state.bestLapMs).toBeNull();
    expect(state.firstCompletion).toBe(true);
    expect(state.completed).toBe(false);
    expect(state.lapsCompleted).toBe(0);
    expect(state.lapsEvaluated).toEqual([]);
  });

  it('loads the stored best lap as the effective record baseline', () => {
    const manager = new TimeTrialManager({ config });
    const state = begin(manager, { storedBestRecord: STORED_RECORD });

    expect(state.baselineBestMs).toBe(60000);
    expect(state.effectiveRecordMs).toBe(60000);
    expect(state.firstCompletion).toBe(false);
    expect(state.bestLapMs).toBeNull();
    expect(state.lapsEvaluated).toEqual([]);
  });

  it('treats missing or invalid stored records as no baseline', () => {
    for (const invalid of [
      undefined,
      null,
      {},
      { timeMs: 0 },
      { timeMs: -100 },
      { timeMs: Number.NaN },
      { timeMs: '60000' },
      '60000',
    ]) {
      const manager = new TimeTrialManager({ config });
      const state = begin(manager, { storedBestRecord: invalid });
      expect(state.baselineBestMs).toBeNull();
      expect(state.effectiveRecordMs).toBeNull();
      expect(state.firstCompletion).toBe(true);
    }
  });

  it('defaults laps to the configured Time Trial lap count and keeps a defensive state snapshot', () => {
    const manager = new TimeTrialManager({ config });
    const state = manager.beginRun({
      raceId: 'race-tt-default',
      trackId: 'industrial-circuit',
      storedBestRecord: STORED_RECORD,
    });
    expect(state.laps).toBe(config.gameplay.timeTrial.laps);
    expect(state.laps).toBe(3);

    state.lapsEvaluated.push({ lapNumber: 99, lapTimeMs: 1, qualifies: true });
    state.baselineBestMs = 1;
    state.effectiveRecordMs = 1;
    const fresh = manager.getState();
    expect(fresh.lapsEvaluated).toEqual([]);
    expect(fresh.baselineBestMs).toBe(60000);
    expect(fresh.effectiveRecordMs).toBe(60000);
  });
});

describe('TimeTrialManager lap-by-lap qualification', () => {
  it('qualifies the first lap with no baseline, then only laps faster than the effective record', () => {
    const manager = new TimeTrialManager({ config });
    begin(manager);

    const first = manager.evaluateLap(1, 65000);
    expect(first).toMatchObject({
      accepted: true,
      lapNumber: 1,
      lapId: 'race-tt-1:L1',
      lapTimeMs: 65000,
      qualifies: true,
      effectiveRecordBeforeMs: null,
      effectiveRecordMs: 65000,
    });

    const second = manager.evaluateLap(2, 66000);
    expect(second).toMatchObject({
      accepted: true,
      lapNumber: 2,
      lapId: 'race-tt-1:L2',
      lapTimeMs: 66000,
      qualifies: false,
      effectiveRecordBeforeMs: 65000,
      effectiveRecordMs: 65000,
    });

    const third = manager.evaluateLap(3, 64000);
    expect(third).toMatchObject({
      accepted: true,
      lapNumber: 3,
      lapId: 'race-tt-1:L3',
      lapTimeMs: 64000,
      qualifies: true,
      effectiveRecordBeforeMs: 65000,
      effectiveRecordMs: 64000,
    });

    const state = manager.getState();
    expect(state.lapsEvaluated.map((lap) => [lap.lapNumber, lap.qualifies])).toEqual([
      [1, true],
      [2, false],
      [3, true],
    ]);
    expect(state.bestLapMs).toBe(64000);
    expect(state.effectiveRecordMs).toBe(64000);
  });

  it('requires a stored-record lap to be strictly faster than the baseline to qualify', () => {
    const manager = new TimeTrialManager({ config });
    begin(manager, { storedBestRecord: STORED_RECORD });

    expect(manager.evaluateLap(1, 61000)).toMatchObject({
      qualifies: false,
      effectiveRecordBeforeMs: 60000,
      effectiveRecordMs: 60000,
    });
    // Equal to the stored record does not qualify.
    expect(manager.evaluateLap(2, 60000)).toMatchObject({
      qualifies: false,
      effectiveRecordBeforeMs: 60000,
      effectiveRecordMs: 60000,
    });
    // Faster than the baseline qualifies and becomes the new effective record.
    expect(manager.evaluateLap(3, 59000)).toMatchObject({
      qualifies: true,
      effectiveRecordBeforeMs: 60000,
      effectiveRecordMs: 59000,
    });

    const state = manager.getState();
    expect(state.lapsEvaluated.map((lap) => lap.qualifies)).toEqual([false, false, true]);
    expect(state.bestLapMs).toBe(59000);
    expect(state.effectiveRecordMs).toBe(59000);
    expect(state.baselineBestMs).toBe(60000);
  });

  it('updates the effective record after each successive qualifying lap', () => {
    const manager = new TimeTrialManager({ config });
    begin(manager, { storedBestRecord: STORED_RECORD });

    const l1 = manager.evaluateLap(1, 58500);
    expect(l1).toMatchObject({ qualifies: true, effectiveRecordMs: 58500 });
    const l2 = manager.evaluateLap(2, 57000);
    expect(l2).toMatchObject({
      qualifies: true,
      effectiveRecordBeforeMs: 58500,
      effectiveRecordMs: 57000,
    });
    const l3 = manager.evaluateLap(3, 57001);
    expect(l3).toMatchObject({
      qualifies: false,
      effectiveRecordBeforeMs: 57000,
      effectiveRecordMs: 57000,
    });
    expect(manager.getState().lapsEvaluated.map((lap) => lap.qualifies)).toEqual([true, true, false]);
  });

  it('allows repeated equal qualifying times only when they beat the effective record', () => {
    const manager = new TimeTrialManager({ config });
    begin(manager);
    expect(manager.evaluateLap(1, 65000).qualifies).toBe(true);
    expect(manager.evaluateLap(2, 65000).qualifies).toBe(false);
    expect(manager.evaluateLap(3, 64000).qualifies).toBe(true);
  });

  it('normalizes fractional lap times to integer milliseconds before comparing', () => {
    const manager = new TimeTrialManager({ config });
    begin(manager, { storedBestRecord: STORED_RECORD });
    const lap = manager.evaluateLap(1, 59999.6);
    expect(lap.lapTimeMs).toBe(60000);
    expect(lap.qualifies).toBe(false);
    const faster = manager.evaluateLap(2, 59000.4);
    expect(faster.lapTimeMs).toBe(59000);
    expect(faster.qualifies).toBe(true);
  });

  it('rejects evaluateLap before beginRun and ignores invalid lap times without mutating state', () => {
    const fresh = new TimeTrialManager({ config });
    expect(() => fresh.evaluateLap(1, 60000)).toThrow();
    expect(fresh.buildSettlement()).toBeNull();

    begin(fresh);
    for (const bad of [0, -10, Number.NaN, Number.POSITIVE_INFINITY, null, undefined, '60000']) {
      const result = fresh.evaluateLap(1, bad);
      expect(result.accepted).toBe(false);
      expect(result.qualifies).toBe(false);
      expect(result.reason).toBe('INVALID_LAP_TIME');
    }
    expect(fresh.getState().lapsEvaluated).toEqual([]);
    expect(fresh.getState().effectiveRecordMs).toBeNull();
    expect(fresh.getState().lapsCompleted).toBe(0);
  });
});

describe('TimeTrialManager completion and settlement data', () => {
  it('reports completion only once every configured lap is validated', () => {
    const manager = new TimeTrialManager({ config });
    begin(manager);

    expect(manager.buildSettlement()).toMatchObject({
      raceId: 'race-tt-1',
      trackId: 'industrial-circuit',
      laps: 3,
      lapsCompleted: 0,
      completed: false,
      qualifyingLaps: [],
      bestLapMs: null,
      newRecord: null,
    });

    manager.evaluateLap(1, 65000);
    expect(manager.buildSettlement()).toMatchObject({
      lapsCompleted: 1,
      completed: false,
      bestLapMs: 65000,
    });

    manager.evaluateLap(2, 64000);
    expect(manager.buildSettlement()).toMatchObject({
      lapsCompleted: 2,
      completed: false,
      bestLapMs: 64000,
    });

    manager.evaluateLap(3, 66000);
    expect(manager.buildSettlement()).toMatchObject({
      lapsCompleted: 3,
      completed: true,
      bestLapMs: 64000,
    });
  });

  it('completes a one-lap run after a single validated lap', () => {
    const manager = new TimeTrialManager({ config });
    begin(manager, { laps: 1 });
    expect(manager.buildSettlement().completed).toBe(false);
    manager.evaluateLap(1, 62000);
    expect(manager.buildSettlement()).toMatchObject({
      laps: 1,
      lapsCompleted: 1,
      completed: true,
    });
  });

  it('builds first-run qualifying laps, completion XP and new-record data with no stored baseline', () => {
    const manager = new TimeTrialManager({ config });
    begin(manager);
    manager.evaluateLap(1, 65000);
    manager.evaluateLap(2, 66000);
    manager.evaluateLap(3, 63000);

    const settlement = manager.buildSettlement();
    expect(settlement.completed).toBe(true);
    expect(settlement.lapsCompleted).toBe(3);
    expect(settlement.baselineBestMs).toBeNull();
    expect(settlement.firstCompletion).toBe(true);
    expect(settlement.bestLapMs).toBe(63000);
    expect(settlement.effectiveRecordMs).toBe(63000);
    expect(settlement.qualifyingLaps).toEqual([
      { lapNumber: 1, lapId: 'race-tt-1:L1', lapTimeMs: 65000 },
      { lapNumber: 3, lapId: 'race-tt-1:L3', lapTimeMs: 63000 },
    ]);
    expect(settlement.completionXp).toEqual({
      category: 'time-trial-completion',
      amount: config.economy.timeTrialRewards.completionXp,
      refId: 'tt-complete:race-tt-1:xp',
    });
    expect(settlement.completionXp.amount).toBe(15);
    expect(settlement.newRecord).toEqual({
      trackId: 'industrial-circuit',
      previousBestMs: null,
      newBestMs: 63000,
    });
  });

  it('builds qualifying laps and a new record against an existing stored baseline', () => {
    const manager = new TimeTrialManager({ config });
    begin(manager, { storedBestRecord: STORED_RECORD });
    manager.evaluateLap(1, 61000);
    manager.evaluateLap(2, 59500);
    manager.evaluateLap(3, 59000);

    const settlement = manager.buildSettlement();
    expect(settlement.firstCompletion).toBe(false);
    expect(settlement.baselineBestMs).toBe(60000);
    expect(settlement.effectiveRecordMs).toBe(59000);
    expect(settlement.bestLapMs).toBe(59000);
    expect(settlement.qualifyingLaps).toEqual([
      { lapNumber: 2, lapId: 'race-tt-1:L2', lapTimeMs: 59500 },
      { lapNumber: 3, lapId: 'race-tt-1:L3', lapTimeMs: 59000 },
    ]);
    expect(settlement.newRecord).toEqual({
      trackId: 'industrial-circuit',
      previousBestMs: 60000,
      newBestMs: 59000,
    });
    expect(settlement.completionXp.refId).toBe('tt-complete:race-tt-1:xp');
  });

  it('reports no qualifying laps and no new record when every lap is slower than the stored baseline', () => {
    const manager = new TimeTrialManager({ config });
    begin(manager, { storedBestRecord: STORED_RECORD });
    manager.evaluateLap(1, 61000);
    manager.evaluateLap(2, 62000);
    manager.evaluateLap(3, 63000);

    const settlement = manager.buildSettlement();
    expect(settlement.completed).toBe(true);
    expect(settlement.firstCompletion).toBe(false);
    expect(settlement.bestLapMs).toBe(61000);
    expect(settlement.effectiveRecordMs).toBe(60000);
    expect(settlement.qualifyingLaps).toEqual([]);
    expect(settlement.newRecord).toBeNull();
    expect(settlement.completionXp).toMatchObject({
      category: 'time-trial-completion',
      amount: 15,
      refId: 'tt-complete:race-tt-1:xp',
    });
  });

  it('does not report a new record when a lap merely equals the stored baseline', () => {
    const manager = new TimeTrialManager({ config });
    begin(manager, { storedBestRecord: STORED_RECORD });
    manager.evaluateLap(1, 60000);
    manager.evaluateLap(2, 60500);
    manager.evaluateLap(3, 60500);

    const settlement = manager.buildSettlement();
    expect(settlement.qualifyingLaps).toEqual([]);
    expect(settlement.newRecord).toBeNull();
    expect(settlement.bestLapMs).toBe(60000);
    expect(settlement.effectiveRecordMs).toBe(60000);
  });
});

describe('TimeTrialManager independent per-track runs', () => {
  it('resets all run state between tracks and keeps track-specific records separate', () => {
    const manager = new TimeTrialManager({ config });

    begin(manager);
    manager.evaluateLap(1, 65000);
    manager.evaluateLap(2, 64000);
    manager.evaluateLap(3, 63000);
    const industrial = manager.buildSettlement();
    expect(industrial.trackId).toBe('industrial-circuit');
    expect(industrial.newRecord).toEqual({
      trackId: 'industrial-circuit',
      previousBestMs: null,
      newBestMs: 63000,
    });

    // A new run on another track does not inherit the previous track's laps or record.
    const cityState = manager.beginRun({
      raceId: 'race-tt-2',
      trackId: 'city-circuit',
      laps: 2,
      storedBestRecord: null,
    });
    expect(cityState).toMatchObject({
      raceId: 'race-tt-2',
      trackId: 'city-circuit',
      laps: 2,
      baselineBestMs: null,
      effectiveRecordMs: null,
      bestLapMs: null,
      lapsCompleted: 0,
      firstCompletion: true,
    });
    expect(cityState.lapsEvaluated).toEqual([]);

    const cityLap1 = manager.evaluateLap(1, 70000);
    expect(cityLap1.lapId).toBe('race-tt-2:L1');
    expect(cityLap1.qualifies).toBe(true);
    manager.evaluateLap(2, 68000);
    const city = manager.buildSettlement();
    expect(city).toMatchObject({
      raceId: 'race-tt-2',
      trackId: 'city-circuit',
      laps: 2,
      lapsCompleted: 2,
      completed: true,
      firstCompletion: true,
      bestLapMs: 68000,
    });
    expect(city.qualifyingLaps).toEqual([
      { lapNumber: 1, lapId: 'race-tt-2:L1', lapTimeMs: 70000 },
      { lapNumber: 2, lapId: 'race-tt-2:L2', lapTimeMs: 68000 },
    ]);
    expect(city.newRecord).toEqual({
      trackId: 'city-circuit',
      previousBestMs: null,
      newBestMs: 68000,
    });

    // A follow-up run on the first track uses the record passed by the caller.
    begin(manager, {
      raceId: 'race-tt-3',
      trackId: 'industrial-circuit',
      storedBestRecord: {
        timeMs: industrial.newRecord.newBestMs,
        vehicleId: 'starter-gt',
        mode: 'time-trial',
        achievedAt: 1_700_000_000_000,
      },
    });
    manager.evaluateLap(1, 62000);
    manager.evaluateLap(2, 62000);
    manager.evaluateLap(3, 62000);
    const followUp = manager.buildSettlement();
    expect(followUp.trackId).toBe('industrial-circuit');
    expect(followUp.firstCompletion).toBe(false);
    expect(followUp.qualifyingLaps).toEqual([
      { lapNumber: 1, lapId: 'race-tt-3:L1', lapTimeMs: 62000 },
    ]);
    expect(followUp.newRecord).toEqual({
      trackId: 'industrial-circuit',
      previousBestMs: 63000,
      newBestMs: 62000,
    });
  });

  it('reads reward values for completion XP from the injected config', () => {
    const cfg = JSON.parse(JSON.stringify(config));
    cfg.economy.timeTrialRewards.completionXp = 21;
    const manager = new TimeTrialManager({ config: cfg });
    begin(manager);
    expect(manager.buildSettlement().completionXp).toEqual({
      category: 'time-trial-completion',
      amount: 21,
      refId: 'tt-complete:race-tt-1:xp',
    });
  });
});
