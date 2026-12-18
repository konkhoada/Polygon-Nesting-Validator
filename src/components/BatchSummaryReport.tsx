import React, { useMemo, useState } from 'react';
import { Copy, Check, Download } from 'lucide-react';
import type { BatchSummaryStats, CompactCaseResult } from '../engine/types';
import {
  formatAreaMm2,
  formatBatchReportText,
  formatCopyReportText,
} from '../engine/pairing';

interface BatchSummaryReportProps {
  stats: BatchSummaryStats;
  results: CompactCaseResult[];
  onExportCsv: () => void;
}

export const BatchSummaryReport: React.FC<BatchSummaryReportProps> = ({
  stats,
  results,
  onExportCsv,
}) => {
  const [copied, setCopied] = useState(false);
  const reportText = useMemo(() => formatBatchReportText(stats), [stats]);
  const copyReportText = useMemo(() => formatCopyReportText(stats, results), [stats, results]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(copyReportText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback textarea copy in sandboxed iframe environments
      const ta = document.createElement('textarea');
      ta.value = copyReportText;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <section
      id="summary-section"
      aria-label="Batch summary report"
      className="bg-white border border-slate-200 rounded-lg overflow-hidden"
    >
      {/* Top KPI Row */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 divide-y lg:divide-y-0 divide-x divide-slate-200 border-b border-slate-200">
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Success Rate</div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 tabular-nums">
            <span className="text-xl xl:text-2xl font-bold text-slate-900">
              {stats.validPct.toFixed(2)}%
            </span>
            <span className="text-xs text-slate-500 whitespace-nowrap">
              {stats.validCount} / {stats.total}
            </span>
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Average Sets (n)</div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 tabular-nums">
            <span className="text-xl xl:text-2xl font-bold text-slate-900">
              {stats.avgSets.toFixed(2)}
            </span>
            <span className="text-xs text-slate-500 whitespace-nowrap">
              range {stats.minSets}–{stats.maxSets}
            </span>
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Average Utilization</div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 tabular-nums">
            <span className="text-xl xl:text-2xl font-bold text-emerald-700">
              {stats.avgUtil.toFixed(2)}%
            </span>
            <span className="text-xs text-slate-500 whitespace-nowrap">
              max {stats.maxUtil.toFixed(2)}%
            </span>
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Average Waste Rate</div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 tabular-nums">
            <span className="text-xl xl:text-2xl font-bold text-slate-900">
              {stats.avgWaste.toFixed(2)}%
            </span>
            <span className="text-xs text-slate-500 whitespace-nowrap">
              min {stats.minWaste.toFixed(2)}%
            </span>
          </div>
        </div>

        <div className="p-4 col-span-2 md:col-span-1">
          <div className="text-xs font-medium text-slate-500">Average Waste Area</div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 tabular-nums">
            <span className="text-xl xl:text-2xl font-bold text-slate-900">
              {formatAreaMm2(stats.avgWasteArea)}
            </span>
            {stats.avgWasteArea !== null && (
              <span className="text-xs font-medium text-slate-500">mm²</span>
            )}
          </div>
          {stats.minWasteArea !== null && (
            <div className="mt-0.5 text-xs text-slate-500 tabular-nums truncate">
              min {formatAreaMm2(stats.minWasteArea)} mm²
            </div>
          )}
        </div>
      </div>

      {/* Exact Monospace Summary Report Block */}
      <div className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 tracking-tight">
              Batch Summary Report
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              IEEE 754 double precision · Tolerance 1e-6 mm · Min clearance 1.0 mm · WA = L × W − n × A_set
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Copied Report</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Report</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onExportCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        <pre
          data-testid="batch-summary-report"
          className="font-mono text-[10.5px] sm:text-[13px] leading-relaxed text-slate-900 bg-slate-50 border border-slate-200 rounded-md p-3 sm:p-4 overflow-x-auto tabular-nums select-all"
        >
          {reportText}
        </pre>
      </div>
    </section>
  );
};
