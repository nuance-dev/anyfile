// IPTC IIM 4.2, chapters 4–6. Only the envelope and application record are needed for the photo card.
import { Reader } from '../../core/bytes.ts';
import { source } from '../../core/far.ts';
import type { Bitmap, Bytes, Open } from '../../core/types.ts';

const fields = new Map<number, string>([
  [120, 'Caption'], [80, 'Byline'], [85, 'Byline title'], [110, 'Credit'], [115, 'Source'],
  [55, 'Created'], [60, 'Time'], [92, 'Location'], [90, 'City'], [95, 'Province or state'],
  [101, 'Country'], [100, 'Country code'], [25, 'Keywords'], [116, 'Copyright'], [122, 'Writer'],
  [5, 'Object name'], [105, 'Headline'], [15, 'Category'], [20, 'Supplemental categories'],
  [40, 'Instructions'], [103, 'Transmission reference'], [7, 'Edit status'], [118, 'Contact'],
]);

function fieldLength(r: Reader) {
  const n = r.u16();
  if (n < 0x8000) return n;
  const width = n & 0x7fff;
  if (!width || width > 4) throw new Error('Bad IPTC length descriptor');
  let size = 0;
  for (let i = 0; i < width; i++) size = size * 256 + r.u8();
  return size;
}

// A frame with tables but no scan can otherwise decode as a flat grey bitmap.
function hasScan(data: Bytes) {
  const r = new Reader(data, false);
  if (r.u16() !== 0xffd8 || data.at(-2) !== 255 || data.at(-1) !== 217) return false;
  let frame = false;
  while (r.left > 4) {
    if (r.u8() !== 255) return false;
    let marker = r.u8();
    while (marker === 255) marker = r.u8();
    const segment = r.bytes(r.u16() - 2);
    if (marker >= 0xc0 && marker <= 0xc2) {
      if (frame || segment.length < 6 || ![1, 3, 4].includes(segment[5])) return false;
      frame = true;
    }
    if (marker === 0xda) return frame && segment.length >= 6 && r.left > 2;
  }
  return false;
}

async function thumbnail(data: Bytes): Promise<Bitmap> {
  if (data.length > 256000 || !hasScan(data)) throw new Error('Bad IPTC preview');
  const jpeg = (await import('jpeg-js')).default;
  const pic = jpeg.decode(data, { useTArray: true, tolerantDecoding: false, maxMemoryUsageInMB: 32, maxResolutionInMP: 1 });
  if (!pic.width || !pic.height) throw new Error('Empty preview');
  return { w: pic.width, h: pic.height, rgba: pic.data };
}

const open: Open = async (_, input) => {
  const file = source(input), r = new Reader(file.get(0, Math.min(file.size, 1 << 20)), false);
  const values = new Map<number, string[]>(), facts: Record<string, string | number> = {};
  let count = 0, omitted = 0, textBytes = 0, inApplication = false, charset = '';
  let format: number | undefined, preview: Bytes | undefined;
  const utf8 = new TextDecoder('utf-8', { fatal: true }), latin = new TextDecoder('windows-1252');
  while (r.pos < file.size) {
    if (++count > 4096 || r.u8() !== 0x1c) throw new Error('Bad IPTC record');
    const record = r.u8(), tag = r.u8(), size = fieldLength(r);
    if (size > file.size - r.pos || record < 1 || record > 9) throw new Error('Invalid IPTC data set');
    if (record > 2) { facts.Shown = 'Photo record only, without later records'; break; }
    const data = r.bytes(size);
    if (record === 1 && inApplication) throw new Error('Unexpected second envelope');
    inApplication = record === 2;
    if (tag === 0) {
      if (size !== 2 || data[0] || !data[1] || data[1] > 4) throw new Error('Unknown IPTC version');
      const key = record === 1 ? 'Model version' : 'Record version';
      if (facts[key]) throw new Error('Repeated IPTC version');
      facts[key] = data[1];
      continue;
    }
    if (record === 1) {
      if (tag === 90) {
        if (size > 32) throw new Error('Bad IPTC character set');
        charset = latin.decode(data);
      }
      continue;
    }
    if (tag === 200 || tag === 201) {
      if (size !== 2) throw new Error('Invalid IPTC preview identifier');
      if (tag === 200) {
        if (format !== undefined) throw new Error('Repeated preview format');
        format = data[0] * 256 + data[1];
      }
      continue;
    }
    if (tag === 202) {
      if (preview) throw new Error('Multiple IPTC previews');
      preview = data;
      continue;
    }
    if (!fields.has(tag) || size > 4096 || textBytes + size > 65536) { omitted++; continue; }
    textBytes += size;
    let text: string;
    try {
      if (charset && charset !== '\x1b%G' && data.some(c => c >= 128)) { omitted++; continue; }
      text = (charset ? utf8 : latin).decode(data).replaceAll('\0', '').trim();
    } catch { omitted++; continue; }
    if (!text) continue;
    if (!charset && data.some(c => c >= 128)) facts.Encoding = 'Windows-1252 assumed';
    if (tag === 55) text = text.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
    if (tag === 60) text = text.replace(/^(\d\d)(\d\d)(\d\d)([+-]\d\d)(\d\d)$/, '$1:$2:$3 $4:$5');
    const list = values.get(tag) ?? [];
    list.push(text);
    values.set(tag, list);
  }

  let image: Bitmap | undefined;
  if (preview) {
    if (format !== 11) facts.Preview = 'Missing or unsupported preview format';
    else try {
      image = await thumbnail(preview);
      facts.Preview = `JPEG · ${image.w} × ${image.h}`;
    } catch { facts.Preview = 'Damaged or oversized JPEG omitted'; }
  }
  if (!image && !values.size) throw new Error('No IPTC photo content');
  if (omitted) facts['Application fields omitted'] = omitted;
  const heading = values.has(105) ? 105 : 5, title = values.get(heading)?.[0] ?? 'IPTC photo record';
  const lines: [string, string][] = [];
  for (const [id, label] of fields) {
    const parts = values.get(id)?.slice(id === heading ? 1 : 0);
    if (parts?.length) lines.push([label, parts.join(id === 25 ? ' · ' : '\n')]);
  }
  return { view: { kind: 'cards', cards: [{ title, image, lines }] }, facts,
    also: image ? [{ name: 'Preview', view: { kind: 'image', ...image } }] : [] };
};
export default open;
