// Someone else's page, running. It lives in a frame without an origin: no way to this window, to other files or to anything stored. It has no internet either, until the person says so.
import { el, type Mount } from '../core/host.ts';
import { shell } from '../shell.ts';

/** Runs inside the frame before the page does. What a page without an origin would trip over is put in place, and the few things this window needs are passed on. */
function inside(online: boolean) {
  const up = parent, say = (m: object) => up.postMessage(m, '*'), W = window as unknown as Record<string, unknown>;
  const store = () => { const m = new Map<string, string>(); return new Proxy({ getItem: (k: string) => m.get(String(k)) ?? null, setItem: (k: string, v: string) => void m.set(String(k), String(v)), removeItem: (k: string) => void m.delete(String(k)), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null } as Record<string, unknown>, { get: (o, k) => k === 'length' ? m.size : typeof k === 'string' && k in o ? o[k] : m.get(String(k)), set: (_, k, v) => { m.set(String(k), String(v)); return true; }, has: (_, k) => m.has(String(k)), deleteProperty: (_, k) => { m.delete(String(k)); return true; }, ownKeys: () => [...m.keys()], getOwnPropertyDescriptor: (_, k) => m.has(String(k)) ? { value: m.get(String(k)), enumerable: true, configurable: true, writable: true } : undefined }); };
  for (const k of ['localStorage', 'sessionStorage']) try { void (W[k] as Storage).length; } catch { const s = store(); Object.defineProperty(window, k, { get: () => s, configurable: true }); }
  { let c = ''; Object.defineProperty(document, 'cookie', { get: () => c, set: (v: string) => { const [p] = String(v).split(';'), n = p.split('=')[0].trim(); c = [...c.split('; ').filter(x => x && x.split('=')[0] !== n), p.trim()].join('; '); }, configurable: true }); }
  if (!online) for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection']) try { delete W[k]; } catch { /* the rules above still hold */ }
  window.alert = m => say({ tell: String(m ?? '').slice(0, 500) });
  document.addEventListener('securitypolicyviolation', e => { if (/^(https?|wss?):/i.test(e.blockedURI)) say({ away: 1 }); });
  addEventListener('click', e => { const a = (e.composedPath()[0] as Element).closest?.('a[href],area[href]'); if (!a || e.defaultPrevented || e.button) return; const h = a.getAttribute('href')!.trim(); if (!h || h[0] === '#' || /^(javascript|data|blob):/i.test(h)) return; e.preventDefault(); say({ go: h }); });
  addEventListener('keydown', e => { const mod = (e.metaKey || e.ctrlKey) && !e.altKey, k = e.key.toLowerCase(); if (e.defaultPrevented || !(e.key === 'Escape' || mod && 'fgio=+-01'.includes(k))) return; if (mod) e.preventDefault(); say({ key: e.key, meta: mod, shift: e.shiftKey }); });
  let last = 0; addEventListener('pointermove', e => { if (e.timeStamp - last < 120) return; last = e.timeStamp; say({ x: e.clientX, y: e.clientY }); }, { passive: true, capture: true });
  addEventListener('message', e => { if (e.source !== up) return; const d = e.data ?? {}; if (typeof d.zoom === 'number') document.documentElement.style.setProperty('zoom', String(d.zoom)); if (typeof d.find === 'string') { e.stopImmediatePropagation(); if (!d.find) getSelection()?.removeAllRanges(); else { if (d.fresh) getSelection()?.removeAllRanges(); (window as unknown as { find(q: string, c: boolean, b: boolean, w: boolean): boolean }).find(d.find, false, !!d.back, true); } } }, true);
  const colour = () => { const c = (e: Element | null) => e ? getComputedStyle(e).backgroundColor : '', clear = /^(rgba\(0, 0, 0, 0\)|transparent|)$/; const b = c(document.documentElement), a = c(document.body); say({ paper: !clear.test(b) ? b : !clear.test(a) ? a : '' }); }; addEventListener('load', () => { colour(); setTimeout(colour, 600); });
}
const RULES = (online: boolean) => `default-src data: blob: 'unsafe-inline' 'unsafe-eval'${online ? ' https: wss:' : ''}; form-action 'none'${online ? '; upgrade-insecure-requests' : ''}`;
function dressed(html: string, online: boolean) {
  const at = /^\uFEFF?(?:\s|<!--[\s\S]*?-->|<\?[^>]*>)*<!doctype[^>]*>/i.exec(html)?.[0] ?? '';
  return `${at}<meta http-equiv="Content-Security-Policy" content="${RULES(online)}"><meta http-equiv="x-dns-prefetch-control" content="off"><script>(${inside})(${online});document.currentScript.remove()</script>${html.slice(at.length)}`;
}

const mount: Mount<'live'> = async (host, v, ctx) => {
  let frame: HTMLIFrameElement, online = false, z = 1, asked = '', gone = false, away = false, up: () => void;
  const say = (m: object) => frame.contentWindow?.postMessage(m, '*'), pill = () => ctx.pill(away ? { tabs: { names: ['Offline', 'Online'], active: +online, on: i => { if (!!i !== online) { online = !!i; void start(); } } } } : null);
  const start = () => { host.querySelector('iframe')?.remove(); frame = el('iframe'); frame.title = ctx.name; frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-pointer-lock'); frame.allow = 'fullscreen'; frame.referrerPolicy = 'no-referrer'; frame.style.cssText = 'position:absolute;border:0;left:0;right:0;bottom:0;width:100%;top:var(--top,0px);height:calc(100% - var(--top,0px));background:#fff;color-scheme:light dark'; const ok = new Promise<void>((yes, no) => { up = yes; setTimeout(no, 5000, new Error('The page did not start')); }); frame.src = shell.frame(); host.append(frame); pill(); return ok; };
  const real = () => (navigator as { userActivation?: { isActive: boolean } }).userActivation?.isActive !== false;
  const heard = (e: MessageEvent) => {
    if (gone || e.source !== frame.contentWindow || !e.data || typeof e.data !== 'object') return; const d = e.data as Record<string, unknown>;
    if (d.live === 'ready') { say({ live: dressed(v.html, online) }); if (z !== 1) setTimeout(() => say({ zoom: z }), 60); up(); }
    else if (d.away && !online && !away) { away = true; pill(); }
    else if (typeof d.x === 'number' && typeof d.y === 'number') { const r = frame.getBoundingClientRect(); dispatchEvent(new PointerEvent('pointermove', { clientX: d.x + r.left, clientY: d.y + r.top, movementX: 1, pointerType: 'mouse' })); }
    else if (typeof d.key === 'string') dispatchEvent(new KeyboardEvent('keydown', { key: d.key, metaKey: !!d.meta, shiftKey: !!d.shift }));
    else if (typeof d.paper === 'string') host.style.background = CSS.supports('color', d.paper) ? d.paper : '#fff';
    else if (typeof d.tell === 'string') void import('../reach.ts').then(r => r.tell(d.tell as string));
    else if (typeof d.go === 'string' && real()) { const h = d.go; if (/^(https?|mailto|tel):/i.test(h)) window.open(h, '_blank', 'noopener,noreferrer'); else if (/^\/\//.test(h)) window.open(`https:${h}`, '_blank', 'noopener,noreferrer'); else if (!/^[a-z][a-z+.-]*:/i.test(h)) { let p = h.split(/[?#]/)[0]; try { p = decodeURIComponent(p); } catch { /* as written */ } ctx.read(p).then(b => { if (!gone && b?.length) ctx.enter(p, b); }, () => {}); } }
  };
  addEventListener('message', heard); ctx.shape(1080, 720); host.style.background = '#fff';
  try { await start(); } catch { removeEventListener('message', heard); host.replaceChildren(); return (await import('./doc.ts')).default(host, { kind: 'doc', html: v.html }, ctx); }
  return {
    find(q, next, back) { if (q !== asked || next) say({ find: q, back: !!back, fresh: q !== asked }); asked = q; },
    zoom(k) { z = typeof k === 'number' ? Math.min(4, Math.max(.3, z * (k > 1 ? 1.12 : 1 / 1.12))) : 1; say({ zoom: z }); },
    dispose() { gone = true; removeEventListener('message', heard); host.style.background = ''; },
  };
};
export default mount;
