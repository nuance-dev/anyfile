import type { Bytes, Meta } from '../../core/types.ts';
/** The same bytes are asked for by many types here: read them once. */
const memo = <A extends number[]>(f: (h: Bytes, ...a: A) => string) => { let last: Bytes | null = null, said: Record<string, string> = {}; return (h: Bytes, ...a: A) => { if (h !== last) { last = h; said = {}; } return said[a.join()] ??= f(h, ...a); }; };
const T = new TextDecoder(), txt = memo((h: Bytes, n = 65536) => (h[0] === 0xff && h[1] === 0xfe ? new TextDecoder('utf-16le') : T).decode(h.subarray(0, n)));
const has = (re: RegExp, n = 65536) => (h: Bytes) => re.test(txt(h, n)), xml = (re: RegExp) => (h: Bytes) => { const s = txt(h, 20000); return /^\s*</.test(s) && re.test(s); };
const zipped = (h: Bytes) => h[0] === 0x50 && h[1] === 0x4b && h[2] === 3 && h[3] === 4;
/** Names of the files in the first part of a ZIP, in order. */
const inside = (h: Bytes) => { const out: string[] = []; if (zipped(h)) for (let i = 0; i + 30 < h.length && out.length < 400; i++) if (h[i] === 0x50 && h[i + 1] === 0x4b && h[i + 2] === 3 && h[i + 3] === 4) { const n = h[i + 26] | h[i + 27] << 8; if (n < 512) out.push(txt(h.subarray(i + 30, i + 30 + n))); i += 29 + n; } return out; };
const json = (...res: RegExp[]) => (h: Bytes) => { const s = txt(h); return /^\s*\{/.test(s) && res.every(r => r.test(s)); };
export default [
  { id: 'ifc', name: 'Building model (IFC)', ext: ['ifc'], group: 'cad', sniff: has(/^\s*ISO-10303-21\s*;[\s\S]*FILE_SCHEMA\s*\(\s*\(\s*'IFC/i, 16384) },
  { id: 'ifczip', name: 'Building model (zipped IFC)', ext: ['ifczip'], group: 'cad', sniff: h => /\.ifc(xml)?$/i.test(inside(h)[0] ?? '') },
  { id: 'ifcxml', name: 'Building model (IFC as XML)', ext: ['ifcxml', 'xml'], group: 'cad', sniff: xml(/<(\w+:)?ifcXML[\s>]|<(\w+:)?iso_10303_28\b[^>]*ifc|<IfcProject\s[^>]*\btype="IfcProject"/i) },
  { id: 'ifcjson', name: 'Building model (IFC as JSON)', ext: ['ifcjson', 'json'], group: 'cad', sniff: h => /^\s*\{\s*("type"\s*:\s*"IfcProject"|"type"\s*:\s*"ifcJSON"|"file_schema"\s*:\s*"IFC)/i.test(txt(h, 2000)) || /^\s*\{/.test(txt(h, 20)) && /"schemaIdentifier"\s*:\s*"IFC/i.test(txt(h, 4000)) },
  { id: 'bcfzip', name: 'Building issues (BCF)', ext: ['bcf', 'bcfzip'], group: 'cad', sniff: h => inside(h).some(n => /(^|\/)(bcf\.version|markup\.bcf)$/i.test(n)) },
  { id: 'gbxml', name: 'Building energy model (gbXML)', ext: ['gbxml', 'xml'], group: 'cad', sniff: xml(/<(\w+:)?gbXML[\s>]/) },
  { id: 'energyplus', name: 'EnergyPlus building', ext: ['idf', 'imf'], group: 'cad', sniff: h => { const s = txt(h).replace(/!.*/g, '').replace(/\s+/g, ' '); return !/(^|;) ?OS:/.test(s) && /(^|;) ?(Version|Zone|Building|Material|Schedule:\w+|RunPeriod|SimulationControl|Timestep|GlobalGeometryRules|BuildingSurface:Detailed) ?,[^;]*;/i.test(s); } },
  { id: 'epjson', name: 'EnergyPlus building (JSON)', ext: ['epjson', 'json'], group: 'cad', sniff: json(/"(BuildingSurface:Detailed|SimulationControl|GlobalGeometryRules|RunPeriod|Schedule:Compact)"\s*:\s*\{|"version_identifier"\s*:/, /"(Building|Version|BuildingSurface:Detailed|Zone|AirLoopHVAC|Construction)"\s*:\s*\{/) },
  { id: 'openstudio', name: 'OpenStudio building', ext: ['osm', 'osc'], group: 'cad', sniff: has(/^[ \t]*OS:[A-Z]\w+(:\w+)*[ \t]*,/m) },
  // Both Dragonfly and Honeybee use ModelProperties. Check for the Room2D hierarchy first.
  { id: 'dragonfly', name: 'Dragonfly floor plans', ext: ['dfjson', 'json'], group: 'cad', sniff: json(/"buildings"\s*:\s*\[/, /"unique_stories"\s*:\s*\[/, /"room_2ds"\s*:\s*\[/, /"type"\s*:\s*"Room2D"/) },
  { id: 'honeybee', name: 'Honeybee building', ext: ['hbjson', 'json'], group: 'cad', sniff: json(/"type"\s*:\s*"(Model|Room|Face3D)"/, /"(rooms|faces|orphaned_faces|energy|radiance)"\s*:|"ModelProperties"/, /"(boundary|identifier|ModelEnergyProperties)"/) },
  { id: 'citygml', name: 'City model (CityGML)', ext: ['gml', 'citygml', 'xml'], group: 'map', sniff: xml(/<(\w+:)?CityModel[\s>]/) },
  { id: 'cityjson', name: 'City model (CityJSON)', ext: ['city.json', 'cityjson', 'json'], group: 'map', sniff: json(/"type"\s*:\s*"CityJSON"|"CityObjects"\s*:/) },
  { id: 'cityjsonseq', name: 'City model (CityJSON sequence)', ext: ['city.jsonl', 'cityjsonl', 'jsonl'], group: 'map', sniff: h => { const s = txt(h), n = s.indexOf('\n'); return /^\s*\{/.test(s) && /"type"\s*:\s*"CityJSON(Feature)?"/.test(n < 0 ? s : s.slice(0, n)) && n > 0 && /^\s*\{[\s\S]*"type"\s*:\s*"CityJSONFeature"/.test(s.slice(n)); } },
  { id: 'indoorgml', name: 'Indoor map (IndoorGML)', ext: ['gml', 'indoorgml'], group: 'map', sniff: xml(/<(\w+:)?IndoorFeatures[\s>]/) },
  { id: 'landxml', name: 'Land survey (LandXML)', ext: ['landxml', 'xml'], group: 'cad', sniff: xml(/<(\w+:)?LandXML[\s>]/) },
  { id: 'sh3d', name: 'Sweet Home 3D home', ext: ['sh3d', 'sh3x'], group: 'cad', sniff: (h, f) => { const n = inside(h); return zipped(h) && /\.sh3[dx]$/i.test(f) || n.includes('Home.xml') || n[0] === 'Home' || n.length > 3 && /^\d+(\/|$)/.test(n[0]) && n.every(x => /^(\d+(\/.*)?|Home|ContentDigests)$/.test(x)); } },
  { id: 'sh3f', name: 'Sweet Home 3D furniture', ext: ['sh3f'], group: 'design', sniff: (h, f) => zipped(h) && /\.sh3f$/i.test(f) || inside(h).some(n => /^PluginFurnitureCatalog.*\.properties$/.test(n)) },
  { id: 'roomplan', name: 'Scanned room (RoomPlan)', ext: ['roomplan.json', 'json'], group: 'cad', sniff: json(/"(walls|sections|floors)"\s*:\s*\[/, /"transform"\s*:\s*\[/, /"dimensions"\s*:\s*\[/, /"(confidence|completedEdges|coreModel|parentIdentifier)"\s*:/) },
] satisfies Meta[];
