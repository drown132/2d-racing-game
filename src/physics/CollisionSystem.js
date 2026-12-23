// Circle-based collision resolution against track walls, static obstacles and
// other cars (contracts/module-contracts.md §4). Pure geometry; no rendering.

import defaultConfig from '../config/index.js';
import { TrackCollision } from '../tracks/TrackCollision.js';

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

// Resolves a velocity against a contact normal that points from the vehicle
// into the obstacle surface. Returns the closing speed along the normal.
export function resolveVelocityAgainstNormal(
  vehicle,
  normalX,
  normalY,
  restitution,
  tangentRetention = 1,
) {
  const nx = Number.isFinite(normalX) ? normalX : 0;
  const ny = Number.isFinite(normalY) ? normalY : 0;
  const length = Math.hypot(nx, ny);
  if (length < 1e-9) return 0;
  const ux = nx / length;
  const uy = ny / length;
  const vx = Number.isFinite(vehicle.vx) ? vehicle.vx : 0;
  const vy = Number.isFinite(vehicle.vy) ? vehicle.vy : 0;
  const closing = vx * ux + vy * uy;
  if (closing <= 0) return 0;

  const reflected = -restitution * closing;
  const tx = -uy;
  const ty = ux;
  const tangent = (vx * tx + vy * ty) * clamp(tangentRetention, 0, 1);
  vehicle.vx = ux * reflected + tx * tangent;
  vehicle.vy = uy * reflected + ty * tangent;
  vehicle.speed = Math.hypot(vehicle.vx, vehicle.vy);
  return closing;
}

// Equal-mass car-car impulse with positional separation. Normal points a -> b.
export function resolveCarPair(a, b, normalX, normalY, restitution) {
  const nx = normalX;
  const ny = normalY;
  const relative = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
  if (relative <= 0) return 0;
  const impulse = ((1 + restitution) * relative) / 2;
  a.vx -= impulse * nx;
  a.vy -= impulse * ny;
  b.vx += impulse * nx;
  b.vy += impulse * ny;
  a.speed = Math.hypot(a.vx, a.vy);
  b.speed = Math.hypot(b.vx, b.vy);
  return relative;
}

// Fills `out` with the closest point on a (possibly rotated) rectangle to
// (px, py). Allocation-free hot path for the collision solver.
function rectClosestPointInto(px, py, obstacle, out) {
  const rotation = Number.isFinite(obstacle.rotation) ? obstacle.rotation : 0;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const dx = px - obstacle.x;
  const dy = py - obstacle.y;
  const localX = dx * cos + dy * sin;
  const localY = -dx * sin + dy * cos;
  const halfWidth = obstacle.width / 2;
  const halfHeight = obstacle.height / 2;
  const inside = Math.abs(localX) < halfWidth && Math.abs(localY) < halfHeight;
  let closestLocalX = clamp(localX, -halfWidth, halfWidth);
  let closestLocalY = clamp(localY, -halfHeight, halfHeight);
  if (inside) {
    const edgeX = halfWidth - Math.abs(localX);
    const edgeY = halfHeight - Math.abs(localY);
    if (edgeX < edgeY) closestLocalX = (localX < 0 ? -1 : 1) * halfWidth;
    else closestLocalY = (localY < 0 ? -1 : 1) * halfHeight;
  }
  out.inside = inside;
  out.x = obstacle.x + closestLocalX * cos - closestLocalY * sin;
  out.y = obstacle.y + closestLocalX * sin + closestLocalY * cos;
  return out;
}

export class CollisionSystem {
  constructor({ config: cfg = defaultConfig } = {}) {
    this.config = cfg;
    this.constants = cfg.gameplay.physics;
    this._collisionCache = new Map();
    // Reusable scratch buffers keep the fixed-step solver allocation-free.
    this._nearbySegments = [];
    this._nearbyObstacles = [];
    this._centerline = {
      arcLength: 0,
      distance: 0,
      sampleIndex: 0,
      x: 0,
      y: 0,
      tangentX: 0,
      tangentY: 1,
    };
    this._rectPoint = { inside: false, x: 0, y: 0 };
  }

  _trackCollision(builtTrack) {
    if (!builtTrack) return null;
    const cached = this._collisionCache.get(builtTrack);
    if (cached) return cached;
    const collision = new TrackCollision(builtTrack);
    this._collisionCache.set(builtTrack, collision);
    return collision;
  }

  _resolveWall(vehicle, collision, radius, constants, events) {
    const segments = collision.getNearbyWallSegmentsInto(
      vehicle.x,
      vehicle.y,
      radius,
      this._nearbySegments,
    );
    if (segments.length === 0) return;
    const centerline = collision.nearestCenterlinePoint(
      vehicle.x,
      vehicle.y,
      this._centerline,
    );
    let best = null;

    for (let s = 0; s < segments.length; s += 1) {
      const segment = segments[s];
      // Inline closest-point-on-segment to avoid per-segment allocations.
      const abx = segment.bx - segment.ax;
      const aby = segment.by - segment.ay;
      const lenSq = abx * abx + aby * aby;
      let t = 0;
      if (lenSq > 1e-12) {
        t = ((vehicle.x - segment.ax) * abx + (vehicle.y - segment.ay) * aby) / lenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
      }
      const pointX = segment.ax + abx * t;
      const pointY = segment.ay + aby * t;

      let inwardX = vehicle.x - pointX;
      let inwardY = vehicle.y - pointY;
      let distance = Math.hypot(inwardX, inwardY);
      if (distance < 1e-6) {
        inwardX = centerline.x - pointX;
        inwardY = centerline.y - pointY;
        distance = Math.hypot(inwardX, inwardY);
      }
      if (distance < 1e-9) {
        inwardX = segment.side === 'left' ? centerline.tangentY : -centerline.tangentY;
        inwardY = segment.side === 'left' ? -centerline.tangentX : centerline.tangentX;
        distance = 1;
      }
      inwardX /= distance;
      inwardY /= distance;

      // Keep the normal pointing toward the drivable centerline.
      const toCenterX = centerline.x - pointX;
      const toCenterY = centerline.y - pointY;
      if (inwardX * toCenterX + inwardY * toCenterY < 0) {
        inwardX = -inwardX;
        inwardY = -inwardY;
      }

      const signed = (vehicle.x - pointX) * inwardX + (vehicle.y - pointY) * inwardY;
      const penetration = radius - signed;
      if (penetration <= 0) continue;

      vehicle.x += inwardX * penetration;
      vehicle.y += inwardY * penetration;

      const impact = resolveVelocityAgainstNormal(
        vehicle,
        -inwardX,
        -inwardY,
        constants.wallRestitution,
        constants.wallTangentRetention,
      );
      if (impact >= constants.minImpactSpeed) {
        const event = {
          aId: vehicle.id,
          bId: null,
          impactSpeed: impact,
          x: pointX,
          y: pointY,
          normalX: inwardX,
          normalY: inwardY,
          kind: 'wall',
        };
        if (!best || impact > best.impactSpeed) best = event;
      }
    }

    if (best) events.push(best);

    // Safety net: if a car somehow ends up just past a barrier, pull it back
    // onto the road instead of letting it escape the circuit.
    const after = collision.nearestCenterlinePoint(
      vehicle.x,
      vehicle.y,
      this._centerline,
    );
    const halfRoad = collision.roadWidth / 2;
    const maxDistance = halfRoad - radius;
    if (after.distance > halfRoad && after.distance <= halfRoad + radius * 2) {
      const dx = vehicle.x - after.x;
      const dy = vehicle.y - after.y;
      const length = Math.hypot(dx, dy) || 1;
      const outX = dx / length;
      const outY = dy / length;
      vehicle.x = after.x + outX * maxDistance;
      vehicle.y = after.y + outY * maxDistance;
      const outwardSpeed = vehicle.vx * outX + vehicle.vy * outY;
      if (outwardSpeed > 0) {
        vehicle.vx -= outwardSpeed * outX;
        vehicle.vy -= outwardSpeed * outY;
        vehicle.speed = Math.hypot(vehicle.vx, vehicle.vy);
      }
    }
  }

  _resolveObstacles(vehicle, collision, radius, constants, events) {
    const obstacles = collision.getNearbyObstaclesInto(
      vehicle.x,
      vehicle.y,
      radius,
      this._nearbyObstacles,
    );
    for (let o = 0; o < obstacles.length; o += 1) {
      const obstacle = obstacles[o];
      let normalX = 0;
      let normalY = 0;
      let penetration = 0;
      let contactX = obstacle.x;
      let contactY = obstacle.y;

      if (obstacle.shape === 'rect') {
        const point = rectClosestPointInto(
          vehicle.x,
          vehicle.y,
          obstacle,
          this._rectPoint,
        );
        let dx = vehicle.x - point.x;
        let dy = vehicle.y - point.y;
        let distance = Math.hypot(dx, dy);
        if (point.inside) {
          if (distance < 1e-9) {
            dx = Math.cos(vehicle.angle || 0);
            dy = Math.sin(vehicle.angle || 0);
            distance = 1;
          }
          normalX = dx / distance;
          normalY = dy / distance;
          penetration = radius + distance;
        } else {
          if (distance < 1e-9) {
            normalX = 1;
            normalY = 0;
            distance = 1;
          }
          normalX = dx / distance;
          normalY = dy / distance;
          penetration = radius - distance;
        }
        contactX = point.x;
        contactY = point.y;
      } else {
        let dx = vehicle.x - obstacle.x;
        let dy = vehicle.y - obstacle.y;
        let distance = Math.hypot(dx, dy);
        if (distance < 1e-9) {
          dx = 1;
          dy = 0;
          distance = 1;
        }
        normalX = dx / distance;
        normalY = dy / distance;
        penetration = radius + obstacle.radius - distance;
        contactX = obstacle.x + normalX * obstacle.radius;
        contactY = obstacle.y + normalY * obstacle.radius;
      }

      if (penetration <= 0) continue;
      vehicle.x += normalX * penetration;
      vehicle.y += normalY * penetration;
      const impact = resolveVelocityAgainstNormal(
        vehicle,
        -normalX,
        -normalY,
        constants.wallRestitution,
        constants.obstacleTangentRetention,
      );
      if (impact >= constants.minImpactSpeed) {
        events.push({
          aId: vehicle.id,
          bId: null,
          impactSpeed: impact,
          x: contactX,
          y: contactY,
          normalX,
          normalY,
          kind: 'obstacle',
        });
      }
    }
  }

  _resolveCarPairs(vehicles, radius, constants, events) {
    const diameter = radius * 2;
    for (let i = 0; i < vehicles.length; i += 1) {
      const a = vehicles[i];
      for (let j = i + 1; j < vehicles.length; j += 1) {
        const b = vehicles[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        // Broad phase: axis-aligned bounds reject distant pairs before the
        // narrow-phase circle test and keep the original lexicographic order.
        if (dx >= diameter || dx <= -diameter || dy >= diameter || dy <= -diameter) continue;
        let distance = Math.hypot(dx, dy);
        if (distance >= diameter) continue;
        if (distance < 1e-6) {
          dx = Math.cos(a.angle || 0);
          dy = Math.sin(a.angle || 0);
          distance = 1;
        }
        const nx = dx / distance;
        const ny = dy / distance;
        const impact = resolveCarPair(a, b, nx, ny, constants.carRestitution);
        const penetration = diameter - distance;
        if (penetration > 0) {
          const half = penetration / 2;
          a.x -= nx * half;
          a.y -= ny * half;
          b.x += nx * half;
          b.y += ny * half;
        }
        if (impact > 0) {
          events.push({
            aId: a.id,
            bId: b.id,
            impactSpeed: impact,
            x: (a.x + b.x) / 2,
            y: (a.y + b.y) / 2,
            normalX: nx,
            normalY: ny,
            kind: 'car',
          });
        }
      }
    }
  }

  _clampWorld(vehicles, builtTrack) {
    const world = builtTrack.world || this.config.gameplay.world;
    for (const vehicle of vehicles) {
      if (vehicle.x < 0) {
        vehicle.x = 0;
        if (vehicle.vx < 0) vehicle.vx = 0;
      } else if (vehicle.x > world.width) {
        vehicle.x = world.width;
        if (vehicle.vx > 0) vehicle.vx = 0;
      }
      if (vehicle.y < 0) {
        vehicle.y = 0;
        if (vehicle.vy < 0) vehicle.vy = 0;
      } else if (vehicle.y > world.height) {
        vehicle.y = world.height;
        if (vehicle.vy > 0) vehicle.vy = 0;
      }
      vehicle.speed = Math.hypot(vehicle.vx, vehicle.vy);
    }
  }

  resolve(vehicles, builtTrack, constants = this.constants) {
    const events = [];
    if (!Array.isArray(vehicles) || vehicles.length === 0 || !builtTrack) return events;
    const collision = this._trackCollision(builtTrack);
    const radius = this.config.gameplay.car.collisionRadius;

    for (const vehicle of vehicles) {
      this._resolveWall(vehicle, collision, radius, constants, events);
      this._resolveObstacles(vehicle, collision, radius, constants, events);
    }
    this._resolveCarPairs(vehicles, radius, constants, events);
    this._clampWorld(vehicles, builtTrack);
    return events;
  }

  clearCache() {
    this._collisionCache.clear();
  }
}

export default CollisionSystem;
