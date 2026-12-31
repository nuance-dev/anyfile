// What every kind of model has in common: a drawing first, then its weights as a table and as pictures.
import type { Json, Opened, View } from '../../core/types.ts';
import { layers } from './layers.ts';
import { network, type Net } from './net.ts';
import { many, pictures, precision, sum, weightTable, type Tensor } from './tensors.ts';

export interface Model { nets?: Net[]; weights?: Tensor[]; facts?: Record<string, string | number | undefined>; details?: Json; also?: { name: string; view: View }[]; /** The parts were not made by the file's own names, so only the table is shown. */ plain?: boolean }
const filled = (j: Json | undefined): j is Json => !!j && typeof j === 'object' && Object.keys(j).length > 0;

export async function show(m: Model): Promise<Opened> {
  const ts = m.weights ?? [], views: { name: string; view: View }[] = [], nets = (m.nets ?? []).filter(n => n.ops.length); let why = '';
  if (nets.length) try { views.push({ name: 'Network', view: await network(nets) }); } catch (e) { why = (e as Error).message; }
  if (ts.length && !views.length && !m.plain) try { views.push({ name: 'Layers', view: layers(ts) }); } catch (e) { why ||= (e as Error).message; }
  if (!views.length && nets.length) views.push({ name: 'Steps', view: { kind: 'table', sheets: [{ name: 'Steps', header: true, rows: [['Step', 'Name', 'From', 'To'], ...nets.flatMap(n => n.ops).slice(0, 100000).map(o => [o.op, o.name ?? '', o.inputs.join(', '), o.outputs.join(', ')])] }] } });
  views.push(...m.also ?? []); if (ts.length) views.push({ name: 'Weights', view: weightTable(ts) });
  if (filled(m.details)) views.push({ name: 'Details', view: { kind: 'tree', root: m.details } }); if (ts.length && views.length < 4) { const p = pictures(ts); if (p) views.splice(Math.min(views.length, 2), 0, { name: 'Pictures', view: p }); }
  if (!views.length) throw new Error(why || 'There is no model in this file');
  const n = ts.length ? sum(ts) : 0, facts: Opened['facts'] = { ...m.facts, ...n && { Parameters: many(n) }, ...ts.length && { Precision: precision(ts) }, ...ts.length && { Weights: ts.length } }; if (why) facts!.Note = why === 'too many steps to draw' ? 'Too many steps to draw, so they are listed' : why === 'too many parts to draw' ? 'Too many parts to draw, so they are listed' : why;
  return { view: views[0].view, facts, also: views.slice(1, 4) };
}
