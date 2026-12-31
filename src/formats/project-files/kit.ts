// What the readers of this family share: values out of JSON, YAML, TOML and property lists, and the look of the pages they make.
import { decodeText, esc } from '../../core/bytes.ts';
import type { Bytes, Cell, Input, Json, Opened, View } from '../../core/types.ts';
import { strict, wild } from '../data-text/json.ts';
import { json as plain, read as plist } from '../data-text/plist.ts';

export { esc };
export type Any = any;   // eslint-disable-line @typescript-eslint/no-explicit-any
export type Reader = (id: string, input: Input) => Promise<Opened> | Opened;
export type Facts = Record<string, string | number | undefined>;
export const text = (b: Bytes) => decodeText(b).replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
export const fail = (why: string): never => { throw new Error(why); };
export const obj = (v: unknown): Record<string, Any> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, Any> : {};
export const list = (v: unknown): Any[] => Array.isArray(v) ? v : [];
/** One value or many, as many. */
export const many = (v: unknown): Any[] => v === undefined || v === null ? [] : Array.isArray(v) ? v : [v];
export const str = (v: unknown): string => v === undefined || v === null ? '' : typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v);
export const num = (v: unknown, d = 0) => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '')); return Number.isFinite(n) ? n : d; };
export const count = (n: number, one: string, more = one + 's') => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`;
export const cut = (s: string, n: number) => s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;

export const json = (s: string): Any => wild(s).v;
export const jsonStrict = (s: string): Any => strict(s);
export async function yamls(s: string): Promise<Any[]> {
  if (s.length > 2e7) fail('This file is too large'); const Y = await import('js-yaml'), no = () => false, name = (t: string) => t.replace(/^!/, '');
  // Cloud templates and Home Assistant write tags of their own: !Ref x, !secret y.
  const own = [Y.defineScalarTag('!', { matchByTagPrefix: true, identify: no, resolve: (d: string, _: boolean, t: string) => t === '!' ? d : { [name(t)]: d } }),
    Y.defineSequenceTag<{ t: string; a: unknown[] }, unknown>('!', { matchByTagPrefix: true, identify: no, create: (t: string) => ({ t, a: [] }), addItem: (c: Any, x: unknown) => { c.a.push(x); return ''; }, finalize: (c: Any) => ({ [name(c.t)]: c.a }) } as Any),
    Y.defineMappingTag<{ t: string; o: Record<string, unknown> }, unknown>('!', { matchByTagPrefix: true, identify: no, create: (t: string) => ({ t, o: {} }), addPair: (c: Any, k: unknown, v: unknown) => { c.o[String(k)] = v; return ''; }, has: (c: Any, k: unknown) => Object.hasOwn(c.o, String(k)), keys: () => [], get: () => undefined, finalize: (c: Any) => ({ [name(c.t)]: c.o }) } as Any)];
  let all: unknown[]; try { all = Y.loadAll(s, { schema: Y.CORE_SCHEMA.withTags(Y.mergeTag, own), json: true, maxDepth: 400 }); } catch (e) { throw new Error(`This YAML cannot be read: ${String((e as Any).reason ?? (e as Error).message).split('\n')[0]}`); }
  // A few lines of aliases can stand for billions of values once written out.
  let n = 0; const walk = (v: unknown, d: number) => { if (++n > 3e6 || d > 500) fail('This YAML grows too large when read'); if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x, d + 1); }; walk(all, 0);
  return all.filter(d => d !== null && d !== undefined);
}
export const yaml = async (s: string): Promise<Any> => (await yamls(s))[0];
/** Whichever of the two it is written in. */
export const either = async (s: string): Promise<Any> => { if (/^\s*[{[]/.test(s)) { try { return json(s); } catch { /* YAML may also start like this */ } } return yaml(s); };
export async function toml(s: string): Promise<Any> { const { parse } = await import('smol-toml'); try { return parse(s, { integersAsBigInt: 'asNeeded' } as Any); } catch (e) { throw new Error(`This TOML cannot be read: ${String((e as Error).message).split('\n')[0]}`); } }
export const props = (b: Bytes): Any => plain(plist(b).v);

export const source = (s: string, lang?: string): View => ({ kind: 'text', text: s, lang });
export const also = (s: string, lang?: string) => [{ name: 'Source', view: source(s, lang) }];
/** A table without the columns that nobody filled in. */
export function table(name: string, head: string[], rows: Cell[][], total?: number): { name: string; rows: Cell[][]; header: boolean; total?: number } {
  const keep = head.map((_, i) => i === 0 || rows.some(r => r[i] !== undefined && r[i] !== null && r[i] !== '')); return { name, header: true, rows: [head, ...rows].map(r => head.map((_, i) => r[i] ?? null).filter((_, i) => keep[i])), total };
}

const CSS = `
.doc { max-width: 48em; --ok: #1f9d55; --bad: #d92d3a; --mid: #c98500; --blue: #0a6cff; --violet: #8250df; --teal: #0f8a8a; }
.lede { font-size: 1.12em; color: var(--soft); } .doc h1 { margin-bottom: .3em; } .doc h1 + .lede { margin-top: 0; }
.sub { color: var(--soft); } .m { font-family: var(--mono); font-size: .87em; } .r { text-align: right; white-space: nowrap; }
.doc h2 { margin-top: 2.2em; } .doc h3 { margin-top: 2em; }
.doc table { width: 100%; } .doc td, .doc th { overflow-wrap: anywhere; } .doc td:last-child, .doc th:last-child { padding-inline-end: 0; } .fit { width: 1%; white-space: nowrap; } td.fit { overflow-wrap: normal; }
.tag { display: inline-block; font: 600 .72em/1.5 var(--sans); letter-spacing: .02em; padding: .1em .6em; border-radius: 1em; color: var(--c, var(--soft)); background: color-mix(in srgb, var(--c, var(--soft)) 13%, transparent); vertical-align: .08em; white-space: nowrap; }
.get { --c: var(--blue); } .post, .ok { --c: var(--ok); } .put, .patch, .mid { --c: var(--mid); } .delete, .bad { --c: var(--bad); } .pub { --c: var(--violet); } .sub_ { --c: var(--teal); }
.good { color: var(--ok); } .wrong { color: var(--bad); } .doubt { color: var(--mid); }
.meter { display: flex; height: 6px; border-radius: 3px; overflow: hidden; background: color-mix(in srgb, var(--bad) 26%, transparent); min-width: 90px; } .meter i { display: block; background: var(--ok); } .meter i.mid { background: var(--mid); }
.big { display: flex; flex-wrap: wrap; gap: 2.2em; margin: 1.6em 0 2em; } .big > div { min-width: 5em; } .big b { display: block; font-size: 2em; line-height: 1.1; letter-spacing: -.02em; font-weight: 600; font-variant-numeric: tabular-nums; } .big span { color: var(--soft); font-size: .87em; }
.op { border-top: 1px solid var(--line); padding: 1em 0 .4em; } .op > .line { display: flex; gap: .8em; align-items: baseline; } .op .path { font-family: var(--mono); font-size: .92em; font-weight: 600; color: var(--ink); overflow-wrap: anywhere; } .op > .line .tag { min-width: 5.2em; text-align: center; flex: none; } .op .say { color: var(--soft); margin-inline-start: auto; text-align: end; }
.op > p, .op > table, .op > pre, .op > div.in { margin-inline-start: 0; margin-top: .7em; } .cap { font-size: .8em; color: var(--soft); font-weight: 600; margin: 1.1em 0 .3em; }
.doc pre { white-space: pre-wrap; margin-inline: 0; } .doc details { margin: 0; border-top: 1px solid var(--line); padding: .55em 0; } .doc details > :not(summary) { margin-inline-start: 1.1em; }
.steps { list-style: none; padding: 0; } .steps li { margin: 0; padding: .7em 0; border-top: 1px solid var(--line); }
.dot { display: inline-block; width: .55em; height: .55em; border-radius: 50%; background: var(--c, var(--soft)); margin-inline-end: .6em; vertical-align: .08em; }
.crumb { color: var(--soft); font-size: .87em; }
@media (prefers-color-scheme: dark) { .doc { --ok: #4cc38a; --bad: #ff6b72; --mid: #f0b429; --blue: #6ba6ff; --violet: #b392f0; --teal: #4cc9c9; } }
`;
export const page = (html: string, css = ''): View => ({ kind: 'doc', html, css: CSS + css });
export const tag = (t: string, c = '') => `<span class="tag ${c}">${esc(t)}</span>`;
export const code = (t: string) => `<code>${esc(t)}</code>`;
export const mono = (t: string) => `<span class="m">${esc(t)}</span>`;
export const row = (...c: (string | [string, string])[]) => `<tr>${c.map(x => Array.isArray(x) ? `<td class="${x[1]}">${x[0]}</td>` : `<td>${x}</td>`).join('')}</tr>`;
export const grid = (rows: string[], head?: string[]) => rows.length ? `<table>${head ? `<thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead>` : ''}<tbody>${rows.join('')}</tbody></table>` : '';
export const figures = (f: [string | number, string, string?][]) => `<div class="big">${f.map(([n, w, c]) => `<div><b${c ? ` class="${c}"` : ''}>${esc(typeof n === 'number' ? n.toLocaleString('en-US') : n)}</b><span>${esc(w)}</span></div>`).join('')}</div>`;
export const meter = (k: number, mid = 0) => `<div class="meter"><i style="width:${(Math.max(0, Math.min(1, k)) * 100).toFixed(1)}%"></i>${mid ? `<i class="mid" style="width:${(mid * 100).toFixed(1)}%"></i>` : ''}</div>`;
export const percent = (k: number) => Number.isFinite(k) ? `${(k * 100).toFixed(k > 0 && k < 1 ? 1 : 0)}%` : '';
export const shade = (k: number) => k >= .8 ? 'good' : k >= .5 ? 'doubt' : 'wrong';
export const seconds = (s: number) => !Number.isFinite(s) ? '' : s < .001 ? '0 ms' : s < 1 ? `${Math.round(s * 1000)} ms` : s < 60 ? `${s.toFixed(s < 10 ? 2 : 1)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
/** The few marks of Markdown that descriptions really use. */
export async function prose(s: string | undefined): Promise<string> { if (!s) return ''; if (!/[*_`#[\]|\n<]/.test(s)) return `<p>${esc(s)}</p>`; const { marked } = await import('marked'); return String(marked.parse(cut(s, 40000), { async: false, gfm: true })).replace(/<(\/?)h[1-3]\b/g, '<$1h4'); }
export const tree = (root: unknown): View => ({ kind: 'tree', root: root as Json });
