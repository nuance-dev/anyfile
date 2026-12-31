import { decodeText } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';

const read: Open = async (id, input) => {
  const b = input.bytes, daw = () => import('./daw.ts'), tape = () => import('./tape.ts'), patch = () => import('./patch.ts'), sound = () => import('./sound.ts'), preset = () => import('./preset.ts'), lists = () => import('./lists.ts');
  switch (id) {
    case 'als': return (await daw()).ableton(b); case 'dawproject': return (await daw()).dawproject(b); case 'ardour': return (await daw()).ardour(b); case 'lmms': return (await daw()).lmms(b); case 'hydrogen': return (await daw()).hydrogen(b); case 'tracktion': return (await daw()).tracktion(b); case 'audition': return (await daw()).audition(b);
    case 'flp': case 'fl-preset': return (await import('./flp.ts')).flp(b, id === 'fl-preset'); case 'reaper': return (await tape()).reaper(b); case 'protools': return (await tape()).proTools(b); case 'aaf': return (await tape()).aaf(b); case 'audacity': return (await tape()).aup(b); case 'audacity-3': return (await tape()).aup3(b); case 'logic': case 'garageband': return (await import('./package.ts')).project(b, id === 'logic');
    case 'maxpat': case 'amxd': return (await patch()).max(b, id === 'amxd'); case 'puredata': return (await patch()).pd(b); case 'vcv': return (await patch()).vcv(b); case 'touchosc': return (await patch()).tosc(b);
    case 'sf2': case 'sf3': return (await sound()).soundfont(b); case 'dls': return (await sound()).dls(b); case 'sfz': return (await sound()).sfz(input); case 'wavetable': return (await sound()).wavetable(b); case 'sysex': return (await import('./dx7.ts')).sysex(b);
    case 'adg': case 'adv': return (await preset()).device(b); case 'lmms-preset': return (await preset()).lmmsPreset(b); case 'fxp': case 'fxb': return (await preset()).program(b); case 'vstpreset': return (await preset()).vst3(b);
    case 'scala': return (await import('./tune.ts')).scala(b); case 'scala-keymap': return (await import('./tune.ts')).keymap(b); case 'csound': return (await import('./csound.ts')).csound(b); case 'supercollider': return { view: { kind: 'text', text: decodeText(b) } };
    case 'm3u': return (await lists()).m3u(b); case 'pls': return (await lists()).pls(b); case 'cuesheet': return (await lists()).cue(b); case 'rekordbox': return (await lists()).rekordbox(b); case 'rekordbox-analysis': return (await lists()).anlz(input); case 'rekordbox-stick': return (await lists()).pdb(b); case 'serato': return (await lists()).serato(b); case 'traktor': return (await lists()).traktor(b);
  }
  return (await lists()).xmlList(id, b);
};
// A parser's own complaint means nothing to a person: only whole sentences go through.
const open: Open = async (id, input) => { try { return await read(id, input); } catch (e) { const m = e instanceof Error ? e.message : ''; throw m.startsWith('This ') || m.startsWith('There ') || m.startsWith('Nothing ') || m.startsWith('Pro Tools ') ? e : new Error('This file is damaged or cut short.', { cause: e }); } };
export default open;
