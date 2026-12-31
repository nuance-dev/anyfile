import type { Bytes, Meta } from '../../core/types.ts';

const header = (h: Bytes) => new TextDecoder().decode(h.subarray(0, 512)).split(/[\r\n]/, 1)[0].replace(/[ \t]/g, '').toLowerCase();

// A uniform run of rows also passes the generic CSV sniff on extensionless files.
const signatures = (...prefixes: string[]) => prefixes.flatMap(p => [{ is: "'" + p }, { is: "'\xef\xbb\xbf" + p }]);

export default [
  { id: 'vaa3d-apo', name: 'Vaa3D annotated point cloud', ext: ['apo'], group: 'science',
    magic: signatures('##n,orderinfo,name,comment,z,x,y,', '##n,ordine,nome,comment,z,x,y,'),
    sniff: h => /^##n,(orderinfo,name|ordine,nome),comment,z,x,y,pixmax,intensity,sdev,volsize,mass(,|$)/.test(header(h)) },
  { id: 'vaa3d-marker', name: 'Vaa3D landmarks', ext: ['marker'], group: 'science',
    magic: signatures('##x,y,z,radius,shape,name,comment,', 'x,y,z,radius,shape,name,comment,'),
    sniff: h => /^(##)?x,y,z,radius,shape,name,comment,color_r,color_g,color_b$/.test(header(h)) },
] satisfies Meta[];
