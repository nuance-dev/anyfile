import type { Meta } from '../../core/types.ts';

export default [{
  id: 'tekisf', name: 'Tektronix oscilloscope waveform', ext: ['isf'], group: 'electronics',
  magic: [{ is: "':WFMPRE:" }, { is: "':WFMOUTPRE:" }, { is: "':WFMP:" }, { is: "':WFMO:" }],
}] satisfies Meta[];
