import { Reader } from '../../core/bytes.ts';
import type { Bytes, Cell, Open, Page } from '../../core/types.ts';

const block = 256, preamble = 5; // 1 header page and 4 display pages
const utf8 = new TextDecoder();

// SSD1306 display order. Each byte is a vertical strip, least significant bit at the top.
// Join lit pixels on each scanline so the menu art stays sharp even at full-window zoom.
function screen(data: Bytes, name: string): Page {
  let path = '';
  for (let y = 0; y < 64; y++) {
    const row = (y >> 3) * 128, bit = 1 << (y & 7);
    for (let x = 0; x < 128;) {
      if (!(data[row + x] & bit)) { x++; continue; }
      const start = x++;
      while (x < 128 && data[row + x] & bit) x++;
      path += `M${start} ${y}H${x}v1H${start}Z`;
    }
  }
  return { name, w: 512, h: 256, svg: `<svg viewBox="0 0 128 64" shape-rendering="crispEdges"><rect width="128" height="64"/><path fill="white" d="${path}"/></svg>` };
}

const open: Open = (_, { bytes }) => {
  const r = new Reader(bytes, false), slots: { at: number; title: string }[] = [];
  const rows: Cell[][] = [['Screen', 'Category', 'Title', 'Version', 'Developer', 'Description']];
  let games = 0, damaged = false;
  // FX page addresses are 16-bit. Step by the slot length, never follow a link backwards.
  for (let page = 0; page < 0x10000 && page * block < bytes.length;) {
    const at = page * block;
    r.seek(at);
    if (r.left >= block && bytes[at] === 0xff && bytes.subarray(at, at + block).every(b => b === 0xff)) break;
    if (r.left < block || r.str(7) !== 'ARDUBOY') { damaged = true; break; }
    const category = r.u8(), next = r.skip(2).u16(), length = r.u16();
    const programPages = r.u8(), program = r.u16(), end = page + length;
    if (length < preamble || next !== end || end * block > bytes.length) { damaged = true; break; }
    // Program lengths use 128-byte AVR pages, unlike the absolute FX page addresses.
    const game = program !== 0xffff;
    if (game && (!programPages || program < page + preamble || program * block + programPages * 128 > end * block)) {
      damaged = true; break;
    }

    // Category screens have just a title and description. The unused tail is erased flash.
    const text = bytes.subarray(at + 57, at + block), pad = text.indexOf(0xff);
    const [title, second = '', author = '', info = ''] = utf8.decode(pad < 0 ? text : text.subarray(0, pad)).split('\0');
    slots.push({ at: at + block, title });
    rows.push([slots.length, category, title, game ? second : '', game ? author : '', game ? info : second]);
    if (game) games++;
    page = end;
  }
  if (!slots.length) throw new Error('No complete Arduboy FX slots');
  return {
    view: { kind: 'pages', count: slots.length, size: [512, 256] },
    page(i) {
      const { at, title } = slots[i];
      return screen(bytes.subarray(at, at + 1024), title);
    },
    also: [{ name: 'Index', view: { kind: 'table', sheets: [{ name: 'Cartridge', rows, header: true }] } }],
    facts: { Programs: games, Screens: slots.length, Preview: 'Menu images only. Programs are not run.',
      State: damaged ? 'Stopped at a damaged or incomplete slot' : undefined },
  };
};

export default open;
