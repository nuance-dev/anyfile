-- The twisted cubic: ideal, dimension and resolution
R = QQ[x_0..x_3]
M = matrix {{x_0, x_1, x_2}, {x_1, x_2, x_3}}
I = minors(2, M)
dim I
degree I
C = res I
betti C
assert(C.dd^2 == 0)

-- The same curve as the kernel of a map
S = QQ[s, t]
f = map(S, R, {s^3, s^2*t, s*t^2, t^3})
I == ker f
