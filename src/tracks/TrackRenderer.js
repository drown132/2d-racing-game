// Theme-driven static track renderer (contracts/module-contracts.md §4).
// Consumes BuiltTrack + TrackObject draw data only; renders layers 1-6 into one
// cached offscreen canvas. One routine handles all five track themes via
// definition.theme; there are no per-track drawing branches.

import defaultConfig from '../config/index.js';

export const PREVIEW_WIDTH = 320;
export const PREVIEW_HEIGHT = 200;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function lcg(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function offsetPoint(sample, offset) {
  return {
    x: sample.x - sample.tangentY * offset,
    y: sample.y + sample.tangentX * offset,
  };
}

function traceCenterline(ctx, samples) {
  ctx.beginPath();
  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i];
    if (i === 0) ctx.moveTo(s.x, s.y);
    else ctx.lineTo(s.x, s.y);
  }
  ctx.closePath();
}

function traceOffsetLoop(ctx, samples, offset) {
  ctx.beginPath();
  for (let i = 0; i < samples.length; i += 1) {
    const p = offsetPoint(samples[i], offset);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
}

function traceRoadPolygon(ctx, samples, half) {
  const n = samples.length;
  ctx.beginPath();
  for (let i = 0; i < n; i += 1) {
    const p = offsetPoint(samples[i], half);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  for (let i = n - 1; i >= 0; i -= 1) {
    const p = offsetPoint(samples[i], -half);
    ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
}

function traceOffsetStrokePath(ctx, samples, offset) {
  ctx.beginPath();
  for (let i = 0; i < samples.length; i += 1) {
    const p = offsetPoint(samples[i], offset);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
}

function fillSideQuad(ctx, a, b, side, inner, outer, color) {
  const nax = -a.tangentY * side;
  const nay = a.tangentX * side;
  const nbx = -b.tangentY * side;
  const nby = b.tangentX * side;
  ctx.beginPath();
  ctx.moveTo(a.x + nax * inner, a.y + nay * inner);
  ctx.lineTo(b.x + nbx * inner, b.y + nby * inner);
  ctx.lineTo(b.x + nbx * outer, b.y + nby * outer);
  ctx.lineTo(a.x + nax * outer, a.y + nay * outer);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function obstacleColours(kind, theme) {
  switch (kind) {
    case 'barrel':
      return { base: '#b5502f', light: '#e69266', dark: '#4a2114', ring: '#2f3034' };
    case 'tank':
      return { base: '#7c8792', light: '#bcc5cd', dark: '#353d46', ring: '#2a3138' };
    case 'crate':
      return { base: '#a97a45', light: '#d2a56e', dark: '#4f351d', ring: '#5a3c1f' };
    case 'boulder':
      return { base: '#8c7355', light: '#b59c7d', dark: '#46392a', ring: '#3c3024' };
    case 'hydrant':
      return { base: '#c73a34', light: '#f08a7c', dark: '#521713', ring: '#3a1210' };
    case 'barrier-drum':
      return { base: '#e07a22', light: '#ffc06a', dark: '#5d2f0b', ring: '#f2f4f6' };
    case 'tire-stack':
      return { base: '#26282c', light: '#4b4f56', dark: '#101114', ring: '#838992' };
    case 'barrel-drum':
      return { base: '#b5502f', light: '#e69266', dark: '#4a2114', ring: '#2f3034' };
    case 'neon-pylon':
      return {
        base: '#16243a',
        light: theme.accent || '#1de4ff',
        dark: '#070d17',
        ring: theme.accent || '#1de4ff',
      };
    default:
      return {
        base: theme.accent || '#f5a524',
        light: '#ffe0a6',
        dark: '#4d3310',
        ring: '#2f2413',
      };
  }
}

export class TrackRenderer {
  constructor({ config: cfg = defaultConfig, canvasFactory = null } = {}) {
    this.config = cfg;
    this.canvasFactory = canvasFactory;
  }

  _createCanvas(width, height) {
    if (typeof this.canvasFactory === 'function') {
      const canvas = this.canvasFactory(width, height);
      if (canvas) return canvas;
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

  renderStaticLayer(builtTrack) {
    if (!builtTrack || !Array.isArray(builtTrack.samples) || builtTrack.samples.length < 3) {
      return null;
    }
    const world = builtTrack.world || this.config.gameplay.world;
    const canvas = this._createCanvas(world.width, world.height);
    if (!canvas) return null;
    const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    if (!ctx) return null;
    if (canvas.width !== world.width) canvas.width = world.width;
    if (canvas.height !== world.height) canvas.height = world.height;
    this._paint(ctx, builtTrack, world);
    return canvas;
  }

  renderPreview(builtTrack) {
    if (!builtTrack) return null;
    const canvas = this._createCanvas(PREVIEW_WIDTH, PREVIEW_HEIGHT);
    if (!canvas) return null;
    const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    if (!ctx) return null;
    if (canvas.width !== PREVIEW_WIDTH) canvas.width = PREVIEW_WIDTH;
    if (canvas.height !== PREVIEW_HEIGHT) canvas.height = PREVIEW_HEIGHT;
    const world = builtTrack.world || this.config.gameplay.world;
    const theme = builtTrack.definition?.theme || {};
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, PREVIEW_WIDTH, PREVIEW_HEIGHT);
    ctx.fillStyle = theme.background || '#10151c';
    ctx.fillRect(0, 0, PREVIEW_WIDTH, PREVIEW_HEIGHT);
    const source =
      builtTrack.staticLayer && typeof builtTrack.staticLayer === 'object'
        ? builtTrack.staticLayer
        : this.renderStaticLayer(builtTrack);
    if (source) {
      const scale = Math.min(PREVIEW_WIDTH / world.width, PREVIEW_HEIGHT / world.height);
      const width = world.width * scale;
      const height = world.height * scale;
      ctx.drawImage(source, (PREVIEW_WIDTH - width) / 2, (PREVIEW_HEIGHT - height) / 2, width, height);
    }
    return canvas;
  }

  _paint(ctx, builtTrack, world) {
    const theme = builtTrack.definition?.theme || {};
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, world.width, world.height);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    this._drawBackground(ctx, world, theme);
    this._drawRoad(ctx, builtTrack, theme);
    this._drawObstacles(ctx, builtTrack, theme);
    this._drawDecorations(ctx, builtTrack, theme);
    this._drawGridAndFinish(ctx, builtTrack, theme);
    this._drawCheckpoints(ctx, builtTrack, theme);
  }

  // Layer 1: theme-specific ground tiles / blocks / sand / neon grid.
  _drawBackground(ctx, world, theme) {
    const W = world.width;
    const H = world.height;
    const bg = theme.background || '#1a1f26';
    const alt = theme.backgroundAlt || '#232a33';
    const line = theme.tileLine || '#2c343f';
    const style = theme.style || 'industrial';
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    if (style === 'desert') {
      const band = 82;
      for (let y = 0; y < H; y += band) {
        ctx.fillStyle = (Math.floor(y / band) % 2 === 0) ? bg : alt;
        ctx.fillRect(0, y, W, band);
      }
      ctx.strokeStyle = line;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.55;
      for (let row = 0; row < 8; row += 1) {
        const baseY = 60 + row * 125;
        ctx.beginPath();
        for (let x = 0; x <= W; x += 40) {
          const y = baseY + Math.sin((x + row * 70) / 95) * 16;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      const rand = lcg(4242);
      for (let i = 0; i < 260; i += 1) {
        const x = rand() * W;
        const y = rand() * H;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.1)';
        ctx.fillRect(x, y, 2 + rand() * 3, 2 + rand() * 2);
      }
      return;
    }

    const tile =
      style === 'technical' ? 48 : style === 'city' ? 92 : style === 'night' ? 80 : 80;
    const cols = Math.ceil(W / tile);
    const rows = Math.ceil(H / tile);

    if (style === 'city') {
      // Dark street grid with building-block fills in the gaps.
      ctx.fillStyle = alt;
      for (let gy = 0; gy < rows; gy += 1) {
        for (let gx = 0; gx < cols; gx += 1) {
          if ((gx + gy) % 2 === 0) {
            ctx.fillRect(gx * tile + 10, gy * tile + 10, tile - 20, tile - 20);
          }
        }
      }
      // Roof details: shaded ledges and rooftop vents on the blocks.
      const roofRand = lcg(8181);
      for (let gy = 0; gy < rows; gy += 1) {
        for (let gx = 0; gx < cols; gx += 1) {
          if ((gx + gy) % 2 !== 0) continue;
          const bx = gx * tile + 18;
          const by = gy * tile + 18;
          const bw = tile - 36;
          const bh = tile - 36;
          if (bw < 12 || bh < 12) continue;
          ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
          ctx.fillRect(bx, by, bw, bh * 0.42);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
          ctx.fillRect(bx, by, bw, 2);
          ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
          ctx.fillRect(bx + bw * 0.14, by + bh * 0.56, bw * 0.2, bh * 0.18);
          ctx.fillRect(bx + bw * 0.62, by + bh * 0.62, bw * 0.16, bh * 0.16);
          if (roofRand() > 0.55) {
            ctx.fillStyle = 'rgba(255, 214, 130, 0.18)';
            ctx.fillRect(bx + bw * 0.22, by + bh * 0.12, 5, 4);
            ctx.fillRect(bx + bw * 0.68, by + bh * 0.12, 5, 4);
          }
        }
      }
      ctx.strokeStyle = line;
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.8;
      for (let x = 0; x <= W; x += tile) {
        ctx.beginPath();
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, H);
        ctx.stroke();
      }
      for (let y = 0; y <= H; y += tile) {
        ctx.beginPath();
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(W, y + 0.5);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      return;
    }

    // Checker tiles for industrial / night / technical.
    const tint = style === 'technical' ? 0.55 : 0.42;
    for (let gy = 0; gy < rows; gy += 1) {
      for (let gx = 0; gx < cols; gx += 1) {
        if ((gx + gy) % 2 === 0) {
          ctx.globalAlpha = tint;
          ctx.fillStyle = alt;
          ctx.fillRect(gx * tile, gy * tile, tile, tile);
        }
      }
    }
    ctx.globalAlpha = 1;

    ctx.strokeStyle = line;
    ctx.lineWidth = style === 'technical' ? 1 : 2;
    for (let x = 0; x <= W; x += tile) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, H);
      ctx.stroke();
    }
    for (let y = 0; y <= H; y += tile) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(W, y + 0.5);
      ctx.stroke();
    }

    // Subtle ground scuffs and panel wear shared by built-up themes.
    const scuffRand = lcg(style === 'industrial' ? 1337 : style === 'technical' ? 2337 : 3337);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
    for (let i = 0; i < 90; i += 1) {
      const x = scuffRand() * W;
      const y = scuffRand() * H;
      ctx.fillRect(x, y, 4 + scuffRand() * 14, 1 + scuffRand() * 1.6);
    }
    ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
    for (let i = 0; i < 60; i += 1) {
      const x = scuffRand() * W;
      const y = scuffRand() * H;
      ctx.fillRect(x, y, 3 + scuffRand() * 9, 1.5 + scuffRand() * 2.2);
    }

    if (style === 'industrial') {
      // Rivets on tile corners and hazard corner braces.
      ctx.fillStyle = 'rgba(0,0,0,0.32)';
      for (let x = tile; x < W; x += tile) {
        for (let y = tile; y < H; y += tile) {
          ctx.beginPath();
          ctx.arc(x, y, 2.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.strokeStyle = 'rgba(245, 165, 36, 0.12)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 10; i += 1) {
        const x = ((i * 389) % (W - 120)) + 20;
        const y = ((i * 271) % (H - 120)) + 20;
        ctx.strokeRect(x, y, 84, 54);
      }
    } else if (style === 'technical') {
      ctx.strokeStyle = 'rgba(241, 245, 242, 0.18)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 16; i += 1) {
        const x = ((i * 331) % (W - 80)) + 30;
        const y = ((i * 197) % (H - 80)) + 30;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 26, y);
        ctx.moveTo(x, y - 5);
        ctx.lineTo(x, y + 5);
        ctx.stroke();
      }
    } else if (style === 'night') {
      const rand = lcg(77);
      ctx.fillStyle = theme.glow || 'rgba(29, 228, 255, 0.4)';
      for (let i = 0; i < 42; i += 1) {
        const x = rand() * W;
        const y = rand() * H;
        ctx.globalAlpha = 0.25 + rand() * 0.35;
        ctx.beginPath();
        ctx.arc(x, y, 1.4 + rand() * 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }

  // Layers 2-4: asphalt ribbon, edge/center markings, curbs and barriers.
  _drawRoad(ctx, builtTrack, theme) {
    const samples = builtTrack.samples;
    const n = samples.length;
    const half = builtTrack.roadWidth / 2;
    const curbWidth = 9;
    const barrierWidth = 16;
    const curbEdge = half + curbWidth;
    const barrierEdge = curbEdge + barrierWidth;

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Drop shadow beneath the whole track structure.
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.lineWidth = (barrierEdge + 7) * 2;
    traceCenterline(ctx, samples);
    ctx.stroke();

    // Barrier base band.
    ctx.strokeStyle = theme.barrierB || '#f2f4f6';
    ctx.lineWidth = barrierEdge * 2;
    traceCenterline(ctx, samples);
    ctx.stroke();

    // Curb base band.
    ctx.strokeStyle = theme.curbB || '#f2f4f6';
    ctx.lineWidth = curbEdge * 2;
    traceCenterline(ctx, samples);
    ctx.stroke();

    // Asphalt surface.
    traceRoadPolygon(ctx, samples, half);
    ctx.fillStyle = theme.asphalt || '#4b5058';
    ctx.fill();

    // Alternating barrier blocks on both sides.
    const block = 3;
    for (let i = 0; i < n; i += block) {
      const a = samples[i];
      const b = samples[(i + block) % n];
      const colour =
        (Math.floor(i / block) % 2 === 0)
          ? theme.barrierA || '#d43a3a'
          : theme.barrierB || '#f2f4f6';
      fillSideQuad(ctx, a, b, 1, curbEdge, barrierEdge, colour);
      fillSideQuad(ctx, a, b, -1, curbEdge, barrierEdge, colour);
    }

    // Barrier panel joints, top-edge highlight and reflector studs add depth.
    for (let i = 0; i < n; i += block) {
      const s = samples[i];
      for (let side = -1; side <= 1; side += 2) {
        const nx = -s.tangentY * side;
        const ny = s.tangentX * side;
        const jointInnerX = s.x + nx * (curbEdge + 1);
        const jointInnerY = s.y + ny * (curbEdge + 1);
        const jointOuterX = s.x + nx * (barrierEdge - 1);
        const jointOuterY = s.y + ny * (barrierEdge - 1);
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.34)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(jointInnerX, jointInnerY);
        ctx.lineTo(jointOuterX, jointOuterY);
        ctx.stroke();
        const midX = s.x + nx * (curbEdge + barrierWidth * 0.62);
        const midY = s.y + ny * (curbEdge + barrierWidth * 0.62);
        ctx.fillStyle = theme.accent || '#f5a524';
        ctx.beginPath();
        ctx.arc(midX, midY, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 2;
    traceOffsetStrokePath(ctx, samples, barrierEdge - 3.2);
    ctx.stroke();
    traceOffsetStrokePath(ctx, samples, -(barrierEdge - 3.2));
    ctx.stroke();

    // Alternating curb segments just outside the asphalt edge.
    const curbBlock = 2;
    for (let i = 0; i < n; i += curbBlock) {
      const a = samples[i];
      const b = samples[(i + curbBlock) % n];
      const colour =
        (Math.floor(i / curbBlock) % 2 === 0)
          ? theme.curbA || '#d83a3a'
          : theme.curbB || '#f2f4f6';
      fillSideQuad(ctx, a, b, 1, half, curbEdge, colour);
      fillSideQuad(ctx, a, b, -1, half, curbEdge, colour);
    }

    // Outline outer barrier boundary + inner barrier shadow line.
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)';
    traceOffsetStrokePath(ctx, samples, barrierEdge);
    ctx.stroke();
    traceOffsetStrokePath(ctx, samples, -barrierEdge);
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.32)';
    traceOffsetStrokePath(ctx, samples, curbEdge);
    ctx.stroke();
    traceOffsetStrokePath(ctx, samples, -curbEdge);
    ctx.stroke();

    // Asphalt grain, tyre wear bands and scuff marks clipped to the road polygon.
    ctx.save();
    traceRoadPolygon(ctx, samples, half);
    ctx.clip();

    // Soft rubbered-in wear bands along the wheel tracks.
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.09)';
    ctx.lineWidth = Math.max(8, half * 0.28);
    traceOffsetStrokePath(ctx, samples, half * 0.45);
    ctx.stroke();
    traceOffsetStrokePath(ctx, samples, -(half * 0.45));
    ctx.stroke();

    // Deterministic short skid/scuff marks scattered around the racing line.
    const skidRand = lcg(5150 + Math.round(builtTrack.roadWidth * 17));
    const skidCount = clamp(Math.round(builtTrack.lapLength / 220), 6, 42);
    for (let i = 0; i < skidCount; i += 1) {
      const s = samples[Math.floor(skidRand() * n) % n];
      const side = skidRand() < 0.5 ? -1 : 1;
      const offset = (0.15 + skidRand() * 0.55) * half * side;
      const px = s.x - s.tangentY * offset;
      const py = s.y + s.tangentX * offset;
      const length = 10 + skidRand() * 26;
      const drift = (skidRand() - 0.5) * 0.35;
      const cosDrift = Math.cos(drift);
      const sinDrift = Math.sin(drift);
      const tx = s.tangentX * cosDrift - s.tangentY * sinDrift;
      const ty = s.tangentX * sinDrift + s.tangentY * cosDrift;
      ctx.strokeStyle = `rgba(14, 15, 18, ${(0.12 + skidRand() * 0.12).toFixed(3)})`;
      ctx.lineWidth = 1.6 + skidRand() * 1.8;
      ctx.beginPath();
      ctx.moveTo(px - tx * length * 0.5, py - ty * length * 0.5);
      ctx.lineTo(px + tx * length * 0.5, py + ty * length * 0.5);
      ctx.stroke();
    }

    const rand = lcg(9001 + Math.round(builtTrack.roadWidth * 13));
    const grain = clamp(Math.round((builtTrack.roadWidth * builtTrack.lapLength) / 650), 120, 1200);
    for (let i = 0; i < grain; i += 1) {
      const x = rand() * builtTrack.world.width;
      const y = rand() * builtTrack.world.height;
      const size = 1 + rand() * 2.4;
      if (i % 3 === 0) {
        ctx.fillStyle = theme.asphaltEdge || '#353a41';
        ctx.globalAlpha = 0.5;
      } else if (i % 3 === 1) {
        ctx.fillStyle = theme.asphaltAlt || '#434850';
        ctx.globalAlpha = 0.55;
      } else {
        ctx.fillStyle = theme.marking || '#eef1f4';
        ctx.globalAlpha = 0.10;
      }
      ctx.fillRect(x, y, size, size);
    }
    ctx.restore();
    ctx.globalAlpha = 1;

    // Solid white edge markings just inside the asphalt.
    ctx.strokeStyle = theme.marking || '#eef1f4';
    ctx.globalAlpha = 0.86;
    ctx.lineWidth = 3;
    traceOffsetStrokePath(ctx, samples, half - 6);
    ctx.stroke();
    traceOffsetStrokePath(ctx, samples, -(half - 6));
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Dashed centre line.
    ctx.globalAlpha = 0.34;
    ctx.lineWidth = 2.2;
    ctx.setLineDash([14, 24]);
    traceCenterline(ctx, samples);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  _drawObstacles(ctx, builtTrack, theme) {
    for (const obstacle of builtTrack.obstacles || []) {
      const colours = obstacleColours(obstacle.kind, theme);
      ctx.save();
      ctx.translate(obstacle.x, obstacle.y);
      const rotation = Number.isFinite(obstacle.rotation) ? obstacle.rotation : 0;
      if (obstacle.shape === 'rect') {
        const w = obstacle.width;
        const h = obstacle.height;
        ctx.rotate(rotation);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
        drawRoundedRect(ctx, -w / 2 + 5, -h / 2 + 6, w, h, 4);
        ctx.fill();
        const gradient = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
        gradient.addColorStop(0, colours.light);
        gradient.addColorStop(1, colours.base);
        ctx.fillStyle = gradient;
        drawRoundedRect(ctx, -w / 2, -h / 2, w, h, 4);
        ctx.fill();
        ctx.strokeStyle = colours.dark;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.strokeStyle = colours.ring;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-w / 2 + 5, -h / 2 + 5);
        ctx.lineTo(w / 2 - 5, h / 2 - 5);
        ctx.moveTo(w / 2 - 5, -h / 2 + 5);
        ctx.lineTo(-w / 2 + 5, h / 2 - 5);
        ctx.stroke();
      } else {
        const r = obstacle.radius;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
        ctx.beginPath();
        ctx.arc(4, 5, r, 0, Math.PI * 2);
        ctx.fill();

        const gradient = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.12, 0, 0, r);
        gradient.addColorStop(0, colours.light);
        gradient.addColorStop(0.62, colours.base);
        gradient.addColorStop(1, colours.dark);
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = colours.dark;
        ctx.lineWidth = 3;
        ctx.stroke();

        if (obstacle.kind === 'neon-pylon') {
          ctx.strokeStyle = colours.ring;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.58, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = colours.light;
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.2, 0, Math.PI * 2);
          ctx.fill();
        } else if (obstacle.kind === 'crate') {
          ctx.strokeStyle = colours.ring;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(-r * 0.62, -r * 0.62);
          ctx.lineTo(r * 0.62, r * 0.62);
          ctx.moveTo(r * 0.62, -r * 0.62);
          ctx.lineTo(-r * 0.62, r * 0.62);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
          ctx.stroke();
        } else if (obstacle.kind === 'boulder') {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
          ctx.beginPath();
          ctx.arc(-r * 0.3, -r * 0.3, r * 0.36, 0, Math.PI * 2);
          ctx.fill();
        } else if (obstacle.kind === 'barrier-drum') {
          ctx.strokeStyle = colours.ring;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.64, 0, Math.PI * 2);
          ctx.stroke();
        } else if (obstacle.kind === 'tire-stack') {
          ctx.strokeStyle = colours.ring;
          ctx.lineWidth = 2;
          for (const scale of [0.74, 0.48]) {
            ctx.beginPath();
            ctx.arc(0, 0, r * scale, 0, Math.PI * 2);
            ctx.stroke();
          }
        } else if (obstacle.kind === 'tank') {
          ctx.strokeStyle = colours.ring;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = colours.light;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(-r * 0.34, 0);
          ctx.lineTo(r * 0.34, 0);
          ctx.moveTo(0, -r * 0.34);
          ctx.lineTo(0, r * 0.34);
          ctx.stroke();
        } else {
          ctx.strokeStyle = colours.ring;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.7, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  _drawDecorations(ctx, builtTrack, theme) {
    const decorations = (builtTrack.decorations || [])
      .slice()
      .sort((a, b) => (a.layer ?? 5) - (b.layer ?? 5));
    for (const deco of decorations) {
      this._drawDecoration(ctx, deco, theme);
    }
  }

  _drawDecoration(ctx, deco, theme) {
    const rotation = Number.isFinite(deco.rotation) ? deco.rotation : 0;
    const color = deco.color || theme.accent || '#6d7782';
    ctx.save();
    ctx.translate(deco.x, deco.y);
    switch (deco.kind) {
      case 'container': {
        const w = deco.width || 120;
        const h = deco.height || 54;
        ctx.rotate(rotation);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.fillRect(-w / 2 + 6, -h / 2 + 7, w, h);
        ctx.fillStyle = color;
        ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.4)';
        ctx.lineWidth = 2;
        ctx.strokeRect(-w / 2, -h / 2, w, h);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.lineWidth = 1.5;
        for (let x = -w / 2 + 8; x < w / 2; x += 9) {
          ctx.beginPath();
          ctx.moveTo(x, -h / 2 + 3);
          ctx.lineTo(x, h / 2 - 3);
          ctx.stroke();
        }
        break;
      }
      case 'tank': {
        const r = deco.radius || 34;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.beginPath();
        ctx.arc(5, 6, r, 0, Math.PI * 2);
        ctx.fill();
        const gradient = ctx.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.1, 0, 0, r);
        gradient.addColorStop(0, '#aeb7c0');
        gradient.addColorStop(0.65, color);
        gradient.addColorStop(1, '#313840');
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#2b3239';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.25)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.66, 0, Math.PI * 2);
        ctx.stroke();
        break;
      }
      case 'crate': {
        const size = deco.size || 32;
        ctx.rotate(rotation);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.fillRect(-size / 2 + 4, -size / 2 + 5, size, size);
        ctx.fillStyle = '#a97a45';
        ctx.fillRect(-size / 2, -size / 2, size, size);
        ctx.strokeStyle = '#5a3c1f';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(-size / 2, -size / 2, size, size);
        ctx.beginPath();
        ctx.moveTo(-size / 2, -size / 2);
        ctx.lineTo(size / 2, size / 2);
        ctx.moveTo(size / 2, -size / 2);
        ctx.lineTo(-size / 2, size / 2);
        ctx.stroke();
        break;
      }
      case 'pipe': {
        const w = deco.width || 100;
        const h = deco.height || 18;
        ctx.rotate(rotation);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.fillRect(-w / 2 + 4, -h / 2 + 5, w, h);
        const gradient = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
        gradient.addColorStop(0, '#8b949d');
        gradient.addColorStop(0.5, '#5e6770');
        gradient.addColorStop(1, '#3a4148');
        ctx.fillStyle = gradient;
        ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.strokeStyle = '#2e343a';
        ctx.lineWidth = 2;
        ctx.strokeRect(-w / 2, -h / 2, w, h);
        ctx.fillStyle = '#4a525a';
        ctx.beginPath();
        ctx.ellipse(-w / 2, 0, 4, h / 2, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'barrel': {
        const r = deco.radius || 14;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
        ctx.beginPath();
        ctx.arc(3, 4, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#b5502f';
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#4a2114';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.strokeStyle = '#e69266';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
        ctx.stroke();
        break;
      }
      case 'industrial-tile': {
        const w = deco.width || 130;
        const h = deco.height || 100;
        ctx.rotate(rotation);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
        ctx.fillRect(-w / 2 + 5, -h / 2 + 6, w, h);
        ctx.fillStyle = theme.backgroundAlt || '#232a33';
        ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.strokeStyle = theme.tileLine || '#2c343f';
        ctx.lineWidth = 3;
        ctx.strokeRect(-w / 2, -h / 2, w, h);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, -h / 2);
        ctx.lineTo(0, h / 2);
        ctx.moveTo(-w / 2, 0);
        ctx.lineTo(w / 2, 0);
        ctx.stroke();
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        for (const sx of [-1, 1]) {
          for (const sy of [-1, 1]) {
            ctx.beginPath();
            ctx.arc((sx * w) / 2 - sx * 9, (sy * h) / 2 - sy * 9, 2.4, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        break;
      }
      case 'hazard-stripe': {
        const w = deco.width || 26;
        const h = deco.height || 120;
        ctx.rotate(rotation);
        ctx.fillStyle = '#f5c542';
        ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.save();
        ctx.beginPath();
        ctx.rect(-w / 2, -h / 2, w, h);
        ctx.clip();
        ctx.strokeStyle = '#181a1d';
        ctx.lineWidth = 8;
        for (let y = -h / 2 - w; y < h / 2 + w; y += 22) {
          ctx.beginPath();
          ctx.moveTo(-w / 2, y);
          ctx.lineTo(w / 2, y + w);
          ctx.stroke();
        }
        ctx.restore();
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.lineWidth = 2;
        ctx.strokeRect(-w / 2, -h / 2, w, h);
        break;
      }
      case 'building': {
        const w = deco.width || 160;
        const h = deco.height || 100;
        ctx.rotate(rotation);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
        ctx.fillRect(-w / 2 + 7, -h / 2 + 8, w, h);
        ctx.fillStyle = color;
        ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(-w / 2, -h / 2, w, h);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(-w / 2 + 9, -h / 2 + 9, w - 18, h - 18);
        ctx.fillStyle = 'rgba(255, 214, 130, 0.55)';
        for (let wx = -w / 2 + 18; wx < w / 2 - 22; wx += 26) {
          for (let wy = -h / 2 + 18; wy < h / 2 - 20; wy += 22) {
            if ((Math.round(wx + wy) + w) % 3 !== 0) ctx.fillRect(wx, wy, 10, 8);
          }
        }
        break;
      }
      case 'streetlight': {
        const angle = Number.isFinite(deco.angle) ? deco.angle : 0;
        ctx.fillStyle = 'rgba(255, 214, 130, 0.12)';
        ctx.beginPath();
        ctx.arc(0, 0, 34, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#59636e';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(angle) * 22, Math.sin(angle) * 22);
        ctx.stroke();
        ctx.fillStyle = '#ffe6a8';
        ctx.beginPath();
        ctx.arc(0, 0, 6, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'cactus': {
        const s = deco.size || 34;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
        ctx.beginPath();
        ctx.ellipse(4, 6, s * 0.32, s * 0.28, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#4b7a4a';
        drawRoundedRect(ctx, -s * 0.13, -s * 0.5, s * 0.26, s, s * 0.12);
        ctx.fill();
        drawRoundedRect(ctx, -s * 0.46, -s * 0.16, s * 0.24, s * 0.5, s * 0.1);
        ctx.fill();
        drawRoundedRect(ctx, s * 0.2, -s * 0.3, s * 0.24, s * 0.52, s * 0.1);
        ctx.fill();
        break;
      }
      case 'rock': {
        const r = deco.radius || 34;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
        ctx.beginPath();
        ctx.ellipse(5, 6, r, r * 0.8, 0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.ellipse(0, 0, r, r * 0.8, 0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
        ctx.beginPath();
        ctx.ellipse(-r * 0.25, -r * 0.22, r * 0.42, r * 0.3, 0.2, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'neon-sign':
      case 'neon-grid': {
        const w = deco.width || 140;
        const h = deco.height || 48;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.fillRect(-w / 2 + 4, -h / 2 + 5, w, h);
        if (deco.kind === 'neon-grid') {
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.5;
          const stepX = Math.max(16, w / 8);
          const stepY = Math.max(16, h / 4);
          ctx.beginPath();
          for (let x = -w / 2; x <= w / 2; x += stepX) {
            ctx.moveTo(x, -h / 2);
            ctx.lineTo(x, h / 2);
          }
          for (let y = -h / 2; y <= h / 2; y += stepY) {
            ctx.moveTo(-w / 2, y);
            ctx.lineTo(w / 2, y);
          }
          ctx.stroke();
        } else {
          ctx.strokeStyle = color;
          ctx.lineWidth = 4;
          ctx.strokeRect(-w / 2, -h / 2, w, h);
          ctx.lineWidth = 2.5;
          ctx.globalAlpha = 0.75;
          ctx.beginPath();
          ctx.moveTo(-w / 2 + 18, 0);
          ctx.lineTo(w / 2 - 22, 0);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
        break;
      }
      case 'floodlight': {
        ctx.fillStyle = 'rgba(200, 225, 255, 0.1)';
        ctx.beginPath();
        ctx.arc(0, 0, 54, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#3b4a5f';
        ctx.fillRect(-4, -4, 8, 8);
        ctx.fillStyle = '#e8f3ff';
        ctx.beginPath();
        ctx.arc(0, 0, 7, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'grandstand':
      case 'pit-board': {
        const w = deco.width || 160;
        const h = deco.height || 50;
        ctx.rotate(rotation);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.fillRect(-w / 2 + 5, -h / 2 + 6, w, h);
        ctx.fillStyle = color;
        ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.lineWidth = 2;
        ctx.strokeRect(-w / 2, -h / 2, w, h);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
        const rows = Math.max(2, Math.round(h / 18));
        for (let r = 1; r < rows; r += 1) {
          ctx.fillRect(-w / 2 + 6, -h / 2 + (r * h) / rows, w - 12, 2);
        }
        break;
      }
      case 'kerb': {
        const w = deco.width || 120;
        const h = deco.height || 24;
        ctx.rotate(rotation);
        const cells = 6;
        const cellW = w / cells;
        for (let c = 0; c < cells; c += 1) {
          ctx.fillStyle = c % 2 === 0 ? '#e04f3f' : '#f5f5f2';
          ctx.fillRect(-w / 2 + c * cellW, -h / 2, cellW, h);
        }
        break;
      }
      case 'tire-wall': {
        const w = deco.width || 90;
        const h = deco.height || 22;
        ctx.rotate(rotation);
        const count = Math.max(2, Math.round(w / 16));
        for (let i = 0; i < count; i += 1) {
          const x = -w / 2 + (i + 0.5) * (w / count);
          ctx.fillStyle = '#1f2226';
          ctx.beginPath();
          ctx.arc(x, 0, h / 2, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#4b4f56';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(x, 0, h / 3.2, 0, Math.PI * 2);
          ctx.stroke();
        }
        break;
      }
      case 'cone-row': {
        const w = deco.width || 120;
        ctx.rotate(rotation);
        const count = Math.max(2, Math.round(w / 22));
        for (let i = 0; i < count; i += 1) {
          const x = -w / 2 + (i + 0.5) * (w / count);
          ctx.fillStyle = '#f08a2b';
          ctx.beginPath();
          ctx.moveTo(x, -10);
          ctx.lineTo(x + 6, 8);
          ctx.lineTo(x - 6, 8);
          ctx.closePath();
          ctx.fill();
        }
        break;
      }
      default: {
        if (deco.radius) {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(0, 0, deco.radius, 0, Math.PI * 2);
          ctx.fill();
        } else if (deco.width && deco.height) {
          ctx.rotate(rotation);
          ctx.fillStyle = color;
          ctx.fillRect(-deco.width / 2, -deco.height / 2, deco.width, deco.height);
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
          ctx.lineWidth = 2;
          ctx.strokeRect(-deco.width / 2, -deco.height / 2, deco.width, deco.height);
        }
        break;
      }
    }
    ctx.restore();
  }

  // Layer 6: starting grid boxes, checkered finish line, gate posts.
  _drawGridAndFinish(ctx, builtTrack, theme) {
    const marking = theme.marking || '#eef1f4';
    const grid = builtTrack.gridSlots || [];
    for (const slot of grid) {
      ctx.save();
      ctx.translate(slot.x, slot.y);
      ctx.rotate(slot.angle || 0);
      ctx.strokeStyle = marking;
      ctx.globalAlpha = 0.32;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-22, -13);
      ctx.lineTo(24, -13);
      ctx.lineTo(24, 13);
      ctx.lineTo(-22, 13);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.restore();
    }

    const finish = (builtTrack.gates || [])[0];
    if (!finish) return;
    const a = finish.a;
    const b = finish.b;
    const forward = finish.forward || { x: 0, y: 0 };
    const cols = 12;
    const rows = 2;
    const depth = 20;
    const crossX = (b.x - a.x) / cols;
    const crossY = (b.y - a.y) / cols;
    const rowX = (forward.x * depth) / rows;
    const rowY = (forward.y * depth) / rows;
    const originX = a.x - rowX * (rows / 2);
    const originY = a.y - rowY * (rows / 2);

    ctx.save();
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const x0 = originX + crossX * c + rowX * r;
        const y0 = originY + crossY * c + rowY * r;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x0 + crossX, y0 + crossY);
        ctx.lineTo(x0 + crossX + rowX, y0 + crossY + rowY);
        ctx.lineTo(x0 + rowX, y0 + rowY);
        ctx.closePath();
        ctx.fillStyle = (r + c) % 2 === 0 ? '#f7f9fb' : '#14181e';
        ctx.fill();
      }
    }
    ctx.strokeStyle = marking;
    ctx.lineWidth = 2.5;
    // Border around the checkered band.
    ctx.beginPath();
    ctx.moveTo(originX, originY);
    ctx.lineTo(originX + crossX * cols, originY + crossY * cols);
    ctx.lineTo(originX + crossX * cols + rowX * rows, originY + crossY * cols + rowY * rows);
    ctx.lineTo(originX + rowX * rows, originY + rowY * rows);
    ctx.closePath();
    ctx.stroke();

    // Gate posts.
    for (const post of [a, b]) {
      ctx.fillStyle = theme.accent || '#f5a524';
      ctx.beginPath();
      ctx.arc(post.x, post.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#14181e';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawCheckpoints(ctx, builtTrack, theme) {
    const gates = builtTrack.gates || [];
    for (let i = 1; i < gates.length; i += 1) {
      const gate = gates[i];
      const marking = theme.marking || '#eef1f4';
      ctx.save();
      ctx.globalAlpha = 0.2;
      ctx.strokeStyle = marking;
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 10]);
      ctx.beginPath();
      ctx.moveTo(gate.a.x, gate.a.y);
      ctx.lineTo(gate.b.x, gate.b.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.3;
      const midX = (gate.a.x + gate.b.x) / 2;
      const midY = (gate.a.y + gate.b.y) / 2;
      const fx = gate.forward?.x || 0;
      const fy = gate.forward?.y || 0;
      ctx.strokeStyle = theme.accent || marking;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(midX - fx * 8 - fy * 7, midY - fy * 8 + fx * 7);
      ctx.lineTo(midX + fx * 4, midY + fy * 4);
      ctx.lineTo(midX - fx * 8 + fy * 7, midY - fy * 8 - fx * 7);
      ctx.stroke();
      ctx.restore();
    }
  }
}

export default TrackRenderer;
