version 1.0

workflow AlignReads {
  input {
    Array[File] reads
    File reference
    Int threads = 4
  }

  scatter (fastq in reads) {
    call Align { input: fastq = fastq, reference = reference, threads = threads }
  }

  output {
    Array[File] bams = Align.bam
  }
}

task Align {
  input {
    File fastq
    File reference
    Int threads
  }
  String sample = basename(fastq, ".fastq.gz")

  command <<<
    set -euo pipefail
    bwa mem -t ~{threads} ~{reference} ~{fastq} | samtools sort -o ~{sample}.bam -
  >>>

  output {
    File bam = "~{sample}.bam"
  }

  runtime {
    docker: "biocontainers/bwa:0.7.17"
    cpu: threads
    memory: "8 GB"
  }
}
