// Counts letters eight at a time, for 64-bit ARM on Linux
        .global _start
        .text

_start:
        adr     x0, text
        bl      length
        mov     x2, x0              // how many
        adr     x1, text
        mov     x0, #1              // to the screen
        mov     x8, #64             // write
        svc     #0

        mov     x0, #0
        mov     x8, #93             // exit
        svc     #0

length:
        mov     x1, x0
        ldr     x3, =0x0101010101010101
1:      ldr     x2, [x1], #8
        sub     x4, x2, x3
        bic     x4, x4, x2
        ands    x4, x4, #0x8080808080808080
        b.eq    1b
        rev     x4, x4
        clz     x4, x4
        sub     x1, x1, #8
        add     x1, x1, x4, lsr #3
        sub     x0, x1, x0
        ret

        .align  3
text:   .asciz  "Measured in words, not in letters.\n"
        .align  3
