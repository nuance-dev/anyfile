import type { Open, Cell } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';

// SDIF 3.0 uses one-based, inclusive column numbers and fixed-width ASCII.
const field = (s: string, start: number, width: number) => s.slice(start - 1, start - 1 + width).trim();
const strokes = ['', 'Freestyle', 'Backstroke', 'Breaststroke', 'Butterfly', 'Individual medley', 'Freestyle relay', 'Medley relay'];
const courses = new Map([['1', 'SCM'], ['2', 'SCY'], ['3', 'LCM'], ['S', 'SCM'], ['Y', 'SCY'], ['L', 'LCM']]);
const rounds = [['P', 'Prelims'], ['S', 'Swim-off'], ['F', 'Finals']];

function hundredths(value: string) {
  const m = /^(?:(\d{1,2}):([0-5]\d)|([0-5]?\d))\.(\d{2})$/.exec(value);
  return m ? (Number(m[1] || 0) * 60 + Number(m[2] || m[3])) * 100 + Number(m[4]) : NaN;
}
function clock(t: number) {
  const sec = (t % 6000 / 100).toFixed(2);
  return t < 6000 ? sec : Math.floor(t / 6000) + ':' + sec.padStart(5, '0');
}

interface Swim {
  event: string; name: string; team: string; round: string; course: string;
  distance: number; time: string; heat: string; lane: string; place: string; splits: string[];
}

// Each G0 record holds up to ten samples. Keep the arithmetic in hundredths.
function laps(swim: Swim) {
  if (swim.splits.length > 10) return;
  const records = swim.splits.sort((a, b) => +a[55] - +b[55]);
  const first = records[0], count = +field(first, 57, 2), step = +field(first, 59, 4), kind = first[62];
  if (!/^[01]$/.test(first[55]) || !/^[CI]$/.test(kind) || !/^\d{1,2}$/.test(field(first, 57, 2)) || !/^\d{1,4}$/.test(field(first, 59, 4)) ||
      !step || step * count > swim.distance || records.length !== Math.ceil(count / 10)) return;
  const times = [];
  let elapsed = 0;
  for (const [i, row] of records.entries()) {
    if (!/\d/.test(row[55]) || +row[55] !== +first[55] + i || row.slice(56, 63) !== first.slice(56, 63)) return;
    for (let j = 0; j < 10 && times.length < count; j++) {
      const t = hundredths(field(row, 64 + j * 8, 8));
      const lap = kind === 'C' ? t - elapsed : t;
      if (!(lap > 0)) return;
      elapsed += lap;
      times.push({ distance: (times.length + 1) * step, lap, elapsed });
    }
  }
  return times;
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 162 * 30000) throw new Error('Too many SDIF records.');
  const lines = new TextDecoder('latin1').decode(bytes).replaceAll('\0', ' ').split(/\r?\n/, 30002);
  // Some programs add or drop a blank at the end, or write a zero for one of a record.
  lines.forEach((l, i) => { if (l && l.length !== 160 && l.length > 40) lines[i] = l.trimEnd().padEnd(160); });
  if (lines.at(-1) === '') lines.pop();
  if (lines.length > 30000 || !lines[0]?.startsWith('A0') || !/^\d\d$/.test(field(lines[0], 12, 2)) ||
      !lines[1]?.startsWith('B1') || !lines.at(-1)?.startsWith('Z0') ||
      lines.some(s => s.length !== 160 || /[\x00-\x1f]/.test(s))) throw new Error('Invalid SDIF results file.');

  const meet = field(lines[1], 12, 30), results: Swim[] = [];
  const entries: Cell[][] = [['Event', 'Swimmer or relay', 'Team', 'Seed time', 'Course']];
  let team = '', athlete = '', id = '', skipped = 0, missing = 0, relays = 0;
  const current = new Map<string, Swim>();
  for (const s of lines) {
    const type = s.slice(0, 2);
    if (type === 'G0') {
      const target = s[143] === ' ' && current.size === 1 ? [...current.values()][0] : current.get(s[143]);
      const name = field(s, 16, 28), number = field(s, 44, 12);
      if (!target || (!name && !number) || (number && id && id !== number) || (name && name !== athlete && name !== 'NO SWIMMER NAME')) skipped++;
      else target.splits.push(s);
      continue;
    }
    if (type === 'D3') continue;
    current.clear();
    if (type === 'C1') team = field(s, 18, 30) || field(s, 12, 6);
    if (type !== 'D0' && type !== 'E0') continue;
    const relay = type === 'E0';
    if (relay) relays++;
    athlete = relay ? (field(s, 13, 6) + ' ' + s[11]).trim() : field(s, 12, 28);
    id = field(s, 40, 12);
    const length = field(s, relay ? 22 : 68, 4), distance = +length, stroke = strokes[+s[relay ? 25 : 71]];
    const event = field(s, relay ? 27 : 73, 4);
    if (!athlete || !stroke || !/^\d{1,4}$/.test(length) || distance < 1) { missing++; continue; }
    // D0 and E0 share the same layout from seed time onwards.
    const start = relay ? 55 : 98, seed = field(s, start - 9, 8);
    entries.push([[event && '#' + event, distance, stroke].filter(Boolean).join(' '), athlete, team, seed || null, courses.get(s[start - 2]) ?? '']);
    for (const [i, [code, round]] of rounds.entries()) {
      const pos = start + 9 * i, value = field(s, pos, 8);
      if (!value) continue;
      const course = s[pos + 7], dsq = course === 'X', time = hundredths(value);
      if ((!Number.isFinite(time) && !/^(NT|NS|DNF|DQ|SCR)$/.test(value)) || (!dsq && !courses.has(course))) { missing++; continue; }
      const final = code === 'F', swimOff = code === 'S';
      const swim: Swim = {
        event: [event && '#' + event, distance, stroke].filter(Boolean).join(' '), name: athlete, team, round,
        distance, course: courses.get(course) ?? '', time: dsq ? 'DQ' : Number.isFinite(time) ? clock(time) : value,
        heat: swimOff ? '' : field(s, start + (final ? 31 : 27), 2),
        lane: swimOff ? '' : field(s, start + (final ? 33 : 29), 2),
        place: swimOff ? '' : field(s, start + (final ? 38 : 35), 3), splits: [],
      };
      results.push(swim);
      if (!relay) current.set(code, swim);
    }
  }
  // Entry files for a coming meet, and meets not yet swum, hold seed times only.
  if (!results.length) {
    if (entries.length === 1) throw new Error('No swimming results found.');
    return { view: { kind: 'table', sheets: [{ name: 'Entries', header: true, rows: entries }] },
      facts: { Meet: meet, Entries: entries.length - 1, Results: 'None yet', 'Invalid results omitted': missing || undefined } };
  }

  const rows: Cell[][] = [['Event', 'Course', 'Round', 'Swimmer or relay', 'Team', 'Heat', 'Lane', 'Place', 'Time']];
  const splits: Cell[][] = [['Event', 'Course', 'Round', 'Swimmer', 'Team', 'Distance', 'Interval', 'Elapsed']];
  const preview: string[] = [];
  for (const r of results) {
    const key = [r.event, r.course, r.round, r.name, r.team];
    rows.push([...key, r.heat, r.lane, r.place, r.time]);
    const times = r.splits.length ? laps(r) : [];
    if (!times) skipped += r.splits.length;
    for (const t of times ?? []) splits.push([...key, t.distance, clock(t.lap), clock(t.elapsed)]);
    if (preview.length >= 40) continue;
    const bars = times ?? [], max = Math.max(...bars.map(t => t.lap)), min = Math.min(...bars.map(t => t.lap));
    const title = [r.event, r.course, r.round, r.heat && 'Heat ' + r.heat, r.lane && 'Lane ' + r.lane].filter(Boolean).join(' · ');
    const unit = r.course === 'SCY' ? ' yd' : r.course ? ' m' : '';
    preview.push(`<section><small>${esc(title)}</small><h2><span>${esc(r.name)}</span> ${r.time}</h2>
      <p>${esc([r.team, r.place && 'Place ' + r.place].filter(Boolean).join(' · '))}</p>
      ${bars.length ? '<div><b>Distance</b><b>Interval</b><b>Elapsed</b></div>' : ''}
      ${bars.map(t => `<div><span>${t.distance}${unit}</span><span><em><i class="${t.lap === min ? 'fast' : ''}" style="width:${100 * t.lap / max}%"></i></em>${clock(t.lap)}</span><span>${clock(t.elapsed)}</span></div>`).join('')}</section>`);
  }
  const html = `<h1>${esc(meet || 'Swimming results')}</h1>${preview.join('')}` +
    (results.length > preview.length ? '<p>First 40 swims shown. See Results for the full meet.</p>' : '');
  return {
    view: { kind: 'doc', html, css: `
      section { font: 15px/1.6 system-ui; font-variant-numeric: tabular-nums; margin: 2em 0 }
      h2, section div { display: flex; justify-content: space-between; margin: 0; gap: 12px }
      small, section p, section b { font-size: 13px; opacity: .76 }
      section div { display: grid; grid-template-columns: 5em 1fr 5em; text-align: right; margin: 4px 0 }
      section div > :first-child { text-align: left }
      section div span:nth-child(2) { display: grid; grid-template-columns: 1fr 4.6em }
      em { position: relative }
      i { position: absolute; inset: 0 auto 0 0; background: #489ee944; border-radius: 4px }
      i.fast { background: #19bb8866 }
    ` },
    also: [{ name: 'Results', view: { kind: 'table', sheets: [{ name: 'Results', header: true, rows },
      ...(splits.length > 1 ? [{ name: 'Splits', header: true, rows: splits }] : [])] } }],
    facts: { Swims: results.length, Splits: splits.length - 1, 'Invalid results omitted': missing || undefined,
      'Split records omitted': skipped || undefined, Relays: relays ? 'Team results only' : undefined },
  };
};
export default open;
