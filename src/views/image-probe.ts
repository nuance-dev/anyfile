// The value under the pointer, only while Alt is held.
import { el } from '../core/host.ts';
export interface Reading { text: string; swatch?: string }
export function probe(host: HTMLElement, read: (x: number, y: number) => Reading | null) {
  const tip = el('div', '', host), dot = el('i', '', tip), label = el('span', '', tip); let x = -1, y = -1, alt = false;
  tip.style.cssText = 'position:absolute;z-index:3;left:0;top:0;display:none;align-items:center;gap:7px;height:28px;padding:0 11px 0 9px;border-radius:14px;background:var(--glass);-webkit-backdrop-filter:blur(24px) saturate(1.6);backdrop-filter:blur(24px) saturate(1.6);box-shadow:0 0 0 .5px var(--glass-edge),var(--shadow);font:12px/1 var(--mono);color:var(--ink);white-space:nowrap;pointer-events:none';
  dot.style.cssText = 'width:12px;height:12px;border-radius:50%;box-shadow:inset 0 0 0 .5px rgb(128 128 128/.6)';
  const show = () => {
    const r = alt && x >= 0 ? read(x, y) : null; tip.style.display = r ? 'flex' : 'none'; host.style.cursor = r ? 'crosshair' : ''; if (!r) return;
    label.textContent = r.text; dot.style.display = r.swatch ? '' : 'none'; dot.style.background = r.swatch ?? '';
    const b = host.getBoundingClientRect(), w = tip.offsetWidth; tip.style.transform = `translate(${Math.round(x + 18 + w > b.width ? Math.max(4, x - w - 14) : x + 18)}px,${Math.round(y + 50 > b.height ? y - 42 : y + 18)}px)`;
  };
  const move = (e: PointerEvent) => { const b = host.getBoundingClientRect(); x = e.clientX - b.left; y = e.clientY - b.top; if (alt || e.altKey) { alt = e.altKey; show(); } }, leave = () => { x = -1; show(); };
  const key = (e: KeyboardEvent) => { if (e.key !== 'Alt') return; alt = e.type === 'keydown'; if (x >= 0) e.preventDefault(); show(); }, blur = () => { alt = false; show(); };   // without preventDefault, Alt moves focus to the menu bar on Windows
  host.addEventListener('pointermove', move); host.addEventListener('pointerleave', leave); addEventListener('keydown', key); addEventListener('keyup', key); addEventListener('blur', blur);
  return { again: () => { if (alt) show(); }, dispose() { removeEventListener('keydown', key); removeEventListener('keyup', key); removeEventListener('blur', blur); } };
}
