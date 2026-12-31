Both fixtures were written from scratch for Muestro and are released under
the repository's MIT license. All identifiers, coordinates and calls are
synthetic.

- `panel.tped` follows the [PLINK 1.9 transposed genotype format](https://www.cog-genomics.org/plink/1.9/formats#tped).
  It exercises unphased allele pairs, a length-changing allele and missing
  calls. The sample names are intentionally unavailable without a TFAM file.
- `panel.traw` follows the [PLINK 2 variant-major dosage format](https://www.cog-genomics.org/plink/2.0/formats#traw).
  It includes fractional dosages, multiple other alleles and a variant with
  no observed dosages.
