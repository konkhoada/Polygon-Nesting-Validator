import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Layers, Play } from 'lucide-react';
import type { CaseSource, CompactCaseResult, DetailedCaseResult } from './engine/types';
import {
  computeBatchStats,
  generateResultsCsv,
  pairFolderFiles,
  type UploadSelectionMode,
} from './engine/pairing';
import { toCompactResult, validateCaseTexts } from './engine/validator';
import { buildDemoBatch } from './engine/demoData';
import { BatchUploadBar } from './components/BatchUploadBar';
import { BatchSummaryReport } from './components/BatchSummaryReport';
import { CaseTable } from './components/CaseTable';
import { SvgVisualizerModal } from './components/SvgVisualizerModal';

const CHUNK_SIZE = 18;

function extractFolderName(files: File[]): string {
  if (files.length === 0) return '';
  const rel = files[0].webkitRelativePath;
  if (rel && rel.includes('/')) {
    return rel.split('/')[0];
  }
  return `${files.length} files`;
}

export default function App() {
  const [inputFiles, setInputFiles] = useState<File[]>([]);
  const [outputFiles, setOutputFiles] = useState<File[]>([]);
  const [inputMode, setInputMode] = useState<UploadSelectionMode>('none');
  const [outputMode, setOutputMode] = useState<UploadSelectionMode>('none');
  const [demoCases, setDemoCases] = useState<CaseSource[] | null>(null);

  const [results, setResults] = useState<CompactCaseResult[]>([]);
  const [isValidating, setIsValidating] = useState(false);
  const [processedCount, setProcessedCount] = useState(0);
  const [totalToProcess, setTotalToProcess] = useState(0);

  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<DetailedCaseResult | null>(null);
  const [selectedJson, setSelectedJson] = useState<{
    inputText: string | null;
    outputText: string | null;
    error: string | null;
  }>({ inputText: null, outputText: null, error: null });
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);

  const runTokenRef = useRef(0);

  // Pair uploaded folders/files or use loaded demo batch
  const pairing = useMemo(() => {
    if (demoCases) {
      const matched = demoCases.filter((c) => c.outputJsonText !== undefined).length;
      return {
        cases: demoCases,
        inputJsonCount: demoCases.length,
        outputJsonCount: matched,
        matchedCount: matched,
        missingOutputCount: demoCases.length - matched,
        orphanOutputCount: 0,
      };
    }
    return pairFolderFiles(inputFiles, outputFiles, { inputMode, outputMode });
  }, [demoCases, inputFiles, outputFiles, inputMode, outputMode]);

  const caseSourceMap = useMemo(() => {
    const map = new Map<string, CaseSource>();
    for (const c of pairing.cases) {
      map.set(c.caseId, c);
    }
    return map;
  }, [pairing.cases]);

  const batchStats = useMemo(() => computeBatchStats(results), [results]);

  // Chunked async batch validation (no external Web Workers — keeps UI smooth for 1,000+ cases)
  const runValidationForCases = useCallback(async (casesToRun: CaseSource[]) => {
    const token = ++runTokenRef.current;
    setIsValidating(true);
    setResults([]);
    setProcessedCount(0);
    setTotalToProcess(casesToRun.length);
    setSelectedCaseId(null);
    setSelectedDetail(null);

    const accumulated: CompactCaseResult[] = new Array(casesToRun.length);

    for (let start = 0; start < casesToRun.length; start += CHUNK_SIZE) {
      if (runTokenRef.current !== token) {
        return; // Cancelled or superseded
      }

      const end = Math.min(start + CHUNK_SIZE, casesToRun.length);
      for (let i = start; i < end; i++) {
        const src = casesToRun[i];
        let inputText = src.inputJsonText;
        let outputText = src.outputJsonText;

        if (inputText === undefined && src.inputFile) {
          inputText = await src.inputFile.text();
        }
        if (outputText === undefined && src.outputFile) {
          outputText = await src.outputFile.text();
        }

        const detail = validateCaseTexts(src.caseId, inputText ?? '', outputText);
        accumulated[i] = toCompactResult(detail);
      }

      if (runTokenRef.current !== token) {
        return;
      }

      setProcessedCount(end);
      // Yield to browser event loop so progress bar paints smoothly
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }

    if (runTokenRef.current === token) {
      setResults(accumulated);
      setIsValidating(false);
    }
  }, []);

  const handleSelectInputFolder = useCallback(
    (files: File[]) => {
      setDemoCases(null);
      setInputFiles(files);
      setInputMode('folder');
      const nextPairing = pairFolderFiles(files, outputFiles, { inputMode: 'folder', outputMode });
      if (nextPairing.cases.length > 0 && outputFiles.length > 0) {
        void runValidationForCases(nextPairing.cases);
      } else {
        setResults([]);
        setProcessedCount(0);
        setTotalToProcess(0);
      }
    },
    [outputFiles, outputMode, runValidationForCases]
  );

  const handleSelectInputFile = useCallback(
    (file: File) => {
      setDemoCases(null);
      const files = [file];
      setInputFiles(files);
      setInputMode('file');
      const nextPairing = pairFolderFiles(files, outputFiles, { inputMode: 'file', outputMode });
      if (nextPairing.cases.length > 0 && outputFiles.length > 0) {
        void runValidationForCases(nextPairing.cases);
      } else {
        setResults([]);
        setProcessedCount(0);
        setTotalToProcess(0);
      }
    },
    [outputFiles, outputMode, runValidationForCases]
  );

  const handleSelectOutputFolder = useCallback(
    (files: File[]) => {
      setDemoCases(null);
      setOutputFiles(files);
      setOutputMode('folder');
      const nextPairing = pairFolderFiles(inputFiles, files, { inputMode, outputMode: 'folder' });
      if (nextPairing.cases.length > 0) {
        void runValidationForCases(nextPairing.cases);
      }
    },
    [inputFiles, inputMode, runValidationForCases]
  );

  const handleSelectOutputFile = useCallback(
    (file: File) => {
      setDemoCases(null);
      const files = [file];
      setOutputFiles(files);
      setOutputMode('file');
      const nextPairing = pairFolderFiles(inputFiles, files, { inputMode, outputMode: 'file' });
      if (nextPairing.cases.length > 0) {
        void runValidationForCases(nextPairing.cases);
      }
    },
    [inputFiles, inputMode, runValidationForCases]
  );

  const handleRunValidation = useCallback(() => {
    if (pairing.cases.length > 0) {
      void runValidationForCases(pairing.cases);
    }
  }, [pairing.cases, runValidationForCases]);

  const handleCancelValidation = useCallback(() => {
    runTokenRef.current++;
    setIsValidating(false);
  }, []);

  const handleClearAll = useCallback(() => {
    runTokenRef.current++;
    setIsValidating(false);
    setDemoCases(null);
    setInputFiles([]);
    setOutputFiles([]);
    setInputMode('none');
    setOutputMode('none');
    setResults([]);
    setProcessedCount(0);
    setTotalToProcess(0);
    setSelectedCaseId(null);
    setSelectedDetail(null);
    setSelectedJson({ inputText: null, outputText: null, error: null });
  }, []);

  const handleLoadDemo = useCallback(() => {
    const demo = buildDemoBatch();
    setInputFiles([]);
    setOutputFiles([]);
    setInputMode('none');
    setOutputMode('none');
    setDemoCases(demo);
    void runValidationForCases(demo);
  }, [runValidationForCases]);

  const handleExportCsv = useCallback(() => {
    if (results.length === 0) return;
    const csv = generateResultsCsv(results);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'nesting_validation_report.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, [results]);

  // On-demand full geometry parsing for the clicked case (keeps 1,000+ batch memory footprint tiny)
  const openVisualizerForCase = useCallback(
    async (caseId: string) => {
      setSelectedCaseId(caseId);
      const src = caseSourceMap.get(caseId);
      if (!src) {
        setSelectedJson({ inputText: null, outputText: null, error: `Case source "${caseId}" not found.` });
        return;
      }

      setIsLoadingDetail(true);
      setSelectedJson({ inputText: null, outputText: null, error: null });
      try {
        const inputText =
          src.inputJsonText !== undefined
            ? src.inputJsonText
            : src.inputFile
              ? await src.inputFile.text()
              : '';
        const outputText =
          src.outputJsonText !== undefined
            ? src.outputJsonText
            : src.outputFile
              ? await src.outputFile.text()
              : undefined;

        setSelectedJson({
          inputText,
          outputText: outputText ?? null,
          error: null,
        });
        const detail = validateCaseTexts(caseId, inputText, outputText);
        setSelectedDetail(detail);
      } catch (err) {
        setSelectedJson({
          inputText: null,
          outputText: null,
          error: err instanceof Error ? err.message : String(err),
        });
      } finally {
        setIsLoadingDetail(false);
      }
    },
    [caseSourceMap]
  );

  const selectedIndex = useMemo(() => {
    if (!selectedCaseId) return -1;
    return results.findIndex((r) => r.caseId === selectedCaseId);
  }, [results, selectedCaseId]);

  const handlePrevCase = useCallback(() => {
    if (selectedIndex > 0) {
      void openVisualizerForCase(results[selectedIndex - 1].caseId);
    }
  }, [selectedIndex, results, openVisualizerForCase]);

  const handleNextCase = useCallback(() => {
    if (selectedIndex >= 0 && selectedIndex < results.length - 1) {
      void openVisualizerForCase(results[selectedIndex + 1].caseId);
    }
  }, [selectedIndex, results, openVisualizerForCase]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Clean Three-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            NestCheck 2026
          </a>

          <nav
            aria-label="Primary sections"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
          >
            <a
              href="#upload-section"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Batch Upload
            </a>
            <a
              href="#summary-section"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Summary Report
            </a>
            <a
              href="#cases-section"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Case Inspector
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              disabled={isValidating}
              onClick={handleLoadDemo}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Load Demo Batch</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main id="top" className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Page Heading */}
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              2D Irregular Nesting Batch Validator &amp; Visualizer
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              IT Hackathon 2026 · Exact double-precision polygon &amp; circle checker with interactive bottom-left SVG inspection.
            </p>
          </div>
        </div>

        {/* Folder & Single-File Upload Controls */}
        <BatchUploadBar
          inputFolderLabel={
            inputFiles.length > 0
              ? inputMode === 'file'
                ? inputFiles[0].name
                : extractFolderName(inputFiles)
              : null
          }
          outputFolderLabel={
            outputFiles.length > 0
              ? outputMode === 'file'
                ? outputFiles[0].name
                : extractFolderName(outputFiles)
              : null
          }
          inputMode={inputMode}
          outputMode={outputMode}
          inputJsonCount={pairing.inputJsonCount}
          outputJsonCount={pairing.outputJsonCount}
          matchedCount={pairing.matchedCount}
          missingOutputCount={pairing.missingOutputCount}
          orphanOutputCount={pairing.orphanOutputCount}
          isDemoLoaded={demoCases !== null}
          isValidating={isValidating}
          processedCount={processedCount}
          totalToProcess={totalToProcess}
          onSelectInputFolder={handleSelectInputFolder}
          onSelectInputFile={handleSelectInputFile}
          onSelectOutputFolder={handleSelectOutputFolder}
          onSelectOutputFile={handleSelectOutputFile}
          onRunValidation={handleRunValidation}
          onCancelValidation={handleCancelValidation}
          onClearAll={handleClearAll}
        />

        {/* Results or Clean Empty State */}
        {results.length > 0 ? (
          <>
            <BatchSummaryReport stats={batchStats} results={results} onExportCsv={handleExportCsv} />
            <CaseTable results={results} onInspectCase={openVisualizerForCase} />
          </>
        ) : !isValidating ? (
          <section
            aria-label="Empty batch state"
            className="bg-white border border-slate-200 rounded-lg px-6 py-14 text-center"
          >
            <div className="mx-auto w-11 h-11 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center mb-4">
              <Layers className="w-5 h-5" />
            </div>
            <h2 className="text-base font-semibold text-slate-900">
              Ready to validate 1,000+ nesting cases
            </h2>
            <p className="text-sm text-slate-500 mt-1.5 max-w-lg mx-auto leading-relaxed">
              Upload your Inputs and Outputs folders above to run exact rigid-body transform, sheet boundary, and 1.0 mm clearance verification—or inspect the built-in 18-case demo batch.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleLoadDemo}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                Load 18-Case Demo Batch
              </button>
            </div>

            <div className="mt-8 pt-6 border-t border-slate-100 max-w-2xl mx-auto grid grid-cols-1 sm:grid-cols-3 gap-4 text-left text-xs text-slate-600">
              <div>
                <div className="font-semibold text-slate-900">Rigid-Body Fit</div>
                <p className="mt-0.5 text-slate-500">
                  Complex-number rotation fitting rejects flipping, scaling, and vertex error &gt; 1e-6 mm.
                </p>
              </div>
              <div>
                <div className="font-semibold text-slate-900">Concave &amp; Circle Exactness</div>
                <p className="mt-0.5 text-slate-500">
                  True Euclidean circle and ray-cast polygon checks support nesting inside concave cavities.
                </p>
              </div>
              <div>
                <div className="font-semibold text-slate-900">Zero-Latency Batching</div>
                <p className="mt-0.5 text-slate-500">
                  Chunked async validation keeps memory low and parses full vector geometry on demand.
                </p>
              </div>
            </div>
          </section>
        ) : null}
      </main>

      {/* Interactive SVG Visualizer Modal */}
      {selectedCaseId !== null && (
        <SvgVisualizerModal
          caseId={selectedCaseId}
          detail={selectedDetail}
          inputJsonText={selectedJson.inputText}
          outputJsonText={selectedJson.outputText}
          jsonLoadError={selectedJson.error}
          isLoading={isLoadingDetail}
          canPrev={selectedIndex > 0}
          canNext={selectedIndex >= 0 && selectedIndex < results.length - 1}
          onPrev={handlePrevCase}
          onNext={handleNextCase}
          onClose={() => {
            setSelectedCaseId(null);
            setSelectedDetail(null);
            setSelectedJson({ inputText: null, outputText: null, error: null });
          }}
        />
      )}
    </div>
  );
}
