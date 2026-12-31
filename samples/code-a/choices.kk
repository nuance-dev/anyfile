// Effects are in the type: who can fail, who can choose, who can print.
module choices

effect amb
  ctl flip() : bool

fun xor( p : bool, q : bool ) : bool
  (p || q) && !(p && q)

fun toss() : amb bool
  val p = flip()
  val q = flip()
  xor(p, q)

// Take both branches and keep every answer
val all = handler
  return(x)  [x]
  ctl flip() resume(False) ++ resume(True)

fun divide( x : int, y : int ) : exn int
  if y == 0 then throw("nothing goes into nothing") else x / y

pub fun main() : <console,exn> ()
  all(toss).map(show).join(", ").println
  try
    divide(1, 0).println
  fn(problem)
    problem.message.println
