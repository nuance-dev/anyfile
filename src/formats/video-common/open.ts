import { near } from '../../core/far.ts';
import type { Bytes, Far, Input, Open, Opened, Reel } from '../../core/types.ts';
import { Film, type About, type Job, type Track } from './film.ts';
import { av1, h264, h265, index, mp4, plays, vp9, webm, type Look } from './native.ts';
import { playlist } from './hls.ts';
import { cd, guess } from './raw.ts';

const NAMES: Record<string, string> = {
  h264: 'H.264', hevc: 'H.265', vp3: 'VP3', vp5: 'VP5', vp6: 'VP6', vp6f: 'VP6', vp6a: 'VP6', vp7: 'VP7', vp8: 'VP8', vp9: 'VP9', av1: 'AV1', theora: 'Theora', mpeg1video: 'MPEG-1', mpeg2video: 'MPEG-2', mpeg4: 'MPEG-4', msmpeg4v1: 'MPEG-4 (Microsoft 1)', msmpeg4v2: 'MPEG-4 (Microsoft 2)', msmpeg4v3: 'DivX 3', wmv1: 'Windows Media 7', wmv2: 'Windows Media 8', wmv3: 'Windows Media 9', vc1: 'VC-1', h261: 'H.261', h263: 'H.263', h263p: 'H.263+', flv1: 'Sorenson Spark', flashsv: 'Flash Screen', flashsv2: 'Flash Screen 2', rv10: 'RealVideo 1', rv20: 'RealVideo 8', rv30: 'RealVideo 8', rv40: 'RealVideo 9', rv60: 'RealVideo 11', dvvideo: 'DV', mjpeg: 'Motion JPEG', mjpegb: 'Motion JPEG', jpeg2000: 'JPEG 2000', cinepak: 'Cinepak', svq1: 'Sorenson Video', svq3: 'Sorenson Video 3', indeo2: 'Indeo 2', indeo3: 'Indeo 3', indeo4: 'Indeo 4', indeo5: 'Indeo 5', msvideo1: 'Microsoft Video 1', msrle: 'Microsoft RLE', qtrle: 'Apple Animation', rpza: 'Apple Video', smc: 'Apple Graphics', rawvideo: 'Uncompressed', prores: 'ProRes', dnxhd: 'DNxHD', cfhd: 'CineForm', huffyuv: 'HuffYUV', ffv1: 'FFV1', utvideo: 'Ut Video', lagarith: 'Lagarith', dirac: 'Dirac', snow: 'Snow', tscc: 'Camtasia', tscc2: 'Camtasia', zmbv: 'DOSBox capture', fraps: 'Fraps', hap: 'Hap', v210: 'Uncompressed', v410: 'Uncompressed', yuv4: 'Uncompressed', png: 'PNG',
  aac: 'AAC', aac_latm: 'AAC', ac3: 'Dolby Digital', eac3: 'Dolby Digital Plus', dts: 'DTS', truehd: 'Dolby TrueHD', mlp: 'MLP', mp1: 'MP1', mp2: 'MP2', mp3: 'MP3', opus: 'Opus', vorbis: 'Vorbis', flac: 'FLAC', alac: 'Apple Lossless', wmav1: 'Windows Media Audio', wmav2: 'Windows Media Audio', wmapro: 'Windows Media Audio Pro', wmavoice: 'Windows Media Voice', cook: 'RealAudio', sipr: 'RealAudio', ra_144: 'RealAudio', ra_288: 'RealAudio', ralf: 'RealAudio Lossless', amr_nb: 'AMR', amr_wb: 'AMR', nellymoser: 'Nellymoser', speex: 'Speex', qdm2: 'QDesign Music', gsm_ms: 'GSM', dvaudio: 'DV',
};
const named = (c: string) => NAMES[c] ?? (/^pcm_|^s302m/.test(c) ? 'Uncompressed' : /^adpcm/.test(c) ? 'ADPCM' : c.replace(/_/g, ' ').toUpperCase());
const clock = (t: number) => { t = Math.round(t); const s = String(t % 60).padStart(2, '0'), m = Math.floor(t / 60) % 60, h = Math.floor(t / 3600); return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`; };
const ears = (n?: number) => !n ? '' : n === 1 ? ', mono' : n === 2 ? ', stereo' : n === 6 ? ', 5.1' : n === 8 ? ', 7.1' : `, ${n} channels`;
const rate = (f?: number) => f && f > 1 && f < 400 ? Math.round(f * 100) / 100 : undefined, tidy = (s?: string) => s && !/^[<(]?(no title|untitled)[>)]?$/i.test(s.trim()) ? s.trim() : undefined, facts = (o: { title?: string; w?: number; h?: number; seconds?: number; fps?: number; video?: string; sound?: string }) => ({ Title: tidy(o.title), Dimensions: o.w ? `${o.w} × ${o.h}` : undefined, Length: o.seconds && o.seconds >= .5 ? clock(o.seconds) : undefined, 'Frames per second': rate(o.fps), Pictures: o.video || undefined, Sound: o.sound || undefined });

const codec = (t: Track): string => { switch (t.codec) {
  case 'h264': return t.bits <= 8 && t.chroma === 11 ? h264(t.profile, 0, t.level || 40) : ''; case 'hevc': return t.chroma === 11 ? h265(t.profile, t.level) : ''; case 'vp8': return 'vp8'; case 'vp9': return vp9(Math.max(0, t.profile), t.bits); case 'av1': return av1(Math.max(0, t.profile), t.bits);
  case 'aac': return t.profile > 4 && t.profile !== 28 ? '' : 'mp4a.40.2'; case 'mp3': return 'mp3'; case 'opus': return 'opus'; case 'vorbis': return 'vorbis'; case 'flac': return 'flac'; } return ''; };
const film = (b: Bytes | Far, type: string, f: Opened['facts'], fps?: number): Opened => ({ view: 'get' in b ? { kind: 'video', fps, self: type } : { kind: 'video', fps, blob: { type, data: b } }, facts: f });

/** The browser can take the file as it is, or not at all. */
async function ready(b: Bytes | Far, l: Look | null, type: string, ext: string): Promise<Opened | null> {
  if (!l) return null; const v = l.parts.filter(p => p.type === 'v'), a = l.parts.filter(p => p.type === 'a'); if (!l.same || !v.length) return null; if (!await plays(v[0]) || (a.length && !await plays(a[0]))) return null;
  if (ext === 'm4a') return null; return film(b, type, facts({ title: l.title, w: v[0].displayW ?? v[0].w, h: v[0].displayH ?? v[0].h, seconds: l.seconds, fps: v[0].fps, video: v[0].name, sound: a[0] && a[0].name + ears(a[0].channels) }), v[0].fps);
}

const PATIENCE = 9000, SOUND = /^(mka|weba|m4a|m4b|m4r|aac|wma|ra|ram|oga|ogg|opus|asf)$/;
/** A film too big to hold plays while it is copied, from wherever it is wanted. Null when its pictures have to be made anew. */
async function stream(far: Far, f: Film, again: () => Promise<Film | null>): Promise<Opened | null> {
  const n = f.about, best = (l: Track[]) => l.find(t => t.main && t.can) ?? l.find(t => t.can) ?? l[0], v = best(n.tracks.filter(t => t.type === 'v' && t.w > 1 && t.h > 1)) as Track | undefined, as = n.tracks.filter(t => t.type === 'a' && t.channels > 0); if (!v) return null;
  let a = (best(as) as Track | undefined) ?? null; if (a && !a.can) a = null; const vc = { type: 'v', codec: codec(v), w: v.w, h: v.h }; if (!/^(avc1|hvc1|vp09|av01)/.test(vc.codec) || !await plays(vc)) return null;
  const keepA = !!a && codec(a) === 'mp4a.40.2' && a.channels <= 2, job: Job = { v, a, keepV: true, keepA, kind: 'mp4', w: v.w, h: v.h }, seconds = n.seconds || v.seconds, side = v.turn & 1, dw = Math.round(v.w * v.sar); let next = f.live(job, 0), first: Reel | null = next(); if (!first.data.length && first.end) throw new Error('there are no pictures inside');
  return {
    view: { kind: 'video', fps: v.fps, stream: `video/mp4; codecs="${[vc.codec, ...(a ? ['mp4a.40.2'] : [])].join(', ')}"`, seconds },
    facts: { ...facts({ title: n.title, w: side ? v.h : dw, h: side ? dw : v.h, seconds, fps: v.fps, video: named(v.codec), sound: as.length ? named((a ?? as[0]).codec) + ears((a ?? as[0]).channels) : '' }), ...(as.length && !a ? { Sound: 'cannot be read here' } : {}) },
    async film(from) { if (from !== null && !(first && !from)) { first = null; const f = await again(); if (!f) throw new Error('the film is gone'); next = f.live(job, from); } if (first) { const r = first; first = null; return r; } return next(); },
  };
}

/** Copies what the browser knows and makes the rest anew, small enough to be done in a few seconds. */
async function remake(f: Film, again: () => Promise<Film | null>, ext: string): Promise<Opened> {
  const n: About = f.about, vs = n.tracks.filter(t => t.type === 'v' && t.w > 1 && t.h > 1), as = n.tracks.filter(t => t.type === 'a' && t.channels > 0), best = (l: Track[]) => l.find(t => t.main && t.can) ?? l.find(t => t.can) ?? l[0], v = best(vs) as Track | undefined; let a: Track | null = (best(as) as Track | undefined) ?? null;
  if (!v) { if (!a || SOUND.test(ext)) throw new Error('there are no pictures inside'); if (!a.can) throw new Error(`nobody here can read ${named(a.codec)} sound`); const m = await f.make({ v: null as Track | null, a, keepV: false, keepA: false, kind: 'webm', w: 0, h: 0 }, PATIENCE); if (!m.sounds) throw new Error('the sound is damaged'); return { view: { kind: 'audio', blob: { type: 'audio/webm', data: m.bytes }, title: tidy(n.title) }, facts: { ...facts({ title: n.title, seconds: n.seconds || m.seconds, sound: named(a.codec) + ears(a.channels), video: n.tracks.some(t => t.type === 'v') ? 'cannot be read here' : '' }), Shown: m.whole ? undefined : `the first ${clock(m.seconds)}` } }; }
  if (a && !a.can) a = null; const side = v.turn & 1, dw = Math.round(v.w * v.sar), W = side ? v.h : dw, H = side ? dw : v.h, seconds = n.seconds || v.seconds;
  const about = (more: Record<string, string | undefined>) => ({ ...facts({ title: n.title, w: W, h: H, seconds, fps: v.fps, video: named(v.codec), sound: as.length ? named((a ?? as[0]).codec) + ears((a ?? as[0]).channels) : '' }), ...more }), mute = as.length && !a ? 'cannot be read here' : undefined;
  const vc = { type: 'v', codec: codec(v), w: v.w, h: v.h }, keepV = await plays(vc), ac = a && { type: 'a', codec: codec(a), rate: a.rate, channels: a.channels }, clean = !!ac && await plays(ac);
  let film_: Film | null = f;
  if (keepV) {   // mp4 for the H.26x family, webm for the others
    const kind = /^(avc1|hvc1)/.test(vc.codec) ? 'mp4' : 'webm', keepA = clean && (kind === 'mp4' ? /^(mp4a|mp3|flac|opus)/ : /^(opus|vorbis)/).test(ac!.codec), job: Job = { v, a, keepV, keepA, kind, w: v.w, h: v.h };
    for (const j of [job, { ...job, keepA: false }]) { try { film_ ??= await again(); if (film_) { const m = await film_.make(j, PATIENCE * 1.5); if (m.pictures > 1 && (m.whole || m.seconds > 20)) return film(m.bytes, `video/${kind}`, about({ Shown: m.whole ? undefined : `the first ${clock(m.seconds)}`, Sound: mute ?? (m.sounds || !a ? undefined : 'silent') ?? about({}).Sound }), v.fps); } } catch { /* the next way is slower and surer */ } film_ = null; if (!keepA) break; }
  }
  if (!v.can) throw new Error(`nobody here can read ${named(v.codec)} pictures`);
  const fast = typeof VideoEncoder !== 'undefined', frames = Math.max(1, (seconds || 60) * Math.min(v.fps || 25, 60)), room = Math.min(fast ? 1920 * 1080 : 1280 * 720, Math.max(640 * 360, (fast ? 7e7 : 2.6e7) * PATIENCE / 1000 / frames)), k = Math.min(1, Math.sqrt(room / (W * H))), even = (x: number) => Math.max(16, Math.round(x * k / 2) * 2);
  for (const sound of a ? [a, null] : [null]) {
    try { film_ ??= await again(); if (!film_) break; const m = await film_.make({ v, a: sound, keepV: false, keepA: !!sound && clean && /^(opus|vorbis)/.test(ac!.codec), kind: 'webm', w: even(W), h: even(H) }, PATIENCE); if (!m.pictures) throw new Error('the pictures are damaged'); return film(m.bytes, 'video/webm', about({ Shown: m.whole ? undefined : `the first ${clock(m.seconds)}`, ...(sound || !as.length ? {} : { Sound: 'cannot be read here' }) }), v.fps); }
    catch (e) { film_ = null; if (!sound) throw e; }
  }
  throw new Error('the pictures cannot be read');
}

const FORCE: Record<string, string> = { h264: 'h264', h265: 'hevc', h263: 'h263', h261: 'h261', vc1: 'vc1', m2v: 'mpegvideo', m4e: 'm4v', obu: 'obu', dirac: 'dirac', mjpeg: 'mjpeg', dv: 'dv' }, SAME = new Set(['mp4', 'm4v', 'mov', '3gp', '3g2', 'f4v']);
async function open(id: string, input: Input): Promise<Opened> {
  let b = input.bytes; const { ext } = input, big = input.far; if (id === 'braw') return (await import('./braw.ts')).open(id, input); if (id === 'hls') return playlist(input, (name, bytes) => open(/ftyp|styp|moov/.test(String.fromCharCode(...bytes.subarray(4, 8))) ? 'mp4' : 'mpegts', { ...input, name, ext: 'ts', bytes }));
  if (locked(id, b)) throw new Error('this film is locked, only its own player has the key');
  if (SAME.has(id) && big) { const { moov, part } = index(big), l = moov && mp4(moov); if (l?.parts.some(p => p.locked)) throw new Error('this film is locked, only its own player has the key'); if (!moov && !part) throw new Error('this recording was never finished: its index is missing'); const o = big.direct && await ready(big, l, 'video/mp4', ext); if (o) return o; }
  else if (SAME.has(id)) { const l = mp4(b); if (l?.parts.some(p => p.locked)) throw new Error('this film is locked, only its own player has the key'); if (!l && ext !== 'm4s' && /^[a-z]{4}$/.test(String.fromCharCode(...b.subarray(4, 8))) && !hasMoov(b)) throw new Error('this recording was never finished: its index is missing'); const o = await ready(b, l, 'video/mp4', ext); if (o) return o; }
  if (id === 'webm' && (!big || big.direct)) { const o = await ready(big ?? b, webm(b), 'video/webm', ext); if (o) return o; }
  if (id === 'video-cd') b = cd(b); let format = '', options = ''; if (id === 'yuv') { const g = guess(b, input.name); if (!g) throw new Error('its size cannot be guessed'); format = 'rawvideo'; options = `video_size=${g.w}x${g.h}:pixel_format=${g.format}:framerate=25`; }
  const again = async () => { const f = await Film.open(big ?? near(b), format, options); return f && f.about.tracks.length ? f : null; }; let f = await again(); if (!f && FORCE[id]) { format = FORCE[id]; f = await again(); } if (!f) throw new Error('no film inside'); if ((id === 'h263' || id === 'h261') && !f.about.tracks.some(t => t.w)) throw new Error('no film inside');
  return big && await stream(big, f, again) || remake(f, again, ext);
}
/** Copy protection leaves the wrapper readable and the pictures noise, so it has to be looked for. */
function locked(id: string, b: Bytes): boolean {
  const n = Math.min(b.length, 65536); if (id === 'wmv' || id === 'dvr-ms') { for (let i = 30; i < n - 16; i++) if ((b[i] === 0xfb && b[i + 1] === 0xb3 && b[i + 2] === 0x11 && b[i + 3] === 0x22 && b[i + 4] === 0x23 && b[i + 5] === 0xbd) || (b[i] === 0x14 && b[i + 1] === 0xe6 && b[i + 2] === 0x8a && b[i + 3] === 0x29 && b[i + 4] === 0x22 && b[i + 5] === 0x26)) return true; return false; }
  if (id !== 'vob' && id !== 'mpeg') return false; let all = 0, shut = 0; for (let i = 0; i < Math.min(b.length, 8e6) - 8; i++) if (!b[i] && !b[i + 1] && b[i + 2] === 1 && b[i + 3] === 0xe0 && (b[i + 6] & 0xc0) === 0x80) { all++; if (b[i + 6] & 0x30) shut++; i += 2000; } return shut > all / 4;
}
const hasMoov = (b: Bytes) => { for (let p = 0; p + 8 < b.length;) { const v = new DataView(b.buffer, b.byteOffset + p, 8), t = v.getUint32(4); let s = v.getUint32(0); if (t === 0x6d6f6f76 || t === 0x6d6f6f66) return true; if (s === 1 && p + 16 <= b.length) s = Number(new DataView(b.buffer, b.byteOffset + p + 8, 8).getBigUint64(0)); if (s < 8) return false; p += s; } return false; };
export default open satisfies Open;
