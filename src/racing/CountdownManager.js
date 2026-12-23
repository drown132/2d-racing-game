// 3-2-1-GO countdown state machine (contracts/module-contracts.md §5).
// Pure timing logic: no physics, vehicles or UI. Emits countdown:tick and race:go.

function finiteOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function idleSnapshot() {
  return { status: 'idle', tick: null, stepRemainingMs: 0, goRemainingMs: 0 };
}

export class CountdownManager {
  constructor({ eventBus = null } = {}) {
    this.eventBus = eventBus;
    this.status = 'idle';
    this.tick = null;
    this.stepRemainingMs = 0;
    this.goRemainingMs = 0;
    this.stepMs = 0;
    this.goMs = 0;
    this.raceId = null;
  }

  start(stepSeconds, goDisplaySeconds, raceId = null) {
    this.stepMs = Math.max(0, finiteOr(Number(stepSeconds) * 1000, 0));
    this.goMs = Math.max(0, finiteOr(Number(goDisplaySeconds) * 1000, 0));
    this.raceId = typeof raceId === 'string' ? raceId : null;
    this.status = 'counting';
    this.tick = 3;
    this.stepRemainingMs = this.stepMs;
    this.goRemainingMs = 0;
    this.eventBus?.emit('countdown:tick', { tick: 3 });
    return this.getSnapshot();
  }

  reset() {
    this.status = 'idle';
    this.tick = null;
    this.stepRemainingMs = 0;
    this.goRemainingMs = 0;
    this.raceId = null;
    return this.getSnapshot();
  }

  getSnapshot() {
    if (this.status === 'idle') return idleSnapshot();
    return {
      status: this.status,
      tick: this.tick,
      stepRemainingMs: this.stepRemainingMs,
      goRemainingMs: this.goRemainingMs,
    };
  }

  update(dt) {
    if (!Number.isFinite(dt) || dt <= 0 || this.status === 'idle') {
      return {
        status: this.status,
        tick: this.tick,
        go: false,
        goRemainingMs: this.goRemainingMs,
      };
    }

    let remaining = dt * 1000;
    let go = false;

    if (this.status === 'counting') {
      while (remaining > 0 && this.status === 'counting') {
        if (remaining < this.stepRemainingMs) {
          this.stepRemainingMs -= remaining;
          remaining = 0;
          break;
        }
        remaining -= this.stepRemainingMs;
        if (this.tick > 1) {
          this.tick -= 1;
          this.stepRemainingMs = this.stepMs;
          this.eventBus?.emit('countdown:tick', { tick: this.tick });
        } else {
          this.status = 'go';
          this.tick = null;
          this.stepRemainingMs = 0;
          this.goRemainingMs = this.goMs;
          go = true;
          this.eventBus?.emit('race:go', { raceId: this.raceId });
          break;
        }
      }
    } else if (this.status === 'go' && this.goRemainingMs > 0) {
      this.goRemainingMs = Math.max(0, this.goRemainingMs - remaining);
    }

    return {
      status: this.status,
      tick: this.tick,
      go,
      goRemainingMs: this.goRemainingMs,
    };
  }
}

export default CountdownManager;
