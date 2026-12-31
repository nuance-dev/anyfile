import type { Open, View } from '../../core/types.ts';

type Obj = Record<string, unknown>;
type Card = Extract<View, { kind: 'cards' }>['cards'][number];
type Facts = Record<string, string | number>;
const object = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown) => typeof v === 'string' ? v : '';

function values(v: unknown): Obj[] {
  if (v == null) return [];
  if (!object(v)) throw new Error('Expected an object map');
  const items: Obj[] = [];
  for (const key in v) {
    const item = v[key];
    if (items.length >= 256 || !object(item)) throw new Error('Invalid or oversized object map');
    items.push(item);
  }
  return items;
}

function labels(v: unknown) {
  if (!object(v)) return '';
  const names: string[] = [];
  for (const key in v) if (v[key] === true) {
    if (names.length >= 64) throw new Error('Too many labels');
    names.push(key);
  }
  return names.join(', ');
}

function line(card: Card, label: string, value: unknown) {
  if (typeof value !== 'string' || !value.trim()) return;
  if (value.length > 8192 || label.length > 512 || card.lines.length >= 512) throw new Error('Card too large');
  card.lines.push([label, value]);
}

// RFC 9553, sections 2.2 and 2.5. Names and addresses share the same
// separator rules. Keep unordered components individually labelled.
function formatted(field: Obj) {
  if (text(field.full)) return text(field.full);
  if (!Array.isArray(field.components)) return '';
  if (field.components.length > 128) throw new Error('Too many components');
  const ordered = field.isOrdered === true;
  const separator = typeof field.defaultSeparator === 'string' ? field.defaultSeparator : ' ';
  let out = '', between = '';
  for (const c of field.components) {
    if (!object(c) || !text(c.kind) || typeof c.value !== 'string') throw new Error('Invalid component');
    if (c.kind === 'separator') { between = c.value; continue; }
    out += ordered ? between + c.value : (out ? '\n' : '') + text(c.kind) + ': ' + c.value;
    if (out.length > 8192) throw new Error('Too many component characters');
    between = separator;
  }
  return out;
}

function contact(o: Obj, facts: Facts): Card {
  if (o['@type'] !== 'Card' || o.version !== '1.0') throw new Error('Expected JSContact 1.0');
  const name = object(o.name) ? formatted(o.name) : '';
  const card: Card = { title: 'Contact', lines: [] };
  if (name && object(o.name) && (o.name.full || o.name.isOrdered === true)) card.title = name;
  else line(card, 'Name', name);
  for (const n of values(o.nicknames)) line(card, 'Nickname', n.name);
  for (const t of values(o.titles)) line(card, t.kind === 'role' ? 'Role' : 'Title', t.name);
  for (const org of values(o.organizations)) line(card, 'Organisation', org.name);
  function labelled(label: string, item: Obj, value: unknown) {
    const detail = [text(item.label), labels(item.contexts), labels(item.features)].filter(Boolean).join(', ');
    line(card, detail ? label + ' · ' + detail : label, value);
  }
  for (const e of values(o.emails)) labelled('Email', e, e.address);
  for (const p of values(o.phones)) labelled('Phone', p, p.number);
  for (const a of values(o.addresses)) {
    labelled('Address', a, formatted(a));
    line(card, 'Coordinates', a.coordinates);
    line(card, 'Time zone', a.timeZone);
    line(card, 'Country', a.countryCode);
  }
  for (const s of values(o.onlineServices)) labelled('Online', s, [text(s.service), text(s.user), text(s.uri)].filter(Boolean).join(' · '));
  for (const l of values(o.links)) labelled('Link', l, l.uri);
  line(card, 'Keywords', labels(o.keywords));
  for (const n of values(o.notes)) line(card, 'Note', n.note);
  if (!name && !card.lines.length) throw new Error('No contact details');
  if (o.anniversaries) facts.Anniversaries = 'Not shown';
  if (o.media) facts.Media = 'Not loaded';
  if (o.localizations) facts.Localizations = 'Base values shown';
  return card;
}

// RFC 8984 dates are wall times, except updated, which is always UTC.
function date(v: unknown, utc = false) {
  const s = text(v), m = /^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):([0-5]\d):([0-5]\d|60)(\.\d*[1-9])?(Z?)$/.exec(s);
  if (!m || !!m[6] !== utc || !Number.isFinite(Date.parse(m[1])) || new Date(m[1]).toISOString().slice(0, 10) !== m[1]) throw new Error('Invalid JSCalendar date');
  return s;
}

function duration(v: unknown) {
  const m = /^P(?=\d|T\d)(?:(\d+)W)?(?:(\d+)D)?(?:T(?=\d)(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d*[1-9])?)S)?)?$/.exec(text(v));
  if (!m) throw new Error('Invalid JSCalendar duration');
  return m.slice(1).map((n, i) => n && n + ' ' + ['wk', 'd', 'h', 'min', 's'][i]).filter(Boolean).join(' ');
}

function entry(o: Obj, facts: Facts): Card {
  const event = o['@type'] === 'Event';
  if ((!event && o['@type'] !== 'Task') || !text(o.uid)) throw new Error('Expected an event or task');
  date(o.updated, true);
  const card: Card = { title: text(o.title) || (event ? 'Event' : 'Task'), lines: [] };
  const when = (v: unknown) => o.showWithoutTime === true ? date(v).slice(0, 10) : date(v).replace('T', ' ').replace(/:00$/, '');
  if (event || o.start != null) line(card, 'Starts', when(o.start));
  if (!event && o.due != null) line(card, 'Due', when(o.due));
  line(card, 'Time zone', o.timeZone);
  const span = event ? o.duration : o.estimatedDuration;
  if (span != null) line(card, event ? 'Duration' : 'Estimate', duration(span));
  line(card, 'Status', event ? o.status : o.progress);
  if (!event && typeof o.percentComplete === 'number' && Number.isInteger(o.percentComplete) && o.percentComplete >= 0 && o.percentComplete <= 100)
    line(card, 'Complete', o.percentComplete + '%');
  for (const l of values(o.locations)) {
    const label = l.relativeTo === 'end' ? 'Ends at' : l.relativeTo === 'start' ? 'Starts at' : 'Location';
    line(card, label, [text(l.name), text(l.description), text(l.coordinates), text(l.timeZone)].filter(Boolean).join('\n'));
  }
  for (const l of values(o.virtualLocations)) line(card, text(l.name) || 'Online', l.uri);
  for (const p of values(o.participants)) {
    const roles = labels(p.roles);
    line(card, roles ? roles[0].toUpperCase() + roles.slice(1) : 'Participant', [text(p.name), text(p.email), text(p.participationStatus)].filter(Boolean).join(' · '));
  }
  if (o.recurrenceRules || o.recurrenceOverrides || o.excludedRecurrenceRules) {
    line(card, 'Recurrence', 'Base entry only');
    facts.Recurrence = 'Rules and overrides not expanded';
  }
  if (o.descriptionContentType && !/^text\/plain\b/i.test(text(o.descriptionContentType))) facts.Description = 'Shown as plain text';
  if (o.links) facts.Links = 'Not loaded';
  if (o.alerts) facts.Alerts = 'Not shown';
  if (o.localizations) facts.Localizations = 'Base values shown';
  line(card, 'Description', o.description);
  if (!card.lines.length && !text(o.title)) throw new Error('No calendar details');
  return card;
}

const open: Open = (id, { bytes }) => {
  if (bytes.length > 4 * 1024 * 1024) throw new Error('File too large');
  const root: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (!object(root) || !text(root.uid)) throw new Error('Expected an object with a UID');
  const facts: Facts = {}, cards: Card[] = [];
  if (id === 'jscontact') cards.push(contact(root, facts));
  else if (root['@type'] === 'Group') {
    date(root.updated, true);
    if (!Array.isArray(root.entries) || root.entries.length > 4096) throw new Error('Invalid calendar group size');
    if (text(root.title).length > 1024) throw new Error('Group title too long');
    if (text(root.title)) facts.Calendar = text(root.title);
    for (const item of root.entries) {
      if (object(item) && (item['@type'] === 'Task' || item['@type'] === 'Event')) cards.push(entry(item, facts));
    }
    if (!cards.length) throw new Error('No events or tasks');
    if (cards.length !== root.entries.length) facts['Skipped entries'] = root.entries.length - cards.length;
  } else cards.push(entry(root, facts));
  if (cards.some(c => (c.title?.length ?? 0) > 1024)) throw new Error('Title too long');
  return { view: { kind: 'cards', cards }, facts };
};
export default open;
