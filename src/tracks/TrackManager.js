// Track geometry builder and cache (contracts/module-contracts.md §4).
// Builds smoothed centerline, arc-length samples, wall segments, gates, grid slots,
// obstacles, decorations and AI waypoints from data-only TrackData definitions.

import config from '../config/index.js';
import { TRACK_LIST, TRACKS } from './TrackData.js';
import { normalizeObstacle, normalizeDecoration } from '../entities/TrackObject.js';
import { buildWaypoints } from '../ai/WaypointSystem.js';

const SAMPLE_COUNT = 240;
const CATMULL_SUBDIV = 24;

function finite(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function catmullRomClosed(points) {
  const n = points.length;
  const raw = [];
  for (let i = 0; i < n; i += 1) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    for (let s = 0; s < CATMULL_SUBDIV; s += 1) {
      const t = s / CATMULL_SUBDIV;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
          (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const y =
        0.5 *
        (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      raw.push([x, y]);
    }
  }
  return raw;
}

function cumulativeClosed(raw) {
  const cum = [0];
  for (let i = 1; i <= raw.length; i += 1) {
    const a = raw[i - 1];
    const b = raw[i % raw.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  return cum;
}

function resampleClosed(raw, count) {
  const cum = cumulativeClosed(raw);
  const total = cum[cum.length - 1];
  const pts = [];
  let seg = 0;
  for (let k = 0; k < count; k += 1) {
    const target = (k / count) * total;
    while (seg < raw.length - 1 && cum[seg + 1] < target) seg += 1;
    const a = raw[seg];
    const b = raw[(seg + 1) % raw.length];
    const segLen = cum[seg + 1] - cum[seg];
    const t = segLen > 1e-9 ? (target - cum[seg]) / segLen : 0;
    pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return { pts, total };
}

function buildSamples(pts) {
  const n = pts.length;
  const samples = [];
  let lapLength = 0;
  for (let i = 0; i < n; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    lapLength += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  const ds = lapLength / n;
  const tangents = [];
  for (let i = 0; i < n; i += 1) {
    const prev = pts[(i - 1 + n) % n];
    const next = pts[(i + 1) % n];
    let tx = next[0] - prev[0];
    let ty = next[1] - prev[1];
    const len = Math.hypot(tx, ty) || 1;
    tangents.push([tx / len, ty / len]);
  }
  for (let i = 0; i < n; i += 1) {
    const prevT = tangents[(i - 1 + n) % n];
    const nextT = tangents[(i + 1) % n];
    let dHeading = Math.atan2(nextT[1], nextT[0]) - Math.atan2(prevT[1], prevT[0]);
    while (dHeading > Math.PI) dHeading -= Math.PI * 2;
    while (dHeading < -Math.PI) dHeading += Math.PI * 2;
    const curvature = Math.abs(dHeading) / (2 * ds);
    samples.push({
      x: pts[i][0],
      y: pts[i][1],
      tangentX: tangents[i][0],
      tangentY: tangents[i][1],
      arcLength: i * ds,
      curvature,
    });
  }
  return { samples, lapLength };
}

function pointAtArc(samples, lapLength, arc) {
  const n = samples.length;
  const normalized = ((arc % lapLength) + lapLength) % lapLength;
  const ds = lapLength / n;
  const exact = normalized / ds;
  const i0 = Math.floor(exact) % n;
  const i1 = (i0 + 1) % n;
  const f = exact - Math.floor(exact);
  const a = samples[i0];
  const b = samples[i1];
  const x = a.x + (b.x - a.x) * f;
  const y = a.y + (b.y - a.y) * f;
  let tx = a.tangentX + (b.tangentX - a.tangentX) * f;
  let ty = a.tangentY + (b.tangentY - a.tangentY) * f;
  const len = Math.hypot(tx, ty) || 1;
  tx /= len;
  ty /= len;
  return { x, y, tangentX: tx, tangentY: ty };
}

// Offset wall vertices from the centreline. On tight hairpins the inner offset
// can fold back on itself because the corner radius is smaller than half the
// road width; those reversed runs are bridged with a chord so cars cannot get
// trapped in a pocket between overlapping wall segments.
function buildWallPoints(samples, half, side) {
  const n = samples.length;
  const points = samples.map((sample) =>
    side === 'left'
      ? { x: sample.x - sample.tangentY * half, y: sample.y + sample.tangentX * half }
      : { x: sample.x + sample.tangentY * half, y: sample.y - sample.tangentX * half },
  );

  const reversed = new Array(n).fill(false);
  for (let i = 0; i < n; i += 1) {
    const a = samples[i];
    const b = samples[(i + 1) % n];
    const p = points[i];
    const q = points[(i + 1) % n];
    const tx = b.x - a.x;
    const ty = b.y - a.y;
    const ox = q.x - p.x;
    const oy = q.y - p.y;
    const denom = Math.hypot(tx, ty) * Math.hypot(ox, oy);
    if (denom < 1e-9) continue;
    reversed[i] = (tx * ox + ty * oy) / denom < 0;
  }

  let i = 0;
  while (i < n) {
    if (!reversed[i]) {
      i += 1;
      continue;
    }
    let end = i;
    while (end + 1 < n && reversed[end + 1]) end += 1;

    const before = points[(i - 1 + n) % n];
    const after = points[(end + 2) % n];
    const count = end - i + 2;
    for (let k = 1; k <= count; k += 1) {
      const t = k / (count + 1);
      const index = (i + k - 1) % n;
      points[index] = {
        x: before.x + (after.x - before.x) * t,
        y: before.y + (after.y - before.y) * t,
      };
    }
    i = end + 2;
  }
  return points;
}

function wallSegmentsFromPoints(points, side) {
  return points.map((point, index) => {
    const next = points[(index + 1) % points.length];
    return {
      ax: point.x,
      ay: point.y,
      bx: next.x,
      by: next.y,
      index,
      side,
      minX: Math.min(point.x, next.x),
      minY: Math.min(point.y, next.y),
      maxX: Math.max(point.x, next.x),
      maxY: Math.max(point.y, next.y),
    };
  });
}

function validateDefinition(definition, cfg) {
  if (!definition || typeof definition !== 'object') throw new Error('Track definition must be an object');
  if (typeof definition.id !== 'string' || definition.id.length === 0) throw new Error('Track requires id');
  if (!Array.isArray(definition.centerline) || definition.centerline.length < 4) {
    throw new Error(`Track ${definition.id} requires at least 4 centerline points`);
  }
  const world = cfg.gameplay.world;
  const worldW = definition.world?.width ?? world.width;
  const worldH = definition.world?.height ?? world.height;
  if (!finite(worldW) || !finite(worldH) || worldW <= 0 || worldH <= 0) {
    throw new Error(`Track ${definition.id} has invalid world bounds`);
  }
  for (const point of definition.centerline) {
    if (!Array.isArray(point) || point.length < 2 || !finite(point[0]) || !finite(point[1])) {
      throw new Error(`Track ${definition.id} has a non-finite centerline point`);
    }
    if (point[0] < 0 || point[0] > worldW || point[1] < 0 || point[1] > worldH) {
      throw new Error(`Track ${definition.id} centerline point out of bounds`);
    }
  }
  if (!finite(definition.roadWidth) || definition.roadWidth <= 0 || definition.roadWidth >= Math.min(worldW, worldH)) {
    throw new Error(`Track ${definition.id} has invalid roadWidth`);
  }
  const checkpointCount = Number.isInteger(definition.checkpointCount) ? definition.checkpointCount : 8;
  if (checkpointCount < 1 || checkpointCount > 32) {
    throw new Error(`Track ${definition.id} has invalid checkpointCount`);
  }
}

export function buildTrack(definition, cfg = config) {
  validateDefinition(definition, cfg);
  const raw = catmullRomClosed(definition.centerline);
  const { pts } = resampleClosed(raw, SAMPLE_COUNT);
  const { samples, lapLength } = buildSamples(pts);
  const roadWidth = definition.roadWidth;
  const half = roadWidth / 2;
  const world = cfg.gameplay.world;
  const worldW = definition.world?.width ?? world.width;
  const worldH = definition.world?.height ?? world.height;

  // Walls offset from centerline samples with cached bounds.
  const leftWallSegments = wallSegmentsFromPoints(
    buildWallPoints(samples, half, 'left'),
    'left',
  );
  const rightWallSegments = wallSegmentsFromPoints(
    buildWallPoints(samples, half, 'right'),
    'right',
  );

  // Gates: gate 0 finish at arc 0, checkpoints evenly spaced around the lap.
  const checkpointCount = Number.isInteger(definition.checkpointCount) ? definition.checkpointCount : 8;
  const gates = [];
  const makeGate = (index, kind, arc) => {
    const p = pointAtArc(samples, lapLength, arc);
    const nx = -p.tangentY;
    const ny = p.tangentX;
    return {
      index,
      kind,
      a: { x: p.x + nx * half, y: p.y + ny * half },
      b: { x: p.x - nx * half, y: p.y - ny * half },
      forward: { x: p.tangentX, y: p.tangentY },
      arcLength: arc,
      width: roadWidth,
    };
  };
  gates.push(makeGate(0, 'finish', 0));
  for (let k = 1; k <= checkpointCount; k += 1) {
    gates.push(makeGate(k, 'checkpoint', (k * lapLength) / (checkpointCount + 1)));
  }

  // Grid slots: 6 staggered start positions behind the finish line.
  const physics = cfg.gameplay.physics;
  const gridSlots = [];
  for (let i = 0; i < 6; i += 1) {
    const row = Math.floor(i / 2);
    const col = i % 2;
    const arc = ((lapLength - (physics.startArcOffset + row * physics.gridSpacing)) % lapLength + lapLength) % lapLength;
    const p = pointAtArc(samples, lapLength, arc);
    const nx = -p.tangentY;
    const ny = p.tangentX;
    const lateral = (col === 0 ? -1 : 1) * roadWidth * physics.gridLateralRatio;
    gridSlots.push({
      slot: i,
      x: p.x + nx * lateral,
      y: p.y + ny * lateral,
      angle: Math.atan2(p.tangentY, p.tangentX),
      arcLength: arc,
    });
  }

  const obstacles = (definition.obstacles || []).map((o) => normalizeObstacle(o));
  for (const obstacle of obstacles) {
    const pad = obstacle.shape === 'circle' ? obstacle.radius : Math.hypot(obstacle.width / 2, obstacle.height / 2);
    if (
      obstacle.x - pad < -pad ||
      obstacle.y - pad < -pad ||
      obstacle.x + pad > worldW + pad ||
      obstacle.y + pad > worldH + pad
    ) {
      throw new Error(`Track ${definition.id} obstacle out of bounds`);
    }
  }
  const decorations = (definition.decorations || []).map((d) => normalizeDecoration(d));

  const built = {
    id: definition.id,
    definition,
    world: { width: worldW, height: worldH },
    roadWidth,
    samples,
    lapLength,
    leftWallSegments,
    rightWallSegments,
    gates,
    gridSlots,
    waypoints: [],
    obstacles,
    decorations,
    staticLayer: null,
    preview: null,
  };
  built.waypoints = buildWaypoints(built, cfg);
  return built;
}

export class TrackManager {
  constructor({ config: cfg = config, definitions = TRACK_LIST, definitionMap = TRACKS } = {}) {
    this.config = cfg;
    this.definitions = definitions;
    this.definitionMap = definitionMap;
    this.cache = new Map();
  }

  getTrackIds() {
    return this.definitions.map((t) => t.id);
  }

  getDefinition(id) {
    return this.definitionMap[id] || null;
  }

  getBuiltTrack(id) {
    if (this.cache.has(id)) return this.cache.get(id);
    const definition = this.getDefinition(id);
    if (!definition) throw new Error(`Unknown track id: ${id}`);
    const built = buildTrack(definition, this.config);
    this.cache.set(id, built);
    return built;
  }

  getGates(id) {
    return this.getBuiltTrack(id).gates;
  }

  getGridSlots(id) {
    return this.getBuiltTrack(id).gridSlots;
  }

  getUnlockInfo(id) {
    const definition = this.getDefinition(id);
    if (!definition) return null;
    return {
      trackId: id,
      name: definition.name,
      unlockLevel: definition.unlockLevel,
      requiredLevel: definition.unlockLevel,
      difficulty: definition.difficulty,
    };
  }
}

export default TrackManager;
