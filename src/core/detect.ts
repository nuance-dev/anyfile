import type { Bytes, Meta } from './types.ts';

export interface Found { meta: Meta; family: string }
type Sig = { at: number; b: number[]; i: number; n: number };
/** Everything that can be known before a file arrives: thousands of types, but only those whose name, extension or first bytes fit are weighed. */
interface Index { longest: number; ext: Map<string, number[]>; names: Map<string, number[]>; first: Sig[][]; far: Sig[]; sniff: number[] }
const known = new WeakMap<Found[], Index>();
const put = <K>(m: Map<K, number[]>, k: K, i: number) => { const l = m.get(k); if (!l) m.set(k, [i]); else if (l[l.length - 1] !== i) l.push(i); };
function index(all: Found[]): Index {
  let x = known.get(all); if (x) return x; x = { longest: 0, ext: new Map(), names: new Map(), first: Array.from({ length: 256 }, () => []), far: [], sniff: [] };
  all.forEach(({ meta: m }, i) => {
    for (const e of m.ext) { const key = e.toLowerCase(); put(x!.ext, key, i); x!.longest = Math.max(x!.longest, key.length); }
    for (const n of m.names ?? []) put(x!.names, n.toLowerCase(), i); if (m.sniff) x!.sniff.push(i);
    for (const g of m.magic ?? []) { const b = g.is[0] === "'" ? [...g.is.slice(1)].map(c => c.charCodeAt(0)) : g.is.trim().split(/\s+/).map(h => h === '??' ? -1 : parseInt(h, 16)), s = { at: g.at ?? 0, b, i, n: b.filter(v => v >= 0).length }; (!s.at && b[0] >= 0 ? x!.first[b[0]] : x!.far).push(s); }
  });
  // "PK" or the first bytes of gzip name the box, not what is in it, whoever claims them.
  const lists = [...x.first, x.far], boxes = lists.flat().filter(s => all[s.i].meta.wrapper); for (const s of lists.flat()) if (!all[s.i].meta.wrapper && boxes.some(w => w.at === s.at && s.b.length <= w.b.length && s.b.every((v, k) => v === w.b[k]))) s.n = .5;
  known.set(all, x); return x;
}
const hit = (h: Bytes, s: Sig) => { if (s.at + s.b.length > h.length) return false; for (let i = 0; i < s.b.length; i++) if (s.b[i] >= 0 && h[s.at + i] !== s.b[i]) return false; return true; };

/** Hundreds of sniffs decode the same bytes as text, so while they run each stretch is decoded once. */
function sharing<T>(head: Bytes, run: () => T): T {
  const p = TextDecoder.prototype, real = p.decode, said = new Map<string, string>();
  p.decode = function (this: TextDecoder, b?: AllowSharedBufferSource | null, o?: TextDecodeOptions) {
    if (!(b instanceof Uint8Array) || b.buffer !== head.buffer || b.length < 64 || o?.stream) return real.call(this, b ?? undefined, o);
    const k = `${this.encoding}${this.fatal}${this.ignoreBOM}${b.byteOffset}+${b.length}`; let s = said.get(k); if (s === undefined) said.set(k, s = real.call(this, b, o)); return s;
  } as typeof p.decode;
  try { return run(); } finally { p.decode = real; }
}

/** Patterns that begin with "any space" take the square of a long blank stretch: pages of empty lines would hold a window for a minute. Sniffs see such a stretch cut short. */
export function calm(h: Bytes): Bytes {
  const blank = (c: number) => c === 32 || (c > 8 && c < 14), cut: [number, number][] = [];
  for (let i = 1023; i < h.length; i += 1024) if (blank(h[i])) { let a = i, b = i; while (a > 0 && blank(h[a - 1])) a--; while (b < h.length && blank(h[b])) b++; if (b - a > 2048) cut.push([a + 256, b - 256]); i += Math.floor((b - i) / 1024) * 1024; }
  if (!cut.length) return h; const out = new Uint8Array(h.length); let n = 0, p = 0; for (const [a, b] of [...cut, [h.length, h.length]]) { out.set(h.subarray(p, a), n); n += a - p; p = b; } return out.subarray(0, n);
}

const leaf = (name: string) => name.slice(1 + Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')));
// Keep the original dot position for scoring, but never build or hash overlong suffixes during detection.
function* suffixes(base: string, longest: number) {
  for (let dot = base.indexOf('.'), k = 0; dot >= 0; dot = base.indexOf('.', dot + 1), k++)
    if (base.length - dot - 1 <= longest) yield { ext: base.slice(dot + 1), k };
}
/** Every extension a name could mean, longest first: "a.tar.gz" gives tar.gz, gz. */
export const exts = (name: string) => Array.from(suffixes(leaf(name).toLowerCase(), Infinity), s => s.ext);

/** Text if it reads as text: almost no control bytes. */
export function looksText(h: Bytes) { if (!h.length) return true; if ((h[0] === 0xff && h[1] === 0xfe) || (h[0] === 0xfe && h[1] === 0xff)) return true; let bad = 0; const n = Math.min(h.length, 8192); for (let i = 0; i < n; i++) { const c = h[i]; if (c < 7 || (c > 13 && c < 32 && c !== 27 && c !== 26)) bad++; } return bad / n < 0.005; }

const prose = (h: Bytes) => { if (h.length < 32 || !looksText(h) || !h.subarray(0, 4096).includes(10)) return false; try { new TextDecoder('utf-8', { fatal: true }).decode(h, { stream: true }); return true; } catch { return false; } };

/** Best guess first. What the bytes say beats what the name says; both together beat either. */
export function detect(all: Found[], name: string, head: Bytes): Found[] {
  const x = index(all), file = leaf(name), base = file.toLowerCase(), at = new Map<number, number>(), magic = new Map<number, number>(), score = new Map<number, number>();
  for (const { ext, k } of suffixes(base, x.longest)) for (const i of x.ext.get(ext) ?? []) {
    if (!at.has(i)) at.set(i, 16 - Math.min(k, 4) + (all[i].meta.ext[0].toLowerCase() === ext ? 1 : 0));
  }
  // An extension nobody knows, or one that people use for anything, says nothing: "config.guess" is read as "config" would be.
  const bare = base.includes('.') && (!at.size || /\.(bin|dat|data|tmp|temp|bak|old|orig|out|file|download|part)$/.test(base)) && !x.names.has(base) ? base.replace(/(?!^)\./g, '_') : '', yes = new Set<number>();
  for (const l of [x.first[head[0]] ?? [], x.far]) for (const s of l) if (s.n > (magic.get(s.i) ?? 0) && hit(head, s)) magic.set(s.i, s.n);
  const add = (i: number, n: number) => score.set(i, (score.get(i) ?? 0) + n);
  for (const [i, n] of magic) add(i, n >= 2 ? 20 + Math.min(n, 12) : 4);
  const seen = calm(head); sharing(seen, () => { for (const i of x.sniff) try { const f = all[i].meta.sniff!; if (f(seen, file) || bare && f(seen, bare)) { yes.add(i); add(i, 34); } } catch { /* a sniff never decides by failing */ } });
  for (const i of x.names.get(base) ?? []) add(i, 40);
  // Words are never sound or a game, and XML that says so is not program code.
  const words = prose(head), xml = /^(\xef\xbb\xbf)?\s*<\?xml\s/.test(String.fromCharCode(...head.subarray(0, 40)));
  for (const [i, points] of at) { const m = all[i].meta; if (!score.has(i) && !m.sniff && (words && (m.group === 'audio' || m.group === 'rom') || xml && m.group === 'code')) continue; add(i, points - (m.magic?.length && !m.sniff && !magic.has(i) ? 9 : 0) - (m.sniff && !yes.has(i) ? 0.5 : 0)); }   // looked and did not know it: after those that have only the name
  const out: { i: number; s: number }[] = [];
  for (let [i, s] of score) { if (all[i].meta.wrapper && s > 16) s = at.has(i) ? 16 : 12; if (s > 3) out.push({ i, s }); }
  out.sort((a, b) => b.s - a.s || a.i - b.i);
  // The app tries six. What the bytes vouch for has to be among them, however many types share the extension; a plain box too, however many kinds of it there are.
  const sure = (o: { i: number }) => yes.has(o.i) || (magic.get(o.i) ?? 0) >= 1, w = out.findIndex(o => all[o.i].meta.wrapper && sure(o)); if (w > 5) out.splice(5, 0, ...out.splice(w, 1));
  for (let k = 6; k < out.length; k++) if (sure(out[k])) { let j = 5; while (j >= 0 && sure(out[j])) j--; if (j < 0) break; const o = out.splice(k, 1), e = out.splice(j, 1); out.splice(5, 0, ...o, ...e); }
  return out.map(o => all[o.i]);
}
