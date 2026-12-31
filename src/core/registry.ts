import type { Meta, Open } from './types.ts';
import type { Found } from './detect.ts';
const metas = import.meta.glob<{ default: Meta[] }>('../formats/*/meta.ts', { eager: true });
const opens = import.meta.glob<{ default: Open }>('../formats/*/open.ts');
const fam = (p: string) => p.split('/').at(-2)!;
export const all: Found[] = Object.entries(metas).flatMap(([p, m]) => (m.default ?? []).map(meta => ({ meta, family: fam(p) })));
export const load = async (family: string): Promise<Open> => (await opens[`../formats/${family}/open.ts`]()).default;
