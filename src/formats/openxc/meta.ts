import type { Bytes, Meta } from '../../core/types.ts';

export const signals = new Map<string, [string, string]>([
  ['vehicle_speed', ['Speed', 'km/h']],
  ['engine_speed', ['Engine speed', 'rpm']],
  ['steering_wheel_angle', ['Steering angle', '°']],
  ['accelerator_pedal_position', ['Accelerator', '%']],
  ['torque_at_transmission', ['Transmission torque', 'N·m']],
  ['odometer', ['Odometer', 'km']],
  ['fuel_level', ['Fuel level', '%']],
  ['fuel_consumed_since_restart', ['Fuel used since restart', 'L']],
]);

// Reject non-finite and extreme exponents before calculating chart scales.
export const reading = (v: unknown): v is number =>
  typeof v === 'number' && (v === 0 || Math.abs(v) >= 1e-12 && Math.abs(v) <= 1e12);
export const timestamp = (v: unknown): v is number => reading(v) && v >= 0 && v < 253402300800;

// Require repeated measurements with vehicle-specific names. A single JSON
// object or a stream of generic GPS coordinates is not a vehicle trace.
export function trace(head: Bytes): boolean {
  const text = new TextDecoder().decode(head.subarray(0, 16384));
  if (!/^\s*\{/.test(text) || !text.includes('"timestamp"')) return false;
  let hits = 0;
  for (const line of text.split('\n', 48)) {
    if (line.length > 4096 || !line.includes('"name"')) continue;
    try {
      const m = JSON.parse(line);
      if (signals.has(m?.name) && timestamp(m.timestamp) && reading(m.value) && ++hits === 2) return true;
    } catch { /* a truncated line cannot count */ }
  }
  return false;
}

// Let the signature claim JSON Lines only when the measurements match. Ordinary .ndjson must keep its line reader.
export default [
  { id: 'openxc', name: 'OpenXC vehicle trace', group: 'data', ext: ['json'], far: 'lines', sniff: trace },
] satisfies Meta[];
