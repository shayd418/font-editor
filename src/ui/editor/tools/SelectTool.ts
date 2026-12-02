/**
 * Select and drag. Click a point (square) to move it, click a line to select that segment,
 * click inside a stroke or a gap to select its thickness / width, drag on empty space to box-select.
 */
import { type Vec, rectFromPoints, sub, dist } from '../../../core/geometry';
import { type Glyph, pointKey, pointsInRect, translatePoints, getSegment, segmentPointKeys, parsePointKey, segmentKey } from '../../../core/glyph';
import { insertPoint, nearestT } from '../../../core/pointEdits';
import { snapPointDrag, joinIfTouching, slopeDegrees, type DragSnap } from '../../../core/snap';
import { chordAt } from '../../../core/outline';
import type { Tool, ToolContext, ToolPointer } from './Tool';
import { selectedPointKeys } from './Tool';

type State =
  | { kind: 'idle' }
  | { kind: 'drag'; start: Vec; base: Glyph; keys: ReadonlySet<string>; moved: boolean; snap?: DragSnap }
  | { kind: 'marquee'; start: Vec; now: Vec; additive: boolean; base: ReadonlySet<string> };

export class SelectTool implements Tool {
  readonly id = 'select';
  readonly label = 'בחירה והזזה';
  readonly shortcut = 'V';
  readonly icon = 'M5 3l14 8-6.5 1.5L16 20l-2.5 1-3.5-7.5L5 18z';
  readonly cursor = 'default';
  private state: State = { kind: 'idle' };
  private lastSegClick: { key: string; time: number } | null = null;

  down(ctx: ToolContext, e: ToolPointer): void {
    const hit = ctx.hitPoint(e.screen, e.touch);
    if (hit) {
      const key = pointKey(hit);
      const sel = new Set(selectedPointKeys(ctx.target()));
      if (e.shift) {
        if (sel.has(key)) sel.delete(key);
        else sel.add(key);
      } else if (!sel.has(key)) {
        sel.clear();
        sel.add(key);
      }
      ctx.setTarget(sel.size ? { kind: 'points', keys: sel } : null);
      if (sel.has(key)) this.state = { kind: 'drag', start: e.font, base: ctx.committed(), keys: sel, moved: false };
      return;
    }
    const seg = ctx.hitSegment(e.screen, e.touch);
    if (seg) {
      // Double click on a line: add a square there (the line is cut in two, the shape stays).
      const now = performance.now(), k = segmentKey(seg);
      if (this.lastSegClick && this.lastSegClick.key === k && now - this.lastSegClick.time < 400) {
        this.lastSegClick = null;
        const base = ctx.committed();
        const r = insertPoint(base, seg, nearestT(base, seg, e.font));
        if (r) {
          ctx.commit(r.glyph, 'הוספת ריבוע');
          ctx.setTarget({ kind: 'points', keys: new Set([r.key]) });
        }
        this.state = { kind: 'idle' };
        return;
      }
      this.lastSegClick = { key: k, time: now };
      const s = getSegment(ctx.committed(), seg)!;
      ctx.setTarget({ kind: 'segment', ref: seg });
      this.state = { kind: 'drag', start: e.font, base: ctx.committed(), keys: new Set(segmentPointKeys(seg, s)), moved: false };
      return;
    }
    const base = e.shift ? selectedPointKeys(ctx.target()) : new Set<string>();
    this.state = { kind: 'marquee', start: e.screen, now: e.screen, additive: e.shift, base };
  }

  move(ctx: ToolContext, e: ToolPointer): void {
    const s = this.state;
    if (s.kind === 'drag') {
      const d = sub(e.font, s.start);
      const dx = Math.round(d.x), dy = Math.round(d.y);
      if (dx === 0 && dy === 0 && !s.moved) return;
      s.moved = true;
      const single = s.keys.size === 1 ? [...s.keys][0] : null;
      const ref = single ? parsePointKey(single) : null;
      const p = ref ? s.base.contours[ref.contour]?.points[ref.point] : undefined;
      if (single && p?.on && !e.alt) {
        // One square: snap onto other squares, straighten to 0°/90°, show the angles. Alt = free.
        const snap = snapPointDrag(s.base, single, { x: p.x + d.x, y: p.y + d.y }, 10 / ctx.view.scale);
        s.snap = snap;
        ctx.setPreview(translatePoints(s.base, s.keys, Math.round(snap.pos.x - p.x), Math.round(snap.pos.y - p.y)));
        return;
      }
      s.snap = undefined;
      ctx.setPreview(translatePoints(s.base, s.keys, dx, dy));
    } else if (s.kind === 'marquee') {
      s.now = e.screen;
      if (dist(s.start, s.now) < 5) return;
      const a = ctx.view.toFont(s.start), b = ctx.view.toFont(s.now);
      const inside = pointsInRect(ctx.committed(), rectFromPoints(a, b)).map(pointKey);
      const keys = new Set([...s.base, ...inside]);
      ctx.setTarget(keys.size ? { kind: 'points', keys } : null);
    }
  }

  up(ctx: ToolContext, e: ToolPointer): void {
    const s = this.state;
    if (s.kind === 'drag' && s.moved) {
      let after = ctx.glyph();
      const single = s.keys.size === 1 ? [...s.keys][0] : null;
      const joined = single && s.snap?.onto ? joinIfTouching(after, single) : after;
      const didJoin = joined !== after;
      if (didJoin) {
        after = joined;
        ctx.setTarget(null);
      }
      if (after !== s.base) ctx.commit(after, didJoin ? 'חיבור נקודות' : 'הזזה');
    } else if (s.kind === 'marquee' && dist(s.start, s.now) < 5) {
      // A click on empty space: measure the stroke or gap under the pointer.
      const upm = Math.abs(ctx.view.toFont({ x: 0, y: 0 }).y - ctx.view.toFont({ x: 0, y: 400 }).y);
      const span = chordAt(ctx.outline(), e.font, Math.max(upm, 50));
      ctx.setTarget(span ? { kind: 'span', span } : null);
    }
    this.state = { kind: 'idle' };
    ctx.redraw();
  }

  cancel(ctx: ToolContext): void {
    ctx.setPreview(null);
    this.state = { kind: 'idle' };
    ctx.redraw();
  }

  drawOverlay(g: CanvasRenderingContext2D, ctx: ToolContext): void {
    const s = this.state;
    if (s.kind === 'drag' && s.moved && s.snap) {
      drawSnap(g, ctx, s.snap);
      return;
    }
    if (s.kind !== 'marquee' || dist(s.start, s.now) < 5) return;
    const x = Math.min(s.start.x, s.now.x), y = Math.min(s.start.y, s.now.y);
    const w = Math.abs(s.now.x - s.start.x), h = Math.abs(s.now.y - s.start.y);
    g.save();
    g.fillStyle = 'rgba(37, 99, 235, 0.08)';
    g.strokeStyle = 'rgba(37, 99, 235, 0.9)';
    g.setLineDash([4, 3]);
    g.fillRect(x, y, w, h);
    g.strokeRect(x + 0.5, y + 0.5, w, h);
    g.restore();
  }
}

/** Angle labels on the lines touching the dragged square; green ring when it lands on another square. */
const drawSnap = (g: CanvasRenderingContext2D, ctx: ToolContext, snap: DragSnap): void => {
  g.save();
  g.font = '600 12px Heebo, system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const a of snap.angles) {
    const p = ctx.view.toScreen({ x: (a.from.x + a.to.x) / 2, y: (a.from.y + a.to.y) / 2 });
    const slope = slopeDegrees(a.deg);
    const text = a.straight ? `${Math.round(slope)}° ישר ✓` : `${slope.toFixed(1)}°`;
    const w = g.measureText(text).width + 10;
    g.fillStyle = a.straight ? '#16a34a' : '#7c3aed';
    g.beginPath();
    g.roundRect(p.x - w / 2, p.y - 18 - 9, w, 18, 4);
    g.fill();
    g.fillStyle = '#fff';
    g.fillText(text, p.x, p.y - 18);
    if (a.straight) {
      const f = ctx.view.toScreen(a.from), t = ctx.view.toScreen(a.to);
      g.strokeStyle = '#16a34a';
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(f.x, f.y);
      g.lineTo(t.x, t.y);
      g.stroke();
    }
  }
  if (snap.onto) {
    const p = ctx.view.toScreen(snap.pos);
    g.strokeStyle = '#16a34a';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(p.x, p.y, 11, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#16a34a';
    g.fillText('יתחברו', p.x, p.y + 22);
  }
  g.restore();
};
