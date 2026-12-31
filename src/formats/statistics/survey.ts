// Smaller statistics programs: Statistica, EViews, gretl, EpiData, Minitab.
import { Reader, Xml, ascii, decodeText, inflate } from '../../core/bytes.ts';
import type { Bytes, Cell, Opened } from '../../core/types.ts';
import { decoder, framed, guess, room, type Var } from './frame.ts';

const damaged = (what: string) => new Error(`This ${what} file is damaged.`);
const number = (s: string): Cell => { const t = s.trim(); return t === '' || t === 'NA' || t === '.' ? null : /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t) ? +t : t; };

/** Names pasted from a chart keep its codes for font and place. */
const bare = (s: string) => s.startsWith('!~') ? s.slice(2).replace(/\\(F[A-Z]\d*,*|j[a-z]|[a-z]\d+,[^\\]*\\,?|[A-Z]{2}\d*,+)/g, '').trim() : s;
/** Statistica 6 and later: rows of doubles, then one record for each variable with its words for numbers. */
export function sta(b: Bytes): Opened {
  if (ascii(b, 0, 3) === 'CSS' || b[0] !== 0x80) throw new Error('This Statistica file is from a version that cannot be read.');
  const r = new Reader(b); r.seek(236); const k = r.u32(), n = r.u32(), nameLen = r.u32(); r.skip(4); const wide = r.u32(); if (!k || k > 1e5 || wide !== 8 * k + 4 + nameLen) throw new Error('This Statistica file holds column types that cannot be read.');
  const have = Math.min(n, Math.floor((b.length - 256) / wide)), read = room(have, k), vars: { at: number; name: Bytes; label: Bytes; codes: [number, Bytes][] }[] = [];
  let p = 256 + n * wide; const mark = [0, 1, 0, 0, 0, 2]; for (; p < b.length - 40 && vars.length < k; p++) {
    let i = 0; while (i < 6 && b[p + i] === mark[i]) i++; if (i < 6) continue; const nm = b.subarray(p + 7, p + 7 + b[p + 6]), q = p + 7 + b[p + 6], label = b.subarray(q + 1, q + 1 + b[q]), codes: [number, Bytes][] = []; let e = q + 21 + b[q] + 8;
    if (e + 4 <= b.length) { const c = r.seek(e).u32(); e += 4; if (c < 1e5) try { r.seek(e); for (let j = 0; j < c; j++) { const v = r.f64(), t = r.bytes(r.u8()); r.skip(r.u8()); codes.push([v, t]); } e = r.pos; } catch { codes.length = 0; } } vars.push({ at: p, name: nm, label, codes }); p = Math.max(p + 6, e - 1);
  }
  if (vars.length < k && have === n) throw damaged('Statistica'); const text = decoder(guess(vars.flatMap(v => [v.name, v.label, ...v.codes.map(c => c[1])])));
  const out = Array.from({ length: k }, (_, c): Var => { const v = vars[c], values: Cell[] = []; for (let i = 0; i < read; i++) { const x = r.v.getFloat64(256 + nameLen + i * wide + 8 * c, true); values.push(x !== x || x === -999999998 ? null : x); } return { name: v ? bare(text(v.name)) : `Var${c + 1}`, label: v ? bare(text(v.label)) : '', codes: v?.codes.length ? new Map(v.codes.map(([a, t]) => [a, text(t)])) : undefined, values }; });
  if (nameLen) { const names = Array.from({ length: read }, (_, i): Cell => text(b.subarray(256 + i * wide, 256 + i * wide + nameLen)).replace(/\0.*$/s, '').trim() || null); if (names.some(Boolean)) out.unshift({ name: 'Case', values: names }); }
  // Statistica starts every sheet at ten columns; the ones never filled are not data.
  while (out.length > 1 && /^(Var|Zmn)\d+$/.test(out[out.length - 1].name) && out[out.length - 1].values.every(v => v === null)) out.pop();
  return framed([{ name: 'Data', vars: out, n: have, read }], have < n ? { Note: 'The end of this file is missing' } : {});
}

/** EViews, the workfile that most of the world's homework is in. */
export function wf1(b: Bytes): Opened {
  if (ascii(b, 0, 21) !== 'New MicroTSP Workfile') throw new Error('This EViews workfile uses a newer storage that cannot be read.');
  const r = new Reader(b), head = r.seek(80).i64(), k = r.seek(114).i32() - 1, freq = r.seek(124).i16(), year = r.seek(128).i32(), part = r.seek(132).i16(), n = r.seek(140).i32(); if (k < 0 || k > 1e5 || n < 0 || head < 0 || head + 26 + k * 70 > b.length) throw damaged('EViews');
  const vars: Var[] = [], other = new Map<string, number>(); const read = room(n, Math.max(1, k)); let odd = 0;
  for (let i = 0; i < k; i++) {
    const p = head + 26 + i * 70, code = r.seek(p + 62).i16(), name = r.seek(p + 22).text(32, 'windows-1252'), at = r.seek(p + 14).i64(); if (code !== 44) { if (code !== 43 && name) other.set(name, code); continue; } if (at <= 0 || at + 22 > b.length) { odd++; continue; }
    const m = r.seek(at).i32(); if (m !== n || at + 22 + 8 * n > b.length || r.seek(p + 10).i32() !== 8 * n) { odd++; continue; } const values: Cell[] = []; for (let j = 0; j < read; j++) { const v = r.v.getFloat64(at + 22 + 8 * j, true); values.push(v === 1e-37 || v !== v ? null : v); }
    if (name === 'RESID' && values.every(v => v === null)) continue; vars.push({ name, values });
  }
  if (!vars.length) throw new Error(odd ? 'The series in this EViews workfile are packed in a way that cannot be read.' : 'This EViews workfile has no series.');
  const y = year > 1000 && year < 3000, when = (i: number): Cell => { if (freq === 1) return y ? String(year + i) : i + 1; if ((freq === 4 || freq === 12 || freq === 2) && y) { const t = Math.max(0, part - 1) + i, u = t % freq + 1; return `${year + Math.floor(t / freq)}${{ 2: 'S', 4: 'Q', 12: 'M' }[freq]}${freq === 12 ? String(u).padStart(2, '0') : u}`; } return i + 1; };
  vars.unshift({ name: 'obs', values: Array.from({ length: read }, (_, i) => when(i)) }); const f = framed([{ name: 'Workfile', vars, n, read }], { Columns: vars.length - 1, Sampled: y ? ({ 1: 'Yearly', 2: 'Half-yearly', 4: 'Quarterly', 12: 'Monthly' } as Record<number, string>)[freq] : undefined, 'Other objects': other.size || undefined, Note: odd ? `${odd} series could not be read` : undefined }); if (f.view.kind === 'table') f.view.sheets.length = 1; return f;
}

/** gretl: XML, usually compressed. */
export async function gdt(b: Bytes): Promise<Opened> {
  const x = b[0] === 0x1f ? await inflate(b, 'gzip', 5e8) : b, root = Xml.parse(decodeText(x)).find('gretldata'); if (!root) throw damaged('gretl'); if (root.attr.binary === 'true') throw new Error('The numbers of this gretl file are kept in another file.');
  const defs = root.find('variables')?.of('variable') ?? [], obs = root.find('observations')?.of('obs') ?? [], miss = root.find('observations')?.attr.missval, read = room(obs.length, defs.length + 1), tables = new Map<string, Map<Cell, string>>(); if (!defs.length) throw damaged('gretl');
  for (const t of root.find('string-tables')?.of('valstrings') ?? []) { const m = new Map<Cell, string>(); let i = 0; for (const s of t.text.matchAll(/"((?:[^"\\]|\\.)*)"|(\S+)/g)) m.set(++i, (s[1] ?? s[2]).replace(/\\(.)/g, '$1')); tables.set(t.attr.owner, m); }
  const rows = obs.slice(0, read).map(o => o.text.trim().split(/\s+/)), vars = defs.map((d, c): Var => ({ name: d.attr.name, label: d.attr.label, codes: tables.get(d.attr.name), values: rows.map(r => r[c] === undefined || r[c] === miss || r[c] === '-999' && !miss ? null : number(r[c])) })), freq = +root.attr.frequency || 1, [a, s = '1'] = (root.attr.startobs ?? '1').split(/[:.]/), series = root.attr.type === 'time-series';
  const first = obs.some(o => o.attr.label) ? obs.slice(0, read).map((o): Cell => o.attr.label ?? null) : series && /^\d+$/.test(a) && [1, 4, 12, 24].includes(freq) ? rows.map((_, i): Cell => freq === 1 ? String(+a + i) : `${+a + Math.floor((+s - 1 + i) / freq)}:${freq === 4 ? (+s - 1 + i) % freq + 1 : String((+s - 1 + i) % freq + 1).padStart(2, '0')}`) : null; if (first) vars.unshift({ name: '', values: first });
  return framed([{ name: root.attr.name || 'Data', vars, n: obs.length, read }], { Columns: defs.length, Sampled: series ? ({ 1: 'Yearly', 4: 'Quarterly', 12: 'Monthly' } as Record<number, string>)[freq] : undefined, About: root.find('description')?.text.trim().split('\n')[0].slice(0, 160) || undefined });
}

/** EpiData's current files, one table for each form. */
export function epx(b: Bytes): Opened {
  const root = Xml.parse(decodeText(b)).find('EpiData'); if (!root) throw damaged('EpiData'); const comma = root.attr.decimalSeparator ?? root.find('Settings')?.attr.decimalSeparator ?? ',', sets = new Map<string, Map<Cell, string>>();
  const say = (x?: Xml) => x?.find('Text')?.text ?? x?.text ?? ''; for (const s of root.all('ValueLabelSet')) sets.set(s.attr.id, new Map(s.of('ValueLabel').map(v => [number(v.attr.value.replace(comma, '.')), (v.one('Label')?.text ?? '').trim()])));
  const frames = root.all('DataFile').map(d => {
    const fields = d.all('Field'), recs = d.find('Records')?.of('Record') ?? [], read = room(recs.length, fields.length), cols = new Map(fields.map((f, i) => [f.attr.id, i])), vars = fields.map((f): Var => ({ name: f.attr.id, label: say(f.one('Question')).trim(), type: (f.attr.type ?? '').replace(/^ft/, '').replace(/([a-z])([A-Z])/g, '$1 $2'), codes: sets.get(f.attr.valueLabelRef), values: new Array(read).fill(null) })), num = fields.map(f => /Integer|Float|AutoInc/.test(f.attr.type));
    for (let i = 0; i < read; i++) for (const m of recs[i].text.matchAll(/([\w.]+)=("(?:[^"]|"")*"|[^;]*)(?:;|$)/g)) { const c = cols.get(m[1]); if (c === undefined) continue; const v = m[2][0] === '"' ? m[2].slice(1, -1).replaceAll('""', '"') : m[2]; vars[c].values[i] = v === '' ? null : num[c] ? number(v.replace(comma, '.')) : v; }
    return { name: say(d.one('Caption')).trim() || d.attr.id || 'Data', vars, n: recs.length, read };
  }).filter(f => f.vars.length); if (!frames.length) throw new Error('This EpiData file has no forms.'); return framed(frames);
}

/** EpiData 3 and Epi Info: field cards on top, then fixed columns folded at 80 characters. */
export function rec(b: Bytes): Opened {
  const raw = decoder(guess([b]))(b), lines = raw.replace(/\x1a[\s\S]*$/, '').split(/\r?\n/), k = parseInt(lines[0]); if (!(k > 0 && k < 5000) || lines.length <= k) throw damaged('EpiData');
  const defs = lines.slice(1, k + 1).map(l => { const m = /^(.)(\S+)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)\s?(.*)$/.exec(l); if (!m) throw damaged('EpiData'); return { name: m[2], type: +m[8], w: +m[9], label: m[11].trim() }; }), use = defs.map((d, i) => ({ ...d, i })).filter(d => d.w > 0), wide = use.reduce((a, d) => a + d.w, 0); if (!use.length || wide > 1e5) throw damaged('EpiData');
  const vars = use.map((d): Var => ({ name: d.name, label: d.label.replace(new RegExp(`^${d.name}\\s+`, 'i'), ''), type: d.type === 0 || d.type > 100 || d.type === 6 ? 'Number' : d.type === 5 ? 'Yes/No' : [2, 10, 11, 16].includes(d.type) ? 'Date' : 'Text', values: [] })), max = room(lines.length, use.length); let n = 0, line = '';
  for (let i = k + 1; i < lines.length; i++) { const l = lines[i]; if (!l && !line) continue; const end = l.slice(-1); line += /[!^?]/.test(end) ? l.slice(0, -1) : l; if (line.length < wide && i < lines.length - 1) continue; if (line.length < wide) break; if (end !== '?' && end !== '^') { if (n < max) { let p = 0; use.forEach((d, c) => { const s = line.slice(p, p += d.w).trim(); vars[c].values.push(vars[c].type === 'Number' ? number(s) : s || null); }); } n++; } line = ''; }
  return framed([{ name: 'Data', vars, n, read: Math.min(n, max) }], { Title: lines[0].replace(/^\s*\d+(\s+1)?\s*(VLAB)?/, '').replace(/^\s*Filelabel:/i, '').trim() || undefined });
}

/** Minitab's portable worksheet: printed numbers, five to a line. */
export function mtp(b: Bytes): Opened {
  const l = decodeText(b).split(/\r?\n/).map(x => x.replace(/\s*\.?\s*$/, m => m.includes('.') && /\s\.\s*$/.test(x) ? '' : m)); if (!/^Minitab Portable Worksheet/i.test(l[0])) throw damaged('Minitab'); const cols: { name: string; kind: number; values: Cell[] }[] = [];
  for (let i = 1; i < l.length;) {
    const m = /^%\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s?(.*)$/.exec(l[i++]); if (!m) continue; const type = +m[1], id = +m[2], n = +m[3], digits = +m[4], values: Cell[] = []; let body: string[] = []; while (i < l.length && l[i][0] !== '%') body.push(l[i++]);
    if (digits > 0) { body = body.map(s => s.padEnd(80)); const w = digits, per = Math.max(1, Math.floor(80 / w)), all = body.map(s => s.slice(0, per * w)).join(''); for (let j = 0; j < n && j * w < all.length; j++) values.push(all.slice(j * w, (j + 1) * w).trim() || null); } else for (const s of body.join(' ').match(/[-+]?\d+\.?\d*(?:E[-+]?\d+)?|\*/gi) ?? []) { if (values.length >= n) break; const v = +s; values.push(s === '*' || Math.abs(v) > 1.2e30 ? null : +v.toPrecision(8)); }
    cols.push({ name: m[5].trim() || (type === 2 ? `K${id}` : type === 4 ? `M${id}` : `C${id}`), kind: type, values });
  }
  if (!cols.length) throw new Error('This Minitab worksheet is empty.'); const n = Math.max(...cols.map(c => c.values.length)); return framed([{ name: 'Worksheet', vars: cols.map(c => ({ name: c.name, values: c.values })), n, read: n }], { 'Made with': /Release\s+[\d.]+/.exec(l[0])?.[0] });
}
