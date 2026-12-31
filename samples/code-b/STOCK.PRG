* Low stock report
PROCEDURE Main()
   LOCAL nLimit := 10, nRow := 5

   SET DATE BRITISH
   USE stock INDEX stock_name SHARED NEW
   CLEAR
   @ 1, 2 TO 3, 60 DOUBLE
   @ 2, 4 SAY "Items to order on " + DTOC(DATE())
   @ 22, 4 SAY "Fewer than:" GET nLimit PICTURE "999"
   READ

   GO TOP
   DO WHILE ! EOF()
      IF field->quantity < nLimit
         @ nRow, 4  SAY PADR(field->name, 30)
         @ nRow, 36 SAY field->quantity PICTURE "9999"
         @ nRow, 44 SAY Advice(field->quantity) COLOR "W+/R"
         nRow++
      ENDIF
      SKIP
   ENDDO
   CLOSE DATABASES
   INKEY(0)
RETURN

FUNCTION Advice(nLeft)
RETURN IIF(nLeft == 0, "EMPTY", "order " + LTRIM(STR(50 - nLeft)))
