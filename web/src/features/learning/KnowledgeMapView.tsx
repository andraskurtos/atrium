import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
} from 'd3-force';
import { attachClosedByFallback } from '../../shared/lib/dialogDismiss';
import {
  buildLearnScopeFromConcept,
  computeConceptNodeRadius,
  filterGraphSnapshot,
  findNodeAtCanvasPoint,
  getConceptMasteryBand,
  type GraphNode,
  type MasteryBand,
} from './knowledgeGraphHelpers';
import {
  createKnowledgeConcept,
  createKnowledgeEdge,
  deleteKnowledgeConcept,
  deleteKnowledgeEdge,
  getKnowledgeConcept,
  getKnowledgeGraph,
  getKnowledgeGraphSettings,
  listKnowledgeTombstones,
  mergeKnowledgeConcepts,
  restoreKnowledgeTombstone,
  syncNotesToKnowledgeGraph,
  updateKnowledgeConcept,
  updateKnowledgeGraphSettings,
} from './knowledgeGraphClient';
import type {
  KnowledgeConceptDetail,
  KnowledgeConceptSummary,
  KnowledgeConceptTombstone,
  KnowledgeEdge,
  KnowledgeGraphSettings,
  KnowledgeGraphSnapshot,
  KnowledgeRelationType,
  LearnScope,
  ThemePreference,
} from '../../types/atrium';
import { CloseIcon, GraduationCapIcon, PlusIcon } from '../../shared/components/Icons';
import { SegmentedToggle } from '../../shared/components/SegmentedToggle';

const MASTERY_BANDS: MasteryBand[] = ['mastered', 'learning', 'due', 'unassessed'];

const RELATION_OPTIONS: KnowledgeRelationType[] = [
  'prerequisite',
  'builds_on',
  'contrasts_with',
  'analogy_to',
  'part_of',
  'related',
];

interface KnowledgeMapViewProps {
  theme: ThemePreference;
  initialConceptId?: string | null;
  onConsumeInitialConceptId?: () => void;
  onStartLearn?: (scope: LearnScope, title?: string, autoPrompt?: string) => void;
  onOpenNote: (noteId: string) => void;
  onOpenCourse?: (courseId: string) => void;
  onOpenCurriculum?: (curriculumId: string) => void;
  onOpenLearnSession?: (sessionId: string) => void;
}

interface SimNode {
  id: string;
  x: number;
  y: number;
  fx: number | null;
  fy: number | null;
}

interface Camera {
  x: number;
  y: number;
  k: number;
}

const RELATION_LABELS: Record<string, string> = {
  prerequisite: 'Prerequisite',
  builds_on: 'Builds on',
  contrasts_with: 'Contrasts with',
  analogy_to: 'Analogy to',
  part_of: 'Part of',
  related: 'Related',
};

export function KnowledgeMapView({
  theme,
  initialConceptId,
  onConsumeInitialConceptId,
  onStartLearn,
  onOpenNote,
  onOpenCourse,
  onOpenCurriculum,
  onOpenLearnSession,
}: KnowledgeMapViewProps) {
  const [snapshot, setSnapshot] = useState<KnowledgeGraphSnapshot | null>(null);
  const [settings, setSettings] = useState<KnowledgeGraphSettings | null>(null);
  const [tombstones, setTombstones] = useState<KnowledgeConceptTombstone[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [domain, setDomain] = useState('');
  const [masteryBand, setMasteryBand] = useState<MasteryBand | ''>('');
  const [viewMode, setViewMode] = useState<'map' | 'list'>('map');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<KnowledgeConceptDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [showAddModal, setShowAddModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [zoom, setZoom] = useState(1);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });

  const cameraRef = useRef<Camera>({ x: 0, y: 0, k: 1 });
  const positionsRef = useRef<Map<string, { x: number; y: number; fx: number | null; fy: number | null }>>(
    new Map(),
  );
  const hoverIdRef = useRef<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const themeColorsRef = useRef<Record<string, string>>({});
  const renderRef = useRef<(() => void) | null>(null);
  const fitCameraRef = useRef<((updateZoomState?: boolean) => void) | null>(null);
  const autoFitRef = useRef(true);
  const pointerStateRef = useRef<
    | { kind: 'idle' }
    | { kind: 'panning'; startX: number; startY: number; camX: number; camY: number }
    | { kind: 'dragging'; nodeId: string }
  >({ kind: 'idle' });
  const movedRef = useRef(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [snap, st, tombstonesList] = await Promise.all([
        getKnowledgeGraph(),
        getKnowledgeGraphSettings(),
        listKnowledgeTombstones(),
      ]);
      setSnapshot(snap);
      setSettings(st);
      setTombstones(tombstonesList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Knowledge Map.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const colors = getComputedStyle(document.documentElement);
    themeColorsRef.current = {
      text: colors.getPropertyValue('--text').trim() || '#1a1a1a',
      textMuted: colors.getPropertyValue('--text-muted').trim() || '#6b7280',
      border: colors.getPropertyValue('--border').trim() || '#d1d5db',
      accent: colors.getPropertyValue('--accent').trim() || '#2563eb',
      ok: colors.getPropertyValue('--ok').trim() || '#16a34a',
      warn: colors.getPropertyValue('--warn').trim() || '#d97706',
      danger: colors.getPropertyValue('--danger').trim() || '#dc2626',
      surface: colors.getPropertyValue('--surface').trim() || '#ffffff',
    };
    renderRef.current?.();
  }, [theme]);

  const filtered = useMemo(() => {
    if (!snapshot) return { nodes: [], edges: [] };
    return filterGraphSnapshot(snapshot, {
      query: query || undefined,
      domain: domain || undefined,
      masteryBand: masteryBand || undefined,
    });
  }, [snapshot, query, domain, masteryBand]);

  const nodeById = useMemo(() => {
    const map = new Map<string, KnowledgeConceptSummary>();
    for (const n of snapshot?.nodes ?? []) map.set(n.id, n);
    return map;
  }, [snapshot]);

  // ResizeObserver: HiDPI canvas sizing.
  // Re-run when the graph surface mounts: the first render is a loading/error
  // placeholder, so `containerRef.current` is null until the snapshot arrives.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver(() => {
      setCanvasSize({ width: container.clientWidth, height: container.clientHeight });
    });
    observer.observe(container);
    setCanvasSize({ width: container.clientWidth, height: container.clientHeight });
    return () => observer.disconnect();
  }, [loading, snapshot]);

  // d3-force simulation + canvas rendering.
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container || viewMode !== 'map') return;
    if (canvasSize.width <= 0 || canvasSize.height <= 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.floor(canvasSize.width * dpr));
    canvas.height = Math.max(1, Math.floor(canvasSize.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const { nodes, edges } = filtered;
    const degree = new Map<string, number>();
    const exposure = new Map<string, number>();
    for (const n of nodes) {
      degree.set(n.id, n.degree);
      exposure.set(n.id, n.exposureCount);
    }

    const centerX = canvasSize.width / 2;
    const centerY = canvasSize.height / 2;

    const simNodes: SimNode[] = nodes.map((n) => {
      const prev = positionsRef.current.get(n.id);
      return {
        id: n.id,
        x: prev?.x ?? centerX + (Math.random() - 0.5) * 80,
        y: prev?.y ?? centerY + (Math.random() - 0.5) * 80,
        fx: prev?.fx ?? null,
        fy: prev?.fy ?? null,
      };
    });

    const simEdges = edges.map((e) => ({ source: e.sourceConceptId, target: e.targetConceptId }));

    const sim = forceSimulation<SimNode>(simNodes)
      .force(
        'link',
        forceLink<SimNode, { source: string; target: string }>(simEdges)
          .id((d) => d.id)
          .distance(90)
          .strength(0.5),
      )
      .force('charge', forceManyBody<SimNode>().strength(-140))
      .force('center', forceCenter<SimNode>(centerX, centerY))
      .force(
        'collide',
        forceCollide<SimNode>().radius(
          (d) => computeConceptNodeRadius(degree.get(d.id) ?? 0, exposure.get(d.id) ?? 0) + 6,
        ),
      );

    const fitCamera = (updateZoomState = true) => {
      if (simNodes.length === 0) return;
      let minX = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      for (const n of simNodes) {
        const r = computeConceptNodeRadius(degree.get(n.id) ?? 0, exposure.get(n.id) ?? 0) + 24;
        minX = Math.min(minX, n.x - r);
        maxX = Math.max(maxX, n.x + r);
        minY = Math.min(minY, n.y - r);
        maxY = Math.max(maxY, n.y + r);
      }
      const pad = 32;
      const width = Math.max(1, maxX - minX + pad * 2);
      const height = Math.max(1, maxY - minY + pad * 2);
      const k = Math.min(1.5, Math.max(0.08, Math.min(canvasSize.width / width, canvasSize.height / height)));
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      cameraRef.current = {
        x: canvasSize.width / 2 - cx * k,
        y: canvasSize.height / 2 - cy * k,
        k,
      };
      if (updateZoomState) setZoom(k);
    };
    fitCameraRef.current = fitCamera;
    autoFitRef.current = true;

    const drawArrowhead = (
      fromX: number,
      fromY: number,
      toX: number,
      toY: number,
      color: string,
    ) => {
      const angle = Math.atan2(toY - fromY, toX - fromX);
      const size = 7;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(toX, toY);
      ctx.lineTo(toX - size * Math.cos(angle - Math.PI / 6), toY - size * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(toX - size * Math.cos(angle + Math.PI / 6), toY - size * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
    };

    const render = () => {
      const colors = themeColorsRef.current;
      const cam = cameraRef.current;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr * cam.k, 0, 0, dpr * cam.k, dpr * cam.x, dpr * cam.y);

      // Edge layers.
      const drawnEdges: Array<{ e: KnowledgeEdge; x1: number; y1: number; x2: number; y2: number }> = [];
      for (const e of edges) {
        const s = simNodes.find((n) => n.id === e.sourceConceptId);
        const t = simNodes.find((n) => n.id === e.targetConceptId);
        if (!s || !t) continue;
        drawnEdges.push({ e, x1: s.x, y1: s.y, x2: t.x, y2: t.y });
      }

      const hoverId = hoverIdRef.current;
      const selId = selectedIdRef.current;

      for (const d of drawnEdges) {
        const dimmed =
          (hoverId && hoverId !== d.e.sourceConceptId && hoverId !== d.e.targetConceptId) ||
          (selId && selId !== d.e.sourceConceptId && selId !== d.e.targetConceptId);
        const base = d.e.relationType === 'analogy_to' ? colors.accent : colors.border;
        ctx.strokeStyle = base;
        ctx.globalAlpha = dimmed ? 0.18 : 0.75;
        ctx.lineWidth = 1.5;
        if (d.e.relationType === 'analogy_to') ctx.setLineDash([4, 4]);
        else ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(d.x1, d.y1);
        ctx.lineTo(d.x2, d.y2);
        ctx.stroke();
        ctx.setLineDash([]);

        const isDirected =
          d.e.relationType === 'prerequisite' || d.e.relationType === 'builds_on';
        if (isDirected) {
          // Trim the line to the target node radius for the arrowhead.
          const t = simNodes.find((n) => n.id === d.e.targetConceptId);
          if (t) {
            const r = computeConceptNodeRadius(degree.get(t.id) ?? 0, exposure.get(t.id) ?? 0);
            const dx = t.x - d.x1;
            const dy = t.y - d.y1;
            const dist = Math.sqrt(dx * dx + dy * dy) || 1;
            const tx = t.x - (dx / dist) * r;
            const ty = t.y - (dy / dist) * r;
            drawArrowhead(d.x1, d.y1, tx, ty, base);
          }
        }
      }
      ctx.globalAlpha = 1;

      // Nodes.
      for (const n of simNodes) {
        const summary = nodeById.get(n.id);
        if (!summary) continue;
        const r = computeConceptNodeRadius(summary.degree, summary.exposureCount);
        const band = getConceptMasteryBand(summary);
        const dimmed =
          (hoverId && hoverId !== n.id && !edges.some((e) => (e.sourceConceptId === hoverId && e.targetConceptId === n.id) || (e.targetConceptId === hoverId && e.sourceConceptId === n.id))) ||
          false;
        const fill =
          band === 'mastered' ? colors.ok :
          band === 'learning' ? colors.warn :
          band === 'due' ? colors.danger :
          colors.textMuted;

        ctx.globalAlpha = dimmed ? 0.25 : 1;
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
        ctx.fill();

        if (band === 'due') {
          ctx.strokeStyle = colors.danger;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(n.x, n.y, r + 2, 0, Math.PI * 2);
          ctx.stroke();
        }

        if (selId === n.id) {
          ctx.strokeStyle = colors.accent;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(n.x, n.y, r + 4, 0, Math.PI * 2);
          ctx.stroke();
        }

        ctx.globalAlpha = 1;
        ctx.fillStyle = colors.text;
        ctx.font = '11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const label = summary.canonicalName;
        const maxWidth = r * 2 + 40;
        const measured = ctx.measureText(label).width;
        const shown = measured > maxWidth ? `${label.slice(0, Math.floor((label.length * maxWidth) / measured))}…` : label;
        ctx.fillText(shown, n.x, n.y + r + 9);
      }

      // Persist positions.
      const next = new Map<string, { x: number; y: number; fx: number | null; fy: number | null }>();
      for (const n of simNodes) next.set(n.id, { x: n.x, y: n.y, fx: n.fx, fy: n.fy });
      positionsRef.current = next;
    };

    renderRef.current = render;
    const handleTick = () => {
      if (autoFitRef.current) fitCamera(false);
      render();
    };
    sim.on('tick', handleTick);
    sim.on('end', () => {
      if (autoFitRef.current) {
        fitCamera(true);
        render();
      }
    });
    fitCamera(true);
    render();

    const getSimNode = (id: string) => simNodes.find((n) => n.id === id);

    const screenToWorld = (sx: number, sy: number) => {
      const cam = cameraRef.current;
      return { x: (sx - cam.x) / cam.k, y: (sy - cam.y) / cam.k };
    };

    const onPointerDown = (ev: PointerEvent) => {
      autoFitRef.current = false;
      const rect = canvas.getBoundingClientRect();
      const sx = ev.clientX - rect.left;
      const sy = ev.clientY - rect.top;
      const w = screenToWorld(sx, sy);
      const graphNodes: GraphNode[] = simNodes.map((n) => {
        const s = nodeById.get(n.id);
        return { ...(s as KnowledgeConceptSummary), x: n.x, y: n.y };
      });
      const hit = findNodeAtCanvasPoint(graphNodes, w.x, w.y, 4);
      movedRef.current = false;
      if (hit) {
        pointerStateRef.current = { kind: 'dragging', nodeId: hit.id };
        const node = getSimNode(hit.id);
        if (node) {
          node.fx = node.x;
          node.fy = node.y;
        }
      } else {
        pointerStateRef.current = { kind: 'panning', startX: ev.clientX, startY: ev.clientY, camX: cameraRef.current.x, camY: cameraRef.current.y };
      }
      canvas.setPointerCapture(ev.pointerId);
    };

    const onPointerMove = (ev: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const sx = ev.clientX - rect.left;
      const sy = ev.clientY - rect.top;
      const state = pointerStateRef.current;
      if (state.kind === 'dragging') {
        movedRef.current = true;
        const node = getSimNode(state.nodeId);
        if (node) {
          const w = screenToWorld(sx, sy);
          node.fx = w.x;
          node.fy = w.y;
          sim.alphaTarget(0.2).restart();
        }
      } else if (state.kind === 'panning') {
        movedRef.current = true;
        cameraRef.current = {
          ...cameraRef.current,
          x: state.camX + (ev.clientX - state.startX),
          y: state.camY + (ev.clientY - state.startY),
        };
        render();
      } else {
        const w = screenToWorld(sx, sy);
        const graphNodes: GraphNode[] = simNodes.map((n) => {
          const s = nodeById.get(n.id);
          return { ...(s as KnowledgeConceptSummary), x: n.x, y: n.y };
        });
        const hit = findNodeAtCanvasPoint(graphNodes, w.x, w.y, 4);
        if (hit?.id !== hoverIdRef.current) {
          hoverIdRef.current = hit?.id ?? null;
          render();
          canvas.style.cursor = hit ? 'pointer' : 'grab';
        }
      }
    };

    const onPointerUp = (ev: PointerEvent) => {
      const state = pointerStateRef.current;
      if (state.kind === 'dragging') {
        const node = getSimNode(state.nodeId);
        if (node) {
          node.fx = null;
          node.fy = null;
        }
        if (!movedRef.current) {
          // Treat as a click → select.
          void selectConcept(state.nodeId);
        }
      }
      sim.alphaTarget(0);
      pointerStateRef.current = { kind: 'idle' };
      canvas.releasePointerCapture(ev.pointerId);
    };

    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      autoFitRef.current = false;
      const rect = canvas.getBoundingClientRect();
      const sx = ev.clientX - rect.left;
      const sy = ev.clientY - rect.top;
      const factor = ev.deltaY < 0 ? 1.1 : 1 / 1.1;
      const cam = cameraRef.current;
      const newK = Math.min(4, Math.max(0.2, cam.k * factor));
      const wx = (sx - cam.x) / cam.k;
      const wy = (sy - cam.y) / cam.k;
      cameraRef.current = { x: sx - wx * newK, y: sy - wy * newK, k: newK };
      setZoom(newK);
      render();
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      sim.stop();
      renderRef.current = null;
      fitCameraRef.current = null;
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Justification: selectConcept is a stable useCallback and does not affect force simulation lifecycle.
  }, [filtered, viewMode, canvasSize, nodeById]);

  const selectConcept = useCallback(async (id: string) => {
    setSelectedId(id);
    setDetailLoading(true);
    try {
      const d = await getKnowledgeConcept(id);
      setDetail(d);
    } catch {
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const handleInitialConcept = useCallback(async () => {
    if (!initialConceptId) return;
    const exists = nodeById.has(initialConceptId);
    if (exists) {
      const prev = positionsRef.current.get(initialConceptId);
      if (prev) {
        autoFitRef.current = false;
        cameraRef.current = { x: canvasSize.width / 2 - prev.x, y: canvasSize.height / 2 - prev.y, k: 1 };
      }
      void selectConcept(initialConceptId);
    }
    onConsumeInitialConceptId?.();
  }, [initialConceptId, nodeById, canvasSize, selectConcept, onConsumeInitialConceptId]);

  useEffect(() => {
    if (initialConceptId && snapshot) void handleInitialConcept();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Justification: consume initialConceptId once when snapshot loads without re-running on canvas resize.
  }, [initialConceptId, snapshot]);

  // Repaint a settled graph whenever the selection changes.
  useEffect(() => {
    renderRef.current?.();
  }, [selectedId]);

  const resetCamera = () => {
    autoFitRef.current = true;
    if (fitCameraRef.current) {
      fitCameraRef.current(true);
    } else {
      cameraRef.current = { x: 0, y: 0, k: 1 };
      setZoom(1);
    }
    renderRef.current?.();
  };

  const zoomBy = (factor: number) => {
    autoFitRef.current = false;
    const cam = cameraRef.current;
    const newK = Math.min(4, Math.max(0.2, cam.k * factor));
    const cx = canvasSize.width / 2;
    const cy = canvasSize.height / 2;
    const wx = (cx - cam.x) / cam.k;
    const wy = (cy - cam.y) / cam.k;
    cameraRef.current = { x: cx - wx * newK, y: cy - wy * newK, k: newK };
    setZoom(newK);
    renderRef.current?.();
  };

  const handleSourceClick = (link: { sourceKind: string; sourceId: string }) => {
    switch (link.sourceKind) {
      case 'note':
        onOpenNote(link.sourceId);
        break;
      case 'uni_course':
        onOpenCourse?.(link.sourceId);
        break;
      case 'learning_curriculum':
        onOpenCurriculum?.(link.sourceId);
        break;
      case 'learn_session':
        onOpenLearnSession?.(link.sourceId);
        break;
    }
  };

  const refreshAfterMutation = async () => {
    await loadAll();
    if (selectedId) void selectConcept(selectedId);
  };

  if (loading && !snapshot) {
    return <div className="kg-placeholder">Loading Knowledge Map…</div>;
  }

  if (error && !snapshot) {
    return (
      <div className="kg-placeholder" role="alert">
        <p>{error}</p>
        <button type="button" className="btn btn-secondary" onClick={() => void loadAll()}>
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="kg-root">
      <div className="kg-toolbar">
        <input
          type="search"
          className="input-control kg-search"
          placeholder="Search concepts…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search concepts"
        />
        <div className="kg-domain-chips">
          <button
            type="button"
            className={`kg-chip ${domain === '' ? 'kg-chip-active' : ''}`}
            onClick={() => setDomain('')}
          >
            All
          </button>
          {(snapshot?.domains ?? []).map((d) => (
            <button
              key={d}
              type="button"
              className={`kg-chip ${domain === d ? 'kg-chip-active' : ''}`}
              onClick={() => setDomain(domain === d ? '' : d)}
            >
              {d}
            </button>
          ))}
        </div>
        <select
          className="input-control kg-band-select"
          value={masteryBand}
          onChange={(e) => setMasteryBand(e.target.value as MasteryBand | '')}
          aria-label="Filter by mastery band"
        >
          <option value="">All mastery</option>
          {MASTERY_BANDS.map((b) => (
            <option key={b} value={b}>
              {b[0].toUpperCase() + b.slice(1)}
            </option>
          ))}
        </select>
        <SegmentedToggle
          value={viewMode}
          onChange={setViewMode}
          ariaLabel="View mode"
          groupRole="tablist"
          optionRole="tab"
          options={[
            { id: 'map', label: 'Map' },
            { id: 'list', label: 'List' },
          ]}
        />
        <button type="button" className="btn btn-secondary btn-xs" onClick={() => setShowAddModal(true)}>
          <PlusIcon />
          <span>Concept</span>
        </button>
        <button type="button" className="btn btn-ghost btn-xs" onClick={() => setShowSettingsModal(true)}>
          Sync &amp; Settings
        </button>
      </div>

      <div className="kg-body">
        <div className="kg-canvas-wrap" ref={containerRef} data-no-swipe="true">
          {viewMode === 'map' ? (
            <>
              <canvas ref={canvasRef} className="kg-canvas" />
              <div className="kg-zoom-controls">
                <button type="button" className="btn btn-ghost btn-icon" aria-label="Zoom in" onClick={() => zoomBy(1.2)}>
                  +
                </button>
                <button type="button" className="btn btn-ghost btn-icon" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.2)}>
                  −
                </button>
                <button type="button" className="btn btn-ghost btn-icon" aria-label="Reset view" onClick={resetCamera}>
                  ⟲
                </button>
              </div>
            </>
          ) : (
            <ul className="kg-list" role="list">
              {filtered.nodes.length === 0 && <li className="kg-empty">No concepts match your filters.</li>}
              {filtered.nodes.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    className="kg-list-item"
                    onClick={() => void selectConcept(n.id)}
                  >
                    <span className={`kg-dot kg-dot-${getConceptMasteryBand(n)}`} />
                    <span className="kg-list-name">{n.canonicalName}</span>
                    <span className="kg-list-domain">{n.domain}</span>
                    <span className="kg-list-mastery">{Math.round(n.effectiveMastery)}%</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {selectedId && (
          <aside className="kg-inspector" aria-label="Concept details">
            {detailLoading && <div className="kg-inspector-loading">Loading…</div>}
            {!detailLoading && detail && (
              <ConceptInspector
                key={detail.concept.id}
                detail={detail}
                allConcepts={snapshot?.nodes ?? []}
                onClose={() => setSelectedId(null)}
                onStartLearn={onStartLearn}
                onSelectConcept={selectConcept}
                onOpenSource={handleSourceClick}
                onMutate={refreshAfterMutation}
              />
            )}
          </aside>
        )}
      </div>

      <AddConceptModal
        open={showAddModal}
        onClose={() => setShowAddModal(false)}
        onCreate={async (input) => {
          const created = await createKnowledgeConcept(input);
          await refreshAfterMutation();
          void selectConcept(created.concept.id);
        }}
      />

      <SyncSettingsModal
        open={showSettingsModal}
        settings={settings}
        tombstones={tombstones}
        onClose={() => setShowSettingsModal(false)}
        onUpdateSettings={async (input) => {
          const st = await updateKnowledgeGraphSettings(input);
          setSettings(st);
        }}
        onSyncNotes={async (input) => {
          await syncNotesToKnowledgeGraph(input);
          await loadAll();
        }}
        onRestoreTombstone={async (id) => {
          await restoreKnowledgeTombstone(id);
          await loadAll();
        }}
      />

      <div className="kg-zoom-label" aria-live="polite">
        {Math.round(zoom * 100)}%
      </div>
    </div>
  );
}

function ConceptInspector({
  detail,
  allConcepts,
  onClose,
  onStartLearn,
  onSelectConcept,
  onOpenSource,
  onMutate,
}: {
  detail: KnowledgeConceptDetail;
  allConcepts: KnowledgeConceptSummary[];
  onClose: () => void;
  onStartLearn?: (scope: LearnScope, title?: string, autoPrompt?: string) => void;
  onSelectConcept: (id: string) => void;
  onOpenSource: (link: { sourceKind: string; sourceId: string }) => void;
  onMutate: () => Promise<void>;
}) {
  const concept = detail.concept;
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState(concept.canonicalName);
  const [editDomain, setEditDomain] = useState(concept.domain);
  const [editSummary, setEditSummary] = useState(concept.summary);
  const [editOverride, setEditOverride] = useState(concept.masteryOverride?.toString() ?? '');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Add-connection form state.
  const [showAddConn, setShowAddConn] = useState(false);
  const [connTarget, setConnTarget] = useState('');
  const [connType, setConnType] = useState<KnowledgeRelationType>('related');
  const [connRationale, setConnRationale] = useState('');

  const band = getConceptMasteryBand(concept);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const override = editOverride.trim() === '' ? null : Number(editOverride);
      if (override !== null && (!Number.isFinite(override) || override < 0 || override > 100)) {
        throw new Error('Mastery override must be 0–100.');
      }
      await updateKnowledgeConcept(concept.id, {
        canonicalName: editName.trim() || null,
        domain: editDomain.trim() || null,
        summary: editSummary.trim() || null,
        masteryOverride: override,
        clearMasteryOverride: override === null && concept.masteryOverride != null,
      });
      setEditing(false);
      await onMutate();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save concept.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    await deleteKnowledgeConcept(concept.id);
    setConfirmDelete(false);
    onClose();
    await onMutate();
  };

  const handleAddConn = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      if (!connTarget.trim()) throw new Error('Target concept is required.');
      await createKnowledgeEdge({
        sourceConceptId: concept.id,
        targetConceptId: connTarget.trim(),
        relationType: connType,
        rationale: connRationale.trim() || null,
      });
      setShowAddConn(false);
      setConnTarget('');
      setConnRationale('');
      await onMutate();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add connection.');
    }
  };

  const neighbors = useMemo(() => {
    const incoming = detail.incomingEdges.map((e) => ({
      edge: e,
      otherId: e.sourceConceptId,
      otherName: e.sourceName,
      direction: 'incoming' as const,
    }));
    const outgoing = detail.outgoingEdges.map((e) => ({
      edge: e,
      otherId: e.targetConceptId,
      otherName: e.targetName,
      direction: 'outgoing' as const,
    }));
    return [...incoming, ...outgoing];
  }, [detail]);

  return (
    <div className="kg-inspector-inner">
      <div className="kg-inspector-header">
        <div>
          <div className="kg-inspector-domain">{concept.domain}</div>
          <h3 className="kg-inspector-title">{concept.canonicalName}</h3>
        </div>
        <button type="button" className="btn btn-ghost btn-icon" aria-label="Close inspector" onClick={onClose}>
          <CloseIcon />
        </button>
      </div>

      <div className="kg-mastery-row">
        <div className={`kg-mastery-badge kg-band-${band}`}>
          {band[0].toUpperCase() + band.slice(1)}
        </div>
        <div className="kg-mastery-bar">
          <div className="kg-mastery-fill" style={{ width: `${Math.min(100, Math.max(0, concept.effectiveMastery))}%` }} />
        </div>
        <span className="kg-mastery-num">{Math.round(concept.effectiveMastery)}%</span>
      </div>

      {concept.masteryOverride != null && (
        <div className="kg-mastery-override">Override: {concept.masteryOverride}%</div>
      )}
      {concept.nextReviewAt && (
        <div className="kg-meta">Next review: {new Date(concept.nextReviewAt).toLocaleDateString()}</div>
      )}

      <p className="kg-summary">{concept.summary || 'No summary yet.'}</p>

      {onStartLearn && (
        <button
          type="button"
          className="btn btn-primary btn-xs kg-learn-btn"
          onClick={() => onStartLearn(buildLearnScopeFromConcept(detail), concept.canonicalName)}
        >
          <GraduationCapIcon width={13} height={13} />
          Learn / Review
        </button>
      )}

      {!editing ? (
        <button type="button" className="btn btn-ghost btn-xs" onClick={() => setEditing(true)}>
          Edit concept
        </button>
      ) : (
        <form className="kg-edit-form" onSubmit={handleSave}>
          <label className="field-group">
            <span className="field-label">Name</span>
            <input className="input-control" value={editName} onChange={(e) => setEditName(e.target.value)} />
          </label>
          <label className="field-group">
            <span className="field-label">Domain</span>
            <input className="input-control" value={editDomain} onChange={(e) => setEditDomain(e.target.value)} />
          </label>
          <label className="field-group">
            <span className="field-label">Summary</span>
            <textarea className="input-control" rows={3} value={editSummary} onChange={(e) => setEditSummary(e.target.value)} />
          </label>
          <label className="field-group">
            <span className="field-label">Mastery override (0–100, blank = clear)</span>
            <input className="input-control" type="number" min={0} max={100} value={editOverride} onChange={(e) => setEditOverride(e.target.value)} />
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="kg-edit-actions">
            <button type="button" className="btn btn-secondary btn-xs" onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-xs" disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      )}

      <div className="kg-section">
        <div className="kg-section-head">
          <h4 className="kg-section-title">Connections</h4>
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => setShowAddConn((v) => !v)}>
            <PlusIcon /> Add
          </button>
        </div>
        {showAddConn && (
          <form className="kg-add-conn" onSubmit={handleAddConn}>
            <select className="input-control" value={connTarget} onChange={(e) => setConnTarget(e.target.value)}>
              <option value="">Select a target concept…</option>
              {allConcepts
                .filter((c) => c.id !== concept.id)
                .sort((a, b) => a.canonicalName.localeCompare(b.canonicalName))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.canonicalName} ({c.domain})
                  </option>
                ))}
            </select>
            <select className="input-control" value={connType} onChange={(e) => setConnType(e.target.value as KnowledgeRelationType)}>
              {RELATION_OPTIONS.map((r) => (
                <option key={r} value={r}>{RELATION_LABELS[r]}</option>
              ))}
            </select>
            <input className="input-control" placeholder="Rationale (optional)" value={connRationale} onChange={(e) => setConnRationale(e.target.value)} />
            <button type="submit" className="btn btn-primary btn-xs">Save</button>
          </form>
        )}
        {neighbors.length === 0 && <div className="kg-meta">No connections yet.</div>}
        {neighbors.map(({ edge, otherId, otherName, direction }) => (
          <div key={edge.id} className="kg-conn-row">
            <button type="button" className="kg-conn-name" onClick={() => onSelectConcept(otherId)}>
              {direction === 'incoming' ? '← ' : '→ '}
              {otherName}
            </button>
            <span className="kg-conn-badge">{RELATION_LABELS[edge.relationType] ?? edge.relationType}</span>
            <button
              type="button"
              className="btn btn-ghost btn-icon kg-conn-delete"
              aria-label={`Remove connection to ${otherName}`}
              onClick={async () => {
                await deleteKnowledgeEdge(edge.id);
                await onMutate();
              }}
            >
              ×
            </button>
          </div>
        ))}
      </div>

      <div className="kg-section">
        <h4 className="kg-section-title">Sources</h4>
        {detail.sourceLinks.length === 0 && <div className="kg-meta">No source links.</div>}
        {detail.sourceLinks.map((s) => (
          <button key={s.id} type="button" className="kg-source-chip" onClick={() => onOpenSource({ sourceKind: s.sourceKind, sourceId: s.sourceId })}>
            {s.sourceLabel || s.sourceKind}
          </button>
        ))}
      </div>

      {!mergeOpen && (
        <button type="button" className="btn btn-ghost btn-xs" onClick={() => setMergeOpen(true)}>
          Merge duplicate…
        </button>
      )}
      {mergeOpen && (
        <MergeControl
          conceptId={concept.id}
          allConcepts={allConcepts}
          onMerged={async (targetId) => {
            setMergeOpen(false);
            onSelectConcept(targetId);
            await onMutate();
          }}
          onCancel={() => setMergeOpen(false)}
        />
      )}

      <div className="kg-danger-zone">
        {!confirmDelete ? (
          <button type="button" className="btn btn-danger btn-xs" onClick={() => setConfirmDelete(true)}>
            Delete concept
          </button>
        ) : (
          <div className="kg-confirm-delete">
            <span className="kg-meta">Deleted concepts become tombstones and can be restored.</span>
            <div className="kg-confirm-actions">
              <button type="button" className="btn btn-secondary btn-xs" onClick={() => setConfirmDelete(false)}>
                Cancel
              </button>
              <button type="button" className="btn btn-danger btn-xs" onClick={() => void handleDelete()}>
                Confirm delete
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function MergeControl({
  conceptId,
  allConcepts,
  onMerged,
  onCancel,
}: {
  conceptId: string;
  allConcepts: KnowledgeConceptSummary[];
  onMerged: (targetId: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [targetId, setTargetId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (!targetId.trim()) throw new Error('Select a target concept.');
      await mergeKnowledgeConcepts(conceptId, targetId.trim());
      await onMerged(targetId.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Merge failed.');
      setBusy(false);
    }
  };

  return (
    <form className="kg-merge" onSubmit={submit}>
      <select
        className="input-control"
        value={targetId}
        onChange={(e) => setTargetId(e.target.value)}
      >
        <option value="">Select surviving concept…</option>
        {allConcepts
          .filter((c) => c.id !== conceptId)
          .sort((a, b) => a.canonicalName.localeCompare(b.canonicalName))
          .map((c) => (
            <option key={c.id} value={c.id}>
              {c.canonicalName} ({c.domain})
            </option>
          ))}
      </select>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="kg-edit-actions">
        <button type="button" className="btn btn-secondary btn-xs" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary btn-xs" disabled={busy}>
          {busy ? 'Merging…' : 'Merge'}
        </button>
      </div>
    </form>
  );
}

function AddConceptModal({
  open,
  onClose,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  onCreate: (input: { canonicalName: string; domain?: string | null; summary?: string | null }) => Promise<void>;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [name, setName] = useState('');
  const [domain, setDomain] = useState('');
  const [summary, setSummary] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    return attachClosedByFallback(dialog, onClose);
  }, [onClose]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (!name.trim()) throw new Error('Name is required.');
      await onCreate({
        canonicalName: name.trim(),
        domain: domain.trim() || null,
        summary: summary.trim() || null,
      });
      setName('');
      setDomain('');
      setSummary('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create concept.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialogRef} className="atrium-dialog kg-dialog" aria-labelledby="kg-add-title" {...({ closedby: 'any' } as Record<string, string>)}>
      <div className="dialog-header">
        <h2 id="kg-add-title" className="dialog-title">Add Concept</h2>
        <button type="button" className="btn btn-ghost btn-icon" aria-label="Close" onClick={onClose}>
          <CloseIcon />
        </button>
      </div>
      <form className="uni-form" onSubmit={submit}>
        <label className="field-group">
          <span className="field-label">Name</span>
          <input className="input-control" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </label>
        <label className="field-group">
          <span className="field-label">Domain</span>
          <input className="input-control" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="e.g. Physics" />
        </label>
        <label className="field-group">
          <span className="field-label">Summary</span>
          <textarea className="input-control" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="uni-dialog-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Creating…' : 'Create'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function SyncSettingsModal({
  open,
  settings,
  tombstones,
  onClose,
  onUpdateSettings,
  onSyncNotes,
  onRestoreTombstone,
}: {
  open: boolean;
  settings: KnowledgeGraphSettings | null;
  tombstones: KnowledgeConceptTombstone[];
  onClose: () => void;
  onUpdateSettings: (input: { autoExtractNotesToGraph?: boolean }) => Promise<void>;
  onSyncNotes: (input: { allOptedIn?: boolean }) => Promise<void>;
  onRestoreTombstone: (id: string) => Promise<void>;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [autoExtract, setAutoExtract] = useState(settings?.autoExtractNotesToGraph ?? false);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (settings) setAutoExtract(settings.autoExtractNotesToGraph);
  }, [settings]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    return attachClosedByFallback(dialog, onClose);
  }, [onClose]);

  const toggle = async () => {
    const next = !autoExtract;
    setAutoExtract(next);
    await onUpdateSettings({ autoExtractNotesToGraph: next });
  };

  const syncNow = async () => {
    setSyncing(true);
    setMessage(null);
    try {
      await onSyncNotes({ allOptedIn: true });
      setMessage('Indexing opted-in notes…');
    } catch {
      setMessage('Failed to start sync.');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <dialog ref={dialogRef} className="atrium-dialog kg-dialog" aria-labelledby="kg-settings-title" {...({ closedby: 'any' } as Record<string, string>)}>
      <div className="dialog-header">
        <h2 id="kg-settings-title" className="dialog-title">Sync &amp; Settings</h2>
        <button type="button" className="btn btn-ghost btn-icon" aria-label="Close" onClick={onClose}>
          <CloseIcon />
        </button>
      </div>
      <div className="kg-settings-body">
        <label className="kg-toggle-label">
          <input type="checkbox" checked={autoExtract} onChange={() => void toggle()} />
          <span>Automatically extract notes to Knowledge Map</span>
        </label>

        <div className="kg-jobs">
          <div className="kg-meta">Pending jobs: {settings?.pendingJobsCount ?? 0}</div>
          <div className="kg-meta">Failed jobs: {settings?.failedJobsCount ?? 0}</div>
        </div>

        <button type="button" className="btn btn-secondary" disabled={syncing} onClick={() => void syncNow()}>
          {syncing ? 'Starting…' : 'Index Opted-In Notes Now'}
        </button>
        {message && <p className="kg-meta">{message}</p>}

        <h4 className="kg-section-title">Deleted Concepts</h4>
        {tombstones.length === 0 && <div className="kg-meta">No deleted concepts.</div>}
        {tombstones.map((t) => (
          <div key={t.id} className="kg-tombstone-row">
            <span>{t.canonicalName}</span>
            <button type="button" className="btn btn-ghost btn-xs" onClick={() => void onRestoreTombstone(t.id)}>
              Restore
            </button>
          </div>
        ))}
      </div>
      <div className="uni-dialog-footer">
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Close
        </button>
      </div>
    </dialog>
  );
}
