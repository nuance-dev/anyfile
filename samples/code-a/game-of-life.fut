-- | Conway's Game of Life, for a graphics card.

def neighbours [n][m] (w: [n][m]i32) : [n][m]i32 =
  let up = rotate (-1) w
  let down = rotate 1 w
  let sum = map3 (map3 (\a b c -> a + b + c)) up w down
  in map2 (\row own ->
             map4 (\l c r me -> l + c + r - me)
                  (rotate (-1) row) row (rotate 1 row) own)
          sum w

def rule (alive: i32) (around: i32) : i32 =
  i32.bool (around == 3 || (alive == 1 && around == 2))

-- | One generation.
entry step [n][m] (w: [n][m]i32) : [n][m]i32 =
  map2 (map2 rule) w (neighbours w)

-- ==
-- entry: main
-- input { 3 [[0,1,0],[0,1,0],[0,1,0]] }
entry main [n][m] (generations: i32) (w: [n][m]i32) =
  loop w for _i < generations do step w
