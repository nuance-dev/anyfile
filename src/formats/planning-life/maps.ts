// What each mind map program writes, read into the shared tree of mind.ts.
import { Xml, Zip, decodeText } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { html as rich, type Run } from '../diagrams/ink.ts';
import { bplist } from '../sketch-xd/plist.ts';
import { mind, type Node, type Picture, type Sheet, type Tie } from './mind.ts';
import { data, picture, zipped } from './kit.ts';

type Any = Record<string, any>;
const hex = (c: unknown) => { const s = String(c ?? '').trim(); return /^#[\da-f]{6}/i.test(s) ? s.slice(0, 7) : /^#[\da-f]{3}$/i.test(s) ? s : undefined; }, tidy = (s: string) => s.replace(/[ \t\r\f]+/g, ' ').replace(/ ?\n ?/g, '\n').trim();
const G = '#3a9d5d', R = '#d64545', O = '#e8912d', B = '#3b7dd8', V = '#8b5fc7', S = '#7b8591';
/** Marks both XMind and FreeMind know, by the name in the file. */
function mark(id: string): { t: string; c: string } | null {
  let m = /^(?:priority|full)-(\d)$/.exec(id); if (m) return { t: m[1], c: [S, R, O, B, G, V, '#c65b9b', S, S, S][+m[1]] }; if (/^task-(done|\ddone)|^(button_ok|yes-tick|symbol-right|c_simbol-right|c_symbol_like)$/.test(id)) return { t: id === 'task-done' || !/task/.test(id) ? '✓' : '◔', c: G };
  m = /^task-(start|\d|oct|quarter|3oct|half|5oct|3quar|7oct)/.exec(id); if (m) return { t: '◔', c: B }; m = /^(?:star|flag|people|tag)-(\w+)$/.exec(id); if (m) { const c = { red: R, orange: O, yellow: '#dcae1d', green: G, blue: B, purple: V, dark: '#444', gray: S, grey: S }[m[1].replace(/^dark-/, '')] ?? S; return { t: id[0] === 's' ? '★' : id[0] === 'f' ? '⚑' : id[0] === 't' ? '◆' : '●', c }; }
  const f: Record<string, [string, string]> = { button_cancel: ['✕', R], 'symbol-wrong': ['✕', R], 'c_symbol_dislike': ['✕', R], no: ['–', R], stop: ['–', R], closed: ['–', R], yes: ['!', R], 'symbol-exclam': ['!', O], 'symbol-attention': ['!', O], messagebox_warning: ['!', O], clanbomber: ['!', R], help: ['?', B], 'symbol-question': ['?', B], idea: ['✦', '#dcae1d'], bookmark: ['★', '#dcae1d'], 'symbol-plus': ['+', G], 'symbol-minus': ['–', R], info: ['i', B], 'symbol-info': ['i', B], flag: ['⚑', R], 'flag-black': ['⚑', '#444'], forward: ['→', B], back: ['←', B], up: ['↑', B], down: ['↓', B], hourglass: ['⧗', O], pencil: ['✎', S], edit: ['✎', S], attach: ['+', S], list: ['≡', S], calendar: ['▦', S], 'stop-sign': ['–', R], checked: ['✓', G], unchecked: ['○', S], go: ['●', G], prepare: ['●', '#dcae1d'] };
  return f[id] ? { t: f[id][0], c: f[id][1] } : null;
}
const marks = (ids: string[]) => { const m = ids.map(mark).filter(x => x !== null).slice(0, 5); return m.length ? m : undefined; };

/* XMind */
const WAY = (c = ''): 'both' | 'right' | 'left' | 'down' => /org-chart\.down|timeline\.vertical|tree(?!\.left)|spreadsheet/.test(c) && /org-chart/.test(c) ? 'down' : /logic\.right|tree\.right|fishbone|timeline|brace\.right|treetable|spreadsheet/.test(c) ? 'right' : /logic\.left|tree\.left|brace\.left/.test(c) ? 'left' : 'both';
const SHAPE = (c = '') => /ellipse|circle/i.test(c) ? 'ellipse' as const : /diamond/i.test(c) ? 'diamond' as const : /hexagon/i.test(c) ? 'hexagon' as const : /cloud/i.test(c) ? 'cloud' as const : /\.rect$/i.test(c) ? 'rect' as const : undefined;
export async function xmind(b: Bytes): Promise<Opened> {
  const z = new Zip(b), pics = async (src: unknown, w?: number, h?: number): Promise<Picture | undefined> => { const p = String(src ?? '').replace(/^xap:/, ''); if (!p || !z.has(p)) return; return picture(await z.read(p), w, h); }; let left = 15e6;
  const image = async (src: unknown, w?: number, h?: number) => { const p = String(src ?? '').replace(/^xap:/, ''), e = z.entries.get(p); if (!e || (left -= e.size) < 0) return; try { return await pics(src, w, h); } catch { return; } };
  if (z.has('content.json')) {
    const sheets = JSON.parse(await z.text('content.json')) as Any[]; if (!Array.isArray(sheets)) throw new Error('not an XMind file');
    const topic = async (t: Any, d: number, loose = false): Promise<Node> => {
      const p = t.style?.properties ?? {}, fill = hex(p['svg:fill']), n: Node = { t: tidy(String(t.title ?? '')), id: t.id, kids: [], loose, fill, ink: hex(p['fo:color']), edge: hex(p['line-color']), shape: SHAPE(p['shape-class']), note: tidy(String(t.notes?.plain?.content ?? '')) || undefined, link: typeof t.href === 'string' ? t.href : undefined, labels: Array.isArray(t.labels) && t.labels.length ? t.labels.map(String) : undefined, marks: marks((t.markers ?? []).map((m: Any) => String(m.markerId))) };
      if (t.image?.src) n.image = await image(t.image.src, t.image.width, t.image.height); if (loose && t.position) n.at = [Number(t.position.x) || 0, Number(t.position.y) || 0]; if (d < 250) for (const c of t.children?.attached ?? []) n.kids.push(await topic(c, d + 1)); for (const c of t.children?.summary ?? []) n.kids.push(await topic(c, d + 1)); return n;
    };
    const out: Sheet[] = []; for (const s of sheets) { if (!s?.rootTopic) continue; const th = s.theme ?? {}, prop = (k: string, p: string) => th[k]?.properties?.[p], multi = String(prop('map', 'multi-line-colors') ?? '').split(/[\s,]+/).map(hex).filter(x => x !== undefined), back = hex(prop('map', 'svg:fill')), roots = [await topic(s.rootTopic, 0)]; for (const f of s.rootTopic.children?.detached ?? []) roots.push(await topic(f, 0, true)); out.push({ name: s.title, roots, ties: (s.relationships ?? []).map((r: Any): Tie => ({ from: r.end1Id, to: r.end2Id, label: r.title, color: hex(r.style?.properties?.['line-color']) })), style: { colors: multi, back, root: hex(prop('centralTopic', 'svg:fill')), way: WAY(s.rootTopic.structureClass) } }); }
    return mind(out);
  }
  if (!z.has('content.xml')) throw new Error(z.has('META-INF/manifest.xml') && /encryption/i.test(await z.text('META-INF/manifest.xml')) ? 'This map is locked with a password.' : 'not an XMind file');
  let doc: Xml; try { doc = Xml.parse(await z.text('content.xml')); } catch (e) { throw /locked/.test(String(e)) ? new Error('This map is locked with a password.') : e; } const styles = new Map<string, Any>(); if (z.has('styles.xml')) for (const s of Xml.parse(await z.text('styles.xml')).all('style')) styles.set(s.attr.id, Object.assign({}, ...s.nodes.map(n => n.attr)));
  const topic = async (t: Xml, d: number, loose = false): Promise<Node> => {
    const p = styles.get(t.attr['style-id']) ?? {}, pos = t.one('position'), img = t.one('img'), n: Node = { t: tidy(t.one('title')?.text ?? ''), id: t.attr.id, kids: [], loose, fill: hex(p['svg:fill']), ink: hex(p['fo:color']), edge: hex(p['line-color']), border: hex(p['border-line-color']), shape: SHAPE(p['shape-class']), note: tidy(t.one('notes')?.one('plain')?.text ?? '') || undefined, link: t.attr['xlink:href'], labels: t.one('labels')?.of('label').map(l => l.text), marks: marks((t.one('marker-refs')?.nodes ?? []).map(m => m.attr['marker-id'] ?? '')) };
    if (img) n.image = await image(img.attr['xhtml:src'] ?? img.attr.src, +(img.attr['svg:width'] ?? 0), +(img.attr['svg:height'] ?? 0)); if (loose && pos) n.at = [+pos.attr['svg:x'] || 0, +pos.attr['svg:y'] || 0];
    if (d < 250) for (const g of t.one('children')?.of('topics') ?? []) if (g.attr.type !== 'detached' && g.attr.type !== 'callout') for (const c of g.of('topic')) n.kids.push(await topic(c, d + 1)); return n;
  };
  const out: Sheet[] = []; for (const s of doc.all('sheet')) { const r = s.one('topic'); if (!r) continue; const roots = [await topic(r, 0)]; for (const g of r.one('children')?.of('topics') ?? []) if (g.attr.type === 'detached') for (const c of g.of('topic')) roots.push(await topic(c, 0, true)); out.push({ name: s.one('title')?.text, roots, ties: s.one('relationships')?.of('relationship').map(x => ({ from: x.attr.end1, to: x.attr.end2, label: x.one('title')?.text, color: hex(styles.get(x.attr['style-id'])?.['line-color']) })), style: { way: WAY(r.attr['structure-class']), back: hex(styles.get(s.attr['style-id'])?.['svg:fill']) } }); }
  return mind(out);
}

/* FreeMind and Freeplane */
export async function freemind(b: Bytes, id: string): Promise<Opened> {
  const doc = Xml.parse(decodeText(b)), map = doc.one('map') ?? doc.find('map'), root = map?.one('node'); if (!map || !root) throw new Error('not a mind map'); if ((id === 'freeplane') !== /freeplane/i.test(map.attr.version ?? '')) { if (id === 'freeplane') throw new Error('not a Freeplane map'); }
  const ties: Tie[] = [], kinds = new Map<string, Any>(), text = (x: Xml): string => x.kids.map(k => typeof k === 'string' ? k.replace(/\s+/g, ' ') : /^(p|div|br|li|tr|h\d)$/i.test(k.tag) ? `\n${text(k)}` : /^(head|style)$/i.test(k.tag) ? '' : text(k)).join('');
  for (const s of root.all('stylenode')) { const k = s.attr.TEXT ?? s.attr.LOCALIZED_TEXT, f = s.one('font'); if (k) kinds.set(k, { ...s.attr, ...(f ? { SIZE: f.attr.SIZE, BOLD: f.attr.BOLD, ITALIC: f.attr.ITALIC } : {}), EDGE: s.one('edge')?.attr.COLOR }); }
  const look = (x: Xml, d: number, parent: string): Node => {
    const f = x.one('font')?.attr ?? {}, e = x.one('edge')?.attr ?? {}, st = kinds.get(x.attr.STYLE_REF ?? x.attr.LOCALIZED_STYLE_REF ?? '') ?? {}, body = x.of('richcontent').find(r => /^NODE$/i.test(r.attr.TYPE ?? '')), note = x.of('richcontent').find(r => /^NOTE$/i.test(r.attr.TYPE ?? '')), shape = x.attr.STYLE || st.STYLE || parent, pt = +(f.SIZE ?? st.SIZE ?? 0);
    for (const a of x.of('arrowlink')) ties.push({ from: x.attr.ID, to: a.attr.DESTINATION, color: hex(a.attr.COLOR), label: a.attr.MIDDLE_LABEL });
    const n: Node = { t: tidy(x.attr.TEXT ?? x.attr.LOCALIZED_TEXT ?? (body ? text(body) : '')), id: x.attr.ID, kids: [], side: (x.attr.POSITION ?? x.attr.SIDE)?.replace(/^(top_or_left|left)$/, 'l').replace(/^(bottom_or_right|right)$/, 'r').slice(0, 1) as 'l' | 'r' | undefined, fill: hex(x.attr.BACKGROUND_COLOR ?? st.BACKGROUND_COLOR), ink: hex(x.attr.COLOR ?? st.COLOR), edge: hex(e.COLOR ?? st.EDGE), line: !/bubble|oval|rectangle/i.test(shape), size: pt ? Math.max(11, Math.min(26, pt * 1.12)) : undefined, b: (f.BOLD ?? st.BOLD) === 'true' || !d, i: (f.ITALIC ?? st.ITALIC) === 'true', note: note ? tidy(text(note)) : undefined, link: x.attr.LINK, marks: marks(x.of('icon').map(i => i.attr.BUILTIN ?? '')) };
    if (!d && !n.fill) n.fill = '#eef0f3'; if (!d) { n.edge = undefined; n.shape = 'stadium'; } if (d < 280) n.kids = x.of('node').map(c => look(c, d + 1, shape)); return n;
  };
  const tree = look(root, 0, ''); return mind([{ roots: [tree], ties }]);
}

/* MindManager */
export async function mindmanager(b: Bytes): Promise<Opened> {
  const z = new Zip(b); if (!z.has('Document.xml')) throw new Error('not a MindManager map'); const doc = Xml.parse(await z.text('Document.xml')), map = doc.one('Map'), one = map?.one('OneTopic')?.one('Topic'); if (!map || !one) throw new Error('not a MindManager map');
  const argb = (c?: string) => c && /^[\da-f]{8}$/i.test(c) && !/^00/.test(c) ? `#${c.slice(2)}` : undefined, ties: Tie[] = [];
  const topic = async (t: Xml, d: number, loose = false): Promise<Node> => {
    const x = t.one('Text'), col = t.one('Color'), font = x?.one('Font'), note = t.one('NotesGroup')?.one('NotesXhtmlData'), task = t.one('Task'), icons = t.one('IconsGroup')?.one('Icons')?.of('Icon').map(i => i.attr.IconType ?? '') ?? [], n: Node = { t: tidy(x?.attr.PlainText ?? ''), id: t.attr.OId, kids: [], loose, fill: argb(col?.attr.FillColor), edge: argb(col?.attr.LineColor), ink: argb(font?.attr.Color), b: font?.attr.Bold === 'true' || (font?.attr.Bold === undefined ? undefined : false), note: tidy(note?.attr.PreviewPlainText ?? note?.text ?? '') || undefined, link: t.one('Hyperlink')?.attr.Url, marks: marks([...(task?.attr.TaskPriority ? [`priority-${/(\d)$/.exec(task.attr.TaskPriority)?.[1]}`] : []), ...(task?.attr.TaskPercentage === '100' ? ['task-done'] : task?.attr.TaskPercentage ? ['task-start'] : []), ...icons.map(i => ({ 'urn:mindjet:SmileyHappy': '', 'urn:mindjet:FlagRed': 'flag-red', 'urn:mindjet:FlagGreen': 'flag-green', 'urn:mindjet:FlagYellow': 'flag-yellow', 'urn:mindjet:FlagBlue': 'flag-blue', 'urn:mindjet:ThumbsUp': 'button_ok', 'urn:mindjet:ThumbsDown': 'button_cancel', 'urn:mindjet:QuestionMark': 'help', 'urn:mindjet:ExclamationMark': 'yes', 'urn:mindjet:Lightbulb': 'idea' }[i] ?? ''))]) };
    const img = t.one('OneImage')?.one('Image')?.one('ImageData')?.find('Uri')?.text; if (img) { const p = img.replace(/^mmarch:\/\//, ''), e = z.entries.get(p); if (e && e.size < 4e6) try { n.image = picture(await z.read(p)); } catch { /* a drawing we cannot place */ } }
    if (d < 250) for (const g of ['SubTopics', 'CalloutFloatingTopics']) for (const c of t.one(g)?.of('Topic') ?? []) n.kids.push(await topic(c, d + 1)); return n;
  };
  const roots = [await topic(one, 0)]; for (const f of map.one('FloatingTopics')?.of('Topic') ?? []) roots.push(await topic(f, 0, true));
  for (const r of map.one('Relationships')?.of('Relationship') ?? []) { const e = r.all('ObjectReference').map(o => o.attr.OIdRef); if (e.length > 1) ties.push({ from: e[0], to: e[1] }); }
  return mind([{ roots, ties }]);
}

/* SimpleMind and iThoughts: every topic has its place. */
export async function simplemind(b: Bytes): Promise<Opened> {
  const s = await zipped(b, /^document\/mindmap\.xml$/), doc = Xml.parse(s), maps = doc.all('mindmap'); if (!maps.length) throw new Error('not a SimpleMind map');
  return mind(maps.map((m): Sheet => {
    const by = new Map<string, Node>(), roots: Node[] = [], list = m.one('topics')?.of('topic') ?? []; const rgb = (x?: Xml) => x && x.attr.r !== undefined ? `#${['r', 'g', 'b'].map(k => (+x.attr[k] & 255).toString(16).padStart(2, '0')).join('')}` : hex(x?.attr.color);
    for (const t of list) { const st = t.one('style'), pal = +(t.attr.palette ?? t.attr.colorinfo ?? 0); by.set(t.attr.id, { t: tidy((t.attr.text ?? '').replace(/\\N/g, '\n').replace(/\\\\/g, '\\')), id: t.attr.id, kids: [], at: [+t.attr.x || 0, +t.attr.y || 0], fill: rgb(st?.one('fillcolor') ?? st?.one('fill')), ink: rgb(st?.one('textcolor')), border: rgb(st?.one('bordercolor')), edge: rgb(st?.one('linecolor')) ?? (pal > 1 ? PAL[(pal - 2) % PAL.length] : undefined), note: t.one('note')?.text.replace(/\\N/g, '\n'), link: t.one('link')?.attr.urllink, marks: t.attr.icon ? undefined : t.attr.checkbox ? undefined : undefined }); }
    for (const t of list) { const n = by.get(t.attr.id)!, p = by.get(t.attr.parent); if (p && p !== n) p.kids.push(n); else roots.push(n); } heir(roots);
    return { name: m.one('meta')?.one('title')?.attr.text, roots, ties: m.one('relations')?.of('relation').map(r => ({ from: r.attr.source, to: r.attr.target, label: r.one('label')?.attr.text })) };
  }));
}
const PAL = ['#e0533d', '#e8912d', '#d4b11f', '#5aa845', '#2fa39a', '#3b7dd8', '#8b5fc7', '#c65b9b'];
const heir = (roots: Node[]) => { const go = (n: Node, c: string | undefined, d: number) => { if (d > 400) throw new Error('This map goes in circles.'); n.edge ??= c; for (const k of n.kids) go(k, n.edge, d + 1); }; for (const r of roots) go(r, undefined, 0); };
export async function ithoughts(b: Bytes): Promise<Opened> {
  const doc = Xml.parse(await zipped(b, /(^|\/)mapdata\.xml$/)), top = doc.find('iThoughts'); if (!top) throw new Error('not an iThoughts map'); const rgb = (s?: string) => s && /^[\da-f]{6}/i.test(s.replace('#', '')) ? `#${s.replace('#', '').slice(0, 6)}` : undefined;
  const topic = (t: Xml, d: number): Node => { const p = /(-?[\d.]+)\s*,\s*(-?[\d.]+)/.exec(t.attr.position ?? ''), kids = (t.one('topics')?.of('topic') ?? t.of('topic')); if (d > 250) throw new Error('This map goes in circles.'); return { t: tidy(t.attr.text ?? ''), id: t.attr.uuid, fill: rgb(t.attr.color), note: tidy(t.attr.note ?? '') || undefined, link: t.attr.link, at: p ? [+p[1], +p[2]] : undefined, done: t.attr['task-progress'] === '100', marks: t.attr['task-priority'] && +t.attr['task-priority'] > 0 ? marks([`priority-${t.attr['task-priority']}`]) : undefined, kids: kids.map(c => topic(c, d + 1)) }; };
  // Places of iThoughts are measured from the parent.
  const roots = (top.one('topics')?.of('topic') ?? []).map(t => topic(t, 0)), rel = (n: Node, x: number, y: number) => { if (n.at) { n.at = [n.at[0] + x, n.at[1] + y]; for (const k of n.kids) rel(k, n.at[0], n.at[1]); } }; for (const r of roots) for (const k of r.kids) if (r.at) rel(k, r.at[0], r.at[1]);
  return mind([{ roots, ties: top.one('relationships')?.of('relationship').map(r => ({ from: r.attr['end1-uuid'], to: r.attr['end2-uuid'], label: r.attr.text })) }], { 'Changed': top.attr['modification-date']?.slice(0, 10) });
}

/* MindNode */
export async function mindnode(b: Bytes): Promise<Opened> {
  let raw: Bytes = b; if (b[0] === 0x50) { const z = new Zip(b), e = z.list().find(f => /(^|\/)contents\.xml$/.test(f.path)); if (!e) throw new Error('not a MindNode map'); raw = await z.read(e.path); } const p = data(raw, bplist) as Any, maps = p?.canvas?.mindMaps; if (!Array.isArray(maps)) throw new Error('not a MindNode map');
  const col = (c: unknown) => { const m = /\{?\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(String(c ?? '')); return m ? `#${[1, 2, 3].map(i => Math.round(Math.min(1, +m[i]) * 255).toString(16).padStart(2, '0')).join('')}` : undefined; };
  const node = (n: Any, d: number): Node => { const runs = rich(String(n.title?.text ?? '')), t: Run[] | string = tidy(runs.map(r => r.t).join('')), task = n.task?.state; if (d > 250) throw new Error('This map goes in circles.'); return { t, id: n.nodeID, kids: (n.subnodes ?? []).map((k: Any) => node(k, d + 1)), side: undefined, edge: d ? col(n.pathStyle?.strokeStyle?.color ?? n.shapeStyle?.borderStrokeStyle?.color) : undefined, fill: col(n.shapeStyle?.fillStyle?.color), line: d > 0 && !n.shapeStyle?.fillStyle?.color, note: n.note?.text ? tidy(rich(String(n.note.text)).map(r => r.t).join('')) : undefined, marks: task === 1 || task === 'done' ? marks(['task-done']) : undefined }; };
  return mind([{ roots: maps.map((m: Any) => node(m.mainNode ?? {}, 0)), ties: (p.canvas.crossConnections ?? []).map((c: Any) => ({ from: c.startNodeID, to: c.endNodeID, label: c.title?.text ? rich(String(c.title.text)).map(r => r.t).join('') : undefined })) }]);
}

/* KityMinder and MindMup */
export function kityminder(b: Bytes): Opened {
  const j = JSON.parse(decodeText(b)) as Any; if (!j.root?.data) throw new Error('not a KityMinder map');
  const node = (n: Any, d: number): Node => { const a = n.data ?? {}, p = Number(a.priority), g = Number(a.progress); if (d > 250) throw new Error('This map goes in circles.'); return { t: tidy(String(a.text ?? '')), id: a.id, kids: (n.children ?? []).map((c: Any) => node(c, d + 1)), fill: hex(a.background), ink: hex(a.color), size: a['font-size'] ? Math.min(32, Number(a['font-size'])) : undefined, note: typeof a.note === 'string' ? a.note : undefined, link: a.hyperlink, labels: Array.isArray(a.resource) ? a.resource.map(String) : undefined, marks: marks([...(p ? [`priority-${p}`] : []), ...(g === 9 ? ['task-done'] : g ? ['task-start'] : [])]) }; };
  const t = String(j.theme ?? ''), hue = /fresh-(blue|green|pink|purple|red|soil)/.exec(t)?.[1], c = hue ? { blue: '#73a1bf', green: '#73bf76', pink: '#bf7394', purple: '#7b73bf', red: '#bf7373', soil: '#bf9373' }[hue] : undefined;
  return mind([{ roots: [node(j.root, 0)], style: { way: /^(right|tianpan|fish-bone)/.test(j.template) ? 'right' : j.template === 'structure' || j.template === 'filetree' ? 'down' : 'both', root: c, edge: c } }]);
}
export function mindmup(b: Bytes): Opened {
  const j = JSON.parse(decodeText(b)) as Any; if (!j.ideas || j.formatVersion === undefined) throw new Error('not a MindMup map'); const ties: Tie[] = (j.links ?? []).map((l: Any) => ({ from: String(l.ideaIdFrom), to: String(l.ideaIdTo) }));
  const kids = (n: Any, d: number) => Object.entries(n.ideas ?? {}).sort((a, b) => Math.abs(+a[0]) - Math.abs(+b[0])).map(([k, v]) => node(v as Any, d + 1, +k)), node = (n: Any, d: number, rank: number): Node => { if (d > 250) throw new Error('This map goes in circles.'); const a = n.attr ?? {}; return { t: a.group ? String(a.group).replace(/^\w/, c => c.toUpperCase()) : tidy(String(n.title ?? '')), i: !!a.group, line: !!a.group, id: String(n.id), side: d === 1 ? rank < 0 ? 'l' : 'r' : undefined, fill: hex(a.style?.background), ink: hex(a.style?.text?.color ?? a.style?.color), note: a.note?.text ? String(a.note.text) : a.attachment?.content ? tidy(rich(String(a.attachment.content)).map(r => r.t).join('')) : undefined, kids: kids(n, d) }; };
  const many = j.id === 'root' && Object.keys(j.ideas).length; return mind([{ roots: many ? kids(j, -1) : [node(j, 0, 0)], ties }]);
}
