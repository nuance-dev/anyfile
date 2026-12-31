"A point that knows how to add itself to another"
_AddSlots: ( |
    point = ( |
        parent* = traits clonable.
        x <- 0.
        y <- 0.

        x: nx Y: ny = ( (clone x: nx) y: ny ).
        + other = ( x: x + other x Y: y + other y ).
        distanceTo: other = (
            ((x - other x) squared + (y - other y) squared) squareRoot ).
        printString = ( '(', x printString, ' @ ', y printString, ')' ).
    | ).
| )

((point x: 3 Y: 4) + (point x: 1 Y: 1)) printLine.
((point x: 0 Y: 0) distanceTo: (point x: 3 Y: 4)) printLine.
