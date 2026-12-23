import config from '../../src/config/index.js';
import { computeEffectiveStats } from '../../src/systems/UpgradeManager.js';

export const PHYSICS = config.gameplay.physics;
export const DT = config.gameplay.fixedStep;
export const ZERO_UPGRADES = { engine: 0, tires: 0, handling: 0, brakes: 0, nitro: 0, boost: 0 };

export function makeTestVehicle(overrides = {}) {
  const angle = overrides.angle ?? 0;
  const vx = overrides.vx ?? 0;
  const vy = overrides.vy ?? 0;
  const damage = overrides.damage ?? 0;
  const upgrades = overrides.upgrades ?? ZERO_UPGRADES;
  const baseDef = overrides.baseDef ?? config.vehicles['starter-gt'];
  const stats = overrides.effectiveStats ?? computeEffectiveStats(baseDef, upgrades, damage, config);
  return {
    id: overrides.id ?? 'test-car',
    x: overrides.x ?? 500,
    y: overrides.y ?? 500,
    angle,
    prevX: overrides.x ?? 500,
    prevY: overrides.y ?? 500,
    vx,
    vy,
    speed: Math.hypot(vx, vy),
    vLong: 0,
    vLat: 0,
    steerSmoothed: 0,
    controls: { throttle: 0, brake: 0, steer: 0, nitro: false, ...(overrides.controls || {}) },
    effectiveStats: stats,
    nitro: {
      active: false,
      energy: stats.nitroCapacity,
      capacity: stats.nitroCapacity,
      rechargeDelayRemaining: 0,
      accelMultiplier: 1,
      maxSpeedMultiplier: 1,
      ...(overrides.nitro || {}),
    },
  };
}

export function runPhysicsSteps(stepFn, vehicle, seconds, controls = null) {
  if (controls) Object.assign(vehicle.controls, controls);
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i += 1) stepFn(vehicle, DT, PHYSICS);
  return vehicle;
}

export function velocityAngle(vehicle) {
  return Math.atan2(vehicle.vy, vehicle.vx);
}

export function normalizeAngle(a) {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
}
