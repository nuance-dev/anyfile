// A document written for white paper, read at night. Light things become dark and dark ink becomes light; hues stay, so red is still red and a yellow marker is still yellow.
type Lch = [l: number, c: number, h: number, a: number];
const seen = new Map<string, Lch | null>(); let probe: CanvasRenderingContext2D | null = null;
const lin = (v: number) => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
export function lch(r: number, g: number, b: number, a = 1): Lch {
  const R = lin(r), G = lin(g), B = lin(b), l = Math.cbrt(.4122214708 * R + .5363325363 * G + .0514459929 * B), m = Math.cbrt(.2119034982 * R + .6806995451 * G + .1073969566 * B), s = Math.cbrt(.0883024619 * R + .2817188376 * G + .6299787005 * B);
  const A = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, O = .0259040371 * l + .7827717662 * m - .808675766 * s;
  return [.2104542553 * l + .793617785 * m - .0040720468 * s, Math.hypot(A, O), (Math.atan2(O, A) * 180 / Math.PI + 360) % 360, a];
}
/** Any colour the browser understands; null for words such as inherit. */
export function parse(v: string): Lch | null {
  v = v.trim().toLowerCase(); if (!v || /^(inherit|initial|unset|revert|revert-layer|currentcolor|transparent|auto|none)$|var\(/.test(v)) return null; const k = seen.get(v); if (k !== undefined) return k;
  if (!probe) { const c = document.createElement('canvas'); c.width = c.height = 1; probe = c.getContext('2d', { willReadFrequently: true })!; }
  probe.fillStyle = '#010203'; probe.fillStyle = v; let out: Lch | null = null;
  if (probe.fillStyle !== '#010203') { probe.clearRect(0, 0, 1, 1); probe.fillRect(0, 0, 1, 1); const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data; out = a ? lch(r, g, b, a / 255) : null; }
  if (seen.size > 5000) seen.clear(); seen.set(v, out); return out;
}
const say = (l: number, c: number, h: number, a: number) => `oklch(${l.toFixed(3)} ${c.toFixed(3)} ${h.toFixed(1)}${a < .995 ? ` / ${a.toFixed(2)}` : ''})`;
const ink = ([l, c, h, a]: Lch) => c < .03 ? l < .32 && a > .9 ? 'var(--text)' : say(l < .72 ? Math.max(.68, .93 - l * .45) : l, c, h, a) : say(Math.max(l, .76), Math.min(c, .16), h, a);
const wash = ([l, c, h, a]: Lch) => l < .42 ? say(Math.max(l, .2), c, h, a) : c < .02 ? l > .985 ? 'transparent' : say(.2 + (1 - l) * .5, c, h, a) : say(.31 + (1 - l) * .3, Math.min(c, .09), h, a);
const edge = ([l, c, h, a]: Lch) => c < .03 ? say(.48 - Math.min(l, 1) * .16, c, h, a) : say(Math.min(.7, Math.max(.46, l)), Math.min(c, .14), h, a);
const ROLES: [string, (c: Lch) => string][] = [...['color', '-webkit-text-fill-color', 'text-decoration-color'].map(p => [p, ink] as [string, typeof ink]), ['background-color', wash], ...['border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'outline-color', 'column-rule-color'].map(p => [p, edge] as [string, typeof edge])];

export function darken(s: CSSStyleDeclaration) {
  for (const [p, f] of ROLES) { const v = s.getPropertyValue(p); if (!v) continue; const c = parse(v); if (c) s.setProperty(p, f(c), s.getPropertyPriority(p)); }
  const g = s.getPropertyValue('background-image'); if (g.includes('gradient(')) s.setProperty('background-image', g.replace(/(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^()]*\)|#[0-9a-f]{3,8}\b|\b(?:white|black)\b/gi, m => { const c = parse(m); return c ? wash(c) : m; }), s.getPropertyPriority('background-image'));
}

/** Drawings with a clear background: black lines are turned light, coloured ones get a sheet of paper. Photographs are left alone. */
export function inkOf(i: HTMLImageElement): 'turn' | 'paper' | '' {
  const w = Math.min(48, i.naturalWidth), h = Math.min(48, i.naturalHeight); if (!w || !h) return ''; const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(i, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data; let clear = 0, solid = 0, light = 0, hue = 0; for (let k = 0; k < d.length; k += 4) { const a = d[k + 3] / 255; if (a < .1) clear++; if (a < .05) continue; const [l, q] = lch(d[k], d[k + 1], d[k + 2]); solid += a; light += l * a; hue += q * a; }
  return clear < w * h * .12 || !solid || light / solid > .62 ? '' : hue / solid < .035 ? 'turn' : 'paper';
}
export default () => ({});
