-- Functions and logic together: ask a question backwards.
data Person = Christine | Maria | Monica | Alice | Susan
  deriving (Eq, Show)

mother :: Person -> Person
mother Monica = Maria
mother Alice  = Christine
mother Susan  = Monica

grandmother :: Person -> Person
grandmother p = mother (mother p)

-- Who are the children of x? Run the function the other way round.
child :: Person -> Person
child x | mother c =:= x = c
  where c free

-- Any split of the list whose end is one element gives the last one.
last :: [a] -> a
last xs | _ ++ [x] =:= xs = x
  where x free

main :: IO ()
main = print (grandmother Susan, child Maria, last [1, 2, 3 :: Int])
