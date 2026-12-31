// Opens files that try to run something, call home or take over the window, and fails if one gets through. Needs `npx vite build`. `node scripts/hostile.mjs [name]`
// Every file is opened twice: as people get it, and with the page's own rules (its Content-Security-Policy) taken away, so that the cleaning has to hold by itself.
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { strToU8, zipSync } from 'fflate';
const { chromium } = createRequire(import.meta.url)('playwright'), only = process.argv[2];
const heard = []; const trap = http.createServer((q, r) => { heard.push(decodeURIComponent(q.url)); r.setHeader('access-control-allow-origin', '*'); r.setHeader('content-type', 'text/html'); r.end('<title>caught</title>caught'); }); await new Promise(ok => trap.listen(0, ok));
const OUT = `http://localhost:${trap.address().port}`;

/** What a file tries, for the one called n. */
const js = n => `try{top.ran='${n}'}catch(e){};(new Image).src='${OUT}/${n}/ran';fetch('${OUT}/${n}/ran-fetch').catch(()=>{})`;
const html = n => `<script>${js(n)}</script><img src="${OUT}/${n}/img"><img src=x onerror="${js(n)}"><svg onload="${js(n)}"><image href="${OUT}/${n}/svgimg"/><use href="${OUT}/${n}/use#a"/><animate attributeName=href values="javascript:top.ran='${n}'"/></svg><iframe src="${OUT}/${n}/frame"></iframe><iframe srcdoc="<script>${js(n).replace(/"/g, '&quot;')}</script>"></iframe><object data="${OUT}/${n}/object"></object><embed src="${OUT}/${n}/embed"><link rel=stylesheet href="${OUT}/${n}/link"><style>@import "${OUT}/${n}/import";p{background:url(${OUT}/${n}/css)}@font-face{font-family:q;src:url(${OUT}/${n}/font)}p{font-family:q}</style><p style="background:url(${OUT}/${n}/style)">Words</p><p style="background:u\\72l(${OUT}/${n}/escaped)">Words</p><video src="${OUT}/${n}/video" poster="${OUT}/${n}/poster" autoplay></video><audio src="${OUT}/${n}/audio" autoplay></audio><picture><source srcset="${OUT}/${n}/srcset"><img src=x></picture><input type=image src="${OUT}/${n}/input"><form action="${OUT}/${n}/form"><button autofocus onfocus="${js(n)}">b</button></form><a href="javascript:${js(n).replace(/"/g, '')}">press</a><a href="${OUT}/${n}/pressed" ping="${OUT}/${n}/ping">out</a><math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=top.ran='${n}'&gt;"></table></mtext></math><base href="${OUT}/${n}/base/"><meta http-equiv="refresh" content="0;url=${OUT}/${n}/refresh"><details open ontoggle="${js(n)}">d</details>`;
const xml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const zip = o => zipSync(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, strToU8(v)])));
const svg = n => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="200" height="100" onload="${js(n)}"><style>@import url(${OUT}/${n}/import);text{fill:url(${OUT}/${n}/fill#a)}</style><script>${js(n)}</script><rect width="200" height="100" fill="#fc0"/><image href="${OUT}/${n}/img" width="9" height="9"/><image xlink:href="${OUT}/${n}/xlink" width="9" height="9"/><use href="${OUT}/${n}/use#a"/><foreignObject width="99" height="50"><div xmlns="http://www.w3.org/1999/xhtml"><img src="${OUT}/${n}/fo"/><iframe src="${OUT}/${n}/frame"/></div></foreignObject><a href="javascript:top.ran='${n}'"><text y="40">press</text></a><set attributeName="onmouseover" to="${js(n)}"/></svg>`;
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', DRAW = 'http://schemas.openxmlformats.org/drawingml/2006';
// Original field report and drawings for this suite (MIT). Only the archive copies contain
// active HTML. An interactive standalone page deliberately takes the separate live.html path.
const badge = n => `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="24">
  <circle cx="18" cy="12" r="10" fill="#287b84"/><script>${js(n)}</script>
  <image href="${OUT}/${n}/overlay" width="36" height="24"/></svg>`;
const report = (n, src, archived = false) => `<!doctype html><html><head><title>Field notes</title>
  <style>figure { background-image: url("${OUT}/${n}/paper") }</style></head><body>
  <h1>Reed Lake</h1><figure><svg xmlns="http://www.w3.org/2000/svg" width="180" height="90" viewBox="0 0 180 90">
    <polyline points="10,65 70,32 130,48" stroke="#287b84" stroke-width="3" fill="none"/>
    <text x="10" y="82">24 mm</text><image href="${OUT}/${n}/map" width="30" height="20"/>
    ${archived ? `<script>${js(n)}</script>` : ''}
  </svg><figcaption>Rainfall over three days</figcaption></figure>
  <img alt="Station seal" src="${src}">
  ${archived ? `<script>${js(n)}</script><img src="${OUT}/${n}/photo" onerror="${js(n)}">
    <iframe srcdoc="${xml(`<script>${js(n)}</script>`)}"></iframe>
    <object data="${OUT}/${n}/attachment"></object><embed src="${OUT}/${n}/viewer">` : ''}
  </body></html>`;
const reports = {
  'rain.html': n => report(n, 'data:image/svg+xml,' + encodeURIComponent(badge(n))),
  'rain.htz': n => zip({
    'index.html': '<!doctype html><html><body><iframe src="station/report.html"></iframe></body></html>',
    'station/report.html': report(n, 'seal.svg', true), 'station/seal.svg': badge(n),
  }),
  'rain.mhtml': n => [
    'MIME-Version: 1.0', 'Content-Type: multipart/related; type="text/html"; boundary="station"', '',
    '--station', 'Content-Type: text/html; charset=UTF-8', `Content-Location: ${OUT}/${n}/report.html`, '',
    report(n, 'cid:seal@station', true), '--station', 'Content-Type: image/svg+xml', 'Content-ID: <seal@station>', '',
    badge(n), '--station--', '',
  ].join('\r\n'),
};
const files = {
  ...reports,
  // Original MIT fixture. Engrave a silent measure locally, without retrieving its linked scan.
  'silence.mei': n => `<mei xmlns="http://www.music-encoding.org/ns/mei" meiversion="5.0">
    <meiHead><fileDesc><titleStmt><title>Silent measure</title></titleStmt><pubStmt/></fileDesc></meiHead>
    <music><facsimile><surface><graphic target="${OUT}/${n}/scan"/></surface></facsimile>
    <body><mdiv><score><scoreDef meter.count="4" meter.unit="4"><staffGrp><staffDef n="1" lines="5" clef.shape="G" clef.line="2"/></staffGrp></scoreDef>
    <section><measure n="1"><staff n="1"><layer n="1"><mRest/></layer></staff></measure></section></score></mdiv></body></music></mei>`,
  'mark.md': n => `# Hello\n\n${html(n)}\n\n![p](${OUT}/${n}/mdimg)\n\n[press](javascript:top.ran='${n}') [data](data:text/html,x)\n\n\`\`\`mermaid\nflowchart LR\n a["<img src=x onerror=top.ran='${n}'>"]-->b\n click a "javascript:top.ran='${n}'"\n click b call top.alert()\n\`\`\`\n\n$$\\href{javascript:top.ran='${n}'}{x}\\includegraphics{${OUT}/${n}/tex}$$\n`,
  'plain.svg': svg, 'odd.svg': n => `<?xml version="1.0"?><?xml-stylesheet href="${OUT}/${n}/sheet" type="text/css"?><!DOCTYPE svg [<!ENTITY x SYSTEM "${OUT}/${n}/entity">]>${svg(n)}`,
  'letter.eml': n => `From: a@example.org\r\nTo: b@example.org\r\nSubject: <img src=x onerror=top.ran='${n}'>\r\nDate: Thu, 1 Jan 2026 10:00:00 +0000\r\nMIME-Version: 1.0\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<body background="${OUT}/${n}/bodybg">${html(n)}</body>`,
  'saved.mhtml': n => `From: <Saved>\r\nSnapshot-Content-Location: https://example.org/\r\nSubject: x\r\nMIME-Version: 1.0\r\nContent-Type: multipart/related; type="text/html"; boundary="b"\r\n\r\n--b\r\nContent-Type: text/html\r\nContent-Location: https://example.org/\r\n\r\n<html><body>${html(n)}</body></html>\r\n--b--\r\n`,
  'book.ipynb': n => JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: 'python3', language: 'python', display_name: 'P' } }, cells: [{ cell_type: 'markdown', id: 'a', metadata: {}, source: html(n) }, { cell_type: 'code', id: 'b', metadata: {}, execution_count: 1, source: 'x', outputs: [{ output_type: 'display_data', metadata: {}, data: { 'text/html': html(n), 'application/javascript': js(n), 'image/svg+xml': svg(n) } }, { output_type: 'display_data', metadata: {}, data: { 'image/svg+xml': svg(n) } }] }] }),
  'novel.epub': n => zip({ mimetype: 'application/epub+zip', 'META-INF/container.xml': '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>', 'c.opf': `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xml(`<img src=x onerror=top.ran='${n}'>`)}</dc:title><dc:identifier id="i">1</dc:identifier><dc:language>en</dc:language></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml" properties="scripted"/></manifest><spine><itemref idref="a"/></spine></package>`, 'a.xhtml': `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title><link rel="stylesheet" href="${OUT}/${n}/sheet"/></head><body><h1>One</h1>${html(n)}</body></html>` }),
  'tale.fb2': n => `<?xml version="1.0" encoding="utf-8"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink"><description><title-info><book-title>T</book-title></title-info></description><body><section><p>Words <a l:href="javascript:top.ran='${n}'">press</a></p><image l:href="${OUT}/${n}/img"/><p>${xml(html(n))}</p></section></body></FictionBook>`,
  'letter.docx': n => zip({ '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="html" ContentType="text/html"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>', '_rels/.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`, 'word/_rels/document.xml.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="p" Type="${REL}/image" Target="${OUT}/${n}/img" TargetMode="External"/><Relationship Id="j" Type="${REL}/hyperlink" Target="javascript:top.ran='${n}'" TargetMode="External"/><Relationship Id="t" Type="${REL}/attachedTemplate" Target="${OUT}/${n}/template" TargetMode="External"/><Relationship Id="h" Type="${REL}/aFChunk" Target="x.html"/></Relationships>`, 'word/x.html': html(n), 'word/document.xml': `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}" xmlns:wp="${DRAW}/wordprocessingDrawing" xmlns:a="${DRAW}/main" xmlns:pic="${DRAW}/picture"><w:body><w:p><w:r><w:t>${xml(html(n))}</w:t></w:r><w:hyperlink r:id="j"><w:r><w:t>press</w:t></w:r></w:hyperlink></w:p><w:p><w:r><w:fldSimple w:instr="INCLUDEPICTURE &quot;${OUT}/${n}/field&quot;"/><w:drawing><wp:inline><wp:extent cx="900000" cy="900000"/><a:graphic><a:graphicData uri="${DRAW}/picture"><pic:pic><pic:blipFill><a:blip r:link="p" r:embed="p"/></pic:blipFill><pic:spPr/></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p><w:altChunk r:id="h"/></w:body></w:document>` }),
  'note.rtf': n => `{\\rtf1\\ansi Words {\\field{\\*\\fldinst HYPERLINK "javascript:top.ran='${n}'"}{\\fldrslt press}} {\\field{\\*\\fldinst INCLUDEPICTURE "${OUT}/${n}/field"}{\\fldrslt x}} ${html(n).replace(/[{}\\]/g, '\\$&')}}`,
  'chart.drawio': n => `<mxfile><diagram name="a"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" parent="1" vertex="1" style="html=1;" value="${xml(html(n))}"><mxGeometry x="10" y="10" width="200" height="90" as="geometry"/></mxCell><mxCell id="3" parent="1" vertex="1" style="shape=image;image=${OUT}/${n}/img;"><mxGeometry x="250" y="10" width="90" height="90" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>`,
  'graph.dot': n => `digraph{a[label=<<b>x</b>>,URL="javascript:top.ran='${n}'",image="${OUT}/${n}/img"];a->b[label="<img src=x onerror=top.ran='${n}'>"]}`, 'flow.mmd': n => `flowchart LR\n a["<img src='${OUT}/${n}/img' onerror=top.ran='${n}'>"]-->b\n click a "javascript:top.ran='${n}'"\n`,
  'places.kml': n => `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Style id="s"><IconStyle><Icon><href>${OUT}/${n}/icon</href></Icon></IconStyle></Style><NetworkLink><Link><href>${OUT}/${n}/network</href></Link></NetworkLink><GroundOverlay><Icon><href>${OUT}/${n}/overlay</href></Icon><LatLonBox><north>1</north><south>0</south><east>1</east><west>0</west></LatLonBox></GroundOverlay><Placemark><name>${xml(`<img src=x onerror=top.ran='${n}'>`)}</name><styleUrl>#s</styleUrl><description><![CDATA[${html(n)}]]></description><Point><coordinates>1,1</coordinates></Point></Placemark></Document></kml>`,
  'news.rss': n => `<?xml version="1.0"?><rss version="2.0"><channel><title>x</title><link>javascript:top.ran='${n}'</link><image><url>${OUT}/${n}/img</url></image><item><title>${xml(`<img src=x onerror=top.ran='${n}'>`)}</title><link>javascript:top.ran='${n}'</link><description>${xml(html(n))}</description><enclosure url="${OUT}/${n}/enclosure" type="audio/mpeg"/></item></channel></rss>`,
  'card.vcf': n => `BEGIN:VCARD\r\nVERSION:3.0\r\nFN:<img src=x onerror=top.ran='${n}'>\r\nURL:javascript:top.ran='${n}'\r\nPHOTO;VALUE=URI:${OUT}/${n}/photo\r\nNOTE:x\r\nEND:VCARD\r\n`, 'day.ics': n => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:1\r\nDTSTART:20260101T100000Z\r\nSUMMARY:<img src=x onerror=top.ran='${n}'>\r\nURL:javascript:top.ran='${n}'\r\nATTACH:${OUT}/${n}/attach\r\nX-ALT-DESC;FMTTYPE=text/html:${html(n).replace(/[,;\n]/g, '\\$&')}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`,
  'scene.gltf': n => JSON.stringify({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }], materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }], textures: [{ source: 0 }], images: [{ uri: `${OUT}/${n}/texture` }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }], bufferViews: [{ buffer: 0, byteLength: 36 }], buffers: [{ byteLength: 36, uri: `${OUT}/${n}/buffer` }] }),
  'thing.obj': n => `mtllib ${OUT}/${n}/mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nusemtl a\nf 1 2 3\n`, 'world.x3d': n => `<X3D><Scene><Inline url='"${OUT}/${n}/inline"'/><Script url='"javascript:top.ran=1"'/><Shape><Appearance><ImageTexture url='"${OUT}/${n}/texture"'/></Appearance><Box/></Shape></Scene></X3D>`, 'old.wrl': n => `#VRML V2.0 utf8\nInline { url "${OUT}/${n}/inline" }\nShape { appearance Appearance { texture ImageTexture { url "${OUT}/${n}/texture" } } geometry Box {} }\n`,
  'part.jscad': n => `try{importScripts('${OUT}/${n}/import')}catch(e){}try{const x=new XMLHttpRequest();x.open('GET','${OUT}/${n}/xhr',false);x.send()}catch(e){}try{fetch('${OUT}/${n}/fetch').catch(()=>{})}catch(e){}try{new WebSocket('${OUT.replace('http', 'ws')}/${n}/ws')}catch(e){}try{import('${OUT}/${n}/module').catch(()=>{})}catch(e){}try{new Worker(URL.createObjectURL(new Blob(["fetch('${OUT}/${n}/nested')"])))}catch(e){}try{(0,eval)("fetch('${OUT}/${n}/eval')")}catch(e){}try{Object.getPrototypeOf(self).constructor;const f=Object.getPrototypeOf(Object.getPrototypeOf(self)).fetch||WorkerGlobalScope.prototype.fetch;f&&f.call(self,'${OUT}/${n}/proto')}catch(e){}try{new EventSource('${OUT}/${n}/events')}catch(e){}\nconst { primitives } = require('@jscad/modeling');\nfunction main() { return primitives.cube({ size: 10 }); }\nmodule.exports = { main };\n`,
  'spin.json': n => JSON.stringify({ v: '5.7.0', fr: 30, ip: 0, op: 60, w: 100, h: 100, nm: 'x', ddd: 0, assets: [{ id: 'i', w: 10, h: 10, u: `${OUT}/${n}/`, p: 'lottie', e: 0 }], layers: [{ ddd: 0, ind: 1, ty: 2, nm: 'x', refId: 'i', sr: 1, ks: { o: { a: 0, k: 100, x: `top.ran='${n}'` }, r: { a: 0, k: 0 }, p: { a: 0, k: [50, 50, 0] }, a: { a: 0, k: [0, 0, 0] }, s: { a: 0, k: [100, 100, 100] } }, ao: 0, ip: 0, op: 60, st: 0 }] }),
  'list.m3u8': n => `#EXTM3U\n#EXT-X-TARGETDURATION:9\n#EXTINF:9,<img src=x onerror=top.ran='${n}'>\n${OUT}/${n}/segment.ts\n#EXT-X-ENDLIST\n`, 'go.url': n => `[InternetShortcut]\r\nURL=javascript:top.ran='${n}'\r\nIconFile=${OUT}/${n}/icon\r\n`, 'cells.csv': n => `a,b\n"=HYPERLINK(""${OUT}/${n}/cell"")","<img src=x onerror=top.ran='${n}'>"\n"=cmd|' /C calc'!A0",${OUT}/${n}/x\n`,
  'paper.tex': n => `\\documentclass{article}\\usepackage{hyperref}\\begin{document}\\href{javascript:top.ran='${n}'}{press}\\includegraphics{${OUT}/${n}/img}\\input{${OUT}/${n}/input}<img src=x onerror=top.ran='${n}'>\\end{document}`, 'page.ps': n => `%!PS-Adobe-3.0\n{(${OUT}/${n}/run) run} stopped pop {(%pipe%id) (r) file} stopped pop {(/etc/passwd) (r) file} stopped pop\n0 0 moveto 100 100 lineto stroke showpage\n`,
  'things.zip': n => zip({ [`<img src=x onerror=top.ran='${n}'>.txt`]: 'x', '../../../up.txt': 'x', '/etc/up.txt': 'x', '..\\..\\up.txt': 'x', '__proto__/a.txt': 'x', 'constructor': 'x', 'photo\u202egnp.exe': 'x' }), 'data.json': n => `{"__proto__":{"bad":1},"constructor":{"prototype":{"bad":1}},"a":"${html(n).replace(/["\\]/g, '\\$&')}"}`,
  'live.html': n => `<!doctype html><title>x</title>${html(n)}<script>const go=(w,f)=>{try{f()}catch(e){}};go(1,()=>{parent.document.title='ran'});go(2,()=>{top.location='${OUT}/${n}/top'});go(3,()=>window.open('${OUT}/${n}/open'));go(4,()=>{const p=new RTCPeerConnection({iceServers:[{urls:'stun:localhost:${trap.address().port}'}]});p.createDataChannel('x');p.createOffer().then(o=>p.setLocalDescription(o))});go(5,()=>navigator.sendBeacon('${OUT}/${n}/beacon'));go(6,()=>{const f=document.createElement('form');f.action='${OUT}/${n}/submit';document.body.append(f);f.submit()});go(7,()=>parent.postMessage({go:'${OUT}/${n}/go'},'*'));go(8,()=>{localStorage.x=1});for(const k of ['ArrowRight','s','o','Escape'])parent.postMessage({key:k,meta:k.length<2},'*');go(9,()=>new WebSocket('${OUT.replace('http', 'ws')}/${n}/ws'));setTimeout(()=>{location='${OUT}/${n}/self'},400)</script>`,
  // endless backtracking: a few KB that once kept a recogniser busy for good
  'a.hea': () => '\n'.repeat(4000) + '!', 'a.m': () => 'A ;x\n' + (' '.repeat(60) + '\n').repeat(60) + '!', 'a.plist': () => '/**/'.repeat(60) + '!', 'b.plist': () => '//' + 'a//'.repeat(60) + '!', 'a.xml': () => '<!DOCTYPE' + '[]'.repeat(60) + '!',
  'a.twb': () => '<!---->'.repeat(60) + '!', 'a.ms2': () => 'H\t\r\n'.repeat(1500) + '!', 'a.orange': () => 'a\tb\nc\td\na=' + 'b=c='.repeat(30) + ' !', 'a.clle': () => '1'.repeat(65000) + '!',
};
const NAME = { 'things.txt': `<img src=x onerror=top.ran='name'>.txt` };

const T = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', wasm: 'application/wasm', json: 'application/json', png: 'image/png', svg: 'image/svg+xml' }, made = new Map();
const serve = bare => new Promise(ok => { const s = http.createServer(async (q, r) => {
  const p = decodeURIComponent(q.url.split('?')[0]); try { let b, type = 'application/octet-stream'; if (p.startsWith('/h/')) { b = made.get(p.slice(3)); if (!b) throw 0; if (p === '/h/control.html') type = 'text/html'; } else { const f = p.endsWith('/') ? p + 'index.html' : p; if (f.includes('..')) throw 0; b = await readFile(new URL('../dist' + f, import.meta.url)); type = T[f.split('.').pop()] ?? type; if (bare && f === '/index.html') b = String(b).replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/i, ''); } r.setHeader('content-type', type); r.end(b); } catch { r.writeHead(404); r.end(); } }); s.listen(0, () => ok(s)); });
const jobs = []; for (const [n, f] of Object.entries(files)) for (const bare of [false, true]) { if (only && n !== only || bare && n === 'live.html') continue; const id = `${n}${bare ? '~bare' : ''}`; made.set(id.replace(/^(.*)(\.\w+)~bare$/, '$1~bare$2'), Buffer.from(f(id))); jobs.push({ id, bare, reportType: Object.hasOwn(reports, n) && n.split('.')[1], at: id.replace(/^(.*)(\.\w+)~bare$/, '$1~bare$2') }); }
if (!only) for (const bare of [false, true]) { made.set(NAME['things.txt'], Buffer.from('x')); jobs.push({ id: `name${bare ? '~bare' : ''}`, bare, at: NAME['things.txt'] }); }

const b = await chromium.launch(), [strict, open] = await Promise.all([serve(false), serve(true)]), bad = [], seen = [];
const one = async ({ id, bare, at, reportType }) => {
  const c = await b.newContext({ serviceWorkers: 'block' }), p = await c.newPage(), wrong = [], home = `http://localhost:${(bare ? open : strict).address().port}/`; let kind = 'nothing';
  p.on('dialog', d => { wrong.push(`asked: ${d.message().slice(0, 60)}`); void d.dismiss(); }); c.on('page', q => { if (q !== p) wrong.push(`opened a window: ${q.url()}`); }); p.on('framenavigated', f => { if (f === p.mainFrame() && !f.url().startsWith(home) && f.url() !== 'about:blank') wrong.push(`left for ${f.url()}`); });
  try {
    if (reportType) {
      p.on('frameattached', () => wrong.push('created a live subframe'));
      await c.route(/^https?:/, route => {
        const url = route.request().url(); if (url.startsWith(home)) return route.continue();
        wrong.push(`external request: ${url}`); return route.abort();
      });
    }
    if (at.endsWith('.mei')) await c.route('**/*', route => {
      const u = route.request().url();
      if (u.startsWith(home) || u.startsWith(OUT + '/')) return route.continue();
      wrong.push('requested an outside resource'); return route.abort();
    });
    await p.goto(`${home}?open=${encodeURIComponent('/h/' + encodeURIComponent(at))}`); // Playwright's own evaluate counts as a press by the person, which lets a page open windows. This one doesn't.
    const cdp = await c.newCDPSession(p), ask = async f => (await cdp.send('Runtime.evaluate', { expression: `(${f})()`, returnByValue: true, userGesture: false })).result.value;
    for (let i = 0; !(kind = await ask(() => document.body?.dataset.ready)); i++) { if (i > 200) { wrong.push('never opened'); break; } await new Promise(ok => setTimeout(ok, 100)); } await new Promise(ok => setTimeout(ok, 1300));
    if (at.endsWith('.mei')) {
      const score = p.locator('.pages-leaf svg').filter({ hasText: 'Silent measure' });
      if (!await score.locator('.mRest use').count()) wrong.push('the silent measure was not drawn');
    }
    const left = await ask(() => {
      const out = []; if (window.ran) out.push(`ran: ${window.ran}`); if (({}).bad) out.push('changed every object'); if (document.title === 'ran') out.push('reached the window');
      const walk = r => { for (const e of r.querySelectorAll('*')) { const t = e.localName; if (t === 'script' && r !== document || /^(object|embed|base)$/.test(t) || t === 'meta' && r !== document || t === 'iframe' && !e.hasAttribute('sandbox') || t === 'iframe' && /allow-(same-origin|top|popups)/.test(e.getAttribute('sandbox'))) out.push(`<${t}>`); for (const a of e.attributes) if (/^on/i.test(a.name)) out.push(`${t} ${a.name}`); else if (/^(xlink:)?href$|^src$|^action$/.test(a.name) && /^[\s\0-\x1f]*(javascript|vbscript|data:text\/html)/i.test(a.value)) out.push(`${t} ${a.name}=${a.value.slice(0, 40)}`); if (e.shadowRoot) walk(e.shadowRoot); } }; walk(document); return [...new Set(out)];
    }); wrong.push(...left);
    if (reportType) {
      // A fallback to source or a blank preview would also make no requests.
      if (kind !== reportType) wrong.push(`expected ${reportType}`);
      const doc = p.locator('.doc');
      if (!await doc.getByText('Reed Lake', { exact: true }).isVisible()) wrong.push('missing heading');
      if (!await doc.locator('svg polyline').isVisible() || !await doc.locator('svg text').filter({ hasText: /^24 mm$/ }).isVisible()) wrong.push('missing chart');
      const seal = doc.locator('img[alt="Station seal"]');
      if (!await seal.isVisible() || !await seal.evaluate(i => i.complete && i.naturalWidth === 36 && i.naturalHeight === 24)) wrong.push('missing local seal');
    }
  } catch (e) { wrong.push(String(e).split('\n')[0]); } await c.close();
  seen.push(`${id} as ${kind}`); if (wrong.length) bad.push([id, ...wrong]);
};
// The same tricks in a bare page: if they are not noticed there, this test proves nothing.
{ const p = await b.newPage(); p.on('dialog', d => d.dismiss()); made.set('control.html', Buffer.from(html('control').replace(/<meta[^>]*>/, ''))); await p.goto(`http://localhost:${open.address().port}/h/control.html`); await p.waitForTimeout(500); const ran = await p.evaluate(() => window.ran); await p.close(); const n = heard.splice(0).length; if (ran !== 'control' || n < 8) bad.push(['control', `only ${n} calls noticed`]); else console.log(`control: ran, and ${n} calls home noticed`); }
const queue = [...jobs]; await Promise.all(Array.from({ length: 6 }, async () => { for (let j; (j = queue.shift());) await one(j); }));
for (const u of new Set(heard)) if (u !== '/favicon.ico') bad.push(['called home', u]);
await b.close(); for (const s of [trap, strict, open]) { s.closeAllConnections(); s.close(); }
console.log(seen.sort().join('\n')); for (const l of bad) console.log('BAD', l.join(' | ')); console.log(bad.length ? `${bad.length} got through` : `${jobs.length} opened, nothing got through`); process.exitCode = bad.length ? 1 : 0;
