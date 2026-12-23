// Shared arcade top-down vehicle physics (contracts/module-contracts.md §4,
// research.md R-07). One implementation for every car; differences come from
// effective statistics, controls and nitro multipliers.

import defaultConfig from '../config/index.js';

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function computeTurnFactor(speed, stats, constants = defaultConfig.gameplay.physics) {
  const maxSpeed = Number.isFinite(stats?.maxSpeed) && stats.maxSpeed > 0 ? stats.maxSpeed : 1;
  const reference = constants.turnSpeedRef;
  const absoluteSpeed = Math.abs(Number.isFinite(speed) ? speed : 0);
  const ramp = clamp(absoluteSpeed / reference, 0, 1);
  const falloffSpan = Math.max(1e-6, maxSpeed - reference);
  const falloff =
    1 -
    constants.highSpeedTurnFalloff *
      clamp((absoluteSpeed - reference) / falloffSpan, 0, 1);
  return ramp * falloff;
}

export function step(vehicle, dt, constants = defaultConfig.gameplay.physics) {
  if (!vehicle || !Number.isFinite(dt) || dt <= 0) return vehicle;
  const stats = vehicle.effectiveStats;
  if (!stats) return vehicle;

  const controls = vehicle.controls || {};
  const throttle = clamp(Number(controls.throttle) || 0, 0, 1);
  const brake = clamp(Number(controls.brake) || 0, 0, 1);
  const steerTarget = clamp(Number(controls.steer) || 0, -1, 1);

  // Smoothed steering input.
  const steerResponse = 1 - Math.exp(-constants.steerInputResponse * dt);
  const previousSteer = Number.isFinite(vehicle.steerSmoothed) ? vehicle.steerSmoothed : 0;
  vehicle.steerSmoothed = previousSteer + (steerTarget - previousSteer) * steerResponse;
  if (Math.abs(vehicle.steerSmoothed) < 1e-9) vehicle.steerSmoothed = 0;

  const currentSpeed = Math.hypot(vehicle.vx || 0, vehicle.vy || 0);
  const activeNitro = !!(vehicle.nitro && vehicle.nitro.active);
  const accelMultiplier = activeNitro
    ? Number.isFinite(vehicle.nitro.accelMultiplier)
      ? vehicle.nitro.accelMultiplier
      : 1
    : 1;
  const maxSpeedMultiplier = activeNitro
    ? Number.isFinite(vehicle.nitro.maxSpeedMultiplier)
      ? vehicle.nitro.maxSpeedMultiplier
      : 1
    : 1;
  const effectiveMaxSpeed = stats.maxSpeed * maxSpeedMultiplier;

  const cosOld = Math.cos(vehicle.angle || 0);
  const sinOld = Math.sin(vehicle.angle || 0);
  const forwardVelocity = (vehicle.vx || 0) * cosOld + (vehicle.vy || 0) * sinOld;

  // Speed-dependent, progressive rotation; steering inverts while reversing.
  const turnFactor = computeTurnFactor(currentSpeed, stats, constants);
  const direction = forwardVelocity < -1e-6 ? -1 : 1;
  vehicle.angle =
    (vehicle.angle || 0) +
    vehicle.steerSmoothed * stats.turnRate * turnFactor * direction * dt;

  // Decompose velocity in the new heading frame so momentum produces slip.
  const cos = Math.cos(vehicle.angle);
  const sin = Math.sin(vehicle.angle);
  let vLong = (vehicle.vx || 0) * cos + (vehicle.vy || 0) * sin;
  let vLat = -(vehicle.vx || 0) * sin + (vehicle.vy || 0) * cos;

  // Engine with a top-speed taper (never above the effective maximum).
  if (throttle > 0 && brake <= 0) {
    const taper = 1 - clamp(vLong / effectiveMaxSpeed, 0, 1);
    vLong += stats.acceleration * accelMultiplier * throttle * taper * dt;
  }

  // Brake toward zero, then engage reverse at reduced acceleration.
  if (brake > 0) {
    if (vLong > 0) {
      vLong = Math.max(0, vLong - stats.braking * brake * dt);
    } else {
      // Braking to a stop, then holding brake engages reverse.
      const reverseMax = constants.reverseSpeedFactor * effectiveMaxSpeed;
      vLong -= stats.acceleration * accelMultiplier * constants.reverseAccelFactor * brake * dt;
      if (vLong < -reverseMax) vLong = -reverseMax;
    }
  }

  // Rolling resistance when coasting.
  if (throttle <= 0 && brake <= 0 && vLong !== 0) {
    const drop = constants.rollingResistance * dt;
    if (vLong > 0) vLong = Math.max(0, vLong - drop);
    else vLong = Math.min(0, vLong + drop);
  }

  // Lateral grip damping.
  vLat *= Math.exp(-stats.grip * dt);

  // Speed caps: hard top speed, reduced reverse limit.
  const reverseMax = constants.reverseSpeedFactor * effectiveMaxSpeed;
  if (vLong > effectiveMaxSpeed) vLong = effectiveMaxSpeed;
  if (vLong < -reverseMax) vLong = -reverseMax;

  vehicle.vx = cos * vLong - sin * vLat;
  vehicle.vy = sin * vLong + cos * vLat;
  vehicle.vLong = vLong;
  vehicle.vLat = vLat;
  vehicle.speed = Math.hypot(vehicle.vx, vehicle.vy);

  vehicle.x = (vehicle.x || 0) + vehicle.vx * dt;
  vehicle.y = (vehicle.y || 0) + vehicle.vy * dt;
  return vehicle;
}

const VehiclePhysics = { step, computeTurnFactor };
export default VehiclePhysics;
