// Where every row starts, and how tall the rows before it are. Holds numbers only, so hundreds of megabytes stay cheap.
const grow = (a: Uint32Array, n: number): Uint32Array => { if (n < a.length) return a; const b = new Uint32Array(Math.max(n + 1, a.length * 2)); b.set(a); return b; };

/** Rows of a text. A row is a line, except that a line beyond `long` is cut every `seg` characters. */
export class Lines {
  n = 0; starts: Uint32Array = new Uint32Array(1 << 14); done = false; widest = 0;
  /** Lines that were cut: first row, rows it takes, extra rows up to and including it. */
  longs: { row: number; rows: number; extra: number }[] = [];
  private p = 0; readonly t: string; readonly nl: string; readonly long: number; readonly seg: number; readonly words: boolean;
  constructor(t: string, nl: string, long: number, seg: number, words: boolean) { this.t = t; this.nl = nl; this.long = long; this.seg = Math.max(8, seg); this.words = words; if (!t.length) this.done = true; }
  /** Works for about ms, or until the text offset `to` is covered. */
  step(ms: number, to = 0) {
    const { t, nl } = this, stop = performance.now() + ms; let { p, n, starts } = this, k = 0;
    while (p < t.length) {
      let e = t.indexOf(nl, p); e = e < 0 ? t.length : e + 1; const len = e - p;
      if (len > this.long) {
        const row = n, last = e - 1 > p && t[e - 1] === nl ? e - 1 : e;
        while (last - p > this.seg) { let q = p + this.seg; if (this.words) { const s = t.lastIndexOf(' ', q - 1); if (s > p + this.seg * .8) q = s + 1; } const c = t.charCodeAt(q); if (c >= 0xdc00 && c < 0xe000) q--; starts = grow(starts, n + 1); starts[++n] = p = q; }
        this.longs.push({ row, rows: n + 1 - row, extra: (this.longs.at(-1)?.extra ?? 0) + n - row });
      } else if (len > this.widest) this.widest = len;
      starts = grow(starts, n + 1); starts[++n] = p = e;
      if ((++k & 1023) === 0 && p >= to && performance.now() > stop) break;
    }
    this.starts = starts; this.n = n; this.p = p; this.done = p >= t.length;
  }
  end(i: number) { let e = this.starts[i + 1]; const s = this.starts[i]; if (e > s && this.t[e - 1] === this.nl) e--; if (e > s && this.nl === '\n' && this.t[e - 1] === '\r') e--; return e; }
  /** The row a text offset falls in. */
  rowOf(off: number) { let a = 0, b = this.n - 1; while (a < b) { const m = (a + b + 1) >> 1; if (this.starts[m] <= off) a = m; else b = m - 1; } return a; }
  /** The line number, or 0 for the rest of a cut line. */
  number(i: number) { let a = 0, b = this.longs.length - 1, f = -1; while (a <= b) { const m = (a + b) >> 1; if (this.longs[m].row <= i) { f = m; a = m + 1; } else b = m - 1; } if (f < 0) return i + 1; const l = this.longs[f]; return i === l.row ? i + 1 - (l.extra - l.rows + 1) : i < l.row + l.rows ? 0 : i + 1 - l.extra; }
}

/** Heights in visual lines, with sums in log time. Without it every row counts as one. */
export class Heights {
  n = 0; private v: Uint32Array = new Uint32Array(1 << 12); private t: Uint32Array = new Uint32Array(1 << 12);
  push(x: number) { const i = ++this.n; this.v = grow(this.v, i); this.t = grow(this.t, i); this.v[i] = x; let s = x; for (let j = 1; j < (i & -i); j <<= 1) s += this.t[i - j]; this.t[i] = s; }
  get(i: number) { return this.v[i + 1]; }
  set(i: number, x: number) { const d = x - this.v[i + 1]; if (!d) return; this.v[i + 1] = x; for (let j = i + 1; j <= this.n; j += j & -j) this.t[j] += d; }
  before(i: number) { let s = 0; for (let j = i; j > 0; j -= j & -j) s += this.t[j]; return s; }
  at(y: number) { let i = 0, s = 0; for (let b = 1 << (31 - Math.clz32(this.n || 1)); b; b >>= 1) if (i + b <= this.n && s + this.t[i + b] <= y) { i += b; s += this.t[i]; } return Math.min(i, this.n - 1); }
}
export default () => ({});
