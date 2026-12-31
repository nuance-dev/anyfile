# Conway's game of life on a wrapped grid
(load "@lib/simul.l")

(de life (DX DY . Init)
   (let Grid (grid DX DY T T)
      (for This Init (=: life T))
      (loop
         (disp Grid NIL
            '((This) (if (: life) "X " "  ")) )
         (wait 500)
         (for Col Grid
            (for This Col
               (let N
                  (cnt '((Dir) (get (Dir This) 'life))
                     (quote west east south north
                        ((X) (south (west X))) ((X) (north (west X)))
                        ((X) (south (east X))) ((X) (north (east X))) ) )
                  (=: next (if (: life) (>= 3 N 2) (= N 3))) ) ) )
         (for Col Grid
            (for This Col (=: life (: next))) ) ) ) )

(life 5 5  b3 c3 d3)
