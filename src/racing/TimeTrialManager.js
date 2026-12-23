// Per-run Time Trial context (contracts/module-contracts.md §5, data-model §5.6).
// Tracks the stored baseline best lap for the track, evaluates each completed
// lap against the effective record, and produces settlement instructions for
// RaceManager. Never touches SaveManager directly.

import defaultConfig from '../config/index.js';

function positiveIntegerOr(value, fallback) {
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

function normalizeStoredBestMs(record) {
  const timeMs = record && typeof record === 'object' ? record.timeMs : null;
  if (typeof timeMs !== 'number' || !Number.isFinite(timeMs) || timeMs <= 0) return null;
  const rounded = Math.round(timeMs);
  return rounded > 0 ? rounded : null;
}

export class TimeTrialManager {
  constructor({ config: cfg = defaultConfig } = {}) {
    this.config = cfg;
    this.run = null;
  }

  beginRun({ raceId, trackId, laps, storedBestRecord = null } = {}) {
    const defaultLaps = this.config.gameplay?.timeTrial?.laps ?? 3;
    const baselineBestMs = normalizeStoredBestMs(storedBestRecord);
    this.run = {
      raceId: typeof raceId === 'string' && raceId.length > 0 ? raceId : 'race-tt',
      trackId: typeof trackId === 'string' && trackId.length > 0 ? trackId : 'industrial-circuit',
      laps: positiveIntegerOr(laps, defaultLaps),
      baselineBestMs,
      effectiveRecordMs: baselineBestMs,
      bestLapMs: null,
      firstCompletion: baselineBestMs === null,
      lapsCompleted: 0,
      completed: false,
      lapsEvaluated: [],
    };
    return this.getState();
  }

  reset() {
    this.run = null;
  }

  getState() {
    if (!this.run) return null;
    const run = this.run;
    return {
      raceId: run.raceId,
      trackId: run.trackId,
      laps: run.laps,
      baselineBestMs: run.baselineBestMs,
      effectiveRecordMs: run.effectiveRecordMs,
      bestLapMs: run.bestLapMs,
      firstCompletion: run.firstCompletion,
      lapsCompleted: run.lapsCompleted,
      completed: run.completed,
      lapsEvaluated: run.lapsEvaluated.map((lap) => ({ ...lap })),
    };
  }

  evaluateLap(lapNumber, lapTimeMs) {
    const run = this.run;
    if (!run) throw new Error('TimeTrialManager.evaluateLap() called before beginRun()');

    const effectiveRecordBeforeMs = run.effectiveRecordMs;
    const rejected = (reason) => ({
      accepted: false,
      lapNumber,
      lapId: null,
      lapTimeMs,
      qualifies: false,
      effectiveRecordBeforeMs,
      effectiveRecordMs: run.effectiveRecordMs,
      reason,
    });

    if (!Number.isInteger(lapNumber) || lapNumber < 1) {
      return rejected('INVALID_LAP_NUMBER');
    }
    if (run.lapsEvaluated.some((entry) => entry.lapNumber === lapNumber)) {
      return rejected('LAP_ALREADY_EVALUATED');
    }
    const validTime =
      typeof lapTimeMs === 'number' && Number.isFinite(lapTimeMs) && lapTimeMs > 0;
    const normalizedTimeMs = validTime ? Math.round(lapTimeMs) : 0;
    if (!validTime || normalizedTimeMs <= 0) {
      return rejected('INVALID_LAP_TIME');
    }

    const qualifies =
      effectiveRecordBeforeMs === null || normalizedTimeMs < effectiveRecordBeforeMs;
    if (qualifies) run.effectiveRecordMs = normalizedTimeMs;
    if (run.bestLapMs === null || normalizedTimeMs < run.bestLapMs) {
      run.bestLapMs = normalizedTimeMs;
    }

    const lapId = `${run.raceId}:L${lapNumber}`;
    run.lapsEvaluated.push({
      lapNumber,
      lapId,
      lapTimeMs: normalizedTimeMs,
      qualifies,
      effectiveRecordBeforeMs,
      effectiveRecordMs: run.effectiveRecordMs,
    });
    run.lapsCompleted = run.lapsEvaluated.length;
    run.completed = run.lapsCompleted >= run.laps;

    return {
      accepted: true,
      lapNumber,
      lapId,
      lapTimeMs: normalizedTimeMs,
      qualifies,
      effectiveRecordBeforeMs,
      effectiveRecordMs: run.effectiveRecordMs,
      completed: run.completed,
    };
  }

  buildSettlement() {
    const run = this.run;
    if (!run) return null;
    const completed = run.lapsCompleted >= run.laps;
    const qualifyingLaps = run.lapsEvaluated
      .filter((lap) => lap.qualifies)
      .map((lap) => ({
        lapNumber: lap.lapNumber,
        lapId: lap.lapId,
        lapTimeMs: lap.lapTimeMs,
      }));
    const completionXp = {
      category: 'time-trial-completion',
      amount: this.config.economy.timeTrialRewards.completionXp,
      refId: `tt-complete:${run.raceId}:xp`,
    };
    let newRecord = null;
    if (
      completeRunBeatsBaseline(run, completed) &&
      run.effectiveRecordMs !== null &&
      (run.baselineBestMs === null || run.effectiveRecordMs < run.baselineBestMs)
    ) {
      newRecord = {
        trackId: run.trackId,
        previousBestMs: run.baselineBestMs,
        newBestMs: run.effectiveRecordMs,
      };
    }
    return {
      raceId: run.raceId,
      trackId: run.trackId,
      laps: run.laps,
      lapsCompleted: run.lapsCompleted,
      completed,
      baselineBestMs: run.baselineBestMs,
      effectiveRecordMs: run.effectiveRecordMs,
      bestLapMs: run.bestLapMs,
      firstCompletion: run.firstCompletion,
      qualifyingLaps,
      completionXp,
      newRecord,
    };
  }
}

function completeRunBeatsBaseline(run, completed) {
  if (!completed) return false;
  if (run.baselineBestMs === null) {
    return run.effectiveRecordMs !== null;
  }
  return run.effectiveRecordMs !== null && run.effectiveRecordMs < run.baselineBestMs;
}

export default TimeTrialManager;
