// Server logs: one line, one request. Lines that do not fit keep their full text in the widest column.
import type { Cell, Opened } from '../../core/types.ts';
import { Columns, count, lines, notes, table, type Sheet, type Source } from './text.ts';

const MON: Record<string, string> = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
const stamp = (s: string) => { let m = /^(\d{2})\/(\w{3})\/(\d{4}):([\d:.]+)(?: ([-+]\d{4}))?$/.exec(s); if (m) return `${m[3]}-${MON[m[2].toLowerCase()] ?? m[2]}-${m[1]} ${m[4]}${m[5] && m[5] !== '+0000' ? ' ' + m[5] : ''}`; m = /^\w{3} (\w{3}) +(\d{1,2}) ([\d:.]+) (\d{4})$/.exec(s); return m ? `${m[4]}-${MON[m[1].toLowerCase()] ?? m[1]}-${m[2].padStart(2, '0')} ${m[3]}` : s; };
const no = (s: string | undefined) => s === undefined || s === '-' ? null : s, unq = (s: string) => s.replace(/\\(["\\])/g, '$1');
/** "GET /path HTTP/1.1" in three; anything else stays whole. */
const ask = (s: string | undefined): [string, Cell][] => { if (!s || s === '-') return []; const m = /^([A-Z_-]{3,20}) (.*?)(?: (HTTP\/[\d.]+|SPDY\/\S+|QUIC\S*))?$/.exec(s); return m ? [['Method', m[1]], ['Path', url(unq(m[2]))], ['Protocol', m[3] ?? null]] : [['Path', unq(s)]]; };
type Row = [string, Cell][];
/** Paths as a browser shows them: %20 and other scripts read as text, what would change the meaning stays escaped. */
const url = (s: string) => { if (!/%[\da-f]{2}/i.test(s)) return s; try { const d = decodeURI(s); return /[\x00-\x1f\x7f]/.test(d) ? s : d; } catch { return s; } };
/** Splits on spaces, keeping "quoted" and [bracketed] parts whole. */
const words = (l: string) => [...l.matchAll(/"((?:[^"\\]|\\.)*)"|\[([^\]]*)\]|(\S+)/g)].map(m => m[1] ?? m[2] ?? m[3]);

const CLF = /^(?:(\S+) )?(\S+) (\S+) (.+?) \[([^\]]+)\] "((?:[^"\\]|\\.)*)" (\d{3}|-) (\d+|-)(?: "((?:[^"\\]|\\.)*)")?(?: "((?:[^"\\]|\\.)*)")?(.*)$/;
const clf = (l: string): Row | null => {
  const m = CLF.exec(l); if (!m) return null; if (m[1] && (m[3] !== '-' && !/^[\d.:a-f]+$/i.test(m[2]))) { m[4] = `${m[3]} ${m[4]}`; m[3] = m[2]; m[2] = m[1]; m[1] = undefined as never; }
  return [['Site', no(m[1])], ['Address', m[2]], ['User', no(m[4])], ['Time', stamp(m[5])], ...ask(m[6]), ['Status', no(m[7])], ['Bytes', no(m[8])], ['Referrer', no(m[9])], ['Browser', m[10] === undefined ? null : no(unq(m[10]))], ['More', m[11].trim() || null]];
};
const squid = (l: string): Row | null => { const m = /^(\d{9,}\.\d{3}) +(-?\d+) (\S+) (\w+)\/(\d+) (\d+) (\S+) (\S+) (\S+) (\w+)\/(\S+) (\S+)(.*)$/.exec(l); return m && [['Time', new Date(+m[1] * 1000).toISOString().replace('T', ' ').slice(0, 23)], ['Milliseconds', m[2]], ['Client', m[3]], ['Result', m[4]], ['Status', m[5]], ['Bytes', m[6]], ['Method', m[7]], ['Address', m[8]], ['User', no(m[9])], ['Route', m[10]], ['Server', no(m[11])], ['Type', no(m[12])], ['More', m[13].trim() || null]]; };
const S3 = ['Owner', 'Bucket', 'Time', 'Address', 'Requester', 'Request ID', 'Operation', 'Key', 'Request', 'Status', 'Error', 'Bytes sent', 'Object size', 'Total ms', 'Turnaround ms', 'Referrer', 'Browser', 'Version', 'Host ID', 'Signature', 'Cipher', 'Authentication', 'Host', 'TLS', 'Access point', 'ACL'];
const s3 = (l: string): Row | null => { const w = words(l); return w.length < 17 || !/^\d{2}\/\w{3}\/\d{4}:/.test(w[2]) ? null : S3.map((n, i) => [n, n === 'Time' ? stamp(w[i]) : no(w[i])]); };
const ELB = ['Time', 'Load balancer', 'Client', 'Target', 'Request s', 'Target s', 'Response s', 'Status', 'Target status', 'Received', 'Sent', 'Request', 'Browser', 'Cipher', 'TLS', 'Target group', 'Trace', 'Domain', 'Certificate', 'Rule', 'Created', 'Actions', 'Redirect', 'Error', 'Targets', 'Target statuses', 'Classification', 'Reason', 'Connection'];
const elb = (l: string): Row | null => { const w = words(l), typed = /^(https?|h2|grpcs?|wss?)$/.test(w[0]), v = typed ? w.slice(1) : w; if (v.length < 12 || !/^\d{4}-\d\d-\d\dT/.test(v[0])) return null; const r: Row = []; if (typed) r.push(['Kind', w[0]]); ELB.forEach((n, i) => { const x = no(v[i]); if (n === 'Request') r.push(...ask(v[i].trim())); else r.push([n, n === 'Time' && x ? x.replace('T', ' ').replace('Z', '') : x]); }); return r; };
const haproxy = (l: string): Row | null => { const m = /^(?:(\w{3} +\d+ [\d:]+|\d{4}-\S+) (\S+) )?(?:haproxy)?\[?\d*\]?:? ?(\S+):(\d+) \[([^\]]+)\] (\S+) (\S+)\/(\S+) (?:(\S+) )?(-?\d+(?:\/-?\+?\d+){2,4}) (?:(-?\d+) )?\+?(\d+)(.*)$/.exec(l); if (!m) return null; const q = /"([^"]*)"?\s*$/.exec(m[13]); return [['Time', stamp(m[5])], ['Machine', no(m[2])], ['Client', no(m[3])], ['Front', m[6]], ['Back', m[7]], ['Server', m[8]], ['Host', no(m[9])], ...ask(q?.[1]), ['Status', no(m[11])], ['Bytes', m[12]], ['Timings', m[10]], ['More', (q ? m[13].slice(0, q.index) : m[13]).trim() || null]]; };
const nginx = (l: string): Row | null => { const m = /^(\d{4}\/\d\d\/\d\d [\d:]+) \[(\w+)\] (\d+)#(\d+): (?:\*(\d+) )?(.*)$/.exec(l); if (!m) return null; let s = m[6]; const r: Row = [['Time', m[1].replaceAll('/', '-')], ['Level', m[2]], ['Message', null], ['Client', null], ['Server', null], ['Request', null], ['Upstream', null], ['Host', null], ['Referrer', null], ['Process', m[3]], ['Connection', m[5] ?? null]]; for (;;) { const k = /, (client|server|request|upstream|host|referrer): ("(?:[^"\\]|\\.)*"|[^,"]*)$/.exec(s); if (!k) break; const i = r.findIndex(x => x[0].toLowerCase() === k[1]); r[i][1] = k[2].replace(/^"|"$/g, ''); s = s.slice(0, k.index); } r[2][1] = s; return r; };
const apache = (l: string): Row | null => { const m = /^\[(\w{3} \w{3} +\d+ [\d:.]+ \d{4})\] (.*)$/.exec(l); if (!m) return null; let s = m[2]; const r: Row = [['Time', stamp(m[1].replace(/ +/g, ' '))], ['Level', null], ['Module', null], ['Message', null], ['Client', null], ['Code', null], ['Referrer', null], ['Process', null]]; for (;;) { const k = /^\[([^\]]*)\] ?/.exec(s); if (!k) break; const v = k[1], a = /^(\w*):(\w+)$/.exec(v); if (v.startsWith('pid ')) r[7][1] = v.slice(4); else if (v.startsWith('client ')) r[4][1] = v.slice(7); else if (a && r[1][1] === null) { r[2][1] = a[1] || null; r[1][1] = a[2]; } else if (/^\w+$/.test(v) && r[1][1] === null) r[1][1] = v; else break; s = s.slice(k[0].length); } const c = /^(AH\d{5}): /.exec(s); if (c) { r[5][1] = c[1]; s = s.slice(c[0].length); } const f = /, referer: (\S+)$/.exec(s); if (f) { r[6][1] = f[1]; s = s.slice(0, f.index); } r[3][1] = s; return r; };
const LV: Record<string, string> = { V: 'Verbose', D: 'Debug', I: 'Info', W: 'Warning', E: 'Error', F: 'Fatal', A: 'Fatal' };
const logcat = (l: string): Row | null => { let m = /^(?:(\d{4}-)?(\d\d-\d\d) (\d\d:\d\d:\d\d\.\d+) (?:[-+]\d{4} )?) *(?:(\w+) +)?(\d+) +(\d+) ([VDIWEFA]) (.*?) *: (.*)$/.exec(l); if (m) return [['Time', `${m[1] ?? ''}${m[2]} ${m[3]}`], ['Level', LV[m[7]]], ['Tag', m[8]], ['Message', m[9]], ['Process', m[5]], ['Thread', m[6]]]; m = /^(?:(\d\d-\d\d \d\d:\d\d:\d\d\.\d+) )?([VDIWEFA])\/(.*?) *\( *(\d+)\): (.*)$/.exec(l); return m && [['Time', m[1] ?? null], ['Level', LV[m[2]]], ['Tag', m[3]], ['Message', m[5]], ['Process', m[4]], ['Thread', null]]; };

// What happened comes first, who and how after it.
const KIND: Record<string, [(l: string) => Row | null, string, string[]]> = { clf: [clf, 'Path', ['Time', 'Status', 'Method', 'Path', 'Bytes', 'Address', 'User', 'Site', 'Referrer', 'Browser', 'Protocol', 'More']], squid: [squid, 'Address', ['Time', 'Status', 'Method', 'Address', 'Client', 'Bytes', 'Milliseconds', 'Result', 'Type']], 's3-log': [s3, 'Key', ['Time', 'Status', 'Operation', 'Key', 'Bytes sent', 'Address', 'Bucket', 'Object size', 'Total ms', 'Error', 'Request', 'Browser', 'Referrer']], 'elb-log': [elb, 'Path', ['Time', 'Status', 'Method', 'Path', 'Client', 'Target', 'Target status', 'Request s', 'Target s', 'Response s', 'Received', 'Sent', 'Browser']], haproxy: [haproxy, 'Path', ['Time', 'Status', 'Method', 'Host', 'Path', 'Client', 'Server', 'Bytes', 'Back', 'Front', 'Machine']], 'nginx-error': [nginx, 'Message', []], 'apache-error': [apache, 'Message', []], logcat: [logcat, 'Message', []] };
export const isLog = (id: string) => id in KIND;
export function log(id: string, src: Source): Opened {
  const [read, wide, order] = KIND[id], c = new Columns(order); let ok = 0, odd = 0, skipped = 0; const errors = /error$/.test(id) || id === 'logcat', marks: string[] = [];
  for (const l of lines(src.text)) {
    if (!l.trim()) continue; if (c.full) { skipped++; continue; } if (l.startsWith('--------- ')) { marks.push(l); continue; } const r = l.length < 65536 ? read(l) : null; if (r) { ok++; c.add(r); if (r.length > 1 && ok === 1 && !order.includes(wide)) c.col(wide); continue; }
    odd++; if (errors && c.rows.length) { c.add([[wide, l]]); continue; } c.add([[wide, l]]);
  }
  if (!ok || odd > ok * 3 + 5) throw new Error('These lines do not look like this kind of log'); const s = c.sheet('Log'); if (skipped) s.total = ok + odd + skipped;
  return table([s, ...(id === 'logcat' ? [] : notes(marks))], { Lines: count(ok + odd + skipped), 'Other lines': odd && !errors ? odd : undefined }, src, 'log');
}

/** The W3C extended format: the file names its own fields, and may change them half way. */
export function w3c(src: Source): Opened {
  const c = new Columns(); let f: string[] = [], soft = '', n = 0, skipped = 0; const seen = new Set<string>();
  for (const l of lines(src.text)) {
    if (l[0] === '#') { const m = /^#(\w[\w-]*):\s*(.*)$/.exec(l); if (m?.[1].toLowerCase() === 'fields') { f = m[2].trim().split(/\s+/); f.forEach(x => c.col(x)); } else if (m?.[1] === 'Software') soft = m[2]; continue; }
    if (!l.trim()) continue; if (!f.length) throw new Error('The log does not name its fields'); if (c.full) { skipped++; continue; } n++;
    const w = l.includes('\t') ? l.split('\t') : l.includes('"') ? [...l.matchAll(/"((?:[^"]|"")*)"|(\S+)/g)].map(m => m[1] !== undefined ? m[1].replaceAll('""', '"') : m[2]) : l.trim().split(/ +/);
    c.add(f.map((k, i) => { let v = w[i]; if (v === undefined || v === '-') return [k, null]; if (/user-agent|cookie|referer/i.test(k)) { if (/%20|%2520/.test(v)) try { v = decodeURIComponent(v.replaceAll('%25', '%')); } catch { /* keep it as written */ } else if (!v.includes(' ') && /user-agent/i.test(k)) v = v.replaceAll('+', ' '); } return [k, v]; })); if (w.length > f.length) seen.add('long');
  }
  if (!n) throw new Error('The log is empty'); const s = c.sheet('Log'); if (skipped) s.total = n + skipped; return table([s], { Lines: count(n + skipped), Software: soft || undefined }, src, 'log');
}

const IIS = ['Client', 'User', 'Date', 'Time', 'Service', 'Computer', 'Server', 'Milliseconds', 'Received', 'Sent', 'Status', 'Windows status', 'Method', 'Path', 'Query'];
export function iis(src: Source): Opened { const c = new Columns(['Date', 'Time', 'Status', 'Method', 'Path', 'Query', 'Client', 'User', 'Milliseconds', 'Received', 'Sent']); for (const l of lines(src.text)) { const w = l.split(/, ?/); if (w.length < 14) { if (l.trim()) c.add([['Path', l]]); continue; } c.add(IIS.map((n, i) => [n, no(w[i])?.trim() || null])); if (c.full) break; } if (!c.rows.length) throw new Error('The log is empty'); return table([c.sheet('Log')], { Lines: count(c.rows.length) }, src, 'log'); }

/** Zeek and Bro write tab separated logs that describe themselves. */
export function zeek(src: Source): Opened {
  let sep = '\t', none = '-', empty = '(empty)', path = 'Log', f: string[] = [], types: string[] = []; const sheets = new Map<string, Sheet>(); let n = 0;
  for (const l of lines(src.text)) {
    if (l[0] === '#') { const m = /^#(\w+)([\s\S])(.*)$/.exec(l); if (!m) continue; if (m[1] === 'separator') { sep = m[3].replace(/\\x([\da-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))) || '\t'; continue; } const v = l.slice(m[1].length + 1 + sep.length); if (m[1] === 'unset_field') none = v; else if (m[1] === 'empty_field') empty = v; else if (m[1] === 'path') path = v; else if (m[1] === 'fields') f = v.split(sep); else if (m[1] === 'types') types = v.split(sep); continue; }
    if (!l) continue; if (!f.length) throw new Error('The log does not name its fields'); if (++n * f.length > 6e6) continue; let s = sheets.get(path); if (!s) sheets.set(path, s = { name: path, header: true, rows: [f] });
    s.rows.push(l.split(sep).map((v, i) => v === none ? null : v === empty ? '' : types[i] === 'time' && /^\d+\.\d+$/.test(v) ? new Date(+v * 1000).toISOString().replace('T', ' ').slice(0, 19) + v.slice(v.indexOf('.')) : v.includes('\\x') ? v.replace(/\\x([\da-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))) : v));
  }
  if (!sheets.size && f.length) sheets.set(path, { name: path, header: true, rows: [f] }); return table([...sheets.values()], { Lines: count(n) }, src);
}

export function ltsv(src: Source): Opened { const c = new Columns(); for (const l of lines(src.text)) { if (!l.trim()) continue; const r: Row = []; for (const p of l.split('\t')) { const i = p.indexOf(':'); if (i > 0) r.push([p.slice(0, i), no(p.slice(i + 1))]); } if (r.length) c.add(r); if (c.full) break; } if (!c.rows.length) throw new Error('No labelled values were found'); return table([c.sheet('Table')], { Rows: count(c.rows.length), Columns: c.names.length }, src); }
export function logfmt(src: Source): Opened { const c = new Columns(); let odd = 0; for (const l of lines(src.text)) { if (!l.trim()) continue; const r: Row = [...l.matchAll(/([^\s="]+)(?:=(?:"((?:[^"\\]|\\.)*)"|([^\s"]*)))?/g)].map(m => [m[1], m[2] !== undefined ? m[2].replace(/\\(.)/g, (_, x) => x === 'n' ? '\n' : x === 't' ? '\t' : x) : m[3] ?? true]); if (r.filter(x => x[1] !== true).length < 1) { odd++; continue; } c.add(r); if (c.full) break; } if (!c.rows.length || odd > c.rows.length) throw new Error('No named values were found'); return table([c.sheet('Log')], { Lines: count(c.rows.length), 'Unreadable lines': odd || undefined }, src, 'log'); }
