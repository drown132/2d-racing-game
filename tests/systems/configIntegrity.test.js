import { describe, it, expect } from 'vitest';
import config, {
  gameplay,
  vehicles,
  upgrades,
  economy,
  progression,
  ai,
  settings as defaultSettings,
} from '../../src/config/index.js';
import { VALID_DIFFICULTIES } from '../../src/config/settings.js';
import { TRACK_LIST, TRACKS } from '../../src/tracks/TrackData.js';
import { TrackManager, buildTrack } from '../../src/tracks/TrackManager.js';
import { TrackCollision, gateCrossing, segmentIntersection } from '../../src/tracks/TrackCollision.js';
import { buildWaypoints, findNearestWaypoint, getLookAheadWaypoint } from '../../src/ai/WaypointSystem.js';
import { createDefaultSave } from '../../src/systems/SaveManager.js';

describe('Configuration integrity', () => {
  it('aggregates and deeply freezes every config domain', () => {
    expect(config.gameplay).toBe(gameplay);
    expect(config.vehicles).toBe(vehicles);
    expect(config.upgrades).toBe(upgrades);
    expect(config.economy).toBe(economy);
    expect(config.progression).toBe(progression);
    expect(config.ai).toBe(ai);
    expect(config.settings).toBe(defaultSettings);
    const checkFrozen = (value) => {
      if (value && typeof value === 'object') {
        expect(Object.isFrozen(value)).toBe(true);
        for (const key of Object.keys(value)) checkFrozen(value[key]);
      }
    };
    checkFrozen(config);
    expect(() => {
      config.gameplay.race.laps = 1;
    }).toThrow(TypeError);
    expect(() => {
      config.vehicles['starter-gt'].maxSpeed = 1;
    }).toThrow(TypeError);
  });

  it('defines the six independent upgrade categories with exact labels, costs and effects', () => {
    expect(upgrades.order).toEqual(['engine', 'tires', 'handling', 'brakes', 'nitro', 'boost']);
    expect(upgrades.maxLevel).toBe(4);
    expect(Object.keys(upgrades.categories)).toEqual(upgrades.order);
    const labels = upgrades.order.map((id) => upgrades.categories[id].label);
    expect(labels).toEqual(['Engine', 'Tires', 'Handling', 'Brakes', 'Nitro', 'Boost Capacity']);
    const costs = {
      engine: [120, 220, 360, 540],
      tires: [100, 180, 300, 450],
      handling: [100, 180, 300, 450],
      brakes: [90, 160, 260, 400],
      nitro: [100, 180, 300, 450],
      boost: [110, 200, 320, 480],
    };
    for (const cat of upgrades.order) {
      const def = upgrades.categories[cat];
      expect(def.id).toBe(cat);
      expect(def.maxLevel).toBe(4);
      expect(def.costs).toEqual(costs[cat]);
      expect(Object.keys(def.effect).length).toBe(cat === 'engine' ? 2 : 1);
      expect(def.effectLabel.length).toBeGreaterThan(0);
    }
    expect(upgrades.categories.engine.effect).toEqual({ maxSpeed: 0.04, acceleration: 0.07 });
    expect(upgrades.categories.tires.effect).toEqual({ grip: 0.06 });
    expect(upgrades.categories.handling.effect).toEqual({ turnRate: 0.06 });
    expect(upgrades.categories.brakes.effect).toEqual({ braking: 0.08 });
    expect(upgrades.categories.nitro.effect).toEqual({ nitroCapacity: 0.15 });
    expect(upgrades.categories.boost.effect).toEqual({ nitroPower: 0.05 });
    expect(gameplay.nitro.upgradeCapacityPerLevel).toBe(0.15);
    expect(gameplay.boost.upgradePowerPerLevel).toBe(0.05);
    expect(upgrades.statConstants).toMatchObject({
      maxSpeedPerEngineLevel: 0.04,
      accelerationPerEngineLevel: 0.07,
      gripPerTiresLevel: 0.06,
      turnRatePerHandlingLevel: 0.06,
      brakingPerBrakesLevel: 0.08,
      nitroCapacityPerNitroLevel: 0.15,
      boostPowerPerBoostLevel: 0.05,
    });
  });

  it('defines five vehicles with exact stats, prices and unlock rules', () => {
    expect(Object.keys(vehicles)).toEqual(['starter-gt', 'drifter', 'vortex', 'titan', 'phantom']);
    expect(vehicles['starter-gt']).toMatchObject({
      name: 'Rookie GT',
      unlock: { type: 'free' },
      maxSpeed: 340,
      acceleration: 240,
      handling: 1.0,
      braking: 560,
      nitroCapacity: 100,
    });
    expect(vehicles.drifter).toMatchObject({
      unlock: { type: 'coins', cost: 800 },
      maxSpeed: 330,
      acceleration: 265,
      handling: 1.15,
      braking: 580,
      nitroCapacity: 100,
    });
    expect(vehicles.vortex).toMatchObject({
      unlock: { type: 'coins', cost: 1500 },
      maxSpeed: 365,
      acceleration: 255,
      handling: 1.05,
      braking: 590,
      nitroCapacity: 110,
    });
    expect(vehicles.titan).toMatchObject({
      unlock: { type: 'level', level: 3 },
      maxSpeed: 395,
      acceleration: 215,
      handling: 0.92,
      braking: 620,
      nitroCapacity: 105,
    });
    expect(vehicles.phantom).toMatchObject({
      unlock: { type: 'coins', cost: 3200 },
      maxSpeed: 380,
      acceleration: 290,
      handling: 1.12,
      braking: 640,
      nitroCapacity: 120,
    });
    for (const id of Object.keys(vehicles)) {
      const v = vehicles[id];
      expect(v.id).toBe(id);
      expect(v.name.length).toBeGreaterThan(0);
      expect(v.description.length).toBeGreaterThan(0);
      expect(v.palette).toMatchObject({
        body: expect.any(String),
        accent: expect.any(String),
        stripe: expect.any(String),
        window: expect.any(String),
      });
    }
  });

  it('defines economy, rivals, championship, progression and AI presets', () => {
    expect(economy.championship).toMatchObject({
      id: 'nova-championship',
      name: 'Nova Championship',
      events: ['industrial-circuit', 'city-circuit', 'desert-speedway'],
      laps: 5,
      defaultDifficulty: 'normal',
      points: [10, 8, 6, 5, 4, 3],
      coinRewards: [500, 300, 200, 120, 80, 60],
      xpRewards: [150, 100, 75, 50, 40, 30],
    });
    expect(economy.rivals).toHaveLength(5);
    for (const rival of economy.rivals) {
      expect(rival.id).toMatch(/^rival-/);
      expect(vehicles[rival.vehicleId]).toBeDefined();
      expect(rival.name.length).toBeGreaterThan(0);
    }
    expect(economy.raceRewards).toMatchObject({
      completion: 30,
      perLap: 8,
      win: 60,
      winXpBonus: 15,
      xpBase: 25,
      xpPosition: [60, 45, 35, 25, 20, 15],
    });
    expect(economy.difficultyMultipliers).toEqual({
      easy: { coins: 0.8, xp: 0.8 },
      normal: { coins: 1.0, xp: 1.0 },
      hard: { coins: 1.3, xp: 1.25 },
    });
    expect(economy.timeTrialRewards).toMatchObject({
      firstCoins: 50,
      firstXp: 35,
      completionXp: 15,
      bestLapCoins: 25,
      bestLapXp: 10,
    });
    expect(economy.levelUpReward).toBe(50);
    expect(economy.repair.costPerPoint).toBe(2);
    expect(progression.trackUnlocks).toEqual({
      'industrial-circuit': 1,
      'city-circuit': 2,
      'desert-speedway': 4,
      'night-circuit': 6,
      'technical-raceway': 8,
    });
    expect(progression.vehicleUnlocks).toEqual({ titan: 3 });
    expect(config.ai.defaultDifficulty).toBe('normal');
    expect(VALID_DIFFICULTIES).toEqual(['easy', 'normal', 'hard']);
    for (const key of ['speedFactor', 'corneringFactor', 'steeringGain', 'avoidanceSkill']) {
      expect(ai.presets.easy[key]).toBeLessThan(ai.presets.normal[key]);
      expect(ai.presets.normal[key]).toBeLessThan(ai.presets.hard[key]);
    }
    expect(ai.presets.easy.speedFactor).toBe(0.76);
    expect(ai.presets.normal.speedFactor).toBe(0.86);
    expect(ai.presets.hard.speedFactor).toBe(0.95);
    expect(ai.presets.hard.mistakeRate).toBe(0);
    expect(ai.constants.waypointLookAheadBase).toBe(90);
    expect(ai.constants.waypointReachRadius).toBe(26);
    expect(defaultSettings).toEqual({
      masterVolume: 0.8,
      musicVolume: 0.7,
      sfxVolume: 0.8,
      musicEnabled: true,
      sfxEnabled: true,
      difficulty: 'normal',
    });
  });

  it('defines gameplay constants matching config contract §3', () => {
    expect(gameplay.world).toEqual({ width: 1600, height: 1000 });
    expect(gameplay.fixedStep).toBeCloseTo(1 / 120, 10);
    expect(gameplay.maxFrameDelta).toBe(0.05);
    expect(gameplay.maxStepsPerFrame).toBe(6);
    expect(gameplay.maxDevicePixelRatio).toBe(2);
    expect(gameplay.car).toEqual({ length: 46, width: 26, collisionRadius: 15 });
    expect(gameplay.race).toEqual({ laps: 5, aiCount: 5 });
    expect(gameplay.timeTrial).toEqual({ laps: 3 });
    expect(gameplay.countdown).toEqual({ stepSeconds: 1.0, goDisplaySeconds: 0.8 });
    expect(gameplay.nitro).toMatchObject({
      drainRate: 28,
      rechargeRate: 10,
      rechargeDelay: 0.75,
      boostAccelMultiplier: 1.9,
      boostMaxSpeedMultiplier: 1.18,
      upgradeCapacityPerLevel: 0.15,
    });
    expect(gameplay.damage).toMatchObject({
      max: 100,
      minPerEvent: 1,
      thresholdSpeed: 60,
      scale: 0.14,
      maxPerEvent: 25,
      cooldown: 0.35,
      repairCostPerPoint: 2,
    });
    expect(gameplay.damage.penalties).toEqual({ maxSpeed: 0.12, acceleration: 0.1, handling: 0.12 });
    expect(gameplay.damage.states).toEqual({
      clean: { min: 0, max: 24 },
      minor: { min: 25, max: 49 },
      heavy: { min: 50, max: 74 },
      critical: { min: 75, max: 100 },
    });
  });

  it('fresh default save satisfies schema invariants (IDs resolve, six upgrade keys per owned vehicle)', () => {
    const save = createDefaultSave(config);
    expect(Object.keys(save.garage.upgrades['starter-gt'])).toEqual(upgrades.order);
    for (const trackId of TRACK_LIST.map((t) => t.id)) {
      expect(trackId in save.records.bestLaps).toBe(false);
    }
    expect(TRACK_LIST.map((t) => t.id)).toEqual(economy.trackOrder);
    expect(TRACKS['industrial-circuit']).toBe(TRACK_LIST[0]);
    for (const track of TRACK_LIST) {
      expect(track.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(track.unlockLevel).toBe(progression.trackUnlocks[track.id]);
      expect(track.difficulty).toBeGreaterThanOrEqual(1);
      expect(track.difficulty).toBeLessThanOrEqual(5);
      expect(track.obstacles.length).toBeGreaterThan(0);
      expect(track.decorations.length).toBeGreaterThan(0);
      expect(['industrial', 'city', 'desert', 'night', 'technical']).toContain(track.theme.style);
    }
  });
});

describe('Tracks geometry and collision', () => {
  it('builds all five tracks with valid samples, walls, gates, grid slots, waypoints and off-road obstacles', () => {
    const manager = new TrackManager();
    expect(manager.getTrackIds()).toEqual([
      'industrial-circuit',
      'city-circuit',
      'desert-speedway',
      'night-circuit',
      'technical-raceway',
    ]);
    for (const trackId of manager.getTrackIds()) {
      const built = manager.getBuiltTrack(trackId);
      expect(manager.getBuiltTrack(trackId)).toBe(built); // cached
      expect(built.id).toBe(trackId);
      expect(built.world).toEqual({ width: 1600, height: 1000 });
      expect(built.samples).toHaveLength(240);
      expect(built.lapLength).toBeGreaterThan(1500);
      expect(built.leftWallSegments).toHaveLength(240);
      expect(built.rightWallSegments).toHaveLength(240);

      for (const s of built.samples) {
        expect(Number.isFinite(s.x)).toBe(true);
        expect(Number.isFinite(s.y)).toBe(true);
        expect(Number.isFinite(s.tangentX)).toBe(true);
        expect(Number.isFinite(s.tangentY)).toBe(true);
        expect(Math.hypot(s.tangentX, s.tangentY)).toBeCloseTo(1, 5);
        expect(s.x).toBeGreaterThanOrEqual(0);
        expect(s.x).toBeLessThanOrEqual(1600);
        expect(s.y).toBeGreaterThanOrEqual(0);
        expect(s.y).toBeLessThanOrEqual(1000);
      }

      // Gates: finish at 0 plus checkpointCount intermediate gates in increasing arc order.
      const def = manager.getDefinition(trackId);
      expect(built.gates).toHaveLength(def.checkpointCount + 1);
      expect(built.gates[0].kind).toBe('finish');
      expect(built.gates[0].arcLength).toBe(0);
      expect(built.gates[0].index).toBe(0);
      for (let i = 1; i < built.gates.length; i += 1) {
        const gate = built.gates[i];
        expect(gate.kind).toBe('checkpoint');
        expect(gate.index).toBe(i);
        expect(gate.arcLength).toBeGreaterThan(built.gates[i - 1].arcLength);
        expect(gate.arcLength).toBeLessThan(built.lapLength);
      }
      for (const gate of built.gates) {
        expect(gate.width).toBe(built.roadWidth);
        expect(Math.hypot(gate.forward.x, gate.forward.y)).toBeCloseTo(1, 5);
        expect(gate.a.x).not.toBe(gate.b.x);
      }

      // Grid slots: 6 finite positions inside world.
      expect(built.gridSlots).toHaveLength(6);
      for (const slot of built.gridSlots) {
        expect(Number.isFinite(slot.x) && Number.isFinite(slot.y) && Number.isFinite(slot.angle)).toBe(true);
        expect(slot.x).toBeGreaterThanOrEqual(0);
        expect(slot.x).toBeLessThanOrEqual(1600);
        expect(slot.y).toBeGreaterThanOrEqual(0);
        expect(slot.y).toBeLessThanOrEqual(1000);
      }
      // Slots are distinct positions.
      const uniquePositions = new Set(built.gridSlots.map((s) => `${Math.round(s.x)},${Math.round(s.y)}`));
      expect(uniquePositions.size).toBe(6);

      // Waypoints: closed loop with 84 entries and finite speed limits.
      expect(built.waypoints).toHaveLength(84);
      expect(buildWaypoints(built)).toBe(built.waypoints); // cached
      for (const wp of built.waypoints) {
        expect(Number.isFinite(wp.x) && Number.isFinite(wp.y)).toBe(true);
        expect(wp.speedLimit).toBeGreaterThanOrEqual(85);
        expect(wp.speedLimit).toBeLessThanOrEqual(400);
        expect(wp.lateralOffset).toBe(0);
      }

      // Obstacles normalized, bounded and off the road centerline corridor.
      const collision = new TrackCollision(built);
      for (const obstacle of built.obstacles) {
        expect(['circle', 'rect']).toContain(obstacle.shape);
        const nearest = collision.nearestCenterlinePoint(obstacle.x, obstacle.y);
        const pad = obstacle.shape === 'circle' ? obstacle.radius : 0;
        expect(nearest.distance + pad).toBeGreaterThanOrEqual(built.roadWidth / 2 - 1);
        expect(collision.getNearbyObstacles(obstacle.x, obstacle.y, 1)).toContain(obstacle);
      }
      for (const deco of built.decorations) {
        expect(deco.layer).toBeGreaterThanOrEqual(1);
        expect(Number.isFinite(deco.x) && Number.isFinite(deco.y)).toBe(true);
      }
    }
  });

  it('throws on invalid track definitions', () => {
    expect(() => buildTrack({ id: 'bad', centerline: [[0, 0]], roadWidth: 100 })).toThrow();
    expect(() =>
      buildTrack({
        id: 'bad-bounds',
        centerline: [
          [0, 0],
          [2000, 10],
          [500, 500],
          [100, 400],
        ],
        roadWidth: 100,
      }),
    ).toThrow();
    expect(() =>
      buildTrack({
        id: 'bad-width',
        centerline: [
          [100, 100],
          [500, 100],
          [500, 500],
          [100, 500],
        ],
        roadWidth: 0,
      }),
    ).toThrow();
  });

  it('nearest centerline projection, road containment and wall/obstacle queries work', () => {
    const manager = new TrackManager();
    const built = manager.getBuiltTrack('industrial-circuit');
    const collision = new TrackCollision(built);
    const s0 = built.samples[0];
    const atSample = collision.nearestCenterlinePoint(s0.x, s0.y);
    expect(atSample.distance).toBeLessThan(0.01);
    expect(atSample.arcLength).toBeLessThan(1);

    // Move perpendicular from the centerline by 30 (inside) and 300 (outside).
    const nx = -s0.tangentY;
    const ny = s0.tangentX;
    expect(collision.isOnRoad(s0.x + nx * 30, s0.y + ny * 30)).toBe(true);
    expect(collision.isOnRoad(s0.x + nx * 300, s0.y + ny * 300)).toBe(false);
    expect(collision.nearestCenterlinePoint(s0.x + nx * 30, s0.y + ny * 30).distance).toBeCloseTo(30, 1);

    const walls = collision.getNearbyWallSegments(s0.x, s0.y, built.roadWidth);
    expect(walls.length).toBeGreaterThan(0);
    for (const w of walls) {
      expect(w.side === 'left' || w.side === 'right').toBe(true);
    }
    expect(collision.getNearbyWallSegments(5000, 5000, 10)).toEqual([]);

    // Midpoint of finish gate is on centerline of gate 0.
    const gate = built.gates[0];
    const mid = { x: (gate.a.x + gate.b.x) / 2, y: (gate.a.y + gate.b.y) / 2 };
    const crossed = gateCrossing(mid.x - gate.forward.x * 10, mid.y - gate.forward.y * 10, mid.x + gate.forward.x * 10, mid.y + gate.forward.y * 10, gate);
    expect(crossed.crossed).toBe(true);
    const backward = gateCrossing(mid.x + gate.forward.x * 10, mid.y + gate.forward.y * 10, mid.x - gate.forward.x * 10, mid.y - gate.forward.y * 10, gate);
    expect(backward.crossed).toBe(false);
    // Segment intersection helper.
    expect(segmentIntersection(0, 0, 10, 0, 5, -5, 5, 5)).toMatchObject({ x: 5, y: 0 });
    expect(segmentIntersection(0, 0, 10, 0, 0, 5, 10, 5)).toBeNull();
  });

  it('waypoint helpers return nearest and look-ahead targets', () => {
    const manager = new TrackManager();
    const built = manager.getBuiltTrack('industrial-circuit');
    const wps = built.waypoints;
    const target = wps[10];
    const nearest = findNearestWaypoint(wps, target.x + 2, target.y - 2);
    expect(nearest.index).toBe(10);
    const vehicle = { x: wps[0].x, y: wps[0].y, waypointIndex: 0, speed: 200 };
    const look = getLookAheadWaypoint(wps, vehicle, 1.0);
    expect(look).not.toBeNull();
    expect(look.index).toBeGreaterThan(0);
    const nearLook = getLookAheadWaypoint(wps, vehicle, 0.3);
    expect(nearLook.index).toBeLessThanOrEqual(look.index);
  });
});

describe('All-five-track validation (T115)', () => {
  const ALL_TRACK_IDS = [
    'industrial-circuit',
    'city-circuit',
    'desert-speedway',
    'night-circuit',
    'technical-raceway',
  ];
  const manager = new TrackManager();

  it('defines all five tracks with finite, closed geometry inside world bounds', () => {
    expect(manager.getTrackIds()).toEqual(ALL_TRACK_IDS);
    const themes = new Set();
    for (const trackId of ALL_TRACK_IDS) {
      const def = manager.getDefinition(trackId);
      const built = manager.getBuiltTrack(trackId);
      const world = built.world;

      expect(def.id).toBe(trackId);
      expect(def.name.length).toBeGreaterThan(0);
      expect(def.description.length).toBeGreaterThan(0);
      expect(def.world).toEqual({ width: 1600, height: 1000 });
      expect(world).toEqual({ width: 1600, height: 1000 });
      expect(Number.isFinite(built.roadWidth) && built.roadWidth > 0).toBe(true);
      expect(Number.isFinite(built.lapLength) && built.lapLength > 1500).toBe(true);
      themes.add(def.theme.style);
      for (const key of ['background', 'asphalt', 'marking', 'curbA', 'curbB', 'barrierA', 'barrierB']) {
        expect(typeof def.theme[key]).toBe('string');
        expect(def.theme[key].length).toBeGreaterThan(0);
      }

      // Closed centerline: 240 finite samples, evenly spaced including the
      // wrap-around segment from the last sample back to the first.
      const samples = built.samples;
      expect(samples).toHaveLength(240);
      const ds = built.lapLength / samples.length;
      for (let i = 0; i < samples.length; i += 1) {
        const a = samples[i];
        const b = samples[(i + 1) % samples.length];
        for (const value of [a.x, a.y, a.tangentX, a.tangentY, a.arcLength, a.curvature]) {
          expect(Number.isFinite(value)).toBe(true);
        }
        expect(a.x).toBeGreaterThanOrEqual(0);
        expect(a.x).toBeLessThanOrEqual(world.width);
        expect(a.y).toBeGreaterThanOrEqual(0);
        expect(a.y).toBeLessThanOrEqual(world.height);
        expect(a.arcLength).toBeCloseTo(i * ds, 6);
        expect(Math.hypot(a.tangentX, a.tangentY)).toBeCloseTo(1, 5);
        const gap = Math.hypot(b.x - a.x, b.y - a.y);
        expect(gap / ds).toBeGreaterThan(0.9);
        expect(gap / ds).toBeLessThan(1.1);
      }

      // Closed wall loops: each segment starts where the previous one ended
      // and the last segment closes the loop; every coordinate is finite,
      // bounded, and cached AABBs are exact.
      for (const [side, segments] of [
        ['left', built.leftWallSegments],
        ['right', built.rightWallSegments],
      ]) {
        expect(segments).toHaveLength(240);
        for (let i = 0; i < segments.length; i += 1) {
          const seg = segments[i];
          const next = segments[(i + 1) % segments.length];
          expect(seg.index).toBe(i);
          expect(seg.side).toBe(side);
          for (const value of [seg.ax, seg.ay, seg.bx, seg.by, seg.minX, seg.minY, seg.maxX, seg.maxY]) {
            expect(Number.isFinite(value)).toBe(true);
          }
          expect(seg.minX).toBe(Math.min(seg.ax, seg.bx));
          expect(seg.minY).toBe(Math.min(seg.ay, seg.by));
          expect(seg.maxX).toBe(Math.max(seg.ax, seg.bx));
          expect(seg.maxY).toBe(Math.max(seg.ay, seg.by));
          expect(seg.minX).toBeGreaterThanOrEqual(0);
          expect(seg.minY).toBeGreaterThanOrEqual(0);
          expect(seg.maxX).toBeLessThanOrEqual(world.width);
          expect(seg.maxY).toBeLessThanOrEqual(world.height);
          expect(seg.bx).toBe(next.ax);
          expect(seg.by).toBe(next.ay);
        }
      }
    }
    expect(themes).toEqual(new Set(['industrial', 'city', 'desert', 'night', 'technical']));
  });

  it('exposes exact wall, gate, grid, waypoint and decoration counts on every track', () => {
    for (const trackId of ALL_TRACK_IDS) {
      const def = manager.getDefinition(trackId);
      const built = manager.getBuiltTrack(trackId);
      const world = built.world;

      // Walls.
      expect(built.leftWallSegments).toHaveLength(240);
      expect(built.rightWallSegments).toHaveLength(240);

      // Gates: finish + checkpointCount intermediate gates.
      expect(built.gates).toHaveLength(def.checkpointCount + 1);
      for (const gate of built.gates) {
        expect(Number.isFinite(gate.arcLength)).toBe(true);
        expect(Number.isFinite(gate.width) && gate.width === built.roadWidth).toBe(true);
      }

      // Grid slots: 6 finite, bounded, distinct positions.
      expect(built.gridSlots).toHaveLength(6);
      const slotKeys = new Set();
      for (const slot of built.gridSlots) {
        for (const value of [slot.x, slot.y, slot.angle, slot.arcLength]) {
          expect(Number.isFinite(value)).toBe(true);
        }
        expect(slot.x).toBeGreaterThanOrEqual(0);
        expect(slot.x).toBeLessThanOrEqual(world.width);
        expect(slot.y).toBeGreaterThanOrEqual(0);
        expect(slot.y).toBeLessThanOrEqual(world.height);
        slotKeys.add(`${Math.round(slot.x)},${Math.round(slot.y)}`);
      }
      expect(slotKeys.size).toBe(6);

      // Waypoints: 84 finite entries in bounds with valid speed limits.
      expect(built.waypoints).toHaveLength(84);
      expect(built.waypoints).toEqual(buildWaypoints(built));
      built.waypoints.forEach((wp, index) => {
        expect(wp.index).toBe(index);
        for (const value of [wp.x, wp.y, wp.tangentX, wp.tangentY, wp.arcLength, wp.speedLimit, wp.lateralOffset]) {
          expect(Number.isFinite(value)).toBe(true);
        }
        expect(wp.x).toBeGreaterThanOrEqual(0);
        expect(wp.x).toBeLessThanOrEqual(world.width);
        expect(wp.y).toBeGreaterThanOrEqual(0);
        expect(wp.y).toBeLessThanOrEqual(world.height);
        expect(wp.speedLimit).toBeGreaterThanOrEqual(85);
        expect(wp.speedLimit).toBeLessThanOrEqual(400);
        expect(wp.lateralOffset).toBe(0);
      });

      // Decorations are non-empty, layer-tagged and bounded.
      expect(built.decorations.length).toBeGreaterThan(0);
      for (const deco of built.decorations) {
        expect(Number.isFinite(deco.x) && Number.isFinite(deco.y)).toBe(true);
        expect(deco.layer).toBeGreaterThanOrEqual(1);
        expect(deco.x).toBeGreaterThanOrEqual(0);
        expect(deco.x).toBeLessThanOrEqual(world.width);
        expect(deco.y).toBeGreaterThanOrEqual(0);
        expect(deco.y).toBeLessThanOrEqual(world.height);
      }
    }
  });

  it('every track has unique ordered gates and collidable obstacles kept off the driving lane', () => {
    for (const trackId of ALL_TRACK_IDS) {
      const built = manager.getBuiltTrack(trackId);
      const half = built.roadWidth / 2;
      const collision = new TrackCollision(built);

      // Gates are unique, ordered by arc length, finite and distinct.
      const gateMidpoints = [];
      built.gates.forEach((gate, index) => {
        expect(gate.index).toBe(index);
        expect(gate.kind).toBe(index === 0 ? 'finish' : 'checkpoint');
        expect(Math.hypot(gate.forward.x, gate.forward.y)).toBeCloseTo(1, 5);
        for (const value of [gate.a.x, gate.a.y, gate.b.x, gate.b.y]) {
          expect(Number.isFinite(value)).toBe(true);
        }
        expect(gate.a.x).not.toBe(gate.b.x);
        expect(Math.hypot(gate.a.x - gate.b.x, gate.a.y - gate.b.y)).toBeCloseTo(built.roadWidth, 5);
        if (index === 0) {
          expect(gate.arcLength).toBe(0);
        } else {
          expect(gate.arcLength).toBeGreaterThan(built.gates[index - 1].arcLength);
          expect(gate.arcLength).toBeLessThan(built.lapLength);
        }
        const mid = { x: (gate.a.x + gate.b.x) / 2, y: (gate.a.y + gate.b.y) / 2 };
        for (const other of gateMidpoints) {
          expect(Math.hypot(mid.x - other.x, mid.y - other.y)).toBeGreaterThan(built.roadWidth);
        }
        gateMidpoints.push(mid);
        // Midpoint lies on the centerline.
        expect(collision.nearestCenterlinePoint(mid.x, mid.y).distance).toBeLessThan(0.01);
      });

      // Obstacles: normalized, finite, bounded, collidable and anchored at the
      // road edge so they never occupy the central driving lane.
      expect(built.obstacles.length).toBeGreaterThan(0);
      for (const obstacle of built.obstacles) {
        expect(['circle', 'rect']).toContain(obstacle.shape);
        expect(typeof obstacle.kind).toBe('string');
        expect(obstacle.kind.length).toBeGreaterThan(0);
        expect(Number.isFinite(obstacle.x) && Number.isFinite(obstacle.y)).toBe(true);
        const radius =
          obstacle.shape === 'circle'
            ? obstacle.radius
            : Math.hypot(obstacle.width / 2, obstacle.height / 2);
        if (obstacle.shape === 'circle') {
          expect(obstacle.radius).toBeGreaterThan(0);
        } else {
          expect(obstacle.width).toBeGreaterThan(0);
          expect(obstacle.height).toBeGreaterThan(0);
        }
        expect(obstacle.x - radius).toBeGreaterThanOrEqual(0);
        expect(obstacle.y - radius).toBeGreaterThanOrEqual(0);
        expect(obstacle.x + radius).toBeLessThanOrEqual(built.world.width);
        expect(obstacle.y + radius).toBeLessThanOrEqual(built.world.height);

        const nearest = collision.nearestCenterlinePoint(obstacle.x, obstacle.y);
        // Off-road: the obstacle centre sits outside the drivable road edge.
        expect(nearest.distance).toBeGreaterThanOrEqual(half);
        // Inner edge stays clear of the road center: a drivable lane remains.
        expect(nearest.distance - radius).toBeGreaterThan(40);
        expect(collision.isOnRoad(obstacle.x, obstacle.y)).toBe(false);
        expect(collision.getNearbyObstacles(obstacle.x, obstacle.y, 1)).toContain(obstacle);
      }
    }
  });
});
