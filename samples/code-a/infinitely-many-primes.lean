import data.nat.prime
import tactic

open nat

/-- However far you count, there is a prime further on. -/
theorem infinitely_many_primes : ∀ n, ∃ p ≥ n, prime p :=
begin
  intro n,
  let m := n! + 1,
  let p := min_fac m,
  have hp : prime p,
  { refine min_fac_prime _,
    have : n! > 0 := factorial_pos n,
    linarith },
  use p,
  split,
  { by_contradiction,
    have h₁ : p ∣ n! + 1 := min_fac_dvd m,
    have h₂ : p ∣ n! := hp.dvd_factorial.mpr (le_of_not_ge h),
    have h : p ∣ 1 := (nat.dvd_add_right h₂).mp h₁,
    exact prime.not_dvd_one hp h },
  { exact hp }
end
