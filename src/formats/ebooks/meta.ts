import type { Bytes, Meta } from '../../core/types.ts';
const has = (h: Bytes, at: number, s: string) => { for (let i = 0; i < s.length; i++) if (h[at + i] !== s.charCodeAt(i)) return false; return true; };
/** The same bytes are asked for by many types here: read them once. */
const memo = <A extends number[]>(f: (h: Bytes, ...a: A) => string) => { let last: Bytes | null = null, said: Record<string, string> = {}; return (h: Bytes, ...a: A) => { if (h !== last) { last = h; said = {}; } return said[a.join()] ??= f(h, ...a); }; };
const zip = (h: Bytes) => has(h, 0, 'PK\x03\x04'), text = memo((h: Bytes, n = 6000) => String.fromCharCode(...h.subarray(0, n)));
// The first file in the archive says what it is; older tools forgot, so the name may help.
const ocf = (h: Bytes, name: string, mime: string, ext: RegExp) => zip(h) && (has(h, 30, `mimetype${mime}`) || (ext.test(name) && !has(h, 30, 'mimetypeapplication/')) || (ext.test(name) && text(h, 400).includes(mime)));
const kindle = (h: Bytes) => { if (!has(h, 60, 'BOOKMOBI')) return 0; const v = new DataView(h.buffer, h.byteOffset, h.byteLength), at = v.getUint32(78); return at + 40 <= h.length ? v.getUint32(at + 36) || 1 : 1; };
export default [
  { id: 'epub', name: 'EPUB book', ext: ['epub'], group: 'book', sniff: (h, n) => ocf(h, n, 'application/epub+zip', /\.epub$/i) },
  { id: 'kepub', name: 'Kobo book', ext: ['kepub.epub', 'kepub'], group: 'book', sniff: (h, n) => zip(h) && /\.kepub(\.epub)?$/i.test(n) },
  { id: 'ibooks', name: 'iBooks Author book', ext: ['ibooks'], group: 'book', sniff: (h, n) => ocf(h, n, 'application/x-ibooks+zip', /\.ibooks$/i) },
  { id: 'mobi', name: 'Mobipocket book', ext: ['mobi', 'prc', 'azw'], group: 'book', sniff: h => { const v = kindle(h); return v > 0 && v < 8; } },
  { id: 'azw3', name: 'Kindle book', ext: ['azw3', 'kf8', 'azw'], group: 'book', sniff: h => kindle(h) >= 8 },
  { id: 'fb2', name: 'FictionBook', ext: ['fb2'], group: 'book', sniff: h => text(h, 3000).includes('<FictionBook') },
  { id: 'fbz', name: 'FictionBook, zipped', ext: ['fbz', 'fb2.zip'], group: 'book', sniff: h => zip(h) && /\.fb2$/i.test(String.fromCharCode(...h.subarray(30, 30 + Math.min(300, h[26] | h[27] << 8)))) },
  { id: 'lrf', name: 'Sony Reader book', ext: ['lrf'], group: 'book', magic: [{ is: '4C 00 52 00 46 00 00 00' }] },
  { id: 'rocket', name: 'Rocket eBook', ext: ['rb'], group: 'book', magic: [{ is: 'B0 0C B0 0C' }] },
  { id: 'palmdoc', name: 'Palm document', ext: ['pdb', 'prc'], group: 'book', magic: [{ at: 60, is: "'TEXtREAd" }, { at: 60, is: "'TEXtTlDc" }] },
  { id: 'ereader', name: 'eReader book', ext: ['pdb'], group: 'book', magic: [{ at: 60, is: "'PNRdPPrs" }] },
  { id: 'plucker', name: 'Plucker book', ext: ['pdb'], group: 'book', magic: [{ at: 60, is: "'DataPlkr" }] },
  { id: 'ztxt', name: 'Weasel Reader book', ext: ['pdb'], group: 'book', magic: [{ at: 60, is: "'zTXTGPlm" }] },
  { id: 'tcr', name: 'Psion book', ext: ['tcr'], group: 'book', magic: [{ is: "'!!8-Bit!!" }] },
  { id: 'pml', name: 'Palm Markup book', ext: ['pml'], group: 'book', sniff: h => !h.subarray(0, 400).includes(0) && !/^\s*[[{<]|^PK/.test(text(h).slice(0, 40)) && !/^#!|\\\\|\\\./.test(text(h)) && (text(h).match(/^[ \t]*\\(?:[xpcqrB](?![a-z])|X[0-4]|C[0-4]="|[mTwQ]="|Fn=")/gm)?.length ?? 0) > 2 },
  { id: 'pmlz', name: 'Palm Markup book, zipped', ext: ['pmlz'], group: 'book', sniff: (h, n) => zip(h) && /\.pmlz$/i.test(n) },
  { id: 'htmlz', name: 'HTML book, zipped', ext: ['htmlz'], group: 'book', sniff: (h, n) => zip(h) && /\.htmlz$/i.test(n) },
  { id: 'opf', name: 'Book record', ext: ['opf'], group: 'book', sniff: h => /<(\w+:)?package\b[^>]*(idpf\.org\/2007\/opf|openebook\.org|unique-identifier)/.test(text(h, 3000)) },
  { id: 'acsm', name: 'Adobe book ticket', ext: ['acsm'], group: 'book', sniff: h => text(h, 2000).includes('<fulfillmentToken') },
] satisfies Meta[];
