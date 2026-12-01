/**
 * Select and drag. Click a point (square) to move it, click a line to select that segment,
 * click inside a stroke or a gap to select its thickness / width, drag on empty space to box-select.
 */
import { type Vec, rectFromPoints, sub, dist } from '../../../core/geometry';
import { type Glyph, pointKey, pointsInRect, translatePoints, getSegment, segmentPointKeys } from '../../../core/glyph';
import { chordAt } from '../../../core/outline';
import type { Tool, ToolContext, ToolPointer } from './Tool';
import { selectedPointKeys } from './Tool';

type State =
  | { kind: 'idle' }
  | { kind: 'drag'; start: Vec; base: Glyph; keys: ReadonlySet<string>; moved: boolean }
  | { kind: 'marquee'; start: Vec; now: Vec; additive: boolean; base: ReadonlySet<string> };

export class SelectTool implements Tool {
  readonly id = 'select';
  readonly label = 'בחירה והזזה';
  readonly shortcut = 'V';
  readonly icon = 'M5 3l14 8-6.5 1.5L16 20l-2.5 1-3.5-7.5L5 18z';
  readonly cursor = 'default';
  private state: State = { kind: 'idle' };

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
      const after = ctx.glyph();
      if (after !== s.base) ctx.commit(after, 'הזזה');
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

  drawOverlay(g: CanvasRenderingContext2D): void {
    const s = this.state;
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
