' Play the keys A to K like a piano
SCREEN 12
CLS
LOCATE 2, 30: PRINT "A tiny piano"

keys$ = "ASDFGHJK"
DIM note(1 TO 8)
FOR i = 1 TO 8: READ note(i): NEXT i
DATA 262, 294, 330, 349, 392, 440, 494, 523

FOR i = 0 TO 7
  LINE (120 + i * 50, 120)-(168 + i * 50, 300), 15, BF
  LOCATE 21, 18 + i * 6.25: PRINT MID$(keys$, i + 1, 1)
NEXT i

DO
  k$ = UCASE$(INKEY$)
  IF k$ <> "" THEN
    n = INSTR(keys$, k$)
    IF n > 0 THEN SOUND note(n), 4
  END IF
LOOP UNTIL k$ = CHR$(27)
END
