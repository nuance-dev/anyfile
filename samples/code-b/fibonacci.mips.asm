# The first twelve Fibonacci numbers, for MARS or SPIM
        .data
space:  .asciiz " "
intro:  .asciiz "Fibonacci: "

        .text
        .globl main
main:   li      $v0, 4              # print the introduction
        la      $a0, intro
        syscall

        li      $t0, 0
        li      $t1, 1
        li      $t2, 12

loop:   beq     $t2, $zero, done
        li      $v0, 1              # print a number
        move    $a0, $t0
        syscall
        li      $v0, 4              # and a space
        la      $a0, space
        syscall

        addu    $t3, $t0, $t1
        move    $t0, $t1
        move    $t1, $t3
        addiu   $t2, $t2, -1
        j       loop

done:   li      $v0, 10
        syscall
