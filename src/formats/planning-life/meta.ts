import type { Bytes, Meta } from '../../core/types.ts';
/** The same bytes are asked for by many types here: read them once. */
let last: Bytes | null = null, said = ''; const text = (b: Bytes) => { if (b !== last) { let s = ''; const from = b[0] === 0xef && b[1] === 0xbb ? 3 : 0, n = Math.min(b.length, 65536); for (let i = from; i < n; i += 4096) s += String.fromCharCode(...b.subarray(i, Math.min(n, i + 4096))); said = b[0] === 0xff && b[1] === 0xfe || b[0] === 0xfe && b[1] === 0xff ? s.replace(/\0/g, '').slice(2) : s; last = b; } return said; };
const has = (r: RegExp, n = 4000) => (b: Bytes) => r.test(text(b).slice(0, n)), zip = (b: Bytes) => b[0] === 0x50 && b[1] === 0x4b, zipHas = (...names: string[]) => (b: Bytes) => zip(b) && names.every(n => text(b).includes(n)), json = (...keys: RegExp[]) => (b: Bytes) => { const s = text(b); return /^\s*[[{]/.test(s.slice(0, 50)) && keys.every(k => k.test(s)); }, 
  /** Some files open with pages of licence in a comment: look past it. */
  xml = (r: RegExp, n = 3000) => (b: Bytes) => { const s = text(b); let i = 0; if (!/^\s*</.test(s.slice(0, 200))) return false; for (let k = 0; k < 9; k++) { const c = s.indexOf('<!--', i); if (c < 0 || c - i > 400) break; const e = s.indexOf('-->', c); if (e < 0) break; i = e + 3; } return r.test(s.slice(i, i + n)) || i > 0 && r.test(s.slice(0, n)); };
const SQL = (b: Bytes, r: RegExp) => b[0] === 0x53 && b[1] === 0x51 && b[2] === 0x4c && r.test(text(b)), OLE = (b: Bytes) => b[0] === 0xd0 && b[1] === 0xcf;
export default [
  /* Mind maps */
  { id: 'xmind', name: 'XMind map', ext: ['xmind', 'xmt'], group: 'document', sniff: b => zip(b) && /content\.json/.test(text(b)) && /org\.xmind|metadata\.json/.test(text(b)) },
  { id: 'freemind', name: 'FreeMind map', ext: ['mm'], group: 'document', sniff: xml(/<map\s[^>]*version=["'](?!freeplane)[\d.]/, 600) },
  { id: 'freeplane', name: 'Freeplane map', ext: ['mm'], group: 'document', sniff: xml(/<map\s[^>]*version=["']freeplane/, 600) },
  { id: 'mindmanager', name: 'MindManager map', ext: ['mmap', 'mmat', 'mmas', 'xmmap'], group: 'document', sniff: xml(/schemas\.mindjet\.com\/MindManager/) },
  { id: 'mindnode', name: 'MindNode map', ext: ['mindnode'], group: 'document' },
  { id: 'ithoughts', name: 'iThoughts map', ext: ['itmz'], group: 'document', sniff: zipHas('mapdata.xml') },
  { id: 'simplemind', name: 'SimpleMind map', ext: ['smmx'], group: 'document', sniff: xml(/<simplemind-mindmaps/) },
  { id: 'mindmup', name: 'MindMup map', ext: ['mup'], group: 'document', sniff: json(/"formatVersion"\s*:/, /"ideas"\s*:/) },
  { id: 'kityminder', name: 'KityMinder map', ext: ['km'], group: 'document', sniff: b => /^\s*\{\s*"root"\s*:\s*\{\s*"data"\s*:/.test(text(b).slice(0, 200)) && /"children"\s*:/.test(text(b)) },
  /* Plans */
  { id: 'ms-project', name: 'Microsoft Project plan', ext: ['mpp', 'mpt'], group: 'document', sniff: (b, n) => OLE(b) && (/\.mp[pt]$/i.test(n) || /T\0B\0k\0n\0d\0T\0a\0s\0k\0/.test(text(b))) },
  { id: 'ms-project-xml', name: 'Microsoft Project XML', ext: ['mspdi'], group: 'document', sniff: xml(/<Project\s[^>]*schemas\.microsoft\.com\/project/) },
  { id: 'mpx', name: 'Microsoft Project exchange plan', ext: ['mpx'], group: 'document', sniff: has(/^MPX[,;\t]/, 10) },
  { id: 'ganttproject', name: 'GanttProject plan', ext: ['gan'], group: 'document', sniff: xml(/<project\s[^>]*(?:view-date|gantt-divider-location)=/) },
  { id: 'planner', name: 'GNOME Planner plan', ext: ['planner', 'mrproject'], group: 'document', sniff: xml(/<project\s[^>]*mrproject-version=/) },
  { id: 'primavera-xer', name: 'Primavera plan', ext: ['xer'], group: 'document', sniff: has(/^ERMHDR\t/, 10) },
  { id: 'primavera-xml', name: 'Primavera XML plan', ext: ['pmxml'], group: 'document', sniff: xml(/<(?:\w+:)?APIBusinessObjects/) },
  { id: 'projectlibre', name: 'ProjectLibre plan', ext: ['pod'], group: 'document', sniff: b => b[0] === 0xac && b[1] === 0xed && /projity|projectlibre/i.test(text(b)) },
  /* Lists */
  { id: 'trello', name: 'Trello board', ext: ['trello'], group: 'document', sniff: json(/"(?:shortUrl|url)"\s*:\s*"https:(?:\\?\/){2}trello\.com\\?\/b\\?\/|"idBoard"\s*:/, /"(?:lists|cards|actions|prefs|closed)"\s*:/) },
  { id: 'taskpaper', name: 'TaskPaper list', ext: ['taskpaper'], group: 'document' },
  { id: 'todotxt', name: 'Todo.txt list', ext: ['todotxt'], names: ['todo.txt', 'done.txt'], group: 'document' },
  { id: 'todolist', name: 'ToDoList tasks', ext: ['tdl'], group: 'document', sniff: xml(/<TODOLIST\s/, 1000) },
  { id: 'omnioutliner', name: 'OmniOutliner outline', ext: ['ooutline', 'oo3', 'otemplate'], group: 'document', sniff: xml(/omnigroup\.com\/namespace\/OmniOutliner/) },
  /* Families */
  { id: 'gedcom', name: 'Family tree', ext: ['ged', 'gedcom'], group: 'document', sniff: has(/^\s*0 HEAD\s*[\r\n]/, 40) },
  { id: 'gedzip', name: 'Family tree with pictures', ext: ['gdz'], group: 'document', sniff: zipHas('gedcom.ged') },
  { id: 'gramps', name: 'Gramps family tree', ext: ['gramps'], group: 'document', sniff: xml(/gramps-project\.org\/xml/) },
  { id: 'gedcomx', name: 'GEDCOM X family tree', ext: ['gedx'], group: 'document', sniff: b => json(/"persons"\s*:/, /gedcomx\.org\//)(b) || xml(/<gedcomx\s/)(b) },
  /* Banks */
  { id: 'ofx', name: 'Bank statement (OFX)', ext: ['ofx', 'qfx', 'qbo'], group: 'data', sniff: has(/^\s*OFXHEADER\s*:|<\?OFX\s|<OFX>/, 1500) },
  { id: 'qif', name: 'Quicken export', ext: ['qif'], group: 'data', sniff: has(/^\s*!(?:Type:|Account|Option:|Clear:)/i, 200) },
  { id: 'mt940', name: 'Bank statement (MT940)', ext: ['mt940', '940', 'sta', 'mt942', 'swi'], group: 'data', sniff: b => { const s = text(b).slice(0, 3000), i = s.search(/(?:^|\n|\r):20:/); return i >= 0 && i < 600 && /[\r\n]:25P?:/.test(s) && /[\r\n]:(?:28C?|60[FM]|34F):/.test(s); } },
  { id: 'camt', name: 'Bank statement (ISO 20022)', ext: ['camt', 'camt053', 'c53'], group: 'data', sniff: xml(/xsd:camt\.05[234]\./) },
  { id: 'pain', name: 'Payment order (ISO 20022)', ext: ['pain', 'pain001', 'pain008'], group: 'data', sniff: xml(/xsd:(?:\w+:)?pain\.00[18]\./) },
  { id: 'bai2', name: 'Bank report (BAI2)', ext: ['bai2', 'bai'], group: 'data', sniff: has(/^01,[^,\r\n]{0,40},[^,\r\n]{0,40},\d{6},\d{0,4},/, 200) },
  { id: 'nacha', name: 'US bank transfers (ACH)', ext: ['ach', 'nacha'], group: 'data', sniff: has(/^101[ \d]\d{8}[ \dA-Z][ \dA-Z]{10}\d{6}[ \d]{4}[A-Z\d]094101/, 100) },
  { id: 'aba', name: 'Australian bank transfers', ext: ['aba'], group: 'data', sniff: has(/^0 {17}\d\d[A-Z]{3} {7}/, 60) },
  { id: 'norma43', name: 'Spanish bank statement', ext: ['n43', 'aeb43', 'q43', 'c43', 'csb43'], group: 'data', sniff: has(/^11\d{18}\d{12}[12]\d{14}\d{3}/, 80) },
  { id: 'coda', name: 'Belgian bank statement', ext: ['cod', 'coda'], group: 'data', sniff: has(/^00000\d{9}05/, 40) },
  { id: 'cfonb', name: 'French bank statement', ext: ['cfonb', 'cfonb120'], group: 'data', sniff: has(/^01\d{5} {4}\d{5}[A-Z ]{3}[\d ]/, 40) },
  /* Bookkeeping */
  { id: 'ledger', name: 'Ledger accounts', ext: ['ledger', 'hledger', 'journal', 'ldg'], group: 'data', sniff: has(/^\d{4}[-/.]\d\d?[-/.]\d\d?[^\n]{0,200}\n[ \t]+(?:[*!] )?[A-Z][^\n:;]{1,60}:[^\n]{1,120}(?:  |\t)[^\n]{0,20}\d/m, 20000) },
  { id: 'beancount', name: 'Beancount accounts', ext: ['beancount', 'bean'], group: 'data', sniff: has(/^\d{4}-\d\d-\d\d (?:open|close|balance|pad) [A-Z][\w-]*:[A-Z\d]/m, 40000) },
  { id: 'gnucash', name: 'GnuCash accounts', ext: ['gnucash', 'xac'], group: 'data', sniff: b => xml(/<gnc-v2/)(b) || SQL(b, /CREATE TABLE gnclock|CREATE TABLE splits[^]{0,400}quantity_num/) },
  { id: 'kmymoney', name: 'KMyMoney accounts', ext: ['kmy'], group: 'data', sniff: xml(/<!DOCTYPE KMYMONEY-FILE|<KMYMONEY-FILE/) },
  { id: 'homebank', name: 'HomeBank accounts', ext: ['xhb'], group: 'data', sniff: xml(/<homebank\s/, 500) },
  { id: 'moneymanager', name: 'Money Manager Ex accounts', ext: ['mmb'], group: 'data', sniff: b => SQL(b, /CHECKINGACCOUNT_V1/) },
  /* Invoices and business messages */
  { id: 'xbrl', name: 'Financial report (XBRL)', ext: ['xbrl'], group: 'data', sniff: xml(/<(?:\w+:)?xbrl[\s>]/, 6000) },
  { id: 'ubl', name: 'Electronic invoice (UBL)', ext: ['ubl'], group: 'document', sniff: xml(/ubl:schema:xsd:(?:Invoice|CreditNote|Order)-2/) },
  { id: 'cii', name: 'Electronic invoice (Factur-X, ZUGFeRD)', ext: ['cii'], group: 'document', sniff: xml(/<(?:\w+:)?CrossIndustry(?:Invoice|Document)[\s>]/) },
  { id: 'fatturapa', name: 'Italian electronic invoice', ext: ['fatturapa'], group: 'document', sniff: xml(/<(?:\w+:)?FatturaElettronica[\s>]/) },
  { id: 'cfdi', name: 'Mexican electronic invoice', ext: ['cfdi'], group: 'document', sniff: xml(/<(?:cfdi:)?Comprobante\s/) },
  { id: 'nfe', name: 'Brazilian electronic invoice', ext: ['nfe'], group: 'document', sniff: xml(/portalfiscal\.inf\.br\/nfe/) },
  { id: 'x12', name: 'Business message (X12)', ext: ['x12', 'edi', '850', '810', '837', '835'], group: 'data', sniff: has(/^\s*ISA([^A-Za-z\d\s])\d\d\1[^\r\n]{10}\1\d\d\1/, 60) },
  { id: 'edifact', name: 'Business message (EDIFACT)', ext: ['edifact', 'edi'], group: 'data', sniff: has(/^\s*(?:UNA[^A-Za-z\d]{5}.\s*)?UN[BH][^A-Za-z\d\s]/, 60) },
  /* Health */
  { id: 'hl7', name: 'Hospital message (HL7)', ext: ['hl7'], group: 'medical', sniff: has(/^\x0b?\s*(?:MSH|FHS|BHS)([^\w\s])[^\w\s]{3,5}\1/, 40) },
  { id: 'fhir', name: 'Health record (FHIR)', ext: ['fhir'], group: 'medical', sniff: b => { const s = text(b); return /^\s*\{/.test(s.slice(0, 50)) ? /"resourceType"\s*:\s*"[A-Z][A-Za-z]+"/.test(s) : /^\s*</.test(s.slice(0, 50)) && /<[A-Z]\w+\s[^>]*xmlns(?::\w+)?=["']http:\/\/hl7\.org\/fhir["']/.test(s.slice(0, 3000)); } },
  { id: 'cda', name: 'Clinical document (CDA)', ext: ['cda', 'ccda', 'ccd'], group: 'medical', sniff: xml(/<(?:\w+:)?ClinicalDocument[\s>]/, 6000) },
  /* Kitchen and brewhouse */
  { id: 'paprika', name: 'Paprika recipes', ext: ['paprikarecipes', 'paprikarecipe'], group: 'document', sniff: b => zip(b) && /^[^]{26,300}\.paprikarecipe/.test(text(b).slice(0, 400)) },
  { id: 'mela', name: 'Mela recipes', ext: ['melarecipe', 'melarecipes'], group: 'document', sniff: b => zip(b) && /^[^]{26,300}\.melarecipe/.test(text(b).slice(0, 400)) },
  { id: 'mastercook', name: 'MasterCook recipes', ext: ['mxp', 'mx2'], group: 'document', sniff: b => has(/^\s*\*\s+Exported\s+(?:from|for)\s+MasterCook/im, 1000)(b) || xml(/<mx2[\s>]/, 1000)(b) },
  { id: 'meal-master', name: 'Meal-Master recipes', ext: ['mmf'], group: 'document', sniff: has(/^(?:-----|MMMMM)[^\r\n]{0,60}Meal-?Master/im, 3000) },
  { id: 'recipeml', name: 'RecipeML recipe', ext: ['recipeml'], group: 'document', sniff: xml(/<recipeml[\s>]/) },
  { id: 'schema-recipe', name: 'Schema.org recipe', ext: ['jsonld', 'json'], group: 'document', sniff: json(/"@type"\s*:\s*(?:\[[^\]]{0,512})?"(?:https?:\\?\/\\?\/schema\.org\\?\/)?Recipe"/, /"recipeIngredient"\s*:/, /"recipeInstructions"\s*:/) },
  { id: 'cooklang', name: 'Cooklang recipe', ext: ['cook'], group: 'document' },
  { id: 'beerxml', name: 'Beer recipe (BeerXML)', ext: ['beerxml'], group: 'document', sniff: xml(/<RECIPES?>\s*(?:<!--[^>]{0,200}-->\s*)?<(?:RECIPE|NAME|VERSION)>/i, 2000) },
  { id: 'beersmith', name: 'BeerSmith recipe', ext: ['bsmx'], group: 'document', sniff: xml(/<F_R_NAME>/, 6000) },
  { id: 'beerjson', name: 'Beer recipe (BeerJSON)', ext: ['beerjson'], group: 'document', sniff: has(/^\s*\{\s*"beerjson"\s*:\s*\{/, 200) },
  /* Flash cards */
  { id: 'anki', name: 'Anki deck', ext: ['apkg', 'colpkg'], group: 'document', sniff: zipHas('collection.anki2') },
  { id: 'mochi', name: 'Mochi flashcards', ext: ['mochi'], group: 'document', sniff: (b, name) => {
    if (!zip(b) || b[2] !== 3 || b[3] !== 4) return false;
    const s = text(b);
    if (/\.mochi$/i.test(name)) return /data\.(?:json|edn)/.test(s);
    // data.json alone is common. Only identify a renamed JSON bundle by its Transit map.
    const member = s.slice(30, 30 + b[26] + 256 * b[27]);
    if (member === 'data.edn') return true;
    const at = 30 + member.length + b[28] + 256 * b[29];
    return member === 'data.json' && !b[8] && !b[9] && /^\s*\[\s*"\^ "\s*,\s*"~:(?:version|decks|cards|templates)"/.test(s.slice(at, at + 200));
  } },
  { id: 'mnemosyne', name: 'Mnemosyne cards', ext: ['cards'], group: 'document', sniff: b => zip(b) && /^[^]{26}[^]{0,4}cards\.xml/.test(text(b).slice(0, 50)) },
  { id: 'kvtml', name: 'KDE vocabulary', ext: ['kvtml'], group: 'document', sniff: xml(/<kvtml[\s>]/, 1500) },
  /* Writers and readers */
  { id: 'scrivener', name: 'Scrivener project', ext: ['scriv', 'scriv.zip', 'scrivx'], group: 'document', sniff: b => xml(/<ScrivenerProject[\s>]/)(b) || zipHas('.scriv/')(b) },
  { id: 'ywriter', name: 'yWriter novel', ext: ['yw7', 'yw6', 'yw5'], group: 'document', sniff: xml(/<YWRITER\d/, 300) },
  { id: 'plottr', name: 'Plottr outline', ext: ['pltr'], group: 'document', sniff: json(/"beats"\s*:/, /"lineId"\s*:/, /"beatId"\s*:/) },
  { id: 'json-resume', name: 'Resume (JSON Resume)', ext: ['jsonresume'], names: ['resume.json'], group: 'document', sniff: json(/^\s*\{\s*(?:"\$schema"\s*:\s*"[^"]*"\s*,\s*)?"basics"\s*:\s*\{/, /"(?:work|education|skills)"\s*:\s*\[/) },
  { id: 'kindle-clippings', name: 'Kindle highlights', ext: ['clippings'], names: ['my clippings.txt'], group: 'document', sniff: b => { const s = text(b).slice(0, 20000); return /^={10}\r?$/m.test(s) && /^[^\r\n]+\r?\n- [^\r\n]+\|[^\r\n]+\r?\n/.test(s.replace(/\xef\xbb\xbf/g, '')); } },
] satisfies Meta[];
