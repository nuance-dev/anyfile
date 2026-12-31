use context starter2024

# Draws the flag of France, any size
fun tricolour(w :: Number, c1 :: String, c2 :: String, c3 :: String) -> Image:
  doc: "three upright bands of the same width"
  stripe = lam(c): rectangle(w / 3, (w * 2) / 3, "solid", c) end
  frame(beside(stripe(c1), beside(stripe(c2), stripe(c3))))
where:
  image-width(tricolour(90, "blue", "white", "red")) is 90
end

data Tree:
  | leaf
  | node(value :: Number, left :: Tree, right :: Tree)
end

fun total(t :: Tree) -> Number:
  cases (Tree) t:
    | leaf => 0
    | node(v, l, r) => v + total(l) + total(r)
  end
where:
  total(node(1, node(2, leaf, leaf), leaf)) is 3
end

tricolour(300, "blue", "white", "red")
