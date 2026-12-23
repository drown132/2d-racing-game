import { describe, it, expect } from 'vitest';
import config from '../../src/config/index.js';
import { createTestContext } from '../helpers/testContext.js';
import { NitroSystem } from '../../src/systems/NitroSystem.js';
import { PlayerCar } from '../../src/entities/PlayerCar.js';
import { AICar } from '../../src/entities/AICar.js';

const DT = config.gameplay.fixedStep;
const NITRO = config.gameplay.nitro;

function levels(overrides = {}) {
  return {
    engine: 0,
    tires: 0,
    handling: 0,
    brakes: 0,
    nitro: 0,
    boost: 0,
    ...overrides,
  };
}

function makePlayer(ctx, { vehicleId = 'starter-gt', upgrades = {}, damage = 0 } = {}) {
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
  return new NitroSystem({ config: ctx.cfg, eventBus: ctx.eventBus });
}

function nitroEvents(ctx) {
  return ctx.events
    .filter((entry) => entry.event.startsWith('nitro:'))
    .map((entry) => ({ event: entry.event, payload: entry.payload }));
}

describe('NitroSystem', () => {
  it('resetVehicle initializes the player meter full and AI cars empty with base multipliers', () => {
    const ctx = createTestContext();
    const system = makeSystem(ctx);
    const player = makePlayer(ctx);
    const ai = makeAi(ctx);

    system.resetVehicle(player);
    system.resetVehicle(ai);

    expect(player.nitro.capacity).toBeCloseTo(100, 9);
    expect(player.nitro.energy).toBeCloseTo(100, 9);
    expect(player.nitro.active).toBe(false);
    expect(player.nitro.rechargeDelayRemaining).toBe(0);
    expect(player.nitro.accelMultiplier).toBeCloseTo(1.9, 9);
    expect(player.nitro.maxSpeedMultiplier).toBeCloseTo(1.18, 9);

    expect(ai.nitro.energy).toBe(0);
    expect(ai.nitro.active).toBe(false);
    expect(ai.nitro.rechargeDelayRemaining).toBe(0);

    expect(nitroEvents(ctx)).toEqual([]);
  });

  it('activates only while Space is held during racing, drains at 28/s and emits nitro:start once', () => {
    const ctx = createTestContext();
    const system = makeSystem(ctx);
    const player = makePlayer(ctx);
    system.resetVehicle(player);

    // Space not held: no boost, no drain, no events.
    system.update([player], 'racing', 0.1);
    expect(player.nitro.active).toBe(false);
    expect(player.nitro.energy).toBeCloseTo(100, 9);
    expect(nitroEvents(ctx)).toEqual([]);

    // Hold Space: starts boosting and drains 28/s.
    player.controls.nitro = true;
    system.update([player], 'racing', 0.1);
    expect(player.nitro.active).toBe(true);
    expect(player.nitro.energy).toBeCloseTo(97.2, 9);
    expect(player.nitro.rechargeDelayRemaining).toBe(0);
    expect(nitroEvents(ctx)).toEqual([
      { event: 'nitro:start', payload: { vehicleId: 'player' } },
    ]);

    system.update([player], 'racing', 0.1);
    expect(player.nitro.active).toBe(true);
    expect(player.nitro.energy).toBeCloseTo(94.4, 9);
    expect(nitroEvents(ctx)).toHaveLength(1);

    const meter = system.getMeterSnapshot(player);
    expect(meter).toMatchObject({
      energy: expect.closeTo(94.4, 9),
      capacity: 100,
      active: true,
      empty: false,
      canActivate: true,
    });
    expect(meter.ratio).toBeCloseTo(0.944, 9);
    expect(meter.rechargeDelayRemaining).toBe(0);
  });

  it('stops on release, waits 0.75 s before recharging at 10/s and clamps at capacity', () => {
    const ctx = createTestContext();
    const system = makeSystem(ctx);
    const player = makePlayer(ctx);
    system.resetVehicle(player);

    player.controls.nitro = true;
    system.update([player], 'racing', 0.1);
    expect(player.nitro.energy).toBeCloseTo(97.2, 9);

    // Release: stop event, no recharge during the delay, delay starts at 0.75.
    player.controls.nitro = false;
    system.update([player], 'racing', 0.1);
    expect(player.nitro.active).toBe(false);
    expect(player.nitro.energy).toBeCloseTo(97.2, 9);
    expect(player.nitro.rechargeDelayRemaining).toBeCloseTo(0.75, 9);
    expect(nitroEvents(ctx)).toEqual([
      { event: 'nitro:start', payload: { vehicleId: 'player' } },
      { event: 'nitro:stop', payload: { vehicleId: 'player' } },
    ]);

    system.update([player], 'racing', 0.5);
    expect(player.nitro.energy).toBeCloseTo(97.2, 9);
    expect(player.nitro.rechargeDelayRemaining).toBeCloseTo(0.25, 9);

    system.update([player], 'racing', 0.2);
    expect(player.nitro.energy).toBeCloseTo(97.2, 9);
    expect(player.nitro.rechargeDelayRemaining).toBeCloseTo(0.05, 9);

    // Reaches the end of the delay exactly: still no recharge in this step.
    system.update([player], 'racing', 0.05);
    expect(player.nitro.rechargeDelayRemaining).toBeCloseTo(0, 9);
    expect(player.nitro.energy).toBeCloseTo(97.2, 9);

    // Now recharges at 10/s.
    system.update([player], 'racing', 0.1);
    expect(player.nitro.energy).toBeCloseTo(98.2, 9);
    expect(player.nitro.rechargeDelayRemaining).toBe(0);

    // Recharges up to capacity and never above it.
    system.update([player], 'racing', 100);
    expect(player.nitro.energy).toBeCloseTo(100, 9);
    expect(player.nitro.capacity).toBeCloseTo(100, 9);
    expect(nitroEvents(ctx)).toHaveLength(2);
  });

  it('carries leftover time after the recharge delay into recharge', () => {
    const ctx = createTestContext();
    const system = makeSystem(ctx);
    const player = makePlayer(ctx);
    system.resetVehicle(player);

    player.controls.nitro = true;
    system.update([player], 'racing', 0.1);
    player.controls.nitro = false;
    system.update([player], 'racing', 0.1);
    expect(player.nitro.energy).toBeCloseTo(97.2, 9);
    expect(player.nitro.rechargeDelayRemaining).toBeCloseTo(0.75, 9);

    // 0.8 s after stopping: 0.75 s delay + 0.05 s of recharge at 10/s.
    system.update([player], 'racing', 0.8);
    expect(player.nitro.rechargeDelayRemaining).toBe(0);
    expect(player.nitro.energy).toBeCloseTo(97.7, 9);
  });

  it('refuses to boost on an empty meter, emits stop then empty, and latches until Space is released', () => {
    const ctx = createTestContext();
    const system = makeSystem(ctx);
    const player = makePlayer(ctx);
    system.resetVehicle(player);
    player.controls.nitro = true;

    // Drain to empty with fixed steps: 100 / 28 = 3.5714 s.
    let steps = 0;
    while (player.nitro.energy > 0 && steps < 1000) {
      system.update([player], 'racing', DT);
      steps += 1;
    }
    expect(steps).toBeLessThan(1000);
    expect(player.nitro.energy).toBe(0);
    expect(player.nitro.active).toBe(false);
    expect(player.nitro.rechargeDelayRemaining).toBeCloseTo(NITRO.rechargeDelay, 9);

    const events = nitroEvents(ctx);
    expect(events.map((entry) => entry.event)).toEqual([
      'nitro:start',
      'nitro:stop',
      'nitro:empty',
    ]);
    for (const entry of events) {
      expect(entry.payload).toEqual({ vehicleId: 'player' });
    }
    expect(system.canActivate(player)).toBe(false);

    // Space still held while empty: no effect.
    system.update([player], 'racing', 0.5);
    expect(player.nitro.energy).toBe(0);
    expect(player.nitro.active).toBe(false);
    expect(player.nitro.rechargeDelayRemaining).toBeCloseTo(0.25, 9);
    expect(nitroEvents(ctx)).toHaveLength(3);

    // Delay expires, then the meter refills while Space stays held, but the
    // empty latch prevents an automatic re-activation.
    system.update([player], 'racing', 0.25);
    expect(player.nitro.rechargeDelayRemaining).toBeCloseTo(0, 9);
    system.update([player], 'racing', 1.0);
    expect(player.nitro.energy).toBeCloseTo(10, 9);
    expect(player.nitro.active).toBe(false);
    expect(system.canActivate(player)).toBe(false);
    expect(nitroEvents(ctx)).toHaveLength(3);

    // Releasing Space clears the latch; pressing again boosts.
    player.controls.nitro = false;
    system.update([player], 'racing', DT);
    expect(player.nitro.active).toBe(false);
    expect(system.canActivate(player)).toBe(false);

    player.controls.nitro = true;
    expect(system.canActivate(player)).toBe(true);
    const energyBefore = player.nitro.energy;
    system.update([player], 'racing', DT);
    expect(player.nitro.active).toBe(true);
    expect(player.nitro.energy).toBeCloseTo(energyBefore - NITRO.drainRate * DT, 9);
    expect(nitroEvents(ctx).filter((entry) => entry.event === 'nitro:start')).toHaveLength(2);
  });

  it('refuses activation when energy is zero even after releasing Space', () => {
    const ctx = createTestContext();
    const system = makeSystem(ctx);
    const player = makePlayer(ctx);
    system.resetVehicle(player);
    player.nitro.energy = 0;
    player.nitro.rechargeDelayRemaining = NITRO.rechargeDelay;
    player.controls.nitro = true;

    expect(system.canActivate(player)).toBe(false);
    system.update([player], 'racing', 0.1);
    expect(player.nitro.active).toBe(false);
    expect(player.nitro.energy).toBe(0);
    expect(nitroEvents(ctx)).toEqual([]);

    player.controls.nitro = false;
    system.update([player], 'racing', 0.1);
    player.controls.nitro = true;
    expect(system.canActivate(player)).toBe(false);
    system.update([player], 'racing', 0.1);
    expect(player.nitro.active).toBe(false);
    expect(nitroEvents(ctx)).toEqual([]);
  });

  it('freezes completely during countdown, pause and other non-racing statuses', () => {
    const ctx = createTestContext();
    const system = makeSystem(ctx);
    const player = makePlayer(ctx);
    system.resetVehicle(player);

    // Space held during countdown does nothing.
    player.controls.nitro = true;
    for (const status of ['countdown', 'paused', 'finished', 'idle']) {
      system.update([player], status, 0.5);
      expect(player.nitro.energy).toBeCloseTo(100, 9);
      expect(player.nitro.active).toBe(false);
      expect(player.nitro.rechargeDelayRemaining).toBe(0);
    }
    expect(nitroEvents(ctx)).toEqual([]);

    // Racing starts the boost.
    system.update([player], 'racing', 0.2);
    expect(player.nitro.active).toBe(true);
    expect(player.nitro.energy).toBeCloseTo(94.4, 9);
    expect(nitroEvents(ctx)).toHaveLength(1);

    // Freeze mid-boost: active state, energy and delay stay untouched.
    for (const status of ['countdown', 'paused', 'finished', 'idle']) {
      system.update([player], status, 1.0);
      expect(player.nitro.active).toBe(true);
      expect(player.nitro.energy).toBeCloseTo(94.4, 9);
      expect(player.nitro.rechargeDelayRemaining).toBe(0);
    }
    expect(nitroEvents(ctx)).toHaveLength(1);

    // Resuming racing continues draining from the frozen value.
    system.update([player], 'racing', 0.1);
    expect(player.nitro.active).toBe(true);
    expect(player.nitro.energy).toBeCloseTo(91.6, 9);

    // Freeze during recharge delay: delay and energy do not move.
    player.controls.nitro = false;
    system.update([player], 'racing', 0.05);
    expect(player.nitro.active).toBe(false);
    expect(player.nitro.rechargeDelayRemaining).toBeCloseTo(0.75, 9);
    const energyAtStop = player.nitro.energy;
    system.update([player], 'paused', 2.0);
    system.update([player], 'countdown', 2.0);
    expect(player.nitro.energy).toBeCloseTo(energyAtStop, 9);
    expect(player.nitro.rechargeDelayRemaining).toBeCloseTo(0.75, 9);
    expect(nitroEvents(ctx)).toHaveLength(2);

    // Resuming racing resumes the delay countdown.
    system.update([player], 'racing', 0.25);
    expect(player.nitro.rechargeDelayRemaining).toBeCloseTo(0.5, 9);
    expect(player.nitro.energy).toBeCloseTo(energyAtStop, 9);
  });

  it('scales energy capacity with the nitro upgrade only', () => {
    for (let level = 1; level <= 4; level += 1) {
      const ctx = createTestContext();
      const system = makeSystem(ctx);
      const player = makePlayer(ctx, { upgrades: { nitro: level } });
      const expectedCapacity = 100 * (1 + NITRO.upgradeCapacityPerLevel * level);

      system.resetVehicle(player);
      expect(player.nitro.capacity).toBeCloseTo(expectedCapacity, 9);
      expect(player.nitro.energy).toBeCloseTo(expectedCapacity, 9);
      // Nitro capacity does not change boost power.
      expect(player.nitro.accelMultiplier).toBeCloseTo(1.9, 9);
      expect(player.nitro.maxSpeedMultiplier).toBeCloseTo(1.18, 9);
      expect(system.getMeterSnapshot(player).capacity).toBeCloseTo(expectedCapacity, 9);
    }

    // Level 1: one second of boost drains 28 energy from 115.
    {
      const ctx = createTestContext();
      const system = makeSystem(ctx);
      const player = makePlayer(ctx, { upgrades: { nitro: 1 } });
      system.resetVehicle(player);
      player.controls.nitro = true;
      for (let i = 0; i < 10; i += 1) system.update([player], 'racing', 0.1);
      expect(player.nitro.energy).toBeCloseTo(115 - 28, 9);
    }

    // Level 4: full boost lasts capacity / drainRate = 160 / 28 s.
    {
      const ctx = createTestContext();
      const system = makeSystem(ctx);
      const player = makePlayer(ctx, { upgrades: { nitro: 4 } });
      system.resetVehicle(player);
      expect(player.nitro.capacity).toBeCloseTo(160, 9);
      player.controls.nitro = true;
      let activeTime = 0;
      for (let i = 0; i < 2000 && player.nitro.energy > 0; i += 1) {
        system.update([player], 'racing', DT);
        activeTime += DT;
      }
      expect(player.nitro.energy).toBe(0);
      expect(player.nitro.active).toBe(false);
      expect(activeTime).toBeCloseTo(160 / 28, 2);
    }

    // Boost upgrade alone does not change capacity.
    {
      const ctx = createTestContext();
      const system = makeSystem(ctx);
      const player = makePlayer(ctx, { upgrades: { boost: 4 } });
      system.resetVehicle(player);
      expect(player.nitro.capacity).toBeCloseTo(100, 9);
      expect(player.nitro.energy).toBeCloseTo(100, 9);
    }
  });

  it('scales boost power with the boost upgrade only, on both multipliers', () => {
    const cases = [
      { boost: 1, accel: 1 + 0.9 * 1.05, maxSpeed: 1 + 0.18 * 1.05 },
      { boost: 2, accel: 1 + 0.9 * 1.1, maxSpeed: 1 + 0.18 * 1.1 },
      { boost: 3, accel: 1 + 0.9 * 1.15, maxSpeed: 1 + 0.18 * 1.15 },
      { boost: 4, accel: 1 + 0.9 * 1.2, maxSpeed: 1 + 0.18 * 1.2 },
    ];
    for (const entry of cases) {
      const ctx = createTestContext();
      const system = makeSystem(ctx);
      const player = makePlayer(ctx, { upgrades: { boost: entry.boost } });
      system.resetVehicle(player);
      expect(player.nitro.accelMultiplier).toBeCloseTo(entry.accel, 9);
      expect(player.nitro.maxSpeedMultiplier).toBeCloseTo(entry.maxSpeed, 9);
      // Boost power does not change capacity.
      expect(player.nitro.capacity).toBeCloseTo(100, 9);
      expect(player.nitro.energy).toBeCloseTo(100, 9);
    }

    // Nitro upgrade alone does not change boost power.
    {
      const ctx = createTestContext();
      const system = makeSystem(ctx);
      const player = makePlayer(ctx, { upgrades: { nitro: 4 } });
      system.resetVehicle(player);
      expect(player.nitro.accelMultiplier).toBeCloseTo(1.9, 9);
      expect(player.nitro.maxSpeedMultiplier).toBeCloseTo(1.18, 9);
    }

    // Both upgrades combine independently.
    {
      const ctx = createTestContext();
      const system = makeSystem(ctx);
      const player = makePlayer(ctx, { upgrades: { nitro: 2, boost: 3 } });
      system.resetVehicle(player);
      expect(player.nitro.capacity).toBeCloseTo(130, 9);
      expect(player.nitro.accelMultiplier).toBeCloseTo(1 + 0.9 * 1.15, 9);
      expect(player.nitro.maxSpeedMultiplier).toBeCloseTo(1 + 0.18 * 1.15, 9);
    }
  });

  it('never lets AI cars boost and emits events only for the player', () => {
    const ctx = createTestContext();
    const system = makeSystem(ctx);
    const player = makePlayer(ctx);
    const ai = makeAi(ctx);
    system.resetVehicle(player);
    system.resetVehicle(ai);

    ai.controls.nitro = true;
    expect(system.canActivate(ai)).toBe(false);
    system.update([ai], 'racing', 1.0);
    expect(ai.nitro.active).toBe(false);
    expect(ai.nitro.energy).toBe(0);
    expect(nitroEvents(ctx)).toEqual([]);

    // Even if an AI meter were non-zero, it never activates, drains or recharges.
    ai.nitro.energy = 80;
    expect(system.canActivate(ai)).toBe(false);
    system.update([ai], 'racing', 0.5);
    expect(ai.nitro.active).toBe(false);
    expect(ai.nitro.energy).toBe(80);
    expect(nitroEvents(ctx)).toEqual([]);

    // Mixed grid: only the player boosts and emits events.
    player.controls.nitro = true;
    system.update([ai, player], 'racing', 0.1);
    expect(player.nitro.active).toBe(true);
    expect(player.nitro.energy).toBeCloseTo(97.2, 9);
    expect(ai.nitro.active).toBe(false);
    expect(ai.nitro.energy).toBe(80);
    expect(nitroEvents(ctx)).toEqual([
      { event: 'nitro:start', payload: { vehicleId: 'player' } },
    ]);

    const aiMeter = system.getMeterSnapshot(ai);
    expect(aiMeter.active).toBe(false);
    expect(aiMeter.canActivate).toBe(false);
    expect(aiMeter.energy).toBe(80);
  });

  it('ignores invalid dt, clamps energy into [0, capacity] and handles empty vehicle lists', () => {
    const ctx = createTestContext();
    const system = makeSystem(ctx);
    const player = makePlayer(ctx);
    system.resetVehicle(player);
    player.controls.nitro = true;

    for (const dt of [0, -0.1, NaN, Infinity]) {
      system.update([player], 'racing', dt);
      expect(player.nitro.active).toBe(false);
      expect(player.nitro.energy).toBeCloseTo(100, 9);
    }
    expect(nitroEvents(ctx)).toEqual([]);
    expect(() => system.update([], 'racing', 0.1)).not.toThrow();
    expect(() => system.update(null, 'racing', 0.1)).not.toThrow();

    // Energy above capacity is clamped down.
    player.controls.nitro = false;
    player.nitro.energy = 250;
    system.update([player], 'racing', 0.1);
    expect(player.nitro.energy).toBeCloseTo(100, 9);

    // Energy below zero is clamped to zero before any recharge.
    player.nitro.energy = -5;
    system.update([player], 'racing', 0.1);
    expect(player.nitro.energy).toBeCloseTo(1, 9);
    expect(player.nitro.active).toBe(false);

    player.nitro.energy = 0.5;
    player.controls.nitro = true;
    system.update([player], 'racing', 0.1);
    expect(player.nitro.energy).toBe(0);
    expect(player.nitro.active).toBe(false);
    expect(player.nitro.rechargeDelayRemaining).toBeCloseTo(0.75, 9);
    expect(nitroEvents(ctx).map((entry) => entry.event)).toEqual([
      'nitro:start',
      'nitro:stop',
      'nitro:empty',
    ]);

    const meter = system.getMeterSnapshot(player);
    expect(meter.energy).toBe(0);
    expect(meter.ratio).toBe(0);
    expect(meter.empty).toBe(true);
    expect(meter.active).toBe(false);
  });
});
