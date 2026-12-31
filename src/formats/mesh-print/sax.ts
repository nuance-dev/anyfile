/** Walks XML tag by tag without building a tree: printed models hold millions of tags. */
export function sax(s: string, open: (tag: string, a: (k: string) => string | undefined) => void, close?: (tag: string, text: string) => void) {
  const n = s.length, names = new Map<string, string>(); let i = 0, from = 0, to = 0, last = 0;
  const short = (t: string) => { let r = names.get(t); if (r === undefined) names.set(t, r = t.slice(t.indexOf(':') + 1)); return r; };
  // Attributes are cut once per tag, and only turned into text when asked for.
  const ks: number[] = [], ke: number[] = [], vs: number[] = [], ve: number[] = []; let na = -1;
  const cut = () => { na = 0; let p = from; while (p < to) { while (p < to && (s.charCodeAt(p) <= 32 || s.charCodeAt(p) === 47)) p++; const a = p; let q = p; while (p < to) { const c = s.charCodeAt(p); if (c === 61 || c <= 32) break; if (c === 58) q = p + 1; p++; } const e = p; while (p < to && s.charCodeAt(p) <= 32) p++; if (s.charCodeAt(p) !== 61) { if (p === a) p++; continue; } p++; while (p < to && s.charCodeAt(p) <= 32) p++; const z = s.indexOf(s[p], p + 1); if (z < 0 || z > to) return; ks[na] = q; ke[na] = e; vs[na] = p + 1; ve[na++] = z; p = z + 1; } };
  const attr = (k: string) => { if (na < 0) cut(); for (let j = 0; j < na; j++) if (ke[j] - ks[j] === k.length && s.startsWith(k, ks[j])) { const v = s.slice(vs[j], ve[j]); return v.includes('&') ? v.replace(/&(#x?[\da-f]+|\w+);/gi, (m, x: string) => x === 'amp' ? '&' : x === 'lt' ? '<' : x === 'gt' ? '>' : x === 'quot' ? '"' : x === 'apos' ? "'" : x[0] === '#' ? String.fromCodePoint(Math.min(0x10ffff, x[1] === 'x' ? parseInt(x.slice(2), 16) : +x.slice(1)) || 63) : m) : v; } };
  while ((i = s.indexOf('<', i)) >= 0) {
    const c = s.charCodeAt(i + 1);
    if (c === 33) { if (s.startsWith('<!--', i)) { const e = s.indexOf('-->', i + 4); if (e < 0) return; i = e + 3; } else { const e = s.indexOf('>', i); if (e < 0) return; i = e + 1; } continue; }
    if (c === 63) { const e = s.indexOf('?>', i); if (e < 0) return; i = e + 2; continue; }
    if (c === 47) { const e = s.indexOf('>', i); if (e < 0) return; close?.(short(s.slice(i + 2, e).trim()), s.slice(last, i)); last = i = e + 1; continue; }
    let p = i + 1; while (p < n) { const x = s.charCodeAt(p); if (x <= 32 || x === 62 || x === 47) break; p++; } const tag = short(s.slice(i + 1, p)); from = p;
    let e = p; for (;;) { const x = s.charCodeAt(e); if (x !== x) return; if (x === 62) break; if (x === 34 || x === 39) { e = s.indexOf(s[e], e + 1); if (e < 0) return; } e++; }
    to = e; na = -1; open(tag, attr); last = i = e + 1; if (s.charCodeAt(e - 1) === 47) close?.(tag, '');
  }
}
