import type { Bytes, Meta } from '../../core/types.ts';
const text = (b: Bytes) => new TextDecoder('latin1').decode(b);
/** Looks at the start of a ZIP, where the names of its first files can be seen. */
const inside = (re: RegExp) => (b: Bytes) => b[0] === 0x50 && b[1] === 0x4b && re.test(text(b));
export default [
  { id: 'procreate', name: 'Procreate artwork', ext: ['procreate'], group: 'image', sniff: inside(/Document\.archivePK|Document\.archive[^\n]{0,40}bplist|PK\x03\x04.{26}[0-9A-F-]{36}\/\d+~\d+\.(chunk|lz4)/s) },
  { id: 'procreate-swatches', name: 'Procreate palette', ext: ['swatches'], group: 'design', sniff: inside(/^PK\x03\x04.{26}Swatches\.json/s) },
  { id: 'procreate-brush', name: 'Procreate brush', ext: ['brush'], group: 'design', sniff: inside(/PK\x03\x04.{26}Brush\.archive/s) },
  { id: 'procreate-brushset', name: 'Procreate brush set', ext: ['brushset', 'brushlibrary'], group: 'design', sniff: inside(/PK\x03\x04.{26}(brushset\.plist|[0-9A-F-]{36}\/(Brush\.archive|Shape\.png|Grain\.png))/s) },
  { id: 'clip', name: 'Clip Studio Paint artwork', ext: ['clip'], group: 'image', magic: [{ is: "'CSFCHUNK" }] },
  { id: 'sai', name: 'PaintTool SAI artwork', ext: ['sai'], group: 'image' },
  { id: 'sai2', name: 'PaintTool SAI 2 artwork', ext: ['sai2'], group: 'image', magic: [{ is: "'SAI-CANVAS" }] },
  { id: 'mdp', name: 'FireAlpaca or MediBang artwork', ext: ['mdp'], group: 'image', magic: [{ is: '6D 64 69 70 61 63 6B 00' }] },
  { id: 'ipv', name: 'ibisPaint artwork', ext: ['ipv'], group: 'image', magic: [{ is: '01 00 01 00 00 00 00 ?? 41' }] },
  { id: 'painter-rif', name: 'Painter artwork', ext: ['rif', 'riff'], group: 'image', sniff: b => b[0] === 0 && b[1] === 2 && b[2] === 0 && Array.from({ length: 16 }, (_, i) => b[64 + i] === i).every(Boolean) },
  { id: 'concepts', name: 'Concepts drawing', ext: ['concept', 'concepts'], group: 'design', sniff: inside(/PK\x03\x04.{26}(Strokes\.plist|tree\.pack|workspace\.pack)/s) },
  { id: 'artrage', name: 'ArtRage painting', ext: ['ptg'], group: 'image', magic: [{ is: "'Ambient Design Project file" }] },
  { id: 'azpainter', name: 'AzPainter artwork', ext: ['apd'], group: 'image', magic: [{ is: '41 5A 50 44 41 54 41 03' }] },
] satisfies Meta[];

