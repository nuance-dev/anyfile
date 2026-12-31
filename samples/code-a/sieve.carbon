// Prime numbers below 1000.
import Core library "io";

class Sieve {
  fn Make() -> Sieve {
    returned var s: Sieve;
    var n: i32 = 0;
    while (n < 1000) {
      s.is_prime[n] = true;
      ++n;
    }
    return var;
  }

  fn MarkMultiplesNotPrime[addr self: Self*](p: i32) {
    var n: i32 = p * 2;
    while (n < 1000) {
      self->is_prime[n] = false;
      n += p;
    }
  }

  var is_prime: array(bool, 1000);
}

fn Run() -> i32 {
  var s: Sieve = Sieve.Make();
  var count: i32 = 0;
  for (n: i32 in Core.Range(1000)) {
    if (n >= 2 and s.is_prime[n]) {
      ++count;
      Core.Print(n);
      s.MarkMultiplesNotPrime(n);
    }
  }
  return count;
}
