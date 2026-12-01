/** Font-units ↔ screen-pixels transform (font y points up, screen y points down). */
import { type Vec, type Rect, vec } from '../../core/geometry';

export class Viewport {
  scale = 0.5;
  ox = 0;
  oy = 0;

  toScreen(p: Vec): Vec {
    return vec(p.x * this.scale + this.ox, -p.y * this.scale + this.oy);
  }
  toFont(p: Vec): Vec {
    return vec((p.x - this.ox) / this.scale, -(p.y - this.oy) / this.scale);
  }
  zoomAt(screen: Vec, factor: number): void {
    const next = Math.min(40, Math.max(0.02, this.scale * factor));
    const f = this.toFont(screen);
    this.scale = next;
    this.ox = screen.x - f.x * next;
    this.oy = screen.y + f.y * next;
  }
  panBy(dx: number, dy: number): void {
    this.ox += dx;
    this.oy += dy;
  }
  fit(r: Rect, width: number, height: number, margin = 32): void {
    const w = Math.max(1, r.xMax - r.xMin), h = Math.max(1, r.yMax - r.yMin);
    this.scale = Math.min((width - margin * 2) / w, (height - margin * 2) / h);
    this.ox = (width - w * this.scale) / 2 - r.xMin * this.scale;
    this.oy = (height - h * this.scale) / 2 + r.yMax * this.scale;
  }
}
