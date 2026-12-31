import type { Open, View } from '../../core/types.ts';

type Fields = Map<string, string[]>;
const kinds = new Map([
  ['depends', 'Runtime'], ['optdepends', 'Optional'], ['makedepends', 'Build'], ['checkdepends', 'Test'],
  ['provides', 'Provides'], ['conflicts', 'Conflicts'], ['replaces', 'Replaces'],
]);

// A colon within a version is an epoch. Only a colon followed by a space
// separates an optional dependency from its description.
function relation(kind: string, value: string) {
  const split = kind === 'optdepends' ? value.indexOf(': ') : -1;
  const target = split < 0 ? value : value.slice(0, split);
  const match = /^([^<>=\s]+)(>=|<=|=|>|<)([^\s<>=]+)$/.exec(target);
  return [match?.[1] ?? target, match ? match[2] + ' ' + match[3] : '', split < 0 ? '' : value.slice(split + 2)];
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 1024 * 1024) throw new Error('Source manifest too large');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  let lines = 1;
  for (const c of text) if (c === '\n' && ++lines > 10000) throw new Error('Too many manifest lines');
  const base: Fields = new Map(), packages = new Map<string, Fields>(), declarations: string[][] = [];
  let name = '', current = base;
  for (const raw of text.split('\n')) {
    if (raw.length > 4096) throw new Error('Manifest line too long');
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const assignment = /^([a-z][a-z0-9_+-]*)[ \t]+=(?:[ \t]+(.*))?$/.exec(line);
    if (!assignment) throw new Error('Invalid SRCINFO assignment');
    const [, key, value = ''] = assignment;
    if (key === 'pkgbase' || key === 'pkgname') {
      if (!/^[a-z0-9@_+][a-z0-9@._+-]*$/i.test(value) || value.length > 256) throw new Error('Invalid package name');
      if (key === 'pkgbase') {
        if (name) throw new Error('Duplicate package base');
        name = value;
      } else {
        if (!name || packages.has(value)) throw new Error('Invalid package section');
        if (packages.size >= 128) throw new Error('Too many split packages');
        current = new Map();
        packages.set(value, current);
      }
      declarations.push([key, value, '', '']);
      continue;
    }
    if (!name) throw new Error('Missing package base');
    if (current !== base && /^(pkgver|pkgrel|epoch|validpgpkeys|noextract|source|makedepends|checkdepends|[a-z0-9]+sums)(_|$)/.test(key)) {
      throw new Error('Base field in a package section');
    }
    const values = current.get(key) ?? [];
    if (values.length && /^(pkgver|pkgrel|epoch)$/.test(key)) throw new Error('Duplicate version component');
    if (value) values.push(value);
    else values.length = 0;
    current.set(key, values);
    declarations.push(['', '', key, value]);
  }
  const ver = base.get('pkgver')?.[0], rel = base.get('pkgrel')?.[0], epoch = base.get('epoch')?.[0];
  if (!packages.size || !ver || !rel || !/^\d+(?:\.\d+)?$/.test(rel) || (epoch && !/^\d+$/.test(epoch))) {
    throw new Error('Missing package or invalid version');
  }
  const version = (epoch ? epoch + ':' : '') + ver + '-' + rel;
  // Bound inherited fields before expanding them across split packages.
  if (packages.size * bytes.length > 8 * 1024 * 1024 || packages.size * declarations.length > 30000) {
    throw new Error('Too many inherited package fields');
  }
  const summary: string[][] = [], relations: string[][] = [], build: string[][] = [];
  function add(rows: string[][], pkg: string, fields: Fields, isBuild: boolean) {
    const arches = new Set(fields.get('arch'));
    for (const [key, values] of fields) {
      const cut = key.indexOf('_'), kind = cut < 0 ? key : key.slice(0, cut), arch = cut < 0 ? '' : key.slice(cut + 1);
      const label = kinds.get(kind);
      if (!label || isBuild !== (kind === 'makedepends' || kind === 'checkdepends')) continue;
      if (arch && arches.size && !arches.has(arch)) continue;
      for (const value of values) rows.push([pkg, label, arch, ...relation(kind, value)]);
    }
  }
  add(build, name, base, true);
  for (const [pkg, overrides] of packages) {
    // Replacing a key replaces the entire list. An explicit empty list clears it.
    const fields = new Map([...base, ...overrides]);
    const list = (key: string) => fields.get(key)?.join(', ') ?? '';
    summary.push([pkg, version, list('arch'), list('pkgdesc'), list('license'), list('groups'), list('url')]);
    add(relations, pkg, fields, false);
  }
  const sheets: Extract<View, { kind: 'table' }>['sheets'] = [];
  function sheet(name: string, header: string[], rows: string[][]) {
    if (rows.length) sheets.push({ name, header: true, rows: [header, ...rows] });
  }
  const columns = ['Relation', 'Architecture', 'Target', 'Constraint', 'Reason'];
  sheet('Relationships', ['Package', ...columns], relations);
  sheet('Packages', ['Package', 'Version', 'Architectures', 'Description', 'License', 'Groups', 'URL'], summary);
  sheet('Build and test', ['Package base', ...columns], build);
  sheet('Declarations', ['Section', 'Name', 'Field', 'Value'], declarations);
  return {
    view: { kind: 'table', sheets },
    facts: { 'Package base': name, Version: version, Packages: packages.size },
    also: [{ name: 'Source', view: { kind: 'text', text } }],
  };
};
export default open;
