// AI rival runtime car (data-model.md §5.3).
// Extends the shared Vehicle with competitor identity, zero upgrades/damage and
// AI navigation state. Physics is never overridden.

import defaultConfig from '../config/index.js';
import { Vehicle } from './Vehicle.js';

export class AICar extends Vehicle {
  constructor({
    id = 'rival',
    rivalId = null,
    competitorId = null,
    name = null,
    vehicleId = 'starter-gt',
    baseDef = null,
    config: cfg = defaultConfig,
    x = 0,
    y = 0,
    angle = 0,
    rngSeed = null,
    ...options
  } = {}) {
    super({
      ...options,
      id,
      competitorId: competitorId || rivalId || id,
      name,
      vehicleId,
      baseDef,
      upgrades: null,
      damage: 0,
      isPlayer: false,
      isAI: true,
      config: cfg,
      x,
      y,
      angle,
      nitro: { energy: 0, active: false, rechargeDelayRemaining: 0 },
    });
    this.rivalId = rivalId || competitorId || id;
    this.nitro.energy = 0;
    this.nitro.active = false;
    this.waypointIndex = null;
    this.targetWaypointIndex = null;
    this.recoveryState = null;
    this.recoveryTimer = 0;
    this.stuckTime = 0;
    this.offRoadTime = 0;
    this.mistakeOffset = 0;
    this.mistakeTimer = 0;
    this.rngSeed = rngSeed;
  }

  resetAiState() {
    this.waypointIndex = null;
    this.targetWaypointIndex = null;
    this.recoveryState = null;
    this.recoveryTimer = 0;
    this.stuckTime = 0;
    this.offRoadTime = 0;
    this.mistakeOffset = 0;
    this.mistakeTimer = 0;
    return this;
  }

  snapshot() {
    return {
      ...super.snapshot(),
      rivalId: this.rivalId,
      waypointIndex: this.waypointIndex,
      targetWaypointIndex: this.targetWaypointIndex,
      recoveryState: this.recoveryState,
      stuckTime: this.stuckTime,
      offRoadTime: this.offRoadTime,
      mistakeOffset: this.mistakeOffset,
      rngSeed: this.rngSeed,
    };
  }
}

export function createAICar({ rival, config: cfg = defaultConfig, x = 0, y = 0, angle = 0 } = {}) {
  if (!rival) throw new Error('createAICar requires a rival definition');
  const baseDef = cfg.vehicles[rival.vehicleId];
  if (!baseDef) throw new Error(`Unknown rival vehicle: ${rival.vehicleId}`);
  return new AICar({
    id: rival.id,
    rivalId: rival.id,
    competitorId: rival.id,
    name: rival.name,
    vehicleId: rival.vehicleId,
    baseDef,
    config: cfg,
    x,
    y,
    angle,
  });
}

export default AICar;
