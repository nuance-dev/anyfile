PALIN ; Is it a palindrome? ;2024-05-01
 ;
 N TEXT
 F  R !,"Text: ",TEXT:60 Q:TEXT=""  D
 . W !,"""",TEXT,""" is ",$S($$CHECK(TEXT):"",1:"not "),"a palindrome"
 Q
 ;
CHECK(S) ; Compare the letters with themselves reversed
 N CLEAN
 S CLEAN=$$CLEAN(S)
 Q CLEAN=$RE(CLEAN)
 ;
CLEAN(S) ; Keep letters only, upper case
 N I,C,OUT
 S OUT=""
 S S=$TR(S,"abcdefghijklmnopqrstuvwxyz","ABCDEFGHIJKLMNOPQRSTUVWXYZ")
 F I=1:1:$L(S) S C=$E(S,I) S:C?1U OUT=OUT_C
 Q OUT
