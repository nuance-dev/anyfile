import type { Open } from '../../core/types.ts';
import { Reader, esc } from '../../core/bytes.ts';

// A sheet has no frame rate. Page breaks and guide lines count frames only.
const rows = 24, columns = 6;
const style = `<style>
  section { padding:22px 26px; color:#183043; font:14px/1.2 system-ui,sans-serif; font-variant-numeric:tabular-nums }
  header,footer { display:flex; justify-content:space-between; align-items:baseline; font-size:12px; color:#496276 }
  strong { color:#183043; font-size:21px; letter-spacing:-.5px }
  table { margin:15px 0 12px; width:100%; table-layout:fixed; border-collapse:collapse; text-align:center }
  th,td { padding:0; border:1px solid #d8e1e6; height:23px }
  thead th { height:34px; background:#213c50; color:white; border-color:#476073 }
  thead th:first-child { width:64px; font-size:12px }
  bdi { display:block; padding:0 6px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
  tbody th { font-size:12px; background:#f1f5f7; color:#486275 }
  tbody tr:nth-child(6n+1)>* { border-top-color:#829cae }
  td { color:#81919d }
  .cel { background:#d8efea; color:#075b54; font-weight:700 }
  .hold { background:#eff9f6; color:#24796d }
</style>`;

const open: Open = (_, { bytes }) => {
  const r = new Reader(bytes);
  if (r.str(18) !== '\x11ShiraheiTimeSheet') throw new Error('Not a Shirahei time sheet');
  const layers = r.u8(), frames = r.u16();
  if (!layers || !frames || r.u16() !== 0) throw new Error('Invalid sheet header');
  // Column-major u16 drawings followed by one Pascal string per column.
  const start = r.pos, size = layers * frames * 2;
  if (r.left < size + layers || r.left > size + layers * 256) throw new Error('Invalid sheet size');
  r.skip(size);
  const utf8 = new TextDecoder('utf-8', { fatal: true }), sjis = new TextDecoder('shift_jis', { fatal: true });
  const names = Array.from({ length: layers }, () => {
    const raw = r.bytes(r.u8());
    try { return utf8.decode(raw); } // DiTiS
    catch { return sjis.decode(raw); } // original Windows sheets
  });
  if (!r.end) throw new Error('Unexpected data after the layer names');

  const across = Math.ceil(layers / columns), count = across * Math.ceil(frames / rows);
  if (count > 4096) throw new Error('Too many pages in this exposure sheet');
  const w = 760, h = 150 + 24 * Math.min(frames, rows);
  const drawing = (layer: number, frame: number) => r.v.getUint16(start + 2 * (layer * frames + frame), true);
  return {
    facts: { Frames: frames, Layers: layers },
    view: { kind: 'pages', count, size: [w, h] },
    page(i) {
      if (!Number.isInteger(i) || i < 0 || i >= count) throw new RangeError('No such sheet page');
      const left = i % across * columns, right = Math.min(layers, left + columns);
      const first = Math.floor(i / across) * rows, end = Math.min(frames, first + rows);
      let html = `${style}<section><header><strong>Exposure sheet</strong>Frames ${first + 1}–${end} of ${frames}</header>
        <table><thead><tr><th>Frame</th>`;
      for (let c = left; c < right; c++) {
        const name = esc(names[c] || `Layer ${c + 1}`);
        html += `<th scope="col" title="${name}"><bdi>${name}</bdi></th>`;
      }
      html += '</tr></thead><tbody>';
      for (let f = first; f < end; f++) {
        html += `<tr><th scope="row">${f + 1}</th>`;
        for (let c = left; c < right; c++) {
          const n = drawing(c, f);
          if (!n) html += '<td>×</td>';
          else if (f && n === drawing(c, f - 1)) {
            // Repeat the drawing number on a page break so each page stands alone.
            html += `<td class="hold" title="Hold ${n}">${f === first ? '↑ ' + n : '│'}</td>`;
          } else html += `<td class="cel">${n}</td>`;
        }
        html += '</tr>';
      }
      html += `</tbody></table><footer><span>│ Hold &nbsp; × Empty</span>Layers ${left + 1}–${right} of ${layers}</footer></section>`;
      return { w, h, html };
    },
  };
};
export default open;
