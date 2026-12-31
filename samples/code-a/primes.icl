module primes

import StdEnv

// The endless list of primes. Clean only computes what is asked for.
primes :: [Int]
primes = sieve [2..]
where
    sieve :: [Int] -> [Int]
    sieve [prime:rest] = [prime : sieve [n \\ n <- rest | n mod prime <> 0]]

twins :: [(Int, Int)]
twins = [(p, q) \\ p <- primes & q <- tl primes | q - p == 2]

Start :: ([Int], [(Int, Int)])
Start = (take 20 primes, take 5 twins)
