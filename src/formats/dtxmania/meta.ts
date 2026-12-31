import type { Meta } from '../../core/types.ts';

// BMS uses the same numbered channels for piano keys. Require a drum-specific header.
export const drumHeader = /^[ \t]*(?:#D(?:RUM)?LEVEL[ \t:]+\d+(?:\.\d+)?[ \t]*(?:;|$)|;[ \t]*(?:Created by )?DTXCreator\b)/im;

export default [{
  id: 'dtxmania', name: 'DTXMania drum chart', ext: ['dtx'], group: 'game',
  sniff: head => {
    if (!head.includes(35)) return false;
    const s = new TextDecoder().decode(head);
    return drumHeader.test(s) && /^[ \t]*#\d{3}1[1-9a-c][ \t:]+[a-z0-9]{2}/im.test(s);
  },
}] satisfies Meta[];
