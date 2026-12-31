import type { Meta } from '../../core/types.ts';

export const columns = ['Activity Id', 'Day', 'Hour', 'Students Sets', 'Subject', 'Teachers', 'Activity Tags', 'Room', 'Comments'];

// The timetable export and the activities input have different headers.
const headers = new Map<string, string>();
for (const d of [',', ';', '\t']) {
  headers.set(columns.join(d), d);
  headers.set(columns.map(c => '"' + c + '"').join(d), d);
}
export const separator = (s: string) => headers.get(s.slice(0, 160).split(/[\r\n]/, 1)[0]);

// Match both the signature and the first record so this beats plain CSV even without an extension.
export default [
  { id: 'fet-timetable', name: 'FET course timetable', ext: ['csv'], group: 'table',
    magic: [...headers.keys()].flatMap(h => [{ is: "'" + h }, { is: "'\xef\xbb\xbf" + h }]),
    sniff: h => (h[0] === 34 || h[0] === 65 || h[0] === 0xef) && !!separator(new TextDecoder().decode(h.subarray(0, 164))) },
] satisfies Meta[];
