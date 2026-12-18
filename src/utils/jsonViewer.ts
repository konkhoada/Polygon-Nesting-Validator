export type JsonFormatMode = 'pretty' | 'compact';

export interface JsonRenderLine {
  /** 1-based display line number */
  lineNumber: number;
  /** Indentation depth in 2-space levels */
  indent: number;
  /** Raw text content of the line (without leading indentation) */
  text: string;
  /** Stable JSON path for collapsible openings (e.g. "$", "$.pieces", "$.pieces[0]") */
  foldPath?: string;
  /** Whether this line is currently folded */
  isFolded?: boolean;
  /** Summary label when folded (e.g. "256 items" or "4 keys") */
  foldSummary?: string;
}

export type JsonTokenType =
  | 'key'
  | 'string'
  | 'number'
  | 'boolean'
  | 'null'
  | 'punctuation'
  | 'summary'
  | 'plain';

export interface JsonToken {
  type: JsonTokenType;
  value: string;
}

export interface ParsedJsonDocument {
  ok: true;
  data: unknown;
}

export interface InvalidJsonDocument {
  ok: false;
  error: string;
  rawLines: JsonRenderLine[];
}

export type JsonDocumentResult = ParsedJsonDocument | InvalidJsonDocument;

/**
 * Safely parses raw JSON text into an AST or falls back to raw text lines on syntax error.
 */
export function parseJsonForViewer(rawText: string): JsonDocumentResult {
  try {
    const data: unknown = JSON.parse(rawText);
    return { ok: true, data };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const split = rawText.split(/\r?\n/);
    const rawLines: JsonRenderLine[] = split.map((line, i) => ({
      lineNumber: i + 1,
      indent: 0,
      text: line,
    }));
    return {
      ok: false,
      error: message,
      rawLines,
    };
  }
}

/**
 * Checks if a value is a numeric 2D coordinate tuple like [120, 45.5].
 */
function isNumericTuple(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length >= 2 &&
    value.length <= 4 &&
    value.every((v) => typeof v === 'number' && Number.isFinite(v))
  );
}

/**
 * Checks if a value is a polygon vertices array [[x, y], ...].
 */
function isVerticesArray(value: unknown): value is number[][] {
  return Array.isArray(value) && value.length > 0 && value.every(isNumericTuple);
}

/**
 * Formats JSON data into a flat list of virtualizable render lines, respecting
 * Pretty/Compact mode and user-collapsed paths.
 */
export function buildJsonLines(
  data: unknown,
  mode: JsonFormatMode,
  collapsedPaths: ReadonlySet<string>
): JsonRenderLine[] {
  const lines: JsonRenderLine[] = [];

  function pushLine(
    indent: number,
    text: string,
    extra?: Pick<JsonRenderLine, 'foldPath' | 'isFolded' | 'foldSummary'>
  ) {
    lines.push({
      lineNumber: lines.length + 1,
      indent,
      text,
      ...extra,
    });
  }

  function formatInlineValue(val: unknown): string {
    if (val === null) return 'null';
    if (typeof val === 'string') return JSON.stringify(val);
    if (typeof val === 'number' || typeof val === 'boolean') return String(val);
    if (Array.isArray(val)) {
      return `[${val.map(formatInlineValue).join(', ')}]`;
    }
    if (typeof val === 'object') {
      const entries = Object.entries(val as Record<string, unknown>);
      return `{ ${entries.map(([k, v]) => `${JSON.stringify(k)}: ${formatInlineValue(v)}`).join(', ')} }`;
    }
    return String(val);
  }

  function visit(value: unknown, path: string, indent: number, keyPrefix: string, trailingComma: string) {
    if (value === null || typeof value !== 'object') {
      pushLine(indent, `${keyPrefix}${formatInlineValue(value)}${trailingComma}`);
      return;
    }

    if (Array.isArray(value)) {
      if (value.length === 0) {
        pushLine(indent, `${keyPrefix}[]${trailingComma}`);
        return;
      }

      // Always keep short numeric coordinate pairs like [60, 80] on one clean line
      if (isNumericTuple(value)) {
        pushLine(indent, `${keyPrefix}${formatInlineValue(value)}${trailingComma}`);
        return;
      }

      // In Compact mode, collapse numeric vertices arrays onto a single concise line
      if (mode === 'compact' && isVerticesArray(value)) {
        if (value.length <= 6) {
          pushLine(indent, `${keyPrefix}${formatInlineValue(value)}${trailingComma}`);
        } else {
          const preview = value.slice(0, 3).map(formatInlineValue).join(', ');
          const isFolded = !collapsedPaths.has(`__expand__:${path}`);
          if (isFolded) {
            pushLine(indent, `${keyPrefix}[${preview}, … (${value.length} vertices)]${trailingComma}`, {
              foldPath: `__expand__:${path}`,
              isFolded: true,
              foldSummary: `${value.length} vertices`,
            });
            return;
          }
          // Explicitly expanded in compact mode
          pushLine(indent, `${keyPrefix}[`, {
            foldPath: `__expand__:${path}`,
            isFolded: false,
            foldSummary: `${value.length} vertices`,
          });
          for (let i = 0; i < value.length; i++) {
            const comma = i < value.length - 1 ? ',' : '';
            pushLine(indent + 1, `${formatInlineValue(value[i])}${comma}`);
          }
          pushLine(indent, `]${trailingComma}`);
          return;
        }
        return;
      }

      const foldSummary = `${value.length} ${value.length === 1 ? 'item' : 'items'}`;
      const isFolded = collapsedPaths.has(path);

      if (isFolded) {
        pushLine(indent, `${keyPrefix}[ … ${foldSummary} ]${trailingComma}`, {
          foldPath: path,
          isFolded: true,
          foldSummary,
        });
        return;
      }

      pushLine(indent, `${keyPrefix}[`, {
        foldPath: path,
        isFolded: false,
        foldSummary,
      });

      for (let i = 0; i < value.length; i++) {
        const comma = i < value.length - 1 ? ',' : '';
        visit(value[i], `${path}[${i}]`, indent + 1, '', comma);
      }

      pushLine(indent, `]${trailingComma}`);
      return;
    }

    // Plain object
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) {
      pushLine(indent, `${keyPrefix}{}${trailingComma}`);
      return;
    }

    const foldSummary = `${entries.length} ${entries.length === 1 ? 'key' : 'keys'}`;
    const isFolded = collapsedPaths.has(path);

    if (isFolded) {
      // Include id/piece_id and quantity previews when folding objects for quick scanning
      const obj = value as Record<string, unknown>;
      const previewParts: string[] = [];
      if (typeof obj.id === 'string') {
        previewParts.push(`id: ${JSON.stringify(obj.id)}`);
      } else if (typeof obj.piece_id === 'string') {
        previewParts.push(`piece_id: ${JSON.stringify(obj.piece_id)}`);
      }
      if (typeof obj.quantity === 'number' && Number.isFinite(obj.quantity)) {
        previewParts.push(`quantity: ${obj.quantity}`);
      }
      const previewPrefix = previewParts.length > 0 ? `${previewParts.join(', ')}, ` : '';
      pushLine(indent, `${keyPrefix}{ ${previewPrefix}… ${foldSummary} }${trailingComma}`, {
        foldPath: path,
        isFolded: true,
        foldSummary,
      });
      return;
    }

    pushLine(indent, `${keyPrefix}{`, {
      foldPath: path,
      isFolded: false,
      foldSummary,
    });

    for (let i = 0; i < entries.length; i++) {
      const [k, v] = entries[i];
      const comma = i < entries.length - 1 ? ',' : '';
      visit(v, `${path}.${k}`, indent + 1, `${JSON.stringify(k)}: `, comma);
    }

    pushLine(indent, `}${trailingComma}`);
  }

  visit(data, '$', 0, '', '');
  return lines;
}

/**
 * Recursively collects all foldable paths inside top-level containers (e.g. items inside
 * "pieces" / "placements" and nested objects/arrays like "vertices") while keeping the root
 * object and top-level array headers open so folded item summaries are immediately visible.
 */
export function collectFoldableSubpaths(data: unknown): Set<string> {
  const paths = new Set<string>();
  if (!data || typeof data !== 'object') return paths;

  function collectNested(value: unknown, path: string) {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      if (value.length === 0 || isNumericTuple(value)) return;
      paths.add(path);
      for (let i = 0; i < value.length; i++) {
        collectNested(value[i], `${path}[${i}]`);
      }
      return;
    }
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return;
    paths.add(path);
    for (const [k, v] of entries) {
      collectNested(v, `${path}.${k}`);
    }
  }

  if (Array.isArray(data)) {
    for (let i = 0; i < data.length; i++) {
      collectNested(data[i], `$[${i}]`);
    }
    return paths;
  }

  for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
    if (Array.isArray(v) && v.length > 0 && !isNumericTuple(v)) {
      // Keep top-level array (e.g. "pieces", "placements") open, fold its items & nested nodes
      for (let i = 0; i < v.length; i++) {
        collectNested(v[i], `$.${k}[${i}]`);
      }
    } else if (v && typeof v === 'object') {
      collectNested(v, `$.${k}`);
    }
  }

  return paths;
}

/**
 * Formats a clean pretty-printed string suitable for clipboard copy.
 */
export function formatJsonForCopy(rawText: string, mode: JsonFormatMode): string {
  try {
    const parsed: unknown = JSON.parse(rawText);
    if (mode === 'compact') {
      return JSON.stringify(parsed);
    }
    return JSON.stringify(parsed, null, 2);
  } catch {
    return rawText;
  }
}

/**
 * Lightweight line-level JSON syntax tokenizer for readable highlighting without heavy dependencies.
 */
const TOKEN_REGEX =
  /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false)\b|\b(null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|(…[^\]}]*)|([{}\[\],:])/g;

export function tokenizeJsonLine(text: string): JsonToken[] {
  const tokens: JsonToken[] = [];
  let lastIndex = 0;
  TOKEN_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = TOKEN_REGEX.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'plain', value: text.slice(lastIndex, match.index) });
    }

    if (match[1] !== undefined) {
      if (match[2] !== undefined) {
        tokens.push({ type: 'key', value: match[1] });
        tokens.push({ type: 'punctuation', value: match[2] });
      } else {
        tokens.push({ type: 'string', value: match[1] });
      }
    } else if (match[3] !== undefined) {
      tokens.push({ type: 'boolean', value: match[3] });
    } else if (match[4] !== undefined) {
      tokens.push({ type: 'null', value: match[4] });
    } else if (match[5] !== undefined) {
      tokens.push({ type: 'number', value: match[5] });
    } else if (match[6] !== undefined) {
      tokens.push({ type: 'summary', value: match[6] });
    } else if (match[7] !== undefined) {
      tokens.push({ type: 'punctuation', value: match[7] });
    }

    lastIndex = TOKEN_REGEX.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: 'plain', value: text.slice(lastIndex) });
  }

  return tokens;
}

/**
 * Computes the virtualized visible line window [startIndex, endIndex) for smooth scrolling on huge JSON files.
 */
export function computeVisibleLineRange(
  totalLines: number,
  scrollTop: number,
  viewportHeight: number,
  rowHeight: number,
  overscan: number = 12
): { startIndex: number; endIndex: number; offsetTop: number; totalHeight: number } {
  const safeTotal = Math.max(0, totalLines);
  const safeRowHeight = Math.max(1, rowHeight);
  const safeViewport = Math.max(safeRowHeight, viewportHeight);
  const safeScrollTop = Math.max(0, scrollTop);

  const visibleCount = Math.ceil(safeViewport / safeRowHeight);
  const rawStart = Math.floor(safeScrollTop / safeRowHeight);
  const startIndex = Math.max(0, rawStart - overscan);
  const endIndex = Math.min(safeTotal, rawStart + visibleCount + overscan);

  return {
    startIndex,
    endIndex,
    offsetTop: startIndex * safeRowHeight,
    totalHeight: safeTotal * safeRowHeight,
  };
}

export type JsonHeaderMetrics =
  | { kind: 'input'; pieceTypes: number; totalQty: number }
  | { kind: 'output'; placementCount: number; setCount: number };

/**
 * Extracts summary counts for the JSON inspector header bar.
 * Returns null gracefully when the JSON does not match the expected structure.
 */
export function computeJsonHeaderMetrics(
  data: unknown,
  tab: 'input' | 'output'
): JsonHeaderMetrics | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return null;
  }
  const obj = data as Record<string, unknown>;

  if (tab === 'input') {
    if (!Array.isArray(obj.pieces)) return null;
    let totalQty = 0;
    for (const item of obj.pieces) {
      if (item && typeof item === 'object') {
        const qty = (item as Record<string, unknown>).quantity;
        if (typeof qty === 'number' && Number.isFinite(qty)) {
          totalQty += qty;
        }
      }
    }
    return {
      kind: 'input',
      pieceTypes: obj.pieces.length,
      totalQty,
    };
  }

  if (!Array.isArray(obj.placements)) return null;
  const setIds = new Set<number>();
  for (const item of obj.placements) {
    if (item && typeof item === 'object') {
      const sid = (item as Record<string, unknown>).set_id;
      if (typeof sid === 'number' && Number.isFinite(sid)) {
        setIds.add(sid);
      }
    }
  }
  return {
    kind: 'output',
    placementCount: obj.placements.length,
    setCount: setIds.size,
  };
}

