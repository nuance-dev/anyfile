// Writes the two base maps next to this file from Natural Earth (public domain, naturalearthdata.com).
// node src/views/map-earth.mjs <the geojson folder of the natural-earth-vector repository>
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
const dir = process.argv[2], load = f => JSON.parse(readFileSync(`${dir}/${f}.geojson`, 'utf8')).features.filter(f => f.geometry), low = p => Object.fromEntries(Object.entries(p).map(([k, v]) => [k.toLowerCase(), v]));
const parts = g => ({ LineString: c => [c], MultiLineString: c => c, Polygon: c => c, MultiPolygon: c => c.flat() })[g.type]?.(g.coordinates) ?? [];

/* Douglas and Peucker, without recursion. Distances in degrees, longitudes shrunk by latitude. */
function simplify(p, tol) {
  const n = p.length; if (n < 5 || !tol) return p; const keep = new Uint8Array(n), closed = p[0][0] === p[n - 1][0] && p[0][1] === p[n - 1][1]; keep[0] = keep[n - 1] = 1; const todo = [];
  if (closed) { let m = 0, d = 0; p.forEach((q, i) => { const e = (q[0] - p[0][0]) ** 2 + (q[1] - p[0][1]) ** 2; if (e > d) { d = e; m = i; } }); keep[m] = 1; todo.push([0, m], [m, n - 1]); } else todo.push([0, n - 1]);
  while (todo.length) { const [a, b] = todo.pop(), k = Math.max(.25, Math.cos(p[a][1] * Math.PI / 180)), ax = p[a][0] * k, ay = p[a][1], dx = p[b][0] * k - ax, dy = p[b][1] - ay, l = dx * dx + dy * dy; let at = 0, far = tol * tol; for (let i = a + 1; i < b; i++) { const x = p[i][0] * k - ax, y = p[i][1] - ay, t = l ? Math.max(0, Math.min(1, (x * dx + y * dy) / l)) : 0, d = (x - t * dx) ** 2 + (y - t * dy) ** 2; if (d > far) { far = d; at = i; } } if (at) { keep[at] = 1; todo.push([a, at], [at, b]); } }
  return p.filter((_, i) => keep[i]);
}
/* A point well inside a shape: the middle of the widest free circle on a coarse grid, refined. Mercator, so labels sit where they look right. */
const my = lat => Math.log(Math.tan(Math.PI / 4 + Math.max(-84, Math.min(84, lat)) * Math.PI / 360)) * 180 / Math.PI, back = y => Math.atan(Math.exp(y * Math.PI / 180)) * 360 / Math.PI - 90;
function inside(rings) {
  const r = rings.map(q => simplify(q, .1).map(([x, y]) => [x, my(y)])), dist = (x, y) => { let d = 1e9, on = false; for (const q of r) for (let i = 1; i < q.length; i++) { const [ax, ay] = q[i - 1], [bx, by] = q[i], dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0; d = Math.min(d, Math.hypot(x - ax - t * dx, (y - ay - t * dy) * 1.8)); if (ay > y !== by > y && x < dx * (y - ay) / dy + ax) on = !on; } return on ? d : -d; };
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [x, y] of r[0]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } let best = [-1e9, 0, 0], sx = (x1 - x0) / 24, sy = (y1 - y0) / 24, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  for (let step = 0; step < 4; step++) { for (let i = -12; i <= 12; i++) for (let j = -12; j <= 12; j++) { const x = cx + i * sx, y = cy + j * sy, d = dist(x, y); if (d > best[0]) best = [d, x, y]; } cx = best[1]; cy = best[2]; sx /= 8; sy /= 8; } return [best[1], back(best[2])];
}

const pack = (file, q, layers, labels) => {
  const head = Buffer.from(JSON.stringify({ q, layers: Object.keys(layers), ...labels })), out = [], v = n => { while (n > 127) { out.push(n & 127 | 128); n = Math.floor(n / 128); } out.push(n); }, z = n => v(n < 0 ? -n * 2 - 1 : n * 2); let points = 0;
  for (const l of Object.values(layers)) { let x = 0, y = 0; const good = l.map(([k, p]) => [k, p.map(([a, b]) => [Math.round(a * q), Math.round(b * q)]).filter((c, i, all) => !i || c[0] !== all[i - 1][0] || c[1] !== all[i - 1][1])]).filter(([, p]) => p.length > 1); v(good.length); for (const [k, p] of good) { v(k); v(p.length); points += p.length; for (const [a, b] of p) { z(a - x); z(b - y); x = a; y = b; } } }
  const size = Buffer.alloc(4); size.writeUInt32LE(head.length); const b = deflateSync(Buffer.concat([size, head, Buffer.from(out)]), { level: 9 }); writeFileSync(new URL(file, import.meta.url), b); console.log(file, points, 'points', b.length, 'bytes', Object.entries(layers).map(([k, l]) => `${k} ${l.length}`).join(', '));
};
const layer = (f, tol, keep = () => true, kind = () => 0) => load(f).flatMap(f => { const p = low(f.properties); return keep(p) ? parts(f.geometry).map(c => [kind(p), simplify(c, tol)]) : []; });
const claim = p => /disputed|control|indefinite|indeterminant|unrecognized/i.test(p.featurecla) ? 1 : 0, border = p => !/^(lease|overlay)/i.test(p.featurecla);
const r3 = n => Math.round(n * 1000) / 1000;

const countries = load('ne_50m_admin_0_countries').map(f => low(f.properties)).filter(p => p.name_en && p.name_en !== 'Siachen Glacier').map(p => [p.name_en.replace(/^People's Republic of China$/, 'China'), r3(p.label_x), r3(p.label_y), p.min_label, p.max_label]);
const states = new Set(load('ne_50m_admin_1_states_provinces_lines').map(f => low(f.properties).adm0_name));
const places = load('ne_10m_populated_places_simple').map(f => f.properties).filter(p => p.name).sort((a, b) => a.min_zoom - b.min_zoom || b.pop_max - a.pop_max), lands = [...new Set(places.map(p => p.adm0name))], town = p => [p.name.replace(/\s+/g, ' ').trim(), r3(p.longitude), r3(p.latitude), p.min_zoom, p.adm0cap ? 1 : 0, lands.indexOf(p.adm0name)];
const seas = load('ne_10m_geography_marine_polys').filter(f => f.properties.name_en || f.properties.name).map(f => { const g = f.geometry, all = g.type === 'Polygon' ? [g.coordinates] : g.coordinates, area = p => Math.abs(p[0].reduce((a, c, i, r) => i ? a + r[i - 1][0] * my(c[1]) - c[0] * my(r[i - 1][1]) : 0, 0)), big = all.sort((a, b) => area(b) - area(a))[0], p = f.properties; return [(p.name_en || p.name).replace(/^./, c => c.toUpperCase()), ...inside(big).map(r3), p.min_label, p.max_label, p.featurecla === 'ocean' ? 1 : 0]; });
pack('map-earth.bin', 200, { land: layer('ne_50m_land', .008), lakes: layer('ne_50m_lakes', .008), rivers: layer('ne_50m_rivers_lake_centerlines', .01, p => p.scalerank <= 5), states: layer('ne_50m_admin_1_states_provinces_lines', .01), borders: layer('ne_50m_admin_0_boundary_lines_land', .008, border, claim) }, { countries, seas, lands, places: places.filter(p => p.min_zoom < 5).map(town) });
pack('map-earth-fine.bin', 1000, { land: layer('ne_10m_land', .0015), lakes: layer('ne_10m_lakes', .003, p => p.scalerank <= 8), rivers: layer('ne_10m_rivers_lake_centerlines', .004, p => p.scalerank <= 8), states: layer('ne_10m_admin_1_states_provinces_lines', .004, p => states.has(p.adm0_name)), borders: layer('ne_10m_admin_0_boundary_lines_land', .002, border, claim) }, { places: places.filter(p => p.min_zoom >= 5).map(town) });
