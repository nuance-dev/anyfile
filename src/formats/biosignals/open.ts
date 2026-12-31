import type { Input, Open, Opened } from '../../core/types.ts';
import { WRONG } from './util.ts';
const HEART = ['edf', 'bdf-biosemi', 'gdf-signal', 'wfdb', 'wfdb-signal', 'wfdb-beats', 'scp-ecg', 'aecg', 'muse-ecg', 'ishne', 'polar-hrm'], CELLS = ['abf', 'atf', 'heka', 'winwcp', 'winedr', 'spike2'], UNITS = ['mcs-raw', 'neuroexplorer', 'open-ephys', 'open-ephys-spikes', 'neuralynx', 'neuralynx-spikes', 'plexon', 'intan-rhd', 'intan-rhs', 'blackrock', 'blackrock-spikes'];
async function read(id: string, f: Input): Promise<Opened> {
  const b = f.bytes;
  if (HEART.includes(id)) { const h = await import('./heart.ts'); switch (id) { case 'edf': case 'bdf-biosemi': return h.edf(b); case 'gdf-signal': return h.gdf(b); case 'scp-ecg': return h.scp(b); case 'aecg': return h.aecg(b); case 'muse-ecg': return h.muse(b); case 'ishne': return h.ishne(b); case 'polar-hrm': return h.polar(b); default: return h.wfdb(id, f); } }
  if (CELLS.includes(id)) { const c = await import('./cells.ts'); switch (id) { case 'abf': return c.abf(b); case 'atf': return c.atf(b); case 'heka': return c.heka(b); case 'winwcp': return c.wcp(b); case 'winedr': return c.edr(b); default: return c.smr(b); } }
  if (UNITS.includes(id)) { const u = await import('./units.ts'); switch (id) { case 'mcs-raw': return u.mcs(b); case 'neuroexplorer': return u.nex(b); case 'open-ephys': return u.continuous(b); case 'open-ephys-spikes': return u.oeSpikes(b); case 'neuralynx': return u.ncs(b); case 'neuralynx-spikes': return u.nse(b, f.ext); case 'plexon': return u.plx(b); case 'intan-rhd': return u.intan(b, false); case 'intan-rhs': return u.intan(b, true); case 'blackrock': return u.nsx(b); default: return u.nev(b); } }
  const n = await import('./brain.ts'); switch (id) { case 'eeglab': return n.eeglab(f); case 'neuroscan-cnt': return n.cnt(b); case 'fif': return n.fif(b); case 'egi-raw': return n.egi(b); case 'micromed': return n.micromed(b); case 'xdf': return n.xdf(b); case 'snirf': return n.snirf(b); case 'biopac': return n.biopac(b); default: return n.brainvision(id, f); }
}
/** Our own sentences pass; whatever the machine says about offsets does not reach people. */
const open: Open = async (id, f) => { try { return await read(id, f); } catch (e) { if (e instanceof Error && e.constructor === Error && /^[A-Z].*\.$/.test(e.message)) throw e; throw new Error(WRONG, { cause: e }); } };
export default open;
