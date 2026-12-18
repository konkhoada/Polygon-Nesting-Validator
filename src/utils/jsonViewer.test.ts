import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildJsonLines,
  collectFoldableSubpaths,
  computeJsonHeaderMetrics,
  computeVisibleLineRange,
  formatJsonForCopy,
  parseJsonForViewer,
  tokenizeJsonLine,
} from './jsonViewer';

test('parseJsonForViewer parses valid JSON and falls back gracefully on malformed syntax', () => {
  const valid = parseJsonForViewer('{"L":6000,"W":1500,"pieces":[]}');
  assert.equal(valid.ok, true);

  const invalid = parseJsonForViewer('{\n  "L": 6000,\n  broken\n}');
  assert.equal(invalid.ok, false);
  if (!invalid.ok) {
    assert.ok(invalid.error.length > 0);
    assert.equal(invalid.rawLines.length, 4);
    assert.equal(invalid.rawLines[2].text, '  broken');
  }
});

test('buildJsonLines formats pretty and compact modes and folds large pieces/vertices cleanly', () => {
  const sample = {
    L: 6000,
    W: 1500,
    pieces: [
      {
        id: 'P1',
        quantity: 2,
        vertices: Array.from({ length: 20 }, (_, i) => [i * 10, i * 5]),
      },
    ],
  };

  // Pretty mode expands all 20 vertices (each [x, y] pair cleanly on 1 line)
  const prettyLines = buildJsonLines(sample, 'pretty', new Set());
  assert.ok(prettyLines.length > 25);
  assert.ok(prettyLines.some((l) => l.text.includes('"L": 6000')));
  assert.ok(prettyLines.some((l) => l.text.includes('[0, 0],')));

  // Compact mode collapses the 20-vertex array onto a single preview line
  const compactLines = buildJsonLines(sample, 'compact', new Set());
  assert.ok(compactLines.length < 15);
  assert.ok(compactLines.some((l) => l.text.includes('20 vertices')));

  // Folding $.pieces[0] collapses the piece object with id and quantity preview
  const folded = buildJsonLines(sample, 'pretty', new Set(['$.pieces[0]']));
  const foldedRow = folded.find((l) => l.foldPath === '$.pieces[0]');
  assert.ok(foldedRow?.isFolded);
  assert.ok(foldedRow?.text.includes('id: "P1", quantity: 2'));
  assert.ok(foldedRow?.text.includes('3 keys'));

  // Folded object without quantity keeps { id: "...", ... N keys } or { ... N keys } format
  const withoutQuantity = {
    placements: [
      { set_id: 1, piece_id: 'P1', center: [10, 20] },
      { a: 1, b: 2 },
    ],
  };
  const foldedNoQty = buildJsonLines(
    withoutQuantity,
    'pretty',
    new Set(['$.placements[0]', '$.placements[1]'])
  );
  const placementRow = foldedNoQty.find((l) => l.foldPath === '$.placements[0]');
  const plainRow = foldedNoQty.find((l) => l.foldPath === '$.placements[1]');
  assert.ok(placementRow?.text.includes('piece_id: "P1", … 3 keys'));
  assert.equal(placementRow?.text.includes('quantity:'), false);
  assert.ok(plainRow?.text.includes('{ … 2 keys }'));

  // collectFoldableSubpaths targets piece items AND nested arrays without collapsing root $ or $.pieces
  const subpaths = collectFoldableSubpaths(sample);
  assert.equal(subpaths.has('$'), false);
  assert.equal(subpaths.has('$.pieces'), false);
  assert.equal(subpaths.has('$.pieces[0]'), true);
  assert.equal(subpaths.has('$.pieces[0].vertices'), true);
});

test('tokenizeJsonLine distinguishes keys, strings, numbers, booleans, null, and punctuation', () => {
  const tokens = tokenizeJsonLine('"id": "R1", "qty": 2, "ok": true, "err": null');
  assert.ok(tokens.some((t) => t.type === 'key' && t.value === '"id"'));
  assert.ok(tokens.some((t) => t.type === 'string' && t.value === '"R1"'));
  assert.ok(tokens.some((t) => t.type === 'number' && t.value === '2'));
  assert.ok(tokens.some((t) => t.type === 'boolean' && t.value === 'true'));
  assert.ok(tokens.some((t) => t.type === 'null' && t.value === 'null'));
});

test('computeVisibleLineRange bounds rendered rows for 50,000-line JSON documents', () => {
  const win = computeVisibleLineRange(50000, 10000, 600, 20, 10);
  assert.equal(win.totalHeight, 1000000);
  assert.equal(win.startIndex, 490);
  assert.equal(win.endIndex, 540);
  assert.equal(win.endIndex - win.startIndex, 50);
  assert.equal(win.offsetTop, 9800);
});

test('formatJsonForCopy produces 2-space pretty JSON or minified compact JSON', () => {
  const raw = '{"L":100,"W":50}';
  assert.equal(formatJsonForCopy(raw, 'pretty'), '{\n  "L": 100,\n  "W": 50\n}');
  assert.equal(formatJsonForCopy(raw, 'compact'), '{"L":100,"W":50}');
});

test('computeJsonHeaderMetrics computes piece types/total qty for input and placements/sets for output', () => {
  const input = {
    L: 2400,
    W: 1200,
    pieces: [
      { id: 'L1', quantity: 2, vertices: [[0, 0], [10, 0], [10, 10]] },
      { id: 'P1', quantity: 1, vertices: [[0, 0], [10, 0], [10, 10]] },
      { id: 'C1', quantity: 2, radius: 50 },
    ],
  };
  assert.deepEqual(computeJsonHeaderMetrics(input, 'input'), {
    kind: 'input',
    pieceTypes: 3,
    totalQty: 5,
  });

  const output = {
    placements: [
      { set_id: 1, piece_id: 'L1', vertices: [[0, 0], [10, 0], [10, 10]] },
      { set_id: 1, piece_id: 'C1', center: [50, 50] },
      { set_id: 2, piece_id: 'L1', vertices: [[20, 0], [30, 0], [30, 10]] },
    ],
  };
  assert.deepEqual(computeJsonHeaderMetrics(output, 'output'), {
    kind: 'output',
    placementCount: 3,
    setCount: 2,
  });

  // Graceful null fallback for malformed / unrelated JSON
  assert.equal(computeJsonHeaderMetrics({ hello: 'world' }, 'input'), null);
  assert.equal(computeJsonHeaderMetrics(null, 'output'), null);
});
