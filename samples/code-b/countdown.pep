; Counts down from a number and then says something
         BR      main
count:   .BLOCK  2           ;global variable #2d
prompt:  .ASCII  "From: \x00"
liftoff: .ASCII  "Liftoff!\n\x00"

main:    STRO    prompt,d
         DECI    count,d
while:   LDA     count,d
         CPA     0,i
         BRLE    done
         DECO    count,d
         CHARO   '\n',i
         LDA     count,d
         SUBA    1,i
         STA     count,d
         BR      while
done:    STRO    liftoff,d
         STOP
         .END
