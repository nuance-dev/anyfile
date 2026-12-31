import { Reader } from '../../core/bytes.ts';
import { source } from '../../core/far.ts';
import type { Bytes, Cell, Open } from '../../core/types.ts';
import { bytesOf, numbers, pictures, times, total, type Tensor } from '../ai-models/tensors.ts';

// mshadow::TypeFlag in the order used by NDArray::Save.
const types = ['float32', 'float64', 'float16', 'uint8', 'int32', 'int8', 'int64', 'bool', 'int16', 'uint16', 'uint32', 'uint64', 'bfloat16'];
const V1 = 0xf993fac8, V2 = 0xf993fac9, V3 = 0xf993faca;
const maxRank = 32, maxName = 1024, columns = 8;

function values(type: string, bytes: Bytes, n: number): Cell[] {
  // The picture decoder converts integers to floats. Preserve every digit in the table.
  const r = new Reader(bytes);
  switch (type) {
    case 'int64': return Array.from({ length: n }, (_, i) => String(r.v.getBigInt64(8 * i, true)));
    case 'uint64': return Array.from({ length: n }, (_, i) => String(r.v.getBigUint64(8 * i, true)));
    case 'int32': return Array.from({ length: n }, () => r.i32());
    case 'uint32': return Array.from({ length: n }, () => r.u32());
    case 'bool': return Array.from({ length: n }, () => !!r.u8());
    default: return Array.from(numbers(type, bytes, n)!);
  }
}

const open: Open = (_, input) => {
  const file = source(input), head = new Reader(file.get(0, 24));
  if (head.u64() !== 0x112 || head.u64() !== 0) throw new Error('Not an MXNet NDArray list');
  const count = head.u64();
  if (!count || count > 4096 || file.size > 64 * 2 ** 30) throw new Error('Invalid or oversized MXNet parameter file');

  // Array data follows each header, but the names form a separate vector at the end.
  const tensors: (Tensor & { offset: number; stride: number })[] = [];
  let pos = head.pos;
  for (let i = 0; i < count; i++) {
    const r = new Reader(file.get(pos, 24 + maxRank * 8)), version = r.u32();
    if (version !== V1 && version !== V2 && version !== V3) throw new Error('Unsupported MXNet NDArray version');
    if (version !== V1 && r.i32() !== 0) throw new Error('Only dense MXNet arrays are supported');
    const rank = r.u32();
    if (rank > maxRank || (!rank && version !== V3)) throw new Error('Invalid MXNet rank');
    const shape = Array.from({ length: rank }, () => r.i64());
    if (shape.some(d => d < 0 || d > file.size || (!d && version !== V3))) throw new Error('Invalid MXNet dimension');
    r.skip(8); // Device type and index
    const type = types[r.u32()];
    if (!type) throw new Error('Unknown MXNet element type');
    const offset = pos + r.pos, stride = bytesOf(type, [])!, n = total(shape);
    if (!Number.isSafeInteger(n) || n > (file.size - offset) / stride) throw new Error('Truncated MXNet tensor');
    const size = n * stride;
    tensors.push({ name: '#' + i, type, shape, offset, stride,
      data: shape.length === 2 && type.includes('float') ? most => n <= most ? numbers(type, file.get(offset, size), n) : null : undefined });
    pos = offset + size;
  }

  const remaining = file.size - pos;
  if (remaining > 8 + count * (8 + maxName)) throw new Error('Oversized MXNet name list');
  const names = new Reader(file.get(pos, remaining)), keys = names.u64();
  if (names.b.length !== remaining) throw new Error('Truncated MXNet name list');
  if (keys && keys !== count) throw new Error('Mismatched MXNet name count');
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  if (keys) for (const t of tensors) {
    const length = names.u64();
    if (length > maxName) throw new Error('Oversized MXNet tensor name');
    t.name = utf8.decode(names.bytes(length));
  }
  if (names.left) throw new Error('Unexpected data after MXNet names');

  // Keep rows aligned to the last axis, splitting wide rows into blocks of eight.
  const rows: Cell[][] = [['Tensor', 'Shape', 'Type', 'Offset']];
  const limit = Math.min(1024, Math.floor(32768 / count));
  let shown = 0, elements = 0;
  for (const { name, shape, type, offset, stride } of tensors) {
    const width = shape.at(-1) ?? 1, n = total(shape);
    const take = Math.min(n, limit * Math.min(columns, width));
    const bytes = file.get(offset, take * stride);
    if (bytes.length !== take * stride) throw new Error('Truncated MXNet values');
    const data = values(type, bytes, take);
    for (let i = rows[0].length - 4; i < Math.min(take, width, columns); i++) rows[0].push('+' + i);
    let j = 0;
    for (let line = 0; line < limit && j < take; line++) {
      const end = Math.min(take, j + columns, j + width - j % width);
      rows.push([name, times(shape), type, j, ...data.slice(j, end)]);
      j = end;
    }
    if (!n) rows.push([name, times(shape), type, null]);
    shown += j;
    elements += n;
  }
  const picture = pictures(tensors, 2e6);
  return {
    view: { kind: 'table', sheets: [{ name: 'Values', rows, header: true }] },
    facts: { Tensors: count, Elements: elements, Note: shown < elements ? 'Showing the first values of large tensors in row-major order' : undefined },
    also: picture ? [{ name: 'Pictures', view: picture }] : undefined,
  };
};
export default open;
