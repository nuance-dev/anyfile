; Blinks the lamp on an Arduino Uno
.include "m328pdef.inc"

.equ LED = PB5

.org 0x0000
        rjmp    reset

reset:
        ldi     r16, high(RAMEND)
        out     SPH, r16
        ldi     r16, low(RAMEND)
        out     SPL, r16
        sbi     DDRB, LED           ; the lamp is an output

main:
        sbi     PINB, LED           ; writing to PIN flips it
        rcall   wait_500ms
        rjmp    main

wait_500ms:                         ; 16 MHz * 0.5 s = 8 000 000 cycles
        ldi     r18, 41
        ldi     r19, 150
        ldi     r20, 128
1:      dec     r20
        brne    1b
        dec     r19
        brne    1b
        dec     r18
        brne    1b
        ret
