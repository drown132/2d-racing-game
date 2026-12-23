import { describe, it, expect } from 'vitest';
import config from '../../src/config/index.js';
import CollisionSystem, {
  resolveVelocityAgainstNormal,
  resolveCarPair,
} from '../../src/physics/CollisionSystem.js';
import VehiclePhysics from '../../src/physics/VehiclePhysics.js';
import { TrackManager } from '../../src/tracks/TrackManager.js';
import { TrackCollision } from '../../src/tracks/TrackCollision.js';
import { PHYSICS, DT, makeTestVehicle } from '../helpers/physicsHelpers.js';

const manager = new TrackManager();
const industrial = manager.getBuiltTrack('industrial-circuit');

function onRoadTolerance(built) {
  return built.roadWidth / 2 - config.gameplay.car.collisionRadius + 0.5;
}

describe('CollisionSystem', () => {
  it('exposes pure helpers and resolves empty vehicle lists safely', () => {
    const system = new CollisionSystem({ config });
    expect(system.resolve([], industrial, PHYSICS)).toEqual([]);
    expect(typeof resolveVelocityAgainstNormal).toBe('function');
    expect(typeof resolveCarPair).toBe('function');
  });

  it('pushes a car out of a barrier, reflects normal velocity with restitution and reports the event', () => {
    const system = new CollisionSystem({ config });
    const collision = new TrackCollision(industrial);
    const half = industrial.roadWidth / 2;
    const sample = industrial.samples[40];
    // Left wall point and inward normal (toward the centerline).
    const wallX = sample.x - sample.tangentY * half;
    const wallY = sample.y + sample.tangentX * half;
    const inwardX = sample.tangentY;
    const inwardY = -sample.tangentX;
    const radius = config.gameplay.car.collisionRadius;
    // 10 units inside the wall => overlapping by 5.
    const car = makeTestVehicle({
      x: wallX + inwardX * 10,
      y: wallY + inwardY * 10,
      vx: -inwardX * 100,
      vy: -inwardY * 100,
    });
    const events = system.resolve([car], industrial, PHYSICS);
    expect(events).toHaveLength(1);
    const ev = events[0];
    expect(ev.kind).toBe('wall');
    expect(ev.aId).toBe(car.id);
    expect(ev.bId).toBeNull();
    expect(ev.impactSpeed).toBeCloseTo(100, 0);
    expect(ev.normalX).toBeCloseTo(inwardX, 1);
    expect(ev.normalY).toBeCloseTo(inwardY, 1);
    expect(Number.isFinite(ev.x) && Number.isFinite(ev.y)).toBe(true);

    // Pushed clear of the wall.
    const distToWall =
      (car.x - wallX) * inwardX + (car.y - wallY) * inwardY;
    expect(distToWall).toBeGreaterThanOrEqual(radius - 0.6);
    // Normal velocity reflected (restitution 0.35) while tangent is mostly kept.
    const vnAfter = car.vx * inwardX + car.vy * inwardY;
    expect(vnAfter).toBeCloseTo(100 * PHYSICS.wallRestitution, 0);
    expect(car.speed).toBeLessThan(100);
    expect(collision.nearestCenterlinePoint(car.x, car.y).distance).toBeLessThan(half - radius + 1);
  });

  it('does not report or damage when resting inside the road away from walls', () => {
    const system = new CollisionSystem({ config });
    const sample = industrial.samples[10];
    const car = makeTestVehicle({ x: sample.x, y: sample.y, vx: sample.tangentX * 50, vy: sample.tangentY * 50 });
    const before = { x: car.x, y: car.y, vx: car.vx, vy: car.vy };
    const events = system.resolve([car], industrial, PHYSICS);
    expect(events).toEqual([]);
    expect(car.x).toBe(before.x);
    expect(car.y).toBe(before.y);
    expect(car.vx).toBe(before.vx);
  });

  it('pushes a car out of a circular obstacle and reflects it', () => {
    const system = new CollisionSystem({ config });
    const collision = new TrackCollision(industrial);
    const obstacle = industrial.obstacles[0];
    const nearest = collision.nearestCenterlinePoint(obstacle.x, obstacle.y);
    // Approach from the road side (toward the centerline).
    let dirX = nearest.x - obstacle.x;
    let dirY = nearest.y - obstacle.y;
    const len = Math.hypot(dirX, dirY);
    dirX /= len;
    dirY /= len;
    const carRadius = config.gameplay.car.collisionRadius;
    const overlap = 4;
    const startDist = obstacle.radius + carRadius - overlap;
    const car = makeTestVehicle({
      x: obstacle.x + dirX * startDist,
      y: obstacle.y + dirY * startDist,
      vx: -dirX * 90,
      vy: -dirY * 90,
    });
    const events = system.resolve([car], industrial, PHYSICS);
    expect(events).toHaveLength(1);
    const ev = events[0];
    expect(ev.kind).toBe('obstacle');
    expect(ev.bId).toBeNull();
    expect(ev.impactSpeed).toBeCloseTo(90, 0);
    expect(ev.normalX).toBeCloseTo(dirX, 2);
    expect(ev.normalY).toBeCloseTo(dirY, 2);
    const dist = Math.hypot(car.x - obstacle.x, car.y - obstacle.y);
    expect(dist).toBeGreaterThanOrEqual(obstacle.radius + carRadius - 0.05);
    const vAlong = car.vx * dirX + car.vy * dirY;
    expect(vAlong).toBeGreaterThan(0);
    expect(vAlong).toBeCloseTo(90 * PHYSICS.wallRestitution, 0);
  });

  it('resolves rectangular obstacles using closest-point geometry', () => {
    const system = new CollisionSystem({ config });
    const sample = industrial.samples[0];
    const rectObstacle = {
      shape: 'rect',
      x: sample.x,
      y: sample.y,
      width: 40,
      height: 40,
      rotation: 0,
      kind: 'crate',
    };
    const synthetic = { ...industrial, obstacles: [rectObstacle] };
    const carRadius = config.gameplay.car.collisionRadius;
    const gap = 4;
    const car = makeTestVehicle({
      x: rectObstacle.x + rectObstacle.width / 2 + carRadius - gap,
      y: rectObstacle.y,
      vx: -80,
      vy: 0,
    });
    const events = system.resolve([car], synthetic, PHYSICS);
    expect(events).toHaveLength(1);
    expect(events[0].kind).toBe('obstacle');
    expect(events[0].impactSpeed).toBeCloseTo(80, 0);
    expect(events[0].normalX).toBeCloseTo(1, 2);
    expect(events[0].normalY).toBeCloseTo(0, 5);
    expect(car.x).toBeGreaterThanOrEqual(rectObstacle.x + rectObstacle.width / 2 + carRadius - 0.05);
    expect(car.vx).toBeCloseTo(80 * PHYSICS.wallRestitution, 0);
  });

  it('never lets a car tunnel through barriers at top speed', () => {
    const system = new CollisionSystem({ config });
    const collision = new TrackCollision(industrial);
    const sample = industrial.samples[60];
    const half = industrial.roadWidth / 2;
    const wallX = sample.x + sample.tangentY * half;
    const wallY = sample.y - sample.tangentX * half;
    // Outward normal (right side wall).
    const outX = -sample.tangentY;
    const outY = sample.tangentX;
    const startX = sample.x + outX * 10;
    const startY = sample.y + outY * 10;
    const car = makeTestVehicle({
      x: startX,
      y: startY,
      angle: Math.atan2(outY, outX),
      vx: outX * 450,
      vy: outY * 450,
      nitro: { active: true, accelMultiplier: 1.9, maxSpeedMultiplier: 1.18 },
    });
    car.controls.throttle = 1;
    const limit = onRoadTolerance(industrial);
    let hit = false;
    for (let i = 0; i < 240; i += 1) {
      VehiclePhysics.step(car, DT, PHYSICS);
      const events = system.resolve([car], industrial, PHYSICS);
      if (events.some((e) => e.kind === 'wall')) hit = true;
      const nearest = collision.nearestCenterlinePoint(car.x, car.y);
      expect(nearest.distance).toBeLessThanOrEqual(limit);
      expect(car.x).toBeGreaterThanOrEqual(0);
      expect(car.x).toBeLessThanOrEqual(industrial.world.width);
      expect(car.y).toBeGreaterThanOrEqual(0);
      expect(car.y).toBeLessThanOrEqual(industrial.world.height);
    }
    expect(hit).toBe(true);
  });

  it('resolves equal-mass car-car collisions with restitution 0.40 and separation', () => {
    const system = new CollisionSystem({ config });
    const sample = industrial.samples[20];
    const a = makeTestVehicle({
      id: 'car-a',
      x: sample.x,
      y: sample.y,
      vx: sample.tangentX * 100,
      vy: sample.tangentY * 100,
    });
    const b = makeTestVehicle({
      id: 'car-b',
      x: sample.x + sample.tangentX * 29,
      y: sample.y + sample.tangentY * 29,
      vx: 0,
      vy: 0,
    });
    const events = system.resolve([a, b], industrial, PHYSICS);
    expect(events).toHaveLength(1);
    const ev = events[0];
    expect(ev.kind).toBe('car');
    expect(ev.aId).toBe('car-a');
    expect(ev.bId).toBe('car-b');
    expect(ev.impactSpeed).toBeCloseTo(100, 0);
    expect(ev.normalX).toBeCloseTo(sample.tangentX, 2);
    expect(ev.normalY).toBeCloseTo(sample.tangentY, 2);

    // Equal masses, e = 0.40: va' = 30, vb' = 70 along the collision normal.
    const va = a.vx * sample.tangentX + a.vy * sample.tangentY;
    const vb = b.vx * sample.tangentX + b.vy * sample.tangentY;
    expect(va).toBeCloseTo(30, 0);
    expect(vb).toBeCloseTo(70, 0);
    const gap = Math.hypot(b.x - a.x, b.y - a.y);
    expect(gap).toBeGreaterThanOrEqual(2 * config.gameplay.car.collisionRadius - 0.01);
    expect(a.speed).toBeCloseTo(30, 0);
    expect(b.speed).toBeCloseTo(70, 0);
  });

  it('separates overlapping cars without an event when they are not closing', () => {
    const sample = industrial.samples[20];
    const a = makeTestVehicle({ id: 'a', x: sample.x, y: sample.y, vx: 0 });
    const b = makeTestVehicle({
      id: 'b',
      x: sample.x + 24,
      y: sample.y,
      vx: 0,
    });
    const rot = Math.atan2(sample.tangentY, sample.tangentX);
    // Place along the tangent direction to avoid walls.
    a.x = sample.x;
    a.y = sample.y;
    b.x = sample.x + sample.tangentX * 24;
    b.y = sample.y + sample.tangentY * 24;
    let eventCount = 0;
    for (let i = 0; i < 240; i += 1) {
      const events = new CollisionSystem({ config }).resolve([a, b], industrial, PHYSICS);
      eventCount += events.filter((e) => e.kind === 'car').length;
    }
    expect(eventCount).toBe(0);
    expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeGreaterThanOrEqual(30 - 0.01);
    expect(Number.isFinite(rot)).toBe(true);
  });

  it('clamps vehicles inside world bounds', () => {
    const system = new CollisionSystem({ config });
    const emptyWorld = {
      ...industrial,
      obstacles: [],
      leftWallSegments: [],
      rightWallSegments: [],
      // Centerline collapsed to a point keeps containment from interfering with bounds checks.
      samples: industrial.samples.map((s) => ({ ...s, x: 800, y: 500 })),
    };
    const car = makeTestVehicle({
      x: 1700,
      y: 1200,
      vx: 50,
      vy: 50,
    });
    system.resolve([car], emptyWorld, PHYSICS);
    expect(car.x).toBeLessThanOrEqual(industrial.world.width);
    expect(car.y).toBeLessThanOrEqual(industrial.world.height);
    expect(car.vx).toBeLessThanOrEqual(0);

    const carLow = makeTestVehicle({ x: -30, y: -20, vx: -40, vy: -40 });
    system.resolve([carLow], emptyWorld, PHYSICS);
    expect(carLow.x).toBeGreaterThanOrEqual(0);
    expect(carLow.y).toBeGreaterThanOrEqual(0);
    expect(carLow.vx).toBeGreaterThanOrEqual(0);
    expect(carLow.vy).toBeGreaterThanOrEqual(0);
  });

  it('resolveVelocityAgainstNormal leaves separating velocities untouched', () => {
    const car = makeTestVehicle({ vx: 10, vy: 0 });
    const impact = resolveVelocityAgainstNormal(car, -1, 0, 0.35, 0.9);
    expect(impact).toBe(0);
    expect(car.vx).toBe(10);
  });
});
