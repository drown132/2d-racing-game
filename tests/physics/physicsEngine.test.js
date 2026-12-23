import { describe, it, expect } from 'vitest';
import PhysicsEngine from '../../src/physics/PhysicsEngine.js';
import VehiclePhysics, { step as stepVehicle } from '../../src/physics/VehiclePhysics.js';
import config from '../../src/config/index.js';
import { PHYSICS, DT, makeTestVehicle } from '../helpers/physicsHelpers.js';

function snapshot(vehicle) {
  return {
    x: vehicle.x,
    y: vehicle.y,
    angle: vehicle.angle,
    vx: vehicle.vx,
    vy: vehicle.vy,
    speed: vehicle.speed,
    steerSmoothed: vehicle.steerSmoothed,
  };
}

describe('PhysicsEngine', () => {
  it('steps every vehicle with the shared VehiclePhysics implementation', () => {
    const engine = new PhysicsEngine({ config });
    const vehicles = [
      makeTestVehicle({ id: 'a', x: 300, y: 400, vx: 60 }),
      makeTestVehicle({ id: 'b', x: 700, y: 500, vx: 120, angle: 0.5 }),
      makeTestVehicle({ id: 'c', x: 900, y: 300, angle: -0.4 }),
    ];
    vehicles[0].controls.throttle = 1;
    vehicles[1].controls.steer = 0.7;
    vehicles[1].controls.brake = 1;
    vehicles[2].controls.throttle = 0.5;
    vehicles[2].controls.steer = -0.5;

    const expected = vehicles.map((v) => {
      const copy = {
        ...v,
        controls: { ...v.controls },
        nitro: { ...v.nitro },
        effectiveStats: { ...v.effectiveStats },
      };
      stepVehicle(copy, DT, PHYSICS);
      return snapshot(copy);
    });

    engine.step(vehicles, DT);
    expect(vehicles.map(snapshot)).toEqual(expected);
    expect(vehicles[0].x).not.toBe(300);
    expect(vehicles[1].x).not.toBe(700);
    expect(vehicles[2].y).not.toBeCloseTo(300, 3);
  });

  it('is deterministic across repeated runs and reset()', () => {
    const engine = new PhysicsEngine({ config });
    const build = () => {
      const v = makeTestVehicle({ id: 'p', x: 420, y: 520, vx: 80, angle: 0.1 });
      v.controls = { throttle: 1, brake: 0, steer: 0.35, nitro: false };
      return v;
    };
    const a = [build()];
    const b = [build()];
    for (let i = 0; i < 240; i += 1) {
      engine.step(a, DT);
      engine.step(b, DT);
    }
    expect(snapshot(a[0])).toEqual(snapshot(b[0]));
    engine.reset();
    const c = [build()];
    for (let i = 0; i < 240; i += 1) engine.step(c, DT);
    expect(snapshot(c[0])).toEqual(snapshot(a[0]));
  });

  it('does nothing for empty lists or non-positive dt', () => {
    const engine = new PhysicsEngine({ config });
    const car = makeTestVehicle({ vx: 50 });
    car.controls.throttle = 1;
    const before = snapshot(car);
    engine.step([], DT);
    engine.step([car], 0);
    engine.step([car], -DT);
    expect(snapshot(car)).toEqual(before);
  });

  it('reuses internal scratch without cross-contaminating vehicles', () => {
    const engine = new PhysicsEngine({ config });
    const carA = makeTestVehicle({ id: 'a', x: 100, y: 100, vx: 80 });
    const carB = makeTestVehicle({ id: 'b', x: 800, y: 800, vx: 50, angle: 1.2 });
    carA.controls.throttle = 1;
    carB.controls.steer = 1;
    const expectedA = { ...carA, controls: { ...carA.controls } };
    const expectedB = { ...carB, controls: { ...carB.controls } };
    stepVehicle(expectedA, DT, PHYSICS);
    stepVehicle(expectedB, DT, PHYSICS);
    engine.step([carA, carB], DT);
    expect(snapshot(carA)).toEqual(snapshot(expectedA));
    expect(snapshot(carB)).toEqual(snapshot(expectedB));
    expect(VehiclePhysics.step).toBe(stepVehicle);
  });
});
