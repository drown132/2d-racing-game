// Static geometry queries over a BuiltTrack (contracts/module-contracts.md §4).
// Read-only; shared by CollisionSystem, AI and CheckpointManager. No rendering.
// Queries use allocation-free internals and a uniform spatial grid so the
// fixed-step collision solver only touches geometry near each vehicle.

export function closestPointOnSegment(px, py, ax, ay, bx, by) {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  let t = 0;
  if (lenSq > 1e-12) {
    t = ((px - ax) * abx + (py - ay) * aby) / lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  return { t, x: ax + abx * t, y: ay + aby * t };
}

// Returns null when the segments do not intersect or are parallel/degenerate.
export function segmentIntersection(ax, ay, bx, by, cx, cy, dx, dy) {
  const rx = bx - ax;
  const ry = by - ay;
  const sx = dx - cx;
  const sy = dy - cy;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-12) return null;
  const qpx = cx - ax;
  const qpy = cy - ay;
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * ry - qpy * rx) / denom;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { t, u, x: ax + rx * t, y: ay + ry * t };
}

// Swept crossing test of movement segment (prevX,prevY)->(x,y) against a gate.
// Only an intersection travelling in the gate's forward direction counts.
export function gateCrossing(prevX, prevY, x, y, gate) {
  const result = segmentIntersection(prevX, prevY, x, y, gate.a.x, gate.a.y, gate.b.x, gate.b.y);
  if (!result) return { crossed: false, x: null, y: null, t: 0 };
  const mvx = x - prevX;
  const mvy = y - prevY;
  const forwardDot = mvx * gate.forward.x + mvy * gate.forward.y;
  if (forwardDot <= 0) return { crossed: false, x: null, y: null, t: 0 };
  return { crossed: true, x: result.x, y: result.y, t: result.t, u: result.u };
}

const GRID_CELL_SIZE = 64;
const GRID_MIN_PADDING = 64;

export class TrackCollision {
  constructor(builtTrack) {
    this.builtTrack = builtTrack;
    this.samples = builtTrack.samples;
    this.lapLength = builtTrack.lapLength;
    this.roadWidth = builtTrack.roadWidth;
    this.halfRoad = builtTrack.roadWidth / 2;
    const left = Array.isArray(builtTrack.leftWallSegments) ? builtTrack.leftWallSegments : [];
    const right = Array.isArray(builtTrack.rightWallSegments) ? builtTrack.rightWallSegments : [];
    this.wallSegments = left.concat(right);
    this.obstacles = Array.isArray(builtTrack.obstacles) ? builtTrack.obstacles : [];

    // Reusable scratch objects/arrays for hot-path queries.
    this._isOnRoadScratch = {
      arcLength: 0,
      distance: 0,
      sampleIndex: 0,
      x: 0,
      y: 0,
      tangentX: 0,
      tangentY: 1,
    };
    this._wallQueryIndices = [];
    this._obstacleQueryIndices = [];
    this._queryRange = { x0: 0, x1: 0, y0: 0, y1: 0 };
    this._buildGrid(builtTrack);
  }

  _buildGrid(builtTrack) {
    const world = builtTrack.world || {};
    let maxX = Number.isFinite(world.width) ? world.width : 0;
    let maxY = Number.isFinite(world.height) ? world.height : 0;
    if (maxX <= 0 || maxY <= 0) {
      maxX = 1;
      maxY = 1;
      for (const seg of this.wallSegments) {
        if (seg.maxX > maxX) maxX = seg.maxX;
        if (seg.maxY > maxY) maxY = seg.maxY;
      }
      for (const obstacle of this.obstacles) {
        const extent =
          obstacle.shape === 'circle'
            ? obstacle.radius || 0
            : Math.hypot((obstacle.width || 0) / 2, (obstacle.height || 0) / 2);
        if (obstacle.x + extent > maxX) maxX = obstacle.x + extent;
        if (obstacle.y + extent > maxY) maxY = obstacle.y + extent;
      }
      maxX += GRID_MIN_PADDING;
      maxY += GRID_MIN_PADDING;
    }

    const obstacleRadii = new Float64Array(this.obstacles.length);
    let maxObstacleBound = 0;
    for (let i = 0; i < this.obstacles.length; i += 1) {
      const obstacle = this.obstacles[i];
      const boundRadius =
        obstacle.shape === 'circle'
          ? Number.isFinite(obstacle.radius)
            ? obstacle.radius
            : 0
          : Math.hypot((obstacle.width || 0) / 2, (obstacle.height || 0) / 2);
      obstacleRadii[i] = boundRadius;
      if (boundRadius > maxObstacleBound) maxObstacleBound = boundRadius;
    }
    this._obstacleRadii = obstacleRadii;

    this._gridPadding = Math.max(GRID_MIN_PADDING, maxObstacleBound + 32);
    this._cellSize = GRID_CELL_SIZE;
    this._gridCols = Math.max(1, Math.ceil(maxX / GRID_CELL_SIZE));
    this._gridRows = Math.max(1, Math.ceil(maxY / GRID_CELL_SIZE));
    const cellCount = this._gridCols * this._gridRows;
    this._wallCells = new Array(cellCount);
    this._obstacleCells = new Array(cellCount);
    this._wallStamp = new Int32Array(this.wallSegments.length);
    this._obstacleStamp = new Int32Array(this.obstacles.length);
    this._queryStamp = 0;

    for (let i = 0; i < this.wallSegments.length; i += 1) {
      const seg = this.wallSegments[i];
      this._insertCellRange(
        this._wallCells,
        i,
        Math.min(seg.minX, seg.ax, seg.bx),
        Math.max(seg.maxX, seg.ax, seg.bx),
        Math.min(seg.minY, seg.ay, seg.by),
        Math.max(seg.maxY, seg.ay, seg.by),
      );
    }
    for (let i = 0; i < this.obstacles.length; i += 1) {
      const obstacle = this.obstacles[i];
      const boundRadius = obstacleRadii[i];
      this._insertCellRange(
        this._obstacleCells,
        i,
        obstacle.x - boundRadius,
        obstacle.x + boundRadius,
        obstacle.y - boundRadius,
        obstacle.y + boundRadius,
      );
    }
  }

  _insertCellRange(buckets, index, minX, maxX, minY, maxY) {
    const cs = this._cellSize;
    const pad = this._gridPadding;
    const cols = this._gridCols;
    const rows = this._gridRows;
    let x0 = Math.floor((minX - pad) / cs);
    let x1 = Math.floor((maxX + pad) / cs);
    let y0 = Math.floor((minY - pad) / cs);
    let y1 = Math.floor((maxY + pad) / cs);
    if (x1 < 0 || y1 < 0 || x0 >= cols || y0 >= rows) return;
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 >= cols) x1 = cols - 1;
    if (y1 >= rows) y1 = rows - 1;
    for (let cy = y0; cy <= y1; cy += 1) {
      const rowOffset = cy * cols;
      for (let cx = x0; cx <= x1; cx += 1) {
        const cell = rowOffset + cx;
        let bucket = buckets[cell];
        if (!bucket) {
          bucket = [];
          buckets[cell] = bucket;
        }
        bucket.push(index);
      }
    }
  }

  _queryCellRange(x, y, radius, out) {
    const cs = this._cellSize;
    const cols = this._gridCols;
    const rows = this._gridRows;
    let x0 = Math.floor((x - radius) / cs);
    let x1 = Math.floor((x + radius) / cs);
    let y0 = Math.floor((y - radius) / cs);
    let y1 = Math.floor((y + radius) / cs);
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 >= cols) x1 = cols - 1;
    if (y1 >= rows) y1 = rows - 1;
    if (x1 < 0 || y1 < 0 || x0 >= cols || y0 >= rows) return false;
    out.x0 = x0;
    out.x1 = x1;
    out.y0 = y0;
    out.y1 = y1;
    return true;
  }

  _fillNearbyWallIndices(x, y, radius) {
    const indices = this._wallQueryIndices;
    indices.length = 0;
    const segments = this.wallSegments;
    if (segments.length === 0) return indices;
    if (radius > this._gridPadding) {
      for (let i = 0; i < segments.length; i += 1) {
        const seg = segments[i];
        if (
          x + radius >= seg.minX &&
          x - radius <= seg.maxX &&
          y + radius >= seg.minY &&
          y - radius <= seg.maxY
        ) {
          indices.push(i);
        }
      }
      return indices;
    }
    const range = this._queryRange;
    if (!this._queryCellRange(x, y, radius, range)) return indices;
    const stamp = (this._queryStamp += 1);
    const stamps = this._wallStamp;
    const cols = this._gridCols;
    for (let cy = range.y0; cy <= range.y1; cy += 1) {
      const rowOffset = cy * cols;
      for (let cx = range.x0; cx <= range.x1; cx += 1) {
        const bucket = this._wallCells[rowOffset + cx];
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k += 1) {
          const index = bucket[k];
          if (stamps[index] === stamp) continue;
          stamps[index] = stamp;
          const seg = segments[index];
          if (
            x + radius >= seg.minX &&
            x - radius <= seg.maxX &&
            y + radius >= seg.minY &&
            y - radius <= seg.maxY
          ) {
            indices.push(index);
          }
        }
      }
    }
    if (indices.length > 1) {
      // Preserve the original left-wall then right-wall segment order.
      for (let i = 1; i < indices.length; i += 1) {
        const value = indices[i];
        let j = i - 1;
        while (j >= 0 && indices[j] > value) {
          indices[j + 1] = indices[j];
          j -= 1;
        }
        indices[j + 1] = value;
      }
    }
    return indices;
  }

  _fillNearbyObstacleIndices(x, y, radius) {
    const indices = this._obstacleQueryIndices;
    indices.length = 0;
    const obstacles = this.obstacles;
    if (obstacles.length === 0) return indices;
    if (radius > this._gridPadding) {
      for (let i = 0; i < obstacles.length; i += 1) {
        const obstacle = obstacles[i];
        const reach = radius + this._obstacleRadii[i];
        const dx = obstacle.x - x;
        const dy = obstacle.y - y;
        if (dx * dx + dy * dy <= reach * reach) indices.push(i);
      }
      return indices;
    }
    const range = this._queryRange;
    if (!this._queryCellRange(x, y, radius, range)) return indices;
    const stamp = (this._queryStamp += 1);
    const stamps = this._obstacleStamp;
    const cols = this._gridCols;
    for (let cy = range.y0; cy <= range.y1; cy += 1) {
      const rowOffset = cy * cols;
      for (let cx = range.x0; cx <= range.x1; cx += 1) {
        const bucket = this._obstacleCells[rowOffset + cx];
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k += 1) {
          const index = bucket[k];
          if (stamps[index] === stamp) continue;
          stamps[index] = stamp;
          const obstacle = obstacles[index];
          const reach = radius + this._obstacleRadii[index];
          const dx = obstacle.x - x;
          const dy = obstacle.y - y;
          if (dx * dx + dy * dy <= reach * reach) indices.push(index);
        }
      }
    }
    if (indices.length > 1) {
      for (let i = 1; i < indices.length; i += 1) {
        const value = indices[i];
        let j = i - 1;
        while (j >= 0 && indices[j] > value) {
          indices[j + 1] = indices[j];
          j -= 1;
        }
        indices[j + 1] = value;
      }
    }
    return indices;
  }

  // Returns the nearest centreline projection. Pass `out` to reuse an object
  // in hot paths (collision solver / AI) without allocating per query.
  nearestCenterlinePoint(x, y, out = null) {
    const samples = this.samples;
    const n = samples.length;
    let bestDistSq = Infinity;
    let bestX = 0;
    let bestY = 0;
    let bestT = 0;
    let bestIndex = 0;
    for (let i = 0; i < n; i += 1) {
      const a = samples[i];
      const b = samples[(i + 1) % n];
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const lenSq = abx * abx + aby * aby;
      let t = 0;
      if (lenSq > 1e-12) {
        t = ((x - a.x) * abx + (y - a.y) * aby) / lenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
      }
      const cx = a.x + abx * t;
      const cy = a.y + aby * t;
      const dx = x - cx;
      const dy = y - cy;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestX = cx;
        bestY = cy;
        bestT = t;
        bestIndex = i;
      }
    }
    const a = samples[bestIndex];
    const b = samples[(bestIndex + 1) % n];
    let tx = b.x - a.x;
    let ty = b.y - a.y;
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    const ds = this.lapLength / n;
    const result = out || {};
    result.arcLength = a.arcLength + bestT * ds;
    result.distance = Math.sqrt(bestDistSq);
    result.sampleIndex = bestIndex;
    result.x = bestX;
    result.y = bestY;
    result.tangentX = tx;
    result.tangentY = ty;
    return result;
  }

  isOnRoad(x, y) {
    return this.nearestCenterlinePoint(x, y, this._isOnRoadScratch).distance <= this.halfRoad;
  }

  // Allocation-free query: fills `out` with the nearby wall segments.
  getNearbyWallSegmentsInto(x, y, radius, out) {
    out.length = 0;
    const indices = this._fillNearbyWallIndices(x, y, radius);
    for (let i = 0; i < indices.length; i += 1) out.push(this.wallSegments[indices[i]]);
    return out;
  }

  getNearbyWallSegments(x, y, radius) {
    return this.getNearbyWallSegmentsInto(x, y, radius, []);
  }

  // Allocation-free query: fills `out` with the nearby obstacles.
  getNearbyObstaclesInto(x, y, radius, out) {
    out.length = 0;
    const indices = this._fillNearbyObstacleIndices(x, y, radius);
    for (let i = 0; i < indices.length; i += 1) out.push(this.obstacles[indices[i]]);
    return out;
  }

  getNearbyObstacles(x, y, radius) {
    return this.getNearbyObstaclesInto(x, y, radius, []);
  }

  // Convenience swept gate query for callers that already hold a gate.
  crossedGate(prevX, prevY, x, y, gate) {
    return gateCrossing(prevX, prevY, x, y, gate);
  }
}

export default TrackCollision;
