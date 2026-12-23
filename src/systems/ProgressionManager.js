// XP, levels, level-up coin rewards, derived unlocks and race outcome totals
// (contracts/config-contract.md §7, contracts/module-contracts.md §7).

import defaultConfig from '../config/index.js';
import { TRACK_LIST } from '../tracks/TrackData.js';

export function computeXpForLevel(level, cfg = defaultConfig) {
  const base = cfg.progression.levelBaseXp;
  const step = cfg.progression.levelStepXp;
  const l = Math.max(1, Math.trunc(level));
  return base + (l - 1) * step;
}

export function computeCumulativeXpForLevel(level, cfg = defaultConfig) {
  const l = Math.max(1, Math.trunc(level));
  let total = 0;
  for (let k = 1; k < l; k += 1) total += computeXpForLevel(k, cfg);
  return total;
}

export function computeLevelForXp(xp, cfg = defaultConfig) {
  const value = Number.isFinite(xp) && xp > 0 ? Math.floor(xp) : 0;
  let level = 1;
  while (value >= computeCumulativeXpForLevel(level + 1, cfg)) level += 1;
  return level;
}

export class ProgressionManager {
  constructor({
    saveManager,
    eventBus = null,
    garageManager = null,
    economyManager = null,
    config: cfg = defaultConfig,
  } = {}) {
    this.saveManager = saveManager;
    this.eventBus = eventBus;
    this.garageManager = garageManager;
    this.economyManager = economyManager;
    this.config = cfg;
  }

  _save() {
    return this.saveManager.getSave();
  }

  xpForLevel(level) {
    return computeXpForLevel(level, this.config);
  }

  cumulativeXpForLevel(level) {
    return computeCumulativeXpForLevel(level, this.config);
  }

  levelForXp(xp) {
    return computeLevelForXp(xp, this.config);
  }

  getLevelProgress() {
    const player = this._save().player;
    const level = this.levelForXp(player.xp);
    const levelStartXp = this.cumulativeXpForLevel(level);
    const nextLevelXp = this.cumulativeXpForLevel(level + 1);
    const xpIntoLevel = Math.max(0, player.xp - levelStartXp);
    const xpForNextLevel = nextLevelXp - levelStartXp;
    const progress = xpForNextLevel > 0 ? Math.max(0, Math.min(1, xpIntoLevel / xpForNextLevel)) : 0;
    return {
      level,
      xp: player.xp,
      levelStartXp,
      nextLevelXp,
      xpIntoLevel,
      xpForNextLevel,
      progress,
    };
  }

  // Re-derive player.level from xp (used on load/recovery). Returns the derived level.
  normalizeLevel() {
    const save = this._save();
    save.player.level = this.levelForXp(save.player.xp);
    return save.player.level;
  }

  _unlockTracksForLevel(save, level) {
    const unlocked = [];
    const table = this.config.progression.trackUnlocks || {};
    const orderedIds = TRACK_LIST.map((t) => t.id);
    const allIds = new Set([...orderedIds, ...Object.keys(table)]);
    for (const trackId of allIds) {
      const required = table[trackId];
      if (!Number.isFinite(required)) continue;
      if (level >= required && !save.tracks.unlocked.includes(trackId)) {
        save.tracks.unlocked.push(trackId);
        unlocked.push(trackId);
      }
    }
    return unlocked;
  }

  _grantVehiclesForLevel(save, level) {
    const granted = [];
    for (const vehicleId of Object.keys(this.config.vehicles)) {
      const def = this.config.vehicles[vehicleId];
      if (def.unlock?.type !== 'level') continue;
      if (level < def.unlock.level) continue;
      if (save.garage.ownedCars.includes(vehicleId)) continue;
      if (this.garageManager && typeof this.garageManager.grantVehicleForLevel === 'function') {
        if (this.garageManager.grantVehicleForLevel(vehicleId)) granted.push(vehicleId);
      } else {
        save.garage.ownedCars.push(vehicleId);
        const levels = {};
        for (const cat of this.config.upgrades.order) levels[cat] = 0;
        save.garage.upgrades[vehicleId] = levels;
        save.garage.damage[vehicleId] = 0;
        granted.push(vehicleId);
      }
    }
    return granted;
  }

  addXp(refId, amount) {
    const save = this._save();
    const currentXp = save.player.xp;
    const previousLevel = this.levelForXp(currentXp);
    const baseResult = {
      awarded: false,
      xp: currentXp,
      previousLevel,
      level: previousLevel,
      levelUps: [],
      unlockedTracks: [],
      unlockedVehicles: [],
      coinRewards: [],
    };
    if (typeof refId !== 'string' || refId.length === 0) {
      return { ...baseResult, reason: 'INVALID_REF' };
    }
    const rounded = Number.isFinite(amount) ? Math.round(amount) : 0;
    if (rounded <= 0) return { ...baseResult, reason: 'INVALID_AMOUNT' };
    if (save.claimedRewards.includes(refId)) {
      return { ...baseResult, alreadyClaimed: true };
    }
    save.claimedRewards.push(refId);
    const newXp = currentXp + rounded;
    save.player.xp = newXp;
    const newLevel = this.levelForXp(newXp);
    save.player.level = newLevel;

    const levelUps = [];
    const unlockedTracks = [];
    const unlockedVehicles = [];
    const coinRewards = [];
    const levelUpReward = this.config.economy.levelUpReward;

    for (let n = previousLevel + 1; n <= newLevel; n += 1) {
      const tracks = this._unlockTracksForLevel(save, n);
      const vehicles = this._grantVehiclesForLevel(save, n);
      const ref = `level:${n}`;
      let coinReward = 0;
      if (this.economyManager) {
        const award = this.economyManager.awardCoins(ref, levelUpReward, 'level-up');
        if (award.awarded) coinReward = levelUpReward;
      } else if (!save.claimedRewards.includes(ref)) {
        save.claimedRewards.push(ref);
        save.player.coins += levelUpReward;
        coinReward = levelUpReward;
      }
      if (coinReward > 0) coinRewards.push({ level: n, amount: coinReward, refId: ref });
      levelUps.push({
        previousLevel: n - 1,
        level: n,
        coinReward,
        unlockedTracks: tracks,
        unlockedVehicles: vehicles,
      });
      unlockedTracks.push(...tracks);
      unlockedVehicles.push(...vehicles);
    }

    this.eventBus?.emit('xp:changed', { xp: newXp, level: newLevel, previousLevel });
    for (const levelUp of levelUps) {
      this.eventBus?.emit('levelup', levelUp);
    }
    return {
      awarded: true,
      xp: newXp,
      previousLevel,
      level: newLevel,
      levelUps,
      unlockedTracks,
      unlockedVehicles,
      coinRewards,
    };
  }

  recordRaceOutcome({ mode, position } = {}) {
    const player = this._save().player;
    player.totalRaces += 1;
    if ((mode === 'circuit' || mode === 'championship') && position === 1) {
      player.totalWins += 1;
    }
    return { totalRaces: player.totalRaces, totalWins: player.totalWins };
  }
}

export default ProgressionManager;
