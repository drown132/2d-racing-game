import { describe, it, expect } from 'vitest';
import config from '../../src/config/index.js';
import { createTestContext } from '../helpers/testContext.js';
import { DamageSystem } from '../../src/systems/DamageSystem.js';
import { PlayerCar } from '../../src/entities/PlayerCar.js';
import { AICar } from '../../src/entities/AICar.js';
import { computeEffectiveStats } from '../../src/systems/UpgradeManager.js';
import { step as stepVehicle } from '../../src/physics/VehiclePhysics.js';

const ZERO_UPGRADES = { engine: 0, tires: 0, handling: 0, brakes: 0, nitro: 0, boost: 0 };
const DAMAGE = config.gameplay.damage;

function levels(overrides = {}) {
  return { ...ZERO_UPGRADES, ...overrides };
}

function makePlayer(ctx, { damage = 0, upgrades = {}, vehicleId = 'starter-gt' } = {}) {
  return new PlayerCar({
    id: 'player',
    vehicleId,
    baseDef: config.vehicles[vehicleId],
    upgrades: levels(upgrades),
    damage,
    upgradeManager: ctx.upgradeManager,
    config: ctx.cfg,
  });
}

function makeAi(ctx, { id = 'rival-voss', vehicleId = 'vortex' } = {}) {
  return new AICar({
    id,
    rivalId: id,
    competitorId: id,
    vehicleId,
    baseDef: config.vehicles[vehicleId],
    config: ctx.cfg,
  });
}

function makeSystem(ctx) {
  return new DamageSystem({ config: ctx.cfg, eventBus: ctx.eventBus });
}

function collisionEvent(overrides = {}) {
  return {
    aId: 'player',
    bId: null,
    impactSpeed: 100,
    x: 120,
    y: 80,
    normalX: 1,
    normalY: 0,
    kind: 'wall',
    ...overrides,
  };
}

function damageEvents(ctx) {
  return ctx.events
    .filter((entry) => entry.event === 'damage:changed')
    .map((entry) => entry.payload);
}

// Damage and delta are floating-point sums; compare them to 6 decimal places.
function roundChange(change) {
  const round = (value) => Math.round(value * 1e6) / 1e6;
  return {
    vehicleId: change.vehicleId,
    damage: round(change.damage),
    state: change.state,
    delta: round(change.delta),
  };
}

function expectChanges(actual, expected) {
  expect(actual.map(roundChange)).toEqual(expected);
}

describe('DamageSystem', () => {
  it('computeDamageForImpact applies the configured minimum, linear scale above 60 u/s and 25 cap', () => {
    const ctx = createTestContext();
    const system = makeSystem(ctx);

    expect(system.computeDamageForImpact(0)).toBeCloseTo(1, 9);
    expect(system.computeDamageForImpact(30)).toBeCloseTo(1, 9);
    expect(system.computeDamageForImpact(60)).toBeCloseTo(1, 9);
    expect(system.computeDamageForImpact(61)).toBeCloseTo(1.14, 9);
    expect(system.computeDamageForImpact(80)).toBeCloseTo(1 + 20 * 0.14, 9);
    expect(system.computeDamageForImpact(100)).toBeCloseTo(6.6, 9);
    expect(system.computeDamageForImpact(150)).toBeCloseTo(1 + 90 * 0.14, 9);
    expect(system.computeDamageForImpact(200)).toBeCloseTo(20.6, 9);
    expect(system.computeDamageForImpact(231)).toBeCloseTo(1 + 171 * 0.14, 9);
    expect(system.computeDamageForImpact(232)).toBe(25);
    expect(system.computeDamageForImpact(500)).toBe(25);
    expect(system.computeDamageForImpact(10000)).toBe(25);
    expect(system.computeDamageForImpact(-50)).toBe(1);
    expect(system.computeDamageForImpact(NaN)).toBe(1);
    expect(system.computeDamageForImpact(undefined)).toBe(1);
    // Never below the minimum or above the cap for any finite speed.
    for (let speed = 0; speed <= 400; speed += 7) {
      const value = system.computeDamageForImpact(speed);
      expect(value).toBeGreaterThanOrEqual(DAMAGE.minPerEvent);
      expect(value).toBeLessThanOrEqual(DAMAGE.maxPerEvent);
    }
  });

  it('getStateForDamage uses rounded, clamped percentage thresholds', () => {
    const ctx = createTestContext();
    const system = makeSystem(ctx);

    const clean = [-25, 0, 0.4, 12, 24, 24.4, 24.49, NaN, undefined];
    const minor = [24.5, 25, 25.4, 30, 49, 49.4, 49.49];
    const heavy = [49.5, 50, 50.4, 60, 74, 74.4, 74.49];
    const critical = [74.5, 75, 75.4, 90, 99.5, 100, 100.4, 150];

    for (const value of clean) expect(system.getStateForDamage(value)).toBe('clean');
    for (const value of minor) expect(system.getStateForDamage(value)).toBe('minor');
    for (const value of heavy) expect(system.getStateForDamage(value)).toBe('heavy');
    for (const value of critical) expect(system.getStateForDamage(value)).toBe('critical');
  });

  it('applies damage for wall, obstacle and car collisions and emits damage:changed', () => {
    const ctx = createTestContext();
    const system = makeSystem(ctx);
    const player = makePlayer(ctx);
    const rival = makeAi(ctx);

    // Wall collision at 80 u/s -> 3.8 damage.
    const wallChanges = system.handleCollisions(
      [collisionEvent({ impactSpeed: 80, kind: 'wall' })],
      [player, rival],
    );
    expectChanges(wallChanges, [
      { vehicleId: 'player', damage: 3.8, state: 'clean', delta: 3.8 },
    ]);
    expect(player.damage).toBeCloseTo(3.8, 9);
    expect(player.damageState).toBe('clean');
    expect(player.damageCooldownRemaining).toBeCloseTo(DAMAGE.cooldown, 9);
    expect(rival.damage).toBe(0);
    expectChanges(damageEvents(ctx), [
      { vehicleId: 'player', damage: 3.8, state: 'clean', delta: 3.8 },
    ]);

    // Cooldown expires.
    system.tick(0.4);
    expect(player.damageCooldownRemaining).toBe(0);

    // Obstacle collision at or below 60 u/s -> minimum 1 damage.
    const obstacleChanges = system.handleCollisions(
      [collisionEvent({ impactSpeed: 60, kind: 'obstacle' })],
      [player, rival],
    );
    expectChanges(obstacleChanges, [
      { vehicleId: 'player', damage: 4.8, state: 'clean', delta: 1 },
    ]);
    expect(player.damage).toBeCloseTo(4.8, 9);
    expect(player.damageState).toBe('clean');

    system.tick(0.4);

    // Car-car collision at 100 u/s -> 6.6 damage to both cars.
    const carChanges = system.handleCollisions(
      [
        collisionEvent({
          aId: 'player',
          bId: 'rival-voss',
          impactSpeed: 100,
          kind: 'car',
        }),
      ],
      [player, rival],
    );
    expectChanges(carChanges, [
      { vehicleId: 'player', damage: 11.4, state: 'clean', delta: 6.6 },
      { vehicleId: 'rival-voss', damage: 6.6, state: 'clean', delta: 6.6 },
    ]);
    expect(player.damage).toBeCloseTo(11.4, 9);
    expect(rival.damage).toBeCloseTo(6.6, 9);
    expect(player.damageCooldownRemaining).toBeCloseTo(DAMAGE.cooldown, 9);
    expect(rival.damageCooldownRemaining).toBeCloseTo(DAMAGE.cooldown, 9);
    expect(damageEvents(ctx)).toHaveLength(4);
    expectChanges([damageEvents(ctx)[3]], [
      {
        vehicleId: 'rival-voss',
        damage: 6.6,
        state: 'clean',
        delta: 6.6,
      },
    ]);

    // Unknown vehicle IDs are ignored; a known b-side alone still takes damage.
    system.tick(1);
    const before = damageEvents(ctx).length;
    expect(
      system.handleCollisions([collisionEvent({ aId: 'ghost', impactSpeed: 200 })], [player, rival]),
    ).toEqual([]);
    expect(damageEvents(ctx)).toHaveLength(before);

    const missingB = system.handleCollisions(
      [collisionEvent({ aId: 'player', bId: 'ghost', impactSpeed: 60, kind: 'car' })],
      [player, rival],
    );
    expectChanges(missingB, [
      { vehicleId: 'player', damage: 12.4, state: 'clean', delta: 1 },
    ]);
    expect(rival.damage).toBeCloseTo(6.6, 9);

    // Invalid impact speed behaves like zero speed (minimum damage).
    system.tick(1);
    const invalid = system.handleCollisions(
      [collisionEvent({ impactSpeed: NaN })],
      [player, rival],
    );
    expectChanges(invalid, [
      { vehicleId: 'player', damage: 13.4, state: 'clean', delta: 1 },
    ]);

    // Empty event list is a no-op.
    system.tick(1);
    const countBefore = damageEvents(ctx).length;
    expect(system.handleCollisions([], [player, rival])).toEqual([]);
    expect(damageEvents(ctx)).toHaveLength(countBefore);
  });

  it('recomputes effective stats and damage state after each damaging collision', () => {
    const ctx = createTestContext();
    const system = makeSystem(ctx);
    const player = makePlayer(ctx);
    const base = config.vehicles['starter-gt'];

    system.handleCollisions([collisionEvent({ impactSpeed: 100 })], [player]);
    const damage = 6.6;
    expect(player.damage).toBeCloseTo(damage, 9);
    const expected = computeEffectiveStats(base, ZERO_UPGRADES, damage, config);
    expect(player.effectiveStats.maxSpeed).toBeCloseTo(expected.maxSpeed, 9);
    expect(player.effectiveStats.acceleration).toBeCloseTo(expected.acceleration, 9);
    expect(player.effectiveStats.handlingBase).toBeCloseTo(expected.handlingBase, 9);
    expect(player.effectiveStats.grip).toBeCloseTo(expected.grip, 9);
    expect(player.effectiveStats.turnRate).toBeCloseTo(expected.turnRate, 9);
    expect(player.effectiveStats.braking).toBeCloseTo(expected.braking, 9);
    expect(player.effectiveStats.nitroCapacity).toBeCloseTo(expected.nitroCapacity, 9);
    expect(player.damageState).toBe(system.getStateForDamage(damage));
    // Unpenalised stats are actually lower than stock.
    expect(player.effectiveStats.maxSpeed).toBeLessThan(base.maxSpeed);
    expect(player.effectiveStats.acceleration).toBeLessThan(base.acceleration);

    // Keep damaging until the minor state and verify stats track the exact damage.
    system.tick(1);
    system.handleCollisions([collisionEvent({ impactSpeed: 200 })], [player]);
    expect(player.damage).toBeCloseTo(27.2, 9);
    expect(player.damageState).toBe('minor');
    const expectedMinor = computeEffectiveStats(base, ZERO_UPGRADES, player.damage, config);
    expect(player.effectiveStats.maxSpeed).toBeCloseTo(expectedMinor.maxSpeed, 9);
    expect(player.effectiveStats.acceleration).toBeCloseTo(expectedMinor.acceleration, 9);
    expect(player.effectiveStats.grip).toBeCloseTo(expectedMinor.grip, 9);
    expect(player.effectiveStats.turnRate).toBeCloseTo(expectedMinor.turnRate, 9);
  });

  it('enforces a 0.35 s per-vehicle cooldown independently for each car', () => {
    const ctx = createTestContext();
    const system = makeSystem(ctx);
    const player = makePlayer(ctx);
    const rival = makeAi(ctx);

    // First hit applies to the player.
    system.handleCollisions([collisionEvent({ impactSpeed: 100 })], [player, rival]);
    expect(player.damage).toBeCloseTo(6.6, 9);
    expect(player.damageCooldownRemaining).toBeCloseTo(0.35, 9);
    expect(damageEvents(ctx)).toHaveLength(1);

    // Immediate follow-up for the same car is ignored, even in the same call.
    const ignored = system.handleCollisions(
      [
        collisionEvent({ impactSpeed: 500 }),
        collisionEvent({ impactSpeed: 500, kind: 'car', bId: 'rival-voss' }),
      ],
      [player, rival],
    );
    // Player is cooling down so the first event is ignored; the rival has no
    // cooldown, so the car event damages the rival only.
    expectChanges(ignored, [
      { vehicleId: 'rival-voss', damage: 25, state: 'minor', delta: 25 },
    ]);
    expect(player.damage).toBeCloseTo(6.6, 9);
    expect(rival.damage).toBe(25);
    expect(damageEvents(ctx)).toHaveLength(2);

    // tick decrements both cars' cooldowns.
    system.tick(0.2);
    expect(player.damageCooldownRemaining).toBeCloseTo(0.15, 9);
    expect(rival.damageCooldownRemaining).toBeCloseTo(0.15, 9);
    expect(
      system.handleCollisions([collisionEvent({ impactSpeed: 500 })], [player, rival]),
    ).toEqual([]);
    expect(player.damage).toBeCloseTo(6.6, 9);

    system.tick(0.14);
    expect(player.damageCooldownRemaining).toBeCloseTo(0.01, 9);
    expect(
      system.handleCollisions([collisionEvent({ impactSpeed: 500 })], [player, rival]),
    ).toEqual([]);

    // Crossing the 0.35 s boundary allows damage again.
    system.tick(0.02);
    expect(player.damageCooldownRemaining).toBe(0);
    expect(rival.damageCooldownRemaining).toBe(0);
    const applied = system.handleCollisions(
      [collisionEvent({ impactSpeed: 500 })],
      [player, rival],
    );
    expectChanges(applied, [
      { vehicleId: 'player', damage: 31.6, state: 'minor', delta: 25 },
    ]);
    expect(player.damage).toBeCloseTo(31.6, 9);

    // Invalid tick deltas do not change cooldowns.
    const remaining = player.damageCooldownRemaining;
    expect(remaining).toBeCloseTo(0.35, 9);
    for (const dt of [0, -0.5, NaN, Infinity]) system.tick(dt);
    expect(player.damageCooldownRemaining).toBeCloseTo(0.35, 9);

    // Exactly 0.35 s of tick clears the cooldown.
    system.tick(0.35);
    expect(player.damageCooldownRemaining).toBe(0);
    const afterBoundary = system.handleCollisions(
      [collisionEvent({ impactSpeed: 60 })],
      [player],
    );
    expectChanges(afterBoundary, [
      { vehicleId: 'player', damage: 32.6, state: 'minor', delta: 1 },
    ]);
  });

  it('damages both cars in a car-car impact subject to each car’s own cooldown', () => {
    const ctx = createTestContext();
    const system = makeSystem(ctx);
    const player = makePlayer(ctx);
    const rival = makeAi(ctx);

    const first = system.handleCollisions(
      [
        collisionEvent({
          aId: 'player',
          bId: 'rival-voss',
          impactSpeed: 100,
          kind: 'car',
        }),
      ],
      [player, rival],
    );
    expectChanges(first, [
      { vehicleId: 'player', damage: 6.6, state: 'clean', delta: 6.6 },
      { vehicleId: 'rival-voss', damage: 6.6, state: 'clean', delta: 6.6 },
    ]);
    expect(player.damage).toBeCloseTo(6.6, 9);
    expect(rival.damage).toBeCloseTo(6.6, 9);

    system.tick(0.4);
    // Put only the rival on cooldown with a solo hit.
    const rivalHit = system.handleCollisions(
      [collisionEvent({ aId: 'rival-voss', impactSpeed: 60, kind: 'obstacle' })],
      [player, rival],
    );
    expectChanges(rivalHit, [
      { vehicleId: 'rival-voss', damage: 7.6, state: 'clean', delta: 1 },
    ]);
    system.tick(0.1);

    // Car-car impact now damages only the player; the rival is still cooling down.
    const mixed = system.handleCollisions(
      [
        collisionEvent({
          aId: 'player',
          bId: 'rival-voss',
          impactSpeed: 100,
          kind: 'car',
        }),
      ],
      [player, rival],
    );
    expectChanges(mixed, [
      { vehicleId: 'player', damage: 13.2, state: 'clean', delta: 6.6 },
    ]);
    expect(player.damage).toBeCloseTo(13.2, 9);
    expect(rival.damage).toBeCloseTo(7.6, 9);

    system.tick(0.4);
    const bothAgain = system.handleCollisions(
      [
        collisionEvent({
          aId: 'player',
          bId: 'rival-voss',
          impactSpeed: 60,
          kind: 'car',
        }),
      ],
      [player, rival],
    );
    expectChanges(bothAgain, [
      { vehicleId: 'player', damage: 14.2, state: 'clean', delta: 1 },
      { vehicleId: 'rival-voss', damage: 8.6, state: 'clean', delta: 1 },
    ]);

    // A self-impact event never double-damages the same car.
    system.tick(0.4);
    const selfHit = system.handleCollisions(
      [collisionEvent({ aId: 'player', bId: 'player', impactSpeed: 100, kind: 'car' })],
      [player, rival],
    );
    expectChanges(selfHit, [
      { vehicleId: 'player', damage: 20.8, state: 'clean', delta: 6.6 },
    ]);
  });

  it('accumulates damage up to the 100 cap and never exceeds it', () => {
    const ctx = createTestContext();
    const system = makeSystem(ctx);
    const player = makePlayer(ctx);
    const rival = makeAi(ctx);

    const expected = [
      { damage: 25, state: 'minor' },
      { damage: 50, state: 'heavy' },
      { damage: 75, state: 'critical' },
      { damage: 100, state: 'critical' },
    ];
    for (let i = 0; i < expected.length; i += 1) {
      const changes = system.handleCollisions(
        [collisionEvent({ impactSpeed: 500 })],
        [player],
      );
      expectChanges(changes, [
        {
          vehicleId: 'player',
          damage: expected[i].damage,
          state: expected[i].state,
          delta: 25,
        },
      ]);
      expect(player.damage).toBeCloseTo(expected[i].damage, 9);
      expect(player.damageState).toBe(expected[i].state);
      system.tick(0.4);
    }
    expect(damageEvents(ctx)).toHaveLength(4);

    // At the cap further collisions change nothing and emit nothing.
    const atCap = system.handleCollisions(
      [collisionEvent({ impactSpeed: 500 })],
      [player],
    );
    expect(atCap).toEqual([]);
    expect(player.damage).toBe(100);
    expect(player.damageState).toBe('critical');
    expect(damageEvents(ctx)).toHaveLength(4);

    // Fractional accumulation clamps the final delta to the cap.
    const rivalExpected = [20.6, 41.2, 61.8, 82.4];
    for (let i = 0; i < rivalExpected.length; i += 1) {
      system.handleCollisions(
        [collisionEvent({ aId: 'rival-voss', impactSpeed: 200 })],
        [rival],
      );
      expect(rival.damage).toBeCloseTo(rivalExpected[i], 9);
      system.tick(0.4);
    }
    const clamped = system.handleCollisions(
      [collisionEvent({ aId: 'rival-voss', impactSpeed: 200 })],
      [rival],
    );
    expectChanges(clamped, [
      { vehicleId: 'rival-voss', damage: 100, state: 'critical', delta: 17.6 },
    ]);
    expect(rival.damage).toBe(100);
    expect(rival.damageState).toBe('critical');
    system.tick(0.4);
    expect(
      system.handleCollisions([collisionEvent({ aId: 'rival-voss', impactSpeed: 500 })], [rival]),
    ).toEqual([]);
    expect(rival.damage).toBe(100);

    // A vehicle that enters the race with saved damage clamps from that value.
    const carried = makePlayer(ctx, { damage: 90 });
    carried.id = 'carried';
    const applied = system.handleCollisions(
      [collisionEvent({ aId: 'carried', impactSpeed: 200 })],
      [carried],
    );
    expectChanges(applied, [
      { vehicleId: 'carried', damage: 100, state: 'critical', delta: 10 },
    ]);
    expect(carried.damage).toBe(100);
    expect(carried.damageState).toBe('critical');
  });

  it('updates damage state from rounded thresholds during collisions', () => {
    const ctx = createTestContext();
    const system = makeSystem(ctx);
    const player = makePlayer(ctx, { damage: 24.4 });
    expect(player.damageState).toBe('clean');

    // 24.4 + 1 = 25.4 -> rounds to 25 -> minor.
    const minor = system.handleCollisions(
      [collisionEvent({ impactSpeed: 50 })],
      [player],
    );
    expectChanges(minor, [
      { vehicleId: 'player', damage: 25.4, state: 'minor', delta: 1 },
    ]);
    expect(player.damageState).toBe('minor');

    // 49.4 + 1 = 50.4 -> rounds to 50 -> heavy.
    const heavyCar = makePlayer(ctx, { damage: 49.4 });
    heavyCar.id = 'heavy';
    expect(heavyCar.damageState).toBe('minor');
    const heavy = system.handleCollisions(
      [collisionEvent({ aId: 'heavy', impactSpeed: 50 })],
      [heavyCar],
    );
    expectChanges(heavy, [
      { vehicleId: 'heavy', damage: 50.4, state: 'heavy', delta: 1 },
    ]);
    expect(heavyCar.damageState).toBe('heavy');

    // 74.4 + 1 = 75.4 -> rounds to 75 -> critical.
    const criticalCar = makePlayer(ctx, { damage: 74.4 });
    criticalCar.id = 'critical';
    expect(criticalCar.damageState).toBe('heavy');
    const critical = system.handleCollisions(
      [collisionEvent({ aId: 'critical', impactSpeed: 50 })],
      [criticalCar],
    );
    expectChanges(critical, [
      { vehicleId: 'critical', damage: 75.4, state: 'critical', delta: 1 },
    ]);
    expect(criticalCar.damageState).toBe('critical');

    // 24.49 + 1 = 25.49 -> rounds to 25 -> minor, state stays consistent.
    const edge = makePlayer(ctx, { damage: 24.49 });
    edge.id = 'edge';
    system.handleCollisions([collisionEvent({ aId: 'edge', impactSpeed: 50 })], [edge]);
    expect(edge.damage).toBeCloseTo(25.49, 9);
    expect(edge.damageState).toBe('minor');
    expect(edge.damageState).toBe(system.getStateForDamage(edge.damage));

    // 49.49 + 1 = 50.49 -> rounds to 50 -> heavy.
    const edgeHeavy = makePlayer(ctx, { damage: 49.49 });
    edgeHeavy.id = 'edge-heavy';
    system.handleCollisions(
      [collisionEvent({ aId: 'edge-heavy', impactSpeed: 50 })],
      [edgeHeavy],
    );
    expect(edgeHeavy.damage).toBeCloseTo(50.49, 9);
    expect(edgeHeavy.damageState).toBe('heavy');
  });

  it('applies capped speed, acceleration and handling penalties at 100 damage', () => {
    const ctx = createTestContext();
    const system = makeSystem(ctx);
    const base = config.vehicles['starter-gt'];
    const physics = config.gameplay.physics;

    const wrecked = makePlayer(ctx, { damage: 100 });
    const expectedMax = base.maxSpeed * (1 - 0.12);
    const expectedAccel = base.acceleration * (1 - 0.1);
    const expectedHandlingBase = base.handling * (1 - 0.12);
    expect(wrecked.effectiveStats.maxSpeed).toBeCloseTo(expectedMax, 9);
    expect(wrecked.effectiveStats.acceleration).toBeCloseTo(expectedAccel, 9);
    expect(wrecked.effectiveStats.handlingBase).toBeCloseTo(expectedHandlingBase, 9);
    expect(wrecked.effectiveStats.grip).toBeCloseTo(
      physics.gripBase * expectedHandlingBase,
      9,
    );
    expect(wrecked.effectiveStats.turnRate).toBeCloseTo(
      physics.turnRateBase * expectedHandlingBase,
      9,
    );
    expect(wrecked.effectiveStats.braking).toBeCloseTo(base.braking, 9);
    expect(wrecked.effectiveStats.nitroCapacity).toBeCloseTo(base.nitroCapacity, 9);
    expect(wrecked.damageState).toBe('critical');

    // Damage produced through collisions yields the same capped stats.
    const damagedInRace = makePlayer(ctx);
    for (let i = 0; i < 4; i += 1) {
      system.handleCollisions(
        [collisionEvent({ aId: 'player', impactSpeed: 500 })],
        [damagedInRace],
      );
      system.tick(0.4);
    }
    expect(damagedInRace.damage).toBe(100);
    expect(damagedInRace.effectiveStats.maxSpeed).toBeCloseTo(expectedMax, 9);
    expect(damagedInRace.effectiveStats.acceleration).toBeCloseTo(expectedAccel, 9);
    expect(damagedInRace.effectiveStats.handlingBase).toBeCloseTo(expectedHandlingBase, 9);
    expect(damagedInRace.effectiveStats.grip).toBeCloseTo(
      physics.gripBase * expectedHandlingBase,
      9,
    );
    expect(damagedInRace.effectiveStats.turnRate).toBeCloseTo(
      physics.turnRateBase * expectedHandlingBase,
      9,
    );
    // Penalties are capped: never worse than the 100-damage values.
    expect(damagedInRace.effectiveStats.maxSpeed).toBeGreaterThanOrEqual(expectedMax - 1e-9);
    expect(damagedInRace.effectiveStats.acceleration).toBeGreaterThanOrEqual(expectedAccel - 1e-9);

    // At 50 damage the penalties are exactly half.
    const half = makePlayer(ctx, { damage: 50 });
    expect(half.effectiveStats.maxSpeed).toBeCloseTo(base.maxSpeed * (1 - 0.06), 9);
    expect(half.effectiveStats.acceleration).toBeCloseTo(base.acceleration * (1 - 0.05), 9);
    expect(half.effectiveStats.handlingBase).toBeCloseTo(base.handling * (1 - 0.06), 9);
    expect(half.effectiveStats.grip).toBeCloseTo(
      physics.gripBase * base.handling * (1 - 0.06),
      9,
    );

    // Upgrades compose with the capped damage penalties; nitro capacity is unaffected by damage.
    const upgraded = makePlayer(ctx, {
      damage: 100,
      upgrades: { engine: 4, tires: 2, handling: 3, nitro: 4, boost: 2 },
    });
    const expectedUpgraded = computeEffectiveStats(
      base,
      { engine: 4, tires: 2, handling: 3, brakes: 0, nitro: 4, boost: 2 },
      100,
      config,
    );
    expect(upgraded.effectiveStats.maxSpeed).toBeCloseTo(expectedUpgraded.maxSpeed, 9);
    expect(upgraded.effectiveStats.acceleration).toBeCloseTo(expectedUpgraded.acceleration, 9);
    expect(upgraded.effectiveStats.grip).toBeCloseTo(expectedUpgraded.grip, 9);
    expect(upgraded.effectiveStats.turnRate).toBeCloseTo(expectedUpgraded.turnRate, 9);
    expect(upgraded.effectiveStats.nitroCapacity).toBeCloseTo(160, 9);
    expect(upgraded.effectiveStats.nitroPower).toBeCloseTo(1.1, 9);
  });

  it('never immobilizes a vehicle, even at 100 damage', () => {
    const ctx = createTestContext();
    const system = makeSystem(ctx);
    const player = makePlayer(ctx);
    for (let i = 0; i < 4; i += 1) {
      system.handleCollisions(
        [collisionEvent({ impactSpeed: 500 })],
        [player],
      );
      system.tick(0.4);
    }
    expect(player.damage).toBe(100);

    const stats = player.effectiveStats;
    expect(stats.maxSpeed).toBeGreaterThan(0);
    expect(stats.acceleration).toBeGreaterThan(0);
    expect(stats.turnRate).toBeGreaterThan(0);
    expect(stats.grip).toBeGreaterThan(0);
    expect(stats.braking).toBeGreaterThan(0);

    // Throttle still accelerates the wrecked car and moves it.
    const startX = player.x;
    const startY = player.y;
    player.controls = { throttle: 1, brake: 0, steer: 0, nitro: false };
    for (let i = 0; i < 120; i += 1) stepVehicle(player, 1 / 120, config.gameplay.physics);
    expect(player.speed).toBeGreaterThan(0);
    expect(Math.hypot(player.x - startX, player.y - startY)).toBeGreaterThan(0);
    expect(player.vLong).toBeGreaterThan(0);

    // It reaches a reduced but substantial top speed, capped by effective stats.
    for (let i = 0; i < 1200; i += 1) stepVehicle(player, 1 / 120, config.gameplay.physics);
    expect(player.vLong).toBeGreaterThan(stats.maxSpeed * 0.8);
    expect(player.vLong).toBeLessThanOrEqual(stats.maxSpeed + 1e-6);
    expect(player.vLong).toBeLessThan(config.vehicles['starter-gt'].maxSpeed);

    // Steering still rotates the car.
    const angleBefore = player.angle;
    player.controls = { throttle: 0.5, brake: 0, steer: 1, nitro: false };
    for (let i = 0; i < 30; i += 1) stepVehicle(player, 1 / 120, config.gameplay.physics);
    expect(player.angle).toBeGreaterThan(angleBefore);

    // Braking still slows the car and engages reverse.
    player.controls = { throttle: 0, brake: 1, steer: 0, nitro: false };
    for (let i = 0; i < 600; i += 1) stepVehicle(player, 1 / 120, config.gameplay.physics);
    expect(player.vLong).toBeLessThan(0);
  });

  it('emits damage:changed only for real damage changes and works without an event bus', () => {
    const ctx = createTestContext();
    const system = makeSystem(ctx);
    const player = makePlayer(ctx);
    const rival = makeAi(ctx);

    // Two events for the same car in one call: only the first applies (cooldown).
    const changes = system.handleCollisions(
      [
        collisionEvent({ impactSpeed: 100 }),
        collisionEvent({ impactSpeed: 500 }),
      ],
      [player, rival],
    );
    expectChanges(changes, [
      { vehicleId: 'player', damage: 6.6, state: 'clean', delta: 6.6 },
    ]);
    expectChanges(damageEvents(ctx), [
      { vehicleId: 'player', damage: 6.6, state: 'clean', delta: 6.6 },
    ]);
    expect(Object.keys(damageEvents(ctx)[0]).sort()).toEqual([
      'damage',
      'delta',
      'state',
      'vehicleId',
    ]);

    // A system without an EventBus still updates state and returns changes.
    const silent = new DamageSystem({ config: ctx.cfg });
    const solo = makePlayer(ctx);
    const result = silent.handleCollisions(
      [collisionEvent({ impactSpeed: 80 })],
      [solo],
    );
    expectChanges(result, [
      { vehicleId: 'player', damage: 3.8, state: 'clean', delta: 3.8 },
    ]);
    expect(solo.damage).toBeCloseTo(3.8, 9);
    expect(solo.damageState).toBe('clean');
    expect(solo.damageCooldownRemaining).toBeCloseTo(0.35, 9);
    silent.tick(0.2);
    expect(solo.damageCooldownRemaining).toBeCloseTo(0.15, 9);
  });

  it('carries runtime damage in from saved damage and only increases through collisions', () => {
    const ctx = createTestContext();
    const system = makeSystem(ctx);
    const base = config.vehicles['starter-gt'];
    const player = makePlayer(ctx, { damage: 40 });

    expect(player.damage).toBeCloseTo(40, 9);
    expect(player.damageState).toBe('minor');
    expect(player.effectiveStats.maxSpeed).toBeCloseTo(base.maxSpeed * (1 - 0.12 * 0.4), 9);

    // First collision adds on top of the carried damage.
    const first = system.handleCollisions(
      [collisionEvent({ impactSpeed: 100 })],
      [player],
    );
    expectChanges(first, [
      { vehicleId: 'player', damage: 46.6, state: 'minor', delta: 6.6 },
    ]);
    expect(player.damage).toBeCloseTo(46.6, 9);
    const expected = computeEffectiveStats(base, ZERO_UPGRADES, 46.6, config);
    expect(player.effectiveStats.maxSpeed).toBeCloseTo(expected.maxSpeed, 9);
    expect(player.effectiveStats.acceleration).toBeCloseTo(expected.acceleration, 9);

    // Ticking alone never reduces damage.
    system.tick(10);
    expect(player.damage).toBeCloseTo(46.6, 9);
    expect(player.damageState).toBe('minor');
  });
});
