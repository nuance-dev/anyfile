// Bytes to text in the encoding they were written in, and the pieces every reader here shares.
import { inflate } from '../../core/bytes.ts';
import type { Bytes, Cell, Opened, View } from '../../core/types.ts';

export type Sheet = Extract<View, { kind: 'table' }>['sheets'][number];
export type Facts = NonNullable<Opened['facts']>;
export const CELLS = 6e6, BYTES = 256e6, SOURCE = 4e6;

/** How natural the text looks in an old national encoding; 0 means impossible. */
const EAST: [string, string, (s: string) => number][] = [
  ['shift_jis', 'Japanese (Shift JIS)', s => share(s, /[\u3040-\u30ff]/g, /[\u4e00-\u9fff\u3000-\u303f]/g, .75)],
  ['euc-jp', 'Japanese (EUC)', s => share(s, /[\u3040-\u30ff]/g, /[\u4e00-\u9fff\u3000-\u303f]/g, .75)],
  ['euc-kr', 'Korean (EUC)', s => share(s, /[\uac00-\ud7a3]/g, /[\u3000-\u303f]/g, .5)],
  ['gb18030', 'Chinese (GB)', s => share(s, /[的一是不在人有中国年月日区市县省公司名称编号数量金额地址时间电话性别男女状态备注小大上海北京]/g, /[\u4e00-\u9fff\u3000-\u303f\uff00-\uff60]/g, .7)],
  ['big5', 'Chinese (Big5)', s => share(s, /[的一是不在人有中國年月日區市縣省公司名稱編號數量金額地址時間電話性別男女狀態備註小大上海北台灣]/g, /[\u4e00-\u9fff\u3000-\u303f\uff00-\uff60]/g, .7)],
];
function share(s: string, sure: RegExp, fine: RegExp, part: number) { const all = s.match(/[^\x00-\x7f]/g)?.length ?? 0; if (!all) return 0; const a = s.match(sure)?.length ?? 0, b = s.match(fine)?.length ?? 0; return a ? (a + b * part) / all + Math.min(.2, a / all) : b / all * .6; }

function old(b: Bytes): [string, string] {
  // Only lines with foreign letters say anything, and they can start anywhere in a big file.
  const parts: number[] = []; let i = 0; while (i < b.length && parts.length < 60000) { while (i < b.length && b[i] < 128) i++; if (i >= b.length) break; let a = i, e = i; while (a > 0 && b[a - 1] !== 10 && b[a - 1] !== 13 && i - a < 400) a--; while (e < b.length && b[e] !== 10 && b[e] !== 13 && e - i < 4000) e++; for (let k = a; k < e; k++) parts.push(b[k]); parts.push(10); i = e; }
  const p = Uint8Array.from(parts); let high = 0, pairs = 0; for (let k = 0; k < p.length; k++) if (p[k] > 127) { high++; if (p[k + 1] > 63) pairs++; }
  let best: [string, string] = ['windows-1252', 'Western (Windows)'], top = .62;
  if (pairs > high * .45) for (const [enc, name, f] of EAST) { let s: string; try { s = new TextDecoder(enc, { fatal: true }).decode(p); } catch { continue; } const v = f(s); if (v > top) { top = v; best = [enc, name]; } }
  if (best[0] === 'windows-1252') { // Cyrillic writes whole words with high bytes, Western languages single letters.
    let runs = 0, inRun = 0; for (let k = 0; k < p.length; k++) { let n = 0; while (p[k] >= 0xa8) { n++; k++; } if (n >= 3) { runs++; inRun += n; } }
    if (runs > 1 && inRun > high * .6) for (const [enc, name] of [['windows-1251', 'Cyrillic (Windows)'], ['koi8-r', 'Cyrillic (KOI8)'], ['ibm866', 'Cyrillic (DOS)'], ['windows-1253', 'Greek (Windows)']]) { const s = new TextDecoder(enc).decode(p), v = (s.match(/[а-яёіїєα-ωάέήίόύώ]/g)?.length ?? 0) / high; if (v > top) { top = v; best = [enc, name]; } }
  }
  return best;
}

export interface Source { text: string; encoding?: string; /** Bytes left unread because the file is enormous. */ rest?: Bytes; packed?: boolean; /** The file itself, when the text is all of it. */ raw?: Bytes }
export async function source(b: Bytes, say?: string): Promise<Source> { const s = await decoded(b, say); if (!s.packed && !s.rest) s.raw = b; return s; }
async function decoded(b: Bytes, say?: string): Promise<Source> {
  let packed = false; if (b[0] === 0x1f && b[1] === 0x8b) { b = await inflate(b, 'gzip', BYTES).catch(() => { throw new Error('The compressed part of this file is damaged'); }); packed = true; }
  { const n = Math.min(b.length, 65536), wide = b[0] >= 0xfe && b[1] >= 0xfe; let odd = 0; for (let i = 0; i < n; i++) { const c = b[i]; if (c && c < 28 && c !== 1 && (c < 9 || c > 13) && c !== 26 && c !== 23 && c !== 4) odd++; } if (!wide && odd > 4 && odd > n / 60) throw new Error('This is not a text table'); }
  let rest: Bytes | undefined; if (b.length > BYTES) { let e = BYTES; while (e > BYTES - 1e6 && b[e - 1] !== 10) e--; rest = b.subarray(e); b = b.subarray(0, e); }
  const out = (enc: string, encoding?: string): Source => ({ text: new TextDecoder(enc).decode(b), encoding, rest, packed });
  if (b[0] === 0xff && b[1] === 0xfe) return out('utf-16le', 'UTF-16'); if (b[0] === 0xfe && b[1] === 0xff) return out('utf-16be', 'UTF-16');
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(b), rest, packed }; } catch { /* something older */ }
  let even = 0, odd = 0; const n = Math.min(b.length, 4096); for (let i = 0; i < n; i++) if (!b[i]) i & 1 ? odd++ : even++;
  if (odd > n / 5) return out('utf-16le', 'UTF-16'); if (even > n / 5) return out('utf-16be', 'UTF-16'); if (even + odd > n / 50) throw new Error('This is not a text table');
  // A cut or a stray byte in otherwise good UTF-8. Count code units in chunks
  // instead of keeping a split or match result for every non-ASCII character.
  const decoder = new TextDecoder(), end = Math.min(b.length, 1 << 22), step = 65536;
  let wrong = 0, good = 0;
  for (let i = 0; i < end; i += step) {
    const next = Math.min(i + step, end), chunk = decoder.decode(b.subarray(i, next), { stream: next < end });
    for (let k = 0; k < chunk.length; k++) {
      const c = chunk.charCodeAt(k);
      if (c === 0xfffd) wrong++; else if (c >= 0x80 && c < 0xfffd) good++;
    }
    // Even one good unit per remaining byte (plus up to three pending UTF-8
    // bytes) cannot change a rejection once this many replacements were seen.
    if (wrong * 20 >= good + (end - next) + 3) break;
  }
  if (wrong * 20 < good) return out('utf-8');
  if (say) try { return out(say, say); } catch { /* a name nobody knows */ }
  const [enc, name] = old(b); return out(enc, name);
}

/** Lines without their ends, one at a time, so that a big file is never copied whole. */
export function* lines(t: string): Generator<string> { let i = t.charCodeAt(0) === 0xfeff ? 1 : 0; const nl = t.includes('\n') ? '\n' : '\r'; while (i < t.length) { let e = t.indexOf(nl, i); if (e < 0) e = t.length; yield t.charCodeAt(e - 1) === 13 && e > i ? t.slice(i, e - 1) : t.slice(i, e); i = e + 1; } }

/** Collects records whose fields are only known as they come. */
export class Columns {
  names: string[] = []; rows: Cell[][] = []; private at = new Map<string, number>(); private n = 0;
  readonly max: number; constructor(names: string[] = [], max = 1000) { this.max = max; for (const n of names) this.col(n); }
  col(k: string) { let i = this.at.get(k); if (i === undefined) { if (this.names.length >= this.max) return -1; i = this.names.length; this.at.set(k, i); this.names.push(k); } return i; }
  get full() { return this.n > CELLS; }
  add(r: Iterable<[string, Cell]>) { const row: Cell[] = []; for (const [k, v] of r) { const i = this.col(k); if (i < 0) continue; while (row.length < i) row.push(null); row[i] = v; } this.n += Math.max(row.length, 4); this.rows.push(row); }
  /** Drops the columns nobody filled in. */
  sheet(name = '', keep: string[] = []): Sheet {
    const used = this.names.map(n => keep.includes(n)); for (const r of this.rows) for (let c = 0; c < r.length; c++) if (r[c] !== null && r[c] !== '') used[c] = true;
    const idx = used.flatMap((u, i) => u ? [i] : []), all = idx.length === this.names.length;
    return { name, header: true, rows: [idx.map(i => this.names[i]), ...(all ? this.rows : this.rows.map(r => idx.map(i => r[i] ?? null)))] };
  }
}

export const count = (n: number) => n.toLocaleString('en-US');
export const table = (sheets: Sheet[], facts: Facts = {}, src?: Source, lang?: string): Opened => {
  if (!sheets.some(s => s.rows.length)) throw new Error('This table is empty');
  const o: Opened = { view: { kind: 'table', sheets }, facts: { ...facts, Encoding: src?.encoding } }; if (src && src.text.length < SOURCE && !src.rest) o.also = [{ name: 'Source', view: { kind: 'text', text: src.text.replace(/^\ufeff/, ''), lang } }]; return o;
};
export const notes = (l: string[]): Sheet[] => { while (l.length && !l[0].trim()) l.shift(); while (l.length && !l[l.length - 1].trim()) l.pop(); return l.length ? [{ name: 'Notes', header: false, rows: l.map(x => [x]) }] : []; };
