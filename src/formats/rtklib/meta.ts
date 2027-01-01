import type { Meta } from '../../core/types.ts';

// .pos is also used by Gmsh and receipt printers. Match RTKLIB's geographic
// field indicator or its earth-centred one, never the baseline or degrees/minutes/seconds layouts.
export const indicator = /^%[ \t]*(GPST|UTC|JST)[ \t,]+(?:latitude\(deg\)[ \t,]+longitude\(deg\)[ \t,]+height\(m\)|(x-ecef)\(m\)[ \t,]+y-ecef\(m\)[ \t,]+z-ecef\(m\))[ \t,]+Q[ \t,]+ns\b/im;

export default [{
  id: 'rtklib-llh', name: 'RTKLIB geographic positions', group: 'map', ext: ['pos', 'llh'],
  sniff: h => (h[0] === 37 || h[0] === 0xef) && indicator.test(new TextDecoder().decode(h)),
}] satisfies Meta[];
