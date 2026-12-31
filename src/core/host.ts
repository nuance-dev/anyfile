// What views get from the app. A view owns its host element until dispose() and never reaches outside it.
import type { Bitmap, Blobby, Bytes, Opened, Page, Reel, View } from './types.ts';

export interface PillSpec {
  text?: string;
  /** One value to drag: time, page, slice. */
  scrub?: { value: number; max: number; step?: number; on(v: number): void };
  play?: { on: boolean; toggle(): void; /** Nothing moves until this is pressed: the pill stays. */ wait?: boolean };
  tabs?: { names: string[]; active: number; on(i: number): void };
}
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
}
export interface Mounted {
  dispose?(): void;
  /** Plain keys, sent when no field has focus. Return true if used. Arrow keys belong to the folder unless used. */
  key?(e: KeyboardEvent): boolean | void;
  /** Search. Called on every keystroke, "" clears; next is true on Enter, back on Shift+Enter. Returns the number of matches when known. */
  find?(q: string, next?: boolean, back?: boolean): number | void;
  zoom?(by: number | 'fit' | 'actual'): void;
}
export type Mount<K extends View['kind']> = (host: HTMLElement, view: Extract<View, { kind: K }>, ctx: Ctx) => Mounted | Promise<Mounted>;
export type Reply = Omit<Opened, 'read' | 'page' | 'film' | 'facts'> & { ok: true; id: string; format: string; group: string; facts: Record<string, string | number>; why?: string; can: { read?: boolean; page?: boolean } };

export const el = <K extends keyof HTMLElementTagNameMap>(t: K, cls = '', parent?: Element, text?: string) => { const e = document.createElement(t); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; parent?.append(e); return e; };
