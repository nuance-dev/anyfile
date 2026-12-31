// Dafny checks that this is right before it lets you run it.
method Max(a: array<int>) returns (m: int)
  requires a.Length > 0
  ensures forall i :: 0 <= i < a.Length ==> a[i] <= m
  ensures exists i :: 0 <= i < a.Length && a[i] == m
{
  m := a[0];
  var n := 1;
  while n < a.Length
    invariant 1 <= n <= a.Length
    invariant forall i :: 0 <= i < n ==> a[i] <= m
    invariant exists i :: 0 <= i < n && a[i] == m
  {
    if a[n] > m { m := a[n]; }
    n := n + 1;
  }
}

function Fib(n: nat): nat { if n < 2 then n else Fib(n - 1) + Fib(n - 2) }

lemma FibGrows(n: nat)
  requires n >= 5
  ensures Fib(n) >= n
{
  if n > 6 { FibGrows(n - 1); FibGrows(n - 2); }
}
