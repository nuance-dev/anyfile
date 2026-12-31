#include "inkey.ch"

// A phone book in the terminal
PROCEDURE Main()

   LOCAL cName := Space( 20 ), cPhone := Space( 15 )
   LOCAL aBook := {}, aRow

   SET DATE ANSI
   CLS

   DO WHILE .T.
      @ 2, 5 SAY "Name  " GET cName PICTURE "@!" VALID ! Empty( cName )
      @ 3, 5 SAY "Phone " GET cPhone
      READ

      IF LastKey() == K_ESC
         EXIT
      ENDIF
      AAdd( aBook, { AllTrim( cName ), AllTrim( cPhone ) } )
      cName  := Space( 20 )
      cPhone := Space( 15 )
   ENDDO

   ASort( aBook,,, {| x, y | x[ 1 ] < y[ 1 ] } )
   FOR EACH aRow IN aBook
      ? PadR( aRow[ 1 ], 22, "." ), aRow[ 2 ]
   NEXT

   RETURN
