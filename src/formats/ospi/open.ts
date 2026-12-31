import { esc } from '../../core/bytes.ts';
import type { Cell, Open, Page } from '../../core/types.ts';

// CatPrint / OSPI JSON. The plan contains destination slots, not source artwork.
function number(value: unknown, min = -100000, max = 100000): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
    throw new Error('Invalid OSPI measurement.');
  return value;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid OSPI record.');
  return value as Record<string, unknown>;
}

function locator(value: unknown) {
  if (typeof value !== 'string' || value.length > 4096 || !value.trim()) throw new Error('Missing or invalid OSPI source.');
  return value;
}

const colours = [
  ['#e7f1fa', '#245686'], ['#ffefd7', '#905017'], ['#e1f3eb', '#11624e'], ['#f2ebfa', '#64458a'],
];

function drawSlot(x: number, y: number, width: number, height: number, source: number, label: string,
                  page: number, rotation: number, sheetWidth: number, sheetHeight: number) {
  // Keep the label inside the visible part of slots that bleed off the sheet.
  const l = Math.max(0, x), t = Math.max(0, y);
  const w = Math.min(sheetWidth, x + width) - l, h = Math.min(sheetHeight, y + height) - t;
  if (w <= 0 || h <= 0) return '';
  const [paper, ink] = colours[source % colours.length];
  const box = `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${paper}" fill-opacity=".88" stroke="${ink}" stroke-width=".65"/>`;
  const name = label.length > 24 ? label.slice(0, 21) + '…' : label;
  const size = Math.min(60, w / (String(page).length + 1), h / 3.6);
  if (size < 2) return box;
  // The format description gives rotation codes, without specifying the sense of a quarter turn.
  const angle = rotation === 2 ? ' rotate(180)' : '';
  const code = rotation === 1 || rotation === 3 ? ` · R${rotation}` : '';
  const group = `<g transform="translate(${l + w / 2} ${t + h / 2})${angle}" fill="${ink}">`;
  if (w > 5 * h) {
    const text = `${name} · p. ${page}${code}`;
    return box + group + `<text y="0.34em" font-size="${Math.min(h * .6, w / text.length)}">${esc(text)}</text></g>`;
  }
  const head = rotation % 2 ? '' : `<path d="M${-size * .32} ${-size * 1.32}h${size * .64}" stroke="${ink}" stroke-width="${size * .055}"/>`;
  const small = Math.min(size * .21, w / (name.length + code.length + 2));
  return box + group + head + `<text y="${.34 * size}" font-size="${size}" font-weight="600">${page}</text>`
    + `<text y="${.84 * size}" font-size="${small}">${esc(name + code)}</text></g>`;
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 4 * 1024 * 1024) throw new Error('OSPI plan is too large.');
  const { plan } = record(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
  if (!Array.isArray(plan) || !plan.length || plan.length > 256) throw new Error('Expected 1 to 256 OSPI sheets.');

  const pages: Page[] = [], sources = new Map<string, number>();
  const rows: Cell[][] = [['Sheet', 'Slot', 'Source', 'Page', 'Left', 'Top', 'Width', 'Height', 'Rotation code',
    'Crop left', 'Crop top', 'Crop width', 'Crop height', 'Crop mode']];
  let missing = 0, outside = 0, drawn = 0, turns = 0;

  for (const item of plan) {
    const sheet = record(item), slots = sheet.slots;
    const w = number(sheet.page_width, 1, 20000), h = number(sheet.page_height, 1, 20000);
    if (Math.max(w / h, h / w) > 100) throw new Error('Extreme OSPI sheet aspect ratio.');
    if (!Array.isArray(slots) || slots.length > 1024 || rows.length - 1 + slots.length > 8192)
      throw new Error('Invalid or excessive OSPI slots.');
    const index = pages.length + 1;
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" font-family="sans-serif" text-anchor="middle">`;
    for (const [i, entry] of slots.entries()) {
      const slot = record(entry);
      const remote = slot.file === undefined;
      const path = locator(remote ? record(slot.remote_file).url : slot.file);
      const key = (remote ? 'url:' : 'file:') + path;
      if (!sources.has(key)) sources.set(key, sources.size);
      const source = sources.get(key)!;
      // Never load a path or URL, or copy directories, credentials or query strings to the view.
      const base = remote ? 'Remote' : path.split(/[?#]/, 1)[0].split(/[\\/]/).pop() || 'File';
      const label = `S${source + 1} · ${base.slice(0, 128)}`;
      const page = number(slot.page === undefined ? 1 : slot.page, 1, 1e9);
      const r = slot.rotation === undefined ? 0 : slot.rotation;
      const rotation = number(typeof r === 'string' && /^[0-3]$/.test(r) ? +r : r, 0, 3);
      if (!Number.isInteger(page) || !Number.isInteger(rotation)) throw new Error('Invalid OSPI page or rotation.');
      const x = number(slot.left), y = number(slot.top);
      const width = slot.width === undefined ? null : number(slot.width, .01);
      const height = slot.height === undefined ? null : number(slot.height, .01);
      const crop = ['crop_left', 'crop_top', 'crop_width', 'crop_height'].map(k => slot[k] === undefined ? null : number(slot[k]));
      const mode = slot.crop_dim_mod;
      if (mode !== undefined && mode !== 'relative' && mode !== 'absolute') throw new Error('Invalid OSPI crop mode.');
      rows.push([index, i + 1, label, page, x, y, width, height, rotation, ...crop, mode ?? null]);
      if (width === null || height === null) { missing++; continue; }
      const shape = drawSlot(x, y, width, height, source, label, page, rotation, w, h);
      if (!shape) { outside++; continue; }
      if (rotation % 2) turns++;
      drawn++;
      svg += shape;
    }
    pages.push({ name: `Sheet ${index} · ${w} × ${h} pt`, w, h, svg: svg + '</svg>' });
  }
  if (!drawn) throw new Error('No visible OSPI slots with explicit dimensions.');
  return {
    view: { kind: 'pages', pages },
    facts: {
      Sheets: pages.length, Sources: sources.size, Slots: rows.length - 1,
      Preview: 'Slot positions in points. Artwork stays external. Source crops are listed in Placements.',
      'Missing source dimensions': missing ? `${missing} slots listed only` : undefined,
      'Outside sheet': outside || undefined,
      'Quarter turns': turns ? 'R1 and R3 show the original rotation codes.' : undefined,
    },
    also: [{ name: 'Placements', view: { kind: 'table', sheets: [{ name: 'Slots (pt)', rows, header: true }] } }],
  };
};

export default open;
