// Newer versions of the desktop app. It looks only when it is asked to; an old copy says that it is old, which takes a calendar and no network.
import { invoke } from '@tauri-apps/api/core';
import { tell } from './reach.ts';

type About = [version: string, built: number, from: 'store' | 'own' | 'page'];
const LATER = 'later', DAY = 864e5, OLD = 45;
const about = invoke<About>('about');
/** From a store: the store does all this. */
export const mine = about.then(a => a[2] !== 'store', () => false);
let busy = false;

export async function look() {
  if (busy) return; busy = true;
  try {
    const [version, , from] = await about; tell('Looking for a newer version', () => {}); const next = await invoke<string | null>('look');
    if (!next) tell(`${version} is the newest version.`);
    else if (from === 'own') tell(`Muestro ${next} is here. Press to update.`, () => void renew()); else tell(`Muestro ${next} is here. Press to get it.`, page);
  } catch { tell('Could not look for a newer version. Is this computer online?'); } finally { busy = false; }
}
const page = () => void invoke('page');
async function renew() {
  if (busy) return; busy = true; let on = true; const line = tell('Updating', () => {});
  void (async () => { while (on) { const n = await invoke<number>('arrived').catch(() => 0); if (on && n) line.textContent = n < 100 ? `Updating, ${n}%` : 'Updating, almost there'; await new Promise(r => setTimeout(r, 250)); } })();
  try { await invoke('renew'); on = false; tell('Updated. Press to restart.', async () => { if (!await invoke<boolean>('again')) tell('Save your changes first, then restart.'); }); }
  catch (e) { on = false; if (e === 'unsaved') tell('Save your changes first, then update.'); else if (e !== 'busy') tell('That did not work. Press to get it by hand.', page); }
  finally { on = false; busy = false; }
}

/** After a month and a half, and then once a month at most: a word that there may be something newer. */
export async function old() {
  const [, built, from] = await about; if (from === 'store' || !built) return; const today = Math.floor(Date.now() / DAY), age = today - built; if (age < OLD || today < Number(localStorage.getItem(LATER) ?? 0)) return;
  localStorage.setItem(LATER, String(today + 30)); const months = Math.max(2, Math.round(age / 30)); tell(`This Muestro is ${months} months old. Press to look for a newer one.`, () => void look(), 9000);
}
