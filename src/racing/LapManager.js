// Validated lap counting and finish detection (contracts/module-contracts.md §5).
// Consumes only CheckpointManager `type: 'lap'` events; never counts a lap itself.

export class LapManager {
  constructor({ eventBus = null } = {}) {
    this.eventBus = eventBus;
    this.vehicles = new Map();
    this._finishCounter = 0;
  }

  reset() {
    this.vehicles.clear();
    this._finishCounter = 0;
  }

  initVehicle(vehicle) {
    if (!vehicle) return vehicle;
    vehicle.lapsCompleted = 0;
    vehicle.lapTimesMs = [];
    vehicle.currentLapStartMs = 0;
    vehicle.finished = false;
    vehicle.finishTimeMs = null;
    vehicle.finishOrder = null;
    if (vehicle.id !== undefined) this.vehicles.set(vehicle.id, vehicle);
    return vehicle;
  }

  getBestLapMs(vehicle) {
    const laps = Array.isArray(vehicle?.lapTimesMs) ? vehicle.lapTimesMs : [];
    if (laps.length === 0) return null;
    return Math.min(...laps);
  }

  handleGateEvents(events, elapsedMs, totalLaps) {
    const finished = [];
    const list = Array.isArray(events) ? events : [];
    const rounded = Number.isFinite(elapsedMs) ? Math.round(elapsedMs) : 0;
    const requiredLaps = Number.isInteger(totalLaps) && totalLaps > 0 ? totalLaps : 1;

    for (const event of list) {
      if (!event || event.type !== 'lap') continue;
      const vehicle = this.vehicles.get(event.vehicleId);
      if (!vehicle || vehicle.finished) continue;

      const lapTimeMs = Math.max(0, rounded - (vehicle.currentLapStartMs || 0));
      if (!Array.isArray(vehicle.lapTimesMs)) vehicle.lapTimesMs = [];
      vehicle.lapTimesMs.push(lapTimeMs);
      vehicle.lapsCompleted = (vehicle.lapsCompleted || 0) + 1;
      vehicle.currentLapStartMs = rounded;

      this.eventBus?.emit('lap:completed', {
        vehicleId: vehicle.id,
        lapNumber: vehicle.lapsCompleted,
        lapTimeMs,
        isPlayer: !!vehicle.isPlayer,
      });

      if (vehicle.lapsCompleted >= requiredLaps) {
        vehicle.finished = true;
        vehicle.finishTimeMs = rounded;
        this._finishCounter += 1;
        vehicle.finishOrder = this._finishCounter;
        finished.push(vehicle);
      }
    }

    return finished;
  }
}

export default LapManager;
