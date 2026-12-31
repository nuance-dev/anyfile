import { esc } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';
import { Deck } from './deck.ts';

const SHAPE: [number, string][] = [[16 / 9, 'Widescreen 16:9'], [16 / 10, 'Widescreen 16:10'], [4 / 3, 'Standard 4:3']];
const plain = (e: unknown, otherwise: string) => { const m = (e as Error)?.message ?? ''; return new Error(/^[A-Z].*\.$/.test(m) ? m : otherwise); };
const open: Open = async (_id, { bytes }) => {
  let d: Deck; try { d = new Deck(bytes); await d.start(); } catch (e) { throw plain(e, 'This presentation is damaged.'); }
  const [w, h] = d.size, n = d.parts.length; for (let i = 0; ; i++) try { await d.page(i); break; } catch { if (i >= Math.min(n, 5) - 1) throw new Error('The slides in this presentation are damaged.'); }   // one bad slide is not a bad deck
  const notes = await d.notes().catch(() => [] as Awaited<ReturnType<Deck['notes']>>), html = notes.map(([i, t, p]) => `<h3>${i}${t ? `. ${esc(t)}` : ''}</h3>${p.map(s => s.trim() ? `<p>${esc(s).replace(/\n/g, '<br>')}</p>` : '').join('')}`).join('');
  return { view: { kind: 'pages', count: n, size: [w, h] }, page: async i => { try { return await d.page(i); } catch (e) { throw plain(e, 'This slide is damaged.'); } }, facts: { [d.layouts ? 'Layouts' : 'Slides']: n, Shape: SHAPE.find(([r]) => Math.abs(w / h - r) < .01)?.[1], Notes: notes.length ? `on ${notes.length} ${notes.length === 1 ? 'slide' : 'slides'}` : undefined }, ...(html ? { also: [{ name: 'Notes', view: { kind: 'doc' as const, html } }] } : {}) };
};
export default open;
