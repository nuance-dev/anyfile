// Records one after another: JSON lines, separated text, recutils, ham radio logs, metrics.
import { Xml } from '../../core/bytes.ts';
import type { Cell, Json, Opened } from '../../core/types.ts';
import { headed } from './delimited.ts';
import { CELLS, Columns, count, lines, notes, table, type Sheet, type Source } from './text.ts';

/** Whole numbers beyond 2^53 stay as written. */
export const json = (s: string): Json => JSON.parse(/[:[,\s]-?\d{16,}/.test(s) || /^-?\d{16,}/.test(s) ? s.replace(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?/g, m => m[0] !== '"' && /^-?\d{16,}$/.test(m) && !Number.isSafeInteger(+m) ? `"${m}"` : m) : s);
/** Values written one after another, over any number of lines. */
function* values(t: string): Generator<string> { let depth = 0, from = -1, str = false; for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); if (str) { if (c === 92) i++; else if (c === 34) str = false; continue; } if (c === 34) str = true; else if (c === 123 || c === 91) { if (!depth++) from = i; } else if (c === 125 || c === 93) { if (--depth === 0) yield t.slice(from, i + 1); if (depth < 0) depth = 0; } } }
const plain = (v: Json): v is { [k: string]: Json } => !!v && typeof v === 'object' && !Array.isArray(v);
const cell = (v: Json): Cell => v === null || typeof v !== 'object' ? v : !Array.isArray(v) ? JSON.stringify(v) : !v.length ? null : v.every(x => x !== null && typeof x !== 'object' && !/[,\n]/.test(String(x))) ? v.join(', ') : JSON.stringify(v);

export function jsonl(src: Source, seq = false): Opened {
  const t = src.text, all: Json[] = []; let bad = 0, n = 0, weight = 0, more = 0; const parts = seq ? t.split('\x1e') : lines(t);
  const take = (s: string) => { try { const v = json(s); all.push(v); weight += plain(v) ? Object.keys(v).length : Array.isArray(v) ? v.length : 1; return true; } catch { return false; } };
  for (const l of parts) { const s = l.trim(); if (!s) continue; if (weight > CELLS / 2) { more++; continue; } n++; if (!take(s) && ++bad > 20 && bad > n / 2) break; }
  if (bad > all.length || !all.length) { all.length = bad = weight = 0; for (const s of values(t)) { if (!take(s)) bad++; if (weight > CELLS / 2) break; } if (all.length < 2) throw new Error('This is not a list of JSON values'); }
  if (all.length === 1 && !plain(all[0])) throw new Error('This is a single JSON value'); const c = new Columns(), objs = all.filter(plain).length; const facts = { Records: count(all.length + more), 'Unreadable lines': bad || undefined }; let sheet: Sheet;
  if (objs > all.length / 2) {
    // Objects inside open into their own columns while there is room for them.
    const deep = (o: { [k: string]: Json }, p: string, r: [string, Cell][], lvl: number) => { for (const k in o) { const v = o[k]; if (plain(v) && lvl < 3 && Object.keys(v).length && Object.keys(v).length <= 24 && c.names.length < 150) deep(v, p + k + '.', r, lvl + 1); else r.push([p + k, cell(v)]); } return r; };
    for (const v of all) c.add(plain(v) ? deep(v, '', [], 0) : [['', cell(v)]]); sheet = c.sheet('Records', c.names);
  } else if (all.every(Array.isArray)) sheet = { name: 'Records', rows: (all as Json[][]).map(r => r.map(cell)), header: undefined }; else sheet = { name: 'Records', header: false, rows: all.map(v => [cell(v)]) };
  if (more) sheet.total = all.length + more; const o = table([sheet], facts, src, 'jsonl'), tree = { name: 'Tree', view: { kind: 'tree' as const, root: all.slice(0, 5000) as Json } }; o.also = [tree, ...(o.also ?? [])];
  // Conversations and other nested records make a poor table.
  const heavy = all.slice(0, 50).filter(plain), inner = heavy.reduce((a, r) => a + Object.values(r).filter(v => Array.isArray(v) && v.some(x => x && typeof x === 'object')).length, 0); if (objs === all.length && inner >= heavy.length && c.names.length <= 3) return { ...o, view: tree.view, also: [{ name: 'Table', view: o.view }, ...o.also.slice(1)] }; return o;
}

/** Unicode separated values, and the same idea with the ASCII control characters made for it. */
export function usv(src: Source): Opened {
  const pick = (a: string, b: string) => src.text.includes(a) ? a : b, U = pick('\u241f', '\x1f'), R = pick('\u241e', '\x1e'), G = pick('\u241d', '\x1d'), F = pick('\u241c', '\x1c'), sheets: Sheet[] = []; if (!src.text.includes(U) && !src.text.includes(R)) throw new Error('No separators were found');
  const tidy = (s: string) => s.replace(/^\ufeff|[\u2417\u2404\x17\x04]/g, '').replace(/\u241b([\s\S])/g, '$1').trim(); let n = 0;
  for (const f of src.text.split(F)) for (const g of f.split(G)) { const rows = g.split(R).filter(r => tidy(r) !== '' || r.includes(U)).map(r => { const u = r.split(U).map(tidy); if (u.length > 1 && u[u.length - 1] === '') u.pop(); return u; }); if (rows.length) { const h = headed(rows); n += rows.length - +h; sheets.push({ name: `Group ${sheets.length + 1}`, rows, header: h }); } }
  if (sheets.length === 1) sheets[0].name = 'Table'; return table(sheets.slice(0, 200), { Rows: count(n), Groups: sheets.length > 1 ? sheets.length : undefined }, src);
}

export function rec(src: Source): Opened {
  const sheets = new Map<string, Columns>(), said: string[] = []; let kind = 'Records', now: [string, Cell][] = []; const flush = () => { if (!now.length) return; if (now[0][0][0] === '%') { const t = now.find(x => x[0] === '%rec'); if (t) kind = String(t[1]).split(/\s/)[0]; const d = now.find(x => x[0] === '%doc'); if (d) said.push(`${kind}: ${String(d[1]).trim()}`); } else { let c = sheets.get(kind); if (!c) sheets.set(kind, c = new Columns()); const m = new Map<string, Cell>(); for (const [k, v] of now) m.set(k, m.has(k) ? `${m.get(k)}\n${v}` : v); c.add(m); } now = []; };
  let join = false; for (const l of lines(src.text)) {
    if (join) { const p = now[now.length - 1]; join = l.endsWith('\\'); p[1] = String(p[1]) + (join ? l.slice(0, -1) : l); continue; } if (l[0] === '#') continue; if (!l.trim()) { flush(); continue; }
    if (l[0] === '+' && now.length) { const p = now[now.length - 1]; p[1] = `${p[1]}${p[1] === '' ? '' : '\n'}${l.replace(/^\+ ?/, '')}`; continue; } const m = /^(%?[A-Za-z][\w%]*):[ \t]?(.*)$/.exec(l); if (!m) throw new Error('This is not a record file'); join = m[2].endsWith('\\'); now.push([m[1], join ? m[2].slice(0, -1) : m[2]]);
  }
  flush(); if (!sheets.size) throw new Error('There are no records here'); return table([...[...sheets].map(([k, c]) => c.sheet(k)), ...notes(said)], { Records: count([...sheets.values()].reduce((a, c) => a + c.rows.length, 0)) }, src);
}

const HAM: Record<string, string> = { CALL: 'Call', QSO_DATE: 'Date', TIME_ON: 'Time', BAND: 'Band', FREQ: 'MHz', MODE: 'Mode', RST_SENT: 'Sent', RST_RCVD: 'Received', NAME: 'Name', QTH: 'Place', GRIDSQUARE: 'Grid', COUNTRY: 'Country', COMMENT: 'Comment', TX_PWR: 'Watts', FREQ_RX: 'MHz received', BAND_RX: 'Band received', TIME_OFF: 'Ended', QSO_DATE_OFF: 'End date', DXCC: 'DXCC', IOTA: 'Island', SOTA_REF: 'Summit', CQZ: 'CQ zone', ITUZ: 'ITU zone', QSLMSG: 'Card message', OPERATOR: 'Operator', STATION_CALLSIGN: 'Station', MY_GRIDSQUARE: 'My grid', CONTEST_ID: 'Contest', SRX: 'Received number', STX: 'Sent number' }, FRONT = Object.values(HAM).slice(0, 12);
const when = (k: string, v: string) => /DATE/.test(k) && /^\d{8}$/.test(v) ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6)}` : /^TIME_/.test(k) && /^\d{4}(\d\d)?$/.test(v) ? v.match(/../g)!.join(':') : v;
function ham(list: [string, string][][], head: [string, string][], src: Source, lang?: string): Opened { if (!list.length) throw new Error('There are no contacts in this log'); const c = new Columns(FRONT); for (const q of list) { c.add(q.map(([k, v]) => [HAM[k] ?? (/^APP_/.test(k) ? k : k[0] + k.slice(1).replace(/_/g, ' ').toLowerCase()), when(k, v)])); if (c.full) break; } const h = Object.fromEntries(head); return table([c.sheet('Contacts')], { Contacts: count(list.length), 'Written by': h.PROGRAMID || undefined, Station: list[0].find(x => x[0] === 'STATION_CALLSIGN')?.[1] }, src, lang); }
export function adif(src: Source): Opened {
  // Lengths count characters or bytes depending on who wrote the file; the next "<" settles it.
  const t = src.text, re = /<([A-Za-z_]\w*)(?::(\d+)(?::[^>]*)?)?>/g, list: [string, string][][] = []; let head: [string, string][] = [], now: [string, string][] = [], m: RegExpExecArray | null;
  while ((m = re.exec(t))) { const k = m[1].toUpperCase(); if (k === 'EOH') { head = now; now = []; } else if (k === 'EOR') { if (now.length) list.push(now); now = []; } else if (m[2]) { const n = Math.min(+m[2], t.length - re.lastIndex); now.push([k, t.slice(re.lastIndex, re.lastIndex + n).trim()]); re.lastIndex += n; } }
  if (now.some(x => x[0] === 'CALL')) list.push(now); return ham(list, head, src);
}
export function adx(src: Source): Opened { const x = Xml.parse(src.text).find('ADX'); if (!x) throw new Error('This is not a radio log'); const f = (n?: Xml): [string, string][] => (n?.nodes ?? []).map(k => [(k.attr.FIELDNAME ?? k.tag).toUpperCase(), k.text.trim()]); return ham((x.one('RECORDS')?.of('RECORD') ?? []).map(f), f(x.one('HEADER')), src, 'xml'); }
export function cabrillo(src: Source): Opened {
  const info: [string, string][] = [], q: string[][] = []; if (!/^\s*START-OF-LOG:/i.test(src.text)) throw new Error('This is not a contest log'); for (const l of lines(src.text)) { const m = /^(X-)?([A-Z-]+): *(.*)$/i.exec(l.trim()); if (!m || /^(START|END)-OF-LOG$/i.test(m[2])) continue; if (/^QSO$/i.test(m[2])) q.push(m[3].trim().split(/\s+/)); else info.push([m[2].toUpperCase(), m[3]]); }
  if (!q.length) throw new Error('There are no contacts in this log'); const w = Math.max(...q.map(r => r.length)), ex = (w - 6) >> 1, more = w - 6 - ex * 2, names = w >= 8 ? ['kHz', 'Mode', 'Date', 'Time', 'Call', ...Array.from({ length: ex }, (_, i) => i ? ex > 2 ? `Sent exchange ${i}` : 'Sent exchange' : 'Sent'), 'Worked', ...Array.from({ length: ex }, (_, i) => i ? ex > 2 ? `Received exchange ${i}` : 'Received exchange' : 'Received'), ...Array.from({ length: more }, () => 'Transmitter')] : null;
  const h = Object.fromEntries(info); return table([{ name: 'Contacts', header: !!names, rows: [...(names ? [names] : []), ...q.map(r => { const o = r.slice(); if (names && /^\d{4}$/.test(o[3])) o[3] = `${o[3].slice(0, 2)}:${o[3].slice(2)}`; return o; })] }, { name: 'Station', header: false, rows: info.filter(x => x[1]) }], { Contest: h.CONTEST, Call: h.CALLSIGN, Contacts: count(q.length), Score: h['CLAIMED-SCORE'] }, src);
}

export function prometheus(src: Source): Opened {
  const help = new Map<string, string>(), type = new Map<string, string>(), rows: Cell[][] = []; let bad = 0; const un = (s: string) => s.replace(/\\(.)/g, (_, c) => c === 'n' ? '\n' : c);
  for (const l of lines(src.text)) { if (!l.trim()) continue; const c = /^#\s*(HELP|TYPE|UNIT|EOF)\s*(\S*)\s*(.*)$/.exec(l); if (c) { if (c[1] === 'HELP') help.set(c[2], un(c[3])); if (c[1] === 'TYPE') type.set(c[2], c[3].trim()); continue; } if (l[0] === '#') continue; const m = /^\s*([a-zA-Z_:][\w:.]*)\s*(?:\{((?:[^"}]|"(?:[^"\\]|\\.)*")*)\})?\s*([-+]?(?:[\d.]+(?:e[-+]?\d+)?|inf|nan))\s*(-?[\d.]+)?/i.exec(l); if (!m) { bad++; continue; } const base = type.has(m[1]) ? m[1] : m[1].replace(/_(sum|count|bucket|total|created|info)$/, ''); rows.push([m[1], [...(m[2] ?? '').matchAll(/([\w.]+)\s*=\s*"((?:[^"\\]|\\.)*)"/g)].map(x => `${x[1]}=${un(x[2])}`).join('  ') || null, m[3], type.get(base) ?? null, help.get(base) ?? null, m[4] ?? null]); }
  if (!rows.length || bad > rows.length) throw new Error('No measurements were found'); const names = ['Metric', 'Labels', 'Value', 'Type', 'About', 'Time'], used = names.map((_, c) => rows.some(r => r[c] !== null)); return table([{ name: 'Metrics', header: true, rows: [names, ...rows].map(r => r.filter((_, i) => used[i])) }], { Metrics: count(new Set(rows.map(r => r[0])).size), Values: count(rows.length) }, src);
}

export function influx(src: Source): Opened {
  const sheets = new Map<string, Columns>(); let n = 0, bad = 0; const un = (s: string) => s.replace(/\\([,= "\\])/g, '$1'), kv = (s: string): [string, string][] => (s.match(/(?:[^\\,"]|\\.|"(?:[^"\\]|\\.)*")+/g) ?? []).map(p => { const m = /^((?:[^\\=]|\\.)+)=([\s\S]*)$/.exec(p); return m ? [un(m[1]), m[2]] : ['', p]; });
  const kind = (v: string): Cell => v[0] === '"' ? v.slice(1, -1).replace(/\\(["\\])/g, '$1') : /^-?\d+[iu]$/.test(v) ? v.slice(0, -1) : /^(t|true)$/i.test(v) ? true : /^(f|false)$/i.test(v) ? false : v;
  const time = (s?: string): Cell => { if (!s) return null; const d = s.replace('-', '').length, ms = d >= 18 ? +s / 1e6 : d >= 15 ? +s / 1e3 : d >= 12 ? +s : +s * 1000, x = new Date(ms); return Number.isFinite(x.getTime()) && ms > 1e11 ? x.toISOString().replace('T', ' ').replace(/\.000Z$|Z$/, '') : s; };
  for (const l of lines(src.text)) { if (!l.trim() || l[0] === '#') continue; const m = /^((?:[^\\, ]|\\.)+)((?:,(?:[^\\ ]|\\.)+)?) +((?:[^\\ "]|\\.|"(?:[^"\\]|\\.)*")+)(?: +(-?\d+))?\s*$/.exec(l); if (!m || !m[3].includes('=')) { if (++bad > 5 && bad > n) break; continue; } const k = un(m[1]); let c = sheets.get(k); if (!c) sheets.set(k, c = new Columns(['Time'])); c.add([['Time', time(m[4])], ...kv(m[2].slice(1)).map(([a, b]): [string, Cell] => [a, un(b)]), ...kv(m[3]).map(([a, b]): [string, Cell] => [a, kind(b)])]); if (++n > 1e6) break; }
  if (!n || bad > n) throw new Error('No measurements were found'); return table([...sheets].slice(0, 200).map(([k, c]) => c.sheet(k)), { Points: count(n), Measurements: sheets.size }, src);
}
