import type { Pb } from './iwa.ts';

export const EPOCH = Date.UTC(2001, 0, 1);
const pad = (n: number, w = 2) => String(Math.floor(Math.abs(n))).padStart(w, '0');
const names = new Map<string, Intl.DateTimeFormat>();
const part = (d: Date, loc: string, o: Intl.DateTimeFormatOptions, pick: string) => { const k = loc + JSON.stringify(o); let f = names.get(k); if (!f) { try { f = new Intl.DateTimeFormat(loc.replace(/_/g, '-').split('@')[0], { ...o, timeZone: 'UTC' }); } catch { f = new Intl.DateTimeFormat('en', { ...o, timeZone: 'UTC' }); } names.set(k, f); } return f.formatToParts(d).find(p => p.type === pick)?.value ?? ''; };
/** Which week a day falls in, counted from the start of its year or month: weeks start on Sunday in the Americas, elsewhere on Monday and the first one needs four days. */
const week = (d: Date, loc: string, nth: number) => { const us = /[_-](US|CA|MX|BR|JP|KR|IN|IL|PH|TW|HK)\b/.test(loc) || loc === 'en', w = (d.getUTCDay() + (us ? 0 : 6)) % 7, first = ((w - (nth - 1)) % 7 + 7) % 7; return Math.floor((nth - 1 + first) / 7) + (us || first <= 3 ? 1 : 0); };
/** A date by a pattern such as "d MMM yyyy h:mm a". */
export function date(secs: number, pattern: string, loc: string): string {
  const d = new Date(EPOCH + secs * 1000); if (isNaN(+d)) return ''; const h = d.getUTCHours(), day = Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5) + 1;
  return pattern.replace(/'((?:[^']|'')*)'|([A-Za-z])\2*/g, (m, lit: string | undefined) => {
    if (lit !== undefined) return lit === '' ? "'" : lit.replace(/''/g, "'"); const n = m.length, two = (v: number) => n >= 2 ? pad(v, n) : String(v);
    switch (m[0]) {
      case 'y': case 'Y': case 'u': return n === 2 ? pad(d.getUTCFullYear() % 100) : pad(d.getUTCFullYear(), n); case 'M': case 'L': return n > 2 ? part(d, loc, { month: n === 3 ? 'short' : n === 5 ? 'narrow' : 'long', day: 'numeric' }, 'month') : two(d.getUTCMonth() + 1);
      case 'd': return two(d.getUTCDate()); case 'D': return two(day); case 'E': case 'e': case 'c': return part(d, loc, { weekday: n === 4 ? 'long' : n === 5 ? 'narrow' : 'short' }, 'weekday'); case 'a': return part(d, loc, { hour: 'numeric', hour12: true }, 'dayPeriod') || (h < 12 ? 'AM' : 'PM'); case 'H': return two(h); case 'k': return two(h || 24); case 'h': return two(h % 12 || 12); case 'K': return two(h % 12);
      case 'm': return two(d.getUTCMinutes()); case 's': return two(d.getUTCSeconds()); case 'S': return pad(d.getUTCMilliseconds(), 3).slice(0, n).padEnd(n, '0'); case 'G': return d.getUTCFullYear() > 0 ? 'AD' : 'BC'; case 'Q': case 'q': return n > 2 ? `Q${Math.floor(d.getUTCMonth() / 3) + 1}` : two(Math.floor(d.getUTCMonth() / 3) + 1); case 'w': return two(week(d, loc, day) || week(new Date(+d - day * 864e5), loc, 365)); case 'W': return String(week(d, loc, d.getUTCDate())); case 'F': return String(Math.ceil(d.getUTCDate() / 7)); case 'z': case 'Z': return ''; default: return m;
    }
  }).trim();
}
export const plainDate = (secs: number, loc: string) => date(secs, secs % 86400 ? 'd MMM y HH:mm' : 'd MMM y', loc);

const UNITS: [bit: number, secs: number, short: string, long: string][] = [[1, 604800, 'w', 'week'], [2, 86400, 'd', 'day'], [4, 3600, 'h', 'hour'], [8, 60, 'm', 'minute'], [16, 1, 's', 'second'], [32, .001, 'ms', 'millisecond']];
export function duration(secs: number, style = 1, big = 0, small = 0, auto = true): string {
  const neg = secs < 0; let v = Math.abs(secs); let a = UNITS.findIndex(u => u[0] === big), b = UNITS.findIndex(u => u[0] === small); if (auto || a < 0 || b < a) { a = UNITS.findIndex(u => v >= u[1]); if (a < 0) a = v ? 5 : 4; b = a; let left = v; for (let i = a; i < 6; i++) { const q = Math.floor(left / UNITS[i][1] + 1e-6); left -= q * UNITS[i][1]; if (q) b = i; } if (style === 0) { a = Math.min(a, 3); b = Math.max(b, 4); } }
  const got: string[] = []; for (let i = a; i <= b; i++) { const u = UNITS[i], q = i === b ? Math.round(v / u[1]) : Math.floor(v / u[1] + 1e-9); v -= q * u[1]; if (v < 0) v = 0; got.push(style === 0 ? i === a ? String(q) : pad(q, i === 5 ? 3 : 2) : style === 1 ? `${q}${u[2]}` : `${q} ${u[3]}${q === 1 ? '' : 's'}`); }
  return (neg ? '-' : '') + (style === 0 ? got.reduce((s, x, i) => s + (i ? a + i === 5 ? '.' : ':' : '') + x, '') : got.join(' '));
}

const SIGN: Record<string, string> = { USD: '$', EUR: '€', GBP: '£', JPY: '¥', CNY: 'CN¥', INR: '₹', KRW: '₩', BRL: 'R$', CAD: 'CA$', AUD: 'A$', NZD: 'NZ$', MXN: 'MX$', HKD: 'HK$', ILS: '₪', VND: '₫', TWD: 'NT$', PHP: '₱' };
const group = (s: string) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const fixed = (v: number, places: number, sep: boolean) => { let s = places >= 0 && places <= 30 ? Math.abs(v).toFixed(places) : general(Math.abs(v)); if (/e/.test(s)) return s; if (sep) { const [i, f] = s.split('.'); s = group(i) + (f ? '.' + f : ''); } return s; };
/** As many digits as the number needs, without the noise of binary. */
export const general = (v: number) => { const s = String(+v.toPrecision(12)); return s; };
const signed = (v: number, s: string, style: number) => v < 0 && /[1-9]/.test(s) ? style === 2 || style === 3 ? `(${s})` : style === 1 ? s : `-${s}` : s;

/** A number by a pattern such as "#,##0.00 kg". */
function pattern(v: number, p: string, f: Pb, bare = false): string {
  p = p.replace(/¤/g, `'${SIGN[f.s(3) ?? ''] ?? f.s(3) ?? ''}'`);
  const raw = p.replace(/'[^']*'/g, ''), sci = /E\+?0+/.exec(raw); if (sci) return v.toExponential(/\.([#0]*)/.exec(raw)?.[1].length ?? 2).replace(/\.?0*e\+?(-?)(\d+)/, (_, m: string, e: string) => `E${m || '+'}${e.padStart(2, '0')}`); const scale = (f.n(19) ?? 1) * (raw.includes('%') && (f.n(19) ?? 1) === 1 ? 100 : 1), w = scale === 1 ? v : +(v * scale).toPrecision(15), m = /[#0,.]*[#0][#0,.]*/.exec(p.replace(/'[^']*'/g, s => '\u0001'.repeat(s.length))); if (!m) return p.replace(/'([^']*)'/g, '$1'); const [i, d = ''] = m[0].split('.'), min = Math.min((d.match(/0/g) ?? []).length, f.n(30) ?? 99); let s = Math.abs(w).toFixed(Math.min(20, d.length)); if (d.length > min) s = s.replace(new RegExp(`0{1,${d.length - min}}$`), '').replace(/\.$/, '');
  let [a, b] = s.split('.'); const room = (i.match(/0/g) ?? []).length, zeros = f.n(29) ?? room; a = a.padStart(Math.min(room || zeros, zeros), '0'); if (f.b(5) ?? i.includes(',')) a = group(a); const q = (t: string) => t.replace(/'([^']*)'/g, (_, x: string) => x || "'"); return (w < 0 && !bare ? '-' : '') + q(p.slice(0, m.index)) + a + (b ? '.' + b : '') + q(p.slice(m.index + m[0].length));
}
function fraction(v: number, acc: number): string {
  const whole = Math.trunc(v), r = Math.abs(v - whole); let best = [0, 1]; if (r) { const fixedTo = acc > 0 && acc < 1000 ? acc : 0, max = acc === 4294967294 ? 99 : acc === 4294967293 ? 999 : 9; if (fixedTo) best = [Math.round(r * fixedTo), fixedTo]; else { let e = r; for (let d = 1; d <= max; d++) { const n = Math.round(r * d), x = Math.abs(r - n / d); if (x < e - 1e-12) { e = x; best = [n, d]; } } } }
  if (best[0] === best[1]) return String(whole + Math.sign(v)); return best[0] ? `${whole ? whole + ' ' : v < 0 ? '-' : ''}${best[0]}/${best[1]}` : String(whole);
}
/** What a cell shows for a number. custom: finds a format the user made. */
export function number(v: number, f: Pb | undefined, custom?: (f: Pb, v: number) => { f: Pb; bare: boolean } | undefined): string {
  if (!f) return general(v); const t = f.n(1) ?? 256, places = f.n(2) ?? 253, neg = f.n(4) ?? 0, sep = !!f.b(5), many = places >= 253 ? -1 : places;
  switch (t) {
    case 257: { const code = f.s(3) ?? '', sign = SIGN[code] ?? (code ? code + '\u00a0' : ''), body = fixed(v, many < 0 ? 2 : many, sep); if (f.b(6)) return v < 0 ? `${sign}\u2002(${body})` : `${sign}\u2002${v === 0 ? '-' : body}`; return signed(v, sign + body, neg); }
    case 258: { const n = v * 100; return signed(v, fixed(+n.toPrecision(14), many, sep) + '%', neg); }
    case 259: return v.toExponential(many < 0 ? undefined : many).replace(/e\+?/, 'E+').replace('E+-', 'E-'); case 262: return fraction(v, f.n(11) ?? 9); case 263: return v ? '☑' : '☐'; case 267: return '★'.repeat(Math.max(0, Math.min(5, Math.round(v)))) + '☆'.repeat(5 - Math.max(0, Math.min(5, Math.round(v))));
    case 269: { const b = f.n(8) ?? 10; if (b < 2 || b > 36) return general(v); return (v < 0 ? '-' : '') + Math.abs(Math.round(v)).toString(b).toUpperCase().padStart(f.n(9) ?? 0, '0'); } case 260: return general(v); case 268: return duration(v, f.n(7), f.n(15), f.n(16), f.b(40) ?? true);
    case 270: case 274: { const { f: c, bare } = custom?.(f, v) ?? { f, bare: false }, own = c.s(18)?.replace(/\ue420/g, () => `'${fraction(bare ? Math.abs(v) : v, c.n(11) ?? 9)}'`); return own ? pattern(v, own, c, bare) : general(v); } default: return signed(v, fixed(v, many, sep), neg);
  }
}
