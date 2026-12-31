import type { Meta } from '../../core/types.ts';

// NOAA PSL monthly standard format. The .data suffix is shared with unrelated tables and Linux profiles.
export function range(line: string) {
  if (line.length > 1024) return;
  const m = /^([1-9]\d{3})[ \t]+([1-9]\d{3})$/.exec(line.trim());
  if (m && +m[2] >= +m[1] && +m[2] - +m[1] < 1000) return { first: +m[1], last: +m[2] };
}

export function reading(s: string) {
  if (s.length > 32 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/.test(s)) return false;
  // A non-zero mantissa that underflows must not turn into a zero or match a zero marker.
  return Number.isFinite(+s) && (+s !== 0 || !/[1-9]/.test(s.split(/[Ee]/, 1)[0]));
}

export function months(line: string, year: number) {
  if (line.length > 1024) return;
  const fields = line.trim().split(/[ \t]+/);
  if (fields.length === 13 && fields.shift() === String(year) && fields.every(reading)) return fields;
}

export default [{
  id: 'psl-monthly', name: 'Monthly climate index (NOAA PSL)', ext: ['data'], group: 'science',
  sniff: h => {
    if (h[0] !== 239 && h[0] !== 32 && h[0] !== 9 && !(h[0] >= 49 && h[0] <= 57)) return false;
    const [header, a, b] = new TextDecoder().decode(h.subarray(0, 4096)).split(/\r\n?|\n/, 3);
    const years = range(header);
    return !!(years && a && b && months(a, years.first) &&
      (years.first === years.last ? reading(b.trim()) : months(b, years.first + 1)));
  }
}] satisfies Meta[];
