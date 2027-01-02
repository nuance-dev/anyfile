// Framework III: a desktop of frames. Every piece is a block that names itself with a number, and frames list the numbers of what stands inside them.
// Worked out from real files; no public description of the layout was found.
import type { Bytes, Cell, Opened, View } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';
import { codepage } from '../databases/codepage.ts';

type Sheet = Extract<View, { kind: 'table' }>['sheets'][number];
interface Block { id: number; kind: number; sub: number; b: Bytes; len: number; at: number }
const dos = codepage(437), u16 = (b: Bytes, o: number) => o + 1 < b.length ? b[o] | b[o + 1] << 8 : 0;
const DRAWN = /[─-▟]/, SPACED = /\S {3,}\S.*\n.*\S {3,}\S/;

export function read(b: Bytes): Opened {
  const blocks = new Map<number, Block>(), used = new Set<number>(); let o = 0x30, root: Block | undefined;
  while (o + 16 <= b.length) { const n = u16(b, o) * 16; if (!n) break; const z = b.subarray(o, o + n), k = { id: u16(z, 2), kind: z[4], sub: z[5], b: z, len: u16(z, 6), at: u16(z, 8) }; root ??= k; if (!blocks.has(k.id)) blocks.set(k.id, k); o += n; }
  if (!root) throw new Error('This Framework document is empty.');
  const short = o < 0x30 + u16(b, 0x12) * 16 - 32, chars = (k: Block) => k.b.subarray(k.at, k.at + k.len), inside = (k: Block) => { const l: Block[] = []; for (let i = 0; i < k.len; i++) { const c = blocks.get(u16(k.b, k.at + i * 2)); if (c && !used.has(c.id)) { used.add(c.id); l.push(c); } } return l; };
  const named = (k: Block) => { const n = blocks.get(u16(k.b, 0x1e)); return n?.sub === 9 ? plain(chars(n)) : ''; };
  const html: string[] = [], sheets: Sheet[] = [], programs: string[] = []; let words = 0, frames = 0, other = 0;

  const frame = (k: Block, deep: number) => {
    used.add(k.id); frames++; const name = named(k).trim(), code = blocks.get(u16(k.b, 0xe)), h = Math.min(6, deep + 1);
    if (name) html.push(`<h${h}>${esc(name)}</h${h}>`);
    if (code?.sub === 4 && code.id !== k.id) { const s = dos(chars(code)).replace(/\0/g, '').trim(); if (/[@;(=:#]/.test(s)) programs.push(`${name ? `; ${name}\n` : ''}${lines(chars(code))}`); }
    if (k.sub === 0) { const r = prose(chars(k)); words += r.words; html.push(r.html); }
    else if (k.sub === 0xc) for (const c of inside(k)) { if (deep < 40) frame(c, deep + 1); }
    else if (k.sub === 0xe || k.sub === 0xb) {
      const rows = inside(k).filter(r => r.sub === 0xd).map(r => cells(r)); if (!rows.length) { other++; return; }
      const wide = Math.max(...rows.map(r => r.length)); for (const r of rows) while (r.length < wide) r.push('');
      sheets.push({ name: name || `Table ${sheets.length + 1}`, rows, header: rows.length > 1 && rows[0].every(c => typeof c === 'string') });
      html.push(`<table>${rows.slice(0, 2000).map((r, i) => `<tr>${r.map(c => `<${i ? 'td' : 'th'}${typeof c === 'number' ? ' style="text-align:right"' : ''}>${esc(String(c ?? ''))}</${i ? 'td' : 'th'}>`).join('')}</tr>`).join('')}</table>`);
    } else other++;
  };
  const cells = (r: Block): Cell[] => { const l: Cell[] = []; for (let i = 0; i < r.len; i++) { const c = blocks.get(u16(r.b, r.at + i * 2)); if (!c || (c.sub !== 7 && c.sub !== 8)) { l.push(''); continue; } const s = plain(chars(c)).trim(); l.push(c.sub === 8 && /^-?\d+(\.\d+)?$/.test(s) ? +s : s); } while (l.length && l[l.length - 1] === '') l.pop(); return l; };
  frame(root, 0);
  /* Frames that no list names, as when a file is cut short */
  for (const k of blocks.values()) if (!used.has(k.id) && (k.sub === 0 || k.sub === 0xc) && (k.kind === 3 || k.kind === 0xb) && u16(k.b, 8) === 0x59) frame(k, 1);

  const doc: View = { kind: 'doc', html: html.join('\n'), css: 'pre.fw{font:13px/1.35 ui-monospace,Menlo,Consolas,monospace;margin:0;white-space:pre}p.fw{margin:0;min-height:1.4em;white-space:pre-wrap;tab-size:5}' }, table: View | undefined = sheets.length ? { kind: 'table', sheets } : undefined;
  const code: View | undefined = programs.length ? { kind: 'text', text: programs.join('\n\n') } : undefined, main = table && !words ? table : doc; if (main === doc && !html.join('').trim()) throw new Error('This Framework document is empty.');
  const also = [main !== doc ? { name: 'Document', view: doc } : undefined, table && main !== table ? { name: 'Tables', view: table } : undefined, code ? { name: 'Programs', view: code } : undefined].filter(x => !!x);
  return { view: main, also: also.length ? also : undefined, facts: { Frames: frames > 1 ? frames : undefined, 'Not shown': other ? `${other} ${other === 1 ? 'frame' : 'frames'} of another kind` : undefined, Damaged: short ? 'the end of the file is missing' : undefined } };
}

/** Marks stand between the letters: a zero, then 1 for a new line with its margins, or 5 for a change of style. */
function* marks(t: Bytes): Generator<{ s?: string; para?: number; style?: number }> {
  let i = 0, run = 0;
  while (i <= t.length) {
    if (i < t.length && t[i]) { i++; continue; }
    if (i > run) yield { s: dos(t.subarray(run, i)) }; if (i >= t.length) return;
    const c = t[i + 1] & 0x7f; if (c === 1) { yield { para: t[i + 2] || 1 }; i += 7; } else if (c === 5) { yield { style: t[i + 1] & 0x80 ? 0 : t[i + 2] & 7 }; i += 4; } else i++; run = i;
  }
}
function plain(t: Bytes): string { let s = ''; for (const m of marks(t)) s += m.s ?? (m.para ? '\n' : ''); return s.replace(/\r/g, ' '); }
function lines(t: Bytes): string { let s = ''; for (const m of marks(t)) s += m.s ?? (m.para ? '\n' : ''); return s.replace(/\r\n?/g, '\n').trim(); }
function prose(t: Bytes): { html: string; words: number } {
  const out: { text: string; html: string; left: number }[] = []; let text = '', html = '', left = 1, style = 0, words = 0;
  const end = () => { out.push({ text, html, left }); text = ''; html = ''; };
  for (const m of marks(t)) {
    if (m.para) { end(); left = m.para; } else if (m.style !== undefined) style = m.style;
    else if (m.s) { text += m.s; words += m.s.trim().length; let h = esc(m.s); if (style & 1) h = `<b>${h}</b>`; if (style & 2) h = `<u>${h}</u>`; if (style & 4) h = `<i>${h}</i>`; html += h; }
  }
  end();
  /* Tables and drawings made of letters keep their places; all else flows */
  const fixed = (k: number) => DRAWN.test(out[k].text) || SPACED.test(out[k].text.replace(/\r/g, '\n')) || /\S {3,}\S/.test(out[k].text) && [k - 1, k + 1].some(j => out[j] && /\S {3,}\S/.test(out[j].text));
  let s = '', pre = false;
  out.forEach((p, k) => {
    const f = fixed(k) || pre && !!p.text.trim() === false && k + 1 < out.length && fixed(k + 1); if (f !== pre) { s += f ? '<pre class="fw">' : '</pre>'; pre = f; }
    s += f ? `${p.html.replace(/\r/g, '\n')}\n` : `<p class="fw"${p.left > 1 ? ` style="margin-left:${Math.min(40, p.left - 1) * .5}em"` : ''}>${p.html.replace(/ ?\r/g, ' ')}</p>`;
  });
  return { html: s + (pre ? '</pre>' : ''), words };
}
