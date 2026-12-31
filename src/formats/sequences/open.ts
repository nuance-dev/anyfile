import type { Open } from '../../core/types.ts';
import { many, unzip, words } from './base.ts';

const open: Open = async (id, input) => {
  const { bytes, name } = input, bare = name.replace(/\.b?gz$/i, '');
  switch (id) {
    case 'bam': { const r = await import('./reads.ts'); return r.showReads(await r.bam(bytes), input); }
    case 'cram': { const r = await import('./reads.ts'); return r.showReads(await r.cram(input), input); }
    case 'bcf': return (await import('./genes.ts')).bcf(bytes);
    case 'plink-bed': return (await import('./genes.ts')).plinkBed(input);
    case '2bit': return (await import('./genes.ts')).twoBit(bytes);
    case 'nib': return (await import('./genes.ts')).nib(bytes, bare);
    case 'bigwig': case 'bigbed': return (await import('./tracks.ts')).showBig(bytes, id === 'bigbed');
    case 'abif': { const t = await import('./traces.ts'); return t.showTrace(t.abif(bytes), bare); }
    case 'scf': { const t = await import('./traces.ts'); return t.showTrace(t.scf(bytes), bare); }
    case 'ztr': { const t = await import('./traces.ts'); return t.showTrace(await t.ztr(bytes), bare); }
    case 'sff-454': return (await import('./traces.ts')).sff454(bytes);
    case 'snapgene': case 'xdna': { const r = await import('./records.ts'); return r.showRecords([id === 'xdna' ? r.xdna(bytes) : r.snapgene(bytes)], bare); }
  }
  const { data, cut } = await unzip(bytes), text = words(data), s = await import('./seqs.ts');
  switch (id) {
    case 'fasta': case 'a2m': return s.showFasta(text, bare);
    case 'fastq': return s.showFastq(text, cut);
    case 'clustal': return s.showAligned([s.clustal(text)], {}, text);
    case 'msf': return s.showAligned([s.msf(text)], {}, text);
    case 'maf-align': return s.showAligned(s.mafBlocks(text), {}, text);
    case 'axt': return s.showAligned(s.axt(text), {}, text);
    case 'stockholm': { const a = s.stockholm(text); return s.showAligned(a.sets, a.title ? { Name: a.title } : {}, text); }
    case 'phylip': { const d = s.distances(text); if (d) return { view: { kind: 'table', sheets: [{ name: 'Distances', header: true, rows: [['', ...d.names], ...d.d.map((r, i) => [d.names[i], ...r])] }] }, facts: { Sequences: many(d.names.length) } }; return s.showAligned([s.phylip(text)], {}, text); }
    case 'genbank': case 'embl': { const r = await import('./records.ts'); return r.showRecords(r.flat(text, id === 'embl'), bare, text); }
    case 'swissprot': { const r = await import('./records.ts'); return r.showRecords(r.swiss(text), bare, text, true); }
    case 'sam': { const r = await import('./reads.ts'); return r.showReads(r.sam(text), input); }
    case 'vcf-variants': return (await import('./genes.ts')).vcf(text);
    case '23andme': case 'ancestrydna': return (await import('./genes.ts')).personal(text, id === 'ancestrydna');
    case 'plink-ped': case 'plink-bim': case 'plink-fam': return (await import('./genes.ts')).plinkText(id, input, text);
    case 'maf-mutations': return (await import('./genes.ts')).mutations(text);
    case 'matrix-market': return (await import('./genes.ts')).matrix(text);
    case 'gfa': return (await import('./genes.ts')).gfa(text);
    case 'gff': case 'gtf': return (await import('./tracks.ts')).showGff(text, id === 'gtf');
    case 'bed': return (await import('./tracks.ts')).showBed(text, bare);
    case 'bedgraph': case 'wig': return (await import('./tracks.ts')).showWig(text);
    case 'chain': return (await import('./tracks.ts')).showChain(text);
    case 'psl': return (await import('./tracks.ts')).showPsl(text);
    case 'newick': { const t = await import('./trees.ts'); return t.showTrees(t.newick(text).map(root => ({ root })), text); }
    case 'phyloxml': { const t = await import('./trees.ts'); return t.showTrees(t.phyloxml(text), text); }
    case 'nexus': { const t = await import('./trees.ts'), n = t.nexus(text); if (n.trees.length) return t.showTrees(n.trees, text, n.align); if (n.align) return s.showAligned([n.align], {}, text); return { view: s.plain(text) }; }
    case 'hmm': return (await import('./logos.ts')).showHmm(text);
    case 'meme': return (await import('./logos.ts')).showMeme(text);
    case 'phd': return (await import('./traces.ts')).phd(text);
  }
  throw new Error('unknown type');
};
export default open;
