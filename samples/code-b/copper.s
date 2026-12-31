; Colour bars on an Amiga, drawn by the copper
custom      equ $dff000
dmacon      equ $096
cop1lc      equ $080
intreq      equ $09c

start:      movem.l d0-d7/a0-a6,-(sp)
            lea     custom,a5
            move.l  #copperlist,cop1lc(a5)
            move.w  #$8280,dmacon(a5)

frame:      cmp.b   #$ff,$dff006        ; wait for the bottom of the picture
            bne.s   frame

            lea     bars+6,a0           ; move every colour one step on
            moveq   #15,d1
.cycle:     add.w   #$0111,(a0)
            and.w   #$0fff,(a0)
            addq.l  #8,a0
            dbra    d1,.cycle

            btst    #6,$bfe001          ; left button?
            bne.s   frame

            movem.l (sp)+,d0-d7/a0-a6
            moveq   #0,d0
            rts

            section copper,data_c
copperlist: dc.w    $0100,$0200
bars:
line        set     $40
            rept    16
            dc.w    (line<<8)|$07,$fffe,$0180,$0008
line        set     line+8
            endr
            dc.w    $ffff,$fffe
