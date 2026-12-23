// Canvas renderer and fixed-camera fit-contain transform (contracts/module-contracts.md §3).
// Owns the single #game-canvas 2D context and ordered render layers 1-9.

import config from '../config/index.js';

export function computeViewMetrics(cssWidth, cssHeight, world = config.gameplay.world, dprCap = config.gameplay.maxDevicePixelRatio) {
  const width = Math.max(1, cssWidth || 1);
  const height = Math.max(1, cssHeight || 1);
  const rawDpr = typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) ? window.devicePixelRatio : 1;
  const dpr = Math.max(0.5, Math.min(dprCap || 2, rawDpr || 1));
  const scale = Math.min(width / world.width, height / world.height);
  const offsetX = (width - world.width * scale) / 2;
  const offsetY = (height - world.height * scale) / 2;
  return {
    cssWidth: width,
    cssHeight: height,
    dpr,
    scale,
    offsetX,
    offsetY,
    worldWidth: world.width,
    worldHeight: world.height,
    backingWidth: Math.round(width * dpr),
    backingHeight: Math.round(height * dpr),
  };
}

export function worldToScreen(metrics, x, y) {
  return {
    x: metrics.offsetX + x * metrics.scale,
    y: metrics.offsetY + y * metrics.scale,
  };
}

export class Renderer {
  constructor({
    canvas,
    config: cfg = config,
    getCarSprite = null,
    getTrackLayer = null,
    onResize = null,
  } = {}) {
    this.canvas = canvas || null;
    this.config = cfg;
    this.ctx = null;
    try {
      this.ctx = this.canvas && typeof this.canvas.getContext === 'function' ? this.canvas.getContext('2d') : null;
    } catch {
      this.ctx = null;
    }
    this.getCarSprite = getCarSprite;
    this.getTrackLayer = getTrackLayer;
    this.onResize = onResize;
    this.metrics = computeViewMetrics(1280, 720, cfg.gameplay.world, cfg.gameplay.maxDevicePixelRatio);
    this.cssWidth = 0;
    this.cssHeight = 0;
    this.layers = [];
    this._worldLayers = [];
    this._screenLayers = [];
    this._sizeOut = { w: 1280, h: 720 };
    this.lastFrame = { raceState: null, hudState: null, effects: null };
    // Reused per-frame payload so the render loop does not allocate.
    this._frame = {
      raceState: null,
      hudState: null,
      effects: null,
      metrics: this.metrics,
      renderer: this,
    };
    this._boostGradients = new Map();
    this._resizeHandler = null;
    this._registerDefaultLayers();
  }

  _refreshLayerLists() {
    const world = [];
    const screen = [];
    for (let i = 0; i < this.layers.length; i += 1) {
      const layer = this.layers[i];
      if (layer.screenSpace) screen.push(layer);
      else world.push(layer);
    }
    this._worldLayers = world;
    this._screenLayers = screen;
  }

  _registerDefaultLayers() {
    this.addLayer('background', {
      order: 1,
      draw: (ctx, frame) => this._drawBackground(ctx, frame),
    });
    this.addLayer('track', {
      order: 2,
      draw: (ctx, frame) => this._drawTrack(ctx, frame),
    });
    this.addLayer('vehicles', {
      order: 7,
      draw: (ctx, frame) => this._drawVehicles(ctx, frame),
    });
    this.addLayer('effects', {
      order: 8,
      draw: (ctx, frame) => this._drawEffects(ctx, frame),
    });
    this.addLayer('hud', {
      order: 9,
      screenSpace: true,
      draw: (ctx, frame) => this._drawHud(ctx, frame),
    });
  }

  addLayer(id, { order = 50, screenSpace = false, draw } = {}) {
    this.removeLayer(id);
    if (typeof draw !== 'function') return;
    this.layers.push({ id, order, screenSpace, draw });
    this.layers.sort((a, b) => a.order - b.order);
    this._refreshLayerLists();
  }

  removeLayer(id) {
    const next = this.layers.filter((layer) => layer.id !== id);
    if (next.length === this.layers.length) return;
    this.layers = next;
    this._refreshLayerLists();
  }

  _measureCssSize() {
    const out = this._sizeOut;
    const canvas = this.canvas;
    if (!canvas) {
      out.w = 1280;
      out.h = 720;
      return out;
    }
    let w = canvas.clientWidth || 0;
    let h = canvas.clientHeight || 0;
    if ((!w || !h) && canvas.parentElement) {
      w = canvas.parentElement.clientWidth || w;
      h = canvas.parentElement.clientHeight || h;
    }
    if (!w || !h) {
      if (typeof window !== 'undefined') {
        w = w || window.innerWidth || 1280;
        h = h || window.innerHeight || 720;
      } else {
        w = w || 1280;
        h = h || 720;
      }
    }
    out.w = w;
    out.h = h;
    return out;
  }

  resize() {
    const measured = this._measureCssSize();
    const w = measured.w;
    const h = measured.h;
    const metrics = computeViewMetrics(w, h, this.config.gameplay.world, this.config.gameplay.maxDevicePixelRatio);
    this.cssWidth = w;
    this.cssHeight = h;
    this.metrics = metrics;
    if (this.canvas) {
      if (this.canvas.width !== metrics.backingWidth) this.canvas.width = metrics.backingWidth;
      if (this.canvas.height !== metrics.backingHeight) this.canvas.height = metrics.backingHeight;
    }
    if (typeof this.onResize === 'function') this.onResize(metrics);
    return metrics;
  }

  _syncSize() {
    const measured = this._measureCssSize();
    if (measured.w !== this.cssWidth || measured.h !== this.cssHeight) {
      return this.resize();
    }
    return this.metrics;
  }

  getViewMetrics() {
    return this.metrics;
  }

  attachResize(target = typeof window !== 'undefined' ? window : null) {
    if (!target || this._resizeHandler) return;
    this._resizeHandler = () => {
      this.resize();
      this.render(this.lastFrame.raceState, this.lastFrame.hudState, this.lastFrame.effects);
    };
    target.addEventListener('resize', this._resizeHandler);
  }

  detachResize(target = typeof window !== 'undefined' ? window : null) {
    if (!target || !this._resizeHandler) return;
    target.removeEventListener('resize', this._resizeHandler);
    this._resizeHandler = null;
  }

  render(raceState = null, hudState = null, effects = null) {
    const lastFrame = this.lastFrame;
    lastFrame.raceState = raceState;
    lastFrame.hudState = hudState;
    lastFrame.effects = effects;
    const ctx = this.ctx;
    if (!ctx) return;
    const metrics = this._syncSize();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, metrics.backingWidth, metrics.backingHeight);
    const dpr = metrics.dpr;
    const frame = this._frame;
    frame.raceState = raceState;
    frame.hudState = hudState;
    frame.effects = effects;
    frame.metrics = metrics;
    frame.renderer = this;

    // World-space layers 1-8 under fit-contain transform.
    ctx.setTransform(
      dpr * metrics.scale,
      0,
      0,
      dpr * metrics.scale,
      dpr * metrics.offsetX,
      dpr * metrics.offsetY,
    );
    const worldLayers = this._worldLayers;
    for (let i = 0; i < worldLayers.length; i += 1) {
      worldLayers[i].draw(ctx, frame);
    }

    // Screen-space layer 9 (HUD).
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const screenLayers = this._screenLayers;
    for (let i = 0; i < screenLayers.length; i += 1) {
      screenLayers[i].draw(ctx, frame);
    }
  }

  _drawBackground(ctx, frame) {
    const world = this.config.gameplay.world;
    if (frame.raceState && frame.raceState.builtTrack) return; // static layer covers world
    ctx.fillStyle = '#0b1017';
    ctx.fillRect(0, 0, world.width, world.height);
    // Subtle diagonal racing stripes for menu backdrop.
    ctx.save();
    ctx.globalAlpha = 0.08;
    ctx.strokeStyle = '#7f8ea3';
    ctx.lineWidth = 2;
    for (let x = -world.height; x < world.width; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + world.height, world.height);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawTrack(ctx, frame) {
    const raceState = frame.raceState;
    if (!raceState || !raceState.builtTrack) return;
    const built = raceState.builtTrack;
    const layer =
      (typeof this.getTrackLayer === 'function' ? this.getTrackLayer(raceState.trackId) : null) ||
      built.staticLayer ||
      null;
    if (layer) {
      ctx.drawImage(layer, 0, 0, built.world.width, built.world.height);
    } else {
      // Minimal fallback when no cached layer is available (unit/debug contexts).
      ctx.fillStyle = built.definition?.theme?.background || '#1a1f26';
      ctx.fillRect(0, 0, built.world.width, built.world.height);
      ctx.strokeStyle = built.definition?.theme?.asphalt || '#4b5058';
      ctx.lineWidth = built.roadWidth;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      built.samples.forEach((s, i) => {
        if (i === 0) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
      });
      ctx.closePath();
      ctx.stroke();
    }
  }

  _drawVehicles(ctx, frame) {
    const raceState = frame.raceState;
    if (!raceState || !Array.isArray(raceState.vehicles)) return;
    const car = this.config.gameplay.car;
    for (const vehicle of raceState.vehicles) {
      const sprite = typeof this.getCarSprite === 'function' ? this.getCarSprite(vehicle.vehicleId) : null;
      const boosting = !!(vehicle.nitro && vehicle.nitro.active);
      ctx.save();
      ctx.translate(vehicle.x, vehicle.y);
      ctx.rotate(vehicle.angle || 0);
      if (boosting) this._drawBoostFlame(ctx, car, vehicle);
      if (sprite) {
        ctx.drawImage(sprite, -car.length / 2, -car.width / 2, car.length, car.width);
      } else {
        const body = vehicle.baseDef?.palette?.body || '#d64541';
        ctx.fillStyle = body;
        ctx.fillRect(-car.length / 2, -car.width / 2, car.length, car.width);
        ctx.fillStyle = '#16222e';
        ctx.fillRect(-car.length * 0.12, -car.width * 0.34, car.length * 0.34, car.width * 0.68);
      }
      ctx.restore();
      this._drawDamageOverlay(ctx, car, vehicle);
    }
  }

  // Nitro exhaust flame drawn in the car's local frame behind the rear bumper
  // before the sprite so it appears to come from under the car (layer 7).
  _boostGradientsFor(car, flameLength) {
    // Quantise to half-pixel steps so the gradient cache stays tiny while the
    // flame geometry/animation remain visually identical.
    const key = Math.round(flameLength * 2);
    let entry = this._boostGradients.get(key);
    if (entry) return entry;
    const length = key / 2;
    const rear = -car.length / 2;
    const glow = this.ctx.createRadialGradient(rear, 0, 2, rear, 0, length * 0.8);
    glow.addColorStop(0, 'rgba(255, 196, 90, 0.55)');
    glow.addColorStop(1, 'rgba(255, 110, 20, 0)');
    const gradient = this.ctx.createLinearGradient(rear + 4, 0, rear - length, 0);
    gradient.addColorStop(0, 'rgba(255, 244, 200, 0.98)');
    gradient.addColorStop(0.35, 'rgba(255, 170, 50, 0.92)');
    gradient.addColorStop(1, 'rgba(255, 80, 20, 0)');
    entry = { length, glow, gradient };
    if (this._boostGradients.size >= 96) this._boostGradients.clear();
    this._boostGradients.set(key, entry);
    return entry;
  }

  _drawBoostFlame(ctx, car, vehicle) {
    const rear = -car.length / 2;
    const flicker = 0.85 + 0.15 * Math.sin((vehicle.x + vehicle.y) * 0.15);
    const rawLength = (30 + Math.min(10, (vehicle.nitro.energy || 0) * 0.05)) * flicker;
    const cached = this._boostGradientsFor(car, rawLength);
    const flameLength = cached.length;
    const halfWidth = car.width * 0.34;
    ctx.fillStyle = cached.glow;
    ctx.beginPath();
    ctx.arc(rear, 0, flameLength * 0.8, 0, Math.PI * 2);
    ctx.fill();

    // Two outer fins add exhaust volume using the same cached gradient.
    ctx.save();
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = cached.gradient;
    ctx.beginPath();
    ctx.moveTo(rear + 2, -halfWidth * 0.78);
    ctx.quadraticCurveTo(rear - flameLength * 0.28, -halfWidth * 1.24, rear - flameLength * 0.62, -halfWidth * 0.2);
    ctx.quadraticCurveTo(rear - flameLength * 0.3, -halfWidth * 0.48, rear + 2, -halfWidth * 0.4);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(rear + 2, halfWidth * 0.78);
    ctx.quadraticCurveTo(rear - flameLength * 0.28, halfWidth * 1.24, rear - flameLength * 0.62, halfWidth * 0.2);
    ctx.quadraticCurveTo(rear - flameLength * 0.3, halfWidth * 0.48, rear + 2, halfWidth * 0.4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = cached.gradient;
    ctx.beginPath();
    ctx.moveTo(rear + 3, -halfWidth);
    ctx.quadraticCurveTo(rear - flameLength * 0.45, -halfWidth * 0.9, rear - flameLength, 0);
    ctx.quadraticCurveTo(rear - flameLength * 0.45, halfWidth * 0.9, rear + 3, halfWidth);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 250, 224, 0.95)';
    ctx.beginPath();
    ctx.moveTo(rear + 3, -halfWidth * 0.45);
    ctx.lineTo(rear - flameLength * 0.52, 0);
    ctx.lineTo(rear + 3, halfWidth * 0.45);
    ctx.closePath();
    ctx.fill();
  }

  // Distinct minor / heavy / critical damage presentation: scorch overlay plus
  // scratches (minor), light smoke puffs (heavy) or dark smoke and embers (critical).
  _drawDamageOverlay(ctx, car, vehicle) {
    const damage = Math.max(0, Math.min(100, Number(vehicle.damage) || 0));
    const rounded = Math.round(damage);
    const states = this.config.gameplay.damage.states;
    let state = 'critical';
    if (rounded <= states.clean.max) state = 'clean';
    else if (rounded <= states.minor.max) state = 'minor';
    else if (rounded <= states.heavy.max) state = 'heavy';
    if (state === 'clean') return;

    const r = car.collisionRadius;
    ctx.save();
    ctx.translate(vehicle.x, vehicle.y);
    if (state === 'minor') {
      ctx.fillStyle = 'rgba(20, 12, 8, 0.3)';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.95, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(12, 8, 6, 0.65)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-r * 0.6, -r * 0.5);
      ctx.lineTo(r * 0.15, -r * 0.1);
      ctx.moveTo(-r * 0.1, r * 0.65);
      ctx.lineTo(r * 0.6, r * 0.2);
      ctx.moveTo(-r * 0.5, r * 0.18);
      ctx.lineTo(-r * 0.1, r * 0.36);
      ctx.moveTo(r * 0.25, -r * 0.55);
      ctx.lineTo(r * 0.62, -r * 0.34);
      ctx.stroke();
    } else if (state === 'heavy') {
      ctx.fillStyle = 'rgba(20, 12, 8, 0.44)';
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.05, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(12, 8, 6, 0.55)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-r * 0.7, r * 0.1);
      ctx.lineTo(-r * 0.15, -r * 0.25);
      ctx.lineTo(r * 0.2, r * 0.15);
      ctx.moveTo(r * 0.1, r * 0.7);
      ctx.lineTo(r * 0.5, r * 0.3);
      ctx.stroke();
      ctx.fillStyle = 'rgba(200, 206, 214, 0.55)';
      ctx.beginPath();
      ctx.arc(-r * 0.45, -r * 0.7, r * 0.5, 0, Math.PI * 2);
      ctx.arc(r * 0.35, -r * 0.9, r * 0.62, 0, Math.PI * 2);
      ctx.arc(-r * 0.2, r * 0.75, r * 0.45, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(12, 7, 5, 0.6)';
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.16, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(8, 5, 4, 0.82)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-r * 0.8, -r * 0.2);
      ctx.lineTo(-r * 0.15, r * 0.1);
      ctx.lineTo(r * 0.35, -r * 0.4);
      ctx.moveTo(-r * 0.2, r * 0.85);
      ctx.lineTo(r * 0.2, r * 0.25);
      ctx.lineTo(r * 0.85, r * 0.05);
      ctx.stroke();
      ctx.fillStyle = 'rgba(40, 42, 48, 0.68)';
      ctx.beginPath();
      ctx.arc(-r * 0.5, -r * 0.75, r * 0.62, 0, Math.PI * 2);
      ctx.arc(r * 0.4, -r, r * 0.78, 0, Math.PI * 2);
      ctx.arc(-r * 0.25, r * 0.85, r * 0.58, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 138, 40, 0.9)';
      ctx.beginPath();
      ctx.arc(-r * 0.35, -r * 0.2, r * 0.2, 0, Math.PI * 2);
      ctx.arc(r * 0.3, r * 0.45, r * 0.24, 0, Math.PI * 2);
      ctx.arc(r * 0.5, -r * 0.5, r * 0.16, 0, Math.PI * 2);
      ctx.arc(-r * 0.72, r * 0.45, r * 0.12, 0, Math.PI * 2);
      ctx.arc(r * 0.12, -r * 0.72, r * 0.11, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawEffects(ctx, frame) {
    const effects = frame.effects;
    if (!effects) return;
    if (typeof effects.render === 'function') effects.render(ctx);
    else if (typeof effects.draw === 'function') effects.draw(ctx);
  }

  _drawHud(ctx, frame) {
    const hudState = frame.hudState;
    if (!hudState) return;
    const hud = hudState.hud || hudState;
    if (hud && typeof hud.render === 'function') {
      hud.render(ctx, frame.metrics, hudState);
    }
  }
}

export default Renderer;
