import { decodeText, esc, Xml } from '../../core/bytes.ts';
import type { Cell, Open, Page } from '../../core/types.ts';

type Rock = { type: string; pc: number | null; note: string };
type Interval = { top: number; bottom: number; unit: string; datum: string; source: string;
  rocks: Rock[]; strata: string; note: string; invalid: boolean };

const namespace = 'http://www.witsml.org/schemas/1series';
const scalar = (x?: Xml) => x && !x.nodes.length ? x.text.trim() : '';
const field = (x: Xml, tag: string) => scalar(x.one(tag));
function number(x?: Xml) {
  const s = scalar(x);
  return s.length <= 40 && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/.test(s) ? Number(s) : NaN;
}

// Keep only elements in the mud log's namespace. Extensions may reuse local names.
function prune(x: Xml, ns: string, depth = 0) {
  if (depth > 32) throw new Error('Excessive XML nesting');
  x.kids = x.kids.filter(child => {
    if (typeof child === 'string') return true;
    if (!child.tag.startsWith(ns) || child.tag.slice(ns.length).includes(':')) return false;
    const binding = child.attr[ns ? 'xmlns:' + ns.slice(0, -1) : 'xmlns'];
    if (binding !== undefined && binding !== namespace) return false;
    prune(child, ns, depth + 1);
    return true;
  });
}

function interval(x: Xml): Interval | undefined {
  const a = x.one('mdTop'), b = x.one('mdBottom'), top = number(a), bottom = number(b);
  const unit = a?.attr.uom, datum = a?.attr.datum ?? '', source = field(x, 'typeLithology');
  if (!unit?.trim() || unit !== b?.attr.uom || datum !== (b.attr.datum ?? '') || !source ||
      !(top < bottom && top >= -1e7 && bottom <= 1e7) || x.of('mdTop').length !== 1 || x.of('mdBottom').length !== 1) return;
  if (unit.length > 24 || datum.length > 128 || source.length > 80) return;

  let total = 0, invalid = false;
  const rocks: Rock[] = [];
  for (const r of x.of('lithology')) {
    const type = field(r, 'type'), p = r.one('lithPc'), value = number(p);
    const pc = p?.attr.uom === '%' && value >= 0 && value <= 100 ? value : null;
    if (!type || (p && pc === null) || r.of('lithPc').length > 1) invalid = true;
    if (type) rocks.push({ type, pc, note: field(r, 'description') });
    total += pc ?? 0;
  }
  if (total > 100.000001 || (source === 'interpreted' && (rocks.length > 1 || (rocks[0]?.pc != null && total !== 100)))) invalid = true;
  const strata = x.nodes.filter(n => n.is('lithostratigraphic') || n.is('chronostratigraphic'))
    .filter(n => scalar(n)).map(n => [n.attr.kind, scalar(n)].filter(Boolean).join(' ')).join(' · ');
  const note = field(x, 'description');
  if (!rocks.length && !strata && !note) return;
  return { top, bottom, unit, datum, source, rocks, strata, note, invalid };
}

const palette = ['#d6a34a', '#78b5b1', '#65798d', '#c67b62', '#9486b1', '#adbd73', '#759fca', '#c09877'];
const shorten = (s: string, n: number) => s.length > n ? s.slice(0, n - 1) + '…' : s;
const label = (r: Rock) => r.pc === null ? r.type : r.type + ' ' + r.pc + '%';

// Depth determines the height of each band. The callouts have their own spacing
// so even a very thin bed has room for its measured range and rock names.
function profile(title: string, group: Interval[], colours: Map<string, string>): Page {
  const first = group[0], last = group.at(-1)!, w = 900, height = Math.max(360, group.length * 96), h = height + 202;
  const y = (md: number) => 124 + (md - first.top) / (last.bottom - first.top) * height;
  const text = (x: number, y: number, s: string, size = 16, bold = false) =>
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="${bold ? 600 : 400}">${esc(s)}</text>`;
  const rect = (x: number, y: number, w: number, h: number, fill: string) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
  const sub = [first.source, 'Measured depth (' + first.unit + ')', first.datum && 'Datum ' + first.datum].filter(Boolean).join('   ·   ');
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" font-family="system-ui,sans-serif" fill="#223244">`;
  svg += rect(0, 0, w, h, '#fff') + text(38, 46, shorten(title, 49), 25, true) + text(38, 78, shorten(sub, 76), 17);
  svg += text(40, 112, 'MD', 13, true) + text(130, 112, 'LITHOLOGY', 13, true) + text(418, 112, 'INTERVAL  /  ' + first.unit, 13, true);
  for (let i = 0; i <= 8; i++) {
    const depth = first.top + (last.bottom - first.top) * i / 8;
    const at = 124 + i * height / 8;
    svg += text(38, at + 5, String(+depth.toPrecision(8)), 13) + rect(110, at, 250, 1, '#c9d3d9');
  }
  for (const [i, row] of group.entries()) {
    const top = y(row.top), bottom = y(row.bottom), middle = (top + bottom) / 2;
    const at = 124 + (i + .5) * height / group.length;
    svg += rect(130, top, 230, bottom - top, '#e2e7eb');
    let left = 130;
    for (const rock of row.rocks) {
      const whole = row.source === 'interpreted' && row.rocks.length === 1;
      const width = 230 * (rock.pc ?? (whole ? 100 : 0)) / 100;
      if (!row.invalid && width) svg += rect(left, top, width, bottom - top, colours.get(rock.type)!);
      left += width;
    }
    svg += `<path d="M130 ${top}H360 M130 ${bottom}H360" stroke="#44566c" stroke-width=".6"/>`;
    svg += `<path d="M360 ${middle}L404 ${at}" stroke="#8b9ca7"/>`;
    svg += text(418, at - 20, row.top + ' – ' + row.bottom, 18, true);
    const names = row.rocks.map(label).join(' · ');
    const detail = row.invalid ? 'Invalid composition — proportions omitted' : [row.strata, row.note, ...row.rocks.map(r => r.note)].filter(Boolean).join(' · ');
    svg += text(418, at + 6, shorten(names || detail, 49), 16, true);
    if (names && detail) svg += text(418, at + 30, shorten(detail, 53), 14);
  }
  svg += text(38, h - 39, 'Band width shows rock share. Grey marks unspecified shares. White gaps have no interval.', 14);
  return { w, h, svg: svg + '</svg>' };
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('Mud log too large');
  const xml = decodeText(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('Unsupported XML declaration');
  let tokens = 0;
  for (const c of xml) if ((c === '<' || c === '=') && ++tokens > 180000) throw new Error('Too many XML fields');
  const doc = Xml.parse(xml), root = doc.one('mudLogs');
  if (!root || doc.nodes.length !== 1 || !/^1\.4\.1(?:\.1)?$/.test(root.attr.version)) throw new Error('Expected WITSML 1.4.1 mud logs');
  const ns = root.tag.slice(0, -'mudLogs'.length);
  if (ns.length > 128) throw new Error('Oversized XML prefix');
  if (root.attr[ns ? 'xmlns:' + ns.slice(0, -1) : 'xmlns'] !== namespace ||
      !xml.trimEnd().endsWith('</' + root.tag + '>')) throw new Error('Invalid or incomplete WITSML document');
  prune(root, ns);

  const pages: Page[] = [], colours = new Map<string, string>();
  function addPage(title: string, group: Interval[]) {
    if (pages.length >= 600) throw new Error('Too many mud log pages');
    pages.push(profile(title, group, colours));
  }
  const rows: Cell[][] = [['Well', 'Wellbore', 'Log', 'Source', 'Top MD', 'Bottom MD', 'Unit', 'Datum', 'Lithology', 'Stratigraphy', 'Description', 'Composition warning']];
  let skipped = 0, invalid = 0;
  for (const log of root.of('mudLog')) {
    const well = field(log, 'nameWell'), bore = field(log, 'nameWellbore'), name = field(log, 'name') || log.attr.uid || '';
    if (well.length + bore.length + name.length > 512) throw new Error('Oversized log name');
    const tracks = new Map<string, Interval[]>();
    for (const item of log.of('geologyInterval')) {
      const r = interval(item);
      if (!r) { skipped++; continue; }
      if (r.invalid) invalid++;
      const key = JSON.stringify([r.source, r.unit, r.datum]);
      if (!tracks.has(key)) tracks.set(key, []);
      tracks.get(key)!.push(r);
    }
    const title = [well, bore, name].filter(Boolean).join('  /  ') || 'Mud log';
    for (const track of tracks.values()) {
      track.sort((a, b) => a.top - b.top || a.bottom - b.bottom);
      let group: Interval[] = [];
      for (const r of track) {
        if (rows.length > 5000) throw new Error('Too many geology intervals');
        for (const rock of r.rocks) if (!colours.has(rock.type)) colours.set(rock.type, palette[colours.size % palette.length]);
        const rocks = r.rocks.map(rock => [label(rock), rock.note].filter(Boolean).join(' — ')).join(' · ');
        rows.push([well, bore, name, r.source, r.top, r.bottom, r.unit, r.datum, rocks, r.strata, r.note, r.invalid ? 'Invalid rock proportions' : '']);
        // Never paint one interval over another, even for coincident interpretations.
        if (group.length === 10 || (group.length && r.top < group.at(-1)!.bottom)) {
          addPage(title, group);
          group = [];
        }
        group.push(r);
      }
      addPage(title, group);
    }
  }
  if (!pages.length) throw new Error('No usable WITSML geology intervals');
  return { view: { kind: 'pages', pages }, facts: { WITSML: root.attr.version, Intervals: rows.length - 1,
    'Intervals omitted': skipped || undefined, 'Invalid rock proportions': invalid || undefined,
    Scope: 'Lithology, stratigraphy and descriptions. Full labels in Intervals.' },
    also: [{ name: 'Intervals', view: { kind: 'table', sheets: [{ name: 'Geology', header: true, rows }] } }] };
};
export default open;
