import type { Meta } from '../../core/types.ts';
export default [
  { id: 'png', name: 'PNG image', ext: ['png', 'apng'], group: 'image', magic: [{ is: '89 50 4E 47 0D 0A 1A 0A' }] },
  { id: 'jpeg', name: 'JPEG image', ext: ['jpg', 'jpeg', 'jpe', 'jfif', 'pjpeg'], group: 'image', magic: [{ is: 'FF D8 FF' }] },
  { id: 'webp', name: 'WebP image', ext: ['webp'], group: 'image', magic: [{ is: '52 49 46 46 ?? ?? ?? ?? 57 45 42 50' }] },
  { id: 'avif', name: 'AVIF image', ext: ['avif'], group: 'image', magic: [{ at: 4, is: "'ftypavif" }, { at: 4, is: "'ftypavis" }] },
] satisfies Meta[];
