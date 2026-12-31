import type { Open } from '../../core/types.ts';
import { present, reactions } from '../molecules/chem.ts';
import type { GAtom, Graph } from '../molecules/draw.ts';
import { number } from '../molecules/model.ts';

function coordinate(s: string): number {
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(s) || Math.abs(+s) > 100000) throw new Error('Invalid JME coordinate.');
  return +s;
}

function atom(symbol: string, x: number, y: number): GAtom {
  // Brackets force the hydrogen count, including zero. Otherwise the drawing supplies implicit H.
  const fixed = symbol.startsWith('[') && symbol.endsWith(']');
  const m = /^([A-Z][a-z]?)(H[1-9]?)?([+-][1-9]?)?$/.exec(fixed ? symbol.slice(1, -1) : symbol);
  if (!m || !number(m[1])) throw new Error('Unsupported JME atom label.');
  const [, el, hydrogen, charge] = m;
  const q = charge ? (charge[0] === '-' ? -1 : 1) * Number(charge[1] ?? 1) : 0;
  const h = hydrogen ? Number(hydrogen[1] ?? 1) : fixed || el === 'H' ? 0 : undefined;
  // A skeletal vertex would hide a forced carbon label.
  const label = el === 'C' && h !== undefined ? el + (hydrogen ?? '') : undefined;
  return { el, x, y, z: 0, q, h, label };
}

function molecule(s: string): Graph {
  const t = s.trim().split(/\s+/), n = +t[0], count = +t[1];
  if (!/^[1-9]\d{0,3}$/.test(t[0]) || !/^\d{1,4}$/.test(t[1]) || n > 1000 || count > 1500 ||
      t.length !== 2 + 3 * (n + count)) throw new Error('Invalid JME atom or bond count.');
  const g: Graph = { atoms: [], bonds: [] }, seen = new Set<number>();
  let p = 2, span = 0, shortest = Infinity, longestHash = 0;
  for (let i = 0; i < n; i++, p += 3) {
    const a = atom(t[p], coordinate(t[p + 1]), coordinate(t[p + 2]));
    for (const b of g.atoms) {
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < 0.0001) throw new Error('Overlapping JME atoms.');
      span = Math.max(span, d);
      if (!count) shortest = Math.min(shortest, d);
    }
    g.atoms.push(a);
  }
  for (let i = 0; i < count; i++, p += 3) {
    const a = +t[p] - 1, b = +t[p + 1] - 1, order = +t[p + 2];
    const key = Math.min(a, b) * n + Math.max(a, b);
    if (!/^\d+$/.test(t[p]) || !/^\d+$/.test(t[p + 1]) || a < 0 || a >= n || b < 0 || b >= n ||
        a === b || seen.has(key)) throw new Error('Invalid JME bond endpoints.');
    if (!/^([123]|-[12])$/.test(t[p + 2])) throw new Error('Unsupported JME bond type.');
    seen.add(key);
    const u = g.atoms[a], v = g.atoms[b];
    const length = Math.hypot(u.x - v.x, u.y - v.y);
    shortest = Math.min(shortest, length);
    if (order === -2) longestHash = Math.max(longestHash, length);
    g.bonds.push({ a, b, o: order < 0 ? 1 : order, s: order === -1 ? 'up' : order === -2 ? 'down' : undefined });
  }
  // The renderer scales relative to bond length and draws individual strokes for hashed wedges.
  if (span > shortest * 200 || longestHash > shortest * 6) throw new Error('JME coordinates are too far apart.');
  return g;
}

const open: Open = (_id, { bytes }) => {
  if (bytes.length > 128 * 1024) throw new Error('This JME drawing is too large.');
  const s = new TextDecoder().decode(bytes).trim(), parts = s.split('>', 4);
  if ((parts.length !== 1 && parts.length !== 3) || !parts[0].trim() || !parts.at(-1)!.trim())
    throw new Error('Incomplete JME drawing.');
  const groups = parts.map(part => part.trim() ? part.split('|', 65) : []);
  if (groups.flat().length > 64) throw new Error('Too many JME components.');
  let remaining = 2500;
  const [left, over, right] = groups.map(group => group.map(component => {
    const g = molecule(component);
    remaining -= g.atoms.length + g.bonds.length;
    if (remaining < 0) throw new Error('Too many atoms and bonds in this JME drawing.');
    return g;
  }));
  return right ? reactions([{ left, over, right }]) : present(left);
};
export default open;
