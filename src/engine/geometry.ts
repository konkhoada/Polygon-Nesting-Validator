import type { AABB, Point } from './types';

export const EPS = 1e-6;
export const GAP = 1.0;

/**
 * Exact polygon area using the shoelace formula.
 */
export function polygonArea(vertices: Point[]): number {
  const n = vertices.length;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = vertices[i];
    const [x2, y2] = vertices[(i + 1) % n];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) * 0.5;
}

/**
 * Exact circle area.
 */
export function circleArea(radius: number): number {
  return Math.PI * radius * radius;
}

/**
 * Exact rigid-body transform check (rotation + translation only, no flipping or scaling).
 * Uses complex-number least-squares fitting to find optimal angle theta.
 */
export function fitRigidBodyTransform(
  inputVertices: Point[],
  submittedVertices: Point[]
): { fitted: Point[]; theta: number; maxError: number } {
  const m = inputVertices.length;
  let meanPx = 0;
  let meanPy = 0;
  let meanQx = 0;
  let meanQy = 0;

  for (let i = 0; i < m; i++) {
    meanPx += inputVertices[i][0];
    meanPy += inputVertices[i][1];
    meanQx += submittedVertices[i][0];
    meanQy += submittedVertices[i][1];
  }

  meanPx /= m;
  meanPy /= m;
  meanQx /= m;
  meanQy /= m;

  let C = 0;
  let S = 0;
  for (let i = 0; i < m; i++) {
    const px = inputVertices[i][0] - meanPx;
    const py = inputVertices[i][1] - meanPy;
    const qx = submittedVertices[i][0] - meanQx;
    const qy = submittedVertices[i][1] - meanQy;
    C += px * qx + py * qy;
    S += px * qy - py * qx;
  }

  const theta = Math.atan2(S, C);
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);

  const fitted: Point[] = new Array(m);
  let maxError = 0;

  for (let i = 0; i < m; i++) {
    const px = inputVertices[i][0] - meanPx;
    const py = inputVertices[i][1] - meanPy;
    const fx = meanQx + cosT * px - sinT * py;
    const fy = meanQy + sinT * px + cosT * py;
    fitted[i] = [fx, fy];

    const err = Math.hypot(submittedVertices[i][0] - fx, submittedVertices[i][1] - fy);
    if (err > maxError) {
      maxError = err;
    }
  }

  return { fitted, theta, maxError };
}

export function computePolygonAABB(vertices: Point[]): AABB {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < vertices.length; i++) {
    const x = vertices[i][0];
    const y = vertices[i][1];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }

  return { minX, minY, maxX, maxY };
}

export function computeCircleAABB(center: Point, radius: number): AABB {
  return {
    minX: center[0] - radius,
    minY: center[1] - radius,
    maxX: center[0] + radius,
    maxY: center[1] + radius,
  };
}

/**
 * Checks if two AABBs could possibly be closer than `gap`.
 * Uses a tiny safety margin above `gap` so no candidate pair near the threshold is skipped.
 */
export function aabbMayViolateClearance(a: AABB, b: AABB, gap: number = GAP): boolean {
  const expand = gap + 1e-5;
  return !(
    a.maxX + expand < b.minX ||
    b.maxX + expand < a.minX ||
    a.maxY + expand < b.minY ||
    b.maxY + expand < a.minY
  );
}

/**
 * Exact ray-casting point-in-polygon test (supports arbitrary simple concave polygons).
 */
export function pointInPolygon(px: number, py: number, poly: Point[]): boolean {
  let inside = false;
  const n = poly.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];

    const crossesY = (yi > py) !== (yj > py);
    if (crossesY) {
      const intersectX = ((xj - xi) * (py - yi)) / (yj - yi) + xi;
      if (px < intersectX) {
        inside = !inside;
      }
    }
  }
  return inside;
}

/**
 * Exact Euclidean distance from point (px, py) to closed line segment (ax, ay)-(bx, by).
 */
export function pointToSegmentDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;

  if (lenSq === 0) {
    return Math.hypot(px - ax, py - ay);
  }

  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;

  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return Math.hypot(px - projX, py - projY);
}

function cross2D(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function onSegmentBoundingBox(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  px: number,
  py: number
): boolean {
  return (
    px >= Math.min(ax, bx) - 1e-12 &&
    px <= Math.max(ax, bx) + 1e-12 &&
    py >= Math.min(ay, by) - 1e-12 &&
    py <= Math.max(ay, by) + 1e-12
  );
}

/**
 * Exact closed segment-segment intersection test (handles proper crossings and collinear overlaps).
 */
export function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  // Fast segment AABB rejection
  if (
    Math.max(ax, bx) < Math.min(cx, dx) - 1e-12 ||
    Math.max(cx, dx) < Math.min(ax, bx) - 1e-12 ||
    Math.max(ay, by) < Math.min(cy, dy) - 1e-12 ||
    Math.max(cy, dy) < Math.min(ay, by) - 1e-12
  ) {
    return false;
  }

  const o1 = cross2D(ax, ay, bx, by, cx, cy);
  const o2 = cross2D(ax, ay, bx, by, dx, dy);
  const o3 = cross2D(cx, cy, dx, dy, ax, ay);
  const o4 = cross2D(cx, cy, dx, dy, bx, by);

  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) {
    return true;
  }

  // Collinear / endpoint-on-segment cases
  const tol = 1e-12;
  if (Math.abs(o1) <= tol && onSegmentBoundingBox(ax, ay, bx, by, cx, cy)) return true;
  if (Math.abs(o2) <= tol && onSegmentBoundingBox(ax, ay, bx, by, dx, dy)) return true;
  if (Math.abs(o3) <= tol && onSegmentBoundingBox(cx, cy, dx, dy, ax, ay)) return true;
  if (Math.abs(o4) <= tol && onSegmentBoundingBox(cx, cy, dx, dy, bx, by)) return true;

  return false;
}

/**
 * Exact Circle-Circle Euclidean clearance distance.
 */
export function circleCircleDistance(
  c1: Point,
  r1: number,
  c2: Point,
  r2: number
): number {
  return Math.hypot(c1[0] - c2[0], c1[1] - c2[1]) - (r1 + r2);
}

/**
 * Exact Polygon-Circle Euclidean clearance distance.
 * If circle center is inside polygon -> 0; else min(dist(center, edge)) - r.
 */
export function polygonCircleDistance(
  poly: Point[],
  center: Point,
  radius: number
): number {
  const [cx, cy] = center;
  if (pointInPolygon(cx, cy, poly)) {
    return 0;
  }

  let minEdgeDist = Infinity;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const d = pointToSegmentDistance(cx, cy, a[0], a[1], b[0], b[1]);
    if (d < minEdgeDist) {
      minEdgeDist = d;
    }
  }

  return minEdgeDist - radius;
}

/**
 * Exact Polygon-Polygon Euclidean clearance distance (supports concave polygons and cavity nesting).
 * 1. If any two edges intersect -> 0
 * 2. If any vertex of A is inside B or any vertex of B is inside A -> 0
 * 3. Otherwise, minimum vertex-to-edge distance across A->B and B->A.
 */
export function polygonPolygonDistance(polyA: Point[], polyB: Point[]): number {
  const nA = polyA.length;
  const nB = polyB.length;

  // 1. Edge-edge intersection check
  for (let i = 0; i < nA; i++) {
    const a1 = polyA[i];
    const a2 = polyA[(i + 1) % nA];
    const aMinX = a1[0] < a2[0] ? a1[0] : a2[0];
    const aMaxX = a1[0] > a2[0] ? a1[0] : a2[0];
    const aMinY = a1[1] < a2[1] ? a1[1] : a2[1];
    const aMaxY = a1[1] > a2[1] ? a1[1] : a2[1];

    for (let j = 0; j < nB; j++) {
      const b1 = polyB[j];
      const b2 = polyB[(j + 1) % nB];

      if (
        aMaxX < (b1[0] < b2[0] ? b1[0] : b2[0]) - 1e-12 ||
        (b1[0] > b2[0] ? b1[0] : b2[0]) < aMinX - 1e-12 ||
        aMaxY < (b1[1] < b2[1] ? b1[1] : b2[1]) - 1e-12 ||
        (b1[1] > b2[1] ? b1[1] : b2[1]) < aMinY - 1e-12
      ) {
        continue;
      }

      if (segmentsIntersect(a1[0], a1[1], a2[0], a2[1], b1[0], b1[1], b2[0], b2[1])) {
        return 0;
      }
    }
  }

  // 2. Vertex containment check (handles full inclusion inside solid without crossing edges)
  for (let i = 0; i < nA; i++) {
    if (pointInPolygon(polyA[i][0], polyA[i][1], polyB)) {
      return 0;
    }
  }
  for (let j = 0; j < nB; j++) {
    if (pointInPolygon(polyB[j][0], polyB[j][1], polyA)) {
      return 0;
    }
  }

  // 3. Minimum vertex-to-edge distance across A->B and B->A
  let minDist = Infinity;

  for (let i = 0; i < nA; i++) {
    const [px, py] = polyA[i];
    for (let j = 0; j < nB; j++) {
      const b1 = polyB[j];
      const b2 = polyB[(j + 1) % nB];
      const d = pointToSegmentDistance(px, py, b1[0], b1[1], b2[0], b2[1]);
      if (d < minDist) minDist = d;
    }
  }

  for (let j = 0; j < nB; j++) {
    const [px, py] = polyB[j];
    for (let i = 0; i < nA; i++) {
      const a1 = polyA[i];
      const a2 = polyA[(i + 1) % nA];
      const d = pointToSegmentDistance(px, py, a1[0], a1[1], a2[0], a2[1]);
      if (d < minDist) minDist = d;
    }
  }

  return minDist;
}

/**
 * Finds a visually centered point strictly inside a simple (possibly concave) polygon
 * so piece labels never collide with nested pieces inside concave cavities.
 */
export function getPolygonLabelPoint(poly: Point[]): Point {
  const n = poly.length;
  if (n === 0) return [0, 0];

  // 1. Try shoelace area centroid first
  let area2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % n];
    const cross = x1 * y2 - x2 * y1;
    area2 += cross;
    cx += (x1 + x2) * cross;
    cy += (y1 + y2) * cross;
  }

  if (Math.abs(area2) > 1e-9) {
    const centX = cx / (3 * area2);
    const centY = cy / (3 * area2);
    if (pointInPolygon(centX, centY, poly)) {
      return [centX, centY];
    }
  }

  // 2. Concave fallback: sample horizontal scanlines and pick midpoint of widest interior span
  const aabb = computePolygonAABB(poly);
  const steps = 12;
  let bestSpan = -1;
  let bestPoint: Point = [(aabb.minX + aabb.maxX) * 0.5, (aabb.minY + aabb.maxY) * 0.5];

  for (let s = 1; s < steps; s++) {
    const y = aabb.minY + ((aabb.maxY - aabb.minY) * s) / steps;
    const xs: number[] = [];
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const yi = poly[i][1];
      const yj = poly[j][1];
      if ((yi > y) !== (yj > y)) {
        const x = ((poly[j][0] - poly[i][0]) * (y - yi)) / (yj - yi) + poly[i][0];
        xs.push(x);
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const span = xs[k + 1] - xs[k];
      if (span > bestSpan) {
        bestSpan = span;
        bestPoint = [(xs[k] + xs[k + 1]) * 0.5, y];
      }
    }
  }

  return bestPoint;
}

