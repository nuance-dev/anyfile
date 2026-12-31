// view?url=https://…: fetches one public file straight from where it lies, without cookies and without saying where the visitor came from, and opens it here.
// Only these places, because they let any page read their public files and nobody can rent one to watch who comes by. The page's own rules (scripts/view.mjs) name the same ones.
const FROM = /^(raw\.githubusercontent\.com|media\.githubusercontent\.com|huggingface\.co|upload\.wikimedia\.org|files\.rcsb\.org|zenodo\.org)$/, MOST = 400e6;
const say = t => { const p = document.createElement('p'); p.setAttribute('role', 'alert'); p.textContent = t; p.className = 'link-says'; document.body.append(p); };
/** The address of a page about a file, turned into that of the file. */
export const place = s => {
  const u = new URL(s), p = u.pathname.split('/'); u.hash = '';
  if (u.hostname === 'github.com' && /^(blob|raw)$/.test(p[3])) return new URL(`https://raw.githubusercontent.com/${p[1]}/${p[2]}/${p.slice(4).join('/')}`);
  if (u.hostname === 'huggingface.co') u.pathname = u.pathname.replace('/blob/', '/resolve/'); if (u.hostname === 'zenodo.org') u.pathname = u.pathname.replace(/^\/records?\/(\d+)\/files\/([^/]+)$/, '/api/records/$1/files/$2/content'); return u;
};
const get = async u => {
  if (u.protocol !== 'https:' || u.port || u.username || !FROM.test(u.hostname)) throw new Error('elsewhere');
  const r = await fetch(u, { credentials: 'omit', referrerPolicy: 'no-referrer' }); if (!r.ok) throw new Error(r.status === 404 ? 'gone' : 'closed'); if (+r.headers.get('content-length') > MOST) throw new Error('big');
  const parts = [], from = r.body.getReader(); let n = 0; for (;;) { const { done, value } = await from.read(); if (done) break; if ((n += value.length) > MOST) { void from.cancel(); throw new Error('big'); } parts.push(value); }
  const b = new Uint8Array(await new Blob(parts).arrayBuffer());
  return u.hostname === 'raw.githubusercontent.com' && b.length < 300 && new TextDecoder().decode(b).startsWith('version https://git-lfs') ? get(new URL('https://media.githubusercontent.com/media' + u.pathname)) : b;
};
const WHY = { elsewhere: 'Links work for files on GitHub, Hugging Face, Wikimedia, Zenodo and the Protein Data Bank. Download this one and drop it here.', gone: 'There is no file at this address.', big: 'This file is too big to open from a link. Download it and drop it here.' };
const q = new URLSearchParams(location.search).get('url');
if (!q) location.replace('./'); else try {
  const u = place(q), name = decodeURIComponent((u.pathname.endsWith('/content') ? u.pathname.slice(0, -8) : u.pathname).split('/').pop()), near = async n => { try { const v = new URL(n.split('/').map(encodeURIComponent).join('/'), u); return v.origin === u.origin ? await get(v) : null; } catch { return null; } };
  const bytes = get(u); bytes.catch(e => say(WHY[e.message] ?? 'This file could not be fetched. Download it and drop it here.')); window.muestro.open(bytes.then(bytes => ({ name, bytes, sibling: near })), name);
} catch { say('This is not the address of a file.'); }
