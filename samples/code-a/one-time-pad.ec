(* The one time pad hides everything. *)
require import AllCore Distr DBool.

type message = bool.
op dkey : bool distr = dbool.

module OTP = {
  proc enc(m : message) : message = {
    var k;
    k <$ dkey;
    return m ^^ k;
  }
}.

lemma perfect (m1 m2 : message) :
  equiv [ OTP.enc ~ OTP.enc : m{1} = m1 /\ m{2} = m2 ==> ={res} ].
proof.
  proc.
  rnd (fun k => k ^^ m1 ^^ m2).
  skip; smt(xorK xorA xorC dbool1E).
qed.
