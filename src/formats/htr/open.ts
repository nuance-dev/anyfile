// Motion Analysis HTR v1, segment-major. See https://research.cs.wisc.edu/graphics/Courses/cs-838-1999/Jeff/HTR.html
import type { Mesh, Open, View } from '../../core/types.ts';
import { ID, apply, euler, move, mul, rad } from '../scenes-dcc/scene.ts';

function number(token: string) {
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(token) || Math.abs(+token) > 1e9)
    throw new Error('Invalid HTR number.');
  return +token;
}

function* lines(text: string) {
  // Avoid building a line array proportional to the number of newlines.
  for (const [raw] of text.matchAll(/[^\r\n]+/g)) {
    if (raw.length > 4096) throw new Error('HTR line too long.');
    const line = raw.split('#', 1)[0].trim();
    if (line) yield line;
  }
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 32 * 1024 * 1024) throw new Error('HTR file exceeds 32 MiB.');
  const input = lines(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  const next = (): string => input.next().value ?? '';
  if (next().toLowerCase() !== '[header]') throw new Error('Missing HTR header.');
  const header = new Map<string, string>();
  for (let line = next(); line.toLowerCase() !== '[segmentnames&hierarchy]'; line = next()) {
    const fields = line.split(/\s+/), key = fields.shift()!.toLowerCase();
    if (!fields.length || header.has(key) || header.size >= 64) throw new Error('Invalid HTR header.');
    header.set(key, fields.join(' '));
  }
  const get = (key: string, fallback = '') => (header.get(key) ?? fallback).toUpperCase();
  if (get('filetype', 'HTR') !== 'HTR' || get('fileversion') !== '1' || get('datatype') !== 'HTRS')
    throw new Error('Only HTR version 1 with HTRS transforms is supported.');
  const count = number(get('numsegments')), frames = number(get('numframes')), rate = number(get('dataframerate'));
  if (!Number.isInteger(count) || count < 1 || count > 512 || !Number.isInteger(frames) ||
      frames < 1 || frames > 100000 || count * frames > 500000 || rate <= 0)
    throw new Error('Invalid or excessive HTR segment count, frame count or sample rate.');
  const order = get('eulerrotationorder'), units = get('rotationunits'), scale = number(get('scalefactor', '1'));
  const axis = get('bonelengthaxis', 'Y'), up = get('globalaxisofgravity', 'Y');
  if (order.split('').sort().join('') !== 'XYZ' || !['DEGREES', 'RADIANS'].includes(units) ||
      !/^[XYZ]$/.test(axis) || !/^[XYZ]$/.test(up) || scale <= 0) throw new Error('Unsupported HTR axes, units or scale.');

  const parents = new Map<string, string>(), children = new Map<string, string[]>();
  for (let i = 0; i < count; i++) {
    const [name, parent, extra] = next().split(/\s+/);
    if (!parent || extra || name.length > 128 || /[\[\]]/.test(name) || name.toUpperCase() === 'GLOBAL' || parents.has(name))
      throw new Error('Invalid or duplicate HTR segment.');
    const key = parent.toUpperCase() === 'GLOBAL' ? 'GLOBAL' : parent;
    parents.set(name, key);
    if (!children.has(key)) children.set(key, []);
    children.get(key)!.push(name);
  }
  // A segment has exactly one parent. Cycles and orphans cannot be reached from GLOBAL.
  const names = [...(children.get('GLOBAL') ?? [])];
  for (let i = 0; i < names.length; i++) names.push(...(children.get(names[i]) ?? []));
  if (names.length !== count) throw new Error('Cycle or missing parent in HTR hierarchy.');

  if (next().toLowerCase() !== '[baseposition]') throw new Error('Missing HTR base pose.');
  const base = new Map<string, number[]>(), tracks = new Map<string, Float64Array>();
  for (let i = 0; i < count; i++) {
    const [name, ...values] = next().split(/\s+/);
    if (!parents.has(name) || base.has(name) || values.length !== 7) throw new Error('Invalid HTR base pose.');
    const row = values.map(number);
    if (row[6] < 0) throw new Error('Invalid HTR bone length.');
    base.set(name, row);
  }
  let first = -1;
  for (let i = 0; i < count; i++) {
    const name = /^\[(.+)\]$/.exec(next())?.[1];
    if (!name || !parents.has(name) || tracks.has(name)) throw new Error('Missing or duplicate HTR track.');
    const data = new Float64Array(frames * 7);
    for (let f = 0; f < frames; f++) {
      const row = next().split(/\s+/).map(number);
      if (!i && !f) first = row[0];
      if (row.length !== 8 || !Number.isSafeInteger(first) || first < 0 || row[0] !== first + f || row[7] < 0)
        throw new Error('Invalid or misaligned HTR sample.');
      data.set(row.slice(1), f * 7);
    }
    tracks.set(name, data);
  }
  const end = next();
  if (end && (end.toLowerCase() !== '[endoffile]' || next())) throw new Error('Unexpected data after HTR tracks.');

  // HTR lists Euler axes in reverse application order. With column vectors the
  // local matrix is T(base + motion) * R(base) * R(motion). Scale affects the
  // drawn bone length, never a descendant's translation.
  const factor = units === 'DEGREES' ? rad : 1, turns = [...order].reverse().join('');
  const rotation = (v: ArrayLike<number>, i: number) => euler(v[i + 3] * factor, v[i + 4] * factor, v[i + 5] * factor, turns);
  const index = new Map(names.map((name, i) => [name, i]));
  const bones = names.map(name => {
    const rest = base.get(name)!;
    return { rest, bind: rotation(rest, 0), data: tracks.get(name)!, parent: index.get(parents.get(name)!) ?? -1, leaf: !children.has(name) };
  });
  const origin = up === 'X' ? euler(0, 0, 90 * rad) : ID;
  const pose = (frame: number) => {
    const world: number[][] = [], offset = frame * 7;
    return bones.map(({ rest, bind, data, parent }) => {
      const t = (i: number) => (rest[i] + (frame < 0 ? 0 : data[offset + i])) * scale;
      const r = frame < 0 ? bind : mul(bind, rotation(data, offset));
      const m = mul(world[parent] ?? origin, mul(move(t(0), t(1), t(2)), r));
      world.push(m);
      const length = rest[6] * scale * (frame < 0 ? 1 : data[offset + 6]);
      return { joint: m.slice(12, 15), tip: apply(m, axis === 'X' ? length : 0, axis === 'Y' ? length : 0, axis === 'Z' ? length : 0) };
    });
  };
  const draw = (frame: number): Mesh[] => {
    const points = pose(frame), links: number[] = [];
    for (const [i, { parent }] of bones.entries()) {
      if (parent < 0) continue;
      // Most children sit at the tip. Only add a connector for offset branches.
      const joint = points[i].joint;
      if (joint.some((v, j) => Math.fround(v) !== Math.fround(points[parent].tip[j])))
        links.push(...points[parent].joint, ...joint);
    }
    const meshes: Mesh[] = [
      { name: 'Hierarchy', mode: 'lines', positions: Float32Array.from(links), color: [.39, .58, .77], size: 2 },
      { name: 'Bones', mode: 'lines', positions: Float32Array.from(points.flatMap(p => [...p.joint, ...p.tip])), color: [.15, .44, .86], size: 5 },
      { name: 'Joints', mode: 'points', positions: Float32Array.from(points.flatMap(p => p.joint)), color: [.1, .69, .63], size: 11 },
    ];
    return meshes.filter(m => m.positions.length);
  };
  const middle = Math.floor(frames / 2), meshes = draw(middle), path: number[] = [];
  const samples = Math.min(frames, 1000, Math.floor(100000 / count));
  if (samples > 1) {
    let previous = pose(0);
    for (let k = 1; k < samples; k++) {
      const current = pose(Math.round(k * (frames - 1) / (samples - 1)));
      bones.forEach(({ leaf }, i) => {
        if (leaf && current[i].tip.some((x, j) => x !== previous[i].tip[j])) path.push(...previous[i].tip, ...current[i].tip);
      });
      previous = current;
    }
  }
  if (path.length) meshes.push({ name: 'Tip paths', mode: 'lines', positions: Float32Array.from(path), color: [.94, .48, .14], size: 2 });
  const scene = (meshes: Mesh[]): View => ({ kind: 'mesh', up: up === 'Z' ? 'z' : 'y', meshes });
  const rows = [['Segment', 'Parent', 'Tx', 'Ty', 'Tz', 'Rx', 'Ry', 'Rz', 'Length'],
    ...names.map(name => [name, parents.get(name)!, ...base.get(name)!])];
  return {
    view: scene(meshes),
    facts: { Segments: count, Frames: frames, 'Frame shown': first + middle, 'Frames per second': rate,
      'Path samples': path.length ? samples : undefined, Units: header.get('calibrationunits'), Rotation: header.get('rotationunits'), Scale: scale },
    also: [{ name: 'Base pose', view: scene(draw(-1)) },
      { name: 'Hierarchy', view: { kind: 'table', sheets: [{ name: 'Base position', rows, header: true }] } }],
  };
};
export default open;
