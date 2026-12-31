import type { Bytes, Meta } from '../../core/types.ts';
const text = (b: Bytes, n = 65536) => new TextDecoder(b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8').decode(b.subarray(0, n));
const has = (re: RegExp, n = 65536) => (b: Bytes) => re.test(text(b, n));
/** Names inside a ZIP, as far as the first bytes show them. */
const zip = (re: RegExp) => (b: Bytes) => b[0] === 0x50 && b[1] === 0x4b && re.test(new TextDecoder('latin1').decode(b));
/** A ZIP that only its name tells apart. */
const named = (b: Bytes, n: string, e: string) => b[0] === 0x50 && b[1] === 0x4b && n.toLowerCase().endsWith(`.${e}`);
const gp = (v: string) => [{ at: 1, is: `'FICHIER GUITAR PRO v${v}` }, { at: 1, is: `'FICHIER GUITARE PRO v${v}` }];

export default [
  { id: 'midi', name: 'MIDI song', ext: ['mid', 'midi', 'smf'], group: 'music', magic: [{ is: "'MThd" }] },
  { id: 'kar', name: 'Karaoke MIDI song', ext: ['kar'], group: 'music', sniff: (b, n) => /\.kar$/i.test(n) && new TextDecoder('latin1').decode(b.subarray(0, 4)) === 'MThd' },
  { id: 'rmi', name: 'Windows MIDI song', ext: ['rmi'], group: 'music', magic: [{ is: '52 49 46 46 ?? ?? ?? ?? 52 4D 49 44' }] },
  { id: 'xmf', name: 'Mobile ringtone', ext: ['mxmf', 'xmf'], group: 'music', magic: [{ is: "'XMF_" }] },
  { id: 'musicxml', name: 'MusicXML score', ext: ['musicxml', 'xml'], group: 'music', sniff: has(/<score-(partwise|timewise)[\s>]/, 8192) },
  { id: 'mxl', name: 'Compressed MusicXML score', ext: ['mxl'], group: 'music', sniff: (b, n) => zip(/application\/vnd\.recordare\.musicxml|META-INF\/container\.xml[^]*?\.musicxml/)(b) || named(b, n, 'mxl') },
  { id: 'mei', name: 'MEI score', ext: ['mei'], group: 'music', sniff: has(/<(\w+:)?mei[\s>][^>]*music-encoding\.org/, 16384) },
  { id: 'abc-tune', name: 'ABC tune', ext: ['abc'], group: 'music', sniff: has(/^(%abc|X:\s*\d+[^\n]*\r?\n(?:[^\n]*\n){0,60}?K:)/m, 8192) },
  { id: 'guitar-pro-3', name: 'Guitar Pro 3 tab', ext: ['gp3'], group: 'music', magic: gp('3') },
  { id: 'guitar-pro-4', name: 'Guitar Pro 4 tab', ext: ['gp4'], group: 'music', magic: gp('4') },
  { id: 'guitar-pro-5', name: 'Guitar Pro 5 tab', ext: ['gp5'], group: 'music', magic: gp('5') },
  { id: 'guitar-pro-6', name: 'Guitar Pro 6 tab', ext: ['gpx'], group: 'music', magic: [{ is: "'BCFZ" }, { is: "'BCFS" }] },
  { id: 'guitar-pro-7', name: 'Guitar Pro tab', ext: ['gp'], group: 'music', sniff: zip(/Content\/(score\.gpif|BinaryStylesheet|PartConfiguration)/) },
  { id: 'alphatex', name: 'alphaTex tab', ext: ['atex', 'alphatex'], group: 'music' },
  { id: 'tabledit', name: 'TablEdit tab', ext: ['tef'], group: 'music', magic: [{ at: 56, is: "'debt" }] },
  { id: 'capella-xml', name: 'Capella score', ext: ['capx'], group: 'music', sniff: (b, n) => named(b, n, 'capx') || has(/<score\s+xmlns="http:\/\/www\.whc\.de/, 2048)(b) },
  { id: 'mscz', name: 'MuseScore score', ext: ['mscz'], group: 'music', sniff: zip(/[^\/\\\x00-\x1f]\.mscx/) },
  { id: 'mscx', name: 'MuseScore score, open form', ext: ['mscx'], group: 'music', sniff: has(/<museScore\s+version=/, 2048) },
  { id: 'dorico', name: 'Dorico score', ext: ['dorico'], group: 'music', sniff: (b, n) => named(b, n, 'dorico') || zip(/supplementary_data\/scoreinfo|scorelibrary\.(dtn|xml)/)(b) },
  { id: 'finale', name: 'Finale score', ext: ['musx'], group: 'music', sniff: (b, n) => named(b, n, 'musx') || zip(/NotationMetadata\.xml/)(b) },
  { id: 'tuxguitar', name: 'TuxGuitar song', ext: ['tg'], group: 'music', magic: [{ at: 1, is: '00 54 00 75 00 78 00 47 00 75 00 69 00 74 00 61 00 72' }], sniff: (b, n) => /\.tg$/i.test(n) && zip(/content\.xml/)(b) },
  { id: 'noteworthy', name: 'NoteWorthy score', ext: ['nwc'], group: 'music', magic: [{ is: "'[NoteWorthy ArtWare]" }, { is: "'[NWZ]" }] },
  { id: 'noteworthy-text', name: 'NoteWorthy score, as text', ext: ['nwctxt'], group: 'music', magic: [{ is: "'!NoteWorthyComposer" }] },
  { id: 'humdrum', name: 'Humdrum score', ext: ['krn', 'hmd', 'kern'], group: 'music', sniff: has(/^\*\*(kern|text|dynam)(\t|\r?$)/m, 16384) },
  { id: 'utau', name: 'UTAU song', ext: ['ust'], group: 'music', magic: [{ is: "'[#VERSION]" }, { is: "'[#SETTING]" }] },
  { id: 'openutau', name: 'OpenUtau song', ext: ['ustx'], group: 'music', sniff: has(/^ustx_version:/m, 8192) },
  { id: 'vocaloid-2', name: 'Vocaloid 2 song', ext: ['vsq'], group: 'music', sniff: b => b[0] === 0x4d && b[1] === 0x54 && b[2] === 0x68 && /DM:0000:/.test(new TextDecoder('latin1').decode(b.subarray(0, 4096))) },
  { id: 'vocaloid-3', name: 'Vocaloid song', ext: ['vsqx'], group: 'music', sniff: has(/<vsq[34][\s>]/, 2048) },
  { id: 'vocaloid-5', name: 'Vocaloid 5 song', ext: ['vpr'], group: 'music', sniff: zip(/Project[\\/]sequence\.json/) },
  { id: 'synthv', name: 'Synthesizer V song', ext: ['svp'], group: 'music', sniff: has(/"(renderConfig|mainGroup)"\s*:|"library"\s*:[^]{0,4000}"(tracks|time)"\s*:/, 65536) },
  { id: 'synthv-1', name: 'Synthesizer V song, first version', ext: ['s5p'], group: 'music', sniff: has(/"beatPerMinute"\s*:/, 16384) },
  { id: 'cevio', name: 'CeVIO song', ext: ['ccs'], group: 'music', sniff: has(/<Scenario\s[^>]*Code=/, 1024) },
  { id: 'chordpro', name: 'ChordPro song', ext: ['cho', 'chordpro', 'crd', 'chopro', 'pro'], group: 'music', sniff: h => h[0] !== 60 && !has(/^\{smcl\}/, 20)(h) && has(/^\s*\{\s*(title|t|start_of_chorus|soc|start_of_verse|artist|subtitle|st)\s*(\}|:[^{}\n]*\})\s*$/mi, 4096)(h) },
  { id: 'opensong', name: 'OpenSong song', ext: [], group: 'music', sniff: has(/<song>[^]{0,3000}<lyrics>/, 4096) },
  { id: 'typed-tab', name: 'Guitar tab', ext: ['tab', 'btab'], group: 'music', sniff: has(/(?:^[ ]*[A-Ga-g][#b]?[ ]*[|:][-\dxhpbrs~/\\()|:. ]{12,}\r?\n){4}/m, 32768) },
] satisfies Meta[];
