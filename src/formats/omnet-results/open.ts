import type { Cell, Open, View } from '../../core/types.ts';

// OMNeT++ text results v2/v3, and older ones that name no version. The index (.vci) and SQLite database are different formats.
function tokens(line: string) {
  // Configuration values are verbatim expressions and may include spaces and quotes.
  const config = /^(config|param)[ \t]+(\S+)[ \t]+(.*)$/.exec(line);
  if (config) return config.slice(1);
  const words: string[] = [], token = /(?:"((?:[^"\\]|\\.)*)"|((?:[^\s"\\]|\\.)+))(?:[ \t]+|$)/y;
  while (token.lastIndex < line.length) {
    const match = token.exec(line);
    if (!match || words.length >= 5) throw new Error('Invalid result record');
    words.push((match[1] ?? match[2]).replace(/\\(.)/g, (_, c) => c === 'n' ? '\n' : c === 't' ? '\t' : c === 'r' ? '\r' : c));
  }
  return words;
}

function numeric(s: string) {
  if (/^[+-]?(?:inf|nan)$/i.test(s)) return s;
  if (/^[+-]?1\.#(?:IND|QNAN|INF)\d*$/i.test(s)) return /inf/i.test(s) ? s.replace(/1\.#.*/, 'inf') : 'nan';   // as Windows writes them
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(s) || !Number.isFinite(+s) ||
      +s === 0 && /[1-9]/.test(s.split(/[eE]/)[0]))
    throw new Error('Invalid result value');
  return +s;
}

type Result = { run: string; module: string; name: string; unit: string; mode: string; kind: string };
type Vector = Result & { id: string; columns: string; x: number[]; y: number[]; event?: bigint };

function plot(vectors: Vector[], runs: number): View | undefined {
  const active = vectors.filter(v => v.x.length);
  if (!active.length || active.length > 8) return;
  const unit = active[0].unit;
  if (active.some(v => v.unit !== unit || !['', 'linear', 'sample-hold', 'backward-sample-hold'].includes(v.mode))) return;

  // Avoid axis ticks finer than floating-point resolution, including when zooming.
  const drawable = (values: number[]) => values.sort((a, b) => a - b).every((n, i, a) =>
    Number.isFinite(n) && (!n || Math.abs(n) >= 1e-100 && Math.abs(n) <= 1e100) &&
    (!i || n === a[i - 1] || n - a[i - 1] > Math.abs(n) * 1e-12));
  if (!drawable(active.flatMap(v => v.x)) || !drawable(active.flatMap(v => v.y))) return;

  const sameName = active.length > 1 && active.every(v => v.name === active[0].name);
  const modules = new Set(active.map(v => v.module));
  const series = active.map(v => {
    const x: number[] = [], y: number[] = [];
    for (let i = 0; i < v.x.length; i++) {
      if (i && v.mode === 'sample-hold') { x.push(v.x[i]); y.push(v.y[i - 1]); }
      if (i && v.mode === 'backward-sample-hold') { x.push(v.x[i - 1]); y.push(v.y[i]); }
      x.push(v.x[i]); y.push(v.y[i]);
    }
    const name = (runs > 1 ? v.run + ' · ' : '') + v.module + (sameName ? '' : ' · ' + v.name) +
      (modules.size < active.length && runs === 1 ? ' #' + v.id : '');
    return { name, x: Float64Array.from(x), y: Float64Array.from(y) };
  });
  const label = active.length === 1 ? series[0].name : sameName ? active[0].name : 'Value';
  return { kind: 'chart', x: 'Simulation time (s)', y: label + (unit ? ' (' + unit + ')' : ''), series };
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 16 * 1024 * 1024) throw new Error('Result file too large');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (text.includes('\0')) throw new Error('Binary results');
  const scalars: Cell[][] = [['Module', 'Scalar', 'Value', 'Unit', 'Run']];
  const fields: Cell[][] = [['Module', 'Statistic', 'Field', 'Value', 'Statistic unit', 'Run']];
  const bins: Cell[][] = [['Module', 'Histogram', 'From (incl.)', 'To (excl.)', 'Count', 'Unit', 'Run']];
  const samples: Cell[][] = [['Time (s)', 'Value', 'Unit', 'Event', 'Vector', 'Module', 'ID', 'Run']];
  const metadata: Cell[][] = [['Run', 'Entry', 'Key', 'Value']];
  const attributes: Cell[][] = [['Run', 'Type', 'Module', 'Result', 'ID', 'Attribute', 'Value']];
  // The worker clones every cell. A short vector record can repeat a very long module name.
  let budget = 16 * 1024 * 1024;
  function add(rows: Cell[][], row: Cell[]) {
    for (const cell of row) if (typeof cell === 'string') budget -= cell.length;
    if (budget < 0) throw new Error('Results expand to too much text');
    rows.push(row);
  }

  let version = '', run = '', lines = 0, current: Result | undefined, vectorId = '';
  const runs = new Set<string>(), vectors: Vector[] = [], byId = new Map<string, Vector>();
  let firstField = 1, firstBin = 1, inHeader = false;
  // Units can follow scalar values and statistic fields. Resolve them at the next declaration.
  function finish() {
    if (!current) return;
    const { kind, unit } = current;
    if (kind === 'scalar') { scalars.at(-1)![3] = unit; budget -= unit.length; }
    if (kind === 'statistic') {
      for (let i = firstField; i < fields.length; i++) fields[i][4] = unit;
      for (let i = firstBin; i < bins.length; i++) bins[i][5] = unit;
      budget -= unit.length * (fields.length - firstField + bins.length - firstBin);
    }
    if (budget < 0) throw new Error('Results expand to too much text');
    current = undefined;
  }

  for (const [raw] of text.matchAll(/[^\r\n]+/g)) {
    if (++lines > 200000 || raw.length > 8192) throw new Error('Result line limits exceeded');
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const words = tokens(line), [key, a, b, c, d] = words, n = words.length;
    if (!version && key === 'run') version = '1';
    if (!version) {
      if (key !== 'version' || n !== 2 || !/^[23]$/.test(a)) throw new Error('Unsupported result version');
      version = a;
    } else if (key === 'run') {
      const name = a || '(unnamed)';   // ns-3 leaves the name out when nobody gave one
      if (n > 2 || runs.has(name)) throw new Error('Invalid run');
      finish();
      run = name; runs.add(run); byId.clear(); inHeader = true;
    } else if (!run) throw new Error('Missing run');
    else if (key === 'attr' && n === 3 && a) {
      if (!current) add(metadata, [run, inHeader ? 'Run attribute' : 'Parameter attribute', a, b]);
      else {
        if (a === 'unit') current.unit = b;
        if (a === 'interpolationmode') current.mode = b;
        add(attributes, [run, current.kind, current.module, current.name, vectorId, a, b]);
      }
    } else if (inHeader && ['itervar', 'config', 'param'].includes(key) && n === 3 && a) {
      const entry = key === 'itervar' ? 'Iteration variable' : key === 'param' ? 'Assignment' : 'Configuration';
      add(metadata, [run, entry, a, b]);
    } else if (key === 'par' && n === 4 && a && b) {
      finish();
      add(metadata, [run, 'Parameter', a + '.' + b, c]);
    } else if (key === 'scalar' || key === 'statistic' || key === 'vector') {
      finish();
      inHeader = false;
      vectorId = key === 'vector' ? a : '';
      const [module, name] = key === 'vector' ? [b, c] : [a, b];
      if (!module || !name) throw new Error('Missing result name');
      const result = { kind: key, run, module, name, unit: '', mode: '' };
      current = result;
      if (key === 'scalar' && n === 4) add(scalars, [module, name, version === '1' && !/^[+-]?[\d.]/.test(c) ? c : numeric(c), '', run]);
      else if (key === 'statistic' && n === 3) { firstField = fields.length; firstBin = bins.length; }
      else if (key === 'vector' && (n === 4 || n === 5)) {
        const columns = d ?? 'TV';
        if (!/^(0|[1-9]\d{0,9})$/.test(a) || byId.has(a) || vectors.length >= 10000 ||
            columns.length > 3 || !['TV', 'ETV'].includes([...columns].sort().join(''))) throw new Error('Invalid vector declaration');
        const v: Vector = { ...result, id: a, columns, x: [], y: [] };
        current = v; vectors.push(v); byId.set(a, v);
      } else throw new Error('Invalid result declaration');
    } else if (current?.kind === 'statistic' && n === 3 && key === 'field' && a && bins.length === firstBin) {
      add(fields, [current.module, current.name, a, numeric(b), '', run]);
    } else if (current?.kind === 'statistic' && n === 3 && key === 'bin') {
      const low = numeric(a), count = numeric(b);
      if ((typeof low !== 'number' && !/^-inf$/i.test(a)) || typeof count !== 'number' || count < 0)
        throw new Error('Invalid histogram bin');
      if (bins.length > firstBin) {
        const prev = bins.at(-1)!;
        if (typeof low !== 'number' || typeof prev[2] === 'number' && low <= prev[2]) throw new Error('Unordered bins');
        prev[3] = low;
      }
      add(bins, [current.module, current.name, low, '+INF', count, '', run]);
    } else {
      finish();
      const v = byId.get(key);
      if (!v || n !== v.columns.length + 1) throw new Error('Unknown or malformed result record');
      const column = (letter: string) => words[v.columns.indexOf(letter) + 1];
      const time = numeric(column('T')), value = numeric(column('V'));
      if (typeof time !== 'number' || time < (v.x.at(-1) ?? 0)) throw new Error('Invalid simulation time');
      const event = v.columns.includes('E') ? column('E') : null;
      if (event !== null) {
        if (!/^\d{1,19}$/.test(event) || BigInt(event) < (v.event ?? 0n)) throw new Error('Invalid event number');
        v.event = BigInt(event);
      }
      v.x.push(time); v.y.push(typeof value === 'number' ? value : NaN);
      add(samples, [time, value, v.unit, event, v.name, v.module, v.id, run]);
    }
  }
  finish();
  if ([scalars, fields, bins, samples].every(rows => rows.length === 1)) throw new Error('No measurements');
  const sheets = [
    { name: 'Scalars', rows: scalars }, { name: 'Samples', rows: samples }, { name: 'Statistics', rows: fields },
    { name: 'Bins', rows: bins }, { name: 'Experiment', rows: metadata }, { name: 'Attributes', rows: attributes },
  ].filter(s => s.rows.length > 1).map(s => ({ ...s, header: true }));
  const table: View = { kind: 'table', sheets };
  const chart = plot(vectors, runs.size);
  const facts = { Version: version, Runs: runs.size, Scalars: scalars.length - 1, Vectors: vectors.length,
    Samples: samples.length - 1, 'Empty vectors': vectors.filter(v => !v.x.length).length || undefined };
  return chart ? { view: chart, also: [{ name: 'Data', view: table }], facts } : { view: table, facts };
};

export default open;
