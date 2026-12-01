/** Editor tool contract. New tools plug in without touching the editor (Open/Closed). */
import type { Vec } from '../../../core/geometry';
import type { Glyph, PointRef, SegmentRef } from '../../../core/glyph';
import type { Target } from '../../../core/actions';
import type { OutlineIndex } from '../../../core/outline';
import type { Viewport } from '../viewport';

export interface ToolPointer {
  readonly screen: Vec;
  readonly font: Vec;
  readonly shift: boolean;
  readonly alt: boolean;
  readonly touch: boolean;
}

export interface ToolContext {
  readonly view: Viewport;
  /** What is on screen now (preview while dragging, else committed). */
  glyph(): Glyph;
  committed(): Glyph;
  outline(): OutlineIndex;
  setPreview(g: Glyph | null): void;
  commit(after: Glyph, label: string): void;
  target(): Target | null;
  setTarget(t: Target | null): void;
  hitPoint(screen: Vec, touch: boolean): PointRef | null;
  hitSegment(screen: Vec, touch: boolean): SegmentRef | null;
  redraw(): void;
}

export interface Tool {
  readonly id: string;
  readonly label: string;
  readonly shortcut?: string;
  /** SVG path data for a 24×24 icon. */
  readonly icon: string;
  readonly cursor: string;
  down(ctx: ToolContext, e: ToolPointer): void;
  move(ctx: ToolContext, e: ToolPointer): void;
  up(ctx: ToolContext, e: ToolPointer): void;
  cancel(ctx: ToolContext): void;
  drawOverlay?(g: CanvasRenderingContext2D, ctx: ToolContext): void;
}

export const selectedPointKeys = (t: Target | null): ReadonlySet<string> => (t?.kind === 'points' ? t.keys : new Set());
