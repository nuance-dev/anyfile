:- module primes.
:- interface.
:- import_module io.

:- pred main(io::di, io::uo) is det.

:- implementation.
:- import_module int, list.

main(!IO) :-
    io.write_string("Primes below 50:\n", !IO),
    io.write_list(sieve(2 .. 50), ", ", io.write_int, !IO),
    io.nl(!IO).

:- func sieve(list(int)) = list(int).

sieve([]) = [].
sieve([P | Xs]) = [P | sieve(Ys)] :-
    list.filter((pred(X::in) is semidet :- X mod P \= 0), Xs, Ys).
