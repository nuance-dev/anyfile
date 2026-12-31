import type { Meta } from '../../core/types.ts';

// Station, YYYYMM, element and 31 fixed-width value/measurement/quality/source groups.
export const record = /^[A-Z]{2}[A-Z0-9]{9}[1-9]\d{3}(?:0[1-9]|1[0-2])[A-Z][A-Z0-9]{3}(?:[ 0-9-]{5}[ A-Z]{2}[ A-Za-z0-9]){31}$/;

export default [{
  id: 'ghcn-daily', name: 'Daily weather observations (GHCN)', ext: ['dly'], group: 'science',
  sniff: h => h.length >= 269 && (h.length === 269 || h[269] === 10 || h[269] === 13) &&
    record.test(new TextDecoder().decode(h.subarray(0, 269))),
}] satisfies Meta[];
