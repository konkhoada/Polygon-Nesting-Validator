import {
  EPS,
  GAP,
  aabbMayViolateClearance,
  circleArea,
  circleCircleDistance,
  computeCircleAABB,
  computePolygonAABB,
  fitRigidBodyTransform,
  polygonArea,
  polygonCircleDistance,
  polygonPolygonDistance,
} from './geometry';
import type {
  CompactCaseResult,
  DetailedCaseResult,
  InputSchema,
  PieceDef,
  Point,
  ResolvedCirclePlacement,
  ResolvedPlacement,
  ResolvedPolygonPlacement,
  Violation,
} from './types';

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isValidPoint(v: unknown): v is Point {
  return Array.isArray(v) && v.length === 2 && isFiniteNumber(v[0]) && isFiniteNumber(v[1]);
}

function isValidVertices(v: unknown): v is Point[] {
  if (!Array.isArray(v) || v.length < 3) return false;
  for (let i = 0; i < v.length; i++) {
    if (!isValidPoint(v[i])) return false;
  }
  return true;
}

/**
 * Validates and parses the input JSON structure.
 */
export function parseInputJson(raw: unknown): { ok: true; data: InputSchema } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Input JSON must be an object' };
  }
  const obj = raw as Record<string, unknown>;
  if (!isFiniteNumber(obj.L) || obj.L <= 0 || !isFiniteNumber(obj.W) || obj.W <= 0) {
    return { ok: false, error: 'Input JSON requires positive numeric L and W' };
  }
  if (!Array.isArray(obj.pieces) || obj.pieces.length === 0) {
    return { ok: false, error: 'Input JSON requires a non-empty pieces array' };
  }

  const pieces: PieceDef[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < obj.pieces.length; i++) {
    const p = obj.pieces[i] as Record<string, unknown>;
    if (!p || typeof p !== 'object') {
      return { ok: false, error: `Input piece[${i}] must be an object` };
    }
    if (typeof p.id !== 'string' || p.id.length === 0) {
      return { ok: false, error: `Input piece[${i}] requires a non-empty string id` };
    }
    if (seenIds.has(p.id)) {
      return { ok: false, error: `Duplicate piece id "${p.id}" in input JSON` };
    }
    seenIds.add(p.id);

    if (!isFiniteNumber(p.quantity) || !Number.isInteger(p.quantity) || p.quantity < 1) {
      return { ok: false, error: `Input piece "${p.id}" requires integer quantity >= 1` };
    }

    const hasVertices = p.vertices !== undefined;
    const hasRadius = p.radius !== undefined;

    if (hasVertices && hasRadius) {
      return { ok: false, error: `Input piece "${p.id}" cannot define both vertices and radius` };
    }
    if (hasVertices) {
      if (!isValidVertices(p.vertices)) {
        return { ok: false, error: `Input piece "${p.id}" has invalid vertices array` };
      }
      if (p.vertices.length > 256) {
        return { ok: false, error: `Input piece "${p.id}" exceeds maximum 256 vertices` };
      }
      pieces.push({
        id: p.id,
        quantity: p.quantity,
        vertices: p.vertices.map((pt) => [pt[0], pt[1]] as Point),
      });
    } else if (hasRadius) {
      if (!isFiniteNumber(p.radius) || p.radius < 1) {
        return { ok: false, error: `Input circle piece "${p.id}" requires radius >= 1` };
      }
      pieces.push({
        id: p.id,
        quantity: p.quantity,
        radius: p.radius,
      });
    } else {
      return { ok: false, error: `Input piece "${p.id}" must define either vertices or radius` };
    }
  }

  return {
    ok: true,
    data: { L: obj.L, W: obj.W, pieces },
  };
}

/**
 * Computes exact area of a single complete set from the input specification.
 */
export function computeSetArea(input: InputSchema): number {
  let area = 0;
  for (const piece of input.pieces) {
    if (piece.vertices) {
      area += piece.quantity * polygonArea(piece.vertices);
    } else if (piece.radius !== undefined) {
      area += piece.quantity * circleArea(piece.radius);
    }
  }
  return area;
}

function buildErrorSummary(violations: Violation[]): string {
  if (violations.length === 0) return '';
  if (violations.length === 1) return violations[0].message;
  return `${violations[0].message} (+${violations.length - 1} more)`;
}

export function computeWasteArea(L: number, W: number, n: number, setArea: number): {
  sheetArea: number | null;
  wasteArea: number | null;
} {
  if (!Number.isFinite(L) || !Number.isFinite(W) || L <= 0 || W <= 0) {
    return { sheetArea: null, wasteArea: null };
  }
  const sheetArea = L * W;
  const usedArea = n > 0 && Number.isFinite(setArea) ? n * setArea : 0;
  const wasteArea = Math.max(0, sheetArea - usedArea);
  return { sheetArea, wasteArea };
}

function makeFailedCase(
  caseId: string,
  L: number,
  W: number,
  setArea: number,
  violations: Violation[],
  placements: ResolvedPlacement[] = [],
  collidingPairs: Array<[number, number, number]> = []
): DetailedCaseResult {
  const { sheetArea, wasteArea } = computeWasteArea(L, W, 0, setArea);
  return {
    caseId,
    valid: false,
    L,
    W,
    n: 0,
    setArea,
    sheetArea,
    wasteArea,
    utilization: 0,
    wasteRate: 100,
    placementCount: placements.length,
    violations,
    errorSummary: buildErrorSummary(violations),
    placements,
    collidingPairs,
  };
}

/**
 * Validates one case given raw input JSON string and optional output JSON string.
 */
export function validateCaseTexts(
  caseId: string,
  inputJsonText: string,
  outputJsonText?: string
): DetailedCaseResult {
  let rawInput: unknown;
  try {
    rawInput = JSON.parse(inputJsonText);
  } catch (err) {
    return makeFailedCase(caseId, 0, 0, 0, [
      {
        kind: 'parse_error',
        message: `Input JSON parse error: ${err instanceof Error ? err.message : String(err)}`,
        placementIndices: [],
      },
    ]);
  }

  const parsedInput = parseInputJson(rawInput);
  if (!parsedInput.ok) {
    return makeFailedCase(caseId, 0, 0, 0, [
      {
        kind: 'schema',
        message: parsedInput.error,
        placementIndices: [],
      },
    ]);
  }

  const input = parsedInput.data;
  const setArea = computeSetArea(input);

  if (outputJsonText === undefined) {
    return makeFailedCase(caseId, input.L, input.W, setArea, [
      {
        kind: 'missing_output',
        message: 'Missing output file',
        placementIndices: [],
      },
    ]);
  }

  let rawOutput: unknown;
  try {
    rawOutput = JSON.parse(outputJsonText);
  } catch (err) {
    return makeFailedCase(caseId, input.L, input.W, setArea, [
      {
        kind: 'parse_error',
        message: `Output JSON parse error: ${err instanceof Error ? err.message : String(err)}`,
        placementIndices: [],
      },
    ]);
  }

  return validateCaseData(caseId, input, rawOutput, setArea);
}

/**
 * Core exact vector geometry checker engine.
 */
export function validateCaseData(
  caseId: string,
  input: InputSchema,
  rawOutput: unknown,
  precomputedSetArea?: number
): DetailedCaseResult {
  const { L, W, pieces } = input;
  const setArea = precomputedSetArea ?? computeSetArea(input);
  const violations: Violation[] = [];

  if (!rawOutput || typeof rawOutput !== 'object') {
    violations.push({
      kind: 'schema',
      message: 'Output JSON must be an object with a "placements" array',
      placementIndices: [],
    });
    return makeFailedCase(caseId, L, W, setArea, violations);
  }

  const rawPlacements = (rawOutput as Record<string, unknown>).placements;
  if (!Array.isArray(rawPlacements)) {
    violations.push({
      kind: 'schema',
      message: 'Output JSON must contain a "placements" array',
      placementIndices: [],
    });
    return makeFailedCase(caseId, L, W, setArea, violations);
  }

  // Empty placements is explicitly valid: n = 0, Utilization = 0%, Waste Rate = 100%, Waste Area = L * W
  if (rawPlacements.length === 0) {
    const { sheetArea, wasteArea } = computeWasteArea(L, W, 0, setArea);
    return {
      caseId,
      valid: true,
      L,
      W,
      n: 0,
      setArea,
      sheetArea,
      wasteArea,
      utilization: 0,
      wasteRate: 100,
      placementCount: 0,
      violations: [],
      errorSummary: '',
      placements: [],
      collidingPairs: [],
    };
  }

  const pieceMap = new Map<string, PieceDef>();
  for (const p of pieces) {
    pieceMap.set(p.id, p);
  }

  // Track placements per set_id -> piece_id -> count & indices
  const setCounts = new Map<number, Map<string, number>>();
  const setIndices = new Map<number, number[]>();
  const resolvedPlacements: ResolvedPlacement[] = [];

  // Step 1 & 2 & 3: Schema, Rigid-Body Transform, and Sheet Boundary checks per placement
  for (let idx = 0; idx < rawPlacements.length; idx++) {
    const raw = rawPlacements[idx] as Record<string, unknown> | null;
    if (!raw || typeof raw !== 'object') {
      violations.push({
        kind: 'schema',
        message: `Placement #${idx}: must be an object`,
        placementIndices: [idx],
      });
      continue;
    }

    const rawSetId = raw.set_id;
    const rawPieceId = raw.piece_id;

    let setIdValid = true;
    if (!isFiniteNumber(rawSetId) || !Number.isInteger(rawSetId)) {
      setIdValid = false;
      violations.push({
        kind: 'schema',
        message: `Placement #${idx}: "set_id" must be an integer (got ${JSON.stringify(rawSetId)})`,
        placementIndices: [idx],
      });
    }

    if (typeof rawPieceId !== 'string' || !pieceMap.has(rawPieceId)) {
      violations.push({
        kind: 'schema',
        message: `Placement #${idx}: unknown "piece_id" (${JSON.stringify(rawPieceId)})`,
        placementIndices: [idx],
        setId: setIdValid ? (rawSetId as number) : undefined,
      });
      continue;
    }

    const setId = setIdValid ? (rawSetId as number) : -1;
    const pieceDef = pieceMap.get(rawPieceId)!;

    if (setIdValid) {
      let countsForSet = setCounts.get(setId);
      if (!countsForSet) {
        countsForSet = new Map<string, number>();
        setCounts.set(setId, countsForSet);
      }
      countsForSet.set(rawPieceId, (countsForSet.get(rawPieceId) ?? 0) + 1);

      let indicesForSet = setIndices.get(setId);
      if (!indicesForSet) {
        indicesForSet = [];
        setIndices.set(setId, indicesForSet);
      }
      indicesForSet.push(idx);
    }

    if (pieceDef.vertices) {
      // Polygon placement
      if (!isValidVertices(raw.vertices)) {
        violations.push({
          kind: 'schema',
          message: `Placement #${idx} (set ${setId}, piece ${rawPieceId}): polygon must provide valid "vertices" array`,
          placementIndices: [idx],
          setId,
          pieceId: rawPieceId,
        });
        continue;
      }

      if (raw.vertices.length !== pieceDef.vertices.length) {
        violations.push({
          kind: 'schema',
          message: `Placement #${idx} (set ${setId}, piece ${rawPieceId}): expected ${pieceDef.vertices.length} vertices, got ${raw.vertices.length}`,
          placementIndices: [idx],
          setId,
          pieceId: rawPieceId,
        });
        // Still record submitted vertices for visualization so user sees the broken piece
        const submitted = raw.vertices.map((pt) => [pt[0], pt[1]] as Point);
        resolvedPlacements.push({
          index: idx,
          kind: 'polygon',
          setId,
          pieceId: rawPieceId,
          submittedVertices: submitted,
          fittedVertices: submitted,
          theta: 0,
          maxTransformError: Infinity,
          aabb: computePolygonAABB(submitted),
          hasTransformError: true,
          hasBoundaryError: false,
          hasClearanceError: false,
          hasSchemaError: true,
        });
        continue;
      }

      const submitted: Point[] = raw.vertices.map((pt) => [pt[0], pt[1]] as Point);
      const { fitted, theta, maxError } = fitRigidBodyTransform(pieceDef.vertices, submitted);
      const hasTransformError = maxError > EPS;

      if (hasTransformError) {
        violations.push({
          kind: 'rigid_transform',
          message: `Placement #${idx} (set ${setId}, piece ${rawPieceId}): rigid-body transform error ${maxError.toExponential(3)} mm exceeds ${EPS} mm (flipping, scaling, or vertex mismatch)`,
          placementIndices: [idx],
          setId,
          pieceId: rawPieceId,
        });
      }

      // Sheet Boundary Check using exact fitted polygon Q_hat
      let hasBoundaryError = false;
      let worstBoundMsg = '';
      for (let v = 0; v < fitted.length; v++) {
        const [x, y] = fitted[v];
        if (x < -EPS || x > L + EPS || y < -EPS || y > W + EPS) {
          hasBoundaryError = true;
          worstBoundMsg = `vertex #${v} (${x.toFixed(4)}, ${y.toFixed(4)}) outside [0, ${L}] × [0, ${W}]`;
          break;
        }
      }

      if (hasBoundaryError) {
        violations.push({
          kind: 'out_of_bounds',
          message: `Placement #${idx} (set ${setId}, piece ${rawPieceId}): out of sheet bounds — ${worstBoundMsg}`,
          placementIndices: [idx],
          setId,
          pieceId: rawPieceId,
        });
      }

      const polyPlacement: ResolvedPolygonPlacement = {
        index: idx,
        kind: 'polygon',
        setId,
        pieceId: rawPieceId,
        submittedVertices: submitted,
        fittedVertices: fitted,
        theta,
        maxTransformError: maxError,
        aabb: computePolygonAABB(fitted),
        hasTransformError,
        hasBoundaryError,
        hasClearanceError: false,
        hasSchemaError: !setIdValid,
      };
      resolvedPlacements.push(polyPlacement);
    } else {
      // Circle placement
      if (!isValidPoint(raw.center)) {
        violations.push({
          kind: 'schema',
          message: `Placement #${idx} (set ${setId}, piece ${rawPieceId}): circle must provide numeric "center": [x, y]`,
          placementIndices: [idx],
          setId,
          pieceId: rawPieceId,
        });
        continue;
      }

      const center: Point = [raw.center[0], raw.center[1]];
      const r = pieceDef.radius!;

      const hasBoundaryError =
        center[0] < r - EPS ||
        center[0] > L - r + EPS ||
        center[1] < r - EPS ||
        center[1] > W - r + EPS;

      if (hasBoundaryError) {
        violations.push({
          kind: 'out_of_bounds',
          message: `Placement #${idx} (set ${setId}, piece ${rawPieceId}): circle center (${center[0].toFixed(4)}, ${center[1].toFixed(4)}) with r=${r} outside [${r}, ${L - r}] × [${r}, ${W - r}]`,
          placementIndices: [idx],
          setId,
          pieceId: rawPieceId,
        });
      }

      const circlePlacement: ResolvedCirclePlacement = {
        index: idx,
        kind: 'circle',
        setId,
        pieceId: rawPieceId,
        center,
        radius: r,
        aabb: computeCircleAABB(center, r),
        hasTransformError: false,
        hasBoundaryError,
        hasClearanceError: false,
        hasSchemaError: !setIdValid,
      };
      resolvedPlacements.push(circlePlacement);
    }
  }

  // Step 1b: Set Completeness Check
  const sortedSetIds = Array.from(setCounts.keys()).sort((a, b) => a - b);
  for (const setId of sortedSetIds) {
    const counts = setCounts.get(setId)!;
    const indices = setIndices.get(setId) ?? [];
    for (const piece of pieces) {
      const actual = counts.get(piece.id) ?? 0;
      if (actual !== piece.quantity) {
        violations.push({
          kind: 'set_completeness',
          message: `Set ${setId}: piece "${piece.id}" count mismatch (expected ${piece.quantity}, got ${actual})`,
          placementIndices: indices,
          setId,
          pieceId: piece.id,
        });
      }
    }
  }

  // Step 4: Inter-Piece Clearance Check (dist >= 1.0 - EPS)
  // Sweep-and-prune along X-axis for fast exact broadphase
  const sortedByX = [...resolvedPlacements].sort((a, b) => a.aabb.minX - b.aabb.minX);
  const collidingPairs: Array<[number, number, number]> = [];
  const gapThreshold = GAP - EPS;
  const xSweepLimit = GAP + 1e-5;

  for (let i = 0; i < sortedByX.length; i++) {
    const pA = sortedByX[i];
    const maxXLimit = pA.aabb.maxX + xSweepLimit;

    for (let j = i + 1; j < sortedByX.length; j++) {
      const pB = sortedByX[j];
      if (pB.aabb.minX > maxXLimit) {
        break;
      }

      if (!aabbMayViolateClearance(pA.aabb, pB.aabb, GAP)) {
        continue;
      }

      let dist: number;
      if (pA.kind === 'circle' && pB.kind === 'circle') {
        dist = circleCircleDistance(pA.center, pA.radius, pB.center, pB.radius);
      } else if (pA.kind === 'polygon' && pB.kind === 'circle') {
        dist = polygonCircleDistance(pA.fittedVertices, pB.center, pB.radius);
      } else if (pA.kind === 'circle' && pB.kind === 'polygon') {
        dist = polygonCircleDistance(pB.fittedVertices, pA.center, pA.radius);
      } else {
        dist = polygonPolygonDistance(
          (pA as ResolvedPolygonPlacement).fittedVertices,
          (pB as ResolvedPolygonPlacement).fittedVertices
        );
      }

      if (dist < gapThreshold) {
        pA.hasClearanceError = true;
        pB.hasClearanceError = true;
        const clampedDist = dist < 0 ? dist : dist;
        collidingPairs.push([pA.index, pB.index, clampedDist]);
        violations.push({
          kind: 'clearance',
          message: `Clearance violation between #${pA.index} (set ${pA.setId}, ${pA.pieceId}) and #${pB.index} (set ${pB.setId}, ${pB.pieceId}): dist = ${clampedDist.toFixed(6)} mm < 1.0 mm`,
          placementIndices: [pA.index, pB.index],
          distance: clampedDist,
        });
      }
    }
  }

  // Step 5: Strict Case-Level Failure & Metrics
  if (violations.length > 0) {
    return makeFailedCase(caseId, L, W, setArea, violations, resolvedPlacements, collidingPairs);
  }

  const n = sortedSetIds.length;
  const { sheetArea, wasteArea } = computeWasteArea(L, W, n, setArea);
  const utilization = sheetArea && sheetArea > 0 ? ((n * setArea) / sheetArea) * 100 : 0;
  const wasteRate = 100 - utilization;

  return {
    caseId,
    valid: true,
    L,
    W,
    n,
    setArea,
    sheetArea,
    wasteArea,
    utilization,
    wasteRate,
    placementCount: resolvedPlacements.length,
    violations: [],
    errorSummary: '',
    placements: resolvedPlacements,
    collidingPairs: [],
  };
}

export function toCompactResult(detail: DetailedCaseResult): CompactCaseResult {
  const hasSheet = detail.sheetArea !== null;
  return {
    caseId: detail.caseId,
    valid: detail.valid,
    L: detail.L,
    W: detail.W,
    n: detail.n,
    setArea: hasSheet ? detail.setArea : null,
    sheetArea: detail.sheetArea,
    wasteArea: detail.wasteArea,
    utilization: detail.utilization,
    wasteRate: detail.wasteRate,
    placementCount: detail.placementCount,
    violationCount: detail.violations.length,
    errorSummary: detail.errorSummary,
    primaryViolationKind: detail.violations[0]?.kind,
  };
}
