⍝ Conway's Game of Life in one line
life←{⊃1 ⍵∨.∧3 4=+/,¯1 0 1∘.⊖¯1 0 1∘.⌽⊂⍵}

⍝ A glider on an empty board
glider←3 3⍴0 1 0 0 0 1 1 1 1
board←¯10 ¯20↑5 5↑glider

⍝ Show each generation with blocks and dots
show←{'·█'[⎕IO+⍵]}

show board
show life board
show (life⍣4)board

⍝ Other short things
primes←{(~⍵∊⍵∘.×⍵)/⍵←1↓⍳⍵}
mean←{(+/⍵)÷≢⍵}
