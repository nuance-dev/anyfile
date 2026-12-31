import type { Meta } from '../../core/types.ts';

// The last three columns were added in 2022. Leading underscores pad the field names.
const fields = 'site YYMMMDD yyyy.yyyy MJD week d reflon e0(m) east(m) n0(m) north(m) u0(m) up(m) ant(m) sig_e(m) sig_n(m) sig_u(m) corr_en corr_eu corr_nu';
export function columns(line: string) {
  const title = line.trim().replace(/\s+_*/g, ' ');
  return title === fields ? 20 : title === fields + ' latitude(deg) longitude(deg) height(m)' ? 23 : 0;
}

export default [{
  id: 'tenv3', name: 'GNSS station positions (NGL TENV3)', ext: ['tenv3'], group: 'science',
  sniff: h => !!columns(new TextDecoder().decode(h.subarray(0, 512)).split('\n', 1)[0]),
}] satisfies Meta[];
