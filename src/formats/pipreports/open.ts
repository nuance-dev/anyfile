import type { Bytes, Cell, Open } from '../../core/types.ts';

type ObjectMap = Record<string, unknown>;
const object = (x: unknown): x is ObjectMap => x !== null && typeof x === 'object' && !Array.isArray(x);
const text = (x: unknown) => typeof x === 'string' && x.trim() ? x.trim() : null;
const flag = (x: unknown) => typeof x === 'boolean' ? x : null;
const normalized = (name: string) => name.toLowerCase().replace(/[-_.]+/g, '-');

// Bound structural work before JSON.parse, even for tiny objects or deeply nested arrays.
function parse(bytes: Bytes) {
  if (bytes.length > 16 * 1024 * 1024) throw Error('This pip report exceeds 16 MiB.');
  const s = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  let depth = 0, tokens = 0, quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted && c === '\\') { i++; continue; }
    if (c === '"') quoted = !quoted;
    if (quoted) continue;
    if (c === '{' || c === '[') { depth++; tokens++; }
    if (c === '}' || c === ']') depth--;
    if (c === ',') tokens++;
    if (depth > 64 || tokens > 400_000) throw Error('This pip report is too complex.');
  }
  const data: unknown = JSON.parse(s);
  if (!object(data) || data.version !== '1' || !text(data.pip_version) || !object(data.environment))
    throw Error('Expected a version 1 pip report.');
  return { data, environment: data.environment };
}

const open: Open = (id, { bytes }) => {
  const inspect = id === 'pip-inspect';
  const { data, environment } = parse(bytes);
  const items = inspect ? data.installed : data.install;
  if (!Array.isArray(items) || (inspect ? 'install' : 'installed') in data) throw Error('Wrong pip report type.');
  if (items.length > 10_000) throw Error('Too many pip packages.');

  const packages: Cell[][] = [['Package', 'Version', inspect ? 'Requested flag' : 'Requested',
    ...(inspect ? ['Installer', 'Editable'] : ['Direct URL reference', 'Yanked', 'Requested extras']),
    'Requires Python', 'License', 'Summary']];
  const requirements: Cell[][] = [['Package', 'Version', 'Declared requirement', 'Version by name in report']];
  const markers: Cell[][] = [['Environment marker', 'Value']];
  const versions = new Map<string, string>();
  let skipped = 0, incomplete = 0, hidden = 0;
  for (const item of items) {
    if (!object(item) || !object(item.metadata)) { skipped++; continue; }
    const m = item.metadata, name = text(m.name), version = text(m.version);
    if (!name || !version || name.length > 200 || version.length > 200 ||
        !/^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/i.test(name)) { skipped++; continue; }
    const key = normalized(name), previous = versions.get(key);
    versions.set(key, previous && previous !== version ? 'Multiple versions' : version);

    let details: Cell[];
    if (inspect) {
      const source = item.direct_url;
      const dir = object(source) && object(source.dir_info) ? source.dir_info : null;
      details = [text(item.installer), dir ? flag(dir.editable) : null];
    } else {
      const extras = item.requested_extras;
      if (Array.isArray(extras) && extras.length > 256) throw Error('Too many requested extras.');
      const valid = Array.isArray(extras) && extras.every(e => text(e) !== null);
      if (extras !== undefined && !valid) incomplete++;
      details = [flag(item.is_direct), flag(item.is_yanked), valid ? extras.join(', ') : null];
    }
    packages.push([name, version, flag(item.requested), ...details, text(m.requires_python),
      text(m.license_expression) ?? text(m.license), text(m.summary)]);

    if (m.requires_dist === undefined) continue;
    if (!Array.isArray(m.requires_dist)) { incomplete++; continue; }
    if (requirements.length - 1 + m.requires_dist.length > 50_000) throw Error('Too many declared requirements.');
    for (const entry of m.requires_dist) {
      const requirement = text(entry);
      if (!requirement) { incomplete++; continue; }
      // Direct references can contain credentials or local paths.
      const at = requirement.indexOf('@');
      if (at >= 0) hidden++;
      requirements.push([name, version, at < 0 ? requirement : requirement.slice(0, at).trimEnd() + ' @ [omitted]']);
    }
  }
  if (items.length && packages.length === 1) throw Error('No readable pip package records.');
  // Match names only. Optional extras, version constraints and markers are not evaluated.
  for (let i = 1; i < requirements.length; i++) {
    const row = requirements[i], target = /^[a-z0-9][a-z0-9._-]*/i.exec(String(row[2]))?.[0];
    row.push(target ? versions.get(normalized(target)) ?? null : null);
  }
  for (const [key, value] of Object.entries(environment)) {
    if (markers.length > 100) throw Error('Too many pip environment markers.');
    if (typeof value === 'string') markers.push([key, value]);
    else incomplete++;
  }

  const sheets = [{ name: inspect ? 'Installed' : 'Selected', rows: packages, header: true }];
  if (requirements.length > 1) sheets.push({ name: 'Requirements', rows: requirements, header: true });
  if (markers.length > 1) sheets.push({ name: 'Environment', rows: markers, header: true });
  return { view: { kind: 'table', sheets }, facts: {
    pip: text(data.pip_version)!, Packages: packages.length - 1,
    'Declared requirements': requirements.length - 1,
    ...(inspect ? {} : { Selection: 'May include a dry run' }),
    ...(skipped && { 'Skipped package records': skipped }),
    ...(incomplete && { 'Unreadable fields or entries': incomplete }),
    ...(hidden && { 'Requirement URLs omitted': hidden }),
  } };
};

export default open;
