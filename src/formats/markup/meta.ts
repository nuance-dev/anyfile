import type { Meta } from '../../core/types.ts';
const text = (h: Uint8Array, n = 12000) => { const wide = h[0] === 0xff && h[1] === 0xfe; return new TextDecoder(wide ? 'utf-16le' : 'utf-8').decode(h.subarray(0, n)); };
const ends = (n: string, ...e: string[]) => e.some(x => n.toLowerCase().endsWith('.' + x));
const zip = (h: Uint8Array) => h[0] === 0x50 && h[1] === 0x4b && h[2] === 3 && h[3] === 4;
const has = (re: RegExp, ...only: string[]) => (h: Uint8Array, n: string) => (!only.length || ends(n, ...only)) && re.test(text(h));
const packed = (e: string) => (h: Uint8Array, n: string) => zip(h) && ends(n, e);
// Rolled logs are called syslog.1.gz too.
const manGz = (h: Uint8Array, n: string) => h[0] === 0x1f && h[1] === 0x8b && /\.[1-9][a-z]*\.gz$/i.test(n) && !/log|messages|dmesg|kern|debug|\.(txt|csv|json|sql|tar)\./i.test(n);
const doc = (id: string, name: string, ext: string[], more: Partial<Meta> = {}): Meta => ({ id, name, ext, group: 'document', ...more });
const metas: Meta[] = [
  doc('md', 'Markdown document', ['md', 'markdown', 'mdown', 'mkd', 'mkdn', 'mdwn', 'mdtxt']), doc('mdx', 'MDX document', ['mdx']),
  doc('markdeep', 'Markdeep document', ['md.html', 'markdeep'], { sniff: (h, n) => ends(n, 'md.html', 'markdeep') }),
  doc('rst', 'reStructuredText document', ['rst', 'rest']), doc('asciidoc', 'AsciiDoc document', ['adoc', 'asciidoc']), doc('djot', 'Djot document', ['dj', 'djot']), doc('org', 'Org document', ['org']),
  doc('textile', 'Textile document', ['textile']), doc('mediawiki', 'Wikipedia page source', ['wiki', 'mediawiki', 'wikitext']),
  doc('mediawiki-export', 'Wiki export', ['xml'], { sniff: has(/<mediawiki[\s>]/) }), doc('creole', 'Creole wiki page', ['creole']),
  doc('dokuwiki', 'DokuWiki page', ['dokuwiki'], { sniff: (h, n) => ends(n, 'txt', 'dokuwiki') && /^(={5,6}) ?[^=\s][^\n]*[^=\s] ?\1\s*$/m.test(text(h)) && !text(h, 40).startsWith('Content-Type: text/x-zim') }),
  doc('jira', 'Jira text', ['jira', 'confluence']), doc('moin', 'MoinMoin wiki page', ['moin'], { sniff: has(/^#(format wiki|acl [^\n]*:|pragma section-numbers)/m, 'txt', 'moin') }),
  doc('twiki', 'TWiki page', ['twiki'], { sniff: has(/^%META:TOPICINFO\{/m) }), doc('t2t', 'txt2tags document', ['t2t']), doc('bbcode', 'Forum post (BBCode)', ['bbcode']),
  doc('gemtext', 'Gemini page', ['gmi', 'gemini', 'gemtext'], { group: 'web' }), doc('gophermap', 'Gopher menu', ['gophermap'], { group: 'web', names: ['gophermap', '.gophermap'] }),
  doc('man', 'Manual page', ['man'], { sniff: (h, n) => manGz(h, n) || /^['.][ \t]*TH[ \t]+\S+[ \t]+\S/m.test(text(h, 30000)) && !ends(n, 'ms', 'tmac') }),
  doc('mdoc', 'BSD manual page', ['mdoc'], { sniff: h => { const t = text(h, 30000); return /^\.Dd\s/m.test(t) && /^\.Dt\s/m.test(t); } }),
  doc('ms', 'Troff document', ['ms', 'roff', 'troff'], { sniff: has(/^\.(TL|AU|AB|PP|LP|SH|NH)\s*$/m, 'ms', 'roff', 'troff') }),
  doc('pod', 'Perl documentation', ['pod'], { sniff: has(/^=(head[1-6]|pod|encoding|over|begin)\b/m, 'pod') }), doc('rdoc', 'Ruby documentation', ['rdoc'], { sniff: has(/^={1,6} ?[^=\s]/m, 'rdoc') }),
  doc('texinfo', 'Texinfo manual', ['texi', 'texinfo', 'txi'], { sniff: has(/^\\input texinfo|^@setfilename\s/m) }), doc('info', 'GNU Info manual', ['info'], { sniff: h => /\x1f\s*\n(\x0c)?(File:[^\n]*Node:|Indirect:|Tag Table:)/.test(text(h, 65536)) }),
  doc('vimhelp', 'Vim help', ['vimhelp'], { sniff: has(/^\*[\w.+-]+\.txt\*\s/) }), doc('amigaguide', 'AmigaGuide help', ['guide'], { sniff: has(/^\s*@database\b/i) }),
  doc('docbook', 'DocBook document', ['dbk', 'docbook', 'xml'], { sniff: (h, n) => /^\ufeff?\s*<[?!a-z]/i.test(text(h, 200)) && has(/docbook\.org\/ns\/docbook|\/\/DTD DocBook|<!DOCTYPE\s+(book|article|refentry|chapter)\s[^>]*docbook/i)(h, n) }),
  doc('dita', 'DITA topic', ['dita', 'xml'], { sniff: has(/<!DOCTYPE\s+(topic|concept|task|reference|glossentry|troubleshooting|dita)\s[^>]*DITA|<(topic|concept|task|reference|dita)\b[^>]*ditaarch/) }),
  doc('ditamap', 'DITA book', ['ditamap', 'bookmap'], { sniff: has(/<!DOCTYPE\s+(map|bookmap)\s[^>]*DITA|<(map|bookmap)\b[^>]*ditaarch/) }),
  doc('opml', 'Outline (OPML)', ['opml', 'xml'], { sniff: has(/<opml[\s>]/) }),
  doc('jats', 'Journal article (JATS)', ['nxml', 'jats', 'xml'], { sniff: has(/<article\b[^>]*\b(dtd-version|article-type)=|\/\/DTD (JATS|Journal)/) }),
  doc('tei', 'Scholarly text (TEI)', ['tei', 'xml'], { sniff: has(/<(TEI|teiCorpus|TEI\.2)[\s>]/) }),
  doc('fountain', 'Fountain screenplay', ['fountain', 'spmd']), doc('fdx', 'Final Draft screenplay', ['fdx', 'fdxt'], { sniff: has(/<FinalDraft[\s>]/) }),
  doc('celtx', 'Celtx screenplay', ['celtx'], { sniff: packed('celtx') }), doc('highland', 'Highland screenplay', ['highland'], { sniff: packed('highland') }), doc('fadein', 'Fade In screenplay', ['fadein'], { sniff: packed('fadein') }),
  doc('osf', 'Open Screenplay Format', ['osf'], { sniff: has(/Open Screenplay Format/) }), doc('trelby', 'Trelby screenplay', ['trelby'], { sniff: has(/^\ufeff?#Version \d/, 'trelby') }),
  doc('chm', 'Windows help book', ['chm'], { magic: [{ is: "'ITSF" }] }), doc('winhelp', 'Classic Windows help', ['hlp'], { magic: [{ is: '3F 5F 03 00' }] }),
];
export default metas;
