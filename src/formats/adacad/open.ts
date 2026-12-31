import { esc } from '../../core/bytes.ts';
import type { Open, Page } from '../../core/types.ts';

interface Draft {
  warps: number; wefts: number; compressed_drawdown: number[];
  colShuttleMapping: number[]; rowShuttleMapping: number[];
}
interface Loom { threading: number[]; tieup: boolean[][]; treadling: number[][] }
interface DraftNode {
  ud_name: string; gen_name: string; compressed_draft: Draft | null;
  loom?: Loom | null; loom_settings?: { type?: string };
}
interface Workspace {
  type: string; draft_nodes: DraftNode[];
  materials?: { id: number; color: string }[]; ops?: unknown[];
}

const index = (n: number, max: number) => Number.isInteger(n) && n >= 0 && n < max;
const dimension = (n: number, max: number) => Number.isInteger(n) && n > 0 && n <= max;
const validRow = (row: unknown[], size: number) => Array.isArray(row) && row.length === size;

function checkLoom(loom: Loom, draft: Draft) {
  const { threading, tieup, treadling } = loom;
  const frames = tieup?.length, pedals = tieup?.[0]?.length;
  if (!Array.isArray(tieup) || !dimension(frames, 64) || !dimension(pedals, 64)
    || !tieup.every(row => validRow(row, pedals) && row.every(b => typeof b === 'boolean'))
    || !validRow(threading, draft.warps) || !threading.every(f => f === -1 || index(f, frames))
    || !validRow(treadling, draft.wefts) || !treadling.every(pick => Array.isArray(pick)
      && pick.length <= pedals && pick.every(t => index(t, pedals)) && new Set(pick).size === pick.length))
    throw new Error('Invalid AdaCAD loom plan.');

  // Rows of the tie-up are frames. A pick can press several treadles at once.
  for (const [y, pick] of treadling.entries()) {
    const raised = tieup.map(row => pick.some(t => row[t]));
    for (const [x, f] of threading.entries()) {
      const cell = draft.compressed_drawdown[y * draft.warps + x];
      if (cell !== 2 && (f !== -1 && raised[f]) !== (cell === 1)) return false;
    }
  }
  return true;
}

function diagram(name: string, d: Draft, loom: Loom | null, warp: string[], weft: string[], direct: boolean): Page {
  const { warps: cols, wefts: rows } = d;
  const frames = loom?.tieup.length ?? 0, pedals = loom?.tieup[0].length ?? 0;
  const unit = Math.min(32, Math.max(10, Math.floor(680 / (cols + pedals))));
  const width = cols * unit, height = rows * unit;
  const span = width + (loom ? 60 + pedals * unit : 0);
  const w = Math.max(450, span + 126), left = Math.max(55, (w - span) / 2 - 10);
  const right = left + width + 60, top = 112, bottom = top + (loom ? frames * unit + 50 : 0);
  const h = bottom + height + 54;
  const ink = '#203446', accent = '#16615d', dim = '#526574';
  const svg = [`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="sans-serif">`,
    '<rect width="100%" height="100%" fill="#fff"/>'];
  function label(x: number, y: number, s: string | number, size = 13, color = ink, anchor = 'start') {
    svg.push(`<text x="${x}" y="${y}" font-size="${size}" fill="${color}" text-anchor="${anchor}">${esc(s)}</text>`);
  }
  function grid(x: number, y: number, nx: number, ny: number, title: string, mark: (i: number, j: number) => boolean) {
    svg.push(`<g transform="translate(${x} ${y})"><title>${title}</title>`);
    let lines = '', marks = '';
    for (let i = 0; i <= nx; i++) lines += `M${i * unit} 0v${ny * unit}`;
    for (let j = 0; j <= ny; j++) lines += `M0 ${j * unit}h${nx * unit}`;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (mark(i, j)) marks += `M${i * unit + 2} ${j * unit + 2}h${unit - 4}v${unit - 4}h-${unit - 4}Z`;
    }
    svg.push(`<path d="${lines}" stroke="#c2cdd2" fill="none"/><path d="${marks}" fill="${accent}"/></g>`);
  }
  label(32, 36, name, Math.min(21, (w - 64) / name.length));
  label(32, 60, `${cols} ends  ·  ${rows} picks` + (loom ? `  ·  ${frames} shafts  ·  ${pedals} treadles` : ''), 14, dim);
  if (loom) {
    label(left, top - 16, 'Threading');
    label(right, top - 16, 'Tie-up');
    label(right, bottom - 16, direct ? 'Lift plan' : 'Treadling');
    grid(left, top, cols, frames, 'Threading', (i, j) => loom.threading[i] === j);
    grid(right, top, pedals, frames, 'Tie-up', (i, j) => loom.tieup[j][i]);
    grid(right, bottom, pedals, rows, 'Treadling', (i, j) => loom.treadling[j].includes(i));
    const size = Math.min(12, unit * 0.65);
    for (let j = 0; j < frames; j++) label(left - 10, top + (j + .5) * unit + size / 3, j + 1, size, dim, 'end');
    for (let i = 0; i < pedals; i++) label(right + (i + .5) * unit, top - 3, i + 1, size, dim, 'middle');
  }
  label(left, bottom - 16, 'Drawdown');
  // One path per yarn colour. Narrow gaps run along the exposed thread.
  const yarn = new Map<string, string[]>();
  function block(color: string, x: number, y: number, dx: number, dy: number) {
    if (!yarn.has(color)) yarn.set(color, []);
    yarn.get(color)!.push(`M${x} ${y}h${dx}v${dy}h-${dx}Z`);
  }
  svg.push(`<g transform="translate(${left} ${bottom})"><title>Drawdown</title><rect width="${width}" height="${height}" fill="#ced6da"/>`);
  for (let i = 0; i < cols; i++) block(warp[i], i * unit, -10, unit - 1, 6);
  for (let j = 0; j < rows; j++) block(weft[j], -10, j * unit, 6, unit - 1);
  let unset = '';
  d.compressed_drawdown.forEach((cell, k) => {
    const i = k % cols, j = Math.floor(k / cols), x = i * unit, y = j * unit;
    if (cell === 1) block(warp[i], x + 1, y, unit - 2, unit);
    else if (cell === 0) block(weft[j], x, y + 1, unit, unit - 2);
    else unset += `M${x} ${y + unit}l${unit} -${unit}`;
  });
  for (const [color, paths] of yarn) svg.push(`<path fill="${color}" d="${paths.join('')}"/>`);
  if (unset) svg.push(`<path d="${unset}" stroke="${dim}"/>`);
  svg.push('</g>');
  label(Math.min(left, w - 355), bottom + height + 30, 'Warp across top  ·  Weft at left' + (unset ? '  ·  Slash marks an unset cell' : ''), 12, dim);
  return { name, w, h, svg: svg.join('') + '</svg>' };
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('AdaCAD workspace too large.');
  const file: Workspace = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (file?.type !== 'mixer' || !Array.isArray(file.draft_nodes) || file.draft_nodes.length > 4096)
    throw new Error('Expected an AdaCAD mixer workspace.');
  const palette = new Map<number, string>();
  if (Array.isArray(file.materials) && file.materials.length <= 4096) {
    for (const m of file.materials) if (Number.isSafeInteger(m?.id) && typeof m.color === 'string' && /^#[\da-f]{6}$/i.test(m.color))
      palette.set(m.id, m.color);
  }
  const pages: Page[] = [];
  let budget = 250000, mono = 0, conflicts = 0;
  for (const node of file.draft_nodes) {
    const d = node?.compressed_draft;
    if (d == null) continue; // Derived nodes may store a recipe only. Never execute the graph.
    const { warps: w, wefts: h, compressed_drawdown: cells } = d;
    if (pages.length >= 64 || !dimension(w, 512) || !dimension(h, 512)
      || !validRow(cells, w * h) || !cells.every(c => index(c, 3))) throw new Error('Invalid or oversized AdaCAD draft.');
    let loom = node.loom ?? null;
    if (loom !== null && !checkLoom(loom, d)) { loom = null; conflicts++; }
    budget -= (w + (loom?.tieup[0].length ?? 0)) * (h + (loom?.tieup.length ?? 0));
    if (budget < 0) throw new Error('Too many AdaCAD diagram cells.');
    const colors = (ids: number[], n: number) => validRow(ids, n) && ids.every(id => palette.has(id)) ? ids.map(id => palette.get(id)!) : null;
    const warp = colors(d.colShuttleMapping, w), weft = colors(d.rowShuttleMapping, h);
    if (!warp || !weft) mono++;
    const title = [node.ud_name, node.gen_name].find(s => typeof s === 'string' && s.trim()) || `Draft ${pages.length + 1}`;
    const name = title.replace(/[\x00-\x1f]/g, ' ').trim();
    pages.push(diagram(name.length > 30 ? name.slice(0, 29) + '…' : name, d, loom,
      warp && weft ? warp : Array(w).fill('#203446'), warp && weft ? weft : Array(h).fill('#fafafa'), node.loom_settings?.type === 'direct'));
  }
  if (!pages.length) throw new Error('No saved AdaCAD drawdowns.');
  return { view: { kind: 'pages', pages }, facts: {
    'Saved drafts': pages.length, 'Origin': 'First end at left, first pick at top',
    'Nodes without saved drawdowns': file.draft_nodes.length - pages.length || undefined,
    'Operations not evaluated': Array.isArray(file.ops) && file.ops.length || undefined,
    'Missing colours (structure only)': mono || undefined, 'Conflicting loom plans omitted': conflicts || undefined,
  } };
};
export default open;
