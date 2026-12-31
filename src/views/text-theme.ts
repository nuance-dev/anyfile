// Colours are roles, not values: the tokeniser hands out role numbers and the stylesheet decides what they look like in light and dark.
const roles: [name: string, light: string, dark: string, scopes: string[], style?: string][] = [
  ['comment', '#7b7e86', '#7a7d86', ['comment', 'punctuation.definition.comment', 'string.quoted.docstring', 'string.quoted.docstring punctuation.definition.string']],
  ['string', '#187a45', '#8ed1a5', ['string', 'punctuation.definition.string', 'markup.inline.raw', 'markup.fenced_code.block', 'support.constant.property-value', 'constant.other.symbol', 'string.unquoted']],
  ['number', '#b3500b', '#efae7c', ['constant.numeric', 'constant.language', 'constant.other.color', 'support.constant', 'keyword.other.unit', 'constant.character.numeric', 'constant.other.date', 'constant.other.time', 'constant.other.timestamp']],
  ['keyword', '#0b5bd3', '#79b0ff', ['keyword', 'storage', 'variable.language', 'support.type.primitive', 'keyword.operator.new', 'keyword.operator.expression', 'keyword.operator.logical.python', 'keyword.operator.word', 'constant.other.caps', 'punctuation.definition.keyword']],
  ['function', '#0b0b0c', '#f4f4f5', ['entity.name.function', 'support.function', 'meta.function-call.generic', 'variable.function', 'entity.name.command']],
  ['type', '#0c7285', '#74c7d6', ['entity.name.type', 'entity.name.class', 'entity.other.inherited-class', 'support.class', 'support.type', 'entity.name.namespace', 'entity.name.scope-resolution', 'storage.type.java', 'storage.type.generic.java', 'storage.type.cs', 'storage.modifier.import', 'storage.modifier.package']],
  ['tag', '#0b5bd3', '#79b0ff', ['entity.name.tag', 'support.class.component', 'entity.name.section.group-title', 'meta.tag.sgml.doctype']],
  ['property', '#3d5a80', '#a9bfdc', ['entity.other.attribute-name', 'support.type.property-name', 'meta.object-literal.key', 'variable.other.property', 'variable.other.object.property', 'support.type.vendored.property-name', 'keyword.other.definition.ini', 'punctuation.support.type.property-name', 'variable.other.key', 'support.variable.property', 'entity.name.variable.field']],
  ['mark', '#85878f', '#85878f', ['punctuation', 'meta.brace', 'keyword.operator', 'meta.delimiter', 'punctuation.definition.tag', 'punctuation.separator', 'storage.type.function.arrow', 'markup.list punctuation.definition.list.begin']],
  ['escape', '#b02a5b', '#f191b2', ['constant.character.escape', 'string.regexp', 'string.regexp punctuation', 'constant.other.character-class', 'keyword.operator.quantifier.regexp', 'punctuation.definition.template-expression', 'punctuation.section.embedded', 'string.regexp keyword.operator', 'constant.other.placeholder']],
  ['heading', '#0b0b0c', '#f4f4f5', ['markup.heading', 'markup.heading entity.name.section', 'entity.name.section', 'markup.bold', 'heading'], 'bold'],
  ['added', '#187a45', '#8ed1a5', ['markup.inserted', 'punctuation.definition.inserted', 'meta.diff.header.to-file']],
  ['removed', '#c22f3d', '#ff8f94', ['markup.deleted', 'punctuation.definition.deleted', 'meta.diff.header.from-file', 'invalid', 'log.error', 'invalid.illegal']],
  ['changed', '#0b5bd3', '#79b0ff', ['markup.changed', 'meta.diff.range', 'meta.diff.header', 'markup.underline.link', 'string.other.link', 'constant.other.reference.link']],
  ['quiet', '#33353b', '#c9cacf', ['variable', 'source', 'text', 'meta.embedded', 'meta.template.expression', 'string source', 'string meta.embedded']],
  ['slant', '#33353b', '#c9cacf', ['markup.italic'], 'italic'],
  // Tables written as text: neighbours differ, nothing shouts.
  ['r1', '#33353b', '#c9cacf', ['rainbow1', 'rainbow5', 'rainbow9']], ['r2', '#0b5bd3', '#79b0ff', ['rainbow2', 'rainbow6', 'rainbow10']], ['r3', '#187a45', '#8ed1a5', ['rainbow3', 'rainbow7', 'keyword.rainbow1']], ['r4', '#0c7285', '#74c7d6', ['rainbow4', 'rainbow8']],
];
const hex = (n: number) => '#' + (n + 1).toString(16).padStart(6, '0');
/** The number after # is the role plus one. */
export const theme = { name: 'anyfile', type: 'light' as const, fg: '#00ffff', bg: '#ffffff', settings: [{ settings: { foreground: '#00ffff', background: '#ffffff' } }, ...roles.map(([, , , scope, fontStyle], i) => ({ scope, settings: { foreground: hex(i), ...(fontStyle ? { fontStyle } : {}) } }))] };
/** 1 is the first role, 0 is plain ink. */
export const roleOf = (colour: string | undefined) => { const n = parseInt((colour ?? '').slice(1, 7), 16); return n > 0 && n <= roles.length ? n : 0; };

// The sixteen terminal colours, tuned to sit on our own paper.
const term = { light: ['#3a3c42', '#c22f3d', '#187a45', '#9a6700', '#0b5bd3', '#a0357e', '#0c7285', '#6b6c70', '#7b7e86', '#d9414e', '#22935a', '#b57a00', '#2f78ea', '#bb4a97', '#128ba1', '#0b0b0c'], dark: ['#5c5e66', '#ff8f94', '#8ed1a5', '#e6c37a', '#79b0ff', '#ee9fd0', '#74c7d6', '#c9cacf', '#7a7d86', '#ffa9ad', '#a9e2bc', '#f3d798', '#9cc5ff', '#f6bbdf', '#96dbe7', '#ffffff'] };
export const term256 = (n: number, dark: boolean) => { if (n < 16) return term[dark ? 'dark' : 'light'][n]; if (n > 231) { const g = 8 + (n - 232) * 10; return `rgb(${g} ${g} ${g})`; } const c = n - 16, f = (v: number) => v ? 55 + v * 40 : 0; return `rgb(${f(c / 36 | 0)} ${f((c / 6 | 0) % 6)} ${f(c % 6)})`; };

export const css = (dark: boolean) => `
.tx { background: var(--bg); overflow-anchor: none; tab-size: 4; font-family: var(--mono); font-variant-ligatures: none; font-kerning: none; line-height: var(--lh); touch-action: pan-x pan-y; scrollbar-width: thin; scrollbar-color: ${dark ? 'rgb(255 255 255 / .18)' : 'rgb(0 0 0 / .18)'} transparent; color: ${dark ? '#dcdde1' : '#1f2024'}; }
.tx:focus-visible { outline: none; }
.tx-in { position: relative; min-width: 100%; contain: layout style; }
.tx-rows { position: absolute; left: 0; min-width: 100%; isolation: isolate; }
.tx-row { position: relative; min-height: var(--lh); white-space: pre; padding: 0 var(--pad) 0 var(--gut); }
.tx-wrap .tx-rows { width: 100%; } .tx-wrap .tx-row { white-space: pre-wrap; overflow-wrap: anywhere; unicode-bidi: plaintext; }
.tx-row[data-n]::before { content: attr(data-n); position: absolute; left: 0; width: calc(var(--gut) - 2.2em); text-align: right; color: var(--faint); opacity: ${dark ? .55 : .7}; font-size: .86em; font-variant-numeric: tabular-nums; pointer-events: none; }
.tx-off { position: absolute !important; left: 0; } .tx-up { bottom: 100%; } .tx-down { top: 100%; }
.tx-hit { position: absolute; z-index: -1; border-radius: 3px; background: ${dark ? 'rgb(255 214 92 / .24)' : 'rgb(255 205 40 / .38)'}; } .tx-hit.on { background: ${dark ? 'rgb(255 196 40 / .3)' : 'rgb(255 190 0 / .85)'}; box-shadow: 0 0 0 1.5px ${dark ? 'rgb(255 206 70)' : 'rgb(255 190 0 / .85)'}; }
.tx-ansi .tx-hit { z-index: 1; background: rgb(255 190 0 / .32); } .tx-ansi .tx-hit.on { background: rgb(255 190 0 / .5); }
.tx-esc { display: none; } .tx-none { position: absolute; inset: 0; display: grid; place-items: center; font: 15px var(--sans); color: var(--faint); }
${roles.map(([, l, d, , s], i) => `.t${i + 1}{color:${dark ? d : l}${s === 'bold' ? ';font-weight:600' : s === 'italic' ? ';font-style:italic' : ''}}`).join('\n')}`;
export default () => ({});
