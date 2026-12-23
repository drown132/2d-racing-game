// Single-attempt race coordinator (contracts/module-contracts.md §5–§6).
// Owns the fixed-step race pipeline, validated progress, AI intents, finish
// classification, scored settlement and result assembly. No DOM/Canvas/audio.

import defaultConfig from '../config/index.js';
import { createPlayerCar } from '../entities/PlayerCar.js';
import { createAICar } from '../entities/AICar.js';
import { PhysicsEngine } from '../physics/PhysicsEngine.js';
import { CollisionSystem } from '../physics/CollisionSystem.js';
import { TrackManager } from '../tracks/TrackManager.js';
import { CheckpointManager } from '../tracks/CheckpointManager.js';
import { LapManager } from './LapManager.js';
import { PositionManager } from './PositionManager.js';
import { CountdownManager } from './CountdownManager.js';
import { TimeTrialManager } from './TimeTrialManager.js';

const VALID_DIFFICULTIES = ['easy', 'normal', 'hard'];
const VALID_MODES = ['circuit', 'time-trial', 'championship'];
const NO_NEXT_TRACK_REASON =
  'No next unlocked track — unlock another track or return to the menu.';
let raceSequence = 0;

// Shared immutable fallback so hot-path control application allocates nothing.
const ZERO_CONTROLS = Object.freeze({ throttle: 0, brake: 0, steer: 0, nitro: false });

function finiteOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function sumAmounts(entries) {
  return entries.reduce((total, entry) => total + (Number.isFinite(entry.amount) ? entry.amount : 0), 0);
}

export class RaceManager {
  constructor({
    config: cfg = defaultConfig,
    eventBus = null,
    saveManager = null,
    garageManager = null,
    upgradeManager = null,
    economyManager = null,
    progressionManager = null,
    championshipManager = null,
    nitroSystem = null,
    damageSystem = null,
    physicsEngine = null,
    collisionSystem = null,
    trackManager = null,
    aiController = null,
    timeTrialManager = null,
    checkpointManager = null,
    lapManager = null,
    positionManager = null,
    countdownManager = null,
    clock = () => Date.now(),
    rng = Math.random,
  } = {}) {
    this.config = cfg;
    this.eventBus = eventBus;
    this.saveManager = saveManager;
    this.garageManager = garageManager;
    this.upgradeManager = upgradeManager;
    this.economyManager = economyManager;
    this.progressionManager = progressionManager;
    this.championshipManager = championshipManager;
    this.nitroSystem = nitroSystem;
    this.damageSystem = damageSystem;
    this.physicsEngine = physicsEngine || new PhysicsEngine({ config: cfg });
    this.collisionSystem = collisionSystem || new CollisionSystem({ config: cfg });
    this.trackManager = trackManager || new TrackManager({ config: cfg });
    this.aiController = aiController;
    this.timeTrialManager =
      timeTrialManager || new TimeTrialManager({ config: cfg });
    this.checkpointManager =
      checkpointManager || new CheckpointManager({ eventBus });
    this.lapManager = lapManager || new LapManager({ eventBus });
    this.positionManager = positionManager || new PositionManager();
    this.countdownManager =
      countdownManager || new CountdownManager({ eventBus });
    this.clock = typeof clock === 'function' ? clock : () => Date.now();
    this.rng = typeof rng === 'function' ? rng : Math.random;

    this.raceState = null;
    this._setup = null;
    this._aiVehicles = null;
    this._elapsedExactMs = 0;
    this._autopilot = false;
    this._finishInProgress = false;
    this._lastSettledRaceId = null;
  }

  _nextRaceId() {
    raceSequence += 1;
    const stamp = finiteOr(Math.floor(this.clock()), Date.now());
    return `race-${Math.max(0, stamp).toString(36)}-${raceSequence.toString(36)}`;
  }

  _playerOf(state = this.raceState) {
    if (!state || !Array.isArray(state.vehicles)) return null;
    const vehicles = state.vehicles;
    for (let i = 0; i < vehicles.length; i += 1) {
      if (vehicles[i] && vehicles[i].isPlayer) return vehicles[i];
    }
    const playerId = state.playerVehicleId;
    for (let i = 0; i < vehicles.length; i += 1) {
      if (vehicles[i] && vehicles[i].id === playerId) return vehicles[i];
    }
    return null;
  }

  _initVehicle(vehicle) {
    vehicle.applyControls(ZERO_CONTROLS);
    vehicle.resetRaceProgress();
    this.checkpointManager.resetVehicle(vehicle);
    this.lapManager.initVehicle(vehicle);
    return vehicle;
  }

  startRace(setup = {}) {
    const mode = VALID_MODES.includes(setup.mode) ? setup.mode : 'circuit';
    const trackId = setup.trackId || 'industrial-circuit';
    const definition = this.trackManager.getDefinition(trackId);
    if (!definition) throw new Error(`Unknown track: ${trackId}`);
    const builtTrack = this.trackManager.getBuiltTrack(trackId);

    const difficulty = VALID_DIFFICULTIES.includes(setup.difficulty)
      ? setup.difficulty
      : 'normal';
    const defaultLaps =
      mode === 'time-trial'
        ? this.config.gameplay.timeTrial.laps
        : mode === 'championship'
          ? this.config.economy.championship.laps
          : this.config.gameplay.race.laps;
    const laps =
      Number.isInteger(setup.laps) && setup.laps > 0 ? setup.laps : defaultLaps;
    const defaultAi = mode === 'time-trial' ? 0 : this.config.gameplay.race.aiCount;
    const requestedAi =
      Number.isInteger(setup.aiCount) && setup.aiCount >= 0
        ? setup.aiCount
        : defaultAi;
    const availableRivals = Array.isArray(this.config.economy.rivals)
      ? this.config.economy.rivals
      : [];
    const aiCount =
      mode === 'time-trial'
        ? 0
        : Math.max(0, Math.min(requestedAi, availableRivals.length, 5));

    const gridSlots = Array.isArray(builtTrack.gridSlots) ? builtTrack.gridSlots : [];
    const slotFor = (index) =>
      gridSlots[Math.min(index, Math.max(0, gridSlots.length - 1))] ||
      gridSlots[0] || { x: 0, y: 0, angle: 0 };

    const playerSlotIndex = mode === 'time-trial' ? 0 : 5;
    const playerSlot = slotFor(playerSlotIndex);
    const player = createPlayerCar({
      garageManager: this.garageManager,
      upgradeManager: this.upgradeManager,
      config: this.config,
      id: 'player',
      x: playerSlot.x,
      y: playerSlot.y,
      angle: playerSlot.angle || 0,
    });
    this._initVehicle(player);
    if (this.nitroSystem && typeof this.nitroSystem.resetVehicle === 'function') {
      this.nitroSystem.resetVehicle(player);
    } else if (player.nitro) {
      player.nitro.energy = player.nitro.capacity;
      player.nitro.active = false;
      player.nitro.rechargeDelayRemaining = 0;
    }
    player._damageAtStart = player.damage;

    const aiVehicles = [];
    for (let i = 0; i < aiCount; i += 1) {
      const rival = availableRivals[i];
      const slot = slotFor(i);
      const ai = createAICar({
        rival,
        config: this.config,
        x: slot.x,
        y: slot.y,
        angle: slot.angle || 0,
      });
      this._initVehicle(ai);
      if (this.nitroSystem && typeof this.nitroSystem.resetVehicle === 'function') {
        this.nitroSystem.resetVehicle(ai);
      } else {
        ai.nitro.energy = 0;
        ai.nitro.active = false;
        ai.nitro.rechargeDelayRemaining = 0;
      }
      ai._damageAtStart = 0;
      aiVehicles.push(ai);
    }

    const vehicles = [...aiVehicles, player];
    const raceId = this._nextRaceId();
    if (mode === 'time-trial') {
      const storedBestRecord =
        this.saveManager?.getSave?.()?.records?.bestLaps?.[trackId] || null;
      this.timeTrialManager?.beginRun?.({
        raceId,
        trackId,
        laps,
        storedBestRecord,
      });
    }
    const countdownConfig = this.config.gameplay.countdown;
    const countdown = this.countdownManager.start(
      countdownConfig.stepSeconds,
      countdownConfig.goDisplaySeconds,
      raceId,
    );

    const championship = setup.championship
      ? {
          runId: setup.championship.runId,
          eventIndex: setup.championship.eventIndex,
          isFinalEvent: !!setup.championship.isFinalEvent,
        }
      : null;
    const raceState = {
      raceId,
      mode,
      trackId,
      difficulty,
      laps,
      aiCount,
      builtTrack,
      vehicles,
      playerVehicleId: player.id,
      status: 'countdown',
      elapsedMs: 0,
      countdown: { ...countdown },
      championship,
      scored: !setup.unscoredRetry,
      isUnscoredRetry: !!setup.unscoredRetry,
      result: null,
      nextRace: null,
      notifications: [],
    };

    this.raceState = raceState;
    this._aiVehicles = aiVehicles;
    this._elapsedExactMs = 0;
    this._autopilot = !!setup.playerAutopilot;
    this._finishInProgress = false;
    this._setup = {
      mode,
      trackId,
      difficulty,
      laps,
      aiCount,
      championship,
      unscoredRetry: !!setup.unscoredRetry,
      playerAutopilot: !!setup.playerAutopilot,
    };

    this.eventBus?.emit('race:started', {
      raceId,
      mode,
      trackId,
      scored: raceState.scored,
      difficulty,
      laps,
      aiCount,
    });
    return raceState;
  }

  restart() {
    if (!this._setup) return null;
    const setup = { ...this._setup, playerAutopilot: this._autopilot };
    this.abort();
    return this.startRace(setup);
  }

  abort() {
    if (!this.raceState) return false;
    const raceId = this.raceState.raceId;
    this.raceState = null;
    this._aiVehicles = null;
    this._elapsedExactMs = 0;
    this._autopilot = false;
    this.eventBus?.emit('race:aborted', { raceId });
    return true;
  }

  _updateCountdown(dt) {
    const state = this.raceState;
    const result = this.countdownManager.update(dt);
    state.countdown = this.countdownManager.getSnapshot();
    if (result.go) {
      state.status = 'racing';
      state.elapsedMs = 0;
      this._elapsedExactMs = 0;
      return { status: 'racing', tick: null, go: true };
    }
    return { status: 'countdown', tick: result.tick, go: false };
  }

  _recordCollisions(events, vehicles) {
    if (!Array.isArray(events) || events.length === 0) return;
    for (const event of events) {
      const kind =
        event.kind === 'obstacle' ? 'obstacle' : event.kind === 'car' ? 'car' : 'wall';
      for (const vehicle of vehicles) {
        if (vehicle.id === event.aId || (event.bId && vehicle.id === event.bId)) {
          if (!vehicle.collisions) vehicle.collisions = { wall: 0, obstacle: 0, car: 0 };
          vehicle.collisions[kind] = (vehicle.collisions[kind] || 0) + 1;
        }
      }
    }
    // Event catalog (§2): one `collision` event per step carrying every contact.
    this.eventBus?.emit('collision', { events: events.slice() });
  }

  _lapNotification(state) {
    const perLap = this.config.economy.raceRewards.perLap;
    const mult = this.config.economy.difficultyMultipliers[state.difficulty] || {
      coins: 1,
    };
    return `LAP BONUS +${Math.round(perLap * mult.coins)}`;
  }

  _updateRacing(dt, playerControls) {
    const state = this.raceState;
    const vehicles = state.vehicles;
    const player = this._playerOf(state);

    // 1. Player input (or the E2E autopilot seam).
    if (player) {
      if (this._autopilot && this.aiController?.computeAutopilotControls) {
        const auto = this.aiController.computeAutopilotControls(
          player,
          state.builtTrack,
          state,
          dt,
        );
        player.applyControls(auto || ZERO_CONTROLS);
      } else {
        player.applyControls(playerControls || ZERO_CONTROLS);
      }
    }

    // 2. Nitro + physics.
    if (this.nitroSystem && typeof this.nitroSystem.update === 'function') {
      this.nitroSystem.update(vehicles, 'racing', dt);
    }
    for (const vehicle of vehicles) {
      vehicle.prevX = vehicle.x;
      vehicle.prevY = vehicle.y;
    }
    this.physicsEngine.step(vehicles, dt);

    // 3. AI intents for the next step (skipped while finished inside controller).
    // The AI roster is fixed at race start, so reuse the cached list each step.
    let aiVehicles = this._aiVehicles;
    if (!aiVehicles) {
      aiVehicles = [];
      for (let i = 0; i < vehicles.length; i += 1) {
        if (vehicles[i] && vehicles[i].isAI) aiVehicles.push(vehicles[i]);
      }
      this._aiVehicles = aiVehicles;
    }
    if (aiVehicles.length > 0 && this.aiController?.update) {
      this.aiController.update(aiVehicles, state.builtTrack, state, dt, this.rng);
    }

    // 4. Damage + collisions.
    if (this.damageSystem && typeof this.damageSystem.tick === 'function') {
      this.damageSystem.tick(dt);
    }
    const collisionEvents = this.collisionSystem.resolve(
      vehicles,
      state.builtTrack,
      this.config.gameplay.physics,
    );
    if (collisionEvents.length > 0) {
      if (
        this.damageSystem &&
        typeof this.damageSystem.handleCollisions === 'function'
      ) {
        const changes = this.damageSystem.handleCollisions(collisionEvents, vehicles);
        // DamageSystem emits `damage:changed` itself when it owns the shared
        // EventBus. Relay only for injected systems without a bus so every
        // damaged vehicle is reported exactly once.
        if (!this.damageSystem.eventBus && Array.isArray(changes)) {
          for (const change of changes) this.eventBus?.emit('damage:changed', change);
        }
      }
      this._recordCollisions(collisionEvents, vehicles);
    }

    // 5. Timer, gates, laps, positions.
    this._elapsedExactMs += dt * 1000;
    state.elapsedMs = Math.floor(this._elapsedExactMs + 1e-6);

    const gateEvents = this.checkpointManager.update(vehicles, state.builtTrack);
    const playerLapsBefore = player ? player.lapsCompleted : 0;
    this.lapManager.handleGateEvents(gateEvents, state.elapsedMs, state.laps);
    if (
      player &&
      player.lapsCompleted > playerLapsBefore &&
      state.scored &&
      (state.mode === 'circuit' || state.mode === 'championship')
    ) {
      const gained = player.lapsCompleted - playerLapsBefore;
      for (let i = 0; i < gained; i += 1) {
        state.notifications.push(this._lapNotification(state));
      }
      if (state.notifications.length > 12) {
        state.notifications.splice(0, state.notifications.length - 12);
      }
    }

    if (state.mode === 'time-trial') {
      if (player && player.lapsCompleted > playerLapsBefore) {
        const gained = player.lapsCompleted - playerLapsBefore;
        const laps = Array.isArray(player.lapTimesMs) ? player.lapTimesMs : [];
        const bestLapCoins = Math.round(
          this.config.economy.timeTrialRewards.bestLapCoins,
        );
        for (let i = 0; i < gained; i += 1) {
          const lapNumber = playerLapsBefore + i + 1;
          const lapTimeMs = laps[lapNumber - 1];
          const evaluation = this.timeTrialManager?.evaluateLap?.(
            lapNumber,
            lapTimeMs,
          );
          if (evaluation?.qualifies && state.scored) {
            state.notifications.push(`NEW BEST LAP +${bestLapCoins}`);
          }
        }
        if (state.notifications.length > 12) {
          state.notifications.splice(0, state.notifications.length - 12);
        }
      }
    }
    this.positionManager.rank(vehicles, state.builtTrack);

    if (state.countdown?.status === 'go' && state.countdown.goRemainingMs > 0) {
      state.countdown.goRemainingMs = Math.max(
        0,
        state.countdown.goRemainingMs - dt * 1000,
      );
    }

    if (player && player.finished) {
      const result = this.finishRace();
      return { status: 'finished', result };
    }
    return { status: state.status };
  }

  update(dt, playerControls = null) {
    const state = this.raceState;
    if (!state || !Number.isFinite(dt) || dt <= 0) {
      return { status: state?.status || 'idle' };
    }
    if (state.status === 'countdown') return this._updateCountdown(dt);
    if (state.status === 'racing') return this._updateRacing(dt, playerControls);
    return { status: state.status, result: state.result };
  }

  _nextRaceInfo(state) {
    const mode = state.mode;
    const difficulty = mode === 'time-trial' ? null : state.difficulty;
    if (mode === 'championship' && state.championship) {
      const championship = state.championship;
      const events = this.config.economy.championship.events;
      if (championship.isFinalEvent) {
        return {
          available: true,
          mode,
          trackId: null,
          difficulty,
          label: 'Final Standings',
          reason: null,
        };
      }
      const nextIndex = Number.isInteger(championship.eventIndex)
        ? championship.eventIndex + 1
        : null;
      if (nextIndex !== null && nextIndex < events.length) {
        return {
          available: true,
          mode,
          trackId: events[nextIndex],
          difficulty,
          label: 'Next Race',
          reason: null,
        };
      }
      return {
        available: true,
        mode,
        trackId: null,
        difficulty,
        label: 'Final Standings',
        reason: null,
      };
    }

    const order = this.config.economy.trackOrder;
    const currentIndex = order.indexOf(state.trackId);
    const unlocked = this.saveManager?.getSave?.()?.tracks?.unlocked || [];
    for (let i = currentIndex + 1; i < order.length; i += 1) {
      if (unlocked.includes(order[i])) {
        return {
          available: true,
          mode,
          trackId: order[i],
          difficulty,
          label: 'Next Race',
          reason: null,
        };
      }
    }
    return {
      available: false,
      mode,
      trackId: null,
      difficulty,
      label: 'Next Race',
      reason: NO_NEXT_TRACK_REASON,
    };
  }

  _buildStandings(state) {
    const vehicles = state.vehicles;
    this.positionManager.rank(vehicles, state.builtTrack);
    return this.positionManager.getStandings(vehicles).map((row) => ({
      competitorId: row.competitorId,
      name: row.name,
      vehicleId: row.vehicleId,
      position: row.position,
      lapsCompleted: row.lapsCompleted,
      totalTimeMs: row.totalTimeMs,
      isPlayer: row.isPlayer,
    }));
  }

  _buildClassification(state) {
    const standings = this._buildStandings(state);
    return standings
      .slice()
      .sort((a, b) => a.position - b.position)
      .map((row, index) => ({
        competitorId: row.competitorId,
        position: index + 1,
        totalTimeMs:
          typeof row.totalTimeMs === 'number' &&
          Number.isFinite(row.totalTimeMs) &&
          row.totalTimeMs > 0
            ? Math.max(1, Math.round(row.totalTimeMs))
            : null,
      }));
  }

  _buildResult(state, settlement) {
    const player = this._playerOf(state);
    const standings = this._buildStandings(state);
    const bestLapMs = this.lapManager.getBestLapMs(player);
    const championship = state.championship ? { ...state.championship } : null;
    if (
      championship &&
      Number.isInteger(settlement.championshipFinalPosition) &&
      settlement.championshipFinalPosition > 0
    ) {
      championship.finalPosition = settlement.championshipFinalPosition;
    }
    const result = {
      raceId: state.raceId,
      mode: state.mode,
      trackId: state.trackId,
      difficulty: state.difficulty,
      laps: state.laps,
      scored: settlement.scored,
      isUnscoredRetry: state.isUnscoredRetry,
      championship,
      player: {
        position: state.mode === 'time-trial' ? null : player?.position ?? null,
        totalTimeMs: player?.finished ? player.finishTimeMs : state.elapsedMs,
        lapTimesMs: Array.isArray(player?.lapTimesMs) ? player.lapTimesMs.slice() : [],
        bestLapMs,
        damageAtEnd: player ? player.damage : 0,
        vehicleId: player?.vehicleId || null,
      },
      standings,
      achievements: settlement.achievements,
      rewards: settlement.rewards,
      levelUps: settlement.levelUps,
      newRecords: settlement.newRecords,
      unlocks: settlement.unlocks,
      nextRace: this._nextRaceInfo(state),
    };
    return result;
  }

  _applyCoinAwards(settlement, coinEntries) {
    if (!this.economyManager) return;
    for (const entry of coinEntries) {
      const award = this.economyManager.awardCoins(
        entry.refId,
        entry.amount,
        entry.category,
      );
      if (award?.awarded) {
        settlement.rewards.coins.push({
          category: entry.category,
          amount: entry.amount,
          refId: entry.refId,
        });
      }
    }
  }

  _applyXpAwards(settlement, xpEntries) {
    if (!this.progressionManager) return;
    for (const entry of xpEntries) {
      const award = this.progressionManager.addXp(entry.refId, entry.amount);
      if (!award?.awarded) continue;
      settlement.rewards.xp.push({
        category: entry.category,
        amount: entry.amount,
        refId: entry.refId,
      });
      for (const levelUp of award.levelUps || []) {
        settlement.levelUps.push(levelUp);
        settlement.unlocks.tracks.push(...(levelUp.unlockedTracks || []));
        settlement.unlocks.vehicles.push(...(levelUp.unlockedVehicles || []));
      }
      for (const reward of award.coinRewards || []) {
        settlement.rewards.coins.push({
          category: 'level-up',
          amount: reward.amount,
          refId: reward.refId,
        });
      }
    }
  }

  _settleTimeTrialRewards(state, settlement) {
    const timeTrial = this.timeTrialManager?.buildSettlement?.() || null;
    const qualifyingLaps =
      timeTrial && Array.isArray(timeTrial.qualifyingLaps)
        ? timeTrial.qualifyingLaps
        : [];
    const coinEntries = [];
    const xpEntries = [];
    if (this.economyManager && timeTrial?.completed) {
      if (timeTrial.firstCompletion) {
        const first = this.economyManager.calculateTimeTrialFirstReward(
          state.trackId,
        );
        coinEntries.push(...(first.coins || []));
        xpEntries.push(...(first.xp || []));
      }
      const completion = this.economyManager.calculateTimeTrialCompletionXp(
        state.raceId,
      );
      xpEntries.push(...(completion.xp || []));
      for (const lap of qualifyingLaps) {
        const best = this.economyManager.calculateTimeTrialBestLapReward(
          state.trackId,
          lap.lapId,
        );
        coinEntries.push(...(best.coins || []));
        xpEntries.push(...(best.xp || []));
      }
    }
    this._applyCoinAwards(settlement, coinEntries);
    this._applyXpAwards(settlement, xpEntries);
    return { timeTrial, qualifyingLaps };
  }

  _settleScored(state, player) {
    const settlement = {
      scored: true,
      achievements: [],
      rewards: { coins: [], xp: [], totalCoins: 0, totalXp: 0 },
      levelUps: [],
      newRecords: [],
      unlocks: { tracks: [], vehicles: [] },
    };
    if (!player) return settlement;

    const isTimeTrial = state.mode === 'time-trial';
    const position = Number.isInteger(player.position) && player.position > 0
      ? player.position
      : 1;
    const lapsCompleted = Number.isFinite(player.lapsCompleted)
      ? Math.max(0, player.lapsCompleted)
      : 0;

    let timeTrialSettlement = null;
    let qualifyingLaps = [];
    if (isTimeTrial) {
      const result = this._settleTimeTrialRewards(state, settlement);
      timeTrialSettlement = result.timeTrial;
      qualifyingLaps = result.qualifyingLaps;
    } else if (this.economyManager) {
      const calculated = this.economyManager.calculateRaceRewards({
        raceId: state.raceId,
        difficulty: state.difficulty,
        position,
        lapsCompleted,
      });
      this._applyCoinAwards(settlement, calculated.coins || []);
      this._applyXpAwards(settlement, calculated.xp || []);
    }
    // Best-lap record (committed once per scored completion).
    if (isTimeTrial) {
      const newRecord = timeTrialSettlement?.newRecord || null;
      if (newRecord && this.saveManager) {
        const save = this.saveManager.getSave();
        if (save?.records?.bestLaps) {
          const previous = save.records.bestLaps[state.trackId] || null;
          const newBestMs = Math.round(newRecord.newBestMs);
          if (!previous || newBestMs < previous.timeMs) {
            save.records.bestLaps[state.trackId] = {
              timeMs: newBestMs,
              vehicleId: player.vehicleId,
              mode: state.mode,
              achievedAt: Math.max(0, Math.floor(this.clock())),
            };
            settlement.newRecords.push({
              trackId: state.trackId,
              previousBestMs: previous ? previous.timeMs : null,
              newBestMs,
            });
          }
        }
      }
    } else {
      const bestLapMs = this.lapManager.getBestLapMs(player);
      if (Number.isFinite(bestLapMs) && bestLapMs > 0 && this.saveManager) {
        const save = this.saveManager.getSave();
        if (save?.records?.bestLaps) {
          const previous = save.records.bestLaps[state.trackId] || null;
          if (!previous || bestLapMs < previous.timeMs) {
            save.records.bestLaps[state.trackId] = {
              timeMs: Math.round(bestLapMs),
              vehicleId: player.vehicleId,
              mode: state.mode,
              achievedAt: Math.max(0, Math.floor(this.clock())),
            };
            settlement.newRecords.push({
              trackId: state.trackId,
              previousBestMs: previous?.timeMs ?? null,
              newBestMs: Math.round(bestLapMs),
            });
          }
        }
      }
    }

    // Championship event classification, points and final rewards.
    let championshipOutcome = null;
    if (
      state.mode === 'championship' &&
      state.championship &&
      typeof state.championship.runId === 'string' &&
      Number.isInteger(state.championship.eventIndex) &&
      this.championshipManager?.recordEventResult
    ) {
      const outcome = this.championshipManager.recordEventResult({
        runId: state.championship.runId,
        eventIndex: state.championship.eventIndex,
        raceResult: {
          raceId: state.raceId,
          mode: state.mode,
          trackId: state.trackId,
          difficulty: state.difficulty,
          laps: state.laps,
          standings: this._buildClassification(state),
        },
      });
      if (outcome) {
        championshipOutcome = outcome;
        for (const entry of outcome.rewards?.coins || []) {
          settlement.rewards.coins.push({
            category: entry.category,
            amount: entry.amount,
            refId: entry.refId,
          });
        }
        for (const entry of outcome.rewards?.xp || []) {
          settlement.rewards.xp.push({
            category: entry.category,
            amount: entry.amount,
            refId: entry.refId,
          });
        }
        for (const levelUp of outcome.levelUps || []) {
          settlement.levelUps.push(levelUp);
        }
        for (const trackId of outcome.unlockedTracks || []) {
          settlement.unlocks.tracks.push(trackId);
        }
        for (const vehicleId of outcome.unlockedVehicles || []) {
          settlement.unlocks.vehicles.push(vehicleId);
        }
        if (outcome.concluded && Number.isInteger(outcome.finalPosition)) {
          settlement.championshipFinalPosition = outcome.finalPosition;
        }
      }
    }

    settlement.rewards.totalCoins = sumAmounts(settlement.rewards.coins);
    settlement.rewards.totalXp = sumAmounts(settlement.rewards.xp);
    settlement.unlocks.tracks = [...new Set(settlement.unlocks.tracks)];
    settlement.unlocks.vehicles = [...new Set(settlement.unlocks.vehicles)];

    const addedDamage = player.damage - finiteOr(player._damageAtStart, 0);
    if (isTimeTrial) {
      if (addedDamage <= 1e-6) settlement.achievements.push('clean-race');
      if (settlement.newRecords.some((record) => record.trackId === state.trackId)) {
        settlement.achievements.push('new-track-record');
      }
      if (qualifyingLaps.length > 0) settlement.achievements.push('new-lap-record');
    } else {
      if ((state.mode === 'circuit' || state.mode === 'championship') && position === 1) {
        settlement.achievements.push('win');
      }
      if (
        (state.mode === 'circuit' || state.mode === 'championship') &&
        position >= 1 &&
        position <= 3
      ) {
        settlement.achievements.push('podium');
      }
      if (addedDamage <= 1e-6) settlement.achievements.push('clean-race');
      if (settlement.newRecords.some((record) => record.trackId === state.trackId)) {
        settlement.achievements.push('new-track-record');
      }
      if (state.mode === 'championship' && championshipOutcome?.concluded) {
        settlement.achievements.push('championship-complete');
      }
    }

    if (this.progressionManager) {
      this.progressionManager.recordRaceOutcome({
        mode: state.mode,
        position,
      });
    }
    if (this.garageManager && player.vehicleId) {
      this.garageManager.applyRaceDamage(player.vehicleId, player.damage);
    }
    if (this.saveManager) this.saveManager.save();
    return settlement;
  }

  finishRace() {
    const state = this.raceState;
    if (!state) return null;
    if (state.result) return state.result;
    if (this._finishInProgress) return state.result;
    this._finishInProgress = true;

    try {
      const player = this._playerOf(state);
      this.positionManager.rank(state.vehicles, state.builtTrack);
      const scored = state.scored && !state.isUnscoredRetry;
      const settlement = scored
        ? this._settleScored(state, player)
        : {
            scored: false,
            achievements: [],
            rewards: { coins: [], xp: [], totalCoins: 0, totalXp: 0 },
            levelUps: [],
            newRecords: [],
            unlocks: { tracks: [], vehicles: [] },
          };

      const result = this._buildResult(state, settlement);
      state.result = result;
      state.nextRace = result.nextRace;
      state.status = 'finished';
      this._lastSettledRaceId = state.raceId;
      this.eventBus?.emit('race:finished', { result });
      return result;
    } finally {
      this._finishInProgress = false;
    }
  }

  setPlayerAutopilot(enabled) {
    this._autopilot = !!enabled;
    return this._autopilot;
  }

  getRaceState() {
    return this.raceState;
  }

  getPlayerTelemetry() {
    if (!this.raceState) return null;
    const state = this.raceState;
    const player = this._playerOf(state);
    return {
      raceId: state.raceId,
      status: state.status,
      elapsedMs: state.elapsedMs,
      countdown: { ...state.countdown },
      player: player ? player.snapshot() : null,
    };
  }

  getSnapshot() {
    if (!this.raceState) return null;
    const state = this.raceState;
    return {
      raceId: state.raceId,
      mode: state.mode,
      trackId: state.trackId,
      difficulty: state.difficulty,
      laps: state.laps,
      aiCount: state.aiCount,
      playerVehicleId: state.playerVehicleId,
      status: state.status,
      elapsedMs: state.elapsedMs,
      countdown: { ...state.countdown },
      championship: state.championship ? { ...state.championship } : null,
      scored: state.scored,
      isUnscoredRetry: state.isUnscoredRetry,
      notifications: state.notifications.slice(),
      result: state.result,
      nextRace: state.nextRace,
      vehicles: state.vehicles.map((vehicle) => vehicle.snapshot()),
    };
  }
}

export default RaceManager;
