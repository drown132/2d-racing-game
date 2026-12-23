// Procedural asset cache: car sprites, track layers/previews, shared patterns
// (contracts/module-contracts.md §3, research R-XX). No network requests at runtime.

import config from '../config/index.js';

export function createOffscreenCanvas(width, height, factory = null) {
  if (typeof factory === 'function') {
    const c = factory(width, height);
    if (c) return c;
  }
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(width, height);
  }
  return null;
}

export function drawCarSprite(ctx, palette, car) {
  const scale = 3;
  const W = car.length * scale;
  const H = car.width * scale;
  const TAU = Math.PI * 2;
  const body = palette.body || '#d64541';
  const accent = palette.accent || '#f4f6f8';
  const wheelColour = palette.wheel || '#101317';
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(car.length / 2, car.width / 2);
  const L = car.length;
  const Wd = car.width;
  const halfL = L / 2;
  const halfW = Wd / 2;

  // Soft ground shadow so the car reads as sitting on the asphalt.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
  ctx.beginPath();
  ctx.ellipse(0, 2.1, halfL + 0.5, halfW * 0.94, 0, 0, TAU);
  ctx.fill();

  // Wheels (four dark tyres slightly proud of the body) with tread and hubs.
  const wheelW = 8;
  const wheelH = 4.2;
  for (let sx = -1; sx <= 1; sx += 2) {
    for (let sy = -1; sy <= 1; sy += 2) {
      const x = sx === -1 ? -halfL + 2.5 : halfL - 2.5 - wheelW;
      const y = sy === -1 ? -halfW - 1.2 : halfW - wheelH + 1.2;
      ctx.fillStyle = wheelColour;
      ctx.fillRect(x, y, wheelW, wheelH);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.fillRect(x + 1.4, y + 0.8, wheelW - 2.8, 0.55);
      ctx.fillRect(x + 1.4, y + wheelH - 1.35, wheelW - 2.8, 0.55);
      ctx.fillStyle = 'rgba(205, 214, 224, 0.55)';
      ctx.fillRect(x + wheelW * 0.32, y + wheelH * 0.28, wheelW * 0.36, wheelH * 0.44);
    }
  }

  // Body shell with rounded nose.
  const bodyPath = () => {
    ctx.beginPath();
    const r = 5;
    ctx.moveTo(-halfL + r, -halfW + 1);
    ctx.lineTo(halfL - r * 1.5, -halfW + 1);
    ctx.quadraticCurveTo(halfL, -halfW + 1, halfL, -halfW + 1 + r);
    ctx.lineTo(halfL, halfW - 1 - r);
    ctx.quadraticCurveTo(halfL, halfW - 1, halfL - r * 1.5, halfW - 1);
    ctx.lineTo(-halfL + r, halfW - 1);
    ctx.quadraticCurveTo(-halfL, halfW - 1, -halfL, halfW - 1 - r);
    ctx.lineTo(-halfL, -halfW + 1 + r);
    ctx.quadraticCurveTo(-halfL, -halfW + 1, -halfL + r, -halfW + 1);
    ctx.closePath();
  };
  ctx.fillStyle = body;
  bodyPath();
  ctx.fill();

  // Body shading: lit upper flank, shaded lower flank, crisp outline.
  const shade = ctx.createLinearGradient(0, -halfW + 1, 0, halfW - 1);
  shade.addColorStop(0, 'rgba(255, 255, 255, 0.18)');
  shade.addColorStop(0.42, 'rgba(255, 255, 255, 0)');
  shade.addColorStop(1, 'rgba(0, 0, 0, 0.3)');
  ctx.fillStyle = shade;
  bodyPath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)';
  ctx.lineWidth = 1.1;
  bodyPath();
  ctx.stroke();

  // Bonnet crease lines and boot seam.
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.2)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(10.5, -halfW + 3.4);
  ctx.lineTo(halfL - 3.2, -halfW + 4.8);
  ctx.moveTo(10.5, halfW - 3.4);
  ctx.lineTo(halfL - 3.2, halfW - 4.8);
  ctx.moveTo(-13.5, -halfW + 3.2);
  ctx.lineTo(-13.5, halfW - 3.2);
  ctx.stroke();

  // Racing stripe along the centre.
  ctx.fillStyle = palette.stripe || '#ffffff';
  ctx.fillRect(-halfL + 4, -1.9, L - 10, 3.8);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
  ctx.fillRect(-halfL + 4, -1.9, L - 10, 0.6);
  ctx.fillRect(-halfL + 4, 1.3, L - 10, 0.6);

  // Cabin / windows.
  ctx.fillStyle = palette.window || '#1b2733';
  ctx.beginPath();
  ctx.moveTo(-6, -halfW + 4.2);
  ctx.lineTo(7, -halfW + 4.6);
  ctx.lineTo(10.5, -halfW + 7);
  ctx.lineTo(10.5, halfW - 7);
  ctx.lineTo(7, halfW - 4.6);
  ctx.lineTo(-6, halfW - 4.2);
  ctx.lineTo(-10, halfW - 6.4);
  ctx.lineTo(-10, -halfW + 6.4);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 0.7;
  ctx.stroke();

  // Roof panel, rear-glass slats and windscreen highlight.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
  ctx.fillRect(-4.4, -halfW + 6.4, 6.6, Wd - 12.8);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
  for (let x = -8.2; x <= -6; x += 1.6) {
    ctx.fillRect(x, -halfW + 5.8, 0.8, Wd - 11.6);
  }
  ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.fillRect(4, -halfW + 5.4, 4, Wd - 10.8);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fillRect(4, -halfW + 5.4, 1.2, Wd - 10.8);

  // Side mirrors.
  ctx.fillStyle = accent;
  ctx.fillRect(6.1, -halfW - 0.7, 3, 1.9);
  ctx.fillRect(6.1, halfW - 1.2, 3, 1.9);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fillRect(6.1, -halfW - 0.7, 3, 0.5);
  ctx.fillRect(6.1, halfW + 0.2, 3, 0.5);

  // Accent side skirts with dark lower trim.
  ctx.fillStyle = accent;
  ctx.fillRect(-halfL + 6, -halfW + 1, L - 16, 1.4);
  ctx.fillRect(-halfL + 6, halfW - 2.4, L - 16, 1.4);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.fillRect(-halfL + 6, -halfW + 2.3, L - 16, 0.6);
  ctx.fillRect(-halfL + 6, halfW - 2.9, L - 16, 0.6);

  // Rear wing / spoiler with end plates and twin exhaust tips.
  ctx.fillStyle = accent;
  ctx.fillRect(-halfL + 0.4, -halfW + 2.6, 1.9, Wd - 5.2);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
  ctx.fillRect(-halfL + 0.4, halfW - 4.2, 1.9, 1.4);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.fillRect(-halfL + 1.6, -halfW + 2.1, 1.1, 1.3);
  ctx.fillRect(-halfL + 1.6, halfW - 3.4, 1.1, 1.3);
  ctx.fillStyle = '#2a2f36';
  ctx.beginPath();
  ctx.arc(-halfL + 1.1, -4.6, 1, 0, TAU);
  ctx.arc(-halfL + 1.1, 4.6, 1, 0, TAU);
  ctx.fill();

  // Headlight halos, lamps and tail lights with subtle bloom.
  ctx.fillStyle = 'rgba(255, 245, 194, 0.22)';
  ctx.fillRect(halfL - 4.1, -halfW + 2.6, 4.1, 4.6);
  ctx.fillRect(halfL - 4.1, halfW - 7.2, 4.1, 4.6);
  ctx.fillStyle = '#fff5c2';
  ctx.fillRect(halfL - 3.2, -halfW + 3.4, 2.4, 3.2);
  ctx.fillRect(halfL - 3.2, halfW - 6.6, 2.4, 3.2);
  ctx.fillStyle = 'rgba(255, 75, 58, 0.28)';
  ctx.fillRect(-halfL + 0.2, -halfW + 3, 3.2, 4.4);
  ctx.fillRect(-halfL + 0.2, halfW - 7.4, 3.2, 4.4);
  ctx.fillStyle = '#ff4b3a';
  ctx.fillRect(-halfL + 0.8, -halfW + 3.6, 2, 3.4);
  ctx.fillRect(-halfL + 0.8, halfW - 7, 2, 3.4);

  // Bonnet vent and fuel cap.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
  ctx.fillRect(halfL - 14, -3, 4, 6);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.fillRect(halfL - 14, -3, 4, 0.8);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
  ctx.beginPath();
  ctx.arc(-12.2, halfW - 4.2, 1.1, 0, TAU);
  ctx.fill();
  ctx.restore();
  return W && H;
}

function buildCarSprite(palette, car) {
  const scale = 3;
  const canvas = createOffscreenCanvas(car.length * scale, car.width * scale);
  if (!canvas) return null;
  const ctx = canvas.getContext && canvas.getContext('2d');
  if (!ctx) return null;
  drawCarSprite(ctx, palette || {}, car);
  return canvas;
}

function buildPattern(name) {
  const size = 64;
  const canvas = createOffscreenCanvas(size, size);
  if (!canvas) return null;
  const ctx = canvas.getContext && canvas.getContext('2d');
  if (!ctx) return null;
  if (name === 'checker') {
    const cell = 16;
    for (let y = 0; y < size; y += cell) {
      for (let x = 0; x < size; x += cell) {
        ctx.fillStyle = ((x / cell + y / cell) % 2 === 0) ? '#f4f6f8' : '#151a21';
        ctx.fillRect(x, y, cell, cell);
      }
    }
  } else if (name === 'asphalt') {
    ctx.fillStyle = '#444a52';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 90; i += 1) {
      const x = (i * 37) % size;
      const y = (i * 53) % size;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.12)';
      ctx.fillRect(x, y, 2, 2);
    }
  } else {
    ctx.fillStyle = '#0c1016';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(126, 142, 163, 0.28)';
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, size - 1, size - 1);
  }
  return canvas;
}

export class AssetLoader {
  constructor({ trackManager = null, trackRenderer = null, canvasFactory = null, config: cfg = config } = {}) {
    this.trackManager = trackManager;
    this.trackRenderer = trackRenderer;
    this.canvasFactory = canvasFactory;
    this.config = cfg;
    this.carSprites = new Map();
    this.trackLayers = new Map();
    this.trackPreviews = new Map();
    this.patterns = new Map();
    this.loaded = false;
  }

  loadAll(trackManager = this.trackManager) {
    if (trackManager) this.trackManager = trackManager;
    const car = this.config.gameplay.car;
    for (const vehicleId of Object.keys(this.config.vehicles)) {
      if (!this.carSprites.has(vehicleId)) {
        this.carSprites.set(vehicleId, buildCarSprite(this.config.vehicles[vehicleId].palette, car));
      }
    }
    for (const patternName of ['checker', 'asphalt', 'grid']) {
      if (!this.patterns.has(patternName)) this.patterns.set(patternName, buildPattern(patternName));
    }
    if (this.trackRenderer && this.trackManager) {
      for (const trackId of this.trackManager.getTrackIds()) {
        const built = this.trackManager.getBuiltTrack(trackId);
        const layer = this.trackRenderer.renderStaticLayer(built);
        built.staticLayer = layer;
        this.trackLayers.set(trackId, layer);
        const preview = this.trackRenderer.renderPreview(built);
        built.preview = preview;
        this.trackPreviews.set(trackId, preview);
      }
    }
    this.loaded = true;
    return {
      cars: this.carSprites.size,
      tracks: this.trackLayers.size,
      patterns: this.patterns.size,
    };
  }

  getCarSprite(vehicleId) {
    if (this.carSprites.has(vehicleId)) return this.carSprites.get(vehicleId);
    const def = this.config.vehicles[vehicleId];
    if (!def) return null;
    const sprite = buildCarSprite(def.palette, this.config.gameplay.car);
    this.carSprites.set(vehicleId, sprite);
    return sprite;
  }

  getTrackLayer(trackId) {
    if (this.trackLayers.has(trackId)) return this.trackLayers.get(trackId);
    if (this.trackManager) {
      try {
        const built = this.trackManager.getBuiltTrack(trackId);
        if (built.staticLayer) {
          this.trackLayers.set(trackId, built.staticLayer);
          return built.staticLayer;
        }
      } catch {
        return null;
      }
    }
    return null;
  }

  getTrackPreview(trackId) {
    if (this.trackPreviews.has(trackId)) return this.trackPreviews.get(trackId);
    if (this.trackManager) {
      try {
        const built = this.trackManager.getBuiltTrack(trackId);
        if (built.preview) {
          this.trackPreviews.set(trackId, built.preview);
          return built.preview;
        }
      } catch {
        return null;
      }
    }
    return null;
  }

  getPattern(name) {
    if (this.patterns.has(name)) return this.patterns.get(name);
    const pattern = buildPattern(name);
    this.patterns.set(name, pattern);
    return pattern;
  }

  clear() {
    this.carSprites.clear();
    this.trackLayers.clear();
    this.trackPreviews.clear();
    this.patterns.clear();
    this.loaded = false;
  }
}

export default AssetLoader;
