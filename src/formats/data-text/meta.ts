import type { Meta } from '../../core/types.ts';

const text = (h: Uint8Array) => new TextDecoder(h[0] === 0xff && h[1] === 0xfe ? 'utf-16le' : h[0] === 0xfe && h[1] === 0xff ? 'utf-16be' : 'utf-8').decode(h.subarray(0, 16384));
const bare = (n: string) => !/[^/\\]\.[a-z0-9]{1,12}$/i.test(n);
/** The first element, with its attributes. Neighbours own many kinds of XML, so these only speak up for .xml, for no extension, or for the extensions given. */
let from: Uint8Array | null = null, first = '';
const root = (re: RegExp, ...ext: string[]) => (h: Uint8Array, n: string) => { if (!bare(n) && !['xml', ...ext].includes(n.toLowerCase().split('.').pop()!)) return false; if (h !== from) { from = h; first = /<([a-z_][^\s<>/]*[^<>]*)>/i.exec(text(h).replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE(?:[^>[]|\[[^\]]*\])*>/gi, ''))?.[1] ?? ''; } return !!first && re.test(first); };
const PLIST = /^(plist|sfl\d?|loctable|keyedarchive|bplist)$/i;
const XSD = /^([\w.-]+:)?schema\s[\s\S]*www\.w3\.org\/(1999|2000|2001).*XMLSchema/i;

// One byte of signature is worth less than any extension: it only catches files that nobody else knows.
export default [
  { id: 'json', name: 'JSON data', ext: ['json'], group: 'data', magic: [{ is: '7B' }, { is: '5B' }] },
  { id: 'json5', name: 'JSON5 data', ext: ['json5'], group: 'data' },
  { id: 'jsonc', name: 'JSON with comments', ext: ['jsonc', 'cjson'], group: 'config' },
  { id: 'hjson', name: 'Hjson config', ext: ['hjson'], group: 'config' },
  { id: 'cson', name: 'CSON config', ext: ['cson'], group: 'config' },
  { id: 'xml', name: 'XML document', ext: ['xml'], group: 'data', magic: [{ is: '3C' }, { at: 3, is: '3C' }] },
  { id: 'yaml', name: 'YAML file', ext: ['yaml', 'yml'], group: 'config', magic: [{ is: "'%YAML" }], sniff: () => false },
  { id: 'toml', name: 'TOML config', ext: ['toml'], group: 'config' },
  { id: 'ini', name: 'INI settings', ext: ['ini', 'cfg', 'conf', 'cnf', 'inf'], group: 'config' },
  { id: 'properties', name: 'Java properties', ext: ['properties'], group: 'config' },
  { id: 'env', name: 'Environment file', ext: ['env'], names: ['.env', '.env.example', '.env.local', '.env.sample', '.env.development', '.env.production', '.env.test'], group: 'config' },
  { id: 'hocon', name: 'HOCON config', ext: ['hocon'], names: ['application.conf', 'reference.conf'], group: 'config' },
  { id: 'kdl', name: 'KDL document', ext: ['kdl'], group: 'config' },
  { id: 'hcl', name: 'HCL config', ext: ['hcl', 'tf', 'tfvars', 'tofu', 'nomad'], group: 'config' },
  { id: 'cue', name: 'CUE config', ext: ['cue'], group: 'config', sniff: (h, n) => /\.cue$/i.test(n) && !/^\s*(FILE\s+"|TRACK\s+\d|REM\s)/m.test(text(h)) },
  { id: 'dhall', name: 'Dhall config', ext: ['dhall'], group: 'config' },
  { id: 'jsonnet', name: 'Jsonnet template', ext: ['jsonnet', 'libsonnet'], group: 'config' },
  { id: 'edn', name: 'EDN data', ext: ['edn'], group: 'data' },
  { id: 'ron', name: 'RON data', ext: ['ron'], group: 'data' },
  { id: 'toon', name: 'TOON data', ext: ['toon'], group: 'data' },
  { id: 'reg', name: 'Windows registry file', ext: ['reg'], group: 'system', magic: [{ is: "'Windows Registry Editor" }, { is: "'REGEDIT4" }, { is: 'FF FE 57 00 69 00 6E 00 64 00 6F 00 77 00 73 00 20 00 52 00 65 00 67 00' }] },
  { id: 'plist', name: 'Property list', ext: ['plist'], group: 'config', sniff: (h, n) => bare(n) && /^\s*(<\?xml|<!DOCTYPE plist|<plist)/.test(text(h)) && /<plist[\s>]/.test(text(h)) },
  { id: 'plist-binary', name: 'Binary property list', ext: ['plist', 'sfl', 'sfl2', 'sfl3', 'loctable'], group: 'config', sniff: (h, n) => (bare(n) || PLIST.test(n.split('.').pop()!)) && text(h.subarray(0, 6)) === 'bplist' },
  { id: 'plist-openstep', name: 'OpenStep property list', ext: ['plist'], group: 'config', sniff: (h, n) => /\.plist$/i.test(n) && /^(\s|\/\*([^*]|\*(?!\/))*\*\/|\/\/.*[\r\n])*[({]/.test(text(h)) },

  { id: 'xsd', name: 'XML Schema', ext: ['xsd'], group: 'data', sniff: root(XSD, 'xsd') },
  { id: 'xsl', name: 'XSLT stylesheet', ext: ['xsl', 'xslt'], group: 'code', sniff: root(/^([\w.-]+:)?(stylesheet|transform)\s[\s\S]*XSL\/Transform/, 'xsl', 'xslt') },
  { id: 'dtd', name: 'Document type definition', ext: ['dtd', 'ent'], group: 'data' },
  { id: 'wsdl', name: 'WSDL web service', ext: ['wsdl'], group: 'web', sniff: root(/^([\w.-]+:)?(definitions|description)\s[\s\S]*(schemas\.xmlsoap\.org\/wsdl|www\.w3\.org\/ns\/wsdl)/, 'wsdl') },
  { id: 'rng', name: 'RELAX NG schema', ext: ['rng'], group: 'data', sniff: root(/relaxng\.org\/ns\/structure/, 'rng') },
  { id: 'rnc', name: 'RELAX NG compact schema', ext: ['rnc'], group: 'data' },
  { id: 'schematron', name: 'Schematron rules', ext: ['sch', 'schematron'], group: 'data', sniff: root(/^([\w.-]+:)?schema\s[\s\S]*(purl\.oclc\.org\/dsdl\/schematron|ascc\.net\/xml\/schematron)/, 'sch') },

  { id: 'rdf', name: 'RDF graph', ext: ['rdf', 'rdfs'], group: 'data', sniff: root(/^rdf:RDF\b/) },
  { id: 'turtle', name: 'Turtle graph', ext: ['ttl', 'turtle'], group: 'data' },
  { id: 'n3', name: 'Notation3 graph', ext: ['n3'], group: 'data' },
  { id: 'ntriples', name: 'N-Triples graph', ext: ['nt', 'ntriples'], group: 'data' },
  { id: 'nquads', name: 'N-Quads dataset', ext: ['nq', 'nquads'], group: 'data' },
  { id: 'trig', name: 'TriG dataset', ext: ['trig'], group: 'data' },
  { id: 'trix', name: 'TriX dataset', ext: ['trix'], group: 'data', sniff: root(/www\.w3\.org\/2004\/03\/trix/) },
  { id: 'jsonld', name: 'JSON-LD graph', ext: ['jsonld'], group: 'data' },
  { id: 'owl', name: 'OWL ontology', ext: ['owl', 'owx'], group: 'data' },
  { id: 'obo', name: 'OBO ontology', ext: ['obo'], group: 'data', magic: [{ is: "'format-version:" }], sniff: () => false },
  { id: 'shacl', name: 'SHACL shapes', ext: ['shacl', 'shacl.ttl', 'shapes.ttl'], group: 'data', sniff: (h, n) => { if (!/\.(ttl|shacl)$/i.test(n)) return false; const t = new TextDecoder().decode(h); return /www\.w3\.org\/ns\/shacl#>/.test(t) && (/:(NodeShape|PropertyShape|targetClass)\b/.test(t) || /shacl|shapes/i.test(n)); } },
  { id: 'shex', name: 'ShEx shapes', ext: ['shex'], group: 'data' },
  { id: 'sparql', name: 'SPARQL query', ext: ['rq', 'sparql', 'ru'], group: 'code' },
  { id: 'srx', name: 'SPARQL results', ext: ['srx'], group: 'table', sniff: root(/www\.w3\.org\/200\d\/sparql-results/i, 'srx') },
  { id: 'srj', name: 'SPARQL JSON results', ext: ['srj'], group: 'table' },

  { id: 'resx', name: '.NET resources', ext: ['resx', 'resw'], group: 'data' },
  { id: 'net-resources', name: '.NET compiled resources', ext: ['resources'], group: 'data', magic: [{ is: 'CE CA EF BE' }] },
  { id: 'apple-strings', name: 'Apple strings', ext: ['strings'], group: 'data' },
  { id: 'stringsdict', name: 'Apple plural strings', ext: ['stringsdict'], group: 'data' },
  { id: 'xcstrings', name: 'Xcode string catalog', ext: ['xcstrings'], group: 'data' },
  { id: 'android-strings', name: 'Android strings', ext: [], group: 'data', sniff: (h, n) => /\.xml$/i.test(n) && /<resources[\s>][\s\S]*?<(string|plurals|string-array)\s/.test(text(h)) },
  { id: 'xliff', name: 'XLIFF translation', ext: ['xlf', 'xliff'], group: 'data', sniff: root(/^xliff\s[\s\S]*version\s*=\s*.1/, 'xlf', 'xliff') },
  { id: 'xliff2', name: 'XLIFF 2 translation', ext: ['xlf'], group: 'data', sniff: root(/^xliff\s[\s\S]*version\s*=\s*.2/, 'xlf', 'xliff') },
  { id: 'tmx', name: 'Translation memory', ext: ['tmx'], group: 'data', sniff: root(/^tmx\s/, 'tmx') },
  { id: 'tbx', name: 'Terminology base', ext: ['tbx'], group: 'data', sniff: root(/^(martif|tbx)\s/, 'tbx') },
  { id: 'po', name: 'Gettext translation', ext: ['po', 'pot'], group: 'data', sniff: h => /^msgid "/m.test(text(h)) && /^msgstr(\[0\])? "/m.test(text(h)) },
  { id: 'mo', name: 'Compiled Gettext translation', ext: ['mo', 'gmo'], group: 'data', magic: [{ is: 'DE 12 04 95' }, { is: '95 04 12 DE' }] },
  { id: 'arb', name: 'Flutter translation', ext: ['arb'], group: 'data' },
  { id: 'fluent', name: 'Fluent translation', ext: ['ftl'], group: 'data', sniff: (h, n) => { const t = text(h); return /\.ftl$/i.test(n) && /^-?[a-z][\w-]* *=/im.test(t) && !/<[#@]/.test(t); } },
  { id: 'qt-ts', name: 'Qt translation', ext: ['ts'], group: 'data', sniff: (h, n) => /\.ts$/i.test(n) && /<!DOCTYPE TS\b|<TS\s[^>]*(version|language)=/.test(text(h)) },
  { id: 'qt-qm', name: 'Compiled Qt translation', ext: ['qm'], group: 'data', magic: [{ is: '3C B8 64 18 CA EF 9C 95 CD 21 1C BF 60 A1 BD DD' }] },
  { id: 'wxl', name: 'Installer translation', ext: ['wxl'], group: 'data' },
] satisfies Meta[];
