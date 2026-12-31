import type { Bytes, Meta } from '../../core/types.ts';

const latin = new TextDecoder('latin1'), seen = new WeakMap<Bytes, { t: string; root: string; json: boolean; zip: string[] }>();
/** The start of the file as text, its first XML tag, and the first names in a ZIP. Worked out once for all the sniffs below. */
const top = (h: Bytes) => {
  let s = seen.get(h); if (s) return s;
  let t = latin.decode(h.subarray(0, 16384)); if (t.includes('\0') && (h[0] === 0xff || h[0] === 0xfe || h[1] === 0)) t = t.replace(/\0/g, '').slice(h[0] >= 0xfe ? 2 : 0); if (t.startsWith('\u00ef\u00bb\u00bf')) t = t.slice(3);
  const first = /\S/.exec(t)?.[0], json = first === '{' || first === '['; let root = ''; const zip: string[] = [];
  if (first === '<') for (let i = t.indexOf('<'); i >= 0; i = t.indexOf('<', i + 1)) { const c = t[i + 1]; if (c === '!' && t.startsWith('<!--', i)) { i = t.indexOf('-->', i); if (i < 0) break; continue; } if (c === '?' || c === '!') continue; root = t.slice(i, i + 1200); break; }
  if (json) t = latin.decode(h);
  if (h[0] === 0x50 && h[1] === 0x4b) for (let i = 0; i + 46 < h.length && zip.length < 24; i++) if (h[i] === 0x50 && h[i + 1] === 0x4b && h[i + 2] === 3 && h[i + 3] === 4) { const n = h[i + 26] | h[i + 27] << 8; zip.push(latin.decode(h.subarray(i + 30, i + 30 + Math.min(n, 200))).toLowerCase()); i += 29 + n; }
  seen.set(h, s = { t, root, json, zip }); return s;
};
const text = (r: RegExp, ...more: RegExp[]) => (h: Bytes) => { const s = top(h).t; return r.test(s) && more.every(m => m.test(s)); };
const xml = (tag: RegExp, then?: RegExp) => (h: Bytes) => { const s = top(h); return tag.test(s.root) && (!then || then.test(s.t)); };
const json = (r: RegExp, ...more: RegExp[]) => (h: Bytes) => { const s = top(h); return s.json && r.test(s.t) && more.every(m => m.test(s.t)); };
const zip = (r: RegExp) => (h: Bytes) => top(h).zip.some(n => r.test(n));
const garmin = (kind: RegExp) => (h: Bytes) => { const s = top(h); return /^<TrainingCenterDatabase[\s>]/.test(s.root) && kind.test(s.t); };

export default [
  /* Out in the open */
  { id: 'gpx', name: 'GPS track', ext: ['gpx'], group: 'map', sniff: xml(/^<(\w+:)?gpx[\s>]/i) },
  { id: 'tcx', name: 'Garmin training', ext: ['tcx'], group: 'map', sniff: garmin(/TrainingCenterDatabase\/v2|<Activit/) },
  { id: 'garmin-crs', name: 'Garmin course', ext: ['crs'], group: 'map', sniff: garmin(/TrainingCenterDatabase\/v1[\s\S]*<Courses/) },
  { id: 'garmin-hst', name: 'Garmin training history', ext: ['hst'], group: 'map', sniff: garmin(/TrainingCenterDatabase\/v1[\s\S]*<History/) },
  { id: 'fit', name: 'Garmin FIT activity', ext: ['fit'], group: 'map', magic: [{ at: 8, is: "'.FIT" }] },
  { id: 'pwx', name: 'TrainingPeaks workout', ext: ['pwx'], group: 'map', sniff: xml(/^<pwx[\s>]/) },
  { id: 'fitlog', name: 'SportTracks log', ext: ['fitlog'], group: 'map', sniff: xml(/^<FitnessWorkbook[\s>]/) },
  { id: 'suunto-sml', name: 'Suunto move', ext: ['sml', 'xml'], group: 'map', sniff: xml(/^<sml[\s>]/, /suunto|<DeviceLog/i) },
  { id: 'suunto-json', name: 'Suunto move', ext: ['json'], group: 'map', sniff: json(/^\s*\{\s*"DeviceLog"\s*:/) },
  { id: 'polar-json', name: 'Polar training session', ext: ['json'], group: 'map', sniff: json(/"exercises"\s*:/, /"exportVersion"\s*:/) },
  { id: 'strava', name: 'Strava activity', ext: ['json'], group: 'map', sniff: json(/"summary_polyline"\s*:|"type"\s*:\s*"latlng"|"latlng"\s*:\s*\{\s*"/) },
  { id: 'goldencheetah', name: 'GoldenCheetah ride', ext: ['json'], group: 'map', sniff: json(/^\s*\{\s*"RIDE"\s*:/) },
  { id: 'google-records', name: 'Google location history', ext: ['json'], group: 'map', names: ['Records.json'], sniff: json(/^\s*\{\s*"locations"\s*:/, /"latitudeE7"/) },
  { id: 'google-semantic', name: 'Google places and journeys', ext: ['json'], group: 'map', sniff: json(/^\s*\{\s*"timelineObjects"\s*:/) },
  { id: 'google-timeline', name: 'Google Maps timeline', ext: ['json'], group: 'map', sniff: json(/^\s*\{\s*"(semanticSegments|rawSignals|userLocationProfile)"\s*:|"(placeLocation|start|point)"\s*:\s*"geo:/) },
  { id: 'owntracks', name: 'OwnTracks record', ext: ['rec'], group: 'map', sniff: text(/^\d{4}-\d\d-\d\dT[\d:]+Z\t[^\n]*\{"_type"/) },
  { id: 'ubx', name: 'u-blox GPS recording', ext: ['ubx'], group: 'map', sniff: h => { if (h[0] !== 0xb5 || h[1] !== 0x62) return false; const n = h[4] | h[5] << 8; if (n + 8 > h.length) return false; let a = 0, b = 0; for (let i = 2; i < n + 6; i++) { a = a + h[i] & 255; b = b + a & 255; } return a === h[n + 6] && b === h[n + 7]; } },
  { id: 'nmea', far: 'lines', name: 'GPS receiver log', ext: ['nmea', 'nma', 'log', 'txt'], group: 'map', sniff: h => { const { t } = top(h); return /(^|\n)[^\n$]{0,40}\$(G[PNLAB]|BD|II|QZ)(GGA|RMC|GLL),/.test(t) && !/![A-Z]{2}VD[MO],/.test(t); } },
  { id: 'ozi-plt', name: 'OziExplorer track', ext: ['plt'], group: 'map', sniff: text(/^OziExplorer Track Point File/) },
  { id: 'ozi-wpt', name: 'OziExplorer waypoints', ext: ['wpt'], group: 'map', sniff: text(/^OziExplorer Waypoint File/) },
  { id: 'ozi-rte', name: 'OziExplorer route', ext: ['rte', 'rt2'], group: 'map', sniff: text(/^OziExplorer Route File/) },
  { id: 'compegps-trk', name: 'CompeGPS track', ext: ['trk'], group: 'map', sniff: text(/(^|\n)G +WGS ?84/, /\nT +A /) },
  { id: 'compegps-wpt', name: 'CompeGPS waypoints', ext: ['wpt'], group: 'map', sniff: h => { const { t } = top(h); return /(^|\n)G +WGS ?84/.test(t) && /\nW +\S/.test(t) && !/\nR +\d/.test(t); } },
  { id: 'compegps-rte', name: 'CompeGPS route', ext: ['rte'], group: 'map', sniff: text(/(^|\n)G +WGS ?84/, /\nR +\d/, /\nW +\S/) },
  { id: 'loc', name: 'Geocaches', ext: ['loc'], group: 'map', sniff: xml(/^<loc[\s>]/, /<waypoint[\s>]/) },
  { id: 'lmx', name: 'Nokia landmarks', ext: ['lmx'], group: 'map', sniff: xml(/^<(\w+:)?lmx[\s>]/) },
  { id: 'itn', name: 'TomTom itinerary', ext: ['itn'], group: 'map', sniff: text(/^-?\d{1,8}\|-?\d{1,8}\|[^|\n]*\|\d+\|/) },
  { id: 'ov2', name: 'TomTom places', ext: ['ov2'], group: 'map' },
  { id: 'vbo', name: 'Racelogic lap recording', ext: ['vbo'], group: 'map', sniff: text(/\[column names\]/i, /\[header\]/i) },
  /* Training plans */
  { id: 'zwo', name: 'Zwift workout', ext: ['zwo'], group: 'data', sniff: xml(/^<workout_file[\s>]/) },
  { id: 'erg', name: 'Trainer workout in watts', ext: ['erg'], group: 'data', sniff: text(/\[COURSE HEADER\]/, /MINUTES\s+WATTS/) },
  { id: 'trainer-mrc', name: 'Trainer workout in percent', ext: ['mrc'], group: 'data', sniff: text(/\[COURSE HEADER\]/, /MINUTES\s+(PERCENT|FTP)/) },
  /* In the air */
  { id: 'igc', name: 'Glider flight', ext: ['igc'], group: 'map', sniff: text(/(^|\n)(HF?DTE|H[OP]DTE|B\d{13}[NS]\d{8}[EW][AV])/, /(^|\n)[AB][A-Z0-9]{3}/) },
  { id: 'cup', name: 'SeeYou waypoints', ext: ['cup'], group: 'map', sniff: text(/^"?(name|title)"?,"?code"?,"?country"?,"?lat/i) },
  { id: 'cupx', name: 'SeeYou waypoints with pictures', ext: ['cupx'], group: 'map', sniff: (h, n) => /\.cupx$/i.test(n) && h[0] === 0x50 && h[1] === 0x4b },
  { id: 'geo-wpt', name: 'Flying waypoints', ext: ['wpt', 'txt'], group: 'map', magic: [{ is: "'$FormatGEO" }] },
  { id: 'xcsoar-task', name: 'XCSoar task', ext: ['tsk'], group: 'map', sniff: xml(/^<Task[\s>]/, /<Point[\s>][\s\S]*<Waypoint[\s>]/) },
  { id: 'xctsk', name: 'XCTrack task', ext: ['xctsk'], group: 'map', sniff: json(/"taskType"\s*:/, /"turnpoints"\s*:/) },
  { id: 'openair', name: 'Airspace', ext: ['txt', 'openair', 'air'], group: 'map', sniff: text(/(^|\n)AC +[A-Z]/, /\nA[NLH] +\S/, /\n(D[PCAB]|V) *[\dDXdx+-]/) },
  { id: 'sua', name: 'Airspace', ext: ['sua'], group: 'map', sniff: text(/(^|\n)TYPE=/, /\n(POINT=|CIRCLE |CLOCKWISE )/) },
  { id: 'openaip', name: 'OpenAIP airspace', ext: ['aip'], group: 'map', sniff: xml(/^<OPENAIP[\s>]/) },
  { id: 'garmin-fpl', name: 'Garmin flight plan', ext: ['fpl'], group: 'map', sniff: xml(/^<flight-plan[\s>]/) },
  { id: 'msfs-pln', name: 'Flight Simulator plan', ext: ['pln'], group: 'map', sniff: xml(/^<SimBase\.Document[\s>]/, /<FlightPlan\.FlightPlan/) },
  { id: 'fs9-pln', name: 'Flight Simulator 2004 plan', ext: ['pln'], group: 'map', sniff: text(/^\s*\[flightplan\]/i, /\nwaypoint\.0\s*=/i) },
  { id: 'lnmpln', name: 'Little Navmap plan', ext: ['lnmpln'], group: 'map', sniff: xml(/^<LittleNavmap[\s>]/, /<Flightplan/) },
  { id: 'xplane-fms', name: 'X-Plane flight plan', ext: ['fms'], group: 'map', sniff: text(/^[IA]\s*\r?\n(3|1100) version/i) },
  { id: 'flightgear-plan', name: 'FlightGear flight plan', ext: ['fgfp', 'xml'], group: 'map', sniff: xml(/^<PropertyList[\s>]/, /<route[\s>][\s\S]*<wp[\s>]/) },
  { id: 'g1000', name: 'Garmin cockpit log', ext: ['csv'], group: 'map', magic: [{ is: "'#airframe_info" }] },
  { id: 'acmi', name: 'Tacview flight recording', ext: ['acmi'], group: 'map', sniff: h => /^FileType=text\/acmi\//.test(top(h).t) || top(h).zip.some(n => n.endsWith('.acmi')) },
  { id: 'basestation', name: 'Aircraft radio log', ext: ['sbs', 'csv', 'txt'], group: 'map', magic: [{ is: "'MSG,3," }], sniff: text(/(^|\n)MSG,3,\d*,\d*,[0-9A-F]{6},/i) },
  { id: 'aircraft-trace', name: 'Aircraft trace', ext: ['json'], group: 'map', sniff: json(/"trace"\s*:\s*\[\s*\[/, /"icao"\s*:/) },
  /* Drones */
  { id: 'ulog', name: 'PX4 flight log', ext: ['ulg'], group: 'map', magic: [{ is: '55 4C 6F 67 01 12 35' }] },
  { id: 'dataflash', name: 'ArduPilot flight log', ext: ['bin'], group: 'map', magic: [{ is: 'A3 95 80' }] },
  { id: 'dataflash-text', name: 'ArduPilot flight log', ext: ['log'], group: 'map', sniff: text(/(^|\n)FMT, ?\d+, ?\d+, ?\w+, ?\w+, ?\w/) },
  { id: 'tlog', name: 'Drone radio log', ext: ['tlog', 'rlog'], group: 'map', sniff: h => { let p = 0; for (let i = 0; i < 4; i++) { if (p + 12 > h.length) return i > 1; if (h[p] || h[p + 1] < 3 || h[p + 1] > 8 || h[p + 8] !== 0xfe && h[p + 8] !== 0xfd) return false; p += 8 + h[p + 9] + (h[p + 8] === 0xfe ? 8 : 12 + (h[p + 10] & 1 ? 13 : 0)); } return true; } },
  { id: 'qgc-plan', name: 'Drone mission', ext: ['plan'], group: 'map', sniff: json(/"fileType"\s*:\s*"Plan"/) },
  { id: 'qgc-waypoints', name: 'Drone waypoints', ext: ['waypoints', 'txt', 'mission'], group: 'map', magic: [{ is: "'QGC WPL " }] },
  { id: 'inav-mission', name: 'INAV drone mission', ext: ['mission'], group: 'map', sniff: xml(/^<mission[\s>]/i, /<missionitem[\s>]/i) },
  { id: 'dji-srt', name: 'DJI flight captions', ext: ['srt'], group: 'map', magic: ['', 'EF BB BF '].flatMap(b => [{ is: b + '31 0A 30 30 3A 30 30 3A' }, { is: b + '31 0D 0A 30 30 3A 30 30 3A' }]), sniff: h => { const s = top(h).t; return /^\d+\r?\n\d\d:\d\d:\d\d,\d+ --> /.test(s) && /GPS ?\(-?\d+\.\d+, ?-?\d+\.\d+|\[latitude ?: ?-?\d/.test(s); } },
  { id: 'airdata', name: 'Airdata drone flight', ext: ['csv'], group: 'map', magic: [{ is: "'time(millisecond),datetime(utc)" }] },
  { id: 'litchi', name: 'Litchi drone mission', ext: ['csv'], group: 'map', magic: [{ is: "'latitude,longitude,altitude(" }] },
  { id: 'gpmf', name: 'GoPro telemetry', ext: ['gpmf', 'raw', 'bin'], group: 'map', magic: [{ is: "'DEVC" }] },
  /* At sea and below it */
  { id: 'ais', far: 'lines', name: 'Ship radio log', ext: ['ais', 'nmea', 'txt', 'log'], group: 'map', sniff: text(/![A-Z]{2}VD[MO],\d,\d,/) },
  { id: 'rtz', name: 'Ship route', ext: ['rtz'], group: 'map', sniff: xml(/^<route[\s>]/, /cirm\.org\/RTZ/) },
  { id: 'uddf', name: 'Dive log', ext: ['uddf'], group: 'data', sniff: xml(/^<uddf[\s>]/i) },
  { id: 'subsurface', name: 'Subsurface dive log', ext: ['ssrf', 'xml'], group: 'data', sniff: xml(/^<(divelog|dives)[\s>]/, /<divelog[^>]*program=['"]subsurface|<program name=['"]subsurface/) },
  { id: 'dl7', name: 'Divers Alert Network log', ext: ['zxu', 'zxl'], group: 'data', sniff: text(/^\s*FSH\|\^~/, /\nZ(RH|DH|DP)[|{]/) },
  /* Getting around town */
  { id: 'gtfs', name: 'Public transport timetable', ext: ['zip', 'gtfs'], group: 'map', sniff: zip(/(^|\/)(agency|stops|routes|trips|stop_times|shapes|calendar_dates|feed_info|fare_attributes)\.txt$/) },
  { id: 'gtfs-rt', name: 'Live public transport', ext: ['pb'], group: 'map', magic: [{ is: '0A ?? 0A 03 32 2E 30' }, { is: '0A ?? 0A 03 31 2E 30' }] },
  { id: 'gbfs', name: 'Shared bikes', ext: ['json'], group: 'map', sniff: json(/"stations"\s*:\s*\[/, /"station_id"\s*:/, /"lat"\s*:/) },
] satisfies Meta[];
