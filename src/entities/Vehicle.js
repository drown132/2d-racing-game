// Shared runtime vehicle entity (data-model.md §5.3).
// Holds identity, transform, motion, controls, stats, nitro, damage and race
// progress. All subclasses share the same VehiclePhysics implementation.

import defaultConfig from '../config/index.js';
import { computeEffectiveStats } from '../systems/UpgradeManager.js';

export const ZERO_UPGRADES = Object.freeze({
  engine: 0,
  tires: 0,
  handling: 0,
  brakes: 0,
  nitro: 0,
  boost: 0,
});

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function finiteOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

export function normalizeUpgrades(levels = null) {
  const out = { ...ZERO_UPGRADES };
  if (!levels || typeof levels !== 'object') return out;
  for (const category of Object.keys(ZERO_UPGRADES)) {
    const level = levels[category];
    out[category] = Number.isInteger(level) ? clamp(level, 0, 4) : 0;
  }
  return out;
}

export function getDamageStateFor(damage, cfg = defaultConfig) {
  const rounded = Math.round(clamp(damage, 0, 100));
  const states = cfg.gameplay.damage.states;
  for (const [name, range] of Object.entries(states)) {
    if (rounded >= range.min && rounded <= range.max) return name;
  }
  return 'critical';
}

export function computeNitroMultipliers(effectiveStats, cfg = defaultConfig) {
  const nitro = cfg.gameplay.nitro;
  const power = Number.isFinite(effectiveStats?.nitroPower) ? effectiveStats.nitroPower : 1;
  return {
    accelMultiplier: 1 + (nitro.boostAccelMultiplier - 1) * power,
    maxSpeedMultiplier: 1 + (nitro.boostMaxSpeedMultiplier - 1) * power,
  };
}

export class Vehicle {
  constructor({
    id = 'vehicle',
    competitorId = 'player',
    name = null,
    vehicleId = 'starter-gt',
    baseDef = null,
    upgrades = null,
    damage = 0,
    effectiveStats = null,
    isPlayer = false,
    isAI = false,
    x = 0,
    y = 0,
    angle = 0,
    nitro = null,
    config: cfg = defaultConfig,
    upgradeManager = null,
  } = {}) {
    const definition = baseDef || cfg.vehicles[vehicleId];
    if (!definition) throw new Error(`Unknown vehicle definition: ${vehicleId}`);

    this.id = id;
    this.competitorId = competitorId;
    this.name = name || definition.name || vehicleId;
    this.vehicleId = vehicleId;
    this.isPlayer = !!isPlayer;
    this.isAI = !!isAI;
    this.config = cfg;

    this.x = finiteOr(x, 0);
    this.y = finiteOr(y, 0);
    this.angle = finiteOr(angle, 0);
    this.prevX = this.x;
    this.prevY = this.y;
    this.vx = 0;
    this.vy = 0;
    this.speed = 0;
    this.vLong = 0;
    this.vLat = 0;
    this.steerSmoothed = 0;

    this.controls = { throttle: 0, brake: 0, steer: 0, nitro: false };

    this.baseDef = definition;
    this.upgrades = normalizeUpgrades(upgrades);
    this.damage = clamp(damage, 0, 100);
    this.effectiveStats =
      effectiveStats ||
      (upgradeManager && typeof upgradeManager.computeEffectiveStats === 'function'
        ? upgradeManager.computeEffectiveStats(definition, this.upgrades, this.damage)
        : computeEffectiveStats(definition, this.upgrades, this.damage, cfg));

    const multipliers = computeNitroMultipliers(this.effectiveStats, cfg);
    this.nitro = {
      energy: this.effectiveStats.nitroCapacity,
      capacity: this.effectiveStats.nitroCapacity,
      active: false,
      rechargeDelayRemaining: 0,
      ...multipliers,
      ...(nitro || {}),
    };
    if (!Number.isFinite(this.nitro.capacity)) this.nitro.capacity = this.effectiveStats.nitroCapacity;
    this.nitro.energy = clamp(this.nitro.energy, 0, this.nitro.capacity);

    this.damageState = getDamageStateFor(this.damage, cfg);
    this.damageCooldownRemaining = 0;
    this.collisions = { wall: 0, obstacle: 0, car: 0 };

    this.resetRaceProgress();
  }

  resetRaceProgress() {
    this.prevX = this.x;
    this.prevY = this.y;
    this.nextGateIndex = 1;
    this.lapsCompleted = 0;
    this.lapTimesMs = [];
    this.currentLapStartMs = 0;
    this.finished = false;
    this.finishTimeMs = null;
    this.finishOrder = null;
    this.position = 1;
    this.raceProgress = 0;
    return this;
  }

  recomputeStats(upgradeManager = null) {
    this.damage = clamp(this.damage, 0, 100);
    this.effectiveStats =
      upgradeManager && typeof upgradeManager.computeEffectiveStats === 'function'
        ? upgradeManager.computeEffectiveStats(this.baseDef, this.upgrades, this.damage)
        : computeEffectiveStats(this.baseDef, this.upgrades, this.damage, this.config);
    const multipliers = computeNitroMultipliers(this.effectiveStats, this.config);
    this.nitro.capacity = this.effectiveStats.nitroCapacity;
    this.nitro.energy = clamp(this.nitro.energy, 0, this.nitro.capacity);
    this.nitro.accelMultiplier = multipliers.accelMultiplier;
    this.nitro.maxSpeedMultiplier = multipliers.maxSpeedMultiplier;
    this.damageState = getDamageStateFor(this.damage, this.config);
    return this.effectiveStats;
  }

  applyControls(controls = null) {
    if (!controls) {
      this.controls.throttle = 0;
      this.controls.brake = 0;
      this.controls.steer = 0;
      this.controls.nitro = false;
      return this.controls;
    }
    this.controls.throttle = clamp(Number(controls.throttle) || 0, 0, 1);
    this.controls.brake = clamp(Number(controls.brake) || 0, 0, 1);
    this.controls.steer = clamp(Number(controls.steer) || 0, -1, 1);
    this.controls.nitro = !!controls.nitro;
    return this.controls;
  }

  snapshot() {
    return {
      id: this.id,
      competitorId: this.competitorId,
      name: this.name,
      vehicleId: this.vehicleId,
      isPlayer: this.isPlayer,
      isAI: this.isAI,
      x: this.x,
      y: this.y,
      angle: this.angle,
      prevX: this.prevX,
      prevY: this.prevY,
      vx: this.vx,
      vy: this.vy,
      speed: this.speed,
      vLong: this.vLong,
      vLat: this.vLat,
      steerSmoothed: this.steerSmoothed,
      controls: { ...this.controls },
      upgrades: { ...this.upgrades },
      damage: this.damage,
      damageState: this.damageState,
      damageCooldownRemaining: this.damageCooldownRemaining,
      collisions: { ...this.collisions },
      effectiveStats: { ...this.effectiveStats },
      nitro: { ...this.nitro },
      nextGateIndex: this.nextGateIndex,
      lapsCompleted: this.lapsCompleted,
      lapTimesMs: this.lapTimesMs.slice(),
      currentLapStartMs: this.currentLapStartMs,
      finished: this.finished,
      finishTimeMs: this.finishTimeMs,
      finishOrder: this.finishOrder,
      position: this.position,
      raceProgress: this.raceProgress,
    };
  }
}

export default Vehicle;
