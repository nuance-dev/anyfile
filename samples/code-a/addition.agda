module addition where

open import Relation.Binary.PropositionalEquality
  using (_≡_; refl; cong; sym; trans)

data ℕ : Set where
  zero : ℕ
  suc  : ℕ → ℕ

_+_ : ℕ → ℕ → ℕ
zero  + n = n
suc m + n = suc (m + n)

+-identityʳ : ∀ m → m + zero ≡ m
+-identityʳ zero    = refl
+-identityʳ (suc m) = cong suc (+-identityʳ m)

+-suc : ∀ m n → m + suc n ≡ suc (m + n)
+-suc zero    n = refl
+-suc (suc m) n = cong suc (+-suc m n)

-- The order does not matter.
+-comm : ∀ m n → m + n ≡ n + m
+-comm m zero    = +-identityʳ m
+-comm m (suc n) = trans (+-suc m n) (cong suc (+-comm m n))
