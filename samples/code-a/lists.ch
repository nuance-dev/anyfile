% Lists and numbers, from nothing.
data nat -> C = zero : 1 -> C
              | succ : C -> C.

data list(A) -> C = nil  : 1 -> C
                  | cons : A * C -> C.

def add : nat * nat -> nat
        = (m, n) => {| zero : () => m
                     | succ : x  => succ x
                     |} (n).

def length : list(A) -> nat
           = l => {| nil  : ()     => zero
                   | cons : (_, n) => succ n
                   |} (l).

def append : list(A) * list(A) -> list(A)
           = (x, y) => {| nil  : ()     => y
                        | cons : (a, r) => cons(a, r)
                        |} (x).
