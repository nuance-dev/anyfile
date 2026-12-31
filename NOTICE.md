# What Muestro is built from

Muestro itself is under the MIT licence (`LICENSE`). It stands on the work below. The full licence texts are in `public/licences.txt`, which is part of every build. Nothing here is under the GPL. `node scripts/audit.mjs` checks this list.

## Under the LGPL, each a file of its own

These are used unchanged. They are never mixed into the rest of the code: each is a separate file in the build, so you can put your own build with the same exports in its place.

| What | File | Licence | Source |
| --- | --- | --- | --- |
| libheif 1.23 with libde265 | `libheif*.wasm`, from libheif-js | LGPL-3.0 | https://github.com/catdad-experiments/libheif-emscripten, https://github.com/strukturag/libheif, https://github.com/strukturag/libde265 |
| Open CASCADE Technology | `occt-import-js*.wasm`, from occt-import-js | LGPL-2.1 | https://github.com/kovacsv/occt-import-js, https://github.com/Open-Cascade-SAS/OCCT |
| Verovio | `verovio*.mjs`, from verovio | LGPL-3.0 | https://github.com/rism-digital/verovio |
| FFmpeg 7.1.1, with dav1d, libvpx, Opus, zlib and wasi-libc | `src/formats/video-common/engine/film.bin` | LGPL-2.1 or later; the others BSD, zlib, MIT | https://ffmpeg.org/releases/ffmpeg-7.1.1.tar.xz, `build.sh` beside it |
| FFmpeg 7.1.3, with zlib | `src/formats/video-retro/engine/retro.wasm` | LGPL-2.1 or later | https://ffmpeg.org/releases/ffmpeg-7.1.3.tar.xz, `build.sh` and `glue.c` beside it |
| FFmpeg 7.1, audio decoders | `src/formats/audio-common/wasm/wma.wasm`, `eac3.wasm` | LGPL-2.1 or later | https://github.com/audiojs/decode |
| FFmpeg, DTS decoder | `src/formats/audio-common/wasm/dts.wasm` | LGPL-2.1 or later, glue MPL-2.0 | https://github.com/Vanilagy/mediabunny, folder packages/dts |

None of these builds has the GPL parts of FFmpeg switched on.

## Under the MPL and the EPL

Used unchanged; the source is at the address given. alphaTab (MPL-2.0) https://github.com/CoderLine/alphaTab, web-ifc (MPL-2.0) https://github.com/ThatOpen/engine_web-ifc, DOMPurify (MPL-2.0 or Apache-2.0) https://github.com/cure53/DOMPurify, Graphviz (EPL) https://gitlab.com/graphviz/graphviz inside @hpcc-js/wasm-graphviz.

## Inside the packages

Some packages carry the work of others, compiled:

- @asciidoctor/core: Asciidoctor, MIT
- @audio/decode-amr: opencore-amr, Apache-2.0. @audio/decode-mpc: libmpcdec, BSD. @audio/decode-wavpack: WavPack, BSD. @caitun/speex: Speex, BSD
- @cornerstonejs: OpenJPEG (BSD-2-Clause), CharLS (BSD-3-Clause), OpenJPH (BSD-2-Clause)
- @embedpdf/pdfium: PDFium, BSD-3-Clause and Apache-2.0
- @h00w/basis-universal-transcoder: Basis Universal, Apache-2.0
- @jitl/quickjs-wasmfile-release-sync: QuickJS, MIT
- @lottiefiles/dotlottie-web: ThorVG, MIT
- @myriaddreamin/typst-ts-web-compiler: Typst, Apache-2.0
- @run-slicer/vf: Vineflower, Apache-2.0
- cadmpeg-ts: see its NOTICE in `public/licences.txt`
- chiptune3: libopenmpt, BSD-3-Clause
- flashraw and jxl-oxide-wasm: jxl-oxide, MIT or Apache-2.0
- libarchive-wasm: libarchive, BSD-2-Clause, with zlib, bzip2, xz and others
- ogv: libogg, libvorbis, libtheora, Opus, nestegg, libvpx and dav1d, all BSD or ISC
- pdfjs-dist: OpenJPEG, PDFium's JBIG2, QCMS and QuickJS; the Foxit fonts (BSD) and Liberation fonts (OFL-1.1); Adobe's character maps (BSD)
- rhino3dm: openNURBS, MIT
- xz-decompress: XZ Embedded, 0BSD

## Fonts

- `src/formats/tex/fonts/cm.bin`: Computer Modern, Euler and symbol fonts of the American Mathematical Society, OFL-1.1
- `src/formats/tex/fonts/typst/`: Libertinus Serif (OFL-1.1), New Computer Modern Math (GUST Font License), DejaVu Sans Mono (Bitstream Vera licence). List in `src/formats/tex/fonts/LICENCES.txt`
- `src/formats/diagrams/fonts/`: Excalifont, Virgil, Cascadia Code, Nunito, IBM Plex, Shantell Sans, cut down to Latin letters, OFL-1.1
- `src/formats/postscript/fonts.data.ts`: the Foxit fonts of PDFium, BSD-3-Clause, `src/formats/postscript/FONTS-LICENSE`
- `src/formats/dwg/stroke.data.ts`: Hershey Roman Simplex, `src/formats/dwg/FONTS-LICENSE`
- `src/formats/boards-kicad/letters.ts`: Newstroke, CC0
- `src/formats/video-retro/engine/spleen.bin`: Spleen, BSD-2-Clause, `src/formats/video-retro/engine/spleen.LICENSE`
- `src/formats/text-art/`: console fonts of FreeBSD (BSD-2-Clause), Unscii (public domain), Bedstead (CC0)
- `src/formats/game-things/kanji.ts`: a few characters of Yuji Syuku, OFL-1.1

## Pictures, maps and lists

- `src/views/map-earth.bin`, `src/views/map-earth-fine.bin`, `src/formats/sky-earth/earth-lines.ts`: Natural Earth, public domain
- `src/formats/diagrams/stencils/`: shapes from draw.io by JGraph, source Apache-2.0, icons CC BY 4.0. Converted to a compact form. Product icons and names belong to their owners
- `src/formats/voxels-blocks/bricks-parts.bin`: parts of the LDraw library, https://www.ldraw.org, CC BY 4.0, by the LDraw contributors. Converted to a compact form
- `src/formats/game-things/pieces.ts`: chess pieces by Colin M.L. Burnett, Wikimedia Commons, BSD-3-Clause
- `src/formats/audio-rare/wwise-books.bin`, `wwise-books-old.bin`: Vorbis code books, Xiph.Org, BSD-3-Clause, `src/formats/audio-rare/wwise-books.LICENSE.txt`
- `src/formats/sky-earth/`: airports from OurAirports, radar stations from NOAA, both public domain; weather tables from the WMO, https://github.com/wmo-im/BUFR4
- `src/formats/postscript/fonts.data.ts`, `src/formats/fonts/data.ts`: Adobe's glyph list, BSD-3-Clause

## Code that follows other code

- `src/formats/archives-retro/`: unarc-rs, delharc, stuffit-rs, unretro, deark, cabriolet, exav (MIT), ancient and acefile (BSD-2-Clause), `src/formats/archives-retro/LICENSES.txt`
- `src/formats/scans-comics/ace.ts`: acefile, BSD-2-Clause, `src/formats/scans-comics/ace.LICENSE.txt`
- `src/formats/video-common/braw.ts`, `braw-tables.ts`: braw_rs, MIT, `src/formats/video-common/braw.LICENSE.txt`
- `src/formats/image-modern/flif.ts`: the FLIF decoder, Apache-2.0
- `src/formats/trackers/hively.ts`: the HivelyTracker replayer, BSD-3-Clause
- `src/formats/scores/nwc.ts`: field order from music21, BSD-3-Clause
- `src/formats/embroidery-craft/stitch.ts`: a colour table from libembroidery, zlib
- `src/formats/audio-common/layers12.ts`: minimp3, CC0
- `src/formats/archives/ppmd.ts`, `src/formats/archives/zpaq.ts`, `src/formats/archives-retro/lzma.ts`: public domain descriptions and code
- `src/formats/vector-legacy/cdr.ts`: a Kaitai Struct description, MIT. `src/formats/vector-legacy/pen.ts`: a colour curve from pdf.js, Apache-2.0
- `src/formats/notes-ink/samsung.ts`: open notes on the format, MIT
- `src/formats/ai-models/schema-*.ts`: field names from CatBoost, MNN, ONNX, PaddlePaddle, SentencePiece, TensorFlow (Apache-2.0), Caffe and Core ML (BSD), ONNX Runtime (MIT)
- `src/formats/code-b/spirv-words.ts`: the SPIR-V grammar, Khronos Group, MIT. `src/formats/notebooks-maths/ti-tokens.ts`: the token sheet of the TI-Toolkit, MIT

## The desktop app

It is made with Tauri (MIT or Apache-2.0) and about 415 Rust crates listed in `src-tauri/Cargo.lock`. All of them are under MIT, Apache-2.0, BSD, ISC, Zlib, Unicode-3.0, CC0, 0BSD or the Unlicense, some with a choice, except cssparser, cssparser-macros, dtoa-short, option-ext and selectors, which are MPL-2.0, unchanged, from https://crates.io.

## Samples

Every folder in `samples/` has a `SOURCES.md` with where each file comes from and its licence. What may not be passed on is only linked, in `remote.json`.

## Packages

Everything `package.json` brings into the app, with what it brings along.

<!-- packages -->
| Package | Licence | Source |
| --- | --- | --- |
| @alexaltea/capstone-js | BSD-3-Clause | https://github.com/AlexAltea/capstone.js |
| @asciidoctor/core | MIT | https://github.com/asciidoctor/asciidoctor.js |
| @audio/decode-amr | Apache-2.0 | https://github.com/audiojs/decode |
| @audio/decode-gsm | MIT | https://github.com/audiojs/decode |
| @audio/decode-mpc | BSD-3-Clause | https://github.com/audiojs/decode |
| @audio/decode-wavpack | BSD-3-Clause | https://github.com/audiojs/decode |
| @babel/runtime | MIT | https://github.com/babel/babel |
| @caitun/speex | MIT | https://github.com/caitunai/speex |
| @codemirror/commands | MIT | https://code.haverbeke.berlin/codemirror/commands |
| @codemirror/language | MIT | https://code.haverbeke.berlin/codemirror/language |
| @codemirror/state | MIT | https://code.haverbeke.berlin/codemirror/state |
| @codemirror/streamparser | MIT | https://code.haverbeke.berlin/codemirror/streamparser |
| @codemirror/view | MIT | https://code.haverbeke.berlin/codemirror/view |
| @coderline/alphatab | MPL-2.0 | https://github.com/CoderLine/alphaTab |
| @cornerstonejs/codec-charls | MIT | https://github.com/cornerstonejs/codecs |
| @cornerstonejs/codec-openjpeg | MIT | https://github.com/cornerstonejs/codecs |
| @cornerstonejs/codec-openjph | MIT | https://github.com/cornerstonejs/codecs |
| @djot/djot | MIT | https://www.npmjs.com/package/@djot/djot |
| @e965/xlsx | Apache-2.0 | https://github.com/e965/sheetjs-npm-publisher |
| @embedpdf/pdfium | MIT | https://github.com/embedpdf/embed-pdf-viewer |
| @gmod/cram | MIT | https://github.com/GMOD/cram-js |
| @gmod/shared-read-cache | MIT | https://github.com/GMOD/shared-read-cache |
| @h00w/basis-universal-transcoder | MIT | https://github.com/hwei/Basis-Universal-Transcoder-Project |
| @hpcc-js/wasm-graphviz | Apache-2.0 | https://github.com/hpcc-systems/hpcc-js-wasm |
| @jitl/quickjs-ffi-types | MIT | https://github.com/justjake/quickjs-emscripten |
| @jitl/quickjs-wasmfile-release-sync | MIT | https://github.com/justjake/quickjs-emscripten |
| @jscad/modeling | MIT | https://github.com/jscad/OpenJSCAD.org |
| @lezer/common | MIT | https://code.haverbeke.berlin/lezer/common |
| @lezer/highlight | MIT | https://code.haverbeke.berlin/lezer/highlight |
| @lezer/lr | MIT | https://code.haverbeke.berlin/lezer/lr |
| @lottiefiles/dotlottie-web | MIT | https://github.com/LottieFiles/dotlottie-web |
| @marijn/find-cluster-break | MIT | https://code.haverbeke.berlin/marijn/find-cluster-break |
| @myriaddreamin/typst-ts-web-compiler | Apache-2.0 | https://github.com/Myriad-Dreamin/typst.ts |
| @petamoriken/float16 | MIT | https://github.com/petamoriken/float16 |
| @rive-app/canvas-advanced | MIT | https://github.com/rive-app/rive-wasm/tree/master/js |
| @run-slicer/vf | Apache License 2.0, MIT | https://www.npmjs.com/package/@run-slicer/vf |
| @shikijs/core | MIT | https://github.com/shikijs/shiki |
| @shikijs/engine-javascript | MIT | https://github.com/shikijs/shiki |
| @shikijs/engine-oniguruma | MIT | https://github.com/shikijs/shiki |
| @shikijs/langs | MIT | https://github.com/shikijs/shiki |
| @shikijs/primitive | MIT | https://github.com/shikijs/shiki |
| @shikijs/themes | MIT | https://github.com/shikijs/shiki |
| @shikijs/types | MIT | https://github.com/shikijs/shiki |
| @shikijs/vscode-textmate | MIT | https://github.com/shikijs/vscode-textmate |
| @tauri-apps/api | Apache-2.0 OR MIT | https://github.com/tauri-apps/tauri |
| @ungap/structured-clone | ISC | https://github.com/ungap/structured-clone |
| @xterm/headless | MIT | https://github.com/xtermjs/xterm.js |
| argparse | PSF-2.0 | https://github.com/nodeca/argparse |
| brotli | MIT | https://github.com/devongovett/brotli.js |
| bwip-js | MIT | https://github.com/metafloor/bwip-js |
| cadmpeg-ts | Apache-2.0 | https://github.com/taucad/cadmpeg-ts |
| carta1 | ISC | https://github.com/aynik/carta1 |
| carta3 | ISC | https://github.com/aynik/carta3 |
| ccount | MIT | https://github.com/wooorm/ccount |
| character-entities-html4 | MIT | https://github.com/wooorm/character-entities-html4 |
| character-entities-legacy | MIT | https://github.com/wooorm/character-entities-legacy |
| chiptune3 | MIT | https://github.com/DrSnuggles/chiptune |
| comma-separated-tokens | MIT | https://github.com/wooorm/comma-separated-tokens |
| crelt | MIT | https://code.haverbeke.berlin/marijn/crelt |
| dequal | MIT | https://github.com/lukeed/dequal |
| devlop | MIT | https://github.com/wooorm/devlop |
| dompurify | (MPL-2.0 OR Apache-2.0) | https://github.com/cure53/DOMPurify |
| draco3d | Apache-2.0 | https://github.com/google/draco |
| earcut | ISC | https://github.com/mapbox/earcut |
| fflate | MIT | https://github.com/101arrowz/fflate |
| flashraw | MIT OR Apache-2.0 | https://github.com/ybouane/flashraw |
| flatbuffers | Apache-2.0 | https://github.com/google/flatbuffers |
| fzstd | MIT | https://github.com/101arrowz/fzstd |
| generic-filehandle2 | MIT | https://github.com/GMOD/generic-filehandle2 |
| geotiff | MIT | https://github.com/geotiffjs/geotiff.js |
| gl-matrix | MIT | https://github.com/toji/gl-matrix |
| hachure-fill | MIT | https://github.com/pshihn/hachure-fill |
| hast-util-to-html | MIT | https://github.com/syntax-tree/hast-util-to-html |
| hast-util-whitespace | MIT | https://github.com/syntax-tree/hast-util-whitespace |
| hca.js | MIT | https://www.npmjs.com/package/hca.js |
| html-void-elements | MIT | https://github.com/wooorm/html-void-elements |
| hyparquet | MIT | https://github.com/hyparam/hyparquet |
| hyparquet-compressors | MIT | https://github.com/hyparam/hyparquet-compressors |
| hysnappy | MIT | https://github.com/hyparam/hysnappy |
| jpeg-js | BSD-3-Clause | https://github.com/eugeneware/jpeg-js |
| jpegxr | BSD-3-Clause | https://github.com/brion/jpegxr |
| js-yaml | MIT | https://github.com/nodeca/js-yaml |
| jxl-oxide-wasm | MIT OR Apache-2.0 | https://github.com/tirr-c/jxl-oxide |
| laz-perf | Apache-2.0 | https://github.com/hobuinc/laz-perf |
| lerc | Apache-2.0 | https://github.com/Esri/lerc |
| libarchive-wasm | MIT | https://github.com/ofk/libarchive-wasm |
| libheif-js | LGPL-3.0 | https://github.com/catdad-experiments/libheif-js |
| manifold-3d | Apache-2.0 | https://github.com/elalish/manifold |
| marked | MIT | https://github.com/markedjs/marked |
| mdast-util-to-hast | MIT | https://github.com/syntax-tree/mdast-util-to-hast |
| meshoptimizer | MIT | https://github.com/zeux/meshoptimizer |
| mgrs | MIT | https://github.com/proj4js/mgrs |
| micromark-util-character | MIT | https://github.com/micromark/micromark/tree/main/packages/micromark-util-character |
| micromark-util-encode | MIT | https://github.com/micromark/micromark/tree/main/packages/micromark-util-encode |
| micromark-util-sanitize-uri | MIT | https://github.com/micromark/micromark/tree/main/packages/micromark-util-sanitize-uri |
| micromark-util-symbol | MIT | https://github.com/micromark/micromark/tree/main/packages/micromark-util-symbol |
| micromark-util-types | MIT | https://github.com/micromark/micromark/tree/main/packages/micromark-util-types |
| numfmt | MIT | https://github.com/borgar/numfmt |
| occt-import-js | LGPL-2.1 | https://github.com/kovacsv/occt-import-js |
| ogv | MIT | https://github.com/bvibber/ogv.js |
| oniguruma-parser | MIT | https://github.com/slevithan/oniguruma-parser |
| oniguruma-to-es | MIT | https://github.com/slevithan/oniguruma-to-es |
| openchemlib | BSD-3-Clause | https://github.com/cheminfo/openchemlib-js |
| openskp | MIT | https://github.com/iamahsanmehmood/openskp |
| opentype.js | MIT | https://github.com/opentypejs/opentype.js |
| openvdb | MIT | https://github.com/mjurczyk/openvdb |
| pako | (MIT AND Zlib) | https://github.com/nodeca/pako |
| parse-headers | MIT | https://github.com/kesla/parse-headers |
| path-bool | MIT | https://github.com/r-flash/PathBool.js |
| path-data-parser | MIT | https://github.com/pshihn/path-data-parser |
| pdfjs-dist | Apache-2.0 | https://github.com/mozilla/pdf.js |
| perfect-freehand | MIT | https://github.com/steveruizok/perfect-freehand |
| points-on-curve | MIT | https://github.com/pshihn/bezier-points |
| points-on-path | MIT | https://github.com/pshihn/points-on-path |
| proj4 | MIT | https://github.com/proj4js/proj4js |
| property-information | MIT | https://github.com/wooorm/property-information |
| quick-lru | MIT | https://github.com/sindresorhus/quick-lru |
| quickjs-emscripten-core | MIT | https://github.com/justjake/quickjs-emscripten |
| regex | MIT | https://github.com/slevithan/regex |
| regex-recursion | MIT | https://github.com/slevithan/regex-recursion |
| regex-utilities | MIT | https://github.com/slevithan/regex-utilities |
| rhino3dm | MIT | https://github.com/mcneel/rhino3dm |
| roughjs | MIT | https://github.com/pshihn/rough |
| satellite.js | MIT | https://github.com/shashwatak/satellite-js |
| shiki | MIT | https://github.com/shikijs/shiki |
| smol-toml | BSD-3-Clause | https://github.com/squirrelchat/smol-toml |
| space-separated-tokens | MIT | https://github.com/wooorm/space-separated-tokens |
| stringify-entities | MIT | https://github.com/wooorm/stringify-entities |
| style-mod | MIT | https://code.haverbeke.berlin/marijn/style-mod |
| temml | MIT | https://github.com/ronkok/Temml |
| textile-js | MIT | https://github.com/borgar/textile-js |
| texture2ddecoder-wasm | MIT | https://github.com/fatal10110/unity-asset-reader |
| three | MIT | https://github.com/mrdoob/three.js |
| trim-lines | MIT | https://github.com/wooorm/trim-lines |
| unist-util-is | MIT | https://github.com/syntax-tree/unist-util-is |
| unist-util-position | MIT | https://github.com/syntax-tree/unist-util-position |
| unist-util-stringify-position | MIT | https://github.com/syntax-tree/unist-util-stringify-position |
| unist-util-visit | MIT | https://github.com/syntax-tree/unist-util-visit |
| unist-util-visit-parents | MIT | https://github.com/syntax-tree/unist-util-visit-parents |
| verovio | LGPL-3.0-only | https://github.com/rism-digital/verovio |
| vfile | MIT | https://github.com/vfile/vfile |
| vfile-message | MIT | https://github.com/vfile/vfile-message |
| w3c-keyname | MIT | https://github.com/marijnh/w3c-keyname |
| web-ifc | MPL-2.0 | https://github.com/ThatOpen/engine_web-ifc |
| web-worker | Apache-2.0 | https://github.com/developit/web-worker |
| wkt-parser | MIT | https://github.com/proj4js/wkt-parser |
| xml-utils | CC0-1.0 | https://github.com/DanielJDufour/xml-utils |
| xz-decompress | MIT | https://github.com/httptoolkit/xz-decompress |
| zstddec | MIT AND BSD-3-Clause | https://github.com/donmccurdy/zstddec |
| zwitch | MIT | https://github.com/wooorm/zwitch |
<!-- /packages -->

## Shown in the pictures

`docs/` shows files opened in Muestro. Two are not in `samples/`: Simple Design System by Figma (CC BY 4.0, Figma Community) and Car Concept from the Khronos glTF Sample Assets (CC BY 4.0, 2024 Darmstadt Graphics Group GmbH). The others are listed, with their authors, in the `SOURCES.md` of each sample folder.

The desktop at https://nuance-dev.github.io/muestro/desk/ and the film of it open fifteen files: the two above, Deer (Procreate), Villa (SketchUp) and Bird (Rive), all MIT, the KiCad ruler (CC BY 4.0), Nabla (OFL 1.1), and others in the public domain, under CC0 or made for Muestro. Authors and sources are in the `SOURCES.md` or `remote.json` of each sample folder. The wallpaper was drawn for Muestro.
