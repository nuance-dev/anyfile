import type { Bytes, Cell, Entry, Open, Opened } from '../../core/types.ts';
import { ascii, Reader, size as human } from '../../core/bytes.ts';
import { source } from '../../core/far.ts';
import { cap, Dev, follow, Mem, Runs, type Item, type Vol } from './dev.ts';
import { plain, tracks, wav } from './cd.ts';
import { iso } from './fs-disc.ts';
import { hfs } from './fs-mac.ts';
import { peel } from './images.ts';
import { known, LOCK, lvm, mount, table } from './volumes.ts';
import { wim } from './wim.ts';

const NAMES: Record<string, string> = { iso: 'CD', udf: 'UDF', fat: 'FAT', exfat: 'exFAT', ntfs: 'NTFS', ext: 'Linux', xfs: 'XFS', hfs: 'HFS', hfsplus: 'HFS+', apfs: 'APFS', squashfs: 'SquashFS', cramfs: 'cramfs', romfs: 'romfs', erofs: 'EROFS', jffs2: 'JFFS2', ubifs: 'UBIFS', ubi: 'UBI', bitlocker: 'BitLocker', luks: 'LUKS', btrfs: 'Btrfs', swap: 'Linux swap', lvm: 'LVM' };
type Facts = Record<string, string | number | undefined>;
interface Seen { items: Item[]; facts: Facts; rows?: Cell[][] }

/** What is on a disk: one file system, or several side by side, each in its own folder. */
function look(d: Dev): Seen {
  const k = known(d), t = k && k !== 'fat' && k !== 'ext' ? null : table(d);
  if (k && !(k === 'fat' && t && t.type !== 'MBR')) { if (k === 'lvm') return volumes(d); const v = mount(d, k); return { items: v.items, facts: { Format: v.type, Name: v.label || undefined, ...v.more } }; }
  if (!t) throw new Error('This disk holds nothing that is known here.');
  const rows: Cell[][] = [], good: { name: string; v: Seen }[] = [], rest: Item[] = []; let why = '';
  t.parts.forEach((p, i) => { let kind = p.kind, v: Seen | null = null; const at = d.part(p.at, Math.max(0, Math.min(p.size, d.size - p.at))); let f: string | null = null; try { f = known(at); if (f) { kind = NAMES[f]; v = look(at); kind = String(v.facts.Format ?? kind); } } catch (e) { why = f && LOCK[f] ? 'This disk is locked with a password.' : (e as Error).message; } const label = String(v?.facts.Name ?? ''), name = label || p.name || `Partition ${i + 1}`; rows.push([i + 1, name, kind, human(p.size)]); if (v) good.push({ name, v }); else if (!/swap|reserved|BIOS boot/i.test(p.kind + kind)) rest.push({ path: `${name} (${kind})`, dir: true, locked: !!(f && LOCK[f]) }); });
  if (!good.length) throw new Error(why || 'The partitions of this disk cannot be opened yet.'); const facts: Facts = { Partitions: t.parts.length, Table: t.type }; if (good.length === 1 && !rest.length) return { items: good[0].v.items, facts: { ...good[0].v.facts, ...(t.parts.length > 1 ? facts : { Table: t.type }) }, rows: t.parts.length > 1 ? rows : undefined };
  return { items: [...beside(good), ...rest], facts, rows };
}
function beside(l: { name: string; v: { items: Item[] } }[]): Item[] { const used = new Set<string>(); return l.flatMap(({ name, v }) => { name = name.replace(/\//g, ':'); let n = name; for (let i = 2; used.has(n); i++) n = `${name} ${i}`; used.add(n); return [{ path: n, dir: true }, ...v.items.map(i => ({ ...i, path: `${n}/${i.path}` }))]; }); }
function volumes(d: Dev): Seen { const good: { name: string; v: Seen }[] = []; for (const l of lvm(d)) try { good.push({ name: l.name, v: look(new Runs(d, l.runs)) }); } catch { /* swap, or something else unknown */ } if (!good.length) throw new Error('The volumes on this disk cannot be opened yet.'); return good.length === 1 ? { items: good[0].v.items, facts: { ...good[0].v.facts, Table: 'LVM' } } : { items: beside(good), facts: { Volumes: good.length, Table: 'LVM' } }; }

function show(s: Seen, extra: Facts, also?: Opened['also']): Opened {
  const by = new Map(s.items.map(i => [i.path, i])), files = s.items.filter(i => !i.dir && i.size), total = files.reduce((a, i) => a + i.size!, 0), entries: Entry[] = s.items.map(i => ({ path: i.path, ...(i.dir ? { dir: true } : {}), ...(i.size !== undefined && !i.dir ? { size: i.size } : {}), ...(i.date ? { date: i.date } : {}), ...(i.locked ? { encrypted: true } : {}) }));
  if (s.rows) also = [...(also ?? []), { name: 'Partitions', view: { kind: 'table', sheets: [{ name: 'Partitions', header: true, rows: [['', 'Name', 'Format', 'Size'], ...s.rows] }] } }];
  return { view: { kind: 'files', entries }, facts: { ...s.facts, ...extra, Files: s.items.filter(i => !i.dir).length, Used: human(total) }, ...(also?.length ? { also } : {}),
    async read(path: string): Promise<Bytes> { let i = by.get(path.replace(/\/$/, '')); if (!i) throw new Error('This file is not on the disk.'); if (i.locked) throw new Error('This file is locked.'); if (i.link !== undefined) { const to = follow(by, i.path, i.link); if (!to?.get) return new TextEncoder().encode(i.link); i = to; } if (!i.get) throw new Error('This is a folder.'); const b = i.get(); if (i.sha1 && b.length < 1e8 && Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1', b as BufferSource)), x => x.toString(16).padStart(2, '0')).join('') !== i.sha1) throw new Error('This file is damaged.'); return b.length < b.buffer.byteLength ? b.slice() : b; } };
}

const open: Open = async (_id, input) => {
  const m = new Mem(source(input)), h = ascii(m.some(0, 8)); if (m.size < 64) throw new Error('This disk is empty.');
  if (h === 'MSWIM\0\0\0') { const more: Mem[] = []; if (m.r(42, 2).u16() > 1) for (let i = 2; i < 100; i++) { const b = await input.sibling(input.name.replace(/(\.\w+)$/, `${i}$1`)); if (!b) break; more.push(new Mem(b)); } const v = wim(m, more); return show({ items: v.items, facts: { Name: v.label, ...v.more } }, {}); }
  const cd = await tracks(m, input);
  if (cd) {
    if (!cd.tracks.length) throw new Error('There are no tracks on this disc.'); const items: Item[] = [], data: { name: string; v: { items: Item[] } }[] = []; let facts: Facts = {}, why = '';
    for (const t of cd.tracks.filter(t => !t.audio)) { let v: Vol | null = null; const d = plain(t, cd.tracks); try { v = t.lba && ascii(d.some((t.lba + 16) * 2048 + 1, 5)) === 'CD001' ? iso(d, t.lba) : mount(d.part(t.lba * 2048), known(d.part(t.lba * 2048)) ?? 'none'); } catch (e) { why = (e as Error).message; try { v = hfs(d.part(t.lba * 2048)); } catch { /* not a Mac disc either */ } } if (v?.items.length) { data.push({ name: v.label || `Track ${t.n}`, v }); facts = { Name: v.label || undefined, Format: v.type }; } else items.push({ path: `Track ${String(t.n).padStart(2, '0')}.bin`, dir: false, size: t.count * 2048, get: () => d.get(t.lba * 2048, cap(t.count * 2048)) }); }
    items.unshift(...(data.length === 1 ? data[0].v.items : beside(data))); const songs = cd.tracks.filter(t => t.audio); for (const t of songs) items.push({ path: `Track ${String(t.n).padStart(2, '0')}.wav`, dir: false, size: 44 + t.count * 2352, get: () => wav(t) }); if (!data.length && !songs.length && why) throw new Error(why);
    const secs = songs.reduce((a, t) => a + t.count, 0) / 75; return show({ items, facts }, { Tracks: cd.tracks.length, Music: songs.length ? `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}` : undefined });
  }
  const p = await peel(m, input), d = p?.dev ?? m; return show(look(d), { Disk: p?.name, Capacity: human(d.size), ...p?.more });
};
export default open;
