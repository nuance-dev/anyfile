// Projects that are XML, bare, squeezed or in a ZIP.
import { decodeText, inflate, Xml, Zip } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { arrange, draw, finite as num, hex, listen, looped, plural, tint, type Clip, type Note, type Song, type Track } from './song.ts';

const MAX = 400e6;
export async function xmlOf(b: Bytes): Promise<Xml> {
  let u: Bytes = b; if (b[0] === 0x1f && b[1] === 0x8b) u = await inflate(b, 'gzip', MAX); const s = decodeText(u); if (!/^\s*(\ufeff)?\s*</.test(s)) throw new Error('not XML'); return Xml.parse(s);
}
const val = (x: Xml | undefined, tag: string) => x?.one(tag)?.attr.Value;
const need = (x: Xml | undefined, what: string) => { if (!x) throw new Error(`This is not ${what}.`); return x; };
const go = (x: Xml | undefined, ...path: string[]) => { for (const p of path) x = x?.one(p); return x; };

/* Live */
const LIVE = 'ff94a6 ffa529 cc9927 f7f47c bffb00 1aff2f 25ffa8 5cffe8 8bc5ff 5480e4 92a7ff d86ce4 e553a0 ffffff ff3636 f66c03 99724b fff034 87ff67 3dc300 00bfaf 19e9ff 10a4ee 007dc0 886ce4 b677c6 ff39d4 d0d0d0 e2675a ffa374 d3ad71 edffae d2e498 bad074 9bc48d d4fde1 cdf1f8 b9c1e3 cdbbe4 ae98e5 e5dce1 a9a9a9 c6928b b78256 99836a bfba69 a6be00 7db04d 88c2ba 9bb3c4 85a5c2 8393cc a595b5 bf9fbe bc7196 7b7b7b af3333 a95131 724f41 dbc300 85961f 539f31 0a9c8e 236384 1a2f96 2f52a2 624bad a34bad cc2e6e 3c3c3c'.split(' ');
// Only sets since Live 11 number the colours this way; the older palettes are not known here, so those keep ours.
const live = (x: Xml) => { const v = val(x, 'Color'); return v === undefined ? undefined : tint(LIVE[+v]); };
const liveName = (x: Xml) => { const n = x.one('Name'); return n?.attr.Value ?? (val(n, 'UserName') || val(n, 'EffectiveName') || ''); };
function liveClip(c: Xml): Clip {
  const t = num(val(c, 'CurrentStart') ?? c.attr.Time), d = Math.max(0, num(val(c, 'CurrentEnd')) - t), l = c.one('Loop'), a = num(val(l, 'LoopStart')), b = num(val(l, 'LoopEnd')), rel = num(val(l, 'StartRelative')), notes: Note[] = [];
  for (const k of go(c, 'Notes', 'KeyTracks')?.of('KeyTrack') ?? []) { const n = num(val(k, 'MidiKey'), 60); for (const e of k.one('Notes')?.of('MidiNoteEvent') ?? []) if (e.attr.IsEnabled !== 'false') notes.push({ t: num(e.attr.Time), d: num(e.attr.Duration), n, v: num(e.attr.Velocity, 100) / 127 }); }
  return { t, d, name: liveName(c), color: live(c), off: val(c, 'Disabled') === 'true', notes: c.tag === 'MidiClip' ? looped(notes, d, a + rel, val(l, 'LoopOn') === 'true' ? [a, b] : undefined) : undefined };
}
export async function ableton(b: Bytes): Promise<Opened> {
  const x = await xmlOf(b), root = need(x.one('Ableton'), 'a Live set'), set = need(root.one('LiveSet'), 'a Live set'), tracks: Track[] = [], depth = new Map<string, number>(), scenes: { name: string }[] = (set.one('Scenes')?.of('Scene') ?? set.one('SceneNames')?.of('Scene') ?? []).map(s => ({ name: s.attr.Value ?? liveName(s) })), slots: (Clip | null)[][] = [];
  for (const t of set.one('Tracks')?.nodes ?? []) {
    const group = t.tag === 'GroupTrack', up = val(t, 'TrackGroupId'), dep = up && depth.has(up) ? depth.get(up)! + 1 : 0; if (group) depth.set(t.attr.Id, dep); if (!/Track$/.test(t.tag)) continue;
    const seq = go(t, 'DeviceChain', 'MainSequencer'), ev = go(seq, t.tag === 'MidiTrack' ? 'ClipTimeable' : 'Sample', 'ArrangerAutomation', 'Events'), on = go(t, 'DeviceChain', 'Mixer', 'Speaker'), clips = (ev?.nodes ?? []).filter(c => /^(Midi|Audio)Clip$/.test(c.tag)).map(liveClip);
    tracks.push({ name: liveName(t) || (group ? 'Group' : 'Track'), color: live(t), depth: dep, group, off: val(on, 'Manual') === 'false', drum: !!go(t, 'DeviceChain', 'DeviceChain', 'Devices', 'DrumGroupDevice'), clips });
    slots.push((go(seq, 'ClipSlotList')?.of('ClipSlot') ?? []).map(s => { const c = go(s, 'ClipSlot', 'Value')?.nodes[0]; if (!c) return null; const k = liveClip(c), l = c.one('Loop'); if (!k.d) k.d = num(val(l, 'LoopEnd')) - num(val(l, 'LoopStart')); return k; }));
  }
  const main = set.one('MainTrack') ?? set.one('MasterTrack'), tempo = (go(main, 'DeviceChain') ?? go(main, 'MasterChain'))?.find('Tempo') ?? main?.find('Tempo'), target = tempo?.one('AutomationTarget')?.attr.Id, env = main?.all('AutomationEnvelope').find(e => target && go(e, 'EnvelopeTarget', 'PointeeId')?.attr.Value === target), events = (env ?? tempo)?.all('FloatEvent') ?? [];
  const sig = set.find('RemoteableTimeSignature'), marks = (set.one('Locators')?.all('Locator') ?? []).map(l => ({ t: num(val(l, 'Time')), name: liveName(l) }));
  const first = num(val(tempo, 'Manual') ?? events[0]?.attr.Value, 120), changes = events.map(e => [num(e.attr.Time), num(e.attr.Value)] as [number, number]).sort((p, q) => p[0] - q[0]).slice(0, 20000), start = changes.length ? changes[0][1] : first;
  const song: Song = { tracks, unit: 'beats', bar: sig ? num(val(sig, 'Numerator'), 4) * 4 / num(val(sig, 'Denominator'), 4) : 4, tempo: start, tempi: changes.filter(c => c[0] > 0), marks };
  const facts = { 'Made with': root.attr.Creator, Tempo: `${Math.round(start * 100) / 100} BPM` }, placed = tracks.some(t => t.clips.length), session = slots.some(s => s.some(Boolean)); if (!session) return arrange(song, facts);
  // Clips waiting in the session, one column for each track as Live has them.
  const used = tracks.map((_, i) => i).filter(i => slots[i].some(Boolean) || tracks[i].group), rows = Math.max(...slots.map(s => s.findLastIndex(Boolean) + 1)), grid = sessionBoard(used.map(i => ({ ...tracks[i], slots: slots[i] })), scenes.map(s => s.name), rows);
  const loose: Song = { ...song, marks: [], tempi: [], tracks: tracks.map((t, i) => { let at = 0; const starts: number[] = []; for (let r = 0; r < rows; r++) { starts.push(at); at += Math.max(0, ...slots.map(s => s[r]?.d ?? 0)); } return { ...t, clips: slots[i].flatMap((c, r) => c ? [{ ...c, t: starts[r] }] : []) }; }) };
  if (!placed) { const l = listen(loose); return { view: { kind: 'boards', boards: [{ x: 0, y: 0, ...grid }], background: '#fff' }, facts: { ...facts, Tracks: tracks.filter(t => !t.group).length, Clips: slots.reduce((a, s) => a + s.filter(Boolean).length, 0) }, also: l ? [{ name: 'Listen', view: l }] : [] }; }
  return arrange(song, facts, [{ name: 'Session', view: { kind: 'boards', boards: [{ x: 0, y: 0, ...grid }], background: '#fff' } }]);
}
function sessionBoard(cols: (Track & { slots: (Clip | null)[] })[], scenes: string[], rows: number) {
  // Turned on its side, a scene is a bar long and every clip fills it, so one drawing serves both.
  const many = cols.slice(0, 200), W = 148, H = 34, names = scenes.some(Boolean), w = many.length * W + (names ? 130 : 0) + 24, h = 52 + rows * H + 12, o = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" font-family="system-ui,-apple-system,Segoe UI,sans-serif"><rect width="${w}" height="${h}" fill="#fff"/>`];
  many.forEach((t, i) => { const x = 12 + i * W, c = tint(t.color) ?? '#9aa3b0', e = escName(t.name); o.push(`<svg x="${x + 2}" y="12" width="${W - 4}" height="32"><rect width="${W - 4}" height="32" rx="5" fill="${c}" opacity=".9"/><text x="9" y="21" font-size="12.5" font-weight="600" fill="${ink(c)}">${e}</text></svg>`);
    for (let r = 0; r < rows; r++) { const k = t.slots[r], y = 50 + r * H, d = tint(k?.color) ?? c; o.push(k ? `<svg x="${x + 2}" y="${y}" width="${W - 4}" height="${H - 4}"><rect width="${W - 4}" height="${H - 4}" rx="4" fill="${d}" opacity=".42"/><path d="M8 ${H / 2 - 7}l8 5-8 5z" fill="#2b2f36" opacity=".7"/><text x="22" y="${H / 2 + 2}" font-size="11.5" fill="#24272c">${escName(k.name ?? '')}</text></svg>` : `<rect x="${x + 2.5}" y="${y + .5}" width="${W - 5}" height="${H - 5}" rx="4" fill="none" stroke="#eceef1"/>`); } });
  if (names) for (let r = 0; r < rows; r++) o.push(`<svg x="${12 + many.length * W + 8}" y="${50 + r * H}" width="120" height="${H}"><text y="${H / 2 + 2}" font-size="11.5" fill="#7b818b">${escName(scenes[r] ?? '')}</text></svg>`);
  return { w, h, svg: o.join('') + '</svg>' };
}
const escName = (s: string) => s.slice(0, 80).replace(/[&<>]/g, c => c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;');
const ink = (c: string) => { const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)); return r * .3 + g * .59 + b * .11 > 140 ? '#1c1e22' : '#fff'; };

/* DAWproject */
export async function dawproject(b: Bytes): Promise<Opened> {
  const z = new Zip(b), x = Xml.parse(await z.text('project.xml')), p = need(x.one('Project'), 'a DAWproject'), tracks: Track[] = [], by = new Map<string, Track>(), sig = p.find('TimeSignature'), tempo = num(p.find('Tempo')?.attr.value, 120), arr = p.one('Arrangement'), top = arr?.one('Lanes'), unit = top?.attr.timeUnit === 'seconds' ? 'seconds' as const : 'beats' as const;
  const walk = (e: Xml, depth: number) => { for (const t of e.of('Track')) { const kids = t.of('Track').length > 0, tr: Track = { name: t.attr.name || 'Track', color: t.attr.color, depth, group: kids || /tracks/.test(t.attr.contentType ?? ''), clips: [] }; if (t.one('Channel')?.attr.role !== 'master') tracks.push(tr); by.set(t.attr.id, tr); walk(t, depth + 1); } }; walk(need(p.one('Structure'), 'a DAWproject'), 0);
  const k = 60 / tempo, scale = (from: string | undefined) => !from || from === unit ? 1 : unit === 'beats' ? 1 / k : k;
  const notes = (e: Xml | undefined, s: number, out: Note[] = [], at = 0): Note[] => { for (const n of e?.nodes ?? []) { if (n.is('Note')) out.push({ t: at + num(n.attr.time) * s, d: num(n.attr.duration) * s, n: num(n.attr.key, 60), v: num(n.attr.vel, .8) }); else if (n.is('Notes') || n.is('Lanes')) notes(n, n.attr.timeUnit ? scale(n.attr.timeUnit) : s, out, at); else if (n.is('Clips')) for (const c of n.of('Clip')) notes(c, s, out, at + (num(c.attr.time) - num(c.attr.playStart)) * s); } return out; };
  const lanes = (e: Xml, track: Track | undefined, s: number) => { for (const n of e.nodes) { const t = by.get(n.attr.track) ?? track, u = n.attr.timeUnit ? scale(n.attr.timeUnit) : s; if (n.is('Lanes')) lanes(n, t, u); else if (n.is('Clips') && t) for (const c of n.of('Clip')) { const cu = c.attr.contentTimeUnit ? scale(c.attr.contentTimeUnit) : u, d = num(c.attr.duration) * u, ns = notes(c, cu); t.clips.push({ t: num(c.attr.time) * u, d, name: c.attr.name, color: c.attr.color, off: c.attr.enable === 'false', notes: ns.length ? looped(ns, d, num(c.attr.playStart) * cu, c.attr.loopEnd ? [num(c.attr.loopStart) * cu, num(c.attr.loopEnd) * cu] : undefined) : undefined }); } else if (n.is('Notes') && t) { const ns = notes(n, u), end = Math.max(0, ...ns.slice(0, 50000).map(q => q.t + q.d)); if (end) t.clips.push({ t: 0, d: end, notes: ns }); } } }; if (top) lanes(top, undefined, 1);
  const meta = z.has('metadata.xml') ? Xml.parse(await z.text('metadata.xml')) : undefined, say = (t: string) => meta?.find(t)?.text.trim() || undefined, app = p.one('Application')?.attr;
  return arrange({ tracks, unit, tempo, bar: sig ? num(sig.attr.numerator, 4) * 4 / num(sig.attr.denominator, 4) : 4, marks: (arr?.all('Marker') ?? []).map(m => ({ t: num(m.attr.time), name: m.attr.name ?? '', color: m.attr.color })) }, { Title: say('Title'), Artist: say('Artist'), 'Made with': app ? `${app.name ?? ''} ${app.version ?? ''}`.trim() : undefined });
}

/* Ardour */
export async function ardour(b: Bytes): Promise<Opened> {
  const s = need((await xmlOf(b)).one('Session'), 'an Ardour session'), rate = num(s.attr['sample-rate'], 48000) || 48000, map = s.one('TempoMap'), tempo = num(map?.find('Tempo')?.attr.npm ?? map?.find('Tempo')?.attr['beats-per-minute'] ?? map?.find('Tempo')?.attr['note-types-per-minute'], 120) || 120;
  // Version 7 writes "a" and a very fine clock, or "b" and ticks; before that, plain samples.
  const sec = (v: string | undefined) => { const m = /^([ab]?)(-?\d+)/.exec(v ?? ''); return !m ? 0 : m[1] === 'a' ? +m[2] / 508032000 : m[1] === 'b' ? +m[2] / 1920 * 60 / tempo : +m[2] / rate; };
  const lists = new Map<string, Xml>(); for (const p of s.one('Playlists')?.of('Playlist') ?? []) { lists.set(p.attr.id, p); lists.set(p.attr.name, p); }
  const routes = (s.one('Routes')?.of('Route') ?? []).map((r, i) => { const inf = r.one('PresentationInfo')?.attr ?? {}, ds = r.one('Diskstream')?.attr, pl = lists.get(r.attr['midi-playlist'] ?? '') ?? lists.get(r.attr['audio-playlist'] ?? '') ?? lists.get(ds?.playlist ?? ''), col = num(inf.color); return { o: num(inf.order, i), hide: /MasterOut|MonitorOut|Hidden/.test(inf.flags ?? r.attr.flags ?? ''), t: { name: r.attr.name, color: col ? hex(col / 256 >>> 0) : undefined, clips: (pl?.of('Region') ?? []).map((q): Clip => ({ t: sec(q.attr.position), d: sec(q.attr.length), name: q.attr.name, off: q.attr.muted === '1' || q.attr.muted === 'yes' })) } as Track }; }).filter(r => !r.hide).sort((p, q) => p.o - q.o);
  const marks = (s.one('Locations')?.of('Location') ?? []).filter(l => /IsMark/.test(l.attr.flags ?? '')).map(l => ({ t: sec(l.attr.start), name: l.attr.name ?? '' }));
  return arrange({ tracks: routes.map(r => r.t), unit: 'seconds', marks, tempo: map ? tempo : undefined }, { Title: s.attr.name, 'Sample rate': `${rate / 1000} kHz` });
}

/* LMMS */
const DRUMS: [RegExp, number][] = [[/kick|bass ?drum|\bbd\b|\bkk/i, 36], [/snare|\bsn/i, 38], [/clap/i, 39], [/rim|stick/i, 37], [/open|\boh/i, 46], [/hat|\bhh|hihat/i, 42], [/crash/i, 49], [/ride/i, 51], [/cym|splash/i, 49], [/tom/i, 45], [/shak|marac|cabasa/i, 70], [/tamb/i, 54], [/cow/i, 56], [/conga|bongo/i, 62], [/perc|clave|block/i, 75]];
export const drumOf = (s: string) => DRUMS.find(d => d[0].test(s))?.[1];
export async function lmms(b: Bytes): Promise<Opened> {
  let u = b; if (b[0] !== 60 && b[4] === 0x78) u = await inflate(b.subarray(4), 'deflate', MAX); const x = await xmlOf(u), p = need(x.one('lmms-project') ?? x.one('multimedia-project') ?? x.one('multimediaproject'), 'an LMMS project'), head = p.one('head')?.attr ?? {}, song = p.one('song'), box = need(song?.one('trackcontainer'), 'an LMMS project'), T = 48;
  const notesOf = (c: Xml, drum?: number): Note[] => c.of('note').map(n => { const len = num(n.attr.len); return { t: num(n.attr.pos) / T, d: len > 0 ? len / T : .25, n: drum ?? num(n.attr.key, 57) + 12, v: Math.min(1, num(n.attr.vol, 100) / 128) }; });
  const isClip = (t: string) => /^(pattern|midiclip|bbtco|patternclip|sampletco|sampleclip|automationpattern|automationclip)$/.test(t), beats = box.all('trackcontainer').filter(c => /^(bbtrackcontainer|patternstore)$/.test(c.attr.type ?? ''))[0]?.of('track') ?? []; let bb = 0;
  const tracks = box.of('track').filter(t => t.attr.type !== '6').map((t): Track => {
    const beat = t.attr.type === '1', index = beat ? bb++ : 0, name = t.attr.name || 'Track', drum = beat ? undefined : drumOf(name), clips: Clip[] = [];
    const mine = beat ? beats.flatMap(q => { const c = q.nodes.filter(k => isClip(k.tag))[index]; return c && q.attr.muted !== '1' ? [{ n: notesOf(c, drumOf(q.attr.name ?? '')), d: num(c.attr.len) / T }] : []; }) : [], round = Math.max(4, ...mine.map(m => Math.max(m.d, Math.ceil(m.n.reduce((a, n) => Math.max(a, n.t + .01), 0) / 4) * 4)));
    for (const c of t.nodes) { if (!isClip(c.tag)) continue; const own = beat ? mine.flatMap(m => m.n) : notesOf(c), end = Math.ceil(own.reduce((a, n) => Math.max(a, n.t + n.d), 0) / 4 - 1e-6) * 4, d = num(c.attr.len) / T || end || 4, auto = /^automation/.test(c.tag); clips.push({ t: num(c.attr.pos) / T, d, name: c.attr.name || (beat ? name : c.attr.src?.split('/').pop()), off: c.attr.muted === '1', color: c.attr.color, notes: auto || !own.length ? undefined : looped(own, d, 0, beat ? [0, round] : undefined) }); }
    return { name, color: t.attr.color, off: t.attr.muted === '1', drum: beat && mine.some(m => m.n.some(n => n.n < 45)), clips };
  });
  const maker = p.attr.creatorversion ?? head.creatorversion; return arrange({ tracks, unit: 'beats', bar: num(head.timesig_numerator, 4) * 4 / num(head.timesig_denominator, 4), tempo: num(head.bpm, 140) }, { 'Made with': `LMMS${maker ? ' ' + maker : ''}` });
}

/* Hydrogen */
export async function hydrogen(b: Bytes): Promise<Opened> {
  const s = need((await xmlOf(b)).one('song'), 'a Hydrogen song'), say = (x: Xml | undefined, t: string) => x?.one(t)?.text.trim() ?? '', kit = new Map<string, number>(); need(s.one('patternList'), 'a Hydrogen song');
  (s.one('instrumentList')?.of('instrument') ?? []).forEach((i, k) => kit.set(say(i, 'id') || String(k), drumOf(say(i, 'name')) ?? 60 + k % 24));
  const pats = s.one('patternList')!.of('pattern').map(p => ({ name: say(p, 'name') || say(p, 'pattern_name'), len: num(say(p, 'size'), 192) / 48, notes: (p.one('noteList') ? p.one('noteList')!.of('note') : p.all('note')).map((n): Note => ({ t: num(say(n, 'position')) / 48, d: .2, n: kit.get(say(n, 'instrument')) ?? 60, v: num(say(n, 'velocity'), .8) })) })), tracks = pats.map((p): Track => ({ name: p.name || 'Pattern', drum: true, clips: [] })); let at = 0;
  for (const g of s.one('patternSequence')?.of('group') ?? []) { let d = 0; const on = g.of('patternID').map(i => pats.findIndex(p => p.name === i.text.trim())).filter(i => i >= 0); for (const i of on) { d = Math.max(d, pats[i].len); tracks[i].clips.push({ t: at, d: pats[i].len, name: pats[i].name, notes: pats[i].notes }); } at += d || 4; }
  if (!tracks.some(t => t.clips.length)) for (const [i, p] of pats.entries()) { tracks[i].clips.push({ t: at, d: p.len, name: p.name, notes: p.notes }); at += p.len; }
  return arrange({ tracks, unit: 'beats', bar: 4, tempo: num(say(s, 'bpm'), 120) }, { Title: say(s, 'name') || undefined, Author: say(s, 'author') || undefined, Drums: plural(kit.size, 'instrument'), Tracks: undefined, Patterns: pats.length });
}

/* Tracktion and Waveform: clips in seconds, their notes in beats */
export async function tracktion(b: Bytes): Promise<Opened> {
  const e = need((await xmlOf(b)).one('EDIT'), 'a Tracktion edit'), ts = e.one('TEMPOSEQUENCE'), tempo = num(ts?.one('TEMPO')?.attr.bpm, 120) || 120, k = 60 / tempo, tracks: Track[] = [], col = (c?: string) => c && c.length >= 6 ? '#' + c.slice(-6) : undefined;
  const walk = (x: Xml, depth: number) => { for (const t of x.nodes) { if (!/^(TRACK|FOLDERTRACK)$/.test(t.tag)) continue; const clips = t.nodes.filter(c => /CLIP$/.test(c.tag)).map((c): Clip => { const d = num(c.attr.length), off = num(c.attr.offset), seq = c.one('SEQUENCE') ?? c.find('SEQUENCE'), loop = num(c.attr.loopLengthBeats) * k, notes = seq?.of('NOTE').map(n => ({ t: num(n.attr.b) * k, d: num(n.attr.l) * k, n: num(n.attr.p, 60), v: num(n.attr.v, 100) / 127 })); return { t: num(c.attr.start), d, name: c.attr.name, color: col(c.attr.colour), off: c.attr.mute === '1', notes: notes?.length ? looped(notes, d, off, loop ? [num(c.attr.loopStartBeats) * k, num(c.attr.loopStartBeats) * k + loop] : undefined) : undefined }; }); tracks.push({ name: t.attr.name || `Track ${tracks.length + 1}`, color: col(t.attr.colour), depth, group: t.tag === 'FOLDERTRACK', off: t.attr.mute === '1', clips }); walk(t, depth + 1); } }; walk(e, 0);
  return arrange({ tracks, unit: 'seconds', tempo, marks: (e.one('MARKERTRACK')?.of('MARKERCLIP') ?? []).map(m => ({ t: num(m.attr.start), name: m.attr.name ?? '' })) }, { 'Made with': e.attr.appVersion });
}

/* Audition */
const wheel = (h: number, s = .55, l = .56) => { const a = s * Math.min(l, 1 - l), c = (n: number) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }; return `#${c(0)}${c(8)}${c(4)}`; };
export async function audition(b: Bytes): Promise<Opened> {
  const x = (await xmlOf(b)).one('sesx'), s = need(x?.one('session'), 'an Audition session'), rate = num(s.attr.sampleRate, 48000) || 48000, files = new Map((x!.one('files')?.of('file') ?? []).map(f => [f.attr.id, f.attr.relativePath || f.attr.absolutePath || ''])), hue = (v?: string) => v !== undefined && +v >= 0 ? wheel(+v) : undefined;
  const tracks = (s.one('tracks')?.nodes ?? []).filter(t => /Track$/.test(t.tag) && t.tag !== 'masterTrack').map((t): Track => { const p = t.one('trackParameters'); return { name: p?.one('name')?.text.trim() || 'Track', color: hue(p?.attr.trackHue), off: go(t, 'trackAudioParameters')?.attr.mute === 'true', clips: t.of('audioClip').map(c => ({ t: num(c.attr.startPoint) / rate, d: (num(c.attr.endPoint) - num(c.attr.startPoint)) / rate, name: c.attr.name || files.get(c.attr.fileID)?.split(/[\\/]/).pop(), color: hue(c.attr.hue), off: c.one('clipAudioParameters')?.attr.mute === 'true' })) }; });
  return arrange({ tracks, unit: 'seconds' }, { 'Sample rate': `${rate / 1000} kHz`, 'Made with': s.attr.appVersion ? `Audition ${s.attr.appVersion}` : undefined });
}
