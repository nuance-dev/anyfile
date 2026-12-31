// Packs the extension for VS Code: npx vite build && node scripts/vscode.mjs, which leaves out/muestro.vsix. The code is in vscode/, the viewer in it is dist/.
import { cpSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'; import { execFileSync } from 'node:child_process';
const F = 'src/formats', known = new Set((await Promise.all(readdirSync(F).filter(f => existsSync(`${F}/${f}/meta.ts`)).map(f => import(`../${F}/${f}/meta.ts`)))).flatMap(m => m.default).flatMap(m => m.ext.map(e => e.toLowerCase())));
// What VS Code shows as "binary" opens in Muestro by itself. What it can show in its own way only gets Muestro as a second choice.
const FIRST = `psd psb ai fig sketch xd procreate kra xcf afdesign afphoto afpub cdr indd idml eps clip rive lottie heic heif avif tif tiff exr hdr dds tga ktx ktx2 jp2 jxl qoi icns pcx djvu
dng cr2 cr3 nef arw raf orf rw2 dwg dgn sldprt sldasm slddrw ipt iam f3d catpart prt 3dm skp fcstd glb fbx blend c4d max 3ds usdz abc stl 3mf ifczip rvt
pdf docx doc pptx ppt xlsx xls xlsb odt ods odp pages numbers key pub vsd vsdx mpp one pbix twbx epub mobi azw3 cbz cbr
parquet arrow feather avro orc npy npz h5 hdf5 nc mat sas7bdat sav dta rds rdata sqlite sqlite3 db duckdb mdb accdb onnx safetensors gguf tflite mlmodel dcm nii nrrd mrc fits root pcap pcapng
shp gpkg mbtiles pmtiles laz las e57 zip 7z rar tar gz tgz xz bz2 zst jar whl deb rpm dmg iso apk ipa msg pst mscz sib gp5 mid midi flac aiff aif als pes dst uasset unitypackage aseprite nes sfc gb gba class wasm`.split(/\s+/);
const SECOND = 'png jpg jpeg gif webp bmp ico svg mp3 wav ogg mp4 webm mov mkv ttf otf woff woff2 step stp igs iges dxf ifc obj ply gltf usd usda dae kicad_pcb kicad_sch brd sch gbr drl cif pdb mol sdf gpx kml geojson eml mbox musicxml abc html ipynb excalidraw drawio'.split(' ');
const odd = [...FIRST, ...SECOND].filter(e => !known.has(e)); if (odd.length) console.log('not ours, left out:', odd.join(' ')); const mine = l => [...new Set(l)].filter(e => known.has(e));
const { version } = JSON.parse(readFileSync('package.json', 'utf8')), at = 'out/vscode'; rmSync(at, { recursive: true, force: true }); mkdirSync(at, { recursive: true });
cpSync('dist', `${at}/web`, { recursive: true, filter: p => !/dist\/(desk|open|sw\.js|view\.html|link\.js|badge\.svg|share\.jpg|manifest\.webmanifest)/.test(p) }); for (const f of ['extension.js', 'README.md']) copyFileSync(`vscode/${f}`, `${at}/${f}`); copyFileSync('LICENSE', `${at}/LICENSE`); copyFileSync('NOTICE.md', `${at}/NOTICE.md`); copyFileSync('docs/icon.png', `${at}/icon.png`);
const first = mine(FIRST), second = mine(SECOND).filter(e => !first.includes(e)), pattern = l => l.map(e => ({ filenamePattern: `*.${[...e].map(c => /[a-z]/.test(c) ? `[${c}${c.toUpperCase()}]` : c).join('')}` }));
writeFileSync(`${at}/package.json`, JSON.stringify({
  name: 'muestro', displayName: 'Muestro: PSD, DWG, SolidWorks, Figma, RAW and 4,000 more', description: 'Opens the files VS Code can’t. Everything is read on your computer.', version, publisher: 'nuance-dev', license: 'MIT', icon: 'icon.png', main: './extension.js', engines: { vscode: '^1.90.0' }, extensionKind: ['ui'],
  repository: { type: 'git', url: 'https://github.com/nuance-dev/muestro' }, homepage: 'https://nuance-dev.github.io/muestro/', bugs: 'https://github.com/nuance-dev/muestro/issues', categories: ['Visualization', 'Data Science', 'Other'], keywords: ['viewer', 'preview', 'psd', 'dwg', 'cad', '3d', 'parquet', 'excel', 'figma', 'raw'], capabilities: { untrustedWorkspaces: { supported: true }, virtualWorkspaces: true },
  contributes: {
    commands: [{ command: 'muestro.open', title: 'Open in Muestro' }], menus: { 'explorer/context': [{ command: 'muestro.open', when: '!explorerResourceIsFolder', group: 'navigation@30' }] },
    // one language for all of them, so that the list of languages stays as it was; the Marketplace finds the extension by these endings
    languages: [{ id: 'muestro', aliases: ['Muestro'], extensions: first.map(e => `.${e}`) }],
    customEditors: [{ viewType: 'muestro.view', displayName: 'Muestro', priority: 'default', selector: pattern(first) }, ...second.length ? [{ viewType: 'muestro.also', displayName: 'Muestro', priority: 'option', selector: pattern(second) }] : []],
  },
}, null, 2));
if (!process.argv.includes('--folder')) execFileSync('npx', ['--yes', '@vscode/vsce@4.1.1', 'package', '--no-dependencies', '--skip-license', '-o', '../muestro.vsix'], { cwd: at, stdio: 'inherit' });
console.log(`${first.length} endings at once, ${second.length} on request`);
