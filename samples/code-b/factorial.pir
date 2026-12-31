# Factorials, with a recursive sub
.sub 'main' :main
    .local int i, f
    i = 0
  loop:
    f = 'factorial'(i)
    print i
    print "! = "
    say f
    inc i
    if i <= 10 goto loop
.end

.sub 'factorial'
    .param int n
    if n > 1 goto recurse
    .return (1)
  recurse:
    $I0 = n - 1
    $I1 = 'factorial'($I0)
    $I2 = n * $I1
    .return ($I2)
.end
