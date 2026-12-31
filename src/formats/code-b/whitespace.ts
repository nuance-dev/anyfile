/** Spaces, tabs and line ends made visible, one source line a line. */
export const visible = (t: string) => t.replace(/ /g, '·').replace(/\t/g, '→').replace(/\r?\n/g, '¬\n');
// Commands by their marks: S space, T tab, L line end. n takes a number, l a label.
const OPS: [string, string, string?][] = [['SS', 'push', 'n'], ['STS', 'copy', 'n'], ['STL', 'slide', 'n'], ['SLS', 'dup'], ['SLT', 'swap'], ['SLL', 'drop'], ['TSSS', 'add'], ['TSST', 'sub'], ['TSSL', 'mul'], ['TSTS', 'div'], ['TSTT', 'mod'], ['TTS', 'store'], ['TTT', 'load'], ['TLSS', 'print char'], ['TLST', 'print number'], ['TLTS', 'read char'], ['TLTT', 'read number'], ['LSS', 'label', 'l'], ['LST', 'call', 'l'], ['LSL', 'jump', 'l'], ['LTS', 'jump if zero', 'l'], ['LTT', 'jump if negative', 'l'], ['LTL', 'return'], ['LLL', 'end']];
/** What the program does, one command a line. */
export function listing(t: string) {
  const s = t.replace(/[^ \t\n]/g, '').replace(/ /g, 'S').replace(/\t/g, 'T').replace(/\n/g, 'L'), out: string[] = []; let i = 0;
  while (i < s.length) {
    const op = OPS.find(([k]) => s.startsWith(k, i)); if (!op) { if (/^L*$/.test(s.slice(i))) break; out.push('; the rest is not a command'); break; } i += op[0].length; let line = op[1];
    if (op[2]) { const e = s.indexOf('L', i), a = s.slice(i, e < 0 ? s.length : e); i = e < 0 ? s.length : e + 1; if (op[2] === 'l') line = op[1] === 'label' ? `\nlabel_${parseInt('0' + a.replace(/S/g, '0').replace(/T/g, '1'), 2)}:` : `${line} label_${parseInt('0' + a.replace(/S/g, '0').replace(/T/g, '1'), 2)}`; else { const x = BigInt('0b0' + a.slice(1).replace(/S/g, '0').replace(/T/g, '1')); line += ` ${a[0] === 'T' ? '-' : ''}${x}`; if (op[1] === 'push' && x > 32n && x < 127n) line = line.padEnd(12) + `; ${String.fromCharCode(Number(x))}`; } }
    out.push(line);
  }
  return out.join('\n') + '\n';
}
