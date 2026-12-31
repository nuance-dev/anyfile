import type { Cell, Json, Open, Opened, View } from '../../core/types.ts';
import { plural, Said, show, type Val } from './value.ts';

const CUT = 'The end is missing', NAMELESS = 'Not kept in the file. Fields show their numbers, and values are the likeliest reading', tree = (root: Json): View => ({ kind: 'tree', root }), day = (s: number) => new Date(s * 1000).toISOString().slice(0, 16).replace('T', ' ');
const many = (o: { v: Val; n: number; cut: boolean }, one = 'value'): Opened => ({ view: tree(show(o.v)), facts: { ...o.n > 1 ? { Holds: plural(o.n, one) } : {}, ...o.cut ? { Damage: CUT } : {} } });
/** Records that are all alike read best as a table. */
const sheet = (rows: Json[], name: string): View => { const heads = new Set<string>(); for (const r of rows.slice(0, 500)) for (const k of Object.keys(r as object)) heads.add(k); const h = [...heads], cell = (v: Json | undefined): Cell => v === undefined || v === null ? null : typeof v === 'object' ? Array.isArray(v) && v.every(x => x === null || typeof x !== 'object') ? v.join(', ') : JSON.stringify(v) : v; return { kind: 'table', sheets: [{ name, header: true, rows: [h, ...rows.slice(0, 1e5).map(r => h.map(k => cell((r as Record<string, Json>)[k])))], total: rows.length + 1 }] }; };
const simple = (rows: Json[]) => rows.length > 1 && rows.slice(0, 200).every(r => r && typeof r === 'object' && Object.values(r).every(v => v === null || typeof v !== 'object' || Array.isArray(v) && v.length < 12 && v.every(x => x === null || typeof x !== 'object')));

const PICTURE = /^data:(image\/[\w.+-]+);base64,/;
/** Examples to learn from that carry a picture are looked at, not read. */
const pictures = (rows: Json[]): View | null => {
  const of = (r: Json) => r && typeof r === 'object' && !Array.isArray(r) ? Object.entries(r) : [], pic = (r: Json) => of(r).find(([, v]) => typeof v === 'string' && PICTURE.test(v)); if (!rows.length || !rows.slice(0, 50).every(pic)) return null;
  return { kind: 'cards', cards: rows.slice(0, 3000).map((r, i) => {
    const p = pic(r), rest = of(r).filter(([, v]) => v !== null && !(typeof v === 'string' && PICTURE.test(v))), name = rest.find(([k, v]) => typeof v === 'string' && v.length < 80 && /name|title|caption|class|text|label/i.test(k)), u = p ? p[1] as string : '', type = PICTURE.exec(u)?.[1];
    return { title: name ? String(name[1]) : `${i + 1}`, lines: rest.filter(e => e !== name).map(([k, v]): [string, string] => [k, String(Array.isArray(v) ? v.length > 24 ? `${v.length.toLocaleString('en')} values` : v.join(', ') : typeof v === 'object' ? JSON.stringify(v) : v)]), ...type ? { image: { w: 0, h: 0, blob: { type, data: Uint8Array.from(atob(u.slice(u.indexOf(',') + 1)), c => c.charCodeAt(0)) } } } : {} };
  }) };
};

const read: Open = async (id, { bytes: b }) => {
  switch (id) {
    case 'msgpack': return many((await import('./plain.ts')).msgpack(b)); case 'cbor': return many((await import('./plain.ts')).cbor(b)); case 'ubjson': case 'bjdata': return many((await import('./plain.ts')).ubjson(b, id === 'bjdata')); case 'smile': return many((await import('./plain.ts')).smile(b)); case 'bson': return many((await import('./plain.ts')).bson(b), 'document'); case 'ion': return many((await import('./ion.ts')).ion(b));
    case 'mongo-archive': { const m = (await import('./plain.ts')).mongoArchive(b); return { view: tree(show(m.v)), facts: { Documents: m.docs, MongoDB: m.server || undefined, Damage: m.cut ? CUT : undefined } }; }
    case 'protobuf': { const p = (await import('./wire.ts')).proto(b); return { view: tree(p.root), facts: { ...p.n > 1 ? { Messages: p.n } : {}, Names: NAMELESS } }; }
    case 'thrift-data': return { view: tree((await import('./wire.ts')).thrift(b).root), facts: { Names: NAMELESS } };
    case 'protobuf-schema': { const d = (await import('./wire.ts')).descriptor(b); return { view: { kind: 'text', text: d.text, lang: 'proto' }, facts: { Files: d.files, Definitions: d.kinds } }; }
    case 'flatbuffers-schema': { const d = (await import('./wire.ts')).bfbs(b); return { view: { kind: 'text', text: d.text, lang: 'proto' }, facts: { Tables: d.n, Enums: d.e } }; }
    case 'tfrecord': { const w = await import('./wire.ts'), rows: Json[] = []; let n = 0, plain = true; for (const r of w.records(b)) { n++; if (rows.length >= 20000) continue; const e = w.example(r); if (!e) plain = false; rows.push(e ?? w.proto(r).root); } if (!n) throw new Error('empty'); const all = tree(rows.length === 1 ? rows[0] : rows), wall = pictures(rows); return { view: wall ?? all, also: wall ? [{ name: 'Everything', view: all }] : [], facts: { Examples: n, ...n > rows.length ? { Shown: `The first ${rows.length.toLocaleString('en')}` } : {}, ...plain ? {} : { Names: NAMELESS } } }; }
    case 'tfevents': {
      const e = (await import('./wire.ts')).events(b), named = [...e.lines].sort((x, y) => x[0] < y[0] ? -1 : 1), also: Opened['also'] = [], byGroup = new Map<string, typeof named>(); for (const l of named) { const k = l[0].split('/').pop()!; byGroup.set(k, [...byGroup.get(k) ?? [], l]); }
      const chart = (ls: typeof named): View => ({ kind: 'chart', x: 'Step', series: ls.map(([name, l]) => ({ name, x: Float64Array.from(l.x), y: Float64Array.from(l.y) })) }), groups = [...byGroup].sort((x, y) => Number(/loss/i.test(y[0])) - Number(/loss/i.test(x[0]))); for (const [name, ls] of groups.slice(1, e.other.length ? 3 : 4)) also.push({ name, view: chart(ls) }); if (e.other.length) also.push({ name: 'Notes', view: tree(e.other) });
      if (!named.length && !e.other.length) throw new Said('This training log has nothing in it yet.'); const s = Math.round(e.last - e.start); return { view: groups.length ? chart(groups[0][1]) : tree(e.other), also: groups.length ? also : undefined, facts: { Started: e.start ? day(e.start) + ' UTC' : undefined, Ran: s > 0 ? s < 120 ? `${s} s` : s < 7200 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h` : undefined, Curves: named.length } };
    }
    case 'avro': { const a = await (await import('./avro.ts')).avro(b), t = a.flat && simple(a.rows), v = tree(a.rows.length === 1 ? a.rows[0] : a.rows); return { view: t ? sheet(a.rows, a.name) : v, also: [...t ? [{ name: 'Tree', view: v }] : [], { name: 'Schema', view: { kind: 'text', text: JSON.stringify(a.schema, null, 2), lang: 'json' } as View }], facts: { Records: a.rows.length, Of: a.name || undefined, Damage: a.cut ? CUT : undefined } }; }
    case 'java-object': { const j = (await import('./java.ts')).java(b); return { view: tree(show(j.v)), facts: { Damage: j.cut ? CUT : undefined } }; }
    case 'pickle': {
      const k = await import('./pickle.ts'), p = k.pickle(b), facts = { Python: p.proto ? `Pickle version ${p.proto}` : 'The oldest kind of pickle', Safety: p.risky.length ? `Would run ${p.risky.slice(0, 3).join(', ')} if Python opened it. Nothing was run here` : undefined };
      const sheets = (p.v instanceof Map ? [...p.v].map(([n, v]) => [String(n), k.frame(v)] as const) : [['Table', k.frame(p.v)] as const]).filter(x => x[1]); if (sheets.length && (!(p.v instanceof Map) || sheets.length === p.v.size)) return { view: { kind: 'table', sheets: sheets.map(([name, f]) => ({ name, header: true, rows: f!.rows, total: f!.total + 1 })) }, facts: { Rows: sheets[0][1]!.total, Columns: sheets[0][1]!.cols, ...facts } };
      k.settle(p.v); return { view: tree(show(p.v)), facts };
    }
    case 'php-value': return many((await import('./script.ts')).php(b).go()); case 'php-session': return { view: tree(show((await import('./script.ts')).php(b).session())) }; case 'erlang-term': return many(await (await import('./script.ts')).etf(b)); case 'go-gob': return many((await import('./script.ts')).gob(b)); case 'perl-storable': return { view: tree(show((await import('./script.ts')).storable(b))) };
    case 'ruby-marshal': {
      const o = many((await import('./script.ts')).ruby(b)), r = (o.view as { root: Json }).root;   // the index of a gem server is a bare list of threes
      return Array.isArray(r) && r.length && r.every(x => Array.isArray(x) && x.length === 3 && typeof x[0] === 'string' && /^\d+(\.\w+)*$/.test(String(x[1])) && typeof x[2] === 'string') ? { view: { kind: 'table', sheets: [{ name: 'Gems', header: true, rows: [['Name', 'Version', 'For'], ...r as string[][]] }] }, facts: { Gems: r.length } } : o;
    }
    case 'dotnet-binary': { const n = (await import('./net.ts')).nrbf(b); return { view: tree(show(n.v)), facts: { Damage: n.cut ? CUT : undefined } }; }
    case 'torrent': {
      const t = await (await import('./store.ts')).torrent(b), { size } = await import('../../core/bytes.ts'), root = show(t.root) as { [k: string]: Json }; return { view: { kind: 'files', entries: t.entries }, also: [{ name: 'Details', view: tree(root) }], facts: { Name: t.name, Size: size(t.total), Tracker: t.tracker || undefined, Made: t.when ? day(t.when) + ' UTC' : undefined, With: t.by || undefined, Comment: t.note || undefined, Private: t.private ? 'Yes' : undefined, Pieces: t.piece ? `${size(t.piece)} each` : undefined, Hash: t.id, Contents: 'Only the list. The files are fetched by a torrent program' } };
    }
    case 'bencode': { const S = await import('./store.ts'); return { view: tree(show(S.worded(S.bencode(b).v))) }; }
    case 'flash-cookie': { const s = (await import('./amf.ts')).sol(b); return { view: tree(show(s.v)), facts: { Name: s.name, Damage: s.cut ? CUT : undefined } }; } case 'flash-remoting': return { view: tree(show((await import('./amf.ts')).amf(b))) };
    case 'nib-archive': { const n = (await import('./apple.ts')).nibArchive(b); return { view: tree(show(n.v)), facts: { Objects: n.n } }; } case 'keyed-archive': return { view: tree(show((await import('./apple.ts')).keyed(b).v)) }; case 'typed-stream': return { view: tree(show((await import('./apple.ts')).typed(b))) };
    case 'gnome-resource': { const g = (await import('./store.ts')).resources(b); return { view: { kind: 'files', entries: g.entries }, read: g.read, facts: { Files: g.entries.length } }; }
    case 'gnome-schemas': case 'dconf': { const s = (await import('./store.ts')).settings(b, id === 'gnome-schemas'); return { view: tree(show(s.v)), facts: { Settings: s.n } }; }
    case 'content-archive': { const c = (await import('./store.ts')).car(b); return { view: tree(show(c.v)), facts: { Kind: c.did ? 'Everything one social account has posted' : undefined, Account: c.did || undefined, Posts: c.posts || undefined, Records: c.n, Damage: c.cut ? CUT : undefined } }; }
    case 'blackbox': {
      const f = await import('./flight.ts'), all = f.flights(b); if (!all.length) throw new Said('This flight log is empty.'); const long = [...all].sort((x, y) => y.n - x.n)[0], l = f.lanes(long), map = f.path(long), h = (k: string) => long.head.get(k) || undefined, others = all.filter(x => x !== long).slice(0, map ? 1 : 2), set: { [k: string]: Json } = {}; for (const [k, v] of long.head) if (!/^(Field |Product$|Data version$)/.test(k)) set[k] = /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v;
      const s = Math.round(l.seconds); return { view: l.view, also: [...map ? [{ name: 'Map', view: map }] : [], ...others.map(o => ({ name: `Flight ${all.indexOf(o) + 1}`, view: f.lanes(o).view })), { name: 'Settings', view: tree(set) }], facts: { Craft: h('Craft name'), Firmware: h('Firmware revision'), Board: h('Board information'), Length: s < 90 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`, Recorded: `${Math.round(l.rate).toLocaleString('en')} times a second`, Flights: all.length > 1 ? all.length : undefined, Damage: long.lost > 2 ? `${plural(long.lost, 'gap')} in the recording` : undefined } };
    }
  }
  throw new Error(`no ${id}`);
};
const open: Open = async (id, input) => { try { return await read(id, input); } catch (e) { if (e instanceof Said) throw e; throw new Error('This file is damaged, or it is not what its name says.', { cause: e }); } };
export default open;
