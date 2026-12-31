import { decodeText, esc, Xml } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';

// The attributes are declarations. Keep version ranges, tokens and file patterns as written.
function table(rows: Xml[], columns: Record<string, string>) {
  const keys = Object.keys(columns).filter(key => rows.some(row => row.attr[key] !== undefined));
  const header = keys.map(key => `<th>${columns[key]}</th>`).join('');
  const body = rows.map(row => '<tr>' + keys.map(key => `<td>${esc(row.attr[key])}</td>`).join('') + '</tr>').join('');
  return `<table><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table>`;
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 2 * 1024 * 1024) throw new Error('Manifest too large');
  const text = decodeText(bytes);
  let tags = 0;
  for (const c of text) if (c === '<' && ++tags > 12000) throw new Error('Too many manifest entries');
  const roots = Xml.parse(text).nodes, pkg = roots[0], meta = pkg?.one('metadata');
  if (roots.length !== 1 || pkg.tag !== 'package' || !meta || pkg.of('metadata').length !== 1
      || pkg.attr.xmlns && !pkg.attr.xmlns.endsWith('/nuspec.xsd')) throw new Error('Not a NuGet manifest');

  const value = (key: string) => {
    const node = meta.one(key);
    if (node?.nodes.length) throw new Error('Unexpected markup in ' + key);
    return node?.text.trim() ?? '';
  };
  const id = value('id'), version = value('version'), authors = value('authors'), description = value('description');
  if (!id || !version || !authors || !description) throw new Error('Missing NuGet package metadata');
  const html = [
    `<h1>${esc(id)} <small>${esc(version)}</small></h1>`,
    `<p>${[authors, value('license') || value('licenseUrl')].filter(Boolean).map(esc).join(' · ')}</p>`,
    `<p>${esc(description).replace(/\r?\n/g, '<br>')}</p>`,
  ];

  // An empty dependency group has meaning. Never turn a malformed entry into an empty group.
  let incomplete = false;
  function section(title: string, container: Xml | undefined, item: string, columns: Record<string, string>) {
    if (!container) return;
    const groups = container.of('group'), required = Object.keys(columns)[0];
    if (groups.length && (groups.length !== container.nodes.length || !['dependency', 'reference', 'frameworkReference'].includes(item))) {
      incomplete = true;
      return;
    }
    const parts = [`<h2>${title}</h2>`];
    for (const group of groups.length ? groups : [container]) {
      const rows = group.of(item);
      if (rows.length !== group.nodes.length || rows.some(row => !row.attr[required])) {
        incomplete = true;
        return;
      }
      if (group !== container) parts.push(`<h3>${esc(group.attr.targetFramework || 'Default group')}</h3>`);
      parts.push(rows.length ? table(rows, columns) : '<p>None declared</p>');
    }
    html.push(parts.join(''));
  }

  section('Dependencies', meta.one('dependencies'), 'dependency', { id: 'Package', version: 'Version', include: 'Include', exclude: 'Exclude' });
  section('Package files', pkg.one('files'), 'file', { src: 'Source', target: 'Target', exclude: 'Exclude' });
  section('Content files', meta.one('contentFiles'), 'files', { include: 'Include', exclude: 'Exclude', buildAction: 'Build action', copyToOutput: 'Copy to output', flatten: 'Flatten' });
  section('Assembly references', meta.one('references'), 'reference', { file: 'File' });
  section('Framework assemblies', meta.one('frameworkAssemblies'), 'frameworkAssembly', { assemblyName: 'Assembly', targetFramework: 'Framework' });
  section('Framework references', meta.one('frameworkReferences'), 'frameworkReference', { name: 'Name' });
  section('Package types', meta.one('packageTypes'), 'packageType', { name: 'Type', version: 'Version' });
  const repository = meta.one('repository');
  if (repository) html.push('<h2>Repository</h2>', table([repository], { type: 'Type', url: 'URL', branch: 'Branch', commit: 'Commit' }));
  const notes = value('releaseNotes');
  if (notes) html.push('<h2>Release notes</h2>', `<p>${esc(notes).replace(/\r?\n/g, '<br>')}</p>`);

  return {
    view: { kind: 'doc', html: html.join('') },
    facts: {
      Package: id, Version: version, Title: value('title') || undefined, Tags: value('tags') || undefined, 'Minimum NuGet': meta.attr.minClientVersion,
      Note: incomplete ? 'Some malformed sections were omitted. See the XML for details.' : undefined,
    },
    also: [{ name: 'XML', view: { kind: 'text', text, lang: 'xml' } }],
  };
};
export default open;
