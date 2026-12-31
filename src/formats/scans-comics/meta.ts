import { ascii } from '../../core/bytes.ts';
import type { Bytes, Meta } from '../../core/types.ts';
import { packing } from './unpack.ts';
/** The box decides which comic it is, not the name: many a .cbz is a RAR inside. */
const box = (k: string) => (h: Bytes, n: string) => /\.cb[z7rta]$/i.test(n) && packing(h) === k;
const dj = '41 54 26 54 46 4F 52 4D ?? ?? ?? ??';
export default [
  { id: 'djvu', name: 'DjVu document', ext: ['djvu', 'djv'], group: 'document', magic: [{ is: `${dj} 44 4A 56` }] },
  { id: 'iw44', name: 'DjVu picture', ext: ['iw44', 'iw4', 'pm44', 'bm44', 'c44', 'djvu', 'djv'], group: 'image', magic: [{ is: `${dj} 50 4D 34 34` }, { is: `${dj} 42 4D 34 34` }] },
  { id: 'cbz', name: 'Comic book', ext: ['cbz'], group: 'book', sniff: box('zip') },
  { id: 'cbr', name: 'Comic book (RAR)', ext: ['cbr'], group: 'book', sniff: box('rar') },
  { id: 'cb7', name: 'Comic book (7z)', ext: ['cb7'], group: 'book', sniff: box('7z') },
  { id: 'cbt', name: 'Comic book (TAR)', ext: ['cbt'], group: 'book', sniff: box('tar') },
  { id: 'cba', name: 'Comic book (ACE)', ext: ['cba'], group: 'book', sniff: box('ace') },
  { id: 'cbc', name: 'Comic book collection', ext: ['cbc'], group: 'book', sniff: (h, n) => /\.cbc$/i.test(n) && !!packing(h) },
  { id: 'acbf', name: 'Advanced Comic Book', ext: ['acbf'], group: 'book', sniff: (h, n) => /<(\w+:)?ACBF[\s>]/.test(ascii(h, 0, 4096)) || (/\.acbf$/i.test(n) && !!packing(h)) },
  { id: 'max', name: 'PaperPort scan', ext: ['max'], group: 'document', magic: [{ is: '56 69 47 ?? ?? 1A' }] },
] satisfies Meta[];
