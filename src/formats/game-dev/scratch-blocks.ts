// Scripts drawn as the blocks people snapped together. One table serves all three generations of the file.
import { esc } from '../../core/bytes.ts';
import type { J } from './kit.ts';

type Shape = 's' | 'h' | 'c' | 'e' | 'f' | 'r' | 'b';   // stack, hat, C, C with else, final, round value, yes or no
/** Newer name | older name | shape | words. {X} takes a value, {X:m} a choice, {X:b} a condition. */
const TABLE = `
motion_movesteps|forward:|s|move {STEPS} steps
motion_turnright|turnRight:|s|turn ↻ {DEGREES} degrees
motion_turnleft|turnLeft:|s|turn ↺ {DEGREES} degrees
motion_pointindirection|heading:|s|point in direction {DIRECTION}
motion_pointtowards|pointTowards:|s|point towards {TOWARDS:m}
motion_gotoxy|gotoX:y:|s|go to x: {X} y: {Y}
motion_goto|gotoSpriteOrMouse:|s|go to {TO:m}
motion_glidesecstoxy|glideSecs:toX:y:elapsed:from:|s|glide {SECS} secs to x: {X} y: {Y}
motion_glideto||s|glide {SECS} secs to {TO:m}
motion_changexby|changeXposBy:|s|change x by {DX}
motion_setx|xpos:|s|set x to {X}
motion_changeyby|changeYposBy:|s|change y by {DY}
motion_sety|ypos:|s|set y to {Y}
motion_ifonedgebounce|bounceOffEdge|s|if on edge, bounce
motion_setrotationstyle|setRotationStyle|s|set rotation style {STYLE:m}
motion_xposition|xpos|r|x position
motion_yposition|ypos|r|y position
motion_direction|heading|r|direction
looks_sayforsecs|say:duration:elapsed:from:|s|say {MESSAGE} for {SECS} seconds
looks_say|say:|s|say {MESSAGE}
looks_thinkforsecs|think:duration:elapsed:from:|s|think {MESSAGE} for {SECS} seconds
looks_think|think:|s|think {MESSAGE}
looks_show|show|s|show
looks_hide|hide|s|hide
looks_switchcostumeto|lookLike:|s|switch costume to {COSTUME:m}
looks_nextcostume|nextCostume|s|next costume
looks_switchbackdropto|startScene|s|switch backdrop to {BACKDROP:m}
looks_switchbackdroptoandwait|startSceneAndWait|s|switch backdrop to {BACKDROP:m} and wait
looks_nextbackdrop|nextScene|s|next backdrop
|showBackground:|s|switch to background {BACKDROP:m}
|nextBackground|s|next background
looks_changeeffectby|changeGraphicEffect:by:|s|change {EFFECT:m} effect by {CHANGE}
looks_seteffectto|setGraphicEffect:to:|s|set {EFFECT:m} effect to {VALUE}
looks_cleargraphiceffects|filterReset|s|clear graphic effects
looks_changesizeby|changeSizeBy:|s|change size by {CHANGE}
looks_setsizeto|setSizeTo:|s|set size to {SIZE} %
looks_gotofrontback||s|go to {FRONT_BACK:m} layer
|comeToFront|s|go to front layer
looks_goforwardbackwardlayers||s|go {FORWARD_BACKWARD:m} {NUM} layers
|goBackByLayers:|s|go back {NUM} layers
looks_costumenumbername||r|costume {NUMBER_NAME:m}
looks_backdropnumbername||r|backdrop {NUMBER_NAME:m}
|costumeIndex|r|costume number
|sceneName|r|backdrop name
|backgroundIndex|r|backdrop number
looks_size|scale|r|size
sound_play|playSound:|s|start sound {SOUND_MENU:m}
sound_playuntildone|doPlaySoundAndWait|s|play sound {SOUND_MENU:m} until done
sound_stopallsounds|stopAllSounds|s|stop all sounds
sound_changeeffectby||s|change {EFFECT:m} effect by {VALUE}
sound_seteffectto||s|set {EFFECT:m} effect to {VALUE}
sound_cleareffects||s|clear sound effects
sound_changevolumeby|changeVolumeBy:|s|change volume by {VOLUME}
sound_setvolumeto|setVolumeTo:|s|set volume to {VOLUME} %
sound_volume|volume|r|volume
music_playDrumForBeats|playDrum|s|play drum {DRUM:m} for {BEATS} beats
music_restForBeats|rest:elapsed:from:|s|rest for {BEATS} beats
music_playNoteForBeats|noteOn:duration:elapsed:from:|s|play note {NOTE} for {BEATS} beats
music_setInstrument|instrument:|s|set instrument to {INSTRUMENT:m}
music_setTempo|setTempoTo:|s|set tempo to {TEMPO}
music_changeTempo|changeTempoBy:|s|change tempo by {TEMPO}
music_getTempo|tempo|r|tempo
pen_clear|clearPenTrails|s|erase all
pen_stamp|stampCostume|s|stamp
pen_penDown|putPenDown|s|pen down
pen_penUp|putPenUp|s|pen up
pen_setPenColorToColor|penColor:|s|set pen color to {COLOR}
pen_changePenColorParamBy||s|change pen {COLOR_PARAM:m} by {VALUE}
pen_setPenColorParamTo||s|set pen {COLOR_PARAM:m} to {VALUE}
pen_changePenHueBy|changePenHueBy:|s|change pen color by {HUE}
pen_setPenHueToNumber|setPenHueTo:|s|set pen color to {HUE}
pen_changePenShadeBy|changePenShadeBy:|s|change pen shade by {SHADE}
pen_setPenShadeToNumber|setPenShadeTo:|s|set pen shade to {SHADE}
pen_changePenSizeBy|changePenSizeBy:|s|change pen size by {SIZE}
pen_setPenSizeTo|penSize:|s|set pen size to {SIZE}
event_whenflagclicked|whenGreenFlag|h|when ⚑ clicked
event_whenkeypressed|whenKeyPressed|h|when {KEY_OPTION:m} key pressed
event_whenthisspriteclicked|whenClicked|h|when this sprite clicked
event_whenstageclicked||h|when stage clicked
event_whenbackdropswitchesto|whenSceneStarts|h|when backdrop switches to {BACKDROP:m}
event_whengreaterthan|whenSensorGreaterThan|h|when {WHENGREATERTHANMENU:m} > {VALUE}
event_whenbroadcastreceived|whenIReceive|h|when I receive {BROADCAST_OPTION:m}
event_broadcast|broadcast:|s|broadcast {BROADCAST_INPUT:m}
event_broadcastandwait|doBroadcastAndWait|s|broadcast {BROADCAST_INPUT:m} and wait
control_wait|wait:elapsed:from:|s|wait {DURATION} seconds
control_repeat|doRepeat|c|repeat {TIMES}
control_forever|doForever|c|forever
control_if|doIf|c|if {CONDITION:b} then
control_if_else|doIfElse|e|if {CONDITION:b} then
control_wait_until|doWaitUntil|s|wait until {CONDITION:b}
control_repeat_until|doUntil|c|repeat until {CONDITION:b}
|doForeverIf|c|forever if {CONDITION:b}
control_while||c|while {CONDITION:b}
control_for_each||c|for each {VARIABLE:m} in {VALUE}
control_stop|stopScripts|f|stop {STOP_OPTION:m}
|doReturn|f|stop this script
|stopAll|f|stop all
control_start_as_clone|whenCloned|h|when I start as a clone
control_create_clone_of|createCloneOf|s|create clone of {CLONE_OPTION:m}
control_delete_this_clone|deleteClone|f|delete this clone
sensing_touchingobject|touching:|b|touching {TOUCHINGOBJECTMENU:m} ?
sensing_touchingcolor|touchingColor:|b|touching color {COLOR} ?
sensing_coloristouchingcolor|color:sees:|b|color {COLOR} is touching {COLOR2} ?
sensing_distanceto|distanceTo:|r|distance to {DISTANCETOMENU:m}
sensing_askandwait|doAsk|s|ask {QUESTION} and wait
sensing_answer|answer|r|answer
sensing_keypressed|keyPressed:|b|key {KEY_OPTION:m} pressed?
sensing_mousedown|mousePressed|b|mouse down?
sensing_mousex|mouseX|r|mouse x
sensing_mousey|mouseY|r|mouse y
sensing_setdragmode||s|set drag mode {DRAG_MODE:m}
sensing_loudness|soundLevel|r|loudness
sensing_timer|timer|r|timer
sensing_resettimer|timerReset|s|reset timer
sensing_of|getAttribute:of:|r|{PROPERTY:m} of {OBJECT:m}
sensing_current|timeAndDate|r|current {CURRENTMENU:m}
sensing_dayssince2000|timestamp|r|days since 2000
sensing_username|getUserName|r|username
|sensor:|r|{SENSOR:m} sensor value
|sensorPressed:|b|sensor {SENSOR:m} ?
|isLoud|b|loud?
videoSensing_videoOn|senseVideoMotion|r|video {ATTRIBUTE:m} on {SUBJECT:m}
videoSensing_videoToggle|setVideoState|s|turn video {VIDEO_STATE:m}
videoSensing_setVideoTransparency|setVideoTransparency|s|set video transparency to {TRANSPARENCY}
operator_add|+|r|{NUM1} + {NUM2}
operator_subtract|-|r|{NUM1} - {NUM2}
operator_multiply|*|r|{NUM1} * {NUM2}
operator_divide|/|r|{NUM1} / {NUM2}
operator_random|randomFrom:to:|r|pick random {FROM} to {TO}
operator_gt|>|b|{OPERAND1} > {OPERAND2}
operator_lt|<|b|{OPERAND1} < {OPERAND2}
operator_equals|=|b|{OPERAND1} = {OPERAND2}
operator_and|&|b|{OPERAND1:b} and {OPERAND2:b}
operator_or|\u0001|b|{OPERAND1:b} or {OPERAND2:b}
operator_not|not|b|not {OPERAND:b}
operator_join|concatenate:with:|r|join {STRING1} {STRING2}
operator_letter_of|letter:of:|r|letter {LETTER} of {STRING}
operator_length|stringLength:|r|length of {STRING}
operator_contains||b|{STRING1} contains {STRING2} ?
operator_mod|%|r|{NUM1} mod {NUM2}
operator_round|rounded|r|round {NUM}
operator_mathop|computeFunction:of:|r|{OPERATOR:m} of {NUM}
data_setvariableto|setVar:to:|s|set {VARIABLE:m} to {VALUE}
data_changevariableby|changeVar:by:|s|change {VARIABLE:m} by {VALUE}
data_showvariable|showVariable:|s|show variable {VARIABLE:m}
data_hidevariable|hideVariable:|s|hide variable {VARIABLE:m}
data_addtolist|append:toList:|s|add {ITEM} to {LIST:m}
data_deleteoflist|deleteLine:ofList:|s|delete {INDEX} of {LIST:m}
data_deletealloflist||s|delete all of {LIST:m}
data_insertatlist|insert:at:ofList:|s|insert {ITEM} at {INDEX} of {LIST:m}
data_replaceitemoflist|setLine:ofList:to:|s|replace item {INDEX} of {LIST:m} with {ITEM}
data_itemoflist|getLine:ofList:|r|item {INDEX} of {LIST:m}
data_itemnumoflist||r|item # of {ITEM} in {LIST:m}
data_lengthoflist|lineCountOfList:|r|length of {LIST:m}
data_listcontainsitem|list:contains:|b|{LIST:m} contains {ITEM} ?
data_showlist|showList:|s|show list {LIST:m}
data_hidelist|hideList:|s|hide list {LIST:m}`;
interface Spec { op: string; shape: Shape; words: string }
const NEW = new Map<string, Spec>(), OLD = new Map<string, Spec>();
for (const l of TABLE.trim().split('\n')) { const [a, b, shape, words] = l.split('|'), s = { op: a || '', shape: shape as Shape, words }; if (a) NEW.set(a, s); if (b) OLD.set(b === '\u0001' ? '|' : b, s); }
const HUES: Record<string, [string, string]> = { motion: ['#4c97ff', '#3373cc'], looks: ['#9966ff', '#774dcb'], sound: ['#cf63cf', '#bd42bd'], event: ['#ffbf00', '#cc9900'], control: ['#ffab19', '#cf8b17'], sensing: ['#5cb1d6', '#2e8eb8'], operator: ['#59c059', '#389438'], data: ['#ff8c1a', '#db6e00'], list: ['#ff661a', '#e64d00'], own: ['#ff6680', '#ff3355'], more: ['#0fbd8c', '#0b8e69'] };
const OLDHUE: Record<string, string> = { showBackground: 'looks', nextBackground: 'looks', comeToFront: 'looks', goBackByLayers: 'looks', costumeIndex: 'looks', sceneName: 'looks', backgroundIndex: 'looks', doForeverIf: 'control', doReturn: 'control', stopAll: 'control', sensor: 'sensing', sensorPressed: 'sensing', isLoud: 'sensing' };

/** One block, ready to be drawn. */
export interface Block { shape: Shape; hue: string; parts: Part[]; stacks?: Block[][] }
type Part = string | { block: Block } | { say: string; as: 'pill' | 'menu' | 'colour' } | { empty: 'b' } | { own: Part[] };
const NICE: Record<string, string> = { _mouse_: 'mouse-pointer', _edge_: 'edge', _random_: 'random position', _myself_: 'myself', _stage_: 'Stage' }, nice = (v: unknown) => NICE[String(v)] ?? String(v ?? '');
const fillIn = (words: string, get: (n: string, how: string) => Part): Part[] => words.split(/(\{\w+(?::\w)?\})/).filter(s => s.trim()).map(s => { const m = /^\{(\w+)(?::(\w))?\}$/.exec(s); return m ? get(m[1], m[2] ?? '') : s.trim(); });
const hueOf = (op: string) => { const k = op.split('_')[0]; return /^data_.*list/.test(op) ? 'list' : k in HUES ? k : 'more'; };
/** Custom blocks: "jump %n times %b". */
const custom = (code: string, args: Part[]): Part[] => { let k = 0; return code.split(/(?<!\\)(%[nbs])/).filter(s => s.trim()).map(s => /^%[nbs]$/.test(s) ? args[k++] ?? { say: '', as: 'pill' } : s.replace(/\\%/g, '%').trim()); };

export function fromNew(blocks: J): { x: number; y: number; list: Block[] }[] {
  let left = 20000;
  const value = (v: unknown, how: string): Part => {
    if (Array.isArray(v)) { const [k, s] = v; if (k === 12 || k === 13) return { block: { shape: 'r', hue: k === 12 ? 'data' : 'list', parts: [String(s)] } }; return { say: nice(s), as: k === 9 ? 'colour' : k === 11 ? 'menu' : 'pill' }; }
    const b = typeof v === 'string' ? blocks[v] : null; if (!b) return how === 'b' ? { empty: 'b' } : { say: '', as: 'pill' }; if (Array.isArray(b)) return value(b, how); const f = Object.values(b.fields ?? {}) as unknown[][];
    if (b.shadow && f.length && !NEW.has(b.opcode)) return { say: nice(f[0][0]), as: /^(math_|text$|note$|colour_)/.test(b.opcode) ? b.opcode.startsWith('colour') ? 'colour' : 'pill' : 'menu' }; const q = block(b); return q ? { block: q } : { say: '', as: 'pill' };
  };
  const input = (b: J, n: string, how: string): Part => { const f = b.fields?.[n], i = b.inputs?.[n]; if (f) return { say: nice(f[0]), as: 'menu' }; if (!i) return how === 'b' ? { empty: 'b' } : { say: '', as: 'pill' }; return value(i[1], how); };
  const chain = (id: unknown): Block[] => { const out: Block[] = [], seen = new Set<unknown>(); while (typeof id === 'string' && blocks[id] && !seen.has(id) && left > 0) { seen.add(id); const b = block(blocks[id]); if (b) out.push(b); id = blocks[id].next; } return out; };
  const block = (b: J): Block | null => {
    if (left-- <= 0 || typeof b.opcode !== 'string') return null; const s = NEW.get(b.opcode), sub = ['SUBSTACK', 'SUBSTACK2'].map(n => b.inputs?.[n]?.[1]);
    if (s) return { shape: s.shape === 'f' && b.mutation?.hasnext === 'true' ? 's' : s.shape, hue: hueOf(b.opcode), parts: fillIn(s.words, (n, h) => input(b, n, h)), stacks: s.shape === 'c' ? [chain(sub[0])] : s.shape === 'e' ? [chain(sub[0]), chain(sub[1])] : undefined };
    if (b.opcode === 'data_variable' || b.opcode === 'data_listcontents') return { shape: 'r', hue: b.opcode === 'data_variable' ? 'data' : 'list', parts: [String(Object.values(b.fields ?? {}).map((f: any) => f[0])[0] ?? '')] };
    if (/^argument_reporter/.test(b.opcode)) return { shape: b.opcode.endsWith('boolean') ? 'b' : 'r', hue: 'own', parts: [String(b.fields?.VALUE?.[0] ?? '')] };
    const ids = (m: J | undefined, k: string): string[] => { try { return JSON.parse(m?.[k] ?? '[]'); } catch { return []; } };
    if (b.opcode === 'procedures_call') { let k = 0; const at = ids(b.mutation, 'argumentids'), kinds = [...String(b.mutation?.proccode ?? '').matchAll(/(?<!\\)%([nbs])/g)].map(m => m[1]); return { shape: 's', hue: 'own', parts: custom(String(b.mutation?.proccode ?? ''), at.map(n => input(b, n, kinds[k++] === 'b' ? 'b' : ''))) }; }
    if (b.opcode === 'procedures_definition') { const p = blocks[b.inputs?.custom_block?.[1]], names = ids(p?.mutation, 'argumentnames'), code = String(p?.mutation?.proccode ?? ''), kinds = [...code.matchAll(/(?<!\\)%([nbs])/g)].map(m => m[1]); return { shape: 'h', hue: 'own', parts: ['define', { own: custom(code, names.map((n, k) => ({ block: { shape: kinds[k] === 'b' ? 'b' : 'r', hue: 'own', parts: [n] } }))) }] }; }
    const words = b.opcode.replace(/^[^_]*_/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase(), parts: Part[] = [words, ...Object.keys(b.fields ?? {}).map(n => input(b, n, '')), ...Object.keys(b.inputs ?? {}).filter(n => !/^SUBSTACK/.test(n)).map(n => input(b, n, ''))];
    return { shape: sub[0] ? 'c' : b.topLevel && /^when/.test(words) ? 'h' : b.parent && !Object.values(blocks).some((q: any) => q?.next && blocks[q.next] === b) && !b.next && !sub[0] ? 'r' : 's', hue: 'more', parts, stacks: sub[0] ? [chain(sub[0])] : undefined };
  };
  const out: { x: number; y: number; list: Block[] }[] = []; for (const [id, b] of Object.entries(blocks) as [string, any][]) { if (Array.isArray(b)) { if (b.length > 4) out.push({ x: b[3], y: b[4], list: [{ shape: 'r', hue: b[0] === 12 ? 'data' : 'list', parts: [String(b[1])] }] }); } else if (b?.topLevel && !b.shadow) out.push({ x: b.x ?? 0, y: b.y ?? 0, list: chain(id) }); } return out;
}
export function fromOld(scripts: unknown): { x: number; y: number; list: Block[] }[] {
  let left = 20000; const stack = (v: unknown): Block[] => Array.isArray(v) ? v.map(block).filter(b => b !== null) : [];
  const value = (v: unknown, how: string): Part => { if (Array.isArray(v)) { const b = block(v); return b ? { block: b } : { empty: 'b' }; } if (how === 'b') return { empty: 'b' }; return { say: nice(v === false ? '' : v), as: how === 'm' ? 'menu' : 'pill' }; };
  const block = (v: unknown): Block | null => {
    if (!Array.isArray(v) || left-- <= 0) return null; let [op, ...a] = v as [string, ...unknown[]]; if (typeof op !== 'string') return null;
    if (op === 'EventHatMorph') { op = a[0] === 'Scratch-StartClicked' ? 'whenGreenFlag' : 'whenIReceive'; } else if (op === 'KeyEventHatMorph') op = 'whenKeyPressed'; else if (op === 'MouseClickEventHatMorph') op = 'whenClicked';
    if (op === 'readVariable') return { shape: 'r', hue: 'data', parts: [String(a[0])] }; if (op === 'contentsOfList:') return { shape: 'r', hue: 'list', parts: [String(a[0])] }; if (op === 'getParam') return { shape: a[1] === 'b' ? 'b' : 'r', hue: 'own', parts: [String(a[0])] };
    if (op === 'changeVariable') { op = a[1] === 'changeVar:by:' ? 'changeVar:by:' : 'setVar:to:'; a = [a[0], a[2]]; } if (op === 'setVar:to:' || op === 'changeVar:by:') return { shape: 's', hue: 'data', parts: [op[0] === 's' ? 'set' : 'change', { say: String(a[0]), as: 'menu' }, op[0] === 's' ? 'to' : 'by', value(a[1], '')] };
    if (op === 'call') { const kinds = [...String(a[0]).matchAll(/(?<!\\)%([nbs])/g)].map(m => m[1]); return { shape: 's', hue: 'own', parts: custom(String(a[0]), a.slice(1).map((x, k) => value(x, kinds[k] === 'b' ? 'b' : ''))) }; } if (op === 'procDef') { const kinds = [...String(a[0]).matchAll(/(?<!\\)%([nbs])/g)].map(m => m[1]); return { shape: 'h', hue: 'own', parts: ['define', { own: custom(String(a[0]), (a[1] as unknown[] ?? []).map((n, k) => ({ block: { shape: kinds[k] === 'b' ? 'b' : 'r', hue: 'own', parts: [String(n)] } }))) }] }; }
    const s = OLD.get(op); if (!s) return { shape: 's', hue: 'more', parts: [op.replace(/[:.]/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().trim(), ...a.filter(x => typeof x !== 'object').map(x => value(x, ''))] };
    let k = 0; const parts = fillIn(s.words, (n, h) => /^COLOR/.test(n) && typeof a[k] === 'number' ? { say: '#' + (Number(a[k++]) & 0xffffff).toString(16).padStart(6, '0'), as: 'colour' } : value(a[k++], h)); return { shape: s.shape, hue: s.op ? hueOf(s.op) : OLDHUE[op.replace(/:.*/, '')] ?? 'more', parts, stacks: s.shape === 'c' ? [stack(a[k])] : s.shape === 'e' ? [stack(a[k]), stack(a[k + 1])] : undefined };
  };
  return Array.isArray(scripts) ? scripts.filter(Array.isArray).map(s => { const p = s[0] && typeof s[0] === 'object' ? s[0] as { x?: number; y?: number } : null; return p && 'x' in p ? { x: Number(p.x) || 0, y: Number(p.y) || 0, list: stack(s[1]) } : { x: Number(s[0]) || 0, y: Number(s[1]) || 0, list: stack(s[2]) }; }) : [];
}

/* Drawing. Every piece says how large it is before it is placed. */
interface Box { w: number; h: number; at(x: number, y: number): string }
const wideOf = (s: string) => { let w = 0; for (const c of s) w += /[\u1100-\uffff]/.test(c) || c.length > 1 ? 13 : /[ilj.,:;'!|I]/.test(c) ? 3.6 : /[ frt()\-"[\]]/.test(c) ? 4.6 : /[mwMW@%]/.test(c) ? 10.6 : /[A-Z]/.test(c) ? 8.5 : 7; return w; };
const say = (s: string, c = '#fff'): Box => { if (s.length > 200) s = s.slice(0, 199) + '…'; const w = wideOf(s); return { w, h: 16, at: (x, y) => `<text x="${(x + w / 2).toFixed(1)}" y="${(y + 12.4).toFixed(1)}" fill="${c}" text-anchor="middle">${esc(s)}</text>` }; };
const pillPath = (x: number, y: number, w: number, h: number) => `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h}" rx="${h / 2}"`, hexPath = (x: number, y: number, w: number, h: number) => `<path d="M${(x + h / 2).toFixed(1)} ${y}h${(w - h).toFixed(1)}l${h / 2} ${h / 2}l${-h / 2} ${h / 2}h${(h - w).toFixed(1)}l${-h / 2} ${-h / 2}z"`;
const row = (ps: Part[], hue: string): Box => { const b = ps.map(p => part(p, hue)), w = b.reduce((a, q) => a + q.w, 0) + 8 * Math.max(0, b.length - 1), h = Math.max(16, ...b.map(q => q.h)); return { w, h, at: (x, y) => { let s = ''; for (const q of b) { s += q.at(x, y + (h - q.h) / 2); x += q.w + 8; } return s; } }; };
function part(p: Part, hue: string): Box {
  const [c, d] = HUES[hue]; if (typeof p === 'string') return say(p); if ('block' in p) return round(p.block); if ('empty' in p) return { w: 48, h: 32, at: (x, y) => `${hexPath(x, y, 48, 32)} fill="${d}"/>` };
  if ('own' in p) { const r = row(p.own, 'own'), w = r.w + 24, h = r.h + 20; return { w, h, at: (x, y) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${HUES.own[0]}" stroke="${HUES.own[1]}"/>${r.at(x + 12, y + 10)}` }; }
  if (p.as === 'colour' && /^#[\da-f]{6}$/i.test(p.say)) return { w: 40, h: 32, at: (x, y) => `${pillPath(x, y, 40, 32)} fill="${p.say}" stroke="${d}"/>` };
  const t = say(p.as === 'menu' ? p.say : p.say, p.as === 'menu' ? '#fff' : '#575e75'), w = Math.max(40, t.w + (p.as === 'menu' ? 40 : 24)); return { w, h: 32, at: (x, y) => p.as === 'menu' ? `${pillPath(x, y, w, 32)} fill="${c}" stroke="${d}"/>${t.at(x + (w - 14 - t.w) / 2, y + 8)}<path d="M${(x + w - 21).toFixed(1)} ${y + 14}h9l-4.500 5z" fill="#fff"/>` : `${pillPath(x, y, w, 32)} fill="#fff" stroke="${d}"/>${t.at(x + (w - t.w) / 2, y + 8)}` };
}
function round(b: Block): Box { const r = row(b.parts, b.hue), [c, d] = HUES[b.hue], h = Math.max(32, r.h + 8), pad = b.shape === 'b' ? h / 2 + 2 : Math.max(12, typeof b.parts[0] === 'string' ? h / 2 - 2 : 6), w = Math.max(48, r.w + pad * 2); return { w, h, at: (x, y) => `${b.shape === 'b' ? hexPath(x, y, w, h) : pillPath(x, y, w, h)} fill="${c}" stroke="${d}"/>${r.at(x + (w - r.w) / 2, y + (h - r.h) / 2)}` }; }
const NOTCH = 'c2 0 3 1 4 2l4 4c1 1 2 2 4 2h12c2 0 3-1 4-2l4-4c1-1 2-2 4-2', BACK = 'c-2 0-3 1-4 2l-4 4c-1 1-2 2-4 2h-12c-2 0-3-1-4-2l-4-4c-1-1-2-2-4-2';
function solid(b: Block): Box {
  if (b.shape === 'r' || b.shape === 'b') return round(b); const r = row(b.parts, b.hue), [c, d] = HUES[b.hue], hat = b.shape === 'h', top = Math.max(48, r.h + 16) + (hat ? 8 : 0), w = Math.max(hat ? 108 : b.stacks ? 160 : 64, r.w + 24), foot = b.shape === 'f' ? `H4` : `H48${BACK}H4`, inner = (b.stacks ?? []).map(pile);
  const lead = hat ? 'M0 0c25-22 71-22 96 0' : `M0 4a4 4 0 0 1 4-4h8${NOTCH}`; let path = `${lead}H${w - 4}a4 4 0 0 1 4 4V${top - 4}a4 4 0 0 1-4 4`, y = top, body = r.at(12, hat ? (top - r.h) / 2 : (top - r.h) / 2), under = '';
  inner.forEach((k, i) => { const h = Math.max(24, k.h); path += `H64${BACK}H20a4 4 0 0 0-4 4v${h - 8}a4 4 0 0 0 4 4h8${NOTCH}`; under += k.at(16, y); y += h; const f = i < inner.length - 1 ? 40 : 32; if (i < inner.length - 1) body += say('else').at(12, y + 11); path += `H${w - 4}a4 4 0 0 1 4 4v${f - 8}a4 4 0 0 1-4 4`; y += f; });
  return { w: Math.max(w, ...inner.map(k => k.w + 16)), h: y, at: (X, Y) => `<g transform="translate(${X.toFixed(1)} ${Y.toFixed(1)})"><path d="${path}${foot}a4 4 0 0 1-4-4z" fill="${c}" stroke="${d}"/>${body}${under}</g>` };
}
const pile = (list: Block[]): Box => { const b = list.map(solid), w = Math.max(0, ...b.map(k => k.w)), h = b.reduce((a, k) => a + k.h, 0); return { w, h, at: (x, y) => { let s = ''; for (const k of b) { s += k.at(x, y); y += k.h; } return s; } }; };
/** All scripts of one character, where they lie on its page. Scripts that lie on top of each other are moved apart. */
export function sheet(scripts: { x: number; y: number; list: Block[] }[]): { w: number; h: number; svg: string } | null {
  const on = scripts.filter(s => s.list.length).map(s => ({ ...s, b: pile(s.list), hat: s.list[0].shape === 'h' ? 20 : 0 })).sort((a, b) => a.y - b.y || a.x - b.x); if (!on.length) return null; const x0 = Math.min(...on.map(s => s.x)), put: { x: number; y: number; w: number; h: number }[] = []; let out = '', w = 0, h = 0;
  for (const s of on) { const x = Math.min(6000, s.x - x0) + 24; let y = Math.max(24, Math.min(put.length ? s.y - on[0].y + 24 : 24, 60000)) + s.hat; for (let k = 0; k < 400; k++) { const o = put.find(p => x < p.x + p.w + 16 && x + s.b.w + 16 > p.x && y - s.hat < p.y + p.h + 24 && y + s.b.h + 24 > p.y); if (!o) break; y = o.y + o.h + 32 + s.hat; } put.push({ x, y, w: s.b.w, h: s.b.h }); out += s.b.at(x, y); w = Math.max(w, x + s.b.w + 24); h = Math.max(h, y + s.b.h + 32); }
  return { w: Math.ceil(w), h: Math.ceil(h), svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.ceil(w)} ${Math.ceil(h)}"><g font-family="Helvetica Neue,Helvetica,Arial,sans-serif" font-size="12.500" font-weight="600">${out}</g></svg>` };
}
