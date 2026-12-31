// GoodNotes: a log of protobuf records per page. Strokes are packed in "tpl" arrays inside Apple's LZ4 framing.
import { Reader, Zip } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { book, hex, n2, pall, pb, pbytes, picture, pn, pstr, psub, svg, text, type Leaf, type Pb } from './ink.ts';
import { onPdf } from './pdf.ts';

export function* records(b: Bytes): Generator<Bytes> { for (let i = 0; i < b.length;) { let n = 0, k = 1, c; do { c = b[i++] ?? 0; n += (c & 127) * k; k *= 128; } while (c & 128); if (i + n > b.length) return; yield b.subarray(i, i + n); i += n; } }
export function lz4(b: Bytes): Bytes {
  const r = new Reader(b); let out = new Uint8Array(0);
  while (r.left >= 8) { const t = r.u32(); if (t === 0x2d347662) { const d = r.bytes(r.u32()), n = new Uint8Array(out.length + d.length); n.set(out); n.set(d, out.length); out = n; continue; } if (t !== 0x31347662) break;
    const u = r.u32(), s = r.bytes(r.u32()); if (u > 3e8 || u > s.length * 256 + 64) throw new Error('bad size'); const o = new Uint8Array(out.length + u); o.set(out); let p = out.length, j = 0; while (j < s.length && p < o.length) { const k = s[j++]; let l = k >> 4, x; if (l === 15) do { x = s[j++] ?? 0; l += x; } while (x === 255); o.set(s.subarray(j, Math.min(j + l, j + o.length - p)), p); j += l; p += l; if (j >= s.length) break; const f = s[j] | s[j + 1] << 8; j += 2; let m = (k & 15) + 4; if (m === 19) do { x = s[j++] ?? 0; m += x; } while (x === 255); if (!f || f > p) throw new Error('bad match'); while (m-- && p < o.length) { o[p] = o[p - f]; p++; } } out = o; }
  return out;
}
/** Reads the self-describing arrays: v is 16 bits, u is 32 (here always a float), A( ) a list, S( ) a group. */
function arrays(d: Bytes): { fmt: string; v: number[][] } {
  if (d.length < 9 || d[0] !== 0x74 || d[1] !== 0x70 || d[2] !== 0x6c) throw new Error('not packed ink'); let e = 8; while (d[e]) e++; const fmt = new TextDecoder().decode(d.subarray(8, e)), r = new Reader(d, true, e + 1), v: number[][] = [];
  for (const m of fmt.matchAll(/A\((?:S\((\w+)\)|(\w))\)|(\w)/g)) { const t = m[1] ?? m[2] ?? m[3], n = m[3] ? 1 : r.u32(); if (n * t.length * 2 > r.left) throw new Error('cut'); const a: number[] = []; for (let i = 0; i < n; i++) for (const c of t) a.push(c === 'v' ? r.u16() : r.f32()); v.push(a); } return { fmt, v };
}
function outline(d: Bytes): { d: string; w: number } {
  const { fmt, v } = arrays(d); let s = '', x = 0, y = 0; const to = (a: number, b: number) => { const p = Math.round(a * 100), q = Math.round(b * 100), o = `${(p - x) / 100} ${(q - y) / 100}`; return [o, p, q] as const; }, go = (c: string, pts: number[]) => { let o = c, p = x, q = y; for (let i = 0; i < pts.length; i += 2) { const t = to(pts[i], pts[i + 1]); o += (i ? ' ' : '') + t[0]; p = t[1]; q = t[2]; } x = p; y = q; s += o; }, move = (a: number, b: number) => { x = Math.round(a * 100); y = Math.round(b * 100); s += `M${x / 100} ${y / 100}`; };
  if (fmt.startsWith('vuA(v)')) { const [, [w], cmd, m, q] = v; let i = 0, j = 0; for (const c of cmd) if (!c) { move(m[i], m[i + 1]); i += 2; } else { go('q', q.slice(j, j + 4)); j += 4; } return { d: s, w }; }
  if (!fmt.startsWith('vA(v)A(u)A(u)A(v)A(v)')) throw new Error('unknown ink'); const [, , , , , cmd, m, l, c, a, dir] = v; let i = 0, j = 0, k = 0, n = 0;
  for (const t of cmd) if (t === 0) { move(m[i], m[i + 1]); i += 2; } else if (t === 1) { go('l', l.slice(j, j + 2)); j += 2; } else if (t === 2) { go('c', c.slice(k, k + 6)); k += 6; } else { const [cx, cy, r, from, end] = a.slice(n * 5, n * 5 + 5), down = dir[n] !== 0, T = 2 * Math.PI, turn = (((down ? from - end : end - from) % T) + T) % T, [o, p, q] = to(cx + r * Math.cos(end), cy + r * Math.sin(end)); s += `a${n2(r)} ${n2(r)} 0 ${+(turn > Math.PI)} ${+!down} ${o}`; x = p; y = q; n++; }
  return { d: s, w: 0 };
}
const paint = (m: Pb | undefined) => m ? { c: hex(pn(m, 1) * 255, pn(m, 2) * 255, pn(m, 3) * 255), a: pn(m, 4) } : { c: '#000000', a: 1 }, xy = (m: Pb | undefined): [number, number] => m ? [pn(m, 1), pn(m, 2)] : [0, 0];
export const rtf = (s: string) => ({ size: +(/\\fs(\d+)/.exec(s)?.[1] ?? 24) / 2, text: s.replace(/\{\\(?:fonttbl|colortbl|\*)(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}/g, '').replace(/\\'([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\u(-?\d+)\s?\??/g, (_, n) => String.fromCharCode(+n & 65535)).replace(/\\(?:par|line)\b ?|\\\r?\n/g, '\u0001').replace(/\\[a-z]+-?\d* ?/gi, '').replace(/[{}\r\n]/g, '').replace(/\\([\\{}])/g, '$1').replace(/\u0001/g, '\n').trim() });

/** Shapes the app tidied up: a line through points, a curve, a box, an ellipse. */
function figure(s: Pb): string {
  const pts = (m: Pb, f: number) => pall(m, f).map(z => xy(pb(z))), line = psub(s, 1), curve = psub(s, 2), box = psub(s, 3), round = psub(s, 4), f = (a: number, b: number) => `${n2(a)} ${n2(b)}`; if (line) return pts(line, 1).map((q, i) => `${i ? 'L' : 'M'}${f(...q)}`).join('');
  if (curve) { const [a] = pts(curve, 1), [b] = pts(curve, 2), [c] = pts(curve, 3); return `M${f(...a)}Q${f(...b)} ${f(...c)}`; } const m = box ?? round; if (!m) return ''; const [x, y] = xy(psub(m, 1)), [w, h] = xy(psub(m, 2)), t = pn(m, 3), c = Math.cos(t), n = Math.sin(t), at = (a: number, b: number) => f(x + a * c - b * n, y + a * n + b * c);
  if (box) return `M${at(-w / 2, -h / 2)}L${at(w / 2, -h / 2)}L${at(w / 2, h / 2)}L${at(-w / 2, h / 2)}Z`; const e = `A${n2(w)} ${n2(h)} ${n2(t * 180 / Math.PI)} 1 1 `; return `M${at(-w, 0)}${e}${at(w, 0)}${e}${at(-w, 0)}`;
}

function ink(b: Bytes, files: Map<string, Bytes>, miss: { n: number }): string {
  const items = new Map<string, { kind: number; m: Pb }>(), dead = new Set<string>(); for (const r of records(b)) { let m: Pb; try { m = pb(r); } catch { continue; } if (m.has(1) && m.has(2) && m.has(9)) { if (pn(m, 3)) dead.add(pstr(m, 1)); continue; } for (const k of [1, 7, 8]) { const v = pbytes(m, k); if (v && v.length > 38) try { const x = pb(v), id = pstr(x, 1); if (id.length > 20) { items.delete(id); items.set(id, { kind: k, m: x }); } } catch { /* not an item */ } } }
  const under: string[] = [], over: string[] = [], pictures: string[] = [];
  for (const [id, { kind, m }] of items) { if (dead.has(id) || pn(m, 14) || pbytes(m, 16)) continue; try {
    if (kind === 7) { const { c, a } = paint(psub(m, 4)), [x, y] = xy(psub(m, 6)), d = pbytes(m, 2), o = d ? outline(lz4(d)) : { d: '', w: 0 }, shape = psub(m, 9); let p = o.d, w = o.w; if (!p && shape) { p = figure(shape); w = pn(shape, 15, w); } if (!p) continue; const at = x || y ? ` transform="translate(${n2(x)} ${n2(y)})"` : '', op = a < .99 ? ` opacity="${n2(a)}"` : '', light = pn(m, 5) === 1;
      (light ? under : over).push(w ? `<path d="${p}" fill="none" stroke="${c}" stroke-width="${n2(w)}"${at}${op}/>` : `<path d="${p}" fill="${c}" stroke="none"${at}${op}/>`); }
    else { const f = psub(m, 3) ?? psub(m, 2), [x, y] = f ? xy(psub(f, 1)) : [0, 0], [w, h] = f ? xy(psub(f, 2)) : [0, 0]; if (kind === 1) { const d = files.get(pstr(m, 4)), s = d ? picture(d, x, y, w, h) : ''; if (s) pictures.push(s); else miss.n++; } else { const raw = pstr(m, 6), t = raw.startsWith('{\\rtf') ? rtf(raw) : null; if (t?.text) over.push(text(t.text, x, y + t.size, t.size, { color: paint(psub(m, 7)).c })); else miss.n++; } } } catch { miss.n++; } }
  return `${pictures.join('')}<g stroke-linecap="round" stroke-linejoin="round">${under.join('')}${over.join('')}</g>`;
}

/** Scans are kept as JPEG 2000, which no page can show by itself. */
async function shown(b: Bytes): Promise<Bytes> {
  if (!(b[4] === 0x6a && b[5] === 0x50) && !(b[0] === 0xff && b[1] === 0x4f)) return b;
  try { const o = await (await import('../image-modern/open.ts')).default('jp2', { name: 'scan.jp2', ext: 'jp2', bytes: b, sibling: async () => null }); return o.view.kind === 'image' && o.view.rgba ? await (await import('./png.ts')).png(o.view.w, o.view.h, new Uint8Array(o.view.rgba.buffer, o.view.rgba.byteOffset, o.view.rgba.byteLength)) : b; } catch { return b; }
}

export async function goodnotes({ bytes }: Input): Promise<Opened> {
  const z = new Zip(bytes), index = async (n: string) => { const m = new Map<string, string>(); if (z.has(n)) for (const r of records(await z.read(n))) { const p = pb(r); m.set(pstr(p, 1), pstr(p, 2)); } return m; }, notes = await index('index.notes.pb'), held = await index('index.attachments.pb'); if (!notes.size) throw new Error('no pages');
  interface Paper { file: string; page: number; w: number; h: number } const paper = new Map<string, Paper>(), pages = new Map<string, { paper: string; order: string }>(), gone = new Set<string>(); let title = '';
  if (z.has('index.events.pb')) for (const r of records(await z.read('index.events.pb'))) try { const e = pb(r); for (const k of [2, 30, 31, 54, 55, 56, 57]) { const m = psub(e, k); if (!m) continue; const id = pstr(m, 2), one = () => { const v = psub(m, 3); return v ? pstr(v, 1) : ''; }; if (k === 2) { const s = xy(psub(m, 8)); paper.set(id, { file: pstr(m, 4), page: pn(m, 5, 1), w: s[0], h: s[1] }); } else if (k === 30 || k === 31) { const t = psub(m, 2); title = t && pstr(t, 1) || title; } else if (k === 54) { const o = psub(m, 4); pages.set(id, { paper: one(), order: o ? pstr(o, 1) : '' }); } else if (k === 55) { const p = pages.get(id); if (p) p.order = one(); } else if (k === 56) { const v = psub(m, 3); if (v && pn(v, 1)) gone.add(id); else gone.delete(id); } } } catch { /* a kind of event we do not know */ }
  // A page's ink lives under the page's own id plus one.
  const next = (id: string) => id.slice(0, -1) + ((parseInt(id.slice(-1), 16) + 1) % 16).toString(16).toUpperCase(), list = [...pages].filter(([id]) => !gone.has(id)).sort((a, b) => a[1].order < b[1].order ? -1 : 1).map(([id, p]) => ({ note: notes.get(next(id)) ?? notes.get(id), paper: paper.get(p.paper) })); if (!list.length) for (const f of notes.values()) list.push({ note: f, paper: undefined });
  const files = new Map<string, Bytes>(), miss = { n: 0 }, get = async (id: string) => { const f = files.get(id); if (f) return f; const p = held.get(id); if (!p || !z.has(p)) return; const b = await shown(await z.read(p)); files.set(id, b); return b; }; for (const [id] of held) if (held.size < 60) await get(id);
  const first = paper.values().next().value as Paper | undefined, leaves: Leaf[] = list.map(({ note, paper: p = first }) => { const w = p?.w || 834, h = p?.h || 1112; return { w, h, draw: async () => { const over = note && z.has(note) ? ink(await z.read(note), files, miss) : '', pdf = p && await get(p.file), bare = () => svg(w, h, over, { paper: '#fff' }); return pdf && pdf[0] === 0x25 ? onPdf(pdf, p!.page - 1, pw => `<g transform="scale(${pw / w})">${over}</g>`, bare) : pdf ? svg(w, h, picture(pdf, 0, 0, w, h) + over, { paper: '#fff' }) : bare(); } }; });
  const o = await book(leaves, { Title: title || undefined }); return miss.n ? { ...o, facts: { ...o.facts, Note: 'Some pictures or text boxes are not shown' } } : o;
}
