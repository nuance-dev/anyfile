import type { Open } from '../../core/types.ts';

// LSIF streams vertices before the edges that use them. Keep only the graph
// needed for the symbol table, never opening document URIs or embedded source.
type Id = string | number;
interface Span {
  start: string; end: string; text: string; role: string; kind: string;
  document?: string;
}
interface Vertex {
  label: string;
  uri?: string;
  range?: Span;
  identifier?: string;
  next?: Vertex;
  moniker?: string;
  definition?: Vertex;
  targets?: Span[];
}

const kinds = ['File', 'Module', 'Namespace', 'Package', 'Class', 'Method', 'Property', 'Field', 'Constructor',
  'Enum', 'Interface', 'Function', 'Variable', 'Constant', 'String', 'Number', 'Boolean', 'Array', 'Object',
  'Key', 'Null', 'Enum member', 'Struct', 'Event', 'Operator', 'Type parameter'];
const invalid = (): never => { throw new Error('Invalid LSIF index'); };
const large = (): never => { throw new Error('LSIF index is too large'); };
function id(value: unknown): Id {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value;
  if (typeof value === 'string' && value.length && value.length <= 256) return value;
  return invalid();
}
function field(value: unknown) {
  if (typeof value !== 'string' || !value.length) return invalid();
  return value.length <= 4096 ? value : large();
}
const words = (value: unknown) => typeof value === 'string' ? value.slice(0, 4096) : '';
function position(p: { line: number; character: number }) {
  if (!p || !Number.isSafeInteger(p.line) || !Number.isSafeInteger(p.character) || p.line < 0 || p.character < 0 || p.line > 0x7fffffff || p.character > 0x7fffffff) invalid();
  return `${p.line + 1}:${p.character + 1}`;
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 32 * 1024 * 1024) large();
  const vertices = new Map<Id, Vertex>(), ids = new Set<Id>(), ranges: Vertex[] = [];
  const vertex = (key: unknown): Vertex => vertices.get(id(key)) ?? invalid();
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  let version = '', links = 0, documents = 0, resultRanges = 0;
  for (let at = 0; at < source.length;) {
    const nl = source.indexOf('\n', at), end = nl < 0 ? source.length : nl;
    if (end - at > 1024 * 1024 || ids.size >= 200_000) large();
    const line = source.slice(at, end).trim();
    at = end + 1;
    if (!line) continue;
    const record = JSON.parse(line), label = field(record?.label), key = id(record.id ?? 'line ' + at);   // some headers have no number
    if (ids.has(key)) invalid();
    ids.add(key);

    if (record.type === 'vertex') {
      const v: Vertex = { label };
      vertices.set(key, v);
      if (label === 'metaData') {
        if (record.positionEncoding && !/^utf-?16$/i.test(record.positionEncoding)) invalid();
        version ||= field(record.version);
      } else if (label === 'document') {
        v.uri = field(record.uri);
        documents++;
      } else if (label === 'moniker') {
        v.identifier = typeof record.identifier === 'string' ? record.identifier.slice(0, 4096) : '';
      } else if (label === 'resultRange') {
        resultRanges++;
      } else if (label === 'range') {
        if (ranges.length >= 50_000) large();
        const { start, end, tag } = record;
        v.range = { start: position(start), end: position(end), text: words(tag?.text), role: words(tag?.type), kind: Number.isInteger(tag?.kind) ? kinds[tag.kind - 1] ?? '' : '' };
        if (start.line > end.line || (start.line === end.line && start.character > end.character)) invalid();
        ranges.push(v);
      }
      continue;
    }
    if (record.type !== 'edge') invalid();
    if (record.outV === undefined) continue;   // a note of the program that wrote it
    const from = vertex(record.outV);
    if (label === 'next') {
      const to = vertex(record.inV ?? record.inVs?.[0]);
      if (from.next || to.label !== 'resultSet') invalid();
      from.next = to;
    } else if (label === 'moniker') {
      from.moniker = vertex(record.inV ?? record.inVs?.[0]).identifier ?? invalid();
    } else if (label === 'textDocument/definition') {
      const to = vertex(record.inV ?? record.inVs?.[0]);
      if (to.label !== 'definitionResult') invalid();
      from.definition = to;
    } else if (label === 'contains' || label === 'item') {
      const inVs: unknown[] = Array.isArray(record.inVs) ? record.inVs : [record.inV];   // one or many
      links += inVs.length;
      if (links > 300_000) large();
      for (const target of inVs) {
        const span = vertex(target).range;
        if (!span) continue; // Also used for project membership and nested results.
        if (label === 'contains') {
          if (from.uri) span.document ??= from.uri;
        } else if (from.label === 'definitionResult') {
          (from.targets ??= []).push(span);
          span.role ||= 'definition';
        } else if (from.label === 'referenceResult') {
          if (record.property === 'references') span.role ||= 'reference';
          if (record.property === 'definitions') span.role ||= 'definition';
          if (record.property === 'declarations') span.role ||= 'declaration';
        }
      }
    }
  }
  if (!version) invalid();
  if (!ranges.length) {
    const files = [...vertices.values()].filter(v => v.uri);
    if (!files.length) invalid();
    return { view: { kind: 'table', sheets: [{ name: 'Documents', header: true, rows: [['Document'], ...files.map(v => [v.uri!])] }] },
      facts: { 'LSIF version': version, Documents: files.length, Occurrences: 'None in this file' } };
  }

  const rows = [['Symbol', 'Role', 'Kind', 'Document', 'Start', 'End', 'Defined at', 'Moniker']];
  let characters = 0, omitted = 0, destinations = 0;
  for (const v of ranges) {
    const r = v.range!;
    if (!r.document) { omitted++; continue; }
    // A request on the range takes precedence over its shared result sets.
    let moniker = '', definition: Vertex | undefined, depth = 0;
    for (let node: Vertex | undefined = v; node; node = node.next) {
      if (++depth > 64) invalid();
      moniker ||= node.moniker ?? '';
      definition ??= node.definition;
    }
    const targets = definition?.targets ?? [];
    const locations: string[] = [];
    for (const t of targets) {
      if (++destinations > 200_000) large();
      if (!t.document) continue;
      characters += t.document.length + t.start.length + 3;
      if (characters > 8_000_000) large();
      locations.push(`${t.document}:${t.start}`);
    }
    characters += r.document.length + r.text.length + moniker.length + r.role.length;
    if (characters > 8_000_000) large();
    rows.push([r.text, r.role, r.kind, r.document, r.start, r.end, locations.join(', '), moniker]);
  }
  if (rows.length === 1) invalid();
  return {
    view: { kind: 'table', sheets: [{ name: 'Occurrences', header: true, rows }] },
    facts: { 'LSIF version': version, Documents: documents, Occurrences: rows.length - 1,
      Positions: '1-based line and UTF-16 column, end exclusive',
      'Ranges without a document omitted': omitted || undefined, 'Result ranges omitted': resultRanges || undefined },
  };
};
export default open;
