import type { Meta } from '../../core/types.ts';
type H = Uint8Array<ArrayBufferLike>;
/** The same bytes are asked for by many types here: read them once. */
const memo = <A extends number[]>(f: (h: H, ...a: A) => string) => { let last: H | null = null, said: Record<string, string> = {}; return (h: H, ...a: A) => { if (h !== last) { last = h; said = {}; } return said[a.join()] ??= f(h, ...a); }; };
const text = memo((h: H, at: number, n: number) => { let s = ''; for (let i = at; i < Math.min(at + n, h.length); i++) s += String.fromCharCode(h[i]); return s; });
/** The first thing in the package is its own name, stored plainly. */
const mime = (h: H) => { if (h[0] !== 0x50 || h[1] !== 0x4b || h[2] !== 3) return null; const at = 30 + (h[28] | h[29] << 8), s = text(h, at, 90); return /^mimetype/.test(s) ? /^application\/vnd\.((?:oasis|sun)\.[a-z.-]+)/.exec(s.slice(8))?.[1] ?? '' : ''; };
const FLAT = /<office:document[\s>]/, KIND = /office:mimetype\s*=\s*["']application\/vnd\.oasis\.opendocument\.([a-z-]+)/;
const of = (id: string, name: string, ext: string[], group: Meta['group'], kind: string): Meta => ({ id, name, ext, group, sniff: (h, n) => { const m = mime(h); return m === null ? false : m ? m === kind || m === `${kind}-template` && id === 'odc' : ext.some(e => n.toLowerCase().endsWith('.' + e)); } });
const flat = (id: string, name: string, ext: string, group: Meta['group'], kind: string): Meta => ({ id, name, ext: [ext], group, sniff: (h, n) => { const s = text(h, 0, 16384); if (!FLAT.test(s)) return false; const k = KIND.exec(s)?.[1].replace(/-template$/, ''); return k ? k === kind : n.toLowerCase().endsWith('.' + ext); } });
const O = 'oasis.opendocument.', S = 'sun.xml.';
export default [
  of('odt', 'OpenDocument text', ['odt'], 'document', O + 'text'), of('ott', 'OpenDocument text template', ['ott'], 'document', O + 'text-template'), of('odm', 'OpenDocument master document', ['odm', 'otm'], 'document', O + 'text-master'), of('oth', 'OpenDocument web page template', ['oth'], 'document', O + 'text-web'),
  of('ods', 'OpenDocument spreadsheet', ['ods'], 'table', O + 'spreadsheet'), of('ots', 'OpenDocument spreadsheet template', ['ots'], 'table', O + 'spreadsheet-template'),
  of('odp', 'OpenDocument presentation', ['odp'], 'document', O + 'presentation'), of('otp', 'OpenDocument presentation template', ['otp'], 'document', O + 'presentation-template'),
  of('odg', 'OpenDocument drawing', ['odg'], 'vector', O + 'graphics'), of('otg', 'OpenDocument drawing template', ['otg'], 'vector', O + 'graphics-template'),
  of('odf', 'OpenDocument formula', ['odf'], 'document', O + 'formula'), of('odc', 'OpenDocument chart', ['odc', 'otc'], 'document', O + 'chart'), { ...of('odb', 'OpenDocument database', ['odb'], 'data', O + 'base'), sniff: (h, n) => { const m = mime(h); return m === O + 'base' || m === O + 'database' || m === '' && /\.odb$/i.test(n); } },
  flat('fodt', 'Flat OpenDocument text', 'fodt', 'document', 'text'), flat('fods', 'Flat OpenDocument spreadsheet', 'fods', 'table', 'spreadsheet'), flat('fodp', 'Flat OpenDocument presentation', 'fodp', 'document', 'presentation'), flat('fodg', 'Flat OpenDocument drawing', 'fodg', 'vector', 'graphics'),
  of('sxw', 'StarOffice Writer document', ['sxw'], 'document', S + 'writer'), of('stw', 'StarOffice Writer template', ['stw'], 'document', S + 'writer.template'), of('writer-global', 'StarOffice master document', ['sxg'], 'document', S + 'writer.global'),
  of('sxc', 'StarOffice Calc spreadsheet', ['sxc'], 'table', S + 'calc'), of('stc', 'StarOffice Calc template', ['stc'], 'table', S + 'calc.template'),
  of('sxi', 'StarOffice Impress presentation', ['sxi'], 'document', S + 'impress'), of('sti', 'StarOffice Impress template', ['sti'], 'document', S + 'impress.template'),
  of('sxd', 'StarOffice Draw drawing', ['sxd'], 'vector', S + 'draw'), of('std', 'StarOffice Draw template', ['std'], 'vector', S + 'draw.template'),
  of('sxm', 'StarOffice Math formula', ['sxm'], 'document', S + 'math'), of('sxs', 'StarOffice chart', ['sxs'], 'document', S + 'chart'),
] satisfies Meta[];
