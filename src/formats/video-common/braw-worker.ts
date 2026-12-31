// One frame of Blackmagic RAW at a time, on a core of its own.
import { develop, type Ask } from './braw.ts';
const G = globalThis as unknown as { onmessage: (e: { data: Ask }) => void; postMessage(m: unknown, t?: Transferable[]): void };
G.onmessage = e => { try { const p = develop(e.data); G.postMessage(p, [p.rgba.buffer as ArrayBuffer]); } catch (x) { G.postMessage({ bad: (x as Error).message }); } };
