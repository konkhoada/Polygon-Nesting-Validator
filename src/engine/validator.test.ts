import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EPS,
  circleArea,
  circleCircleDistance,
  fitRigidBodyTransform,
  getPolygonLabelPoint,
  pointInPolygon,
  polygonArea,
  polygonCircleDistance,
  polygonPolygonDistance,
} from './geometry';
import { computeWasteArea, toCompactResult, validateCaseData, validateCaseTexts } from './validator';
import {
  computeBatchStats,
  formatAreaMm2,
  formatBatchReportText,
  formatCopyReportText,
  generateResultsCsv,
  getBasename,
  pairFolderFiles,
} from './pairing';
import { buildDemoBatch } from './demoData';
import type { InputSchema, Point } from './types';

function rotateAndTranslate(pts: Point[], deg: number, dx: number, dy: number): Point[] {
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return pts.map(([x, y]) => [c * x - s * y + dx, s * x + c * y + dy]);
}

test('polygonArea shoelace computes convex and concave areas exactly', () => {
  const rect: Point[] = [[0, 0], [60, 0], [60, 80], [0, 80]];
  assert.equal(polygonArea(rect), 4800);

  // Concave L-shape: 100x100 minus 60x60 = 6400
  const lShape: Point[] = [[0, 0], [100, 0], [100, 40], [40, 40], [40, 100], [0, 100]];
  assert.equal(polygonArea(lShape), 6400);

  assert.ok(Math.abs(circleArea(50) - Math.PI * 2500) < 1e-10);
});

test('rigid-body transform accepts exact rotation + translation and rejects reflection, scaling, and distortion', () => {
  const lShape: Point[] = [[0, 0], [100, 0], [100, 30], [30, 30], [30, 90], [0, 90]];

  // Valid arbitrary rotation + translation
  const rotated = rotateAndTranslate(lShape, 137.42, 412.5, 220.25);
  const fitValid = fitRigidBodyTransform(lShape, rotated);
  assert.ok(fitValid.maxError <= EPS, `expected <= ${EPS}, got ${fitValid.maxError}`);

  // Reflection (flip across Y axis) must fail
  const reflected: Point[] = lShape.map(([x, y]) => [-x + 500, y + 100]);
  const fitReflected = fitRigidBodyTransform(lShape, reflected);
  assert.ok(fitReflected.maxError > 10, 'reflected asymmetric polygon must have large error');

  // Scaling (1.001x) must fail
  const scaled: Point[] = lShape.map(([x, y]) => [x * 1.001 + 100, y * 1.001 + 100]);
  const fitScaled = fitRigidBodyTransform(lShape, scaled);
  assert.ok(fitScaled.maxError > EPS, 'scaled polygon must fail rigid-body check');

  // Vertex order permutation must fail
  const reordered = [...lShape.slice(1), lShape[0]];
  const fitReordered = fitRigidBodyTransform(lShape, reordered);
  assert.ok(fitReordered.maxError > EPS, 'reordered vertices must fail rigid-body check');
});

test('distance checks for circle-circle, polygon-circle, and concave polygon-polygon cavity', () => {
  // Circle-Circle
  assert.ok(Math.abs(circleCircleDistance([0, 0], 50, [101, 0], 50) - 1.0) < 1e-12);
  assert.ok(circleCircleDistance([0, 0], 50, [100.99, 0], 50) < 1.0 - EPS);

  // Polygon-Circle
  const square: Point[] = [[0, 0], [100, 0], [100, 100], [0, 100]];
  assert.equal(polygonCircleDistance(square, [50, 50], 10), 0); // center inside
  assert.ok(Math.abs(polygonCircleDistance(square, [151, 50], 50) - 1.0) < 1e-12);
  assert.ok(polygonCircleDistance(square, [150.5, 50], 50) < 1.0 - EPS);

  // Concave U-shape cavity nesting
  const uShape: Point[] = [
    [0, 0],
    [200, 0],
    [200, 200],
    [160, 200],
    [160, 40],
    [40, 40],
    [40, 200],
    [0, 200],
  ];
  // Point in open cavity is NOT inside solid U-shape
  assert.equal(pointInPolygon(100, 100, uShape), false);
  // Point in solid base IS inside U-shape
  assert.equal(pointInPolygon(100, 20, uShape), true);
  // Label point for concave U-shape must land inside its solid interior, NOT the open cavity
  const labelPt = getPolygonLabelPoint(uShape);
  assert.equal(pointInPolygon(labelPt[0], labelPt[1], uShape), true);

  // Small box inside cavity with 2.0mm clearance all around [42..158] x [42..150]
  const innerValid: Point[] = [[42, 42], [158, 42], [158, 150], [42, 150]];
  assert.ok(Math.abs(polygonPolygonDistance(uShape, innerValid) - 2.0) < 1e-12);

  // Small box inside cavity with only 0.5mm clearance from cavity floor
  const innerTooClose: Point[] = [[42, 40.5], [158, 40.5], [158, 150], [42, 150]];
  assert.ok(Math.abs(polygonPolygonDistance(uShape, innerTooClose) - 0.5) < 1e-12);

  // Box crossing edge of U-shape -> 0
  const crossing: Point[] = [[10, 10], [100, 10], [100, 100], [10, 100]];
  assert.equal(polygonPolygonDistance(uShape, crossing), 0);

  // Box fully inside solid leg of U-shape without crossing edges -> 0
  const containedInSolid: Point[] = [[5, 5], [30, 5], [30, 30], [5, 30]];
  assert.equal(polygonPolygonDistance(uShape, containedInSolid), 0);
});

test('validator enforces schema, empty valid case, sheet boundary touching, clearance, and strict failure metrics', () => {
  const input: InputSchema = {
    L: 1000,
    W: 500,
    pieces: [
      { id: 'R1', quantity: 2, vertices: [[0, 0], [60, 0], [60, 80], [0, 80]] },
      { id: 'C1', quantity: 1, radius: 50 },
    ],
  };

  // 1. Empty placements is VALID
  const emptyRes = validateCaseData('empty_case', input, { placements: [] });
  assert.equal(emptyRes.valid, true);
  assert.equal(emptyRes.n, 0);
  assert.equal(emptyRes.utilization, 0);
  assert.equal(emptyRes.wasteRate, 100);

  // 2. Valid touching sheet boundaries & exact 1.0 mm clearance
  const validRes = validateCaseData('valid_case', input, {
    placements: [
      { set_id: 1, piece_id: 'R1', vertices: [[0, 0], [60, 0], [60, 80], [0, 80]] },
      { set_id: 1, piece_id: 'R1', vertices: [[61, 0], [121, 0], [121, 80], [61, 80]] },
      { set_id: 1, piece_id: 'C1', center: [950, 450] }, // tangent to top & right edges!
    ],
  });
  assert.equal(validRes.valid, true);
  assert.equal(validRes.n, 1);
  const expectedSetArea = 2 * 4800 + Math.PI * 2500;
  const expectedUtil = (expectedSetArea / (1000 * 500)) * 100;
  assert.ok(Math.abs(validRes.utilization - expectedUtil) < 1e-9);
  assert.ok(Math.abs(validRes.wasteRate - (100 - expectedUtil)) < 1e-9);

  // 3. Clearance 0.999 mm -> strict case-level failure (n=0, util=0, waste=100)
  const closeRes = validateCaseData('close_case', input, {
    placements: [
      { set_id: 1, piece_id: 'R1', vertices: [[0, 0], [60, 0], [60, 80], [0, 80]] },
      { set_id: 1, piece_id: 'R1', vertices: [[60.999, 0], [120.999, 0], [120.999, 80], [60.999, 80]] },
      { set_id: 1, piece_id: 'C1', center: [500, 250] },
    ],
  });
  assert.equal(closeRes.valid, false);
  assert.equal(closeRes.n, 0);
  assert.equal(closeRes.utilization, 0);
  assert.equal(closeRes.wasteRate, 100);
  assert.ok(closeRes.violations.some((v) => v.kind === 'clearance'));

  // 4. Out-of-bounds circle -> failure
  const oobRes = validateCaseData('oob_case', input, {
    placements: [
      { set_id: 1, piece_id: 'R1', vertices: [[0, 0], [60, 0], [60, 80], [0, 80]] },
      { set_id: 1, piece_id: 'R1', vertices: [[100, 0], [160, 0], [160, 80], [100, 80]] },
      { set_id: 1, piece_id: 'C1', center: [49.99, 250] },
    ],
  });
  assert.equal(oobRes.valid, false);
  assert.ok(oobRes.violations.some((v) => v.kind === 'out_of_bounds'));

  // 5. Missing output file
  const missingOut = validateCaseTexts('missing_case', JSON.stringify(input), undefined);
  assert.equal(missingOut.valid, false);
  assert.equal(missingOut.errorSummary, 'Missing output file');
  assert.equal(missingOut.n, 0);
  assert.equal(missingOut.wasteRate, 100);
});

test('demo batch produces expected mix of passed and failed cases and exact formatted report', () => {
  const demo = buildDemoBatch();
  assert.equal(demo.length, 18);

  const compact = demo.map((c) => toCompactResult(validateCaseTexts(c.caseId, c.inputJsonText!, c.outputJsonText)));
  const passed = compact.filter((r) => r.valid);
  const failed = compact.filter((r) => !r.valid);

  // Expect 12 passed (0, 1, 5, 9, 10..17) and 6 failed (2, 3, 4, 6, 7, 8)
  assert.equal(passed.length, 12, `Expected 12 passed, got ${passed.length}: ${failed.map((f) => `${f.caseId}:${f.errorSummary}`).join(' | ')}`);
  assert.equal(failed.length, 6);

  const stats = computeBatchStats(compact);
  const report = formatBatchReportText(stats);
  assert.ok(report.includes('Total Cases           : 18'));
  assert.ok(report.includes('Success Cases         : 12'));
  assert.ok(report.includes('Failed Cases          : 6'));
  assert.ok(report.includes('Success Rate          : 66.67%'));

  const csv = generateResultsCsv(compact);
  assert.equal(csv.split('\n').length, 19); // header + 18 rows
  assert.equal(getBasename('nested/dir/set_000001_output.json'), 'set_000001_output.json');
  assert.equal(getBasename('C:\\data\\set_000001.json'), 'set_000001.json');
});

test('pairFolderFiles pairs directly in Single-File Mode regardless of filenames and preserves basename pairing in Folder Mode', () => {
  const makeMockFile = (name: string) => ({ name, webkitRelativePath: '' }) as unknown as File;

  // Single-File Mode: completely different filenames pair directly using input basename without .json
  const single = pairFolderFiles(
    [makeMockFile('custom_input_sheet.json')],
    [makeMockFile('my_solver_result.json')],
    { inputMode: 'file', outputMode: 'file' }
  );
  assert.equal(single.cases.length, 1);
  assert.equal(single.cases[0].caseId, 'custom_input_sheet');
  assert.equal(single.matchedCount, 1);
  assert.equal(single.missingOutputCount, 0);
  assert.equal(single.orphanOutputCount, 0);

  // Folder Mode: requires <case_id>.json + <case_id>_output.json match
  const folder = pairFolderFiles(
    [makeMockFile('set_000000.json'), makeMockFile('set_000001.json')],
    [makeMockFile('set_000000_output.json'), makeMockFile('unrelated.json')],
    { inputMode: 'folder', outputMode: 'folder' }
  );
  assert.equal(folder.matchedCount, 1);
  assert.equal(folder.missingOutputCount, 1);
  assert.equal(folder.cases[0].caseId, 'set_000000');
  assert.ok(folder.cases[0].outputFile);
  assert.equal(folder.cases[1].caseId, 'set_000001');
  assert.equal(folder.cases[1].outputFile, undefined);
});

test('Waste Area (WA = L * W - n * A_set) is exact across valid, empty, failed, and missing-dimension cases and exports cleanly', () => {
  const input: InputSchema = {
    L: 1000,
    W: 500,
    pieces: [
      { id: 'R1', quantity: 2, vertices: [[0, 0], [60, 0], [60, 80], [0, 80]] },
      { id: 'C1', quantity: 1, radius: 50 },
    ],
  };
  const sheetArea = 500_000;
  const setArea = 2 * 4800 + Math.PI * 2500;

  // 1. Valid case with n = 1
  const validDetail = validateCaseData('case_valid', input, {
    placements: [
      { set_id: 1, piece_id: 'R1', vertices: [[0, 0], [60, 0], [60, 80], [0, 80]] },
      { set_id: 1, piece_id: 'R1', vertices: [[61, 0], [121, 0], [121, 80], [61, 80]] },
      { set_id: 1, piece_id: 'C1', center: [950, 450] },
    ],
  });
  assert.equal(validDetail.sheetArea, sheetArea);
  assert.ok(validDetail.wasteArea !== null);
  assert.ok(Math.abs(validDetail.wasteArea - (sheetArea - setArea)) < 1e-9);

  // 2. Empty valid case (n = 0) -> WA = L * W
  const emptyDetail = validateCaseData('case_empty', input, { placements: [] });
  assert.equal(emptyDetail.wasteArea, sheetArea);

  // 3. Failed case with valid sheet -> WA = L * W
  const failedDetail = validateCaseTexts('case_failed', JSON.stringify(input), undefined);
  assert.equal(failedDetail.valid, false);
  assert.equal(failedDetail.wasteArea, sheetArea);

  // 4. Malformed input JSON (missing L, W) -> WA = null -> N/A
  const brokenDetail = validateCaseTexts('case_broken', '{ invalid json', undefined);
  assert.equal(brokenDetail.valid, false);
  assert.equal(brokenDetail.sheetArea, null);
  assert.equal(brokenDetail.wasteArea, null);
  assert.equal(formatAreaMm2(brokenDetail.wasteArea), 'N/A');

  // 5. Direct helper clamps tiny negative fp noise to 0
  assert.equal(computeWasteArea(100, 100, 1, 10000 + 1e-12).wasteArea, 0);
  assert.equal(computeWasteArea(0, 100, 0, 0).wasteArea, null);

  // 6. Batch stats & report formatting & colon alignment
  const compact = [
    toCompactResult(validDetail),
    toCompactResult(emptyDetail),
    toCompactResult(failedDetail),
    toCompactResult(brokenDetail),
  ];
  const stats = computeBatchStats(compact);
  assert.equal(stats.wasteAreaCount, 3);
  assert.ok(stats.minWasteArea !== null && Math.abs(stats.minWasteArea - (sheetArea - setArea)) < 1e-9);
  assert.equal(stats.minWasteAreaCase, 'case_valid');
  assert.equal(stats.maxWasteArea, sheetArea);

  const report = formatBatchReportText(stats);
  const colonLines = report.split('\n').filter((l) => l.includes(':'));
  const colonPositions = new Set(colonLines.map((l) => l.indexOf(':')));
  assert.equal(colonPositions.size, 1, `Expected all colons aligned, got positions: ${[...colonPositions]}`);
  assert.ok(report.includes('Average Waste Area    : '));
  assert.ok(report.includes('Min Waste Area        : '));
  assert.ok(report.includes('Max Waste Area        : '));
  assert.ok(report.includes('mm² (case_valid)'));

  // 7. Copy Report includes per-case breakdown with waste_area_mm2, set_area_mm2, sheet_area_mm2
  const copyReport = formatCopyReportText(stats, compact);
  assert.ok(copyReport.includes('Per-Case Breakdown'));
  assert.ok(copyReport.includes('waste_area_mm2'));
  assert.ok(copyReport.includes('set_area_mm2'));
  assert.ok(copyReport.includes('sheet_area_mm2'));
  assert.ok(copyReport.includes('case_broken'));
  assert.ok(copyReport.includes('N/A'));

  // 8. CSV export includes waste_area_mm2, set_area_mm2, sheet_area_mm2
  const csv = generateResultsCsv(compact);
  const csvLines = csv.split('\n');
  assert.equal(
    csvLines[0],
    'case_id,status,sets,utilization_pct,waste_rate_pct,waste_area_mm2,set_area_mm2,sheet_area_mm2,violation_count,error_summary'
  );
  assert.ok(csvLines[1].includes((sheetArea - setArea).toFixed(2)));
  assert.ok(csvLines[4].includes('case_broken,FAIL,0,0.00,100.00,N/A,N/A,N/A'));
});
