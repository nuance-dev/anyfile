% Colour a map so that no two neighbours look the same.
region(argentina; bolivia; brazil; chile; paraguay; uruguay).
colour(red; green; blue; yellow).

border(argentina, (bolivia; brazil; chile; paraguay; uruguay)).
border(bolivia, (brazil; chile; paraguay)).
border(brazil, (paraguay; uruguay)).

1 { paint(R, C) : colour(C) } 1 :- region(R).

:- border(A, B), paint(A, C), paint(B, C).

#show paint/2.
