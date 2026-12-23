// AI control coordinator (contracts/module-contracts.md §4–§6).
// Computes intents only; PhysicsEngine moves cars. AI never uses nitro.

import defaultConfig from '../config/index.js';
import { TrackCollision } from '../tracks/TrackCollision.js';
import { buildWaypoints } from './WaypointSystem.js';
import {
  clamp,
  selectTarget,
  computeSteering,
  computeDesiredSpeed,
  computeThrottleBrake,
  computeAvoidance,
  updateMistake,
  computeRecoveryControls,
  updateRecovery,
} from './RacingBehavior.js';

const collisionCache = new WeakMap();

function collisionFor(builtTrack) {
  if (!builtTrack) return null;
  let collision = collisionCache.get(builtTrack);
  if (!collision) {
    collision = new TrackCollision(builtTrack);
    collisionCache.set(builtTrack, collision);
  }
  return collision;
}

function zeroControls() {
  return { throttle: 0, brake: 0, steer: 0, nitro: false };
}

function noMistakeRng() {
  return 1;
}

export class AIController {
  constructor({ config: cfg = defaultConfig, eventBus = null } = {}) {
    this.config = cfg;
    this.eventBus = eventBus;
    this._waypointCache = new WeakMap();
  }

  _waypointsFor(builtTrack) {
    if (!builtTrack) return [];
    if (this._waypointCache.has(builtTrack)) return this._waypointCache.get(builtTrack);
    const waypoints =
      Array.isArray(builtTrack.waypoints) && builtTrack.waypoints.length > 0
        ? builtTrack.waypoints
        : buildWaypoints(builtTrack, this.config);
    this._waypointCache.set(builtTrack, waypoints);
    return waypoints;
  }

  _presetFor(raceState) {
    const difficulty = raceState?.difficulty || this.config.ai.defaultDifficulty;
    return this.config.ai.presets[difficulty] || this.config.ai.presets.normal;
  }

  _computeControls(vehicle, builtTrack, raceState, dt, rng, preset, allowMistakes) {
    const constants = this.config.ai.constants;
    const collision = collisionFor(builtTrack);
    if (!collision) return zeroControls();
    const waypoints = this._waypointsFor(builtTrack);
    if (waypoints.length === 0) return zeroControls();

    updateRecovery(vehicle, builtTrack, dt, preset, this.config, collision);
    if (vehicle.recoveryState === 'reverse') {
      return computeRecoveryControls(vehicle, waypoints, this.config);
    }

    const target = selectTarget(waypoints, vehicle, preset, this.config);
    if (!target) return zeroControls();

    let mistakeOffset = 0;
    if (allowMistakes) {
      mistakeOffset = updateMistake(vehicle, rng, preset, dt, this.config);
    } else if (Number.isFinite(vehicle.mistakeOffset)) {
      vehicle.mistakeOffset *= 0.5;
    }

    const sin = Math.sin(vehicle.angle || 0);
    const cos = Math.cos(vehicle.angle || 0);
    const aim = {
      x: target.x - sin * mistakeOffset,
      y: target.y + cos * mistakeOffset,
    };

    let steer = computeSteering(vehicle, aim, preset);
    const avoidance = computeAvoidance(vehicle, raceState?.vehicles, preset, this.config);
    steer = clamp(steer + avoidance.steer, -1, 1);

    let desiredSpeed = computeDesiredSpeed(vehicle, waypoints, preset, this.config);
    if (vehicle.recoveryState === 'recover') desiredSpeed *= 0.7;
    const throttleBrake = computeThrottleBrake(vehicle.speed, desiredSpeed, constants);
    const throttle = throttleBrake.throttle * (1 - avoidance.lift * 0.55);

    return {
      throttle: clamp(throttle, 0, 1),
      brake: clamp(throttleBrake.brake, 0, 1),
      steer,
      nitro: false,
    };
  }

  update(aiVehicles, builtTrack, raceState, dt, rng = Math.random) {
    const vehicles = Array.isArray(aiVehicles) ? aiVehicles : [];
    const racing = raceState?.status === 'racing';
    const preset = this._presetFor(raceState);
    const effectiveRng = typeof rng === 'function' ? rng : Math.random;

    for (const vehicle of vehicles) {
      if (!vehicle) continue;
      if (!racing || vehicle.finished) {
        vehicle.applyControls(zeroControls());
        continue;
      }
      vehicle.applyControls(
        this._computeControls(vehicle, builtTrack, raceState, dt, effectiveRng, preset, true),
      );
    }
  }

  // E2E player autopilot: Normal preset, no random mistakes, never nitro.
  computeAutopilotControls(vehicle, builtTrack, raceState, dt) {
    if (!vehicle) return zeroControls();
    if (raceState && raceState.status && raceState.status !== 'racing') {
      return zeroControls();
    }
    const preset = this.config.ai.presets.normal;
    return this._computeControls(
      vehicle,
      builtTrack,
      raceState || { status: 'racing', vehicles: [vehicle] },
      dt,
      noMistakeRng,
      preset,
      false,
    );
  }
}

export default AIController;
