import { Reader, ascii, size } from '../../core/bytes.ts';
import type { Bytes, Input, Opened, View } from '../../core/types.ts';
import { about, carry, wall, type Res } from './res.ts';
import { Bag, csv, hex, listing, strings, textAt, utf8, type Cpu, type Piece } from './cpu.ts';

const CPUS: Record<number, [string, Cpu | undefined]> = { 0x14c: ['32-bit Intel', 'x86'], 0x8664: ['64-bit Intel', 'x64'], 0xaa64: ['64-bit ARM', 'arm64'], 0xa641: ['64-bit ARM', 'arm64'], 0x1c0: ['32-bit ARM', 'arm'], 0x1c2: ['32-bit ARM', 'thumb'], 0x1c4: ['32-bit ARM', 'thumb'], 0x166: ['MIPS', 'mips'], 0x169: ['MIPS', 'mips'], 0x266: ['MIPS', 'mips'], 0x1f0: ['PowerPC', 'ppc'], 0x1f2: ['PowerPC', 'ppc'], 0x1a2: ['SuperH', 'sh4'], 0x1a6: ['SuperH', 'sh4'], 0x200: ['Itanium', undefined], 0x184: ['Alpha', undefined], 0x284: ['Alpha', undefined], 0xebc: ['EFI byte code', undefined], 0x5032: ['RISC-V', 'riscv32'], 0x5064: ['64-bit RISC-V', 'riscv64'], 0x6264: ['LoongArch', undefined] };
export const machine = (n: number) => CPUS[n];
export interface Section { name: string; va: number; vs: number; at: number; n: number; flags: number }
export interface Import { dll: string; names: { name: string; slot: number }[] }
export interface Pe { b: Bytes; machine: number; plus: boolean; base: number; entry: number; subsystem: number; dll: boolean; time: number; sections: Section[]; dirs: [number, number][]; off(rva: number): number; te?: boolean; syms: { name: string; rva: number }[] }

export function parse(b: Bytes): Pe {
  const r = new Reader(b); let sections: Section[] = [], dirs: [number, number][] = [], pe: Omit<Pe, 'off' | 'sections' | 'dirs' | 'b' | 'syms'>, shift = 0, symAt = 0, symN = 0;
  if (ascii(b, 0, 2) === 'VZ') { r.seek(2); const m = r.u16(), n = r.u8(), sub = r.u8(), strip = r.u16(), entry = r.u32(); r.skip(4); const base = r.u64(); dirs = [[0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [r.u32(), r.u32()], [r.u32(), r.u32()]]; shift = 40 - strip; pe = { machine: m, plus: true, base, entry, subsystem: sub, dll: false, time: 0, te: true }; for (let i = 0; i < n; i++) sections.push(section(r, shift)); }
  else {
    const at = r.seek(60).u32(); if (at > b.length - 24 || ascii(b, at, 4) !== 'PE\0\0') throw new Error('not a Windows program'); r.seek(at + 4); const m = r.u16(), n = r.u16(), time = r.u32(); symAt = r.u32(); symN = r.u32(); const os = r.u16(), ch = r.u16(), o = r.pos, plus = r.u16() === 0x20b; r.seek(o + 16); const entry = r.u32(), base = plus ? r.seek(o + 24).u64() : r.seek(o + 28).u32(), subsystem = r.seek(o + 68).u16(), nd = Math.min(16, r.seek(o + (plus ? 108 : 92)).u32()); for (let i = 0; i < nd; i++) dirs.push([r.u32(), r.u32()]);
    r.seek(o + os); if (n > 200) throw new Error('damaged'); for (let i = 0; i < n && r.left >= 40; i++) sections.push(section(r, 0)); pe = { machine: m, plus, base, entry, subsystem, dll: !!(ch & 0x2000), time };
  }
  if (!sections.length) throw new Error('nothing inside'); const off = (rva: number) => { for (const s of sections) if (rva >= s.va && rva < s.va + Math.max(s.vs, s.n)) return rva - s.va < s.n ? s.at + rva - s.va : -1; return rva < sections[0].va ? rva : -1; };
  const syms: Pe['syms'] = []; if (symAt && symN && symAt + symN * 18 < b.length) { const st = symAt + symN * 18; for (let i = 0; i < symN && i < 200000; i++) { r.seek(symAt + i * 18); const q = r.u32(), so = r.u32(); r.pos -= 8; const nm = q === 0 ? r.seek(st + so).cstr() : r.text(8); r.seek(symAt + i * 18 + 8); const v = r.u32(), sc = r.i16(), ty = r.u16(), cl = r.u8(), aux = r.u8(); if (sc > 0 && sections[sc - 1] && (cl === 2 || cl === 3 && ty === 0x20) && nm[0] !== '.') syms.push({ name: nm, rva: sections[sc - 1].va + v }); i += aux; } }
  return { ...pe, b, sections, dirs, off, syms };
}
const section = (r: Reader, shift: number): Section => { const name = r.text(8), vs = r.u32(), va = r.u32(), n = r.u32(), p = r.u32(); r.skip(12); const flags = r.u32(), at = p + shift; return { name, vs, va, at, n: Math.max(0, Math.min(n, r.b.length - at)), flags }; };

export function imports(p: Pe): Import[] {
  const out: Import[] = [], r = new Reader(p.b), W = p.plus ? 8 : 4; let total = 0;
  const names = (dll: string, look: number, slot: number) => { const names: Import['names'] = []; for (let i = 0; i < 20000 && total < 60000; i++) { const q = p.off(look + i * W); if (q < 0 || q + W > p.b.length) break; r.seek(q); const lo = r.u32(), hi = W === 8 ? r.u32() : lo; if (!lo && !(W === 8 && hi)) break; total++; if (hi & 0x80000000) names.push({ name: `#${lo & 0xffff}`, slot: slot + i * W }); else { const h = p.off(lo); if (h < 0) break; names.push({ name: r.seek(h + 2).cstr().slice(0, 500), slot: slot + i * W }); } } out.push({ dll, names }); };
  for (const [d, step] of [[1, 20], [13, 32]] as const) { const [va, n] = p.dirs[d] ?? [0, 0]; if (!va || !n) continue; const at = p.off(va); if (at < 0) continue; try { for (let i = 0; i < 2000; i++) { r.seek(at + i * step); if (d === 1) { const look = r.u32(); r.skip(8); const nm = r.u32(), iat = r.u32(); if (!nm || !iat) break; const q = p.off(nm); if (q < 0) break; names(r.seek(q).cstr().slice(0, 200), look || iat, iat); } else { const at0 = r.u32(), rel = at0 & 1 ? 0 : p.base, nm = r.u32() - rel; r.skip(4); const iat = r.u32() - rel, int = r.u32() - rel; if (nm <= 0) break; const q = p.off(nm); if (q < 0) break; names(r.seek(q).cstr().slice(0, 200), int, iat); } } } catch { /* keep what was read */ } }
  return out;
}
export function exportsOf(p: Pe): { name: string; rva: number; ordinal: number; to?: string }[] {
  const [va, n] = p.dirs[0] ?? [0, 0], at = va ? p.off(va) : -1; if (at < 0 || !n) return []; const r = new Reader(p.b, true, at + 16), out: { name: string; rva: number; ordinal: number; to?: string }[] = [];
  try { const base = r.u32(), nf = Math.min(r.u32(), 65536), nn = Math.min(r.u32(), 65536), f = p.off(r.u32()), nt = p.off(r.u32()), ot = p.off(r.u32()), by = new Map<number, string>(); for (let i = 0; i < nn; i++) { const q = p.off(r.seek(nt + i * 4).u32()), o = r.seek(ot + i * 2).u16(); if (q >= 0) by.set(o, r.seek(q).cstr().slice(0, 1000)); } for (let i = 0; i < nf; i++) { const rva = r.seek(f + i * 4).u32(); if (rva) out.push({ name: by.get(i) ?? `#${base + i}`, rva, ordinal: base + i, to: rva >= va && rva < va + n ? r.seek(p.off(rva)).cstr() : undefined }); } } catch { /* keep what was read */ } return out;
}
export function resources(p: Pe): Res[] {
  const [va] = p.dirs[2] ?? [0, 0], at = va ? p.off(va) : -1; if (at < 0) return []; const r = new Reader(p.b), out: Res[] = [], seen = new Set<number>();
  const walk = (o: number, d: number, path: (string | number)[]) => { if (d > 2 || seen.has(o) || out.length > 20000) return; seen.add(o); r.seek(at + o + 12); const n = Math.min(r.u16() + r.u16(), 20000); for (let i = 0; i < n; i++) { r.seek(at + o + 16 + i * 8); const id = r.u32(), to = r.u32(); let k: string | number = id; if (id & 0x80000000) { r.seek(at + (id & 0x7fffffff)); const l = r.u16(); k = new TextDecoder('utf-16le').decode(r.bytes(l * 2)); } if (to & 0x80000000) walk(to & 0x7fffffff, d + 1, [...path, k]); else { r.seek(at + to); const q = p.off(r.u32()), len = r.u32(); const full = [...path, k]; if (q >= 0 && q < p.b.length) out.push({ type: full[0], name: full[1] ?? 0, lang: Number(full[2] ?? 0) || 0, data: p.b.subarray(q, Math.min(p.b.length, q + len)), wide: true }); } } };
  try { walk(0, 0, []); } catch { /* keep what was read */ } return out;
}
/** Who signed it: the certificate that no other certificate in the bundle was issued by. */
function signer(p: Pe): string | undefined {
  const [at, n] = p.dirs[4] ?? [0, 0]; if (!at || n < 100 || at + n > p.b.length) return; const b = p.b.subarray(at, at + n), found: string[] = [];
  for (let i = 0; i + 12 < b.length; i++) if (b[i] === 0x55 && b[i + 1] === 4 && b[i + 2] === 3 && [0x0c, 0x13, 0x1e, 0x14].includes(b[i + 3])) { const l = b[i + 4], s = b.subarray(i + 5, i + 5 + l); if (l < 128) found.push(b[i + 3] === 0x1e ? new TextDecoder('utf-16be').decode(s) : new TextDecoder().decode(s)); }
  return found.find(s => !/\b(CA|Root|Authority|Certification|Timestamp\w*|Time[- ]Stamp\w*|TSA|PCA|Code Signing|SHA\d+|Signing|EV)\b|DigiCert|Sectigo|VeriSign|Symantec|Thawte|GlobalSign|USERTrust|COMODO|Certum|UTN-|AddTrust/i.test(s));
}
const when = (t: number) => t > 6e8 && t < Date.now() / 1000 ? new Date(t * 1000).toISOString().slice(0, 10) : undefined;
const KIND: Record<number, string> = { 1: 'Driver or system part', 2: 'App with windows', 3: 'Command line program', 7: 'POSIX program', 9: 'Windows CE app', 10: 'EFI application', 11: 'EFI boot driver', 12: 'EFI driver', 13: 'EFI ROM', 14: 'Xbox program', 16: 'Boot program' };

export async function windows(input: Input, id: string): Promise<Opened> {
  const b = input.bytes, p = parse(b), [cpu, how] = machine(p.machine) ?? ['Unknown processor', undefined], res = resources(p), im = imports(p), ex = exportsOf(p), bag = new Bag(), c = carry(res, bag), v = c.version;
  const slots = new Map<number, string>(), names = new Map<number, string>(); for (const l of im) for (const n of l.names) slots.set(p.base + n.slot, `${l.dll.replace(/\.dll$/i, '')}.${n.name}`); for (const s of p.syms) names.set(p.base + s.rva, s.name); for (const e of ex) if (!e.to) names.set(p.base + e.rva, e.name); if (p.entry && !names.has(p.base + p.entry)) names.set(p.base + p.entry, 'start');
  const net = p.dirs[14]?.[0] && p.off(p.dirs[14][0]) >= 0; let code: View | undefined, lang = 'asm', netName: string | undefined, facts: Record<string, string | number | undefined> = {};
  if (net) { try { const n = (await import('./net.ts')).assembly(p); code = { kind: 'text', text: n.text, lang: 'csharp' }; netName = n.name; lang = 'cs'; facts = n.facts; for (const r of n.resources) bag.add(`Data/${r.name.replace(/[/\\]/g, '_')}`, r.data); if (n.names.length) bag.add('Text in the code.txt', utf8(n.names.join('\n'))); } catch { /* mixed or damaged: show the machine code */ } }
  if (!code && how) {
    const pieces: Piece[] = p.sections.filter(s => s.flags & 0x20000020 && s.n > 0 && s.flags & 0x20000000).map(s => ({ addr: p.base + s.va, data: b.subarray(s.at, s.at + Math.min(s.n, s.vs || s.n)), name: s.name }));
    const at = (a: number) => p.off(a - p.base), text = (a: number) => { if (a < p.base + 0x200) return; const o = at(a); if (o <= 0) return; const s = p.sections.find(s => a - p.base >= s.va && a - p.base < s.va + Math.max(s.vs, s.n)); return s && s.flags & 0x20000000 && s.name === '.text' && how === 'x86' ? textAt(b, o) && textAt(b, o)!.length > 5 ? textAt(b, o) : undefined : textAt(b, o); };
    // A big program starts at its own beginning, not at the first byte of the code.
    const el = pieces.find(x => p.base + p.entry >= x.addr && p.base + p.entry < x.addr + x.data.length), rest: Piece[] = []; if (el && el.data.length > 6e5) { const o = p.base + p.entry - el.addr; rest.push({ addr: el.addr + o, data: el.data.subarray(o, o + 60000), name: `${el.name}, from the start of the program` }); }
    const l = await listing(how, [...rest, ...pieces], { name: a => names.get(a), note: a => slots.get(a), text }); if (l.count) code = { kind: 'text', text: l.text, lang: 'asm' };
  }
  if (code?.kind === 'text') bag.add(`Code.${lang}`, utf8(code.text)); const st = strings(b.subarray(0, 6e7)); if (st.length) bag.add('All readable text.txt', utf8(st.join('\n')));
  const rows: (string | number)[][] = [...ex.map(e => ['Offers', e.name, e.to ? `goes to ${e.to}` : '']), ...im.flatMap(l => l.names.map(n => ['Uses', n.name, l.dll]))]; if (rows.length) bag.add('Functions.csv', csv([['', 'Function', 'Library'], ...rows]));
  for (const s of p.sections) if (s.n) bag.add(`Parts/${(s.name || 'part').replace(/[/\\]/g, '_')}`, b.subarray(s.at, s.at + s.n)); const end = p.sections.reduce((a, s) => Math.max(a, s.at + s.n), 0), cert = p.dirs[4]?.[0] ?? 0, tail = b.subarray(end, cert > end ? cert : cert === end ? end : b.length); if (tail.length > 512 && !p.syms.length) bag.add('After the program', tail.slice());
  const title = v?.ProductName && v.ProductName.length < 60 && !/Operating System/i.test(v.ProductName) ? v.ProductName : v?.FileDescription || netName || v?.InternalName || input.name, by = signer(p), libs = im.length;
  const lines: [string, string][] = [...about(v), ['Made for', `${id === 'efi' ? 'EFI' : net ? '.NET' : 'Windows'}, ${net && p.machine === 0x14c ? 'any processor' : cpu}`]]; if (by) lines.push(['Signed by', by]); if (when(p.time)) lines.push(['Built', when(p.time)!]);
  const all = { ...(v ? {} : { 'Made for': `${id === 'efi' ? 'EFI' : 'Windows'}, ${cpu}` }), Kind: p.dll && p.subsystem < 10 ? 'Library' : KIND[p.subsystem], Libraries: libs || undefined, Functions: ex.length || undefined, 'Things inside': res.length || undefined, Built: when(p.time), ...facts };
  const inside = { name: 'Inside', view: bag.view() }, fnv = rows.length ? { name: 'Functions', view: { kind: 'table', sheets: [...(ex.length ? [{ name: 'Offers', header: true, rows: [['Function', 'Number', 'Address'], ...ex.map(e => [e.name, e.ordinal, e.to ?? hex(p.base + e.rva)])] }] : []), ...(im.length ? [{ name: 'Uses', header: true, rows: [['Function', 'Library'], ...im.flatMap(l => l.names.length ? l.names.map(n => [n.name, l.dll]) : [['', l.dll]])] }] : [])] } as View } : undefined;
  const card = c.icon || v && about(v).length > 1, main: View = card ? { kind: 'cards', cards: [{ title, lines, image: c.icon }] } : code ?? (res.length ? inside.view : fnv?.view ?? inside.view), wins = c.dialogs.length ? { name: 'Windows', view: wall(c.dialogs) } : undefined;
  const also = [card && code ? { name: 'Code', view: code } : undefined, wins, fnv, inside].filter(x => x !== undefined && x.view !== main) as { name: string; view: View }[]; if (also.length > 3) also.splice(2, also.length - 3);
  return { view: main, also, facts: all, read: bag.read };
}

export function resources32(input: Input, all: Res[]): Opened { const c = carry(all), v = c.version, one = c.bag.list.length === 0; if (one) throw new Error('nothing inside'); return { view: c.bag.view(), read: c.bag.read, also: c.dialogs.length ? [{ name: 'Windows', view: wall(c.dialogs) }] : undefined, facts: { Things: all.length, Version: v?.FileVersion, Size: size(input.bytes.length) } }; }
