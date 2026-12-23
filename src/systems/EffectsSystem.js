// Lightweight event-driven visual effects (contracts/module-contracts.md §2,
// research.md R-04/R-13/R-14): pooled, hard-capped particles for nitro trails,
// collision sparks and heavy/critical damage smoke. Listens to EventBus events
// and renders in Renderer layer 8 (world space). Purely cosmetic; never
// mutates race state.

import defaultConfig from '../config/index.js';

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function makeRng(seed = 0x5eed1234) {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export class EffectsSystem {
  constructor({ config: cfg = defaultConfig, eventBus = null, rng = null } = {}) {
    this.config = cfg;
    this.eventBus = eventBus;
    const effects = cfg.gameplay.effects || {};
    this.maxParticles = Math.max(1, Math.floor(effects.maxParticles || 150));
    this.nitroParticleRate = Math.max(0, effects.nitroParticleRate ?? 60);
    this.collisionParticleCount = Math.max(0, Math.floor(effects.collisionParticleCount ?? 10));
    this._rng = typeof rng === 'function' ? rng : makeRng();

    this._particles = [];
    this._pool = [];
    this._boosting = new Set();
    this._nitroAccumulators = new Map();
    this._smokeAccumulators = new Map();
    this._unsubscribers = [];
    this._active = true;

    if (eventBus && typeof eventBus.on === 'function') {
      const on = (name, handler) => {
        const off = eventBus.on(name, handler);
        if (typeof off === 'function') this._unsubscribers.push(off);
      };
      on('race:started', () => this.reset());
      on('race:aborted', () => this.reset());
      on('race:finished', () => this.reset());
      on('nitro:start', (payload) => {
        if (payload && payload.vehicleId) this._boosting.add(payload.vehicleId);
      });
      on('nitro:stop', (payload) => this._stopBoost(payload && payload.vehicleId));
      on('nitro:empty', (payload) => this._stopBoost(payload && payload.vehicleId));
      on('collision', (payload) => this._spawnCollision(payload && payload.events));
    }
  }

  _stopBoost(vehicleId) {
    if (!vehicleId) return;
    this._boosting.delete(vehicleId);
    this._nitroAccumulators.delete(vehicleId);
  }

  _acquire() {
    if (this._pool.length > 0) return this._pool.pop();
    return {};
  }

  // Positional arguments keep particle spawning free of temporary object
  // literals in the per-frame hot path.
  _spawn(kind, x, y, vx, vy, life, size, growth, drag, colour, alpha) {
    const particles = this._particles;
    let particle;
    if (particles.length >= this.maxParticles) {
      // Recycle the particle closest to expiring in place so the hard cap is
      // never exceeded.
      let oldest = particles[0];
      let oldestLife = oldest.life / oldest.maxLife;
      for (let i = 1; i < particles.length; i += 1) {
        const candidate = particles[i];
        const ratio = candidate.life / candidate.maxLife;
        if (ratio < oldestLife) {
          oldestLife = ratio;
          oldest = candidate;
        }
      }
      particle = oldest;
    } else {
      particle = this._acquire();
      particles.push(particle);
    }
    particle.kind = kind;
    particle.x = x;
    particle.y = y;
    particle.vx = vx;
    particle.vy = vy;
    particle.life = life;
    particle.maxLife = life;
    particle.size = size;
    particle.growth = growth;
    particle.drag = drag;
    particle.colour = colour;
    particle.alpha = alpha;
    return particle;
  }

  _clearParticles() {
    while (this._particles.length > 0) {
      this._pool.push(this._particles.pop());
    }
  }

  reset() {
    this._clearParticles();
    this._boosting.clear();
    this._nitroAccumulators.clear();
    this._smokeAccumulators.clear();
  }

  _spawnCollision(events) {
    if (!Array.isArray(events) || events.length === 0) return;
    const count = this.collisionParticleCount;
    if (count <= 0) return;
    for (const event of events) {
      if (!event || !Number.isFinite(event.x) || !Number.isFinite(event.y)) continue;
      const normalX = Number.isFinite(event.normalX) ? event.normalX : 0;
      const normalY = Number.isFinite(event.normalY) ? event.normalY : 0;
      const speed = clamp(Number(event.impactSpeed) || 0, 0, 240);
      const strength = 0.45 + speed / 240;
      for (let i = 0; i < count; i += 1) {
        const angle = this._rng() * Math.PI * 2;
        const velocity = (35 + this._rng() * 95) * strength;
        const bright = this._rng();
        this._spawn(
          'spark',
          event.x,
          event.y,
          Math.cos(angle) * velocity + normalX * 20,
          Math.sin(angle) * velocity + normalY * 20,
          0.22 + this._rng() * 0.28,
          1.4 + this._rng() * 2.1,
          0,
          3.2,
          bright > 0.66 ? '#fff1c2' : bright > 0.33 ? '#ffd166' : '#ff7b3a',
          1,
        );
      }
    }
  }

  _emitNitroTrail(vehicle, dt) {
    if (this.nitroParticleRate <= 0) return;
    const id = vehicle.id;
    const accumulated = (this._nitroAccumulators.get(id) || 0) + this.nitroParticleRate * dt;
    let count = Math.floor(accumulated);
    this._nitroAccumulators.set(id, accumulated - count);
    const car = this.config.gameplay.car;
    const angle = vehicle.angle || 0;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const rear = car.length * 0.5 + 3;
    const halfWidth = car.width * 0.3;
    while (count > 0) {
      count -= 1;
      const lateral = (this._rng() * 2 - 1) * halfWidth;
      const speed = 55 + this._rng() * 75;
      const jitter = (this._rng() * 2 - 1) * 14;
      const warm = this._rng();
      this._spawn(
        'nitro',
        vehicle.x - cos * rear - sin * lateral,
        vehicle.y - sin * rear + cos * lateral,
        (vehicle.vx || 0) * 0.25 - cos * speed - sin * jitter,
        (vehicle.vy || 0) * 0.25 - sin * speed + cos * jitter,
        0.22 + this._rng() * 0.22,
        3.2 + this._rng() * 3.4,
        7,
        1.6,
        warm > 0.6 ? '#ffb347' : warm > 0.25 ? '#ff7a1a' : '#ffe08a',
        0.85,
      );
    }
  }

  _emitSmoke(vehicle, roundedDamage, dt) {
    const critical = roundedDamage >= 75;
    const rate = critical ? 22 : 11;
    const id = vehicle.id;
    const accumulated = (this._smokeAccumulators.get(id) || 0) + rate * dt;
    let count = Math.floor(accumulated);
    this._smokeAccumulators.set(id, accumulated - count);
    const car = this.config.gameplay.car;
    const angle = vehicle.angle || 0;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    while (count > 0) {
      count -= 1;
      const lateral = (this._rng() * 2 - 1) * car.width * 0.45;
      const behind = (this._rng() * 2 - 1) * car.length * 0.3;
      this._spawn(
        'smoke',
        vehicle.x + cos * behind - sin * lateral,
        vehicle.y + sin * behind + cos * lateral,
        -cos * 12 + (this._rng() * 2 - 1) * 10,
        -sin * 12 + (this._rng() * 2 - 1) * 10,
        critical ? 0.7 + this._rng() * 0.35 : 0.5 + this._rng() * 0.3,
        critical ? 5.5 + this._rng() * 3.5 : 4 + this._rng() * 3,
        critical ? 16 : 11,
        1.2,
        critical ? '#24262b' : '#8a9099',
        critical ? 0.5 : 0.36,
      );
      if (critical && this._rng() < 0.3) {
        this._spawn(
          'ember',
          vehicle.x - cos * car.length * 0.3,
          vehicle.y - sin * car.length * 0.3,
          -cos * 30 + (this._rng() * 2 - 1) * 45,
          -sin * 30 + (this._rng() * 2 - 1) * 45,
          0.3 + this._rng() * 0.25,
          1.6 + this._rng() * 1.4,
          0,
          2,
          '#ff9a2e',
          1,
        );
      }
    }
  }

  update(dt, raceState = null) {
    if (!this._active) return;
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (!raceState) return;
    if (raceState.status !== 'racing') {
      // Countdown / paused / finished: freeze and keep the grid clean.
      if (raceState.status === 'countdown') this._clearParticles();
      return;
    }

    const vehicles = Array.isArray(raceState.vehicles) ? raceState.vehicles : [];
    for (const vehicle of vehicles) {
      if (!vehicle) continue;
      const boosting = !!(vehicle.nitro && vehicle.nitro.active) && this._boosting.has(vehicle.id);
      if (boosting) this._emitNitroTrail(vehicle, dt);
      else this._nitroAccumulators.set(vehicle.id, 0);

      const rounded = Math.round(clamp(Number(vehicle.damage) || 0, 0, 100));
      if (rounded >= 50) this._emitSmoke(vehicle, rounded, dt);
      else this._smokeAccumulators.set(vehicle.id, 0);
    }

    // Compact live particles in place (order preserved, no splice allocations).
    const particles = this._particles;
    const pool = this._pool;
    let write = 0;
    for (let i = 0; i < particles.length; i += 1) {
      const particle = particles[i];
      particle.life -= dt;
      if (particle.life <= 0) {
        pool.push(particle);
        continue;
      }
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      if (particle.drag > 0) {
        const damping = Math.exp(-particle.drag * dt);
        particle.vx *= damping;
        particle.vy *= damping;
      }
      if (particle.growth) particle.size += particle.growth * dt;
      particles[write] = particle;
      write += 1;
    }
    particles.length = write;
  }

  getParticleCount() {
    return this._particles.length;
  }

  render(ctx) {
    if (!ctx) return;
    const particles = this._particles;
    if (particles.length === 0) return;
    ctx.save();
    for (let i = 0; i < particles.length; i += 1) {
      const p = particles[i];
      const ratio = clamp(p.life / p.maxLife, 0, 1);
      ctx.globalAlpha = clamp(p.alpha * (p.kind === 'smoke' ? Math.min(1, ratio * 1.6) : ratio), 0, 1);
      ctx.fillStyle = p.colour;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(0.5, p.size), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  dispose() {
    this.reset();
    for (const unsubscribe of this._unsubscribers) {
      try {
        unsubscribe();
      } catch {
        /* ignore */
      }
    }
    this._unsubscribers = [];
  }
}

export default EffectsSystem;
