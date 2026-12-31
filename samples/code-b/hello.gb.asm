; Shows a greeting on a Game Boy
INCLUDE "hardware.inc"

SECTION "Header", ROM0[$100]
    jp EntryPoint
    ds $150 - @, 0

SECTION "Main", ROM0
EntryPoint:
    xor a
    ldh [rNR52], a          ; sound off

.waitVBlank
    ldh a, [rLY]
    cp 144
    jr c, .waitVBlank
    xor a
    ldh [rLCDC], a          ; screen off while we draw

    ld hl, $9000
    ld de, Font
    ld bc, FontEnd - Font
.copyFont
    ld a, [de]
    ld [hli], a
    inc de
    dec bc
    ld a, b
    or c
    jr nz, .copyFont

    ld hl, $9904            ; middle of the screen
    ld de, Greeting
.copyText
    ld a, [de]
    ld [hli], a
    inc de
    and a
    jr nz, .copyText

    ld a, %11100100
    ldh [rBGP], a
    ld a, LCDCF_ON | LCDCF_BGON
    ldh [rLCDC], a
.done
    halt
    jr .done

SECTION "Data", ROM0
Greeting: db "HELLO, WORLD", 0
Font: INCBIN "font.chr"
FontEnd:
