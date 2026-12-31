# long sum(const long *values, long count), for x86-64
        .file   "sum.c"
        .text
        .globl  sum
        .type   sum, @function
sum:
        .cfi_startproc
        testq   %rsi, %rsi
        jle     .L4
        leaq    (%rdi,%rsi,8), %rdx
        xorl    %eax, %eax
        .p2align 4,,10
        .p2align 3
.L3:
        addq    (%rdi), %rax
        addq    $8, %rdi
        cmpq    %rdx, %rdi
        jne     .L3
        ret
.L4:
        xorl    %eax, %eax
        ret
        .cfi_endproc
        .size   sum, .-sum
        .section .note.GNU-stack,"",@progbits
