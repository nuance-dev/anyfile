// A desktop with files on it. Each one opens in the real app, in a frame.
// The page Finder draws for a file: the app that opens it, and its ending.
export const page = ext => { const E = ext.toUpperCase(); return `<div class="doc"><svg viewBox="42 14 172 228"><defs><linearGradient id="pp" x1="60" y1="18" x2="150" y2="238" gradientUnits="userSpaceOnUse"><stop stop-color="#ececec"/><stop offset=".32" stop-color="#e2e2e2"/><stop offset=".55" stop-color="#eee"/><stop offset="1" stop-color="#f0f0f0"/></linearGradient><linearGradient id="pf" x1="154" y1="75" x2="183" y2="46" gradientUnits="userSpaceOnUse"><stop stop-color="#fff"/><stop offset=".6" stop-color="#f6f6f6"/><stop offset="1" stop-color="#e2e2e2"/></linearGradient><filter id="ps" x="-40%" y="-40%" width="180%" height="180%"><feDropShadow dx="-2" dy="3" stdDeviation="4" flood-opacity=".28"/></filter><clipPath id="pc"><path id="pb" d="M52 18H149Q153 18 156 21L207.400 72.400Q210.400 75.400 210.400 79.400V232A6 6 0 0 1 204.400 238H52A6 6 0 0 1 46 232V24A6 6 0 0 1 52 18Z"/></clipPath></defs><use href="#pb" fill="url(#pp)"/><g clip-path="url(#pc)"><path d="M153 16V69A6 6 0 0 0 159 75H213Z" fill="url(#pf)" filter="url(#ps)"/></g><image href="../icons/192.png" x="78.200" y="78" width="100" height="100"/><text x="128.200" y="220" text-anchor="middle" font-size="${E.length > 7 ? 25 : 32.500}" fill="#a9a9ab">${E}</text></svg></div>`; };
export const lights = '<div class="lights"><button aria-label="Close" style="--c:#ff5f57"></button><button aria-label="Close" tabindex="-1" style="--c:#febc2e"></button><button aria-label="Fill" style="--c:#28c840"></button></div>';
export const icon = f => { const b = document.createElement('button'), ext = f.name.split('.').pop(); b.innerHTML = page(ext); const n = document.createElement('span'); n.className = 'name'; n.textContent = f.name; b.append(n); return b; };

/** Where to get the app for this computer. A phone has none. */
const get = () => { const at = navigator.userAgent, to = 'https://github.com/nuance-dev/muestro/releases/latest/'; return matchMedia('(hover: none)').matches || /Android|CrOS/.test(at) ? null : /Mac/.test(at) ? ['Mac', to + 'download/Muestro-mac.dmg'] : /Windows/.test(at) ? ['Windows', to + 'download/Muestro-windows.exe'] : /Linux/.test(at) ? ['Linux', to + (/aarch64|armv/.test(at) ? '' : 'download/Muestro-linux.AppImage')] : null; };

/** first: the file that is open from the start, where there is room for it. */
export async function desk(first) {
  const files = await (await fetch('files.json')).json(), list = document.getElementById('files'), app = document.getElementById('app'), calm = matchMedia('(prefers-reduced-motion: reduce)').matches, small = matchMedia('(max-width: 760px)'), touch = matchMedia('(hover: none)');
  let open = [], turn = 0, top = 10;
  const pick = b => { list.querySelectorAll('.on').forEach(x => x.classList.remove('on')); b?.classList.add('on'); };
  const front = w => { open = open.filter(x => x !== w); if (w) { open.push(w); w.style.zIndex = ++top; } open.forEach(x => { x.classList.toggle('front', x === w); x.classList.toggle('back', x !== w); }); app.textContent = w ? 'Muestro' : 'Finder'; };
  const close = w => { open = open.filter(x => x !== w); w.remove(); front(open.at(-1)); };
  const show = f => {
    const same = open.find(w => w.dataset.name === f.name); if (same) return front(same);
    const w = document.createElement('section'); w.className = 'win'; w.dataset.name = w.ariaLabel = f.name; const free = small.matches ? innerWidth - 16 : innerWidth - 410, room = innerHeight - 70, k = Math.min(1, free / f.w, room / f.h), W = Math.round(f.w * k), H = small.matches ? Math.round(Math.min(room, Math.max(f.h * k, W))) : Math.round(f.h * k), d = small.matches ? 0 : turn++ % 5 * 22 - 44;
    Object.assign(w.style, { width: W + 'px', height: H + 'px', left: Math.max(8, (small.matches ? innerWidth : innerWidth - 390) / 2 - W / 2 + d) + 'px', top: Math.max(38, (innerHeight + 24) / 2 - H / 2 + d) + 'px' });
    const at = new URL('files/' + encodeURIComponent(f.name), location.href).pathname; w.innerHTML = `<iframe title="" src="../?open=${encodeURIComponent(at)}"></iframe><div class="grip"></div>${lights}`; document.body.append(w);
    const [x, y, z] = w.querySelectorAll('.lights button'); x.onclick = y.onclick = () => close(w); z.onclick = () => Object.assign(w.style, { left: '8px', top: '38px', width: innerWidth - 16 + 'px', height: innerHeight - 46 + 'px' });
    const g = w.querySelector('.grip'); g.onpointerdown = e => { front(w); g.setPointerCapture(e.pointerId); const l = w.offsetLeft - e.clientX, t = w.offsetTop - e.clientY; g.onpointermove = m => { w.style.left = m.clientX + l + 'px'; w.style.top = Math.max(30, m.clientY + t) + 'px'; }; g.onpointerup = () => { g.onpointermove = null; }; };
    w.addEventListener('pointerdown', () => front(w), true); if (!calm) w.animate([{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
    front(w); while (open.length > 4) close(open[0]);
  };
  for (const f of files) { const b = icon(f), li = document.createElement('li'); li.append(b); list.append(li); b.onclick = e => { if (e.detail < 2) { pick(b); show(f); } }; b.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); pick(b); show(f); } }; }
  const own = get(), a = document.getElementById('get'); if (own) { a.textContent = `Get Muestro for ${own[0]}`; a.href = own[1]; a.hidden = false; }
  const f = files.find(x => x.name === first); if (f && !small.matches) { pick(list.children[files.indexOf(f)].firstChild); show(f); }
  document.body.addEventListener('pointerdown', e => { if (e.target === document.body) { pick(); front(); } });
  addEventListener('keydown', e => { if (e.key === 'Escape' && open.length) close(open.at(-1)); });
  const clock = document.getElementById('clock'), tick = () => { clock.textContent = new Date().toLocaleString('en', { weekday: 'short', ...(small.matches ? {} : { month: 'short', day: 'numeric' }), hour: 'numeric', minute: '2-digit' }).replace(/,/g, ''); }; tick(); setInterval(tick, 10000);
}
