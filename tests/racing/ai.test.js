import { describe, it, expect } from 'vitest';
import config from '../../src/config/index.js';
import { TrackManager } from '../../src/tracks/TrackManager.js';
import { TrackCollision } from '../../src/tracks/TrackCollision.js';
import { AIController } from '../../src/ai/AIController.js';
import { createAICar } from '../../src/entities/AICar.js';
import {
  buildWaypoints,
  findNearestWaypoint,
  getLookAheadWaypoint,
} from '../../src/ai/WaypointSystem.js';
import {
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
} from '../../src/ai/RacingBehavior.js';
import { PhysicsEngine } from '../../src/physics/PhysicsEngine.js';
import {
  createRaceFixture,
  fastCountdownConfig,
  seededRng,
  DT,
  advanceToRacing,
  runUntil,
  placeOnCenterline,
} from '../helpers/raceHelpers.js';

const trackManager = new TrackManager({ config });
const industrial = trackManager.getBuiltTrack('industrial-circuit');
const waypoints = industrial.waypoints;
const normalPreset = config.ai.presets.normal;
const constants = config.ai.constants;

function makeAi(x = 0, y = 0, angle = 0, index = 0) {
  return createAICar({
    rival: config.economy.rivals[index % config.economy.rivals.length],
    config,
    x,
    y,
    angle,
  });
}

function nearestWaypointAtOrAhead(track, arc) {
  const list = track.waypoints;
  let best = 0;
  for (let i = 0; i < list.length; i += 1) {
    if (list[i].arcLength >= arc) {
      best = i;
      break;
    }
  }
  return list[best];
}

describe('AI waypoint system', () => {
  it('builds a full route with finite geometry, ordered arcs and slower corner limits', () => {
    for (const trackId of trackManager.getTrackIds()) {
      const built = trackManager.getBuiltTrack(trackId);
      const route = buildWaypoints(built, config);
      expect(route).toHaveLength(config.ai.constants.waypointCount);
      expect(built.waypoints).toBe(route);
      let previousArc = -1;
      for (const wp of route) {
        expect(Number.isFinite(wp.x)).toBe(true);
        expect(Number.isFinite(wp.y)).toBe(true);
        expect(Number.isFinite(wp.tangentX)).toBe(true);
        expect(Number.isFinite(wp.tangentY)).toBe(true);
        expect(Math.hypot(wp.tangentX, wp.tangentY)).toBeCloseTo(1, 5);
        expect(wp.arcLength).toBeGreaterThan(previousArc);
        expect(wp.speedLimit).toBeGreaterThanOrEqual(constants.minSpeedLimit - 1e-6);
        expect(wp.speedLimit).toBeLessThanOrEqual(constants.maxSpeedLimit + 1e-6);
        previousArc = wp.arcLength;
      }
      const limits = route.map((wp) => wp.speedLimit);
      expect(Math.min(...limits)).toBeLessThan(Math.max(...limits));
    }
  });

  it('finds the nearest waypoint and looks ahead along the route', () => {
    const wp = waypoints[12];
    const nearest = findNearestWaypoint(waypoints, wp.x + 2, wp.y - 2);
    expect(nearest.index).toBe(12);

    const vehicle = { x: wp.x, y: wp.y, speed: 120, waypointIndex: 12 };
    const ahead = getLookAheadWaypoint(waypoints, vehicle, 1, config);
    expect(ahead).toBeTruthy();
    const delta = (ahead.index - 12 + waypoints.length) % waypoints.length;
    expect(delta).toBeGreaterThanOrEqual(1);
    expect(delta).toBeLessThanOrEqual(6);
  });
});

describe('AI steering and target selection', () => {
  it('computes heading errors and steering scaled by preset gain and clamped', () => {
    expect(wrapAngle(Math.PI * 3)).toBeCloseTo(Math.PI, 6);
    expect(wrapAngle(-Math.PI * 3)).toBeCloseTo(-Math.PI, 6);
    const vehicle = { x: 0, y: 0, angle: 0 };
    expect(computeHeadingError(vehicle, { x: 100, y: 0 })).toBeCloseTo(0, 6);
    expect(computeHeadingError(vehicle, { x: 0, y: 100 })).toBeCloseTo(Math.PI / 2, 6);
    const steer = computeSteering(vehicle, { x: 100, y: 40 }, normalPreset);
    expect(steer).toBeGreaterThan(0);
    expect(steer).toBeLessThanOrEqual(1);
    expect(computeSteering(vehicle, { x: 100, y: 5 * 100 }, normalPreset)).toBe(1);
    expect(computeSteering(vehicle, { x: 100, y: -5 * 100 }, normalPreset)).toBe(-1);
    expect(computeSteering(vehicle, { x: 100, y: 40 }, null)).toBe(0);
  });

  it('selects targets forward along the route and never snaps to another section', () => {
    const wp = waypoints[10];
    const car = makeAi(wp.x, wp.y, Math.atan2(wp.tangentY, wp.tangentX));
    car.waypointIndex = 10;
    const target = selectTarget(waypoints, car, normalPreset, config);
    expect(target).toBeTruthy();
    expect(car.waypointIndex).toBeGreaterThanOrEqual(10);
    const ahead = (car.targetWaypointIndex - car.waypointIndex + waypoints.length) % waypoints.length;
    expect(ahead).toBeGreaterThanOrEqual(1);
    expect(ahead).toBeLessThanOrEqual(6);

    // At the next waypoint the current index advances forward.
    const next = waypoints[11];
    car.x = next.x;
    car.y = next.y;
    car.angle = Math.atan2(next.tangentY, next.tangentX);
    selectTarget(waypoints, car, normalPreset, config);
    expect(car.waypointIndex).toBe(11);

    // Synthetic loop: spatially nearest waypoint is behind the forward window.
    const synthetic = Array.from({ length: 40 }, (_, i) => ({
      index: i,
      x: Math.cos((i / 40) * Math.PI * 2) * 500,
      y: Math.sin((i / 40) * Math.PI * 2) * 300,
      tangentX: 1,
      tangentY: 0,
      speedLimit: 200,
    }));
    synthetic[0] = { ...synthetic[30], index: 0 };
    const loopCar = {
      x: synthetic[0].x,
      y: synthetic[0].y,
      angle: 0,
      speed: 0,
      waypointIndex: 30,
    };
    selectTarget(synthetic, loopCar, normalPreset, config);
    expect(loopCar.waypointIndex).toBeGreaterThanOrEqual(30);
    expect(loopCar.waypointIndex).toBeLessThanOrEqual(38);
  });

  it('reduces desired speed for corners ahead and eases off throttle / brakes to reach it', () => {
    let cornerIndex = 0;
    for (let i = 0; i < waypoints.length; i += 1) {
      if (
        waypoints[i].speedLimit <= constants.minSpeedLimit + 5 &&
        waypoints[(i + 6) % waypoints.length].speedLimit > 250
      ) {
        cornerIndex = i;
        break;
      }
    }
    const cornerWp = waypoints[cornerIndex];
    const approaching = {
      x: cornerWp.x,
      y: cornerWp.y,
      speed: 290,
      waypointIndex: cornerIndex,
      effectiveStats: { maxSpeed: 340 },
    };
    const atCorner = computeDesiredSpeed(approaching, waypoints, normalPreset, config);

    let straightIndex = 0;
    for (let i = 0; i < waypoints.length; i += 1) {
      let clear = true;
      for (let k = 0; k < 12; k += 1) {
        if (waypoints[(i + k) % waypoints.length].speedLimit < 240) clear = false;
      }
      if (clear) {
        straightIndex = i;
        break;
      }
    }
    const straightWp = waypoints[straightIndex];
    const straight = {
      x: straightWp.x,
      y: straightWp.y,
      speed: 200,
      waypointIndex: straightIndex,
      effectiveStats: { maxSpeed: 340 },
    };
    const onStraight = computeDesiredSpeed(straight, waypoints, normalPreset, config);
    expect(atCorner).toBeLessThan(onStraight);
    expect(atCorner).toBeLessThanOrEqual(cornerWp.speedLimit);

    const accelerate = computeThrottleBrake(50, 200, constants);
    expect(accelerate.throttle).toBeGreaterThan(0);
    expect(accelerate.brake).toBe(0);
    const brake = computeThrottleBrake(280, 80, constants);
    expect(brake.throttle).toBe(0);
    expect(brake.brake).toBeGreaterThan(0);
    const hold = computeThrottleBrake(100, 101, constants);
    expect(hold.throttle).toBeGreaterThan(0);
    expect(hold.brake).toBe(0);
  });
});

describe('AI avoidance and mistakes', () => {
  it('steers away from cars ahead and lifts near them, scaled by skill', () => {
    const car = { x: 0, y: 0, angle: 0 };
    const aheadRight = [{ x: 60, y: 12 }];
    const normal = computeAvoidance(car, [car, ...aheadRight], normalPreset, config);
    expect(normal.steer).toBeLessThan(0);
    expect(normal.lift).toBe(0);

    const closeAhead = computeAvoidance(car, [car, { x: 40, y: 8 }], normalPreset, config);
    expect(closeAhead.steer).toBeLessThan(0);
    expect(closeAhead.lift).toBeGreaterThan(0);

    const easy = computeAvoidance(car, [car, ...aheadRight], config.ai.presets.easy, config);
    const hard = computeAvoidance(car, [car, ...aheadRight], config.ai.presets.hard, config);
    expect(Math.abs(hard.steer)).toBeGreaterThan(Math.abs(easy.steer));

    expect(computeAvoidance(car, [car, { x: -50, y: 10 }], normalPreset, config)).toEqual({
      steer: 0,
      lift: 0,
    });
    expect(computeAvoidance(car, [car, { x: 200, y: 10 }], normalPreset, config)).toEqual({
      steer: 0,
      lift: 0,
    });
    expect(
      computeAvoidance(car, [car, { x: 40, y: 8 }], { ...normalPreset, avoidanceSkill: 0 }, config),
    ).toEqual({ steer: 0, lift: 0 });
  });

  it('applies avoidance in controller output without disturbing the route', () => {
    const controller = new AIController({ config });
    const track = industrial;
    const wp = nearestWaypointAtOrAhead(track, 500);
    const follower = createAICar({
      rival: config.economy.rivals[1],
      config,
      x: wp.x,
      y: wp.y,
      angle: Math.atan2(wp.tangentY, wp.tangentX),
    });
    const leaderWp = nearestWaypointAtOrAhead(track, 500 + 55);
    const leader = createAICar({
      rival: config.economy.rivals[0],
      config,
      x: leaderWp.x,
      y: leaderWp.y,
      angle: Math.atan2(leaderWp.tangentY, leaderWp.tangentX),
    });
    const stateAlone = {
      status: 'racing',
      difficulty: 'normal',
      vehicles: [follower],
    };
    controller.update([follower], track, stateAlone, DT, seededRng(1));
    const alone = { ...follower.controls };
    const aloneIndex = follower.waypointIndex;

    follower.waypointIndex = null;
    const stateWithLeader = {
      status: 'racing',
      difficulty: 'normal',
      vehicles: [leader, follower],
    };
    controller.update([follower], track, stateWithLeader, DT, seededRng(1));
    const blocked = { ...follower.controls };
    expect(follower.waypointIndex).toBe(aloneIndex);
    expect(
      blocked.steer !== alone.steer || blocked.throttle < alone.throttle || blocked.brake > alone.brake,
    ).toBe(true);
  });

  it('only injects steering mistakes when the preset allows them', () => {
    const car = { mistakeOffset: 0, mistakeTimer: 0 };
    const hard = updateMistake(car, () => 0, config.ai.presets.hard, 0.4, config);
    expect(hard).toBe(0);
    expect(car.mistakeOffset).toBe(0);

    const easyCar = { mistakeOffset: 0, mistakeTimer: 0 };
    const rngValues = [0, 1];
    const easy = updateMistake(
      easyCar,
      () => rngValues.shift(),
      config.ai.presets.easy,
      0.4,
      config,
    );
    expect(easy).toBe(constants.lateralOffsetMax);
    expect(Math.abs(easyCar.mistakeOffset)).toBeLessThanOrEqual(constants.lateralOffsetMax);
  });
});

describe('AI recovery', () => {
  it('detects off-road/stuck cars, reverses, reseats on the centreline and preserves progress', () => {
    const collision = new TrackCollision(industrial);
    const sample = industrial.samples[40];
    const nx = -sample.tangentY;
    const ny = sample.tangentX;
    const offRoadX = sample.x + nx * (industrial.roadWidth / 2 + 45);
    const offRoadY = sample.y + ny * (industrial.roadWidth / 2 + 45);
    const car = makeAi(offRoadX, offRoadY, 0);
    car.nextGateIndex = 5;
    car.lapsCompleted = 2;
    car.lapTimesMs = [12000, 12100];
    car.finished = false;

    updateRecovery(car, industrial, 1.3, normalPreset, config, collision);
    expect(car.recoveryState).toBe('reverse');

    const reverseControls = computeRecoveryControls(car, waypoints, config);
    expect(reverseControls).toEqual({
      throttle: 0,
      brake: 1,
      steer: reverseControls.steer,
      nitro: false,
    });
    expect(Number.isFinite(reverseControls.steer)).toBe(true);
    expect(Math.abs(reverseControls.steer)).toBeLessThanOrEqual(1);

    updateRecovery(car, industrial, constants.recoveryReverseSeconds + 0.05, normalPreset, config, collision);
    expect(car.recoveryState).toBe('recover');
    expect(collision.nearestCenterlinePoint(car.x, car.y).distance).toBeLessThan(1e-6);
    expect(Math.hypot(car.vx, car.vy)).toBeCloseTo(constants.respawnSpeed, 3);
    expect(car.nextGateIndex).toBe(5);
    expect(car.lapsCompleted).toBe(2);
    expect(car.lapTimesMs).toEqual([12000, 12100]);
    expect(car.finished).toBe(false);

    updateRecovery(car, industrial, normalPreset.recoveryDelay + 0.1, normalPreset, config, collision);
    expect(car.recoveryState).toBeNull();
  });

  it('recovers a stationary on-road AI car through the controller without changing gate progress', () => {
    const controller = new AIController({ config });
    const sample = industrial.samples[20];
    const car = createAICar({
      rival: config.economy.rivals[0],
      config,
      x: sample.x,
      y: sample.y,
      angle: Math.atan2(sample.tangentY, sample.tangentX),
    });
    car.nextGateIndex = 4;
    car.lapsCompleted = 1;
    const raceState = { status: 'racing', difficulty: 'normal', vehicles: [car] };

    let sawReverse = false;
    for (let i = 0; i < 200 && !sawReverse; i += 1) {
      for (const v of [car]) v.vx = 0, v.vy = 0, v.speed = 0;
      controller.update([car], industrial, raceState, 0.1, seededRng(7));
      if (car.recoveryState === 'reverse' && car.controls.brake === 1 && car.controls.throttle === 0) {
        sawReverse = true;
      }
    }
    expect(sawReverse).toBe(true);
    expect(car.nextGateIndex).toBe(4);
    expect(car.lapsCompleted).toBe(1);

    car.nextGateIndex = 4;
    car.recoveryState = 'reverse';
    car.recoveryTimer = 0.05;
    controller.update([car], industrial, raceState, 0.1, seededRng(7));
    expect(car.recoveryState).toBe('recover');
    expect(car.nextGateIndex).toBe(4);
    expect(car.lapsCompleted).toBe(1);
  });
});

describe('AI difficulty, nitro and deterministic autopilot', () => {
  it('orders Easy < Normal < Hard for corner speed and straight-line pace', () => {
    const wp = waypoints[0];
    const base = {
      x: wp.x,
      y: wp.y,
      speed: 0,
      waypointIndex: 0,
      effectiveStats: { maxSpeed: 340 },
    };
    const easy = computeDesiredSpeed(base, waypoints, config.ai.presets.easy, config);
    const normal = computeDesiredSpeed(base, waypoints, config.ai.presets.normal, config);
    const hard = computeDesiredSpeed(base, waypoints, config.ai.presets.hard, config);
    expect(easy).toBeLessThan(normal);
    expect(normal).toBeLessThan(hard);

    const physics = new PhysicsEngine({ config });
    const travel = (presetName) => {
      const controller = new AIController({ config });
      const sample = industrial.samples[5];
      const car = createAICar({
        rival: config.economy.rivals[0],
        config,
        x: sample.x,
        y: sample.y,
        angle: Math.atan2(sample.tangentY, sample.tangentX),
      });
      const startX = car.x;
      const startY = car.y;
      const raceState = { status: 'racing', difficulty: presetName, vehicles: [car] };
      for (let i = 0; i < 360; i += 1) {
        controller.update([car], industrial, raceState, DT, seededRng(99));
        physics.step([car], DT);
      }
      return Math.hypot(car.x - startX, car.y - startY);
    };
    const easyDistance = travel('easy');
    const normalDistance = travel('normal');
    const hardDistance = travel('hard');
    expect(normalDistance).toBeGreaterThan(easyDistance);
    expect(hardDistance).toBeGreaterThan(normalDistance);
  });

  it('never activates nitro, returns zero controls outside racing and coasts finished cars', () => {
    const controller = new AIController({ config });
    const sample = industrial.samples[10];
    const car = createAICar({
      rival: config.economy.rivals[0],
      config,
      x: sample.x,
      y: sample.y,
      angle: Math.atan2(sample.tangentY, sample.tangentX),
    });
    car.nitro.energy = car.nitro.capacity;

    const racing = { status: 'racing', difficulty: 'hard', vehicles: [car] };
    controller.update([car], industrial, racing, DT, seededRng(3));
    expect(car.controls.nitro).toBe(false);
    expect(car.nitro.active).toBe(false);

    for (const status of ['countdown', 'paused', 'finished']) {
      car.applyControls({ throttle: 1, brake: 0, steer: 0.5, nitro: true });
      controller.update([car], industrial, { ...racing, status }, DT, seededRng(3));
      expect(car.controls).toEqual({ throttle: 0, brake: 0, steer: 0, nitro: false });
    }

    car.controls = { throttle: 1, brake: 0, steer: 0, nitro: false };
    car.finished = true;
    controller.update([car], industrial, racing, DT, seededRng(3));
    expect(car.controls).toEqual({ throttle: 0, brake: 0, steer: 0, nitro: false });
  });

  it('produces deterministic Normal-preset autopilot controls with no mistakes or nitro', () => {
    const controller = new AIController({ config });
    const sample = industrial.samples[8];
    const make = () =>
      createAICar({
        rival: config.economy.rivals[0],
        config,
        x: sample.x,
        y: sample.y,
        angle: Math.atan2(sample.tangentY, sample.tangentX),
      });
    const first = make();
    const second = make();
    const normalState = { status: 'racing', difficulty: 'normal', vehicles: [first] };
    const easyState = { status: 'racing', difficulty: 'easy', vehicles: [second] };
    const firstControls = controller.computeAutopilotControls(first, industrial, normalState, DT);
    const secondControls = controller.computeAutopilotControls(second, industrial, easyState, DT);
    expect(secondControls).toEqual(firstControls);
    expect(firstControls.nitro).toBe(false);
    expect(first.mistakeOffset).toBe(0);
    expect(second.mistakeOffset).toBe(0);
    expect(first.waypointIndex).toBe(second.waypointIndex);
    expect(first.targetWaypointIndex).toBe(second.targetWaypointIndex);

    const third = make();
    const repeat = controller.computeAutopilotControls(third, industrial, normalState, DT);
    expect(repeat).toEqual(firstControls);

    const fourth = make();
    const countdown = controller.computeAutopilotControls(
      fourth,
      industrial,
      { status: 'countdown', difficulty: 'normal', vehicles: [fourth] },
      DT,
    );
    expect(countdown).toEqual({ throttle: 0, brake: 0, steer: 0, nitro: false });
  });

  it('completes one lap with all five AI cars on every track, including Technical Raceway on all difficulties', () => {
    const scenarios = [];
    for (const trackId of trackManager.getTrackIds()) {
      scenarios.push({ trackId, difficulty: 'normal' });
    }
    for (const difficulty of ['easy', 'normal', 'hard']) {
      scenarios.push({ trackId: 'technical-raceway', difficulty });
    }
    for (const scenario of scenarios) {
      const fixture = createRaceFixture({ cfg: fastCountdownConfig() });
      const { raceManager } = fixture;
      raceManager.startRace({
        mode: 'circuit',
        trackId: scenario.trackId,
        difficulty: scenario.difficulty,
        laps: 1,
        aiCount: 5,
      });
      advanceToRacing(fixture);
      const result = runUntil(
        raceManager,
        (state) => state.vehicles.filter((vehicle) => vehicle.isAI).every((vehicle) => vehicle.finished),
        { maxSeconds: 90 },
      );
      const state = raceManager.getRaceState();
      const aiCars = state.vehicles.filter((vehicle) => vehicle.isAI);
      expect(aiCars).toHaveLength(5);
      expect(
        aiCars.every((vehicle) => vehicle.finished),
        `${scenario.trackId}/${scenario.difficulty} all AI finish (sim ${result.simulatedSeconds.toFixed(1)}s)`,
      ).toBe(true);
      const orders = aiCars.map((vehicle) => vehicle.finishOrder).sort((a, b) => a - b);
      expect(orders).toEqual([1, 2, 3, 4, 5]);
      for (const car of aiCars) {
        expect(car.lapsCompleted).toBe(1);
        expect(car.finishTimeMs).toBeGreaterThan(0);
        expect(car.nitro.active).toBe(false);
      }
      raceManager.abort();
    }
  }, 60000);
});
