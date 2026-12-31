NB. Statistics in very few letters
mean=: +/ % #
var=: mean@:*:@:(- mean)
sd=: %:@var
median=: -:@(+/)@((<. , >.)@midpt { /:~)
midpt=: -:@<:@#

NB. Primes below 50, and a times table
echo (#~ 1&p:) i. 50
echo */~ >: i. 9

NB. A sorted list, one line, any type
qsort=: (($:@(<#[) , (=#[) , $:@(>#[)) ({~ ?@#)) ^: (1<#)
echo qsort 3 1 4 1 5 9 2 6 5 3 5

report=: 3 : 0
  echo 'mean ' , ": mean y
  echo 'sd   ' , ": sd y
  echo 'mid  ' , ": median y
)

report 2 4 4 4 5 5 7 9
