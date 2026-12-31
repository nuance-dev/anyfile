import type { Bytes } from '../../core/types.ts';

// One engine for every processor. The binary is read here because the same code runs in a worker and in Node.
const bytesOf = async (u: URL): Promise<Uint8Array> => { if (u.protocol !== 'file:') { const r = await fetch(u); if (!r.ok) throw new Error('part of the app is missing'); return new Uint8Array(await r.arrayBuffer()); } const fs = 'node:fs/promises'; return new Uint8Array(await (await import(/* @vite-ignore */ fs)).readFile(u)); };
const fn = <T>(m: unknown): T => { let x = m as { default?: unknown }; for (let i = 0; i < 3 && typeof x !== 'function' && x?.default; i++) x = x.default as typeof x; return x as T; };
interface Lib { ccall(n: string, r: string, t: string[], a: unknown[]): number; _malloc(n: number): number; _free(p: number): void }
let started: Promise<{ m: Lib; mem: WebAssembly.Memory }> | undefined;
const engine = () => started ??= (async () => {
  const code = await bytesOf(new URL('../../../node_modules/@alexaltea/capstone-js/dist/capstone.wasm', import.meta.url)); let mem!: WebAssembly.Memory;
  const m = await fn<(o: object) => Promise<Lib>>(await import('@alexaltea/capstone-js'))({ print() {}, printErr() {}, instantiateWasm(imports: WebAssembly.Imports, done: (i: WebAssembly.Instance) => unknown) { void WebAssembly.instantiate(code as BufferSource, imports).then(({ instance }) => { mem = Object.values(instance.exports).find(x => x instanceof WebAssembly.Memory) as WebAssembly.Memory; done(instance); }); return {}; } });
  return { m, mem };
})().catch(e => { started = undefined; throw e; });

const BE = 0x80000000;
/** arch and mode numbers of the engine, by plain name. */
const CPU = {
  x16: [3, 2], x86: [3, 4], x64: [3, 8], arm: [0, 0], thumb: [0, 16], armbe: [0, BE], arm64: [1, 0], mips: [2, 4], mipsbe: [2, 4 + BE], mips64: [2, 8], mips64be: [2, 8 + BE],
  ppc: [4, 4 + BE], ppc64: [4, 8 + BE], ppc64le: [4, 8], sparc: [5, BE], sparc64: [5, 16 + BE], s390: [6, BE], m68k: [8, 8 + BE], bpf: [14, 1], bpfbe: [14, 1 + BE], riscv32: [15, 5], riscv64: [15, 6], sh4: [16, 32 + 128], tricore: [17, 64],
} as const;
export type Cpu = keyof typeof CPU;
export interface Piece { addr: number; data: Bytes; cpu?: Cpu; name?: string }
/** loose: calls are not joined to their targets yet, as in object files. */
export interface Known { dos?: boolean; loose?: boolean; name(a: number): string | undefined; text?(a: number): string | undefined; note?(a: number): string | undefined }

const REC = 240, latin = new TextDecoder('latin1'), MAX = 0x10000;
export const hex = (n: number, w = 0) => n.toString(16).padStart(w, '0');
export const quote = (s: string) => JSON.stringify(s.length > 90 ? s.slice(0, 90) + '…' : s);
/** Printable text at a place, when there is some. */
export function textAt(b: Bytes, p: number, wide = true): string | undefined {
  let e = p; while (e < b.length && e - p < 400 && (b[e] >= 32 && b[e] < 127 || b[e] === 9 || b[e] === 10 || b[e] === 13)) e++;
  if (e - p >= 4 && b[e] === 0) return latin.decode(b.subarray(p, e));
  if (wide && e - p === 1 && b[e] === 0) { let s = ''; for (let q = p; q + 1 < b.length && s.length < 200; q += 2) { const c = b[q] | b[q + 1] << 8; if (!c) return s.length >= 3 ? s : undefined; if (c < 9 || c > 0x24ff) return; s += String.fromCharCode(c); } }
}

const DOS: Record<number, string> = { 0: 'end', 1: 'read a key', 2: 'print a letter', 5: 'print to the printer', 6: 'console input or output', 7: 'read a key', 8: 'read a key', 9: 'print text', 10: 'read a line', 11: 'is a key waiting', 12: 'clear and read', 13: 'reset the disk', 14: 'choose a drive', 15: 'open a file', 16: 'close a file', 17: 'find the first file', 18: 'find the next file', 19: 'delete a file', 20: 'read a file', 21: 'write a file', 22: 'create a file', 23: 'rename a file', 25: 'current drive', 26: 'set the disk buffer', 33: 'read a record', 34: 'write a record', 37: 'set an interrupt', 39: 'read records', 40: 'write records', 41: 'parse a file name', 42: 'get the date', 43: 'set the date', 44: 'get the time', 45: 'set the time', 47: 'get the disk buffer', 48: 'DOS version', 49: 'stay in memory', 51: 'Ctrl-Break', 53: 'get an interrupt', 54: 'free disk space', 56: 'country', 57: 'make a folder', 58: 'remove a folder', 59: 'change folder', 60: 'create a file', 61: 'open a file', 62: 'close a file', 63: 'read', 64: 'write', 65: 'delete a file', 66: 'move in a file', 67: 'file attributes', 68: 'device control', 69: 'copy a handle', 70: 'redirect a handle', 71: 'current folder', 72: 'take memory', 73: 'give memory back', 74: 'resize memory', 75: 'run a program', 76: 'end', 77: 'result of the last program', 78: 'find the first file', 79: 'find the next file', 86: 'rename a file', 87: 'file date' };
const BIOS: Record<number, string> = { 0x10: 'screen', 0x11: 'equipment', 0x12: 'memory size', 0x13: 'disk', 0x14: 'serial port', 0x15: 'system', 0x16: 'keyboard', 0x17: 'printer', 0x19: 'restart', 0x1a: 'clock', 0x20: 'end', 0x27: 'stay in memory', 0x33: 'mouse' };
/** A listing with names in place of addresses where they are known. Stops at `limit` instructions; `cut` says so. */
const KERNEL = new Map('1:look up in a map,2:put in a map,3:delete from a map,4:read memory,5:time now,6:print to the trace log,7:random number,8:which processor,9:write into the packet,10:fix the IP checksum,11:fix the TCP checksum,12:go on in another program,13:send a copy on,14:process number,15:user number,16:process name,23:send elsewhere,25:send an event,26:read from the packet,27:stack trace,28:compute a checksum,35:current task,44:move the packet start,45:read text,51:send elsewhere by map,65:move the packet end,69:look up a route,112:read user memory,113:read kernel memory,114:read user text,115:read kernel text,125:time since boot,130:send to a ring buffer,131:reserve in a ring buffer,132:submit to a ring buffer,133:discard from a ring buffer'.split(',').map(x => x.split(':')).map(([k, v]) => [Number(k), v] as [number, string]));
export async function listing(cpu: Cpu, pieces: Piece[], known: Known, limit = 60000): Promise<{ text: string; cut: boolean; count: number }> {
  // Without the disassembler the rest of a program can still be shown.
  const e = await engine().catch(() => { started = undefined; }); if (!e) return { text: '', cut: false, count: 0 };
  const { m, mem } = e, at: number[] = [], len: number[] = [], mn: string[] = [], op: string[] = [], calls = new Set<number>(), heads = new Map<number, string>(); let cut = false;
  const slot = m._malloc(8), buf = m._malloc(MAX), out = m._malloc(8);
  const word = (h: Uint8Array, p: number, n: number) => { let e = p; while (e < p + n && h[e]) e++; return latin.decode(h.subarray(p, e)); };
  try {
    for (const pc of pieces) {
      if (at.length >= limit) { cut = true; break; } if (!pc.data.length) continue; if (pc.name) heads.set(at.length, pc.name);
      const [arch, mode] = CPU[pc.cpu ?? cpu]; if (m.ccall('cs_open', 'number', ['number', 'number', 'number'], [arch, mode, slot])) continue; const h = new DataView(mem.buffer).getUint32(slot, true); m.ccall('cs_option', 'number', ['number', 'number', 'number'], [h, 5, 3]);
      try {
        for (let o = 0; o < pc.data.length;) {
          const n = Math.min(MAX, pc.data.length - o), want = Math.min(4000, limit - at.length); if (want <= 0) { cut = true; break; } new Uint8Array(mem.buffer).set(pc.data.subarray(o, o + n), buf);
          const got = m.ccall('cs_disasm', 'number', ['number', 'number', 'number', 'number', 'number', 'number'], [h, buf, n, BigInt(Math.floor(pc.addr + o)), want, out]); if (!got) break;
          const v = new DataView(mem.buffer), u = new Uint8Array(mem.buffer), base = v.getUint32(out, true); let used = 0;
          for (let i = 0; i < got; i++) {
            const r = base + i * REC, size = v.getUint16(r + 16, true), a = pc.addr + o + used; if (n === MAX && n - used < 16 && o + n < pc.data.length) break; used += size; const w = word(u, r + 42, 32), s = word(u, r + 74, 160); at.push(a); len.push(size); mn.push(w); op.push(s);
            if (!known.loose && /^(call|bl|blx|jal|bsr|brasl|jsr)$/.test(w)) { const t = /(?:^|[ ,#$])(0x[\da-f]+)$/.exec(s); if (t) calls.add(Number(t[1])); }
          }
          m.ccall('cs_free', 'void', ['number', 'number'], [base, got]); if (!used) break; o += used;
        }
      } finally { m.ccall('cs_close', 'number', ['number'], [slot]); }
    }
  } finally { m._free(slot); m._free(buf); m._free(out); }
  let top = 0; for (const a of at) if (a > top) top = a; const wide = Math.max(4, hex(top).length), lines: string[] = [], page = new Map<string, number>(), x86 = /^x/.test(cpu), x16 = cpu === 'x16'; let zero = 0, ah = -1;
  for (let i = 0; i < at.length; i++) {
    const a = at[i], sec = heads.get(i), name = known.name(a) ?? (calls.has(a) ? `sub_${hex(a)}` : undefined);
    if (sec !== undefined) lines.push(`${lines.length ? '\n' : ''}; ${sec}`); if (name) { lines.push('', `${name}:`); page.clear(); }
    // Long runs of padding say nothing.
    if (i > 0 && !name && sec === undefined && mn[i] === mn[i - 1] && op[i] === op[i - 1] && /^(nop|int3|udf|add|\.byte|unimp|c\.unimp|trap)$/.test(mn[i])) { if (++zero === 3) lines.push('  ...'); if (zero >= 3) continue; } else zero = 0;
    let s = op[i], note = ''; const say = (t: number) => { if (note) return; const w = known.note?.(t); if (w) { note = w; return; } const n = known.name(t); if (n) { note = n; return; } const x = known.text?.(t); if (x !== undefined) note = quote(x); };
    if (x16 || known.dos) {
      const r = /^e?a([hx]), (0x[\da-f]+|\d+)$/.exec(s); if (mn[i] === 'mov' && r) ah = r[1] === 'h' ? Number(r[2]) : Number(r[2]) >> 8; else if (name || /^a[xhl],/.test(s) && !/^al/.test(s)) ah = -1;
      if (mn[i] === 'int') { const k = Number(s); if (k === 0x21) note = DOS[ah] ?? 'DOS'; else note = x16 ? BIOS[k] ?? '' : ''; ah = -1; }
      else if (mn[i] === 'mov') { const d = /^[ds][xi], (0x[\da-f]+)$/.exec(s), x = d && known.text?.(Number(d[1])); if (x) note = quote(x); }
    }
    if (/^bpf/.test(cpu)) {
      s = s.replace(/\+0x(f[\da-f]{3})\]/, (_, x) => `-0x${(65536 - parseInt(x, 16)).toString(16)}]`).replace(/, 0x(f{4}[\da-f]{4})$/, (_, x) => `, -0x${(2 ** 32 - parseInt(x, 16)).toString(16)}`);
      if (/^j/.test(mn[i])) s = s.replace(/\+0x([\da-f]+)$/, (_, x) => { const j = parseInt(x, 16), t = a + len[i] + (j > 32767 ? j - 65536 : j) * 8; return known.name(t) ?? '0x' + hex(t, wide); }); if (mn[i] === 'call') note = KERNEL.get(Number(s)) ?? ''; else if (/^lddw/.test(mn[i])) say(Number(/0x[\da-f]+$/.exec(s)?.[0]));
    } else if (x86) {
      const r = /\[[re]ip ([+-]) (0x[\da-f]+|\d+)\]/.exec(s); if (r) say(a + len[i] + (r[1] === '+' ? 1 : -1) * Number(r[2]));
      const c = /^0x[\da-f]+$/.exec(s); if (c && /^(call|j)/.test(mn[i])) { const t = Number(s), n = known.name(t) ?? (calls.has(t) ? `sub_${hex(t)}` : undefined); if (n) s = n; }
      else if (!r && !x16) for (const c of s.matchAll(/0x[\da-f]{4,}/g)) say(Number(c[0]));
    } else {
      const c = /(^|[ ,#$])#?(0x[\da-f]+)$/.exec(s), t = c ? Number(c[2]) : NaN;
      if (c && /^(b|j|c?bn?z|tbn?z|bl|call|jal)/.test(mn[i])) { const n = known.name(t) ?? (calls.has(t) ? `sub_${hex(t)}` : undefined); if (n) s = s.slice(0, s.length - c[0].trim().length) + n; }
      else if (cpu === 'arm64') { const p = /^(\w+), #?(0x[\da-f]+|\d+)$/.exec(s), q = /^\w+, \[?(\w+)(?:, #(0x[\da-f]+|\d+))?\]?$/.exec(s); if (mn[i] === 'adrp' && p) page.set(p[1], Number(p[2])); else if (mn[i] === 'adr' && p) say(Number(p[2])); else if (/^(add|ldr)$/.test(mn[i])) { const z = q ?? /^\w+, (\w+), #(0x[\da-f]+|\d+)$/.exec(s), b = z && page.get(z[1]); if (b !== undefined && b !== null) say(b + Number(z![2] ?? 0)); } }
      else if (c && t > 0xfff) say(t);
    }
    lines.push(`  ${hex(a, wide)}  ${s || note ? mn[i].padEnd(7) : mn[i]}${s ? ' ' + s : ''}${note ? `${' '.repeat(Math.max(1, 30 - s.length))}; ${note}` : ''}`);
  }
  if (cut) lines.push('', '; The rest is not listed.'); if (lines[0] === '') lines.shift();
  return { text: lines.join('\n'), cut, count: at.length };
}

/** Runs of readable text, as a list for people. ASCII and UTF-16. */
export function strings(b: Bytes, least = 5, most = 40000): string[] {
  const out: string[] = [], seen = new Set<string>(); const put = (s: string) => { s = s.trim(); if (s.length >= least && !seen.has(s) && /[A-Za-z]{3}|\d{4}/.test(s)) { seen.add(s); out.push(s); } };
  for (let i = 0; i < b.length && out.length < most;) {
    const c = b[i]; if (!(c >= 32 && c < 127 || c === 9)) { i++; continue; } let e = i + 1;
    if (b[e] === 0 && b[e + 1] >= 32 && b[e + 1] < 127 && b[e + 2] === 0) { let s = ''; for (e = i; e + 1 < b.length && b[e + 1] === 0 && (b[e] >= 32 && b[e] < 127 || b[e] === 9) && s.length < 4000; e += 2) s += String.fromCharCode(b[e]); put(s); i = e; continue; }
    while (e < b.length && (b[e] >= 32 && b[e] < 127 || b[e] === 9) && e - i < 4000) e++; if (e - i >= least) put(latin.decode(b.subarray(i, e))); i = e;
  }
  return out;
}
export const utf8 = (s: string) => new TextEncoder().encode(s);
const cell = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const csv = (rows: unknown[][]) => utf8(rows.map(r => r.map(cell).join(',')).join('\n'));
/** A lazy set of files inside a file. */
export class Bag {
  list: { path: string; size?: number; get: () => Bytes | Promise<Bytes> }[] = []; private used = new Set<string>();
  add(path: string, get: Bytes | (() => Bytes | Promise<Bytes>), size?: number) { let p = path; for (let i = 2; this.used.has(p); i++) p = path.replace(/(\.\w+)?$/, ` ${i}$1`); this.used.add(p); this.list.push(typeof get === 'function' ? { path: p, size, get } : { path: p, size: get.length, get: () => get }); }
  view() { return { kind: 'files' as const, entries: this.list.map(({ path, size }) => ({ path, size })) }; }
  read = async (path: string) => { const f = this.list.find(x => x.path === path); if (!f) throw new Error('not in this file'); return (await f.get()).slice(); };
}
