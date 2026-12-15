# NestCheck 2026 — 2D Irregular Nesting Batch Validator & Visualizer

A 100% client-side React + TypeScript + Tailwind CSS web application for batch-validating and visually inspecting solutions to the **IT Hackathon 2026 2D Irregular Nesting Problem**. All geometry checks and SVG rendering run locally in the browser with zero network requests and no API keys required.

## Prerequisites

- **Node.js** 20+ (includes `npm`)
- A modern Chromium, Firefox, or Safari browser (for folder upload via `webkitdirectory`)

## Quick Start

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Start the local development server**

   ```bash
   npm run dev
   ```

3. **Open the app**

   Visit [http://localhost:3000](http://localhost:3000) in your browser.

> No `.env` file or API keys are required.

## Production Build & Static Hosting

Build the static production bundle:

```bash
npm run build
```

Preview the production build locally:

```bash
npm run preview
```

Because the app is 100% client-side, the generated `dist/` folder can also be deployed directly to any static host (GitHub Pages, Cloudflare Pages, Netlify, Vercel, or Cloud Run).

## Running Tests & Type Checks

Run the exact geometry engine unit tests:

```bash
npx tsx --test src/engine/validator.test.ts
```

Run TypeScript type checking:

```bash
npm run lint
```

## How to Use

### 1. Prepare Your Folders

- **Inputs Folder**: Contains input files named `<case_id>.json` (e.g., `set_000000.json` to `set_000999.json`).
- **Outputs Folder**: Contains solution files named `<case_id>_output.json` (e.g., `set_000000_output.json` to `set_000999_output.json`).

Files are matched automatically by basename (nested subfolder paths and non-JSON files are ignored). Any input file without a matching output file is marked **Failed** with `"Missing output file"`.

You can also click **Load Demo Batch** to test the app immediately with a built-in 18-case dataset covering both valid and failing layouts.

### 2. Run Batch Validation

1. Click **Select Inputs** and choose your inputs folder.
2. Click **Select Outputs** and choose your outputs folder.
3. Validation runs automatically in non-blocking async chunks (or click **Run Validation** to re-run), updating the progress bar (`Processed X / N cases`) without freezing the UI.

### 3. Review the Summary Report & Export

- View the exact monospace **Batch Summary Report** with success rate, min/max/average sets (`n`), utilization (`%`), and waste rate (`%`).
- Click **Copy Report** to copy the formatted text to your clipboard.
- Click **Export CSV** to download `nesting_validation_report.csv`.

### 4. Inspect Individual Cases in the SVG Visualizer

- Use the **All / Passed / Failed** filter tabs, **Search Case ID** box, and sortable columns in the Case Inspector table to locate cases.
- Click any row (or **Inspect**) to open the interactive SVG visualizer:
  - Origin `(0, 0)` is at the **bottom-left** with an upward Y-axis.
  - Polygons render as exact `<polygon>` elements and circles as exact `<circle>` elements.
  - Pieces are colored by `set_id`; out-of-bounds pieces, transform errors, and colliding pairs are highlighted in bright red (`#ef4444`).
  - **Scroll** to zoom toward the cursor, **drag** to pan, use **Reset View**, toggle **Grid** / **Labels**, hover pieces for tooltips, or click any diagnostic item in the right panel to focus the offending piece(s).

## Expected JSON Schemas

**Input (`<case_id>.json`):**

```json
{
  "L": 6000,
  "W": 1500,
  "pieces": [
    { "id": "R1", "quantity": 2, "vertices": [[0, 0], [60, 0], [60, 80], [0, 80]] },
    { "id": "C1", "quantity": 1, "radius": 50 }
  ]
}
```

**Output (`<case_id>_output.json`):**

```json
{
  "placements": [
    { "set_id": 1, "piece_id": "R1", "vertices": [[0, 0], [60, 0], [60, 80], [0, 80]] },
    { "set_id": 1, "piece_id": "C1", "center": [260, 50] }
  ]
}
```

An empty `"placements": []` array is valid (`n = 0`, Utilization `0.00%`, Waste Rate `100.00%`).

## Validation Rules Checked

All checks run in IEEE 754 double precision (`EPS = 1e-6` mm, minimum inter-piece clearance `GAP = 1.0` mm):

1. **Schema & Set Completeness**: Valid integer `set_id`, valid `piece_id`, exact required `quantity` for every piece in each set, exact vertex count/order for polygons, and numeric `center` for circles.
2. **Rigid-Body Transform (Polygons)**: Complex-number optimal rotation + translation fitting (no flipping or scaling) with max vertex error `<= 1e-6` mm.
3. **Sheet Boundary (Touching Allowed)**: Polygons within `[-EPS, L + EPS] × [-EPS, W + EPS]`; circles within `[r - EPS, L - r + EPS] × [r - EPS, W - r + EPS]`.
4. **Inter-Piece Clearance (`>= 1.0 - EPS` mm)**: Exact circle–circle, polygon–circle, and concave-safe polygon–polygon distance checks (supporting valid placements inside concave cavities).
5. **Strict Case Failure**: Any violation fails the entire case (`n = 0`, Utilization `0.00%`, Waste Rate `100.00%`).
