# Greatest common divisor, for RISC-V
    .globl main
    .text

main:
    addi sp, sp, -16
    sd   ra, 8(sp)

    li   a0, 1071
    li   a1, 462
    call gcd                # a0 = 21

    mv   a1, a0
    la   a0, message
    call printf

    li   a0, 0
    ld   ra, 8(sp)
    addi sp, sp, 16
    ret

gcd:
    beqz a1, 1f
    remu t0, a0, a1
    mv   a0, a1
    mv   a1, t0
    j    gcd
1:  ret

    .data
message:
    .asciz "gcd = %ld\n"
