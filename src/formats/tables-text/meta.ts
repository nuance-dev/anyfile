import type { Bytes, Meta } from '../../core/types.ts';
// Every test here looks at the same few first lines, so they are read once per file.
const seen = new WeakMap<Bytes, { t: string; l: string[] }>(), latin = new TextDecoder('latin1');
const top = (h: Bytes) => { let s = seen.get(h); if (!s) { const b = h.subarray(0, 24576), wide = (b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff); let t = wide ? new TextDecoder(b[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(b) : latin.decode(b).replace(/^ï»¿/, ''); if (!wide && /[\x00-\x06]/.test(t.slice(0, 2000)) && !/[\x01]/.test(t.slice(0, 2000))) t = ''; const l = t.split(/\r?\n|\r/); if (h.length > 24576) l.pop(); seen.set(h, s = { t, l: l.filter(x => x.trim()).slice(0, 60) }); } return s; };
const ext = (n: string) => /\.([^.\\/]*)$/.exec(n)?.[1].toLowerCase() ?? '', loose = (n: string) => /^(|txt|text|dat|data|out|log|asc|list|lst|bak|\d+|tmp|download)$/.test(ext(n));
const most = (h: Bytes, re: RegExp, part = .6) => { const l = top(h).l.slice(0, 12); return l.length > 0 && l.filter(x => re.test(x)).length >= l.length * part; };
/** The same count of separators on every line, for files whose name says nothing. */
const even = (h: Bytes, n: string, d: string, least: number) => { if (!loose(n)) return false; const l = top(h).l.filter(x => x[0] !== '#').slice(0, 40); if (l.length < 3 || /^[{[<|]/.test(l[0])) return false; const c = l.map(x => x.replace(/"[^"]*"/g, '').split(d).length - 1); return c[0] >= least && c.every(x => x === c[0]); };
const gz = (h: Bytes, n: string, re: RegExp) => h[0] === 0x1f && h[1] === 0x8b && re.test(n), log = (re: RegExp, part?: number) => (h: Bytes) => most(h, re, part);
const obj = (s: string) => { try { return s[0] === '{' && typeof JSON.parse(s) === 'object'; } catch { return false; } };

export default [
  { id: 'hxl', name: 'HXL humanitarian data', ext: ['hxl'], group: 'table', sniff: h => top(h).l.slice(0, 25).some(l => /^("?#[a-z]\w*( *\+[a-z]\w*)*"?)?([,;\t]("?#[a-z]\w*( *\+[a-z]\w*)*"?)?)+$/i.test(l.trim()) && l.split('#').length > 2) },
  { id: 'csvy', name: 'CSV with description', ext: ['csvy'], group: 'table', sniff: (h, n) => /^(csv|csvy)$/.test(ext(n)) && /^#?\s*---/.test(top(h).t) },
  { id: 'datapackage', name: 'Frictionless data package', ext: ['datapackage.json', 'resource.json'], group: 'table', names: ['datapackage.json'], sniff: (h, n) => /json$/i.test(n) && /"resources"\s*:\s*\[/.test(top(h).t) && /"(path|data)"\s*:/.test(top(h).t) && /"(schema|profile|mediatype|\$schema)"\s*:/.test(top(h).t) },
  { id: 'csvw', name: 'CSV on the Web', ext: ['csv-metadata.json'], group: 'table', sniff: h => /"@context"\s*:\s*\[?\s*"https?:\/\/www\.w3\.org\/ns\/csvw"/.test(top(h).t) },
  { id: 'px', name: 'PC-Axis statistics', ext: ['px'], group: 'table', sniff: h => /^\s*(CHARSET|AXIS-VERSION|CODEPAGE|LANGUAGE|MATRIX|SUBJECT-AREA)\s*=\s*"/i.test(top(h).t) },
  { id: 'json-stat', name: 'JSON-stat statistics', ext: ['jsonstat', 'json-stat'], group: 'table', sniff: h => /^\s*\{/.test(top(h).t) && (/"class"\s*:\s*"(dataset|collection)"/.test(top(h).t) && /"version"\s*:\s*"2\.|json-stat/i.test(top(h).t) || /"(dimension|value)"\s*:\s*[{[]/.test(top(h).t) && /"size"\s*:\s*\[/.test(top(h).t) && /"id"\s*:\s*\[/.test(top(h).t) && /"category"\s*:/.test(top(h).t)) },
  { id: 'jsonl', far: 'lines', name: 'JSON lines', ext: ['jsonl', 'ndjson', 'jsonlines', 'ldjson', 'jsonl.gz', 'ndjson.gz'], group: 'table', sniff: (h, n) => gz(h, n, /\.(jsonl|ndjson)\.gz$/i) || (loose(n) || ext(n) === 'json') && top(h).l.length > 1 && obj(top(h).l[0]) && obj(top(h).l[1]) },
  { id: 'json-seq', name: 'JSON text sequence', ext: ['json-seq', 'jsonseq', 'geojsons'], group: 'table', magic: [{ is: '1E 7B' }, { is: '1E 5B' }] },
  { id: 'usv', name: 'Unicode separated values', ext: ['usv'], group: 'table', sniff: (h, n) => (loose(n) || ext(n) === 'usv') && /\xe2\x90\x9f[\s\S]*\xe2\x90\x9e/.test(top(h).t) },
  { id: 'asv', name: 'ASCII separated values', ext: ['asv', 'ascii'], group: 'table', sniff: (h, n) => {
    if (h[0] === 0x1f || !loose(n) && ext(n) !== 'asv') return false;
    const t = top(h).t;
    // ComputerCraft drawings can start with an apparent empty record. Both separators set colours.
    if (h[0] === 0x1e && loose(n)) {
      const head = h.subarray(0, 4096);
      if (head.some(c => c === 10 || c >= 128 && c < 160) && !/[\x1e\x1f](?:[^0-9a-f]|$)/i.test(t)
          && (t.match(/[\x1e\x1f]/g)?.length ?? 0) >= 4) return false;
    }
    return !/[\x00-\x08\x0e-\x1b\x7f]/.test(t) && /\x1f[^\x1e]*\x1e/.test(t);
  } },
  { id: 'rec', name: 'GNU recutils database', ext: ['rec'], group: 'table', sniff: h => /^%rec:\s*\S/m.test(top(h).t) },
  { id: 'ltsv', name: 'Labelled tab separated values', ext: ['ltsv'], group: 'table', sniff: (h, n) => loose(n) && most(h, /^[\w.-]+:[^\t]*(\t[\w.-]+:[^\t]*){2,}$/, 1) },
  { id: 'logfmt', far: 'lines', name: 'Logfmt log', ext: ['logfmt'], group: 'table', sniff: (h, n) => loose(n) && most(h, /^[\w.@/-]+=("([^"\\]|\\.)*"|[^\s"]*)( +[\w.@/-]+=("([^"\\]|\\.)*"|[^\s"]*)){2,}\s*$/, .8) },
  { id: 'clf', far: 'lines', name: 'Web server log', ext: ['clf', 'access.log', 'access_log'], group: 'table', names: ['access.log', 'access_log'], sniff: log(/^\S+ \S+ .+ \[\d{2}\/\w{3}\/\d{4}:[\d:]+ [-+]\d{4}\] "/) },
  { id: 'w3c-log', far: 'lines', name: 'W3C web server log', ext: ['elf'], group: 'table', sniff: h => /^#Fields:[ \t]*\S/im.test(top(h).t) && /^#(Version|Software|Date|Fields)/i.test(top(h).t) },
  { id: 'iis-log', far: 'lines', name: 'IIS log', ext: ['iis'], group: 'table', sniff: log(/^[\da-f.:]+, [^,]+, \d+\/\d+\/\d+, \d+:\d\d:\d\d, W3SVC\d*, /i) },
  { id: 'squid', far: 'lines', name: 'Squid proxy log', ext: ['squid'], group: 'table', sniff: log(/^\d{9,}\.\d{3} +-?\d+ \S+ (TCP|UDP|NONE|NONE_NONE)\w*\/\d+ \d+ /) },
  { id: 's3-log', far: 'lines', name: 'Amazon S3 access log', ext: ['s3log'], group: 'table', sniff: log(/^[\da-f]{64} \S+ \[\d{2}\/\w{3}\/\d{4}:[\d:]+ [-+]\d{4}\] \S+ \S+ \S+ [A-Z0-9_.]+ /) },
  { id: 'elb-log', far: 'lines', name: 'Amazon load balancer log', ext: ['elblog'], group: 'table', sniff: log(/^((https?|h2|grpcs?|wss?) )?\d{4}-\d\d-\d\dT[\d:.]+Z \S+ \S+:\d+ (\S+:\d+|-) -?[\d.]+ -?[\d.]+ -?[\d.]+ (\d+|-) (\d+|-) /) },
  { id: 'haproxy', far: 'lines', name: 'HAProxy log', ext: ['haproxy'], group: 'table', sniff: log(/haproxy\[\d+\]: \S+:\d+ \[\d{2}\/\w{3}\/\d{4}:/, .5) },
  { id: 'nginx-error', far: 'lines', name: 'Nginx error log', ext: ['error.log'], group: 'table', sniff: log(/^\d{4}\/\d\d\/\d\d [\d:]+ \[\w+\] \d+#\d+: /, .3) },
  { id: 'apache-error', far: 'lines', name: 'Apache error log', ext: ['error_log'], group: 'table', names: ['error_log'], sniff: log(/^\[\w{3} \w{3} +\d+ [\d:.]+ \d{4}\] \[[\w:]*\w+\] /, .3) },
  { id: 'zeek', far: 'lines', name: 'Zeek network log', ext: ['zeek', 'bro'], group: 'table', sniff: h => /^#separator \\x09/m.test(top(h).t) && /^#fields\t/m.test(top(h).t) },
  { id: 'logcat', far: 'lines', name: 'Android log', ext: ['logcat'], group: 'table', sniff: log(/^((\d{4}-)?\d\d-\d\d \d\d:\d\d:\d\d\.\d{3,} +(\w+ +)?\d+ +\d+ [VDIWEFA] |(\d\d-\d\d [\d:.]+ )?[VDIWEFA]\/[^(]+\( *\d+\): )/, .7) },
  { id: 'prometheus', name: 'Prometheus metrics', ext: ['prom'], group: 'table', sniff: h => /^# (HELP|TYPE) [a-zA-Z_:][\w:.]* \S/m.test(top(h).t) && /^# (HELP|TYPE) /.test(top(h).t.trimStart()) },
  { id: 'influx', name: 'InfluxDB line protocol', ext: ['influx', 'lineprotocol', 'lp'], group: 'table', sniff: (h, n) => (loose(n) || ext(n) === 'lp') && most(h, /^([^\\, ]|\\.)+(,([^\\ =]|\\.)+=([^\\ ]|\\.)+)? ([^\\ =]|\\.)+=\S.* \d{10,19}$/, .8) },
  { id: 'arff', name: 'Weka table', ext: ['arff'], group: 'table', sniff: h => /^[ \t]*@relation\b/im.test(top(h).t) && /^[ \t]*@attribute\s/im.test(top(h).t) },
  { id: 'xrff', name: 'Weka XML table', ext: ['xrff'], group: 'table', sniff: h => /<dataset\b[^>]*>[\s\S]*<attributes>[\s\S]*<attribute\b[^>]*\btype="/.test(top(h).t) },
  { id: 'c45', name: 'C4.5 table', ext: ['names'], group: 'table' },
  { id: 'libsvm', name: 'LIBSVM table', ext: ['libsvm', 'svm', 'svmlight'], group: 'table', sniff: (h, n) => (loose(n) || /^(t|scale|train|test)$/.test(ext(n))) && most(h, /^\s*[-+]?[\d.]+(,[\d.]+)*( qid:\d+)?(\s+\d+:[-+]?[\d.]+(e[-+]?\d+)?){2,}\s*(#.*)?$/i, .8) },
  { id: 'vowpal', name: 'Vowpal Wabbit examples', ext: ['vw'], group: 'table', sniff: (h, n) => loose(n) && most(h, /^\s*(-?[\d.]+( [\d.]+){0,2}( ?'?\S+)?)?\s*\|\S*( [^\s|:]+(:-?[\d.]+(e-?\d+)?)?)+/i, 1) && most(h, /\|\S* .*:-?[\d.]/, .8) },
  { id: 'orange', name: 'Orange data table', ext: ['orange'], group: 'table', sniff: h => { const l = top(h).t.split(/\r?\n/, 3); return l.length > 2 && l[0].includes('\t') && /^(c|d|s|t|continuous|discrete|string|time|basket)(\t(c|d|s|t|continuous|discrete|string|time|basket))+\s*$/i.test(l[1]) && /^[^\t]*(\t[^\t]*)*$/.test(l[2]) && l[2].split(/\s+/).every(x => /^(class|meta|ignore|i|m|[\w-]+=.*)?$/i.test(x)); } },
  { id: 'gct', name: 'Gene expression table', ext: ['gct'], group: 'science', sniff: h => /^#1\.[23]\s*\r?\n\d+\t\d+/.test(top(h).t) },
  { id: 'gnumeric', name: 'Gnumeric spreadsheet', ext: ['gnumeric', 'gnm'], group: 'table', sniff: (h, n) => /<(gnm|gmr):Workbook\b/.test(top(h).t) || gz(h, n, /\.(gnumeric|gnm)$/i) },
  { id: 'adif', name: 'Ham radio log', ext: ['adi', 'adif'], group: 'table', sniff: h => /<(eoh|call:\d+[^>]*)>/i.test(top(h).t) && /<\w+:\d+(:\w)?>/.test(top(h).t) },
  { id: 'adx', name: 'Ham radio log (XML)', ext: ['adx'], group: 'table', sniff: h => /<ADX>/.test(top(h).t) && /<(HEADER|RECORDS)>/.test(top(h).t) },
  { id: 'cabrillo', name: 'Radio contest log', ext: ['cabrillo', 'cbr'], group: 'table', sniff: h => /^\s*START-OF-LOG:/i.test(top(h).t) },
  // The plain separated kinds come last: they fit almost anything.
  { id: 'csv', far: 'lines', name: 'CSV table', ext: ['csv', 'csv.gz'], group: 'table', sniff: (h, n) => gz(h, n, /\.csv\.gz$/i) || even(h, n, ',', 2) },
  { id: 'tsv', far: 'lines', name: 'Tab separated table', ext: ['tsv', 'tab', 'tsv.gz'], group: 'table', sniff: (h, n) => gz(h, n, /\.(tsv|tab)\.gz$/i) || even(h, n, '\t', 1) },
  { id: 'psv', far: 'lines', name: 'Bar separated table', ext: ['psv'], group: 'table', sniff: (h, n) => even(h, n, '|', 2) },
  { id: 'ssv', far: 'lines', name: 'Semicolon separated table', ext: ['ssv', 'scsv'], group: 'table', sniff: (h, n) => even(h, n, ';', 2) },
  { id: 'dsv', name: 'Separated values', ext: ['dsv', 'data', 'dat'], group: 'table', sniff: (h, n) => even(h, n, '\x01', 1) || even(h, n, '^', 2) || even(h, n, '~', 2) },
  { id: 'fwf', name: 'Fixed width table', ext: ['prn', 'fwf'], group: 'table' },
] satisfies Meta[];
