// Draws a node and everything in it as SVG, from the outlines the file already holds. Letters are outlines too, so no font has to be installed.
import { esc } from '../../core/bytes.ts';
import { now, type Msg } from './kiwi.ts';
import { gid, hex, type Doc } from './file.ts';
import { START, SHAPE, Scene, type Env } from './scene.ts';
import { ONE, at, box, ellipse, frame, inv, mat, mul, network, num, outline, radii, rect, star, type Mat } from './shape.ts';

type Shape = { d: string; odd?: boolean; paints?: Msg[] };
const BLEND: Record<string, string> = { DARKEN: 'darken', MULTIPLY: 'multiply', LINEAR_BURN: 'multiply', COLOR_BURN: 'color-burn', LIGHTEN: 'lighten', SCREEN: 'screen', LINEAR_DODGE: 'plus-lighter', COLOR_DODGE: 'color-dodge', OVERLAY: 'overlay', SOFT_LIGHT: 'soft-light', HARD_LIGHT: 'hard-light', DIFFERENCE: 'difference', EXCLUSION: 'exclusion', HUE: 'hue', SATURATION: 'saturation', COLOR: 'color', LUMINOSITY: 'luminosity' };
const HIDDEN = new Set(['VARIABLE', 'VARIABLE_SET', 'VARIABLE_OVERRIDE', 'SLICE', 'BRUSH', 'CODE_LIBRARY', 'CODE_FILE', 'MODULE', 'MANAGED_STRING', 'SECTION_OVERLAY', 'KEYFRAME', 'KEYFRAME_TRACK', 'ANIMATION_PRESET_INSTANCE', 'BINARY_FILE']);
export const drawn = (n: Msg) => !HIDDEN.has(n.type) && n.visible !== false && !n.internalOnly;
const HOLDS = new Set(['FRAME', 'SYMBOL', 'INSTANCE', 'SECTION', 'SLIDE', 'SLIDE_ROW', 'SLIDE_GRID', 'RESPONSIVE_SET', 'WEBPAGE', 'TABLE', 'TABLE_CELL', 'WIDGET', 'GROUP', 'RESPONSIVE_NODE_SET', 'CODE_INSTANCE']);
const byte = (v: number) => Math.max(0, Math.min(255, Math.round((v ?? 0) * 255))).toString(16).padStart(2, '0');
export const color = (c: Msg) => `#${byte(c.r)}${byte(c.g)}${byte(c.b)}`;
const seen = (p: Msg) => p.visible !== false && (p.opacity ?? 1) > 0;
const alpha = (v: number, name = 'opacity') => v < 1 ? ` ${name}="${num(Math.max(0, v))}"` : '';
/** Whether some paint covers all that is below it. */
const ground = (l: Msg[] | undefined) => (l ?? []).some(p => seen(p) && !BLEND[p.blendMode] && (p.opacity ?? 1) > .995 && (p.type === 'SOLID' ? (p.color?.a ?? 1) > .995 : p.type === 'IMAGE' || (p.stops ?? []).length > 0 && p.stops.every((s: Msg) => (s.color?.a ?? 1) > .995)));
const MANY = 400000;
// White or black that changes nothing where it is laid. In a group of its own it would show as plain white or black.
const IDLE: Record<string, number> = { MULTIPLY: 1, LINEAR_BURN: 1, COLOR_BURN: 1, DARKEN: 1, SCREEN: 0, LINEAR_DODGE: 0, COLOR_DODGE: 0, LIGHTEN: 0, DIFFERENCE: 0, EXCLUSION: 0 };

/** A see-through panel that blurs what is behind it. `m` leads from the panel to where the search for its backdrop has come. */
interface Pane { m: Mat; parts: string[]; from: string[]; w: number; h: number; sd: number; done?: string }

export class Drawing {
  readonly scene: Scene; readonly doc: Doc; private defs: string[] = []; private n = 0; private pictures = new Map<string, [number, number]>(); private left = MANY; missing = 0; private panes: Pane[] = []; private waiting: Pane[] = []; private behind = new Map<string, string>();
  constructor(doc: Doc) { this.doc = doc; this.scene = new Scene(doc); }
  private id() { return `f${(this.n++).toString(36)}`; }
  private def(f: (id: string) => string) { const id = this.id(); this.defs.push(f(id)); return id; }

  /** A whole picture of some nodes, x and y being the corner of the paper. */
  async paper(nodes: Msg[], x: number, y: number, w: number, h: number, env = START, back = ''): Promise<string> {
    this.defs = []; this.n = 0; this.pictures.clear(); this.left = MANY; this.missing = 0; this.panes = []; this.waiting = []; this.behind.clear(); const body = this.glaze(this.siblings(nodes, env)), pics: string[] = [];
    for (const [k, [pw, ph]] of this.pictures) { const b = await this.doc.image(k).catch(() => null), t = b && kind(b); if (b && t) pics.push(`<image id="p${k}" width="${pw}" height="${ph}" preserveAspectRatio="none" href="data:${t};base64,${base64(b)}"/>`); else this.missing++; }
    this.scene.rest(); const defs = pics.join('') + this.glaze(this.defs.join('')); return `<svg xmlns="http://www.w3.org/2000/svg" width="${num(w)}" height="${num(h)}" viewBox="${num(x)} ${num(y)} ${num(w)} ${num(h)}">${defs ? `<defs>${defs}</defs>` : ''}${back}${body}</svg>`;
  }

  /** Children in order. A mask hides what comes after it, up to the end or the next mask. */
  siblings(raws: Msg[], env: Env, reverse = false): string {
    let s = '', close = '', laid: { s: string; n: Msg; id?: string; box?: ReturnType<Drawing['reach']> }[] = []; const outer = this.waiting, all: Pane[] = [], flush = () => laid.map(l => l.id ? this.behind.get(l.id)! : l.s).join('');
    for (const raw of reverse ? [...raws].reverse() : raws) {
      if (HIDDEN.has(raw.type)) continue; const n = this.scene.settle(raw, env); if (n.mask && n.visible !== false) { s += flush() + close; laid = []; close = '</g>'; s += this.mask(n, raw, env); continue; }
      this.waiting = []; const c = this.node(n, raw, env); if (!c) continue;
      for (const p of this.waiting) { const by = p.sd * 3, q = box(p.m, -by, -by, p.w + 2 * by, p.h + 2 * by), ids: string[] = []; for (const l of laid) { const r = l.box === undefined ? l.box = this.reach(l.n, ONE) : l.box; if (r && r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1]) ids.push(l.id ??= this.keep(l.s)); } this.lay(p, ids); all.push(p); } laid.push({ s: c, n });
    } this.waiting = outer.concat(all); return s + flush() + close;
  }

  /* Glass: the backdrop of a panel is found on the way up, from what was drawn before it to the first solid ground. */
  private keep(s: string) { const id = this.id(); this.behind.set(id, `<g id="${id}">${s}</g>`); return id; }
  private lay(p: Pane, ids: string[]) { const i = inv(p.m); if (!i || !ids.length) return; p.parts.unshift(`<g${at(i)}>${ids.map(id => `<use href="#${id}"/>`).join('')}</g>`); p.from.push(...ids); }
  private pane(n: Msg): string {
    const e = (n.effects ?? []).find((e: Msg) => e.visible !== false && (e.type === 'BACKGROUND_BLUR' || e.type === 'GLASS') && e.radius > 0), paints = (n.fillPaints ?? []).filter(seen); if (!e || !paints.length || ground(paints) || n.type.startsWith('TEXT')) return ''; const f = this.fills(n); if (!f.length) return '';
    const p: Pane = { m: ONE, parts: [], from: [], w: n.size?.x ?? 0, h: n.size?.y ?? 0, sd: e.radius / 2 }, k = this.panes.push(p) - 1; this.waiting.push(p);
    return `<g clip-path="url(#${this.def(id => `<clipPath id="${id}">${f.map(o => `<path d="${o.d}"${o.odd ? ' clip-rule="evenodd"' : ''}/>`).join('')}</clipPath>`)})">\u0001${k}\u0002</g>`;
  }
  /** Puts the backdrops in, as long as the drawing stays light. */
  private glaze(s: string): string {
    if (!this.panes.length) return s; const cost = new Map<string, number>(), weigh = (id: string): number => { const c = cost.get(id); if (c !== undefined) return c; cost.set(id, 0); const g = this.behind.get(id)!; let w = g.length; for (const m of g.matchAll(/\u0001(\d+)\u0002/g)) w += this.panes[+m[1]].from.reduce((a, b) => a + weigh(b), 0); cost.set(id, w); return w; }; let sum = 0;
    for (const p of this.panes) { if (p.done !== undefined) continue; const w = p.from.reduce((a, b) => a + weigh(b), 0); p.done = ''; if (!w || w > 2e6 || sum + w > 12e6) continue; sum += w; const by = p.sd * 3; p.done = `<g filter="url(#${this.def(id => `<filter id="${id}" filterUnits="userSpaceOnUse" x="${num(-by)}" y="${num(-by)}" width="${num(p.w + 2 * by)}" height="${num(p.h + 2 * by)}" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${num(p.sd)}"/></filter>`)})">${p.parts.join('')}</g>`; }
    return s.replace(/\u0001(\d+)\u0002/g, (_, k) => this.panes[+k].done ?? '');
  }
  private mask(n: Msg, raw: Msg, env: Env): string {
    const how = n.maskType ?? (n.maskIsOutline ? 'OUTLINE' : 'ALPHA'), m = mat(n.transform), leaf = !HOLDS.has(n.type) && !['TEXT', 'TEXT_PATH'].includes(n.type), solid = (n.fillPaints ?? []).some((p: Msg) => p.type === 'SOLID' && seen(p) && (p.opacity ?? 1) * (p.color?.a ?? 1) > .995);
    if (leaf && !(n.strokePaints ?? []).some(seen) && !(n.effects ?? []).some(seen) && (how === 'OUTLINE' || (how === 'ALPHA' && solid && (n.opacity ?? 1) > .995))) { const f = this.fills(n); if (f.length) return `<g clip-path="url(#${this.def(id => `<clipPath id="${id}">${f.map(o => `<path d="${o.d}"${o.odd ? ' clip-rule="evenodd"' : ''}${at(m)}/>`).join('')}</clipPath>`)})">`; }
    const [a, b, c, d] = box(m, 0, 0, n.size?.x ?? 0, n.size?.y ?? 0), pad = Math.max(8, (c - a + d - b) / 8), inner = this.node(how === 'OUTLINE' ? { ...n, opacity: 1, blendMode: 'NORMAL' } : { ...n, blendMode: 'NORMAL' }, raw, env);
    return `<g mask="url(#${this.def(id => `<mask id="${id}" style="mask-type:${how === 'LUMINANCE' ? 'luminance' : 'alpha'}" maskUnits="userSpaceOnUse" x="${num(a - pad)}" y="${num(b - pad)}" width="${num(c - a + 2 * pad)}" height="${num(d - b + 2 * pad)}">${inner}</mask>`)})">`;
  }

  node(n: Msg, raw: Msg, env: Env): string {
    let o = n.opacity ?? 1; if (o > 0 && o < 1 && !HOLDS.has(n.type) && n.type !== 'TEXT') { const f = (n.fillPaints ?? []).filter(seen); if (f.length === 1 && BLEND[f[0].blendMode] && !(n.strokePaints ?? []).some(seen) && (n.effects ?? []).every((e: Msg) => e.visible === false || e.type === 'BACKGROUND_BLUR')) { n = { ...n, opacity: 1, fillPaints: [{ ...f[0], opacity: (f[0].opacity ?? 1) * o }] }; o = 1; } }
    if (n.visible === false || o <= 0 || HIDDEN.has(n.type) || this.left-- <= 0) return ''; const m = mat(n.transform); if (!m.every(Number.isFinite)) return '';
    const s = n.nodeGenerationData?.overrides && !(this.doc.kids.get(gid(raw.guid))?.length) ? this.made(n, env) : n.type === 'TEXT' || n.type === 'TEXT_PATH' ? this.text(n, env) : HOLDS.has(n.type) ? this.holder(n, raw, env) : this.leaf(n, raw, env); if (!s) return '';
    const fx = (n.effects ?? []).filter((e: Msg) => e.visible !== false), blur = fx.find((e: Msg) => e.type === 'FOREGROUND_BLUR' && e.radius > 0), b = BLEND[n.blendMode], a = at(m) + alpha(o) + (b ? ` style="mix-blend-mode:${b}"` : '') + (blur ? ` filter="url(#${this.soft(n, blur.radius / 2)})"` : '');
    const back = this.pane(n); if (this.waiting.length) for (const p of this.waiting) p.m = mul(m, p.m); return a ? `<g${a}>${back}${s}</g>` : back + s;
  }
  private room(n: Msg, by: number) { const w = n.size?.x ?? 0, h = n.size?.y ?? 0; return `filterUnits="userSpaceOnUse" x="${num(-by)}" y="${num(-by)}" width="${num(w + 2 * by)}" height="${num(h + 2 * by)}" color-interpolation-filters="sRGB"`; }
  private soft(n: Msg, sd: number) { return this.def(id => `<filter id="${id}" ${this.room(n, sd * 3 + (n.strokeWeight ?? 0) + 2)}><feGaussianBlur stdDeviation="${num(sd)}"/></filter>`); }

  /** Shadows below the shape. They follow the shape when it is filled, and otherwise whatever is drawn in it. */
  private below(n: Msg, what: string, solid: boolean): string {
    let s = ''; for (const e of n.effects ?? []) {
      if (e.type !== 'DROP_SHADOW' || e.visible === false || !e.color?.a) continue; const sd = (e.radius ?? 0) / 2, dx = e.offset?.x ?? 0, dy = e.offset?.y ?? 0, sp = e.spread ?? 0, by = sd * 3 + Math.max(Math.abs(dx), Math.abs(dy)) + Math.abs(sp) + (n.strokeWeight ?? 0) + 2, cut = e.showShadowBehindNode === false || !solid;
      const id = this.def(id => `<filter id="${id}" ${this.room(n, by)}><feOffset in="SourceAlpha" result="a"/>${sp ? `<feMorphology operator="${sp > 0 ? 'dilate' : 'erode'}" radius="${num(Math.abs(sp))}"/>` : ''}<feOffset dx="${num(dx)}" dy="${num(dy)}"/>${sd ? `<feGaussianBlur stdDeviation="${num(sd)}"/>` : ''}${cut ? '<feComposite in2="a" operator="out"/>' : ''}<feColorMatrix values="0 0 0 0 ${num(e.color.r)} 0 0 0 0 ${num(e.color.g)} 0 0 0 0 ${num(e.color.b)} 0 0 0 ${num(e.color.a)} 0"/></filter>`);
      s += `<g filter="url(#${id})"${BLEND[e.blendMode] ? ` style="mix-blend-mode:${BLEND[e.blendMode]}"` : ''}>${what}</g>`;
    } return s;
  }
  private within(n: Msg, what: string): string {
    let s = ''; for (const e of n.effects ?? []) {
      if (e.type !== 'INNER_SHADOW' || e.visible === false || !e.color?.a) continue; const sd = (e.radius ?? 0) / 2, dx = e.offset?.x ?? 0, dy = e.offset?.y ?? 0, sp = e.spread ?? 0;
      const id = this.def(id => `<filter id="${id}" ${this.room(n, sd * 3 + Math.max(Math.abs(dx), Math.abs(dy)) + Math.abs(sp) + 2)}><feOffset in="SourceAlpha" result="a"/>${sp ? `<feMorphology operator="${sp > 0 ? 'erode' : 'dilate'}" radius="${num(Math.abs(sp))}"/>` : ''}<feOffset dx="${num(dx)}" dy="${num(dy)}"/>${sd ? `<feGaussianBlur stdDeviation="${num(sd)}"/>` : ''}<feComposite in="a" operator="out"/><feColorMatrix values="0 0 0 0 ${num(e.color.r)} 0 0 0 0 ${num(e.color.g)} 0 0 0 0 ${num(e.color.b)} 0 0 0 ${num(e.color.a)} 0"/></filter>`);
      s += `<g filter="url(#${id})"${BLEND[e.blendMode] ? ` style="mix-blend-mode:${BLEND[e.blendMode]}"` : ''}>${what}</g>`;
    } return s;
  }

  /* Outlines */
  private scaled(n: Msg): Mat | null { const a = (n as { [SHAPE]?: Msg })[SHAPE], b = n.size; if (!a || !b || (Math.abs(a.x - b.x) < .01 && Math.abs(a.y - b.y) < .01)) return ONE; return n.type !== 'VECTOR' && n.type !== 'BOOLEAN_OPERATION' && n.type !== 'STAR' && n.type !== 'REGULAR_POLYGON' || !a.x || !a.y ? null : [b.x / a.x, 0, 0, b.y / a.y, 0, 0]; }
  private ready(list: Msg[] | undefined, m: Mat, styles?: Msg[]): Shape[] { const o: Shape[] = []; for (const g of list ?? []) { const d = outline(this.doc.blobs[g.commandsBlob], m); if (d) o.push({ d, odd: g.windingRule === 'ODD', paints: g.styleID ? styles?.find(s => s.styleID === g.styleID)?.fillPaints : undefined }); } return o; }
  private fills(n: Msg): Shape[] {
    const m = this.scaled(n), w = n.size?.x ?? 0, h = n.size?.y ?? 0, v = n.vectorData; if (m) { const r = this.ready(n.fillGeometry, m, v?.styleOverrideTable); if (r.length) return r; }
    switch (n.type) {
      case 'ELLIPSE': return [{ d: ellipse(w, h, n.arcData) }]; case 'STAR': return [{ d: star(w, h, n.count ?? 5, n.starInnerScale ?? .382) }]; case 'REGULAR_POLYGON': return [{ d: star(w, h, n.count ?? 3) }]; case 'LINE': case 'BOOLEAN_OPERATION': case 'CONNECTOR': return [];
      case 'VECTOR': { const k = v?.normalizedSize, g = v && network(this.doc.blobs[v.vectorNetworkBlob], k?.x ? w / k.x : 1, k?.y ? h / k.y : 1); return (g?.fills ?? []).map((f: { d: string; odd: boolean; style: number }): Shape => ({ d: f.d, odd: f.odd, paints: f.style ? v!.styleOverrideTable?.find((s: Msg) => s.styleID === f.style)?.fillPaints : undefined })); }
    }
    return w > 0 && h > 0 ? [{ d: rect(w, h, radii(n)) }] : [];
  }
  private strokes(n: Msg, fills: Shape[], env: Env): string {
    const paints = (n.strokePaints ?? []).filter(seen), w = n.size?.x ?? 0, h = n.size?.y ?? 0, sw = n.strokeWeight ?? 0; if (!paints.length) return ''; const align = n.strokeAlign ?? 'CENTER', r = radii(n), mixed = !!n.borderStrokeWeightsIndependent, sides = mixed ? ['Top', 'Right', 'Bottom', 'Left'].map(k => Math.max(0, n[`border${k}Weight`] ?? 0)) : [sw, sw, sw, sw]; if (!sides.some(v => v > 0)) return '';
    if ((HOLDS.has(n.type) || n.type === 'ROUNDED_RECTANGLE' || n.type === 'RECTANGLE') && w > 0 && h > 0 && !n.dashPattern?.length && !(n.cornerSmoothing && r.some(v => v)) && !(mixed && r.some(v => v)) && !n.strokeBrushGuid && !(n.arcData)) { const o = align === 'INSIDE' ? 0 : align === 'CENTER' ? .5 : 1; return this.paint([{ d: frame(w, h, r, sides.map(v => v * o), sides.map(v => v * (1 - o))), odd: true }], paints, n, env); }
    // The stored outline of a line inside or outside a shape is twice as wide as what is seen; the shape cuts it.
    const m = this.scaled(n), own = m ? this.ready(n.strokeGeometry, m) : [], real = !!fills.length; if (own.length) { const s = this.paint(own, paints, n, env); return align === 'CENTER' || !real || !s ? s : this.trim(s, fills, align === 'INSIDE', w, h, sw); }
    if (!(sw > 0) || (n.strokeGeometry && m)) return ''; let d = fills.map(f => f.d).join(''), mid = align === 'CENTER'; if (n.type === 'LINE') { d = `M0 ${num(-sw / 2)}H${num(w)}`; mid = true; } if (n.type === 'VECTOR' && n.vectorData) { const k = n.vectorData.normalizedSize; d = network(this.doc.blobs[n.vectorData.vectorNetworkBlob], k?.x ? w / k.x : 1, k?.y ? h / k.y : 1)?.line ?? d; if (!fills.length) mid = true; } if (!d) return '';
    const p = paints.at(-1)!, c = p.type === 'SOLID' ? this.tint(p, env) : p.stops?.[0]?.color; if (!c) return ''; const cap = { ROUND: 'round', SQUARE: 'square' }[n.strokeCap as string], join = { ROUND: 'round', BEVEL: 'bevel' }[n.strokeJoin as string];
    const line = `<path d="${d}" fill="none" stroke="${color(c)}"${alpha((c.a ?? 1) * (p.opacity ?? 1), 'stroke-opacity')} stroke-width="${num(mid ? sw : sw * 2)}"${cap ? ` stroke-linecap="${cap}"` : ''}${join ? ` stroke-linejoin="${join}"` : ''}${n.dashPattern?.length ? ` stroke-dasharray="${n.dashPattern.map(num).join(' ')}"` : ''}/>`; return mid ? line : this.trim(line, fills, align === 'INSIDE', w, h, sw);
  }
  private trim(s: string, fills: Shape[], inside: boolean, w: number, h: number, sw: number): string {
    const cut = (rule: string) => fills.map(f => `<path d="${f.d}"${f.odd ? ` ${rule}="evenodd"` : ''}/>`).join(''), e = sw * 5 + 4; if (inside) return `<g clip-path="url(#${this.def(id => `<clipPath id="${id}">${cut('clip-rule')}</clipPath>`)})">${s}</g>`;
    return `<g mask="url(#${this.def(id => `<mask id="${id}" maskUnits="userSpaceOnUse" x="${num(-e)}" y="${num(-e)}" width="${num(w + 2 * e)}" height="${num(h + 2 * e)}"><path fill="#fff" d="M${num(-e)} ${num(-e)}h${num(w + 2 * e)}v${num(h + 2 * e)}h${num(-w - 2 * e)}Z"/>${cut('fill-rule')}</mask>`)})">${s}</g>`;
  }

  /* Things */
  private leaf(n: Msg, raw: Msg, env: Env): string {
    const f = this.fills(n); if (!f.length && n.type === 'BOOLEAN_OPERATION') return this.siblings(this.doc.kids.get(gid(raw.guid)) ?? [], env);
    const s = this.paint(f, n.fillPaints, n, env), k = this.strokes(n, f, env); return this.lit(n, f, s, k);
  }
  private lit(n: Msg, f: Shape[], fill: string, stroke: string, kids = ''): string {
    if (!n.effects?.length) return fill + kids + stroke; const flat = f.map(o => `<path d="${o.d}"${o.odd ? ' fill-rule="evenodd"' : ''}/>`).join(''), solid = !!fill; return (solid ? this.below(n, flat, true) : this.below(n, kids + stroke, false)) + fill + this.within(n, solid ? flat : '') + kids + stroke;
  }
  private holder(n: Msg, raw: Msg, env: Env): string {
    const o = this.scene.open(n, raw, env); n = o.n; const group = n.type === 'FRAME' && n.resizeToFit && !n.fillPaints?.length && !n.strokePaints?.length, f = group ? [] : this.fills(n), bare = group ? '' : this.paint(f, n.fillPaints ?? n.backgroundPaints, n, o.env); let fill = bare, kids = this.siblings(o.kids, o.env, !!n.stackReverseZIndex);
    // A clipped group blends only with itself, so what blends in it needs the frame's own colour inside, or no clip at all.
    const mixes = kids.includes('mix-blend-mode'), w = n.size?.x ?? 0, h = n.size?.y ?? 0, fits = mixes && !radii(n).some(v => v) && o.kids.every(k => { const b = this.reach(this.scene.settle(k, o.env), ONE); return !b || (b[0] >= -.5 && b[1] >= -.5 && b[2] <= w + .5 && b[3] <= h + .5); });
    const firm = !!fill && ground(n.fillPaints ?? n.backgroundPaints); if (this.waiting.length && fill) { const id = this.keep(fill); fill = this.behind.get(id)!; for (const p of this.waiting) this.lay(p, [id]); if (firm) this.waiting = []; }
    if (mixes && !fits && firm && !n.frameMaskDisabled) kids = bare + kids;
    if (kids && !group && !fits && !n.frameMaskDisabled && f.length && n.type !== 'SLIDE_ROW' && n.type !== 'SLIDE_GRID') kids = `<g clip-path="url(#${this.def(id => `<clipPath id="${id}">${f.map(p => `<path d="${p.d}"${p.odd ? ' clip-rule="evenodd"' : ''}/>`).join('')}</clipPath>`)})">${kids}</g>`;
    const stroke = group ? '' : this.strokes(n, f, o.env); return n.frameMaskDisabled ? this.lit(n, f, fill, '', stroke + kids) : this.lit(n, f, fill, stroke, kids);
  }
  /** Stickies, flowchart shapes and the like keep no children, only a record of what the program made for them. */
  private made(n: Msg, env: Env): string {
    const parts = new Map<string, Msg>(), put = (l?: Msg[]) => { for (const c of l ?? []) { const k = (c.guidPath?.guids ?? []).map(gid).join('/'), p = parts.get(k) ?? {}; Object.assign(p, c); parts.set(k, p); } }; put(n.nodeGenerationData?.overrides); put(n.derivedImmutableFrameData?.overrides); let s = '';
    for (const [, p] of parts) { if (p.visible === false || (p.opacity ?? 1) <= 0) continue; const q: Msg = { ...p, type: p.textData ? 'TEXT' : 'VECTOR' }; (q as { [SHAPE]?: Msg })[SHAPE] = p.size; const m = mat(p.transform), b = q.type === 'TEXT' ? this.text(q, env) : (() => { const f = this.ready(p.fillGeometry, ONE); return this.lit(q, f, this.paint(f, p.fillPaints, q, env), this.paint(this.ready(p.strokeGeometry, ONE), p.strokePaints, q, env)); })(); if (b) s += `<g${at(m)}${alpha(p.opacity ?? 1)}>${b}</g>`; }
    if (n.fillGeometry || n.strokeGeometry) s = this.lit(n, this.ready(n.fillGeometry, ONE), this.paint(this.ready(n.fillGeometry, ONE), n.fillPaints, n, env), this.paint(this.ready(n.strokeGeometry, ONE), n.strokePaints, n, env)) + s; return s;
  }

  /* Paint */
  private tint(p: Msg, env: Env): Msg { if (!env.inside || !p.colorVar) return p.color; return this.scene.value(p.colorVar, env)?.colorValue ?? p.color; }
  private paint(shapes: Shape[], paints: Msg[] | undefined, n: Msg, env: Env): string { let s = ''; const by = new Map<Msg[] | undefined, Shape[]>(); for (const o of shapes) { const k = o.paints ?? paints, l = by.get(k); if (l) l.push(o); else by.set(k, [o]); } for (const [k, l] of by) for (const p of k ?? []) if (seen(p)) s += this.one(l, p, n, env); return s; }
  private one(shapes: Shape[], p: Msg, n: Msg, env: Env): string {
    const o = p.opacity ?? 1, w = n.size?.x || 1, h = n.size?.y || 1, mix = BLEND[p.blendMode] ? ` style="mix-blend-mode:${BLEND[p.blendMode]}"` : '', path = (extra: string) => shapes.map(s => `<path d="${s.d}"${s.odd ? ' fill-rule="evenodd"' : ''}${extra}${mix}/>`).join('');
    const under = (inner: string) => `<g clip-path="url(#${this.def(id => `<clipPath id="${id}">${shapes.map(s => `<path d="${s.d}"${s.odd ? ' clip-rule="evenodd"' : ''}/>`).join('')}</clipPath>`)})"${alpha(o)}${mix}>${inner}</g>`;
    if (p.type === 'SOLID') { const c = this.tint(p, env), v = IDLE[p.blendMode]; return c && !(v !== undefined && [c.r, c.g, c.b].every(x => Math.abs(x - v) < .004)) ? path(` fill="${color(c)}"${alpha((c.a ?? 1) * o, 'fill-opacity')}`) : ''; }
    if (p.type?.startsWith('GRADIENT')) {
      const stops: { c: Msg; t: number }[] = (p.stops ?? []).map((s: Msg, i: number) => ({ c: this.tint({ color: s.color, colorVar: p.stopsVar?.[i]?.colorVar }, env) ?? s.color, t: s.position })), i = inv(mat(p.transform)); if (!stops.length || !i) return ''; const m = mul([w, 0, 0, h, 0, 0], i);
      if (p.type === 'GRADIENT_LINEAR' || p.type === 'GRADIENT_RADIAL') { const body = stops.map(s => `<stop offset="${num(s.t)}" stop-color="${color(s.c)}"${alpha(s.c.a ?? 1, 'stop-opacity')}/>`).join(''), u = ` gradientUnits="userSpaceOnUse"${at(m).replace('transform', 'gradientTransform')}`, id = this.def(id => p.type === 'GRADIENT_LINEAR' ? `<linearGradient id="${id}" x1="0" y1=".5" x2="1" y2=".5"${u}>${body}</linearGradient>` : `<radialGradient id="${id}" cx=".5" cy=".5" r=".5"${u}>${body}</radialGradient>`); return path(` fill="url(#${id})"${alpha(o, 'fill-opacity')}`); }
      const mix2 = (t: number) => { let a = stops[0], b = stops.at(-1)!; for (let k = 0; k < stops.length - 1; k++) if (stops[k].t <= t && stops[k + 1].t >= t) { a = stops[k]; b = stops[k + 1]; break; } if (t <= stops[0].t) b = a; else if (t >= stops.at(-1)!.t) a = b; const f = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0, l = (x: number, y: number) => x + (y - x) * f; return { r: l(a.c.r, b.c.r), g: l(a.c.g, b.c.g), b: l(a.c.b, b.c.b), a: l(a.c.a ?? 1, b.c.a ?? 1) }; };
      // The far corner of the shape, seen from the centre of the gradient.
      const g = inv(m)!, far = Math.max(...[[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => Math.hypot(g[0] * x + g[2] * y + g[4] - .5, g[1] * x + g[3] * y + g[5] - .5))) * 1.05; let s = '';
      if (p.type === 'GRADIENT_ANGULAR') { const N = 180, clear = stops.some(s => (s.c.a ?? 1) < 1), R = far / Math.cos(Math.PI / N) ; for (let k = 0; k < N; k++) { const a = k / N * 2 * Math.PI, b = (k + (clear ? 1 : 1.6)) / N * 2 * Math.PI, c = mix2((k + .5) / N); s += `<path d="M.5 .5L${(.5 + R * Math.cos(a)).toFixed(5)} ${(.5 + R * Math.sin(a)).toFixed(5)}L${(.5 + R * Math.cos(b)).toFixed(5)} ${(.5 + R * Math.sin(b)).toFixed(5)}Z" fill="${color(c)}"${alpha(c.a, 'fill-opacity')}/>`; } }
      else { const N = 100, top = Math.max(1, far * 2), c0 = mix2(1); s = `<path d="M${.5 - top} ${.5 - top}h${top * 2}v${top * 2}h${-top * 2}Z" fill="${color(c0)}"${alpha(c0.a, 'fill-opacity')}/>`; if (stops.every(x => (x.c.a ?? 1) >= 1)) for (let k = N; k > 0; k--) { const r = k / N / 2, c = mix2((k - .5) / N); s += `<path d="M.5 ${.5 - r}L${.5 + r} .5L.5 ${.5 + r}L${.5 - r} .5Z" fill="${color(c)}"/>`; } else { s = ''; const body = stops.map(x => `<stop offset="${num(x.t)}" stop-color="${color(x.c)}"${alpha(x.c.a ?? 1, 'stop-opacity')}/>`).join(''); for (const [x, y] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) { const id = this.def(id => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1=".5" y1=".5" x2="${.5 + x / 4}" y2="${.5 + y / 4}">${body}</linearGradient>`); s += `<path d="M.5 .5H${.5 + x * top}V${.5 + y * top}H.5Z" fill="url(#${id})"/>`; } } }
      return under(`<g${at(m)}>${s}</g>`);
    }
    if (p.type === 'IMAGE' || p.type === 'VIDEO') return this.picture(shapes, p, w, h, under, path, o);
    return '';
  }
  private picture(shapes: Shape[], p: Msg, w: number, h: number, under: (s: string) => string, path: (s: string) => string, o: number): string {
    void shapes; const key = hex(p.image?.hash), iw = p.originalImageWidth || 0, ih = p.originalImageHeight || 0; if (!key) return ''; const known = this.pictures.get(key), [pw, ph] = known ?? [iw || w, ih || h]; if (!known) this.pictures.set(key, [pw, ph]);
    const turn = ((Math.round((p.rotation ?? 0) / 90) % 4) + 4) % 4, side = turn & 1, rw = side ? ph : pw, rh = side ? pw : ph, spin: Mat = turn === 1 ? [0, 1, -1, 0, ph, 0] : turn === 2 ? [-1, 0, 0, -1, pw, ph] : turn === 3 ? [0, -1, 1, 0, 0, pw] : ONE, look = this.tune(p.paintFilter ?? p.filterColorAdjust), use = (m: Mat) => `<use href="#p${key}"${at(m)}${look}/>`, mode = p.imageScaleMode ?? 'FILL';
    if (mode === 'STRETCH') { const i = inv(mat(p.transform)); return i ? under(use(mul(mul([w, 0, 0, h, 0, 0], i), [1 / pw, 0, 0, 1 / ph, 0, 0]))) : ''; }
    if (mode === 'TILE') { const k = p.scale || 1; if (rw * k * rh * k < 1) return ''; const id = this.def(id => `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${num(rw * k)}" height="${num(rh * k)}">${use(mul([k, 0, 0, k, 0, 0], spin))}</pattern>`); return path(` fill="url(#${id})"${alpha(o, 'fill-opacity')}`); }
    const k = mode === 'FIT' ? Math.min(w / rw, h / rh) : Math.max(w / rw, h / rh); return under(use(mul([k, 0, 0, k, (w - rw * k) / 2, (h - rh * k) / 2], spin)));
  }
  /** Saturation, contrast and exposure sliders of a picture. */
  private tune(f?: Msg): string {
    if (!f) return ''; const s = 1 + (f.vibrance ?? 0), c = 1 + (f.contrast ?? 0) * .5, e = 2 ** (f.exposure ?? 0), q = (1 - c) / 2; if (s === 1 && c === 1 && e === 1) return '';
    return ` filter="url(#${this.def(id => `<filter id="${id}" color-interpolation-filters="sRGB" x="0" y="0" width="1" height="1"><feColorMatrix type="saturate" values="${num(Math.max(0, s))}"/><feComponentTransfer>${'RGB'.replace(/./g, (x: string) => `<feFunc${x} type="linear" slope="${num(c * e)}" intercept="${num(q)}"/>`)}</feComponentTransfer></filter>`)})"`;
  }

  /* Words */
  private text(n: Msg, env: Env): string {
    const t = n.textData, d = now(n.derivedTextData) ?? (t?.glyphs ? t : undefined), chars: string = t?.characters ?? ''; if (!d?.glyphs?.length) return chars.trim() ? this.plain(n, chars, env) : '';
    const styles = new Map<number, Msg>((t?.styleOverrideTable ?? []).map((s: Msg) => [s.styleID, s])), ids: number[] = t?.characterStyleIDs ?? [], runs = new Map<Msg[], string>(), base: Msg[] = n.fillPaints ?? []; let faces = ''; const cut = (d.truncationStartIndex ?? -1) >= 0 && d.truncatedHeight > 0 ? d.truncatedHeight : Infinity;   // past this the words are hidden behind an ellipsis
    const paintOf = (i: number) => { const s = styles.get(i); return s ? this.scene.style(s.styleIdForFill)?.fillPaints ?? s.fillPaints ?? base : base; }, add = (p: Msg[], d: string) => runs.set(p, (runs.get(p) ?? '') + d);
    for (const g of d.glyphs) {
      const x = g.position?.x ?? 0, y = g.position?.y ?? 0, f = g.fontSize ?? n.fontSize ?? 12, r = -(g.rotation ?? 0); if (y > cut) continue; const c = Math.cos(r) * f, s = Math.sin(r) * f;
      if (g.emojiCodePoints?.length) { faces += `<text x="${num(x)}" y="${num(y)}" font-size="${num(f)}" font-family="Apple Color Emoji,Segoe UI Emoji,Noto Color Emoji,sans-serif" textLength="${num((g.advance ?? 1) * f)}" lengthAdjust="spacingAndGlyphs">${esc(String.fromCodePoint(...g.emojiCodePoints.filter((v: number) => v <= 0x10ffff)))}</text>`; continue; }
      add(paintOf(g.styleID || ids[g.firstCharacter ?? 0] || 0), outline(this.doc.blobs[g.commandsBlob], r ? [c, s, s, -c, x, y] : [f, 0, 0, -f, x, y]));
    }
    for (const o of d.decorations ?? []) for (const r of o.rects ?? []) if (r.y <= cut) add(paintOf(o.styleID ?? 0), `M${num(r.x)} ${num(r.y)}h${num(r.w)}v${num(r.h)}h${num(-r.w)}Z`);
    let s = ''; const all: Shape[] = []; for (const [p, d] of runs) if (d) { const o = { d }; all.push(o); s += this.paint([o], p, n, env); }
    const k = all.length ? this.strokes(n, all, env) : ''; return this.lit(n, all, s, k) + faces + this.words(n, chars, d.baselines);
  }
  /** The same words again, unseen, so that they can be found. */
  private words(n: Msg, chars: string, lines?: Msg[]): string {
    if (!lines || n.type === 'TEXT_PATH') return ''; let s = ''; for (const l of lines) { const t = chars.slice(l.firstCharacter ?? 0, l.endCharacter ?? 0).trim(); if (!t || !(l.width > 0)) continue; s += `<text x="${num(l.position?.x ?? 0)}" y="${num(l.position?.y ?? 0)}" font-size="${num((l.lineAscent || n.fontSize || 12) / .95)}" textLength="${num(l.width)}" lengthAdjust="spacingAndGlyphs" fill="none">${esc(t)}</text>`; } return s;
  }
  /** No outlines were kept: set the words in the named font, or the nearest there is. */
  private plain(n: Msg, chars: string, env: Env): string {
    const p = (n.fillPaints ?? []).filter(seen).at(-1); if (!p) return ''; const c = this.tint(p, env) ?? p.stops?.[0]?.color ?? { r: 0, g: 0, b: 0 }, f = n.fontSize ?? 12, w = n.size?.x ?? 0, h = n.size?.y ?? 0, style = n.fontName?.style ?? '', weight = /thin|hairline/i.test(style) ? 100 : /extra ?light/i.test(style) ? 200 : /light/i.test(style) ? 300 : /medium/i.test(style) ? 500 : /semi ?bold|demi/i.test(style) ? 600 : /extra ?bold|heavy/i.test(style) ? 800 : /black/i.test(style) ? 900 : /bold/i.test(style) ? 700 : 400;
    const lh = n.lineHeight, step = lh?.units === 'PIXELS' ? lh.value : lh?.units === 'RAW' ? lh.value * f : lh?.units === 'PERCENT' && lh.value !== 100 ? lh.value / 100 * f * 1.2 : f * 1.21, wide = f * (weight > 500 ? .56 : .52), ls = n.letterSpacing, track = ls?.units === 'PERCENT' ? ls.value / 100 * f : ls?.value ?? 0;
    const text = n.textCase === 'UPPER' ? chars.toUpperCase() : n.textCase === 'LOWER' ? chars.toLowerCase() : chars, lines: string[] = []; for (const para of text.split(/\r?\n|\u2028/)) { if (n.textAutoResize === 'WIDTH_AND_HEIGHT' || !w) { lines.push(para); continue; } let l = ''; for (const word of para.split(' ')) { const t = l ? `${l} ${word}` : word; if (l && t.length * (wide + track) > w * 1.03) { lines.push(l); l = word; } else l = t; } lines.push(l); }
    const a = n.textAlignHorizontal, x = a === 'CENTER' ? w / 2 : a === 'RIGHT' ? w : 0, tall = lines.length * step, y0 = (n.textAlignVertical === 'CENTER' ? (h - tall) / 2 : n.textAlignVertical === 'BOTTOM' ? h - tall : 0) + step / 2 + f * .36;
    return `<text font-family="${esc(n.fontName?.family ?? 'Inter')},Inter,system-ui,sans-serif" font-size="${num(f)}" font-weight="${weight}"${/italic|oblique/i.test(style) ? ' font-style="italic"' : ''}${track ? ` letter-spacing="${num(track)}"` : ''}${a === 'CENTER' ? ' text-anchor="middle"' : a === 'RIGHT' ? ' text-anchor="end"' : ''} fill="${color(c)}"${alpha((c.a ?? 1) * (p.opacity ?? 1), 'fill-opacity')}>${lines.map((l, i) => `<tspan x="${num(x)}" y="${num(y0 + i * step)}">${esc(l)}</tspan>`).join('')}</text>`;
  }

  /** How far a node reaches past its own edges: shadows, outer strokes, children that hang out. */
  reach(n: Msg, m: Mat, clip: [number, number, number, number] | null = null, deep = 0): [number, number, number, number] | null {
    if (!drawn(n) || (n.opacity ?? 1) <= 0) return null; const t = mul(m, mat(n.transform)); if (!t.every(Number.isFinite)) return null; let by = 0; for (const e of n.effects ?? []) if (e.visible !== false && (e.type === 'DROP_SHADOW' || e.type === 'FOREGROUND_BLUR')) by = Math.max(by, (e.radius ?? 0) * 1.25 + Math.max(Math.abs(e.offset?.x ?? 0), Math.abs(e.offset?.y ?? 0)) + (e.spread ?? 0)); if ((n.strokePaints ?? []).some(seen)) by += n.strokeAlign === 'OUTSIDE' ? n.strokeWeight ?? 0 : n.strokeAlign === 'INSIDE' && HOLDS.has(n.type) ? 0 : (n.strokeWeight ?? 0) * (n.strokeCap === 'NONE' || !n.strokeCap ? .5 : 3);
    const w = n.size?.x ?? 0, h = n.size?.y ?? 0; let r = box(t, -by, -by, w + 2 * by, h + 2 * by); if (deep < 60 && HOLDS.has(n.type) && (n.frameMaskDisabled || n.resizeToFit) && n.type !== 'SECTION') for (const k of this.doc.kids.get(gid(n.guid)) ?? []) { if (k.mask) break; const q = this.reach(k, t, clip, deep + 1); if (q) r = [Math.min(r[0], q[0]), Math.min(r[1], q[1]), Math.max(r[2], q[2]), Math.max(r[3], q[3])]; } return r;
  }
}

export function kind(b: Uint8Array): string { if (b[0] === 0x89 && b[1] === 0x50) return 'image/png'; if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg'; if (b[0] === 0x47 && b[1] === 0x49) return 'image/gif'; if (b[0] === 0x52 && b[8] === 0x57) return 'image/webp'; if (b[4] === 0x66 && b[5] === 0x74 && b[8] === 0x61) return 'image/avif'; return ''; }
export function base64(b: Uint8Array): string { let s = ''; const n = 0x6000; for (let i = 0; i < b.length; i += n) s += btoa(String.fromCharCode(...b.subarray(i, i + n))); return s; }
