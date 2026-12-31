import { Xml, Zip } from '../../core/bytes.ts';
import type { Bytes, Page } from '../../core/types.ts';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PKG = 'http://schemas.openxmlformats.org/package/2006/relationships', MOST = 24;
const rels = (list: [string, string][]) => `<Relationships xmlns="${PKG}">${list.map(([type, to], i) => `<Relationship Id="r${i + 1}" Type="${REL}/${type}" Target="${to}"/>`).join('')}</Relationships>`;
type Wide = [from: number, to: number, px: number][];
/** The size a chart has on its sheet, in pixels. Between two cells the columns and rows are added up. */
function sizeOf(a: Xml, cols: Wide, usual: number): [number, number] {
  const e = a.one('ext')?.attr, n = (p: string, k: string) => +(a.one(p)?.one(k)?.text ?? 0) || 0; let w = +(e?.cx ?? 0) / 9525, h = +(e?.cy ?? 0) / 9525;
  if (a.one('to')) {
    w = (n('to', 'colOff') - n('from', 'colOff')) / 9525; for (let c = n('from', 'col'); c < Math.min(n('to', 'col'), 500); c++) w += cols.find(q => c >= q[0] && c <= q[1])?.[2] ?? usual;
    h = (n('to', 'row') - n('from', 'row')) * 20 + (n('to', 'rowOff') - n('from', 'rowOff')) / 9525;
  }
  return w > 40 && h > 40 ? [Math.min(1600, w), Math.min(1600, h)] : [600, 360];
}
/** The charts of a workbook. They are written the way slides write them, so each becomes a slide of its own and is drawn by the same hand. */
export async function charts(b: Bytes): Promise<Page[]> {
  const z = new Zip(b), text = async (p: string) => new TextDecoder().decode(await z.read(p)).replace(/^\ufeff?\s*<\?xml[^>]*\?>/, ''), all = [...z.entries.keys()], out: Page[] = [];
  const num = (p: string) => +(/(\d+)\.xml$/.exec(p)?.[1] ?? 0), names = all.filter(p => /^xl\/charts\/chart\d*\.xml$/i.test(p) && z.entries.get(p)!.size < 2e7).sort((x, y) => num(x) - num(y)).slice(0, MOST); if (!names.length) return out;
  const size = new Map<string, [number, number]>(), look = all.find(p => /^xl\/theme\/theme\d*\.xml$/i.test(p)), theme = look ? await text(look) : '';
  const sheet = new Map<string, string>(); for (const p of all.filter(q => /^xl\/worksheets\/_rels\/[^/]+\.xml\.rels$/i.test(q)).slice(0, 200)) { const m = /drawings\/(drawing\d+\.xml)/i.exec(await text(p)); if (m) sheet.set(m[1], p.replace('_rels/', '').replace(/\.rels$/, '')); }
  for (const d of all.filter(p => /^xl\/drawings\/drawing\d+\.xml$/i.test(p)).slice(0, 200)) try {
    const to = new Map(Xml.parse(await text(d.replace(/([^/]+)$/, '_rels/$1.rels'))).all('Relationship').map(r => [r.attr.Id, 'xl/charts/' + (r.attr.Target ?? '').split('/').pop()]));
    const at = sheet.get(d.split('/').pop()!), top = at && z.has(at) && z.entries.get(at)!.size < 5e7 ? (await text(at)).slice(0, 20000) : '', px = (x: string) => Math.round(+x * 7), usual = px(/<sheetFormatPr[^>]*defaultColWidth="([\d.]+)"/.exec(top)?.[1] ?? '9.14');
    const cols: Wide = [...top.matchAll(/<col\b[^>]*>/g)].map(([t]) => { const g = (k: string) => new RegExp(`\\b${k}="([\\d.]+)"`).exec(t)?.[1] ?? '0'; return [+g('min') - 1, +g('max') - 1, /hidden="(1|true)"/.test(t) ? 0 : px(g('width'))]; });
    for (const a of Xml.parse(await text(d)).nodes[0]?.nodes ?? []) for (const c of a.all('c:chart')) { const p = to.get(c.attr['r:id'] ?? ''); if (p) size.set(p, sizeOf(a, cols, usual)); }
  } catch { /* a chart without a known size has the usual one */ }
  const { Deck } = await import('../powerpoint/deck.ts');
  for (const p of names) try {
    const [w, h] = size.get(p) ?? [600, 360], cx = Math.round(w * 9525), cy = Math.round(h * 9525), part = (name: string, x: string) => `<pkg:part pkg:name="/${name}"><pkg:xmlData>${x}</pkg:xmlData></pkg:part>`, ns = `xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}"`;
    const flat = `<pkg:package xmlns:pkg="http://schemas.microsoft.com/office/2006/xmlPackage">${part('_rels/.rels', rels([['officeDocument', 'ppt/presentation.xml']]))}${part('ppt/presentation.xml', `<p:presentation ${ns}><p:sldIdLst><p:sldId id="256" r:id="r1"/></p:sldIdLst><p:sldSz cx="${cx}" cy="${cy}"/></p:presentation>`)}${part('ppt/_rels/presentation.xml.rels', rels([['slide', 'slides/slide1.xml']]))}${theme && part('ppt/theme/theme1.xml', theme)}${part('ppt/charts/chart1.xml', await text(p))}${part('ppt/slides/_rels/slide1.xml.rels', rels([['chart', '../charts/chart1.xml']]))}${part('ppt/slides/slide1.xml', `<p:sld ${ns}><p:cSld><p:spTree><p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="2" name="Chart"/></p:nvGraphicFramePr><p:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="r1"/></a:graphicData></a:graphic></p:graphicFrame></p:spTree></p:cSld></p:sld>`)}</pkg:package>`;
    const d = new Deck(new TextEncoder().encode(flat)); await d.start(); out.push(await d.page(0));
  } catch { /* the others still show */ }
  return out;
}
