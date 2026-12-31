#!/usr/bin/env nextflow
nextflow.enable.dsl = 2

params.reads  = "data/*_{1,2}.fastq.gz"
params.genome = "ref/genome.fa"
params.outdir = "results"

process ALIGN {
    tag "$sample"
    cpus 4
    publishDir params.outdir, mode: 'copy'

    input:
    tuple val(sample), path(reads)
    path genome

    output:
    tuple val(sample), path("${sample}.bam")

    script:
    """
    bwa mem -t ${task.cpus} ${genome} ${reads} | samtools sort -o ${sample}.bam -
    """
}

workflow {
    reads = Channel.fromFilePairs(params.reads, checkIfExists: true)
    ALIGN(reads, file(params.genome))
    ALIGN.out.view { sample, bam -> "$sample is ready: $bam" }
}
