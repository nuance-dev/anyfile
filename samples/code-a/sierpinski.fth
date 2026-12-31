\ A triangle full of triangles

5 constant order
1 order lshift constant size

: stars   ( n -- )  0 ?do ." * " loop ;
: indent  ( n -- )  spaces ;

: row ( y -- )
  size over - indent
  size 0 do
    dup i and 0= if ." * " else 2 spaces then
  loop
  drop cr ;

: sierpinski ( -- )
  cr 0 size 1- do i row -1 +loop ;

variable count
: tally ( n -- )  count +! ;

sierpinski
bye
