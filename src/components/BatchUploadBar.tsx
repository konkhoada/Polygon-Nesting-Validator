import React, { useEffect, useRef } from 'react';
import { FolderOpen, FileJson, Play, Square, RotateCcw, FileCheck2 } from 'lucide-react';
import type { UploadSelectionMode } from '../engine/pairing';

interface BatchUploadBarProps {
  inputFolderLabel: string | null;
  outputFolderLabel: string | null;
  inputMode: UploadSelectionMode;
  outputMode: UploadSelectionMode;
  inputJsonCount: number;
  outputJsonCount: number;
  matchedCount: number;
  missingOutputCount: number;
  orphanOutputCount: number;
  isDemoLoaded: boolean;
  isValidating: boolean;
  processedCount: number;
  totalToProcess: number;
  onSelectInputFolder: (files: File[]) => void;
  onSelectInputFile: (file: File) => void;
  onSelectOutputFolder: (files: File[]) => void;
  onSelectOutputFile: (file: File) => void;
  onRunValidation: () => void;
  onCancelValidation: () => void;
  onClearAll: () => void;
}

export const BatchUploadBar: React.FC<BatchUploadBarProps> = ({
  inputFolderLabel,
  outputFolderLabel,
  inputMode,
  outputMode,
  inputJsonCount,
  outputJsonCount,
  matchedCount,
  missingOutputCount,
  orphanOutputCount,
  isDemoLoaded,
  isValidating,
  processedCount,
  totalToProcess,
  onSelectInputFolder,
  onSelectInputFile,
  onSelectOutputFolder,
  onSelectOutputFile,
  onRunValidation,
  onCancelValidation,
  onClearAll,
}) => {
  const inputDirRef = useRef<HTMLInputElement>(null);
  const inputFileRef = useRef<HTMLInputElement>(null);
  const outputDirRef = useRef<HTMLInputElement>(null);
  const outputFileRef = useRef<HTMLInputElement>(null);

  // Set webkitdirectory & directory via DOM attributes as well for cross-browser resilience
  useEffect(() => {
    if (inputDirRef.current) {
      inputDirRef.current.setAttribute('webkitdirectory', '');
      inputDirRef.current.setAttribute('directory', '');
    }
    if (outputDirRef.current) {
      outputDirRef.current.setAttribute('webkitdirectory', '');
      outputDirRef.current.setAttribute('directory', '');
    }
  }, []);

  const canRun = inputJsonCount > 0 && !isValidating;
  const progressPct = totalToProcess > 0 ? Math.min(100, (processedCount / totalToProcess) * 100) : 0;

  return (
    <section
      id="upload-section"
      aria-label="Batch folder upload and validation controls"
      className="bg-white border border-slate-200 rounded-lg p-5"
    >
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-4 border-b border-slate-100">
        <div>
          <h2 className="text-base font-semibold text-slate-900 tracking-tight">
            Batch &amp; Single-File Pairing
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Select folders (<code className="text-xs text-slate-700">&lt;case_id&gt;.json</code> + <code className="text-xs text-slate-700">&lt;case_id&gt;_output.json</code>) or pick a single input and output JSON file directly.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {(inputJsonCount > 0 || outputJsonCount > 0) && !isValidating && (
            <button
              type="button"
              onClick={onClearAll}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Reset
            </button>
          )}

          {isValidating ? (
            <button
              type="button"
              onClick={onCancelValidation}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-md hover:bg-red-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              Cancel
            </button>
          ) : (
            <button
              type="button"
              disabled={!canRun}
              onClick={onRunValidation}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              Run Validation
            </button>
          )}
        </div>
      </div>

      {/* Two Upload Cards (Inputs & Outputs) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
        {/* Inputs Card */}
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 p-4 rounded-md bg-slate-50 border border-slate-200">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900">1. Inputs</div>
            <div className="text-xs text-slate-500 mt-1 truncate">
              {isDemoLoaded ? (
                <span className="text-slate-700 font-medium">
                  Built-in Demo Inputs ({inputJsonCount.toLocaleString()} JSON cases)
                </span>
              ) : inputMode === 'file' && inputFolderLabel ? (
                <span className="text-slate-800 font-mono font-medium" title={inputFolderLabel}>
                  {inputFolderLabel}
                </span>
              ) : inputFolderLabel ? (
                <span className="text-slate-700 font-medium" title={inputFolderLabel}>
                  <span className="tabular-nums">{inputJsonCount.toLocaleString()}</span> JSON {inputJsonCount === 1 ? 'file' : 'files'} loaded
                  {inputFolderLabel ? ` · ${inputFolderLabel}` : ''}
                </span>
              ) : (
                'e.g. set_000000.json … set_000999.json'
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              aria-label="Select Inputs Folder"
              onClick={() => inputDirRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:border-slate-400 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <FolderOpen className="w-3.5 h-3.5 text-blue-700" />
              <span>Select Folder</span>
            </button>
            <button
              type="button"
              aria-label="Select Input File"
              onClick={() => inputFileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:border-slate-400 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileJson className="w-3.5 h-3.5 text-blue-700" />
              <span>Select File</span>
            </button>
          </div>

          <input
            ref={inputDirRef}
            type="file"
            multiple
            tabIndex={-1}
            aria-hidden="true"
            className="hidden"
            {...({ webkitdirectory: '', directory: '' } as any)}
            onChange={(e) => {
              const list = e.target.files ? Array.from(e.target.files) : [];
              if (list.length > 0) onSelectInputFolder(list);
              e.target.value = '';
            }}
          />
          <input
            ref={inputFileRef}
            data-testid="input-single-file"
            type="file"
            accept=".json,application/json"
            tabIndex={-1}
            aria-hidden="true"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onSelectInputFile(file);
              e.target.value = '';
            }}
          />
        </div>

        {/* Outputs Card */}
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 p-4 rounded-md bg-slate-50 border border-slate-200">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900">2. Outputs</div>
            <div className="text-xs text-slate-500 mt-1 truncate">
              {isDemoLoaded ? (
                <span className="text-slate-700 font-medium">
                  Built-in Demo Outputs ({outputJsonCount.toLocaleString()} JSON files)
                </span>
              ) : outputMode === 'file' && outputFolderLabel ? (
                <span className="text-slate-800 font-mono font-medium" title={outputFolderLabel}>
                  {outputFolderLabel}
                </span>
              ) : outputFolderLabel ? (
                <span className="text-slate-700 font-medium" title={outputFolderLabel}>
                  <span className="tabular-nums">{outputJsonCount.toLocaleString()}</span> JSON {outputJsonCount === 1 ? 'file' : 'files'} loaded
                  {outputFolderLabel ? ` · ${outputFolderLabel}` : ''}
                </span>
              ) : (
                'e.g. set_000000_output.json … set_000999_output.json'
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              aria-label="Select Outputs Folder"
              onClick={() => outputDirRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:border-slate-400 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <FolderOpen className="w-3.5 h-3.5 text-blue-700" />
              <span>Select Folder</span>
            </button>
            <button
              type="button"
              aria-label="Select Output File"
              onClick={() => outputFileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:border-slate-400 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileJson className="w-3.5 h-3.5 text-blue-700" />
              <span>Select File</span>
            </button>
          </div>

          <input
            ref={outputDirRef}
            type="file"
            multiple
            tabIndex={-1}
            aria-hidden="true"
            className="hidden"
            {...({ webkitdirectory: '', directory: '' } as any)}
            onChange={(e) => {
              const list = e.target.files ? Array.from(e.target.files) : [];
              if (list.length > 0) onSelectOutputFolder(list);
              e.target.value = '';
            }}
          />
          <input
            ref={outputFileRef}
            data-testid="output-single-file"
            type="file"
            accept=".json,application/json"
            tabIndex={-1}
            aria-hidden="true"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onSelectOutputFile(file);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {/* Pairing Summary Line (Clean unboxed metadata) */}
      {inputJsonCount > 0 && (
        <div className="mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 tabular-nums">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
            <FileCheck2 className="w-3.5 h-3.5 text-slate-500" />
            {inputJsonCount} input {inputJsonCount === 1 ? 'case' : 'cases'}
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span className="text-emerald-700 font-medium">{matchedCount} paired</span>
          {missingOutputCount > 0 && (
            <>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="text-red-600 font-medium">{missingOutputCount} missing output</span>
            </>
          )}
          {orphanOutputCount > 0 && (
            <>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="text-amber-700">{orphanOutputCount} unmatched output ignored</span>
            </>
          )}
        </div>
      )}

      {/* Real-time Chunked Progress Bar */}
      {(isValidating || (totalToProcess > 0 && processedCount > 0 && processedCount < totalToProcess)) && (
        <div className="mt-4 pt-3.5 border-t border-slate-100" role="status" aria-live="polite">
          <div className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1.5 tabular-nums">
            <span>
              Processed {processedCount} / {totalToProcess} cases
            </span>
            <span>{progressPct.toFixed(1)}%</span>
          </div>
          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-blue-700 transition-transform duration-150 origin-left"
              style={{ transform: `scaleX(${progressPct / 100})` }}
            />
          </div>
        </div>
      )}
    </section>
  );
};
