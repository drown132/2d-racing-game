import { describe, it, expect } from 'vitest';
import config from '../../src/config/index.js';
import { EventBus } from '../../src/core/EventBus.js';
import { EffectsSystem } from '../../src/systems/EffectsSystem.js';

const DT = 1 / 60;

function makeCar(overrides = {}) {
  return {
    id: 'player',
    isPlayer: true,
    isAI: false,
    x: 100,
    y: 100,
    angle: 0,
    vx: 120,
    vy: 0,
    damage: 0,
    nitro: { active: false, energy: 100 },
    ...overrides,
  };
}

function makeRaceState(vehicles, status = 'racing') {
  return { status, vehicles };
}

function fakeContext() {
  const calls = [];
  return {
    calls,
    save() {},
    restore() {},
    beginPath() {},
    arc(x, y, r) {
      calls.push(['arc', x, y, r]);
    },
    fill() {
      calls.push(['fill', this.fillStyle]);
    },
    set fillStyle(value) {
      this._fillStyle = value;
    },
    get fillStyle() {
      return this._fillStyle;
    },
    set globalAlpha(value) {
      this._globalAlpha = value;
    },
    get globalAlpha() {
      return this._globalAlpha;
    },
  };
}

describe('EffectsSystem', () => {
  it('spawns collision sparks from collision batches and never exceeds the particle cap', () => {
    const bus = new EventBus();
    const effects = new EffectsSystem({ config, eventBus: bus });
    const events = Array.from({ length: 40 }, (_, i) => ({
      x: 10 + i,
      y: 20,
      impactSpeed: 120,
      normalX: 1,
      normalY: 0,
    }));
    bus.emit('collision', { events });
    expect(effects.getParticleCount()).toBe(Math.min(40 * config.gameplay.effects.collisionParticleCount, config.gameplay.effects.maxParticles));
    expect(effects.getParticleCount()).toBeLessThanOrEqual(config.gameplay.effects.maxParticles);

    const ctx = fakeContext();
    effects.render(ctx);
    expect(ctx.calls.filter(([kind]) => kind === 'arc').length).toBe(effects.getParticleCount());

    // Particles age and expire while racing.
    for (let i = 0; i < 120; i += 1) {
      effects.update(DT, makeRaceState([makeCar()]));
    }
    expect(effects.getParticleCount()).toBe(0);
  });

  it('emits nitro trail particles only while boosting and stops on nitro:stop', () => {
    const bus = new EventBus();
    const effects = new EffectsSystem({ config, eventBus: bus });
    const car = makeCar({ nitro: { active: false, energy: 100 } });

    // Not boosting: no particles even if nitro energy exists.
    effects.update(DT, makeRaceState([car]));
    expect(effects.getParticleCount()).toBe(0);

    bus.emit('nitro:start', { vehicleId: 'player' });
    car.nitro.active = true;
    for (let i = 0; i < 30; i += 1) effects.update(DT, makeRaceState([car]));
    const trailCount = effects.getParticleCount();
    expect(trailCount).toBeGreaterThan(0);
    expect(trailCount).toBeLessThanOrEqual(config.gameplay.effects.maxParticles);

    bus.emit('nitro:stop', { vehicleId: 'player' });
    car.nitro.active = false;
    for (let i = 0; i < 120; i += 1) effects.update(DT, makeRaceState([car]));
    expect(effects.getParticleCount()).toBe(0);
  });

  it('emits damage smoke only at heavy or critical damage and freezes while paused', () => {
    const bus = new EventBus();
    const effects = new EffectsSystem({ config, eventBus: bus });
    const minorCar = makeCar({ damage: 30 });
    for (let i = 0; i < 60; i += 1) effects.update(DT, makeRaceState([minorCar]));
    expect(effects.getParticleCount()).toBe(0);

    const heavyCar = makeCar({ damage: 60 });
    for (let i = 0; i < 60; i += 1) effects.update(DT, makeRaceState([heavyCar]));
    const heavyCount = effects.getParticleCount();
    expect(heavyCount).toBeGreaterThan(0);

    // Paused: particles neither spawn nor move/expire.
    effects.update(0.5, makeRaceState([heavyCar], 'paused'));
    expect(effects.getParticleCount()).toBe(heavyCount);

    // Finished: frozen as well.
    effects.update(0.5, makeRaceState([heavyCar], 'finished'));
    expect(effects.getParticleCount()).toBe(heavyCount);

    // Countdown clears particles for a clean grid.
    effects.update(DT, makeRaceState([heavyCar], 'countdown'));
    expect(effects.getParticleCount()).toBe(0);
  });

  it('resets on race lifecycle events and unsubscribes on dispose', () => {
    const bus = new EventBus();
    const effects = new EffectsSystem({ config, eventBus: bus });
    bus.emit('collision', {
      events: [{ x: 5, y: 5, impactSpeed: 100, normalX: 0, normalY: 1 }],
    });
    expect(effects.getParticleCount()).toBeGreaterThan(0);
    bus.emit('race:started', { raceId: 'r1' });
    expect(effects.getParticleCount()).toBe(0);

    bus.emit('collision', {
      events: [{ x: 5, y: 5, impactSpeed: 100, normalX: 0, normalY: 1 }],
    });
    bus.emit('race:aborted', { raceId: 'r1' });
    expect(effects.getParticleCount()).toBe(0);

    bus.emit('collision', {
      events: [{ x: 5, y: 5, impactSpeed: 100, normalX: 0, normalY: 1 }],
    });
    bus.emit('race:finished', { result: {} });
    expect(effects.getParticleCount()).toBe(0);

    effects.dispose();
    bus.emit('collision', {
      events: [{ x: 5, y: 5, impactSpeed: 100, normalX: 0, normalY: 1 }],
    });
    expect(effects.getParticleCount()).toBe(0);
  });
});
