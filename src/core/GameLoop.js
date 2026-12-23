// requestAnimationFrame game loop with a fixed simulation step
// (contracts/module-contracts.md §3, research R-05).

export class GameLoop {
  constructor({
    update,
    render,
    fixedStep = 1 / 120,
    maxFrameDelta = 0.05,
    maxStepsPerFrame = 6,
    requestFrame,
    cancelFrame,
    now,
  } = {}) {
    this.update = update || (() => {});
    this.render = render || (() => {});
    this.fixedStep = fixedStep;
    this.maxFrameDelta = maxFrameDelta;
    this.maxStepsPerFrame = maxStepsPerFrame;

    const globalRaf =
      typeof requestAnimationFrame === 'function' ? requestAnimationFrame.bind(globalThis) : null;
    const globalCaf =
      typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame.bind(globalThis) : null;
    this._requestFrame =
      requestFrame ||
      globalRaf ||
      ((cb) => setTimeout(() => cb(performance.now()), 16));
    this._cancelFrame =
      cancelFrame ||
      globalCaf ||
      ((id) => clearTimeout(id));
    this._now =
      now || (typeof performance !== 'undefined' ? () => performance.now() : () => Date.now());

    this.running = false;
    this.paused = false;
    this.accumulator = 0;
    this.lastTime = null;
    this.rafId = null;
    this._tick = this._tick.bind(this);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.paused = false;
    this.lastTime = null;
    this.accumulator = 0;
    this._schedule();
  }

  stop() {
    this.running = false;
    this.paused = false;
    this.lastTime = null;
    this.accumulator = 0;
    if (this.rafId !== null) {
      this._cancelFrame(this.rafId);
      this.rafId = null;
    }
  }

  pause() {
    if (!this.running || this.paused) return;
    this.paused = true;
    if (this.rafId !== null) {
      this._cancelFrame(this.rafId);
      this.rafId = null;
    }
  }

  resume() {
    if (!this.running || !this.paused) return;
    this.paused = false;
    this.lastTime = null;
    this._schedule();
  }

  isRunning() {
    return this.running && !this.paused;
  }

  _schedule() {
    if (!this.running || this.paused || this.rafId !== null) return;
    this.rafId = this._requestFrame(this._tick);
  }

  _tick(timestamp) {
    this.rafId = null;
    if (!this.running || this.paused) return;
    this.frame(timestamp);
    this._schedule();
  }

  // Deterministic test seam: advances the loop to `nowMs` and returns steps run.
  frame(nowMs) {
    const timestamp = typeof nowMs === 'number' ? nowMs : this._now();
    if (this.lastTime === null) {
      this.lastTime = timestamp;
      this.render();
      return 0;
    }
    let delta = (timestamp - this.lastTime) / 1000;
    this.lastTime = timestamp;
    if (!Number.isFinite(delta) || delta < 0) delta = 0;
    if (delta > this.maxFrameDelta) delta = this.maxFrameDelta;
    this.accumulator += delta;

    let steps = 0;
    while (this.accumulator + 1e-9 >= this.fixedStep && steps < this.maxStepsPerFrame) {
      this.update(this.fixedStep);
      this.accumulator -= this.fixedStep;
      steps += 1;
    }
    if (steps >= this.maxStepsPerFrame && this.accumulator >= this.fixedStep) {
      // Drop excess time to avoid a spiral of death.
      this.accumulator = 0;
    }
    if (this.accumulator < 0) this.accumulator = 0;
    this.render();
    return steps;
  }
}
