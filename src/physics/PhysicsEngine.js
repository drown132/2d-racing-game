// Fixed-step physics coordinator (contracts/module-contracts.md §4).
// Steps every vehicle through the shared VehiclePhysics implementation.

import defaultConfig from '../config/index.js';
import { step as stepVehicle } from './VehiclePhysics.js';

export class PhysicsEngine {
  constructor({ config: cfg = defaultConfig } = {}) {
    this.config = cfg;
    this.constants = cfg.gameplay.physics;
  }

  step(vehicles, dt) {
    if (!Array.isArray(vehicles) || vehicles.length === 0) return vehicles;
    if (!Number.isFinite(dt) || dt <= 0) return vehicles;
    for (const vehicle of vehicles) stepVehicle(vehicle, dt, this.constants);
    return vehicles;
  }

  reset() {
    return this;
  }
}

export default PhysicsEngine;
