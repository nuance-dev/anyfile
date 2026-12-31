// Sketch before version 43: one archived object graph in a SQLite file. The same words as today's JSON, under other class names.
import type { Bytes } from '../../core/types.ts';
import type { J } from './sketch.ts';
import { unarchive } from './plist.ts';
import { Sqlite } from './sqlite.ts';

const CLASS: Record<string, string> = { ArtboardGroup: 'artboard', SymbolMaster: 'symbolMaster', SymbolInstance: 'symbolInstance', LayerGroup: 'group', ShapeGroup: 'shapeGroup', RectangleShape: 'rectangle', OvalShape: 'oval', TriangleShape: 'triangle', StarShape: 'star', PolygonShape: 'polygon', ShapePathLayer: 'shapePath', TextLayer: 'text', BitmapLayer: 'bitmap', SliceLayer: 'slice', Page: 'page' };
const sort = (c: string) => { const n = c.replace(/^_?MS(Immutable)?/, ''); return CLASS[n] ?? n; };

/** NSAttributedString as Sketch writes it today: a string and runs. */
export function attributed(o: any): J {
  const a = o?.archivedAttributedString ?? o, s = String(typeof a?.NSString === 'object' ? a?.NSString?.['NS.string'] ?? '' : a?.NSString ?? ''), list: J[] = Array.isArray(a?.NSAttributes) ? a.NSAttributes : a?.NSAttributes ? [a.NSAttributes] : [], info: Bytes | undefined = a?.NSAttributeInfo, out: J[] = [];
  if (info instanceof Uint8Array && list.length) { let p = 0, at = 0; const num = () => { let r = 0, k = 1; for (;;) { const c = info[p++]; if (c === undefined) return r; r += (c & 127) * k; if (c < 128) return r; k *= 128; } }; while (p < info.length && at < s.length) { const n = num(), i = num(); if (!n) break; out.push({ location: at, length: n, attributes: encoded(list[i] ?? {}) }); at += n; } } else out.push({ location: 0, length: s.length, attributes: encoded(list[0] ?? {}) });
  return { string: s, attributes: out };
}
function encoded(e: J): J {
  const font = e.MSAttributedStringFontAttribute ?? e.NSFont, d = font?.NSFontDescriptorAttributes ?? font?.attributes, p = e.NSParagraphStyle ?? e.paragraphStyle, c = e.MSAttributedStringColorAttribute ?? e.NSColor;
  return { MSAttributedStringFontAttribute: { attributes: { name: d?.NSFontNameAttribute ?? d?.name ?? font?.NSName ?? 'Helvetica', size: d?.NSFontSizeAttribute ?? d?.size ?? font?.NSSize ?? 12 } }, MSAttributedStringColorAttribute: tone(c), kerning: e.NSKern ?? e.kerning ?? 0, paragraphStyle: p ? { alignment: p.NSAlignment ?? p.alignment ?? 4, minimumLineHeight: p.NSMinLineHeight ?? p.minimumLineHeight ?? 0, maximumLineHeight: p.NSMaxLineHeight ?? p.maximumLineHeight ?? 0, paragraphSpacing: p.NSParagraphSpacing ?? p.paragraphSpacing ?? 0 } : undefined, underlineStyle: e.NSUnderline ?? e.underlineStyle ?? 0, strikethroughStyle: e.NSStrikethrough ?? e.strikethroughStyle ?? 0, MSAttributedStringTextTransformAttribute: e.MSAttributedStringTextTransformAttribute ?? 0 };
}
function tone(c: any): J | undefined {
  if (!c) return; if (c.red !== undefined) return { red: c.red, green: c.green, blue: c.blue, alpha: c.alpha ?? 1 }; const nums = (b: any) => b instanceof Uint8Array ? new TextDecoder('latin1').decode(b).split(/[\s\0]+/).filter(Boolean).map(Number) : [];
  const v = nums(c.NSRGB); if (v.length >= 3) return { red: v[0], green: v[1], blue: v[2], alpha: v[3] ?? 1 }; const w = nums(c.NSWhite); if (w.length) return { red: w[0], green: w[0], blue: w[0], alpha: w[1] ?? 1 }; const k = nums(c.NSCMYK); if (k.length >= 4) return { red: (1 - k[0]) * (1 - k[3]), green: (1 - k[1]) * (1 - k[3]), blue: (1 - k[2]) * (1 - k[3]), alpha: k[4] ?? 1 };
}

/** Rewrites the graph into the shape sketch.ts reads. */
export function modern(root: any): any {
  const made = new Map<any, any>();
  const go = (o: any): any => {
    if (!o || typeof o !== 'object' || o instanceof Uint8Array) return o; const m = made.get(o); if (m !== undefined) return m; if (Array.isArray(o)) { const r: any[] = []; made.set(o, r); for (const x of o) r.push(go(x)); return r; }
    const c: string = o.$ ?? ''; if ('array_do' in o || /^MS(Immutable)?Array$/.test(c)) { const r = go(o.array_do ?? o.array ?? []); made.set(o, r); return r; } if (c === 'MSImageData') { made.set(o, o); return o; } if (/AttributedString$/.test(c)) { const r = attributed(o); made.set(o, r); return r; }
    const r: J = {}; made.set(o, r); if (c) r._class = sort(c); for (const k in o) if (k !== '$') r[k === 'hasShadow' ? 'hasShadow_' : k] = k === 'encodedAttributes' && o[k] ? encoded(o[k]) : go(o[k]);
    if (r._class === 'text' && !r.attributedString && r.storage) r.attributedString = attributed(o.storage); return r;
  }; return go(root);
}

export function readOld(b: Bytes): { document: J; version?: string } {
  const db = new Sqlite(b); let main: Bytes | undefined, version: string | undefined; for (const r of db.all('payload')) if (r.name === 'main' && r.value instanceof Uint8Array) main = r.value;
  for (const r of db.all('metadata')) if (r.name === 'appVersion' && r.value instanceof Uint8Array) version = typedString(r.value); if (!main) throw new Error('no drawing inside'); return { document: modern(unarchive(main)), version };
}
/** The one string in an old NeXT typed stream. */
export function typedString(b: Bytes): string | undefined { const s = new TextDecoder('latin1').decode(b); if (s.startsWith('bplist')) { const u = unarchive(b); return typeof u === 'string' ? u : undefined; } return s.match(/NSString[\s\S]{1,14}?\+.([\x20-\x7e]+)/)?.[1]?.replace(/\u0086.*/, ''); }
