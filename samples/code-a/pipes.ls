# Data goes in at the top and comes out at the bottom
{map, filter, sort-by, group-by, take} = require 'prelude-ls'

planets =
  * name: \Mercury moons: 0
  * name: \Mars    moons: 2
  * name: \Jupiter moons: 95
  * name: \Saturn  moons: 146

planets
  |> filter (.moons > 0)
  |> sort-by (-) << (.moons)
  |> map ({name, moons}) -> "#name has #moons moons"
  |> take 2
  |> console.log

class Rocket
  (@name, @fuel = 100) ->
  burn: (n) ~>
    | n > @fuel => throw new Error "#{@name} is empty"
    | otherwise => @fuel -= n; this

apollo = new Rocket \Apollo
  ..burn 30
  ..burn 20

square = (^ 2)
[square x for x from 1 to 10 when x % 2 is 1] |> console.log
