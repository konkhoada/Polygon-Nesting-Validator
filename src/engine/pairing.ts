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
  };
}

/**
 * Formats the exact monospace Batch Summary Report required by the specification.
 */
export function formatBatchReportText(stats: BatchSummaryStats): string {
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
  const header = 'case_id,status,sets,utilization_pct,waste_rate_pct,violation_count,error_summary';
  const rows = results.map((r) =>
    [
      escapeCsvField(r.caseId),
      r.valid ? 'PASS' : 'FAIL',
      String(r.n),
      r.utilization.toFixed(2),
      r.wasteRate.toFixed(2),
      String(r.violationCount),
      escapeCsvField(r.errorSummary),
    ].join(',')
  );
  return [header, ...rows].join('\n');
}
