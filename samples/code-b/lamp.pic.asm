; A PIC16F628A that follows a button
        list    p=16f628a
        #include <p16f628a.inc>
        __CONFIG _INTRC_OSC_NOCLKOUT & _WDT_OFF & _MCLRE_OFF & _LVP_OFF

BUTTON  equ     0
LAMP    equ     3

        cblock  0x20
        count
        endc

        org     0x000
start   movlw   0x07            ; comparators off
        movwf   CMCON
        banksel TRISB
        movlw   b'00000001'     ; B0 in, the rest out
        movwf   TRISB
        banksel PORTB
        clrf    PORTB

loop    btfsc   PORTB, BUTTON   ; low means pressed
        goto    dark
        bsf     PORTB, LAMP
        call    pause
        goto    loop
dark    bcf     PORTB, LAMP
        goto    loop

pause   movlw   d'250'
        movwf   count
again   nop
        decfsz  count, f
        goto    again
        return

        end
