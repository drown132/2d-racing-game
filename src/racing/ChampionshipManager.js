// Nova Championship run lifecycle over SaveManager data
// (contracts/module-contracts.md §5, data-model.md §3.5 & §6.3).
// Owns start/forfeit, sequential event classification/points, derived
// standings, final-position calculation and exactly-once final rewards.
// Event record mutations are persisted by the caller (RaceManager does a
// single save after the full scored settlement); starting a run saves here.

import defaultConfig from '../config/index.js';
import { deepClone, deriveChampionshipStandings } from '../systems/SaveManager.js';

const VALID_DIFFICULTIES = ['easy', 'normal', 'hard'];
const EMPTY_REWARDS = () => ({ coins: [], xp: [] });

function normalizeTimeMs(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.max(1, Math.round(value))
    : null;
}

function buildClassification(raceResult, pointsTable) {
  const source = Array.isArray(raceResult?.standings)
    ? raceResult.standings
    : Array.isArray(raceResult?.classification)
      ? raceResult.classification
      : null;
  if (!source || source.length === 0) return null;
  const rows = source.map((row, index) => ({
    row,
    index,
    position:
      Number.isInteger(row?.position) && row.position > 0
        ? row.position
        : index + 1,
  }));
  rows.sort((a, b) => a.position - b.position || a.index - b.index);
  const seen = new Set();
  const unique = [];
  for (const item of rows) {
    const competitorId = item.row?.competitorId;
    if (typeof competitorId !== 'string' || competitorId.length === 0) continue;
    if (seen.has(competitorId)) continue;
    seen.add(competitorId);
    unique.push({
      competitorId,
      totalTimeMs: normalizeTimeMs(item.row?.totalTimeMs),
    });
  }
  if (unique.length === 0) return null;
  return unique.map((entry, index) => {
    const position = index + 1;
    return {
      competitorId: entry.competitorId,
      position,
      points: pointsTable[position - 1] ?? 0,
      totalTimeMs: entry.totalTimeMs,
    };
  });
}

export class ChampionshipManager {
  constructor({
    saveManager = null,
    economyManager = null,
    progressionManager = null,
    eventBus = null,
    config: cfg = defaultConfig,
    clock = () => Date.now(),
    idGenerator = null,
  } = {}) {
    this.saveManager = saveManager;
    this.economyManager = economyManager;
    this.progressionManager = progressionManager;
    this.eventBus = eventBus;
    this.config = cfg;
    this.clock = typeof clock === 'function' ? clock : () => Date.now();
    this.idGenerator = idGenerator;
    this._seq = 0;
    this._finalUnlocks = null;
  }

  _save() {
    return this.saveManager.getSave();
  }

  _now() {
    const value = this.clock();
    return Math.max(0, Math.floor(Number.isFinite(value) ? value : Date.now()));
  }

  _generateRunId() {
    this._seq += 1;
    if (typeof this.idGenerator === 'function') {
      return this.idGenerator('champ', this._seq);
    }
    return `champ-${this._now().toString(36)}-${this._seq}`;
  }

  getActiveRun() {
    const run = this.saveManager?.getSave?.()?.championship?.active;
    return run ? deepClone(run) : null;
  }

  getLastCompletedRun() {
    const run = this.saveManager?.getSave?.()?.championship?.lastCompleted;
    return run ? deepClone(run) : null;
  }

  getCurrentStandings(run = null) {
    let target = run;
    if (!target) {
      const championship = this.saveManager?.getSave?.()?.championship;
      target = championship?.active || championship?.lastCompleted || null;
    }
    if (!target || !Array.isArray(target.events)) return [];
    return deepClone(deriveChampionshipStandings(target.events, this.config));
  }

  getFinalUnlocks(runId) {
    if (
      this._finalUnlocks &&
      typeof runId === 'string' &&
      this._finalUnlocks.runId === runId
    ) {
      return {
        tracks: this._finalUnlocks.unlockedTracks.slice(),
        vehicles: this._finalUnlocks.unlockedVehicles.slice(),
      };
    }
    return { tracks: [], vehicles: [] };
  }

  // Drops session-only championship caches (e.g. after Reset Progress) without
  // touching persisted state.
  clearRuntimeState() {
    this._finalUnlocks = null;
  }

  startNewChampionship({ difficulty = null, confirmForfeit = false } = {}) {
    if (!this.saveManager) return { ok: false, run: null, reason: 'SAVE_UNAVAILABLE' };
    const save = this._save();
    const state = save.championship;
    if (state.active && !confirmForfeit) {
      return { ok: false, run: null, reason: 'CHAMPIONSHIP_ACTIVE' };
    }
    const champCfg = this.config.economy.championship;
    const resolvedDifficulty = VALID_DIFFICULTIES.includes(difficulty)
      ? difficulty
      : VALID_DIFFICULTIES.includes(save.settings?.difficulty)
        ? save.settings.difficulty
        : VALID_DIFFICULTIES.includes(champCfg.defaultDifficulty)
          ? champCfg.defaultDifficulty
          : 'normal';
    const laps =
      Number.isInteger(champCfg.laps) && champCfg.laps >= 1 && champCfg.laps <= 5
        ? champCfg.laps
        : 5;
    const trackIds = Array.isArray(champCfg.events) ? champCfg.events : [];
    if (trackIds.length === 0) {
      return { ok: false, run: null, reason: 'NO_EVENTS' };
    }
    const events = trackIds.map((trackId, index) => ({
      index,
      trackId,
      laps,
      status: 'upcoming',
      classification: null,
    }));
    const run = {
      runId: this._generateRunId(),
      definitionId: champCfg.id,
      difficulty: resolvedDifficulty,
      status: 'active',
      events,
      currentEventIndex: 0,
      startedAt: this._now(),
      completedAt: null,
      finalPosition: null,
      rewards: null,
    };
    save.championship.active = run;
    save.championship.lastCompleted = null;
    this._finalUnlocks = null;
    this.eventBus?.emit('championship:updated', {
      active: deepClone(run),
      lastCompleted: null,
    });
    this.saveManager.save();
    return { ok: true, run: deepClone(run) };
  }

  getNextEvent(run = null) {
    const target = run || this.saveManager?.getSave?.()?.championship?.active || null;
    if (!target || (target.status && target.status !== 'active')) return null;
    const index = Number.isInteger(target.currentEventIndex)
      ? target.currentEventIndex
      : 0;
    const event = Array.isArray(target.events) ? target.events[index] : null;
    if (!event || event.status === 'completed') return null;
    return deepClone(event);
  }

  _outcome(run, overrides = {}) {
    return {
      run: run ? deepClone(run) : null,
      concluded: false,
      finalPosition: null,
      rewards: EMPTY_REWARDS(),
      levelUps: [],
      unlockedTracks: [],
      unlockedVehicles: [],
      ...overrides,
    };
  }

  recordEventResult({ runId, eventIndex, raceResult } = {}) {
    if (!this.saveManager) return this._outcome(null);
    const save = this._save();
    const state = save.championship;
    const active = state.active;

    if (active && active.runId === runId) {
      const events = active.events;
      if (
        !Number.isInteger(eventIndex) ||
        eventIndex < 0 ||
        eventIndex >= events.length
      ) {
        return this._outcome(active);
      }
      const event = events[eventIndex];
      if (event.status === 'completed') {
        // Replay/idempotency: already recorded; never duplicate rewards.
        return this._outcome(active, {
          concluded: active.status === 'completed',
          finalPosition: active.finalPosition,
          alreadyRecorded: true,
        });
      }
      if (eventIndex !== active.currentEventIndex) {
        return this._outcome(active);
      }
      const pointsTable = this.config.economy.championship.points || [];
      const classification = buildClassification(raceResult, pointsTable);
      if (
        !classification ||
        !classification.some((entry) => entry.competitorId === 'player')
      ) {
        return this._outcome(active);
      }

      event.status = 'completed';
      event.classification = classification;
      active.currentEventIndex = eventIndex + 1;

      let concluded = false;
      let finalPosition = null;
      const rewards = EMPTY_REWARDS();
      const levelUps = [];
      let unlockedTracks = [];
      let unlockedVehicles = [];

      if (active.currentEventIndex >= events.length) {
        const standings = deriveChampionshipStandings(events, this.config);
        const playerIndex = standings.findIndex(
          (row) => row.competitorId === 'player',
        );
        finalPosition = playerIndex >= 0 ? playerIndex + 1 : null;
        concluded = true;
        const champCfg = this.config.economy.championship;
        const coinAmount = champCfg.coinRewards[finalPosition - 1] ?? 0;
        const xpAmount = champCfg.xpRewards[finalPosition - 1] ?? 0;
        const coinRefId = `championship:${active.runId}:final`;
        const xpRefId = `championship:${active.runId}:final:xp`;

        const calculated = this.economyManager?.calculateChampionshipRewards?.(
          active.runId,
          finalPosition,
        ) || {
          coins: [
            {
              category: 'championship',
              amount: coinAmount,
              refId: coinRefId,
            },
          ],
          xp: [
            {
              category: 'championship-xp',
              amount: xpAmount,
              refId: xpRefId,
            },
          ],
        };
        const coinEntry = calculated.coins?.[0] || null;
        const xpEntry = calculated.xp?.[0] || null;

        if (this.economyManager && coinEntry && coinEntry.amount > 0) {
          const award = this.economyManager.awardCoins(
            coinEntry.refId,
            coinEntry.amount,
            coinEntry.category,
          );
          if (award?.awarded) {
            rewards.coins.push({
              category: coinEntry.category,
              amount: coinEntry.amount,
              refId: coinEntry.refId,
            });
          }
        }
        if (this.progressionManager && xpEntry && xpEntry.amount > 0) {
          const award = this.progressionManager.addXp(
            xpEntry.refId,
            xpEntry.amount,
          );
          if (award?.awarded) {
            rewards.xp.push({
              category: xpEntry.category,
              amount: xpEntry.amount,
              refId: xpEntry.refId,
            });
            for (const levelUp of award.levelUps || []) {
              levelUps.push({
                previousLevel: levelUp.previousLevel,
                level: levelUp.level,
                coinReward: levelUp.coinReward,
                unlockedTracks: [...(levelUp.unlockedTracks || [])],
                unlockedVehicles: [...(levelUp.unlockedVehicles || [])],
              });
              unlockedTracks.push(...(levelUp.unlockedTracks || []));
              unlockedVehicles.push(...(levelUp.unlockedVehicles || []));
            }
            for (const coinReward of award.coinRewards || []) {
              rewards.coins.push({
                category: 'level-up',
                amount: coinReward.amount,
                refId: coinReward.refId,
              });
            }
          }
        }
        active.status = 'completed';
        active.completedAt = this._now();
        active.finalPosition = finalPosition;
        active.rewards = {
          coins: coinAmount,
          xp: xpAmount,
          refIds: [coinRefId, xpRefId],
        };
        save.championship.active = null;
        save.championship.lastCompleted = active;
        unlockedTracks = [...new Set(unlockedTracks)];
        unlockedVehicles = [...new Set(unlockedVehicles)];
        this._finalUnlocks = {
          runId: active.runId,
          unlockedTracks: unlockedTracks.slice(),
          unlockedVehicles: unlockedVehicles.slice(),
        };
      }

      this.eventBus?.emit('championship:updated', {
        active: save.championship.active
          ? deepClone(save.championship.active)
          : null,
        lastCompleted: save.championship.lastCompleted
          ? deepClone(save.championship.lastCompleted)
          : null,
      });

      return this._outcome(active, {
        concluded,
        finalPosition,
        rewards,
        levelUps,
        unlockedTracks,
        unlockedVehicles,
      });
    }

    if (state.lastCompleted && state.lastCompleted.runId === runId) {
      const completed = state.lastCompleted;
      const already =
        Array.isArray(completed.events) &&
        Number.isInteger(eventIndex) &&
        completed.events[eventIndex]?.status === 'completed';
      const isFinalReplay = already && eventIndex === completed.events.length - 1;
      return this._outcome(completed, {
        concluded: isFinalReplay,
        finalPosition: completed.finalPosition,
        alreadyRecorded: already,
      });
    }

    return this._outcome(null);
  }
}

export default ChampionshipManager;
