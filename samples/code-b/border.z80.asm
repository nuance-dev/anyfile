; Stripes round the screen of a ZX Spectrum, until a key is pressed
        org     32768

start:  di
        ld      hl, message
print:  ld      a, (hl)
        or      a
        jr      z, stripes
        rst     $10
        inc     hl
        jr      print

stripes:
        ld      c, $fe              ; border and keyboard
        ld      b, 0
next:   ld      a, b
        and     7                   ; one of eight colours
        out     (c), a
        ld      d, 40
hold:   dec     d
        jr      nz, hold
        djnz    next

        xor     a
        in      a, ($fe)
        cpl
        and     31
        jr      z, stripes          ; nobody pressed anything

        ld      a, 7
        out     ($fe), a
        ei
        ret

message:
        defb    22, 10, 9, "PRESS A KEY", 0

        end     start
