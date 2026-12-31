import type { Open, Page } from '../../core/types.ts';

const MINE = 9;
const colors = ['', '#1757c5', '#117346', '#c32f35', '#392c95', '#88172e', '#007981', '#212737', '#64748b'];

function diagram(cells: Uint8Array, width: number, height: number): Page {
  const w = width * 32, h = height * 32;
  let grid = '', numbers = '', mines = '';
  for (let x = 1; x < width; x++) grid += `M${x * 32} 0v${h}`;
  for (let y = 1; y < height; y++) grid += `M0 ${y * 32}h${w}`;
  cells.forEach((n, i) => {
    const x = i % width * 32 + 16, y = Math.floor(i / width) * 32 + 16;
    if (n === MINE) {
      mines += `<use href="#mine" x="${x}" y="${y}"/>`;
    } else if (n) {
      numbers += `<text x="${x}" y="${y + 8}" fill="${colors[n]}">${n}</text>`;
    }
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">
    <defs><g id="mine">
      <path d="M-12 0H12M0 -12V12M-8 -8L8 8M-8 8L8 -8" stroke="#242c38" stroke-width="2.5"/>
      <circle r="8.5" fill="#242c38"/><circle cx="-3" cy="-3" r="2" fill="white"/>
    </g></defs>
    <rect width="${w}" height="${h}" fill="#f0f3f6" stroke="#a2aebd" stroke-width="2"/>
    <path d="${grid}" stroke="#b9c3ce"/>
    <g font-family="Arial,sans-serif" font-size="23" font-weight="700" text-anchor="middle">${numbers}</g>
    ${mines}</svg>`;
  return { w, h, svg };
}

const open: Open = (_, { bytes: b }) => {
  // Two byte-sized dimensions, a big-endian mine count, then zero-based (column, row) pairs.
  const w = b[0], h = b[1], count = b[2] << 8 | b[3];
  if (!w || !h || count >= w * h || b.length !== 4 + count * 2) throw new Error('Invalid MBF board size');
  const cells = new Uint8Array(w * h);
  function around(i: number, visit: (j: number) => void) {
    const x = i % w, y = Math.floor(i / w);
    for (let r = Math.max(0, y - 1); r <= Math.min(h - 1, y + 1); r++)
      for (let c = Math.max(0, x - 1); c <= Math.min(w - 1, x + 1); c++)
        if (r !== y || c !== x) visit(r * w + c);
  }
  for (let k = 4; k < b.length; k += 2) {
    const x = b[k], y = b[k + 1], i = y * w + x;
    if (x >= w || y >= h || cells[i] === MINE) throw new Error('Invalid MBF mine position');
    cells[i] = MINE;
    around(i, j => { if (cells[j] !== MINE) cells[j]++; });
  }

  // 3BV counts each connected opening once, plus numbers outside every opening's fringe.
  const revealed = new Uint8Array(cells.length), stack: number[] = [];
  let openings = 0, singles = 0;
  cells.forEach((n, i) => {
    if (n || revealed[i]) return;
    openings++;
    revealed[i] = 1;
    stack.push(i);
    while (stack.length) around(stack.pop()!, j => {
      if (!revealed[j] && !cells[j]) stack.push(j);
      revealed[j] = 1;
    });
  });
  cells.forEach((n, i) => { if (n !== MINE && !revealed[i]) singles++; });
  return {
    view: { kind: 'pages', pages: [diagram(cells, w, h)] },
    facts: { Size: `${w} × ${h}`, Mines: count, Openings: openings, '3BV': openings + singles },
  };
};
export default open;
