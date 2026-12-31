import type { Meta } from '../../core/types.ts';
/** The same bytes are asked for by many types here: read them once. */
const memo = <A extends number[]>(f: (h: Uint8Array, ...a: A) => string) => { let last: Uint8Array | null = null, said: Record<string, string> = {}; return (h: Uint8Array, ...a: A) => { if (h !== last) { last = h; said = {}; } return said[a.join()] ??= f(h, ...a); }; };
const text = memo((h: Uint8Array) => { let s = ''; for (let i = 0; i < Math.min(h.length, 8192); i++) s += String.fromCharCode(h[i]); return s; });
const dos = (h: Uint8Array) => h[0] === 0xc5 && h[1] === 0xd0 && h[2] === 0xd3 && h[3] === 0xc6;
/** The first PostScript line, wherever a printer driver or a mail program put it. */
const top = (t: string) => t.includes('%PDF-') ? null : /^[\s\x04\0]*(%![^\r\n]*)/.exec(t) ?? /[\r\n\x04\0]\s*(%!PS[^\r\n]*)/.exec(t);
const eps = (l: string) => /^%!PS\S*\s+EPSF/.test(l);
/** Some programs that place a picture drop its first line. */
const bare = (t: string) => /^%%(Title|Creator|BoundingBox)\b/.test(t) && /%%BoundingBox/.test(t);
const ai = (t: string, n: string) => /%%Creator:? *\(?Adobe Illustrator/.test(t) && (/\.ai$/i.test(n) || !/^%!PS\S*\s+EPSF/m.test(t));
export default [
  { id: 'eps', name: 'Encapsulated PostScript', ext: ['eps', 'epsf', 'eps2', 'eps3'], group: 'vector', magic: [{ is: 'C5 D0 D3 C6' }], sniff: (h, n) => { if (dos(h)) return true; const t = text(h), m = top(t); return m ? !/%%BeginPreview/.test(t) && !/\.(mps|epsi)$/i.test(n) && !(ai(t, n) && /\.ai$/i.test(n)) && (eps(m[1]) || (/\.epsf?$/i.test(n) && !ai(t, n))) : bare(t); } },
  { id: 'epsi', name: 'PostScript with preview', ext: ['epsi', 'epi'], group: 'vector', sniff: h => { const t = text(h), m = top(t); return !!m && eps(m[1]) && /%%BeginPreview/.test(t); } },
  { id: 'ps', name: 'PostScript document', ext: ['ps', 'prn'], group: 'document', sniff: (h, n) => { const t = text(h), m = top(t); return !!m && !eps(m[1]) && !/\.(epsf?|epsi|mps|ai)$/i.test(n) && !/FontType1|PS-AdobeFont|Resource-(?!Procset)|PS-TrueTypeFont/i.test(m[1]) && !ai(t, n); } },
  { id: 'ai-ps', name: 'Illustrator drawing', ext: ['ai'], group: 'vector', sniff: (h, n) => { const t = text(h); return !!top(t) && ai(t, n); } },
  { id: 'mps', name: 'MetaPost figure', ext: ['mps'], group: 'vector', sniff: h => { const t = text(h); return !!top(t) && /%%Creator: *MetaPost/.test(t); } },
  { id: 'ps-gz', name: 'Packed PostScript', ext: ['ps.gz', 'eps.gz', 'epsz'], group: 'document', sniff: (h, n) => h[0] === 31 && h[1] === 139 && /\.(ps|eps|epsi)\.gz$|\.eps?z$/i.test(n) },
  { id: 'joboptions', name: 'PDF export settings', ext: ['joboptions'], group: 'config', sniff: (h, n) => /setdistillerparams|\/CompatibilityLevel/.test(text(h)) && /^\s*(%[^\r\n]*[\r\n]\s*)*<</.test(text(h)) || /\.joboptions$/i.test(n) },
] satisfies Meta[];
