import type { Bytes, Meta } from '../../core/types.ts';

const columns = 'Date,From,To,Flight_Number,Airline,Distance,Duration,Seat,Seat_Type,Class,Reason,Plane,Registration,Trip,Note,From_OID,To_OID,Airline_OID,Plane_OID'.toLowerCase().split(',');

// Early exports put a UTF-16 marker before UTF-8 data.
export const data = (b: Bytes) => b[0] === 0xfe && b[1] === 0xff ? b.subarray(2) : b;

export function signature(head: Bytes) {
  const line = new TextDecoder().decode(data(head).subarray(0, 512)).split(/\r?\n/, 1)[0];
  const fields = line.toLowerCase().split(',');
  return (fields.length === 15 || fields.length === 19) &&
    fields.every((s, i) => s === columns[i] || s === '"' + columns[i] + '"');
}

export default [
  { id: 'openflights', name: 'OpenFlights flight log', group: 'table', ext: ['csv'], sniff: signature },
] satisfies Meta[];
