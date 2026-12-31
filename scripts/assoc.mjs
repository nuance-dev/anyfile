// Tells the desktop which files Anyfile can open, from the formats themselves. Run it before packaging: node scripts/assoc.mjs
// It only ever offers: on a Mac as an alternate viewer, on Windows and Linux under "Open with". No file changes the app it opens in.
import { readdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
const F = 'src/formats', conf = 'src-tauri/tauri.conf.json', hook = 'src-tauri/windows/open-with.nsh';
const metas = (await Promise.all(readdirSync(F).filter(f => existsSync(`${F}/${f}/meta.ts`)).sort().map(f => import(`../${F}/${f}/meta.ts`)))).flatMap(m => m.default);
// a system knows only what follows the last dot
const by = {}, seen = new Set(); for (const m of metas) for (const e of m.ext) { const x = e.toLowerCase().split('.').pop(); if (/^[a-z0-9][a-z0-9_+$-]*$/.test(x) && !seen.has(x)) seen.add(x), (by[m.group] ??= new Set()).add(x); }
const names = { image: 'Image', raw: 'Camera photo', vector: 'Drawing', design: 'Design', document: 'Document', book: 'Book', table: 'Table', data: 'Data', code: 'Source code', config: 'Settings file', archive: 'Archive', disk: 'Disk image', audio: 'Sound', music: 'Music', video: 'Video', subtitle: 'Subtitles', '3d': '3D model', cad: 'CAD drawing', electronics: 'Circuit', map: 'Map', science: 'Scientific data', medical: 'Medical data', font: 'Font', game: 'Game file', rom: 'Game', mail: 'Mail', system: 'System file', web: 'Web page', crypto: 'Certificate', other: 'File' };
// Linux goes by content type, one per entry. Everything unknown is an octet-stream, and every text type is a kind of text/plain.
const mimes = 'application/octet-stream text/plain image/png image/jpeg image/gif image/webp image/bmp image/tiff image/svg+xml image/heif image/avif image/jxl image/jp2 image/x-icon image/x-tga image/x-exr image/x-dds image/x-xcf image/x-dcraw image/vnd.adobe.photoshop image/vnd.dxf image/vnd.dwg image/vnd.djvu application/pdf application/postscript application/illustrator application/epub+zip application/zip application/x-tar application/gzip application/x-7z-compressed application/vnd.rar application/x-iso9660-image application/json application/xml application/x-sqlite3 application/vnd.sqlite3 application/dicom application/geo+json application/vnd.google-earth.kml+xml application/vnd.openxmlformats-officedocument.wordprocessingml.document application/vnd.openxmlformats-officedocument.spreadsheetml.sheet application/vnd.openxmlformats-officedocument.presentationml.presentation application/msword application/vnd.ms-excel application/vnd.ms-powerpoint application/vnd.oasis.opendocument.text application/vnd.oasis.opendocument.spreadsheet application/vnd.oasis.opendocument.presentation application/rtf text/csv text/markdown text/html text/calendar text/vcard message/rfc822 model/gltf-binary model/gltf+json model/stl model/obj model/3mf audio/mpeg audio/flac audio/ogg audio/mp4 audio/x-wav audio/midi video/mp4 video/webm video/quicktime video/x-matroska font/ttf font/otf font/woff font/woff2'.split(' ');
const quiet = { role: 'Viewer', rank: 'Alternate' };
// Tauri turns these endings into Apple's content types, and next to a content type a Mac ignores every other ending of the same entry. So they get entries of their own.
const apple = { png: 'public.png', jpg: 'public.jpeg', jpeg: 'public.jpeg', gif: 'com.compuserve.gif', bmp: 'com.microsoft.bmp', tiff: 'public.tiff', tif: 'public.tiff', ico: 'com.microsoft.ico', heic: 'public.heic', heif: 'public.heif', webp: 'org.webmproject.webp', svg: 'public.svg-image', mp4: 'public.mpeg-4', mov: 'com.apple.quicktime-movie', avi: 'public.avi', mkv: 'org.matroska.mkv', mp3: 'public.mp3', wav: 'com.microsoft.waveform-audio', aac: 'public.aac-audio', m4a: 'com.apple.m4a-audio', pdf: 'com.adobe.pdf', txt: 'public.plain-text', rtf: 'public.rtf', html: 'public.html', htm: 'public.html', json: 'public.json', xml: 'public.xml' };
const groups = Object.entries(by).sort(([a], [b]) => a.localeCompare(b)).flatMap(([g, s]) => {
  const name = names[g] ?? 'File', known = [...s].filter(e => apple[e]).sort(), rest = [...s].filter(e => !apple[e]).sort();
  return [...rest.length ? [{ ext: rest, name, ...quiet }] : [], ...known.length ? [{ ext: known, contentTypes: [...new Set(known.map(e => apple[e]))], name, ...quiet }] : []];
});
const mac = [{ ext: [], contentTypes: ['public.data', 'public.content'], name: 'File', ...quiet }, ...groups];
const linux = mimes.map(mimeType => ({ ext: [], mimeType, name: 'File', ...quiet }));
const write = (file, change) => { const c = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}; change(c.bundle ??= {}); writeFileSync(file, JSON.stringify(c, null, 2).replace(/\[\n\s+([^[\]{}]*?)\n\s+\]/g, (_, s) => `[${s.replace(/\n\s+/g, ' ')}]`) + '\n'); };
write(conf, b => { b.fileAssociations = mac; });
write(conf.replace('.conf', '.linux.conf'), b => { b.fileAssociations = linux; });
// The Windows installer would take over every type it is told about, so it is told about none and only adds the app to each "Open with" list.
write(conf.replace('.conf', '.windows.conf'), b => { b.fileAssociations = []; });
const all = [...new Set(groups.flatMap(g => g.ext))].sort(), key = 'Software\\Classes\\Applications\\${MAINBINARYNAME}.exe', q = e => e.replaceAll('$', () => '$$');
writeFileSync(hook, `; Written by scripts/assoc.mjs
!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "${key}" "FriendlyAppName" "\${PRODUCTNAME}"
  WriteRegStr SHCTX "${key}\\shell\\open\\command" "" '"$INSTDIR\\\${MAINBINARYNAME}.exe" "%1"'
  WriteRegStr SHCTX "Software\\Classes\\Anyfile.File\\shell\\open\\command" "" '"$INSTDIR\\\${MAINBINARYNAME}.exe" "%1"'
  WriteRegStr SHCTX "Software\\Classes\\Anyfile.File\\shell\\open" "FriendlyAppName" "\${PRODUCTNAME}"
${all.map(e => `  WriteRegStr SHCTX "${key}\\SupportedTypes" ".${q(e)}" ""\n  WriteRegNone SHCTX "Software\\Classes\\.${q(e)}\\OpenWithProgids" "Anyfile.File"`).join('\n')}
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegKey SHCTX "${key}"
  DeleteRegKey SHCTX "Software\\Classes\\Anyfile.File"
${all.map(e => `  DeleteRegValue SHCTX "Software\\Classes\\.${q(e)}\\OpenWithProgids" "Anyfile.File"`).join('\n')}
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
`);
console.log(`${metas.length} types, ${all.length} extensions`);
