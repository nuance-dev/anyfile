import type { Meta } from '../../core/types.ts';

// Later releases append columns, but the timing fields stay in this order.
export const columns = 'ID;Track;StartTime;Length;PlayRate;Locked;Normalized;StretchMethod;Looped;OnRuler;MediaType;FileName;Stream;StreamStart;StreamLength;FadeTimeIn;FadeTimeOut'.toLowerCase().split(';');

export default [{
  id: 'vegas-edl', name: 'VEGAS Pro edit decision list', ext: ['edl.txt', 'txt'], group: 'video',
  sniff: h => {
    const enc = h[0] === 0xff && h[1] === 0xfe ? 'utf-16le' : h[0] === 0xfe && h[1] === 0xff ? 'utf-16be' : 'utf-8';
    const head = new TextDecoder(enc).decode(h.subarray(0, 1024)).split(/[\r\n]/, 1)[0].replace(/[" \t]/g, '');
    return head.toLowerCase().startsWith(columns.join(';') + ';');
  },
}] satisfies Meta[];
