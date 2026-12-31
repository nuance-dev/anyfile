import type { Bytes, Input } from '../../core/types.ts';
export function base64(b: Bytes): string { let s = ''; for (let i = 0; i < b.length; i += 24573) s += btoa(String.fromCharCode(...b.subarray(i, i + 24573))); return s; }
const TYPES: [string, number[]][] = [['image/png', [0x89, 0x50, 0x4e, 0x47]], ['image/jpeg', [0xff, 0xd8, 0xff]], ['image/gif', [0x47, 0x49, 0x46]], ['image/bmp', [0x42, 0x4d]], ['image/webp', [0x52, 0x49, 0x46, 0x46]]];
/** A picture any browser shows, ready to be put into the drawing. */
export function href(b: Bytes): string | null { const t = TYPES.find(([, m]) => m.every((x, i) => b[i] === x)); return t && b.length < 3e7 ? `data:${t[0]};base64,${base64(b)}` : null; }
/** A picture that lies next to the drawing. */
export async function picture(i: Input, path: string): Promise<string | null> { const n = path.split(/[\\/]/).pop(); if (!n) return null; try { const b = await i.sibling(n); return b ? href(b) : null; } catch { return null; } }
/** Plain pixels as a BMP, which needs no packing. rgba, top row first. */
export function bmp(w: number, h: number, rgba: Uint8Array): string { const o = new Uint8Array(122 + w * h * 4), v = new DataView(o.buffer); o[0] = 0x42; o[1] = 0x4d; v.setUint32(2, o.length, true); v.setUint32(10, 122, true); v.setUint32(14, 108, true); v.setInt32(18, w, true); v.setInt32(22, -h, true); v.setUint16(26, 1, true); v.setUint16(28, 32, true); v.setUint32(30, 3, true); v.setUint32(34, w * h * 4, true); v.setUint32(54, 0xff, true); v.setUint32(58, 0xff00, true); v.setUint32(62, 0xff0000, true); v.setUint32(66, 0xff000000, true); v.setUint32(70, 0x73524742, true); o.set(rgba.subarray(0, w * h * 4), 122); return `data:image/bmp;base64,${base64(o)}`; }
