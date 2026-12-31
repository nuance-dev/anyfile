import { decodeText, esc, Xml } from '../../core/bytes.ts';
import type { Open, View } from '../../core/types.ts';

interface Point { id: string; time: number | null; type: string }
interface Tier { id: string; speaker: string; category: string; type: string }
interface Event { start: number; end: number; tier: Tier; text: string }

// Only character data belongs in the transcript, never nested user metadata.
const content = (node?: Xml) => node?.kids.filter(k => typeof k === 'string').join('') ?? '';
function label(value = '') {
  if (value.length > 128) throw new Error('EXMARaLDA label too long');
  return value;
}
function unique(node: Xml, ids: Set<string>) {
  const id = label(node.attr.id);
  if (!id || ids.has(id)) throw new Error('Missing or duplicate EXMARaLDA ID');
  ids.add(id);
  return id;
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 << 20) throw new Error('EXMARaLDA transcript exceeds 8 MiB');
  const xml = decodeText(bytes);
  let tags = 0;
  for (let i = 0; i < xml.length; i++) {
    if (xml[i] === '<' && ++tags > 240000) throw new Error('Too many EXMARaLDA elements');
  }
  if (/<!ENTITY/i.test(xml) || !xml.trimEnd().endsWith('</basic-transcription>')) throw new Error('Invalid basic transcription');
  const roots = Xml.parse(xml).nodes, root = roots[0];
  const bodies = root?.of('basic-body'), timelines = bodies?.[0]?.of('common-timeline');
  if (roots.length !== 1 || root.tag !== 'basic-transcription' || bodies.length !== 1 || timelines.length !== 1)
    throw new Error('Expected one EXMARaLDA basic transcription and timeline');

  const head = root.one('head'), speakers = new Map<string, string>(), ids = new Set<string>();
  for (const node of head?.one('speakertable')?.of('speaker') ?? []) {
    const id = unique(node, ids);
    speakers.set(id, label(content(node.one('abbreviation')).trim() || node.attr.abbreviation || id));
  }

  // Timeline order is explicit. IDs need not sort in that order, and anchors may lack a clock time.
  const points: Point[] = [], index = new Map<string, number>();
  let previous = 0, timed = 0;
  for (const node of timelines[0].of('tli')) {
    const id = unique(node, ids), value = node.attr.time;
    let time = null;
    if (value !== undefined) {
      time = Number(value);
      if (!/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value) || !Number.isFinite(time) || time < previous)
        throw new Error('Invalid EXMARaLDA time');
      previous = time;
      timed++;
    }
    index.set(id, points.length);
    points.push({ id, time, type: label(node.attr.type) });
  }

  const tiers: Tier[] = [], events: Event[] = [];
  let missing = 0;
  for (const node of bodies[0].of('tier')) {
    const id = unique(node, ids), ref = node.attr.speaker;
    if (ref && !speakers.has(ref)) missing++;
    const tier = { id, speaker: speakers.get(ref) ?? label(ref), category: label(node.attr.category), type: label(node.attr.type) };
    tiers.push(tier);
    for (const event of node.of('event')) {
      const start = index.get(event.attr.start), end = index.get(event.attr.end);
      if (start === undefined || end === undefined || start >= end) throw new Error('Invalid EXMARaLDA event interval');
      if (events.length >= 50000) throw new Error('Too many EXMARaLDA events');
      events.push({ start, end, tier, text: content(event) });
    }
  }
  if (!events.some(e => e.text.trim())) throw new Error('No EXMARaLDA event text');
  events.sort((a, b) => a.start - b.start);
  const facts = { Tiers: tiers.length, Events: events.length, 'Timeline points': points.length, 'Timed points': timed,
    ...(missing ? { 'Unresolved speaker IDs (tiers)': missing } : {}) };
  const table: View = { kind: 'table', sheets: [{ name: 'Events', header: true, rows: [
    ['Start ID', 'End ID', 'Start (s)', 'End (s)', 'Speaker', 'Tier', 'Category', 'Type', 'Text'],
    ...events.map(({ start, end, tier, text }) => [points[start].id, points[end].id, points[start].time, points[end].time,
      tier.speaker, tier.id, tier.category, tier.type, text]),
  ] }, { name: 'Timeline', header: true, rows: [
    ['Point', 'Time (s)', 'Type'], ...points.map(p => [p.id, p.time, p.type]),
  ] }] };
  // Keep long or very sparse transcripts in the virtualized event table.
  if (tiers.length > 6 || points.length * tiers.length > 4000 || xml.length > 1000000) return { view: table, facts };
  const title = content(head?.one('meta-information')?.one('transcription-name')).trim();
  const view = score(title, points, tiers, events);
  return view ? { view, facts, also: [{ name: 'Events', view: table }] } : { view: table, facts };
};
export default open;

function score(title: string, points: Point[], tiers: Tier[], events: Event[]): View | undefined {
  let html = title ? `<h2 dir="auto">${esc(title)}</h2>` : '';
  html += '<table dir="ltr"><thead><tr><th>Time</th>';
  for (const t of tiers) {
    const kind = t.type === 't' ? 'Speech' : t.type === 'a' ? 'Annotation' : t.type === 'd' ? 'Description' : t.type;
    html += `<th scope="col">${esc(t.speaker || t.id)}<small>${esc([kind, t.category].filter(Boolean).join(' · '))}</small></th>`;
  }
  html += '</tr></thead><tbody>';
  const until = new Map<Tier, number>();
  let next = 0;
  for (const [i, p] of points.entries()) {
    html += `<tr><th scope="row">${p.time === null ? esc(p.id) : `${p.type === 'intp' ? '≈' : ''}${p.time} s<small>${esc(p.id)}</small>`}</th>`;
    if (i === points.length - 1) {
      html += `<td colspan="${tiers.length}"></td></tr>`;
      break;
    }
    for (const tier of tiers) {
      const e = events[next];
      if (e?.start === i && e.tier === tier) {
        // Same-tier overlap cannot be represented by row spans. Preserve both events in the table.
        if (i < (until.get(tier) ?? 0)) return;
        html += `<td rowspan="${e.end - i}" class="${tier.type === 't' ? 'speech' : 'note'}" dir="auto">${esc(e.text)}</td>`;
        until.set(tier, e.end);
        next++;
      } else if (i >= (until.get(tier) ?? 0)) html += '<td></td>';
    }
    if (events[next]?.start === i) return;
    html += '</tr>';
  }
  return { kind: 'doc', html: html + '</tbody></table>', css: `
    table{width:100%;border-collapse:collapse} th,td{padding:.65em .8em;text-align:start;vertical-align:top;overflow-wrap:anywhere}
    tr>th:first-child{padding-inline-start:0}
    th small{display:block;font-size:.8em;opacity:.72;font-weight:400}
    tbody th{font-variant-numeric:tabular-nums;width:6em;font-size:.9em}
    td.speech,td.note{white-space:pre-wrap;min-width:8em;border-inline-start:3px solid #30887e;background:#30887e12}
    td.note{border-inline-start-color:#9576bc;background:#9576bc0e;font-size:.92em}
  ` };
}
