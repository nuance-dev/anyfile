  PROGRAM

  MAP
    CountDown(LONG)
  END

Window WINDOW('Countdown'),AT(,,160,80),CENTER,GRAY,FONT('Segoe UI',9)
         STRING(@n3),AT(60,20),USE(?Left)
         BUTTON('&Start'),AT(50,50,60,16),USE(?Start)
       END

  CODE
  OPEN(Window)
  ACCEPT
    CASE ACCEPTED()
    OF ?Start
      CountDown(10)
    END
  END

CountDown PROCEDURE(LONG From)
N   LONG,AUTO
  CODE
  LOOP N = From TO 0 BY -1
    ?Left{PROP:Text} = N
    DISPLAY()
    YIELD()
  END
  MESSAGE('Lift off!')
