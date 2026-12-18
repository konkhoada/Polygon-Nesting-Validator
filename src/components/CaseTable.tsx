import React, { useMemo, useState } from 'react';
import {
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  CheckCircle2,
  XCircle,
  ChevronLeft,
  ChevronRight,
  Eye,
} from 'lucide-react';
import type { CompactCaseResult } from '../engine/types';
import { formatAreaMm2 } from '../engine/pairing';

export type StatusFilter = 'all' | 'passed' | 'failed';
export type SortField = 'caseId' | 'n' | 'utilization' | 'wasteRate' | 'wasteArea';
export type SortDirection = 'asc' | 'desc';

interface CaseTableProps {
  results: CompactCaseResult[];
  onInspectCase: (caseId: string) => void;
}

const PAGE_SIZE = 50;

export const CaseTable: React.FC<CaseTableProps> = ({ results, onInspectCase }) => {
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');
  const [sortField, setSortField] = useState<SortField>('caseId');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const [page, setPage] = useState(1);

  const counts = useMemo(() => {
    let passed = 0;
    let failed = 0;
    for (const r of results) {
      if (r.valid) passed++;
      else failed++;
    }
    return { all: results.length, passed, failed };
  }, [results]);

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = results.filter((r) => {
      if (filter === 'passed' && !r.valid) return false;
      if (filter === 'failed' && r.valid) return false;
      if (q.length > 0 && !r.caseId.toLowerCase().includes(q)) return false;
      return true;
    });

    const mult = sortDir === 'asc' ? 1 : -1;
    filtered.sort((a, b) => {
      if (sortField === 'caseId') {
        return mult * a.caseId.localeCompare(b.caseId, undefined, { numeric: true, sensitivity: 'base' });
      }
      if (sortField === 'n') return mult * (a.n - b.n);
      if (sortField === 'utilization') return mult * (a.utilization - b.utilization);
      if (sortField === 'wasteRate') return mult * (a.wasteRate - b.wasteRate);
      // wasteArea: keep N/A (null) values sorted to the bottom regardless of direction
      if (a.wasteArea === null && b.wasteArea === null) return 0;
      if (a.wasteArea === null) return 1;
      if (b.wasteArea === null) return -1;
      return mult * (a.wasteArea - b.wasteArea);
    });

    return filtered;
  }, [results, filter, search, sortField, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const pageRows = filteredAndSorted.slice(startIdx, startIdx + PAGE_SIZE);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'caseId' ? 'asc' : 'desc');
    }
    setPage(1);
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 text-blue-700" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-blue-700" />
    );
  };

  return (
    <section
      id="cases-section"
      aria-label="Validation case results table"
      className="bg-white border border-slate-200 rounded-lg overflow-hidden"
    >
      {/* Table Header Controls */}
      <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-base font-semibold text-slate-900 tracking-tight">
            Case Inspector
          </h2>

          {/* Segmented Filter Tabs */}
          <div
            role="tablist"
            aria-label="Filter cases by status"
            className="inline-flex items-center p-1 bg-slate-100 rounded-md"
          >
            {(
              [
                { id: 'all', label: `All (${counts.all})` },
                { id: 'passed', label: `Passed (${counts.passed})` },
                { id: 'failed', label: `Failed (${counts.failed})` },
              ] as const
            ).map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setFilter(tab.id);
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Search Input */}
        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search Case ID…"
            aria-label="Search by Case ID"
            className="w-full pl-9 pr-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-md placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
          />
        </div>
      </div>

      {/* Data Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <th className="py-2.5 pl-5 pr-3 whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => handleSort('caseId')}
                  className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer"
                >
                  <span>Case ID</span>
                  {renderSortIcon('caseId')}
                </button>
              </th>
              <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => handleSort('n')}
                  className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer"
                >
                  <span>Sets (n)</span>
                  {renderSortIcon('n')}
                </button>
              </th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => handleSort('utilization')}
                  className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer"
                >
                  <span>Utilization (%)</span>
                  {renderSortIcon('utilization')}
                </button>
              </th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => handleSort('wasteRate')}
                  className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer"
                >
                  <span>Waste Rate (%)</span>
                  {renderSortIcon('wasteRate')}
                </button>
              </th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => handleSort('wasteArea')}
                  className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer"
                >
                  <span>Waste Area (mm²)</span>
                  {renderSortIcon('wasteArea')}
                </button>
              </th>
              <th className="py-2.5 px-3 w-full">Error Summary</th>
              <th className="py-2.5 pl-3 pr-5 text-right whitespace-nowrap">View</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {pageRows.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-12 text-center text-sm text-slate-500">
                  No cases match the current filter or search query.
                </td>
              </tr>
            ) : (
              pageRows.map((row) => (
                <tr
                  key={row.caseId}
                  onClick={() => onInspectCase(row.caseId)}
                  className="hover:bg-blue-50/50 transition-colors cursor-pointer group"
                >
                  <td className="py-2.5 pl-5 pr-3 font-mono text-[13px] font-medium text-slate-900 whitespace-nowrap">
                    {row.caseId}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    {row.valid ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        Pass
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-600">
                        <XCircle className="w-3.5 h-3.5 shrink-0" />
                        Fail
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-[13px] text-slate-900 tabular-nums whitespace-nowrap">
                    {row.n}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-[13px] text-slate-900 tabular-nums whitespace-nowrap">
                    {row.utilization.toFixed(2)}%
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-[13px] text-slate-700 tabular-nums whitespace-nowrap">
                    {row.wasteRate.toFixed(2)}%
                  </td>
                  <td
                    className="py-2.5 px-3 text-right font-mono text-[13px] text-slate-900 tabular-nums whitespace-nowrap"
                    title={
                      row.sheetArea !== null && row.setArea !== null
                        ? `WA = ${row.L} × ${row.W} − ${row.n} × ${formatAreaMm2(row.setArea)} = ${formatAreaMm2(row.wasteArea)} mm²`
                        : 'Sheet dimensions unavailable'
                    }
                  >
                    {formatAreaMm2(row.wasteArea)}
                  </td>
                  <td
                    className="py-2.5 px-3 text-xs max-w-md truncate"
                    title={row.errorSummary || 'Valid layout'}
                  >
                    {row.valid ? (
                      <span className="text-slate-400">
                        {row.L} × {row.W} mm · {row.placementCount} placements
                      </span>
                    ) : (
                      <span className="text-red-700 font-medium">{row.errorSummary}</span>
                    )}
                  </td>
                  <td className="py-2.5 pl-3 pr-5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onInspectCase(row.caseId);
                      }}
                      aria-label={`Inspect ${row.caseId}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 bg-transparent hover:bg-blue-100/70 rounded transition-colors cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Inspect</span>
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      {filteredAndSorted.length > 0 && (
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 tabular-nums">
          <div>
            Showing <span className="font-semibold text-slate-900">{startIdx + 1}</span>–
            <span className="font-semibold text-slate-900">
              {Math.min(startIdx + PAGE_SIZE, filteredAndSorted.length)}
            </span>{' '}
            of <span className="font-semibold text-slate-900">{filteredAndSorted.length}</span> cases
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </button>
            <span className="px-2 font-medium text-slate-800">
              Page {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
