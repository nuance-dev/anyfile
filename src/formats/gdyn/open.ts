import type { Open } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';

const inputs = ['pressure', 'velocity', 'direction', 'tilt', 'wheel', 'random', 'fade'];
const outputs = ['opacity', 'size', 'angle', 'color', 'force', 'hardness', 'aspect-ratio', 'spacing', 'rate', 'flow', 'jitter'];
const label = (s: string) => s[0].toUpperCase() + s.slice(1).replace('-', ' ');

interface Field { values: string[]; children: Map<string, Field> }
function invalid(): never { throw new Error('Invalid GIMP dynamics preset'); }

// GimpConfig uses nested properties. Comments and parentheses inside a quoted name are literal.
function parse(text: string) {
  const root: Field = { values: [], children: new Map() }, stack = [root];
  const token = /\s+|#[^\r\n]*|[()]|"(?:[^"\\]|\\.)*"|[^\s()#"]+/gy;
  let key = false, fields = 0, count = 0;
  while (token.lastIndex < text.length) {
    const word = token.exec(text)?.[0] ?? invalid();
    if (/^[\s#]/.test(word)) continue;
    if (++count > 125000 || word.length > 4096) invalid();
    const parent = stack[stack.length - 1];
    if (key) {
      if (!/^[a-z][a-z0-9-]*$/.test(word) || parent.children.has(word)) invalid();
      const field: Field = { values: [], children: new Map() };
      parent.children.set(word, field);
      stack.push(field);
      key = false;
    } else if (word === '(') {
      if (stack.length >= 10 || ++fields > 4096) invalid();
      key = true;
    } else if (word === ')') {
      if (stack.length === 1) invalid();
      stack.pop();
    } else {
      if (parent === root) invalid();
      parent.values.push(word);
    }
  }
  if (key || stack.length !== 1) invalid();
  return root.children;
}

function scalar(field?: Field) {
  if (!field) return;
  if (field.children.size || field.values.length !== 1) invalid();
  return field.values[0];
}

// Plot the stored lookup table directly. The editable points are not a sampled response.
function response(curve: Field) {
  const samples = curve.children.get('samples');
  if (!samples) return;
  const [count, ...values] = samples.values, n = values.length;
  const declared = scalar(curve.children.get('n-samples'));
  if (samples.children.size || n < 2 || n > 4096 || count !== String(n) || (declared && declared !== count)) invalid();
  return Float64Array.from(values, v => {
    const y = Number(v);
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(v) || !(y >= 0 && y <= 1)) invalid();
    return y;
  });
}

interface Curve { name: string; x: Float64Array; y: Float64Array }
function plot({ name, x, y }: Curve) {
  const points = Array.from(x, (t, i) => `${(t * 240).toFixed(2)},${((1 - y[i]) * 120).toFixed(2)}`).join(' ');
  return `<figure><figcaption>${name}</figcaption>
    <svg viewBox="-22 -10 272 154" role="img" aria-label="${name}">
      <path d="M0 0H240V120H0Z M0 60H240 M120 0V120" fill="none" stroke="#c5cbd0"/>
      <polyline points="${points}" fill="none" stroke="#007b74" stroke-width="2.5" stroke-linejoin="round"/>
      <g font-size="12" fill="#52575c"><text x="-16" y="5">1</text><text x="-16" y="124">0</text>
      <text x="0" y="137">0</text><text x="240" y="137" text-anchor="end">1</text></g>
    </svg></figure>`;
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 2 * 1024 * 1024) invalid();
  const config = parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  const name = scalar(config.get('name'));
  if (!name || !name.startsWith('"') || name.length < 3) invalid();
  const title = name.slice(1, -1).replace(/\\(["\\])/g, '$1');
  const series: Curve[] = [], rows: string[] = [];
  let flags = 0, enabled = 0, omitted = 0;
  for (const key of config.keys()) if (key.endsWith('-output') && !outputs.includes(key.slice(0, -7))) omitted++;
  for (const output of outputs) {
    const fields = config.get(output + '-output')?.children;
    if (!fields) continue;
    for (const key of fields.keys()) if (key.startsWith('use-') && !inputs.includes(key.slice(4))) omitted++;
    const cells = inputs.map(input => {
      const use = scalar(fields.get('use-' + input));
      if (use === undefined) return '<td>–</td>';
      if (use !== 'yes' && use !== 'no') invalid();
      flags++;
      if (use === 'no') return '<td>·</td>';
      enabled++;
      const curve = fields.get(input + '-curve'), y = curve && response(curve);
      if (y) {
        const x = Float64Array.from(y, (_, i) => i / (y.length - 1));
        series.push({ name: label(input) + ' → ' + label(output), x, y });
      }
      return '<td><strong>On</strong></td>';
    });
    rows.push(`<tr><th scope="row">${label(output)}</th>${cells.join('')}</tr>`);
  }
  if (!flags) invalid();
  const plots = series.length ? `<div class="curves">${series.map(plot).join('')}</div>` : '';
  const html = `<h1>${esc(title)}</h1>${plots}
    <table><thead><tr><th>Output</th>${inputs.map(i => `<th>${label(i)}</th>`).join('')}</tr></thead>
    <tbody>${rows.join('')}</tbody></table><small>On = enabled &nbsp; · = disabled &nbsp; – = unspecified</small>`;
  const css = `.curves { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(230px,100%),1fr)); gap:1em; }
    figure { margin:0 auto; width:100%; max-width:340px; } figcaption { font-weight:600; } svg { width:100%; }
    table { width:100%; } td, th { padding:.45em; text-align:center; } th:first-child { text-align:left; }
    td strong { color:#007b74; }`;
  return {
    view: { kind: 'doc', html, css },
    facts: { Enabled: enabled, 'Sampled curves': series.length, 'Enabled without samples': enabled - series.length || undefined,
      'Unrecognized inputs or outputs': omitted || undefined },
    also: series.length ? [{ name: 'Compare', view: { kind: 'chart', series, x: 'Input', y: 'Response' } }] : undefined,
  };
};
export default open;
