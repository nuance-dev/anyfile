import { decodeText, size as human } from '../../core/bytes.ts';
import { detect, looksText } from '../../core/detect.ts';
import type { Bytes, Input, Open, Opened } from '../../core/types.ts';
import { type Arc, Locked, LOCKED, plain } from './arc.ts';
import { CUT, le16, le32 } from './out.ts';
import { unwrap, wrapping } from './single.ts';
import { isTar, tar } from './tar.ts';

const TARS: Record<string, string> = { tgz: 'gz', tbz2: 'bz2', txz: 'xz', tzst: 'zst', crate: 'gz', npm: 'gz', unitypackage: 'gz' };
const HOW: Record<string, string> = { gz: 'gzip', bz2: 'bzip2', xz: 'xz', zst: 'Zstandard', lz4: 'LZ4', lzma: 'LZMA', lz: 'lzip', z: 'compress', br: 'Brotli', snappy: 'Snappy', lzo: 'LZO', zlib: 'zlib', lrz: 'lrzip', rz: 'rzip' };
const ENDS = /\.(gz|gzip|bgz|bz2?|xz|zstd?|lz4|lzma|lz|z|br|sz|snappy|lzo|zz|zlib|lrz|rz)$/i, SHORT: Record<string, string> = { tgz: 'tar', taz: 'tar', tbz: 'tar', tbz2: 'tar', tb2: 'tar', txz: 'tar', tzst: 'tar', tlz: 'tar', tzo: 'tar', svgz: 'svg', emz: 'emf', wmz: 'wmf' };

const locked = (name: string): Opened => ({ view: { kind: 'cards', cards: [{ title: name.split('/').pop()!, lines: [['', `${LOCKED}. Even the names of the files inside are hidden.`]] }] }, facts: { Locked: 'Yes' } });
function show(a: Arc, facts: Opened['facts'] = {}): Opened {
  const f = a.files.filter(e => !e.dir), total = f.reduce((n, e) => n + (e.size ?? 0), 0), shut = f.filter(e => e.encrypted).length;
  return { view: { kind: 'files', entries: plain(a.files) }, read: a.read, facts: { Files: f.length, Unpacked: total ? human(total) : undefined, ...a.facts, ...facts, Locked: shut ? shut === f.length ? LOCKED : `${shut} of ${f.length} files` : undefined, 'End missing': a.cut ? 'Yes, some files may be broken' : undefined }, also: a.note ? [{ name: 'Comment', view: { kind: 'text', text: a.note } }] : undefined };
}

let deep = 0;
/** One packed file is that file: it opens as itself. Without the app around (in tests) it is listed. */
async function itself(name: string, data: Uint8Array, input: Input, facts: Opened['facts'], date?: number): Promise<Opened> {
  const one: Opened = { view: { kind: 'files', entries: [{ path: name, size: data.length, date }] }, facts, read: () => data }; if (deep > 3 || !data.length) return one;
  let core: typeof import('../../core/registry.ts'); try { core = await import('../../core/registry.ts'); } catch { return one; }
  deep++; try {
    const inner: Input = { name, ext: name.toLowerCase().split('.').pop()!, bytes: data, sibling: input.sibling };
    for (const f of detect(core.all, name, data.subarray(0, 65536)).slice(0, 5)) try { const o = await (await core.load(f.family))(f.meta.id, inner); if (o?.view && o.view.kind !== 'hex') return { ...o, facts: { Inside: f.meta.name, ...o.facts, ...facts } }; } catch { /* the next guess */ }
    if (looksText(data)) return { view: { kind: 'text', text: decodeText(data) }, facts }; return one;
  } finally { deep--; }
}

async function packed(id: string, input: Input): Promise<Opened> {
  const kind = TARS[id] ?? id, b = input.bytes, what = wrapping(b) || kind, r = await unwrap(what, b), cut = CUT.has(r.data), base = input.name.split('/').pop()!;
  const inner = r.name ?? (ENDS.test(base) ? base.replace(ENDS, '') : base.replace(/\.(\w+)$/, (_, e: string) => SHORT[e.toLowerCase()] ? '.' + SHORT[e.toLowerCase()] : '')) ?? '', name = inner || 'contents', facts = { Packed: `${HOW[what]}, ${human(b.length)}`, Unpacked: human(r.data.length), 'End missing': cut ? 'Yes' : undefined };
  if (!isTar(r.data)) { if (id === 'crate' || id === 'npm' || id === 'unitypackage') throw new Error('not a package'); if (kind === 'br' || kind === 'lzma') { if (!r.data.length || r.data.length < b.length / 2) throw new Error('something else'); } return itself(name, r.data, input, facts, r.date); }
  const a = tar(r.data); a.cut ||= cut;
  if (id === 'unitypackage') { const u = await (await import('./pack.ts')).unity(a); if (!u) throw new Error('not a Unity package'); return show(u); }
  if (id === 'crate' || id === 'npm') { const o = await (await import('./pack.ts')).dress(id, a); if (!o) throw new Error('not a package'); return o; }
  return show(a, { Packed: facts.Packed });
}

/** The other parts of an archive that was cut in pieces. */
async function pieces(input: Input): Promise<Bytes[]> {
  const n = input.name.split('/').pop()!, get = async (s: string) => { try { return await input.sibling(s); } catch { return null; } }; let m = /^(.*\.)(\d{3})$/.exec(n);
  if (m) { const l: Bytes[] = [input.bytes]; for (let i = +m[2] + 1; i < 1000; i++) { const b = await get(m[1] + String(i).padStart(3, '0')); if (!b) break; l.push(b); } return l; }
  m = /^(.*\.part)(\d+)(\.rar)$/i.exec(n); if (m) { const l: Bytes[] = [], w = m[2].length, first = +m[2] === 1 ? input.bytes : await get(m[1] + '1'.padStart(w, '0') + m[3]); if (!first) return [input.bytes]; l.push(first); for (let i = 2; i < 2000; i++) { const b = i === +m[2] ? input.bytes : await get(m[1] + String(i).padStart(w, '0') + m[3]); if (!b) break; l.push(b); } return l; }
  m = /^(.*)\.(rar)$/i.exec(n); if (m && input.bytes[6] === 0 && le16(input.bytes, 10) & 1) { const l = [input.bytes]; for (let i = 0; i < 900; i++) { const b = await get(`${m[1]}.${String.fromCharCode(114 + Math.floor(i / 100))}${String(i % 100).padStart(2, '0')}`); if (!b) break; l.push(b); } return l; }
  m = /^(.*)\.(zipx?)$/i.exec(n); if (m && input.bytes.length > 22) { const l: Bytes[] = []; let e = input.bytes.length - 22; while (e > 0 && le32(input.bytes, e) !== 0x06054b50) e--; const disks = le16(input.bytes, e + 4); if (disks && disks < 999) { for (let i = 1; i <= disks; i++) { const b = await get(`${m[1]}.z${String(i).padStart(2, '0')}`); if (!b) return [input.bytes]; l.push(b); } l.push(input.bytes); return l; } }
  return [input.bytes];
}
const join = (l: Bytes[]) => { if (l.length === 1) return l[0]; let n = 0; for (const x of l) n += x.length; if (n > 1.6e9) throw new Error('too big to unpack here'); const o = new Uint8Array(n); n = 0; for (const x of l) { o.set(x, n); n += x.length; } return o; };

const open: Open = async (id, input) => {
  if (TARS[id] || HOW[id]) return packed(id, input);
  if (input.far) { try { return show(id === 'tar' ? tar(input.far) : (await import('./zip.ts')).zip(input.far)); } catch (e) { if (e instanceof Locked) return locked(input.name); throw e; } }
  try {
    const parts = await pieces(input), more = parts.length > 1 ? { Parts: parts.length } : {};
    switch (id) {
      case 'tar': return show(tar(input.bytes));
      case '7z': { const { seven } = await import('./seven.ts'); return show(await seven(join(parts)), more); }
      case 'rar': { const { rar4 } = await import('./rar.ts'); return show(rar4(parts), more); }
      case 'rar5': { const { rar5 } = await import('./rar5.ts'); return show(rar5(join(parts)), more); }
      case 'zpaq': { const { zpaq } = await import('./zpaq.ts'), z = zpaq(input.bytes), by = new Map(z.files.map(f => [f.path, f])); if (!z.files.length) throw new Error('empty or damaged'); return show({ files: z.files.map(f => ({ path: f.path, size: f.size < 0 ? undefined : f.size, date: f.date, dir: f.dir })), read: p => { const f = by.get(p); if (!f) throw new Error('not in here'); return f.read(); } }, { Versions: z.updates > 1 ? z.updates : undefined }); }
      case 'asar': case 'nar': case 'phar': return show((await import('./boxes.ts'))[id](input.bytes));
      case 'rubygem': { const t = tar(input.bytes), has = (p: string) => t.files.some(f => f.path === p); if (!has('data.tar.gz') || !has('metadata.gz')) return show(t); const meta = decodeText((await unwrap('gz', await t.read('metadata.gz'))).data), d = await unwrap('gz', await t.read('data.tar.gz')); return await (await import('./pack.ts')).dressGem(meta, tar(d.data)); }
    }
    const { zip } = await import('./zip.ts'); let b = join(parts); const starts: number[] = []; let n = 0; for (const x of parts) { starts.push(n); n += x.length; }
    if (id === 'crx') { const v = le32(b, 4); b = b.subarray(v === 2 ? 16 + le32(b, 8) + le32(b, 12) : 12 + le32(b, 8)); } if (id === 'jmod') b = b.subarray(4);
    const a = zip(b, starts); if (id !== 'zip' && id !== 'zipx') { const o = await (await import('./pack.ts')).dress(id, a); if (o) return o; if (id === 'skill' || id === 'mcpb') throw new Error('something else'); } return show(a, more);
  } catch (e) { if (e instanceof Locked) return locked(input.name); throw e; }
};
export default open;
