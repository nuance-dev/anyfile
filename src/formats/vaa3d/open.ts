import type { Open, View } from '../../core/types.ts';

/** Vaa3D raw stacks store X fastest, then Y, Z and finally whole channels. */
const open: Open = (_, { bytes }) => {
  const start = 43;
  if (bytes.length < start || new TextDecoder().decode(bytes.subarray(0, 24)) !== 'raw_image_stack_by_hpeng')
    throw new Error('Not a Vaa3D raw stack.');
  const le = bytes[24] === 0x4c; // L or B
  if (!le && bytes[24] !== 0x42) throw new Error('Unknown Vaa3D byte order.');
  const input = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const size = input.getUint16(25, le);
  if (size !== 1 && size !== 2 && size !== 4) throw new Error('Unknown Vaa3D sample type.');
  const [w, h, d, channels] = [27, 31, 35, 39].map(at => input.getUint32(at, le));
  const voxels = w * h * d, n = voxels * channels;
  if (!n || Math.max(w, h, d) > 16384 || channels > 64 || w * h > 2 ** 24 || n * size > 2 ** 28)
    throw new Error('Invalid or oversized Vaa3D stack.');
  if (bytes.length - start !== n * size) throw new Error('Vaa3D dimensions do not match the pixel data.');

  // The payload starts on an odd byte, so multi-byte samples need unaligned reads.
  const data = size === 1 ? bytes.subarray(start) : size === 2 ? new Uint16Array(n) : new Float32Array(n);
  if (size === 2) for (let i = 0; i < n; i++) data[i] = input.getUint16(start + 2 * i, le);
  if (size === 4) for (let i = 0; i < n; i++) data[i] = input.getFloat32(start + 4 * i, le);

  const channel = (i: number): View => ({ kind: 'volume', w, h, d, data: data.subarray(i * voxels, (i + 1) * voxels) });
  return {
    view: channel(0),
    also: Array.from({ length: channels - 1 }, (_, i) => ({ name: 'Channel ' + (i + 2), view: channel(i + 1) })),
    facts: {
      Dimensions: [w, h, d].join(' × '), Channels: channels, Samples: size === 4 ? 'Float32' : 'Uint' + size * 8,
      'Byte order': le ? 'Little-endian' : 'Big-endian', 'Default view': channels > 1 ? 'Channel 1' : undefined,
    },
  };
};
export default open;
