import type { BatchSummaryStats, CaseSource, CompactCaseResult } from './types';

/**
 * Extracts filename basename stripping nested folder prefixes (supports / and \).
 */
export function getBasename(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

export type UploadSelectionMode = 'none' | 'folder' | 'file';

export interface PairFilesOptions {
  inputMode?: UploadSelectionMode;
  outputMode?: UploadSelectionMode;
}

function filterValidJsonFiles(files: File[]): File[] {
  const valid: File[] = [];
  for (const file of files) {
    const base = getBasename(file.webkitRelativePath || file.name);
    if (base.startsWith('._') || base.startsWith('.')) continue;
    if (!base.toLowerCase().endsWith('.json')) continue;
    valid.push(file);
  }
  return valid;
}

function stripJsonExtension(filename: string): string {
  return filename.toLowerCase().endsWith('.json') ? filename.slice(0, -5) : filename;
}

/**
 * Pairs uploaded input JSON files with output JSON files.
 * - Single-File Mode (1 input + 1 output picked via "Select File"): pairs directly regardless of filenames.
 * - Folder / Multi-File Mode: matches <case_id>.json with <case_id>_output.json by basename.
 * Ignores non-JSON files and macOS hidden AppleDouble files (._*).
 */
export function pairFolderFiles(
  inputFiles: File[],
  outputFiles: File[],
  options?: PairFilesOptions
): {
  cases: CaseSource[];
  inputJsonCount: number;
  outputJsonCount: number;
  matchedCount: number;
  missingOutputCount: number;
  orphanOutputCount: number;
} {
  const validInputs = filterValidJsonFiles(inputFiles);
  const validOutputs = filterValidJsonFiles(outputFiles);

  // Single-File Mode: direct 1-to-1 pairing regardless of filenames
  if (
    options?.inputMode === 'file' &&
    options?.outputMode === 'file' &&
    validInputs.length === 1 &&
    validOutputs.length === 1
  ) {
    const inputFile = validInputs[0];
    const outputFile = validOutputs[0];
    const base = getBasename(inputFile.webkitRelativePath || inputFile.name);
    const caseId = stripJsonExtension(base) || base;
    return {
      cases: [{ caseId, inputFile, outputFile }],
      inputJsonCount: 1,
      outputJsonCount: 1,
      matchedCount: 1,
      missingOutputCount: 0,
      orphanOutputCount: 0,
    };
  }

  const inputMap = new Map<string, File>();
  const outputMap = new Map<string, File>();

  for (const file of validInputs) {
    const base = getBasename(file.webkitRelativePath || file.name);
    const caseId = stripJsonExtension(base);
    if (caseId.length > 0) {
      inputMap.set(caseId, file);
    }
  }

  for (const file of validOutputs) {
    const base = getBasename(file.webkitRelativePath || file.name);
    const lower = base.toLowerCase();
    if (lower.endsWith('_output.json')) {
      const caseId = base.slice(0, -'_output.json'.length);
      if (caseId.length > 0) {
        outputMap.set(caseId, file);
      }
    } else if (options?.outputMode === 'file' && validOutputs.length === 1) {
      // Single output file chosen before input file (arbitrary filename)
      const fallbackId = stripJsonExtension(base);
      if (fallbackId.length > 0) {
        outputMap.set(fallbackId, file);
      }
    }
  }

  const sortedIds = Array.from(inputMap.keys()).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
  );

  let matchedCount = 0;
  let missingOutputCount = 0;
  const cases: CaseSource[] = [];

  for (const caseId of sortedIds) {
    const inputFile = inputMap.get(caseId)!;
    const outputFile = outputMap.get(caseId);
    if (outputFile) {
      matchedCount++;
    } else {
      missingOutputCount++;
    }
    cases.push({
      caseId,
      inputFile,
      outputFile,
    });
  }

  let orphanOutputCount = 0;
  for (const outId of outputMap.keys()) {
    if (!inputMap.has(outId)) {
      orphanOutputCount++;
    }
  }

  return {
    cases,
    inputJsonCount: inputMap.size,
    outputJsonCount: outputMap.size,
    matchedCount,
    missingOutputCount,
    orphanOutputCount,
  };
}

/**
 * Formats an area value in mm² consistently to 2 decimal places with thousands separators.
 */
export function formatAreaMm2(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return 'N/A';
  }
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/**
 * Computes aggregate batch statistics across all evaluated cases.
 */
export function computeBatchStats(results: CompactCaseResult[]): BatchSummaryStats {
  const total = results.length;
  if (total === 0) {
    return {
      total: 0,
      validCount: 0,
      invalidCount: 0,
      validPct: 0,
      avgSets: 0,
      minSets: 0,
      minSetsCase: '-',
      maxSets: 0,
      maxSetsCase: '-',
      avgUtil: 0,
      minUtil: 0,
      minUtilCase: '-',
      maxUtil: 0,
      maxUtilCase: '-',
      avgWaste: 0,
      minWaste: 0,
      minWasteCase: '-',
      maxWaste: 0,
      maxWasteCase: '-',
      avgWasteArea: null,
      minWasteArea: null,
      minWasteAreaCase: '-',
      maxWasteArea: null,
      maxWasteAreaCase: '-',
      wasteAreaCount: 0,
    };
  }

  let validCount = 0;
  let sumSets = 0;
  let sumUtil = 0;
  let sumWaste = 0;

  let minSets = Infinity;
  let minSetsCase = results[0].caseId;
  let maxSets = -Infinity;
  let maxSetsCase = results[0].caseId;

  let minUtil = Infinity;
  let minUtilCase = results[0].caseId;
  let maxUtil = -Infinity;
  let maxUtilCase = results[0].caseId;

  let minWaste = Infinity;
  let minWasteCase = results[0].caseId;
  let maxWaste = -Infinity;
  let maxWasteCase = results[0].caseId;

  let sumWasteArea = 0;
  let wasteAreaCount = 0;
  let minWasteArea = Infinity;
  let minWasteAreaCase = '-';
  let maxWasteArea = -Infinity;
  let maxWasteAreaCase = '-';

  for (const r of results) {
    if (r.valid) validCount++;
    sumSets += r.n;
    sumUtil += r.utilization;
    sumWaste += r.wasteRate;

    if (r.n < minSets) {
      minSets = r.n;
      minSetsCase = r.caseId;
    }
    if (r.n > maxSets) {
      maxSets = r.n;
      maxSetsCase = r.caseId;
    }

    if (r.utilization < minUtil) {
      minUtil = r.utilization;
      minUtilCase = r.caseId;
    }
    if (r.utilization > maxUtil) {
      maxUtil = r.utilization;
      maxUtilCase = r.caseId;
    }

    if (r.wasteRate < minWaste) {
      minWaste = r.wasteRate;
      minWasteCase = r.caseId;
    }
    if (r.wasteRate > maxWaste) {
      maxWaste = r.wasteRate;
      maxWasteCase = r.caseId;
    }

    if (r.wasteArea !== null && Number.isFinite(r.wasteArea)) {
      sumWasteArea += r.wasteArea;
      wasteAreaCount++;
      if (r.wasteArea < minWasteArea) {
        minWasteArea = r.wasteArea;
        minWasteAreaCase = r.caseId;
      }
      if (r.wasteArea > maxWasteArea) {
        maxWasteArea = r.wasteArea;
        maxWasteAreaCase = r.caseId;
      }
    }
  }

  const invalidCount = total - validCount;
  return {
    total,
    validCount,
    invalidCount,
    validPct: (validCount / total) * 100,
    avgSets: sumSets / total,
    minSets,
    minSetsCase,
    maxSets,
    maxSetsCase,
    avgUtil: sumUtil / total,
    minUtil,
    minUtilCase,
    maxUtil,
    maxUtilCase,
    avgWaste: sumWaste / total,
    minWaste,
    minWasteCase,
    maxWaste,
    maxWasteCase,
    avgWasteArea: wasteAreaCount > 0 ? sumWasteArea / wasteAreaCount : null,
    minWasteArea: wasteAreaCount > 0 ? minWasteArea : null,
    minWasteAreaCase,
    maxWasteArea: wasteAreaCount > 0 ? maxWasteArea : null,
    maxWasteAreaCase,
    wasteAreaCount,
  };
}

/**
 * Formats the exact monospace Batch Summary Report with consistent colon alignment.
 */
export function formatBatchReportText(stats: BatchSummaryStats): string {
  const avgWaText =
    stats.avgWasteArea !== null ? `${formatAreaMm2(stats.avgWasteArea)} mm²` : 'N/A';
  const minWaText =
    stats.minWasteArea !== null
      ? `${formatAreaMm2(stats.minWasteArea)} mm² (${stats.minWasteAreaCase})`
      : 'N/A';
  const maxWaText =
    stats.maxWasteArea !== null
      ? `${formatAreaMm2(stats.maxWasteArea)} mm² (${stats.maxWasteAreaCase})`
      : 'N/A';

  return [
    `Total Cases           : ${stats.total}`,
    `Success Cases         : ${stats.validCount}`,
    `Failed Cases          : ${stats.invalidCount}`,
    `Success Rate          : ${stats.validPct.toFixed(2)}%`,
    ``,
    `Average Sets (n)      : ${stats.avgSets.toFixed(2)}`,
    `Min Sets              : ${stats.minSets}  (${stats.minSetsCase})`,
    `Max Sets              : ${stats.maxSets}  (${stats.maxSetsCase})`,
    ``,
    `Average Utilization   : ${stats.avgUtil.toFixed(2)}%`,
    `Min Utilization       : ${stats.minUtil.toFixed(2)}% (${stats.minUtilCase})`,
    `Max Utilization       : ${stats.maxUtil.toFixed(2)}% (${stats.maxUtilCase})`,
    ``,
    `Average Waste Rate    : ${stats.avgWaste.toFixed(2)}%`,
    `Min Waste Rate        : ${stats.minWaste.toFixed(2)}% (${stats.minWasteCase})`,
    `Max Waste Rate        : ${stats.maxWaste.toFixed(2)}% (${stats.maxWasteCase})`,
    ``,
    `Average Waste Area    : ${avgWaText}`,
    `Min Waste Area        : ${minWaText}`,
    `Max Waste Area        : ${maxWaText}`,
  ].join('\n');
}

/**
 * Formats the full clipboard report including Batch Summary + Per-Case Breakdown
 * with waste_area_mm2, set_area_mm2, and sheet_area_mm2 columns.
 */
export function formatCopyReportText(
  stats: BatchSummaryStats,
  results: CompactCaseResult[]
): string {
  const summary = formatBatchReportText(stats);
  if (results.length === 0) return summary;

  const sorted = [...results].sort((a, b) =>
    a.caseId.localeCompare(b.caseId, undefined, { numeric: true, sensitivity: 'base' })
  );

  const headers = [
    'case_id',
    'status',
    'sets',
    'utilization_pct',
    'waste_rate_pct',
    'waste_area_mm2',
    'set_area_mm2',
    'sheet_area_mm2',
  ];

  const rows = sorted.map((r) => [
    r.caseId,
    r.valid ? 'PASS' : 'FAIL',
    String(r.n),
    r.utilization.toFixed(2),
    r.wasteRate.toFixed(2),
    r.wasteArea !== null ? r.wasteArea.toFixed(2) : 'N/A',
    r.setArea !== null ? r.setArea.toFixed(2) : 'N/A',
    r.sheetArea !== null ? r.sheetArea.toFixed(2) : 'N/A',
  ]);

  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((row) => row[i].length))
  );

  const padCell = (val: string, colIdx: number) =>
    colIdx <= 1 ? val.padEnd(widths[colIdx]) : val.padStart(widths[colIdx]);

  const headerLine = headers.map((h, i) => padCell(h, i)).join('  ');
  const separatorLine = widths.map((w) => '-'.repeat(w)).join('  ');
  const dataLines = rows.map((row) => row.map((v, i) => padCell(v, i)).join('  '));

  return [
    summary,
    '',
    'Per-Case Breakdown',
    headerLine,
    separatorLine,
    ...dataLines,
  ].join('\n');
}

function escapeCsvField(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Generates RFC 4180 CSV content for the batch validation results.
 */
export function generateResultsCsv(results: CompactCaseResult[]): string {
  const header =
    'case_id,status,sets,utilization_pct,waste_rate_pct,waste_area_mm2,set_area_mm2,sheet_area_mm2,violation_count,error_summary';
  const rows = results.map((r) =>
    [
      escapeCsvField(r.caseId),
      r.valid ? 'PASS' : 'FAIL',
      String(r.n),
      r.utilization.toFixed(2),
      r.wasteRate.toFixed(2),
      r.wasteArea !== null ? r.wasteArea.toFixed(2) : 'N/A',
      r.setArea !== null ? r.setArea.toFixed(2) : 'N/A',
      r.sheetArea !== null ? r.sheetArea.toFixed(2) : 'N/A',
      String(r.violationCount),
      escapeCsvField(r.errorSummary),
    ].join(',')
  );
  return [header, ...rows].join('\n');
}
