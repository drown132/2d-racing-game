// Pure AI driving rules (contracts/module-contracts.md §4).
// Geometry and tuning only: no physics stepping, no DOM, no event emission.

import defaultConfig from '../config/index.js';
import { getLookAheadWaypoint, findNearestWaypoint } from './WaypointSystem.js';

export function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function wrapAngle(angle) {
  let value = Number.isFinite(angle) ? angle : 0;
  while (value > Math.PI) value -= Math.PI * 2;
  while (value < -Math.PI) value += Math.PI * 2;
  return value;
}

export function computeHeadingError(vehicle, target) {
  if (!vehicle || !target) return 0;
  const desired = Math.atan2(target.y - vehicle.y, target.x - vehicle.x);
  return wrapAngle(desired - (vehicle.angle || 0));
}

export function computeSteering(vehicle, target, preset) {
  if (!preset) return 0;
  return clamp(computeHeadingError(vehicle, target) * preset.steeringGain, -1, 1);
}

// Chooses the current route waypoint and the look-ahead target, advancing the
// current index when the car is close enough. Never fabricates race progress.
export function selectTarget(waypoints, vehicle, preset, cfg = defaultConfig) {
  if (!Array.isArray(waypoints) || waypoints.length === 0 || !vehicle) return null;
  const constants = cfg.ai.constants;
  const n = waypoints.length;
  // Progress along the route by picking the nearest waypoint inside a forward
  // window (never a globally nearest point on another part of the circuit).
  let current;
  if (Number.isInteger(vehicle.waypointIndex)) {
    current = ((vehicle.waypointIndex % n) + n) % n;
  } else {
    const nearest = findNearestWaypoint(waypoints, vehicle.x, vehicle.y);
    current = nearest ? nearest.index : 0;
  }
  const window = Math.max(1, Math.min(8, Math.ceil(constants.waypointReachRadius * 2 / 40) + 6));
  let best = current;
  let bestDistance = Math.hypot(
    waypoints[current].x - vehicle.x,
    waypoints[current].y - vehicle.y,
  );
  for (let step = 1; step <= window; step += 1) {
    const index = (current + step) % n;
    const wp = waypoints[index];
    const distance = Math.hypot(wp.x - vehicle.x, wp.y - vehicle.y);
    if (distance < bestDistance - 0.001) {
      best = index;
      bestDistance = distance;
    }
  }
  current = best;
  vehicle.waypointIndex = current;

  const lookAheadFactor = preset?.lookAheadFactor ?? 1;
  let target = getLookAheadWaypoint(waypoints, vehicle, lookAheadFactor, cfg);
  if (!target) target = waypoints[current];

  // Keep the aim point local enough that a hairpin cannot pull the car across
  // the infield: at most six route waypoints ahead of the current index.
  const rawAhead = (target.index - current + n) % n;
  if (rawAhead > 6) {
    target = waypoints[(current + 6) % n];
  }
  vehicle.targetWaypointIndex = target.index;

  // Widen the line through tight corners: the physical minimum turning radius
  // exceeds the centreline radius of sharp hairpins, so aim toward the outside
  // of the tightest upcoming corner (within the configured lateral budget).
  let tightIndex = current;
  let tightLimit = Infinity;
  for (let step = 0; step <= 5; step += 1) {
    const index = (current + step) % n;
    if (waypoints[index].speedLimit < tightLimit) {
      tightLimit = waypoints[index].speedLimit;
      tightIndex = index;
    }
  }
  const severity = clamp((280 - tightLimit) / 200, 0, 1);
  const offset = constants.lateralOffsetMax * severity;
  if (offset > 0.5) {
    const wp = waypoints[tightIndex];
    const prev = waypoints[(tightIndex - 1 + n) % n];
    const next = waypoints[(tightIndex + 1) % n];
    const turnSign = Math.sign(
      prev.tangentX * next.tangentY - prev.tangentY * next.tangentX,
    );
    if (turnSign !== 0) {
      // Outside of a right turn is left, and vice versa.
      return {
        ...target,
        x: target.x + turnSign * wp.tangentY * offset,
        y: target.y - turnSign * wp.tangentX * offset,
      };
    }
  }
  return target;
}

// Plans a safe speed for the next stretch using waypoint curvature limits and
// a braking window derived from the configured brake deceleration.
export function computeDesiredSpeed(vehicle, waypoints, preset, cfg = defaultConfig) {
  const constants = cfg.ai.constants;
  const maxSpeed = Number.isFinite(vehicle?.effectiveStats?.maxSpeed)
    ? vehicle.effectiveStats.maxSpeed
    : 340;
  const speedFactor = preset?.speedFactor ?? 1;
  let desired = maxSpeed * speedFactor;
  if (!Array.isArray(waypoints) || waypoints.length === 0) return desired;

  const n = waypoints.length;
  const current = Number.isInteger(vehicle.waypointIndex)
    ? ((vehicle.waypointIndex % n) + n) % n
    : 0;
  const speed = Math.max(0, vehicle.speed || 0);
  const corneringFactor = preset?.corneringFactor ?? 1;
  const horizon =
    (speed * speed) / (2 * constants.brakeDecel) * constants.brakingWindowFactor + 120;

  let distance = Math.hypot(waypoints[current].x - vehicle.x, waypoints[current].y - vehicle.y);
  let previous = waypoints[current];
  for (let step = 0; step < n; step += 1) {
    const index = (current + step) % n;
    const wp = waypoints[index];
    if (step > 0) {
      distance += Math.hypot(wp.x - previous.x, wp.y - previous.y);
    }
    previous = wp;

    const limit = clamp(
      wp.speedLimit * corneringFactor * speedFactor,
      constants.minSpeedLimit * 0.35,
      maxSpeed * speedFactor,
    );
    if (limit < desired) {
      const brakeDistance = Math.max(
        0,
        (speed * speed - limit * limit) / (2 * constants.brakeDecel),
      );
      if (distance <= brakeDistance * constants.brakingWindowFactor + 25) {
        desired = Math.min(desired, limit);
      }
    }
    if (distance > horizon) break;
  }
  return clamp(desired, constants.minSpeedLimit * 0.35, maxSpeed * speedFactor);
}

export function computeThrottleBrake(speed, desiredSpeed, constants) {
  const current = Number.isFinite(speed) ? Math.max(0, speed) : 0;
  const desired = Number.isFinite(desiredSpeed) ? Math.max(0, desiredSpeed) : 0;
  const diff = desired - current;
  if (diff > 2) {
    return {
      throttle: clamp((diff * constants.throttleGain) / 30, 0.25, 1),
      brake: 0,
    };
  }
  if (diff < -4) {
    return {
      throttle: 0,
      brake: clamp((-diff * constants.brakeGain) / 30, 0.2, 1),
    };
  }
  return { throttle: 0.25, brake: 0 };
}

// Steers away from cars ahead inside the avoidance cone and asks for a small
// throttle lift when they are close. Scaled by the difficulty's skill.
export function computeAvoidance(vehicle, vehicles, preset, cfg = defaultConfig) {
  const constants = cfg.ai.constants;
  const skill = preset?.avoidanceSkill ?? 0;
  let steer = 0;
  let lift = 0;
  if (!vehicle || !Array.isArray(vehicles) || skill <= 0) return { steer, lift };

  const cos = Math.cos(vehicle.angle || 0);
  const sin = Math.sin(vehicle.angle || 0);
  for (const other of vehicles) {
    if (!other || other === vehicle) continue;
    const dx = other.x - vehicle.x;
    const dy = other.y - vehicle.y;
    const distance = Math.hypot(dx, dy);
    if (distance < 1e-6 || distance > constants.avoidanceRadius) continue;
    const forward = dx * cos + dy * sin;
    if (forward <= 0) continue;
    const lateral = -dx * sin + dy * cos;
    if (Math.atan2(Math.abs(lateral), forward) > constants.avoidanceConeAngle) continue;

    const strength = (1 - distance / constants.avoidanceRadius) * skill;
    // Positive lateral means the other car is to the right: steer left.
    steer += (lateral >= 0 ? -1 : 1) * strength;
    if (distance < constants.avoidanceLiftDistance) {
      lift = Math.max(lift, strength);
    }
  }
  return { steer: clamp(steer, -1, 1), lift: clamp(lift, 0, 1) };
}

export function updateMistake(vehicle, rng, preset, dt, cfg = defaultConfig) {
  const constants = cfg.ai.constants;
  if (!vehicle) return 0;
  if (!Number.isFinite(vehicle.mistakeOffset)) vehicle.mistakeOffset = 0;
  if (!Number.isFinite(vehicle.mistakeTimer)) vehicle.mistakeTimer = 0;
  vehicle.mistakeTimer -= Math.max(0, Number.isFinite(dt) ? dt : 0);
  if (vehicle.mistakeTimer <= 0) {
    vehicle.mistakeTimer = constants.mistakeHoldSeconds;
    const rate = Math.max(0, preset?.mistakeRate ?? 0);
    if (rate > 0 && typeof rng === 'function' && rng() < rate) {
      vehicle.mistakeOffset = (rng() * 2 - 1) * constants.lateralOffsetMax;
    } else {
      vehicle.mistakeOffset *= 0.5;
      if (Math.abs(vehicle.mistakeOffset) < 0.5) vehicle.mistakeOffset = 0;
    }
  }
  return vehicle.mistakeOffset;
}

export function computeRecoveryControls(vehicle, waypoints, cfg = defaultConfig) {
  const constants = cfg.ai.constants;
  const target =
    Array.isArray(waypoints) && waypoints.length > 0
      ? waypoints[
          Number.isInteger(vehicle?.targetWaypointIndex)
            ? ((vehicle.targetWaypointIndex % waypoints.length) + waypoints.length) %
              waypoints.length
            : 0
        ]
      : null;
  const error = target ? computeHeadingError(vehicle, target) : 0;
  return {
    throttle: 0,
    brake: 1,
    steer: clamp(-error * constants.recoverySteerGain, -1, 1),
    nitro: false,
  };
}

// Advances stuck/off-road detection and the reverse → reseat recovery sequence.
// Reseats on the nearest centreline point but never touches gate progress.
export function updateRecovery(vehicle, builtTrack, dt, preset, cfg, collision) {
  const constants = cfg.ai.constants;
  if (!vehicle || !collision) return vehicle;
  if (!Number.isFinite(vehicle.recoveryTimer)) vehicle.recoveryTimer = 0;
  if (!Number.isFinite(vehicle.stuckTime)) vehicle.stuckTime = 0;
  if (!Number.isFinite(vehicle.offRoadTime)) vehicle.offRoadTime = 0;

  if (vehicle.recoveryState === 'reverse') {
    vehicle.recoveryTimer -= dt;
    if (vehicle.recoveryTimer <= 0) {
      const point = collision.nearestCenterlinePoint(vehicle.x, vehicle.y);
      vehicle.x = point.x;
      vehicle.y = point.y;
      vehicle.prevX = point.x;
      vehicle.prevY = point.y;
      vehicle.angle = Math.atan2(point.tangentY, point.tangentX);
      vehicle.vx = point.tangentX * constants.respawnSpeed;
      vehicle.vy = point.tangentY * constants.respawnSpeed;
      vehicle.speed = constants.respawnSpeed;
      vehicle.vLong = constants.respawnSpeed;
      vehicle.vLat = 0;
      vehicle.steerSmoothed = 0;
      vehicle.recoveryState = 'recover';
      vehicle.recoveryTimer = preset?.recoveryDelay ?? 1;
    }
    return vehicle;
  }

  if (vehicle.recoveryState === 'recover') {
    vehicle.recoveryTimer -= dt;
    if (vehicle.recoveryTimer <= 0) vehicle.recoveryState = null;
    return vehicle;
  }

  const onRoad = collision.isOnRoad(vehicle.x, vehicle.y);
  if (onRoad) vehicle.offRoadTime = 0;
  else vehicle.offRoadTime += dt;
  if ((vehicle.speed || 0) < constants.stuckSpeedThreshold) vehicle.stuckTime += dt;
  else vehicle.stuckTime = 0;

  if (
    vehicle.offRoadTime >= constants.offRoadTime ||
    vehicle.stuckTime >= constants.stuckTime
  ) {
    vehicle.recoveryState = 'reverse';
    vehicle.recoveryTimer = constants.recoveryReverseSeconds;
    vehicle.stuckTime = 0;
    vehicle.offRoadTime = 0;
  }
  return vehicle;
}

export default {
  wrapAngle,
  computeHeadingError,
  computeSteering,
  selectTarget,
  computeDesiredSpeed,
  computeThrottleBrake,
  computeAvoidance,
  updateMistake,
  computeRecoveryControls,
  updateRecovery,
};
