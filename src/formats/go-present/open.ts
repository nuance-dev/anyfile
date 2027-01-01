import type { Open, Page } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';

const css = `<style>
article{box-sizing:border-box;height:100%;overflow:auto;padding:50px 68px;color:#333;font:26px/1.4 Arial,sans-serif;overflow-wrap:anywhere}
.cover{display:flex;flex-direction:column;justify-content:center}
h1,h2,h3,h4,h5,h6{margin:0 0 .65em;line-height:1.15;color:#006b88}
h1{font-size:56px;margin-bottom:.3em}h2{font-size:42px}h3{font-size:31px}
p,ul,ol,pre{margin:0 0 .8em}li{margin:.24em 0}li::marker,.link{color:#007d9c}
pre{background:#f0f2f3;padding:16px 22px;white-space:pre-wrap;tab-size:4}
code{font: .86em/1.45 monospace}pre code{font-size:inherit}pre,.authors{font-size:22px}
.authors{margin-top:36px}small,footer{color:#666;font-size:19px}footer{position:absolute;right:30px;bottom:20px}
</style>`;

function slide(name: string, body: string, number?: number): Page {
  const html = css + (number ? `<article><h2>${esc(name)}</h2>${body}<footer>${number}</footer>`
    : `<article class="cover"><h1>${esc(name)}</h1>${body}`) + '</article>';
  return { name, w: 1100, h: 700, html };
}

// Legacy Present uses a single marker for a space inside styled words, a pair for a literal.
function inline(text: string) {
  const pattern = /\[\[([^\[\]\n]+)\](?:\[([^\[\]\n]+)\])?\]|(?<![\p{L}\p{N}])([*_`])(\S+?)\3(?![\p{L}\p{N}])/gu;
  let html = '', start = 0;
  for (const m of text.matchAll(pattern)) {
    html += esc(text.slice(start, m.index));
    if (m[1]) html += `<span class="link">${esc(m[2] || m[1])}</span>`;
    else {
      const mark = m[3], tag = mark === '*' ? 'strong' : mark === '_' ? 'em' : 'code';
      const content = m[4].split(mark + mark).map(s => s.replaceAll(mark, ' ')).join(mark);
      html += `<${tag}>${esc(content)}</${tag}>`;
    }
    start = m.index + m[0].length;
  }
  return html + esc(text.slice(start));
}

function legacy(lines: string[]) {
  let html = '', i = 0;
  while (i < lines.length) {
    const line = lines[i++];
    if (!line.trim()) continue;
    if (/^\s/.test(line)) {
      const block = [line];
      while (i < lines.length && (!lines[i] || /^\s/.test(lines[i]))) block.push(lines[i++]);
      const indent = Math.min(...block.filter(s => s.trim()).map(s => s.search(/\S/)));
      html += '<pre>' + esc(block.map(s => s.slice(indent)).join('\n').trimEnd()) + '</pre>';
    } else if (line.startsWith('- ')) {
      html += '<ul>';
      let item = line;
      for (;;) {
        const parts = [item.slice(2)];
        while (i < lines.length && /^\s+\S/.test(lines[i])) parts.push(lines[i++].trim());
        html += '<li>' + inline(parts.join(' ')) + '</li>';
        if (!lines[i]?.startsWith('- ')) break;
        item = lines[i++];
      }
      html += '</ul>';
    } else if (/^\*{2,} /.test(line)) {
      html += '<h3>' + esc(line.slice(line.indexOf(' ') + 1)) + '</h3>';
    } else {
      const paragraph = [line];
      while (i < lines.length && lines[i].trim() && !/^(?:\s|- |\*+ )/.test(lines[i])) paragraph.push(lines[i++]);
      html += '<p>' + paragraph.map(inline).join(' ') + '</p>';
    }
  }
  return html;
}

const open: Open = async (_, { bytes }) => {
  if (bytes.length > 1024 * 1024 || bytes.includes(0)) throw new Error('Invalid Present deck');
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const lines = source.split(/\r?\n/);
  if (lines.length > 30000 || lines.some(s => s.length > 4096)) throw new Error('Present deck too large');
  const first = lines.find(s => s.trim() && !s.startsWith('//') && !s.startsWith(': '));
  // Old decks could begin with "#" remarks. Only the newer kind has "## " slides.
  const markdown = !!first?.startsWith('# ') && (lines.some(s => s.startsWith('## ')) || !lines.some(s => s.startsWith('* '))), prefix = markdown ? '## ' : '* ', comment = markdown ? '//' : '#';
  const sections = lines.findIndex(s => s.startsWith(prefix));
  if (sections < 1 || sections > 256) throw new Error('Missing Present sections');
  const front = lines.slice(0, sections).filter(s => !s.startsWith(comment) && !s.startsWith(': ')).join('\n').trim().split(/\n[ \t]*\n+/);
  const [title, ...info] = front[0].split('\n'), name = title.replace(/^# /, '').trim();
  if (!name || front[0].length > 4096) throw new Error('Invalid Present header');
  const subtitle = info.filter(s => !/^(Tags|Summary|OldURL):/.test(s)).map(esc).join('<br>');
  const authors = (all: boolean) => front.slice(1).map(author => author.split('\n')
    .filter(s => all || !/^(?:@|https?:\/\/)|^\S+@\S+$/.test(s)).map(esc).join('<br>')).join('<br><br>');
  const pages = [slide(name, `${subtitle}<div class="authors">${authors(false)}</div>`)];
  const omitted = new Set<string>();
  // Keep only visible text for links and image alternatives. Never load dependencies named by the file.
  const md = markdown && new (await import('marked')).Marked({ gfm: false, renderer: {
    html() { omitted.add('HTML'); return ''; },
    image({ text }) { omitted.add('images'); return esc(text); },
    link({ tokens }) { return `<span class="link">${this.parser.parseInline(tokens)}</span>`; },
  } });

  let heading = '', body = '', block: string[] = [], fence = '', size = 0;
  function flush() {
    if (block.length) body += md ? md.parse(block.join('\n'), { async: false }) : legacy(block);
    block = [];
  }
  function finish() {
    flush();
    if (pages.length > 500) throw new Error('Too many Present slides');
    pages.push(slide(heading, body, pages.length + 1));
    body = ''; size = 0;
  }

  for (let i = sections; i < lines.length; i++) {
    let line = lines[i];
    if (fence) {
      const end = line.replace(/^ {0,3}/, '').trimEnd();
      if (end.startsWith(fence) && /^(`+|~+)$/.test(end)) fence = '';
    } else {
      if (line.startsWith(comment) || line.startsWith(': ')) continue;
      if (md) {
        fence = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1] ?? '';
        if (/^#{2,} /.test(line)) line = line.replace(/ +\{#[^{}]*\}$/, '');
      }
      if (line.startsWith(prefix)) {
        if (i > sections) finish();
        heading = line.slice(prefix.length).trim();
        continue;
      }
      if (line.startsWith('.')) {
        flush();
        const [command, ...args] = line.split(/\s+/);
        if (command === '.link') body += `<p class="link">${esc(args.slice(1).join(' ') || args[0])}</p>`;
        else if (command === '.caption') body += `<p><small>${inline(args.join(' '))}</small></p>`;
        else omitted.add('external or unsupported commands');
        continue;
      }
    }
    size += line.length + 1;
    if (size > 16384) throw new Error('Present slide too large');
    block.push(line);
  }
  finish();
  pages.push(slide('Thank you', `<div class="authors">${authors(true)}</div>`));
  return { view: { kind: 'pages', pages }, facts: { Slides: pages.length, Markup: markdown ? 'Markdown' : 'Legacy',
    Omitted: [...omitted].join(', ') || undefined }, also: [{ name: 'Source', view: { kind: 'text', text: source } }] };
};
export default open;
