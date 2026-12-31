import type { Meta } from '../../core/types.ts';
const T = (h: Uint8Array, n = 65536) => new TextDecoder('latin1').decode(h.subarray(0, n)), first = (h: Uint8Array) => { let i = h[0] === 0xef ? 3 : 0; while (i < 400 && h[i] <= 32) i++; return h[i]; };
const json = (re: RegExp, ...more: RegExp[]) => (h: Uint8Array) => { const c = first(h); if (c !== 0x7b && c !== 0x5b && c !== 0x1e) return false; const s = T(h); return re.test(s) && more.every(m => m.test(s)); };
const xml = (re: RegExp, n = 8192) => (h: Uint8Array) => (first(h) === 0x3c || h[0] >= 0xfe) && re.test(h[0] >= 0xfe ? T(h, n * 2).replace(/\0/g, '') : T(h, n));
const zip = (re: RegExp) => (h: Uint8Array) => h[0] === 0x50 && h[1] === 0x4b && h[2] === 3 && re.test(T(h)), sql = (re: RegExp, not?: RegExp) => (h: Uint8Array) => { if (h[0] !== 0x53 || h[1] !== 0x51 || h[13] !== 0x20 || h[14] !== 0x33) return false; const s = T(h); return re.test(s) && !not?.test(s); };
const lines = (h: Uint8Array, n: number) => T(h, 4096).split(/\r?\n/).slice(0, n), GEOJSON = /"type"\s*:\s*"(FeatureCollection|Feature|Point|MultiPoint|LineString|MultiLineString|Polygon|MultiPolygon|GeometryCollection)"/;
const WKT = /^\ufeff?\s*(SRID=\d+;\s*)?(MULTI)?(POINT|LINESTRING|POLYGON|CURVE|SURFACE|GEOMETRYCOLLECTION|CIRCULARSTRING|COMPOUNDCURVE|CURVEPOLYGON|TIN|TRIANGLE|POLYHEDRALSURFACE)\s*(Z|M|ZM)?\s*(\(|EMPTY)/i;
/** A map tile is one or more layers, each a field 3 that opens with its name or its version. */
const mvt = (h: Uint8Array) => { if (h[0] !== 0x1a) return false; let p = 1; while (h[p] & 128 && p < 6) p++; p++; if (h[p] === 0x78 && h[p + 1] < 4) p += 2; if (h[p] !== 0x0a || !h[p + 1] || h[p + 1] > 80) return false; const n = h[p + 1]; for (let i = 0; i < n; i++) if (h[p + 2 + i] < 32) return false; const next = h[p + 2 + n]; return next === 0x12 || next === 0x1a || next === 0x22 || next === 0x28 || next === 0x78; };
const osm = (h: Uint8Array) => h[0] === 0 && h[1] === 0 && T(h, 40).includes('OSMHeader'), iso = (h: Uint8Array) => /^\d{5}[ 1-3]?L[E ]?1? ?/.test(T(h, 10)) && /DSID/.test(T(h, 3000)) && /DSSI|DSPM|FRID/.test(T(h, 6000));
export default [
  { id: 'geojson', name: 'GeoJSON map', ext: ['geojson', 'gjson'], group: 'map', sniff: h => json(GEOJSON, /"(coordinates|features|geometry|geometries)"\s*:/)(h) && !/"type"\s*:\s*"Topology"/.test(T(h, 2000)) },
  { id: 'geojsonseq', far: 'lines', name: 'GeoJSON lines', ext: ['geojsonl', 'geojsons', 'geojsonseq', 'ndgeojson', 'geojsonl.json'], group: 'map', sniff: h => (h[0] === 0x1e || /^\s*\{[^\n]*\}\s*\n\s*\{/.test(T(h))) && json(/^\s*\x1e?\s*\{\s*"type"\s*:\s*"Feature"/, /"geometry"\s*:/)(h) },
  { id: 'topojson', name: 'TopoJSON map', ext: ['topojson', 'topo.json'], group: 'map', sniff: h => json(/"type"\s*:\s*"Topology"/)(h) && !/"type"\s*:\s*"FeatureCollection"/.test(T(h, 300)) },
  { id: 'esrijson', name: 'ArcGIS features', ext: ['esrijson'], group: 'map', sniff: json(/"geometryType"\s*:\s*"esriGeometry\w+"|"features"\s*:\s*\[\s*\{\s*"(attributes|geometry)"\s*:/, /"(attributes|spatialReference)"\s*:/) },
  { id: 'overpass', name: 'Overpass answer', ext: ['overpassjson'], group: 'map', sniff: json(/"osm3s"\s*:|"generator"\s*:\s*"(Overpass|CGImap|openstreetmap)/i, /"elements"\s*:/) },
  { id: 'kml', name: 'Google Earth map', ext: ['kml'], group: 'map', sniff: xml(/<(\w+:)?kml[\s>]/) },
  { id: 'kmz', name: 'Google Earth package', ext: ['kmz'], group: 'map', sniff: zip(/PK\x03\x04[\s\S]{26}(?:[^\x00-\x1f]{0,80}\/)?[^\x00-\x1f/]{1,80}\.kml/i) },
  { id: 'shp', name: 'Shapefile', ext: ['shp', 'shx'], group: 'map', magic: [{ is: '00 00 27 0A 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00' }] },
  { id: 'shapefile-zip', name: 'Zipped shapefile', ext: ['shz', 'shp.zip'], group: 'map', sniff: (h, n) => zip(/PK\x03\x04[\s\S]{26}[^\x00-\x1f]{0,200}\.(shp|shx|prj|sbn|cpg|shp\.xml)/i)(h) && !/\.gdbtable/.test(T(h)) && (/\.(shp|dbf|shx)/i.test(T(h)) || /shp|shapefile/i.test(n)) },
  { id: 'prj', name: 'Map projection', ext: ['prj', 'qpj'], group: 'map', sniff: h => /^\ufeff?\s*(PROJCS|GEOGCS|GEOCCS|COMPD_CS|PROJCRS|GEOGCRS|GEODCRS|BOUNDCRS|COMPOUNDCRS)\s*\[\s*"/i.test(T(h, 200)) },
  { id: 'gpkg', name: 'GeoPackage', ext: ['gpkg', 'gpkx'], group: 'map', sniff: sql(/gpkg_contents/) },
  { id: 'spatialite', name: 'SpatiaLite map', ext: ['sqlite', 'spatialite', 'db', 'sqlite3'], group: 'map', sniff: sql(/CREATE TABLE ["'`]?geometry_columns/i, /gpkg_contents/) },
  { id: 'mbtiles', name: 'Map tiles', ext: ['mbtiles'], group: 'map', sniff: sql(/CREATE (TABLE|VIEW) (IF NOT EXISTS )?["'`[]?tiles[\s\S]{0,400}(zoom_level|tile_data)/i, /gpkg_contents/) },
  { id: 'pmtiles', name: 'PMTiles map', ext: ['pmtiles'], group: 'map', magic: [{ is: "'PMTiles" }] },
  { id: 'mvt', name: 'Vector map tile', ext: ['mvt', 'pbf', 'vector.pbf'], group: 'map', sniff: mvt },
  { id: 'osm-pbf', name: 'OpenStreetMap extract', ext: ['osm.pbf', 'pbf'], group: 'map', sniff: osm },
  { id: 'osm', name: 'OpenStreetMap data', ext: ['osm'], group: 'map', sniff: xml(/<osm[\s>]/, 3000) },
  { id: 'osc', name: 'OpenStreetMap changes', ext: ['osc'], group: 'map', sniff: xml(/<osmChange[\s>]/, 3000) },
  { id: 'o5m', name: 'OpenStreetMap o5m', ext: ['o5m', 'o5c'], group: 'map', magic: [{ is: 'FF E0 04 6F 35 6D 32' }, { is: 'FF E0 04 6F 35 63 32' }] },
  { id: 'osm-opl', name: 'OpenStreetMap OPL', ext: ['osm.opl', 'opl'], group: 'map', sniff: h => lines(h, 4).slice(0, 3).filter(Boolean).every(l => /^[nwr]-?\d+ v\d* ?d?/.test(l)) && /^[nwr]-?\d+ v/.test(T(h, 40)) },
  { id: 'wkt', name: 'Well-known text', ext: ['wkt', 'ewkt'], group: 'map', sniff: h => WKT.test(T(h, 200)) },
  { id: 'wkb', name: 'Well-known binary', ext: ['wkb', 'ewkb', 'wkb.hex'], group: 'map', sniff: h => /^(\\x|0x)?0[01](0[1-7]0000[02-9a-e][0-9a-f]|[02-9a-e][0-9a-f]00000[1-7])[\da-f\s]{20,}$/i.test(T(h, 400).trim()) },
  { id: 'gml', name: 'GML map', ext: ['gml', 'xml', 'gfs'], group: 'map', sniff: h => xml(/<([\w-]+:)?(FeatureCollection|SpatialDataset|AIXMBasicMessage|Dictionary)[\s>]/)(h) && /xmlns(:\w+)?\s*=\s*["']http:\/\/www\.opengis\.net\/(gml|wfs)/.test(T(h, 16384)) || xml(/<gml:(Point|LineString|Polygon|Curve|Surface|Multi\w+)[\s>][\s\S]{0,300}<gml:(pos|coord)/)(h) && !/<(rss|feed|jml|JCSDataFile)[\s>]/i.test(T(h, 3000)) && !/citygml|<(\w+:)?CityModel/.test(T(h)) },
  { id: 'georss', name: 'News with places', ext: ['atom', 'georss', 'rss'], group: 'map', sniff: h => xml(/<(rss|feed|rdf:RDF)[\s>]/i, 3000)(h) && /<(georss:(point|line|polygon|box|where|circle)|geo:lat|geo:Point)[\s>]/i.test(T(h)) },
  { id: 'mapinfo-mif', name: 'MapInfo interchange', ext: ['mif'], group: 'map', sniff: h => /^\ufeff?\s*version\s+\d+/i.test(T(h, 60)) && /^\s*(charset|delimiter|columns|coordsys)\b/im.test(T(h, 600)) },
  { id: 'mapinfo-tab', name: 'MapInfo table', ext: ['tab'], group: 'map', sniff: h => /^\s*!table\s*\r?\n\s*!version/i.test(T(h, 200)) || h[256] === 0xB2 && h[257] === 0x57 && h[258] === 0x87 && h[259] === 0x02 },
  { id: 'flatgeobuf', name: 'FlatGeobuf map', ext: ['fgb'], group: 'map', magic: [{ is: '66 67 62 ?? 66 67 62' }] },
  { id: 'geobuf', name: 'Geobuf map', ext: ['geobuf', 'pbf'], group: 'map' },
  { id: 'polyline', name: 'Encoded route', ext: ['polyline', 'polyline6'], group: 'map' },
  { id: 'filegdb', name: 'Esri geodatabase', ext: ['gdb.zip', 'gdb'], group: 'map', sniff: zip(/a0000000[\da-f]\.(gdbtable|gdbtablx|gdbindexes|spx|\w+\.atx)/i) },
  { id: 'gdbtable', name: 'Geodatabase table', ext: ['gdbtable'], group: 'map', sniff: (h, n) => /\.gdbtable$/i.test(n) && (h[0] === 3 || h[0] === 4) && !h[1] && !h[2] && !h[3] },
  { id: 'e00', name: 'ArcInfo export', ext: ['e00'], group: 'map', sniff: h => /^\s*EXP\s+[01]\s/.test(T(h, 40)) },
  { id: 's57', name: 'Nautical chart', ext: ['000', '001'], group: 'map', sniff: iso },
  { id: 'qgs', name: 'QGIS project', ext: ['qgs'], group: 'map', sniff: xml(/<qgis\b[^>]*projectname/) },
  { id: 'qgz', name: 'QGIS project package', ext: ['qgz'], group: 'map', sniff: zip(/PK\x03\x04[\s\S]{26}[^\x00-\x1f/]{1,120}\.(qgs|qgd)/) },
  { id: 'qlr', name: 'QGIS layer', ext: ['qlr'], group: 'map', sniff: xml(/<qlr[\s>]/) },
  { id: 'lyrx', name: 'ArcGIS Pro layer', ext: ['lyrx', 'mapx', 'pagx'], group: 'map', sniff: json(/"type"\s*:\s*"CIM(Layer|Map|Layout)Document"/) },
  { id: 'aprx', name: 'ArcGIS Pro project', ext: ['aprx', 'ppkx', 'aptx'], group: 'map', sniff: zip(/GISProject\.(xml|json)/i) },
  { id: 'arcmap', name: 'ArcMap layers', ext: ['lyr', 'mxd', 'mxt'], group: 'map', sniff: h => { if (h[0] !== 0xd0 || h[1] !== 0xcf || h[2] !== 0x11 || h[3] !== 0xe0) return false; for (let i = 512; i + 128 <= h.length; i += 128) if (h[i + 1] === 0 && (h[i] === 76 && h[i + 64] === 12 && h[i + 2] === 97 && h[i + 4] === 121 && h[i + 8] === 114 || h[i] === 77 && h[i + 2] === 120 && h[i + 4] === 32 && h[i + 6] === 68 && h[i + 8] === 111)) return true; return false; } },
  { id: 'osm-poly', name: 'Map outline', ext: ['poly'], group: 'map', sniff: h => { const l = lines(h, 4); return l.length === 4 && !!l[1]?.trim() && /^\S{1,60}\s*$/.test(l[0] ?? '') && /^!?\S{1,60}\s*$/.test(l[1]) && l.slice(2, 4).every(s => /^\s+-?[\d.]+(E[+-]?\d+)?\s+-?[\d.]+(E[+-]?\d+)?\s*$/i.test(s)); } },
  { id: 'bna', name: 'Atlas BNA map', ext: ['bna'], group: 'map', sniff: h => /^\s*"[^"\n]*"\s*,\s*"[^"\n]*"\s*(,\s*"[^"\n]*"\s*)?,\s*-?\d+\s*$/.test(lines(h, 1)[0] ?? '') && /^\s*-?[\d.]+\s*[, ]\s*-?[\d.]+/.test(lines(h, 2)[1] ?? '') },
  { id: 'arcgen', name: 'ArcInfo generate', ext: ['gen'], group: 'map' },
  { id: 'gmt-vector', name: 'GMT vector map', ext: ['gmt'], group: 'map', sniff: h => /^# ?@VGMT1/.test(T(h, 20)) },
  { id: 'jml', name: 'OpenJUMP map', ext: ['jml'], group: 'map', sniff: xml(/<JCSDataFile[\s>]|<JCSGMLInputTemplate[\s>]/) },
  { id: 'mapml', name: 'MapML map', ext: ['mapml'], group: 'map', sniff: xml(/<(mapml-|mapml[\s>])/) },
] satisfies Meta[];
