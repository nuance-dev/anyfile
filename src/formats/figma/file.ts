// What is inside the file: the scene as a flat list of nodes, a drawer of binary blobs, and pictures by hash.
import { Reader, Zip, ascii, inflate } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { decode, schema, type Msg } from './kiwi.ts';

export interface Doc { mark: string; nodes: Map<string, Msg>; kids: Map<string, Msg[]>; keyed: Map<string, Msg>; blobs: Bytes[]; image(hash: string): Promise<Bytes | null>; info: Msg; cover?: Bytes }
export const gid = (g?: { sessionID: number; localID: number }) => g ? `${g.sessionID}:${g.localID}` : '';
export const hex = (b?: Bytes) => { let s = ''; if (b) for (const x of b) s += x.toString(16).padStart(2, '0'); return s; };

// Walked over, never kept: prototypes, plugins, history and layout rules whose results are already in the file.
const SKIP = new Set([...`variableConsumptionMap pluginData pluginRelaunchData prototypeInteractions objectAnimations sharedStyleMasterData sharedComponentMasterData sharedSymbolMappings unflatteningMappings forceUnflatteningMappings variantPropSpecs exportSettings layoutGrids guides stateGroupPropertyValueOrders annotations measurements codeSyntax description symbolDescription styleDescription version userFacingVersion sharedSymbolVersion publishedVersion componentKey sourceLibraryKey publishFile symbolLinks libraryMoveInfo libraryMoveHistory fontVersion toggledOnOTFeatures toggledOffOTFeatures overrideStash overrideStashV2 phase variableScopes slideThumbnailHash aiEditScopeLabel hyperlink fileAssetIds sharedStyleReference sharedSymbolReference chatMessages aiChatThread sourceCode collaborativeSourceCode codeSnapshot timelineDefinitions timelineAssignments animationPresets`.split(' ').map(f => `NodeChange.${f}`), 'ComponentPropDef.preferredValues', 'DerivedTextData.logicalIndexToCharacterOffsetMap', 'DerivedTextData.derivedLines', 'DerivedTextData.hyperlinkBoxes', 'DerivedTextData.mentionBoxes', 'Paint.imageThumbnail', 'Paint.thumbHash', 'Paint.altText']);

const LATER = new Set(['NodeChange.derivedSymbolData', 'NodeChange.derivedTextData', 'SymbolData.symbolOverrides', 'NodeChange.parameterConsumptionMap']);

async function unpack(b: Bytes): Promise<Bytes> {
  if (b[0] !== 0x28 || b[1] !== 0xb5 || b[2] !== 0x2f || b[3] !== 0xfd) return inflate(b, 'deflate-raw');
  const { Decompress } = await import('fzstd'), parts: Uint8Array[] = []; let n = 0; const d = new Decompress(c => { if ((n += c.length) > 1 << 30) throw new Error('too big to open'); parts.push(c); });
  for (let i = 0; i < b.length; i += 1 << 20) d.push(b.subarray(i, i + (1 << 20)), i + (1 << 20) >= b.length);
  const out = new Uint8Array(n); n = 0; for (let i = 0; i < parts.length; i++) { out.set(parts[i], n); n += parts[i].length; parts[i] = null as never; } return out;
}

export async function read(bytes: Bytes): Promise<Doc> {
  let zip: Zip | null = null, b = bytes, info: Msg = {}, cover: Bytes | undefined;
  if (b[0] === 0x50 && b[1] === 0x4b) { zip = new Zip(b); b = await zip.read('canvas.fig'); try { info = JSON.parse(await zip.text('meta.json')); } catch { /* old files have none */ } if (zip.has('thumbnail.png')) cover = await zip.read('thumbnail.png').catch(() => undefined); }
  const mark = ascii(b, 0, 8); if (!/^fig-/.test(mark)) throw new Error('not a Figma file'); const r = new Reader(b, true, 12), parts: Bytes[] = []; while (r.left >= 4 && parts.length < 2) parts.push(r.bytes(r.u32())); if (parts.length < 2) throw new Error('the drawing is missing');
  const m = decode(schema(await unpack(parts[0])), 'Message', await unpack(parts[1]), SKIP, LATER), nodes = new Map<string, Msg>(), kids = new Map<string, Msg[]>(), keyed = new Map<string, Msg>();
  for (const n of m.nodeChanges ?? []) { if (!n.guid) continue; nodes.set(gid(n.guid), n); if (n.key) keyed.set(n.key, n); }
  for (const [, n] of nodes) { const p = gid(n.parentIndex?.guid); if (!p) continue; const l = kids.get(p); if (l) l.push(n); else kids.set(p, [n]); }
  for (const l of kids.values()) l.sort((a, b) => { const p = a.parentIndex.position ?? '', q = b.parentIndex.position ?? ''; return p < q ? -1 : p > q ? 1 : 0; });
  return { mark, nodes, kids, keyed, blobs: (m.blobs ?? []).map((x: Msg) => x.bytes ?? new Uint8Array()), info, cover, image: async h => { const p = `images/${h}`; return zip?.has(p) ? zip.read(p) : null; } };
}
