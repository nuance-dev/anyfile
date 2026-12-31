(* The type says what the function computes, and the compiler checks it. *)
#include "share/atspre_staload.hats"

dataprop FACT (int, int) =
  | FACTbas (0, 1)
  | {n:pos}{r:int} FACTind (n, n*r) of FACT (n-1, r)

fun fact {n:nat} .<n>.
  (n: int n): [r:int] (FACT (n, r) | int r) =
  if n > 0 then let
    val (pf | r1) = fact (n - 1)
  in
    (FACTind (pf) | n * r1)
  end else (FACTbas () | 1)

implement main0 () = let
  val (pf | r) = fact (10)
in
  println! ("fact(10) = ", r)
end
