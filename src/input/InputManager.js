// Keyboard input manager (contracts/module-contracts.md §7, FR-005, FR-006).

const KEY_BINDINGS = {
  KeyW: 'throttle',
  ArrowUp: 'throttle',
  KeyS: 'brake',
  ArrowDown: 'brake',
  KeyA: 'steerLeft',
  ArrowLeft: 'steerLeft',
  KeyD: 'steerRight',
  ArrowRight: 'steerRight',
  Space: 'nitro',
  Escape: 'escape',
  // Fallback key values (used when KeyboardEvent.code is absent, e.g. synthetic tests).
  w: 'throttle',
  W: 'throttle',
  s: 'brake',
  S: 'brake',
  a: 'steerLeft',
  A: 'steerLeft',
  d: 'steerRight',
  D: 'steerRight',
  ' ': 'nitro',
  Spacebar: 'nitro',
  Esc: 'escape',
};

function eventKeyIds(event) {
  const ids = [];
  if (typeof event.code === 'string' && event.code.length > 0) ids.push(event.code);
  if (typeof event.key === 'string' && event.key.length > 0) ids.push(event.key);
  return ids;
}

function actionForEvent(event) {
  if (typeof event.code === 'string' && KEY_BINDINGS[event.code]) return KEY_BINDINGS[event.code];
  if (typeof event.key === 'string' && KEY_BINDINGS[event.key]) return KEY_BINDINGS[event.key];
  return null;
}

export class InputManager {
  constructor({ eventBus = null, isRacingContext = () => false } = {}) {
    this.eventBus = eventBus;
    this.isRacingContext = isRacingContext;
    this.heldKeys = new Map();
    this.controls = { throttle: 0, brake: 0, steer: 0, nitro: false };
    this._attached = false;
    this._target = null;
    this._doc = null;
    this._onKeyDown = this._handleKeyDown.bind(this);
    this._onKeyUp = this._handleKeyUp.bind(this);
    this._onBlur = this._handleBlur.bind(this);
    this._onVisibility = this._handleVisibility.bind(this);
  }

  attach(target = typeof window !== 'undefined' ? window : null, doc = typeof document !== 'undefined' ? document : null) {
    if (this._attached) this.detach();
    if (!target) return;
    this._target = target;
    this._doc = doc;
    target.addEventListener('keydown', this._onKeyDown);
    target.addEventListener('keyup', this._onKeyUp);
    target.addEventListener('blur', this._onBlur);
    if (doc) doc.addEventListener('visibilitychange', this._onVisibility);
    this._attached = true;
  }

  detach() {
    if (!this._attached || !this._target) return;
    this._target.removeEventListener('keydown', this._onKeyDown);
    this._target.removeEventListener('keyup', this._onKeyUp);
    this._target.removeEventListener('blur', this._onBlur);
    if (this._doc) this._doc.removeEventListener('visibilitychange', this._onVisibility);
    this._attached = false;
    this._target = null;
    this._doc = null;
    this.reset();
  }

  reset() {
    this.heldKeys.clear();
    this._recompute();
  }

  _handleKeyDown(event) {
    const action = actionForEvent(event);
    if (!action) return;
    if (action === 'escape') {
      if (event.repeat) return;
      if (event.preventDefault) event.preventDefault();
      if (this.eventBus) this.eventBus.emit('escape:requested', {});
      return;
    }
    if (this.isRacingContext() && event.preventDefault) event.preventDefault();
    if (event.repeat) return;
    for (const keyId of eventKeyIds(event)) this.heldKeys.set(keyId, action);
    this._recompute();
  }

  _handleKeyUp(event) {
    const action = actionForEvent(event);
    if (!action) return;
    if (action === 'escape') return;
    if (this.isRacingContext() && event.preventDefault) event.preventDefault();
    for (const keyId of eventKeyIds(event)) this.heldKeys.delete(keyId);
    this._recompute();
  }

  _handleBlur() {
    this.reset();
  }

  _handleVisibility() {
    if (this._doc && this._doc.visibilityState === 'hidden') this.reset();
  }

  _recompute() {
    const active = new Set(this.heldKeys.values());
    this.controls.throttle = active.has('throttle') ? 1 : 0;
    this.controls.brake = active.has('brake') ? 1 : 0;
    this.controls.steer = (active.has('steerRight') ? 1 : 0) - (active.has('steerLeft') ? 1 : 0);
    this.controls.nitro = active.has('nitro');
  }

  isHeld(action) {
    const active = new Set(this.heldKeys.values());
    return active.has(action);
  }

  getControls() {
    return this.controls;
  }
}
