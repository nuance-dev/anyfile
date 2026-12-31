import type { Open } from '../../core/types.ts';
import { show, track, type How } from './film.ts';

// 320 by 200 filled a 4:3 screen: its pixels were taller than wide.
const vga = (w: number, h: number) => (w === 320 && h === 200) || (w === 640 && h === 400) ? 5 / 6 : 1;
const KIND: Record<string, [string, How?]> = {
  fli: ['flic', { aspect: vga, ring: true }], flc: ['flic', { aspect: vga, ring: true }], 'dpaint-anm': ['anm', { aspect: vga }], smacker: ['smk', { aspect: vga }], bink: ['bink', { smooth: true }], roq: ['roq', { smooth: true }], 'quake2-cin': ['idcin'], 'delphine-cin': ['dsicin', { aspect: (w, h) => w === 320 && h <= 200 ? 5 / 6 : 1 }], vqa: ['wsvqa', { aspect: (w, h) => w === 320 && h <= 200 ? 5 / 6 : 1 }],
  'ea-tgv': ['ea', { aspect: vga, fps: 15 }], 'ea-tgq': ['ea', { smooth: true }], 'ea-dct': ['ea', { smooth: true }], 'ea-tqi': ['ea', { smooth: true }], 'ea-cmv': ['ea'], 'ea-mad': ['ea', { smooth: true }], 'ea-vp6': ['ea', { smooth: true }], 'interplay-mve': ['ipmovie', { aspect: vga }], 'wc3-mve': ['wc3movie', { aspect: (w, h) => w === 320 && h <= 200 ? 5 / 6 : 1 }],
  dxa: ['dxa', { aspect: (w, h) => w === 640 && h === 200 ? 5 / 12 : vga(w, h) }], vmd: ['vmd', { aspect: vga }], 'psx-str': ['psxstr', { smooth: true }], 'psx-xa': ['psxstr'], 'maxis-xa': ['xa'], thp: ['thp', { smooth: true }], nuv: ['nuv', { smooth: true }], 'sega-film': ['film_cpk', { smooth: true }], amv: ['avi', { smooth: true }], 'mtv-player': ['mtv', { smooth: true }],
  'bethesda-vid': ['bethsoftvid', { aspect: vga }], '4xm': ['4xm', { smooth: true }], 'creature-avs': ['avs', { aspect: (w, h) => w > 300 && w <= 320 && h > 190 && h <= 200 ? 5 / 6 : 1 }], siff: ['siff'], sol: ['sol'], cdxl: ['cdxl'], rl2: ['rl2', { aspect: vga }], jv: ['jv', { aspect: vga }], gdv: ['gdv'], bfi: ['bfi', { aspect: (w, h) => w === 320 && h <= 200 ? 5 / 6 : 1 }], bmv: ['bmv'], dfa: ['dfa', { aspect: vga }],
  c93: ['c93'], 'tiertex-seq': ['tiertexseq'], tmv: ['tmv', { aspect: vga }], smush: ['smush', { aspect: vga }], yop: ['yop'], paf: ['paf'], 'alg-mm': ['mm'], 'sgi-movie': ['mv'], 'acorn-replay': ['rpl'], smjpeg: ['smjpeg', { smooth: true }], moflex: ['moflex', { smooth: true, pairs: true }],
};
const open: Open = async (id, input) => {
  const { bytes, name } = input;
  if (id === 'mng' || id === 'jng') { const { default: read } = await import('./mng.ts'); return read(id, bytes).catch(() => { throw new Error(id === 'mng' ? 'This animation is damaged' : 'This image is damaged'); }); }
  if (id === 'asciicast' || id === 'ttyrec') { const { default: read } = await import('./terminal.ts'); return read(id, bytes).catch(() => { throw new Error('This recording is damaged'); }); }
  if (id === 'cdg') return show(bytes, 'cdg', { gap: 40, sound: async () => { const base = name.replace(/\.[^.]*$/, ''); for (const e of ['mp3', 'MP3', 'Mp3']) { const b = await input.sibling(`${base}.${e}`); if (b) return track(b, 'mp3'); } return null; } });
  const k = KIND[id]; if (!k) throw new Error('Not a film'); return show(bytes, k[0], k[1]);
};
export default open;
