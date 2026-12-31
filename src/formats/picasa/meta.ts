import type { Meta } from '../../core/types.ts';

export const photo = /^\[([^\[\]\r\n]{1,255}\.(?:jpe?g|png|gif|bmp|tiff?|webp|psd|dng|cr[2w]|nef|arw|orf|raf|rw2|pef))\]$/i;

// A section named after a picture is not enough to distinguish a sidecar from ordinary INI.
export default [{
  id: 'picasa', name: 'Picasa photo edits', ext: ['ini'], group: 'image',
  sniff: h => {
    if (!h.includes(91) || !h.includes(61)) return false; // [ and =
    const encoding = h[0] === 255 && h[1] === 254 ? 'utf-16le' : h[0] === 254 && h[1] === 255 ? 'utf-16be' : 'utf-8';
    const s = new TextDecoder(encoding).decode(h);
    if (!/^\s*[\[;#]/.test(s) || !/^(?:filters|crop)=/im.test(s)) return false;
    let image = false;
    for (const row of s.split(/[\r\n]+/)) {
      const line = row.trim();
      if (line.startsWith('[')) image = photo.test(line);
      if (!image) continue;
      if (/^crop=rect64\([\da-f]{1,16}\)$/i.test(line)) return true;
      if (/^filters=/i.test(line) && /(?:^|;)(?:crop64|finetune2|unsharp2|ansel|glow2|sat|enhance|autolight|autocolor|bw|warm|grain2|sepia|redeye)=1(?:[,;]|$)/i.test(line.slice(8))) return true;
    }
    return false;
  },
}] satisfies Meta[];
