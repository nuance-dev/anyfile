module samples.Functions

import java.util.stream.Collectors

struct Coffee = { name, strength }

augment samples.Functions.types.Coffee {
  function describe = |this| -> match {
    when this: strength() > 8 then this: name() + ", for the brave"
    otherwise this: name()
  }
}

function compose = |f, g| -> |x| -> g(f(x))

@memoize
function fib = |n| {
  if n <= 1 { return n }
  return fib(n - 1) + fib(n - 2)
}

function main = |args| {
  let double = |x| -> x * 2
  let plusOne = |x| -> x + 1
  println(compose(double, plusOne)(20))

  foreach c in list[Coffee("Ristretto", 9), Coffee("Filter", 5)] {
    println(c: describe())
  }
  println([fib(i) foreach i in range(0, 20)])
}
