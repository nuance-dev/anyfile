import { decodeText, Xml } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';

// Only scalar ItemData* elements have their response in the text node.
const scalar = new Set(['URI', 'Any', 'Boolean', 'String', 'Integer', 'Float', 'Double',
  'Date', 'Time', 'Datetime', 'PartialDate', 'PartialTime', 'PartialDatetime', 'DurationDatetime',
  'IntervalDatetime', 'IncompleteDate', 'IncompleteTime', 'IncompleteDatetime']);

const translated = (x?: Xml) => x?.one('TranslatedText')?.text;
const indexed = (x: Xml, tag: string) => new Map(x.of(tag).map(n => [n.attr.OID, n]));
const label = (node: Xml, kind: string, defs?: Map<string, Xml>) => {
  const oid = node.attr[kind + 'OID'], repeat = node.attr[kind + 'RepeatKey'];
  const name = defs?.get(oid)?.attr.Name || oid;
  return repeat ? name + ' #' + repeat : name;
};

function metadata(version: Xml) {
  const codes = new Map<string, Map<string, string>>();
  for (const list of version.of('CodeList')) {
    const entries = new Map<string, string>();
    for (const item of list.of('CodeListItem')) {
      const text = translated(item.one('Decode'));
      if (text) entries.set(item.attr.CodedValue, text);
    }
    codes.set(list.attr.OID, entries);
  }
  const items = new Map<string, { question: string; choices?: Map<string, string> }>();
  for (const item of version.of('ItemDef')) {
    const question = translated(item.one('Question')) || item.attr.Name || item.attr.OID;
    const list = item.one('CodeListRef')?.attr.CodeListOID;
    items.set(item.attr.OID, { question, choices: list ? codes.get(list) : undefined });
  }
  return { events: indexed(version, 'StudyEventDef'), forms: indexed(version, 'FormDef'),
    groups: indexed(version, 'ItemGroupDef'), items };
}

// Dataset-XML keeps plain tables in the same wrapper: one record per group, without subjects or visits.
function datasets(root: Xml) {
  const sheets: { name: string; rows: string[][]; header: true }[] = [], byName = new Map<string, { columns: Map<string, number>; rows: string[][] }>();
  let cells = 0;
  for (const data of [...root.of('ClinicalData'), ...root.of('ReferenceData')]) for (const group of data.of('ItemGroupData')) {
    const oid = group.attr.ItemGroupOID ?? 'Records';
    if (!byName.has(oid)) byName.set(oid, { columns: new Map(), rows: [] });
    const { columns, rows } = byName.get(oid)!, row: string[] = [];
    for (const item of group.nodes) {
      const name = item.attr.ItemOID, tag = item.tag.split(':').pop()!;
      if (!name || !tag.startsWith('ItemData')) continue;
      if (!columns.has(name)) columns.set(name, columns.size);
      row[columns.get(name)!] = tag === 'ItemData' ? item.attr.Value ?? '' : item.text;
      if (++cells > 400000 || columns.size > 2000) throw new Error('ODM dataset too large');
    }
    rows.push(row);
  }
  for (const [oid, { columns, rows }] of byName) {
    if (sheets.length >= 200) break;
    // IT.AE.AESEQ in the group IG.AE reads better as AESEQ.
    const titles = [...columns.keys()].map(c => c.split('.').pop() || c);
    const unique = new Set(titles).size === titles.length ? titles : [...columns.keys()];
    sheets.push({ name: oid.replace(/^IG\./, ''), header: true, rows: [unique, ...rows.map(r => Array.from(unique, (_, i) => r[i] ?? ''))] });
  }
  return sheets;
}

// A study's forms as they were designed. Many files carry only these.
function questions(root: Xml) {
  const rows = [['Form', 'Group', 'Question', 'Name', 'Type', 'Required', 'Choices', 'Study']];
  for (const study of root.of('Study')) {
    const name = study.one('GlobalVariables')?.one('StudyName')?.text.trim() || study.attr.OID || '';
    for (const version of study.of('MetaDataVersion')) {
      const forms = indexed(version, 'FormDef'), groups = indexed(version, 'ItemGroupDef'), items = indexed(version, 'ItemDef');
      const { items: asked } = metadata(version), used = new Set<string>();
      const add = (form: string, group: Xml) => {
        used.add(group.attr.OID);
        for (const ref of group.of('ItemRef')) {
          const oid = ref.attr.ItemOID, item = items.get(oid), ask = asked.get(oid);
          if (rows.length > 50000) throw new Error('ODM study too large');
          rows.push([form, group.attr.Name ?? group.attr.OID ?? '', ask?.question ?? oid ?? '', item?.attr.Name ?? '', item?.attr.DataType ?? '',
            ref.attr.Mandatory ?? '', [...ask?.choices?.values() ?? []].join(' · ').slice(0, 2000), name]);
        }
      };
      for (const form of forms.values()) for (const ref of form.of('ItemGroupRef')) {
        const group = groups.get(ref.attr.ItemGroupOID);
        if (group) add(form.attr.Name ?? form.attr.OID ?? '', group);
      }
      for (const [oid, group] of groups) if (!used.has(oid)) add('', group);
    }
  }
  return rows;
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('ODM snapshot too large');
  const source = decodeText(bytes);
  let tags = 0;
  for (const c of source) if (c === '<' && ++tags > 150000) throw new Error('Too many ODM tags');
  const root = Xml.parse(source).one('ODM');
  const ns = root?.tag.includes(':') ? 'xmlns:' + root.tag.split(':')[0] : 'xmlns';
  if (!/^http:\/\/www\.cdisc\.org\/ns\/odm\/v1\.[23]$/.test(root?.attr[ns] ?? '') || !root || root.attr.FileType !== 'Snapshot')
    throw new Error('Expected a CDISC ODM snapshot');

  // Bound nested text and repeated labels before joining them into rows.
  function check(node: Xml, depth: number) {
    if (depth > 40 || node.attr.TransactionType) throw new Error('Unsupported ODM structure or transaction');
    for (const value of Object.values(node.attr)) if (value.length > 16384) throw new Error('Oversized ODM field');
    for (const child of node.nodes) check(child, depth + 1);
  }
  check(root, 0);

  const studies = new Map<string, { units: Map<string, string>; versions: Map<string, ReturnType<typeof metadata>> }>();
  for (const study of root.of('Study')) {
    const units = new Map<string, string>();
    for (const unit of study.one('BasicDefinitions')?.of('MeasurementUnit') ?? [])
      units.set(unit.attr.OID, translated(unit.one('Symbol')) || unit.attr.Name);
    const versions = new Map(study.of('MetaDataVersion').map(v => [v.attr.OID, metadata(v)]));
    studies.set(study.attr.OID, { units, versions });
  }

  const rows = [['Subject', 'Event', 'Form', 'Group', 'Question', 'Response', 'Unit', 'Code', 'Study', 'Version', 'Item OID']];
  let omitted = 0, remaining = 8000000;
  for (const data of root.of('ClinicalData')) {
    const { StudyOID, MetaDataVersionOID } = data.attr;
    const study = studies.get(StudyOID), defs = study?.versions.get(MetaDataVersionOID);
    for (const subject of data.of('SubjectData')) for (const event of subject.of('StudyEventData')) {
      const visit = label(event, 'StudyEvent', defs?.events);
      for (const form of event.of('FormData')) for (const group of form.of('ItemGroupData')) {
        const formName = label(form, 'Form', defs?.forms), groupName = label(group, 'ItemGroup', defs?.groups);
        for (const item of group.nodes) {
          const tag = item.tag.split(':').pop()!;
          if (!tag.startsWith('ItemData')) continue;
          const { ItemOID, IsNull, Value, MeasurementUnitOID } = item.attr;
          const def = defs?.items.get(ItemOID), unit = MeasurementUnitOID || item.one('MeasurementUnitRef')?.attr.MeasurementUnitOID;
          const value = tag === 'ItemData' ? Value : item.text;
          if (!ItemOID || (tag !== 'ItemData' && !scalar.has(tag.slice(8))) || (IsNull !== 'Yes' && value === undefined)) {
            omitted++;
            continue;
          }
          const decoded = IsNull === 'Yes' ? undefined : def?.choices?.get(value);
          const row = [subject.attr.SubjectKey, visit, formName, groupName, def?.question || ItemOID,
            IsNull === 'Yes' ? '(null)' : decoded ?? value, unit ? study?.units.get(unit) || unit : '',
            decoded ? value : '', StudyOID, MetaDataVersionOID, ItemOID];
          for (const cell of row) remaining -= (cell ?? '').length;
          if (remaining < 0 || rows.length > 50000) throw new Error('ODM response table too large');
          rows.push(row.map(cell => cell ?? ''));
        }
      }
    }
  }
  const plan = questions(root), sheets = datasets(root);
  if (rows.length > 1) sheets.push({ name: 'Responses', rows, header: true });
  if (plan.length > 1) sheets.push({ name: 'Questions', rows: plan, header: true });
  if (!sheets.length) throw new Error('No readable ODM forms or responses');
  return { view: { kind: 'table', sheets },
    facts: { 'ODM version': root.attr.ODMVersion, Responses: rows.length - 1 || undefined,
      'Omitted items': omitted || undefined, Records: rows.length > 1 || plan.length > 1 ? undefined : sheets.reduce((n, s) => n + s.rows.length - 1, 0), Scope: rows.length === 1 && plan.length === 1 ? 'Tables of a study. Not for diagnostic use.' : rows.length > 1 ? 'Recorded responses and the questions. Not for diagnostic use.' : 'The questions of a study, no answers in this file.' } };
};
export default open;
