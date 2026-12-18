import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Grid3x3,
  Tag,
  Braces,
} from 'lucide-react';
import type { DetailedCaseResult, ResolvedPlacement, Violation } from '../engine/types';
import { getPolygonLabelPoint } from '../engine/geometry';
import { formatAreaMm2 } from '../engine/pairing';
import { JsonInspectorPanel } from './JsonInspectorPanel';

interface SvgVisualizerModalProps {
  caseId: string;
  detail: DetailedCaseResult | null;
  inputJsonText: string | null;
  outputJsonText: string | null;
  jsonLoadError: string | null;
  isLoading: boolean;
  canPrev: boolean;
  canNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
}

interface ViewBoxState {
  x: number;
  y: number;
  w: number;
  h: number;
}

// High-contrast, color-distinct CAD palette indexed by set_id (never clashes with #ef4444 error red)
const SET_PALETTE = [
  { fill: '#2563eb', stroke: '#1d4ed8' }, // blueprint blue
  { fill: '#0d9488', stroke: '#0f766e' }, // teal
  { fill: '#7c3aed', stroke: '#6d28d9' }, // violet
  { fill: '#d97706', stroke: '#b45309' }, // amber
  { fill: '#0284c7', stroke: '#0369a1' }, // sky
  { fill: '#16a34a', stroke: '#15803d' }, // emerald
  { fill: '#4f46e5', stroke: '#4338ca' }, // indigo
  { fill: '#0891b2', stroke: '#0e7490' }, // cyan
  { fill: '#65a30d', stroke: '#4d7c0f' }, // lime
  { fill: '#9333ea', stroke: '#7e22ce' }, // purple
  { fill: '#ca8a04', stroke: '#a16207' }, // ochre
  { fill: '#059669', stroke: '#047857' }, // jade
];

function getSetColor(setId: number) {
  const idx = Math.abs(setId - 1) % SET_PALETTE.length;
  return SET_PALETTE[idx];
}

function getPlacementCenter(p: ResolvedPlacement): [number, number] {
  if (p.kind === 'circle') {
    return p.center;
  }
  const verts = p.hasTransformError ? p.submittedVertices : p.fittedVertices;
  return getPolygonLabelPoint(verts);
}

function computeNiceGridStep(span: number): number {
  if (span <= 0) return 100;
  const rough = span / 10;
  const mag = Math.pow(10, Math.floor(Math.log10(rough)));
  const norm = rough / mag;
  if (norm <= 1.5) return mag;
  if (norm <= 3) return 2 * mag;
  if (norm <= 7) return 5 * mag;
  return 10 * mag;
}

export const SvgVisualizerModal: React.FC<SvgVisualizerModalProps> = ({
  caseId,
  detail,
  inputJsonText,
  outputJsonText,
  jsonLoadError,
  isLoading,
  canPrev,
  canNext,
  onPrev,
  onNext,
  onClose,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const [showJson, setShowJson] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [showLabels, setShowLabels] = useState(false);
  const [hoveredPlacement, setHoveredPlacement] = useState<{
    placement: ResolvedPlacement;
    clientX: number;
    clientY: number;
  } | null>(null);
  const [focusedIndices, setFocusedIndices] = useState<Set<number>>(new Set());
  const [isPanning, setIsPanning] = useState(false);

  const panStartRef = useRef<{
    clientX: number;
    clientY: number;
    startBox: ViewBoxState;
  } | null>(null);

  // Compute initial viewBox covering [0, L] x [0, W] plus any out-of-bounds pieces
  const baseBox = useMemo<ViewBoxState>(() => {
    if (!detail || detail.L <= 0 || detail.W <= 0) {
      return { x: 0, y: 0, w: 1000, h: 500 };
    }
    const { L, W, placements } = detail;
    let minSvgX = 0;
    let maxSvgX = L;
    let minSvgY = 0;
    let maxSvgY = W;

    for (const p of placements) {
      if (p.aabb.minX < minSvgX) minSvgX = p.aabb.minX;
      if (p.aabb.maxX > maxSvgX) maxSvgX = p.aabb.maxX;
      // Problem y maps to svgY = W - y
      const svgTop = W - p.aabb.maxY;
      const svgBottom = W - p.aabb.minY;
      if (svgTop < minSvgY) minSvgY = svgTop;
      if (svgBottom > maxSvgY) maxSvgY = svgBottom;
    }

    const spanX = Math.max(L, maxSvgX - minSvgX);
    const spanY = Math.max(W, maxSvgY - minSvgY);
    const padX = Math.max(spanX * 0.08, 40);
    const padY = Math.max(spanY * 0.12, 40);

    return {
      x: minSvgX - padX,
      y: minSvgY - padY,
      w: maxSvgX - minSvgX + padX * 2,
      h: maxSvgY - minSvgY + padY * 2,
    };
  }, [detail]);

  const [viewBox, setViewBox] = useState<ViewBoxState>(baseBox);

  // Reset viewBox and focus whenever case changes
  useEffect(() => {
    setViewBox(baseBox);
    setFocusedIndices(new Set());
    setHoveredPlacement(null);
  }, [baseBox, detail?.caseId]);

  // Keyboard shortcuts (Escape to close, Left/Right to step cases)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft' && canPrev) {
        onPrev();
      } else if (e.key === 'ArrowRight' && canNext) {
        onNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, onPrev, onNext, canPrev, canNext]);

  const zoomAtPoint = useCallback(
    (factor: number, clientX?: number, clientY?: number) => {
      setViewBox((prev) => {
        const minW = baseBox.w / 60;
        const maxW = baseBox.w * 4;
        const nextW = Math.min(maxW, Math.max(minW, prev.w * factor));
        const actualFactor = nextW / prev.w;
        const nextH = prev.h * actualFactor;

        let anchorX = prev.x + prev.w * 0.5;
        let anchorY = prev.y + prev.h * 0.5;

        if (clientX !== undefined && clientY !== undefined && svgRef.current) {
          const rect = svgRef.current.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            // Compute exact letterboxed SVG user coordinates matching preserveAspectRatio="xMidYMid meet"
            const scale = Math.min(rect.width / prev.w, rect.height / prev.h);
            const renderedW = prev.w * scale;
            const renderedH = prev.h * scale;
            const offsetX = rect.left + (rect.width - renderedW) * 0.5;
            const offsetY = rect.top + (rect.height - renderedH) * 0.5;
            anchorX = prev.x + (clientX - offsetX) / scale;
            anchorY = prev.y + (clientY - offsetY) / scale;
          }
        }

        const nextX = anchorX - (anchorX - prev.x) * actualFactor;
        const nextY = anchorY - (anchorY - prev.y) * actualFactor;
        return { x: nextX, y: nextY, w: nextW, h: nextH };
      });
    },
    [baseBox.w]
  );

  // Non-passive wheel zoom listener on the SVG container
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 0.82 : 1.22;
      zoomAtPoint(factor, e.clientX, e.clientY);
    };
    svgEl.addEventListener('wheel', handleWheel, { passive: false });
    return () => svgEl.removeEventListener('wheel', handleWheel);
  }, [zoomAtPoint]);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsPanning(true);
    panStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      startBox: viewBox,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isPanning || !panStartRef.current || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const { startBox, clientX, clientY } = panStartRef.current;
    const scale = Math.min(rect.width / startBox.w, rect.height / startBox.h);
    const dx = (e.clientX - clientX) / scale;
    const dy = (e.clientY - clientY) / scale;

    setViewBox({
      x: startBox.x - dx,
      y: startBox.y - dy,
      w: startBox.w,
      h: startBox.h,
    });
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (isPanning) {
      setIsPanning(false);
      panStartRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const handleFocusViolation = (v: Violation) => {
    if (!detail || v.placementIndices.length === 0) return;
    const indexSet = new Set(v.placementIndices);
    setFocusedIndices(indexSet);

    const targets = detail.placements.filter((p) => indexSet.has(p.index));
    if (targets.length === 0) return;

    let minX = Infinity;
    let maxX = -Infinity;
    let minSvgY = Infinity;
    let maxSvgY = -Infinity;

    for (const p of targets) {
      if (p.aabb.minX < minX) minX = p.aabb.minX;
      if (p.aabb.maxX > maxX) maxX = p.aabb.maxX;
      const svgTop = detail.W - p.aabb.maxY;
      const svgBottom = detail.W - p.aabb.minY;
      if (svgTop < minSvgY) minSvgY = svgTop;
      if (svgBottom > maxSvgY) maxSvgY = svgBottom;
    }

    const spanX = Math.max(maxX - minX, detail.L * 0.12);
    const spanY = Math.max(maxSvgY - minSvgY, detail.W * 0.12);
    const pad = Math.max(spanX, spanY) * 0.45;
    setViewBox({
      x: minX - pad,
      y: minSvgY - pad,
      w: maxX - minX + pad * 2,
      h: maxSvgY - minSvgY + pad * 2,
    });
  };

  const zoomPct = Math.round((baseBox.w / Math.max(viewBox.w, 1e-6)) * 100);

  const placementMap = useMemo(() => {
    const map = new Map<number, ResolvedPlacement>();
    if (detail) {
      for (const p of detail.placements) {
        map.set(p.index, p);
      }
    }
    return map;
  }, [detail]);

  const gridLines = useMemo(() => {
    if (!detail || detail.L <= 0 || detail.W <= 0) return { xs: [] as number[], ys: [] as number[], step: 100 };
    const step = computeNiceGridStep(Math.max(detail.L, detail.W));
    const xs: number[] = [];
    const ys: number[] = [];
    for (let x = step; x < detail.L; x += step) xs.push(x);
    for (let y = step; y < detail.W; y += step) ys.push(y);
    return { xs, ys, step };
  }, [detail]);

  const axisFontSize = detail && detail.L > 0 ? Math.max(Math.min(detail.L, detail.W) * 0.028, 12) : 14;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={detail ? `Interactive SVG visualizer for ${detail.caseId}` : 'Interactive SVG visualizer'}
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-2 sm:p-4"
    >
      <div className="bg-white border border-slate-200 rounded-lg w-full h-full max-w-[1600px] max-h-[94vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Modal Header */}
        <header className="px-4 sm:px-5 py-3 bg-white border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <h2 className="font-mono text-base font-bold text-slate-900 truncate">
              {detail ? detail.caseId : 'Loading case…'}
            </h2>
            {detail && (
              detail.valid ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 whitespace-nowrap shrink-0">
                  <CheckCircle2 className="w-4 h-4" />
                  Passed
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 whitespace-nowrap shrink-0">
                  <XCircle className="w-4 h-4" />
                  Failed ({detail.violations.length} {detail.violations.length === 1 ? 'violation' : 'violations'})
                </span>
              )
            )}
            {detail && detail.L > 0 && (
              <span className="hidden md:inline text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
                Sheet {detail.L} × {detail.W} mm
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={!canPrev}
              onClick={onPrev}
              aria-label="Previous case"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Prev</span>
            </button>
            <button
              type="button"
              disabled={!canNext}
              onClick={onNext}
              aria-label="Next case"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <span className="hidden sm:inline">Next</span>
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close visualizer"
              className="ml-2 p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Body Split: Interactive SVG Canvas + Violation Inspector Sidebar */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
          {/* SVG Viewport Pane */}
          <div className="flex-1 min-h-[320px] relative bg-slate-100 flex flex-col overflow-hidden">
            {/* Floating CAD Toolbar */}
            <div className="px-4 py-2 bg-white/95 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => zoomAtPoint(0.75)}
                  aria-label="Zoom in"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Zoom In</span>
                </button>
                <button
                  type="button"
                  onClick={() => zoomAtPoint(1.33)}
                  aria-label="Zoom out"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Zoom Out</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setViewBox(baseBox);
                    setFocusedIndices(new Set());
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset View</span>
                </button>
                <span className="ml-1 font-mono text-xs text-slate-500 tabular-nums">
                  {zoomPct}%
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowJson((j) => !j)}
                  aria-pressed={showJson}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border transition-colors cursor-pointer ${
                    showJson
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <Braces className="w-3.5 h-3.5" />
                  JSON
                </button>
                <button
                  type="button"
                  onClick={() => setShowGrid((g) => !g)}
                  aria-pressed={showGrid}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border transition-colors cursor-pointer ${
                    showGrid
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <Grid3x3 className="w-3.5 h-3.5" />
                  Grid
                </button>
                <button
                  type="button"
                  onClick={() => setShowLabels((l) => !l)}
                  aria-pressed={showLabels}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border transition-colors cursor-pointer ${
                    showLabels
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <Tag className="w-3.5 h-3.5" />
                  Labels
                </button>
              </div>
            </div>

            {/* Interactive SVG Surface */}
            <div className="flex-1 min-h-0 relative select-none overflow-hidden">
              {showJson && (
                <JsonInspectorPanel
                  caseId={caseId}
                  inputJsonText={inputJsonText}
                  outputJsonText={outputJsonText}
                  isLoading={isLoading}
                  loadError={jsonLoadError}
                  onClose={() => setShowJson(false)}
                />
              )}
              {isLoading || !detail ? (
                <div className="w-full h-full flex items-center justify-center text-sm text-slate-500">
                  Loading geometry…
                </div>
              ) : detail.L <= 0 || detail.W <= 0 ? (
                <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center">
                  <AlertTriangle className="w-8 h-8 text-red-500 mb-2" />
                  <p className="text-sm font-medium text-slate-900">Unable to render sheet</p>
                  <p className="text-xs text-slate-500 mt-1 max-w-md">{detail.errorSummary}</p>
                </div>
              ) : (
                <svg
                  ref={svgRef}
                  data-testid="nesting-svg-canvas"
                  viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
                  preserveAspectRatio="xMidYMid meet"
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  className={`w-full h-full block ${isPanning ? 'cursor-grabbing' : 'cursor-grab'}`}
                >
                  {/* Upward Y-axis problem coordinate space: origin (0,0) at bottom-left */}
                  <g transform={`translate(0, ${detail.W}) scale(1, -1)`}>
                    {/* Sheet Background [0, L] x [0, W] */}
                    <rect
                      x={0}
                      y={0}
                      width={detail.L}
                      height={detail.W}
                      fill="#ffffff"
                      stroke="#334155"
                      strokeWidth={2}
                      vectorEffect="non-scaling-stroke"
                    />

                    {/* Subtle Architectural Drafting Grid */}
                    {showGrid && (
                      <g stroke="#e2e8f0" strokeWidth={1} vectorEffect="non-scaling-stroke">
                        {gridLines.xs.map((x) => (
                          <line key={`gx-${x}`} x1={x} y1={0} x2={x} y2={detail.W} />
                        ))}
                        {gridLines.ys.map((y) => (
                          <line key={`gy-${y}`} x1={0} y1={y} x2={detail.L} y2={y} />
                        ))}
                      </g>
                    )}

                    {/* Exact Vector Pieces (Polygons & Circles) */}
                    {detail.placements.map((p) => {
                      const isError =
                        p.hasBoundaryError || p.hasClearanceError || p.hasTransformError || p.hasSchemaError;
                      const isFocused = focusedIndices.has(p.index);
                      const isHovered = hoveredPlacement?.placement.index === p.index;
                      const palette = getSetColor(p.setId);

                      const fill = isError ? '#ef4444' : palette.fill;
                      const fillOpacity = isFocused ? 0.55 : isHovered ? 0.45 : isError ? 0.3 : 0.22;
                      const stroke = isError ? '#ef4444' : palette.stroke;
                      const strokeWidth = isFocused ? 3.5 : isError ? 2.5 : isHovered ? 2.2 : 1.3;

                      const commonHandlers = {
                        onMouseEnter: (e: React.MouseEvent) => {
                          setHoveredPlacement({
                            placement: p,
                            clientX: e.clientX,
                            clientY: e.clientY,
                          });
                        },
                        onMouseMove: (e: React.MouseEvent) => {
                          setHoveredPlacement({
                            placement: p,
                            clientX: e.clientX,
                            clientY: e.clientY,
                          });
                        },
                        onMouseLeave: () => setHoveredPlacement(null),
                      };

                      if (p.kind === 'circle') {
                        return (
                          <circle
                            key={`p-${p.index}`}
                            cx={p.center[0]}
                            cy={p.center[1]}
                            r={p.radius}
                            fill={fill}
                            fillOpacity={fillOpacity}
                            stroke={stroke}
                            strokeWidth={strokeWidth}
                            vectorEffect="non-scaling-stroke"
                            {...commonHandlers}
                          />
                        );
                      }

                      // Polygon: render submitted vertices if transform failed so user sees actual distortion,
                      // plus dashed blue fitted reference outline!
                      const activeVerts = p.hasTransformError ? p.submittedVertices : p.fittedVertices;
                      const pointsAttr = activeVerts.map(([x, y]) => `${x},${y}`).join(' ');

                      return (
                        <g key={`p-${p.index}`}>
                          {p.hasTransformError && !p.hasSchemaError && (
                            <polygon
                              points={p.fittedVertices.map(([x, y]) => `${x},${y}`).join(' ')}
                              fill="none"
                              stroke="#2563eb"
                              strokeWidth={1.2}
                              strokeDasharray="6 4"
                              vectorEffect="non-scaling-stroke"
                              pointerEvents="none"
                            />
                          )}
                          <polygon
                            points={pointsAttr}
                            fill={fill}
                            fillOpacity={fillOpacity}
                            stroke={stroke}
                            strokeWidth={strokeWidth}
                            strokeLinejoin="round"
                            vectorEffect="non-scaling-stroke"
                            {...commonHandlers}
                          />
                        </g>
                      );
                    })}

                    {/* Red Collision Connectors between colliding pairs */}
                    {detail.collidingPairs.map(([idxA, idxB], i) => {
                      const a = placementMap.get(idxA);
                      const b = placementMap.get(idxB);
                      if (!a || !b) return null;
                      const [ax, ay] = getPlacementCenter(a);
                      const [bx, by] = getPlacementCenter(b);
                      return (
                        <line
                          key={`col-${i}`}
                          x1={ax}
                          y1={ay}
                          x2={bx}
                          y2={by}
                          stroke="#ef4444"
                          strokeWidth={1.8}
                          strokeDasharray="6 4"
                          vectorEffect="non-scaling-stroke"
                          pointerEvents="none"
                        />
                      );
                    })}

                    {/* Re-draw Sheet Border crisp on top so boundary overlaps stand out */}
                    <rect
                      x={0}
                      y={0}
                      width={detail.L}
                      height={detail.W}
                      fill="none"
                      stroke="#0f172a"
                      strokeWidth={1.5}
                      vectorEffect="non-scaling-stroke"
                      pointerEvents="none"
                    />
                  </g>

                  {/* Upright Coordinate Labels (outside flipped group so text is never inverted) */}
                  <g
                    fill="#475569"
                    fontSize={axisFontSize}
                    fontFamily="var(--font-mono)"
                    pointerEvents="none"
                  >
                    <text x={0} y={detail.W + axisFontSize * 1.4} textAnchor="start">
                      (0, 0)
                    </text>
                    <text x={detail.L} y={detail.W + axisFontSize * 1.4} textAnchor="end">
                      L = {detail.L} mm
                    </text>
                    <text x={0} y={-axisFontSize * 0.55} textAnchor="start">
                      W = {detail.W} mm
                    </text>
                  </g>

                  {/* Optional Upright Piece Labels */}
                  {showLabels && (
                    <g
                      fontSize={Math.max(Math.min(detail.L, detail.W) * 0.02, 10)}
                      fontFamily="var(--font-mono)"
                      fontWeight={600}
                      textAnchor="middle"
                      dominantBaseline="central"
                      pointerEvents="none"
                    >
                      {detail.placements.map((p) => {
                        const [cx, cy] = getPlacementCenter(p);
                        const isError =
                          p.hasBoundaryError || p.hasClearanceError || p.hasTransformError;
                        return (
                          <text
                            key={`lbl-${p.index}`}
                            x={cx}
                            y={detail.W - cy}
                            fill={isError ? '#991b1b' : '#0f172a'}
                          >
                            S{p.setId}:{p.pieceId}
                          </text>
                        );
                      })}
                    </g>
                  )}
                </svg>
              )}

              {/* Empty Valid Case Watermark Hint */}
              {detail && detail.valid && detail.placements.length === 0 && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="bg-white/95 border border-slate-200 rounded-md px-4 py-2.5 text-center shadow-xs">
                    <div className="text-sm font-semibold text-slate-800">Empty Valid Layout (n = 0)</div>
                    <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      0 placements · Utilization 0.00% · Waste Rate 100.00%
                      {detail.wasteArea !== null ? ` · Waste Area ${formatAreaMm2(detail.wasteArea)} mm²` : ''}
                    </div>
                  </div>
                </div>
              )}

              {/* Floating Hover Tooltip */}
              {hoveredPlacement && (
                <div
                  className="fixed z-50 pointer-events-none bg-slate-900 text-white text-xs rounded-md px-3 py-2 shadow-lg max-w-xs"
                  style={{
                    left: Math.min(hoveredPlacement.clientX + 14, window.innerWidth - 260),
                    top: Math.max(hoveredPlacement.clientY - 12, 16),
                  }}
                >
                  <div className="font-mono font-semibold text-white">
                    set_id: {hoveredPlacement.placement.setId} · {hoveredPlacement.placement.pieceId}
                  </div>
                  <div className="text-slate-300 mt-0.5 font-mono">
                    {hoveredPlacement.placement.kind === 'circle'
                      ? `Circle · r = ${hoveredPlacement.placement.radius} mm · (${hoveredPlacement.placement.center[0].toFixed(2)}, ${hoveredPlacement.placement.center[1].toFixed(2)})`
                      : `Polygon · ${hoveredPlacement.placement.fittedVertices.length} vertices · #${hoveredPlacement.placement.index}`}
                  </div>
                  {(hoveredPlacement.placement.hasBoundaryError ||
                    hoveredPlacement.placement.hasClearanceError ||
                    hoveredPlacement.placement.hasTransformError) && (
                    <div className="mt-1 pt-1 border-t border-slate-700 text-red-300 font-medium">
                      {[
                        hoveredPlacement.placement.hasTransformError && 'Rigid-body transform error',
                        hoveredPlacement.placement.hasBoundaryError && 'Out of sheet bounds',
                        hoveredPlacement.placement.hasClearanceError && 'Clearance < 1.0 mm',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Subtle Canvas Controls Hint */}
            <div className="px-4 py-1.5 bg-white border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500 shrink-0">
              <span>Scroll to zoom · Drag to pan · Origin (0, 0) bottom-left</span>
              <span className="font-mono">
                {detail && detail.L > 0 && showGrid ? `Grid: ${gridLines.step} mm` : ''}
              </span>
            </div>
          </div>

          {/* Right Inspector Sidebar */}
          <aside className="w-full lg:w-96 border-t lg:border-t-0 lg:border-l border-slate-200 bg-white flex flex-col max-h-[38vh] lg:max-h-none shrink-0">
            {/* Case Metrics Grid */}
            {detail && (
              <div className="p-4 border-b border-slate-200 grid grid-cols-2 gap-3 shrink-0">
                <div>
                  <div className="text-[11px] font-medium text-slate-500">Sets (n)</div>
                  <div className="text-lg font-bold font-mono text-slate-900 tabular-nums">
                    {detail.n}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-medium text-slate-500">Placements</div>
                  <div className="text-lg font-bold font-mono text-slate-900 tabular-nums">
                    {detail.placementCount}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-medium text-slate-500">Utilization</div>
                  <div className="text-base font-semibold font-mono text-emerald-700 tabular-nums">
                    {detail.utilization.toFixed(2)}%
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-medium text-slate-500">Waste Rate</div>
                  <div className="text-base font-semibold font-mono text-slate-800 tabular-nums">
                    {detail.wasteRate.toFixed(2)}%
                  </div>
                </div>
                <div
                  data-testid="detail-waste-area-card"
                  className="col-span-2 pt-2.5 mt-0.5 border-t border-slate-100"
                  title={
                    detail.sheetArea !== null
                      ? `WA = L × W − n × A_set = ${detail.L} × ${detail.W} − ${detail.n} × ${formatAreaMm2(detail.setArea)} = ${formatAreaMm2(detail.wasteArea)} mm²`
                      : 'Waste Area unavailable because sheet dimensions (L, W) are missing'
                  }
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-500">Waste Area</span>
                    <span className="text-[10px] font-mono text-slate-400">
                      L × W − n × A_set
                    </span>
                  </div>
                  <div
                    data-testid="detail-waste-area-value"
                    className="mt-0.5 text-base font-semibold font-mono text-slate-900 tabular-nums"
                  >
                    {detail.wasteArea !== null ? `${formatAreaMm2(detail.wasteArea)} mm²` : 'N/A'}
                  </div>
                  {detail.sheetArea !== null ? (
                    <div className="mt-1 text-[11px] font-mono text-slate-500 tabular-nums leading-snug">
                      {detail.L.toLocaleString('en-US')} × {detail.W.toLocaleString('en-US')} ({formatAreaMm2(detail.sheetArea)}) − {detail.n} × {formatAreaMm2(detail.setArea)} mm²
                    </div>
                  ) : (
                    <div className="mt-1 text-[11px] text-slate-400">
                      Sheet dimensions missing
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Violations List */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-semibold text-slate-900">
                  Validation Diagnostics
                </h3>
                {focusedIndices.size > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setFocusedIndices(new Set());
                      setViewBox(baseBox);
                    }}
                    className="text-xs text-blue-700 hover:underline cursor-pointer"
                  >
                    Clear Focus
                  </button>
                )}
              </div>

              {detail && detail.violations.length === 0 ? (
                <div className="p-3.5 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                  <div className="font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                    All geometric checks passed
                  </div>
                  <p className="mt-1 text-emerald-800 leading-relaxed">
                    Schema completeness, rigid-body transforms (≤ 1e-6 mm), sheet boundaries, and inter-piece clearances (≥ 1.0 mm) verified.
                  </p>
                </div>
              ) : (
                <ul className="space-y-2">
                  {detail?.violations.map((v, i) => {
                    const clickable = v.placementIndices.length > 0;
                    const isActive =
                      clickable && v.placementIndices.some((idx) => focusedIndices.has(idx));
                    return (
                      <li key={i}>
                        <button
                          type="button"
                          disabled={!clickable}
                          onClick={() => handleFocusViolation(v)}
                          className={`w-full text-left p-3 rounded-md border text-xs transition-colors ${
                            isActive
                              ? 'bg-red-50 border-red-400 text-red-950'
                              : 'bg-white border-slate-200 hover:border-red-300 hover:bg-red-50/40 text-slate-800'
                          } ${clickable ? 'cursor-pointer' : 'cursor-default'}`}
                        >
                          <div className="flex items-center justify-between gap-2 font-semibold text-red-700 mb-1">
                            <span>{v.kind.replace(/_/g, ' ')}</span>
                            {clickable && (
                              <span className="text-[11px] font-normal text-slate-500">
                                Click to focus
                              </span>
                            )}
                          </div>
                          <p className="font-mono text-[11px] leading-relaxed text-slate-700 break-words">
                            {v.message}
                          </p>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};
