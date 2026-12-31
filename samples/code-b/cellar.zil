"CELLAR for a very small adventure"

<ROOM CELLAR
      (IN ROOMS)
      (DESC "Cellar")
      (LDESC "It is cool and dark here. Stone steps lead up.")
      (UP TO KITCHEN)
      (NORTH TO TUNNEL IF BARREL-MOVED ELSE "A large barrel is in the way.")
      (ACTION CELLAR-F)
      (FLAGS RLANDBIT)>

<OBJECT BARREL
        (IN CELLAR)
        (DESC "oak barrel")
        (SYNONYM BARREL CASK)
        (ADJECTIVE OAK LARGE)
        (FLAGS VOWELBIT)
        (ACTION BARREL-F)>

<GLOBAL BARREL-MOVED <>>

<ROUTINE BARREL-F ()
         <COND (<VERB? PUSH MOVE>
                <COND (,BARREL-MOVED
                       <TELL "It has moved enough for one day." CR>)
                      (T
                       <SETG BARREL-MOVED T>
                       <TELL "The barrel rolls aside. Behind it a tunnel leads north." CR>)>)
               (<VERB? OPEN>
                <TELL "The lid is nailed shut." CR>)>>

<ROUTINE CELLAR-F (RARG)
         <COND (<AND <EQUAL? .RARG ,M-ENTER> <NOT <FSET? ,HERE ,TOUCHBIT>>>
                <SETG SCORE <+ ,SCORE 5>>)>>
