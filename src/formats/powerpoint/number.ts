// Numbers as Excel writes them, for the labels of charts.
const DAY = 86400000, MONTHS = 'January February March April May June July August September October November December'.split(' '), DAYS = 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ');
export const dateOf = (serial: number) => new Date(Math.round((serial - (serial < 60 ? 25568 : 25569)) * DAY));
function general(v: number): string { if (!Number.isFinite(v)) return ''; const a = Math.abs(v); if (a && (a >= 1e11 || a < 1e-9)) { const [m, e] = v.toExponential(5).split('e'); return `${+m}E${e[0]}${e.slice(1).padStart(2, '0')}`; } return String(+v.toPrecision(10)); }
const group = (s: string) => s.replace(/\B(?=(\d{3})+$)/g, ',');
export const isDate = (code: string) => /[dyhs]|m{1,5}/i.test(code.replace(/"[^"]*"|\\.|\[[^\]]*\]|general|red|e\+/gi, ''));

export function format(v: number, code: string): string {
  if (!code || /^general$/i.test(code) || code === '@') return general(v); const parts = code.match(/(?:"[^"]*"|\\.|[^;])+/g) ?? [code]; let p = parts[0], n = v; if (v < 0 && parts[1]) { p = parts[1]; n = -v; } else if (v === 0 && parts[2]) p = parts[2];
  p = p.replace(/\[\$([^\]-]*)[^\]]*\]/g, '"$1"').replace(/\[[^\]]*\]/g, ''); if (/^\s*general\s*$/i.test(p)) return general(n); const lit: string[] = []; p = p.replace(/"([^"]*)"|\\(.)|_.|\*./g, (_, a, b) => { lit.push(a ?? b ?? ''); return `\u0001${String.fromCharCode(0xe000 + lit.length - 1)}`; }); const back = (s: string) => s.replace(/\u0001([\ue000-\uf8ff])/g, (_, c: string) => lit[c.charCodeAt(0) - 0xe000]);
  if (isDate(p)) {
    const d = dateOf(n), pm = /am\/pm|a\/p/i.test(p), H = d.getUTCHours(), pad = (x: number, l: number) => l > 1 ? String(x).padStart(2, '0') : String(x); let hour = false;
    return back(p.replace(/am\/pm|a\/p|y+|m+|d+|h+|s+(?:\.0+)?/gi, t => { const c = t[0].toLowerCase(), l = t.length; if (/^a/i.test(t)) return H < 12 ? 'AM' : 'PM'; if (c === 'h') { hour = true; return pad(pm ? H % 12 || 12 : H, l); } if (c === 's') { hour = false; return pad(d.getUTCSeconds(), l); } if (c === 'y') return l > 2 ? String(d.getUTCFullYear()) : pad(d.getUTCFullYear() % 100, 2); if (c === 'd') return l > 3 ? DAYS[d.getUTCDay()] : l === 3 ? DAYS[d.getUTCDay()].slice(0, 3) : pad(d.getUTCDate(), l); if (hour) { hour = false; return pad(d.getUTCMinutes(), l); } const m = MONTHS[d.getUTCMonth()]; return l > 4 ? m[0] : l === 4 ? m : l === 3 ? m.slice(0, 3) : pad(d.getUTCMonth() + 1, l); }));
  }
  const m = /[#0?][#0?,]*(?:\.[#0?]*)?(?:E[+-]0+)?|\.[#0?]+/i.exec(p); if (!m) return back(p); const spec = m[0], pc = (p.match(/%/g) ?? []).length; n *= 100 ** pc; const e = /E[+-](0+)/i.exec(spec); let out: string, neg = n < 0; n = Math.abs(n);
  const [whole, frac = ''] = spec.replace(/E.*/i, '').split('.'), tail = /,+$/.exec(whole)?.[0].length ?? 0, least = (whole.match(/0/g) ?? []).length, min = (/^0*/.exec(frac.replace(/[#?].*/, ''))?.[0].length) ?? 0; n /= 1000 ** tail;
  if (e) { const [a, b] = n.toExponential(frac.length).split('e'); out = `${a}E${b[0]}${b.slice(1).padStart(e[1].length, '0')}`; }
  else { let [i, f = ''] = n.toFixed(Math.min(20, frac.length)).split('.'); while (f.length > min && f.endsWith('0')) f = f.slice(0, -1); if (!+i && !least) i = ''; i = i.padStart(least, '0'); if (/,/.test(whole.replace(/,+$/, ''))) i = group(i); out = f ? `${i}.${f}` : i; if (!/[1-9]/.test(out)) neg = false; }
  return back((neg ? '-' : '') + p.slice(0, m.index) + out + p.slice(m.index + spec.length));
}
