/** Interactive canvas: tools, targets, overlays, pinch/pan/zoom, keyboard nudging. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Glyph, PointRef, SegmentRef } from '../../core/glyph';
import { allPointRefs, allSegments, glyphBounds, pointKey, translatePoints } from '../../core/glyph';
import { dist, vec, type Vec, isEmptyRect } from '../../core/geometry';
import { OutlineIndex, flattenSegment } from '../../core/outline';
import { measureGlyph, type Dimensions } from '../../core/measure';
import type { Target } from '../../core/actions';
import { Viewport } from './viewport';
import { drawScene, readTheme } from './renderer';
import { drawDimensions, drawTarget, drawPen, drawGhost, drawLines } from './overlays';
import type { Tool, ToolContext, ToolPointer } from './tools/Tool';
import { selectedPointKeys } from './tools/Tool';
import { createTools } from './tools/registry';
import { useAppStore, useSettings } from '../hooks';
import { Icon } from '../components/Icon';
import { PointInspector } from './PointInspector';
import { ActionPanel } from './ActionPanel';
import { deletePoints } from '../../core/pointEdits';
import { penContext, formatLength } from '../penContext';
import { usePenCheck } from '../usePenCheck';

const HANDLE = { mouse: 8, touch: 14 };

const indexCache = new WeakMap<Glyph, OutlineIndex>();
const outlineOf = (g: Glyph) => indexCache.get(g) ?? (indexCache.set(g, new OutlineIndex(g)), indexCache.get(g)!);
const dimsCache = new WeakMap<Glyph, Dimensions>();

export function GlyphEditor() {
  const store = useAppStore();
  const settings = useSettings();
  const doc = store.doc!;
  const glyph = doc.glyph(store.currentGlyph ?? 0)!;
  const pen = settings.pen;
  const view = settings.view;
  const pctx = useMemo(() => penContext(doc, pen), [doc, pen]);
  const fmt = useCallback((u: number) => formatLength(u, pctx, view.unitsMm), [pctx, view.unitsMm]);
  // Numbers the user types are in the same unit the labels show (mm or font units).
  const userScale = view.unitsMm && pctx ? pctx.mmPerUnit : 1;
  const unitName = view.unitsMm && pctx ? 'מ״מ' : 'יח׳ גופן';
  /** Length with its unit, for the selected item (the many small labels stay bare). */
  const fmtUnit = useCallback((u: number) => `${fmt(u)} ${unitName}`, [fmt, unitName]);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const vp = useRef(new Viewport()).current;
  const tools = useMemo(createTools, []);
  const [toolId, setToolId] = useState(tools[0].id);
  const tool: Tool = tools.find((t) => t.id === toolId)!;
  const [target, setTargetState] = useState<Target | null>(null);
  const [showFill, setShowFill] = useState(true);
  const [coarse, setCoarse] = useState(() => window.matchMedia('(pointer: coarse)').matches);
  const hover = useRef<string | null>(null);
  const frame = useRef(0);

  const shown = store.preview && store.preview.index === glyph.index ? store.preview : glyph;
  const penCheck = usePenCheck(shown, store.ghost && store.ghost.index === glyph.index ? null : null, pen, pctx, view.showPen);

  // Live refs so the stable tool context always sees current values.
  const live = useRef({ glyph, shown, target });
  live.current = { glyph, shown, target };

  const dims = useMemo(() => {
    if (!view.showLengths && !view.showThickness) return null;
    let d = dimsCache.get(shown);
    if (!d) dimsCache.set(shown, (d = measureGlyph(shown, doc.info.unitsPerEm * 0.35, outlineOf(shown))));
    return d;
  }, [shown, view.showLengths, view.showThickness, doc]);

  const ctxRef = useRef<ToolContext | null>(null);
  const draw = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const c = canvasRef.current;
      if (!c) return;
      const dpr = window.devicePixelRatio || 1;
      const w = c.clientWidth, h = c.clientHeight;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      const g = c.getContext('2d')!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const theme = readTheme(c);
      const { shown: gl, target: t } = live.current;
      drawScene(g, w, h, {
        glyph: gl,
        info: doc.info,
        view: vp,
        selection: selectedPointKeys(t),
        hover: hover.current,
        theme,
        handleSize: coarse ? HANDLE.touch : HANDLE.mouse,
        showFill,
        underlay: penCheck ? () => drawPen(g, vp, penCheck) : undefined,
      });
      if (view.showPen) drawLines(g, vp, w, [[pctx.baseline, 'קו בסיס לכתיבה'], [pctx.topLine, 'קו עליון לכתיבה']], '#e11d48');
      if (store.ghost && store.ghost.index === gl.index) drawGhost(g, vp, store.ghost, theme.stroke);
      if (dims) drawDimensions(g, vp, dims, { lengths: view.showLengths, spans: view.showThickness }, fmt);
      drawTarget(g, vp, gl, t, fmtUnit, theme.selected);
      if (ctxRef.current) tool.drawOverlay?.(g, ctxRef.current);
    });
  }, [doc, vp, coarse, showFill, tool, penCheck, dims, fmt, fmtUnit, view, pctx, store.ghost]);

  const fit = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    // Frame the letter and its writing lines, not the whole ascender/descender range.
    const b = glyphBounds(live.current.glyph);
    const e = isEmptyRect(b);
    const pad = doc.info.unitsPerEm * 0.06;
    const r = {
      xMin: Math.min(0, e ? 0 : b.xMin) - pad,
      xMax: Math.max(live.current.glyph.advanceWidth, e ? 0 : b.xMax) + pad,
      yMin: Math.min(0, e ? 0 : b.yMin) - pad,
      yMax: Math.max(pctx.topLine, e ? doc.info.ascender : b.yMax) + pad,
    };
    vp.fit(r, c.clientWidth, c.clientHeight, coarse ? 16 : 28);
    draw();
  }, [doc, vp, draw, coarse, pctx]);

  const hitPoint = useCallback(
    (screen: Vec, touch: boolean): PointRef | null => {
      const g = live.current.shown;
      const radius = (touch ? HANDLE.touch : HANDLE.mouse) * (touch ? 1.6 : 1.1);
      let best: PointRef | null = null, bestD = radius;
      for (const r of allPointRefs(g)) {
        const p = g.contours[r.contour].points[r.point];
        const d = dist(vp.toScreen(p), screen);
        if (d < bestD || (d === bestD && p.on)) {
          best = r;
          bestD = d;
        }
      }
      return best;
    },
    [vp],
  );

  const hitSegment = useCallback(
    (screen: Vec, touch: boolean): SegmentRef | null => {
      const g = live.current.shown;
      const f = vp.toFont(screen);
      const tol = (touch ? 14 : 6) / vp.scale;
      let best: SegmentRef | null = null, bestD = tol;
      for (const { ref, seg } of allSegments(g)) {
        for (const e of flattenSegment(seg, ref, 2)) {
          const ex = e.b.x - e.a.x, ey = e.b.y - e.a.y;
          const l2 = ex * ex + ey * ey || 1;
          const t = Math.max(0, Math.min(1, ((f.x - e.a.x) * ex + (f.y - e.a.y) * ey) / l2));
          const d = Math.hypot(f.x - (e.a.x + ex * t), f.y - (e.a.y + ey * t));
          if (d < bestD) {
            bestD = d;
            best = ref;
          }
        }
      }
      return best;
    },
    [vp],
  );

  const commit = useCallback((after: Glyph, label: string) => store.commitGlyph(after, label), [store]);

  // Point and segment selections refer to point indices, so they are valid only for the outline
  // structure they were made on (read from the document: it is current even mid-commit).
  const structOf = (g: Glyph | undefined) => (g ? g.contours.map((c) => c.points.length).join(',') : '');
  const targetStruct = useRef('');
  const setTarget = useCallback(
    (t: Target | null) => {
      live.current.target = t;
      targetStruct.current = store.currentGlyph == null ? '' : structOf(store.doc?.glyph(store.currentGlyph));
      setTargetState(t);
    },
    [store],
  );

  const ctx: ToolContext = useMemo(
    () => ({
      view: vp,
      glyph: () => live.current.shown,
      committed: () => live.current.glyph,
      outline: () => outlineOf(live.current.glyph),
      setPreview: (g) => store.setPreview(g),
      commit,
      target: () => live.current.target,
      setTarget,
      hitPoint,
      hitSegment,
      redraw: () => draw(),
    }),
    [vp, commit, hitPoint, hitSegment, draw, store, setTarget],
  );
  ctxRef.current = ctx;
  // Test hook: font units → page pixels for the current view.
  (window as unknown as { __fontEditorView?: unknown }).__fontEditorView = { toScreen: (x: number, y: number) => vp.toScreen({ x, y }) };

  // New glyph → clear target and fit. Outline structure changes (merge, round) also clear it.
  useEffect(() => {
    setTarget(null);
    fit();
  }, [store.currentGlyph]); // eslint-disable-line react-hooks/exhaustive-deps
  const structure = structOf(glyph);
  useEffect(() => {
    const t = live.current.target;
    if (t && t.kind !== 'span' && targetStruct.current !== structure) setTarget(null);
  }, [structure, setTarget]);

  useEffect(draw);

  // The observers below are set up once; they call the latest fit/draw through refs.
  // (Re-subscribing on every redraw made the observer fire again and re-fit mid-drag: the "jump".)
  const fitRef = useRef(fit);
  const drawRef = useRef(draw);
  fitRef.current = fit;
  drawRef.current = draw;

  useEffect(() => {
    const el = wrapRef.current!;
    const fit = () => fitRef.current();
    const draw = () => drawRef.current();
    // Keep the drawing still when panels change height; only the first layout fits.
    let last: { w: number; h: number } | null = null;
    const ro = new ResizeObserver(() => {
      const c = canvasRef.current!;
      const w = c.clientWidth, h = c.clientHeight;
      // Panels open below/beside the canvas: keep its top-left corner (and so the letter) still.
      if (!last || last.w === 0 || last.h === 0) fit();
      else draw();
      last = { w, h };
    });
    ro.observe(el);
    const mq = window.matchMedia('(pointer: coarse)');
    const onMq = () => setCoarse(mq.matches);
    mq.addEventListener('change', onMq);
    const themeMq = window.matchMedia('(prefers-color-scheme: dark)');
    themeMq.addEventListener('change', draw);
    const mo = new MutationObserver(draw);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      ro.disconnect();
      mq.removeEventListener('change', onMq);
      themeMq.removeEventListener('change', draw);
      mo.disconnect();
    };
  }, [vp]);

  // ---- Pointer handling: one pointer → tool, two pointers → pinch + pan.
  const pointers = useRef(new Map<number, Vec>());
  const pinch = useRef<{ d: number; mid: Vec } | null>(null);
  const panning = useRef<{ last: Vec } | null>(null);
  const spaceDown = useRef(false);

  const local = (e: { clientX: number; clientY: number }): Vec => {
    const r = canvasRef.current!.getBoundingClientRect();
    return vec(e.clientX - r.left, e.clientY - r.top);
  };
  const toolPointer = (e: React.PointerEvent): ToolPointer => {
    const screen = local(e);
    return { screen, font: vp.toFont(screen), shift: e.shiftKey || e.metaKey || e.ctrlKey, alt: e.altKey, touch: e.pointerType === 'touch' };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    // A mouse is one pointer: never let a missed release (right-click menu, release outside the
    // window) leave a stale entry that turns the next click into a "pinch" zoom.
    if (e.pointerType === 'mouse') {
      pointers.current.clear();
      pinch.current = null;
      if (e.button === 2) return; // right button: nothing to do on the canvas
    }
    canvasRef.current!.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, local(e));
    if (pointers.current.size === 2) {
      tool.cancel(ctx);
      const [a, b] = [...pointers.current.values()];
      pinch.current = { d: dist(a, b), mid: vec((a.x + b.x) / 2, (a.y + b.y) / 2) };
      return;
    }
    if (e.button === 1 || spaceDown.current) {
      panning.current = { last: local(e) };
      return;
    }
    if (e.button === 0) tool.down(ctx, toolPointer(e));
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const p = local(e);
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, p);
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const d = dist(a, b), mid = vec((a.x + b.x) / 2, (a.y + b.y) / 2);
      vp.panBy(mid.x - pinch.current.mid.x, mid.y - pinch.current.mid.y);
      if (pinch.current.d > 0) vp.zoomAt(mid, d / pinch.current.d);
      pinch.current = { d, mid };
      draw();
      return;
    }
    if (panning.current) {
      vp.panBy(p.x - panning.current.last.x, p.y - panning.current.last.y);
      panning.current.last = p;
      draw();
      return;
    }
    if (pointers.current.has(e.pointerId)) {
      tool.move(ctx, toolPointer(e));
      draw();
    } else if (e.pointerType === 'mouse') {
      const h = hitPoint(p, false);
      const key = h ? pointKey(h) : null;
      if (key !== hover.current) {
        hover.current = key;
        draw();
      }
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const wasPinch = !!pinch.current;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (panning.current) {
      panning.current = null;
      return;
    }
    if (!wasPinch && pointers.current.size === 0) tool.up(ctx, toolPointer(e));
  };

  const onWheel = (e: React.WheelEvent) => {
    const p = local(e);
    if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) >= Math.abs(e.deltaX)) vp.zoomAt(p, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
    else vp.panBy(-e.deltaX, 0);
    draw();
  };

  useEffect(() => {
    const c = canvasRef.current!;
    const stop = (e: WheelEvent) => e.preventDefault();
    c.addEventListener('wheel', stop, { passive: false });
    return () => c.removeEventListener('wheel', stop);
  }, []);

  // ---- Keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select, [contenteditable]')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (e.type === 'keyup') {
        if (e.code === 'Space') spaceDown.current = false;
        return;
      }
      if (e.code === 'Space') {
        spaceDown.current = true;
        e.preventDefault();
        return;
      }
      if (mod && e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) store.history.redo();
        else store.history.undo();
        return;
      }
      if (mod && e.code === 'KeyY') {
        e.preventDefault();
        store.history.redo();
        return;
      }
      if (mod && e.code === 'KeyA') {
        e.preventDefault();
        setTarget({ kind: 'points', keys: new Set(allPointRefs(live.current.glyph).map(pointKey)) });
        return;
      }
      if (e.key === 'Escape') {
        setTarget(null);
        store.setPreview(null);
        return;
      }
      const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
      const dir = arrows[e.key];
      const keys = selectedPointKeys(live.current.target);
      if (dir && keys.size) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : mod ? 100 : 1;
        commit(translatePoints(live.current.glyph, keys, dir[0] * step, dir[1] * step), 'הזזה במקלדת');
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && keys.size) {
        e.preventDefault();
        commit(deletePoints(live.current.glyph, keys), 'מחיקת ריבוע');
        setTarget(null);
        return;
      }
      if (e.key === '0' && mod) {
        e.preventDefault();
        fit();
        return;
      }
      const t = tools.find((x) => x.shortcut && x.shortcut.toLowerCase() === e.key.toLowerCase());
      if (t && !mod) setToolId(t.id);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
    };
  }, [commit, fit, store, tools, setTarget]);

  const zoomBy = (f: number) => {
    const c = canvasRef.current!;
    vp.zoomAt(vec(c.clientWidth / 2, c.clientHeight / 2), f);
    draw();
  };

  const toggle = (label: string, on: boolean, icon: string, onClick: () => void) => (
    <button className={`tool ${on ? 'active' : ''}`} aria-pressed={on} title={label} aria-label={label} onClick={onClick}>
      <Icon d={icon} />
    </button>
  );

  return (
    <div className="editor">
      <div className="editor-toolbar" role="toolbar" aria-label="כלי עריכה">
        {tools.map((t) => toggle(`${t.label}${t.shortcut ? ` (${t.shortcut})` : ''}`, t.id === toolId, t.icon, () => setToolId(t.id)))}
        <span className="sep" />
        {toggle('הצג אורך של כל קו', view.showLengths, 'M3 8h18v8H3zm2 2v4h2v-2h1v2h2v-3h1v3h2v-2h1v2h2v-3h1v3h2v-4z', () => settings.setView({ showLengths: !view.showLengths }))}
        {toggle('הצג עובי בין קווים מקבילים', view.showThickness, 'M4 4h2v16H4zm14 0h2v16h-2zM8 11h8v2H8zm0 0l3-3v8z', () => settings.setView({ showThickness: !view.showThickness }))}
        {toggle('עובר קולמוס: מה ייכתב בפועל', view.showPen, 'M20.7 5.6l-2.3-2.3a1 1 0 00-1.4 0L4 16.3V20h3.7l13-13a1 1 0 000-1.4zM6.9 18H6v-.9l9.1-9.1.9.9z', () => settings.setView({ showPen: !view.showPen }))}
        {toggle('חיבור אוטומטי של צורות נוגעות', view.autoMerge, 'M8 6a6 6 0 104.5 10A6 6 0 1016 6a6 6 0 00-4 1.5A6 6 0 008 6z', () => settings.setView({ autoMerge: !view.autoMerge }))}
        <button
          className="tool units"
          title={view.unitsMm ? 'כל המידות במ״מ. לחץ למעבר ליחידות גופן' : 'כל המידות ביחידות גופן. לחץ למעבר למ״מ'}
          onClick={() => settings.setView({ unitsMm: !view.unitsMm })}
        >
          {view.unitsMm ? 'מ״מ' : 'יח׳ גופן'}
        </button>
        <span className="sep" />
        {toggle('הקטנה', false, 'M5 11h14v2H5z', () => zoomBy(1 / 1.25))}
        {toggle('הגדלה', false, 'M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z', () => zoomBy(1.25))}
        {toggle('התאם למסך (Ctrl+0)', false, 'M4 4h6v2H6v4H4zm10 0h6v6h-2V6h-4zM4 14h2v4h4v2H4zm14 0h2v6h-6v-2h4z', fit)}
        {toggle('מילוי האות', showFill, 'M12 3a9 9 0 100 18 9 9 0 000-18zm0 2v14a7 7 0 010-14z', () => setShowFill((v) => !v))}
      </div>
      <div className="canvas-wrap" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          style={{ cursor: tool.cursor }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onLostPointerCapture={(e) => {
            if (pointers.current.has(e.pointerId)) onPointerUp(e);
          }}
          onContextMenu={(e) => e.preventDefault()}
          onWheel={onWheel}
          aria-label={`עורך האות ${glyph.name}`}
        />
        {view.showPen && penCheck && <PenBadge check={penCheck} />}
        <p className="canvas-hint">המידות ב{unitName} · ריבוע: גרירת נקודה · לחיצה כפולה על קו: הוספת ריבוע · Delete: מחיקת ריבוע · לחיצה על קו: בחירת קטע · לחיצה בתוך האות או ברווח: מדידת עובי · גלגלת: זום · רווח וגרירה: הזזת התצוגה</p>
      </div>
      {target && target.kind !== 'points' ? (
        <ActionPanel glyph={glyph} target={target} fmt={fmtUnit} userScale={userScale} onTarget={setTarget} />
      ) : (
        <PointInspector glyph={shown} selection={selectedPointKeys(target)} onCommit={commit} fmt={fmt}>
          <ActionPanel glyph={glyph} target={target} fmt={fmtUnit} userScale={userScale} onTarget={setTarget} compact />
        </PointInspector>
      )}
    </div>
  );
}

function PenBadge({ check }: { check: import('../../core/pen/penPass').PenCheck }) {
  const fix = check.nib.issues.filter((i) => i.severity === 'fix').length;
  const off = (v?: number) => (v === undefined ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(2)}`);
  return (
    <div className={`pen-badge ${check.passes ? 'ok' : 'bad'}`} role="status">
      <b>{check.passes ? 'הקולמוס עובר' : fix ? `${fix} מקומות לתיקון` : 'הכתב לא יושב על הקו'}</b>
      <span>
        סטייה מקו הבסיס {off(check.offsets.bottomMm)} · מהקו העליון {off(check.offsets.topMm)} מ״מ
      </span>
    </div>
  );
}
