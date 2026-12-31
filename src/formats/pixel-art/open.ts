import { decodeText } from '../../core/bytes.ts';
import type { Input, Open, Opened } from '../../core/types.ts';
import { aseprite } from './ase.ts';
import { dragon, dragonSheet, spriter } from './bones.ts';
import { edge, gale, pixelorama, pixilart, piskel, pkm, pyxelEdit, pyxres, spritemate, spritepad } from './editors.ts';
import { air, colours, ninePatch, sff } from './game.ts';
import { spine } from './spine.ts';
import { cocos, darkAnim, darkFunction, easel, egret, gdx, godot, packed, show, starling, unity, type Atlas } from './sheet.ts';

const base = (n: string) => n.slice(0, n.lastIndexOf('.') < 0 ? n.length : n.lastIndexOf('.'));
const sheet = (f: (t: string) => Atlas) => (i: Input) => show(f(decodeText(i.bytes)), i), json = (f: (d: Record<string, any>) => Atlas) => sheet(t => f(JSON.parse(t.replace(/^\ufeff/, ''))));
const READ: Record<string, (i: Input) => Promise<Opened> | Opened> = {
  aseprite: i => aseprite(i.bytes), piskel: i => piskel(i.bytes), pixilart: i => pixilart(i.bytes), 'pyxel-edit': i => pyxelEdit(i.bytes), pixelorama: i => pixelorama(i.bytes), graphicsgale: i => gale(i.bytes), edge: i => edge(i.bytes), grafx2: i => pkm(i.bytes),
  'sprite-json': json(packed), paper2d: json(packed), 'egret-sheet': json(egret), 'starling-atlas': sheet(starling), 'gdx-atlas': sheet(gdx), 'cocos-plist': sheet(cocos), 'unity-tpsheet': sheet(unity), 'godot-tpsheet': json(godot), 'darkfunction-sprites': sheet(darkFunction), 'darkfunction-anim': darkAnim,
  'easeljs-sheet': json(easel), 'mugen-sff': sff, 'mugen-air': air, 'nine-patch': ninePatch,
  'hex-palette': i => colours(decodeText(i.bytes).match(/[\da-f]{6}/gi) ?? [], base(i.name)), 'paintnet-palette': i => { const t = decodeText(i.bytes); return colours((t.replace(/;.*$/gm, '').match(/^\s*[\da-f]{8}\s*$/gim) ?? []).map(s => s.trim().slice(2)), /palette name:\s*(.+)/i.exec(t)?.[1].trim() || base(i.name)); },
  'dragonbones-sheet': json(dragonSheet), dragonbones: dragon, spriter, spine: i => spine(JSON.parse(decodeText(i.bytes).replace(/^\ufeff/, '')), i),
  pyxres: async i => pyxres(i.bytes, await i.sibling(`${base(i.name)}.pyxpal`)), spritemate: i => spritemate(i.bytes), spritepad: i => spritepad(i.bytes),
};
const open: Open = (id, input) => READ[id](input);
export default open;
