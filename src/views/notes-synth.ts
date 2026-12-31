// A small band: felt piano, soft ensemble, bass, drums. Every sound is computed once, on first need, and then only played back.
export type Voice = 'keys' | 'soft' | 'bass' | 'drum';
interface Sound { buf: AudioBuffer; root: number; loop: boolean }
const hz = (n: number) => 440 * 2 ** ((n - 69) / 12), TAU = Math.PI * 2;
const noise = (seed: number) => () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 2147483648 - 1; };
const level = (x: Float32Array, to: number) => { let m = 1e-6; for (const v of x) { const a = Math.abs(v); if (a > m) m = a; } for (let i = 0; i < x.length; i++) x[i] *= to / m; return x; };
/** Adds a fading sine without calling sin for every sample. */
const ring = (o: Float32Array, rate: number, f: number, a: number, tau: number, ph = 0) => { if (f > rate * .46 || a < 1e-5) return; const w = TAU * f / rate, k = Math.exp(-1 / (tau * rate)), c = Math.cos(w) * k, s = Math.sin(w) * k, n = Math.min(o.length, Math.ceil(tau * rate * Math.log(a / 1e-5))); let x = Math.sin(ph) * a, y = Math.cos(ph) * a; for (let i = 0; i < n; i++) { o[i] += x; const t = x * c + y * s; y = y * c - x * s; x = t; } };

/** A struck string: stretched partials, two strings slightly apart so the tone blooms and fades in two stages, and the soft knock of the hammer. */
function struck(n: number, rate: number, bass: boolean) {
  const f0 = hz(n), tau = Math.min(5, (bass ? 1.1 : 2.1) * 2 ** ((60 - n) / 17)), x = new Float32Array(Math.ceil(rate * Math.min(9, tau * 3.4 + .3))), B = 1.6e-4 * 2 ** (Math.abs(n - 45) / 13), top = bass ? 1500 : 2300 + n * 14, r = noise(n * 7919 + 1);
  for (let k = 1; k <= 48; k++) { const f = f0 * k * Math.sqrt(1 + B * k * k); if (f > 11000) break; const a = Math.abs(Math.sin(Math.PI * k / 7.7)) / k ** .75 * Math.exp(-f / top) * (k === 1 && n < 45 ? .6 : 1), t = tau / (1 + .16 * k + (f / 5200) ** 2); ring(x, rate, f * .99985, a * .68, t * .42, r() * .3); ring(x, rate, f * 1.00022, a * .32, t * 1.35, r() * .3); }
  level(x, .9); let l = 0; const A = Math.round(rate * .0025), h = Math.round(rate * .03), K = Math.min(.5, TAU * (300 + f0 * 1.2) / rate); for (let i = 0; i < h; i++) { l += (r() - l) * K; x[i] = x[i] * Math.min(1, i / A) + l * (bass ? .05 : .09) * Math.exp(-i / rate / .006); } for (let i = 0, e = Math.round(rate * .08); i < e; i++) x[x.length - 1 - i] *= i / e; return x;
}
/** Many players on one note, as a two second loop with no seam: every partial is a small cloud of whole-number frequencies. */
function many(n: number, rate: number, side: number) { const N = rate * 2, x = new Float32Array(N), r = noise(n * 104729 + side * 31 + 7), f0 = hz(n); for (let k = 1; k <= 22; k++) { const f = f0 * k; if (f > 7000) break; const a = (k === 1 ? .8 : 1) / k ** 1.25 * Math.exp(-f / 2600), w = Math.max(.5, f * .0032); for (let j = -2; j <= 2; j++) ring(x, rate, Math.max(.5, Math.round((f + j * w) * 2) / 2), a * Math.exp(-j * j * .35), 1e6, r() * Math.PI); } return level(x, .5); }

function drum(n: number, rate: number) {
  const r = noise(n * 48271 + 11), make = (s: number) => new Float32Array(Math.ceil(rate * s)), sweep = (x: Float32Array, f: number, up: number, fast: number, tau: number, a: number) => { let p = 0; for (let i = 0; i < x.length; i++) { const t = i / rate; p += TAU * (f + up * Math.exp(-t / fast)) / rate; x[i] += Math.sin(p) * a * Math.exp(-t / tau) * Math.min(1, t / .001); } }, hiss = (x: Float32Array, lo: number, hi: number, tau: number, a: number, at = 0) => { let l = 0, h = 0; const L = 1 - Math.exp(-TAU * hi / rate), H = 1 - Math.exp(-TAU * lo / rate); for (let i = Math.round(at * rate); i < x.length; i++) { l += (r() - l) * L; h += (l - h) * H; x[i] += (l - h) * a * Math.exp(-(i / rate - at) / tau); } }, metal = (x: Float32Array, f: number, tau: number, a: number) => { for (const m of [1, 1.342, 1.791, 2.147, 2.633, 3.197]) ring(x, rate, f * m, a, tau, r() * 3); }; let x: Float32Array;
  if (n === 35 || n === 36) { x = make(.5); sweep(x, 47, 130, .028, .13, 1); hiss(x, 900, 5000, .004, .35); return level(x, .95); }
  if (n === 38 || n === 40) { x = make(.35); sweep(x, 185, 90, .012, .06, .55); hiss(x, 900, 9000, .075, .9); return level(x, .7); }
  if (n === 37) { x = make(.1); sweep(x, 820, 500, .004, .014, .7); hiss(x, 1800, 8000, .008, .4); return level(x, .5); }
  if (n === 39) { x = make(.3); for (const t of [0, .011, .023]) hiss(x, 900, 3800, .009, .7, t); hiss(x, 900, 3800, .06, .5, .024); return level(x, .55); }
  if (n === 42 || n === 44 || n === 22) { x = make(.12); hiss(x, 7000, 15000, .022, 1); metal(x, 3900, .015, .06); return level(x, .32); }
  if (n === 46 || n === 26) { x = make(.6); hiss(x, 6500, 15000, .16, 1); metal(x, 3900, .12, .05); return level(x, .32); }
  if ([49, 52, 55, 57].includes(n)) { x = make(2.2); hiss(x, 2800, 13000, .55, 1); metal(x, 2400 + n * 12, .5, .04); return level(x, .42); }
  if ([51, 53, 59].includes(n)) { x = make(1.4); hiss(x, 5000, 13000, .3, .35); metal(x, n === 53 ? 1650 : 2900, .45, .1); return level(x, .27); }
  if (n >= 41 && n <= 50) { x = make(.6); sweep(x, 70 + (n - 41) * 15, 60, .03, .17, 1); hiss(x, 400, 3000, .01, .2); return level(x, .75); }
  if (n === 54 || n === 69 || n === 70 || n === 82) { x = make(.16); hiss(x, 5000, 14000, .035, 1); return level(x, .26); }
  if (n === 56) { x = make(.3); ring(x, rate, 562, 1, .07); ring(x, rate, 845, .8, .06); return level(x, .3); }
  x = make(.3); const f = 160 * 2 ** (((n * 5) % 24) / 12); sweep(x, f, f * .3, .008, .05, 1); hiss(x, 1000, 6000, .004, .3); return level(x, .5);
}

const sounds = new Map<string, Sound>();

export class Synth {
  readonly ctx: BaseAudioContext; readonly out: GainNode; private bus: GainNode; private live = new Set<{ g: GainNode; s: AudioBufferSourceNode; end: number }>();
  constructor(ctx: BaseAudioContext, gain: number) {
    this.ctx = ctx; this.out = ctx.createGain(); this.bus = ctx.createGain(); this.bus.gain.value = gain; const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -14; lim.knee.value = 8; lim.ratio.value = 8; lim.attack.value = .004; lim.release.value = .18; const room = ctx.createConvolver(), wet = ctx.createGain(); wet.gain.value = .3; room.buffer = this.room();
    this.bus.connect(lim); this.bus.connect(room); room.connect(wet); wet.connect(lim); const lift = ctx.createGain(); lift.gain.value = 1; const soft = ctx.createWaveShaper(), curve = new Float32Array(2049); for (let i = 0; i < 2049; i++) { const x = (i / 1024 - 1) * 2, a = Math.abs(x); curve[i] = Math.sign(x) * (a < .6 ? a : .6 + .38 * Math.tanh((a - .6) / .38)); } soft.curve = curve; lim.connect(lift); lift.connect(soft); soft.connect(this.out); this.out.connect(ctx.destination);
  }
  /** A warm wooden hall, one and a half seconds. */
  private room() { const R = this.ctx.sampleRate, b = this.ctx.createBuffer(2, Math.round(R * 1.9), R); for (let c = 0; c < 2; c++) { const x = b.getChannelData(c), r = noise(c ? 90001 : 70001); let l = 0; for (let i = Math.round(R * .012); i < x.length; i++) { const t = i / R; l += (r() - l) * (.08 + .5 * Math.exp(-t * 4)); x[i] = l * Math.exp(-t * 3.6) * Math.min(1, t / .03); } let e = 0; for (const v of x) e += v * v; const k = .8 / Math.sqrt(e); for (let i = 0; i < x.length; i++) x[i] *= k; } return b; }
  sound(v: Voice, n: number): Sound {
    const root = v === 'drum' ? n : Math.max(12, Math.min(120, Math.round(n / 3) * 3)), key = v + root; let s = sounds.get(key); if (s) return s;
    const rate = v === 'drum' ? 44100 : v === 'soft' ? 32000 : root < 62 ? 24000 : 44100, ch = v === 'soft' ? [many(root, rate, 0), many(root, rate, 1)] : [v === 'drum' ? drum(n, rate) : struck(root, rate, v === 'bass')], b = this.ctx.createBuffer(ch.length, ch[0].length, rate); ch.forEach((c, i) => b.copyToChannel(c as Float32Array<ArrayBuffer>, i)); s = { buf: b, root, loop: v === 'soft' }; sounds.set(key, s); return s;
  }
  /** Plays a note at a moment on the context clock. from: how far into the note to begin. */
  note(v: Voice, n: number, vel: number, d: number, at: number, pan = 0, from = 0) {
    const c = this.ctx, now = c.currentTime; for (const o of this.live) if (o.end < now) this.live.delete(o); if (this.live.size > 110 && (vel < .5 || this.live.size > 160)) return;
    const s = this.sound(v, n), src = c.createBufferSource(), g = c.createGain(), p = c.createStereoPanner(), speed = v === 'drum' ? 1 : hz(n) / hz(s.root), left = Math.max(.03, d - from), long = v === 'drum' ? s.buf.duration : v === 'soft' ? left : Math.min(left, (s.buf.duration / speed) - from); if (!(long > 0)) return;
    src.buffer = s.buf; src.loop = s.loop; src.playbackRate.value = speed; p.pan.value = Math.max(-1, Math.min(1, pan)); const peak = Math.max(0, Math.min(1, vel)) ** 1.55 * (v === 'soft' ? .3 : v === 'drum' ? .52 : v === 'bass' ? .62 : .5) * (v === 'drum' ? 1 : 2 ** ((60 - n) / 60)), up = v === 'soft' ? Math.min(.07, left / 3) : from ? .01 : .001, fall = v === 'soft' ? .11 : v === 'bass' ? .05 : .085 + Math.max(0, 60 - n) * .002;
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(peak, at + up); g.gain.setValueAtTime(peak, at + Math.max(up, long)); if (v !== 'drum') g.gain.setTargetAtTime(0, at + Math.max(up, long), fall); const end = at + long + (v === 'drum' ? 0 : fall * 7);
    if (v === 'drum') src.connect(g); else { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = .3; f.frequency.value = Math.min(16000, hz(n) * 1.5 + 500 + vel * vel * (v === 'soft' ? 2600 : 8500)); src.connect(f); f.connect(g); }
    g.connect(p); p.connect(this.bus); src.start(at, s.loop ? (n * .37) % 2 : v === 'drum' ? 0 : from * speed); src.stop(end); const me = { g, s: src, end }; this.live.add(me); src.onended = () => { this.live.delete(me); p.disconnect(); };
  }
  hush() { const t = this.ctx.currentTime; for (const o of this.live) { if (o.g.gain.cancelAndHoldAtTime) o.g.gain.cancelAndHoldAtTime(t); else o.g.gain.cancelScheduledValues(t); o.g.gain.setTargetAtTime(0, t, .025); try { o.s.stop(t + .2); } catch { /* already over */ } } this.live.clear(); }
}
