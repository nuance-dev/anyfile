// The XML that iWork wrote until 2009: things point to each other by ID, styles to their parents by name.
import { Xml } from '../../core/bytes.ts';

const bare = (s: string) => { const i = s.indexOf(':'); return i < 0 ? s : s.slice(i + 1); };
const SIGN: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }, plain = (s: string) => s.includes('&') ? s.replace(/&(#x?[\da-f]{1,7}|\w{2,5});/gi, (w, n: string) => { if (n[0] !== '#') return SIGN[n] ?? w; const c = /^#x/i.test(n) ? parseInt(n.slice(2), 16) : +n.slice(1); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; }) : s;
/** Reads in one pass, also when a damaged file has lost a quote: no value may hold a "<", so a bad tag costs no more than its own length. */
function parse(s: string): Xml {
  const top = new Xml('#root', {}), stack = [top], re = /<!--[\s\S]{0,200000}?-->|<!\[CDATA\[([\s\S]{0,2000000}?)\]\]>|<\/([^\s<>]+)\s*>|<([^\s/<>!?]+)((?:[^<>"']|"[^"<]*"|'[^'<]*')*)>|<[?!][^<>]*>/g; let last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const up = stack[stack.length - 1]; if (m.index > last) { const t = s.slice(last, m.index); if (t.trim()) up.kids.push(plain(t)); else if (!/\n/.test(t)) up.kids.push(t); } last = re.lastIndex;
    if (m[1] !== undefined) up.kids.push(m[1]); else if (m[2]) { for (let i = stack.length - 1; i > 0; i--) if (stack[i].tag === m[2]) { stack.length = i; break; } }
    else if (m[3]) { const a: Record<string, string> = {}, own = m[4], shut = own.endsWith('/'); for (const x of own.matchAll(/([^\s=<>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) { a[x[1]] = plain(x[2] ?? x[3]); } const n = new Xml(m[3], a); up.kids.push(n); if (!shut) { if (stack.length > 400) throw new Error('This document is damaged.'); stack.push(n); } }
  } return top;
}
export class Dom {
  readonly root: Xml; readonly ids = new Map<string, Xml>(); private names = new Map<Xml, Map<string, Xml>>(); private sheetOf = new Map<Xml, Xml>(); private maps = new Map<Xml, Map<string, Xml>>(); private chains = new Map<Xml, Xml[]>();
  constructor(text: string) {
    const top = parse(text); this.root = top.nodes[0] ?? top; const stack: [Xml, Xml | undefined][] = [[this.root, undefined]];
    while (stack.length) {
      const [x, up] = stack.pop()!; x.tag = bare(x.tag); for (const k of Object.keys(x.attr)) if (k.includes(':')) x.attr[bare(k)] ??= x.attr[k]; if (x.attr.ID) this.ids.set(x.attr.ID, x); let sheet = up; if (x.tag === 'stylesheet') { sheet = x; this.names.set(x, new Map()); }
      if (sheet && sheet !== x && /style$/.test(x.tag)) { this.sheetOf.set(x, sheet); if (x.attr.ident) this.names.get(sheet)!.set(x.attr.ident, x); } const kids = x.nodes; for (let i = kids.length - 1; i >= 0; i--) stack.push([kids[i], sheet]);
    }
  }
  /** The thing itself, when this only points to it. */
  go(x: Xml | undefined): Xml | undefined { return x && x.attr.IDREF && x.tag.endsWith('-ref') ? this.ids.get(x.attr.IDREF) : x; }
  /** The first child with this name, or the one that a child with this name points to. */
  kid(x: Xml | undefined, ...path: string[]): Xml | undefined { for (const t of path) { if (!x) return; let f: Xml | undefined; for (const k of x.kids) if (typeof k !== 'string' && (k.tag === t || k.tag === t + '-ref')) { f = this.go(k); if (f) break; } x = f; } return x; }
  one(x: Xml | undefined): Xml | undefined { return this.go(x?.nodes[0]); }
  /** A style by its ID, or by its name in this sheet or the sheets above it. */
  style(name: string | undefined, sheet: Xml | undefined): Xml | undefined { if (!name) return; const own = this.ids.get(name); if (own) return own; return this.named(name, sheet); }
  private named(name: string, sheet: Xml | undefined, not?: Xml): Xml | undefined { for (let s = sheet, n = 0; s && n < 30; n++) { const f = this.names.get(s)?.get(name); if (f && f !== not) return f; s = this.ids.get(s.nodes.find(k => k.tag === 'parent-ref')?.attr.IDREF ?? ''); } }
  sheet(x: Xml | undefined): Xml | undefined { return x && this.sheetOf.get(x); }
  /** A style and the styles that it is based on. */
  chain(s: Xml | undefined): Xml[] { if (!s) return []; let c = this.chains.get(s); if (c) return c; c = []; const seen = new Set<Xml>(); for (let x: Xml | undefined = s; x && !seen.has(x) && c.length < 40;) { seen.add(x); c.push(x); const up: string | undefined = x.attr['parent-ident']; x = up ? this.named(up, this.sheetOf.get(x), x) : undefined; } this.chains.set(s, c); return c; }
  private map(s: Xml): Map<string, Xml> { let m = this.maps.get(s); if (!m) { m = new Map(); for (const k of this.kid(s, 'property-map')?.nodes ?? []) m.set(k.tag, k); this.maps.set(s, m); } return m; }
  /** The first value along the chain. null: said to be nothing. */
  prop(c: Xml[], name: string): Xml | null | undefined { for (const s of c) { const p = this.map(s).get(name), v = p && this.one(p); if (v) return v.tag === 'null' ? null : v; } }
  num(c: Xml[], name: string): number | undefined { const v = this.prop(c, name)?.attr.number; return v === undefined ? undefined : Number(v); }
  str(c: Xml[], name: string): string | undefined { return this.prop(c, name)?.attr.string; }
}
export const F = (v: string | undefined, or = 0) => { const n = v === undefined || v === '' ? NaN : Number(v); return Number.isFinite(n) ? n : or; };
