app [main!] { pf: platform "https://github.com/roc-lang/basic-cli/releases/download/0.19.0/Hj-J_zxz7V9YurCSTFcFdu6cQJie4guzsPMUi5kBYUk.tar.br" }

import pf.Stdout

Shape : [Circle F64, Rect F64 F64]

area : Shape -> F64
area = |shape|
    when shape is
        Circle(r) -> Num.pi * r * r
        Rect(w, h) -> w * h

main! = |_args|
    shapes = [Circle(1.0), Rect(2.0, 3.0)]
    total = shapes |> List.map(area) |> List.sum
    Stdout.line!("Total area: ${Num.to_str(total)}")

expect area(Rect(2.0, 3.0)) == 6.0
