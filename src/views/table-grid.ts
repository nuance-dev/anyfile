// A small window of real cells for assistive technology. Keep the nodes stable
// within a block, including when a selection flashes or the canvas repaints.
import { el } from '../core/host.ts';
import type { Cell } from '../core/types.ts';
import type { Sheet } from './table.ts';
import { line, show } from './table-cells.ts';

const text = (v: Cell | undefined) => line(show(v)).trim() || 'empty';
const BLOCK = 12;
let serial = 0;

export function grid(sc: HTMLElement, editable: boolean) {
  const prefix = `table-${++serial}-`, group = el('div', 'sr-only', sc);
  group.setAttribute('role', 'rowgroup');
  sc.setAttribute('role', 'grid'); sc.tabIndex = 0; sc.style.outlineOffset = '-2px';
  sc.ariaDescription = editable ? 'Use arrow keys to select cells. Press Escape to clear the selection before tabbing away.' : 'Use arrow keys to select cells.';
  sc.ariaReadOnly = String(!editable); sc.ariaMultiSelectable = 'true';
  let block = '', selection: Sheet['sel'] = null;
  const cells: { r: number; c: number; item: HTMLElement }[] = [];
  function update(s: Sheet, sheet: number, name: string, top: number, left: number, changed = false) {
    const q = s.sel, start = (n: number) => Math.floor(n / BLOCK) * BLOCK;
    const y = start(q?.r2 ?? top), x = start(q?.c2 ?? left);
    const id = [sheet, y, x, s.n, s.cols].join('-');
    const rebuild = changed || id !== block;
    if (rebuild) {
      block = id;
      const label = line(name || '').trim() || `Sheet ${sheet + 1}`;
      sc.ariaLabel = s.cols && s.rows.length ? label : label + ', empty';
      sc.ariaRowCount = String(s.n + s.from); sc.ariaColCount = String(s.cols);
      cells.length = 0;
      const rows = document.createDocumentFragment();
      const add = (r: number) => {
        const row = el('div'); row.setAttribute('role', 'row'); row.ariaRowIndex = String(r + s.from + 1);
        for (let c = x; c < Math.min(x + BLOCK, s.cols); c++) {
          if (!s.col[c].w) continue;
          const item = el('div', '', row, text(s.rows[r + s.from]?.[c]));
          item.setAttribute('role', r < 0 ? 'columnheader' : 'gridcell'); item.ariaColIndex = String(c + 1);
          if (r >= 0) { item.id = prefix + r + '-' + c; cells.push({ r, c, item }); }
        }
        rows.append(row);
      };
      if (s.head && s.cols) add(-1);
      if (s.cols) for (let r = y; r < Math.min(y + BLOCK, s.n); r++) add(r);
      group.replaceChildren(rows);
    }
    if (!rebuild && q === selection) return;
    selection = q;
    let active = '';
    for (const { r, c, item } of cells) {
      const selected = !!q && r >= Math.min(q.r, q.r2) && r <= Math.max(q.r, q.r2) && c >= Math.min(q.c, q.c2) && c <= Math.max(q.c, q.c2);
      if (item.ariaSelected !== String(selected)) item.ariaSelected = String(selected);
      if (q && r === q.r2 && c === q.c2) active = item.id;
    }
    if (active) sc.setAttribute('aria-activedescendant', active);
    else sc.removeAttribute('aria-activedescendant');
  }
  return update;
}

export function describe(s: Sheet, r: number, c: number) {
  if (!s.col[c]?.w) return `Row ${r + s.from + 1}, hidden column ${c + 1}`;
  const header = r >= 0 && line(show(s.head?.[c])).trim();
  return `Row ${r + s.from + 1}, column ${c + 1}, ${header ? header + ', ' : ''}${text(s.rows[r + s.from]?.[c])}`;
}
