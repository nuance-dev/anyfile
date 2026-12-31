defn fibo (n)
  if (<= n 1) n
    +
      fibo $ dec n
      fibo $ - n 2

defn main ()
  let
      limit 20
      numbers $ map (range limit) fibo
    println "|First numbers:" $ join numbers "|, "
    each numbers $ fn (x)
      when (odd? x) $ println x
