! Numbers the way Caesar wrote them
USING: assocs io kernel make math math.parser prettyprint sequences ;
IN: roman-numerals

CONSTANT: digits {
    { 1000 "M" } { 900 "CM" } { 500 "D" } { 400 "CD" }
    { 100 "C" }  { 90 "XC" }  { 50 "L" }  { 40 "XL" }
    { 10 "X" }   { 9 "IX" }   { 5 "V" }   { 4 "IV" } { 1 "I" }
}

: >roman ( n -- str )
    [
        digits [ [ /mod swap ] dip <repetition> concat % ] assoc-each
        drop
    ] "" make ;

: roman-year ( n -- )
    [ number>string write " is " write ] [ >roman print ] bi ;

MAIN: [ { 44 1066 1969 2024 } [ roman-year ] each ]
