// The whole contract between formats and views. A format turns bytes into one of these views. Nothing here touches the DOM.

export type Bytes = Uint8Array<ArrayBufferLike>;

/** What a format says about itself. Loaded at start for every format, so keep it tiny. */
export interface Meta {
  id: string;                 // unique, lowercase, e.g. "psd"
  name: string;               // "Photoshop document"
  ext: string[];              // without the dot, most common first
  group: 'image' | 'raw' | 'vector' | 'design' | 'document' | 'book' | 'table' | 'data' | 'code' | 'config' | 'archive' | 'disk' | 'audio' | 'music' | 'video' | 'subtitle' | '3d' | 'cad' | 'electronics' | 'map' | 'science' | 'medical' | 'font' | 'game' | 'rom' | 'mail' | 'system' | 'web' | 'crypto' | 'other';
  /** Byte signatures. Any one that matches wins over the extension. "50 4B 03 04" with ?? as wildcard, or plain text after "'". */
  magic?: { at?: number; is: string }[];
  /** Only when magic is not enough (ZIP or XML based files): look at the first 64 KB. Must be fast and never throw. */
  sniff?: (head: Bytes, name: string) => boolean;
  /** ZIP, gzip and friends: a box that other types come in. Anything that knows what is inside wins. */
  wrapper?: boolean;
  /** Exact file names, e.g. ["Dockerfile"]. */
  names?: string[];
  /** Can read a file in pieces: open() then gets `far`, and `bytes` is only the first megabyte. */
  far?: boolean | 'lines';
}

/** A file read where it lies. get gives as much as there is of n bytes. */
export interface Far { readonly size: number; get(at: number, n: number): Bytes; /** The window can play the file itself. */ readonly direct?: boolean }

export interface Input {
  name: string;               // "drawing.dwg"
  ext: string;                // "dwg"
  bytes: Bytes;
  /** Only for types that say so, and only when the file is big. */
  far?: Far;
  /** A file next to this one (shapefile parts, .mtl, .bin). Null when there is none. */
  sibling(name: string): Promise<Bytes | null>;
  /** What the person typed after a `locked` view. */
  password?: string;
}

export interface Blobby { type: string; data: Bytes }
export interface Bitmap { w: number; h: number; rgba?: Uint8Array | Uint8ClampedArray; blob?: Blobby }
export type Cell = string | number | boolean | null;
export interface Page { w: number; h: number; svg?: string; image?: Bitmap; html?: string; name?: string; description?: { title?: string; text?: string; items?: string[] } }
/** Colours are sRGB 0..1. Texture row 0 is v = 0, as in glTF (flip v for OBJ). matrix is column-major. lines: pairs of points. y-up models face +z, z-up models face -y. Subtract the origin of map-scale coordinates before Float32Array. size: CSS pixels, or model units when under 1. */
export interface Mesh {
  positions: Float32Array;    // xyz triplets
  indices?: Uint32Array; normals?: Float32Array; uvs?: Float32Array;
  colors?: Float32Array;      // rgb per vertex, 0..1
  color?: [number, number, number]; opacity?: number; metal?: number; rough?: number;
  texture?: Bitmap; matrix?: number[]; name?: string;
  mode?: 'triangles' | 'lines' | 'points'; size?: number;
}
export interface Entry { path: string; size?: number; dir?: boolean; date?: number; encrypted?: boolean }
export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

export type View =
  // repetitions counts plays after the first, like ImageTrack. Omitted or Infinity means loop forever.
  | { kind: 'image'; w: number; h: number; rgba?: Uint8Array | Uint8ClampedArray; blob?: Blobby; frames?: { rgba: Uint8Array | Uint8ClampedArray; ms: number }[]; repetitions?: number; pixelated?: boolean; aspect?: number }   // aspect: pixel width / height
  | { kind: 'pages'; pages: Page[] }                                            // paper: scrolls down
  | { kind: 'pages'; count: number; size: [number, number] }                    // same, but each page is asked for with Opened.page(i)
  | { kind: 'boards'; boards: (Page & { x: number; y: number; page?: string })[]; background?: string }   // infinite canvas: Figma, CAD, maps of screens
  | { kind: 'text'; text: string; lang?: string; wrap?: boolean }               // lang: a Shiki language id
  | { kind: 'doc'; html: string; css?: string; images?: Record<string, Blobby> }  // flowing document; <img src="img:key"> reads from images
  | { kind: 'live'; html: string; near?: string[] }                              // a page with scripts, run in a frame that can reach nothing of ours; `near` are the files beside it that it holds
  | { kind: 'table'; sheets: { name: string; rows: Cell[][]; header?: boolean; widths?: number[]; total?: number }[] }
  | { kind: 'mesh'; meshes: Mesh[]; up?: 'y' | 'z' }
  | { kind: 'molecule'; atoms: { el: string; x: number; y: number; z: number; chain?: string; res?: string; ca?: boolean }[]; bonds?: [number, number, number?][]; ribbon?: boolean }
  | { kind: 'volume'; w: number; h: number; d: number; data: Int16Array | Uint16Array | Uint8Array | Float32Array; spacing?: [number, number, number]; window?: [number, number]; invert?: boolean }   // window: [centre, width]; row 0 is the front of the body, slice 0 the lowest
  | { kind: 'audio'; blob?: Blobby; rate?: number; channels?: Float32Array[]; art?: Bitmap; title?: string; artist?: string }
  | { kind: 'notes'; tracks: { name?: string; notes: { t: number; d: number; n: number; v: number }[]; drum?: boolean; program?: number }[]; length: number }   // seconds, MIDI note numbers, 0..1
  | { kind: 'video'; fps?: number; blob: Blobby }
  | { kind: 'video'; fps?: number; self: string }                               // the file as it lies on the disk; self is its media type
  | { kind: 'video'; fps?: number; stream: string; seconds: number }            // written while it is watched: Opened.film gives the next piece
  | { kind: 'signal'; channels: { name: string; unit?: string; rate: number; data: Float32Array }[]; start?: number }
  | { kind: 'chart'; series: { name?: string; x: Float64Array | Float32Array; y: Float64Array | Float32Array }[]; x?: string; y?: string; flip?: boolean; bars?: boolean }
  | { kind: 'map'; features: { type: 'point' | 'line' | 'polygon'; coords: number[][][]; name?: string; props?: Record<string, Cell>; color?: string }[]; projected?: boolean }   // rings or parts of [x, y]; lon/lat unless projected
  | { kind: 'tree'; root: Json; }
  | { kind: 'files'; entries: Entry[] }                                         // archives and disks: entries open with Opened.read(path)
  | { kind: 'font'; blob?: Blobby; name: string; glyphs?: { d: string; w: number; code?: number }[]; em?: number; up?: boolean; bitmapGlyphs?: Bitmap[] }
  | { kind: 'mail'; from?: string; to?: string; subject?: string; date?: string; html?: string; text?: string; attachments?: Entry[] }
  | { kind: 'cards'; cards: { title?: string; lines: [string, string][]; image?: Bitmap }[] }   // contacts, events, saves, certificates: few facts, well set
  | { kind: 'locked'; wrong?: boolean }   // asks for the password, then open() runs again with it
  | { kind: 'hex'; note?: string };

/** to: how far the film has been written, in seconds. */
export interface Reel { data: Bytes; to: number; end: boolean }

/** One cell of the view, as it reads after a change elsewhere. */
export interface Change { s: number; r: number; c: number; v: Cell; /** It could not be worked out here: the number is from before the change. */ late?: boolean }
/** A table that can be changed and saved. Sheets, rows and columns are those of the view. set throws one plain sentence when something cannot be changed. */
export interface Editor {
  /** What a person changes: the formula, or the value with every digit. */
  raw(s: number, r: number, c: number): string | Promise<string>;
  set(cells: { s: number; r: number; c: number; t: string }[]): Change[] | Promise<Change[]>;
  undo(): Change[] | null | Promise<Change[] | null>; redo(): Change[] | null | Promise<Change[] | null>;
  save(): Bytes | Promise<Bytes>;
}

/** What open() returns. Functions stay in the worker; views reach them through ctx.call. */
export interface Opened {
  view: View;
  /** Small true facts, shown only when asked for: { Camera: "Canon EOS R5" } */
  facts?: Record<string, string | number | undefined>;
  read?(path: string): Promise<Bytes> | Bytes;
  page?(i: number): Promise<Page> | Page;
  /** The next piece of a streamed film. With a time, from the last whole picture before it. */
  film?(from: number | null): Promise<Reel> | Reel;
  edit?: Editor;
  /** Other ways to see the same file, e.g. the source of an SVG. */
  also?: { name: string; view: View }[];
}

export type Open = (id: string, input: Input) => Promise<Opened> | Opened;
