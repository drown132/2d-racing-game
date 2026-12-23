// Six-category upgrade system and effective/display statistics
// (contracts/config-contract.md §4-§5, contracts/module-contracts.md §7).

import defaultConfig from '../config/index.js';

const ZERO_LEVELS = { engine: 0, tires: 0, handling: 0, brakes: 0, nitro: 0, boost: 0 };

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function bar(value) {
  const c = clamp(value, 0, 1);
  if (c > 1 - 1e-9) return 1;
  if (c < 1e-9) return 0;
  return c;
}

function levelOf(levels, category) {
  const v = levels ? levels[category] : 0;
  return Number.isInteger(v) ? clamp(v, 0, 4) : 0;
}

export function computeEffectiveStats(vehicleDef, upgradeLevels = ZERO_LEVELS, damage = 0, cfg = defaultConfig) {
  const constants = cfg.upgrades.statConstants;
  const physiology = cfg.gameplay.physics;
  const penalties = cfg.gameplay.damage.penalties;
  const e = levelOf(upgradeLevels, 'engine');
  const t = levelOf(upgradeLevels, 'tires');
  const h = levelOf(upgradeLevels, 'handling');
  const b = levelOf(upgradeLevels, 'brakes');
  const n = levelOf(upgradeLevels, 'nitro');
  const c = levelOf(upgradeLevels, 'boost');
  const dmgRaw = Number.isFinite(damage) ? clamp(damage, 0, 100) : 0;
  const dmg = dmgRaw / 100;

  const maxSpeed = vehicleDef.maxSpeed * (1 + constants.maxSpeedPerEngineLevel * e) * (1 - penalties.maxSpeed * dmg);
  const acceleration =
    vehicleDef.acceleration * (1 + constants.accelerationPerEngineLevel * e) * (1 - penalties.acceleration * dmg);
  const braking = vehicleDef.braking * (1 + constants.brakingPerBrakesLevel * b);
  const handlingBase = vehicleDef.handling * (1 - penalties.handling * dmg);
  const grip = physiology.gripBase * handlingBase * (1 + constants.gripPerTiresLevel * t);
  const turnRate = physiology.turnRateBase * handlingBase * (1 + constants.turnRatePerHandlingLevel * h);
  const nitroCapacity = vehicleDef.nitroCapacity * (1 + constants.nitroCapacityPerNitroLevel * n);
  const nitroPower = 1 + constants.boostPowerPerBoostLevel * c;

  return {
    maxSpeed,
    acceleration,
    braking,
    handlingBase,
    grip,
    turnRate,
    nitroCapacity,
    nitroPower,
  };
}

export function getDisplayStats(vehicleDef, upgradeLevels = ZERO_LEVELS, damage = 0, cfg = defaultConfig) {
  const eff = computeEffectiveStats(vehicleDef, upgradeLevels, damage, cfg);
  const limits = cfg.upgrades.displayLimits;
  const constants = cfg.upgrades.statConstants;
  const penalties = cfg.gameplay.damage.penalties;
  const t = levelOf(upgradeLevels, 'tires');
  const h = levelOf(upgradeLevels, 'handling');
  const dmgRaw = Number.isFinite(damage) ? clamp(damage, 0, 100) : 0;
  const dmg = dmgRaw / 100;
  const drainRate = cfg.gameplay.nitro.drainRate;

  const handlingRating = Math.round(
    100 * vehicleDef.handling * (1 + constants.gripPerTiresLevel * t) * (1 + constants.turnRatePerHandlingLevel * h) * (1 - penalties.handling * dmg),
  );
  const nitroSeconds = Math.round((eff.nitroCapacity / drainRate) * 10) / 10;
  const boostPct = Math.round(100 * eff.nitroPower);

  const topSpeed = {
    key: 'topSpeed',
    label: 'Top Speed',
    value: Math.round(eff.maxSpeed),
    unit: 'km/h',
    bar: bar(eff.maxSpeed / limits.topSpeed),
  };
  const acceleration = {
    key: 'acceleration',
    label: 'Acceleration',
    value: Math.round(eff.acceleration),
    unit: '',
    bar: bar(eff.acceleration / limits.acceleration),
  };
  const handling = {
    key: 'handling',
    label: 'Handling',
    value: handlingRating,
    unit: '',
    bar: bar(handlingRating / limits.handling),
  };
  const braking = {
    key: 'braking',
    label: 'Braking',
    value: Math.round(eff.braking),
    unit: '',
    bar: bar(eff.braking / limits.braking),
  };
  const nitro = {
    key: 'nitro',
    label: 'Nitro',
    value: nitroSeconds,
    unit: 's boost',
    bar: bar(eff.nitroCapacity / limits.nitro),
  };
  const boost = {
    key: 'boost',
    label: 'Boost',
    value: boostPct,
    unit: '% boost power',
    bar: bar((eff.nitroPower - 1) / limits.boostPowerSpan),
  };
  return { topSpeed, acceleration, handling, braking, nitro, boost };
}

export function formatUpgradeStat(category, stats) {
  switch (category) {
    case 'engine':
      return `Top Speed ${stats.topSpeed.value} km/h · Accel ${stats.acceleration.value}`;
    case 'tires':
    case 'handling':
      return `Handling ${stats.handling.value}`;
    case 'brakes':
      return `Braking ${stats.braking.value}`;
    case 'nitro':
      return `Nitro ${stats.nitro.value} s boost`;
    case 'boost':
      return `Boost power ${stats.boost.value}%`;
    default:
      return '';
  }
}

export class UpgradeManager {
  constructor({
    saveManager,
    garageManager,
    economyManager,
    eventBus = null,
    config: cfg = defaultConfig,
  } = {}) {
    this.saveManager = saveManager;
    this.garageManager = garageManager;
    this.economyManager = economyManager;
    this.eventBus = eventBus;
    this.config = cfg;
  }

  _save() {
    return this.saveManager.getSave();
  }

  getUpgradeDefinitions() {
    return this.config.upgrades;
  }

  getUpgradeLevel(vehicleId, category) {
    const levels = this.garageManager.getUpgrades(vehicleId);
    if (!levels) return 0;
    const v = levels[category];
    return Number.isInteger(v) ? v : 0;
  }

  computeEffectiveStats(vehicleDef, upgradeLevels, damage = 0) {
    return computeEffectiveStats(vehicleDef, upgradeLevels, damage, this.config);
  }

  getDisplayStats(vehicleDef, upgradeLevels, damage = 0) {
    return getDisplayStats(vehicleDef, upgradeLevels, damage, this.config);
  }

  formatCategoryValue(category, stats) {
    return formatUpgradeStat(category, stats);
  }

  getUpgradePreview(vehicleId) {
    const def = this.config.vehicles[vehicleId];
    if (!def) return [];
    const owned = this.garageManager.owns(vehicleId);
    const currentLevels = owned ? this.garageManager.getUpgrades(vehicleId) || { ...ZERO_LEVELS } : { ...ZERO_LEVELS };
    const damage = owned ? this.garageManager.getDamage(vehicleId) : 0;
    const maxLevel = this.config.upgrades.maxLevel;
    const order = this.config.upgrades.order;
    const currentStats = this.getDisplayStats(def, currentLevels, damage);
    const previews = [];
    for (const category of order) {
      const meta = this.config.upgrades.categories[category];
      const level = Number.isInteger(currentLevels[category]) ? currentLevels[category] : 0;
      const isMaxed = level >= maxLevel;
      const nextLevels = isMaxed ? null : { ...currentLevels, [category]: level + 1 };
      const nextStats = nextLevels ? this.getDisplayStats(def, nextLevels, damage) : null;
      previews.push({
        category,
        id: category,
        label: meta.label,
        effectLabel: meta.effectLabel,
        level,
        maxLevel,
        isMaxed,
        nextCost: isMaxed ? null : meta.costs[level],
        current: currentStats,
        next: nextStats,
        currentText: formatUpgradeStat(category, currentStats),
        nextText: isMaxed ? 'MAX' : formatUpgradeStat(category, nextStats),
      });
    }
    return previews;
  }

  purchaseUpgrade(vehicleId, category) {
    const save = this._save();
    const def = this.config.vehicles[vehicleId];
    if (!def) return { ok: false, reason: 'UNKNOWN_VEHICLE' };
    const meta = this.config.upgrades.categories[category];
    if (!meta) return { ok: false, reason: 'UNKNOWN_CATEGORY' };
    if (!this.garageManager.owns(vehicleId)) return { ok: false, reason: 'NOT_OWNED' };
    const levels = save.garage.upgrades[vehicleId];
    const level = Number.isInteger(levels?.[category]) ? levels[category] : 0;
    const maxLevel = meta.maxLevel ?? this.config.upgrades.maxLevel;
    if (level >= maxLevel) return { ok: false, reason: 'MAX_LEVEL', level };
    const cost = meta.costs[level];
    const newLevel = level + 1;
    const spend = this.economyManager.spendCoins(cost, 'upgrade', `upgrade:${vehicleId}:${category}:${newLevel}`);
    if (!spend.ok) {
      return {
        ok: false,
        reason: spend.reason === 'INSUFFICIENT_COINS' ? 'INSUFFICIENT_COINS' : spend.reason,
        cost,
        coins: spend.coins,
        shortfall: Math.max(0, cost - spend.coins),
      };
    }
    levels[category] = newLevel;
    this.eventBus?.emit('upgrade:purchased', { vehicleId, category, level: newLevel, cost });
    this.saveManager.save();
    return { ok: true, vehicleId, category, level: newLevel, cost, coins: save.player.coins };
  }
}

export default UpgradeManager;
