// Subversion dump formats 2 and 3. Only headers are line-oriented. Even a
// property value may contain arbitrary bytes, blank lines and record markers.
import { Reader, esc } from '../../core/bytes.ts';
import type { Bytes, Open } from '../../core/types.ts';

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid or incomplete Subversion dump');
}
function decimal(s: string | undefined) {
  check(s && /^\d{1,15}$/.test(s));
  return Number(s);
}
function line(r: Reader) {
  const n = r.b.subarray(r.pos, r.pos + 8193).indexOf(10);
  check(n >= 0);
  const s = utf8.decode(r.bytes(n));
  r.skip(1);
  return s;
}
function headers(r: Reader) {
  const h = new Map<string, string>();
  for (let s = line(r); s; s = line(r)) {
    const i = s.indexOf(': '), key = s.slice(0, i);
    check(i > 0 && !h.has(key) && h.size < 64);
    h.set(key, s.slice(i + 2));
  }
  return h;
}

function field(r: Reader, size: string) {
  const b = r.bytes(decimal(size));
  check(r.u8() === 10);
  return b;
}
function properties(r: Reader, delta: boolean, preview: (b: Bytes) => string) {
  const props = new Map<string, string | null>();
  if (!r.end) {
    for (let s = line(r); s !== 'PROPS-END'; s = line(r)) {
      check(s.startsWith('K ') || (delta && s.startsWith('D ')));
      const key = field(r, s.slice(2));
      check(key.length > 0 && key.length <= 1024 && props.size < 1024);
      const name = utf8.decode(key);
      check(!props.has(name));
      if (s.startsWith('D ')) props.set(name, null);
      else {
        const v = line(r);
        check(v.startsWith('V '));
        props.set(name, preview(field(r, v.slice(2))));
      }
    }
    check(r.end);
  }
  return props;
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 64 * 1024 * 1024) throw new Error('Subversion dump exceeds 64 MiB');
  const r = new Reader(bytes), stamp = headers(r), version = stamp.get('SVN-fs-dump-format-version');
  check(stamp.size === 1);
  check(version === '2' || version === '3');
  let remaining = 1024 * 1024, binary = 0, large = 0, deltas = 0;
  function preview(b: Bytes) {
    if (b.length > Math.min(remaining, 65536)) { large++; return '[preview limit reached]'; }
    remaining -= b.length;
    try {
      const text = utf8.decode(b);
      if (!/[\x00-\x08\x0b\x0e-\x1f]/.test(text)) return esc(text);
    } catch { /* arbitrary file or property bytes */ }
    binary++;
    return '[binary or non-UTF-8]';
  }

  const revisions: string[][] = [];
  let rev = -1, nodes = 0, count = 0, metadata = 0, uuid: string | undefined;
  while (!r.end) {
    if (r.b[r.pos] === 10) { r.skip(1); continue; }
    const start = r.pos, h = headers(r), type = h.keys().next().value;
    if (type === 'UUID') {
      check(h.size === 1 && !uuid);
      uuid = h.get(type);
      check(rev < 0 && uuid && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(uuid));
      continue;
    }
    const p = decimal(h.get('Prop-content-length') ?? '0'), t = decimal(h.get('Text-content-length') ?? '0');
    check(p + t === decimal(h.get('Content-length') ?? '0') && p + t <= r.left);
    check(!h.has('Prop-content-length') || p > 0);
    metadata += r.pos - start + p;
    if (metadata > 2 * 1024 * 1024) throw new Error('Too much Subversion metadata');
    for (const key of ['Prop-delta', 'Text-delta']) {
      if (h.has(key)) check(h.get(key) === 'true' || h.get(key) === 'false');
    }
    const propDelta = h.get('Prop-delta') === 'true', textDelta = h.get('Text-delta') === 'true';
    check(version === '3' || !(propDelta || textDelta));
    check((!textDelta || t > 0) && (!propDelta || p > 0));
    const props = properties(new Reader(r.bytes(p)), propDelta, preview), body = r.bytes(t);
    count += props.size;
    if (count > 16384 || revisions.length + nodes >= 4096) throw new Error('Too many Subversion records');

    let parts: string[];
    if (type === 'Revision-number') {
      const n = decimal(h.get(type));
      check(n > rev && !h.has('Text-content-length') && !propDelta);
      rev = n;
      const log = props.get('svn:log'), by = [props.get('svn:author'), props.get('svn:date')].filter(Boolean);
      parts = [`<h3>r${rev}${by.length ? ' · <small>' + by.join(' · ') + '</small>' : ''}</h3>`];
      if (log) parts.push(`<p style="white-space:pre-wrap">${log}</p>`);
      for (const k of ['svn:author', 'svn:date', 'svn:log']) props.delete(k);
      revisions.push(parts);
    } else {
      check(type === 'Node-path' && rev >= 0);
      const action = h.get('Node-action'), kind = h.get('Node-kind'), path = h.get(type)!;
      check(action && ['add', 'delete', 'change', 'replace'].includes(action));
      check(!kind || kind === 'file' || kind === 'dir');
      check(kind !== 'dir' || !h.has('Text-content-length'));
      check(action !== 'delete' || (!p && !h.has('Text-content-length')));
      const from = h.get('Node-copyfrom-path');
      check((from !== undefined) === h.has('Node-copyfrom-rev'));
      let label = `<strong>${action}</strong> <code>${esc(path || '/')}${path && kind === 'dir' ? '/' : ''}</code>`;
      if (from !== undefined) {
        const source = decimal(h.get('Node-copyfrom-rev'));
        check(source < rev && (action === 'add' || action === 'replace'));
        label += ` from <code>${esc(from || '/')}@r${source}</code>`;
      }
      parts = revisions.at(-1)!;
      nodes++;
      if (textDelta) {
        deltas++;
        parts.push(`<div>${label} · text delta omitted</div>`);
      } else if (h.has('Text-content-length')) {
        parts.push(`<details${t < 1000 && nodes <= 10 ? ' open' : ''}><summary>${label} · ${t} bytes</summary><pre><code>${preview(body)}</code></pre></details>`);
      } else parts.push(`<div>${label}</div>`);
    }
    for (const [key, value] of props) {
      parts.push(`<div style="white-space:pre-wrap"><small><code>${esc(key)}</code> ${value === null ? 'removed' : '= ' + value}</small></div>`);
    }
  }
  check(revisions.length);
  const html = revisions.reverse().map(parts => parts.join('')).join('<hr>');
  return { view: { kind: 'doc', html }, facts: {
    'Dump version': version, UUID: uuid, Revisions: revisions.length, 'Path changes': nodes,
    'Text deltas omitted': deltas || undefined, 'Binary values omitted': binary || undefined,
    'Values beyond preview limit': large || undefined,
  } };
};
export default open;
