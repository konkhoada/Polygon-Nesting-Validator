import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Check,
  X,
  ChevronRight,
  ChevronDown,
  AlertTriangle,
  ChevronsDownUp,
  ChevronsUpDown,
  Loader2,
} from 'lucide-react';
import {
  buildJsonLines,
  collectFoldableSubpaths,
  computeJsonHeaderMetrics,
  computeVisibleLineRange,
  formatJsonForCopy,
  parseJsonForViewer,
  tokenizeJsonLine,
  type JsonFormatMode,
  type JsonTokenType,
} from '../utils/jsonViewer';

export type JsonDatasetTab = 'input' | 'output';

interface JsonInspectorPanelProps {
  caseId: string;
  inputJsonText: string | null;
  outputJsonText: string | null;
  isLoading: boolean;
  loadError: string | null;
  onClose: () => void;
}

const ROW_HEIGHT = 22;

const TOKEN_CLASSES: Record<JsonTokenType, string> = {
  key: 'text-blue-800 font-medium',
  string: 'text-emerald-700',
  number: 'text-amber-700',
  boolean: 'text-purple-700 font-medium',
  null: 'text-slate-500 italic',
  punctuation: 'text-slate-500',
  summary: 'text-slate-500 italic',
  plain: 'text-slate-800',
};

export const JsonInspectorPanel: React.FC<JsonInspectorPanelProps> = ({
  caseId,
  inputJsonText,
  outputJsonText,
  isLoading,
  loadError,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<JsonDatasetTab>('input');
  const [formatMode, setFormatMode] = useState<JsonFormatMode>('pretty');
  const [copied, setCopied] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(520);

  const activeRawText = activeTab === 'input' ? inputJsonText : outputJsonText;
  const activeFileName = activeTab === 'input' ? `${caseId}.json` : `${caseId}_output.json`;

  const parsedDoc = useMemo(() => {
    if (activeRawText === null) return null;
    return parseJsonForViewer(activeRawText);
  }, [activeRawText]);

  const [collapsedPaths, setCollapsedPaths] = useState<Set<string>>(() =>
    parsedDoc?.ok ? collectFoldableSubpaths(parsedDoc.data) : new Set()
  );

  // Default all collapsible nodes to folded whenever opening/switching dataset or Input/Output tab
  useEffect(() => {
    setCollapsedPaths(parsedDoc?.ok ? collectFoldableSubpaths(parsedDoc.data) : new Set());
    setScrollTop(0);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [caseId, activeTab, parsedDoc]);

  // Keep viewport height synced for virtualization
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const updateHeight = () => {
      if (el.clientHeight > 0) setViewportHeight(el.clientHeight);
    };
    updateHeight();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateHeight);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateHeight);
    return () => window.removeEventListener('resize', updateHeight);
  }, []);

  const lines = useMemo(() => {
    if (!parsedDoc) return [];
    if (!parsedDoc.ok) return parsedDoc.rawLines;
    return buildJsonLines(parsedDoc.data, formatMode, collapsedPaths);
  }, [parsedDoc, formatMode, collapsedPaths]);

  const canFoldAll = parsedDoc !== null && parsedDoc.ok;

  const toggleFoldPath = useCallback((path: string) => {
    setCollapsedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  const handleFoldAll = useCallback(() => {
    if (!parsedDoc || !parsedDoc.ok) return;
    setCollapsedPaths(collectFoldableSubpaths(parsedDoc.data));
  }, [parsedDoc]);

  const handleExpandAll = useCallback(() => {
    setCollapsedPaths(new Set());
  }, []);

  const handleCopyJson = useCallback(async () => {
    if (activeRawText === null) return;
    const textToCopy = formatJsonForCopy(activeRawText, formatMode);
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = textToCopy;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  }, [activeRawText, formatMode]);

  const virtualRange = useMemo(
    () => computeVisibleLineRange(lines.length, scrollTop, viewportHeight, ROW_HEIGHT, 14),
    [lines.length, scrollTop, viewportHeight]
  );

  const visibleLines = useMemo(
    () => lines.slice(virtualRange.startIndex, virtualRange.endIndex),
    [lines, virtualRange.startIndex, virtualRange.endIndex]
  );

  const byteSizeKb = useMemo(() => {
    if (!activeRawText) return '0.0 KB';
    return `${(new Blob([activeRawText]).size / 1024).toFixed(1)} KB`;
  }, [activeRawText]);

  const headerMetrics = useMemo(() => {
    if (!parsedDoc || !parsedDoc.ok) return null;
    return computeJsonHeaderMetrics(parsedDoc.data, activeTab);
  }, [parsedDoc, activeTab]);

  return (
    <section
      aria-label={`JSON inspector for ${activeFileName}`}
      data-testid="json-inspector-panel"
      className="absolute inset-0 z-20 bg-white flex flex-col overflow-hidden"
    >
      {/* Inspector Header Bar */}
      <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
        {/* Left: Input/Output Switcher + Metadata */}
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <div
            role="tablist"
            aria-label="JSON dataset source"
            className="inline-flex items-center p-0.5 bg-slate-200/75 rounded-md shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'input'}
              onClick={() => setActiveTab('input')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'input'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Input JSON
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'output'}
              onClick={() => setActiveTab('output')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'output'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Output JSON
            </button>
          </div>

          <div
            data-testid="json-header-metadata"
            className="hidden sm:flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 font-mono tabular-nums"
          >
            <span className="text-slate-800 font-medium">{activeFileName}</span>
            {activeRawText !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span>{lines.length.toLocaleString()} lines</span>
                <span aria-hidden="true">·</span>
                <span>{byteSizeKb}</span>
                {headerMetrics?.kind === 'input' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-700">
                      {headerMetrics.pieceTypes.toLocaleString()} piece types
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-700">
                      {headerMetrics.totalQty.toLocaleString()} total qty
                    </span>
                  </>
                )}
                {headerMetrics?.kind === 'output' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-700">
                      {headerMetrics.placementCount.toLocaleString()} placements
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-700">
                      {headerMetrics.setCount.toLocaleString()} sets
                    </span>
                  </>
                )}
              </>
            )}
          </div>
        </div>

        {/* Right: Pretty/Compact, Fold/Expand, Copy JSON, Close */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <div
            role="group"
            aria-label="JSON formatting mode"
            className="inline-flex items-center p-0.5 bg-slate-200/75 rounded-md"
          >
            <button
              type="button"
              aria-pressed={formatMode === 'pretty'}
              onClick={() => setFormatMode('pretty')}
              className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                formatMode === 'pretty'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Pretty
            </button>
            <button
              type="button"
              aria-pressed={formatMode === 'compact'}
              onClick={() => setFormatMode('compact')}
              className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                formatMode === 'compact'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Compact
            </button>
          </div>

          {canFoldAll && (
            <>
              <button
                type="button"
                onClick={handleFoldAll}
                title="Collapse piece/placement items"
                aria-label="Fold items"
                className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                <ChevronsDownUp className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Fold</span>
              </button>
              <button
                type="button"
                onClick={handleExpandAll}
                title="Expand all collapsed sections"
                aria-label="Expand all"
                className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                <ChevronsUpDown className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Expand</span>
              </button>
            </>
          )}

          <button
            type="button"
            disabled={activeRawText === null || isLoading}
            onClick={handleCopyJson}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy JSON</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close JSON inspector"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100 whitespace-nowrap cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Close</span>
          </button>
        </div>
      </div>

      {/* Parse Error Banner (if raw JSON is malformed) */}
      {parsedDoc && !parsedDoc.ok && (
        <div
          role="alert"
          className="px-4 py-2 bg-red-50 border-b border-red-200 flex items-center gap-2 text-xs text-red-800 shrink-0"
        >
          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
          <span className="font-medium">Invalid JSON syntax:</span>
          <span className="font-mono truncate">{parsedDoc.error}</span>
        </div>
      )}

      {/* Content Area: Loading / Error / Missing / Virtualized Code Viewport */}
      {isLoading ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="w-5 h-5 animate-spin text-blue-700" />
          <span>Loading {activeFileName}…</span>
        </div>
      ) : loadError ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <AlertTriangle className="w-7 h-7 text-red-500 mb-2" />
          <div className="text-sm font-semibold text-slate-900">Failed to load JSON file</div>
          <p className="text-xs text-slate-600 mt-1 max-w-md font-mono">{loadError}</p>
        </div>
      ) : activeRawText === null ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <AlertTriangle className="w-7 h-7 text-amber-500 mb-2" />
          <div className="text-sm font-semibold text-slate-900">
            {activeTab === 'output' ? 'Output JSON file not found' : 'Input JSON unavailable'}
          </div>
          <p className="text-xs text-slate-500 mt-1 max-w-md">
            {activeTab === 'output'
              ? `No matching ${caseId}_output.json file was provided for this case.`
              : `No input JSON content is available for ${caseId}.`}
          </p>
        </div>
      ) : (
        <div
          ref={scrollContainerRef}
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
          className="flex-1 min-h-0 overflow-auto bg-white font-mono text-xs select-text"
        >
          <div
            style={{ height: `${Math.max(virtualRange.totalHeight, ROW_HEIGHT)}px` }}
            className="relative min-w-max"
          >
            <div
              style={{ transform: `translateY(${virtualRange.offsetTop}px)` }}
              className="absolute inset-x-0 top-0"
            >
              {visibleLines.map((line) => {
                const tokens = parsedDoc?.ok ? tokenizeJsonLine(line.text) : null;
                return (
                  <div
                    key={line.lineNumber}
                    style={{ height: `${ROW_HEIGHT}px`, lineHeight: `${ROW_HEIGHT}px` }}
                    className="flex items-center hover:bg-slate-50/90 pr-6"
                  >
                    {/* Line Number Gutter */}
                    <span className="w-14 pr-3 text-right text-[11px] text-slate-400 select-none shrink-0 tabular-nums border-r border-slate-100">
                      {line.lineNumber}
                    </span>

                    {/* Fold Toggle Gutter */}
                    <span className="w-6 flex items-center justify-center shrink-0 select-none">
                      {line.foldPath ? (
                        <button
                          type="button"
                          onClick={() => toggleFoldPath(line.foldPath!)}
                          aria-label={
                            line.isFolded
                              ? `Expand ${line.foldSummary ?? 'section'}`
                              : `Collapse ${line.foldSummary ?? 'section'}`
                          }
                          aria-expanded={!line.isFolded}
                          className="p-0.5 text-slate-400 hover:text-slate-800 rounded cursor-pointer"
                        >
                          {line.isFolded ? (
                            <ChevronRight className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      ) : null}
                    </span>

                    {/* Indented Syntax-Colored Code */}
                    <span
                      className="whitespace-pre"
                      style={{ paddingLeft: `${line.indent * 16}px` }}
                    >
                      {tokens
                        ? tokens.map((tok, i) => (
                            <span key={i} className={TOKEN_CLASSES[tok.type]}>
                              {tok.value}
                            </span>
                          ))
                        : line.text}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
