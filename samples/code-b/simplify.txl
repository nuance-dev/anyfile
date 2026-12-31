% Simplifies sums and products
include "Expr.Grm"

function main
    replace [program]
        E [expression]
    construct NewE [expression]
        E [removeZero] [removeOne] [addNumbers]
    where not
        NewE [= E]
    by
        NewE
end function

rule removeZero
    replace [expression]
        E [expression] + 0
    by
        E
end rule

rule removeOne
    replace [term]
        T [term] * 1
    by
        T
end rule

rule addNumbers
    replace [expression]
        N1 [number] + N2 [number]
    by
        N1 [+ N2]
end rule
