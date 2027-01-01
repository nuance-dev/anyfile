import type { Cell, Open } from '../../core/types.ts';
import { decodeText } from '../../core/bytes.ts';

type Round = { opponent: number; color: string; code: string };
type Player = { start: number; name: string; rating: number | null; fed: string; points: number | null; rank: number | null; rounds: Round[] };
const byes: Record<string, string> = { H: 'Half-point bye', F: 'Full-point bye', U: 'Pairing-allocated bye', Z: 'Zero-point bye' };
const outcomes: Record<string, string> = {
  '1': 'Win', '0': 'Loss', '=': 'Draw', W: 'Unrated win', L: 'Unrated loss', D: 'Unrated draw',
  '*': 'Not yet played', '+': 'Forfeit win', '-': 'Forfeit loss',
};
// Both players record the result from their own perspective. Only emit a game when they agree.
const scores: Record<string, [string, string]> = {
  '10': ['1–0', 'Regular'], '01': ['0–1', 'Regular'], '==': ['½–½', 'Regular'],
  WL: ['1–0', 'Unrated'], LW: ['0–1', 'Unrated'], DD: ['½–½', 'Unrated'],
  '**': ['Not yet played', ''],
  '+-': ['+ / −', 'Forfeit'], '-+': ['− / +', 'Forfeit'], '--': ['− / −', 'Double forfeit'],
};

function player(line: string): Player {
  const start = line.slice(4, 8).trim(), name = line.slice(14, 47).trim(), rating = line.slice(48, 52).trim();
  const points = line.slice(80, 84).trim(), rank = line.slice(85, 89).trim();
  if (!line.startsWith('001 ') || line[8] !== ' ' || !/^ ?$/.test(line.slice(84, 85)) || !/^\d+$/.test(start) || !+start || !name || !/^\d*$/.test(rating)
    || !/^(?:\d{1,2}(?:\.\d)?)?$/.test(points) || !/^\d*$/.test(rank)) throw Error('Invalid TRF player or standings');
  const rounds: Round[] = [];
  // TRF16 columns 92–99, 102–109, ... . A partial nonblank slot is a damaged result.
  for (let i = 89; i < line.length; i += 10) {
    const block = line.slice(i, i + 10).padEnd(10);
    if (!line.slice(i).trim()) break;
    if (rounds.length >= 100) throw Error('Too many TRF rounds');
    if (!/^  [ \d]{4} [wb -] [10=+WDLHFUZ -]$/i.test(block)) throw Error('Invalid TRF round');
    const opponent = Number(block.slice(2, 6)), color = block[7].toLowerCase(), code = block[9].toUpperCase().trim() || (opponent ? '*' : 'Z');
    if (opponent === +start || !Number.isInteger(opponent)
      || (opponent ? !'wb'.includes(color) || byes[code] : !'- '.includes(color) || !byes[code])) throw Error('Invalid TRF opponent or bye');
    rounds.push({ opponent, color, code });
  }
  return { start: +start, name, rating: rating ? +rating : null, fed: line.slice(53, 56).trim(), points: points ? +points : null, rank: +rank || null, rounds };
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 4 * 1024 * 1024) throw Error('TRF exceeds 4 MiB');
  const lines = decodeText(bytes).split(/\r\n?|\n/, 25001);
  if (lines.length > 25000) throw Error('Too many TRF records');
  const players = new Map<number, Player>(), info = new Map<string, string>();
  let rounds = 0, omitted = false;
  for (const line of lines) {
    if (line.length > 2048 || line.includes('\0')) throw Error('Invalid TRF line');
    if (!line.trim() || line.startsWith('###')) continue;
    const tag = line.slice(0, 3);
    if (tag === '001') {
      const p = player(line);
      if (players.has(p.start)) throw Error('Duplicate TRF starting number');
      players.set(p.start, p);
      rounds = Math.max(rounds, p.rounds.length);
      if (players.size * rounds > 200000) throw Error('Too many TRF results');
    } else if (/^(0[1-9]2|1[0-3]2)$/.test(tag)) info.set(tag, line);
    else omitted = true;
  }
  const standings: Cell[][] = [['Rank', 'Player', 'Points', 'Start', 'Rating', 'Federation']];
  const games: Cell[][] = [['Round', 'White', 'Result', 'Black', 'Game', 'White start', 'Black start', 'Date (YY/MM/DD)']];
  const rest: Cell[][] = [['Round', 'Player', 'Bye', 'Start', 'Date (YY/MM/DD)']];
  const roster = [...players.values()].sort((a, b) => a.start - b.start);
  for (let i = 0; i < rounds; i++) {
    standings[0].push('Round ' + (i + 1));
    const at = 91 + 10 * i, date = info.get('132')?.slice(at, at + 8).trim() || null;
    for (const p of roster) {
      const r = p.rounds[i];
      if (!r) continue;
      if (!r.opponent) {
        rest.push([i + 1, p.name, byes[r.code], p.start, date]);
        continue;
      }
      const other = players.get(r.opponent), back = other?.rounds[i];
      if (!other || !back || back.opponent !== p.start || back.color === r.color) throw Error('Inconsistent TRF pairing');
      if (r.color === 'b') continue;
      const result = scores[r.code + back.code];
      if (!result) throw Error('Inconsistent TRF result');
      games.push([i + 1, p.name, result[0], other.name, result[1], p.start, other.start, date]);
    }
  }
  if (!players.size) throw Error('No paired TRF results');
  // Rank and points belong to the report. Ties and nonstandard scoring are valid.
  for (const p of roster.sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.start - b.start)) {
    const results = p.rounds.map(r => r.opponent ? outcomes[r.code] + ' vs #' + r.opponent : byes[r.code]);
    standings.push([p.rank, p.name, p.points, p.start, p.rating, p.fed, ...results]);
  }
  const sheets = [{ name: 'Standings', header: true, rows: standings }];
  // Before the first round the report is a list of players.
  if (games.length > 1) sheets.push({ name: 'Pairings', header: true, rows: games });
  if (rest.length > 1) sheets.push({ name: 'Byes', header: true, rows: rest });
  const field = (tag: string) => info.get(tag)?.slice(4).trim();
  return {
    view: { kind: 'table', sheets },
    facts: {
      Tournament: field('012'), City: field('022'), Start: field('042'), End: field('052'),
      Players: players.size, Rounds: rounds, Pairings: games.length - 1, Byes: rest.length - 1,
      Scope: omitted ? 'Individual results only. Team or extension records omitted.' : undefined,
    },
  };
};
export default open;
