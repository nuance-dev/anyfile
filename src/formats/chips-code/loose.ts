/** JSON as people write it: bare names, single quotes, comments, commas left over. Never evaluated. */
export default function loose(s: string): unknown {
  let i = 0; const n = s.length, bad = () => { throw new Error('This file is damaged.'); };
  const gap = () => { for (;;) { while (i < n && /[\s\ufeff]/.test(s[i])) i++; if (s[i] === '/' && s[i + 1] === '/') { while (i < n && s[i] !== '\n') i++; } else if (s[i] === '/' && s[i + 1] === '*') { const e = s.indexOf('*/', i); i = e < 0 ? n : e + 2; } else return; } };
  const value = (deep: number): unknown => {
    gap(); if (deep > 200 || i >= n) bad(); const c = s[i];
    if (c === '{') { i++; const o: Record<string, unknown> = Object.create(null); for (;;) { gap(); if (s[i] === '}') { i++; return o; } const k = s[i] === '"' || s[i] === "'" ? str() : word(); gap(); if (s[i++] !== ':') bad(); o[k] = value(deep + 1); gap(); if (s[i] === ',') i++; else if (s[i] !== '}') bad(); } }
    if (c === '[') { i++; const o: unknown[] = []; for (;;) { gap(); if (s[i] === ']') { i++; return o; } if (s[i] === ',') { i++; continue; } o.push(value(deep + 1)); gap(); if (s[i] === ',') i++; else if (s[i] !== ']') bad(); } }
    if (c === '"' || c === "'") return str(); const w = word(); return w === 'true' ? true : w === 'false' ? false : w === 'null' ? null : Number.isFinite(+w) ? +w : w;
  };
  const word = () => { const b = i; while (i < n && /[\w$.+-]/.test(s[i])) i++; if (i === b) bad(); return s.slice(b, i); };
  const str = () => { const q = s[i++]; let o = ''; while (i < n && s[i] !== q) { if (s[i] === '\\') { i++; const c = s[i++]; o += c === 'n' ? '\n' : c === 't' ? '\t' : c === 'u' ? String.fromCharCode(parseInt(s.slice(i, i += 4), 16)) : c === '\n' ? '' : c; } else o += s[i++]; } i++; return o; };
  return value(0);
}
