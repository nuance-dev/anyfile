import { Zip, decodeText, inflate } from '../../core/bytes.ts';
import type { Open, Opened } from '../../core/types.ts';
import { android } from './android.ts';
import { dims, pale, still, wrap, type Drawing } from './draw.ts';
import { flutterVec, jovial } from './flutter.ts';
import { hvif } from './hvif.ts';
import { iconvg } from './iconvg.ts';
import { iconify, iconjar, icomoon } from './sets.ts';
import { svg } from './svg.ts';
import { symbol } from './symbol.ts';
import { tinyvg, tinyvgText } from './tinyvg.ts';

const drawn = (d: Drawing): Opened => ({ view: still(d), facts: { Size: dims(d.w, d.h), ...d.facts } });
const source = (text: string, lang: string) => text.length < 4e6 ? [{ name: 'Source', view: { kind: 'text' as const, text, lang } }] : undefined;
/** A drawing that moves by itself is set on a page, where the browser keeps it moving. The page is shaped like a window so that all of it is seen. */
const playing = (d: Drawing): Opened => {
  const r = d.w / d.h, W = 1200, H = r > 2.4 ? W / r : r > 1.5 ? W / r : 785, k = Math.min(W / d.w, H / d.h) * (Math.abs(r - W / H) < .01 ? 1 : .8), head = /<svg\b(?:[^>"']|"[^"]*"|'[^']*')*>/i.exec(d.svg)![0], inner = head.replace(/\s(x|y|width|height)\s*=\s*("[^"]*"|'[^']*')/gi, '').replace(/^<svg/i, `<svg x="${(W - d.w * k) / 2}" y="${(H - d.h * k) / 2}" width="${d.w * k}" height="${d.h * k}"`);
  return { view: { kind: 'pages', pages: [{ w: W, h: H, svg: wrap(`<rect width="${W}" height="${H}" fill="${d.dark ?? pale(d.svg) ? '#1d1d20' : '#fff'}"/>${inner}${d.svg.slice(d.svg.indexOf(head) + head.length)}`, 0, 0, W, H) }] }, facts: { Size: dims(d.w, d.h), ...d.facts } };
};

interface Lot { w?: number; h?: number; ip?: number; op?: number; fr?: number; nm?: string; layers?: { ty?: number }[]; assets?: { layers?: { ty?: number }[] }[]; chars?: unknown[]; meta?: { a?: string; g?: string } }
const measure = (j: Lot) => { const fps = j.fr! > 0 ? j.fr! : 30, w = j.w ?? 0, h = j.h ?? 0, seconds = Math.max(0, (j.op ?? 0) - (j.ip ?? 0)) / fps; if (!(w > 0 && h > 0) || !Array.isArray(j.layers)) throw new Error('not an animation'); return { w, h, fps, seconds }; };
const wordy = (j: Lot) => [...j.layers ?? [], ...(j.assets ?? []).flatMap(a => a.layers ?? [])].some(l => l?.ty === 5) && !j.chars?.length;
const about = (j: Lot): Opened['facts'] => { const m = measure(j); return { Title: j.nm && !/^(comp|composition)\s*\d*$/i.test(j.nm) ? j.nm : undefined, Size: `${m.w} × ${m.h}`, Length: `${+m.seconds.toFixed(2)} s`, 'Frame rate': +m.fps.toFixed(2), Author: j.meta?.a || undefined, Note: wordy(j) ? 'Words need a font that is not in the file' : undefined }; };

const open: Open = async (id, input) => {
  const { bytes } = input;
  switch (id) {
    case 'sf-symbol': { const d = svg(bytes), s = symbol(d.text); return { ...drawn(s ?? d), facts: s?.facts, also: [...s ? [{ name: 'Template', view: still({ ...d, dark: false }) }] : [], ...source(d.text, 'xml') ?? []] }; }
    case 'svg': case 'svgz': { const d = svg(id === 'svgz' ? await inflate(bytes, 'gzip', 1 << 28) : bytes), o = d.moving ? playing(d) : drawn(d); return { ...o, also: source(d.text, 'xml') }; }
    case 'lottie': case 'tgs': { const { film } = await import('./lottie.ts'), t = decodeText(id === 'tgs' ? await inflate(bytes, 'gzip', 1 << 26) : bytes), j = JSON.parse(t) as Lot; return { view: await film(t, measure(j)), facts: about(j), also: source(t, 'json') }; }
    case 'dotlottie': {
      const { film } = await import('./lottie.ts'), z = new Zip(bytes), m = z.has('manifest.json') ? JSON.parse(await z.text('manifest.json')) as { animations?: { id?: string }[]; activeAnimationId?: string; initial?: { animation?: string }; generator?: string } : {}, files = z.list().filter(e => /^(animations|a)\/.+\.json$/.test(e.path)); if (!files.length) throw new Error('no animations');
      const name = (p: string) => p.replace(/^.*\/|\.json$/g, ''), first = m.activeAnimationId ?? m.initial?.animation ?? m.animations?.[0]?.id, order = [...files].sort((a, b) => +(name(b.path) === first) - +(name(a.path) === first)), plays = []; let facts: Opened['facts'];
      for (const f of order.slice(0, 5)) { try { const j = JSON.parse(await z.text(f.path)) as Lot; facts ??= about(j); plays.push({ name: name(f.path), view: await film(bytes, measure(j), name(f.path)) }); } catch (e) { if (order.length === 1) throw e; } }
      if (!plays.length) throw new Error('not playable'); return { view: plays[0].view, facts: { ...facts, Animations: files.length > 1 ? files.length : undefined }, also: plays.length > 1 ? plays.slice(1) : undefined };
    }
    case 'svga': { const { svga } = await import('./svga.ts'), { film } = await import('./lottie.ts'), s = await svga(bytes); return { view: await film(s.json, { w: s.w, h: s.h, fps: s.fps, seconds: s.count / s.fps }), facts: { Size: `${s.w} × ${s.h}`, Length: `${+(s.count / s.fps).toFixed(2)} s`, 'Frame rate': s.fps, Note: s.sound ? 'Its sound is not played' : undefined } }; }
    case 'rive': return (await import('./rive.ts')).rive(bytes);
    case 'android-vector': case 'android-animated': case 'android-shape': { const d = await android(bytes, input); return { ...(d.moving ? playing(d) : drawn(d)), also: source(decodeText(bytes), 'xml') }; }
    case 'tinyvg': return drawn(tinyvg(bytes)); case 'tinyvg-text': { const t = decodeText(bytes); return { ...drawn(tinyvgText(t)), also: source(t, 'lisp') }; }
    case 'iconvg': return drawn(iconvg(bytes)); case 'hvif': return drawn(hvif(bytes)); case 'flutter-vec': return drawn(flutterVec(bytes)); case 'jovial-si': return drawn(jovial(bytes));
    case 'iconjar': return iconjar(bytes); case 'iconify': return iconify(decodeText(bytes)); case 'icomoon': return icomoon(decodeText(bytes));
  }
  throw new Error('unknown');
};
export default open;
