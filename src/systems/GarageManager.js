// Vehicle ownership, purchase, selection, damage and repair
// (contracts/module-contracts.md §7, data-model.md §3.3/§3.7).

import defaultConfig from '../config/index.js';

const UPGRADE_ORDER_FALLBACK = ['engine', 'tires', 'handling', 'brakes', 'nitro', 'boost'];

export class GarageManager {
  constructor({ saveManager, economyManager, eventBus = null, config: cfg = defaultConfig } = {}) {
    this.saveManager = saveManager;
    this.economyManager = economyManager;
    this.eventBus = eventBus;
    this.config = cfg;
  }

  _save() {
    return this.saveManager.getSave();
  }

  _upgradeOrder() {
    const order = this.config.upgrades?.order;
    return Array.isArray(order) && order.length > 0 ? order : UPGRADE_ORDER_FALLBACK;
  }

  _zeroUpgrades() {
    const levels = {};
    for (const cat of this._upgradeOrder()) levels[cat] = 0;
    return levels;
  }

  _addVehicle(id) {
    const save = this._save();
    const garage = save.garage;
    if (!garage.ownedCars.includes(id)) garage.ownedCars.push(id);
    if (!garage.upgrades[id]) garage.upgrades[id] = this._zeroUpgrades();
    else {
      for (const cat of this._upgradeOrder()) {
        if (!Number.isInteger(garage.upgrades[id][cat])) garage.upgrades[id][cat] = 0;
      }
    }
    if (!Number.isFinite(garage.damage[id])) garage.damage[id] = 0;
  }

  owns(id) {
    return this._save().garage.ownedCars.includes(id);
  }

  getOwnedVehicleIds() {
    return this._save().garage.ownedCars.slice();
  }

  getSelectedVehicleId() {
    return this._save().garage.selectedCar;
  }

  selectVehicle(id) {
    const garage = this._save().garage;
    if (typeof id !== 'string' || !this.config.vehicles[id]) {
      return { ok: false, reason: 'UNKNOWN_VEHICLE' };
    }
    if (!garage.ownedCars.includes(id)) {
      return { ok: false, reason: 'NOT_OWNED' };
    }
    garage.selectedCar = id;
    this.eventBus?.emit('vehicle:selected', { vehicleId: id });
    this.saveManager.save();
    return { ok: true, vehicleId: id };
  }

  purchaseVehicle(id) {
    const save = this._save();
    const def = this.config.vehicles[id];
    if (!def) return { ok: false, reason: 'UNKNOWN_VEHICLE' };
    if (this.owns(id)) return { ok: false, reason: 'ALREADY_OWNED' };
    const unlock = def.unlock || { type: 'free' };
    if (unlock.type === 'level') {
      return { ok: false, reason: 'LOCKED_LEVEL', requiredLevel: unlock.level };
    }
    if (unlock.type === 'coins') {
      const cost = unlock.cost;
      const spend = this.economyManager.spendCoins(cost, 'purchase-vehicle', `purchase:${id}`);
      if (!spend.ok) {
        return {
          ok: false,
          reason: spend.reason === 'INSUFFICIENT_COINS' ? 'INSUFFICIENT_COINS' : spend.reason,
          cost,
          coins: spend.coins,
          shortfall: Math.max(0, cost - spend.coins),
        };
      }
      this._addVehicle(id);
      this.eventBus?.emit('vehicle:purchased', { vehicleId: id, cost });
      this.saveManager.save();
      return { ok: true, vehicleId: id, cost, coins: save.player.coins };
    }
    // Free vehicle (starter is pre-owned; recovers if missing).
    this._addVehicle(id);
    this.eventBus?.emit('vehicle:purchased', { vehicleId: id, cost: 0 });
    this.saveManager.save();
    return { ok: true, vehicleId: id, cost: 0, coins: save.player.coins };
  }

  // Used by ProgressionManager/normalization; no save call (boundary owner persists).
  grantVehicleForLevel(id) {
    const def = this.config.vehicles[id];
    if (!def) return false;
    if (this.owns(id)) return false;
    if (def.unlock?.type !== 'level') return false;
    this._addVehicle(id);
    return true;
  }

  getUpgrades(id) {
    const levels = this._save().garage.upgrades[id];
    if (!levels) return null;
    return { ...levels };
  }

  getDamage(id) {
    const value = this._save().garage.damage[id];
    return Number.isFinite(value) ? value : 0;
  }

  getRepairCost(id) {
    if (!this.owns(id)) return null;
    const damage = this.getDamage(id);
    if (!(damage > 0)) return null;
    return this.economyManager.calculateRepairCost(damage);
  }

  getRepairReason(id) {
    if (!this.owns(id)) return 'NOT_OWNED';
    if (!(this.getDamage(id) > 0)) return 'NO_DAMAGE';
    return null;
  }

  repairVehicle(id) {
    const save = this._save();
    if (!this.config.vehicles[id]) return { ok: false, reason: 'UNKNOWN_VEHICLE' };
    if (!this.owns(id)) return { ok: false, reason: 'NOT_OWNED' };
    const damage = this.getDamage(id);
    if (!(damage > 0)) return { ok: false, reason: 'NO_DAMAGE' };
    const cost = this.economyManager.calculateRepairCost(damage);
    const txId = this.economyManager.createTransactionId();
    const spend = this.economyManager.spendCoins(cost, 'repair', `repair:${id}:${txId}`, { transactionId: txId });
    if (!spend.ok) {
      return {
        ok: false,
        reason: spend.reason === 'INSUFFICIENT_COINS' ? 'INSUFFICIENT_COINS' : spend.reason,
        cost,
        coins: spend.coins,
        shortfall: Math.max(0, cost - spend.coins),
      };
    }
    save.garage.damage[id] = 0;
    this.eventBus?.emit('vehicle:repaired', { vehicleId: id, cost });
    this.saveManager.save();
    return { ok: true, vehicleId: id, cost, coins: save.player.coins };
  }

  // In-memory damage update used at scored settlement / restoration; caller saves.
  applyRaceDamage(id, damage) {
    const garage = this._save().garage;
    if (!garage.ownedCars.includes(id)) return false;
    const value = Number.isFinite(damage) ? Math.max(0, Math.min(100, damage)) : 0;
    garage.damage[id] = Math.round(value * 100) / 100;
    return true;
  }
}

export default GarageManager;
