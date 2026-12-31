// The picture is the window. What the picture does not cover glows with its colours.
import { el, type Ctx, type Mount } from '../core/host.ts';
import type { Bytes, Reel } from '../core/types.ts';

const places = new WeakMap<Bytes, { t: number; on: boolean; muted: boolean }>();
const CSS = `.vid{position:absolute;inset:0;background:#000;overflow:hidden}.vid.still{cursor:none}
.vid video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;outline:none}
.vid canvas{position:absolute;inset:-12%;width:124%;height:124%;filter:blur(56px) saturate(1.35);opacity:.5}
.vid video,.vid canvas{transition:opacity .7s var(--ease)}.vid.wait video,.vid.wait canvas{opacity:0}
.vid p{position:absolute;inset:0;margin:0;display:grid;place-items:center;text-align:center;padding:0 32px;font-size:15px;color:#8b8c91;text-wrap:balance}
@media (prefers-reduced-motion:reduce){.vid video,.vid canvas{transition:none}}`;
const clock = (t: number, long: boolean) => { t = Math.max(0, Math.floor(t + .001)); const s = String(t % 60).padStart(2, '0'), m = Math.floor(t / 60) % 60, h = Math.floor(t / 3600); return long ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`; };

/** A film too big to hold: pieces are asked for a little ahead of what is on screen, and from another place when somebody jumps there. */
function feed(film: HTMLVideoElement, type: string, seconds: number, next: Ctx['film'], url: (m: MediaSource) => string) {
  const Source = (window.MediaSource ?? (window as unknown as { ManagedMediaSource?: typeof MediaSource }).ManagedMediaSource) as typeof MediaSource | undefined; if (!Source?.isTypeSupported(type)) return null;
  const ms = new Source(); let sb: SourceBuffer, busy = false, off = false, want: number | null = 0, held: Reel | null = null, over = false, head = 0;
  const idle = () => new Promise<void>((ok, no) => { if (!sb.updating) return ok(); const done = () => { sb.removeEventListener('updateend', done); sb.removeEventListener('error', bad); ok(); }, bad = () => { sb.removeEventListener('updateend', done); no(new Error('the film is damaged')); }; sb.addEventListener('updateend', done); sb.addEventListener('error', bad); });
  /** The end of the stretch around a moment, or -1 when there is nothing. */
  const until = (t: number) => { const b = sb.buffered; for (let i = 0; i < b.length; i++) if (t >= b.start(i) - .05 && t < b.end(i)) return b.end(i); return -1; };
  const drop = async (a: number, b: number) => { if (b > a) { sb.remove(a, b); await idle(); } };
  async function put(r: Reel): Promise<boolean> {
    for (let go = 0; go < 3; go++) try { if (r.data.length) { sb.appendBuffer(r.data as BufferSource); await idle(); } return true; }
      catch (e) { if ((e as Error).name !== 'QuotaExceededError') throw e; const t = film.currentTime; if (go) { const e = until(t); await drop(e < 0 ? t + 60 : e + 1, Infinity); } else await drop(0, t - 6); }
    return false;
  }
  async function pump() {
    if (busy || off || !sb) return; busy = true;
    try {
      while (!off) {
        const t = film.currentTime, e = until(t);
        if (want === null && e >= 0 && e < head - 3 && e < seconds - 1 && e - t < 8) want = e;   // back in a stretch that ends before the place that is being written
        if (want !== null) { const at = want; want = null; held = null; over = false; if (ms.readyState === 'open') sb.abort(); held = await next(at); } else if (!held) { if (over || (e >= 0 && e - t > 25)) break; held = await next(null); }
        if (off) return; if (want !== null) continue; if (!await put(held!)) break; head = held!.to; if (held!.end) { over = true; if (ms.readyState === 'open') ms.endOfStream(); } held = null;
        if (until(film.currentTime) < 0) for (let i = 0, b = sb.buffered; i < b.length; i++) if (b.start(i) > film.currentTime && b.start(i) < film.currentTime + 1) { film.currentTime = b.start(i) + .001; break; }   // sound and pictures rarely begin together
      }
    } catch (e) { console.error(e); if (!off && ms.readyState === 'open') ms.endOfStream(film.readyState ? undefined : 'decode'); over = true; } finally { busy = false; }
  }
  ms.addEventListener('sourceopen', () => { if (sb || off) return; if (seconds) ms.duration = seconds; sb = ms.addSourceBuffer(type); void pump(); });
  film.addEventListener('seeking', () => { if (sb && until(film.currentTime) < 0) want = film.currentTime; void pump(); }); film.addEventListener('timeupdate', () => void pump()); film.addEventListener('waiting', () => void pump());
  film.src = url(ms); return () => { off = true; };
}

const mount: Mount<'video'> = async (host, v, ctx) => {
  el('style', '', host, CSS); const box = el('div', 'vid wait', host), glow = el('canvas', '', box), film = el('video', '', box), was = places.get(ctx.bytes); glow.width = 32; glow.height = 18; const g = glow.getContext('2d')!;
  film.playsInline = true; film.preload = 'auto'; film.disableRemotePlayback = true; film.muted = was?.muted ?? false; let unfeed: (() => void) | null = null;
  if ('stream' in v) { let u = ''; const stop = feed(film, v.stream, v.seconds, ctx.film, m => u = URL.createObjectURL(m)); unfeed = () => { stop?.(); URL.revokeObjectURL(u); }; } else film.src = 'self' in v ? ctx.self(v.self) : ctx.url(v.blob);
  // Seed single steps before playback has supplied any frame timestamps.
  let frame = v.fps && v.fps >= 1 && v.fps <= 240 ? 1 / v.fps : 1 / 30;
  let gone = false, length = 0, want: number | null = null, asked: number | null = null, last = -1, raf = 0, seekable = true;
  const until = (name: string, ms: number) => new Promise<void>(ok => { const t = setTimeout(done, ms); function done() { clearTimeout(t); film.removeEventListener(name, done); film.removeEventListener('error', done); ok(); } film.addEventListener(name, done); film.addEventListener('error', done); });
  const stop = () => { gone = true; unfeed?.(); cancelAnimationFrame(raf); clearTimeout(idle); film.pause(); film.removeAttribute('src'); film.load(); };
  let idle = 0, wait = false;

  if (film.src && film.readyState < 1) await until('loadedmetadata', 15000);
  if (film.error || film.readyState < 1) { film.remove(); glow.remove(); box.classList.remove('wait'); el('p', '', box, 'This video needs a decoder that is missing here'); return { dispose: stop }; }
  if ('stream' in v && !film.videoWidth && !film.error) await until('loadeddata', 8000);   // Safari knows the length of a streamed film before its size
  if ('stream' in v) seekable = v.seconds > 0; else if (film.duration === Infinity) { film.currentTime = 1e9; await until('durationchange', 4000); if (film.duration === Infinity) seekable = false; else { film.currentTime = 0; await until('seeked', 4000); } }   // recordings that never wrote their length
  length = Number.isFinite(film.duration) ? film.duration : 0; if (film.videoWidth) ctx.shape(film.videoWidth, film.videoHeight); else { film.remove(); glow.remove(); el('p', '', box, 'Sound only'); }

  const long = length >= 3600, now = () => want ?? film.currentTime;
  const pill = () => { if (!gone) ctx.pill({ play: { on: !film.paused && !film.ended, toggle, wait }, ...(seekable && length ? { scrub: { value: Math.min(now(), length), max: length, on: seek } } : {}), text: length ? `${clock(now(), long)} / ${clock(length, long)}` : clock(now(), long) }); };
  // A drag asks for more places than a decoder can reach: only the newest waits.
  function seek(t: number) { if (gone || !seekable || !Number.isFinite(t)) return; last = -1; want = Math.max(0, Math.min(t, length || t)); if (!film.seeking) film.currentTime = asked = want; pill(); }
  film.addEventListener('seeked', () => { if (want !== null) { if (want !== asked) film.currentTime = asked = want; else want = asked = null; } paint(true); pill(); });
  function toggle() { if (film.paused || film.ended) { if (film.ended) film.currentTime = 0; film.play().catch(() => {}); } else film.pause(); pill(); }
  const step = (n: number) => {
    film.pause();
    // At End the playhead is past the last picture. Count back from the visible one.
    const end = Math.max(0, length - frame / 2), i = Math.floor(Math.min(now(), end) / frame + .01);
    seek(Math.min((i + n + .5) * frame, end));
  };

  let count = 0; const paint = (sharp = false) => { if (!film.videoWidth || film.readyState < 2) return; g.globalAlpha = sharp || film.paused ? 1 : .12; try { g.drawImage(film, 0, 0, 32, 18); } catch { /* the next frame will do */ } };
  const gaps: number[] = [], rv = film as HTMLVideoElement & { requestVideoFrameCallback?(f: (n: number, m: { mediaTime: number }) => void): number };
  const onFrame = (_: number, m: { mediaTime: number }) => { if (gone) return; const d = m.mediaTime - last; if (last >= 0 && !film.paused && !film.seeking && d > .004 && d < .2 && gaps.length < 90) { gaps.push(d); const s = [...gaps].sort((a, b) => a - b); frame = s[s.length >> 2]; } last = m.mediaTime; if (++count % 3 === 0 || film.paused) paint(); rv.requestVideoFrameCallback!(onFrame); }; rv.requestVideoFrameCallback?.(onFrame);
  let shown = 0; const loop = (t: number) => { if (gone || film.paused) return; if (t - shown > 60) { shown = t; if (!rv.requestVideoFrameCallback) paint(); pill(); } raf = requestAnimationFrame(loop); };
  const keep = () => places.set(ctx.bytes, { t: film.ended ? 0 : film.currentTime, on: !film.paused && !film.ended, muted: film.muted });
  for (const e of ['play', 'pause', 'ended', 'volumechange']) film.addEventListener(e, () => { if (gone) return; if (e === 'play') wait = false; keep(); pill(); if (e === 'play') { cancelAnimationFrame(raf); raf = requestAnimationFrame(loop); } rest(); }); film.addEventListener('timeupdate', () => { if (!gone) keep(); });

  const rest = () => { box.classList.remove('still'); clearTimeout(idle); idle = window.setTimeout(() => { if (!film.paused) box.classList.add('still'); }, 1800); };
  box.addEventListener('pointermove', e => { if (e.movementX || e.movementY) rest(); }); box.addEventListener('click', toggle);
  const full = () => { if (document.fullscreenElement) void document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {}); }; box.addEventListener('dblclick', full);

  if (was?.t) { film.currentTime = was.t; await until('seeked', 3000); } if (film.videoWidth && film.readyState < 2) await until('loadeddata', 8000);
  paint(true); pill(); requestAnimationFrame(() => box.classList.remove('wait')); if (was?.on ?? true) film.play().catch(() => { wait = !gone && film.paused; pill(); });   // on a low battery Safari waits for a press
  return {
    key(e) {
      const k = e.key.toLowerCase(); if (k === ' ' || k === 'k') toggle(); else if (e.key === ',' || e.key === '.') { if (seekable) step(e.key === '.' ? 1 : -1); } else if (k === 'j' || k === 'l') seek(now() + (k === 'l' ? 10 : -10)); else if (e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) seek(now() + (e.key === 'ArrowRight' ? 5 : -5));
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') film.volume = Math.min(1, Math.max(0, film.volume + (e.key === 'ArrowUp' ? .1 : -.1))); else if (k === 'm') film.muted = !film.muted; else if (k === 'f') full(); else if (e.key === 'Home') seek(0); else if (e.key === 'End') seek(length); else return; return true;
    },
    dispose: stop,
  };
};
export default mount;
