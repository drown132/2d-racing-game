// Shared helpers for racing-domain unit tests (checkpoint, lap, position,
// countdown, AI and RaceManager suites). No assertions live here.

import config from '../../src/config/index.js';
import { createTestContext } from './testContext.js';
import { TrackManager } from '../../src/tracks/TrackManager.js';
import { RaceManager } from '../../src/racing/RaceManager.js';
import { ChampionshipManager } from '../../src/racing/ChampionshipManager.js';
import { AIController } from '../../src/ai/AIController.js';
import { NitroSystem } from '../../src/systems/NitroSystem.js';
import { DamageSystem } from '../../src/systems/DamageSystem.js';

export const DT = config.gameplay.fixedStep;
export const ZERO_CONTROLS = Object.freeze({ throttle: 0, brake: 0, steer: 0, nitro: false });

export function cloneConfig(mutator = null) {
  const clone = JSON.parse(JSON.stringify(config));
  if (typeof mutator === 'function') mutator(clone);
  return clone;
}

export function fastCountdownConfig(extra = null) {
  return cloneConfig((cfg) => {
    cfg.gameplay.countdown.stepSeconds = 0.05;
    cfg.gameplay.countdown.goDisplaySeconds = 0.05;
    if (typeof extra === 'function') extra(cfg);
  });
}

export function seededRng(seed = 123456789) {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function createRaceFixture(options = {}) {
  const cfg = options.cfg || config;
  const ctx = createTestContext({
    storage: options.storage,
    startTime: options.startTime,
    cfg,
  });
  const trackManager = new TrackManager({ config: cfg });
  const aiController = new AIController({ config: cfg, eventBus: ctx.eventBus });
  const rng = options.rng || seededRng(424242);
  const championshipManager = new ChampionshipManager({
    saveManager: ctx.saveManager,
    economyManager: ctx.economyManager,
    progressionManager: ctx.progressionManager,
    eventBus: ctx.eventBus,
    config: cfg,
    clock: ctx.clock,
  });
  const nitroSystem = new NitroSystem({ config: cfg, eventBus: ctx.eventBus });
  const damageSystem = new DamageSystem({ config: cfg, eventBus: ctx.eventBus });
  const raceManager = new RaceManager({
    config: cfg,
    eventBus: ctx.eventBus,
    saveManager: ctx.saveManager,
    garageManager: ctx.garageManager,
    upgradeManager: ctx.upgradeManager,
    economyManager: ctx.economyManager,
    progressionManager: ctx.progressionManager,
    championshipManager,
    nitroSystem,
    damageSystem,
    trackManager,
    aiController,
    clock: ctx.clock,
    rng,
  });
  return {
    ...ctx,
    trackManager,
    aiController,
    championshipManager,
    nitroSystem,
    damageSystem,
    raceManager,
    rng,
  };
}

export function stepRace(raceManager, seconds, controls = ZERO_CONTROLS, dt = DT) {
  const steps = Math.max(1, Math.round(seconds / dt));
  let last = null;
  for (let i = 0; i < steps; i += 1) {
    last = raceManager.update(dt, controls);
    if (last && last.status === 'finished') return last;
  }
  return last;
}

// Runs updates until predicate(state, lastResult) is truthy or maxSeconds elapse.
export function runUntil(raceManager, predicate, { maxSeconds = 30, controls = ZERO_CONTROLS, dt = DT } = {}) {
  const steps = Math.ceil(maxSeconds / dt);
  let last = null;
  for (let i = 0; i < steps; i += 1) {
    last = raceManager.update(dt, controls);
    const state = raceManager.getRaceState();
    if (predicate(state, last)) {
      return { reached: true, last, state, simulatedSeconds: (i + 1) * dt };
    }
  }
  return {
    reached: false,
    last,
    state: raceManager.getRaceState(),
    simulatedSeconds: steps * dt,
  };
}

export function advanceToRacing(fixture, options = {}) {
  const { raceManager } = fixture;
  const maxSeconds = options.maxSeconds ?? 10;
  const result = runUntil(
    raceManager,
    (state) => state && state.status === 'racing',
    { maxSeconds, controls: ZERO_CONTROLS },
  );
  if (!result.reached) throw new Error('Race never reached racing status');
  return result;
}

// Advances a small number of steps with every vehicle held still, so the
// countdown completes but the field stays exactly on the grid.
export function passCountdown(fixture) {
  return advanceToRacing(fixture);
}

export function gateMidpoint(gate) {
  return {
    x: (gate.a.x + gate.b.x) / 2,
    y: (gate.a.y + gate.b.y) / 2,
  };
}

// Places a vehicle just before a gate on the centreline, heading along the
// gate's forward direction, optionally with an initial forward speed.
export function placeBeforeGate(vehicle, gate, distance = 8, speed = 0) {
  const mid = gateMidpoint(gate);
  vehicle.x = mid.x - gate.forward.x * distance;
  vehicle.y = mid.y - gate.forward.y * distance;
  vehicle.prevX = vehicle.x;
  vehicle.prevY = vehicle.y;
  vehicle.angle = Math.atan2(gate.forward.y, gate.forward.x);
  vehicle.vx = gate.forward.x * speed;
  vehicle.vy = gate.forward.y * speed;
  vehicle.speed = speed;
  vehicle.vLong = speed;
  vehicle.vLat = 0;
  vehicle.steerSmoothed = 0;
  return vehicle;
}

// Point on the smoothed centreline at a given arc length (0..lapLength).
export function pointAtArc(builtTrack, arc) {
  const samples = builtTrack.samples;
  const lapLength = builtTrack.lapLength;
  const n = samples.length;
  const normalized = ((arc % lapLength) + lapLength) % lapLength;
  const ds = lapLength / n;
  const exact = normalized / ds;
  const i0 = Math.floor(exact) % n;
  const i1 = (i0 + 1) % n;
  const f = exact - Math.floor(exact);
  const a = samples[i0];
  const b = samples[i1];
  let tx = a.tangentX + (b.tangentX - a.tangentX) * f;
  let ty = a.tangentY + (b.tangentY - a.tangentY) * f;
  const len = Math.hypot(tx, ty) || 1;
  tx /= len;
  ty /= len;
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    tangentX: tx,
    tangentY: ty,
  };
}

// Places a vehicle at an arc on the centreline, optionally offset laterally
// (positive = right of travel direction in a y-down canvas) and with speed.
export function placeOnCenterline(vehicle, builtTrack, arc, { lateral = 0, speed = 0 } = {}) {
  const p = pointAtArc(builtTrack, arc);
  const nx = -p.tangentY;
  const ny = p.tangentX;
  vehicle.x = p.x + nx * lateral;
  vehicle.y = p.y + ny * lateral;
  vehicle.prevX = vehicle.x;
  vehicle.prevY = vehicle.y;
  vehicle.angle = Math.atan2(p.tangentY, p.tangentX);
  vehicle.vx = p.tangentX * speed;
  vehicle.vy = p.tangentY * speed;
  vehicle.speed = speed;
  vehicle.vLong = speed;
  vehicle.vLat = 0;
  vehicle.steerSmoothed = 0;
  return vehicle;
}

// Teleports the player over the finish line so a finish/crossing can be tested
// in a few physics steps instead of a full lap. Caller owns gate/checkpoint
// state assumptions (nextGateIndex etc.).
export function drivePlayerAcrossFinish(fixture, { speed = 160, laps = null } = {}) {
  const { raceManager } = fixture;
  const state = raceManager.getRaceState();
  const player = state.vehicles.find((vehicle) => vehicle.isPlayer);
  const track = state.builtTrack;
  const finishGate = track.gates[0];
  if (laps !== null) {
    player.lapsCompleted = laps - 1;
    player.currentLapStartMs = 0;
  }
  player.nextGateIndex = 0;
  placeBeforeGate(player, finishGate, 10, speed);
  return runUntil(
    raceManager,
    (raceState, last) => (last && last.status === 'finished') || raceState.status === 'finished',
    { maxSeconds: 5, controls: ZERO_CONTROLS },
  );
}
