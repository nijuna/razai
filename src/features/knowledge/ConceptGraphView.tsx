/**
 * Force-directed Concept Graph on <canvas> (V2.5). Loaded lazily with d3-force.
 * Layout runs to completion up front (deterministic), then the canvas supports
 * pan (drag), zoom (wheel or buttons), and click-to-open. A keyboard-accessible
 * list of gaps and nodes mirrors the canvas.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, type SimulationLinkDatum, type SimulationNodeDatum } from 'd3-force';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import type { GraphNode, GraphNodeKind } from '@core/graph';
import { Badge, Button, Card } from '@ui/index';
import { useConceptGraph } from '@features/common/useConceptGraph';
import { severityTone } from '@features/curriculum/ConceptGapsCard';

interface SimNode extends SimulationNodeDatum {
  id: string;
  node: GraphNode;
  gap: boolean;
  r: number;
}

const COLORS = { ink: '#E8E4D9', muted: '#8A8478', line: '#2A2A2A', gold: '#C9A84C', gap: '#B5584A', canvas: '#111111' };
const KIND_LABEL: Record<GraphNodeKind, string> = { note: 'Note', source: 'Source', topic: 'Syllabus topic' };
const HEIGHT = 560;

export interface ConceptGraphViewProps {
  onOpen: (node: GraphNode) => void;
}

export default function ConceptGraphView({ onOpen }: ConceptGraphViewProps) {
  const data = useConceptGraph();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [view, setView] = useState({ k: 1, x: 0, y: 0 });
  const [hover, setHover] = useState<string | null>(null);
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean } | null>(null);
  const [drawable, setDrawable] = useState(true);

  const gapIds = useMemo(() => new Set((data?.gaps ?? []).map((g) => `topic:${g.topicId}`)), [data]);

  // Run the simulation to rest once per graph change.
  const layout = useMemo(() => {
    if (!data) return null;
    const nodes: SimNode[] = data.graph.nodes.map((n) => ({ id: n.id, node: n, gap: gapIds.has(n.id), r: n.kind === 'topic' ? 7 : 6 }));
    const links: SimulationLinkDatum<SimNode>[] = data.graph.edges.map((e) => ({ source: e.from, target: e.to }));
    const sim = forceSimulation(nodes)
      .force('link', forceLink<SimNode, SimulationLinkDatum<SimNode>>(links).id((d) => d.id).distance(55).strength(0.6))
      .force('charge', forceManyBody().strength(-140))
      .force('center', forceCenter(0, 0))
      .force('collide', forceCollide<SimNode>().radius((d) => d.r + 6))
      .stop();
    for (let i = 0; i < 300; i++) sim.tick();
    return { nodes, links: links as { source: SimNode; target: SimNode }[] };
  }, [data, gapIds]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => e && setWidth(Math.max(320, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const toScreen = (n: SimNode) => ({ x: width / 2 + view.x + (n.x ?? 0) * view.k, y: HEIGHT / 2 + view.y + (n.y ?? 0) * view.k });
  const hitTest = (sx: number, sy: number): SimNode | null => {
    if (!layout) return null;
    let best: SimNode | null = null;
    let bestD = 14;
    for (const n of layout.nodes) {
      const p = toScreen(n);
      const d = Math.hypot(p.x - sx, p.y - sy);
      if (d < bestD) {
        best = n;
        bestD = d;
      }
    }
    return best;
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !layout || !data) return;
    const ctx = canvas.getContext?.('2d');
    if (!ctx) {
      setDrawable(false);
      return;
    }
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = HEIGHT * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = COLORS.canvas;
    ctx.fillRect(0, 0, width, HEIGHT);

    ctx.strokeStyle = '#3a3a3a';
    ctx.lineWidth = 1;
    for (const l of layout.links) {
      const a = toScreen(l.source);
      const b = toScreen(l.target);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    for (const n of layout.nodes) {
      const p = toScreen(n);
      const r = n.r * Math.max(0.7, Math.min(1.6, view.k));
      const course = n.node.courseId ? data.courses.get(n.node.courseId) : undefined;
      ctx.beginPath();
      if (n.node.kind === 'note') ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      else if (n.node.kind === 'source') ctx.rect(p.x - r, p.y - r, r * 2, r * 2);
      else {
        ctx.moveTo(p.x, p.y - r * 1.25);
        ctx.lineTo(p.x + r * 1.25, p.y);
        ctx.lineTo(p.x, p.y + r * 1.25);
        ctx.lineTo(p.x - r * 1.25, p.y);
        ctx.closePath();
      }
      ctx.fillStyle = n.gap ? COLORS.gap : n.node.kind === 'topic' ? '#1f1d17' : '#222';
      ctx.fill();
      ctx.lineWidth = n.id === hover ? 2.5 : 1.5;
      ctx.strokeStyle = n.gap ? '#e07a6a' : course?.color ?? COLORS.muted;
      ctx.stroke();
      if (n.node.kind === 'topic' || n.id === hover || view.k > 1.4) {
        ctx.font = '11px Inter, system-ui, sans-serif';
        ctx.fillStyle = n.gap ? '#f0b8ad' : n.id === hover ? COLORS.ink : COLORS.muted;
        ctx.fillText(n.node.label.length > 34 ? `${n.node.label.slice(0, 33)}…` : n.node.label, p.x + r + 4, p.y + 3);
      }
    }
  });

  if (!data || !layout) return <p className="text-sm text-muted">Building graph…</p>;
  const zoom = (f: number) => setView((v) => ({ ...v, k: Math.min(4, Math.max(0.3, v.k * f)) }));

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_280px]">
      <div className="flex flex-col gap-2">
        <div ref={wrapRef} className="relative overflow-hidden rounded-md border border-line">
          <canvas
            ref={canvasRef}
            role="img"
            aria-label={`Concept Graph with ${data.graph.nodes.length} nodes and ${data.graph.edges.length} links. ${data.gaps.length} Concept Gaps are shown in red. Use the lists beside the graph to open nodes with the keyboard.`}
            style={{ width, height: HEIGHT, cursor: hover ? 'pointer' : drag.current ? 'grabbing' : 'grab', touchAction: 'none' }}
            onWheel={(e) => {
              e.preventDefault();
              const rect = e.currentTarget.getBoundingClientRect();
              const mx = e.clientX - rect.left - width / 2;
              const my = e.clientY - rect.top - HEIGHT / 2;
              const f = e.deltaY < 0 ? 1.1 : 1 / 1.1;
              setView((v) => {
                const k = Math.min(4, Math.max(0.3, v.k * f));
                const ratio = k / v.k;
                return { k, x: mx - (mx - v.x) * ratio, y: my - (my - v.y) * ratio };
              });
            }}
            onPointerDown={(e) => {
              drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false };
              e.currentTarget.setPointerCapture?.(e.pointerId);
            }}
            onPointerMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              if (drag.current) {
                const dx = e.clientX - drag.current.x;
                const dy = e.clientY - drag.current.y;
                if (Math.abs(dx) + Math.abs(dy) > 3) drag.current.moved = true;
                if (drag.current.moved) setView((v) => ({ ...v, x: drag.current!.vx + dx, y: drag.current!.vy + dy }));
              } else {
                setHover(hitTest(e.clientX - rect.left, e.clientY - rect.top)?.id ?? null);
              }
            }}
            onPointerUp={(e) => {
              const d = drag.current;
              drag.current = null;
              if (d && !d.moved) {
                const rect = e.currentTarget.getBoundingClientRect();
                const n = hitTest(e.clientX - rect.left, e.clientY - rect.top);
                if (n) onOpen(n.node);
              }
            }}
            onPointerLeave={() => setHover(null)}
          />
          <div className="absolute top-2 right-2 flex gap-1">
            <Button size="sm" aria-label="Zoom in" icon={<Plus size={13} />} onClick={() => zoom(1.25)} />
            <Button size="sm" aria-label="Zoom out" icon={<Minus size={13} />} onClick={() => zoom(0.8)} />
            <Button size="sm" aria-label="Reset view" icon={<RotateCcw size={13} />} onClick={() => setView({ k: 1, x: 0, y: 0 })} />
          </div>
          {hover && (
            <p className="pointer-events-none absolute bottom-2 left-2 rounded bg-surface/90 px-2 py-1 text-xs text-ink">
              {KIND_LABEL[layout.nodes.find((n) => n.id === hover)!.node.kind]}: {layout.nodes.find((n) => n.id === hover)!.node.label}
            </p>
          )}
        </div>
        {!drawable && <p className="text-xs text-muted">The graph canvas is not available in this browser. Use the lists to explore nodes.</p>}
        <ul className="flex flex-wrap gap-4 text-xs text-muted" aria-label="Legend">
          <li className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full border border-muted" aria-hidden /> Note
          </li>
          <li className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 border border-muted" aria-hidden /> Source
          </li>
          <li className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rotate-45 border border-muted" aria-hidden /> Syllabus topic
          </li>
          <li className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rotate-45 bg-band-overload" aria-hidden /> Concept Gap
          </li>
          <li>Outline colour: course. Drag to pan, scroll to zoom, select a node to open it.</li>
        </ul>
      </div>

      <aside className="flex flex-col gap-4">
        <Card title="Concept Gaps" meta={`${data.gaps.length} topics need attention`}>
          <ul className="flex max-h-72 flex-col gap-2 overflow-auto">
            {data.gaps.map((g) => {
              const node = data.graph.nodes.find((n) => n.id === `topic:${g.topicId}`)!;
              return (
                <li key={g.topicId} className="flex items-start justify-between gap-2">
                  <button type="button" className="text-left text-sm text-ink hover:text-gold" onClick={() => onOpen(node)}>
                    {g.title}
                    <span className="block text-[11px] text-muted">
                      {data.courses.get(g.courseId)?.code} · {g.reasons[0]}
                    </span>
                  </button>
                  <Badge tone={severityTone(g.severity)} mono>
                    {g.severity.toFixed(1)}
                  </Badge>
                </li>
              );
            })}
          </ul>
        </Card>
        <details className="rounded-md border border-line bg-surface px-4 py-3">
          <summary className="cursor-pointer text-sm text-ink">
            All nodes ({data.graph.nodes.length})
          </summary>
          <ul className="mt-2 flex max-h-72 flex-col gap-1 overflow-auto">
            {data.graph.nodes.map((n) => (
              <li key={n.id}>
                <button type="button" className="text-left text-xs text-muted hover:text-ink" onClick={() => onOpen(n)}>
                  <span className="mr-1 font-mono text-[10px] uppercase">{n.kind}</span>
                  {n.label}
                </button>
              </li>
            ))}
          </ul>
        </details>
      </aside>
    </div>
  );
}
