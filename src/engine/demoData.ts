import type { CaseSource, InputSchema, Point } from './types';

function transformVertices(vertices: Point[], dx: number, dy: number, deg: number): Point[] {
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return vertices.map(([x, y]) => [
    Number((c * x - s * y + dx).toFixed(8)),
    Number((s * x + c * y + dy).toFixed(8)),
  ]);
}

function mirrorVerticesX(vertices: Point[], dx: number, dy: number): Point[] {
  return vertices.map(([x, y]) => [Number((-x + dx).toFixed(8)), Number((y + dy).toFixed(8))]);
}

function scaleVertices(vertices: Point[], factor: number, dx: number, dy: number): Point[] {
  return vertices.map(([x, y]) => [
    Number((x * factor + dx).toFixed(8)),
    Number((y * factor + dy).toFixed(8)),
  ]);
}

// Concave U-bracket shape (CCW) with a large interior cavity [120..480] x [120..420]
const U_BRACKET: Point[] = [
  [0, 0],
  [600, 0],
  [600, 420],
  [480, 420],
  [480, 120],
  [120, 120],
  [120, 420],
  [0, 420],
];

// Asymmetric L-bracket (CCW) — fails if mirrored!
const L_BRACKET: Point[] = [
  [0, 0],
  [360, 0],
  [360, 110],
  [120, 110],
  [120, 320],
  [0, 320],
];

// Concave notch arrow polygon (CCW)
const ARROW_POLY: Point[] = [
  [0, 0],
  [280, 50],
  [220, 160],
  [280, 270],
  [0, 320],
  [70, 160],
];

// Chamfered plate (CCW)
const CHAMFER_PLATE: Point[] = [
  [30, 0],
  [270, 0],
  [300, 30],
  [300, 170],
  [270, 200],
  [30, 200],
  [0, 170],
  [0, 30],
];

/**
 * Generates a deterministic 18-case benchmark demo dataset exercising every validator rule
 * (valid multi-set concave/circle nesting, cavity nesting, exact rotations, empty valid case,
 * clearance violations, out-of-bounds, rigid-body mirror/scale errors, incomplete set, missing output).
 */
export function buildDemoBatch(): CaseSource[] {
  const cases: CaseSource[] = [];

  // Case 000000: Valid high-density multi-set irregular + circle nesting (6 sets, rotated & packed)
  {
    const input: InputSchema = {
      L: 2400,
      W: 1200,
      pieces: [
        { id: 'L1', quantity: 2, vertices: L_BRACKET },
        { id: 'P1', quantity: 1, vertices: CHAMFER_PLATE },
        { id: 'C1', quantity: 2, radius: 75 },
      ],
    };
    const placements = [];
    for (let s = 1; s <= 6; s++) {
      const col = (s - 1) % 3;
      const row = Math.floor((s - 1) / 3);
      const ox = col * 790 + 10;
      const oy = row * 590 + 10;
      placements.push(
        { set_id: s, piece_id: 'L1', vertices: transformVertices(L_BRACKET, ox, oy, 0) },
        { set_id: s, piece_id: 'L1', vertices: transformVertices(L_BRACKET, ox + 560, oy + 460, 180) },
        { set_id: s, piece_id: 'P1', vertices: transformVertices(CHAMFER_PLATE, ox + 130, oy + 120, 0) },
        { set_id: s, piece_id: 'C1', center: [ox + 655, oy + 110] },
        { set_id: s, piece_id: 'C1', center: [ox + 655, oy + 310] }
      );
    }
    cases.push({
      caseId: 'set_000000',
      inputJsonText: JSON.stringify(input),
      outputJsonText: JSON.stringify({ placements }),
    });
  }

  // Case 000001: Valid concave cavity nesting — circles & plates nested INSIDE U-bracket cavities!
  {
    const input: InputSchema = {
      L: 2600,
      W: 1000,
      pieces: [
        { id: 'U_FRAME', quantity: 1, vertices: U_BRACKET },
        { id: 'INSET_PLATE', quantity: 1, vertices: [[0, 0], [280, 0], [280, 140], [0, 140]] },
        { id: 'HUB_C1', quantity: 1, radius: 60 },
      ],
    };
    const placements = [];
    for (let s = 1; s <= 8; s++) {
      const col = (s - 1) % 4;
      const row = Math.floor((s - 1) / 4);
      const ox = col * 640 + 10;
      const oy = row * 480 + 10;
      placements.push(
        { set_id: s, piece_id: 'U_FRAME', vertices: transformVertices(U_BRACKET, ox, oy, 0) },
        // Nested squarely inside U_FRAME's [120..480] x [120..420] cavity with > 10mm clearance
        {
          set_id: s,
          piece_id: 'INSET_PLATE',
          vertices: transformVertices([[0, 0], [280, 0], [280, 140], [0, 140]], ox + 160, oy + 135, 0),
        },
        { set_id: s, piece_id: 'HUB_C1', center: [ox + 300, oy + 350] }
      );
    }
    cases.push({
      caseId: 'set_000001',
      inputJsonText: JSON.stringify(input),
      outputJsonText: JSON.stringify({ placements }),
    });
  }

  // Case 000002: FAILED — Inter-piece clearance violation (< 1.0 mm) + Circle-Polygon overlap
  {
    const input: InputSchema = {
      L: 1800,
      W: 1000,
      pieces: [
        { id: 'A1', quantity: 1, vertices: ARROW_POLY },
        { id: 'L1', quantity: 1, vertices: L_BRACKET },
        { id: 'C1', quantity: 2, radius: 85 },
      ],
    };
    const placements = [
      // Set 1: A1 and L1 placed only 0.40 mm apart (violates GAP = 1.0 mm)
      { set_id: 1, piece_id: 'A1', vertices: transformVertices(ARROW_POLY, 40, 60, 0) },
      { set_id: 1, piece_id: 'L1', vertices: transformVertices(L_BRACKET, 320.4, 60, 0) },
      { set_id: 1, piece_id: 'C1', center: [920, 200] },
      // Second circle overlaps first circle (dist = -20 mm)
      { set_id: 1, piece_id: 'C1', center: [1070, 200] },
      // Set 2: valid placements
      { set_id: 2, piece_id: 'A1', vertices: transformVertices(ARROW_POLY, 40, 560, 0) },
      { set_id: 2, piece_id: 'L1', vertices: transformVertices(L_BRACKET, 420, 560, 0) },
      { set_id: 2, piece_id: 'C1', center: [1000, 700] },
      { set_id: 2, piece_id: 'C1', center: [1300, 700] },
    ];
    cases.push({
      caseId: 'set_000002',
      inputJsonText: JSON.stringify(input),
      outputJsonText: JSON.stringify({ placements }),
    });
  }

  // Case 000003: FAILED — Out of sheet bounds (polygon protrudes past L & circle clips top edge W)
  {
    const input: InputSchema = {
      L: 1600,
      W: 900,
      pieces: [
        { id: 'P1', quantity: 1, vertices: CHAMFER_PLATE },
        { id: 'C1', quantity: 1, radius: 90 },
      ],
    };
    const placements = [
      { set_id: 1, piece_id: 'P1', vertices: transformVertices(CHAMFER_PLATE, 100, 100, 0) },
      { set_id: 1, piece_id: 'C1', center: [600, 200] },
      // Set 2 protrudes past right edge L=1600 and top edge W=900
      { set_id: 2, piece_id: 'P1', vertices: transformVertices(CHAMFER_PLATE, 1345, 320, 0) },
      { set_id: 2, piece_id: 'C1', center: [980, 840] },
    ];
    cases.push({
      caseId: 'set_000003',
      inputJsonText: JSON.stringify(input),
      outputJsonText: JSON.stringify({ placements }),
    });
  }

  // Case 000004: FAILED — Rigid-body transform violation (mirrored L-bracket — flipping forbidden!)
  {
    const input: InputSchema = {
      L: 1500,
      W: 900,
      pieces: [
        { id: 'L1', quantity: 1, vertices: L_BRACKET },
        { id: 'C1', quantity: 1, radius: 70 },
      ],
    };
    const placements = [
      { set_id: 1, piece_id: 'L1', vertices: transformVertices(L_BRACKET, 60, 60, 0) },
      { set_id: 1, piece_id: 'C1', center: [600, 200] },
      // Mirrored along X — illegal reflection
      { set_id: 2, piece_id: 'L1', vertices: mirrorVerticesX(L_BRACKET, 1280, 120) },
      { set_id: 2, piece_id: 'C1', center: [1350, 720] },
    ];
    cases.push({
      caseId: 'set_000004',
      inputJsonText: JSON.stringify(input),
      outputJsonText: JSON.stringify({ placements }),
    });
  }

  // Case 000005: Valid empty placements (n = 0, Utilization = 0%, Waste Rate = 100%)
  {
    const input: InputSchema = {
      L: 6000,
      W: 1500,
      pieces: [
        { id: 'R1', quantity: 2, vertices: [[0, 0], [300, 0], [300, 200], [0, 200]] },
        { id: 'C1', quantity: 1, radius: 100 },
      ],
    };
    cases.push({
      caseId: 'set_000005',
      inputJsonText: JSON.stringify(input),
      outputJsonText: JSON.stringify({ placements: [] }),
    });
  }

  // Case 000006: FAILED — Missing output file
  {
    const input: InputSchema = {
      L: 6000,
      W: 1500,
      pieces: [{ id: 'R1', quantity: 1, vertices: [[0, 0], [400, 0], [400, 300], [0, 300]] }],
    };
    cases.push({
      caseId: 'set_000006',
      inputJsonText: JSON.stringify(input),
      outputJsonText: undefined,
    });
  }

  // Case 000007: FAILED — Incomplete set (set 2 missing one required C1 circle)
  {
    const input: InputSchema = {
      L: 2000,
      W: 1000,
      pieces: [
        { id: 'P1', quantity: 1, vertices: CHAMFER_PLATE },
        { id: 'C1', quantity: 2, radius: 60 },
      ],
    };
    const placements = [
      { set_id: 1, piece_id: 'P1', vertices: transformVertices(CHAMFER_PLATE, 40, 40, 0) },
      { set_id: 1, piece_id: 'C1', center: [500, 140] },
      { set_id: 1, piece_id: 'C1', center: [680, 140] },
      // Set 2 has P1 and only 1 C1 instead of 2
      { set_id: 2, piece_id: 'P1', vertices: transformVertices(CHAMFER_PLATE, 40, 400, 0) },
      { set_id: 2, piece_id: 'C1', center: [500, 500] },
    ];
    cases.push({
      caseId: 'set_000007',
      inputJsonText: JSON.stringify(input),
      outputJsonText: JSON.stringify({ placements }),
    });
  }

  // Case 000008: FAILED — Rigid-body scaling error (1.03x scaled polygon)
  {
    const input: InputSchema = {
      L: 1600,
      W: 900,
      pieces: [
        { id: 'A1', quantity: 1, vertices: ARROW_POLY },
        { id: 'C1', quantity: 1, radius: 65 },
      ],
    };
    const placements = [
      { set_id: 1, piece_id: 'A1', vertices: scaleVertices(ARROW_POLY, 1.03, 100, 100) },
      { set_id: 1, piece_id: 'C1', center: [650, 260] },
    ];
    cases.push({
      caseId: 'set_000008',
      inputJsonText: JSON.stringify(input),
      outputJsonText: JSON.stringify({ placements }),
    });
  }

  // Case 000009: Valid arbitrary non-axis-aligned rotations (0°, 30°, 67°, 145°, 225°) + touching boundary
  {
    const input: InputSchema = {
      L: 2400,
      W: 1100,
      pieces: [
        { id: 'A1', quantity: 1, vertices: ARROW_POLY },
        { id: 'C1', quantity: 2, radius: 80 },
      ],
    };
    const angles = [0, 30, 67, 145, 225];
    const placements = [];
    for (let i = 0; i < angles.length; i++) {
      const s = i + 1;
      const cx = 240 + i * 470;
      const rad = (angles[i] * Math.PI) / 180;
      const cosA = Math.cos(rad);
      const sinA = Math.sin(rad);
      // Rotate around A1 local center (140, 160) so piece stays centered at (cx, 550)
      const rotatedArrow: Point[] = ARROW_POLY.map(([x, y]) => {
        const lx = x - 140;
        const ly = y - 160;
        return [
          Number((cosA * lx - sinA * ly + cx).toFixed(8)),
          Number((sinA * lx + cosA * ly + 550).toFixed(8)),
        ];
      });
      placements.push(
        { set_id: s, piece_id: 'A1', vertices: rotatedArrow },
        // Circles tangent to bottom edge (y = 80 = r) and top edge (y = 1020 = W - r) -> touching allowed!
        { set_id: s, piece_id: 'C1', center: [cx, 80] },
        { set_id: s, piece_id: 'C1', center: [cx, 1020] }
      );
    }
    cases.push({
      caseId: 'set_000009',
      inputJsonText: JSON.stringify(input),
      outputJsonText: JSON.stringify({ placements }),
    });
  }

  // Cases 000010 .. 000017: 8 additional varied valid benchmark cases (varying sizes, utilization, set counts)
  const extraConfigs = [
    { id: 'set_000010', L: 6000, W: 1500, cols: 14, rows: 3, pw: 380, ph: 440, r: 45 },
    { id: 'set_000011', L: 6000, W: 1500, cols: 11, rows: 3, pw: 480, ph: 430, r: 60 },
    { id: 'set_000012', L: 4000, W: 1500, cols: 8, rows: 3, pw: 440, ph: 430, r: 55 },
    { id: 'set_000013', L: 3000, W: 1200, cols: 6, rows: 2, pw: 420, ph: 510, r: 65 },
    { id: 'set_000014', L: 5000, W: 1500, cols: 10, rows: 3, pw: 440, ph: 440, r: 50 },
    { id: 'set_000015', L: 6000, W: 1500, cols: 15, rows: 4, pw: 340, ph: 330, r: 36 },
    { id: 'set_000016', L: 2500, W: 1000, cols: 5, rows: 2, pw: 420, ph: 420, r: 52 },
    { id: 'set_000017', L: 4500, W: 1500, cols: 9, rows: 3, pw: 430, ph: 440, r: 58 },
  ];

  for (const cfg of extraConfigs) {
    // Concave stepped hex-plate
    const poly: Point[] = [
      [0, 0],
      [cfg.pw - cfg.r * 2 - 12, 0],
      [cfg.pw - cfg.r * 2 - 12, cfg.ph * 0.45],
      [cfg.pw, cfg.ph * 0.45],
      [cfg.pw, cfg.ph],
      [0, cfg.ph],
    ];
    const input: InputSchema = {
      L: cfg.L,
      W: cfg.W,
      pieces: [
        { id: 'STEP_P', quantity: 1, vertices: poly },
        { id: 'DISC_C', quantity: 1, radius: cfg.r },
      ],
    };

    const placements = [];
    const cellW = cfg.L / cfg.cols;
    const cellH = cfg.W / cfg.rows;
    let setId = 1;
    for (let r = 0; r < cfg.rows; r++) {
      for (let c = 0; c < cfg.cols; c++) {
        const ox = c * cellW + 4;
        const oy = r * cellH + 4;
        placements.push(
          { set_id: setId, piece_id: 'STEP_P', vertices: transformVertices(poly, ox, oy, 0) },
          {
            set_id: setId,
            piece_id: 'DISC_C',
            center: [ox + cfg.pw - cfg.r - 2, oy + cfg.r + 2],
          }
        );
        setId++;
      }
    }

    cases.push({
      caseId: cfg.id,
      inputJsonText: JSON.stringify(input),
      outputJsonText: JSON.stringify({ placements }),
    });
  }

  return cases;
}
