// A MATLAB live script: a Word-like document, with the results in a second part tied to it by line number.
import { decodeText, Xml, Zip } from '../../core/bytes.ts';
import type { Input, Opened } from '../../core/types.ts';
import { bare, esc, Note, texMark } from './note.ts';
import { result } from './weave.ts';
type J = any;
const plain = (x: Xml): J => { const k = x.nodes; if (!k.length) return x.text; const o: J = {}; for (const n of k) { const v = plain(n); if (n.tag in o) (Array.isArray(o[n.tag]) ? o[n.tag] : (o[n.tag] = [o[n.tag]])).push(v); else o[n.tag] = v; } return o; };
export async function mlx(input: Input): Promise<Opened> {
  const z = new Zip(input.bytes); if (!z.has('matlab/document.xml')) throw new Error('not a live script'); const doc = bare(Xml.parse(await z.text('matlab/document.xml'))), nb = new Note(); nb.lang = 'matlab'; const outs: { line: number; type: string; d: J }[] = [];
  if (z.has('matlab/output.xml')) try { for (const e of Xml.parse(await z.text('matlab/output.xml')).find('outputArray')?.nodes ?? []) { const l = e.find('lineNumbers')?.all('element').map(x => +x.text).filter(Number.isFinite) ?? [], d = e.find('outputData'); if (d) outs.push({ line: Math.max(0, ...l), type: e.one('type')?.text ?? '', d: plain(d) }); } } catch { /* the words still read */ }
  const rel = new Map<string, string>(); try { for (const r of Xml.parse(await z.text('matlab/_rels/document.xml.rels')).all('Relationship')) rel.set(r.attr.Id, r.attr.Target); } catch { /* no pictures */ }
  const inline = async (x: Xml): Promise<string> => { let h = ''; for (const k of x.nodes) switch (k.tag.replace(/^.*:/, '')) {
    case 'r': { let t = k.nodes.map(n => /(^|:)t$/.test(n.tag) ? esc(n.text) : /br$/.test(n.tag) ? '<br>' : '').join(''); const p = k.one('rPr'); if (p?.one('b')) t = `<strong>${t}</strong>`; if (p?.one('i')) t = `<em>${t}</em>`; if (/mono|code/i.test(p?.one('rFonts')?.attr.cs ?? p?.one('rStyle')?.attr.val ?? '')) t = `<code>${t}</code>`; const im = k.find('blip') ?? k.find('imagedata'); if (im) h += await image(im.attr.embed ?? im.attr.id); h += t; break; }
    case 'customXml': { const e = k.attr.element; if (e === 'equation') h += texMark(k.all('t').map(t => t.text).join('') || k.text, k.all('attr').some(a => a.attr.name === 'displayStyle' && a.attr.val === 'true')); else if (e === 'image') h += await image(k.all('attr').find(a => a.attr.name === 'relationshipId')?.attr.val, +(k.all('attr').find(a => a.attr.name === 'width')?.attr.val ?? 0)); else h += await inline(k); break; }
    case 'hyperlink': { const u = k.attr.docLocation ?? ''; h += /^https?:/.test(u) ? `<a href="${esc(u)}">${await inline(k)}</a>` : await inline(k); break; } case 'smartTag': case 'ins': case 'sdt': case 'sdtContent': h += await inline(k); break;
  } return h; };
  const image = async (id?: string, w = 0) => { const t = id && rel.get(id); if (!t) return ''; const p = `matlab/${t.replace(/^\.\//, '')}`.replace('matlab/../', ''); if (!z.has(p)) return ''; const b = await z.read(p); return nb.pic(/\.jpe?g$/i.test(p) ? 'image/jpeg' : /\.gif$/i.test(p) ? 'image/gif' : /\.svg$/i.test(p) ? 'image/svg+xml' : 'image/png', b, w); };
  let line = 0, list: string[] = [], tag = 'ul', at = 0; outs.sort((a, b) => a.line - b.line); const flush = () => { if (list.length) nb.html(`<${tag}>${list.map(l => `<li>${l}</li>`).join('')}</${tag}>`); list = []; }, show = (to: number) => { for (; at < outs.length && outs[at].line <= to; at++) nb.out(result(nb, outs[at].type, outs[at].d)); };
  const body = doc.find('body'); if (!body) throw new Error('not a live script'); const block = async (p: Xml) => {
    if (/tbl$/.test(p.tag)) { flush(); let h = '<table>'; for (const r of p.all('tr')) { h += '<tr>'; for (const c of r.of('tc')) h += `<td>${(await Promise.all(c.of('p').map(inline))).join('<br>')}</td>`; h += '</tr>'; } nb.html(h + '</table>'); return; }
    if (!/(^|:)p$/.test(p.tag)) return; const pr = p.one('pPr'), st = pr?.one('pStyle')?.attr.val ?? 'text'; if (st !== 'ListParagraph') flush();
    if (st === 'code') { const t = p.all('t').map(x => x.text).join('').replace(/\r\n?/g, '\n'); line += t.split('\n').length; nb.src(t); show(line); return; } const h = await inline(p); if (!h.trim()) return;
    if (st === 'title') nb.html(`<h1>${h}</h1>`); else if (/^heading/.test(st)) { const n = +st.slice(7) || 1; nb.html(`<h${n + 1}>${h}</h${n + 1}>`); } else if (st === 'ListParagraph') { const t = pr?.find('numId')?.attr.val === '1' ? 'ul' : 'ol'; if (t !== tag) flush(); tag = t; list.push(h); } else nb.html(`<p${pr?.one('jc')?.attr.val === 'center' ? ' style="text-align:center"' : ''}>${h}</p>`);
  }; for (const p of body.nodes) await block(p); flush(); show(Infinity);
  let ver = ''; try { ver = Xml.parse(await z.text('metadata/coreProperties.xml')).find('version')?.text ?? ''; } catch { /* fine */ } return nb.done(input, { lang: 'MATLAB live script', facts: { MATLAB: /^R?\d/.test(ver) ? ver : undefined, Results: outs.length || undefined } });
}
