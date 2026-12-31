import type { Bytes, Opened } from '../../core/types.ts';
import { picture } from './zipped.ts';

interface Setting { base: number; follows: string[] }
/** Settings by name, from the newer JSON form and the older one with a line for each. */
function settings(text: string): { all: Map<string, Setting>; note?: string; from?: string } {
  const all = new Map<string, Setting>(); if (/^\s*\{/.test(text)) { const j = JSON.parse(text) as { settings?: Record<string, { base_value?: number; inputs?: Record<string, unknown[]> }>; description?: string; parent_brush_name?: string }; for (const [k, v] of Object.entries(j.settings ?? {})) all.set(k, { base: Number(v?.base_value) || 0, follows: Object.entries(v?.inputs ?? {}).filter(([, p]) => Array.isArray(p) && p.length).map(([n]) => n) }); return { all, note: j.description?.trim() || undefined, from: j.parent_brush_name || undefined }; }
  for (const l of text.split(/\r?\n/)) { const m = /^(\w+)\s+(-?[\d.]+(?:e-?\d+)?)\s*(?:\|(.*))?$/.exec(l.trim()); if (m && m[1] !== 'version') all.set(m[1], { base: +m[2], follows: (m[3] ?? '').split('|').map(s => s.trim().split(/\s/)[0]).filter(Boolean) }); } return { all };
}
const WAYS: Record<string, string> = { pressure: 'pressure', speed1: 'speed', speed2: 'speed', random: 'chance', stroke: 'length of the stroke', direction: 'direction', direction_angle: 'direction', tilt_declination: 'tilt', tilt_ascension: 'tilt', attack_angle: 'tilt', custom: 'a custom input' };
/** The picture MyPaint keeps beside a brush, or its settings when that is not there. */
export function myb(text: string, name: string, preview: Bytes | null): Opened {
  const { all, note, from } = settings(text); if (!all.size) throw new Error('not a brush'); const n = (k: string) => all.get(k)?.base, pct = (v: number | undefined) => v === undefined ? undefined : `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`, r = n('radius_logarithmic'), size = r === undefined ? undefined : `${(Math.exp(r) * 2).toFixed(Math.exp(r) < 5 ? 1 : 0)} px`;
  const facts: Opened['facts'] = { Size: size, Opacity: pct(n('opaque')), Hardness: pct(n('hardness')), Smudge: n('smudge') ? pct(n('smudge')) : undefined, Eraser: n('eraser') ? pct(n('eraser')) : undefined, Note: note };
  if (preview) try { return { view: picture(preview), facts }; } catch { /* the settings, then */ }
  const say = (k: string) => { const f = [...new Set((all.get(k)?.follows ?? []).map(x => WAYS[x] ?? x.replace(/_/g, ' ')))]; return f.length ? `, follows ${f.join(' and ')}` : ''; }, KEY: Record<string, string> = { Size: 'radius_logarithmic', Opacity: 'opaque', Hardness: 'hardness', Smudge: 'smudge', Eraser: 'eraser' };
  return { view: { kind: 'cards', cards: [{ title: from?.split('/').pop()?.replace(/_/g, ' ') || name, lines: Object.entries(KEY).filter(([k]) => facts[k] !== undefined).map(([k, s]) => [k, facts[k] + say(s)] as [string, string]) }] }, facts: { Note: note } };
}
