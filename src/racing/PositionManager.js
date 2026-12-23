// Live race positions from validated progress (contracts/module-contracts.md §5,
// data-model.md §5.4). Finished cars rank first by finish order, then unfinished
// cars by gate-bounded projected progress.

import { TrackCollision } from '../tracks/TrackCollision.js';

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

const collisionCache = new WeakMap();

function collisionFor(builtTrack) {
  if (!builtTrack) return null;
  let collision = collisionCache.get(builtTrack);
  if (!collision) {
    collision = new TrackCollision(builtTrack);
    collisionCache.set(builtTrack, collision);
  }
  return collision;
}

export class PositionManager {
  rank(vehicles, builtTrack) {
    const list = Array.isArray(vehicles) ? vehicles.slice() : [];
    if (list.length === 0) return list;

    const gates = Array.isArray(builtTrack?.gates) ? builtTrack.gates : [];
    const lapLength = Number.isFinite(builtTrack?.lapLength) ? builtTrack.lapLength : 0;
    const checkpointCount = Math.max(0, gates.length - 1);
    const collision = collisionFor(builtTrack);
    const gridOrder = new Map();
    list.forEach((vehicle, index) => gridOrder.set(vehicle, index));

    for (const vehicle of list) {
      const laps = Number.isFinite(vehicle.lapsCompleted) ? Math.max(0, vehicle.lapsCompleted) : 0;
      if (vehicle.finished) {
        vehicle.raceProgress = laps * lapLength;
        continue;
      }

      let next = Number.isInteger(vehicle.nextGateIndex) ? vehicle.nextGateIndex : 1;
      if (next < 0 || next >= Math.max(1, gates.length)) next = 1;
      const gatesPassed = next === 0 ? checkpointCount : Math.max(0, Math.min(checkpointCount, next - 1));
      const prevGateArc = gatesPassed === 0 ? 0 : gates[gatesPassed]?.arcLength ?? 0;
      const nextGateArc = next === 0 ? lapLength : gates[next]?.arcLength ?? lapLength;
      const span = nextGateArc - prevGateArc;

      let projectedArc = prevGateArc;
      if (collision) {
        projectedArc = collision.nearestCenterlinePoint(vehicle.x ?? 0, vehicle.y ?? 0).arcLength;
      }
      const fraction = span > 1e-9 ? clamp((projectedArc - prevGateArc) / span, 0, 1) : 0;
      vehicle.raceProgress = laps * lapLength + prevGateArc + fraction * span;
    }

    list.sort((a, b) => {
      if (a.finished && b.finished) {
        const aOrder = Number.isFinite(a.finishOrder) ? a.finishOrder : Number.MAX_SAFE_INTEGER;
        const bOrder = Number.isFinite(b.finishOrder) ? b.finishOrder : Number.MAX_SAFE_INTEGER;
        if (aOrder !== bOrder) return aOrder - bOrder;
      } else if (a.finished) {
        return -1;
      } else if (b.finished) {
        return 1;
      }
      if (b.raceProgress !== a.raceProgress) return b.raceProgress - a.raceProgress;
      return (gridOrder.get(a) ?? 0) - (gridOrder.get(b) ?? 0);
    });

    list.forEach((vehicle, index) => {
      vehicle.position = index + 1;
    });
    return list;
  }

  getStandings(vehicles) {
    const list = Array.isArray(vehicles) ? vehicles.slice() : [];
    list.sort((a, b) => {
      const aPos = Number.isInteger(a.position) && a.position > 0 ? a.position : Number.MAX_SAFE_INTEGER;
      const bPos = Number.isInteger(b.position) && b.position > 0 ? b.position : Number.MAX_SAFE_INTEGER;
      if (aPos !== bPos) return aPos - bPos;
      if (a.finished && b.finished) {
        const aOrder = Number.isFinite(a.finishOrder) ? a.finishOrder : Number.MAX_SAFE_INTEGER;
        const bOrder = Number.isFinite(b.finishOrder) ? b.finishOrder : Number.MAX_SAFE_INTEGER;
        if (aOrder !== bOrder) return aOrder - bOrder;
      } else if (a.finished) {
        return -1;
      } else if (b.finished) {
        return 1;
      }
      const aProgress = Number.isFinite(a.raceProgress) ? a.raceProgress : 0;
      const bProgress = Number.isFinite(b.raceProgress) ? b.raceProgress : 0;
      return bProgress - aProgress;
    });

    return list.map((vehicle, index) => ({
      id: vehicle.id,
      competitorId: vehicle.competitorId,
      name: vehicle.name,
      vehicleId: vehicle.vehicleId,
      position: Number.isInteger(vehicle.position) && vehicle.position > 0 ? vehicle.position : index + 1,
      lapsCompleted: Number.isFinite(vehicle.lapsCompleted) ? vehicle.lapsCompleted : 0,
      totalTimeMs: vehicle.finished && Number.isFinite(vehicle.finishTimeMs) ? vehicle.finishTimeMs : null,
      isPlayer: !!vehicle.isPlayer,
    }));
  }
}

export default PositionManager;
