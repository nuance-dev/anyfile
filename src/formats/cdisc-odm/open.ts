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

const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('ODM snapshot too large');
  const source = decodeText(bytes);
  let tags = 0;
  for (const c of source) if (c === '<' && ++tags > 150000) throw new Error('Too many ODM tags');
  const root = Xml.parse(source).one('ODM');
  const ns = root?.tag.includes(':') ? 'xmlns:' + root.tag.split(':')[0] : 'xmlns';
  if (root?.attr[ns] !== 'http://www.cdisc.org/ns/odm/v1.3' || root.attr.FileType !== 'Snapshot')
    throw new Error('Expected a CDISC ODM 1.3 snapshot');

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
          for (const cell of row) {
            if (cell === undefined) throw new Error('Missing ODM identifier');
            remaining -= cell.length;
          }
          if (remaining < 0 || rows.length > 50000) throw new Error('ODM response table too large');
          rows.push(row);
        }
      }
    }
  }
  if (rows.length === 1) throw new Error('No readable ODM responses');
  return { view: { kind: 'table', sheets: [{ name: 'Responses', rows, header: true }] },
    facts: { 'ODM version': root.attr.ODMVersion, Responses: rows.length - 1,
      'Omitted items': omitted || undefined, Scope: 'Recorded responses only. Not for diagnostic use.' } };
};
export default open;
