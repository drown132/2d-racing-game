// AI waypoint preparation and targeting helpers (contracts/module-contracts.md §4).
// Pure geometry + config constants; no physics, rendering or UI imports.

import config from '../config/index.js';

const waypointCache = new WeakMap();

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function sampleAtArc(builtTrack, arc) {
  const samples = builtTrack.samples;
  const count = samples.length;
  const lapLength = builtTrack.lapLength;
  const normalized = ((arc % lapLength) + lapLength) % lapLength;
  const step = lapLength / count;
  const exact = normalized / step;
  const i0 = Math.floor(exact) % count;
  const i1 = (i0 + 1) % count;
  const f = exact - Math.floor(exact);
  const a = samples[i0];
  const b = samples[i1];
  const x = a.x + (b.x - a.x) * f;
  const y = a.y + (b.y - a.y) * f;
  let tx = a.tangentX + (b.tangentX - a.tangentX) * f;
  let ty = a.tangentY + (b.tangentY - a.tangentY) * f;
  const len = Math.hypot(tx, ty) || 1;
  tx /= len;
  ty /= len;
  const curvature = a.curvature + (b.curvature - a.curvature) * f;
  return { x, y, tangentX: tx, tangentY: ty, curvature };
}

export function buildWaypoints(builtTrack, cfg = config) {
  if (!builtTrack || !Array.isArray(builtTrack.samples) || builtTrack.samples.length === 0) {
    return [];
  }
  if (waypointCache.has(builtTrack)) return waypointCache.get(builtTrack);

  const ai = cfg.ai.constants;
  const count = Math.max(8, ai.waypointCount || 84);
  const lapLength = builtTrack.lapLength;
  const minSpeed = ai.minSpeedLimit;
  const maxSpeed = ai.minSpeedLimit ? Math.max(ai.maxSpeedLimit, builtTrack.definition?.maxSpeedLimit || 0) : 400;
  const lateralAccel = ai.cornerLateralAccel;
  const waypoints = [];

  for (let i = 0; i < count; i += 1) {
    const arcLength = (i / count) * lapLength;
    const sample = sampleAtArc(builtTrack, arcLength);
    const curvature = Math.max(Math.abs(sample.curvature), 0.0005);
    const rawLimit = Math.sqrt(lateralAccel / curvature);
    const speedLimit = clamp(rawLimit, minSpeed, maxSpeed);
    waypoints.push({
      index: i,
      x: sample.x,
      y: sample.y,
      tangentX: sample.tangentX,
      tangentY: sample.tangentY,
      arcLength,
      curvature,
      speedLimit,
      lateralOffset: 0,
    });
  }

  waypointCache.set(builtTrack, waypoints);
  return waypoints;
}

export function findNearestWaypoint(waypoints, x, y) {
  if (!Array.isArray(waypoints) || waypoints.length === 0) return null;
  let best = waypoints[0];
  let bestDist = Infinity;
  for (const wp of waypoints) {
    const dx = wp.x - x;
    const dy = wp.y - y;
    const d = dx * dx + dy * dy;
    if (d < bestDist) {
      bestDist = d;
      best = wp;
    }
  }
  return best;
}

export function getLookAheadWaypoint(waypoints, vehicle, lookAheadFactor = 1, cfg = config) {
  if (!Array.isArray(waypoints) || waypoints.length === 0) return null;
  const n = waypoints.length;
  const ai = cfg.ai.constants;
  let startIndex = Number.isInteger(vehicle?.waypointIndex)
    ? ((vehicle.waypointIndex % n) + n) % n
    : 0;
  if (!Number.isInteger(vehicle?.waypointIndex)) {
    const nearest = findNearestWaypoint(waypoints, vehicle?.x ?? 0, vehicle?.y ?? 0);
    startIndex = nearest ? nearest.index : 0;
  }
  const speed = Math.max(0, vehicle?.speed ?? 0);
  const lookDistance = (ai.waypointLookAheadBase + speed * 0.42) * Math.max(0.25, lookAheadFactor);
  let travelled = 0;
  let index = startIndex;
  let prevX = vehicle?.x ?? waypoints[startIndex].x;
  let prevY = vehicle?.y ?? waypoints[startIndex].y;
  for (let step = 0; step < n; step += 1) {
    const wp = waypoints[index];
    travelled += Math.hypot(wp.x - prevX, wp.y - prevY);
    if (travelled >= lookDistance && step >= 1) return wp;
    prevX = wp.x;
    prevY = wp.y;
    index = (index + 1) % n;
  }
  return waypoints[startIndex];
}
