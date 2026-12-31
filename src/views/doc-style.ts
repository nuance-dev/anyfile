// How words are set. Everything sits in :where(), so a document that brings its own style always wins.
export const SHELL = (dark: boolean) => `
:host { position: absolute; inset: 0; contain: strict; --text: ${dark ? '#d9dadd' : '#1c1c1f'}; --rule: ${dark ? 'rgb(255 255 255 / .14)' : 'rgb(0 0 0 / .13)'}; --serif: ui-serif, "New York", "Iowan Old Style", Charter, "Bitstream Charter", "Sitka Text", "Source Serif 4", "Source Serif Pro", "Noto Serif", Cambria, Georgia, "Liberation Serif", serif; }
:host(.paper) { --text: #1c1c1f; --ink: #0b0b0c; --soft: #6b6c70; --faint: #a4a5a9; --line: rgb(0 0 0 / .08); --wash: rgb(0 0 0 / .035); --rule: rgb(0 0 0 / .13); --bg: #fff; --accent: #0a6cff; color-scheme: light; }
.scroller { position: absolute; inset: 0; overflow: hidden auto; overscroll-behavior: contain; contain: layout paint; outline: none; background: var(--bg); scrollbar-width: thin; scrollbar-color: var(--faint) transparent; touch-action: pan-x pan-y; user-select: text; -webkit-user-select: text; cursor: auto; }
.page { --pad: 40px; --wide: min(var(--w, 100%) - 2 * var(--pad), 1080px); contain: layout paint; min-height: 100%; padding: 76px var(--pad) 120px; } .short .page { padding-block: 64px 72px; }
.narrow .page { --pad: 22px; padding-top: 48px; }
.doc { margin-inline: auto !important; position: relative !important; inset: auto !important; height: auto !important; overflow: visible !important; }
.empty { position: absolute; inset: 0; display: grid; place-items: center; font: 15px var(--sans); color: var(--faint); }
.pop { box-sizing: border-box; position: absolute; z-index: 2; width: max-content; max-width: min(400px, 100% - 32px); max-height: 46%; overflow: auto; padding: 13px 18px; border-radius: 14px; background: var(--glass); -webkit-backdrop-filter: blur(24px) saturate(1.6); backdrop-filter: blur(24px) saturate(1.6); box-shadow: 0 0 0 .5px var(--glass-edge), var(--shadow); user-select: text; -webkit-user-select: text; animation: pop .22s var(--ease); }
.paper .pop { background: rgb(255 255 255 / .86); } .pop > .doc { font-size: 15px; line-height: 1.5; max-width: none; } .pop > .doc > :first-child { margin-top: 0; } .pop > .doc > :last-child { margin-bottom: 0; }
@keyframes pop { from { opacity: 0; transform: translateY(4px) scale(.98); } } @keyframes here { from { background: color-mix(in srgb, var(--accent) 18%, transparent); } }
.here { animation: here 1.6s ease-out; border-radius: 4px; }
::highlight(doc-find) { background-color: ${dark ? 'rgb(255 214 92 / .28)' : 'rgb(255 205 40 / .4)'}; } ::highlight(doc-find-on) { background-color: ${dark ? 'rgb(255 196 40 / .92)' : 'rgb(255 190 0 / .9)'}; color: #0b0b0c; }
@media (prefers-reduced-motion: reduce) { .pop, .here { animation: none; } }
.doc-wide { overflow: auto hidden; scrollbar-width: thin; scrollbar-color: var(--faint) transparent; margin-block: 1.5em; } .doc-wide > table { margin-block: 0; }
.doc-wide.out { display: grid; grid-template-columns: minmax(0, 1fr) minmax(auto, var(--m, 100%)) minmax(0, 1fr); margin-inline: calc((100% - var(--wide)) / 2); } .doc-wide.out > table { grid-column: 2; justify-self: start; }
.doc-gone { color: var(--soft); font-style: italic; } img[data-img] { cursor: zoom-in; } a img[data-img] { cursor: inherit; }
:where(.scroller.dark .doc svg:not(svg svg)) { background-color: #f4f4f2; color: #1c1c1f; }
:where(.scroller.dark .doc img.doc-sheet) { background-color: #f4f4f2; }
`;

export const TYPE = `
:where(.doc) { box-sizing: border-box; max-width: 35em; color: var(--text); font: 18px/1.6 var(--serif); font-optical-sizing: auto; font-kerning: normal; font-variant-ligatures: common-ligatures; text-rendering: optimizeLegibility; text-wrap: pretty; overflow-wrap: break-word; hanging-punctuation: first allow-end last; -webkit-font-smoothing: antialiased; tab-size: 4; }
:where(.narrow .doc) { font-size: 17px; line-height: 1.55; }
:where(.plain .doc) { font-family: var(--sans); font-size: 16px; line-height: 1.62; max-width: 41em; }
:where(.doc *) { box-sizing: border-box; }
:where(.doc) :where(p, ul, ol, dl, blockquote, pre, figure, details, table) { margin: 0 0 .95em; }
:where(.doc) :where(h1, h2, h3, h4, h5, h6) { color: var(--ink); font-weight: 650; line-height: 1.2; letter-spacing: -.014em; text-wrap: balance; margin: 1.9em 0 .6em; break-after: avoid; }
:where(.doc) :where(h1) { font-size: 2.1em; line-height: 1.12; letter-spacing: -.022em; margin: 1.6em 0 .7em; } :where(.doc) :where(h2) { font-size: 1.5em; } :where(.doc) :where(h3) { font-size: 1.2em; margin-top: 1.7em; } :where(.doc) :where(h4) { font-size: 1.04em; margin-top: 1.6em; } :where(.doc) :where(h5, h6) { font-size: .92em; letter-spacing: 0; color: var(--soft); margin-top: 1.6em; }
:where(.doc) :where(h1, h2, h3, h4, h5) + :where(h2, h3, h4, h5, h6) { margin-top: .5em; }
:where(.doc) :where(h1, h2, h3, h4, h5, h6) :where(a:not(:hover)) { color: inherit; text-decoration: none; }
:where(.doc) :where(a[href]) { color: var(--accent); text-decoration: underline; text-decoration-color: color-mix(in srgb, currentColor 32%, transparent); text-decoration-thickness: from-font; text-underline-offset: .17em; transition: text-decoration-color .15s; cursor: pointer; } :where(.doc) :where(a[href]:hover) { text-decoration-color: currentColor; }
:where(.doc) :where(strong, b) { font-weight: 650; } :where(.doc) :where(small) { font-size: .84em; }
:where(.doc) :where(sup, sub) { font-size: .7em; line-height: 0; position: relative; vertical-align: baseline; font-variant-numeric: lining-nums; } :where(.doc) :where(sup) { top: -.48em; } :where(.doc) :where(sub) { top: .22em; } :where(.doc) :where(sup a[href]) { text-decoration: none; padding: .3em .12em; }
:where(.doc) :where(ul, ol) { padding-inline-start: 1.5em; } :where(.doc) :where(li) { margin: .28em 0; } :where(.doc) :where(li > ul, li > ol) { margin: .28em 0; } :where(.doc) :where(li > p) { margin-bottom: .5em; text-indent: 0; } :where(.doc) :where(li)::marker { color: var(--soft); font-variant-numeric: tabular-nums; }
:where(.doc) :where(li:has(> input[type=checkbox], > p:first-child > input[type=checkbox])) { list-style: none; }
:where(.doc) :where(input[type=checkbox]) { appearance: none; -webkit-appearance: none; width: 1em; height: 1em; margin: 0 .55em 0 -1.5em; vertical-align: -.13em; border: 1.5px solid var(--faint); border-radius: .28em; } :where(.doc) :where(input[type=checkbox]:checked) { border-color: var(--accent); background: var(--accent) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='white' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m3.8 8.4 2.8 2.8 5.6-6.2'/%3E%3C/svg%3E") center / 100%; }
:where(.doc) :where(dt) { font-weight: 650; } :where(.doc) :where(dd) { margin: 0 0 .7em 1.5em; }
:where(.doc) :where(blockquote) { margin-inline: 0; padding-inline-start: 1.2em; border-inline-start: 2px solid var(--rule); color: color-mix(in srgb, var(--text) 78%, var(--bg)); } :where(.doc) :where(blockquote > :last-child) { margin-bottom: 0; }
:where(.doc) :where(code, kbd, samp, tt) { font-family: var(--mono); font-size: .86em; font-variant-ligatures: none; hyphens: none; } :where(.doc) :where(:not(pre) > code) { padding: .14em .36em; border-radius: .34em; background: color-mix(in srgb, var(--ink) 6%, transparent); box-decoration-break: clone; -webkit-box-decoration-break: clone; }
:where(.doc) :where(pre) { margin: 1.35em -1.25em; padding: 1.05em 1.25em; border-radius: 10px; background: var(--wash); font: 14px/1.6 var(--mono); font-variant-ligatures: none; hyphens: none; text-indent: 0; overflow: auto; scrollbar-width: thin; scrollbar-color: var(--faint) transparent; } :where(.doc) :where(pre code) { font: inherit; }
:where(.doc) :where(kbd) { padding: .1em .42em; border-radius: .36em; box-shadow: inset 0 0 0 1px var(--rule), inset 0 -1.5px 0 var(--rule); }
:where(.doc) :where(mark) { color: inherit; background: color-mix(in srgb, #ffd21f 42%, transparent); border-radius: .15em; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
:where(.doc) :where(del, s, strike) { color: var(--soft); } :where(.doc) :where(ins) { text-decoration-color: #2aa35f; text-underline-offset: .17em; } :where(.doc) :where(abbr[title]) { text-decoration: underline dotted var(--faint); text-underline-offset: .2em; }
:where(.doc) :where(hr) { border: 0; height: 1px; background: var(--rule); margin: 2.4em 0; }
:where(.doc) :where(img, svg, video) { max-width: 100%; height: auto; } :where(.doc) :where(img, svg) { vertical-align: middle; } :where(.doc) :where(p > img:only-child, figure img, figure svg) { display: block; margin-inline: auto; border-radius: 3px; }
:where(.doc) :where(figure) { margin: 1.8em 0; } :where(.doc) :where(figcaption, caption) { color: var(--soft); font-size: .84em; line-height: 1.45; text-align: center; text-wrap: balance; } :where(.doc) :where(figcaption) { margin-top: .8em; } :where(.doc) :where(caption) { padding-bottom: .8em; caption-side: top; }
:where(.doc) :where(table) { border-collapse: collapse; font-size: .89em; line-height: 1.45; font-variant-numeric: lining-nums tabular-nums; hyphens: none; text-indent: 0; } :where(.doc) :where(th, td) { padding: .5em 1.4em .5em 0; border-bottom: 1px solid var(--line); text-align: start; vertical-align: top; } :where(.doc) :where(th) { font-weight: 650; color: var(--ink); text-wrap: balance; vertical-align: bottom; } :where(.doc) :where(thead th) { border-bottom-color: var(--rule); } :where(.doc) :where(td, th) > :where(p) { margin: 0; text-indent: 0; } :where(.doc) :where([border]:not([border="0"])) :where(td, th) { padding-inline: .7em; border: 1px solid var(--rule); }
:where(.doc) :where(td, th) { overflow-wrap: normal; } :where(.doc) :where(td[align=right], th[align=right]) { text-align: right; white-space: nowrap; } :where(.doc) :where(td[align=center], th[align=center]) { text-align: center; }
:where(.doc) :where(summary) { font-weight: 600; cursor: pointer; } :where(.doc) :where(details > :not(summary)) { margin-inline-start: 1.1em; }
:where(.doc) :where(math) { font-family: "STIX Two Math", "Cambria Math", "Latin Modern Math", "Libertinus Math", "DejaVu Math TeX Gyre", "Noto Sans Math", FreeSerif, math; font-size: 1.06em; } :where(.doc) :where(math[display=block]) { display: block math; margin: 1.3em 0; overflow: auto hidden; padding-block: .2em; }
:where(.doc) :where(.footnotes, section[role=doc-endnotes], [role=doc-footnote]) { font-size: .86em; line-height: 1.5; color: color-mix(in srgb, var(--text) 82%, var(--bg)); } :where(.doc) :where(.footnotes, section[role=doc-endnotes]) { margin-top: 3.4em; padding-top: 1.4em; border-top: 1px solid var(--rule); } :where(.doc) :where(.footnotes > hr:first-child, .footnotes-sep, .footnotes > h2.sr-only) { display: none; }
:where(.book .doc) { hyphens: auto; -webkit-hyphens: auto; hyphenate-limit-chars: 7 3 3; max-width: 33em; }
:where(.book .doc) :where(p) { margin: 0; } :where(.book .doc) :where(p + p) { text-indent: 1.5em; } :where(.book .doc) :where(h1, h2, h3) { text-align: center; font-weight: 500; }
:where(.book .doc) :where(hr) { border: 0; height: auto; overflow: visible; margin: 1.6em 0; text-align: center; background: none; } :where(.book .doc) :where(hr)::after { content: "* * *"; letter-spacing: .4em; color: var(--soft); }
:where(.doc > :first-child, .doc > :first-child > :first-child) { margin-top: 0; }
.many .doc > * { content-visibility: auto; contain-intrinsic-block-size: auto 5em; }
`;
export default () => ({});
