// Nitro boost energy, activation, recharge and multiplier scaling
// (contracts/module-contracts.md §7, research.md R-13, data-model.md §5.3).
// Player-only meter; AI cars never boost. No DOM/Canvas/audio calls.

import defaultConfig from '../config/index.js';
import { computeNitroMultipliers } from '../entities/Vehicle.js';

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export class NitroSystem {
  constructor({ config: cfg = defaultConfig, eventBus = null } = {}) {
    this.config = cfg;
    this.eventBus = eventBus;
    // Vehicles that drained to empty while Space was held must release Space
    // before they can boost again (prevents auto re-trigger on recharge).
    this._emptyLatched = new WeakSet();
  }

  _syncStats(vehicle) {
    const stats = vehicle.effectiveStats || {};
    const current = vehicle.nitro || {};
    const capacity = Number.isFinite(stats.nitroCapacity)
      ? Math.max(0, stats.nitroCapacity)
      : Number.isFinite(current.capacity)
        ? Math.max(0, current.capacity)
        : 0;
    const multipliers = computeNitroMultipliers(stats, this.config);
    vehicle.nitro = {
      energy: 0,
      active: false,
      rechargeDelayRemaining: 0,
      ...current,
      capacity,
      accelMultiplier: multipliers.accelMultiplier,
      maxSpeedMultiplier: multipliers.maxSpeedMultiplier,
    };
    const nitro = vehicle.nitro;
    nitro.energy = clamp(nitro.energy, 0, capacity);
    nitro.active = !!nitro.active;
    nitro.rechargeDelayRemaining = Math.max(0, Number(nitro.rechargeDelayRemaining) || 0);
    return nitro;
  }

  resetVehicle(vehicle) {
    if (!vehicle) return null;
    const nitro = this._syncStats(vehicle);
    const isPlayer = !!vehicle.isPlayer && !vehicle.isAI;
    nitro.active = false;
    nitro.rechargeDelayRemaining = 0;
    nitro.energy = isPlayer ? nitro.capacity : 0;
    this._emptyLatched.delete(vehicle);
    return nitro;
  }

  canActivate(vehicle) {
    if (!vehicle || !vehicle.isPlayer || vehicle.isAI) return false;
    const nitro = vehicle.nitro;
    if (!nitro) return false;
    if (!vehicle.controls || !vehicle.controls.nitro) return false;
    if (!(Number(nitro.energy) > 0)) return false;
    if (this._emptyLatched.has(vehicle)) return false;
    return true;
  }

  getMeterSnapshot(vehicle) {
    const nitro = vehicle?.nitro || {};
    const capacity = Number.isFinite(nitro.capacity) ? Math.max(0, nitro.capacity) : 0;
    const energy = clamp(Number(nitro.energy) || 0, 0, capacity);
    const ratio = capacity > 0 ? energy / capacity : 0;
    return {
      energy,
      capacity,
      ratio,
      percent: Math.round(ratio * 100),
      active: !!nitro.active,
      rechargeDelayRemaining: Math.max(0, Number(nitro.rechargeDelayRemaining) || 0),
      canActivate: this.canActivate(vehicle),
      empty: energy <= 0,
    };
  }

  update(vehicles, raceStatus, dt) {
    // Frozen outside RACING: no drain, recharge, activation or state changes.
    if (raceStatus !== 'racing') return;
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (!Array.isArray(vehicles) || vehicles.length === 0) return;

    const constants = this.config.gameplay.nitro;
    const { drainRate, rechargeRate, rechargeDelay } = constants;

    for (const vehicle of vehicles) {
      if (!vehicle || !vehicle.nitro) continue;
      const nitro = vehicle.nitro;
      const capacity = Number.isFinite(nitro.capacity) ? Math.max(0, nitro.capacity) : 0;
      let energy = clamp(Number(nitro.energy) || 0, 0, capacity);
      nitro.energy = energy;

      // AI cars never boost, drain or recharge.
      if (!vehicle.isPlayer || vehicle.isAI) {
        nitro.active = false;
        nitro.rechargeDelayRemaining = 0;
        continue;
      }

      const wantsBoost = !!(vehicle.controls && vehicle.controls.nitro);
      if (!wantsBoost) this._emptyLatched.delete(vehicle);
      if (wantsBoost && energy <= 0) this._emptyLatched.add(vehicle);
      const canBoost = wantsBoost && energy > 0 && !this._emptyLatched.has(vehicle);

      if (nitro.active) {
        if (!canBoost) {
          nitro.active = false;
          nitro.rechargeDelayRemaining = rechargeDelay;
          this.eventBus?.emit('nitro:stop', { vehicleId: vehicle.id });
          if (energy <= 0) {
            this._emptyLatched.add(vehicle);
            this.eventBus?.emit('nitro:empty', { vehicleId: vehicle.id });
          }
          continue;
        }
        energy = Math.max(0, energy - drainRate * dt);
        nitro.energy = energy;
        nitro.rechargeDelayRemaining = 0;
        if (energy <= 0) {
          nitro.energy = 0;
          nitro.active = false;
          nitro.rechargeDelayRemaining = rechargeDelay;
          this._emptyLatched.add(vehicle);
          this.eventBus?.emit('nitro:stop', { vehicleId: vehicle.id });
          this.eventBus?.emit('nitro:empty', { vehicleId: vehicle.id });
        }
        continue;
      }

      if (canBoost) {
        nitro.active = true;
        nitro.rechargeDelayRemaining = 0;
        this.eventBus?.emit('nitro:start', { vehicleId: vehicle.id });
        energy = Math.max(0, energy - drainRate * dt);
        nitro.energy = energy;
        if (energy <= 0) {
          nitro.active = false;
          nitro.rechargeDelayRemaining = rechargeDelay;
          this._emptyLatched.add(vehicle);
          this.eventBus?.emit('nitro:stop', { vehicleId: vehicle.id });
          this.eventBus?.emit('nitro:empty', { vehicleId: vehicle.id });
        }
        continue;
      }

      // Inactive and not activating: wait out the recharge delay, then recharge.
      const delay = Math.max(0, Number(nitro.rechargeDelayRemaining) || 0);
      if (delay > 0) {
        const remaining = delay - dt;
        if (remaining > 1e-12) {
          nitro.rechargeDelayRemaining = remaining;
        } else {
          nitro.rechargeDelayRemaining = 0;
          const rechargeTime = Math.max(0, -remaining);
          if (rechargeTime > 0 && energy < capacity) {
            nitro.energy = Math.min(capacity, energy + rechargeRate * rechargeTime);
          }
        }
      } else if (energy < capacity) {
        nitro.energy = Math.min(capacity, energy + rechargeRate * dt);
      }
    }
  }
}

export default NitroSystem;
