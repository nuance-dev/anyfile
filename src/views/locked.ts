// Nothing but the place to type. A wrong password shakes its head.
import { el, type Mount } from '../core/host.ts';

const CSS = `.lk{position:absolute;inset:0;display:grid;place-items:center}
.lk input{all:unset;box-sizing:border-box;width:min(280px,100vw - 48px);height:44px;padding:0 20px;border-radius:22px;background:var(--wash);box-shadow:inset 0 0 0 1px var(--line);font:15px var(--sans);text-align:center;color:var(--ink);user-select:text;-webkit-user-select:text;transition:box-shadow .15s}
.lk input::placeholder{color:var(--faint)}.lk input:focus{box-shadow:inset 0 0 0 1px var(--accent),0 0 0 3px color-mix(in srgb,var(--accent) 22%,transparent)}
.lk .no{animation:lk-no .36s var(--ease)}@keyframes lk-no{20%{transform:translateX(-7px)}45%{transform:translateX(6px)}70%{transform:translateX(-3px)}}@media (prefers-reduced-motion:reduce){.lk .no{animation:none}}`;

const mount: Mount<'locked'> = (host, v, ctx) => {
  el('style', '', host, CSS); const i = el('input', v.wrong ? 'no' : '', el('div', 'lk', host)); i.type = 'password'; i.autocomplete = 'off'; i.placeholder = v.wrong ? 'Not that one' : 'Password'; i.setAttribute('aria-label', v.wrong ? 'Wrong password, try again' : 'Password');
  i.addEventListener('keydown', e => { if (e.key !== 'Escape') e.stopPropagation(); if (e.key === 'Enter' && i.value) ctx.unlock(i.value); }); setTimeout(() => i.focus(), 60); return {};
};
export default mount;
