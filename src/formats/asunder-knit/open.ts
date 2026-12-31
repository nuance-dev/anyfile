// https://asunder.co/app/knit/articles/asunder-knit-file-format
import { esc, Zip } from '../../core/bytes.ts';
import type { Bytes, Open } from '../../core/types.ts';

const limit = 4 << 20;
const parse = (b: Bytes) => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(b));
const invalid = () => new Error('Invalid Asunder Knit chart.');
const id = (s: unknown): s is string => typeof s === 'string' && s.length > 0 && s.length <= 80 && !/[\x00-\x1f]/.test(s);

async function chart(bytes: Bytes) {
  if (bytes.length > limit * 2) throw new Error('Knitting file too large.');
  if (bytes[0] !== 80 || bytes[1] !== 75) {
    if (bytes.length > limit) throw new Error('Chart too large.');
    return parse(bytes);
  }
  const zip = new Zip(bytes), doc = zip.entries.get('document.json');
  if (!zip.has('manifest.json') || !doc || !doc.size || doc.size > limit || doc.packed > limit) throw invalid();
  const payload = await zip.read(doc.path, doc.size);
  if (payload.length !== doc.size) throw invalid();
  const document = parse(payload);
  const plugin = document?.KNIT_CHART_STATE ?? document?.['KNIT_CHART_STATE@1'];
  if (!['KNIT_CHART_STATE', 'KNIT_CHART_STATE@1'].includes(plugin?.pluginName) || plugin.version !== '1.0.0') throw invalid();
  return plugin.data;
}

type Yarn = { name: string; color: string; ink: string; count: number };
type Stitch = { mark: string; count: number };
type Run = { x: number; row: number; width: number; yarn: Yarn; stitch: Stitch };
const marks = new Map([['knit', '∨'], ['purl', '−'], ['yo', '○'], ['k2tog', '/'], ['ssk', '∖']]);

const open: Open = async (_, { bytes }) => {
  const data = await chart(bytes);
  if (data?.version !== 5) throw new Error('Expected a version 5 Asunder Knit chart.');
  const { knittingMode: mode, roundForm, castOnWidth, rows, yarns } = data;
  if (mode === 'round' ? !['tube', 'hat', 'flat'].includes(roundForm)
    : roundForm !== undefined || !['flat-rs-start', 'flat-ws-start', 'flat-slide-rs-start', 'flat-slide-ws-start'].includes(mode)) throw invalid();
  if (!Number.isInteger(castOnWidth) || castOnWidth < 1 || castOnWidth > 1000 ||
      !Array.isArray(rows) || !rows.length || rows.length > 512 ||
      !Array.isArray(yarns) || !yarns.length || yarns.length > 128) throw invalid();

  const palette = new Map<string, Yarn>(), key = new Map<string, Stitch>(), runs: Run[] = [];
  for (const y of yarns) {
    if (!id(y?.id) || palette.has(y.id) || typeof y.color !== 'string' || !/^#[\da-f]{6}$/i.test(y.color)) throw invalid();
    const rgb = parseInt(y.color.slice(1), 16);
    const light = (rgb >> 16) * .299 + (rgb >> 8 & 255) * .587 + (rgb & 255) * .114;
    palette.set(y.id, { name: id(y.name) ? y.name : y.id, color: y.color, ink: light > 145 ? '#192734' : '#fff', count: 0 });
  }

  let width = 0, slots = 0, next = 1;
  for (const [r, row] of rows.entries()) {
    if (!Array.isArray(row) || row.length > 512 || (slots += row.length) > 40000) throw invalid();
    for (let x = 0; x < row.length; x++) {
      const cell = row[x];
      if (!cell || typeof cell !== 'object' || Array.isArray(cell)) throw invalid();
      if (cell.c !== undefined) {
        // A continuation extends the immediately preceding run, never a distant cell.
        const last = runs.at(-1);
        if (!Array.isArray(cell.c) || cell.c.length !== 2 || cell.s !== undefined || cell.y !== undefined ||
            !last || last.row !== r || last.x + last.width !== x || cell.c[0] !== last.x || cell.c[1] !== r) throw invalid();
        last.width++;
      } else {
        if (!Object.keys(cell).length) continue;
        if (!id(cell.s)) throw invalid();
        const yarn = palette.get(cell.y === undefined ? yarns[0].id : cell.y);
        if (!yarn) throw invalid();
        let stitch = key.get(cell.s);
        if (!stitch) {
          if (key.size >= 96) throw new Error('Too many distinct stitches.');
          stitch = { mark: marks.get(cell.s) ?? String(next++), count: 0 };
          key.set(cell.s, stitch);
        }
        runs.push({ x, row: r, width: 1, yarn, stitch });
        yarn.count++; stitch.count++;
      }
      width = Math.max(width, x + 1);
    }
  }
  if (!runs.length) throw new Error('This chart contains no stitches.');
  const used = [...palette.values()].filter(y => y.count);
  const title = id(data.meta?.title) ? data.meta.title : 'Knitting chart';
  const grid = width * 26, left = 48, top = 92, right = left + grid + 44;
  const w = right + 246, h = top + Math.max(rows.length * 26 + 48, 84 + (used.length + key.size) * 26);
  const label = (x: number, y: number, s: string | number, size = 14, align = 'start', color = '#233441') =>
    `<text x="${x}" y="${y}" text-anchor="${align}" font-size="${size}" fill="${color}">${esc(s)}</text>`;
  const short = (s: string, n: number) => s.length > n ? s.slice(0, n - 1) + '…' : s;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" font-family="system-ui,sans-serif"><rect width="${w}" height="${h}" fill="#fff"/>`;
  svg += label(left, 40, short(title, Math.floor((w - 96) / 19)), 24);
  svg += label(left, 65, `${width} columns · ${rows.length} rows · ${runs.length} stitches`, 14, 'start', '#526775');
  svg += `<rect x="${left}" y="${top}" width="${grid}" height="${rows.length * 26}" fill="#ebeff1"/>`;
  for (let r = 0; r < rows.length; r++) svg += label(left - 11, top + 18 + r * 26, rows.length - r, 12, 'end');
  for (const run of runs) {
    const x = left + run.x * 26, y = top + (rows.length - 1 - run.row) * 26;
    svg += `<rect x="${x}" y="${y}" width="${run.width * 26}" height="26" fill="${run.yarn.color}" stroke="${run.yarn.ink}" stroke-opacity=".19"/>`;
    svg += label(x + run.width * 13, y + 18, run.stitch.mark, 16, 'middle', run.yarn.ink);
  }
  let y = top + 15;
  svg += label(right, y, 'STITCHES', 12);
  for (const [name, stitch] of key) {
    y += 26;
    svg += label(right + 9, y, stitch.mark, 16, 'middle') + label(right + 30, y, short(name, 15)) + label(w - 32, y, stitch.count, 13, 'end');
  }
  y += 40;
  svg += label(right, y, 'YARNS', 12);
  for (const yarn of used) {
    y += 26;
    svg += `<rect x="${right}" y="${y - 14}" width="18" height="18" rx="3" fill="${yarn.color}" stroke="#233441" stroke-opacity=".2"/>`;
    svg += label(right + 30, y, short(yarn.name, 15)) + label(w - 32, y, yarn.count, 13, 'end');
  }
  return { view: { kind: 'pages', pages: [{ w, h, svg: svg + '</svg>' }] },
    also: [{ name: 'Key', view: { kind: 'table', sheets: [
      { name: 'Stitches', header: true, rows: [['Mark', 'Stitch', 'Count'], ...[...key].map(([name, s]) => [s.mark, name, s.count])] },
      { name: 'Yarns', header: true, rows: [['Yarn', 'Colour', 'Stitches'], ...used.map(y => [y.name, y.color, y.count])] },
    ] } }],
    facts: { Title: title, Mode: mode, 'Round form': roundForm, Rows: rows.length, Columns: width,
      Stitches: runs.length, Yarns: used.length, 'Stored cast-on': castOnWidth,
      Repeats: data.repeatGroups?.length ? 'Repeat regions not shown or expanded' : undefined } };
};
export default open;
