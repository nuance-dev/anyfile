import type { Meta } from '../../core/types.ts';
/** The same bytes are asked for by many types here: read them once. */
const memo = <A extends number[]>(f: (h: Uint8Array<ArrayBufferLike>, ...a: A) => string) => { let last: Uint8Array<ArrayBufferLike> | null = null, said: Record<string, string> = {}; return (h: Uint8Array<ArrayBufferLike>, ...a: A) => { if (h !== last) { last = h; said = {}; } return said[a.join()] ??= f(h, ...a); }; };
const text = memo((b: Uint8Array<ArrayBufferLike>) => { if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b); let s = ''; for (let i = 0; i < b.length; i += 0x6000) s += String.fromCharCode(...b.subarray(i, i + 0x6000)); return s; });
/** The name of the first element. By hand: a pattern for this takes seconds on a long list of comments. */
const first = memo(b => {
  const s = text(b), n = s.length; let i = s.startsWith('\u00ef\u00bb\u00bf') ? 3 : s[0] === '\ufeff' ? 1 : 0; const past = (t: string, from: number) => { const e = s.indexOf(t, from); return e < 0 ? n : e + t.length; };
  for (;;) { while (i < n && s.charCodeAt(i) <= 32) i++; if (s.startsWith('<?', i)) i = past('?>', i); else if (s.startsWith('<!--', i)) i = past('-->', i + 4); else if (/^<!DOCTYPE/i.test(s.slice(i, i + 9))) { const o = s.indexOf('[', i), e = past('>', i); i = o >= 0 && o < e ? past('>', past(']', o)) : e; } else return /^<([\w:.-]+)/.exec(s.slice(i, i + 200))?.[1] ?? ''; }
}), root = (b: Uint8Array<ArrayBufferLike>) => b[0] < 33 || b[0] === 0x3c || b[0] === 0xef || b[0] === 0xff ? first(b) : '';
const symbol = (s: string) => /id="Notes"/.test(s) && (/id="Guides"/.test(s) || /template-version|Template v\./i.test(s)), json = (b: Uint8Array<ArrayBufferLike>) => { let i = b[0] === 0xef ? 3 : 0; while (b[i] === 32 || b[i] === 10 || b[i] === 13 || b[i] === 9) i++; return b[i] === 0x7b ? text(b) : ''; };
const android = (b: Uint8Array<ArrayBufferLike>, r: RegExp) => r.test(root(b)) && text(b).includes('schemas.android.com/apk/res/android');
export default [
  { id: 'svg', name: 'SVG drawing', ext: ['svg'], group: 'vector', sniff: b => /^(svg:)?svg$/.test(root(b)) && !symbol(text(b)) },
  { id: 'svgz', name: 'Compressed SVG drawing', ext: ['svgz', 'svg.gz'], group: 'vector', sniff: (b, n) => b[0] === 0x1f && b[1] === 0x8b && /\.svg(z|\.gz)$/i.test(n) },
  { id: 'sf-symbol', name: 'SF Symbol template', ext: ['svg'], group: 'vector', sniff: b => root(b) === 'svg' && symbol(text(b)) },
  { id: 'lottie', name: 'Lottie animation', ext: ['json', 'lot'], group: 'vector', sniff: b => { const s = json(b); return !!s && (/"fr"\s*:/.test(s) && /"ip"\s*:/.test(s) && /"op"\s*:/.test(s) && /"(layers|assets)"\s*:/.test(s) || /"(layers|assets)"\s*:\s*\[/.test(s) && /"ks"\s*:\s*\{/.test(s) && /"ty"\s*:\s*"?\w/.test(s)); } },
  { id: 'dotlottie', name: 'dotLottie animation', ext: ['lottie'], group: 'vector', sniff: (b, n) => b[0] === 0x50 && b[1] === 0x4b && (/\.lottie$/i.test(n) || /manifest\.json[\s\S]*(animations|a)\/[^/]+\.json/.test(text(b.subarray(0, 8192)))) },
  { id: 'tgs', name: 'Telegram animated sticker', ext: ['tgs'], group: 'vector', sniff: (b, n) => b[0] === 0x1f && b[1] === 0x8b && /\.tgs$/i.test(n) },
  { id: 'svga', name: 'SVGA animation', ext: ['svga'], group: 'vector', sniff: (b, n) => /\.svga$/i.test(n) && (b[0] === 0x78 || b[0] === 0x50) || b[0] === 0x50 && b[1] === 0x4b && /movie\.(spec|binary)/.test(text(b.subarray(0, 4096))) },
  { id: 'rive', name: 'Rive animation', ext: ['riv'], group: 'vector', magic: [{ is: "'RIVE" }] },
  { id: 'android-vector', name: 'Android vector drawable', ext: ['xml'], group: 'vector', sniff: b => android(b, /^vector$/) },
  { id: 'android-animated', name: 'Android animated vector', ext: ['xml'], group: 'vector', sniff: b => android(b, /^animated-vector$/) },
  { id: 'android-shape', name: 'Android shape drawable', ext: ['xml'], group: 'vector', sniff: b => android(b, /^(shape|layer-list|ripple|inset)$/) },
  { id: 'tinyvg', name: 'TinyVG drawing', ext: ['tvg'], group: 'vector', magic: [{ is: '72 56 01' }] },
  { id: 'tinyvg-text', name: 'TinyVG text', ext: ['tvgt'], group: 'vector', sniff: b => /^\s*\(\s*tvg\s+\d/.test(text(b.subarray(0, 200))) },
  { id: 'iconvg', name: 'IconVG icon', ext: ['ivg', 'iconvg'], group: 'vector', magic: [{ is: '89 49 56 47' }] },
  { id: 'hvif', name: 'Haiku icon', ext: ['hvif'], group: 'vector', magic: [{ is: "'ncif" }] },
  { id: 'flutter-vec', name: 'Flutter compiled vector', ext: ['vec'], group: 'vector', magic: [{ is: '62 2D 88 00 01' }] },
  { id: 'jovial-si', name: 'Jovial compiled vector', ext: ['si'], group: 'vector', magic: [{ is: 'B0 B0 1E 07' }] },
  { id: 'iconjar', name: 'IconJar icon set', ext: ['iconjar', 'iconjar.zip'], group: 'vector', sniff: (b, n) => b[0] === 0x50 && b[1] === 0x4b && (/\.iconjar(\.zip)?$/i.test(n) || /\.iconjar\/(META|icons\/)/.test(text(b.subarray(0, 4096)))) },
  { id: 'iconify', name: 'Iconify icon set', ext: ['json'], group: 'vector', sniff: b => { const s = json(b); return !!s && /"prefix"\s*:/.test(s) && /"icons"\s*:\s*\{/.test(s) && /"body"\s*:\s*"</.test(s); } },
  { id: 'icomoon', name: 'IcoMoon icon set', ext: ['json', 'icomoon.json'], group: 'vector', sniff: b => { const s = json(b); return !!s && /"IcoMoonType"\s*:/.test(s) || !!s && /"paths"\s*:\s*\[\s*"[Mm]/.test(s) && /"(icons|iconSets)"\s*:/.test(s) && /"grid"\s*:/.test(s); } },
] satisfies Meta[];
