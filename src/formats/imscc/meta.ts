import type { Meta } from '../../core/types.ts';

export default [{
  id: 'imscc', name: 'IMS Common Cartridge', ext: ['imscc'], group: 'document',
  // SCORM can have the same file name. Check the cartridge namespace in open.
  sniff: h => h[0] === 80 && h[1] === 75 && h[2] === 3 && h[3] === 4 &&
    new TextDecoder('latin1').decode(h).includes('imsmanifest.xml'),
}] satisfies Meta[];
