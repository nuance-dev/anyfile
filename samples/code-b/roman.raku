use v6.d;

# Roman numerals, read by a grammar
grammar Roman {
    token TOP      { ^ <thousand>? <hundred>? <ten>? <one>? $ }
    token thousand { M ** 1..3 }
    token hundred  { CM | CD | D? C ** 0..3 }
    token ten      { XC | XL | L? X ** 0..3 }
    token one      { IX | IV | V? I ** 0..3 }
}

my %value = :1I, :5V, :10X, :50L, :100C, :500D, :1000M;

multi roman-to-int(Str $s where { Roman.parse($_) } --> Int) {
    my @n = $s.comb.map({ %value{$_} });
    [+] @n.kv.map: -> $i, $v { ($i < @n.end && $v < @n[$i + 1]) ?? -$v !! $v }
}
multi roman-to-int($s) { fail "'$s' is not a Roman numeral" }

for <XIV MCMLXXXIV MMXXIV IIII> -> $n {
    say "$n.fmt('%-10s') { roman-to-int($n) // 'no' }";
}
