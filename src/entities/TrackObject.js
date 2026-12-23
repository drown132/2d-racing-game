// Obstacle and decoration factory/helpers (contracts/module-contracts.md §4).
// Pure data normalization + geometry helpers: no rendering or physics imports.

export function normalizeObstacle(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Obstacle must be an object');
  const x = raw.x;
  const y = raw.y;
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Obstacle requires finite x/y');
  const kind = typeof raw.kind === 'string' && raw.kind.length > 0 ? raw.kind : 'obstacle';
  if (raw.shape === 'rect') {
    const width = raw.width;
    const height = raw.height;
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      throw new Error('Rect obstacle requires positive width/height');
    }
    return {
      shape: 'rect',
      x,
      y,
      width,
      height,
      rotation: Number.isFinite(raw.rotation) ? raw.rotation : 0,
      kind,
    };
  }
  const radius = raw.radius;
  if (!Number.isFinite(radius) || radius <= 0) {
    throw new Error('Circle obstacle requires positive radius');
  }
  return { shape: 'circle', x, y, radius, kind };
}

export function normalizeDecoration(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Decoration must be an object');
  const x = raw.x;
  const y = raw.y;
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Decoration requires finite x/y');
  const kind = typeof raw.kind === 'string' && raw.kind.length > 0 ? raw.kind : 'decoration';
  const layer = Number.isFinite(raw.layer) ? raw.layer : 5;
  const out = { layer, kind, x, y };
  for (const key of Object.keys(raw)) {
    if (key === 'layer' || key === 'kind' || key === 'x' || key === 'y') continue;
    out[key] = raw[key];
  }
  if (out.width !== undefined && !Number.isFinite(out.width)) throw new Error('Decoration width invalid');
  if (out.height !== undefined && !Number.isFinite(out.height)) throw new Error('Decoration height invalid');
  if (out.radius !== undefined && !Number.isFinite(out.radius)) throw new Error('Decoration radius invalid');
  if (out.rotation === undefined) out.rotation = 0;
  return out;
}

export const createObstacle = normalizeObstacle;
export const createDecoration = normalizeDecoration;

export function isCircleObstacle(obstacle) {
  return obstacle && obstacle.shape === 'circle';
}

export function obstacleBoundingRadius(obstacle) {
  if (obstacle.shape === 'circle') return obstacle.radius;
  return Math.hypot(obstacle.width / 2, obstacle.height / 2);
}

export function obstacleBounds(obstacle) {
  if (obstacle.shape === 'circle') {
    return {
      minX: obstacle.x - obstacle.radius,
      minY: obstacle.y - obstacle.radius,
      maxX: obstacle.x + obstacle.radius,
      maxY: obstacle.y + obstacle.radius,
    };
  }
  const r = obstacleBoundingRadius(obstacle);
  return {
    minX: obstacle.x - r,
    minY: obstacle.y - r,
    maxX: obstacle.x + r,
    maxY: obstacle.y + r,
  };
}
