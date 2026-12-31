\documentclass{article}
\usepackage{agda}
\begin{document}

\section{Truth values}

There are only two of them, so negation needs two lines.

\begin{code}
module booleans where

data Bool : Set where
  true false : Bool

not : Bool → Bool
not true  = false
not false = true
\end{code}

Doing it twice changes nothing:

\begin{code}
data _≡_ {A : Set} (x : A) : A → Set where
  refl : x ≡ x

not-not : ∀ b → not (not b) ≡ b
not-not true  = refl
not-not false = refl
\end{code}

\end{document}
