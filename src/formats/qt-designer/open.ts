import { decodeText, esc, Xml } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';

// Designer stores either a rectangle relative to the parent, or a slot in a
// layout. Only the latter needs a layout engine. Use the board's static HTML
// for that, with our own styles and no live controls, resources or Qt code.
const prop = (node: Xml, key: string) => node.of('property').find(p => p.attr.name === key)?.nodes[0];
const value = (node: Xml, key: string) => prop(node, key)?.text ?? '';
const number = (s: string | undefined, fallback = 0, limit = 8192) => {
  const n = Number(s);
  return s?.trim() && Number.isInteger(n) && Math.abs(n) <= limit ? n : fallback;
};
function geometry(node: Xml) {
  const rect = prop(node, 'geometry');
  if (rect?.tag !== 'rect') return;
  const read = (key: string) => number(rect.one(key)?.text);
  const w = read('width'), h = read('height');
  if (w > 0 && h > 0) return { x: read('x'), y: read('y'), w, h };
}

const box = (style: string, body: string) => `<div style="box-sizing:border-box;position:relative;overflow:hidden;${style}">${body}</div>`;
const bevel = 'background:linear-gradient(#fff,#e8e8e8);border:1px solid #aaa;border-radius:3px;';
const field = 'border:1px solid #aaa;background:white;border-radius:3px;padding:0 4px;';
const centre = 'display:flex;align-items:center;';
const mnemonic = (text: string) => esc(text.replace(/&&|&/g, s => s === '&&' ? '&' : ''));

const open: Open = (_, { bytes }) => {
  if (bytes.length > 2_000_000) throw new Error('Form too large');
  const source = decodeText(bytes);
  if (source.split('<', 30001).length > 30000) throw new Error('Too many form elements');
  const ui = Xml.parse(source).nodes[0], root = ui?.one('widget');
  if (ui?.tag !== 'ui' || ui.attr.version !== '4.0' || !ui.one('class') || !root?.attr.class || !source.includes('</ui>')) throw new Error('Not a Qt Designer form');
  // Bound the whole tree, including property values, before reading recursive text.
  let count = 0;
  function check(n: Xml, depth: number) {
    if (depth > 48 || ++count > 16000) throw new Error('Form too complex');
    for (const child of n.nodes) check(child, depth + 1);
  }
  check(ui, 0);
  const size = geometry(root);
  if (!size) throw new Error('No form dimensions');
  const omitted = new Set<string>();
  let drawn = 0, gridBudget = 65536;

  function layout(node: Xml, position: string, margin: number, inherited: number): string {
    const type = node.attr.class, vertical = type === 'QVBoxLayout', form = type === 'QFormLayout';
    const grid = form || type === 'QGridLayout';
    if (!grid && !vertical && type !== 'QHBoxLayout') { omitted.add('custom layouts'); return ''; }
    const measure = (k: string, fallback: number) => {
      const n = number(value(node, k), fallback, 512);
      return n < 0 ? fallback : n;
    };
    const gap = measure('spacing', inherited);
    const padding = ['top', 'right', 'bottom', 'left'].map(k => measure(k + 'Margin', margin) + 'px').join(' ');
    const display = grid ? 'display:grid;align-content:start;' + (form ? 'grid-template-columns:auto 1fr;' : '')
      : `display:flex;flex-direction:${vertical ? 'column' : 'row'};justify-content:space-evenly;`;
    let rows = 0, columns = 0;
    const items = node.of('item').map(item => {
      const child = item.nodes[0];
      if (!child) return '';
      let pos = '';
      if (grid) {
        for (const axis of ['row', 'column']) {
          const at = number(item.attr[axis], -1, 512), span = number(item.attr[axis + 'span'], 1, 512);
          if (at < 0 || span < 1) throw new Error('Invalid layout cell');
          if (axis === 'row') rows = Math.max(rows, at + span);
          else columns = Math.max(columns, at + span);
          pos += `grid-${axis}:${at + 1}/span ${span};`;
        }
      }
      if (child.tag === 'spacer') {
        const horizontal = value(child, 'orientation').endsWith('Horizontal');
        const hint = prop(child, 'sizeHint')?.one(horizontal ? 'width' : 'height');
        const expand = !value(child, 'sizeType').endsWith('Fixed') && horizontal !== vertical;
        return box(pos + (expand ? 'flex:1;' : `${horizontal ? 'width' : 'height'}:${Math.max(0, number(hint?.text))}px;`), '');
      }
      if (child.tag === 'layout') return layout(child, pos, 0, gap);
      return child.tag === 'widget' ? widget(child, pos, !vertical && !grid) : '';
    });
    // A sparse grid can still force the browser to allocate every cell.
    gridBudget -= rows * columns;
    if (gridBudget < 0) throw new Error('Form grid too large');
    return box(position + display + `padding:${padding};gap:${measure('verticalSpacing', gap)}px ${measure('horizontalSpacing', gap)}px;`, items.join(''));
  }

  function widget(node: Xml, position: string, row = false): string {
    const get = (key: string) => value(node, key);
    if (get('visible') === 'false') return '';
    const type = node.attr.class, text = get('text'), font = prop(node, 'font');
    let style = position;
    if (get('enabled') === 'false') style += 'opacity:.45;';
    if (font?.one('bold')?.text === 'true') style += 'font-weight:bold;';
    const pt = number(font?.one('pointsize')?.text, 0, 120);
    if (pt > 0) style += `font-size:${pt}pt;`;
    if (prop(node, 'icon') || prop(node, 'pixmap')) omitted.add('images');
    if (prop(node, 'styleSheet')) omitted.add('Qt style sheets');
    if (['QDialog', 'QWidget', 'QMainWindow', 'QFrame', 'QGroupBox'].includes(type)) {
      const group = type === 'QGroupBox', managed = node.one('layout');
      const title = group ? box('padding:2px 6px;', mnemonic(get('title'))) : '';
      if (group) style += 'border:1px solid #bbb;border-radius:4px;';
      if (!position && !row) style += 'flex-grow:1;';
      const bar = node.of('widget').find(c => c.attr.class === 'QMenuBar');
      const menus = bar?.of('widget').filter(c => c.attr.class === 'QMenu').map(m => value(m, 'title')).filter(Boolean) ?? [];
      if (menus.length) drawn++;
      const menu = menus.length ? box('display:flex;gap:16px;padding:4px 10px;background:#f7f7f7;border-bottom:1px solid #d5d5d5;white-space:nowrap;', menus.map(m => `<span>${mnemonic(m)}</span>`).join('')) : '';
      let body = managed ? layout(managed, 'flex:1;', node === root ? 11 : 9, 6) : '';
      for (const child of node.of('widget')) {
        if (child === bar && menu) continue;
        const g = geometry(child);
        if (type === 'QMainWindow' && child.attr.class === 'QWidget') body += widget(child, 'flex:1;');
        else if (g) body += widget(child, `position:absolute;left:${g.x}px;top:${g.y}px;width:${g.w}px;height:${g.h}px;`);
        else omitted.add(child.attr.class === 'QToolBar' ? 'toolbars' : 'widgets without geometry');
      }
      return box(style + 'display:flex;flex-direction:column;', title + menu + body);
    }

    const fixed = position.startsWith('position:absolute');
    const control = (css: string, content: string) => {
      drawn++;
      return box(style + centre + 'white-space:nowrap;' + css + (fixed ? 'min-height:0;' : ''), content);
    };
    switch (type) {
      case 'QLabel': {
        if (!text && prop(node, 'pixmap')) return '';
        if (get('textFormat').endsWith('RichText') || /^\s*<(?:html|!doctype)\b/i.test(text)) { omitted.add('rich text'); return ''; }
        const align = get('alignment');
        const justify = /Align(HCenter|Center)\b/.test(align) ? 'center' : align.includes('AlignRight') ? 'end' : 'start';
        return control(`justify-content:${justify};white-space:${get('wordWrap') === 'true' ? 'pre-wrap' : 'pre'};`, get('buddy') ? mnemonic(text) : esc(text));
      }
      case 'QPushButton': case 'QToolButton':
        return control(bevel + 'justify-content:center;min-width:0;padding:4px 10px;' +
          (!position && type === 'QPushButton' ? 'min-width:80px;' : '') + (get('default') === 'true' ? 'border-color:#367ebd;' : ''), mnemonic(text));
      case 'QTextEdit': case 'QPlainTextEdit': case 'QTextBrowser': {
        const plain = get('plainText') || (/^\s*<(?:html|!doctype)\b/i.test(text) ? '' : text);
        if (!plain && (text || get('html'))) omitted.add('rich text');
        return control(field + 'flex:1;min-height:60px;align-items:flex-start;padding:4px;white-space:pre-wrap;', esc(plain));
      }
      case 'QTreeView': case 'QListView': case 'QTableView': case 'QTreeWidget': case 'QListWidget': case 'QTableWidget':
        if (node.one('item') || node.one('column')) omitted.add('list contents');
        return control(field + 'flex:1;min-height:60px;', '');
      case 'QSpinBox': case 'QDoubleSpinBox':
        return control(field + 'min-height:28px;justify-content:space-between;gap:12px;',
          esc(get('prefix') + (get('value') || get('minimum') || '0') + get('suffix')) + '<span style="color:#555">▴▾</span>');
      case 'QLineEdit': {
        const mode = get('echoMode');
        const shown = mode.endsWith('NoEcho') ? '' : mode.includes('Password') ? '●'.repeat(Math.min(text.length, 128)) : text;
        return control(field + 'min-height:28px;' + (row ? 'flex:1;' : ''), text ? esc(shown) : `<span style="color:#777">${esc(get('placeholderText'))}</span>`);
      }
      case 'QComboBox': {
        const selected = node.of('item')[number(get('currentIndex'))];
        return control(bevel + 'min-height:28px;padding:0 6px;justify-content:space-between;gap:12px;',
          esc(get('currentText') || (selected && value(selected, 'text'))) + '<span style="color:#555">▾</span>');
      }
      case 'QRadioButton': case 'QCheckBox': {
        const radio = type === 'QRadioButton', on = get('checked') === 'true';
        const mark = box(field + centre + `padding:0;width:14px;height:14px;justify-content:center;border-radius:${radio ? '50%' : '1px'};font-size:13px;`,
          on ? radio ? '●' : '✓' : '');
        return control('gap:6px;min-height:24px;', mark + mnemonic(text));
      }
      case 'QProgressBar': {
        const read = (key: string, fallback: number) => number(get(key), fallback, 2147483647);
        const min = read('minimum', 0), max = read('maximum', 100), v = read('value', min - 1);
        if (max <= min || get('orientation').endsWith('Vertical')) { omitted.add('busy or vertical progress bars'); return ''; }
        const valid = v >= min && v <= max, percent = valid ? Math.floor(100 * (v - min) / (max - min)) : 0;
        const label = !valid || get('textVisible') === 'false' ? '' : (get('format') || '%p%').replaceAll('%p', String(percent)).replaceAll('%v', String(v)).replaceAll('%m', String(max - min));
        const fill = box(`position:absolute;inset:0;${get('invertedAppearance') === 'true' ? 'left:auto;' : ''}width:${percent}%;background:#419adb;`, '');
        return control(field + 'justify-content:center;min-height:22px;', fill + box('color:#111;', esc(label)));
      }
      default: omitted.add(type?.slice(0, 64) || 'unknown widget'); return '';
    }
  }

  const html = widget(root, 'width:100%;height:100%;background:#efefef;color:#111;font:16px/1.3 sans-serif;');
  if (!drawn) throw new Error('No supported controls');
  const name = value(root, 'windowTitle') || ui.one('class')?.text;
  return {
    view: { kind: 'boards', boards: [{ ...size, x: 0, y: 0, name, html }] },
    facts: { Form: name, Controls: drawn, Preview: 'Static, with approximate Qt styling and layout metrics', Omitted: [...omitted].join(', ') || undefined },
  };
};
export default open;
