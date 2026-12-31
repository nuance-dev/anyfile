import type { Cell, Open } from '../../core/types.ts';

const invalid = 'Invalid Google Sheets grid data.';
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(invalid);
  return value as Record<string, unknown>;
}
function list(value: unknown): unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error(invalid);
  return value;
}
function offset(value: unknown = 0): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error(invalid);
  return value;
}

// CellData can contain the entered formula, its result and the formatted display together.
// Keep plain numbers and flags typed. Dates, currency and other custom formats need the display.
function cell(data: Record<string, unknown>): Cell {
  const shown = data.formattedValue;
  if (shown !== undefined && typeof shown !== 'string') throw new Error(invalid);
  const v = record(data.effectiveValue ?? data.userEnteredValue ?? {});
  if (typeof v.numberValue === 'number' && Number.isFinite(v.numberValue)) {
    return typeof shown === 'string' && shown !== String(v.numberValue) ? shown : v.numberValue;
  }
  if (typeof v.boolValue === 'boolean') return v.boolValue;
  if (typeof shown === 'string') return shown;
  if (typeof v.stringValue === 'string') return v.stringValue;
  if (v.errorValue) {
    const { type, message } = record(v.errorValue);
    return typeof message === 'string' ? message : typeof type === 'string' ? type : '#ERROR!';
  }
  if (typeof v.formulaValue === 'string') return v.formulaValue;
  if (Object.keys(v).length) throw new Error(invalid);
  return null;
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('Google Sheets snapshot exceeds 8 MiB.');
  // Bound allocations in JSON.parse too. A few megabytes of nested arrays can create
  // millions of objects before the grid size checks get a chance to run.
  let containers = 0, quoted = false;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (quoted && b === 92) i++;
    else if (b === 34) quoted = !quoted;
    else if (!quoted && (b === 91 || b === 123) && ++containers > 300_000)
      throw new Error('Google Sheets snapshot is too complex.');
  }
  const book = record(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
  const tabs = list(book.sheets);
  if (!tabs.length || tabs.length > 128) throw new Error(invalid);

  const sheets = [];
  let room = 1_000_000, rowsLeft = 100_000, formulas = 0, skipped = 0;
  for (const [index, tab] of tabs.entries()) {
    const sheet = record(tab), props = record(sheet.properties ?? {});
    const blocks = list(sheet.data);
    if (props.hidden === true || !blocks.length) { skipped++; continue; }
    const name = typeof props.title === 'string' ? props.title : `Sheet ${index + 1}`;
    const rows: Cell[][] = [];
    let width = 0;
    // Each requested range has its own zero-based origin. Bound the combined rectangle
    // before filling gaps, even when two tiny ranges lie at opposite corners.
    for (const block of blocks) {
      const grid = record(block), top = offset(grid.startRow), left = offset(grid.startColumn);
      for (const [r, row] of list(grid.rowData).entries()) {
        for (const [c, entry] of list(record(row).values).entries()) {
          const data = record(entry), value = cell(data);
          if (value === null) continue;
          const y = top + r, x = left + c;
          width = Math.max(width, x + 1);
          if (y >= 50_000 || y >= rowsLeft || width > 1024 || Math.max(y + 1, rows.length) * width > room)
            throw new Error('Google Sheets grid is too large to display.');
          while (rows.length <= y) rows.push([]);
          const line = rows[y];
          while (line.length <= x) line.push(null);
          line[x] = value;
          if (data.effectiveValue === undefined && data.formattedValue === undefined &&
              typeof record(data.userEnteredValue ?? {}).formulaValue === 'string') formulas++;
        }
      }
    }
    room -= rows.length * width;
    rowsLeft -= rows.length;
    sheets.push({ name, rows, header: false });
  }
  if (!sheets.some(s => s.rows.length)) throw new Error('No visible Google Sheets cell values.');
  const title = record(book.properties ?? {}).title;
  return {
    view: { kind: 'table', sheets },
    facts: { Title: typeof title === 'string' ? title : undefined,
      'Formulas shown as text': formulas || undefined, 'Hidden sheets or sheets without grid data': skipped || undefined },
  };
};
export default open;
