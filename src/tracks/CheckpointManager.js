// Swept ordered gate validation (contracts/module-contracts.md §4,
// data-model.md §5.4). Only the expected forward gate advances a vehicle.

import { gateCrossing } from '../tracks/TrackCollision.js';

export class CheckpointManager {
  constructor({ eventBus = null } = {}) {
    this.eventBus = eventBus;
  }

  resetVehicle(vehicle) {
    if (!vehicle) return vehicle;
    vehicle.nextGateIndex = 1;
    vehicle.prevX = Number.isFinite(vehicle.x) ? vehicle.x : 0;
    vehicle.prevY = Number.isFinite(vehicle.y) ? vehicle.y : 0;
    return vehicle;
  }

  update(vehicles, builtTrack) {
    const events = [];
    const list = Array.isArray(vehicles) ? vehicles : [];
    const gates = Array.isArray(builtTrack?.gates) ? builtTrack.gates : [];
    if (gates.length === 0) return events;

    for (const vehicle of list) {
      if (!vehicle) continue;
      if (!Number.isFinite(vehicle.prevX)) vehicle.prevX = vehicle.x;
      if (!Number.isFinite(vehicle.prevY)) vehicle.prevY = vehicle.y;
      const prevX = vehicle.prevX;
      const prevY = vehicle.prevY;
      const x = vehicle.x;
      const y = vehicle.y;

      if (!vehicle.finished) {
        let expected = Number.isInteger(vehicle.nextGateIndex) ? vehicle.nextGateIndex : 1;
        if (expected < 0 || expected >= gates.length) expected = 1;
        const gate = gates[expected];
        if (gate) {
          const crossing = gateCrossing(prevX, prevY, x, y, gate);
          if (crossing.crossed) {
            if (expected === 0) {
              events.push({ vehicleId: vehicle.id, type: 'lap', gateIndex: 0 });
              vehicle.nextGateIndex = 1;
            } else {
              events.push({ vehicleId: vehicle.id, type: 'checkpoint', gateIndex: expected });
              vehicle.nextGateIndex = expected === gates.length - 1 ? 0 : expected + 1;
            }
          }
        }
      }

      vehicle.prevX = x;
      vehicle.prevY = y;
    }

    for (const event of events) this.eventBus?.emit('gate:passed', event);
    return events;
  }
}

export default CheckpointManager;
