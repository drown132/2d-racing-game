// Collision damage, per-vehicle cooldown, damage states and capped stat
// penalties (contracts/module-contracts.md §7, research.md R-14,
// data-model.md §5.3/§6.3). Damage never immobilizes a vehicle.

import defaultConfig from '../config/index.js';
import { computeEffectiveStats } from './UpgradeManager.js';
import { getDamageStateFor } from '../entities/Vehicle.js';

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function computeDamageForImpact(impactSpeed, cfg = defaultConfig) {
  const damage = cfg.gameplay.damage;
  const speed = Number.isFinite(impactSpeed) ? impactSpeed : 0;
  return clamp(
    damage.minPerEvent + Math.max(0, speed - damage.thresholdSpeed) * damage.scale,
    damage.minPerEvent,
    damage.maxPerEvent,
  );
}

export function getStateForDamage(damage, cfg = defaultConfig) {
  return getDamageStateFor(damage, cfg);
}

export class DamageSystem {
  constructor({ config: cfg = defaultConfig, eventBus = null } = {}) {
    this.config = cfg;
    this.eventBus = eventBus;
    // Keyed by vehicle object so a fresh race attempt never inherits old cooldowns.
    this._cooldowns = new Map();
  }

  computeDamageForImpact(impactSpeed) {
    return computeDamageForImpact(impactSpeed, this.config);
  }

  getStateForDamage(damage) {
    return getStateForDamage(damage, this.config);
  }

  _remaining(vehicle) {
    const tracked = this._cooldowns.get(vehicle) || 0;
    const field = Number.isFinite(vehicle.damageCooldownRemaining)
      ? Math.max(0, vehicle.damageCooldownRemaining)
      : 0;
    if (field > tracked + 1e-12) {
      this._cooldowns.set(vehicle, field);
      return field;
    }
    return tracked;
  }

  _setCooldown(vehicle, seconds) {
    if (seconds > 0) this._cooldowns.set(vehicle, seconds);
    else this._cooldowns.delete(vehicle);
    vehicle.damageCooldownRemaining = Math.max(0, seconds);
  }

  tick(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    for (const [vehicle, remaining] of Array.from(this._cooldowns.entries())) {
      const next = remaining - dt;
      if (next <= 1e-9) {
        this._cooldowns.delete(vehicle);
        vehicle.damageCooldownRemaining = 0;
      } else {
        this._cooldowns.set(vehicle, next);
        vehicle.damageCooldownRemaining = next;
      }
    }
  }

  _recompute(vehicle, damage) {
    if (typeof vehicle.recomputeStats === 'function') {
      vehicle.recomputeStats();
    } else if (vehicle.baseDef) {
      vehicle.effectiveStats = computeEffectiveStats(
        vehicle.baseDef,
        vehicle.upgrades || {},
        damage,
        this.config,
      );
    }
    vehicle.damageState = getStateForDamage(damage, this.config);
  }

  _applyDamage(vehicle, amount, changes) {
    if (!vehicle) return;
    if (this._remaining(vehicle) > 1e-9) return;
    const max = this.config.gameplay.damage.max;
    const current = clamp(Number.isFinite(vehicle.damage) ? vehicle.damage : 0, 0, max);
    vehicle.damage = current;
    if (current >= max) return;
    const next = clamp(current + amount, 0, max);
    const delta = next - current;
    if (!(delta > 0)) return;

    vehicle.damage = next;
    this._recompute(vehicle, next);
    this._setCooldown(vehicle, this.config.gameplay.damage.cooldown);

    const change = {
      vehicleId: vehicle.id,
      damage: next,
      state: vehicle.damageState,
      delta,
    };
    changes.push(change);
    this.eventBus?.emit('damage:changed', change);
  }

  handleCollisions(events, vehicles) {
    const changes = [];
    if (!Array.isArray(events) || events.length === 0) return changes;
    if (!Array.isArray(vehicles) || vehicles.length === 0) return changes;

    const byId = new Map();
    for (const vehicle of vehicles) {
      if (vehicle && vehicle.id !== undefined) byId.set(vehicle.id, vehicle);
    }

    for (const event of events) {
      if (!event) continue;
      const amount = this.computeDamageForImpact(event.impactSpeed);
      const a = byId.get(event.aId) || null;
      const b =
        event.bId !== null && event.bId !== undefined ? byId.get(event.bId) || null : null;
      if (a) this._applyDamage(a, amount, changes);
      if (b && b !== a) this._applyDamage(b, amount, changes);
    }
    return changes;
  }
}

export default DamageSystem;
