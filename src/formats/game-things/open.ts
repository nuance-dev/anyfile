import { decodeText } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';
const open: Open = async (id, input) => {
  const b = input.bytes, sib = (n: string) => input.sibling(n), text = () => decodeText(b);
  switch (id) {
    case 'pgn': return (await import('./chess.ts')).pgn(text());
    case 'fen': case 'epd': return (await import('./chess.ts')).epd(text());
    case 'sgf': case 'gib': case 'ngf': case 'ugf': case 'psq': case 'rif': case 'wthor': case 'ggf': return (await import('./go.ts')).go(id, b, sib);
    case 'kif': case 'csa': case 'usi': case 'jkf': return (await import('./shogi.ts')).shogi(id, b);
    case 'xiangqi': case 'xqf': return (await import('./shogi.ts')).xiangqi(id, b);
    case 'draughts': case 'tak': case 'gammon': return (await import('./boards.ts')).other(id, text());
    case 'pbn': case 'bridge-lin': case 'phh': case 'poker': return (await import('./cards.ts')).cards(id, text());
    case 'puz': case 'ipuz': case 'jpz': case 'crossword-xd': case 'sudoku': case 'nonogram': case 'webpbn': case 'sokoban': case 'sokoban-xml': return (await import('./puzzles.ts')).puzzle(id, b);
    case 'life-rle': case 'life-cells': case 'life-lif': case 'macrocell': case 'mcell': return (await import('./life.ts')).automaton(id, b);
    case 'zcode': case 'glulx': case 'blorb': return (await import('./story.ts')).story(id, b);
    case 'osu': case 'osz': case 'stepmania': case 'dwi': case 'bms': case 'clone-hero': case 'quaver': case 'tja': case 'beat-saber': return (await import('./rhythm.ts')).rhythm(id, b, input.ext);
    case 'osu-replay': case 'sc2-replay': case 'warcraft-replay': case 'lol-replay': case 'valve-demo': return (await import('./replay.ts')).replay(id, b);
    case 'twine': case 'twee': case 'yarn-spinner': case 'ink': case 'renpy-story': case 'renpy-archive': case 'inform7': case 'tabletop-simulator': return (await import('./branching.ts')).branching(id, b);
  }
  throw new Error('Not a game');
};
export default open;
