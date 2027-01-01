import { Xml } from '../../core/bytes.ts';
import type { Cell, Open, Opened, View } from '../../core/types.ts';

type Features = Extract<View, { kind: 'map' }>['features'];
type Point = [number, number];

// Only read scalar leaves on known paths. SAFE also contains processing histories and file references.
function field(node: Xml | undefined, key: string) {
  const x = node?.one(key);
  if (!x || x.kids.length !== 1 || typeof x.kids[0] !== 'string') return '';
  const s = x.kids[0].trim();
  return /^[\w.:+ -]{1,80}$/.test(s) ? s : '';
}

function numeric(s: string, limit: number) {
  if (s.length > 40 || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(s) || Math.abs(+s) > limit)
    throw new Error('Invalid Sentinel-1 coordinate');
  return +s;
}

function position(lat: string, lon: string): Point {
  return [numeric(lon, 180), numeric(lat, 90)];
}

function manifest(root: Xml): Opened {
  const objects = root.one('metadataSection')?.of('metadataObject') ?? [];
  const data = (id: string) => objects.find(o => o.attr.ID === id)?.one('metadataWrap')?.one('xmlData');
  const platform = data('platform')?.one('platform');
  const frames = data('measurementFrameSet')?.one('frameSet')?.of('frame') ?? [];
  if (!root.is('XFDU') || field(platform, 'familyName') !== 'SENTINEL-1' || !frames.length || frames.length > 1024)
    throw new Error('Expected Sentinel-1 measurement frames');

  const mission = 'Sentinel-1' + field(platform, 'number');
  const mode = field(platform?.one('instrument')?.one('extension')?.one('instrumentMode'), 'mode');
  const product = data('generalProductInformation')?.one('standAloneProductInformation');
  const period = data('acquisitionPeriod')?.one('acquisitionPeriod');
  const orbit = data('measurementOrbitReference')?.one('orbitReference');
  const props = {
    Start: field(period, 'startTime'), Stop: field(period, 'stopTime'), Mode: mode,
    Product: field(product, 'productType'), Orbit: field(orbit, 'orbitNumber'),
    Pass: field(orbit?.one('extension')?.one('orbitProperties'), 'pass'),
  };
  const features: Features = [];
  const rows: Cell[][] = [['Frame', 'Vertex', 'Latitude', 'Longitude']];
  for (const frame of frames) {
    const footprint = frame.one('footPrint') ?? frame.one('footprint');
    const gml = footprint?.one('coordinates');
    if (!gml || !/(?:#|:|\/)4326$/.test(footprint?.attr.srsName ?? '') ||
        gml.kids.length !== 1 || typeof gml.kids[0] !== 'string' || gml.kids[0].length > 8192 ||
        (gml.attr.cs ?? ',') !== ',' || (gml.attr.ts ?? ' ') !== ' ' || (gml.attr.decimal ?? '.') !== '.')
      throw new Error('Expected geographic SAFE frame coordinates');

    // Sentinel-1 writes EPSG:4326 pairs in latitude,longitude order. Rings can omit the closing pair.
    const pairs = gml.kids[0].trim().split(/\s+/, 66);
    if (pairs.length < 4 || pairs.length > 65) throw new Error('Invalid SAFE frame size');
    const ring = pairs.map(pair => {
      const parts = pair.split(',', 3);
      if (parts.length !== 2) throw new Error('Invalid SAFE coordinate pair');
      return position(parts[0], parts[1]);
    });
    if (new Set(ring.map(p => p.join(','))).size < 4) throw new Error('Incomplete SAFE frame');
    const number = field(frame, 'number') || features.length + 1;
    ring.forEach(([lon, lat], i) => rows.push([number, i + 1, lat, lon]));
    if (ring[0][0] !== ring.at(-1)![0] || ring[0][1] !== ring.at(-1)![1]) ring.push(ring[0]);
    const name = frames.length > 1 ? `Frame ${number}` : [mission, mode, props.Product].filter(Boolean).join(' · ');
    features.push({ type: 'polygon', name, coords: [ring], props });
  }
  return { view: { kind: 'map', features }, facts: { Mission: mission, Frames: frames.length, ...props },
    also: [{ name: 'Vertices', view: { kind: 'table', sheets: [{ name: 'Frames', rows, header: true }] } }] };
}

function grid(root: Xml): Opened {
  const header = root.one('adsHeader'), mission = field(header, 'missionId'), product = field(header, 'productType');
  const list = root.one('geolocationGrid')?.one('geolocationGridPointList');
  const points = list?.of('geolocationGridPoint') ?? [];
  if (!root.is('product') || !/^S1[A-D]$/.test(mission) || !/^(GRD|SLC)$/.test(product) ||
      !points.length || points.length > 8192)
    throw new Error('Expected a complete Sentinel-1 geolocation grid');

  const features: Features = [], lines = new Map<number, Map<number, Point>>();
  const rows: Cell[][] = [['Line', 'Pixel', 'Latitude', 'Longitude', 'Height (m)', 'Incidence (°)', 'Elevation (°)', 'Azimuth time (UTC)', 'Slant range time (s)']];
  for (const p of points) {
    const line = field(p, 'line'), pixel = field(p, 'pixel');
    if (!/^\d{1,9}$/.test(line) || !/^\d{1,9}$/.test(pixel)) throw new Error('Invalid grid index');
    const xy = position(field(p, 'latitude'), field(p, 'longitude'));
    const row = lines.get(+line) ?? new Map<number, Point>();
    if (row.has(+pixel)) throw new Error('Duplicate grid point');
    row.set(+pixel, xy);
    lines.set(+line, row);

    const height = numeric(field(p, 'height'), 100000), incidence = numeric(field(p, 'incidenceAngle'), 180);
    const elevation = numeric(field(p, 'elevationAngle'), 180), time = field(p, 'azimuthTime');
    const range = numeric(field(p, 'slantRangeTime'), 1);
    rows.push([+line, +pixel, xy[1], xy[0], height, incidence, elevation, time, range]);
    features.push({ type: 'point', coords: [[xy]], props: { Line: +line, Pixel: +pixel,
      'Incidence (°)': incidence, 'Height (m)': height, 'Elevation (°)': elevation, 'Azimuth time': time, 'Slant range (s)': range } });
  }

  // Join samples across range only. Bursts on adjacent image lines can overlap on the ground.
  for (const [line, row] of lines) {
    if (row.size < 2) continue;
    const samples = [...row].sort(([a], [b]) => a - b).map(([, xy]) => xy);
    features.push({ type: 'line', coords: [samples], color: '#328f98', props: { Line: line, Samples: samples.length } });
  }
  return { view: { kind: 'map', features },
    facts: { Mission: mission, Product: product, Swath: field(header, 'swath'), Polarisation: field(header, 'polarisation'),
      'Grid points': String(points.length) === list?.attr.count ? points.length : `${points.length}, though the file states ${list?.attr.count ?? 'no number'}`, 'Sampled lines': lines.size },
    also: [{ name: 'Grid points', view: { kind: 'table', sheets: [{ name: 'Geolocation', rows, header: true }] } }] };
}

const open: Open = (id, { bytes }) => {
  if (bytes.length > 12 * 1024 * 1024) throw new Error('Sentinel-1 metadata too large');
  const xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (/<!DOCTYPE/i.test(xml)) throw new Error('Unexpected document type');
  let tags = 0;
  for (let i = xml.indexOf('<'); i !== -1; i = xml.indexOf('<', i + 1))
    if (++tags > 250000) throw new Error('Too many XML tags');
  const roots = Xml.parse(xml).nodes;
  if (roots.length !== 1 || !xml.trimEnd().endsWith(`</${roots[0].tag}>`)) throw new Error('Expected one XML document');
  return id === 's1-safe' ? manifest(roots[0]) : grid(roots[0]);
};
export default open;
