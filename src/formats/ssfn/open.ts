import type { Open } from '../../core/types.ts';
import { Reader, inflate } from '../../core/bytes.ts';

// SSFN 2.0 uses a grid measured down from the top. Font paths measure up from the baseline.
function contour(r: Reader, tag: number, x: number, y: number) {
  const count = 1 + (tag & 64 ? (tag & 63) * 256 + r.u8() : tag);
  const commands = r.bytes(Math.ceil(count / 4)), point = () => `${x + r.u8()} ${y - r.u8()}`;
  if (commands[0] & 3) throw new Error('Missing initial move');
  let d = '';
  for (let i = 0; i < count; i++) {
    const op = commands[i >> 2] >> (2 * (i & 3)) & 3, end = point();
    // The endpoint comes before the control points on disk.
    if (op === 0) d += (i ? 'ZM' : 'M') + end;
    if (op === 1) d += 'L' + end;
    if (op === 2) d += `Q${point()} ${end}`;
    if (op === 3) d += `C${point()} ${point()} ${end}`;
  }
  return d + 'Z';
}

// Encode horizontal ink runs as closed paths so bitmaps and outlines can share a glyph.
function bitmap(r: Reader, tag: number, x: number, y: number) {
  const pitch = (tag & 31) + 1, rows = r.u8() + 1;
  let d = '';
  for (let j = 0; j < rows; j++) {
    const row = r.bytes(pitch);
    let start = -1;
    for (let i = 0; i <= pitch * 8; i++) {
      if (i < pitch * 8 && (row[i >> 3] & (1 << (i & 7)))) {
        if (start < 0) start = i;
      } else if (start >= 0) {
        d += `M${x + start} ${y - j}H${x + i}v-1H${x + start}Z`;
        start = -1;
      }
    }
  }
  return d;
}

const open: Open = async (_, { bytes, name }) => {
  const max = 32 << 20;
  if (bytes[0] === 31 && bytes[1] === 139) bytes = await inflate(bytes, 'gzip', max);
  const h = new Reader(bytes), end = bytes.length - 4;
  if (bytes.length > max || h.str(4) !== 'SFN2' || h.u32() !== bytes.length || h.seek(end).str(4) !== '2NFS' || bytes[9] !== 0)
    throw new Error('Invalid Scalable Screen Font');
  const em = bytes[11], baseline = bytes[12], fragments = h.seek(14).u16(), chars = h.u32();
  const ligatures = h.u32(), kerning = h.u32(), palette = h.u32(), limit = ligatures || kerning || palette || end;
  if (!em || fragments < 38 || fragments > chars || chars >= limit || limit > end) throw new Error('Invalid SSFN tables');
  const strings = new Reader(bytes.subarray(32, fragments)), names = [];
  for (let i = 0; i < 6; i++) {
    const start = strings.pos;
    names.push(strings.cstr());
    if (strings.left < 0 || strings.pos - start > 256) throw new Error('Invalid SSFN string');
  }
  const r = new Reader(bytes.subarray(chars, limit)), f = new Reader(bytes.subarray(0, chars));
  const glyphs: { code?: number; d: string; w: number }[] = [];
  let code = 0, omitted = 0, work = 0, length = 0;
  while (!r.end) {
    const tag = r.u8();
    if (tag >= 128) {
      code += tag === 255 ? 65536 : 1 + (tag >= 192 ? (tag & 63) * 256 + r.u8() : tag & 63);
      // Some converters include an extra trailing skip for the end of Unicode.
      if (code > 0x110001) throw new Error('Invalid SSFN character range');
      continue;
    }
    if (code > 0x10ffff || glyphs.length >= 65000) throw new Error('Too many SSFN glyphs');
    const n = r.u8(), w = r.skip(2).u8(), vertical = r.u8();
    let d = '', skip = !!vertical;
    for (let i = 0; i < n; i++) {
      const dx = r.u8(), dy = r.u8(), offset = tag & 64 ? r.u32() : r.u24();
      if (dx === 255 && dy === 255) { skip = true; continue; }
      if (offset < fragments || offset >= chars) throw new Error('Invalid SSFN fragment offset');
      const kind = f.seek(offset).u8(), x = dx - (tag & 63), y = baseline - dy;
      if (kind >= 192) continue; // kerning and hinting have no ink
      if (kind >= 160) { skip = true; continue; } // colour pixmap
      const path = kind < 128 ? contour(f, kind, x, y) : bitmap(f, kind, x, y);
      // Reused fragments can expand far beyond the file size, even for empty bitmaps.
      work += f.pos - offset;
      length += path.length;
      if (work > 4_000_000 || length > 8_000_000 || d.length + path.length > 60_000) throw new Error('SSFN drawing too large');
      d += path;
    }
    if (skip) omitted++;
    else glyphs.push({ code: code || undefined, d, w });
    code++;
  }
  if (code < 0x110000) throw new Error('Incomplete SSFN character table');
  if (!glyphs.some(g => g.d)) throw new Error('No drawable SSFN glyphs');
  return {
    view: { kind: 'font', name: names[0] || names[1] || name, glyphs, em, up: true },
    facts: { Glyphs: glyphs.length, 'Colour or vertical glyphs omitted': omitted || undefined,
      Kerning: kerning ? 'Not applied' : undefined, Ligatures: ligatures ? 'Not applied' : undefined },
  };
};
export default open;
