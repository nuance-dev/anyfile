% Six guests, one round table, and some of them do not get on.
:- lib(ic).
:- lib(ic_search).

enemies(1, 2).
enemies(3, 4).
enemies(2, 6).

plan(Seats) :-
    length(Seats, 6),
    Seats :: 1..6,
    alldifferent(Seats),
    Seats = [First|_],
    First #= 1,                         % the host sits by the door
    findall(X-Y, enemies(X, Y), Pairs),
    Table =.. [seats|Seats],
    ( foreach(A-B, Pairs), param(Table) do
        arg(A, Table, SA),
        arg(B, Table, SB),
        abs(SA - SB) #\= 1,
        abs(SA - SB) #\= 5              % the table is round
    ),
    search(Seats, 0, first_fail, indomain, complete, []).

main :-
    ( plan(Seats) -> writeln(Seats) ; writeln("Buy a second table.") ).
