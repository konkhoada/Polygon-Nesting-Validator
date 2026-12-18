export type Point = [number, number];

export interface PolygonPieceDef {
  id: string;
  quantity: number;
  vertices: Point[];
  radius?: undefined;
}

export interface CirclePieceDef {
  id: string;
  quantity: number;
  radius: number;
  vertices?: undefined;
}

export type PieceDef = PolygonPieceDef | CirclePieceDef;

export interface InputSchema {
  L: number;
  W: number;
  pieces: PieceDef[];
}

export interface RawPlacement {
  set_id: unknown;
  piece_id: unknown;
  vertices?: unknown;
  center?: unknown;
}

export interface OutputSchema {
  placements: RawPlacement[];
}

export type ViolationKind =
  | 'missing_output'
  | 'parse_error'
  | 'schema'
  | 'set_completeness'
  | 'rigid_transform'
  | 'out_of_bounds'
  | 'clearance';

export interface Violation {
  kind: ViolationKind;
  message: string;
  placementIndices: number[];
  setId?: number;
  pieceId?: string;
  distance?: number;
}

export interface AABB {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface ResolvedPolygonPlacement {
  index: number;
  kind: 'polygon';
  setId: number;
  pieceId: string;
  submittedVertices: Point[];
  fittedVertices: Point[];
  theta: number;
  maxTransformError: number;
  aabb: AABB;
  hasTransformError: boolean;
  hasBoundaryError: boolean;
  hasClearanceError: boolean;
  hasSchemaError: boolean;
}

export interface ResolvedCirclePlacement {
  index: number;
  kind: 'circle';
  setId: number;
  pieceId: string;
  center: Point;
  radius: number;
  aabb: AABB;
  hasTransformError: false;
  hasBoundaryError: boolean;
  hasClearanceError: boolean;
  hasSchemaError: boolean;
}

export type ResolvedPlacement = ResolvedPolygonPlacement | ResolvedCirclePlacement;

export interface DetailedCaseResult {
  caseId: string;
  valid: boolean;
  L: number;
  W: number;
  n: number;
  setArea: number;
  sheetArea: number | null;
  wasteArea: number | null;
  utilization: number;
  wasteRate: number;
  placementCount: number;
  violations: Violation[];
  errorSummary: string;
  placements: ResolvedPlacement[];
  collidingPairs: Array<[number, number, number]>; // [indexA, indexB, distance]
}

export interface CompactCaseResult {
  caseId: string;
  valid: boolean;
  L: number;
  W: number;
  n: number;
  setArea: number | null;
  sheetArea: number | null;
  wasteArea: number | null;
  utilization: number;
  wasteRate: number;
  placementCount: number;
  violationCount: number;
  errorSummary: string;
  primaryViolationKind?: ViolationKind;
}

export interface CaseSource {
  caseId: string;
  inputFile?: File;
  outputFile?: File;
  inputJsonText?: string;
  outputJsonText?: string;
}

export interface BatchSummaryStats {
  total: number;
  validCount: number;
  invalidCount: number;
  validPct: number;
  avgSets: number;
  minSets: number;
  minSetsCase: string;
  maxSets: number;
  maxSetsCase: string;
  avgUtil: number;
  minUtil: number;
  minUtilCase: string;
  maxUtil: number;
  maxUtilCase: string;
  avgWaste: number;
  minWaste: number;
  minWasteCase: string;
  maxWaste: number;
  maxWasteCase: string;
  avgWasteArea: number | null;
  minWasteArea: number | null;
  minWasteAreaCase: string;
  maxWasteArea: number | null;
  maxWasteAreaCase: string;
  wasteAreaCount: number;
}
