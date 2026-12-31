// E57: an XML table of scans over packed columns of points, every page of the file ending in a checksum.
import { Reader, Xml } from '../../core/bytes.ts';
import type { Bytes, Opened, Page } from '../../core/types.ts';
import { Cloud } from './cloud.ts';

const num = (x: Xml | undefined, d = 0) => { const v = x ? parseFloat(x.text) : NaN; return Number.isFinite(v) ? v : d; };

/** One column: numbers packed in as few bits as their range needs, running on from packet to packet. */
class Column {
  name: string; private kind: string; private bits = 0; private min = 0; private scale = 1; private off = 0; private b: Bytes = new Uint8Array(); private at = 0; private v = new DataView(new ArrayBuffer(0));
  constructor(x: Xml, scaled = true) {
    this.name = x.tag; const t = x.attr.type, a = (k: string, d: number) => { const v = parseFloat(x.attr[k]); return Number.isFinite(v) ? v : d; }; this.kind = t;
    if (t === 'Float') { this.kind = x.attr.precision === 'single' ? 'f32' : 'f64'; this.bits = this.kind === 'f32' ? 32 : 64; } else if (t === 'Integer' || t === 'ScaledInteger') { this.min = a('minimum', -(2 ** 63)); const range = a('maximum', 2 ** 63) - this.min; this.bits = range <= 0 ? 0 : range >= 2 ** 53 ? 64 : range.toString(2).length; if (t === 'ScaledInteger' && scaled) { this.scale = a('scale', 1); this.off = a('offset', 0); } } else throw new Error('This scan is packed in an unknown way.');
  }
  feed(more: Bytes) { const from = this.at >> 3, rest = this.b.subarray(from), n = new Uint8Array(rest.length + more.length); n.set(rest); n.set(more, rest.length); this.b = n; this.v = new DataView(n.buffer); this.at &= 7; }
  get ready() { return this.bits ? Math.floor((this.b.length * 8 - this.at) / this.bits) : Infinity; }
  next(): number {
    if (this.bits === 0) return this.min * this.scale + this.off; const p = this.at >> 3; this.at += this.bits; if (this.kind === 'f32') return this.v.getFloat32(p, true); if (this.kind === 'f64') return this.v.getFloat64(p, true);
    let s = this.at - this.bits & 7, left = this.bits, m = 1, out = 0, q = p; while (left > 0) { const take = Math.min(8 - s, left); out += (this.b[q++] >> s & (1 << take) - 1) * m; m *= 2 ** take; left -= take; s = 0; } return (out + this.min) * this.scale + this.off;
  }
}

export function e57(b: Bytes): Opened {
  const head = new Reader(b, true, 16), end = head.u64(), xmlAt = head.u64(), xmlSize = head.u64(), page = head.u64(); if (page < 64 || page > 1 << 20 || xmlSize > b.length || xmlAt > b.length || end > b.length + page) throw new Error('This file is cut short.');
  const full = page - 4, whole = Math.floor(b.length / page), flat = new Uint8Array(whole * full + Math.max(0, b.length - whole * page - 4)); for (let i = 0; i * page < b.length; i++) flat.set(b.subarray(i * page, Math.min(b.length, i * page + full)).subarray(0, flat.length - i * full), i * full);
  const at = (physical: number) => Math.floor(physical / page) * full + physical % page, xml = Xml.parse(new TextDecoder().decode(flat.subarray(at(xmlAt), at(xmlAt) + xmlSize)));
  const root = xml.find('e57Root'); if (!root) throw new Error('This file is damaged.'); const scans = root.one('data3D')?.of('vectorChild') ?? [], tables = scans.map(s => s.one('points')).filter(p => !!p), total = tables.reduce((a, p) => a + (+p.attr.recordCount || 0), 0), fields = new Set(tables.flatMap(p => p.one('prototype')?.nodes.map(n => n.tag) ?? []));
  const photos = pictures(root, flat, at); if (!total && photos.length) return { view: { kind: 'pages', pages: photos }, facts: { Photos: photos.length } };
  const c = new Cloud(Math.min(total, flat.length * 8), { rgb: fields.has('colorRed'), amp: fields.has('intensity') }); c.metres = true; c.full = 255;
  for (const s of scans) {
    const p = s.one('points'), proto = p?.one('prototype'); if (!p || !proto) continue; const cols = proto.nodes.map(n => new Column(n)), col = (n: string) => cols.findIndex(c => c.name === n), out = new Float64Array(cols.length);
    const X = col('cartesianX'), Y = col('cartesianY'), Z = col('cartesianZ'), R = col('sphericalRange'), A = col('sphericalAzimuth'), E = col('sphericalElevation'), bad = [col('cartesianInvalidState'), col('sphericalInvalidState')], cr = col('colorRed'), cg = col('colorGreen'), cb = col('colorBlue'), ci = col('intensity'); if (X < 0 && R < 0) continue;
    const pose = s.one('pose'), q = pose?.one('rotation'), t = pose?.one('translation'), w = q ? num(q.one('w'), 0) : 1, x = num(q?.one('x')), y = num(q?.one('y')), z = num(q?.one('z')), l = w * w + x * x + y * y + z * z || 1, k = 2 / l, tx = num(t?.one('x')), ty = num(t?.one('y')), tz = num(t?.one('z'));
    const m = [1 - k * (y * y + z * z), k * (x * y - w * z), k * (x * z + w * y), k * (x * y + w * z), 1 - k * (x * x + z * z), k * (y * z - w * x), k * (x * z - w * y), k * (y * z + w * x), 1 - k * (x * x + y * y)], lim = s.one('colorLimits'), top = num(lim?.one('colorRedMaximum'), 255) || 255, il = s.one('intensityLimits'), i0 = num(il?.one('intensityMinimum')), i1 = num(il?.one('intensityMaximum'), 1);
    const r = new Reader(flat, true, at(+p.attr.fileOffset)); if (r.u8() !== 1) throw new Error('This file is damaged.'); r.skip(7); const size = r.u64(), first = r.u64(), stop = Math.min(flat.length, at(+p.attr.fileOffset) + size); r.seek(at(first)); let left = +p.attr.recordCount || 0;
    const drain = () => { let n = left; for (const c of cols) n = Math.min(n, c.ready); for (let i = 0; i < n; i++) {
      for (let j = 0; j < cols.length; j++) out[j] = cols[j].next(); if (bad[0] >= 0 && out[bad[0]] || bad[1] >= 0 && out[bad[1]]) continue; let a = out[X], b = out[Y], d = out[Z]; if (X < 0) { const h = out[R] * Math.cos(out[E]); a = h * Math.cos(out[A]); b = h * Math.sin(out[A]); d = out[R] * Math.sin(out[E]); } else if (!a && !b && !d) continue;
      c.add(m[0] * a + m[1] * b + m[2] * d + tx, m[3] * a + m[4] * b + m[5] * d + ty, m[6] * a + m[7] * b + m[8] * d + tz, cr < 0 ? 0 : out[cr] / top * 255, cg < 0 ? 0 : out[cg] / top * 255, cb < 0 ? 0 : out[cb] / top * 255, ci < 0 ? 0 : (out[ci] - i0) / (i1 - i0 || 1));
    } left -= n; };
    if (cols.every(c => c.ready === Infinity)) continue;
    while (left > 0 && r.pos + 4 <= stop) { const from = r.pos, kind = r.u8(); r.skip(1); const len = r.u16() + 1; if (kind === 1) { const n = r.u16(); if (n !== cols.length) throw new Error('This file is damaged.'); const sizes = Array.from({ length: n }, () => r.u16()); sizes.forEach((s, i) => cols[i].feed(r.bytes(s))); drain(); } else if (kind > 2) break; r.seek(from + len); }
  }
  const o = c.show(); if (scans.length > 1) o.facts!.Scans = scans.length; const when = num(root.one('creationDateTime')?.one('dateTimeValue')); if (when > 1e8) o.facts!.Captured = new Date((when + 315964800) * 1000).toISOString().slice(0, 10);
  if (photos.length) { o.facts!.Photos = photos.length; o.also = [{ name: 'Photos', view: { kind: 'pages', pages: photos } }, ...o.also ?? []].slice(0, 3) as Opened['also']; } return o;
}

function pictures(root: Xml, flat: Bytes, at: (p: number) => number): Page[] {
  const out: Page[] = []; for (const i of (root.one('images2D')?.of('vectorChild') ?? []).slice(0, 200)) { const r = ['pinholeRepresentation', 'sphericalRepresentation', 'cylindricalRepresentation', 'visualReferenceRepresentation'].map(n => i.one(n)).find(x => x && (x.one('jpegImage') ?? x.one('pngImage'))), f = r?.one('jpegImage') ?? r?.one('pngImage'); if (!r || !f) continue; const p = at(+f.attr.fileOffset) + 16, n = +f.attr.length, w = num(r.one('imageWidth')), h = num(r.one('imageHeight')); if (n > 0 && p + n <= flat.length && w > 0 && h > 0) out.push({ w, h, name: i.one('name')?.text || undefined, image: { w, h, blob: { type: f.tag === 'pngImage' ? 'image/png' : 'image/jpeg', data: flat.slice(p, p + n) } } }); } return out;
}
