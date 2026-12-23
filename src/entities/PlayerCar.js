// Player-controlled runtime car (data-model.md §5.3).
// Extends Vehicle with the player identity and the control surface filled from
// InputManager each fixed step. No physics overrides.

import defaultConfig from '../config/index.js';
import { Vehicle } from './Vehicle.js';

export class PlayerCar extends Vehicle {
  constructor({ id = 'player', name = null, ...options } = {}) {
    super({
      ...options,
      id,
      name,
      competitorId: 'player',
      isPlayer: true,
      isAI: false,
    });
  }
}

// Builds the player car from the selected garage vehicle, its six-category
// upgrade levels and saved damage. Keeps GarageManager as the save owner.
export function createPlayerCar({
  garageManager,
  upgradeManager = null,
  config: cfg = defaultConfig,
  id = 'player',
  x = 0,
  y = 0,
  angle = 0,
} = {}) {
  if (!garageManager) throw new Error('createPlayerCar requires a GarageManager');
  const vehicleId = garageManager.getSelectedVehicleId();
  const baseDef = cfg.vehicles[vehicleId];
  if (!baseDef) throw new Error(`Unknown selected vehicle: ${vehicleId}`);
  const upgrades = garageManager.getUpgrades(vehicleId);
  const damage = garageManager.getDamage(vehicleId);
  return new PlayerCar({
    id,
    name: baseDef.name,
    vehicleId,
    baseDef,
    upgrades,
    damage,
    effectiveStats:
      upgradeManager && typeof upgradeManager.computeEffectiveStats === 'function'
        ? upgradeManager.computeEffectiveStats(baseDef, upgrades, damage)
        : undefined,
    upgradeManager,
    config: cfg,
    x,
    y,
    angle,
  });
}

export default PlayerCar;
