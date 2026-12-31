// What views get from the app. A view owns its host element until dispose() and never reaches outside it.
import type { Bitmap, Blobby, Bytes, Change, Opened, Page, Reel, View } from './types.ts';

export interface PillSpec {
  text?: string;
  /** One value to drag: time, page, slice. */
  scrub?: { value: number; max: number; step?: number; on(v: number): void };
  play?: { on: boolean; toggle(): void; /** Nothing moves until this is pressed: the pill stays. */ wait?: boolean };
  tabs?: { names: string[]; active: number; on(i: number): void };
}
/** What a table can be asked while it is changed. Rows and columns are those of the view. */
export interface Asked { raw(s: number, r: number, c: number): Promise<string>; set(cells: { s: number; r: number; c: number; t: string }[]): Promise<Change[]>; undo(): Promise<Change[] | null>; redo(): Promise<Change[] | null>; save(): Promise<Bytes> }
export interface Ctx {
  name: string; ext: string; bytes: Bytes; id: string; group: string; facts: Record<string, string | number>;
  /** Ask the format for more: a file inside an archive, a page. */
  read(path: string): Promise<Bytes>; page(i: number): Promise<Page>; film(from: number | null): Promise<Reel>;
  /** The address of the file itself, for a player that reads it where it lies. */
  self(type: string): string;
  /** Open something that lives inside this file. Escape comes back. step gives the neighbour before (-1) or after (1), for the arrow keys. */
  enter(name: string, bytes: Bytes, step?: (by: number) => Promise<{ name: string; bytes: Bytes } | null>): void;
  /** Opens the same file again with a password. */
  unlock(password: string): void;
  pill(p: PillSpec | null): void;
  /** Object URL, released when the view goes. */
  url(b: Blobby): string;
  bitmap(b: Bitmap): Promise<ImageBitmap>;
  /** Tell the window the natural size of the content, so it can take its shape. */
  shape(w: number, h: number): void;
  dark: boolean;
  /** Only for a table that can be changed. */
  edit?: Asked;
  /** The file on screen is no longer the one on the disk: how to make the new one. null: it is the same again. */
  draft(make: (() => Bytes | Promise<Bytes>) | null): void;
  /** One plain sentence, for a moment. */
  tell(s: string): void;
  /** Shows the file anew, with what was changed. */
  again(): void;
}
export interface Mounted {
  dispose?(): void;
  /** Plain keys, sent when no field has focus. Return true if used. Arrow keys belong to the folder unless used. */
  key?(e: KeyboardEvent): boolean | void;
  /** Search. Called on every keystroke, "" clears; next is true on Enter, back on Shift+Enter. Returns the number of matches when known. */
  find?(q: string, next?: boolean, back?: boolean): number | void;
  zoom?(by: number | 'fit' | 'actual'): void;
  /** The text can be changed: this makes it so. The pill offers it. */
  edit?(): void;
  undo?(again: boolean): void;
  /** What is still being typed counts too. */
  commit?(): Promise<void>;
  /** What is on screen is on the disk now. */
  saved?(): void;
}
export type Mount<K extends View['kind']> = (host: HTMLElement, view: Extract<View, { kind: K }>, ctx: Ctx) => Mounted | Promise<Mounted>;
export type Reply = Omit<Opened, 'read' | 'page' | 'film' | 'facts'> & { ok: true; id: string; format: string; group: string; facts: Record<string, string | number>; why?: string; can: { read?: boolean; page?: boolean; edit?: boolean } };

export const el = <K extends keyof HTMLElementTagNameMap>(t: K, cls = '', parent?: Element, text?: string) => { const e = document.createElement(t); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; parent?.append(e); return e; };
