// Standalone 3D OOGL objects. https://geomview.sourceforge.io/docs/html/Object-File-Formats.html
import { Reader, ascii } from '../../core/bytes.ts';
import type { Mesh, Open, Opened } from '../../core/types.ts';

const maxVertices = 1_000_000;
const space = (c: number) => c === 32 || (c >= 9 && c <= 13);

class Oogl extends Reader {
  binary = false;
  alpha?: number;
  varying = false;

  skipSpace() {
    while (!this.end) {
      if (space(this.b[this.pos])) this.pos++;
      else if (this.b[this.pos] === 35) {
        while (!this.end && this.b[this.pos] !== 10 && this.b[this.pos] !== 13) this.pos++;
      } else break;
    }
  }
  word() {
    this.skipSpace();
    const start = this.pos;
    while (!this.end && !space(this.b[this.pos]) && this.b[this.pos] !== 35) this.pos++;
    if (this.pos === start || this.pos - start > 64) throw new Error('Invalid OOGL token');
    return ascii(this.b, start, this.pos - start);
  }
  encoding() {
    this.skipSpace();
    if (this.b[this.pos] !== 66) return;
    if (this.word() !== 'BINARY') throw new Error('Unknown OOGL encoding');
    // The first byte after the newline is data, even if it looks like whitespace.
    const lf = this.b.indexOf(10, this.pos);
    if (lf < 0 || !/^[ \t\r]*(?:#.*)?\r?$/.test(ascii(this.b, this.pos, lf - this.pos))) throw new Error('Invalid BINARY header');
    this.pos = lf + 1;
    this.binary = true;
  }
  integer(short = false) {
    if (this.binary) return short ? this.i16() : this.i32();
    const s = this.word();
    if (!/^[+-]?\d+$/.test(s) || !Number.isSafeInteger(+s)) throw new Error('Invalid OOGL count');
    return +s;
  }
  real() {
    let v: number;
    if (this.binary) v = this.f32();
    else {
      const s = this.word();
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s)) throw new Error('Invalid OOGL number');
      v = +s;
    }
    if (!(Math.abs(v) <= 1e15)) throw new Error('Invalid OOGL coordinate');
    return v;
  }
  rgba(rgb: Float32Array, i: number) {
    for (let k = 0; k < 4; k++) {
      const v = this.real();
      if (v < 0 || v > 1) throw new Error('Invalid OOGL colour');
      if (k < 3) rgb[i + k] = v;
      else if (this.alpha === undefined) this.alpha = v;
      else if (v !== this.alpha) this.varying = true;
    }
  }
}

function vect(r: Oogl): Opened {
  const lines = r.integer(), vertices = r.integer(), count = r.integer();
  const minBytes = r.binary ? lines * 4 + vertices * 12 + count * 16 : (lines * 2 + vertices * 3 + count * 4) * 2 - 1;
  if (lines < 1 || vertices < lines || vertices > maxVertices || count < 0 || count > vertices || minBytes > r.left)
    throw new Error('Invalid VECT dimensions');

  const lengths = new Int16Array(lines), counts = new Int16Array(lines);
  let nv = 0, nc = 0;
  for (let i = 0; i < lines; i++) {
    const n = r.integer(true);
    if (!n || n < -32768 || n > 32767) throw new Error('Invalid VECT line length');
    lengths[i] = n;
    nv += Math.abs(n);
  }
  for (let i = 0; i < lines; i++) {
    const n = r.integer(true);
    if (n !== 0 && n !== 1 && (n !== Math.abs(lengths[i]) || n > 32767)) throw new Error('Invalid VECT colour count');
    counts[i] = n;
    nc += n;
  }
  if (nv !== vertices || nc !== count) throw new Error('Inconsistent VECT totals');

  const positions = new Float32Array(3 * vertices), colors = count ? new Float32Array(3 * vertices) : undefined;
  for (let i = 0; i < positions.length; i++) positions[i] = r.real();

  // A zero count inherits the last colour. Keep any initial uncoloured paths in the viewer's default material.
  const plain = { lines: [] as number[], points: [] as number[] }, painted = { lines: [] as number[], points: [] as number[] };
  let start = 0, group = plain;
  for (let i = 0; i < lines; i++) {
    const n = Math.abs(lengths[i]);
    if (counts[i]) group = painted;
    for (let j = 0; j < n; j++) {
      const v = start + j;
      if (colors && group === painted) {
        if (counts[i] > j) r.rgba(colors, 3 * v);
        else colors.copyWithin(3 * v, 3 * v - 3, 3 * v);
      }
      if (n === 1) group.points.push(v);
      else if (j) group.lines.push(v - 1, v);
    }
    if (lengths[i] < -1) group.lines.push(start + n - 1, start);
    start += n;
  }
  const meshes: Mesh[] = [];
  for (const g of [plain, painted]) for (const mode of ['lines', 'points'] as const) {
    if (g[mode].length) meshes.push({ mode, size: mode === 'points' ? 1 : undefined, positions, indices: Uint32Array.from(g[mode]), colors: g === painted ? colors : undefined });
  }
  return { view: { kind: 'mesh', meshes }, facts: { Paths: lines, Vertices: vertices, Colours: count } };
}

// For a concave face the two triangles across the outside diagonal have opposite winding.
function splitQuad(p: Float32Array, v: number) {
  const a = v * 3, b = a + 3, c = a + 6, d = a + 9;
  const x = p[c] - p[a], y = p[c + 1] - p[a + 1], z = p[c + 2] - p[a + 2];
  const along = (i: number) => (p[i] - p[a]) * x + (p[i + 1] - p[a + 1]) * y + (p[i + 2] - p[a + 2]) * z;
  let dot = 0;
  for (let k = 0; k < 3; k++) dot += (p[b + k] - p[a + k]) * (p[d + k] - p[a + k]);
  return dot * (x * x + y * y + z * z) > along(b) * along(d)
    ? [v, v + 1, v + 3, v + 1, v + 2, v + 3]
    : [v, v + 1, v + 2, v, v + 2, v + 3];
}

function quad(r: Oogl, key: string): Opened {
  const normal = key.includes('N'), colour = key.startsWith('C');
  const stride = 3 + (normal ? 3 : 0) + (colour ? 4 : 0);
  let vertices: number;
  if (r.binary) {
    vertices = 4 * r.integer();
    if (vertices * stride * 4 > r.left) throw new Error('Truncated QUAD');
  } else {
    // Text QUAD has no count. Count fields before allocating any vertex buffers.
    const start = r.pos;
    let fields = 0;
    while (!r.end) {
      r.word();
      if (++fields > stride * maxVertices) throw new Error('QUAD too large');
      r.skipSpace();
    }
    r.seek(start);
    vertices = fields / stride;
  }
  if (vertices <= 0 || vertices > maxVertices || vertices % 4) throw new Error('Invalid QUAD dimensions');
  const positions = new Float32Array(3 * vertices), indices = new Uint32Array(vertices / 4 * 6);
  const normals = normal ? new Float32Array(positions.length) : undefined;
  const colors = colour ? new Float32Array(positions.length) : undefined;
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) positions[i + k] = r.real();
    if (normals) for (let k = 0; k < 3; k++) normals[i + k] = r.real();
    if (colors) r.rgba(colors, i);
  }
  for (let v = 0; v < vertices; v += 4) indices.set(splitQuad(positions, v), v / 4 * 6);
  return { view: { kind: 'mesh', meshes: [{ positions, indices, normals, colors }] }, facts: { Quadrilaterals: vertices / 4 } };
}

const open: Open = (id, { bytes }) => {
  if (bytes.length > 64 * 1024 * 1024) throw new Error('OOGL file too large');
  const r = new Oogl(bytes, false), key = r.word();
  if (id === 'geomview-vect' ? key !== 'VECT' : !/^C?N?(QUAD|POLY)$/.test(key)) throw new Error('Expected a 3D VECT or QUAD object');
  r.encoding();
  const out = key === 'VECT' ? vect(r) : quad(r, key);
  r.skipSpace();
  if (!r.end) throw new Error('Extra data after OOGL object');
  if (r.varying) out.facts = { ...out.facts, Omitted: 'Varying vertex opacity' };
  else if (out.view.kind === 'mesh') for (const mesh of out.view.meshes) if (mesh.colors) mesh.opacity = r.alpha;
  return out;
};
export default open;
