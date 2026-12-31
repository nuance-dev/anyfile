// Runs the decoders in engine/retro.wasm (see engine/build.sh). Every file gets a fresh engine, so a damaged one leaves nothing behind.
import type { Bytes } from '../../core/types.ts';
import { bytesOf, once } from '../cad-solid/wasm.ts';

interface Door { memory: WebAssembly.Memory; _initialize(): void; vr_alloc(n: number): number; vr_open(kind: number): number; vr_next(): number; vr_info(): number; vr_data(): number }
const code = once(async () => WebAssembly.compile(await bytesOf(new URL('./engine/retro.wasm', import.meta.url)) as BufferSource));
export interface Picture { rgba: Uint8Array; w: number; h: number; t: number; d: number; aspect: number; fps: number }
export interface Sound { rate: number; channels: Float32Array[] }

export class Film {
  private x: Door; private info: number;
  w = 0; h = 0; aspect = 0; fps = 0; rate = 0; private parts: Float32Array[][] = []; pictures = 0; samples = 0; failed = false;
  private constructor(x: Door, info: number) { this.x = x; this.info = info; }
  static async open(bytes: Bytes, kind: string): Promise<Film> {
    const mod = await code(), box: { x?: Door } = {}, view = () => new DataView(box.x!.memory.buffer), sys: Record<string, (...a: number[]) => number> = {};
    for (const i of WebAssembly.Module.imports(mod)) sys[i.name] = () => 8;   // no files, no network, no clock
    sys.environ_sizes_get = sys.args_sizes_get = (a, b) => { view().setUint32(a, 0, true); view().setUint32(b, 0, true); return 0; }; sys.environ_get = sys.args_get = sys.sched_yield = () => 0;
    sys.clock_time_get = (_a, _b, at) => { view().setBigUint64(at, 0n, true); return 0; }; sys.random_get = (at, n) => { new Uint8Array(box.x!.memory.buffer, at, n).fill(7); return 0; }; sys.proc_exit = () => { throw new Error('This film is damaged'); };
    const x = box.x = (await WebAssembly.instantiate(mod, { wasi_snapshot_preview1: sys })).exports as unknown as Door; x._initialize();
    const s = new TextEncoder().encode(kind + '\0'), name = x.vr_alloc(s.length); new Uint8Array(x.memory.buffer).set(s, name);
    const at = x.vr_alloc(bytes.length); if (!at) throw new Error('This film is too large to open'); new Uint8Array(x.memory.buffer).set(bytes, at);   // last: this is the one that is read
    if (x.vr_open(name) < 0) throw new Error('This film cannot be read'); return new Film(x, x.vr_info());
  }
  /** The next picture; sound met on the way is kept for sound(). Null at the end. */
  next(): Picture | null {
    for (;;) {
      let r: number; try { r = this.x.vr_next(); } catch { r = -9; } if (r <= 0) { this.failed ||= r < 0; return null; }
      const m = this.x.memory.buffer, i = new Float64Array(m, this.info, 10), at = this.x.vr_data(), n = i[9];
      if (r === 1) { this.pictures++; this.w ||= i[0]; this.h ||= i[1]; this.aspect ||= i[2]; this.fps ||= i[3]; return { rgba: new Uint8Array(m, at, n).slice(), w: i[0], h: i[1], t: i[7], d: i[8], aspect: i[2], fps: i[3] }; }
      this.rate ||= i[4]; const c = i[5], all = new Float32Array(m, at, n / 4), one = all.length / c; if (i[4] !== this.rate || (this.parts[0] && this.parts[0].length !== c) || this.samples > 4e8) continue;
      this.parts.push(Array.from({ length: c }, (_, k) => all.slice(k * one, (k + 1) * one))); this.samples += one;
    }
  }
  sound(): Sound | null {
    if (!this.samples || !(this.rate > 0)) return null; const n = Math.min(2, this.parts[0].length);
    return { rate: this.rate, channels: Array.from({ length: n }, (_, k) => { const o = new Float32Array(this.samples); let p = 0; for (const a of this.parts) { o.set(a[k], p); p += a[k].length; } return o; }) };
  }
}
