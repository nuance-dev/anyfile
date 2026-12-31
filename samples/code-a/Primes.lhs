\documentclass{article}
\usepackage{listings}
\begin{document}

\section*{All the primes}

A prime is a number that no smaller prime divides. That sentence is
already a program.

> module Primes where
>
> primes :: [Integer]
> primes = 2 : filter isPrime [3, 5 ..]

We only have to try the primes up to the square root.

> isPrime :: Integer -> Bool
> isPrime n = all (\p -> n `mod` p /= 0) (takeWhile (\p -> p * p <= n) primes)

The two definitions lean on each other, and neither falls over.

\end{document}
