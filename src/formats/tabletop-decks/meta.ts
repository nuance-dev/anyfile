import type { Meta } from '../../core/types.ts';

const root = (b: Uint8Array) => new TextDecoder().decode(b.subarray(0, 2048))
  .replace(/^\s*<\?xml\s[^>]*\?>/, '').trimStart();

export default [
  { id: 'cockatrice-deck', name: 'Cockatrice deck', ext: ['cod'], group: 'game',
    sniff: b => /^<cockatrice_deck[\s>]/.test(root(b)) },
  { id: 'octgn-deck', name: 'OCTGN deck', ext: ['o8d'], group: 'game',
    sniff: b => /^<deck\s[^>]*\bgame\s*=\s*["'][\da-f-]{36}["'][^>]*>\s*<section\s/i.test(root(b)) },
] satisfies Meta[];
