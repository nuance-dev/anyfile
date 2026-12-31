MACHINE Lift(topfloor)
CONSTRAINTS topfloor : NAT1 & topfloor > 1

SETS DOOR = {open, closed}

VARIABLES floor, door

INVARIANT
    floor : 0..topfloor &
    door : DOOR

INITIALISATION
    floor := 0 || door := open

OPERATIONS
    close_door = PRE door = open THEN door := closed END;

    open_door = PRE door = closed THEN door := open END;

    go(target) =
    PRE target : 0..topfloor & target /= floor & door = closed
    THEN floor := target
    END
END
