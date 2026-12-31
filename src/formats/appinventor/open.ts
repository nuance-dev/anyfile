import { esc, Reader, Xml, Zip } from '../../core/bytes.ts';
import { crc } from '../../core/rezip.ts';
import type { Bytes, Open } from '../../core/types.ts';

// Only read the project manifest and screen sources. Never unpack assets or extensions.
function sources(bytes: Bytes) {
  const r = new Reader(bytes);
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && r.v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < Math.max(0, bytes.length - 65557)) throw new Error('Missing ZIP directory.');
  const count = r.seek(end + 10).u16(), size = r.u32(), start = r.u32(), comment = r.u16();
  if (count > 4096 || size > 4 << 20 || start + size !== end || end + 22 + comment !== bytes.length)
    throw new Error('Invalid or oversized App Inventor archive.');
  const checks = new Map<number, number>();
  r.seek(start);
  for (let i = 0; i < count; i++) {
    const p = r.pos;
    if (p + 46 > end || r.u32() !== 0x02014b50) throw new Error('Invalid project entry.');
    checks.set(r.v.getUint32(p + 42, true), r.v.getUint32(p + 16, true));
    const name = r.seek(p + 28).u16(), extra = r.u16(), note = r.u16();
    if (name > 1024) throw new Error('Project entry name too long.');
    r.seek(p + 46 + name + extra + note);
  }
  if (r.pos !== end || checks.size !== count) throw new Error('Invalid project directory.');

  const zip = new Zip(bytes);
  if (zip.entries.size !== count) throw new Error('Incomplete or duplicate project entries.');
  for (const path of zip.entries.keys()) {
    if (/(^|\/)\.\.?(\/|$)|^\/|[\x00-\x1f]/.test(path)) throw new Error('Invalid project path.');
  }
  let budget = 4 << 20;
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  async function read(path: string, max = 1 << 20) {
    const f = zip.entries.get(path);
    if (!f || f.encrypted) throw new Error('Missing or locked App Inventor source.');
    if (f.size > max || f.packed > max + 65536 || (budget -= f.size) < 0) throw new Error('Project source too large.');
    const data = zip.start(path);
    if (data + f.packed > start || r.seek(f.at).u32() !== 0x04034b50 || (r.seek(f.at + 6).u16() & 1) || r.u16() !== f.method ||
        utf8.decode(r.seek(f.at + 30).bytes(r.v.getUint16(f.at + 26, true))) !== path) throw new Error('Invalid project source header.');
    const b = await zip.read(path, f.size);
    if (b.length !== f.size || crc(b) !== checks.get(f.at)) throw new Error('Damaged project source.');
    return utf8.decode(b);
  }
  return { paths: [...zip.entries.keys()], read };
}

type Counts = { components: number; blocks: number };
const string = (value: unknown) => typeof value === 'string' ? value : '';

function components(nodes: unknown, counts: Counts, depth = 0): string {
  if (nodes === undefined) return '';
  if (!Array.isArray(nodes) || depth > 24) throw new Error('Invalid component hierarchy.');
  return nodes.map(node => {
    if (++counts.components > 2000) throw new Error('Too many components.');
    if (!string(node?.$Name) || !string(node.$Type)) throw new Error('Invalid component.');
    const label = string(node.Text) || string(node.Hint) || string(node.Picture);
    const children = components(node.$Components, counts, depth + 1);
    return '<div><b>' + esc(node.$Name) + '</b> <small>' + esc(node.$Type) + '</small>' +
      (label ? ' · ' + esc(label) : '') + (children ? '<section>' + children + '</section>' : '') + '</div>';
  }).join('');
}

function caption(block: Xml) {
  const type = block.attr.type, m = block.one('mutation')?.attr;
  if (!type) throw new Error('Missing block type.');
  const target = m?.instance_name || (m?.is_generic === 'true' && m.component_type ? 'any ' + m.component_type : '');
  if (target && m) {
    if (type === 'component_event' && m.event_name) return 'when ' + target + '.' + m.event_name;
    if (type === 'component_method' && m.method_name) return 'call ' + target + '.' + m.method_name;
    if (type === 'component_set_get' && m.property_name && ['set', 'get'].includes(m.set_or_get))
      return m.set_or_get + ' ' + target + '.' + m.property_name;
  }
  const fields = block.of('field').map(field => {
    if (field.nodes.length) throw new Error('Invalid block field.');
    return field.kids.join('');
  });
  if (type === 'text' && fields.length === 1) return JSON.stringify(fields[0]);
  if (type === 'logic_boolean' && fields.length === 1) return fields[0].toLowerCase();
  if (type === 'math_number' && fields.length === 1) return fields[0];
  return [type, ...fields].join(' · ');
}

// Follow next links iteratively, preserving the nesting of argument and statement sockets.
function stack(first: Xml, counts: Counts, depth = 0): string {
  if (depth > 32) throw new Error('Blocks nested too deeply.');
  let html = '';
  for (let block: Xml | undefined = first; block; block = block.one('next')?.one('block')) {
    if (++counts.blocks > 5000) throw new Error('Too many blocks.');
    const label = (block.attr.disabled === 'true' ? '[disabled] ' : '') + caption(block);
    const kind = block.attr.type === 'component_event' ? 'event' : block.attr.type === 'text' ? 'literal' : 'action';
    html += '<div><span class="' + kind + '">' + esc(label) + '</span></div>';
    for (const socket of block.nodes) {
      if (!socket.is('value') && !socket.is('statement')) continue;
      const child = socket.one('block') ?? socket.one('shadow');
      if (child) html += '<section><small>' + esc(socket.attr.name) + '</small>' + stack(child, counts, depth + 1) + '</section>';
    }
  }
  return html;
}

function blocks(xml: string, counts: Counts) {
  if (!xml.trim()) return '';
  if (/<!(DOCTYPE|ENTITY)/i.test(xml) || !/(<\/xml>|<xml\b[^<>]*\/>)\s*$/.test(xml) || xml.split('<', 40002).length > 40001)
    throw new Error('Invalid or oversized blocks XML.');
  const roots = Xml.parse(xml).nodes;
  if (roots.length !== 1 || !roots[0].is('xml')) throw new Error('Missing blocks workspace.');
  return roots[0].of('block').map(b => '<article>' + stack(b, counts) + '</article>').join('');
}

const css = `
.doc { overflow-wrap:anywhere }
h1 { margin:0 0 .3em }
h2 { border-top:1px solid var(--rule); padding-top:.8em; margin:1.2em 0 .5em }
h3 { font-size:.85em; letter-spacing:.04em; text-transform:uppercase; margin:1.4em 0 .6em }
small { color:var(--soft) }
section { margin:.25em 0 .4em .6em; padding-left:.8em; border-left:2px solid var(--rule) }
article { margin-bottom:1em; font:14px/1.5 var(--mono, monospace) }
article span { display:inline-block; padding:.2em .6em; border-radius:.35em; white-space:pre-wrap }
.event { color:#774708; background:#ffedc2 }
.action { color:#18483d; background:#d9f1e5 }
.literal { color:#7f2854; background:#fae2ee }
@media (prefers-color-scheme: dark) {
  .event { color:#ffdc99; background:#503711 }
  .action { color:#aff7df; background:#143d36 }
  .literal { color:#ffc9e4; background:#52263e }
}
`;

const open: Open = async (_, { bytes }) => {
  const { paths, read } = sources(bytes);
  const manifest = await read('youngandroidproject/project.properties', 65536);
  const main = /^main\s*=\s*([^\s]+)[ \t]*$/m.exec(manifest)?.[1];
  const name = /^name\s*=\s*([^\s]+)[ \t]*$/m.exec(manifest)?.[1];
  if (!main || main.length > 512 || !/^[\w$]+(?:\.[\w$]+){2,15}$/.test(main) || !name)
    throw new Error('Invalid App Inventor project properties.');
  const parts = main.split('.'), first = parts.pop()!, dir = 'src/' + parts.join('/') + '/';
  const screens = [first];
  for (const path of paths) {
    if (!path.startsWith(dir) || !path.endsWith('.scm')) continue;
    const screen = path.slice(dir.length, -4);
    if (screen !== first && !screen.includes('/')) screens.push(screen);
  }
  if (screens.length > 64) throw new Error('Too many screens.');
  const counts = { components: 0, blocks: 0 }, source: string[] = [];
  let html = '<h1>' + esc(name) + '</h1>';
  for (const screen of screens) {
    const scm = await read(dir + screen + '.scm'), bky = await read(dir + screen + '.bky');
    const form = scm.trim();
    if (!form.startsWith('#|') || !form.endsWith('|#') || !form.slice(2).trimStart().startsWith('$JSON'))
      throw new Error('Invalid App Inventor screen.');
    const data = JSON.parse(form.slice(2, -2).trimStart().slice(5)), props = data?.Properties;
    if (data?.Source !== 'Form' || props?.$Type !== 'Form' || props.$Name !== screen) throw new Error('Mismatched App Inventor screen.');
    const title = string(props.Title), tree = components(props.$Components, counts), code = blocks(bky, counts);
    html += '<h2>' + esc(screen) + (title && title !== screen ? ' · ' + esc(title) : '') + '</h2>' +
      '<h3>Components</h3>' + (tree || 'No components') + '<h3>Blocks</h3>' + (code || 'No blocks');
    source.push(screen + '.scm\n' + scm, screen + '.bky\n' + bky);
  }
  return {
    view: { kind: 'doc', html, css },
    facts: { Project: name, 'Main screen': first, Screens: screens.length, Components: counts.components, Blocks: counts.blocks,
      Assets: paths.filter(p => p.startsWith('assets/') && !p.endsWith('/')).length, Preview: 'Static outline. Assets and extensions are not loaded.' },
    also: [{ name: 'Source', view: { kind: 'text', text: source.join('\n\n'), lang: 'plaintext', wrap: true } }],
  };
};
export default open;
