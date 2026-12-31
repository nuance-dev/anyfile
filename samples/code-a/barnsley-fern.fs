/// A fern out of four rules and a lot of chance.
module Fern

open System
open System.IO

type Rule = { Weight: float; Map: float * float -> float * float }

let rules =
    [ { Weight = 0.01; Map = fun (_, y) -> 0.0, 0.16 * y }
      { Weight = 0.85; Map = fun (x, y) -> 0.85 * x + 0.04 * y, -0.04 * x + 0.85 * y + 1.6 }
      { Weight = 0.07; Map = fun (x, y) -> 0.20 * x - 0.26 * y, 0.23 * x + 0.22 * y + 1.6 }
      { Weight = 0.07; Map = fun (x, y) -> -0.15 * x + 0.28 * y, 0.26 * x + 0.24 * y + 0.44 } ]

let pick (random: Random) =
    let rec go left = function
        | [ last ] -> last
        | r :: _ when left < r.Weight -> r
        | r :: rest -> go (left - r.Weight) rest
        | [] -> failwith "no rules"
    go (random.NextDouble()) rules

[<EntryPoint>]
let main argv =
    let random = Random 7
    let points =
        (0.0, 0.0)
        |> Seq.unfold (fun p -> let next = (pick random).Map p in Some(next, next))
        |> Seq.take 50_000

    use out = new StreamWriter "fern.csv"
    for x, y in points do
        out.WriteLine $"%.4f{x},%.4f{y}"
    printfn "Drew a fern."
    0
