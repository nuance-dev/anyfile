||| Lists that know how long they are.
module Vect

import Data.Nat

%default total

data Vect : Nat -> Type -> Type where
  Nil  : Vect Z a
  (::) : a -> Vect n a -> Vect (S n) a

||| There is always a first one, because the type says so.
head : Vect (S n) a -> a
head (x :: _) = x

(++) : Vect n a -> Vect m a -> Vect (n + m) a
(++) []        ys = ys
(++) (x :: xs) ys = x :: xs ++ ys

zipWith : (a -> b -> c) -> Vect n a -> Vect n b -> Vect n c
zipWith f []        []        = []
zipWith f (x :: xs) (y :: ys) = f x y :: zipWith f xs ys

implementation Show a => Show (Vect n a) where
  show xs = "[" ++ go xs ++ "]"
    where
      go : Vect k a -> String
      go []        = ""
      go [x]       = show x
      go (x :: ys) = show x ++ ", " ++ go ys

main : IO ()
main = printLn (zipWith (*) [1, 2, 3] [4, 5, 6])
