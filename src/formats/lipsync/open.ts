import type { Open, Opened } from '../../core/types.ts';
import { decodeText, esc } from '../../core/bytes.ts';

type Key = { frame: number; label: string };
const css = `
  table { width:100%; font-variant-numeric:tabular-nums; table-layout:fixed }
  td, th { overflow-wrap:anywhere; text-align:left; padding:.35em .5em }
  td:last-child, th:last-child { width:40% }
  .rail { background:rgb(120 130 145 / .12); border-radius:3px; height:.65em; overflow:hidden }
  .rail span { display:block; min-width:2px; height:100%; border-radius:3px; background:#258578 }
  .rail .end { background:#d78038 }
  @media (prefers-color-scheme: dark) {
    .rail { background:rgb(160 175 185 / .15) }
    .rail span { background:#54c9b8 }
    .rail .end { background:#ffb674 }
  }
  small { font-variant-numeric:tabular-nums; opacity:.8 }
`;

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid or oversized animation timing data');
}

function integer(s: string, max: number) {
  check(/^-?\d{1,9}$/.test(s) && Number(s) <= max);
  return Number(s);
}

function key(line: string, max: number): Key {
  const match = /^(-?\d+)\s+(.+)$/.exec(line);
  check(match);
  return { frame: integer(match[1], max), label: match[2] };
}

// Scale each row to the whole phrase (or switch track), leaving gaps visible.
// Papagayo word ends are inclusive. Moho supplies no end for the last switch.
function rows(keys: Key[], first: number, last: number, word?: string, end?: number) {
  const scale = 100 / (last - first + 1);
  return keys.map(({ frame, label }, i) => {
    const next = keys[i + 1]?.frame ?? end;
    check(next === undefined || next > frame);
    const frames = next === undefined ? frame + ' →' : next === frame + 1 ? frame : frame + '–' + (next - 1);
    const offset = Math.min(100, (frame - first) * scale);
    const width = next === undefined ? '3px' : (next - frame) * scale + '%';
    const bar = `<span class="${next === undefined ? 'end' : 'hold'}" style="width:${width};margin-left:min(${offset}%,calc(100% - 3px))"></span>`;
    const text = word === undefined ? '' : `<td>${i ? '' : esc(word)}</td>`;
    return `<tr>${text}<td>${frames}</td><td><b>${esc(label)}</b></td><td><div class="rail">${bar}</div></td></tr>`;
  }).join('');
}

function switches(lines: string[]): Opened {
  check(lines.length > 1 && lines.length <= 8193);
  // Moho puts keys in order of time itself, and the later of two on one frame counts.
  const at = new Map(lines.slice(1).filter(Boolean).map(line => key(line, 100_000_000)).map(k => [k.frame, k]));
  const keys = [...at.values()].sort((a, b) => a.frame - b.frame);
  check(keys.length);
  const first = keys[0].frame, last = keys[keys.length - 1].frame;
  check(last >= first);
  const html = `<h2>Switch timing</h2><small>${keys.length} keys · Last switch at frame ${last}</small>
    <table><tr><th>Frames</th><th>Layer</th><th>Timing</th></tr>${rows(keys, first, last)}</table>`;
  return { view: { kind: 'doc', html, css }, facts: { Keys: keys.length, Layers: new Set(keys.map(k => k.label)).size } };
}

function project(lines: string[]): Opened {
  let cursor = 2; // Skip signature and external audio path. Never resolve it.
  function line() { check(cursor < lines.length); return lines[cursor++]; }
  const read = (max: number) => integer(line(), max);
  const fps = read(1000), duration = read(100_000_000), voices = read(64);
  check(fps && duration && voices);
  let html = `<small>${duration} frames · ${fps} fps · ${voices} ${voices === 1 ? 'voice' : 'voices'}</small>`;
  let phrases = 0, words = 0, cues = 0;
  for (let v = 0; v < voices; v++) {
    const name = line(), transcript = line(), count = read(1024);
    phrases += count;
    check(phrases <= 1024);
    html += `<h2>${esc(name) || 'Voice ' + (v + 1)}</h2>`;
    if (!count) html += `<p>${esc(transcript).replaceAll('|', '<br>')}</p>`;
    for (let p = 0; p < count; p++) {
      const phrase = line(), first = read(duration - 1), last = read(duration - 1), n = read(4096);
      words += n;
      check(first <= last && words <= 4096);
      html += `<h3>${esc(phrase)}</h3><small>Frames ${first}–${last}</small>`;
      if (!n) continue;
      html += '<table><tr><th>Word</th><th>Frames</th><th>Shape</th><th>Timing</th></tr>';
      for (let w = 0; w < n; w++) {
        const fields = line().split(/\s+/);
        check(fields.length === 4);
        const start = integer(fields[1], last), end = integer(fields[2], last), size = integer(fields[3], 1024);
        cues += size;
        check(start >= first && start <= end && cues <= 8192);
        const keys: Key[] = [];
        for (let i = 0; i < size; i++) {
          const k = key(line(), end);
          check(k.frame >= start);
          keys.push(k);
        }
        if (!size) keys.push({ frame: start, label: '—' });
        html += rows(keys, first, last, fields[0], end + 1);
      }
      html += '</table>';
    }
  }
  check(cursor === lines.length && words);
  return { view: { kind: 'doc', html, css }, facts: { Voices: voices, Phrases: phrases, Words: words, Phonemes: cues, 'Frame rate': fps, Audio: 'External audio omitted' } };
}

const open: Open = (id, { bytes }) => {
  check(bytes.length <= 1024 * 1024);
  const lines = decodeText(bytes).trimEnd().split(/\r\n?|\n/, 16385);
  check(lines.length <= 16384 && lines.every(s => s.length <= 4096 && !s.includes('\0')));
  const moho = id === 'moho-switch';
  check(lines[0] === (moho ? 'MohoSwitch1' : 'lipsync version 1'));
  const clean = lines.map(s => s.trim());
  return moho ? switches(clean) : project(clean);
};
export default open;
