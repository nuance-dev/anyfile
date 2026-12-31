import { Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { apart, known, paint, paper, sane, type Layer, type Mask, type Pixels } from './paint.ts';

/** The table every SAI file is scrambled with, 256 words. */
const KEY = Uint32Array.from('9913d29e83f58d3dd0be152686442eb77ec69bfb89d75f64fb51b239ff097c56a206ef1e973d668dc383770d1cb4cceb36f7108b40336bcd84d123bdafef5df390326747cbffa8dd25b94703d7c5a4bae40a17a0eadae6f26b73825076ecf24a6f2746cc9bf95e241eca68c5e71c59297817e56c2f99c471395a32b9614383435e3e4f8880a9332c1879c69f7a03d35412e89720f980448e03643576963c1d7bbbed01d6c512a6b151cb492b44badec9b2d54bc14e7c28931531c9a343a32ca555b25a8770d9fa79ef5b4ae38ae7f495923a85051d92650cc94a9a5c27d4bb141372a9f70c19a7fe64fa1a53f1a2eb6d9feb910f4ce10c4e208256017dfc98c4a046c8088e90e7be601de357f360f37c00cd6f77cc6ab9d424cc4e78ab1e0bfc6a8bc585fd70abf0d4a752611abf583445dcfe175f67e136948fd91565ad9ef581ab20e9d36eaf420f7f45c71bae72d9be116ac6df58b4d53f0b960ec2613f98b065f8b06259f975c49aee84297189630b6d991d09cf7a37692a6df867b68b022e10dbc26c34e93ca84b50a1ac6fc0bb5ca6184c34e4618342b379a979883ab60875092135af2b19f7aa886a49f281d3a176805914568cfd8b3625f63e1b2d9df60e14ce1157270adb5c7eb3738a0afa19c248e5590cbd627b37c312fc00b148d808cf07d6bd1c82bd50f1d891dea3b8fa86b340f5df2a809a7bea6e1720b8f1ed94a56bbf02be280d419fa8073b4dbc829e3144029f43e171e6d51fa9381f09583075e0e398d789f0e3110675073eb55704863e6ef1043bbc407f338dbcfb25886c8f225af4dd7a2ceaca358fc969dc9db8d6b4c65edc2fe60f93160a84519a3a294011dcf3063f41621623228cb75b28e9d166ae631b7f06d8c267da693c9454a5e8607c2170f4f2e294cb5b77a0f9b91522a6ec54950010dd78a73823e45877d3635a018e3069e039d055d5c341bf9c2400ea85c0a1d166059c860416ff1ae27e05c8b19c4c2dfe4df58fd2f0ce2a32e013c0eed637d7e9fec1e8a4890dcaf41803137291738ce1b053a29801267e2da15bdbadc4da4fcf95d474c02657811f226ceda74729523c5f0273c152ba68dd66f09b93c7edcf4f1474043193425d26b5768a0e683b2e952fdf302a6bae46a3559270b781d897eb4ecb51de49394d483f629c2153845eb40d64e247db0ed0302d8e4b4bf8125f2bd2b0ac3dc836ecc7871965b64c5cde9ea8bc27d18534903b42ec6f63a4fd91aa289d184d2b1e49b8a060adb5f6c7996d1f7d1cba8daae6e51a0fc3d94890e7167df6d2879bcd415096ac1b05acb5da375d24ee7f2eb6aaa535f738cad0ad10f8456e3a23fd5492b374553253c1a272469dfcdfe897bf7da6bbe2ae68ce38af5d783d0b524f21e44a257b31ce7a07b2562ce04533b708a48cee8aefc8fb71ff74e52fabcdb18796'.match(/.{8}/g)!, x => parseInt(x, 16));
const sum = (v: number) => KEY[v & 255] + KEY[v >>> 8 & 255] + KEY[v >>> 16 & 255] + KEY[v >>> 24];
const MODES: Record<string, string> = { pass: 'pass', norm: 'normal', 'mul ': 'multiply', scrn: 'screen', over: 'overlay', 'add ': 'add', 'sub ': 'linear burn', adsb: 'linear light' };

/** A SAI file is a small disk of its own: scrambled blocks of 4096 bytes, folders, files. */
class Disk {
  private readonly v: DataView; private readonly n: number; private readonly tables = new Map<number, DataView>(); readonly files = new Map<string, { at: number; size: number }>();
  constructor(b: Bytes) {
    this.v = new DataView(b.buffer, b.byteOffset, b.length); this.n = Math.floor(b.length / 4096); if (this.n < 3) throw new Error('cut short'); const t = this.table(0); let s = 0; for (let i = 1; i < 1024; i++) s = (s << 1 | s >>> 31) ^ t.getUint32(i * 4, true); if ((s | 1) >>> 0 !== t.getUint32(0, true)) throw new Error('not a SAI file'); this.folder(2, '', 0);
  }
  private table(i: number) { let t = this.tables.get(i); if (!t) { t = new DataView(new ArrayBuffer(4096)); let k = i; for (let j = 0; j < 1024; j++) { const c = this.v.getUint32(i * 4096 + j * 4, true), x = k ^ c ^ sum(k); t.setUint32(j * 4, x << 16 | x >>> 16, true); k = c; } this.tables.set(i, t); } return t; }
  private block(i: number, out: DataView, at: number) { let k = this.table(i & ~511).getUint32((i & 511) * 8, true); for (let j = 0; j < 4096; j += 4) { const c = this.v.getUint32(i * 4096 + j, true); out.setUint32(at + j, c - (k ^ sum(k)), true); k = c; } }
  private read(at: number, size: number): Uint8Array { const need = Math.ceil(size / 4096), out = new Uint8Array(Math.min(need, this.n) * 4096), v = new DataView(out.buffer); for (let i = 0, b = at; i < need; i++) { if (b < 1 || b >= this.n || !(b & 511)) throw new Error('cut short'); this.block(b, v, i * 4096); b = this.table(b & ~511).getUint32((b & 511) * 8 + 4, true); } return out.subarray(0, size); }
  private folder(at: number, path: string, deep: number) {
    if (deep > 4) return; const seen = new Set<number>(); for (let b = at; b && !seen.has(b); b = this.table(b & ~511).getUint32((b & 511) * 8 + 4, true)) { seen.add(b); const r = new Reader(this.read(b, 4096), true); for (let i = 0; i < 64; i++) { r.seek(i * 64); if (!r.u32()) continue; const name = r.str(32).split('\0')[0]; r.skip(2); const type = r.u8(); r.skip(1); const from = r.u32(), size = r.u32(); if (type === 0x10) this.folder(from, path + name + '/', deep + 1); else this.files.set(path + name, { at: from, size }); } }
  }
  file(n: string) { const f = this.files.get(n); return f ? this.read(f.at, f.size) : null; }
}

/** The painted tiles of a layer (n = 4) or a mask (n = 2), 32 × 32 each. The grid starts 8 pixels outside the canvas. */
function tiles(r: Reader, w: number, h: number, n: number) {
  sane(w, h); const tx = w >> 5, ty = h >> 5, map = r.bytes(tx * ty), px = new Uint8Array(w * h * n);
  for (let y = 0; y < ty; y++) for (let x = 0; x < tx; x++) if (map[y * tx + x]) for (let c = 0; c < (n === 4 ? 8 : 2); c++) {
    const size = r.u16(); if (!size) break; const s = r.bytes(size); if (c >= n) continue; let i = 0, o = 0; const at = (y * 32 * w + x * 32) * n + c;
    while (o < 1024 && i < size) { let k = s[i++]; if (k === 128) continue; const run = k > 128, v = s[i]; k = run ? 257 - k : k + 1; for (; k-- && o < 1024; o++) px[at + ((o >> 5) * w + (o & 31)) * n] = run ? v : s[i++]; if (run) i++; }
  } return px;
}

export async function sai(b: Bytes): Promise<Opened> {
  const disk = new Disk(b), canvas = disk.file('canvas'); if (!canvas) throw new Error('no canvas'); const c = new Reader(canvas, true).seek(4), W = c.u32(), H = c.u32(); sane(W, H); let dpi = 0;
  if (c.left >= 16 && c.str(4) === 'oser') { c.skip(4); const v = c.u32() / 65536; c.skip(2); dpi = Math.round(c.u16() ? v * 2.54 : v); }
  type Raw = { id: number; type: number; x: number; y: number; w: number; h: number; alpha: number; show: boolean; clip: boolean; mode: string; name: string; folder: number; owner: number; data: Reader };
  const list = (dir: string, table: string): Raw[] => {
    const t = disk.file(table); if (!t) return []; const r = new Reader(t, true), n = r.u32(), out: Raw[] = [];
    for (let i = 0; i < n && r.left >= 8; i++) {
      const id = r.u32(); r.skip(4); const f = disk.file(`${dir}/${id.toString(16).padStart(8, '0')}`); if (!f) continue; const d = new Reader(f, true), type = d.u32(); d.skip(4); const l: Raw = { id, type, x: d.i32(), y: d.i32(), w: d.u32(), h: d.u32(), alpha: 0, show: false, clip: false, mode: '', name: '', folder: 0, owner: 0, data: d }; d.skip(4); l.alpha = d.u8() / 100; l.show = !!d.u8(); d.skip(1); l.clip = !!d.u8(); d.skip(1); l.mode = [...d.str(4)].reverse().join('');
      for (let tag = d.str(4); tag !== '\0\0\0\0'; tag = d.str(4)) { const len = d.u32(), at = d.pos; if (tag === 'eman') l.name = d.str(Math.min(len, 256)).split('\0')[0]; else if (tag === 'difp') l.folder = d.u32(); else if (tag === 'dilp') l.owner = d.u32(); d.seek(at + len); } out.push(l);
    } return out;
  };
  const layers = list('layers', 'laytbl'), masks = list('sublayers', 'subtbl'), folders = new Map<number, Layer[]>(), roots: Layer[] = []; let plain = true; for (const l of layers) if (l.type === 8) folders.set(l.id, []);
  for (const l of layers) {
    if (!l.show) continue; const mode = MODES[l.mode] ?? '?'; if (!known(mode) || (l.type !== 3 && l.type !== 8)) plain = false; const m = masks.find(m => m.owner === l.id && m.type === 6 && m.show);
    const mask = m && (async (): Promise<Mask> => { const at = m.data.pos, s = tiles(m.data, m.w, m.h, 2); m.data.seek(at); const px = new Uint8Array(m.w * m.h); for (let i = 0; i < px.length; i++) px[i] = Math.min(255, (s[i * 2] << 8 | s[i * 2 + 1]) >> 6); return { x: m.x - 8, y: m.y - 8, w: m.w, h: m.h, px, out: 0 }; });
    const load = async (): Promise<Pixels | null> => { if (l.type !== 3 || !l.w || !l.h) return null; const px = tiles(l.data, l.w, l.h, 4); for (let i = 0; i < px.length; i += 4) { const a = px[i + 3], t = px[i]; px[i] = px[i + 2]; px[i + 2] = t; if (a && a < 255) for (let k = 0; k < 3; k++) px[i + k] = Math.min(255, Math.round(px[i + k] * 255 / a)); } return { x: l.x - 8, y: l.y - 8, w: l.w, h: l.h, px }; };
    (folders.get(l.folder) ?? roots).push({ name: l.name, alpha: l.alpha, mode, clip: l.clip, mask, ...(l.type === 8 ? { kids: folders.get(l.id)! } : { load }) });
  }
  const facts = { Dimensions: `${W} × ${H}`, Layers: layers.filter(l => l.type !== 8).length, Resolution: dpi ? `${dpi} dpi` : undefined }; let small: { w: number; h: number; px: Uint8Array } | null = null;
  try { const t = disk.file('thumbnail'); if (t) { const r = new Reader(t, true), w = r.u32(), h = r.u32(); if (r.str(4) === 'BM32' && w * h * 4 <= r.left) { const px = r.bytes(w * h * 4).slice(); for (let i = 0; i < px.length; i += 4) { const x = px[i]; px[i] = px[i + 2]; px[i + 2] = x; px[i + 3] = 255; } small = { w, h, px }; } } } catch { /* the layers may still be whole */ }
  try { const px = paper(W, H); await paint(px, W, H, roots); if (small ? apart(px, W, H, small.px, small.w, small.h) < (!plain ? 1.5 : masks.length ? 5 : 10) : plain) return { view: { kind: 'image', w: W, h: H, rgba: px }, facts }; } catch (e) { if (!small) throw e; }
  if (!small) throw new Error('unusual layers'); return { view: { kind: 'image', w: small.w, h: small.h, rgba: small.px }, facts: { ...facts, Shown: `the preview, ${small.w} × ${small.h}` } };
}
