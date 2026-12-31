// Terminal recordings, played on a real terminal without a screen and drawn letter by letter.
import { concat, decodeText, Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { bytesOf, once } from '../cad-solid/wasm.ts';

type Step = { t: number; data: string | Uint8Array; size?: [number, number] };
interface Cell { getChars(): string; getWidth(): number; getFgColor(): number; getBgColor(): number; isFgRGB(): boolean; isBgRGB(): boolean; isFgPalette(): boolean; isBgPalette(): boolean; isBold(): number; isDim(): number; isInverse(): number; isUnderline(): number; isStrikethrough(): number; isInvisible(): number }
interface Line { getCell(x: number, c?: Cell): Cell | undefined; translateToString(trim?: boolean): string; isWrapped: boolean }
interface Term { cols: number; rows: number; resize(c: number, r: number): void; dispose(): void; buffer: { active: { cursorX: number; cursorY: number; baseY: number; viewportY: number; length: number; type: string; getLine(y: number): Line | undefined } }; _core: { writeSync(d: string | Uint8Array): void; coreService?: { isCursorHidden?: boolean } } }
const CW = 12, CH = 24, PAD = 24, IDLE = 3, MOST = 4000;
const font = once(async () => { const r = new Reader(await bytesOf(new URL('./engine/spleen.bin', import.meta.url))), n = r.u32(), at = new Map<number, number>(); for (let i = 0; i < n; i++) at.set(r.u32(), i); return { at, b: r.bytes(n * 48) }; });
/** The package looks for a window while it loads, and a worker has none. */
const engine = once(async () => { const g = globalThis as { window?: unknown }, lone = !('window' in g); if (lone) g.window = g; try { return await import('../../../node_modules/@xterm/headless/lib-headless/xterm-headless.mjs' as string) as { Terminal: new (o: object) => Term }; } finally { if (lone) delete g.window; } });
const BASE = [0x24262b, 0xe5646a, 0x8cc570, 0xe2b45c, 0x62a8ea, 0xc387e0, 0x55bcc4, 0xc9ccd3, 0x686d78, 0xff8087, 0xa9de8c, 0xf7cd7b, 0x86c1fa, 0xd9a6f3, 0x78d6dd, 0xf4f5f7];
/** Letters the font lacks, and the nearest one it has. */
const LIKE: Record<string, string> = { '❯': '>', '❮': '<', '➜': '→', '➤': '>', '►': '>', '◄': '<', '✔': '✓', '✗': 'x', '✘': 'x', '✖': 'x', '×': 'x', '⏺': '●', '…': '.', '‘': "'", '’': "'", '“': '"', '”': '"', '–': '-', '—': '-', '‐': '-', '‑': '-', '−': '-', '★': '*', '⋅': '·', '∙': '·', '◉': '●', '○': 'o', '❱': '>', '⟩': '>', '⟨': '<', '▶': '>', '◀': '<' };
const hex = (s: unknown) => typeof s === 'string' && /^#[\da-f]{6}$/i.test(s) ? parseInt(s.slice(1), 16) : null;

function read(id: string, bytes: Bytes) {
  const steps: Step[] = []; let cols = 80, rows = 24, title = '', idle = IDLE, theme: Record<string, unknown> = {}, real = 0;
  if (id === 'ttyrec') {
    const r = new Reader(bytes); let t0 = -1; while (r.left >= 12) { const s = r.u32(), u = r.u32(), n = r.u32(); if (n > r.left || u >= 1e6) break; const t = s + u / 1e6; if (t0 < 0) t0 = t; steps.push({ t: t - t0, data: r.bytes(n) }); }
    // The size was never written down: a size the program asked for, or the furthest place it moved to.
    const s = new TextDecoder('latin1').decode(bytes.subarray(0, 4e6)), ask = /\x1b\[8;(\d{1,3});(\d{1,3})t/.exec(s); let y = 0, x = 0; if (ask) { rows = +ask[1]; cols = +ask[2]; } else { for (const m of s.matchAll(/\x1b\[(\d{1,3})(?:;(\d{1,3}))?([Hfrd])/g)) { const a = +m[1], b = +(m[2] ?? 0); if (m[3] === 'r') y = Math.max(y, b < 200 ? b : 0); else { if (a < 200) y = Math.max(y, a); if (m[3] !== 'd' && b < 300) x = Math.max(x, b); } } rows = Math.max(24, y); cols = Math.max(80, x); }
  } else {
    const s = decodeText(bytes); let whole: Record<string, unknown> | null = null; try { whole = JSON.parse(s); } catch { /* one record a line */ }
    if (whole && Array.isArray(whole.stdout)) { cols = Number(whole.width); rows = Number(whole.height); title = String(whole.title ?? ''); let t = 0; for (const e of whole.stdout) if (Array.isArray(e)) { t += Number(e[0]) || 0; steps.push({ t, data: String(e[1]) }); } }
    else {
      const lines = s.split('\n'), i = lines.findIndex(l => l.trim()), h = JSON.parse(lines[i]) as Record<string, unknown> & { term?: Record<string, unknown> }, v3 = h.version === 3; let t = 0; cols = Number(v3 ? h.term?.cols : h.width); rows = Number(v3 ? h.term?.rows : h.height); title = String(h.title ?? h.command ?? ''); theme = ((v3 ? h.term?.theme : h.theme) ?? {}) as typeof theme; if (Number(h.idle_time_limit) > 0) idle = Math.min(idle, Number(h.idle_time_limit));
      for (const l of lines.slice(i + 1)) { if (l[0] !== '[') continue; let e: unknown[]; try { e = JSON.parse(l); } catch { continue; } const d = Number(e[0]); if (!Number.isFinite(d)) continue; t = v3 ? t + d : d; if (e[1] === 'o') steps.push({ t, data: String(e[2]) }); else if (e[1] === 'r') { const m = /^(\d+)x(\d+)$/.exec(String(e[2])); if (m) steps.push({ t, data: '', size: [+m[1], +m[2]] }); } }
    }
  }
  if (!steps.length) throw new Error('This recording is empty'); if (!(cols > 0 && cols <= 500 && rows > 0 && rows <= 250)) throw new Error('This recording is damaged');
  real = steps[steps.length - 1].t; let shift = 0, last = 0; for (const s of steps) { const gap = s.t - last; last = s.t; if (gap > idle) shift += gap - idle; s.t = Math.max(0, s.t - shift); }   // long silences are cut short
  return { steps, cols, rows, title, theme, real };
}

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ c >>> 1 : c >>> 1; t[n] = c >>> 0; } return t; })();
const chunk = (type: string, d: Uint8Array) => { const o = new Uint8Array(d.length + 12), v = new DataView(o.buffer); v.setUint32(0, d.length); for (let i = 0; i < 4; i++) o[4 + i] = type.charCodeAt(i); o.set(d, 8); let c = 0xffffffff; for (let i = 4; i < d.length + 8; i++) c = CRC[(c ^ o[i]) & 255] ^ c >>> 8; v.setUint32(d.length + 8, (c ^ 0xffffffff) >>> 0); return o; };
const be = (...p: [number, number][]) => { const o = new Uint8Array(p.reduce((a, [n]) => a + n, 0)); let q = 0; for (const [n, v] of p) for (let k = n - 1; k >= 0; k--) o[q++] = Math.floor(v / 256 ** k) & 255; return o; };
const pack = async (b: Uint8Array) => { const s = new Blob([b as BlobPart]).stream().pipeThrough(new CompressionStream('deflate')); return new Uint8Array(await new Response(s).arrayBuffer()); };

export default async (id: string, bytes: Bytes): Promise<Opened> => {
  const { steps, cols, rows, title, theme, real } = read(id, bytes), f = await font(), X = await engine();
  const Terminal = X.Terminal, wide = Math.max(cols, ...steps.map(s => Math.min(500, s.size?.[0] ?? 0))), tall = Math.max(rows, ...steps.map(s => Math.min(250, s.size?.[1] ?? 0))), term = new Terminal({ cols, rows, allowProposedApi: true, scrollback: 20000, convertEol: false, logLevel: 'off' }), W = wide * CW + PAD * 2, H = tall * CH + PAD * 2;
  const bgOf = hex(theme.bg) ?? 0x16171b, fgOf = hex(theme.fg) ?? 0xd6d8de, sixteen = [...BASE]; String(theme.palette ?? '').split(':').forEach((c, i) => { const h = hex(c); if (h !== null && i < 16) sixteen[i] = h; }); if (String(theme.palette ?? '').split(':').length === 8) for (let i = 0; i < 8; i++) sixteen[i + 8] = sixteen[i];
  const colour = (n: number) => { if (n < 16) return sixteen[n]; if (n > 231) { const g = 8 + (n - 232) * 10; return g << 16 | g << 8 | g; } n -= 16; const q = (v: number) => v ? 55 + v * 40 : 0; return q(Math.floor(n / 36)) << 16 | q(Math.floor(n / 6) % 6) << 8 | q(n % 6); };
  const index = new Map<number, number>(), list: number[] = []; const ink = (c: number) => { let i = index.get(c); if (i !== undefined) return i; if (list.length < 256) { i = list.length; list.push(c); } else { let best = 1e9; i = 0; list.forEach((p, k) => { const d = ((p >> 16) - (c >> 16)) ** 2 + ((p >> 8 & 255) - (c >> 8 & 255)) ** 2 + ((p & 255) - (c & 255)) ** 2; if (d < best) { best = d; i = k; } }); } index.set(c, i!); return i!; };
  const back = ink(bgOf), stride = W + 1, sheet = new Uint8Array(stride * H).fill(back); for (let y = 0; y < H; y++) sheet[y * stride] = 0; const keys: string[] = Array(wide * tall).fill(''); let cell: Cell | undefined;

  const box = (x: number, y: number, w: number, h: number, c: number) => { for (let j = y; j < y + h; j++) sheet.fill(c, j * stride + 1 + x, j * stride + 1 + x + w); };
  const draw = () => {   // only the letters that changed; returns the rows of pixels they cover
    const b = term.buffer.active; let top = 1e9, low = -1; const hidden = term._core.coreService?.isCursorHidden;
    for (let y = 0; y < tall; y++) { const line = y < term.rows ? b.getLine(b.baseY + y) : undefined; for (let x = 0; x < wide; x++) {
      cell = line && x < term.cols ? line.getCell(x, cell) : undefined; let fg = fgOf, bg = bgOf, ch = '', w = 1, line2 = 0;
      if (cell) { w = cell.getWidth(); if (w === 0) continue; ch = cell.getChars(); if (cell.isFgRGB()) fg = cell.getFgColor(); else if (cell.isFgPalette()) { const n = cell.getFgColor(); fg = colour(cell.isBold() && n < 8 ? n + 8 : n); } else if (cell.isBold()) fg = hex(theme.fg) ?? 0xffffff; if (cell.isBgRGB()) bg = cell.getBgColor(); else if (cell.isBgPalette()) bg = colour(cell.getBgColor()); if (cell.isInverse()) [fg, bg] = [bg, fg]; if (cell.isDim()) fg = ((fg >> 16) + (bg >> 16) >> 1) << 16 | ((fg >> 8 & 255) + (bg >> 8 & 255) >> 1) << 8 | (fg & 255) + (bg & 255) >> 1; if (cell.isInvisible()) ch = ''; line2 = (cell.isUnderline() ? 1 : 0) | (cell.isStrikethrough() ? 2 : 0); }
      if (!hidden && line && x === Math.min(b.cursorX, term.cols - 1) && y === b.cursorY) [fg, bg] = [bg, fg];
      const key = `${ch}|${fg}|${bg}|${line2}|${w}`, k = y * wide + x; if (keys[k] === key) continue; keys[k] = key; if (w === 2) keys[k + 1] = '';
      const px = PAD + x * CW, py = PAD + y * CH, i = ink(fg); box(px, py, CW * w, CH, ink(bg)); if (py < top) top = py; if (py + CH > low) low = py + CH;
      const cp = ch.codePointAt(0) ?? 32, g = f.at.get(cp) ?? f.at.get(LIKE[ch]?.codePointAt(0) ?? -1); if (g !== undefined) for (let j = 0; j < CH; j++) { const row = f.b[g * 48 + j * 2] << 8 | f.b[g * 48 + j * 2 + 1]; if (row) for (let q = 0, o = (py + j) * stride + 1 + px; q < CW; q++) if (row & 0x8000 >> q) sheet[o + q] = i; }
      else if (cp > 32 && cp !== 160) { box(px + 2, py + 5, CW * w - 4, 1, i); box(px + 2, py + 18, CW * w - 4, 1, i); box(px + 2, py + 5, 1, 14, i); box(px + CW * w - 3, py + 5, 1, 14, i); }   // a letter the font lacks
      if (line2 & 1) box(px, py + 21, CW * w, 1, i); if (line2 & 2) box(px, py + 12, CW * w, 1, i);
    } }
    return low < 0 ? null : [top, low] as const;
  };

  const shots: { t: number; y: number; h: number; data: Uint8Array }[] = []; const end = steps[steps.length - 1].t, beat = Math.max(1 / 30, end / MOST); let next = 0, sum = 0;
  for (let i = 0; i < steps.length;) {
    const t = steps[i].t; do { const s = steps[i++]; if (s.size && s.size[0] > 0 && s.size[1] > 0) term.resize(Math.min(500, s.size[0]), Math.min(250, s.size[1])); if (s.data.length) term._core.writeSync(s.data); } while (i < steps.length && steps[i].t - t < beat);
    const d = draw(); if (!d && shots.length) continue; const full = !shots.length || next++ % 50 === 49, y = full ? 0 : d![0], h = full ? H : d![1] - d![0], data = await pack(sheet.slice(y * stride, (y + h) * stride)); shots.push({ t, y, h, data }); if ((sum += data.length) > 200e6) break;
  }
  const buf = term.buffer.active, text: string[] = []; for (let y = 0; y < buf.length; y++) { const l = buf.getLine(y)!, s = l.translateToString(true); if (l.isWrapped && text.length) text[text.length - 1] += s; else text.push(s); } term.dispose();
  const parts: Uint8Array[] = [Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', be([4, W], [4, H], [1, 8], [1, 3], [1, 0], [1, 0], [1, 0])), chunk('acTL', be([4, shots.length], [4, 0])), chunk('PLTE', be(...list.map(c => [3, c] as [number, number])))]; let seq = 0;
  shots.forEach((s, i) => { const ms = Math.round(Math.max(10, Math.min(60000, ((shots[i + 1]?.t ?? s.t + 3) - s.t) * 1000))); parts.push(chunk('fcTL', be([4, seq++], [4, W], [4, s.h], [4, 0], [4, s.y], [2, ms], [2, 1000], [1, 0], [1, 0]))); parts.push(i ? chunk('fdAT', concat([be([4, seq++]), s.data])) : chunk('IDAT', s.data)); });
  parts.push(chunk('IEND', new Uint8Array())); const tidy = text.join('\n').trimEnd();
  return { view: { kind: 'image', w: W, h: H, blob: { type: shots.length > 1 ? 'image/apng' : 'image/png', data: concat(parts) } }, facts: { Title: title || undefined, Terminal: `${cols} × ${rows}`, Length: real < 60 ? `${+real.toFixed(1)} s` : `${Math.floor(real / 60)}:${String(Math.floor(real % 60)).padStart(2, '0')} min` }, also: tidy ? [{ name: 'Text', view: { kind: 'text', text: tidy } }] : undefined };
};
