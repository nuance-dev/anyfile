import type { Bytes } from '../../core/types.ts';
import { latin, u16, w16 } from './lib.ts';

const T = (s: string) => s.split(' ');
const V2 = T('END FOR NEXT DATA INPUT# INPUT DIM READ LET GOTO RUN IF RESTORE GOSUB RETURN REM STOP ON WAIT LOAD SAVE VERIFY DEF POKE PRINT# PRINT CONT LIST CLR CMD SYS OPEN CLOSE GET NEW TAB( TO FN SPC( THEN NOT STEP + - * / ↑ AND OR > = < SGN INT ABS USR FRE POS SQR RND LOG EXP COS SIN TAN ATN PEEK LEN STR$ VAL ASC CHR$ LEFT$ RIGHT$ MID$ GO');
const V35 = T('RGR RCLR RLUM JOY RDOT DEC HEX$ ERR$ INSTR ELSE RESUME TRAP TRON TROFF SOUND VOL AUTO PUDEF GRAPHIC PAINT CHAR BOX CIRCLE GSHAPE SSHAPE DRAW LOCATE COLOR SCNCLR SCALE HELP DO LOOP EXIT DIRECTORY DSAVE DLOAD HEADER SCRATCH COLLECT COPY RENAME BACKUP DELETE RENUMBER KEY MONITOR USING UNTIL WHILE');
const V4 = T('CONCAT DOPEN DCLOSE RECORD HEADER COLLECT BACKUP COPY APPEND DSAVE DLOAD CATALOG RENAME SCRATCH DIRECTORY DCLEAR BANK BLOAD BSAVE KEY DELETE ELSE TRAP RESUME DISPOSE PUDEF USING ERR$ INSTR');
const V7CE = T('POT BUMP PEN RSPPOS RSPRITE RSPCOLOR XOR RWINDOW POINTER'), V7FE = T('BANK FILTER PLAY TEMPO MOVSPR SPRITE SPRCOLOR RREG ENVELOPE SLEEP CATALOG DOPEN APPEND DCLOSE BSAVE BLOAD RECORD CONCAT DVERIFY DCLEAR SPRSAV COLLISION BEGIN BEND WINDOW BOOT WIDTH SPRDEF QUIT STASH ? FETCH ? SWAP OFF FAST SLOW');
const KEYS: Record<number, string> = { 3: 'stop', 5: 'white', 8: 'lock', 9: 'unlock', 13: 'return', 14: 'lower', 17: 'down', 18: 'reverse', 19: 'home', 20: 'del', 28: 'red', 29: 'right', 30: 'green', 31: 'blue', 0x81: 'orange', 0x85: 'f1', 0x86: 'f3', 0x87: 'f5', 0x88: 'f7', 0x89: 'f2', 0x8a: 'f4', 0x8b: 'f6', 0x8c: 'f8', 0x8e: 'upper', 0x90: 'black', 0x91: 'up', 0x92: 'normal', 0x93: 'clear', 0x94: 'insert', 0x95: 'brown', 0x96: 'pink', 0x97: 'dark grey', 0x98: 'grey', 0x99: 'light green', 0x9a: 'light blue', 0x9b: 'light grey', 0x9c: 'purple', 0x9d: 'left', 0x9e: 'yellow', 0x9f: 'cyan' };
const HI = [...'─♠│─▔▔▁▏▕╮╰╯└╲╱┌┐●▁♥▏╭╳○♣▕♦┼▒│π◥'], LO = [...' ▌▄▔▁▏▒▕▒◤▕├▗└┐▂┌┴┬┤▎▍▐▔▀▃┘▖▝┘▘▚'];
/** Commodore letters. mixed: the character set with small letters. */
export function petscii(c: number, mixed = false): string {
  if (c === 0xff) return 'π'; if (c >= 0xe0) c -= 0x40; if (c >= 0x60 && c < 0x80) c += 0x60;
  if (c >= 0xc0) return mixed && c > 0xc0 && c < 0xdb ? String.fromCharCode(c - 0x80) : HI[c - 0xc0]; if (c >= 0xa0) return LO[c - 0xa0];
  if (KEYS[c]) return `{${KEYS[c]}}`; if (c < 32 || c > 127) return `{${c.toString(16).padStart(2, '0')}}`;
  if (mixed && c > 64 && c < 91) return String.fromCharCode(c + 32); return c === 0x5c ? '£' : c === 0x5e ? '↑' : c === 0x5f ? '←' : String.fromCharCode(c);
}
/** A file name: both cases when it was typed with both. */
export function petName(b: Bytes, at: number, n: number) {
  let e = at + n; while (e > at && (b[e - 1] === 0xa0 || b[e - 1] === 0 || b[e - 1] === 32)) e--; const x = [...b.subarray(at, e)], mixed = x.some(c => c > 0x40 && c < 0x5b) && x.some(c => c > 0xc0 && c < 0xdb) && x.every(c => (c >= 32 && c < 0x5b) || (c > 0xc0 && c < 0xdb));
  return x.map(c => petscii(c, mixed)).join('').replace(/\{[^}]*\}/g, '');
}
/** A Commodore program as its LIST shows it, and where the listing ends. */
export function commodore(b: Bytes): { list: string; end: number; what: string } | undefined {
  const load = u16(b, 0), out: string[] = []; if ((load & 0xff) !== 1 && load !== 0x0400 && load !== 3) return; let p = 2, last = -1;
  const kind = load === 0x1c01 ? 7 : load === 0x0401 || load === 0x0400 || load === 3 ? 4 : load === 0x1001 || load === 0x4001 || load === 0x2001 ? 3 : 2;
  while (p + 4 < b.length && w16(b, p)) {
    const no = u16(b, p + 2); if (no < last || no > 63999) return out.length > 1 ? { list: out.join('\n'), end: p, what: '' } : undefined; last = no; let e = p + 4; while (e < b.length && b[e]) e++; if (e >= b.length && !out.length || e - p > 300) return out.length > 1 ? { list: out.join('\n'), end: p, what: '' } : undefined;
    let s = `${no} `, q = false, rem = false; for (let i = p + 4; i < e; i++) {
      const c = b[i]; if (c === 34) q = !q; if (q || rem || c < 128) { s += petscii(c); continue; } if (c === 0xff) { s += 'π'; continue; }
      if (c <= 0xcb) { s += V2[c - 128]; rem = c === 0x8f; } else if ((kind === 7 || kind === 2) && c === 0xce) s += V7CE[b[++i] - 2] ?? '?'; else if ((kind === 7 || kind === 2) && c === 0xfe) s += V7FE[b[++i] - 2] ?? '?'; else s += (kind === 4 ? V4 : V35)[c - 0xcc] ?? `{${c.toString(16)}}`;
    }
    out.push(s); p = e + 1;
  }
  return out.length ? { list: out.join('\n'), end: Math.min(b.length, p + 2), what: { 2: load === 0x1201 ? 'VIC-20' : 'Commodore 64', 3: 'VIC-20, C16 or Plus/4', 4: 'PET', 7: 'Commodore 128' }[kind]! } : undefined;
}

interface Dialect { at: number; words: string[]; ff?: { at: number; words: string[] }; pad?: string; rem: string[]; be?: boolean; more?: (b: Bytes, i: number) => [string, number] | undefined; ch?: (c: number) => string }
/** Every Microsoft BASIC keeps lines alike: next address, number, words as single bytes, zero. */
function microsoft(b: Bytes, p: number, d: Dialect): string | undefined {
  const out: string[] = []; let last = -1; const w = d.be ? w16 : u16;
  while (p + 4 < b.length && w16(b, p)) {
    const no = w(b, p + 2); if (no <= last) return out.length > 1 ? out.join('\n') : undefined; last = no; let s = `${no} `, q = false, rem = false, i = p + 4;
    for (; i < b.length && b[i]; i++) {
      const c = b[i]; if (c === 34) q = !q; const m = !q && !rem && d.more?.(b, i); if (m) { s += m[0]; i = m[1] - 1; if (m[0] === "'") rem = true; continue; }
      if (q || rem || c < d.at) { s += d.ch ? d.ch(c) : c < 32 || c > 126 ? `{${c.toString(16).padStart(2, '0')}}` : String.fromCharCode(c); continue; }
      const f = c === 0xff && d.ff ? d.ff.words[b[++i] - d.ff.at] : d.words[c - d.at]; if (f === undefined) return; if (d.pad && /^[A-Z&]/.test(f)) s += (s.endsWith(' ') ? '' : d.pad) + f + d.pad; else s += f; if (d.rem.includes(f)) rem = true;
    }
    if (i >= b.length && !out.length) return; out.push(s.trimEnd()); p = i + 1;
  }
  return out.length ? out.join('\n') : undefined;
}
const APPLE = T('END FOR NEXT DATA INPUT DEL DIM READ GR TEXT PR# IN# CALL PLOT HLIN VLIN HGR2 HGR HCOLOR= HPLOT DRAW XDRAW HTAB HOME ROT= SCALE= SHLOAD TRACE NOTRACE NORMAL INVERSE FLASH COLOR= POP VTAB HIMEM: LOMEM: ONERR RESUME RECALL STORE SPEED= LET GOTO RUN IF RESTORE & GOSUB RETURN REM STOP ON WAIT LOAD SAVE DEF POKE PRINT CONT LIST CLEAR GET NEW TAB( TO FN SPC( THEN AT NOT STEP + - * / ^ AND OR > = < SGN INT ABS USR FRE SCRN( PDL POS SQR RND LOG EXP COS SIN TAN ATN PEEK LEN STR$ VAL ASC CHR$ LEFT$ RIGHT$ MID$');
export const applesoft = (b: Bytes) => microsoft(b, 0, { at: 128, words: APPLE, rem: ['REM'], pad: ' ', ch: c => (c & 127) < 32 ? '' : String.fromCharCode(c & 127) });
const COCO = T("FOR GO REM ' ELSE IF DATA PRINT ON INPUT END NEXT DIM READ RUN RESTORE RETURN STOP POKE CONT LIST CLEAR NEW CLOAD CSAVE OPEN CLOSE LLIST SET RESET CLS MOTOR SOUND AUDIO EXEC SKIPF TAB( TO SUB THEN NOT STEP OFF + - * / ^ AND OR > = < DEL EDIT TRON TROFF DEF LET LINE PCLS PSET PRESET SCREEN PCLEAR COLOR CIRCLE PAINT GET PUT DRAW PCOPY PMODE PLAY DLOAD RENUM FN USING DIR DRIVE FIELD FILES KILL LOAD LSET MERGE RENAME RSET SAVE WRITE VERIFY UNLOAD DSKINI BACKUP COPY DSKI$ DSKO$"), COCOF = T('SGN INT ABS USR RND SIN PEEK LEN STR$ VAL ASC CHR$ EOF JOYSTK LEFT$ RIGHT$ MID$ POINT INKEY$ MEM ATN COS TAN EXP FIX LOG POS SQR HEX$ VARPTR INSTR TIMER PPOINT STRING$ CVN FREE LOC LOF MKN$ AS');
export const coco = (b: Bytes, p = 0) => microsoft(b, p, { at: 128, words: COCO, ff: { at: 128, words: COCOF }, rem: ['REM', "'"], be: true, more: (x, i) => x[i] === 58 && (x[i + 1] === 0x83 || x[i + 1] === 0x84) ? [x[i + 1] === 0x83 ? "'" : 'ELSE', i + 2] : undefined });
const ORIC = T('END EDIT STORE RECALL TRON TROFF POP PLOT PULL LORES DOKE REPEAT UNTIL FOR LLIST LPRINT NEXT DATA INPUT DIM CLS READ LET GOTO RUN IF RESTORE GOSUB RETURN REM HIMEM GRAB RELEASE TEXT HIRES SHOOT EXPLODE ZAP PING SOUND MUSIC PLAY CURSET CURMOV DRAW CIRCLE PATTERN FILL CHAR PAPER INK STOP ON WAIT CLOAD CSAVE DEF POKE PRINT CONT LIST CLEAR GET CALL ! NEW TAB( TO FN SPC( @ AUTO ELSE THEN NOT STEP + - * / ^ AND OR > = < SGN INT ABS USR FRE POS HEX$ & SQR RND LN EXP COS SIN TAN ATN PEEK DEEK LOG LEN STR$ VAL ASC CHR$ PI TRUE FALSE KEY$ SCRN POINT LEFT$ RIGHT$ MID$');
export const oric = (b: Bytes) => microsoft(b, 0, { at: 128, words: ORIC, rem: ['REM'] });
const TRS = T("END FOR RESET SET CLS CMD RANDOM NEXT DATA INPUT DIM READ LET GOTO RUN IF RESTORE GOSUB RETURN REM STOP ELSE TRON TROFF DEFSTR DEFINT DEFSNG DEFDBL LINE EDIT ERROR RESUME OUT ON OPEN FIELD GET PUT CLOSE LOAD MERGE NAME KILL LSET RSET SAVE SYSTEM LPRINT DEF POKE PRINT CONT LIST LLIST DELETE AUTO CLEAR CLOAD CSAVE NEW TAB( TO FN USING VARPTR USR ERL ERR STRING$ INSTR POINT TIME$ MEM INKEY$ THEN NOT STEP + - * / ^ AND OR > = < SGN INT ABS FRE INP POS SQR RND LOG EXP COS SIN TAN ATN PEEK CVI CVS CVD EOF LOC LOF MKI$ MKS$ MKD$ CINT CSNG CDBL FIX LEN STR$ VAL ASC CHR$ LEFT$ RIGHT$ MID$ '");
export const trs80 = (b: Bytes, p = 0) => microsoft(b, p, { at: 128, words: TRS, rem: ['REM', "'"], more: (x, i) => x[i] === 58 && x[i + 1] === 0x93 && x[i + 2] === 0xfb ? ["'", i + 3] : x[i] === 58 && x[i + 1] === 0x95 ? ['ELSE', i + 2] : undefined });
const MSX = T("END FOR NEXT DATA INPUT DIM READ LET GOTO RUN IF RESTORE GOSUB RETURN REM STOP PRINT CLEAR LIST NEW ON WAIT DEF POKE CONT CSAVE CLOAD OUT LPRINT LLIST CLS WIDTH ELSE TRON TROFF SWAP ERASE ERROR RESUME DELETE AUTO RENUM DEFSTR DEFINT DEFSNG DEFDBL LINE OPEN FIELD GET PUT CLOSE LOAD MERGE FILES LSET RSET SAVE LFILES CIRCLE COLOR DRAW PAINT BEEP PLAY PSET PRESET SOUND SCREEN VPOKE SPRITE VDP BASE CALL TIME KEY MAX MOTOR BLOAD BSAVE DSKO$ SET NAME KILL IPL COPY CMD LOCATE TO THEN TAB( STEP USR FN SPC( NOT ERL ERR STRING$ USING INSTR ' VARPTR CSRLIN ATTR$ DSKI$ OFF INKEY$ POINT > = < + - * / ^ AND OR XOR EQV IMP MOD \\"), MSXF = T('LEFT$ RIGHT$ MID$ SGN INT ABS SQR RND SIN LOG EXP COS TAN ATN FRE INP POS LEN STR$ VAL ASC CHR$ PEEK VPEEK SPACE$ OCT$ HEX$ LPOS BIN$ CINT CSNG CDBL FIX STICK STRIG PDL PAD DSKF FPOS CVI CVS CVD EOF LOC LOF MKI$ MKS$ MKD$');
const bcd = (b: Bytes, i: number, n: number) => { const e = (b[i] & 127) - 64; let d = ''; for (let k = 1; k < n; k++) d += (b[i + k] >> 4).toString() + (b[i + k] & 15).toString(); d = d.replace(/0+$/, ''); if (!d) return '0'; return e >= 0 && e <= 14 ? (d.length > e ? `${d.slice(0, e)}.${d.slice(e)}`.replace(/\.$/, '') : d.padEnd(e, '0')) : e < 0 && e > -4 ? `.${'0'.repeat(-e)}${d}` : `${d[0]}${d.length > 1 ? '.' + d.slice(1) : ''}E${e > 0 ? '+' : '-'}${String(Math.abs(e - 1)).padStart(2, '0')}`; };
export const msx = (b: Bytes, p = 0) => microsoft(b, p, { at: 129, words: MSX, ff: { at: 129, words: MSXF }, rem: ['REM', "'"], more: (x, i) => { const c = x[i];
  if (c === 58 && x[i + 1] === 0x8f && x[i + 2] === 0xe6) return ["'", i + 3]; if (c === 58 && x[i + 1] === 0xa1) return ['ELSE', i + 2]; if (c === 11) return ['&O' + u16(x, i + 1).toString(8), i + 3]; if (c === 12) return ['&H' + u16(x, i + 1).toString(16).toUpperCase(), i + 3]; if (c === 13 || c === 14) return [String(u16(x, i + 1)), i + 3];
  if (c === 15) return [String(x[i + 1]), i + 2]; if (c >= 17 && c <= 26) return [String(c - 17), i + 1]; if (c === 28) return [String(u16(x, i + 1)), i + 3]; if (c === 29) return [bcd(x, i + 1, 4), i + 5]; if (c === 31) return [bcd(x, i + 1, 8), i + 9]; } });

const INT = 'HIMEM:|~|_|:|LOAD|SAVE|CON|RUN|RUN|DEL|,|NEW|CLR|AUTO|,|MAN|HIMEM:|LOMEM:|+|-|*|/|=|#|>=|>|<=|<>|<|AND|OR|MOD|^|+|(|,|THEN|THEN|,|,|"|"|(|!|!|(|PEEK|RND|SGN|ABS|PDL|RNDX|(|+|-|NOT|(|=|#|LEN(|ASC(|SCRN(|,|(|$|$|(|,|,|;|;|;|,|,|,|TEXT|GR|CALL|DIM|DIM|TAB|END|INPUT|INPUT|INPUT|FOR|=|TO|STEP|NEXT|,|RETURN|GOSUB|REM|LET|GOTO|IF|PRINT|PRINT|PRINT|POKE|,|COLOR=|PLOT|,|HLIN|,|AT|VLIN|,|AT|VTAB|=|=|)|)|LIST|,|LIST|POP|NODSP|NODSP|NOTRACE|DSP|DSP|TRACE|PR#|IN#'.split('|');
export function integer(b: Bytes): string | undefined {
  const out: string[] = []; let p = 0, last = -1; while (p + 4 < b.length && b[p] > 3) { const e = p + b[p], no = u16(b, p + 1); if (e > b.length || no <= last || b[e - 1] !== 1) return out.length > 1 ? out.join('\n') : undefined; last = no; let s = `${no} `, raw = false, word = false;
    for (let i = p + 3; i < e - 1; i++) { const c = b[i]; if (raw) { if (c === 0x29) { s += '"'; raw = false; } else s += String.fromCharCode(c & 127); } else if (c >= 0xb0 && c <= 0xb9 && !word) { s += u16(b, i + 1); i += 2; } else if (c >= 128) { s += String.fromCharCode(c & 127); word = true; } else { word = false; const t = INT[c]; if (c === 0x28) { s += '"'; raw = true; } else if (c === 0x5d) { s += 'REM' + seven(b, i + 1, e - 1); break; } else s += /^[A-Z]{2}/.test(t) ? (s.endsWith(' ') ? '' : ' ') + t + (t.endsWith('(') ? '' : ' ') : t; } }
    out.push(s.trimEnd()); p = e; } return out.length ? out.join('\n') : undefined;
}
const seven = (b: Bytes, a: number, e: number) => latin(b.subarray(a, e).map(c => c & 127));

const BBC = T('AND DIV EOR MOD OR ERROR LINE OFF STEP SPC TAB( ELSE THEN ? OPENIN PTR PAGE TIME LOMEM HIMEM ABS ACS ADVAL ASC ASN ATN BGET COS COUNT DEG ERL ERR EVAL EXP EXT FALSE FN GET INKEY INSTR( INT LEN LN LOG NOT OPENUP OPENOUT PI POINT( POS RAD RND SGN SIN SQR TAN TO TRUE USR VAL VPOS CHR$ GET$ INKEY$ LEFT$( MID$( RIGHT$( STR$ STRING$( EOF AUTO DELETE LOAD LIST NEW OLD RENUMBER SAVE ENDWHILE PTR PAGE TIME LOMEM HIMEM SOUND BPUT CALL CHAIN CLEAR CLOSE CLG CLS DATA DEF DIM DRAW END ENDPROC ENVELOPE FOR GOSUB GOTO GCOL IF INPUT LET LOCAL MODE MOVE NEXT ON VDU PLOT PRINT PROC READ REM REPEAT REPORT RESTORE RETURN RUN STOP COLOUR TRACE UNTIL WIDTH OSCLI');
const ARM = T('CASE CIRCLE FILL ORIGIN POINT RECTANGLE SWAP WHILE WAIT MOUSE QUIT SYS INSTALL LIBRARY TINT ELLIPSE BEATS TEMPO VOICES VOICE STEREO OVERLAY'), ARMW: Record<number, string> = { 0x7f: 'OTHERWISE', 0xc9: 'WHEN', 0xca: 'OF', 0xcb: 'ENDCASE', 0xcc: 'ELSE', 0xcd: 'ENDIF' };
export function bbc(b: Bytes): string | undefined {
  const out: string[] = []; let p = 0; for (;;) { if (b[p] !== 13) return out.length > 1 ? out.join('\n') : undefined; if (b[p + 1] === 0xff || p + 1 >= b.length) break; const n = b[p + 3]; if (n < 4 || p + n > b.length) return; let s = `${w16(b, p + 1)} `, q = false, rem = false;
    for (let i = p + 4; i < p + n; i++) { const c = b[i]; if (c === 34) q = !q; if (q || rem || (c < 128 && c !== 0x7f)) s += c < 32 ? '' : c === 0x60 ? '£' : String.fromCharCode(c); else if (c === 0x8d) { s += (b[i + 2] ^ (b[i + 1] << 2 & 0xc0)) | (b[i + 3] ^ (b[i + 1] << 4 & 0xc0)) << 8; i += 3; } else if (c === 0xc8 && b[i + 1] >= 0x8e) s += ARM[b[++i] - 0x8e] ?? '?'; else if (c === 0xc7 && b[i + 1] >= 0x8e) s += T('APPEND AUTO CRUNCH DELETE EDIT HELP LIST LOAD LVAR NEW OLD RENUMBER SAVE TEXTLOAD TEXTSAVE TWIN TWINO INSTALL')[b[++i] - 0x8e] ?? '?'; else if (c === 0xc6 && b[i + 1] >= 0x8e) s += ['SUM', 'BEAT'][b[++i] - 0x8e] ?? '?'; else { s += ARMW[c] ?? BBC[c - 128]; rem = c === 0xf4 || c === 0xdc; } }
    out.push(s); p += n; } return out.length ? out.join('\n') : undefined;
}

const ZX = 'SPECTRUM|PLAY|RND|INKEY$|PI|FN |POINT |SCREEN$ |ATTR |AT |TAB |VAL$ |CODE |VAL |LEN |SIN |COS |TAN |ASN |ACS |ATN |LN |EXP |INT |SQR |SGN |ABS |PEEK |IN |USR |STR$ |CHR$ |NOT |BIN | OR | AND |<=|>=|<>| LINE | THEN | TO | STEP |DEF FN |CAT |FORMAT |MOVE |ERASE |OPEN #|CLOSE #|MERGE |VERIFY |BEEP |CIRCLE |INK |PAPER |FLASH |BRIGHT |INVERSE |OVER |OUT |LPRINT |LLIST |STOP |READ |DATA |RESTORE |NEW |BORDER |CONTINUE |DIM |REM |FOR |GO TO |GO SUB |INPUT |LOAD |LIST |LET |PAUSE |NEXT |POKE |PRINT |PLOT |RUN |SAVE |RANDOMIZE |IF |CLS |DRAW |CLEAR |RETURN |COPY '.split('|'), BLOCK = [...' ▝▘▀▗▐▚▜▖▞▌▛▄▟▙█'];
export const zxChar = (c: number) => c === 0x60 ? '£' : c === 0x7f ? '©' : c >= 0x80 && c < 0x90 ? BLOCK[c - 0x80] : c >= 0x90 && c < 0xa3 ? String.fromCodePoint(0x24b6 + c - 0x90) : c >= 0xa3 ? ZX[c - 0xa3] : c < 32 ? '' : String.fromCharCode(c);
/** ZX Spectrum. n: where the program ends and its variables begin. */
export function spectrum(b: Bytes, n = b.length): string | undefined {
  const out: string[] = []; let p = 0; while (p + 4 < n) { const no = w16(b, p), l = u16(b, p + 2); if (no > 16383) break; let s = `${no} `; const e = Math.min(b.length, p + 4 + l);
    for (let i = p + 4; i < e; i++) { const c = b[i]; if (c === 13) break; if (c === 14) { i += 5; continue; } if (c >= 16 && c <= 21) { i++; continue; } if (c === 22 || c === 23) { i += 2; continue; } const t = zxChar(c); s += t[0] === ' ' && t.length > 1 && s.endsWith(' ') ? t.slice(1) : t; } out.push(s.trimEnd()); p += 4 + l; if (!l) return; } return out.length ? out.join('\n') : undefined;
}
const Z81 = '""|AT |TAB |?|CODE |VAL |LEN |SIN |COS |TAN |ASN |ACS |ATN |LN |EXP |INT |SQR |SGN |ABS |PEEK |USR |STR$ |CHR$ |NOT |**| OR | AND |<=|>=|<>| THEN | TO | STEP |LPRINT |LLIST |STOP |SLOW |FAST |NEW |SCROLL |CONT |DIM |REM |FOR |GOTO |GOSUB |INPUT |LOAD |LIST |LET |PAUSE |NEXT |POKE |PRINT |PLOT |RUN |SAVE |RAND |IF |CLS |UNPLOT |CLEAR |RETURN |COPY '.split('|'), C81 = [...' ▘▝▀▖▌▞▛▒▄▀"£$:?()><=+-*/;,.0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'], I81 = [...'█▟▙▄▜▐▚▗▒▀▄'];
export const zx81Char = (c: number) => c < 64 ? C81[c] : c >= 128 && c < 139 ? I81[c - 128] : c >= 128 && c < 192 ? C81[c - 128] : c === 64 ? 'RND' : c === 65 ? 'INKEY$' : c === 66 ? 'PI' : c >= 192 ? Z81[c - 192] : '?';
export function zx81(b: Bytes, p: number, n: number): string | undefined {
  const out: string[] = []; while (p + 4 < n) { const no = w16(b, p), l = u16(b, p + 2); if (no > 16383 || !l) break; let s = `${no} `; for (let i = p + 4; i < Math.min(b.length, p + 4 + l); i++) { const c = b[i]; if (c === 0x76) break; if (c === 0x7e) { i += 5; continue; } const t = zx81Char(c); s += t[0] === ' ' && t.length > 1 && s.endsWith(' ') ? t.slice(1) : t; } out.push(s.trimEnd()); p += 4 + l; } return out.length ? out.join('\n') : undefined;
}

const CPC = "AFTER|AUTO|BORDER|CALL|CAT|CHAIN|CLEAR|CLG|CLOSEIN|CLOSEOUT|CLS|CONT|DATA|DEF|DEFINT|DEFREAL|DEFSTR|DEG|DELETE|DIM|DRAW|DRAWR|EDIT|ELSE|END|ENT|ENV|ERASE|ERROR|EVERY|FOR|GOSUB|GOTO|IF|INK|INPUT|KEY|LET|LINE|LIST|LOAD|LOCATE|MEMORY|MERGE|MID$|MODE|MOVE|MOVER|NEXT|NEW|ON|ON BREAK|ON ERROR GOTO|ON SQ|OPENIN|OPENOUT|ORIGIN|OUT|PAPER|PEN|PLOT|PLOTR|POKE|PRINT|'|RAD|RANDOMIZE|READ|RELEASE|REM|RENUM|RESTORE|RESUME|RETURN|RUN|SAVE|SOUND|SPEED|STOP|SYMBOL|TAG|TAGOFF|TROFF|TRON|WAIT|WEND|WHILE|WIDTH|WINDOW|WRITE|ZONE|DI|EI|FILL|GRAPHICS|MASK|FRAME|CURSOR|?|ERL|FN|SPC|STEP|SWAP|?|?|TAB|THEN|TO|USING|>|=|>=|<|<>|<=|+|-|*|/|^|\\|AND|MOD|OR|XOR|NOT".split('|'), CPCF: Record<number, string> = {};
T('ABS ASC ATN CHR$ CINT COS CREAL EXP FIX FRE INKEY INP INT JOY LEN LOG LOG10 LOWER$ PEEK REMAIN SGN SIN SPACE$ SQ SQR STR$ TAN UNT UPPER$ VAL').forEach((w, i) => CPCF[i] = w); T('EOF ERR HIMEM INKEY$ PI RND TIME XPOS YPOS DERR').forEach((w, i) => CPCF[0x40 + i] = w); T('BIN$ DEC$ HEX$ INSTR LEFT$ MAX MIN POS RIGHT$ ROUND STRING$ TEST TESTR COPYCHR$ VPOS').forEach((w, i) => CPCF[0x71 + i] = w);
const real5 = (b: Bytes, i: number) => b[i + 4] ? +((((b[i + 3] & 127 | 128) * 2 ** 24 + (b[i + 2] << 16) + (b[i + 1] << 8) + b[i]) * 2 ** (b[i + 4] - 160)) * (b[i + 3] & 128 ? -1 : 1)).toPrecision(9) : 0;
export function locomotive(b: Bytes): string | undefined {
  const out: string[] = []; let p = 0, last = -1; while (p + 4 < b.length) { const n = u16(b, p), no = u16(b, p + 2); if (!n) break; if (n < 5 || p + n > b.length || no <= last) return out.length > 1 ? out.join('\n') : undefined; last = no; let s = `${no} `, q = false, i = p + 4; const e = p + n - 1;
    const word = (w: string) => { s += (/[A-Za-z0-9$%!")]$/.test(s) && /^[A-Z]/.test(w) ? ' ' : '') + w; }; let kw = false;
    for (; i < e; i++) { const c = b[i], was = kw; kw = false; if (c === 34) q = !q; if (q || c === 34) { if (was) s += ' '; s += c < 32 || c > 126 ? `{${c.toString(16).padStart(2, '0')}}` : String.fromCharCode(c); continue; }
      if (c === 1) { if (b[i + 1] !== 0x97 && b[i + 1] !== 0xc0) s += ':'; continue; }
      if (was && (c < 0x20 || (c > 0x40 && c < 0x5b) || c === 0x28 || c === 0x7c || c === 0xff || c === 0x23)) s += ' ';
      if (c >= 2 && c <= 13) { i += 3; let v = ''; while (i < e) { v += String.fromCharCode(b[i] & 127); if (b[i] & 128) break; i++; } s += v + (c === 2 ? '%' : c === 3 ? '$' : c === 4 ? '!' : ''); }
      else if (c >= 14 && c <= 24) s += c - 14; else if (c === 25) s += b[++i]; else if (c === 26) { s += (u16(b, i + 1) << 16 >> 16); i += 2; } else if (c === 27) { s += '&X' + u16(b, i + 1).toString(2); i += 2; } else if (c === 28) { s += '&' + u16(b, i + 1).toString(16).toUpperCase(); i += 2; } else if (c === 29 || c === 30) { s += u16(b, i + 1); i += 2; } else if (c === 31) { s += real5(b, i + 1); i += 5; }
      else if (c === 0x7c) { s += '|'; i += 2; while (i < e) { s += String.fromCharCode(b[i] & 127); if (b[i] & 128) break; i++; } }
      else if (c === 0xff) word(CPCF[b[++i]] ?? '?'); else if (c >= 128) { const w = CPC[c - 128] ?? '?'; word(w); kw = /[A-Z]$/.test(w) && c !== 0xe4; if (c === 0xc0 || c === 0xc5) { s += latin(b, i + 1, e - i - 1); break; } } else s += String.fromCharCode(c); }
    out.push(s.trimEnd()); p += n; } return out.length ? out.join('\n') : undefined;
}

const AS = 'REM|DATA|INPUT|COLOR|LIST|ENTER|LET|IF|FOR|NEXT|GOTO|GO TO|GOSUB|TRAP|BYE|CONT|COM|CLOSE|CLR|DEG|DIM|END|NEW|OPEN|LOAD|SAVE|STATUS|NOTE|POINT|XIO|ON|POKE|PRINT|RAD|READ|RESTORE|RETURN|RUN|STOP|POP|?|GET|PUT|GRAPHICS|PLOT|POSITION|DOS|DRAWTO|SETCOLOR|LOCATE|SOUND|LPRINT|CSAVE|CLOAD||ERROR- '.split('|'), AO = ',|$|:|;||GOTO|GOSUB| TO | STEP | THEN |#|<=|<>|>=|<|>|=|^|*|+|-|/| NOT | OR | AND |(|)|=|=|<=|<>|>=|<|>|=|+|-|(|(|(|(|(|,|STR$|CHR$|USR|ASC|VAL|LEN|ADR|ATN|COS|PEEK|SIN|RND|FRE|EXP|LOG|CLOG|SQR|SGN|ABS|INT|PADDLE|STICK|PTRIG|STRIG'.split('|');
const G8 = [...'♥├▕┘┤┐╱╲◢▗◣▝▘▔▁▖♣┌─┼●▄▏┬┴▌└'];
export const atascii = (c: number) => { c &= 127; return c < 27 ? G8[c] : c === 27 ? '⎋' : c === 28 ? '↑' : c === 29 ? '↓' : c === 30 ? '←' : c === 31 ? '→' : c === 96 ? '♦' : c === 123 ? '♠' : c === 125 ? '↰' : c === 126 ? '◀' : c === 127 ? '▶' : String.fromCharCode(c); };
export function atari(b: Bytes): string | undefined {
  if (u16(b, 0) !== 0 || b.length < 20) return; const vnt = u16(b, 2), vvt = u16(b, 6), stm = u16(b, 8), at = (a: number) => a - vnt + 14; if (vnt < 0x100 || vvt < vnt || stm < vvt || at(stm) > b.length) return; const vars: string[] = [], out: string[] = []; let v = '';
  for (let i = 14; i < at(vvt) && b[i]; i++) { v += String.fromCharCode(b[i] & 127); if (b[i] & 128) { vars.push(v); v = ''; } }
  for (let p = at(stm); p + 4 < b.length;) { const no = u16(b, p), n = b[p + 2]; if (no >= 32768 || n < 5) break; let s = `${no} `, i = p + 3; const e = Math.min(b.length, p + n);
    while (i < e) { const x = Math.min(e, p + b[i]), t = b[i + 1]; if (b[i] < 5 || t > 55) break; s += AS[t] + (AS[t] ? ' ' : ''); i += 2; if (t < 2 || t === 55) { while (i < x && b[i] !== 155) s += atascii(b[i++]); i = x; continue; }
      for (; i < x; i++) { const c = b[i]; if (c === 14) { s += bcd6(b, i + 1); i += 6; } else if (c === 15) { const l = b[i + 1]; s += `"${[...b.subarray(i + 2, i + 2 + l)].map(atascii).join('')}"`; i += 1 + l; } else if (c >= 128) { const w = vars[c - 128] ?? '?'; s += w.endsWith('(') ? w.slice(0, -1) : w; } else if (c === 22) break; else if (c >= 18) s += AO[c - 18] ?? '?'; } i = x; }
    out.push(s.trimEnd()); p += n; } return out.length ? out.join('\n') : undefined;
}
function bcd6(b: Bytes, i: number) { const e = (b[i] & 127) - 64; let d = 0; for (let k = 1; k < 6; k++) d += ((b[i + k] >> 4) * 10 + (b[i + k] & 15)) * 100 ** (e - k + 1); return `${b[i] & 128 ? '-' : ''}${+d.toPrecision(10)}`; }

const TI: Record<number, string> = {}; 'ELSE|::|!|IF|GO|GOTO|GOSUB|RETURN|DEF|DIM|END|FOR|LET|BREAK|UNBREAK|TRACE|UNTRACE|INPUT|DATA|RESTORE|RANDOMIZE|NEXT|READ|STOP|DELETE|REM|ON|PRINT|CALL|OPTION|OPEN|CLOSE|SUB|DISPLAY|IMAGE|ACCEPT|ERROR|WARNING|SUBEXIT|SUBEND|RUN|LINPUT'.split('|').forEach((w, i) => TI[0x81 + i] = w); 'THEN|TO|STEP|,|;|:|)|(|&||OR|AND|XOR|NOT|=|<|>|+|-|*|/|^'.split('|').forEach((w, i) => TI[0xb0 + i] = w); 'EOF|ABS|ATN|COS|EXP|INT|LOG|SGN|SIN|SQR|TAN|LEN|CHR$|RND|SEG$|POS|VAL|STR$|ASC|PI|REC|MAX|MIN|RPT$'.split('|').forEach((w, i) => TI[0xca + i] = w); 'NUMERIC|DIGIT|UALPHA|SIZE|ALL|USING|BEEP|ERASE|AT|BASE||VARIABLE|RELATIVE|INTERNAL|SEQUENTIAL|OUTPUT|UPDATE|APPEND|FIXED|PERMANENT|TAB|#|VALIDATE'.split('|').forEach((w, i) => TI[0xe8 + i] = w);
/** TI-99/4A: a table of line numbers first, highest line first, each with the address of its words. */
export function ti(b: Bytes): string | undefined {
  const chk = w16(b, 0), end = w16(b, 2), start = w16(b, 4), top = w16(b, 6); if (((end ^ start) & 0xffff) !== chk && (((end ^ start) ^ 0xffff) + 1 & 0xffff) !== chk || start > end || top < end) return; const n = (end - start + 1) / 4, at = (a: number) => a - start + 8, out: string[] = []; if (n !== Math.floor(n) || !n || n > 5000) return;
  for (let k = n - 1; k >= 0; k--) { const no = w16(b, 8 + k * 4), p = at(w16(b, 10 + k * 4)); if (p < 8 || p >= b.length) return; const e = Math.min(b.length, p + b[p - 1]); let s = `${no & 32767} `;
    for (let i = p; i < e && b[i]; i++) { const c = b[i]; if (c === 0xc7 || c === 0xc8) { const t = latin(b, i + 2, b[i + 1]); s += c === 0xc7 ? `"${t.replace(/"/g, '""')}"` : t; i += 1 + b[i + 1]; } else if (c === 0xc9) { s += w16(b, i + 1); i += 2; } else if (c < 128) s += String.fromCharCode(c); else { const t = TI[c] ?? '?'; s += /^[A-Z:]{2}/.test(t) && c < 0xca || c === 0xed || c === 0xf0 ? (s.endsWith(' ') ? '' : ' ') + t + ' ' : t; if (c === 0x9a || c === 0x83) { s += latin(b, i + 1, e - i - 1).replace(/\0.*$/s, ''); break; } } } out.push(s.trimEnd()); }
  return out.join('\n');
}
