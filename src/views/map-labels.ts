// Names on the map. Each keeps clear of the others, stays where it was while it can, and fades instead of popping.
import type { Eye } from './map-shapes.ts';

export interface Style { font: string; color: string; halo: string; line: number }
/** x and y in world units. at: places to try around the point, as [-1..1, -1..1] and a gap in pixels; none means centred. dot: radius of a mark under the name. */
export interface Label { id: string; text: string; x: number; y: number; style: Style; gap?: number; sides?: boolean; dot?: number; clear?: (x: number, y: number, w: number, h: number) => boolean }
interface Live { l: Label; a: number; on: boolean; side: number }
const SIDES = [[1, 0], [-1, 0], [0, -1], [0, 1]];

export class Labels {
  private live = new Map<string, Live>(); private sizes = new Map<string, { w: number; rows: string[] }>(); private boxes: number[][] = []; private grid = new Map<number, number[][]>(); readonly g: CanvasRenderingContext2D;
  constructor(g: CanvasRenderingContext2D) { this.g = g; }
  private size(l: Label) { const k = l.style.font + l.text; let s = this.sizes.get(k); if (!s) { this.g.font = l.style.font; let rows = [l.text]; if (!l.sides && l.text.length > 13 && l.text.includes(' ')) { const mid = l.text.length / 2; let cut = -1; for (let i = l.text.indexOf(' '); i >= 0; i = l.text.indexOf(' ', i + 1)) if (cut < 0 || Math.abs(i - mid) < Math.abs(cut - mid)) cut = i; rows = [l.text.slice(0, cut), l.text.slice(cut + 1)]; } s = { w: Math.max(...rows.map(r => this.g.measureText(r).width)), rows }; if (this.sizes.size > 20000) this.sizes.clear(); this.sizes.set(k, s); } return s; }
  private free(b: number[]) { for (let i = b[0] >> 7; i <= b[2] >> 7; i++) for (let j = b[1] >> 7; j <= b[3] >> 7; j++) for (const o of this.grid.get(i * 4099 + j) ?? []) if (b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]) return false; return true; }
  private take(b: number[]) { for (let i = b[0] >> 7; i <= b[2] >> 7; i++) for (let j = b[1] >> 7; j <= b[3] >> 7; j++) { const k = i * 4099 + j; (this.grid.get(k) ?? this.grid.set(k, []).get(k)!).push(b); } }
  /** want is in order of importance; keep are boxes that must stay free. */
  place(want: Label[], e: Eye, keep: number[][] = [], edge = 6) {
    this.grid.clear(); keep.forEach(b => this.take(b)); for (const v of this.live.values()) v.on = false;
    for (const l of want) {   // the same id may come more than once, for a name with several good places: the first free one wins
      if (this.live.get(l.id)?.on) continue;
      const x = (l.x - e.x) * e.s, y = (l.y - e.y) * e.s; if (x < -40 || y < -40 || x > e.w + 40 || y > e.h + 40) continue;
      const { w, rows } = this.size(l), h = rows.length * l.style.line, old = this.live.get(l.id), order = l.sides ? [old?.side ?? 0, 0, 1, 2, 3] : [-1]; let side = -2;
      for (const s of order) { const [cx, cy] = this.mid(x, y, w, h, s, l.gap ?? 0), b = [cx - w / 2 - 5, cy - h / 2 - 3, cx + w / 2 + 5, cy + h / 2 + 3]; if (b[0] < edge - 5 || b[1] < edge - 3 || b[2] > e.w - edge + 5 || b[3] > e.h - edge + 3 || !this.free(b) || l.clear && !l.clear(cx, cy, w, h)) continue; side = s; this.take(b); if (l.dot) this.take([x - 5, y - 5, x + 5, y + 5]); break; }
      if (side === -2) continue; if (old) { old.l = l; old.on = true; if (old.side !== side && old.a > .4) old.a = .4; old.side = side; } else this.live.set(l.id, { l, a: 0, on: true, side });
    }
  }
  private mid(x: number, y: number, w: number, h: number, s: number, gap: number) { if (s < 0) return [x, y]; const [a, b] = SIDES[s]; return [x + a * (gap + w / 2), y + b * (gap + h / 2)]; }
  /** Draws, and says whether something is still fading. */
  draw(e: Eye, dt: number) {
    const g = this.g; let busy = false; g.lineJoin = 'round'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const [id, v] of this.live) {
      const to = v.on ? 1 : 0; if (v.a !== to) { v.a = to > v.a ? Math.min(1, v.a + dt / 180) : Math.max(0, v.a - dt / 120); if (v.a !== to) busy = true; if (!v.a && !v.on) { this.live.delete(id); continue; } }
      const l = v.l, x = (l.x - e.x) * e.s, y = (l.y - e.y) * e.s, { w, rows } = this.size(l), h = rows.length * l.style.line, [cx, cy] = this.mid(x, y, w, h, v.side, l.gap ?? 0); g.globalAlpha = v.a; g.font = l.style.font; g.strokeStyle = l.style.halo; g.fillStyle = l.style.color; g.lineWidth = 3;
      if (l.dot) { g.beginPath(); g.arc(x, y, l.dot, 0, 7); g.lineWidth = 2.5; g.stroke(); g.fill(); g.lineWidth = 3; }
      rows.forEach((r, i) => { const ry = Math.round(cy + (i - (rows.length - 1) / 2) * l.style.line) + .5; g.strokeText(r, Math.round(cx), ry); }); rows.forEach((r, i) => g.fillText(r, Math.round(cx), Math.round(cy + (i - (rows.length - 1) / 2) * l.style.line) + .5));
    }
    g.globalAlpha = 1; return busy;
  }
}
