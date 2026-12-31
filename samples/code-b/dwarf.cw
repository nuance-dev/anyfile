;redcode-94
;name Dwarf
;strategy Throws a bomb at every fourth address, for ever
;assert CORESIZE % 4 == 0

        ORG     start

step    EQU     4

bomb    DAT.F   #0,     #0
start   ADD.AB  #step,  bomb
        MOV.AB  #0,     @bomb
        JMP.A   start
        END
