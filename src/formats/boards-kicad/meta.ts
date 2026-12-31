import type { Bytes, Meta } from '../../core/types.ts';
import { old } from './eagle-kind.ts';
/** The same bytes are asked for by many types here: read them once. */
const memo = <A extends number[]>(f: (h: Bytes, ...a: A) => string) => { let last: Bytes | null = null, said: Record<string, string> = {}; return (h: Bytes, ...a: A) => { if (h !== last) { last = h; said = {}; } return said[a.join()] ??= f(h, ...a); }; };
const text = memo((h: Bytes, n = 400) => { let s = ''; for (let i = 0; i < Math.min(n, h.length); i++) if (h[i]) s += String.fromCharCode(h[i]); return s; });
const starts = (re: RegExp) => (h: Bytes) => re.test(text(h));
const eagle = (tag: string) => (h: Bytes) => { const s = text(h, 65536); return s.slice(0, 600).includes('<eagle') && new RegExp(`<${tag}[ >]`).test(s.replace(/<description[^]*?<\/description>/g, '')); };
/** Names of the files at the front of a ZIP. */
const inside = (h: Bytes) => { const out: string[] = []; if (h[0] !== 0x50 || h[1] !== 0x4b) return out; for (let i = 0; i + 30 < h.length && out.length < 200; i++) if (h[i] === 0x50 && h[i + 1] === 0x4b && h[i + 2] === 3 && h[i + 3] === 4) { const n = h[i + 26] | h[i + 27] << 8; if (n && n < 300) { out.push(String.fromCharCode(...h.subarray(i + 30, i + 30 + n))); i += 29 + n; } } return out; };
const FILM = /\.(?:gtl|gbl|gts|gbs|gto|gbo|gtp|gbp|gko|gml|gm\d+|g\d+l?|gbr|ger|drl|xln|gbrjob|stc|sts|plc|cmp|crc|drd)$/i;
const film = (h: Bytes) => { const t = text(h, 8000).replace(/[\r\n]/g, ''); return /%FS[LTDAI]*X\d\dY\d\d/.test(t) && /%(?:MO(?:MM|IN)|ADD\d+|AM[^*%]+)\*?|\*%?G0?[14]|D0?[123]\*/.test(t); };
const drill = (h: Bytes) => /^\s*(?:;[^\n]*\n\s*)*M48\s/.test(text(h, 4000)) && /(?:INCH|METRIC|M7[12]|T\d+[CFS])/.test(text(h, 8000));
/** Compound files name their parts in UTF-16, and Altium's are its own. */
const ole = (h: Bytes, name: RegExp, mine: RegExp, words?: RegExp, n = '') => { if (h[0] !== 0xd0 || h[1] !== 0xcf || h[2] !== 0x11 || h[3] !== 0xe0) return false; const t = text(h, 65536); return words ? words.test(t) || name.test(n) && mine.test(t) : name.test(n) && mine.test(t) || mine.test(t); };
export default [
  { id: 'kicad-pcb', name: 'KiCad circuit board', ext: ['kicad_pcb'], group: 'electronics', sniff: starts(/^\s*\(kicad_pcb\b/) },
  { id: 'kicad-mod', name: 'KiCad footprint', ext: ['kicad_mod'], group: 'electronics', sniff: starts(/^\s*\((?:module|footprint)\s/) },
  { id: 'kicad-sch', name: 'KiCad schematic', ext: ['kicad_sch'], group: 'electronics', sniff: starts(/^\s*\(kicad_sch\b/) },
  { id: 'kicad-sym', name: 'KiCad symbol library', ext: ['kicad_sym'], group: 'electronics', sniff: starts(/^\s*\(kicad_symbol_lib\b/) },
  { id: 'kicad-wks', name: 'KiCad drawing sheet', ext: ['kicad_wks'], group: 'electronics', sniff: starts(/^\s*\((?:page_layout|drawing_sheet|kicad_wks)\b/) },
  { id: 'eagle-board', name: 'Eagle circuit board', ext: ['brd'], group: 'electronics', sniff: h => old(h) === 'board' || eagle('board')(h) },
  { id: 'eagle-schematic', name: 'Eagle schematic', ext: ['sch'], group: 'electronics', sniff: h => old(h) === 'schematic' || eagle('schematic')(h) },
  { id: 'eagle-library', name: 'Eagle parts library', ext: ['lbr'], group: 'electronics', sniff: (h, n) => old(h) === 'library' || /\.lbr$/i.test(n) ? text(h).includes('<eagle') : eagle('drawing')(h) && !eagle('(?:board|schematic)')(h) && eagle('library')(h) },
  { id: 'gerber', name: 'Gerber film', ext: ['gbr', 'ger', 'gtl', 'gbl', 'gts', 'gbs', 'gto', 'gbo', 'gtp', 'gbp', 'gko', 'gm1', 'gml', 'g1', 'g2', 'g3', 'g4', 'g2l', 'g3l', 'pho', 'art', 'gdo', 'cmp', 'sol', 'stc', 'sts', 'plc', 'pls', 'crc'], group: 'electronics', sniff: film },
  { id: 'excellon', name: 'Circuit board drill file', ext: ['drl', 'xln', 'xnc', 'exc', 'drd', 'ncd'], group: 'electronics', sniff: drill },
  { id: 'gerber-zip', name: 'Circuit board films', ext: ['zip'], group: 'electronics', sniff: h => { const n = inside(h).filter(p => !p.endsWith('/') && !/__MACOSX|\.DS_Store/.test(p)); return n.length > 0 && n.some(p => FILM.test(p)) && n.every(p => FILM.test(p) || /\.(?:txt|csv|pdf|png|gpi|dri|rep|rpt|apr|extrep|rul|ldp|html|pos|xlsx?|json|g[dg]\d)$|(?:^|\/)[^.]+$/i.test(p)); } },
  { id: 'gerber-job', name: 'Gerber job', ext: ['gbrjob'], group: 'electronics', sniff: h => /"FilesAttributes"|"GeneralSpecs"/.test(text(h, 8000)) && /^\s*\{/.test(text(h, 20)) },
  { id: 'altium-board', name: 'Altium circuit board', ext: ['pcbdoc', 'cmpcbdoc', 'cspcbdoc'], group: 'electronics', sniff: (h, n) => ole(h, /pcbdoc$/i, /Board6|FileHeaderSix|Tracks6|Pads6/, undefined, n) },
  { id: 'altium-footprints', name: 'Altium footprint library', ext: ['pcblib'], group: 'electronics', sniff: (h, n) => ole(h, /pcblib$/i, /PCB 6\.0 Binary Library File|ComponentParamsTOC/, undefined, n) },
  { id: 'altium-schematic', name: 'Altium schematic', ext: ['schdoc', 'cmschdoc', 'csschdoc'], group: 'electronics', sniff: (h, n) => ole(h, /schdoc$/i, /Schematic Capture Binary File|FileHeader/, /Schematic Capture Binary File/, n) },
  { id: 'altium-symbols', name: 'Altium symbol library', ext: ['schlib'], group: 'electronics', sniff: (h, n) => ole(h, /schlib$/i, /Schematic Library Editor|FileHeader/, /Schematic Library Editor Binary File/, n) },
  { id: 'kicad-old-sch', name: 'KiCad schematic (before version 6)', ext: ['sch'], group: 'electronics', sniff: starts(/^EESchema Schematic File/) },
  { id: 'kicad-old-lib', name: 'KiCad symbol library (before version 6)', ext: ['lib'], group: 'electronics', sniff: starts(/^EESchema-LIBRARY/) },
  { id: 'kicad-old-brd', name: 'KiCad circuit board (before version 4)', ext: ['brd'], group: 'electronics', sniff: starts(/^PCBNEW-BOARD/) },
  { id: 'ipc-2581', name: 'IPC-2581 circuit board', ext: ['cvg', 'ipc2581'], group: 'electronics', sniff: h => /<IPC-2581[\s>]/.test(text(h, 4000)) },
  { id: 'geda-pcb', name: 'gEDA circuit board', ext: ['pcb'], group: 'electronics', sniff: h => { const t = text(h, 8000); return /^\s*PCB\s*[[(]\s*"/m.test(t) && /^\s*(?:Grid|FileVersion|Cursor|Groups|Layer)\s*[[(]/m.test(t); } },
  { id: 'specctra-dsn', name: 'Specctra design', ext: ['dsn'], group: 'electronics', sniff: starts(/^\s*\((?:pcb|PCB)\s/) },
  { id: 'specctra-ses', name: 'Specctra routing', ext: ['ses'], group: 'electronics', sniff: starts(/^\s*\(session\s/) },
  { id: 'tscircuit', name: 'tscircuit board', ext: ['circuit.json'], group: 'electronics', sniff: h => { const t = text(h, 6000); return /^\s*[[{]/.test(t) && /"type"\s*:\s*"(?:source_(?:port|component|group|project_metadata|trace|net|board)|pcb_(?:board|smtpad|component|trace|port)|schematic_component)"/.test(t); } },
  { id: 'easyeda-board', name: 'EasyEDA circuit board', ext: ['easyeda'], group: 'electronics', sniff: h => { const t = text(h, 65536); return /^\s*\{/.test(t) && /"docType"\s*:\s*"?3"?/.test(t) && /"canvas"\s*:\s*"CA~/.test(t); } },
  { id: 'fritzing', name: 'Fritzing sketch', ext: ['fzz', 'fz'], group: 'electronics', sniff: h => inside(h).some(n => /\.fz$/i.test(n)) || /<module\b[^>]*\bfritzingVersion/.test(text(h, 2000)) && /<(?:instances|boards|views|programs)\b/.test(text(h, 8000)) },
  { id: 'fritzing-part', name: 'Fritzing part', ext: ['fzpz', 'fzbz'], group: 'electronics', sniff: h => { const n = inside(h); return n.some(p => /\.fzp$/i.test(p)) && !n.some(p => /\.fz$/i.test(p)); } },
  { id: 'kicad-pro', name: 'KiCad project', ext: ['kicad_pro'], group: 'electronics', sniff: (h, n) => /\.kicad_pro$/i.test(n) && /^\s*\{/.test(text(h, 40)) },
] satisfies Meta[];
