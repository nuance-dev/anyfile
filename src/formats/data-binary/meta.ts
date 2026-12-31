import type { Bytes, Meta } from '../../core/types.ts';
const has = (h: Bytes, s: string, at = 0) => { for (let i = 0; i < s.length; i++) if (h[at + i] !== s.charCodeAt(i)) return false; return true; }, find = (h: Bytes, s: string, n = h.length) => { const c = s.charCodeAt(0); for (let i = h.indexOf(c); i >= 0 && i < n; i = h.indexOf(c, i + 1)) if (has(h, s, i)) return true; return false; };
const text = (h: Bytes, n = 400) => { let s = ''; for (let i = 0; i < Math.min(n, h.length); i++) s += String.fromCharCode(h[i]); return s; }, i32 = (h: Bytes, p: number) => h[p] | h[p + 1] << 8 | h[p + 2] << 16 | h[p + 3] << 24;
/** The first BSON document, stepped through field by field: every type known, every name readable, the end where it says. */
const SIZE: Record<number, number> = { 1: 8, 6: 0, 7: 12, 8: 1, 9: 8, 10: 0, 16: 4, 17: 8, 18: 8, 19: 16, 127: 0, 255: 0 };
const bson = (h: Bytes) => {
  const n = i32(h, 0); if (n < 8 || n > 5e7) return false; let p = 4, seen = 0; for (; p < Math.min(n - 1, h.length); seen++) {
    const t = h[p++], at = p; while (p < h.length && h[p]) if (h[p++] < 32 || p - at > 200) return false; if (p >= h.length) break; if (p === at) return false; p++;
    if (t in SIZE) p += SIZE[t]; else if (t === 11) { for (let k = 0; k < 2; k++) { while (p < h.length && h[p]) p++; p++; } } else { if (p + 4 > h.length) break; const k = i32(h, p); if (k < 0 || p + k > n) return false; if (t === 3 || t === 4 || t === 15) p += k; else if (t === 2 || t === 13 || t === 14) p += 4 + k; else if (t === 5) p += 5 + k; else if (t === 12) p += 16 + k; else return false; }
  }
  return n <= h.length ? p === n - 1 && h[p] === 0 && seen > 0 : seen > 2 && p >= h.length;
};
const crc = (h: Bytes, n: number) => { let c = -1; for (let i = 0; i < n; i++) { c ^= h[i]; for (let k = 0; k < 8; k++) c = c >>> 1 ^ (c & 1 ? 0x82f63b78 : 0); } c = ~c; return (c >>> 15 | c << 17) + 0xa282ead8 | 0; };
/** TensorFlow's records check their own length. */
const record = (h: Bytes) => h.length > 16 && h[6] === 0 && h[7] === 0 && crc(h, 8) === i32(h, 8);
const pickle = (h: Bytes) => h[0] === 0x80 && h[1] >= 2 && h[1] <= 5 && (h[1] >= 4 ? h[2] === 0x95 && h[9] === 0 && h[10] === 0 : /[\]}(cKXUGNJM\x88\x89]/.test(String.fromCharCode(h[2])));
const schema = (h: Bytes) => { let p = 1; if (h[0] !== 10) return false; while (h[p] & 128 && p < 6) p++; p++; if (h[p] !== 10) return false; const n = h[p + 1]; return n < 128 && has(h, '.proto', p + 2 + n - 6); };
export default [
  { id: 'bson', name: 'BSON documents', ext: ['bson'], group: 'data', sniff: bson },
  { id: 'mongo-archive', name: 'MongoDB backup', ext: ['archive', 'mongodump'], group: 'data', magic: [{ is: '6D E2 99 81' }] },
  { id: 'msgpack', name: 'MessagePack data', ext: ['msgpack', 'mpk', 'mpack', 'messagepack'], group: 'data' },
  { id: 'cbor', name: 'CBOR data', ext: ['cbor', 'cborseq', 'dcbor'], group: 'data', sniff: h => h[0] === 0xd9 && h[1] === 0xd9 && h[2] === 0xf7 },
  { id: 'ubjson', name: 'UBJSON data', ext: ['ubj', 'ubjson'], group: 'data', sniff: (h, n) => !/\.(bjd|bjdata|jdb)$/i.test(n) && /^(\{#[iU][^][iUIlL]|\{[iU][\x01-\x1f][A-Za-z_]|\[\$[a-zA-Z]#[iUIlL])/.test(text(h, 12)) },
  { id: 'bjdata', name: 'Binary JData', ext: ['bjd', 'bjdata', 'jdb'], group: 'data' },
  { id: 'smile', name: 'Smile data', ext: ['smile', 'sml'], group: 'data', magic: [{ is: '3A 29 0A' }] },
  { id: 'ion', name: 'Amazon Ion data', ext: ['ion', '10n'], group: 'data', magic: [{ is: 'E0 01 00 EA' }] },
  { id: 'protobuf', name: 'Protocol Buffers data', ext: ['pb', 'binpb', 'protobuf', 'pbbin'], group: 'data' },
  { id: 'protobuf-schema', name: 'Compiled Protocol Buffers schema', ext: ['desc', 'protoset', 'fds', 'binpb'], group: 'code', sniff: schema },
  { id: 'flatbuffers-schema', name: 'Compiled FlatBuffers schema', ext: ['bfbs'], group: 'code', magic: [{ at: 4, is: "'BFBS" }, { at: 8, is: "'BFBS" }] },
  { id: 'thrift-data', name: 'Thrift data', ext: ['tbin', 'tcompact', 'thriftbin'], group: 'data' },
  { id: 'avro', name: 'Avro data', ext: ['avro'], group: 'data', magic: [{ is: '4F 62 6A 01' }] },
  { id: 'tfrecord', name: 'TensorFlow records', ext: ['tfrecord', 'tfrecords'], group: 'data', sniff: h => record(h) && !find(h, 'brain.Event:', 60) },
  { id: 'tfevents', name: 'TensorBoard training log', ext: ['tfevents'], group: 'science', sniff: h => record(h) && find(h, 'brain.Event:', 60) },
  { id: 'java-object', name: 'Java saved objects', ext: ['ser', 'javaser', 'jser'], group: 'data', magic: [{ is: 'AC ED 00 05' }] },
  { id: 'pickle', name: 'Python pickle', ext: ['pkl', 'pickle', 'pck', 'pcl'], group: 'data', sniff: h => pickle(h) && !(h[2] === 0x8a && h[3] === 10) && !find(h, 'sklearn.', 120) && !find(h, 'StructuredToParameterName@@') },
  { id: 'php-value', name: 'PHP saved value', ext: ['phpser', 'serialized'], group: 'data', sniff: h => /^([aO]:\d+:(\{|"[\w\\]+":\d+:\{)[isOabdN}])/.test(text(h, 120)) },
  { id: 'php-session', name: 'PHP session', ext: ['phpsession'], group: 'data', sniff: (h, n) => /(^|[\\/])sess_[\w,-]+$/.test(n) || /^\w{1,60}\|([aO]:\d+:[{"]|s:\d+:"|[ib]:\d+;)/.test(text(h, 100)) },
  { id: 'ruby-marshal', name: 'Ruby saved objects', ext: ['marshal', 'rbmarshal'], names: ['specs.4.8', 'latest_specs.4.8', 'prerelease_specs.4.8'], group: 'data', sniff: h => h[0] === 4 && h[1] === 8 && (/^([[{][\x01-\x05\x06-\x7f\x80-\xff]?[[{:"IiouUTF0@;}c]|[oUuS]:.[A-Z]|I"|I:|\}|:.[a-z])/.test(text(h.subarray(2), 8).replace(/^\[\x02..|^\{\x02..|^\[\x01.|^\{\x01./s, m => m[0]))) },
  { id: 'erlang-term', name: 'Erlang term', ext: ['etf', 'bert', 'eterm'], group: 'data', sniff: h => h[0] === 131 && (h[1] === 80 && h[6] === 0x78 || h[1] === 104 && h[2] < 100 && h[3] > 69 && h[3] < 120 || (h[1] === 108 || h[1] === 116) && h[2] === 0 && h[6] > 69 && h[6] < 120) },
  { id: 'perl-storable', name: 'Perl saved data', ext: ['storable', 'sto'], group: 'data', magic: [{ is: "'pst0" }] },
  { id: 'go-gob', name: 'Go gob data', ext: ['gob'], group: 'data' },
  { id: 'dotnet-binary', name: '.NET saved objects', ext: ['nrbf'], group: 'data', magic: [{ is: '00 01 00 00 00 FF FF FF FF 01 00 00 00 00 00 00 00' }] },
  { id: 'torrent', name: 'Torrent', ext: ['torrent'], group: 'archive', sniff: h => /^d\d{1,2}:/.test(text(h, 5)) && (/^d(8:announce|13:announce-list|7:comment|10:created by|13:creation date|4:info|8:encoding|9:httpseeds|8:url-list)/.test(text(h, 30))) && (find(h, '4:infod') || h.length === 65536) },
  { id: 'bencode', name: 'Bencoded data', ext: ['bencode', 'benc', 'fastresume', 'resume'], group: 'data', sniff: h => /^d[1-9]\d?:[\w. -]+(\d+:|i-?\d+e|[dl])/.test(text(h, 120)) },
  { id: 'flash-remoting', name: 'Flash remoting message', ext: ['amf', 'amf0', 'amf3'], group: 'data', sniff: h => h[0] === 0 && (h[1] === 0 || h[1] === 3) && h[2] === 0 && h[3] < 8 && h[3 + 1] === 0 && (h[3] > 0 && h[5] > 0 || h[5] > 0 && h[5] < 20 && h[6] === 0 && h[7] > 1 && h[8] > 32 && h[9] > 32) && h.length > 14 && !has(h, 'ftyp', 4) && /\/on(Result|Status)|[A-Za-z]\w*\.\w+|\/\d+/.test(text(h, 120)) },
  { id: 'flash-cookie', name: 'Flash saved data', ext: ['sol'], group: 'game', magic: [{ is: '00 BF ?? ?? ?? ?? 54 43 53 4F' }] },
  { id: 'nib-archive', name: 'Compiled iPhone interface', ext: ['nib'], group: 'design', magic: [{ is: "'NIBArchive" }] },
  { id: 'keyed-archive', name: 'Apple saved objects', ext: ['keyedarchive', 'nib', 'sfl', 'sfl2', 'sfl3', 'sfl4', 'archive'], group: 'data', sniff: h => has(h, 'bplist00') && find(h, '$archiver') },
  { id: 'typed-stream', name: 'NeXT and early Mac saved objects', ext: ['typedstream', 'nib'], group: 'data', magic: [{ is: '04 0B 73 74 72 65 61 6D 74 79 70 65 64' }, { is: '04 0B 74 79 70 65 64 73 74 72 65 61 6D' }] },
  { id: 'gnome-resource', name: 'GNOME resources', ext: ['gresource'], group: 'archive', sniff: (h, n) => has(h, 'GVariant') && (/\.gresource$/i.test(n) || find(h, '(uuay)')) },
  { id: 'gnome-schemas', name: 'GNOME compiled settings', ext: ['gvdb'], names: ['gschemas.compiled'], group: 'config', sniff: (h, n) => has(h, 'GVariant') && /\.compiled$/i.test(n) },
  { id: 'dconf', name: 'GNOME settings', ext: ['dconf'], group: 'config', magic: [{ is: "'GVariant" }] },
  { id: 'content-archive', name: 'Content archive', ext: ['car'], group: 'archive', sniff: h => { let p = 0; while (h[p] & 128 && p < 3) p++; return h[p + 1] === 0xa2 && has(h, 'eroots', p + 2) || has(h, 'gversion\x02', 2) && h[1] === 0xa1; } },
  { id: 'blackbox', name: 'Drone flight log', ext: ['bbl', 'bfl', 'bbx'], group: 'science', magic: [{ is: "'H Product:Blackbox flight data recorder" }] },
] satisfies Meta[];
