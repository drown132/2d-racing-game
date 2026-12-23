import { describe, it, expect } from 'vitest';
import config from '../../src/config/index.js';
import { computeEffectiveStats } from '../../src/systems/UpgradeManager.js';
import VehiclePhysics, {
  computeTurnFactor,
  step as stepVehicle,
} from '../../src/physics/VehiclePhysics.js';
import {
  PHYSICS,
  DT,
  ZERO_UPGRADES,
  makeTestVehicle,
  runPhysicsSteps,
  velocityAngle,
  normalizeAngle,
} from '../helpers/physicsHelpers.js';

const starter = config.vehicles['starter-gt'];
const stockStats = computeEffectiveStats(starter, ZERO_UPGRADES, 0, config);

describe('VehiclePhysics', () => {
  it('exposes the module contract helpers', () => {
    expect(typeof VehiclePhysics.step).toBe('function');
    expect(typeof VehiclePhysics.computeTurnFactor).toBe('function');
    expect(VehiclePhysics.step).toBe(stepVehicle);
    expect(typeof computeTurnFactor).toBe('function');
  });

  it('accelerates from rest along its heading with a speed taper', () => {
    const car = makeTestVehicle();
    car.controls.throttle = 1;
    stepVehicle(car, DT, PHYSICS);
    // From rest at full throttle: dv = acceleration * dt (taper = 1).
    expect(car.vx).toBeCloseTo(starter.acceleration * DT, 8);
    expect(car.vy).toBeCloseTo(0, 8);
    expect(car.x).toBeGreaterThan(500);
    expect(car.y).toBeCloseTo(500, 8);

    // Taper reduces the per-step gain as speed approaches max speed.
    const nearTop = makeTestVehicle({ vx: starter.maxSpeed - 1 });
    nearTop.controls.throttle = 1;
    stepVehicle(nearTop, DT, PHYSICS);
    expect(nearTop.vx - (starter.maxSpeed - 1)).toBeLessThan(0.01);
    expect(nearTop.vx).toBeLessThanOrEqual(starter.maxSpeed);
    expect(nearTop.vx - (starter.maxSpeed - 1)).toBeGreaterThan(0);

    // Speed increases monotonically while accelerating.
    const driving = runPhysicsSteps(stepVehicle, makeTestVehicle(), 0.5, { throttle: 1 });
    const speedEarly = driving.speed;
    expect(speedEarly).toBeGreaterThan(40);
    runPhysicsSteps(stepVehicle, driving, 1.0, { throttle: 1 });
    expect(driving.speed).toBeGreaterThan(speedEarly);
    expect(driving.vx).toBeGreaterThan(0);
  });

  it('approaches but never exceeds top speed under sustained throttle', () => {
    const car = runPhysicsSteps(stepVehicle, makeTestVehicle(), 15, { throttle: 1 });
    expect(car.speed).toBeLessThanOrEqual(starter.maxSpeed + 1e-6);
    expect(car.speed).toBeGreaterThan(starter.maxSpeed - 1.5);
    expect(car.vLong).toBeCloseTo(car.speed, 3);
    expect(Math.abs(car.vLat)).toBeLessThan(1e-6);
  });

  it('applies engine upgrades to acceleration and top speed through effective stats', () => {
    const stock = makeTestVehicle();
    const upgraded = makeTestVehicle({
      upgrades: { ...ZERO_UPGRADES, engine: 4 },
    });
    stock.controls.throttle = 1;
    upgraded.controls.throttle = 1;
    stepVehicle(stock, DT, PHYSICS);
    stepVehicle(upgraded, DT, PHYSICS);
    expect(upgraded.vx).toBeGreaterThan(stock.vx);
    runPhysicsSteps(stepVehicle, stock, 15, { throttle: 1 });
    runPhysicsSteps(stepVehicle, upgraded, 15, { throttle: 1 });
    const expected = starter.maxSpeed * (1 + 0.04 * 4);
    expect(upgraded.speed).toBeGreaterThan(stock.speed + 30);
    expect(upgraded.speed).toBeLessThanOrEqual(expected + 1e-6);
    expect(upgraded.speed).toBeGreaterThan(expected - 2);
  });

  it('brakes to a stop without reversing, then reverses up to the lower reverse limit', () => {
    const car = makeTestVehicle({ vx: 200 });
    runPhysicsSteps(stepVehicle, car, 0.2, { brake: 1 });
    expect(car.vx).toBeLessThan(200);
    expect(car.vx).toBeGreaterThan(0);
    // Braking deceleration is stats.braking per second.
    expect(car.vx).toBeCloseTo(200 - stockStats.braking * 0.2, 5);

    const stopper = makeTestVehicle({ vx: 100 });
    runPhysicsSteps(stepVehicle, stopper, 2.0, { brake: 1 });
    // Long brake hold engages reverse at the reduced maximum.
    const reverseMax = PHYSICS.reverseSpeedFactor * starter.maxSpeed;
    expect(stopper.vx).toBeLessThan(0);
    expect(stopper.vx).toBeGreaterThanOrEqual(-reverseMax - 1e-6);
    expect(stopper.vx).toBeLessThan(-reverseMax + 1.5);
  });

  it('reverses at reduced acceleration when brake is applied from rest', () => {
    const car = makeTestVehicle();
    stepVehicle(car, DT, PHYSICS);
    expect(car.vx).toBe(0);
    car.controls.brake = 1;
    stepVehicle(car, DT, PHYSICS);
    expect(car.vx).toBeCloseTo(-starter.acceleration * PHYSICS.reverseAccelFactor * DT, 8);
  });

  it('coasts to a stop under rolling resistance with no input', () => {
    const car = makeTestVehicle({ vx: 100, x: 100 });
    runPhysicsSteps(stepVehicle, car, 1.0);
    expect(car.speed).toBeGreaterThan(0);
    expect(car.speed).toBeLessThan(100);
    expect(car.speed).toBeCloseTo(45, 0);
    runPhysicsSteps(stepVehicle, car, 1.5);
    expect(car.speed).toBe(0);
    expect(car.vx).toBe(0);
    // Total stopping distance is bounded by v^2 / (2a) = 90.9 units.
    expect(car.x - 100).toBeGreaterThan(85);
    expect(car.x - 100).toBeLessThan(95);
    // Remains stationary.
    runPhysicsSteps(stepVehicle, car, 1.0);
    expect(car.speed).toBe(0);

    // Reverse coasting also decays to zero.
    const reversing = makeTestVehicle({ vx: -100 });
    runPhysicsSteps(stepVehicle, reversing, 2.5);
    expect(reversing.vx).toBe(0);
  });

  it('damps lateral velocity with grip and higher tire levels damp faster', () => {
    const car = makeTestVehicle({ vx: 100, vy: 100 });
    runPhysicsSteps(stepVehicle, car, 1.0);
    // exp(-9) ~= 0.00012; lateral velocity is practically eliminated.
    expect(Math.abs(car.vLat)).toBeLessThan(0.05);
    expect(Math.abs(car.vy)).toBeLessThan(0.05);

    const lowGrip = makeTestVehicle({ vx: 100, vy: 40 });
    const highGrip = makeTestVehicle({
      vx: 100,
      vy: 40,
      upgrades: { ...ZERO_UPGRADES, tires: 4 },
    });
    stepVehicle(lowGrip, DT, PHYSICS);
    stepVehicle(highGrip, DT, PHYSICS);
    expect(Math.abs(highGrip.vLat)).toBeLessThan(Math.abs(lowGrip.vLat));
  });

  it('smooths steering input toward the target at the configured response rate', () => {
    const car = makeTestVehicle({ vx: 120 });
    car.controls.steer = 1;
    stepVehicle(car, DT, PHYSICS);
    const expectedFirst = 1 - Math.exp(-PHYSICS.steerInputResponse * DT);
    expect(car.steerSmoothed).toBeCloseTo(expectedFirst, 8);
    expect(car.steerSmoothed).toBeLessThan(0.2);
    runPhysicsSteps(stepVehicle, car, 1.0, { throttle: 0.5 });
    expect(car.steerSmoothed).toBeGreaterThan(0.99);

    // Releasing steering smooths back toward zero.
    car.controls.steer = 0;
    stepVehicle(car, DT, PHYSICS);
    expect(car.steerSmoothed).toBeLessThan(0.99);
    expect(car.steerSmoothed).toBeGreaterThan(0);
  });

  it('turns tighter at low speed than at high speed with speed-dependent authority', () => {
    expect(computeTurnFactor(0, stockStats, PHYSICS)).toBe(0);
    expect(computeTurnFactor(PHYSICS.turnSpeedRef, stockStats, PHYSICS)).toBeCloseTo(1, 8);
    expect(computeTurnFactor(starter.maxSpeed, stockStats, PHYSICS)).toBeCloseTo(
      1 - PHYSICS.highSpeedTurnFalloff,
      8,
    );
    expect(computeTurnFactor(80, stockStats, PHYSICS)).toBeCloseTo(0.5, 8);
    const mid = computeTurnFactor(250, stockStats, PHYSICS);
    expect(mid).toBeGreaterThan(1 - PHYSICS.highSpeedTurnFalloff);
    expect(mid).toBeLessThan(1);
    expect(computeTurnFactor(starter.maxSpeed * 1.18, stockStats, PHYSICS)).toBeCloseTo(
      1 - PHYSICS.highSpeedTurnFalloff,
      8,
    );

    // Turn radius proxy = speed / turnFactor is smaller at low speed.
    const low = 80 / computeTurnFactor(80, stockStats, PHYSICS);
    const high = 300 / computeTurnFactor(300, stockStats, PHYSICS);
    expect(low).toBeLessThan(high);
  });

  it('keeps momentum while steering: heading changes before velocity aligns', () => {
    const car = makeTestVehicle({ vx: 220 });
    runPhysicsSteps(stepVehicle, car, 0.2, { throttle: 1, steer: 1 });
    expect(car.angle).toBeGreaterThan(0.02);
    // Velocity lags behind the new heading (lateral slip present).
    const velAngle = velocityAngle(car);
    expect(velAngle).toBeGreaterThan(0);
    expect(car.angle).toBeGreaterThan(velAngle + 0.005);
    expect(Math.abs(car.vLat)).toBeGreaterThan(1);

    // Continued steering rotates further; releasing lets grip realign velocity.
    const angleAtRelease = car.angle;
    runPhysicsSteps(stepVehicle, car, 0.5, { throttle: 1, steer: 0 });
    expect(car.angle).toBeGreaterThanOrEqual(angleAtRelease);
    expect(car.angle - angleAtRelease).toBeLessThan(0.25);
    expect(Math.abs(car.vLat)).toBeLessThan(5);
  });

  it('gives higher handling levels a faster turn rate', () => {
    const stock = makeTestVehicle({ vx: 120 });
    const handled = makeTestVehicle({
      vx: 120,
      upgrades: { ...ZERO_UPGRADES, handling: 4 },
    });
    runPhysicsSteps(stepVehicle, stock, 0.4, { throttle: 1, steer: 1 });
    runPhysicsSteps(stepVehicle, handled, 0.4, { throttle: 1, steer: 1 });
    expect(handled.angle).toBeGreaterThan(stock.angle * 1.15);
  });

  it('inverts steering while reversing and turns right for positive steer going forward', () => {
    const forward = makeTestVehicle({ vx: 120 });
    runPhysicsSteps(stepVehicle, forward, 0.4, { throttle: 1, steer: 1 });
    expect(forward.angle).toBeGreaterThan(0.05);
    expect(forward.y).toBeGreaterThan(500);

    // Reversing mirrors the steering input: right input rotates left.
    const reverseRight = makeTestVehicle({ vx: -80 });
    runPhysicsSteps(stepVehicle, reverseRight, 0.4, { brake: 1, steer: 1 });
    expect(reverseRight.angle).toBeLessThan(-0.02);

    const reverseLeft = makeTestVehicle({ vx: -80 });
    runPhysicsSteps(stepVehicle, reverseLeft, 0.4, { brake: 1, steer: -1 });
    expect(reverseLeft.angle).toBeGreaterThan(0.02);
    expect(normalizeAngle(reverseLeft.angle)).toBeGreaterThan(0);
  });

  it('applies active nitro multipliers to acceleration and top speed', () => {
    const power = 1; // stock nitroPower
    const accelMult = 1 + (config.gameplay.nitro.boostAccelMultiplier - 1) * power;
    const speedMult = 1 + (config.gameplay.nitro.boostMaxSpeedMultiplier - 1) * power;

    const normal = makeTestVehicle();
    const boosted = makeTestVehicle({
      nitro: {
        active: true,
        accelMultiplier: accelMult,
        maxSpeedMultiplier: speedMult,
      },
    });
    normal.controls.throttle = 1;
    boosted.controls.throttle = 1;
    stepVehicle(normal, DT, PHYSICS);
    stepVehicle(boosted, DT, PHYSICS);
    expect(normal.vx).toBeGreaterThan(0);
    expect(boosted.vx).toBeCloseTo(normal.vx * accelMult, 6);
    const firstStepNormalVx = normal.vx;

    runPhysicsSteps(stepVehicle, normal, 12, { throttle: 1 });
    runPhysicsSteps(stepVehicle, boosted, 12, { throttle: 1 });
    expect(normal.speed).toBeLessThanOrEqual(starter.maxSpeed + 1e-6);
    expect(boosted.speed).toBeGreaterThan(starter.maxSpeed + 30);
    expect(boosted.speed).toBeLessThanOrEqual(starter.maxSpeed * speedMult + 1e-6);

    // Inactive nitro ignores stored multipliers.
    const inactive = makeTestVehicle({
      nitro: { active: false, accelMultiplier: 1.9, maxSpeedMultiplier: 1.18 },
    });
    inactive.controls.throttle = 1;
    stepVehicle(inactive, DT, PHYSICS);
    expect(inactive.vx).toBeCloseTo(firstStepNormalVx, 8);
    expect(inactive.vx).toBeCloseTo(starter.acceleration * DT, 8);
  });

  it('returns speed above the boosted ceiling to the normal maximum after boost ends', () => {
    const car = makeTestVehicle({ vx: starter.maxSpeed * 1.1, nitro: { active: false } });
    runPhysicsSteps(stepVehicle, car, 1.0, { throttle: 1 });
    expect(car.vx).toBeLessThanOrEqual(starter.maxSpeed + 1e-6);
    expect(car.vx).toBeGreaterThan(starter.maxSpeed - 5);
  });

  it('is deterministic for identical inputs and ignores non-positive dt', () => {
    const clone = (v) => ({
      ...v,
      controls: { ...v.controls },
      nitro: { ...v.nitro },
      effectiveStats: { ...v.effectiveStats },
    });
    const a = makeTestVehicle({ vx: 50, angle: 0.3 });
    const b = clone(a);
    const script = [
      { throttle: 1, steer: 0.6 },
      { throttle: 1, steer: -0.4, brake: 0.2 },
      { throttle: 0, brake: 1, steer: 0.8 },
      { throttle: 1, steer: 0, nitro: true },
    ];
    for (const controls of script) {
      Object.assign(a.controls, controls);
      Object.assign(b.controls, controls);
      for (let i = 0; i < 120; i += 1) {
        stepVehicle(a, DT, PHYSICS);
        stepVehicle(b, DT, PHYSICS);
      }
    }
    expect(a.x).toBe(b.x);
    expect(a.y).toBe(b.y);
    expect(a.angle).toBe(b.angle);
    expect(a.vx).toBe(b.vx);
    expect(a.vy).toBe(b.vy);
    expect(a.steerSmoothed).toBe(b.steerSmoothed);
    expect(a.speed).toBeGreaterThan(0);

    const frozen = makeTestVehicle({ vx: 80, angle: 0.2 });
    const before = { x: frozen.x, y: frozen.y, angle: frozen.angle, vx: frozen.vx };
    stepVehicle(frozen, 0, PHYSICS);
    stepVehicle(frozen, -0.5, PHYSICS);
    expect({ x: frozen.x, y: frozen.y, angle: frozen.angle, vx: frozen.vx }).toEqual(before);
  });
});
