// Lotus Notes databases of versions 1 to 4. Every document is a note: a list of named items, where short values stand in the note and rich text stands apart.
// Layout from the public description by Joachim Metz (libnsfdb documentation), checked against real databases.
import type { Blobby, Bytes, Cell, Input, Opened, View } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';
import { codepage } from './codepage.ts';
import { CAP, when, type Sheet } from './kit.ts';

interface Item { name: string; cls: number; type: number; d: Bytes }
interface Note { id: number; cls: number; items: Item[]; made: number | null }
const RELEASE: Record<number, string> = { 16: 'Notes 1 or 2', 17: 'Notes 3', 20: 'Notes 4', 21: 'Notes 4.5' };
const COLORS = ['#111', '#fff', '#e00', '#0a0', '#00e', '#d0d', '#cc0', '#0bb', '#800', '#060', '#008', '#808', '#850', '#077', '#888', '#bbb'];
const view = (b: Bytes) => new DataView(b.buffer, b.byteOffset, b.byteLength), dos = codepage(850);

/** Text as Notes keeps it: mostly DOS Latin, with marks before letters from elsewhere. */
function text(b: Bytes): string {
  let s = '', i = 0, run = 0; const flush = () => { if (i > run) s += dos(b.subarray(run, i)); };
  while (i < b.length) { const c = b[i]; if (c >= 32 || c === 9 || c === 10 || c === 13) { i++; continue; } flush();
    if (c === 0) { s += '\n'; i++; } else if (c === 0x14) { s += String.fromCharCode(b[i + 1] << 8 | b[i + 2]); i += 3; } else if (c === 1) { s += b[i + 1] < 128 ? { 0x2c: '’', 0x76: '™' }[b[i + 1]] ?? '' : dos(b.subarray(i + 1, i + 2)); i += 2; } else if (c === 15) i += 2; else if (c >= 16 && c <= 19) { s += '□'; i += 3; } else if (c < 12) { s += '□'; i += 2; } else i++; run = i; }
  flush(); return s;
}
/** The days on which clocks change: American rules west of Greenwich, European ones east of it. */
function summer(ms: number, west: boolean): boolean {
  const d = new Date(ms), y = d.getUTCFullYear(), sun = (m: number, n: number) => { const f = new Date(Date.UTC(y, m, 1)).getUTCDay(), a = 1 + (7 - f) % 7; if (n > 0) return Date.UTC(y, m, a + (n - 1) * 7, 2); const last = new Date(Date.UTC(y, m + 1, 0)); return Date.UTC(y, m, last.getUTCDate() - last.getUTCDay(), 2); };
  return west ? y < 2007 ? ms >= sun(3, 1) && ms < sun(9, -1) : ms >= sun(2, 2) && ms < sun(10, 1) : ms >= sun(2, -1) && ms < sun(y < 1996 ? 8 : 9, -1);
}
function date(v: DataView, p: number): number | null {
  const t = v.getUint32(p, true), z = v.getUint32(p + 4, true), jd = z & 0xffffff; if (jd === 0xffffff || !jd) return null; const day = (jd - 2440588) * 864e5; if (t === 0xffffffff) return day;
  const zone = (z >>> 24 & 15) * 60 + (z >>> 28 & 3) * 15, west = !(z & 0x40000000); let ms = day + t * 10 + (west ? -zone : zone) * 6e4; if (z >>> 31 && summer(ms, west)) ms += 36e5; return ms;
}
function stamp(v: DataView, p: number): string { const t = v.getUint32(p, true), jd = v.getUint32(p + 4, true) & 0xffffff; if (jd === 0xffffff || !jd) { if (t === 0xffffffff || !jd) return ''; const m = Math.floor(t / 6000); return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; } const ms = date(v, p)!; return (when(Math.floor(ms / 6e4) * 6e4) ?? '').replace(/:00$/, ''); }
function value(i: Item): Cell {
  const v = view(i.d), n = i.d.length; if (!n) return '';
  if (i.cls === 5) { if (!i.type) return text(i.d); const k = v.getUint16(0, true); let p = 2 + k * 2; const l: string[] = []; for (let j = 0; j < k && 2 + j * 2 + 2 <= n; j++) { const z = v.getUint16(2 + j * 2, true); l.push(text(i.d.subarray(p, p + z))); p += z; } return l.filter(Boolean).join(', '); }
  if (i.cls === 3) { if (!i.type) return n >= 8 ? +v.getFloat64(0, true).toPrecision(15) : ''; const l: number[] = []; for (let j = 0, k = v.getUint16(0, true); j < k && 12 + j * 8 <= n; j++) l.push(+v.getFloat64(4 + j * 8, true).toPrecision(15)); return l.length === 1 ? l[0] : l.join(', '); }
  if (i.cls === 4) { if (!i.type) return n >= 8 ? stamp(v, 0) : ''; const l: string[] = []; for (let j = 0, k = v.getUint16(0, true); j < k && 12 + j * 8 <= n; j++) l.push(stamp(v, 4 + j * 8)); return l.join(', '); }
  return '';
}

function* records(d: Bytes): Generator<[number, Bytes]> {
  const v = view(d); let p = 0;
  while (p + 2 <= d.length) { const s = d[p], k = d[p + 1]; let h = 2, l = k; if (k === 0xff) { if (p + 4 > d.length) return; l = v.getUint16(p + 2, true); h = 4; } else if (!k) { if (p + 6 > d.length) return; l = v.getUint32(p + 2, true); h = 6; } if (l < h || p + l > d.length) return; yield [s, d.subarray(p + h, p + l)]; p += l + (l & 1); }
}
interface Pict { w: number; h: number; bits: number; rows: Bytes[]; pal: Bytes[]; pat: Bytes[] }
/** Runs of single dots, of one colour, and of patterns eight dots wide. */
function bitmap(c: Pict): Blobby | null {
  const { w, h } = c; if (c.bits !== 8 || !w || !h || w * h > 4e7) return null; const px = new Uint8Array(w * h); let y = 0; const pat = join(c.pat), pal = join(c.pal);
  for (const s of c.rows) { const lines = view(s).getUint16(8, true), d = s.subarray(12); let p = 0; for (let r = 0; r < lines && y < h; r++, y++) { let x = 0; while (x < w && p < d.length) { const t = d[p] >> 6, n = d[p] & 63; p++; if (t === 3) { px.fill(d[p++], y * w + x, y * w + Math.min(w, x + n)); x += n; } else if (t === 1) { const k = (n << 8 | d[p]) * 8, a = d[p + 1] * 24; p += 2; for (let i = 0; i < k && x < w; i++) px[y * w + x++] = pat[a + (i & 7)] ?? 0; } else if (!t) { for (let i = 0; i < n && x < w; i++) px[y * w + x++] = d[p + i] ?? 0; p += n; } else return null; } } }
  const line = w + 3 & ~3, o = new Uint8Array(1078 + line * h), v = view(o); o[0] = 66; o[1] = 77; v.setUint32(2, o.length, true); v.setUint32(10, 1078, true); v.setUint32(14, 40, true); v.setInt32(18, w, true); v.setInt32(22, -h, true); v.setUint16(26, 1, true); v.setUint16(28, 8, true);
  for (let i = 0; i < 256; i++) { const g = pal.length ? 0 : i; o[54 + i * 4] = pal[i * 3 + 2] ?? g; o[55 + i * 4] = pal[i * 3 + 1] ?? g; o[56 + i * 4] = pal[i * 3] ?? g; } for (let r = 0; r < h; r++) o.set(px.subarray(r * w, r * w + w), 1078 + r * line); return { type: 'image/bmp', data: o };
}
const join = (l: Bytes[]) => { const o = new Uint8Array(l.reduce((a, b) => a + b.length, 0)); let n = 0; for (const b of l) { o.set(b, n); n += b.length; } return o; };

/** Rich text: paragraphs that point at a style, runs of text, tables, pictures. */
async function rich(list: Bytes[], images: Record<string, Blobby>, key: string): Promise<{ html: string; words: number }> {
  const styles = new Map<number, string>(); let out = '', para = '', open = false, style = '', words = 0, n = 0, meta: Bytes[] | undefined; const tables: { row: number }[] = []; let pic: Pict | undefined;
  const shut = () => { if (open) out += `<p style="${style}">${para || '&nbsp;'}</p>`; open = false; para = ''; };
  const show = (b: Blobby | null) => { if (!b) return; const k = `${key}-${n++}`; images[k] = b; para += `<img src="img:${k}" alt="" style="max-width:100%">`; open = true; };
  const drawn = async () => { if (pic) { const p = pic; pic = undefined; show(bitmap(p)); } if (meta) { const m = meta; meta = undefined; try { const g = await (await import('../vector-legacy/wmf.ts')).wmf(join(m)); if (g.svg) show({ type: 'image/svg+xml', data: new TextEncoder().encode(g.svg) }); } catch { /* the words around it stay */ } } };
  for (const d of list) for (const [s, r] of records(d)) { const v = view(r);
    if ((pic && ![150, 151, 152].includes(s)) || (meta && s !== 155)) await drawn();
    if (s === 129) { shut(); open = true; }
    else if (s === 130 && r.length >= 16) { const g = (p: number) => Math.min(6, v.getUint16(p, true) / 1440), left = g(10), first = g(14); styles.set(v.getUint16(0, true), `text-align:${['left', 'right', 'justify', 'center'][v.getUint16(2, true)] ?? 'left'};margin:${v.getUint16(6, true) ? .5 * v.getUint16(6, true) : 0}em 0 ${v.getUint16(8, true) ? .5 * v.getUint16(8, true) : 0}em ${Math.max(0, Math.min(left, 4) - 1).toFixed(2)}in;text-indent:${(left < 1 ? 0 : Math.max(first, 1) - left).toFixed(2)}in`); }
    else if (s === 131 && r.length >= 2) style = styles.get(v.getUint16(0, true)) ?? '';
    else if (s === 133 && r.length >= 4) { const t = text(r.subarray(4)), a = r[1]; if (!t) continue; open = true; words += t.trim().length; const c = `${r[0] === 1 || r[0] > 4 ? 'font-family:Helvetica,Arial,sans-serif;' : r[0] === 4 ? 'font-family:ui-monospace,Menlo,Courier New,monospace;' : 'font-family:Times New Roman,Times,serif;'}font-size:${Math.min(72, r[3] || 10)}pt;${a & 1 ? 'font-weight:700;' : ''}${a & 2 ? 'font-style:italic;' : ''}${a & 12 ? `text-decoration:${a & 4 ? 'underline' : ''} ${a & 8 ? 'line-through' : ''};` : ''}${r[2] && r[2] !== 1 && COLORS[r[2]] ? `color:${COLORS[r[2]]};` : ''}${a & 16 ? 'vertical-align:super;' : a & 32 ? 'vertical-align:sub;' : ''}white-space:pre-wrap`; para += `<span style="${c}">${esc(t.replace(/\r\n?/g, '\n'))}</span>`; }
    else if (s === 163) { shut(); tables.push({ row: -1 }); out += '<table style="border-collapse:collapse;margin:.5em 0">'; }
    else if (s === 164 && tables.length && r.length >= 6) { shut(); const t = tables[tables.length - 1]; if (t.row >= 0) out += '</td>'; if (r[0] !== t.row) { if (t.row >= 0) out += '</tr>'; out += '<tr>'; t.row = r[0]; } const W = Math.max(0, v.getUint16(4, true) - v.getUint16(2, true)) / 1440; out += `<td style="border:1px solid #ccc;padding:.25em .5em;vertical-align:top;${W && W < 9 ? `width:${W.toFixed(2)}in` : ''}"${r[12] > 1 ? ` rowspan="${r[12]}"` : ''}${r[13] > 1 ? ` colspan="${r[13]}"` : ''}>`; }
    else if (s === 165 && tables.length) { shut(); out += `${tables.pop()!.row >= 0 ? '</td></tr>' : ''}</table>`; }
    else if (s === 201) { shut(); out += '<hr>'; }
    else if (s === 149 && r.length >= 32) pic = { w: v.getUint16(16, true), h: v.getUint16(18, true), bits: v.getUint16(20, true), rows: [], pal: [], pat: [] };
    else if (pic && s === 150 && r.length > 12) pic.rows.push(r); else if (pic && s === 151) pic.pal.push(r); else if (pic && s === 152) pic.pat.push(r);
    else if (s === 159) meta = []; else if (meta && s === 155 && r.length > 4) meta.push(r.subarray(4, 4 + v.getUint16(0, true)));
  }
  await drawn(); shut(); while (tables.length) { const t = tables.pop()!; out += `${t.row >= 0 ? '</td></tr>' : ''}</table>`; } return { html: out.replace(/^(<p[^>]*>&nbsp;<\/p>)+|(<p[^>]*>&nbsp;<\/p>)+$/g, ''), words };
}

export async function notes({ bytes: b }: Input): Promise<Opened> {
  const v = view(b); if (b.length < 4096 || b[0] !== 0x1a || b[1]) throw new Error('This is not a Notes database.'); const H = 6, kind = v.getUint16(H, true);
  if (kind > 21) throw new Error('This database was saved by Notes 5 or newer, which packs its notes in a way that is not read here yet.');
  /* The table of names and the lists of places */
  const fits = (p: number) => { if (p < 512 || p + 64 > b.length || b[p] !== 1 || b[p + 1]) return false; const size = v.getUint32(p + 2, true), names = v.getUint16(p + 8, true), lists = v.getUint16(p + 10, true); return !!names && !!lists && lists < 4000 && 32 + 8 * lists + 12 * v.getUint16(p + 6, true) + 8 * names <= size + 16 && (v.getUint32(p + 32, true) & ~1) < b.length && b[v.getUint32(p + 32, true) & ~1] === 6; };
  let t = v.getUint32(H + 44, true); if (!fits(t)) { t = 0; for (let p = 512; p < b.length; p += 64) if (fits(p)) t = p; if (!t) throw new Error('This database is damaged: the list of its fields is not where it should be.'); }
  const count = v.getUint16(t + 8, true), lists = v.getUint16(t + 10, true), first = t + 32 + 8 * lists + 12 * v.getUint16(t + 6, true), words = first + 8 * count, field: { name: string; type: number; cls: number }[] = [];
  for (let i = 0; i < count; i++) { const p = first + 8 * i; if (p + 8 > b.length) break; const a = words + v.getUint16(p, true); field.push({ name: text(b.subarray(a, a + v.getUint16(p + 2, true))), type: b[p + 4], cls: b[p + 5] }); }
  const all: Note[] = [], head = kind < 20 ? 72 : 84; let gone = 0, broken = 0;
  for (let l = 0; l < lists; l++) { const at = v.getUint32(t + 32 + 8 * l, true) & ~1; if (at + 10 > b.length || b[at] !== 6) { broken++; continue; }
    for (let i = 0; i < 2045 && at + 14 + 4 * i <= b.length; i++) { const p = v.getUint32(at + 10 + 4 * i, true); if (!p || p === 0xffffffff || p + 64 > b.length) { if (p && p !== 0xffffffff) broken++; continue; } if (b[p] !== 4 || b[p + 1]) continue; const size = v.getUint32(p + 2, true), cls = v.getUint16(p + 40, true); if (size < head) { if (cls & 1) gone++; continue; }
      const n = v.getUint16(p + 50, true); let near = p + head + 8 * n, far = v.getUint32(p + 56, true); if (near > b.length) { broken++; continue; } const items: Item[] = [];
      for (let j = 0; j < n; j++) { const q = p + head + 8 * j, f = field[v.getUint16(q, true)], flags = v.getUint16(q + 2, true), len = v.getUint16(q + 4, true); let d: Bytes; if (flags & 0x100) { far += len; continue; } if (flags & 4) { d = b.subarray(near, near + len); near += len; } else { d = b.subarray(far, far + len); far += len; } if (!f) continue; let { cls, type } = f; if (!(flags & 8) && d.length >= 2) { type = d[0]; cls = d[1]; d = d.subarray(2); } items.push({ name: f.name, cls, type, d }); }
      all.push({ id: v.getUint32(p + 6, true), cls, items, made: date(v, p + 18) }); } }
  const info = text(b.subarray(H + 194, H + 194 + 128)).split('\n'), title = info[0].trim(), get = (n: Note, re: RegExp) => { for (const i of n.items) if (re.test(i.name)) { const x = value(i); if (x !== '') return x; } return ''; };
  /* One table for each form, with the fields its documents really have */
  const data = all.filter(n => n.cls & 1 && n.items.length), forms = new Map<string, Note[]>(); for (const n of data) { const f = String(get(n, /^form$/i)).split('|')[0].trim() || 'Documents', l = forms.get(f); l ? l.push(n) : forms.set(f, [n]); }
  const place = (n: Note) => { const x = n.items.find(i => i.cls === 3 && /^(doc_?number|sort\w*|topic_?number|order|sequence|number)$/i.test(i.name)); return x ? value(x) : get(n, /^(sort|doc_?number|topic_?number|topic)$/i); };
  for (const l of forms.values()) { const k = new Map(l.map(n => [n, place(n)])); if ([...k.values()].some(x => x !== '')) l.sort((x, y) => { const a = k.get(x)!, c = k.get(y)!; return typeof a === 'number' && typeof c === 'number' ? a - c : String(a).localeCompare(String(c), 'en', { numeric: true }); }); }
  const images: Record<string, Blobby> = {}, body = (n: Note, re = /^[^$]/) => { const l = n.items.filter(i => !i.cls && i.type === 1 && re.test(i.name)); return l.map(i => i.d); }, plain = (n: Note) => { let s = ''; for (const d of body(n)) for (const [k, r] of records(d)) if (k === 133) s += text(r.subarray(4)); else if (k === 129 && s) s += '\n'; return s.trim(); };
  const sheets: Sheet[] = [...forms].sort((x, y) => y[1].length - x[1].length).map(([name, l]) => {
    const cols: string[] = []; for (const n of l) for (const i of n.items) if (i.name[0] !== '$' && !/^form$/i.test(i.name) && !cols.includes(i.name) && (i.cls >= 3 && i.cls <= 5 || !i.cls && i.type === 1) && cols.length < 400) cols.push(i.name);
    const rows = l.slice(0, CAP).map(n => { const row: Cell[] = cols.map(() => ''); for (const i of n.items) { const c = cols.indexOf(i.name); if (c < 0) continue; if (i.cls) row[c] = value(i); else if (row[c] === '') { const s = plain({ ...n, items: n.items.filter(k => k.name === i.name) }); row[c] = s.length > 2000 ? s.slice(0, 2000) + '…' : s; } } return row; });
    const used = cols.map((_, c) => rows.some(r => r[c] !== '')); return { name, header: true, rows: [cols.filter((_, c) => used[c]), ...rows.map(r => r.filter((_, c) => used[c]))], total: l.length > CAP ? l.length : undefined };
  }).filter(s => s.rows[0].length);
  /* Databases of long texts read better as texts */
  const long = data.filter(n => plain(n).length > 200), files = data.flatMap(n => n.items).filter(i => i.name.toUpperCase() === '$FILE' && !i.cls && i.type === 3 && i.d.length > 36).map(i => { const w = view(i.d); return text(i.d.subarray(36, 36 + w.getUint16(6, true))).replace(/\n.*$/s, ''); });
  let doc: View | undefined; const about = all.filter(n => n.cls & 0x102), pages: string[] = []; let left = 3000;
  const page = async (n: Note, h: string, re?: RegExp) => { const r = await rich(body(n, re), images, String(n.id)); if (r.words || /<img/.test(r.html)) pages.push(`<section>${h ? `<h2>${esc(h)}</h2>` : ''}${r.html}</section>`); };
  if (long.length && long.length * 3 >= data.length) { for (const l of forms.values()) for (const n of l) { if (left-- <= 0) break; await page(n, String(get(n, /^(subject|title|topic|name|heading)$/i) || '')); } if (pages.length) doc = { kind: 'doc', html: pages.join('<hr>'), images }; }
  let front: View | undefined; if (about.length) { const keep = pages.splice(0); for (const n of about.sort((x, y) => (x.cls & 2 ? 0 : 1) - (y.cls & 2 ? 0 : 1))) await page(n, n.cls & 2 ? 'About this database' : 'Using this database', /^\$body$/i); if (pages.length) front = { kind: 'doc', html: pages.join('<hr>'), images }; pages.splice(0, pages.length, ...keep); }
  const design = all.filter(n => n.cls & 0x20c && n.items.length).map(n => [String(get(n, /^\$title$/i)).split('|')[0], n.cls & 4 ? 'form' : n.cls & 8 ? 'view' : 'agent'] as Cell[]).filter(r => r[0]), table: View | undefined = sheets.length ? { kind: 'table', sheets } : undefined, plan: View | undefined = design.length ? { kind: 'table', sheets: [{ name: 'Forms and views', header: true, rows: [['Name', 'Kind'], ...design] }] } : undefined;
  const ways = [doc && { name: 'Documents', view: doc }, table && { name: 'Fields', view: table }, front && { name: 'About', view: front }, plan && { name: 'Forms and views', view: plan }].filter(x => !!x); if (!ways.length) throw new Error(title ? `“${title}” is an empty Notes database.` : 'This Notes database is empty.');
  return { view: ways[0].view, also: ways.length > 1 ? ways.slice(1) : undefined, facts: { Title: title || undefined, Made: RELEASE[kind], Documents: data.length, Deleted: gone ? `${gone}, no longer in the file` : undefined, Attachments: files.length ? `${[...new Set(files)].slice(0, 12).join(', ')}: names only` : undefined, 'Not readable': broken ? `${broken} ${broken === 1 ? 'place' : 'places'} in the file` : undefined } };
}
