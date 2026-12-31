# Where these files come from

| File | From | Licence |
|---|---|---|
| pBAD30.gb, chloroplast.gb.gz (packed here), chloroplast-proteins.faa, pFA-KanMX4.dna, sample-a.xdna, plague-plasmid.embl, sanger-3730.ab1, consed.phd, reads-454.sff, long-reads.fastq, chalcone-synthase.aln, clustalw.a2m, hla-w.msf, pfam-seed.sto, rfam-seed.sto, cytochrome.phy, bats.nex, bcl-2.phyloxml, mouse-chr10.maf, chimp.over.chain, blat.psl, blocks.bb, small.nib, ex1.bam, ex1.fa, three-motifs.meme | Test files of [Biopython 1.89](https://pypi.org/project/biopython/1.89/) | Biopython License Agreement (permissive, MIT-like) |
| volvox.cram, volvox.fa, volvox.2bit, volvox.bw, volvox.vcf.gz | [GMOD/jbrowse-components](https://github.com/GMOD/jbrowse-components/tree/main/test_data/volvox), a genome that does not exist | Apache-2.0 |
| variants.vcf, variants.bcf | [samtools/htslib](https://github.com/samtools/htslib/tree/develop/test/tabix) | MIT |
| toy.sam | [samtools/samtools](https://github.com/samtools/samtools/blob/develop/examples/toy.sam) | MIT |
| eden.gff3 | [igvteam/igv.js](https://github.com/igvteam/igv.js/blob/master/test/data/gff/eden.gff) | MIT |
| tiny.gfa | [vgteam/vg](https://github.com/vgteam/vg/blob/master/test/tiny/tiny.gfa) | MIT |
| fly-ctcf.bed, mouse-genes.bed12, fly-genes.gff3.gz (first 160 kb, genes only) | Test files of [pybedtools 0.12.1](https://pypi.org/project/pybedtools/0.12.1/) | MIT |
| mp100.nwk | Test files of [scikit-bio 0.7.4](https://pypi.org/project/scikit-bio/0.7.4/) | BSD-3-Clause |
| some-missing.bed, .bim, .fam | Test files of [bed-reader 1.3.0](https://pypi.org/project/bed-reader/1.3.0/), simulated people | Apache-2.0 |
| jellyfish-gfp.swiss | [UniProt P42212](https://rest.uniprot.org/uniprotkb/P42212.txt) | CC BY 4.0 |
| globin.hmm | [Pfam PF00042](https://www.ebi.ac.uk/interpro/entry/pfam/PF00042/) | CC0 |
| ctcf.meme | [JASPAR MA0139.1](https://jaspar.elixir.no/matrix/MA0139.1/) | CC BY 4.0 |
| dwt_992.mtx, bcsstk01.mtx | [SuiteSparse Matrix Collection](https://sparse.tamu.edu/HB), group HB | CC BY 4.0 |
| mouse-genes.gtf | Made for the test: mouse-genes.bed12 written as GTF | MIT |
| mouse-rat.axt | Made for the test: the first pairs of mouse-chr10.maf written as axt | as mouse-chr10.maf |
| phix-gc.wig | Made for the test: G and C content computed from the phage phiX174 sequence | public domain |
| fly-ctcf-density.bedgraph | Made for the test: fly-ctcf.bed counted per 100 kb | MIT |
| x-some-genotypes.ped, .map | Made for the test: some-missing.bed written as text | Apache-2.0 |
| made-from-3100.scf, made-from-3100.ztr | Made for the test from the SCF 3.00 and ZTR 1.2 specifications, with the waves of Biopython's 3100.ab1 | as Biopython |
| invented-23andme.txt, invented-ancestry.txt, invented-mutations.maf | Made for the test with random numbers. They describe nobody | public domain |

`remote.json` lists files that are only fetched for tests.
