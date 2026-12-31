module file_system

abstract sig Object {}
sig File extends Object {}
sig Dir extends Object { contents: set Object }
one sig Root extends Dir {}

// Everything is reachable from the root.
fact { Object in Root.*contents }

// Nothing is in two places at once.
fact { all o: Object | lone contents.o }

assert acyclic { no d: Dir | d in d.^contents }
check acyclic for 6

pred show { some File and #Dir > 2 }
run show for 5
