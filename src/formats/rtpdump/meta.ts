import type { Meta } from '../../core/types.ts';

export default [
  { id: 'rtpdump', name: 'RTP packet recording', ext: ['rtpdump', 'rtp'], group: 'system', magic: [{ is: "'#!rtpplay1.0 " }] },
] satisfies Meta[];
