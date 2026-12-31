{-# LANGUAGE TupleSections #-}
-- | Solves a sudoku by trying the square with the fewest choices first.
module Main (main) where

import Data.Char (digitToInt, intToDigit)
import Data.List (minimumBy, (\\))
import qualified Data.Map.Strict as Map
import Data.Ord (comparing)

type Square = (Int, Int)
type Grid = Map.Map Square Int

parse :: String -> Grid
parse text = Map.fromList
  [ ((r, c), digitToInt ch)
  | (r, line) <- zip [0 ..] (lines text)
  , (c, ch) <- zip [0 ..] line
  , ch /= '.'
  ]

choices :: Grid -> Square -> [Int]
choices grid (r, c) = [1 .. 9] \\ Map.elems (Map.filterWithKey sees grid)
  where
    sees (r', c') _ = r == r' || c == c' || (box r, box c) == (box r', box c')
    box = (`div` 3)

solve :: Grid -> [Grid]
solve grid = case [s | r <- [0 .. 8], s <- map (r,) [0 .. 8], s `Map.notMember` grid] of
  [] -> [grid]
  empty ->
    let next = minimumBy (comparing (length . choices grid)) empty
     in concat [solve (Map.insert next n grid) | n <- choices grid next]

render :: Grid -> String
render grid = unlines [[intToDigit (grid Map.! (r, c)) | c <- [0 .. 8]] | r <- [0 .. 8]]

main :: IO ()
main = interact $ \text -> case solve (parse text) of
  [] -> "There is no answer.\n"
  answer : _ -> render answer
