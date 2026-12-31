// Eagle boards, schematics and libraries from before version 6 (1988 to 2011), which are not XML: one row of 24 bytes for each thing, every row saying how many rows are inside it,
// then the longer names, then the design rules. They are read into the same tree that version 6 writes, and the reader for that one draws them.
// The rows were worked out from the notes of pyeagle and checked against Arduino's own boards, from version 4.14 to 5.11.
import type { Bytes } from '../../core/types.ts';
import { Xml } from '../../core/bytes.ts';

type Row = { t: number; at: number; kids: Row[][]; s: string[] };
const mm = (v: number) => String(v / 1e4), yes = (v: unknown) => v ? 'yes' : 'no', two = (n: number) => String(Math.round(n * 1000) / 1000);
/** Where each kind of row keeps its names (place, length), in the order in which the long ones were put aside. */
const NAMES: Record<number, [number, number][]> = { 0x13: [[15, 9]], 0x14: [[19, 5]], 0x15: [[16, 8]], 0x17: [[16, 8]], 0x18: [[16, 8]], 0x19: [[16, 8], [10, 6]], 0x1c: [[16, 8]], 0x1d: [[16, 8]], 0x1e: [[18, 6], [13, 5]], 0x1f: [[16, 8]], 0x2a: [[19, 5]], 0x2b: [[19, 5]], 0x2c: [[14, 10]], 0x2d: [[16, 8]], 0x2f: [[10, 14], [2, 8]], 0x31: [[18, 6]], 0x36: [[19, 5], [6, 13]], 0x37: [[18, 6], [13, 5], [8, 5]], 0x38: [[16, 8], [11, 5]], 0x3a: [[4, 20]], 0x41: [[18, 6]], 0x42: [[7, 17], [2, 5]] };
const PAD = ['square', 'round', 'octagon', 'long', 'offset'], RULES = ['PadTop', 'PadInner', 'PadBottom', 'ViaOuter', 'ViaInner'];

export function modern(b: Bytes): Xml {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength), u8 = (a: number) => b[a], u16 = (a: number) => d.getUint16(a, true), i32 = (a: number) => d.getInt32(a, true), u32 = (a: number) => d.getUint32(a, true), words = new TextDecoder('windows-1252');
  const major = u8(8), rows = Math.min(u32(4), Math.floor(b.length / 24)), end = rows * 24, list = end + 8 <= b.length && u32(end) === 0x19991213 ? words.decode(b.subarray(end + 8, end + 8 + u32(end + 4))).split('\0') : []; let next = 0, i = 1;
  const counts = (t: number, a: number): number[] => { switch (t) {
    case 0x14: return [major >= 5 ? u32(a + 12) : 0, u32(a + 4), u32(a + 8)]; case 0x15: return [u32(a + 4), u32(a + 8), u32(a + 12)]; case 0x17: case 0x18: case 0x19: return [u32(a + 4)];
    case 0x1a: return [u16(a + 2), u32(a + 12), u32(a + 16), u32(a + 20)]; case 0x1b: return [u32(a + 12), u16(a + 2), u32(a + 16), u32(a + 20)]; case 0x37: return [u16(a + 4), u16(a + 2)];
    case 0x1c: case 0x1d: case 0x1e: case 0x1f: case 0x20: case 0x21: case 0x2e: case 0x30: case 0x36: case 0x38: case 0x3a: return [u16(a + 2)]; } return []; };
  const row = (stop: number, deep: number): Row => { const at = 24 * i++, t = u8(at), s = (NAMES[t] ?? []).map(([p, n]) => u8(at + p) === 0x7f ? list[next++] ?? '' : words.decode(b.subarray(at + p, at + p + n)).replace(/\0[^]*$/, '')), kids = deep > 12 ? [] : counts(t, at).map(n => { const to = Math.min(stop, i + n), out: Row[] = []; while (i < to) out.push(row(to, deep + 1)); return out; }); return { t, at, kids, s }; };
  const head: Row[] = [], first = Math.min(rows, 1 + u16(2)); while (i < first) head.push(row(first, 1)); if (i >= rows) throw new Error('This Eagle file holds no drawing.'); const top = row(rows, 1);

  const E = (tag: string, a: Record<string, string>, ...kids: (Xml | string)[]) => { const x = new Xml(tag, a); x.kids = kids; return x; };
  const spin = (a: number, mask = 0xfff) => { const v = u16(a), g = (v & mask) * 360 / 4096; return `${v & 0x4000 ? 'S' : ''}${v & 0x1000 ? 'M' : ''}R${two(g)}`; }, xy = (a: number) => ({ x: mm(i32(a + 4)), y: mm(i32(a + 8)) }), word = (a: number) => ({ ...xy(a), size: mm(u16(a + 12) * 2), layer: String(u8(a + 3)), ratio: String(u8(a + 14) >> 2 & 31), rot: spin(a + 16) });
  /** Both ends of a line, and how far it turns on the way: a middle and a side for a curve. */
  const wire = (a: number) => {
    const k = u8(a + 23); let x1 = i32(a + 4), y1 = i32(a + 8), x2 = i32(a + 12), y2 = i32(a + 16), cx = NaN, cy = NaN;
    if (k === 0x81) { const f = u8(a + 19), n = (p: number, q: number) => (u8(p) | u8(p + 1) << 8 | u8(p + 2) << 16) - (f & q ? 1 << 24 : 0), c = (u8(a + 7) | u8(a + 11) << 8 | u8(a + 15) << 16) - (f & 1 ? 1 << 24 : 0); x1 = n(a + 4, 2); y1 = n(a + 8, 4); x2 = n(a + 12, 8); y2 = n(a + 16, 16); const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, dx = x2 - x1, dy = y2 - y1; if (Math.abs(dx) < Math.abs(dy)) { cx = c; cy = (mx - cx) * dx / dy + my; } else { cy = c; cx = (my - cy) * dy / dx + mx; } }
    else if (k >= 0x78 && k <= 0x7b) { cx = k === 0x78 || k === 0x7b ? Math.min(x1, x2) : Math.max(x1, x2); cy = k < 0x7a ? Math.min(y1, y2) : Math.max(y1, y2); } else if (k >= 0x7c && k <= 0x7f) { cx = (x1 + x2) / 2; cy = (y1 + y2) / 2; }
    const o: Record<string, string> = { x1: mm(x1), y1: mm(y1), x2: mm(x2), y2: mm(y2) }; if (Number.isFinite(cx) && Number.isFinite(cy)) { const turn = (Math.atan2(y2 - cy, x2 - cx) - Math.atan2(y1 - cy, x1 - cx)) * 180 / Math.PI, on = (turn % 360 + 360) % 360; o.curve = two(u8(a + 22) & 0x20 ? on : on - 360); } return o;
  };
  const DASH = ['continuous', 'longdash', 'shortdash', 'dashdot'];
  /** Everything that is drawn. */
  const item = (r: Row): Xml | null => { const a = r.at; switch (r.t) {
    case 0x22: return u8(a + 23) === 1 ? null : E('wire', { ...wire(a), width: mm(u16(a + 20) * 2), layer: String(u8(a + 3)), style: DASH[u8(a + 22) & 3] });
    case 0x25: return E('circle', { ...xy(a), radius: mm(i32(a + 12)), width: mm(u32(a + 20) * 2), layer: String(u8(a + 3)) });
    case 0x26: return E('rectangle', { x1: mm(i32(a + 4)), y1: mm(i32(a + 8)), x2: mm(i32(a + 12)), y2: mm(i32(a + 16)), layer: String(u8(a + 3)), rot: spin(a + 20) });
    case 0x27: return E('junction', xy(a)); case 0x28: return E('hole', { ...xy(a), drill: mm(u32(a + 12) * 2) });
    case 0x29: { const l = u8(a + 16); return E('via', { ...xy(a), drill: mm(u16(a + 12) * 2), diameter: mm(u16(a + 14) * 2), shape: PAD[u8(a + 2) & 3], extent: `${(l & 15) + 1}-${(l >> 4) + 1}`, alwaysstop: yes(u8(a + 17) & 1) }); }
    case 0x2a: { const f = u8(a + 18); return E('pad', { ...xy(a), name: r.s[0], drill: mm(u16(a + 12) * 2), diameter: mm(u16(a + 14) * 2), shape: PAD[u8(a + 2) & 7] ?? 'round', rot: spin(a + 16), stop: yes(!(f & 1)), thermals: yes(!(f & 4)), first: yes(f & 8) }); }
    case 0x2b: { const f = u8(a + 18); return E('smd', { ...xy(a), name: r.s[0], dx: mm(u16(a + 12) * 2), dy: mm(u16(a + 14) * 2), layer: String(u8(a + 3)), roundness: String(u8(a + 2)), rot: spin(a + 16), stop: yes(!(f & 1)), cream: yes(!(f & 2)), thermals: yes(!(f & 4)) }); }
    case 0x2c: { const f = u8(a + 2), g = u8(a + 12); return E('pin', { ...xy(a), name: r.s[0], function: ['none', 'dot', 'clk', 'dotclk'][f & 3], visible: ['off', 'pad', 'pin', 'both'][f >> 6], length: ['point', 'short', 'middle', 'long'][g >> 4 & 3], rot: `R${(g >> 6) * 90}` }); }
    case 0x31: return E('text', word(a), r.s[0]); case 0x33: return E('label', word(a));
    case 0x21: return E('polygon', { width: mm(u16(a + 12) * 2), spacing: mm(u16(a + 14) * 2), isolate: mm(u16(a + 16) * 2), layer: String(u8(a + 18)), pour: u8(a + 19) & 1 ? 'hatch' : 'solid', rank: String(u8(a + 19) >> 1 & 7), thermals: yes(u8(a + 19) & 128), orphans: yes(u8(a + 19) & 64) }, ...(r.kids[0] ?? []).filter(k => k.t === 0x22 && u8(k.at + 23) !== 1).map(k => { const w = wire(k.at); return E('vertex', { x: w.x1, y: w.y1, ...w.curve ? { curve: w.curve } : {} }); }));
    case 0x43: { const o = u8(a + 22); return E('frame', { x1: mm(i32(a + 4)), y1: mm(i32(a + 8)), x2: mm(i32(a + 12)), y2: mm(i32(a + 16)), columns: String(u8(a + 20)), rows: String(u8(a + 21)), layer: String(u8(a + 3)), 'border-bottom': yes(o & 1), 'border-right': yes(o & 2), 'border-top': yes(o & 4), 'border-left': yes(o & 8) }); }
  } return null; };
  const items = (l: Row[] = []) => l.map(item).filter(x => !!x);
  /** The words of a part that were moved by hand. */
  const moved = (l: Row[] = []) => { const vals = l.filter(k => k.t === 0x42).map(k => k.s[0]); let n = 0; return l.flatMap(k => { if (k.t === 0x34 || k.t === 0x35) return [E('attribute', { name: k.t === 0x34 ? 'NAME' : 'VALUE', ...word(k.at) })]; if (k.t === 0x3f) return [E('attribute', { name: 'PART', ...word(k.at) })]; if (k.t !== 0x41) return []; const v = vals[n++] ?? '', m = /^([^=\x01-\x1f]+)[=\x01-\x1f]([^]*)$/.exec(v); return [E('attribute', { name: k.s[0] || m?.[1] || '', ...m ? { value: m[2] } : {}, ...word(k.at) })]; }); };

  const drawn = (r?: Row) => r?.kids[0] ?? [], group = (l: Row | undefined, t: number) => drawn(l?.t === t ? l : l?.kids.flat().find(k => k.t === t));
  const library = (l: Row, name: string) => {
    const syms = group(l, 0x18), packs = group(l, 0x19), called = (r: Row | undefined, n: number) => r?.s[0] || `#${n}`;
    return E('library', { name }, E('packages', {}, ...packs.map((p, n) => E('package', { name: called(p, n) }, ...items(p.kids[0])))), E('symbols', {}, ...syms.map((s, n) => E('symbol', { name: called(s, n) }, ...items(s.kids[0])))), E('devicesets', {}, ...group(l, 0x17).map((v, n) => {
      const gates = v.kids[1] ?? [], bytes = u8(v.at + 7) >> 7, bits = u8(v.at + 7) & 15, sym = (g?: Row) => g ? u16(g.at + 14) - 1 : -1;
      return E('deviceset', { name: called(v, n), prefix: v.s[2], uservalue: yes(u8(v.at + 6) & 1) }, E('gates', {}, ...gates.map((g, q) => E('gate', { name: called(g, q), symbol: called(syms[sym(g)], sym(g)), ...xy(g.at) }))), E('devices', {}, ...(v.kids[0] ?? []).map(p => {
        const k = u16(p.at + 4) - 1, pads = (packs[k]?.kids[0] ?? []).filter(q => q.t === 0x2a || q.t === 0x2b), slots = (p.kids[0] ?? []).filter(q => q.t === 0x3c).flatMap(q => Array.from({ length: bytes ? 22 : 11 }, (_, j) => bytes ? u8(q.at + 2 + j) : u16(q.at + 2 + j * 2)));
        return E('device', { name: p.s[0], package: called(packs[k], k) }, E('connects', {}, ...pads.flatMap((q, j) => { const s = slots[j]; if (!s) return []; const g = (s >> bits) - 1, pin = (s & (1 << bits) - 1) - 1, pins = (syms[sym(gates[g])]?.kids[0] ?? []).filter(z => z.t === 0x2c); return gates[g] && pins[pin] ? [E('connect', { gate: called(gates[g], g), pin: pins[pin].s[0], pad: q.s[0] })] : []; })));
      })));
    })));
  };
  const version = `${major}.${String(u8(9)).padStart(2, '0')}`, wrap = (x: Xml) => E('#root', {}, E('eagle', { version }, E('drawing', {}, x)));
  if (top.t === 0x15) return wrap(library(top, top.s[0]));
  // a board holds only the footprints of its libraries
  const shelf = top.kids[top.t === 0x14 ? 1 : 0].filter(k => k.t === (top.t === 0x14 ? 0x15 : 0x19)), libraries = E('libraries', {}, ...shelf.map((l, n) => library(l, String(n + 1)))), named = (l: Row | undefined, t: number, n: number) => group(l, t)[n - 1]?.s[0] || `#${n - 1}`;
  if (top.t === 0x1b) {
    const parts = top.kids[2].filter(k => k.t === 0x2e), label = (r?: Row) => r?.kids[0]?.find(k => k.t === 0x2f)?.s ?? ['', ''];
    return wrap(E('board', {}, E('plain', {}, ...items(top.kids[1])), libraries, rules(), E('elements', {}, ...parts.map(r => { const l = u16(r.at + 12), a = moved(r.kids[0]), [value, name] = label(r); return E('element', { name, value, library: String(l), package: named(shelf[l - 1], 0x19, u16(r.at + 14)), ...xy(r.at), rot: spin(r.at + 16), smashed: yes(a.length || u8(r.at + 18) & 1) }, ...a); })),
      E('signals', {}, ...top.kids[3].filter(k => k.t === 0x1c).map(n => E('signal', { name: n.s[0] }, ...items(n.kids[0]), ...(n.kids[0] ?? []).filter(k => k.t === 0x3e).flatMap(k => { const e = parts[u16(k.at + 4) - 1]; if (!e) return []; const p = group(shelf[u16(e.at + 12) - 1], 0x19)[u16(e.at + 14) - 1], pad = (p?.kids[0] ?? []).filter(q => q.t === 0x2a || q.t === 0x2b)[u16(k.at + 6) - 1]; return pad ? [E('contactref', { element: label(e)[1], pad: pad.s[0] })] : []; }))))));
  }
  if (top.t !== 0x14) throw new Error('This Eagle file holds no drawing.');
  const parts = new Map<string, Xml>(), sheets = top.kids[2].filter(k => k.t === 0x1a).map(t => {
    const [plain, devs, buses, nets] = t.kids, segs = (n: Row, name: string) => ({ name, segs: (n.kids[0] ?? []).filter(k => k.t === 0x20).map(k => E('segment', {}, ...items(k.kids[0]))) }), put = (tag: string, l: Row[]) => l.map(n => { const q = segs(n, n.s[0]); return E(tag, { name: q.name }, ...q.segs); });
    const instances = devs.filter(k => k.t === 0x38).flatMap((p, no) => {
      const l = u16(p.at + 4), lib = shelf[l - 1], dev = lib && group(lib, 0x17)[u16(p.at + 6) - 1], [value, name] = p.s, id = name || `#${no}`, uses = dev && u8(dev.at + 6) & 1; if (!parts.has(id)) parts.set(id, E('part', { name: id, library: String(l), deviceset: named(lib, 0x17, u16(p.at + 6)), device: dev?.kids[0]?.[u8(p.at + 8) - 1]?.s[0] ?? '', ...value || uses ? { value } : {} }));
      return (p.kids[0] ?? []).filter(k => k.t === 0x30 && (major < 5 || u16(k.at + 12))).map(k => { const g = u16(k.at + 14) - 1, a = moved(k.kids[0]); return E('instance', { part: id, gate: dev?.kids[1]?.[g]?.s[0] || `#${g}`, ...xy(k.at), rot: spin(k.at + 16, 0xc00), smashed: yes(a.length || u8(k.at + 18) & 1) }, ...a); });
    });
    return E('sheet', {}, E('plain', {}, ...items(plain)), E('instances', {}, ...instances), E('busses', {}, ...put('bus', buses)), E('nets', {}, ...put('net', nets)));
  });
  return wrap(E('schematic', {}, libraries, E('parts', {}, ...parts.values()), E('sheets', {}, ...sheets)));

  /** The few design rules that decide how copper looks: how wide a ring around a drill is, and how far poured copper stays away. */
  function rules(): Xml {
    let a = end + 12 + (end + 8 <= b.length ? u32(end + 4) : 0); const out: Xml[] = [], n = major >= 5 ? 7 : 5; while (a + 240 < b.length && !(u32(a) === 0x12345678)) a++; if (a + 240 >= b.length) return E('designrules', {}); const put = (name: string, value: string) => out.push(E('param', { name, value }));
    put('mdWireWire', `${mm(u32(a + 4))}mm`); a += 4 + 36 + 8 + 12 + 8 + 8 + (major >= 5 ? 12 : 0); for (let k = 0; k < 5; k++) { const p = d.getFloat64(a + k * 8, true), lo = u32(a + n * 8 + k * 8), hi = u32(a + n * 8 + k * 8 + 4); if (!(p >= 0 && p <= 1 && lo <= hi && hi < 1e6)) return E('designrules', {}, out[0]); put(`rv${RULES[k]}`, String(p)); put(`rlMin${RULES[k]}`, `${mm(lo)}mm`); put(`rlMax${RULES[k]}`, `${mm(hi)}mm`); }
    // how far the mask stays off the copper, and up to which drill a via is covered by it
    a += n * 16 + 12 + 16; if (a + 20 <= b.length && u32(a) < 1e6 && u32(a + 16) < 1e7) { put('mlMinStopFrame', `${mm(u32(a))}mm`); put('mlMaxStopFrame', `${mm(u32(a + 4))}mm`); put('mlViaStopLimit', `${mm(u32(a + 16))}mm`); } return E('designrules', {}, ...out);
  }
}
