; Sends a greeting over the serial port, 9600 baud at 11.0592 MHz
        ORG     0000H
        LJMP    START

        ORG     0030H
START:  MOV     SP, #5FH
        MOV     TMOD, #20H          ; timer 1, reload by itself
        MOV     TH1, #0FDH          ; 9600 baud
        MOV     SCON, #50H
        SETB    TR1

AGAIN:  MOV     DPTR, #TEXT
NEXT:   CLR     A
        MOVC    A, @A+DPTR
        JZ      PAUSE
        MOV     SBUF, A
        JNB     TI, $
        CLR     TI
        INC     DPTR
        SJMP    NEXT

PAUSE:  MOV     R7, #0
WAIT:   MOV     R6, #0
        DJNZ    R6, $
        DJNZ    R7, WAIT
        CPL     P1.0                ; show that we live
        SJMP    AGAIN

TEXT:   DB      'Hello from a small chip', 0DH, 0AH, 0
        END
