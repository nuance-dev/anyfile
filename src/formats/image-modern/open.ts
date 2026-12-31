import type { Open, Opened, View } from '../../core/types.ts';
const film = (data: Uint8Array<ArrayBufferLike>, name: string): View => ({ kind: 'video', blob: { type: /\.mov$/i.test(name) ? 'video/quicktime' : 'video/mp4', data } });
const more = (o: Opened, name: string, view: View): Opened => ({ ...o, also: [...(o.also ?? []), { name, view }] });

const open: Open = async (id, { bytes: b, name, sibling }) => {
  switch (id) {
    case 'heic': case 'heif': {
      const o = await (await import('./heif.ts')).heif(b); const stem = name.replace(/\.[^.]*$/, '');
      for (const e of ['MOV', 'mov']) { const v = await sibling(`${stem}.${e}`).catch(() => null); if (v) return more(o, 'Live', film(v, '.mov')); } return o;
    }
    case 'heic-sequence': return (await import('./heif.ts')).sequence(b);
    case 'avif-sequence': return (await import('./av1.ts')).avis(b);
    case 'livp': {
      const { Zip } = await import('../../core/bytes.ts'), z = new Zip(b), all = z.list().filter(e => !e.dir && !/(^|\/)[._]/.test(e.path)), p = all.find(e => /\.(heic|heif|jpe?g)$/i.test(e.path)), v = all.find(e => /\.(mov|mp4)$/i.test(e.path)); if (!p) throw new Error('no picture inside');
      const d = await z.read(p.path), o = d[0] === 0xff ? await (await import('./jpeg.ts')).photo(d) : await (await import('./heif.ts')).heif(d); return v ? more(o, 'Live', film(await z.read(v.path), v.path)) : o;
    }
    case 'mpo': case 'ultra-hdr': case 'motion-photo': return (await import('./jpeg.ts')).photo(b);
    case 'jps': case 'pns': return (await import('./jpeg.ts')).pairOf(b);
    case 'jxl': return (await import('./jxl.ts')).jxl(b);
    case 'jp2': case 'jpx': case 'j2k': case 'jph': case 'jhc': return (await import('./j2k.ts')).j2k(b);
    case 'mj2': return (await import('./j2k.ts')).mj2(b);
    case 'jxr': return (await import('./jxr.ts')).jxr(b);
    case 'jls': return (await import('./jls.ts')).jls(b);
    case 'bpg': return (await import('./bpg.ts')).bpg(b);
    case 'flif': return (await import('./flif.ts')).flif(b);
    case 'qoi': case 'qoir': case 'farbfeld': case 'nie': case 'nia': return (await import('./plain.ts'))[id](b);
  }
  throw new Error(`no reader for ${id}`);
};
export default open;
