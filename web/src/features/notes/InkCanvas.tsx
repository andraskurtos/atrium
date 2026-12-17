import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import {
  addInkPage,
  createInkId,
  deleteInkPage,
  drawInkStroke,
  eraseStrokesAtPoint,
  exportInkPageToPngBlob,
  renderInkPageToCanvas,
  simplifyStrokePoints,
  type InkDocument,
  type InkPage,
  type InkPaperStyle,
  type InkPoint,
  type InkStroke,
  type InkToolKind,
} from './inkEngine';
import type { ThemePreference } from '../../types/atrium';
import { createPortal } from 'react-dom';

const MAX_UNDO_STEPS = 80;
const PEN_WIDTHS = [2, 4, 7] as const;
const HIGHLIGHTER_WIDTH = 16;
const HIGHLIGHTER_OPACITY = 0.32;
const ERASER_RADIUS = 14;

const INK_COLOR_SWATCHES: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'ink', label: 'Adaptive Ink' },
  { value: '#2563eb', label: 'Blue' },
  { value: '#dc2626', label: 'Red' },
  { value: '#16a34a', label: 'Green' },
  { value: '#d97706', label: 'Amber' },
  { value: '#7c3aed', label: 'Violet' },
];

const PAPER_OPTIONS: ReadonlyArray<{ value: InkPaperStyle; label: string }> = [
  { value: 'dots', label: 'Dots' },
  { value: 'grid', label: 'Grid' },
  { value: 'ruled', label: 'Ruled' },
  { value: 'blank', label: 'Blank' },
];

export interface InkCanvasProps {
  document: InkDocument;
  onChange: (next: InkDocument) => void;
  theme: ThemePreference;
  multiPage?: boolean;
  compact?: boolean;
  extraActions?: ReactNode;
  onExportPngRef?: MutableRefObject<(() => Promise<Blob>) | null>;
  toolbarPortal?: boolean;
  toolbarPortalTarget?: HTMLElement | null;
}

function resolveThemeMode(theme: ThemePreference): 'light' | 'dark' {
  if (theme === 'dark') return 'dark';
  if (theme === 'light') return 'light';
  if (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  ) {
    return 'dark';
  }
  return 'light';
}

function readCssToken(name: string, fallback: string): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return fallback;
  }
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return value || fallback;
}

function isLikelyPalmTouch(ev: {
  pointerType: string;
  width: number;
  height: number;
}): boolean {
  return ev.pointerType === 'touch' && (ev.width > 35 || ev.height > 35);
}

export function InkCanvas({
  document: inkDoc,
  onChange,
  theme,
  multiPage = false,
  compact = false,
  extraActions,
  onExportPngRef,
  toolbarPortal = false,
  toolbarPortalTarget = null,
}: InkCanvasProps) {
  const [tool, setTool] = useState<InkToolKind>('pen');
  const [color, setColor] = useState<string>('ink');
  const [penSize, setPenSize] = useState<number>(4);
  const [stylusDetected, setStylusDetected] = useState(false);
  const [stylusOnly, setStylusOnly] = useState(false);
  const [zoom, setZoom] = useState<number>(1);
  const [autoFit, setAutoFit] = useState<boolean>(true);
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() =>
    resolveThemeMode(theme),
  );

  const [undoStack, setUndoStack] = useState<InkDocument[]>([]);
  const [redoStack, setRedoStack] = useState<InkDocument[]>([]);
  const undoStackRef = useRef<InkDocument[]>([]);
  const redoStackRef = useRef<InkDocument[]>([]);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);

  const docRef = useRef(inkDoc);
  docRef.current = inkDoc;

  const activeStrokeRef = useRef<InkStroke | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const eraserSnapshotRef = useRef<InkDocument | null>(null);
  const eraserDirtyRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const stylusAutoEnabledRef = useRef(false);

  // Touch pan/pinch tracking when Stylus Only is active
  const touchPointsRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchBaseRef = useRef<{ dist: number; zoom: number } | null>(null);

  const activePageIndex = Math.min(
    Math.max(0, inkDoc.activePageIndex),
    Math.max(0, inkDoc.pages.length - 1),
  );
  const activePage: InkPage = useMemo(
    () =>
      inkDoc.pages[activePageIndex] ?? {
        id: 'page-1',
        width: 1200,
        height: 900,
        paper: 'dots',
        strokes: [],
      },
    [inkDoc.pages, activePageIndex],
  );

  useEffect(() => {
    setResolvedTheme(resolveThemeMode(theme));
    if (theme !== 'system' || typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onThemeChange = () => setResolvedTheme(mq.matches ? 'dark' : 'light');
    mq.addEventListener('change', onThemeChange);
    return () => mq.removeEventListener('change', onThemeChange);
  }, [theme]);

  useEffect(() => {
    if (!onExportPngRef) return;
    onExportPngRef.current = async () => exportInkPageToPngBlob(activePage);
    return () => {
      onExportPngRef.current = null;
    };
  }, [onExportPngRef, activePage]);

  const computeFitZoom = useCallback(
    (containerWidth: number, containerHeight: number): number => {
      if (containerWidth <= 40 || containerHeight <= 40) return 1;
      const availW = Math.max(120, containerWidth - 28);
      const availH = Math.max(120, containerHeight - 28);
      const fit = Math.min(availW / activePage.width, availH / activePage.height);
      return Math.min(2.5, Math.max(0.25, Math.round(fit * 100) / 100));
    },
    [activePage.width, activePage.height],
  );

  // Keep Fit zoom responsive to viewport resizing
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const updateFit = () => {
      if (!autoFit) return;
      const rect = viewport.getBoundingClientRect();
      setZoom(computeFitZoom(rect.width, rect.height));
    };

    updateFit();

    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => updateFit());
    ro.observe(viewport);
    return () => ro.disconnect();
  }, [autoFit, computeFitZoom]);

  const getThemeColors = useCallback(() => {
    const inkCssColor = readCssToken(
      `--text-${resolvedTheme}`,
      resolvedTheme === 'dark' ? '#f3efe6' : '#1c1917',
    );
    const paperBackgroundColor = readCssToken(
      `--surface-${resolvedTheme}`,
      resolvedTheme === 'dark' ? '#1d1b18' : '#ffffff',
    );
    const patternColor =
      resolvedTheme === 'dark'
        ? 'rgba(243, 239, 230, 0.14)'
        : 'rgba(28, 25, 23, 0.13)';
    return { inkCssColor, paperBackgroundColor, patternColor };
  }, [resolvedTheme]);

  // Render committed strokes to offscreen cache & blit to visible HiDPI canvas
  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === 'undefined') return;

    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const cssWidth = Math.max(1, Math.round(activePage.width * zoom));
    const cssHeight = Math.max(1, Math.round(activePage.height * zoom));
    const targetW = Math.max(1, Math.round(cssWidth * dpr));
    const targetH = Math.max(1, Math.round(cssHeight * dpr));

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    let offscreen = offscreenRef.current;
    if (!offscreen) {
      offscreen = window.document.createElement('canvas');
      offscreenRef.current = offscreen;
    }
    if (offscreen.width !== targetW || offscreen.height !== targetH) {
      offscreen.width = targetW;
      offscreen.height = targetH;
    }

    const offCtx = offscreen.getContext('2d');
    const visCtx = canvas.getContext('2d');
    if (!offCtx || !visCtx) return;

    const scale = zoom * dpr;
    const colors = getThemeColors();

    offCtx.setTransform(scale, 0, 0, scale, 0, 0);
    renderInkPageToCanvas(offCtx, activePage, {
      theme: resolvedTheme,
      ...colors,
    });

    visCtx.setTransform(1, 0, 0, 1, 0, 0);
    visCtx.clearRect(0, 0, targetW, targetH);
    visCtx.drawImage(offscreen, 0, 0);

    const live = activeStrokeRef.current;
    if (live) {
      visCtx.setTransform(scale, 0, 0, scale, 0, 0);
      drawInkStroke(visCtx, live, resolvedTheme, colors.inkCssColor);
    }
  }, [activePage, zoom, resolvedTheme, getThemeColors]);

  useEffect(() => {
    redrawCanvas();
  }, [redrawCanvas]);

  const scheduleRedraw = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const canvas = canvasRef.current;
      const offscreen = offscreenRef.current;
      if (!canvas || !offscreen) {
        redrawCanvas();
        return;
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const scale = zoom * dpr;
      const visCtx = canvas.getContext('2d');
      if (!visCtx) return;

      visCtx.setTransform(1, 0, 0, 1, 0, 0);
      visCtx.clearRect(0, 0, canvas.width, canvas.height);
      visCtx.drawImage(offscreen, 0, 0);

      const live = activeStrokeRef.current;
      if (live) {
        const colors = getThemeColors();
        visCtx.setTransform(scale, 0, 0, scale, 0, 0);
        drawInkStroke(visCtx, live, resolvedTheme, colors.inkCssColor);
      }
    });
  }, [zoom, resolvedTheme, getThemeColors, redrawCanvas]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
      if (typeof document !== 'undefined') {
        document.body.classList.remove('ink-pointer-active');
      }
      offscreenRef.current = null;
    };
  }, []);

  // Block iPadOS Safari native touch/stylus text selection, blue canvas highlight,
  // Scribble selection gestures, and callout menus on BOTH canvas and margin.
  useEffect(() => {
    const viewport = viewportRef.current;
    const canvas = canvasRef.current;
    if (!viewport) return;

    const preventNativeTouchSelection = (ev: Event) => {
      ev.preventDefault();
    };

    const targets: HTMLElement[] = canvas ? [viewport, canvas] : [viewport];
    for (const el of targets) {
      el.addEventListener('touchstart', preventNativeTouchSelection, {
        passive: false,
      });
      el.addEventListener('touchmove', preventNativeTouchSelection, {
        passive: false,
      });
      el.addEventListener('gesturestart', preventNativeTouchSelection, {
        passive: false,
      });
      el.addEventListener('gesturechange', preventNativeTouchSelection, {
        passive: false,
      });
      el.addEventListener('selectstart', preventNativeTouchSelection);
      el.addEventListener('contextmenu', preventNativeTouchSelection);
    }

    return () => {
      for (const el of targets) {
        el.removeEventListener('touchstart', preventNativeTouchSelection);
        el.removeEventListener('touchmove', preventNativeTouchSelection);
        el.removeEventListener('gesturestart', preventNativeTouchSelection);
        el.removeEventListener('gesturechange', preventNativeTouchSelection);
        el.removeEventListener('selectstart', preventNativeTouchSelection);
        el.removeEventListener('contextmenu', preventNativeTouchSelection);
      }
    };
  }, []);

  const pushUndoSnapshot = useCallback((snapshot: InkDocument) => {
    const nextUndo = [...undoStackRef.current.slice(-(MAX_UNDO_STEPS - 1)), snapshot];
    undoStackRef.current = nextUndo;
    redoStackRef.current = [];
    setUndoStack(nextUndo);
    setRedoStack([]);
  }, []);

  const commitDocumentChange = useCallback(
    (nextDoc: InkDocument, pushUndo = true) => {
      if (pushUndo) {
        pushUndoSnapshot(docRef.current);
      }
      docRef.current = nextDoc;
      onChange(nextDoc);
    },
    [onChange, pushUndoSnapshot],
  );

  const handleUndo = useCallback(() => {
    const prevUndo = undoStackRef.current;
    if (prevUndo.length === 0) return;
    const target = prevUndo[prevUndo.length - 1];
    const nextUndo = prevUndo.slice(0, -1);
    const nextRedo = [...redoStackRef.current.slice(-(MAX_UNDO_STEPS - 1)), docRef.current];
    undoStackRef.current = nextUndo;
    redoStackRef.current = nextRedo;
    docRef.current = target;
    setUndoStack(nextUndo);
    setRedoStack(nextRedo);
    onChange(target);
  }, [onChange]);

  const handleRedo = useCallback(() => {
    const prevRedo = redoStackRef.current;
    if (prevRedo.length === 0) return;
    const target = prevRedo[prevRedo.length - 1];
    const nextRedo = prevRedo.slice(0, -1);
    const nextUndo = [...undoStackRef.current.slice(-(MAX_UNDO_STEPS - 1)), docRef.current];
    redoStackRef.current = nextRedo;
    undoStackRef.current = nextUndo;
    docRef.current = target;
    setRedoStack(nextRedo);
    setUndoStack(nextUndo);
    onChange(target);
  }, [onChange]);

  const mapClientToPagePoint = (
    clientX: number,
    clientY: number,
    pointerType: string,
    pressure: number,
  ): InkPoint => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return { x: 0, y: 0, p: 0.5 };
    }
    const rect = canvas.getBoundingClientRect();
    const x =
      rect.width > 0 ? ((clientX - rect.left) / rect.width) * activePage.width : 0;
    const y =
      rect.height > 0
        ? ((clientY - rect.top) / rect.height) * activePage.height
        : 0;
    const p = pointerType === 'pen' && pressure > 0 ? pressure : 0.5;
    return {
      x: Math.min(activePage.width, Math.max(0, x)),
      y: Math.min(activePage.height, Math.max(0, y)),
      p: Math.min(1, Math.max(0.05, p)),
    };
  };

  const handleTouchNavigationDown = (ev: ReactPointerEvent<HTMLElement>) => {
    ev.preventDefault();
    if (activePointerIdRef.current !== null || isLikelyPalmTouch(ev)) {
      return;
    }
    try {
      ev.currentTarget.setPointerCapture(ev.pointerId);
    } catch {
      // Ignore synthetic/unsupported pointer capture
    }
    touchPointsRef.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (touchPointsRef.current.size === 2) {
      const pts = Array.from(touchPointsRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchBaseRef.current = { dist: Math.max(1, dist), zoom };
    }
  };

  const handleTouchNavigationMove = (ev: ReactPointerEvent<HTMLElement>) => {
    if (activePointerIdRef.current !== null || isLikelyPalmTouch(ev)) {
      touchPointsRef.current.delete(ev.pointerId);
      pinchBaseRef.current = null;
      return;
    }
    const prev = touchPointsRef.current.get(ev.pointerId);
    if (!prev) return;
    const curr = { x: ev.clientX, y: ev.clientY };
    touchPointsRef.current.set(ev.pointerId, curr);

    const viewport = viewportRef.current;
    if (touchPointsRef.current.size === 1 && viewport) {
      viewport.scrollLeft -= curr.x - prev.x;
      viewport.scrollTop -= curr.y - prev.y;
    } else if (touchPointsRef.current.size === 2 && pinchBaseRef.current) {
      const pts = Array.from(touchPointsRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const nextZoom = Math.min(
        3,
        Math.max(0.25, pinchBaseRef.current.zoom * (dist / pinchBaseRef.current.dist)),
      );
      setAutoFit(false);
      setZoom(Math.round(nextZoom * 100) / 100);
    }
  };

  const handleTouchNavigationUp = (ev: ReactPointerEvent<HTMLElement>) => {
    try {
      if (ev.currentTarget.hasPointerCapture(ev.pointerId)) {
        ev.currentTarget.releasePointerCapture(ev.pointerId);
      }
    } catch {
      // Ignore release errors
    }
    touchPointsRef.current.delete(ev.pointerId);
    if (touchPointsRef.current.size < 2) {
      pinchBaseRef.current = null;
    }
  };

  const handleViewportPointerDown = (ev: ReactPointerEvent<HTMLDivElement>) => {
    if (ev.pointerType !== 'touch') return;
    if (stylusOnly || ev.target !== canvasRef.current) {
      handleTouchNavigationDown(ev);
    }
  };

  const handleViewportPointerMove = (ev: ReactPointerEvent<HTMLDivElement>) => {
    if (ev.pointerType !== 'touch') return;
    if (touchPointsRef.current.has(ev.pointerId)) {
      handleTouchNavigationMove(ev);
    }
  };

  const handleViewportPointerUp = (ev: ReactPointerEvent<HTMLDivElement>) => {
    if (ev.pointerType !== 'touch') return;
    if (touchPointsRef.current.has(ev.pointerId)) {
      handleTouchNavigationUp(ev);
    }
  };

  const handlePointerDown = (ev: ReactPointerEvent<HTMLCanvasElement>) => {
    if (ev.pointerType === 'pen') {
      // Immediately cancel any palm pan/pinch when stylus contacts the page
      touchPointsRef.current.clear();
      pinchBaseRef.current = null;
      if (!stylusDetected) setStylusDetected(true);
      if (!stylusAutoEnabledRef.current) {
        stylusAutoEnabledRef.current = true;
        setStylusOnly(true);
        // Cancel any in-progress touch stroke before switching to pen
        if (activePointerIdRef.current !== null && activePointerIdRef.current !== ev.pointerId) {
          activePointerIdRef.current = null;
          activeStrokeRef.current = null;
          eraserSnapshotRef.current = null;
          eraserDirtyRef.current = false;
        }
      }
    }

    if (ev.pointerType === 'touch' && (stylusOnly || isLikelyPalmTouch(ev))) {
      return;
    }

    if (ev.pointerType === 'mouse' && ev.button !== 0) {
      return;
    }

    ev.preventDefault();
    ev.stopPropagation();
    if (typeof window !== 'undefined') {
      window.getSelection()?.removeAllRanges();
    }
    if (typeof document !== 'undefined') {
      document.body.classList.add('ink-pointer-active');
    }
    try {
      ev.currentTarget.setPointerCapture(ev.pointerId);
    } catch {
      // Ignore synthetic/unsupported pointer capture
    }

    activePointerIdRef.current = ev.pointerId;
    const pt = mapClientToPagePoint(
      ev.clientX,
      ev.clientY,
      ev.pointerType,
      ev.pressure,
    );

    if (tool === 'eraser') {
      eraserSnapshotRef.current = docRef.current;
      eraserDirtyRef.current = false;
      const erased = eraseStrokesAtPoint(
        docRef.current.pages[activePageIndex]?.strokes ?? [],
        pt.x,
        pt.y,
        ERASER_RADIUS / Math.max(0.5, zoom),
      );
      if (erased.removedCount > 0) {
        eraserDirtyRef.current = true;
        const nextPages = docRef.current.pages.map((p, idx) =>
          idx === activePageIndex ? { ...p, strokes: erased.strokes } : p,
        );
        const nextDoc = { ...docRef.current, pages: nextPages };
        docRef.current = nextDoc;
        onChange(nextDoc);
      }
      return;
    }

    const stroke: InkStroke = {
      id: createInkId('s'),
      tool: tool === 'highlighter' ? 'highlighter' : 'pen',
      color,
      size: tool === 'highlighter' ? HIGHLIGHTER_WIDTH : penSize,
      opacity: tool === 'highlighter' ? HIGHLIGHTER_OPACITY : 1,
      points: [pt],
    };
    activeStrokeRef.current = stroke;
    scheduleRedraw();
  };

  const handlePointerMove = (ev: ReactPointerEvent<HTMLCanvasElement>) => {
    if (stylusOnly && ev.pointerType === 'touch') {
      return;
    }

    if (activePointerIdRef.current !== ev.pointerId) return;

    const native = ev.nativeEvent;
    const coalesced =
      typeof native.getCoalescedEvents === 'function'
        ? native.getCoalescedEvents()
        : [native];
    const events = coalesced.length > 0 ? coalesced : [native];

    if (tool === 'eraser') {
      let currentStrokes = docRef.current.pages[activePageIndex]?.strokes ?? [];
      let anyRemoved = false;
      for (const sample of events) {
        const pt = mapClientToPagePoint(
          sample.clientX,
          sample.clientY,
          sample.pointerType || ev.pointerType,
          sample.pressure,
        );
        const erased = eraseStrokesAtPoint(
          currentStrokes,
          pt.x,
          pt.y,
          ERASER_RADIUS / Math.max(0.5, zoom),
        );
        if (erased.removedCount > 0) {
          currentStrokes = erased.strokes;
          anyRemoved = true;
        }
      }
      if (anyRemoved) {
        eraserDirtyRef.current = true;
        const nextPages = docRef.current.pages.map((p, idx) =>
          idx === activePageIndex ? { ...p, strokes: currentStrokes } : p,
        );
        const nextDoc = { ...docRef.current, pages: nextPages };
        docRef.current = nextDoc;
        onChange(nextDoc);
      }
      return;
    }

    const stroke = activeStrokeRef.current;
    if (!stroke) return;

    for (const sample of events) {
      const pt = mapClientToPagePoint(
        sample.clientX,
        sample.clientY,
        sample.pointerType || ev.pointerType,
        sample.pressure,
      );
      const last = stroke.points[stroke.points.length - 1];
      if (
        !last ||
        Math.hypot(pt.x - last.x, pt.y - last.y) >= 1.2 ||
        Math.abs(pt.p - last.p) >= 0.15
      ) {
        stroke.points.push(pt);
      }
    }
    scheduleRedraw();
  };

  const finishStroke = (ev: ReactPointerEvent<HTMLCanvasElement>) => {
    if (stylusOnly && ev.pointerType === 'touch') {
      return;
    }

    if (activePointerIdRef.current !== ev.pointerId) return;
    activePointerIdRef.current = null;
    if (typeof document !== 'undefined') {
      document.body.classList.remove('ink-pointer-active');
    }
    try {
      if (ev.currentTarget.hasPointerCapture(ev.pointerId)) {
        ev.currentTarget.releasePointerCapture(ev.pointerId);
      }
    } catch {
      // Ignore release errors
    }

    if (tool === 'eraser') {
      if (eraserDirtyRef.current && eraserSnapshotRef.current) {
        pushUndoSnapshot(eraserSnapshotRef.current);
      }
      eraserSnapshotRef.current = null;
      eraserDirtyRef.current = false;
      return;
    }

    const stroke = activeStrokeRef.current;
    activeStrokeRef.current = null;
    if (!stroke || stroke.points.length === 0) return;

    const finalStroke: InkStroke = {
      ...stroke,
      points: simplifyStrokePoints(stroke.points, 1.4),
    };
    const nextPages = docRef.current.pages.map((p, idx) =>
      idx === activePageIndex
        ? { ...p, strokes: [...p.strokes, finalStroke] }
        : p,
    );
    commitDocumentChange({ ...docRef.current, pages: nextPages }, true);
  };

  const handlePaperChange = (nextPaper: InkPaperStyle) => {
    if (activePage.paper === nextPaper) return;
    const nextPages = inkDoc.pages.map((p, idx) =>
      idx === activePageIndex ? { ...p, paper: nextPaper } : p,
    );
    commitDocumentChange({ ...inkDoc, pages: nextPages }, true);
  };

  const handleClearPage = () => {
    if (activePage.strokes.length === 0) return;
    const nextPages = inkDoc.pages.map((p, idx) =>
      idx === activePageIndex ? { ...p, strokes: [] } : p,
    );
    commitDocumentChange({ ...inkDoc, pages: nextPages }, true);
  };

  const handleAddPage = () => {
    commitDocumentChange(addInkPage(inkDoc, activePage.paper), true);
  };

  const handleDeletePage = () => {
    commitDocumentChange(deleteInkPage(inkDoc, activePageIndex), true);
  };

  const handleSelectPage = (index: number) => {
    const clamped = Math.min(inkDoc.pages.length - 1, Math.max(0, index));
    if (clamped === activePageIndex) return;
    onChange({ ...inkDoc, activePageIndex: clamped });
  };

  const handleZoomStep = (delta: number) => {
    setAutoFit(false);
    setZoom((prev) => {
      const next = Math.min(3, Math.max(0.35, Math.round((prev + delta) * 100) / 100));
      return next;
    });
  };

  const handleZoomReset = () => {
    setAutoFit(false);
    setZoom(1);
  };

  const handleZoomFit = () => {
    setAutoFit(true);
    const viewport = viewportRef.current;
    if (viewport) {
      const rect = viewport.getBoundingClientRect();
      setZoom(computeFitZoom(rect.width, rect.height));
    }
  };

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const mod = ev.metaKey || ev.ctrlKey;
      if (!mod) return;
      const key = ev.key.toLowerCase();
      if (key === 'z' && !ev.shiftKey) {
        ev.preventDefault();
        handleUndo();
      } else if (key === 'y' || (key === 'z' && ev.shiftKey)) {
        ev.preventDefault();
        handleRedo();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  const cssWidth = Math.round(activePage.width * zoom);
  const cssHeight = Math.round(activePage.height * zoom);

  const toolbarNode = (
    <div className="ink-toolbar" role="toolbar" aria-label="Drawing tools">
        <div className="ink-tool-group" role="group" aria-label="Tool">
          <button
            type="button"
            className={`btn btn-xs ${tool === 'pen' ? 'btn-primary' : 'btn-ghost'}`}
            aria-pressed={tool === 'pen'}
            onClick={() => setTool('pen')}
          >
            Pen
          </button>
          <button
            type="button"
            className={`btn btn-xs ${tool === 'highlighter' ? 'btn-primary' : 'btn-ghost'}`}
            aria-pressed={tool === 'highlighter'}
            onClick={() => setTool('highlighter')}
          >
            Highlight
          </button>
          <button
            type="button"
            className={`btn btn-xs ${tool === 'eraser' ? 'btn-primary' : 'btn-ghost'}`}
            aria-pressed={tool === 'eraser'}
            onClick={() => setTool('eraser')}
          >
            Eraser
          </button>
        </div>

        <div
          className={`ink-tool-group ink-tool-group-collapsible${tool === 'pen' ? '' : ' is-hidden'}`}
          role="group"
          aria-label="Stroke size"
        >
            {PEN_WIDTHS.map((w) => (
              <button
                key={w}
                type="button"
                className={`ink-size-btn${penSize === w ? ' is-active' : ''}`}
                aria-label={`Pen width ${w}px`}
                aria-pressed={penSize === w}
                onClick={() => setPenSize(w)}
              >
                <span
                  className="ink-size-dot"
                  style={{ width: `${w + 3}px`, height: `${w + 3}px` }}
                />
              </button>
            ))}
        </div>

        <div
          className={`ink-tool-group ink-tool-group-collapsible${tool !== 'eraser' ? '' : ' is-hidden'}`}
          role="group"
          aria-label="Ink color"
        >
            {INK_COLOR_SWATCHES.map((swatch) => (
              <button
                key={swatch.value}
                type="button"
                className={`ink-swatch-btn${color === swatch.value ? ' is-active' : ''}`}
                title={swatch.label}
                aria-label={swatch.label}
                aria-pressed={color === swatch.value}
                onClick={() => setColor(swatch.value)}
              >
                <span
                  className="ink-swatch-dot"
                  style={{
                    backgroundColor:
                      swatch.value === 'ink' ? 'var(--text)' : swatch.value,
                  }}
                />
              </button>
            ))}
        </div>

        <div className="ink-tool-group">
          <select
            className="input ink-paper-select"
            aria-label="Paper style"
            value={activePage.paper}
            onChange={(e) => handlePaperChange(e.target.value as InkPaperStyle)}
          >
            {PAPER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="ink-tool-group">
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            disabled={undoStack.length === 0}
            title="Undo (Ctrl+Z)"
            onClick={handleUndo}
          >
            Undo
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            disabled={redoStack.length === 0}
            title="Redo (Ctrl+Y)"
            onClick={handleRedo}
          >
            Redo
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            disabled={activePage.strokes.length === 0}
            onClick={handleClearPage}
          >
            Clear
          </button>
        </div>

        <div className="ink-tool-group" role="group" aria-label="Zoom">
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            aria-label="Zoom out"
            onClick={() => handleZoomStep(-0.15)}
          >
            −
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-xs mono-num"
            title="Reset to 100%"
            onClick={handleZoomReset}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            aria-label="Zoom in"
            onClick={() => handleZoomStep(0.15)}
          >
            +
          </button>
          <button
            type="button"
            className={`btn btn-xs ${autoFit ? 'btn-secondary' : 'btn-ghost'}`}
            onClick={handleZoomFit}
          >
            Fit
          </button>
        </div>

        <div className="ink-tool-group">
          <button
            type="button"
            className={`btn btn-xs ${stylusOnly ? 'btn-primary' : 'btn-ghost'}`}
            aria-pressed={stylusOnly}
            title="Ignore finger touches for drawing so palm rests & touch pans/zooms"
            onClick={() => {
              stylusAutoEnabledRef.current = true;
              setStylusOnly((prev) => !prev);
            }}
          >
            {stylusDetected ? 'Stylus Only ✓' : 'Stylus Only'}
          </button>
        </div>

        {extraActions && <div className="ink-extra-actions">{extraActions}</div>}
    </div>
  );

  return (
    <div className={`ink-canvas-shell${compact ? ' is-compact' : ''}`}>
      {toolbarPortal
        ? toolbarPortalTarget
          ? createPortal(toolbarNode, toolbarPortalTarget)
          : null
        : toolbarNode}

      <div
        ref={viewportRef}
        className="ink-viewport"
        data-no-swipe="true"
        onPointerDown={handleViewportPointerDown}
        onPointerMove={handleViewportPointerMove}
        onPointerUp={handleViewportPointerUp}
        onPointerCancel={handleViewportPointerUp}
        onDragStart={(e) => e.preventDefault()}
      >
        <div
          className="ink-page-stage"
          style={{ width: `${cssWidth}px`, height: `${cssHeight}px` }}
        >
          <canvas
            ref={canvasRef}
            className="ink-canvas"
            style={{ width: `${cssWidth}px`, height: `${cssHeight}px` }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishStroke}
            onPointerCancel={finishStroke}
          />
        </div>
      </div>

      {multiPage && (
        <div className="ink-page-bar">
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            disabled={activePageIndex === 0}
            onClick={() => handleSelectPage(activePageIndex - 1)}
          >
            Prev
          </button>
          <span className="ink-page-indicator mono-num">
            Page {activePageIndex + 1} / {inkDoc.pages.length}
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            disabled={activePageIndex >= inkDoc.pages.length - 1}
            onClick={() => handleSelectPage(activePageIndex + 1)}
          >
            Next
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-xs"
            onClick={handleAddPage}
          >
            + Page
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            title={
              inkDoc.pages.length <= 1
                ? 'Clear page strokes'
                : 'Delete current page'
            }
            onClick={handleDeletePage}
          >
            {inkDoc.pages.length <= 1 ? 'Reset Page' : 'Delete Page'}
          </button>
        </div>
      )}
    </div>
  );
}
