% Who owns the zebra?
:- use_module(library(lists)).

next(A, B, L) :- nextto(A, B, L).
next(A, B, L) :- nextto(B, A, L).

houses(Hs) :-
    Hs = [h(_, norwegian, _, _, _), h(blue, _, _, _, _), h(_, _, _, milk, _), _, _],
    member(h(red, english, _, _, _), Hs),
    member(h(_, spanish, dog, _, _), Hs),
    member(h(green, _, _, coffee, _), Hs),
    member(h(_, ukrainian, _, tea, _), Hs),
    nextto(h(ivory, _, _, _, _), h(green, _, _, _, _), Hs),
    member(h(_, _, snails, _, dancing), Hs),
    member(h(yellow, _, _, _, painting), Hs),
    next(h(_, _, _, _, chess), h(_, _, fox, _, _), Hs),
    next(h(_, _, _, _, painting), h(_, _, horse, _, _), Hs),
    member(h(_, _, _, juice, football), Hs),
    member(h(_, japanese, _, _, reading), Hs).

zebra(Owner) :-
    houses(Hs),
    member(h(_, Owner, zebra, _, _), Hs).

?- zebra(Owner), format("The ~w owns the zebra.~n", [Owner]).
