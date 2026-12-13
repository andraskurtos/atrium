export type InkPaperStyle = 'blank' | 'dots' | 'grid' | 'ruled';
export type InkToolKind = 'pen' | 'highlighter' | 'eraser';
export type InkPagePreset = 'landscape' | 'portrait';

export interface InkPoint {
  x: number;
  y: number;
  p: number;
}

export interface InkStroke {
  id: string;
  tool: 'pen' | 'highlighter';
  color: 'ink' | string;
  size: number;
  opacity: number;
  points: InkPoint[];
}

export interface InkPage {
  id: string;
  width: number;
  height: number;
  paper: InkPaperStyle;
  strokes: InkStroke[];
}

export interface InkDocument {
  version: 1;
  activePageIndex: number;
  pages: InkPage[];
}

export interface RenderInkPageOptions {
  theme?: 'light' | 'dark';
  inkCssColor?: string;
  paperBackgroundColor?: string;
  patternColor?: string;
  transparentBackground?: boolean;
}

const VALID_PAPERS = new Set<InkPaperStyle>(['blank', 'dots', 'grid', 'ruled']);
const SKETCH_PREVIEW_URL_RE =
  /^\/api\/notes\/sketches\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/preview(?:\?[^\s#]*)?$/i;

const MIN_PAGE_DIM = 200;
const MAX_PAGE_DIM = 4000;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function createInkId(prefix: string): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getPresetDimensions(preset: InkPagePreset = 'landscape'): {
  width: number;
  height: number;
} {
  return preset === 'portrait'
    ? { width: 1200, height: 1550 }
    : { width: 1200, height: 900 };
}

export function createEmptyInkPage(
  paper: InkPaperStyle = 'dots',
  preset: InkPagePreset = 'landscape',
  id = 'page-1',
): InkPage {
  const { width, height } = getPresetDimensions(preset);
  return {
    id,
    width,
    height,
    paper: VALID_PAPERS.has(paper) ? paper : 'dots',
    strokes: [],
  };
}

export function createEmptyInkDocument(
  paper: InkPaperStyle = 'dots',
  preset: InkPagePreset = 'landscape',
): InkDocument {
  return {
    version: 1,
    activePageIndex: 0,
    pages: [createEmptyInkPage(paper, preset, 'page-1')],
  };
}

function sanitizePoint(raw: unknown): InkPoint | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as { x?: unknown; y?: unknown; p?: unknown };
  if (
    typeof candidate.x !== 'number' ||
    !Number.isFinite(candidate.x) ||
    typeof candidate.y !== 'number' ||
    !Number.isFinite(candidate.y)
  ) {
    return null;
  }
  const pressure =
    typeof candidate.p === 'number' && Number.isFinite(candidate.p)
      ? clamp(candidate.p, 0, 1)
      : 0.5;
  return {
    x: candidate.x,
    y: candidate.y,
    p: pressure,
  };
}

function sanitizeStroke(raw: unknown): InkStroke | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as {
    id?: unknown;
    tool?: unknown;
    color?: unknown;
    size?: unknown;
    opacity?: unknown;
    points?: unknown;
  };
  if (!Array.isArray(candidate.points) || candidate.points.length === 0) {
    return null;
  }

  const points: InkPoint[] = [];
  for (const pt of candidate.points) {
    const clean = sanitizePoint(pt);
    if (clean) points.push(clean);
  }
  if (points.length === 0) return null;

  const tool: 'pen' | 'highlighter' =
    candidate.tool === 'highlighter' ? 'highlighter' : 'pen';
  const color =
    typeof candidate.color === 'string' && candidate.color.trim().length > 0
      ? candidate.color.trim()
      : 'ink';
  const size =
    typeof candidate.size === 'number' && Number.isFinite(candidate.size)
      ? clamp(candidate.size, 1, 64)
      : tool === 'highlighter'
        ? 16
        : 4;
  const opacity =
    typeof candidate.opacity === 'number' && Number.isFinite(candidate.opacity)
      ? clamp(candidate.opacity, 0.05, 1)
      : tool === 'highlighter'
        ? 0.32
        : 1;

  return {
    id:
      typeof candidate.id === 'string' && candidate.id.trim().length > 0
        ? candidate.id
        : createInkId('s'),
    tool,
    color,
    size,
    opacity,
    points,
  };
}

function sanitizePage(
  raw: unknown,
  fallbackPaper: InkPaperStyle,
  fallbackPreset: InkPagePreset,
  index: number,
): InkPage | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as {
    id?: unknown;
    width?: unknown;
    height?: unknown;
    paper?: unknown;
    strokes?: unknown;
  };
  const defaults = getPresetDimensions(fallbackPreset);
  const width =
    typeof candidate.width === 'number' && Number.isFinite(candidate.width)
      ? Math.round(clamp(candidate.width, MIN_PAGE_DIM, MAX_PAGE_DIM))
      : defaults.width;
  const height =
    typeof candidate.height === 'number' && Number.isFinite(candidate.height)
      ? Math.round(clamp(candidate.height, MIN_PAGE_DIM, MAX_PAGE_DIM))
      : defaults.height;
  const paper: InkPaperStyle =
    typeof candidate.paper === 'string' &&
    VALID_PAPERS.has(candidate.paper as InkPaperStyle)
      ? (candidate.paper as InkPaperStyle)
      : fallbackPaper;

  const strokes: InkStroke[] = [];
  if (Array.isArray(candidate.strokes)) {
    for (const st of candidate.strokes) {
      const clean = sanitizeStroke(st);
      if (clean) strokes.push(clean);
    }
  }

  return {
    id:
      typeof candidate.id === 'string' && candidate.id.trim().length > 0
        ? candidate.id
        : `page-${index + 1}`,
    width,
    height,
    paper,
    strokes,
  };
}

export function parseInkDocument(
  json: string | null | undefined,
  fallbackPaper: InkPaperStyle = 'dots',
  fallbackPreset: InkPagePreset = 'landscape',
): InkDocument {
  if (!json || !json.trim()) {
    return createEmptyInkDocument(fallbackPaper, fallbackPreset);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return createEmptyInkDocument(fallbackPaper, fallbackPreset);
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return createEmptyInkDocument(fallbackPaper, fallbackPreset);
  }

  const obj = parsed as {
    version?: unknown;
    activePageIndex?: unknown;
    pages?: unknown;
  };

  if (obj.version !== undefined && obj.version !== 1) {
    return createEmptyInkDocument(fallbackPaper, fallbackPreset);
  }

  if (!Array.isArray(obj.pages) || obj.pages.length === 0) {
    return createEmptyInkDocument(fallbackPaper, fallbackPreset);
  }

  const pages: InkPage[] = [];
  for (let i = 0; i < obj.pages.length; i += 1) {
    const cleanPage = sanitizePage(
      obj.pages[i],
      fallbackPaper,
      fallbackPreset,
      i,
    );
    if (cleanPage) pages.push(cleanPage);
  }

  if (pages.length === 0) {
    return createEmptyInkDocument(fallbackPaper, fallbackPreset);
  }

  const rawIndex =
    typeof obj.activePageIndex === 'number' &&
    Number.isFinite(obj.activePageIndex)
      ? Math.trunc(obj.activePageIndex)
      : 0;
  const activePageIndex = Math.min(pages.length - 1, Math.max(0, rawIndex));

  return {
    version: 1,
    activePageIndex,
    pages,
  };
}

export function serializeInkDocument(doc: InkDocument): string {
  const compact: InkDocument = {
    version: 1,
    activePageIndex: Math.min(
      Math.max(0, Math.trunc(doc.activePageIndex)),
      Math.max(0, doc.pages.length - 1),
    ),
    pages: doc.pages.map((page) => ({
      id: page.id,
      width: Math.round(page.width),
      height: Math.round(page.height),
      paper: page.paper,
      strokes: page.strokes.map((stroke) => ({
        id: stroke.id,
        tool: stroke.tool,
        color: stroke.color,
        size: round1(stroke.size),
        opacity: round2(stroke.opacity),
        points: stroke.points.map((pt) => ({
          x: round1(pt.x),
          y: round1(pt.y),
          p: round2(clamp(pt.p, 0, 1)),
        })),
      })),
    })),
  };

  return JSON.stringify(compact);
}

export function simplifyStrokePoints(
  points: readonly InkPoint[],
  minDist = 1.5,
): InkPoint[] {
  if (points.length <= 2) {
    return points.map((pt) => ({ ...pt }));
  }

  const minDistSq = minDist * minDist;
  const out: InkPoint[] = [{ ...points[0] }];
  let prev = points[0];

  for (let i = 1; i < points.length - 1; i += 1) {
    const curr = points[i];
    const dx = curr.x - prev.x;
    const dy = curr.y - prev.y;
    if (dx * dx + dy * dy >= minDistSq) {
      out.push({ ...curr });
      prev = curr;
    }
  }

  const last = points[points.length - 1];
  out.push({ ...last });
  return out;
}

function distSqPointToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq <= 0.0001) {
    const dx = px - ax;
    const dy = py - ay;
    return dx * dx + dy * dy;
  }
  const t = clamp(((px - ax) * abx + (py - ay) * aby) / lenSq, 0, 1);
  const projX = ax + t * abx;
  const projY = ay + t * aby;
  const dx = px - projX;
  const dy = py - projY;
  return dx * dx + dy * dy;
}

export function hitTestStroke(
  stroke: InkStroke,
  x: number,
  y: number,
  radius: number,
): boolean {
  if (stroke.points.length === 0) return false;
  const effectiveRadius = Math.max(2, radius) + stroke.size * 0.5;
  const thresholdSq = effectiveRadius * effectiveRadius;

  if (stroke.points.length === 1) {
    const pt = stroke.points[0];
    const dx = x - pt.x;
    const dy = y - pt.y;
    return dx * dx + dy * dy <= thresholdSq;
  }

  for (let i = 0; i < stroke.points.length - 1; i += 1) {
    const a = stroke.points[i];
    const b = stroke.points[i + 1];
    if (distSqPointToSegment(x, y, a.x, a.y, b.x, b.y) <= thresholdSq) {
      return true;
    }
  }

  return false;
}

export function eraseStrokesAtPoint(
  strokes: readonly InkStroke[],
  x: number,
  y: number,
  radius: number,
): { strokes: InkStroke[]; removedCount: number } {
  const next: InkStroke[] = [];
  let removedCount = 0;
  for (const stroke of strokes) {
    if (hitTestStroke(stroke, x, y, radius)) {
      removedCount += 1;
    } else {
      next.push(stroke);
    }
  }
  return { strokes: next, removedCount };
}

export function addInkPage(
  doc: InkDocument,
  paper?: InkPaperStyle,
): InkDocument {
  const reference = doc.pages[doc.activePageIndex] ?? doc.pages[0];
  const nextPaper = paper ?? reference?.paper ?? 'dots';
  const newPage: InkPage = {
    id: createInkId('page'),
    width: reference?.width ?? 1200,
    height: reference?.height ?? 900,
    paper: VALID_PAPERS.has(nextPaper) ? nextPaper : 'dots',
    strokes: [],
  };
  const pages = [...doc.pages, newPage];
  return {
    version: 1,
    activePageIndex: pages.length - 1,
    pages,
  };
}

export function deleteInkPage(doc: InkDocument, index: number): InkDocument {
  if (doc.pages.length <= 1) {
    const only = doc.pages[0] ?? createEmptyInkPage();
    return {
      version: 1,
      activePageIndex: 0,
      pages: [{ ...only, strokes: [] }],
    };
  }

  const clampedIndex = Math.min(doc.pages.length - 1, Math.max(0, Math.trunc(index)));
  const pages = doc.pages.filter((_, i) => i !== clampedIndex);
  const nextActive = Math.min(
    pages.length - 1,
    Math.max(0, doc.activePageIndex >= clampedIndex ? doc.activePageIndex - 1 : doc.activePageIndex),
  );
  return {
    version: 1,
    activePageIndex: nextActive,
    pages,
  };
}

export function isInkDocumentEmpty(doc: InkDocument): boolean {
  return doc.pages.every((p) => p.strokes.length === 0);
}

export function extractSketchIdFromPreviewUrl(url: string): string | null {
  if (!url) return null;
  const match = SKETCH_PREVIEW_URL_RE.exec(url.trim());
  return match ? match[1] : null;
}

export function resolveInkStrokeColor(
  color: string,
  theme: 'light' | 'dark' = 'light',
  inkCssColor?: string,
): string {
  if (color === 'ink') {
    if (inkCssColor && inkCssColor.trim().length > 0) {
      return inkCssColor.trim();
    }
    return theme === 'dark' ? '#f3efe6' : '#1c1917';
  }
  return color;
}

function drawPaperPattern(
  ctx: CanvasRenderingContext2D,
  page: InkPage,
  patternColor: string,
): void {
  if (page.paper === 'blank') return;

  ctx.save();
  const step = 32;

  if (page.paper === 'dots') {
    ctx.fillStyle = patternColor;
    for (let y = step; y < page.height; y += step) {
      for (let x = step; x < page.width; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, 1.35, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (page.paper === 'grid') {
    ctx.strokeStyle = patternColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = step; x < page.width; x += step) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, page.height);
    }
    for (let y = step; y < page.height; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(page.width, y + 0.5);
    }
    ctx.stroke();
  } else if (page.paper === 'ruled') {
    const lineStep = 40;
    ctx.strokeStyle = patternColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let y = lineStep * 2; y < page.height; y += lineStep) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(page.width, y + 0.5);
    }
    ctx.stroke();
  }

  ctx.restore();
}

export function drawInkStroke(
  ctx: CanvasRenderingContext2D,
  stroke: InkStroke,
  theme: 'light' | 'dark' = 'light',
  inkCssColor?: string,
): void {
  const pts = stroke.points;
  if (pts.length === 0) return;

  const resolvedColor = resolveInkStrokeColor(stroke.color, theme, inkCssColor);

  ctx.save();
  ctx.globalAlpha = clamp(stroke.opacity, 0.05, 1);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = resolvedColor;
  ctx.fillStyle = resolvedColor;

  if (pts.length === 1) {
    const p = pts[0];
    const r = Math.max(0.75, (stroke.size * (0.45 + 0.9 * p.p)) / 2);
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  // Highlighter uses uniform single-path stroke so semi-transparent joints don't double-darken
  if (stroke.tool === 'highlighter') {
    ctx.lineWidth = stroke.size;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i += 1) {
      const midX = (pts[i].x + pts[i + 1].x) / 2;
      const midY = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Pen uses quadratic midpoint smoothing with pressure-modulated widths
  let prevX = pts[0].x;
  let prevY = pts[0].y;
  for (let i = 1; i < pts.length; i += 1) {
    const curr = pts[i];
    const prev = pts[i - 1];
    const nextX =
      i < pts.length - 1 ? (curr.x + pts[i + 1].x) / 2 : curr.x;
    const nextY =
      i < pts.length - 1 ? (curr.y + pts[i + 1].y) / 2 : curr.y;
    const avgPressure = (prev.p + curr.p) * 0.5;
    ctx.lineWidth = Math.max(0.8, stroke.size * (0.45 + 0.9 * avgPressure));
    ctx.beginPath();
    ctx.moveTo(prevX, prevY);
    ctx.quadraticCurveTo(curr.x, curr.y, nextX, nextY);
    ctx.stroke();
    prevX = nextX;
    prevY = nextY;
  }

  ctx.restore();
}

export function renderInkPageToCanvas(
  ctx: CanvasRenderingContext2D,
  page: InkPage,
  options: RenderInkPageOptions = {},
): void {
  const theme = options.theme ?? 'light';
  const bg =
    options.paperBackgroundColor ?? (theme === 'dark' ? '#1d1b18' : '#ffffff');
  const patternColor =
    options.patternColor ??
    (theme === 'dark'
      ? 'rgba(243, 239, 230, 0.14)'
      : 'rgba(28, 25, 23, 0.13)');

  ctx.save();
  if (!options.transparentBackground) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, page.width, page.height);
  } else {
    ctx.clearRect(0, 0, page.width, page.height);
  }

  drawPaperPattern(ctx, page, patternColor);

  for (const stroke of page.strokes) {
    drawInkStroke(ctx, stroke, theme, options.inkCssColor);
  }

  ctx.restore();
}

export async function exportInkPageToPngBlob(
  page: InkPage,
  options: { scale?: number } = {},
): Promise<Blob> {
  if (typeof document === 'undefined') {
    throw new Error('exportInkPageToPngBlob requires a browser DOM.');
  }

  const scale = clamp(options.scale ?? 2, 1, 3);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(page.width * scale);
  canvas.height = Math.round(page.height * scale);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context.');
  }

  ctx.scale(scale, scale);
  renderInkPageToCanvas(ctx, page, {
    theme: 'light',
    inkCssColor: '#111827',
    paperBackgroundColor: '#ffffff',
    patternColor: '#e5e7eb',
  });

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Failed to encode sketch PNG.'));
        }
      },
      'image/png',
    );
  });
}
