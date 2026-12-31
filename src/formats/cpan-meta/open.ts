import type { Open } from '../../core/types.ts';
import { also, esc, grid, mono, page, row } from '../project-files/kit.ts';

const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const scalar = (v: unknown) => typeof v === 'string' || Number.isFinite(v) ? String(v) : '';
// A single string is a one-element list under the CPAN spec.
function labels(v: unknown) {
  if (typeof v === 'string') return v;
  return Array.isArray(v) && v.length <= 1000 && v.every(x => typeof x === 'string' && x) ? v.join(', ') : '';
}

// CPAN::Meta::Spec 2. Read only the declared data, never a distribution's configuration scripts.
const open: Open = (_, { bytes }) => {
  if (bytes.length > 1024 * 1024) throw new Error('CPAN metadata exceeds 1 MiB');
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const m: unknown = JSON.parse(source);
  if (!isMap(m) || !isMap(m['meta-spec']) || scalar(m['meta-spec'].version) !== '2' ||
      typeof m.name !== 'string' || !m.name || !scalar(m.version) || typeof m.abstract !== 'string' ||
      typeof m.generated_by !== 'string' || typeof m.release_status !== 'string')
    throw new Error('Expected CPAN Meta Spec 2');
  const authors = labels(m.author), licences = labels(m.license);
  const flag = typeof m.dynamic_config === 'boolean' ? Number(m.dynamic_config) : m.dynamic_config;
  const dynamic = flag === 1 || flag === '1';
  if (!authors || !licences || (!dynamic && flag !== 0 && flag !== '0'))
    throw new Error('Invalid CPAN distribution fields');

  let skipped = 0, remaining = 2500;
  // Bound both the number of rendered records and the labels repeated for every prerequisite.
  function entries(value: unknown) {
    if (value === undefined) return [];
    if (!isMap(value)) { skipped++; return []; }
    const items = Object.entries(value);
    remaining -= items.length;
    if (remaining < 0) throw new Error('Too many CPAN metadata entries');
    return items;
  }
  function prerequisites(value: unknown) {
    const rows: string[] = [];
    for (const [phase, relations] of entries(value)) {
      for (const [relation, packages] of entries(relations)) {
        for (const [name, v] of entries(packages)) {
          const range = scalar(v);
          if (!name || !range || !phase || !relation || phase.length > 64 || relation.length > 64) { skipped++; continue; }
          const version = range === '0' ? 'Any' : /^[v\d]/.test(range) ? '≥ ' + range : range;
          rows.push(row(esc(phase) + ' <span class="sub">' + esc(relation) + '</span>', mono(name), mono(version)));
        }
      }
    }
    return grid(rows, ['Phase and relationship', 'Module', 'Version range']);
  }

  let html = `<h1>${esc(m.name)} <span class="sub">${esc(m.version)}</span></h1><p class="lede">${esc(m.abstract)}</p>`;
  html += `<p class="sub">${esc(authors)} · ${esc(m.release_status)} · ${esc(licences)}</p>`;
  if (typeof m.description === 'string') html += `<p>${esc(m.description)}</p>`;
  const provided: string[] = [];
  for (const [name, detail] of entries(m.provides)) {
    if (!name || !isMap(detail) || typeof detail.file !== 'string' || !detail.file) { skipped++; continue; }
    provided.push(row(mono(name), mono(scalar(detail.version)), mono(detail.file)));
  }
  if (provided.length) html += '<h2>Provides</h2>' + grid(provided, ['Module', 'Version', 'File']);
  const prereqs = prerequisites(m.prereqs);
  if (prereqs || dynamic) html += '<h2>Declared prerequisites</h2>';
  if (dynamic) html += '<p>Configuration may change these prerequisites.</p>';
  html += prereqs;
  const features: string[] = [];
  for (const [name, feature] of entries(m.optional_features)) {
    if (!isMap(feature) || typeof feature.description !== 'string' || !isMap(feature.prereqs)) { skipped++; continue; }
    features.push(`<h3>${esc(name)}</h3><p>${esc(feature.description)}</p>` + prerequisites(feature.prereqs));
  }
  if (features.length) html += '<h2>Optional features</h2>' + features.join('');
  return {
    view: page(html, '.doc { overflow-wrap: anywhere; } .doc th { overflow-wrap: normal; } .doc td:first-child .sub { display: inline-block; max-width: 100%; }'),
    facts: { Distribution: m.name, Version: scalar(m.version), Generator: m.generated_by, 'Entries skipped': skipped || undefined },
    also: also(source, 'json'),
  };
};
export default open;
