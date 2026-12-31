// Colour scales that keep their order in print and for colour-blind eyes. 256 steps of rgb.
const ramp = (s: string) => { const p = s.match(/.{6}/g)!.map(h => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16))), o = new Uint8Array(768); for (let i = 0; i < 256; i++) { const t = i / 255 * (p.length - 1), k = Math.min(p.length - 2, Math.floor(t)), f = t - k; for (let c = 0; c < 3; c++) o[i * 3 + c] = Math.round(p[k][c] + (p[k + 1][c] - p[k][c]) * f); } return o; };
export const viridis = ramp('440154' + '482878' + '3e4a89' + '31688e' + '26828e' + '1f9e89' + '35b779' + '6ece58' + 'b5de2b' + 'fde725');
export const diverging = ramp('053061' + '2166ac' + '4393c3' + '92c5de' + 'd1e5f0' + 'f7f7f7' + 'fddbc7' + 'f4a582' + 'd6604d' + 'b2182b' + '67001f');
export const grey = ramp('000000ffffff');
/** The two maps MATLAB draws with when a figure does not say. */
export const parula = ramp('352a87' + '0363e1' + '1485d4' + '06a7c6' + '38b99e' + '92bf73' + 'd9ba56' + 'fcce2e' + 'f9fb0e');
export const jet = ramp('00008f' + '0000ff' + '0080ff' + '00ffff' + '80ff80' + 'ffff00' + 'ff8000' + 'ff0000' + '800000');
