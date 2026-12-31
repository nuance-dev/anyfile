// AutoCAD's small support files: line types (LIN), hatch patterns (PAT) and plot style tables (CTB, STB).
import { ascii, decodeText, inflate } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { ACI } from './aci.ts';
import { at, canvas, dash, type Mark, mul, move, PAPER, type Path, rgbOf, SANS, Sheet, turn } from './draw.ts';
import { type Family, hatch } from './hatch.ts';
import { em, write } from './letters.ts';

const face = { font: SANS }, GREY = '#8b919c', INK = '#f4f4f5', fit = (on: Sheet, s: string, x: number, y: number, h: number, max: number, color: string, w = false) => { let t = s; if (em(t) / .716 * h > max) { while (t && em(t + '…') / .716 * h > max) t = t.slice(0, -1); t = t.trimEnd() + '…'; } write(on, t, [h, 0, 0, h, x, y], face, color); return w ? em(t) / .716 * h : 0; };

export function lin(b: Bytes): Opened {
  const rows: { name: string; about: string; pat: number[]; marks: { at: number; s: string; k: number; r: number; x: number; y: number; up: boolean; shape: boolean }[] }[] = []; let one: (typeof rows)[0] | null = null;
  for (const raw of decodeText(b).split(/\r?\n/)) {
    const l = raw.trim(); if (!l || l[0] === ';') continue; if (l[0] === '*') { const i = l.indexOf(','); one = { name: (i < 0 ? l.slice(1) : l.slice(1, i)).trim(), about: i < 0 ? '' : l.slice(i + 1).trim(), pat: [], marks: [] }; rows.push(one); continue; }
    if (!one || !/^A\s*,/i.test(l)) { if (!one || rows.length < 2 && !one.pat.length) throw new Error('not a line type file'); continue; }
    for (const m of l.slice(l.indexOf(',') + 1).matchAll(/\[([^\]]*)\]|([-+.\de]+)/gi)) { if (m[2] !== undefined) { const v = parseFloat(m[2]); if (Number.isFinite(v)) one.pat.push(v); continue; }
      const text = /^\s*"([^"]*)"/.exec(m[1]), q = (text ? m[1].slice(text[0].length) : m[1]).split(','), v = (c: string) => { const s = q.find(p => new RegExp(`^\\s*${c}\\s*=`, 'i').test(p)); return s ? parseFloat(s.slice(s.indexOf('=') + 1)) || 0 : undefined; }; one.marks.push({ at: Math.max(0, one.pat.length - 1), s: text ? text[1] : q[0].trim(), k: v('S') ?? 1, r: (v('A') ?? v('R') ?? v('U') ?? 0) * Math.PI / 180, x: v('X') ?? 0, y: v('Y') ?? 0, up: v('U') !== undefined, shape: !text }); }
  }
  const real = rows.filter(r => r.name); if (!real.length || !real.some(r => r.pat.length)) throw new Error('not a line type file'); if (real.length > 2000) real.length = 2000;
  const on = new Sheet(), W = 70, X = 26; let shapes = 0;
  real.forEach((r, i) => {
    const y = -i * 3.4, full = r.pat.reduce((a, c) => a + Math.abs(c), 0), k = full > 0 ? Math.min(W / full / 5, 12) : 1, about = r.about.replace(/[_.\-\s|=]{4,}.*$/, '').trim(); const down = about && about.toLowerCase() !== r.name.toLowerCase();
    fit(on, r.name, 0, y + (down ? .15 : -.45), .9, X - 2, INK); if (down) fit(on, about, 0, y - 1.05, .6, X - 2, GREY);
    const marks: Mark[] = r.marks.map(m => ({ at: m.at, draw: p => { const h = m.k * k, q = mul(mul(p, move(m.x * k, m.y * k)), turn(m.r)); if (m.shape) { shapes++; on.line([0, ...at(q, 0, h), 1, ...at(q, h, 0), 1, ...at(q, 0, -h), 1, ...at(q, -h, 0), 3], INK); } else write(on, m.s, mul(q, [h, 0, 0, h, 0, 0]), { font: null }, INK); } }));
    on.line(r.pat.length > 1 ? dash([0, X, y, 1, X + W, y], r.pat.map(p => p * k), marks) : [0, X, y, 1, X + W, y], INK, -1.4);
  });
  return { view: canvas([on.page()]), facts: { 'Line types': real.length, 'Shapes drawn as': shapes ? 'diamonds' : undefined } };
}

export function pat(b: Bytes): Opened {
  if (/^(8BPT|GPAT)/.test(ascii(b, 0, 4)) || ascii(b, 20, 4) === 'GPAT' || b.subarray(0, 2000).includes(0) && b[0] > 127 === false && b[1] !== 0) throw new Error('not a hatch pattern file');
  const all: { name: string; about: string; lines: number[][] }[] = []; let one: (typeof all)[0] | null = null;
  for (const raw of decodeText(b).split(/\r?\n/)) { const l = raw.replace(/;.*$/, '').trim(); if (!l) continue; if (l[0] === '*') { const i = l.indexOf(','); one = { name: (i < 0 ? l.slice(1) : l.slice(1, i)).trim(), about: i < 0 ? '' : l.slice(i + 1).trim(), lines: [] }; all.push(one); continue; } const v = l.split(',').map(Number); if (!one || v.length < 5 || v.slice(0, 5).some(x => !Number.isFinite(x))) { if (!all.some(p => p.lines.length)) throw new Error('not a hatch pattern file'); continue; } one.lines.push(v.filter(Number.isFinite)); }
  const real = all.filter(p => p.lines.length).slice(0, 1500); if (!real.length) throw new Error('not a hatch pattern file');
  const on = new Sheet(), S = 10, across = Math.max(1, Math.min(12, Math.ceil(Math.sqrt(real.length * 1.7)))), budget = { left: 900000 };
  real.forEach((p, i) => {
    // Close enough to see the pattern, far enough to see it repeat.
    const steps = p.lines.map(l => { const dashes = l.slice(5).reduce((a, c) => a + Math.abs(c), 0); return Math.max(Math.abs(l[4]), dashes ? Math.min(dashes, Math.abs(l[4]) * 8) : 0) || 1; }).sort((a, c) => a - c), wide = steps[steps.length - 1], k = S / (Math.max(steps[steps.length >> 1], wide * .6) * (p.lines.length > 2 ? 4.5 : 10)), x = (i % across) * (S + 2.5), y = -Math.floor(i / across) * (S + 4.2), box: Path = [0, x, y, 1, x + S, y, 1, x + S, y - S, 1, x, y - S, 3];
    const fam: Family[] = p.lines.map(([a, X, Y, dx, dy, ...d]) => { const t = a * Math.PI / 180, c = Math.cos(t), s = Math.sin(t); return { angle: t, x: x + X * k, y: y - S + Y * k, dx: (dx * c - dy * s) * k, dy: (dx * s + dy * c) * k, dash: d.map(v => v * k) }; });
    hatch(on, box, fam, INK, budget); on.line(box, '#4b515c'); fit(on, p.name, x, y - S - 1.15, .78, S, INK); if (p.about && p.about.toLowerCase() !== p.name.toLowerCase()) fit(on, p.about, x, y - S - 2.15, .5, S, GREY);
  });
  return { view: canvas([on.page()]), facts: { Patterns: real.length } };
}

type Node = { [k: string]: string | Node };
function tree(s: string): Node { const root: Node = {}, up: Node[] = [root]; for (const raw of s.split(/\r?\n|\0/)) { const l = raw.trim(); if (!l) continue; if (l === '}') { if (up.length > 1) up.pop(); continue; } let m = /^([^={]+)\{$/.exec(l); if (m) { const n: Node = {}; up[up.length - 1][m[1].trim()] = n; if (up.length > 20) throw new Error('This table is damaged.'); up.push(n); continue; } m = /^([^=]+)=(.*)$/.exec(l); if (m) up[up.length - 1][m[1].trim()] = m[2].replace(/^"/, ''); } return root; }
export async function styles(b: Bytes): Promise<Opened> {
  const head = ascii(b, 0, 80), m = /^PIAFILEVERSION_[\d.]+,(CTB|STB)/.exec(head); if (!m) throw new Error('not a plot style table'); let z = 0; for (let i = 40; i < 120; i++) if (b[i] === 0x78 && (b[i] << 8 | b[i + 1]) % 31 === 0) { z = i; break; } if (!z) throw new Error('This table is damaged.');
  const root = tree(ascii(await inflate(b.subarray(z), 'deflate'))), list = Object.values(root.plot_style ?? {}).filter((n): n is Node => typeof n === 'object'), widths = (typeof root.custom_lineweight_table === 'object' ? root.custom_lineweight_table : {}) as Node; if (!list.length) throw new Error('This table is empty.');
  const byColour = m[1] === 'CTB' && !/false/i.test(String(root.aci_table_available)), on = new Sheet(), get = (n: Node, k: string) => typeof n[k] === 'string' ? n[k] as string : '', across = byColour ? 8 : 1, W = byColour ? 12 : 60, H = byColour ? 2.6 : 4, rows = Math.ceil(list.length / across); let changed = 0;
  list.slice(0, 5000).forEach((n, i) => {
    const x = Math.floor(i / rows) * (W + 2), y = -(i % rows) * H, own = rgbOf(ACI[i + 1] ?? 0), pick = +get(n, 'color') | 0, exact = +get(n, 'mode_color') | 0, raw = pick === -1 || pick === -1006632961 ? -1 : exact || pick, policy = +get(n, 'color_policy') | 0, grey = !!(policy & 2), object = raw === -1, screen = Math.max(0, Math.min(100, +(get(n, 'screen') || 100)));
    let v = object ? (byColour ? ACI[i + 1] ?? 0 : 0) : raw >>> 24 === 0xc3 && raw & 0xffffff && (raw & 0xffffff) < 256 ? ACI[raw & 255] : raw & 0xffffff; if (object && v === 0xffffff) v = 0; let q = [v >> 16 & 255, v >> 8 & 255, v & 255]; if (grey) { const l = Math.round(q[0] * .3 + q[1] * .59 + q[2] * .11); q = [l, l, l]; } q = q.map(c => 255 - (255 - c) * screen / 100); const ink = rgbOf(q[0] << 16 | q[1] << 8 | q[2]);
    const slot = +get(n, 'lineweight') | 0, mm = slot > 0 ? parseFloat(get(widths, String(slot))) || 0 : 0; if (!object || slot || screen < 100 || grey) changed++; const name = byColour ? String(i + 1) : get(n, 'localized_name') || get(n, 'name') || `Style ${i + 1}`;
    if (byColour) { on.fill([0, x, y, 1, x + 1.5, y, 1, x + 1.5, y - 1.5, 1, x, y - 1.5, 3], own); if (own === '#ffffff') on.line([0, x, y, 1, x + 1.5, y, 1, x + 1.5, y - 1.5, 1, x, y - 1.5, 3], '#b9bec7'); fit(on, name, x + 1.95, y - 1.05, .62, 2, '#6b7280'); } else fit(on, name, x, y - 1.2, 1, 24, '#1f2328');
    // Weights are drawn a little larger than life, as a hairline and a thick line must look different here.
    const a = x + (byColour ? 4 : 27), c = x + W - (byColour ? 1.2 : 10); on.line([0, a, y - .75, 1, c, y - .75], ink, mm ? Math.max(.06, mm * .55) : -1, 1); if (!byColour && mm) fit(on, `${mm} mm`, c + 1.5, y - 1.1, .7, 8, '#6b7280');
  });
  const about = get(root, 'description').trim(); return { view: canvas([on.page({ paper: PAPER, under: PAPER, margin: .05 })]), facts: { About: about || undefined, Styles: list.length, 'Changed from the drawing': changed || 'none' } };
}
