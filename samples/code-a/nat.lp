// Natural numbers, and why the order of a sum does not matter
require open tests.OK.logic;

constant symbol ℕ : TYPE;
constant symbol zero : ℕ;
constant symbol succ : ℕ → ℕ;
builtin "0" ≔ zero;
builtin "+1" ≔ succ;

symbol + : ℕ → ℕ → ℕ;
notation + infix left 6;

rule 0 + $y ↪ $y
with succ $x + $y ↪ succ ($x + $y);

opaque symbol add0r : Π x : ℕ, π (x + 0 = x) ≔
begin
  induction
  { reflexivity; }
  { assume x h; simplify; rewrite h; reflexivity; }
end;
