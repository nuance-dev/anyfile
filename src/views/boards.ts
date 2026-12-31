// A canvas without edges: design files, drawings, diagrams. The drawing is the window; names stand over boards and never grow.
import { el, type Mount } from '../core/host.ts';
import { watchResolution } from '../core/resolution.ts';
import { Arts, type Board } from './boards-art.ts';
import { Camera, type Box } from './boards-camera.ts';
import { pattern, Words, type Hit } from './boards-find.ts';
import { seen, Tiles } from './boards-tiles.ts';

const STYLE = `.boards-layer{position:absolute;left:0;top:0;width:0;height:0;transform-origin:0 0;will-change:transform;pointer-events:none}.boards-layer canvas{position:absolute;display:block}
.boards-room{position:absolute;inset:0;overflow:hidden;contain:strict}.boards-room.new{animation:boards .22s ease-out}@keyframes boards{from{opacity:0}}
.boards-name{position:absolute;left:0;top:0;height:22px;font:12px/18px var(--sans);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--boards-ink);transition:color .15s;will-change:transform}.boards-name:hover{color:var(--boards-strong)}
.boards-hit{position:absolute;left:0;top:0;border-radius:3px;pointer-events:none;background:rgb(255 170 0/.26);box-shadow:0 0 0 2px rgb(255 150 0/.9)}
@media (prefers-reduced-motion:reduce){.boards-room.new{animation:none}}`;

interface Sheet { name?: string; on: number[]; box: Box; shot?: { s: number; x: number; y: number }; room: Map<number, number> }
const around = (bs: Board[]): Box => { let x = Infinity, y = Infinity, r = -Infinity, b = -Infinity; for (const o of bs) { x = Math.min(x, o.x); y = Math.min(y, o.y); r = Math.max(r, o.x + o.w); b = Math.max(b, o.y + o.h); } return { x, y, w: r - x, h: b - y }; };

/** Named boards that all stand on the same spot cannot be seen together: they are the pages of the file. A board may also say which page it is on. */
function split(all: Board[]): Sheet[] {
  const ok = all.map((b, i) => [b, i] as const).filter(([b]) => b.w > 0 && b.h > 0 && [b.x, b.y, b.w, b.h].every(Number.isFinite)); if (!ok.length) throw new Error('no boards'); const by = new Map<string, number[]>(), page = (b: Board) => (b as Board & { page?: string }).page;
  if (ok.some(([b]) => page(b))) for (const [b, i] of ok) { const k = page(b) ?? ''; by.set(k, [...by.get(k) ?? [], i]); }
  else if (ok.length > 1 && ok.every(([b]) => b.name && Math.abs(b.x - ok[0][0].x) < 1e-6 && Math.abs(b.y - ok[0][0].y) < 1e-6)) return ok.map(([b, i]) => sheet([i], b.name)); else by.set('', ok.map(([, i]) => i));
  return [...by].map(([k, on]) => sheet(on, k || undefined));
  function sheet(on: number[], name?: string): Sheet {
    const room = new Map<number, number>(), list = on.map(i => [i, all[i]] as const).filter(([, b]) => b.name).sort((a, b) => a[1].y - b[1].y); if (on.length > 1 && list.length < 4000) for (let j = 0; j < list.length; j++) { const b = list[j][1]; let gap = Infinity; for (let k = 0; k < j; k++) { const o = list[k][1]; if (o.x < b.x + b.w && o.x + o.w > b.x && o.y + o.h > b.y - gap) gap = Math.max(0, b.y - o.y - o.h); } room.set(list[j][0], gap); }
    return { name, on, box: around(on.map(i => all[i])), room };
  }
}
function light(color: string): number { const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d', { willReadFrequently: true })!; g.fillStyle = '#fff'; g.fillRect(0, 0, 1, 1); g.fillStyle = color; g.fillRect(0, 0, 1, 1); const [r, gg, b] = g.getImageData(0, 0, 1, 1).data; return (r * .299 + gg * .587 + b * .114) / 255; }

const mount: Mount<'boards'> = async (host, v, ctx) => {
  const all = v.boards, sheets = split(all), many = sheets.some(s => s.on.length > 1), asked = v.background && !/^(none|transparent)$/i.test(v.background) && CSS.supports('color', v.background) ? v.background : null;
  // Without a colour of its own a lone drawing lies on white, and several lie on the desk as sheets.
  const desk = asked ?? (many ? getComputedStyle(host).getPropertyValue('--desk').trim() || '#f2f2f3' : '#fff'), dim = light(desk) < .5;
  host.style.background = desk; host.style.setProperty('--boards-ink', dim ? 'rgb(255 255 255/.56)' : 'rgb(0 0 0/.5)'); host.style.setProperty('--boards-strong', dim ? '#fff' : '#000');
  el('style', '', host, STYLE); const arts = new Arts(all, ctx), names = el('div', 'boards-room', host), labels = new Map<number, HTMLElement>(), marks: HTMLElement[] = []; let at = 0, now = sheets[0], tiles: Tiles, boxes: Box[] = [], gone = false;

  const frame = () => { if (gone) return; tiles.frame(); label(); boxes.forEach((b, i) => { const m = marks[i], p = Math.max(2, Math.min(5, b.h * cam.s * .12)); m.style.width = `${b.w * cam.s + 2 * p}px`; m.style.height = `${b.h * cam.s + 2 * p}px`; m.style.transform = `translate(${b.x * cam.s + cam.x - p}px,${b.y * cam.s + cam.y - p}px)`; }); };
  const cam = new Camera(host, frame, (x, y) => {
    if (now.on.length > 1) { const wx = (x - cam.x) / cam.s, wy = (y - cam.y) / cam.s, i = now.on.findLast(i => { const b = all[i]; return wx >= b.x && wy >= b.y && wx <= b.x + b.w && wy <= b.y + b.h; }); if (i !== undefined && !facing(i)) return face(i); if (i === undefined || cam.fit().s < cam.s * .98) return cam.fly(cam.fit()); }
    cam.home ? cam.to(cam.s * 2.5, x, y) : cam.fly(cam.fit());
  });
  const view = (i: number) => cam.fit(all[i], [32, 40]), facing = (i: number) => { const f = view(i); return Math.abs(cam.s / f.s - 1) < .02 && Math.abs(cam.x - f.x) < 4 && Math.abs(cam.y - f.y) < 4; }, face = (i: number) => cam.fly(facing(i) ? cam.fit() : view(i));

  function label() {
    let n = 0; const want = new Set<number>(); if (now.on.length > 1) for (const [i, gap] of now.room) { const b = all[i], w = b.w * cam.s; if (w < 34 || gap * cam.s < 19 || !seen(b, cam, 24) || n++ > 400) continue; want.add(i); let e = labels.get(i); if (!e) { e = el('div', 'boards-name', names, b.name); labels.set(i, e); e.dataset.i = String(i); } e.style.maxWidth = `${Math.floor(w)}px`; e.style.transform = `translate(${Math.round(b.x * cam.s + cam.x)}px,${Math.round(b.y * cam.s + cam.y) - 22}px)`; }
    labels.forEach((e, i) => { if (!want.has(i)) { e.remove(); labels.delete(i); } });
  }
  // A press that did not travel is a click; the canvas holds the pointer, so the names cannot hear it themselves.
  let press: [number, number, number] | null = null; const pick = (e: PointerEvent) => { const t = (e.target as Element).closest?.<HTMLElement>('.boards-name'); press = t && !e.button ? [+t.dataset.i!, e.clientX, e.clientY] : null; }, let_ = (e: PointerEvent) => { if (press && Math.hypot(e.clientX - press[1], e.clientY - press[2]) < 4) face(press[0]); press = null; };
  names.addEventListener('pointerdown', pick); host.addEventListener('pointerup', let_);

  // A named group preserves the list in the accessibility tree. Only the
  // active drawing is read, even while the previous one is fading out.
  const wordsBox = el('div', 'sr-only', host), status = el('div', 'sr-only', host);
  if (sheets.length > 1) status.setAttribute('role', 'status');
  function describe() {
    wordsBox.replaceChildren();
    const b = now.on.length === 1 ? all[now.on[0]] : undefined, alt = b?.description;
    if (alt) {
      const group = el('div', '', wordsBox);
      group.setAttribute('role', 'group'); group.ariaLabel = alt.title || 'Diagram';
      if (alt.text) el('p', '', group, alt.text);
      if (alt.items?.length) {
        const list = el('ul', '', group);
        for (const item of alt.items) el('li', '', list, item);
      }
    }
    const title = alt?.title || now.name?.slice(0, 200);
    if (sheets.length > 1) status.textContent = `Page ${at + 1} of ${sheets.length}` + (title && title !== String(at + 1) ? ', ' + title : '');
  }

  async function show(i: number) {
    const old = tiles as Tiles | undefined; if (old) now.shot = { s: cam.s, x: cam.x, y: cam.y }; at = i; now = sheets[i]; cam.stop(); cam.box = now.box; cam.pads = now.on.length > 1 ? [36, 44] : [28, 28]; const room = el('div', `boards-room${old ? ' new' : ''}`); names.before(room); room.style.pointerEvents = 'none'; describe();
    if (wordsBox.childElementCount) room.ariaHidden = 'true';
    const t = tiles = new Tiles(room, cam, arts, now.on, { desk, sheet: many && !asked ? '#fff' : null }); boxes = []; marks.splice(0).forEach(m => m.remove()); labels.forEach(l => l.remove()); labels.clear(); cam.set(now.shot && old ? now.shot : cam.fit()); frame(); pill();
    await Promise.race([t.ready, new Promise(r => setTimeout(r, old ? 260 : 1500))]); if (old) setTimeout(() => { old.host.remove(); old.dispose(); }, 230);
  }
  const tabs = sheets.length > 1 && sheets.some(s => s.name) ? sheets.map((s, i) => s.name ?? `Page ${i + 1}`) : null;
  function pill() { if (re) ctx.pill({ text: hits.length ? `${Math.max(0, cur) + 1} of ${hits.length}${reading ? '+' : ''}` : reading ? 'Searching' : 'Not found' }); else ctx.pill(tabs ? { tabs: { names: tabs, active: at, on: i => { if (i !== at) void show(i); } } } : null); }

  /* Finding */
  const words = new Words(arts); let re: RegExp | null = null, query = '', hits: Hit[] = [], cur = -1, turn = 0, reading = false;
  async function jump(i: number) {
    const me = turn, h = hits[cur = (i + hits.length) % hits.length], s = sheets.findIndex(s => s.on.includes(h.board)); if (s !== at) await show(s); const b = await words.where(h, re!, host); if (me !== turn || h !== hits[cur]) return; marks.splice(0).forEach(m => m.remove()); boxes = b.slice(0, 20); boxes.forEach(() => marks.push(el('div', 'boards-hit', names))); pill();
    if (!b.length) return cam.fly(view(h.board)); const a = b.reduce((p, q) => { const x = Math.min(p.x, q.x), y = Math.min(p.y, q.y); return { x, y, w: Math.max(p.x + p.w, q.x + q.w) - x, h: Math.max(p.y + p.h, q.y + q.h) - y }; }), k = Math.min(Math.max(cam.s, 15 / b[0].h), cam.fit(a, [40, 40]).s, 4 * Math.max(1, view(h.board).s));
    const x = a.x * cam.s + cam.x, y = a.y * cam.s + cam.y; if (k === cam.s && x > 40 && y > 60 && x + a.w * cam.s < cam.vw - 40 && y + a.h * cam.s < cam.vh - 70) return cam.ask(); cam.fly({ s: k, x: cam.vw / 2 - (a.x + a.w / 2) * k, y: cam.vh * .45 - (a.y + a.h / 2) * k });
  }
  async function search() {
    const me = ++turn; reading = true; hits = []; cur = -1; let t = performance.now(); const order = [...sheets.slice(at), ...sheets.slice(0, at)].flatMap(s => s.on);
    for (const i of order) { const b = all[i]; re!.lastIndex = 0; if (b.name && now.on.length > 1 && b.name.search(re!) >= 0) hits.push({ board: i, nth: -1 }); const n = await words.count(i, re!).catch(() => 0); if (me !== turn || gone) return; for (let k = 0; k < Math.min(n, 5000); k++) hits.push({ board: i, nth: k }); if (hits.length && cur < 0) void jump(0); if (performance.now() - t > 14) { pill(); await new Promise(r => setTimeout(r)); t = performance.now(); if (me !== turn || gone) return; } }
    reading = false; if (!hits.length) { boxes = []; marks.splice(0).forEach(m => m.remove()); } pill();
  }
  function find(q: string, next?: boolean, back?: boolean) { if (next && re && q === query) { if (hits.length) void jump(cur + (back ? -1 : 1)); return hits.length; } query = q; re = pattern(q); if (re) return void search(); turn++; reading = false; boxes = []; marks.splice(0).forEach(m => m.remove()); pill(); return 0; }

  const unwatch = watchResolution(() => cam.ask());
  try { await show(0); } catch (e) { stop(); throw e; }
  if (arts.lost) { stop(); throw new Error('nothing could be drawn'); }
  ctx.shape(now.box.w, now.box.h);
  function stop() { gone = true; turn++; unwatch(); cam.dispose(); tiles?.dispose(); arts.drop(); names.removeEventListener('pointerdown', pick); host.removeEventListener('pointerup', let_); }
  return {
    find, dispose: stop, zoom: by => by === 'fit' ? cam.fly(cam.fit()) : cam.to(by === 'actual' ? 1 : cam.s * by),
    key(e) { const d = e.key === 'PageDown' ? 1 : e.key === 'PageUp' ? -1 : 0; if (!d || !tabs) return; const i = at + d; if (i >= 0 && i < sheets.length) void show(i); return true; },
  };
};
export default mount;
