import { decodeText } from '../../core/bytes.ts';
import type { Input, Open, Opened } from '../../core/types.ts';
import { atlas, stem } from './kit.ts';

const read: Open = async (id, i) => {
  const b = i.bytes, n = stem(i.name).replace(/\.(osm|geojson|vector|topo|gdb|shp)$/i, ''); if (!b.length) throw new Error('This file is empty.');
  switch (id) {
    case 'geojson': return (await import('./json.ts')).geojson(b, n); case 'geojsonseq': return (await import('./json.ts')).lines(decodeText(b), n); case 'topojson': return (await import('./json.ts')).topojson(b, n); case 'esrijson': return (await import('./json.ts')).esri(b, n);
    case 'overpass': { const j = (await import('./json.ts')).parse(decodeText(b)); if (!Array.isArray(j?.elements)) throw new Error('This is not an Overpass answer.'); return (await import('./osm.ts')).overpass(j, n); } case 'geobuf': return atlas([{ name: n, feats: (await import('./json.ts')).geobuf(b) }]); case 'flatgeobuf': return (await import('./json.ts')).flatgeobuf(b, n);
    case 'kml': return (await import('./kml.ts')).kml(b, n); case 'kmz': return (await import('./kml.ts')).kmz(b, n); case 'gml': return (await import('./gml.ts')).gml(b, n); case 'georss': return (await import('./gml.ts')).georss(b, n);
    case 'shp': return (await import('./shp.ts')).shapefile(i); case 'shapefile-zip': return (await import('./shp.ts')).shapeZip(b); case 'prj': return (await import('./shp.ts')).prj(b);
    case 'gpkg': return (await import('./base.ts')).gpkg(b, n); case 'spatialite': return (await import('./base.ts')).spatial(b, n); case 'mbtiles': return (await import('./base.ts')).mbtiles(b, n); case 'pmtiles': return (await import('./tiles.ts')).pmtiles(b, n); case 'mvt': return (await import('./tiles.ts')).tile(b, i.name);
    case 'osm-pbf': return (await import('./osm.ts')).osmPbf(b, n); case 'osm': return (await import('./osm.ts')).osmXml(b, n, false); case 'osc': return (await import('./osm.ts')).osmXml(b, n, true); case 'o5m': return (await import('./osm.ts')).o5m(b, n); case 'osm-opl': return (await import('./osm.ts')).opl(b, n);
    case 'mapinfo-mif': return (await import('./mapinfo.ts')).mif(i); case 'mapinfo-tab': return (await import('./mapinfo.ts')).tab(i); case 'filegdb': return (await import('./gdb.ts')).gdbZip(b); case 'gdbtable': return (await import('./gdb.ts')).gdbTable(i); case 'e00': return (await import('./e00.ts')).e00(b, n); case 's57': return (await import('./nautical.ts')).s57(b, n);
    case 'qgs': case 'qgz': case 'qlr': return (await import('./projects.ts')).qgis(i, near(i)); case 'lyrx': return (await import('./projects.ts')).lyrx(i, near(i)); case 'arcmap': return (await import('./projects.ts')).arcmap(i, near(i)); case 'aprx': return (await import('./projects.ts')).aprx(i, near(i));
  }
  const t = await import('./texts.ts'); switch (id) { case 'wkt': return t.wktFile(b, n); case 'wkb': return t.wkbFile(b, n); case 'polyline': return t.polyline(b, n); case 'osm-poly': return t.poly(b, n); case 'bna': return t.bna(b, n); case 'arcgen': return t.gen(b, n); case 'gmt-vector': return t.gmt(b, n); case 'jml': return t.jml(b, n); case 'mapml': return t.mapml(b, n); }
  throw new Error('This is not a map.');
};
const KIND: Record<string, string> = { geojson: 'geojson', json: 'geojson', shp: 'shp', gpkg: 'gpkg', kml: 'kml', kmz: 'kmz', gml: 'gml', tab: 'mapinfo-tab', mif: 'mapinfo-mif', fgb: 'flatgeobuf', sqlite: 'spatialite', zip: 'filegdb', topojson: 'topojson' };
/** A project names its data by path. Only a file beside the project, or in a folder under it, can be reached. */
const near = (i: Input) => async (file: string, layer?: string): Promise<Opened | null> => {
  const p = decodeURI(file.replace(/%(?![\da-f]{2})/gi, '%25')).replace(/\\/g, '/').replace(/^\.\//, ''), base = p.split('/').pop()!, kind = KIND[base.split('.').pop()!.toLowerCase()]; if (!kind) return null; for (const path of new Set([p, base])) { if (/^(\/|[a-z]:|\.\.)/i.test(path)) continue; const bytes = await i.sibling(path).catch(() => null); if (!bytes) continue; const dir = path.slice(0, path.length - base.length), o = await open(kind, { name: base, ext: base.split('.').pop()!, bytes, sibling: s => i.sibling(dir + s) });
    if (layer && o.view.kind === 'map' && ['gpkg', 'filegdb', 'spatialite'].includes(kind)) { const m = await import('./base.ts'); const only = kind === 'gpkg' ? await m.gpkg(bytes, base, layer) : null; return only ?? o; } return o; } return null;
};
/** What people see when it fails is a sentence, whatever went wrong inside. */
const open: Open = async (id, i) => { try { return await read(id, i); } catch (e) { const m = e instanceof Error ? e.message : ''; throw /^[A-Z][^{}<>"]*[^.]\.$/.test(m) && !/JSON|DataView|undefined/.test(m) ? e : new Error('This file is damaged or cut short.'); } };
export default open;
