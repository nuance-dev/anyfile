// What the empty window knows: the names of things it opens, written behind the invitation and seen only near the pointer.
const NAMES = `ttf otf woff2 pfb glyphs ufo sfd nes gba nds n64 sfc z64 uasset vpk proto graphql pcap evtx ipynb xmind lnk psd ai fig sketch xd indd afdesign afphoto procreate kra xcf clip sai cdr penpot graffle drawio canvas excalidraw svg eps pdf ps djvu xps epub mobi azw3 fb2 cbz cbr ibooks
docx doc pages odt rtf wpd wps tex typ md rst adoc org xlsx xls numbers ods csv tsv parquet dta sav sas7bdat rds pptx ppt key odp one enex eml msg mbox pst vcf ics
heic avif jxl webp jpg png gif tiff bmp exr hdr dpx tga dds ktx2 pcx ico icns cur ani jp2 qoi flif bpg pbm xbm iff ilbm koa scr art cr3 cr2 nef arw raf dng orf rw2 x3f pef iiq
mp3 flac wav aac m4a ogg opus aiff wma ape wv caf amr dsf mid mod xm it s3m sid nsf spc vgm ahx musicxml mscz gp5 als flp logicx band aup3 rpp sf2 fxp
mp4 mov mkv webm avi flv wmv mxf rm vob swf y4m srt ass vtt sub ttml edl otio prproj aep lottie riv
dwg dxf step iges sat 3dm skp ifc rvt scad f3d catpart sldprt ipt stl obj 3mf amf gcode ply glb gltf fbx blend c4d usdz abc dae lwo 3ds max vox vdb splat las laz e57 pcd gbr brd sch gds spice
shp geojson kml gpx osm mbtiles pmtiles gpkg topojson geotiff nc grib2 hdf fits dcm nii mrc czi nd2 svs edf vhdr pdb cif mol sdf xyz fasta fastq gb bam vcd mzml jcamp
zip rar 7z tar gz xz zst br lz4 cab arj lzh ace sit cpio deb rpm apk ipa jar dmg iso img vhdx qcow2 vmdk wim squashfs d64 adf hfs tzx
json yaml toml xml plist ini reg sqlite db mdb accdb dbf duckdb leveldb avro orc arrow msgpack cbor bson sql har log mat npy npz pickle safetensors gguf onnx tflite h5 pth mlmodel
exe dll elf dylib wasm class pyc dex so com smd rom pk3 wad bsp mdl vmf unitypackage pak mca schem nbt gox aseprite tmx
bdf fon torrent pem crt p12 gpg kdbx webloc url desktop pkpass bib ris enw cube icc ase gpl aco patch diff lua swift zig hs clj erl jl nim cob f90 pas bas asm glsl wgsl hlsl vhd
dot puml mmd bpmn vsdx mpp mm opml fdx fountain celtx sla pub qxd warc mhtml maff webarchive wacz zim pes dst jef exp hus vp3 xpk tap t64 prg sna z80 dsk atr woz`.split(/\s+/);

export default function wall(host: HTMLElement) {
  const box = document.createElement('div'); box.id = 'wall'; box.ariaHidden = 'true'; host.prepend(box);
  const words = [...new Set(NAMES)]; for (let i = words.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [words[i], words[j]] = [words[j], words[i]]; }
  new ResizeObserver(() => { const n = Math.min(6000, Math.ceil(innerWidth * innerHeight / 1100)); let s = ''; for (let i = 0; i < n; i++) s += words[i % words.length] + ' '; box.textContent = s; }).observe(host);
  let rest = 0; host.addEventListener('pointermove', e => { if (e.pointerType === 'touch') return; box.style.setProperty('--x', e.clientX + 'px'); box.style.setProperty('--y', e.clientY + 'px'); box.classList.remove('wave'); box.classList.add('lit'); clearTimeout(rest); rest = window.setTimeout(() => box.classList.remove('lit'), 1200); });
  host.addEventListener('pointerleave', () => box.classList.remove('lit')); box.addEventListener('animationend', () => box.classList.remove('wave')); box.classList.add('wave');
}
