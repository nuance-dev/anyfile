// node scripts/collisions.mjs [-v]    -v lists every ambiguous signature and its ranked candidates.
// Original in-memory fixtures (MIT). Only the complete map fixtures go to readers.
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { detect } from '../src/core/detect.ts';
import { checked } from '../src/core/possible.ts';

const all = [], verbose = process.argv.includes('-v');
for (const family of readdirSync('src/formats').sort()) {
  if (!existsSync(`src/formats/${family}/meta.ts`)) continue;
  for (const meta of (await import(`../src/formats/${family}/meta.ts`)).default) all.push({ family, meta });
}
const ids = (bytes, name = 'untitled') => detect(all, name, bytes).map(f => f.meta.id);
const encode = s => new TextEncoder().encode(s);

// Construct the shortest matching head. A nonzero filler exercises skipped offsets and ??.
// Reject partial hex parses (parseInt accepts "debt" as 0xdeb, which can never match a byte).
function head(id, { at = 0, is }) {
  const literal = is.startsWith("'"), tokens = literal ? [...is.slice(1)] : is.trim().split(/\s+/);
  assert(Number.isInteger(at) && at >= 0 && at + tokens.length <= 65536 && tokens.length, `${id}: bad magic range`);
  const b = new Uint8Array(at + tokens.length).fill(0xa5);
  for (const [i, token] of tokens.entries()) {
    if (!literal && token === '??') continue;
    assert(literal ? token.charCodeAt(0) <= 255 : /^[\da-f]{2}$/i.test(token), `${id}: invalid byte ${token}`);
    b[at + i] = literal ? token.charCodeAt(0) : parseInt(token, 16);
  }
  return b;
}

// A shared container may have more owners than the worker's six attempts. Require its
// reader to stay reachable with the normal filename, and report the bare-header losses.
let probes = 0, ambiguous = 0, named = 0;
const crowded = new Set();
const shared = {
  '49492a00': ['svs', 'ndpi', 'leica-scn', 'jpk'],
  '4d4d002a': ['svs', 'ndpi', 'leica-scn', 'jpk'],
  '49492b0008000000': ['ndpi', 'leica-scn', 'jpk'],
  '4d4d002b00080000': ['ndpi', 'leica-scn', 'jpk'],
  'd0cf11e0a1b11ae1': ['mix', 'zvi', 'oib'],
};
for (const { family, meta: m } of all) for (const sig of m.magic ?? []) {
  const b = head(m.id, sig), bare = ids(b), label = `${m.id} @${sig.at ?? 0} ${JSON.stringify(sig.is)}`;
  // Another signature or sniff belonging to this same type could hide a broken match.
  const only = [{ family, meta: { ...m, sniff: undefined, magic: [sig] } }];
  assert.equal(detect(only, 'untitled', b).length, 1, label);
  assert.equal(detect(only, 'untitled', b.subarray(0, -1)).length, 0, `${label} matched a short head`);
  probes++;
  assert(bare.includes(m.id), `${label} missing from ${bare}`);
  if (bare.length > 1) {
    ambiguous++;
    if (verbose) console.log(`${label} -> ${bare.join(' ')}`);
  }
  const name = m.ext.length ? 'untitled.' + m.ext[0] : m.names?.[0];
  if (name) {
    const found = ids(b, name);
    assert(found.slice(0, 6).includes(m.id), `${label} outside first six for ${name}: ${found}`);
    named++;
  }
  if (bare.indexOf(m.id) >= 6) {
    assert(name && shared[Buffer.from(b).toString('hex')]?.includes(m.id), `${label} crowded out: ${bare}`);
    crowded.add(m.id);
  }
}
console.log(`${all.length} types, ${probes} signatures, ${ambiguous} with competing candidates, ${named} named probes within six`);
console.log('Outside six on bare TIFF/BigTIFF or compound file headers:', [...crowded].join(' '));

// Fixed seed. A single punctuation byte can legitimately nominate XML or JSON.
let state = 0x51a7cafe, weak = 0;
function next(n) {
  state = (Math.imul(1664525, state) + 1013904223) >>> 0;
  return Math.floor(state / 2 ** 32 * n);
}
const word = () => Array.from({ length: 3 + next(9) }, () => String.fromCharCode(97 + next(26))).join('');
for (let i = 0; i < 256; i++) {
  const b = Uint8Array.from({ length: 1 + next(1024) }, () => next(256));
  for (const id of ids(b)) {
    assert(id === 'json' && (b[0] === 123 || b[0] === 91) || id === 'xml' && (b[0] === 60 || b[3] === 60), `binary #${i}: ${id}`);
    weak++;
  }
  assert.deepEqual(ids(encode(word() + '\n' + word())), [], `two lines #${i}`);
  assert.deepEqual(ids(encode(Array.from({ length: 4 + next(14) }, word).join(' ') + '.\n')), [], `sentence #${i}`);
}
console.log(`Seed 0x51a7cafe, 256 binary inputs (${weak} one-byte hits), 512 plain texts (no hits)`);

// A TablEdit marker at byte 56, independent of the registry. A truncated marker is insufficient.
const marker = new Uint8Array(60);
marker.set(encode('debt'), 56);
assert.equal(ids(marker)[0], 'tabledit');
assert(!ids(marker.subarray(0, 59)).includes('tabledit'));

// The LF in the shapefile code (9994) used to nominate an OSM outline ahead of the shape.
async function map(bytes, id, type, coords) {
  const [first] = detect(all, 'untitled', bytes);
  assert.equal(first?.meta.id, id);
  const open = (await import(`../src/formats/${first.family}/open.ts`)).default;
  const result = await open(id, { bytes, name: 'untitled', ext: '', sibling: async () => null });
  checked(result);
  const { view } = result;
  assert.equal(view.kind, 'map');
  assert.equal(view.features.length, 1);
  assert.equal(view.features[0].type, type);
  assert.deepEqual(view.features[0].coords, coords);
}
const point = new Uint8Array(128), v = new DataView(point.buffer);
v.setUint32(0, 9994); v.setUint32(24, 64); // length in 16-bit words
v.setUint32(28, 1000, true); v.setUint32(32, 1, true);
v.setUint32(100, 1); v.setUint32(104, 10); v.setUint32(108, 1, true);
for (const offset of [36, 52, 112]) { // bounding box and the single point
  v.setFloat64(offset, -2.5, true); v.setFloat64(offset + 8, 4, true);
}
assert.equal(ids(point.subarray(0, 24))[0], 'shp');
assert(!ids(encode('hill\n1\n  1 2')).includes('osm-poly'));
await map(point, 'shp', 'point', [[[-2.5, 4]]]);
await map(encode('hill\n1\n  1 2\n  1 3\n  2 2\n  1 2\nEND\nEND\n'), 'osm-poly', 'polygon', [[[1, 2], [1, 3], [2, 2], [1, 2]]]);
console.log('Extensionless TablEdit marker, shapefile point and OSM polygon OK');
