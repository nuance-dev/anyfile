// Android apps: the compiled manifest, the resource table, and the icon as the phone would draw it.
import type { Bitmap, Bytes, Input } from '../../core/types.ts';
import { esc, Reader, Xml } from '../../core/bytes.ts';
import { android as drawable } from '../vector-web/android.ts';
import { imageOf, to64 } from './icons.ts';

const NAMES: Record<number, string> = { 0x01010000: 'theme', 0x01010001: 'label', 0x01010002: 'icon', 0x01010003: 'name', 0x01010006: 'permission', 0x01010009: 'protectionLevel', 0x0101000e: 'enabled', 0x0101000f: 'debuggable', 0x01010010: 'exported', 0x01010018: 'authorities', 0x0101001e: 'screenOrientation', 0x0101001d: 'launchMode', 0x0101001f: 'configChanges', 0x01010024: 'value', 0x01010025: 'resource', 0x01010026: 'mimeType', 0x01010027: 'scheme', 0x01010028: 'host', 0x01010199: 'drawable', 0x0101020c: 'minSdkVersion', 0x0101021b: 'versionCode', 0x0101021c: 'versionName', 0x01010270: 'targetSdkVersion', 0x01010271: 'maxSdkVersion', 0x01010280: 'allowBackup', 0x0101028e: 'required', 0x0101052c: 'roundIcon', 0x01010572: 'compileSdkVersion', 0x01010155: 'height', 0x01010159: 'width', 0x01010402: 'viewportWidth', 0x01010403: 'viewportHeight', 0x01010404: 'fillColor', 0x01010405: 'pathData', 0x01010406: 'strokeColor', 0x01010407: 'strokeWidth' };
const UNITS = ['px', 'dp', 'sp', 'pt', 'in', 'mm', '', ''], f32 = (n: number) => new Float32Array(Uint32Array.of(n).buffer)[0], short = (n: number) => String(+n.toPrecision(7));
const typed = (type: number, d: number, str: (i: number) => string): string => { const h = (n: number) => (d >>> 0).toString(16).padStart(8, '0').slice(8 - n); switch (type) { case 0: return d === 1 ? '@empty' : '@null'; case 1: case 7: return d ? `@0x${h(8)}` : '@null'; case 2: case 8: return `?0x${h(8)}`; case 3: return str(d); case 4: return short(f32(d)); case 5: case 6: { const m = (d >> 8) * [1 / 1, 1 / 128, 1 / 32768, 1 / 8388608][d >> 4 & 3]; return type === 5 ? short(m) + UNITS[d & 15] : `${short(m * 100)}%${d & 15 ? 'p' : ''}`; } case 0x10: return String(d | 0); case 0x11: return `0x${(d >>> 0).toString(16)}`; case 0x12: return d ? 'true' : 'false'; case 0x1c: case 0x1e: return `#${h(8)}`; case 0x1d: case 0x1f: return `#${h(6)}`; default: return `0x${h(8)}`; } };

function pool(b: Bytes, at: number): string[] {
  const r = new Reader(b, true, at + 8), n = r.u32(); r.u32(); const wide = !(r.u32() & 0x100), start = at + r.u32(); r.u32(); if (n > b.length / 4) throw new Error('damaged'); const offs = Array.from({ length: n }, () => r.u32()), u16 = new TextDecoder('utf-16le'), u8 = new TextDecoder();
  return offs.map(o => { try { r.seek(start + o); if (wide) { let l = r.u16(); if (l & 0x8000) l = (l & 0x7fff) * 65536 + r.u16(); return u16.decode(r.bytes(l * 2)); } if (r.u8() & 0x80) r.u8(); let l = r.u8(); if (l & 0x80) l = (l & 0x7f) << 8 | r.u8(); return u8.decode(r.bytes(l)); } catch { return ''; } });
}

/** Compiled XML, back to elements. References stay as "@0x7f010000" until someone knows their names. */
export function axml(b: Bytes): Xml {
  const r = new Reader(b); if (r.u16() !== 3) throw new Error('This manifest is damaged.'); let p = r.u16(), strs: string[] = [], ids: number[] = []; const root = new Xml('#root'), stack = [root], ns = new Map<string, string>(), s = (i: number) => i === 0xffffffff ? '' : strs[i] ?? ''; let fresh: Record<string, string> = {};
  while (p + 8 <= b.length) {
    const type = r.seek(p).u16(), hs = r.u16(), size = r.u32(); if (size < 8) break; if (type === 1) strs = pool(b, p); else if (type === 0x180) { ids = []; for (let i = 0; i < (size - hs) / 4 && r.left >= 4; i++) ids.push(r.u32()); }
    else if (type === 0x100) { r.seek(p + hs); const pre = s(r.u32()), uri = s(r.u32()); ns.set(uri, pre); fresh[`xmlns:${pre}`] = uri; }
    else if (type === 0x102) { r.seek(p + hs); r.u32(); const x = new Xml(s(r.u32()), fresh); fresh = {}; const start = r.u16(), step = r.u16(), n = r.u16(); for (let i = 0; i < n; i++) { r.seek(p + hs + start + i * step); const u = s(r.u32()), ni = r.u32(), raw = r.u32(); r.u16(); r.u8(); const t = r.u8(), d = r.u32(), id = ids[ni], name = s(ni) || NAMES[id] || (id ? `attr${id.toString(16)}` : 'unknown'), pre = u ? ns.get(u) ?? 'android' : id && id >>> 24 === 1 ? 'android' : ''; x.attr[pre ? `${pre}:${name}` : name] = t === 3 || raw !== 0xffffffff && t === 3 ? s(raw === 0xffffffff ? d : raw) : typed(t, d, s); } stack[stack.length - 1].kids.push(x); if (stack.length < 500) stack.push(x); }
    else if (type === 0x103) { if (stack.length > 1) stack.pop(); } else if (type === 0x104) { r.seek(p + hs); stack[stack.length - 1].kids.push(s(r.u32())); } p += size;
  }
  if (!root.nodes.length) throw new Error('This manifest is damaged.'); return root;
}

/* Protocol buffers, as app bundles keep the same things. */
type Pb = Map<number, (number | Bytes)[]>;
export function pb(b: Bytes): Pb { const r = new Reader(b), m: Pb = new Map(); while (!r.end) { const k = r.varint(), f = Math.floor(k / 8), w = k % 8, v = w === 0 ? r.varint() : w === 2 ? r.bytes(r.varint()) : w === 5 ? r.u32() : w === 1 ? r.u64() : NaN; if (typeof v === 'number' && isNaN(v)) throw new Error('damaged'); (m.get(f) ?? m.set(f, []).get(f)!).push(v); } return m; }
const subs = (m: Pb | undefined, f: number) => (m?.get(f) ?? []).filter((x): x is Bytes => typeof x !== 'number').map(pb), sub = (m: Pb | undefined, f: number) => subs(m, f)[0], num = (m: Pb | undefined, f: number) => { const v = m?.get(f)?.[0]; return typeof v === 'number' ? v : 0; }, str = (m: Pb | undefined, f: number) => { const v = m?.get(f)?.[0]; return v === undefined || typeof v === 'number' ? '' : new TextDecoder().decode(v); };
function item(m: Pb | undefined): { text: string; file?: boolean } | null {
  if (!m) return null; const ref = sub(m, 1); if (ref) { const id = num(ref, 2); return { text: id ? `@0x${id.toString(16).padStart(8, '0')}` : str(ref, 3) ? `@${str(ref, 3)}` : '@null' }; } for (const f of [2, 3, 4]) if (m.has(f)) return { text: str(sub(m, f), 1) }; if (m.has(5)) return { text: str(sub(m, 5), 1), file: true };
  const p = sub(m, 7); if (p) for (const [f, [v]] of p) { if (typeof v !== 'number') continue; const h = (v >>> 0).toString(16).padStart(8, '0'); return { text: f === 3 ? short(f32(v)) : f === 6 ? String(v | 0) : f === 8 ? String(!!v) : f === 9 || f === 11 ? `#${h}` : f === 10 || f === 12 ? `#${h.slice(2)}` : f === 13 ? typed(5, v, () => '') : f === 14 ? typed(6, v, () => '') : f === 11 ? short(f32(v)) : `0x${h}` }; } return null;
}
export function pxml(b: Bytes): Xml { const root = new Xml('#root'); const walk = (m: Pb, up: Xml, deep: number, ns: Map<string, string>) => { const e = sub(m, 1); if (!e) { const t = str(m, 2); if (t.trim()) up.kids.push(t); return; } const x = new Xml(str(e, 3)); for (const d of subs(e, 1)) { ns = new Map(ns).set(str(d, 2), str(d, 1)); x.attr[`xmlns:${str(d, 1)}`] = str(d, 2); } for (const a of subs(e, 4)) { const u = str(a, 1), pre = u ? ns.get(u) ?? 'android' : '', n = str(a, 2) || NAMES[num(a, 5)] || 'unknown', c = item(sub(a, 6)); x.attr[pre ? `${pre}:${n}` : n] = c && !(a.has(3) && /^(#|0x)/.test(c.text)) && c.text !== '@null' ? c.text : str(a, 3) || c?.text || ''; } up.kids.push(x); if (deep < 400) for (const c of subs(e, 5)) walk(c, x, deep + 1, ns); }; walk(pb(b), root, 0, new Map()); if (!root.nodes.length) throw new Error('This manifest is damaged.'); return root; }

export interface Val { text: string; lang: string; density: number; sdk: number; night?: boolean }
export class Res {
  names = new Map<number, string>(); vals = new Map<number, Val[]>();
  private add(id: number, name: string, v: Val) { this.names.set(id, name); (this.vals.get(id) ?? this.vals.set(id, []).get(id)!).push(v); }
  static table(b: Bytes): Res {
    const t = new Res(), r = new Reader(b); if (r.u16() !== 2) return t; let p = r.u16(), strs: string[] = [];
    while (p + 8 <= b.length) {
      const type = r.seek(p).u16(), hs = r.u16(), size = r.u32(); if (size < 8) break; if (type === 1) strs = pool(b, p);
      else if (type === 0x200) {
        const id = r.u32(); r.skip(256); const ta = p + r.u32(); r.u32(); const ka = p + r.u32(), types = pool(b, ta), keys = pool(b, ka); let q = p + hs; const end = Math.min(p + size, b.length);
        while (q + 8 <= end) {
          const ct = r.seek(q).u16(), ch = r.u16(), cs = r.u32(); if (cs < 8) break;
          if (ct === 0x201) {
            const ti = r.u8(), flags = r.u8(); r.u16(); const n = r.u32(), es = q + r.u32(), c = r.pos; const lb = r.seek(c + 8).bytes(2), lang = lb[0] & 0x80 ? '~' : lb[0] ? String.fromCharCode(lb[0], lb[1]) : '', density = r.seek(c + 14).u16(), sdk = r.seek(c + 24).u16(), ui = r.seek(c).u32() >= 32 ? r.seek(c + 29).u8() : 0;
            if (n <= (end - q) / 2) for (let i = 0; i < n; i++) {
              let ei = i, off: number; r.seek(q + ch + i * (flags & 3 && !(flags & 1) ? 2 : 4)); if (flags & 1) { ei = r.u16(); off = r.u16() * 4; } else if (flags & 2) { off = r.u16(); off = off === 0xffff ? -1 : off * 4; } else { off = r.u32(); if (off === 0xffffffff) off = -1; } if (off < 0 || es + off + 8 > end) continue;
              r.seek(es + off); const a = r.u16(), f = r.u16(); let key: number, vt: number, vd: number; if (f & 8) { key = a; vt = f >> 8; vd = r.u32(); } else { key = r.u32(); if (f & 1) { t.names.set(id * 0x1000000 + ti * 65536 + ei, `${types[ti - 1]}/${keys[key]}`); continue; } r.u16(); r.u8(); vt = r.u8(); vd = r.u32(); }
              t.add(id * 0x1000000 + ti * 65536 + ei, `${types[ti - 1] ?? ''}/${keys[key] ?? ''}`, { text: typed(vt, vd, k => strs[k] ?? ''), lang, density, sdk, night: (ui & 0x30) === 0x20 });
            }
          } q += cs;
        }
      } p += size;
    } return t;
  }
  static bundle(b: Bytes): Res { const t = new Res(); for (const p of subs(pb(b), 2)) { const pid = num(sub(p, 1), 1); for (const ty of subs(p, 3)) { const tid = num(sub(ty, 1), 1), tn = str(ty, 2); for (const e of subs(ty, 3)) { const id = pid * 0x1000000 + tid * 65536 + num(sub(e, 1), 1); t.names.set(id, `${tn}/${str(e, 2)}`); for (const cv of subs(e, 6)) { const c = sub(cv, 1), v = item(sub(sub(cv, 2), 4)); if (v) t.add(id, `${tn}/${str(e, 2)}`, { text: v.text, lang: str(c, 3).slice(0, 2), density: num(c, 18), sdk: num(c, 24), night: num(c, 17) === 1 }); } } } } return t; }
  static id(ref: string) { const m = /^[@?]0x([\da-f]{8})$/.exec(ref); return m ? parseInt(m[1], 16) : 0; }
  /** What a reference stands for: English or the default, following chains. */
  get(ref: string | undefined, deep = 0): string { if (!ref) return ''; const id = Res.id(ref); if (!id || deep > 8) return ref; const v = this.vals.get(id); if (!v) return ref; const day = v.filter(x => !x.night), best = day.find(x => x.lang === 'en') ?? day.find(x => !x.lang) ?? v[0]; return this.get(best.text, deep + 1); }
  all(ref: string): Val[] { return this.vals.get(Res.id(ref)) ?? []; }
  name(ref: string) { const id = Res.id(ref), n = this.names.get(id); return n ? ref[0] + n : ref; }
}

/** Manifest as its author would have written it. */
export function source(x: Xml, res: Res): string {
  const out = ['<?xml version="1.0" encoding="utf-8"?>'], say = (v: string) => esc(/^[@?]0x/.test(v) ? res.name(v) : v).replace(/&#39;/g, "'"); const walk = (e: Xml, pad: string) => { const a = Object.entries(e.attr).map(([k, v]) => `${k}="${say(v)}"`), open = a.length > 1 || a[0]?.length > 80 ? `<${e.tag}${a.map(s => `\n${pad}    ${s}`).join('')}` : `<${e.tag}${a.length ? ` ${a[0]}` : ''}`; if (!e.kids.length) { out.push(`${pad}${open} />`); return; } out.push(`${pad}${open}>`); for (const k of e.kids) typeof k === 'string' ? k.trim() && out.push(`${pad}    ${esc(k.trim())}`) : walk(k, `${pad}    `); out.push(`${pad}</${e.tag}>`); };
  for (const k of x.nodes) walk(k, ''); return out.join('\n');
}

type Get = (p: string) => Promise<Bytes | null>;
/** The app icon. Adaptive icons are put together from their layers. */
export async function icon(ref: string | undefined, res: Res, get: Get, tree: (b: Bytes) => Xml): Promise<Bitmap | undefined> {
  if (!ref) return; const files = (r: string, deep = 0): Val[] => res.all(r).flatMap(v => /^@0x/.test(v.text) && deep < 6 ? files(v.text, deep + 1) : [v]).filter(v => !v.night), cand = /^@0x/.test(ref) ? files(ref) : [{ text: ref, lang: '', density: 0, sdk: 0 }];
  const pics = cand.filter(v => /\.(png|webp|jpg)$/i.test(v.text)).sort((a, b) => (b.density > 60000 ? 0 : b.density) - (a.density > 60000 ? 0 : a.density)), xmls = cand.filter(v => /\.xml$/i.test(v.text)).sort((a, b) => b.sdk - a.sdk);
  for (const v of xmls) { const b = await get(v.text); if (!b) continue; try { const s = await svg(tree(b).nodes[0], res, get, tree); if (s) return { w: 192, h: 192, blob: { type: 'image/svg+xml', data: new TextEncoder().encode(s) } }; } catch { /* the plain pictures are next */ } }
  for (const v of pics) { const b = await get(v.text); const i = b && imageOf(b); if (i) return i; }
}
async function svg(x: Xml, res: Res, get: Get, tree: (b: Bytes) => Xml): Promise<string> {
  const W = 108, wrap = (s: string, box = `0 0 ${W} ${W}`) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="192" height="192" viewBox="${box}">${s}</svg>`;
  /** Puts the values in place of the references, and other files in place of their names. */
  const settle = async (e: Xml, deep = 0): Promise<Xml> => {
    const o = new Xml(e.tag); if (deep > 12) return o; for (const [k, v] of Object.entries(e.attr)) { if (!/^@0x/.test(v)) { o.attr[k] = /^\?0x/.test(v) ? '#ff808080' : v; continue; } const all = res.all(v).filter(z => !z.night), t = res.get(v), file = all.map(z => z.text).find(z => /\.xml$/.test(z)) ?? (/\.xml$/.test(t) ? t : ''); if (file) { const b = await get(file), n = b && tree(b).nodes[0]; if (n) { const kid = await settle(n, deep + 1); if (kid.is('gradient')) { const w = new Xml('aapt:attr', { name: k }); w.kids.push(kid); o.kids.push(w); } else if (kid.is('selector')) { const c = kid.of('item').pop(); o.attr[k] = c?.attr['android:color'] ?? '#ff808080'; } else o.kids.push(kid); continue; } } o.attr[k] = /^@0x/.test(t) ? '#ff808080' : t; }
    for (const k of e.kids) if (typeof k !== 'string') o.kids.push(await settle(k, deep + 1)); return o;
  };
  const print = (e: Xml): string => `<${e.tag}${Object.entries(e.attr).map(([k, v]) => ` ${k}="${esc(v)}"`).join('')}>${e.nodes.map(print).join('')}</${e.tag}>`; let made = 0;
  const draw = async (e: Xml | undefined, ref?: string, deep = 0): Promise<string> => {
    if (deep > 8) return ''; if (ref) { const t = res.get(ref); if (/^#/.test(t)) { const h = t.length === 9 ? t : `#ff${t.slice(1)}`; return `<rect width="${W}" height="${W}" fill="#${h.slice(3)}" fill-opacity="${parseInt(h.slice(1, 3), 16) / 255}"/>`; } const best = res.all(ref).filter(v => !v.night && /\.(png|webp|jpg)$/i.test(v.text)).sort((a, b) => (b.density % 60000) - (a.density % 60000))[0], xml = res.all(ref).find(v => /\.xml$/i.test(v.text)); if (xml) { const b = await get(xml.text); return b ? draw(tree(b).nodes[0], undefined, deep + 1) : ''; } if (best || /\.(png|webp|jpg)$/i.test(t)) { const b = await get(best?.text ?? t), i = b && imageOf(b); return i?.blob ? `<image width="${W}" height="${W}" xlink:href="data:${i.blob.type};base64,${to64(i.blob.data)}"/>` : ''; } if (/^@0x/.test(t) && t !== ref) return draw(undefined, t, deep + 1); return ''; }
    if (!e) return ''; if (e.is('bitmap')) return draw(undefined, e.attr['android:src'], deep + 1); if (e.is('inset') && e.attr['android:drawable']) { const f = (k: string) => { const v = res.get(e.attr[`android:${k}`] ?? e.attr['android:inset'] ?? '0'); return parseFloat(v) * (/%/.test(v) ? W / 100 : 1) || 0; }, l = f('insetLeft'), t = f('insetTop'), r = f('insetRight'), b = f('insetBottom'); return `<g transform="translate(${l} ${t}) scale(${(W - l - r) / W} ${(W - t - b) / W})">${await draw(undefined, e.attr['android:drawable'], deep + 1)}</g>`; }
    if (e.is('layer-list') && e.of('item').some(i => i.attr['android:drawable'])) { let s = ''; for (const i of e.of('item')) s += await draw(i.nodes[0], i.attr['android:drawable'], deep + 1); return s; }
    const q = await settle(e); if (!q.is('vector')) q.kids.unshift(new Xml('size', { 'android:width': '108', 'android:height': '108' })); const d = await drawable(new TextEncoder().encode(print(q)), { name: 'x.xml', ext: 'xml', bytes: new Uint8Array(), sibling: async () => null } as Input), id = `l${made++}-`;
    const k = Math.max(d.w, d.h) || 1, w = W * d.w / k, h = W * d.h / k; return d.svg.replace(/\b(id="|url\(#|href="#)/g, `$1${id}`).replace(/^(<svg [^>]*?)\swidth="[^"]*" height="[^"]*"/, '$1').replace('<svg ', `<svg x="${(W - w) / 2}" y="${(W - h) / 2}" width="${w}" height="${h}" `);
  };
  if (x.is('adaptive-icon')) { const part = async (n: string) => { const p = x.one(n); return p ? draw(p.nodes[0], p.attr['android:drawable']) : ''; }, s = await part('background') + await part('foreground'); return s ? wrap(s, '18 18 72 72') : ''; } const s = await draw(x); return s ? wrap(s) : '';
}

const MAY: Record<string, string> = { INTERNET: 'Use the internet', ACCESS_NETWORK_STATE: 'See network connections', ACCESS_WIFI_STATE: 'See Wi-Fi connections', CHANGE_WIFI_STATE: 'Turn Wi-Fi on and off', CHANGE_NETWORK_STATE: 'Change network settings', CAMERA: 'Use the camera', RECORD_AUDIO: 'Record sound', ACCESS_FINE_LOCATION: 'Know your exact location', ACCESS_COARSE_LOCATION: 'Know your rough location', ACCESS_BACKGROUND_LOCATION: 'Know your location all the time', READ_CONTACTS: 'Read your contacts', WRITE_CONTACTS: 'Change your contacts', GET_ACCOUNTS: 'Find accounts on the phone', READ_CALENDAR: 'Read your calendar', WRITE_CALENDAR: 'Change your calendar', READ_SMS: 'Read your messages', SEND_SMS: 'Send messages', RECEIVE_SMS: 'Receive messages', READ_PHONE_STATE: 'See phone status', CALL_PHONE: 'Make calls', READ_CALL_LOG: 'Read your call history', READ_EXTERNAL_STORAGE: 'Read your files', WRITE_EXTERNAL_STORAGE: 'Change your files', MANAGE_EXTERNAL_STORAGE: 'Manage all your files', READ_MEDIA_IMAGES: 'See your photos', READ_MEDIA_VIDEO: 'See your videos', READ_MEDIA_AUDIO: 'Hear your music', POST_NOTIFICATIONS: 'Send notifications', VIBRATE: 'Vibrate', WAKE_LOCK: 'Keep the phone awake', RECEIVE_BOOT_COMPLETED: 'Start with the phone', FOREGROUND_SERVICE: 'Keep running in the background', BLUETOOTH: 'Use Bluetooth', BLUETOOTH_ADMIN: 'Manage Bluetooth', BLUETOOTH_CONNECT: 'Connect to Bluetooth devices', BLUETOOTH_SCAN: 'Find Bluetooth devices', NFC: 'Use NFC', FLASHLIGHT: 'Use the torch', SYSTEM_ALERT_WINDOW: 'Show over other apps', REQUEST_INSTALL_PACKAGES: 'Install other apps', REQUEST_DELETE_PACKAGES: 'Remove other apps', QUERY_ALL_PACKAGES: 'See which apps are installed', SCHEDULE_EXACT_ALARM: 'Set exact alarms', USE_EXACT_ALARM: 'Set exact alarms', SET_ALARM: 'Set alarms', SET_WALLPAPER: 'Change the wallpaper', USE_BIOMETRIC: 'Use your fingerprint or face', USE_FINGERPRINT: 'Use your fingerprint', BODY_SENSORS: 'Read body sensors', ACTIVITY_RECOGNITION: 'Know when you are moving', MODIFY_AUDIO_SETTINGS: 'Change sound settings', WRITE_SETTINGS: 'Change system settings', WRITE_SECURE_SETTINGS: 'Change protected settings', REQUEST_IGNORE_BATTERY_OPTIMIZATIONS: 'Ignore battery saving', ACCESS_NOTIFICATION_POLICY: 'Change Do Not Disturb', EXPAND_STATUS_BAR: 'Open the status bar', KILL_BACKGROUND_PROCESSES: 'Close other apps', PACKAGE_USAGE_STATS: 'See how you use apps', BILLING: 'Offer purchases', AD_ID: 'Use your advertising ID', DISABLE_KEYGUARD: 'Turn off the lock screen', USE_FULL_SCREEN_INTENT: 'Show over the lock screen' };
export const may = (p: string, own = '') => { const k = p.split('.').pop()!; if (own && p.startsWith(own) || /DYNAMIC_RECEIVER_NOT_EXPORTED/.test(k)) return ''; if (/^FOREGROUND_SERVICE_/.test(k)) return MAY.FOREGROUND_SERVICE; const s = k.toLowerCase().replace(/_/g, ' '); return MAY[k] ?? s[0]?.toUpperCase() + s.slice(1); };
const SDK: Record<number, string> = { 14: '4.0', 15: '4.0.3', 16: '4.1', 17: '4.2', 18: '4.3', 19: '4.4', 20: '4.4W', 21: '5.0', 22: '5.1', 23: '6', 24: '7.0', 25: '7.1', 26: '8.0', 27: '8.1', 28: '9', 29: '10', 30: '11', 31: '12', 32: '12L', 33: '13', 34: '14', 35: '15', 36: '16' };
export const release = (n: string | number | undefined) => { const v = Number(n); return !v ? '' : SDK[v] ? `Android ${SDK[v]}` : v < 14 ? `Android ${v < 3 ? '1' : v < 11 ? '2' : '3'}` : `Android API ${v}`; };
