(* A tiny evaluator for the lambda calculus with numbers *)
type term =
  | Var of string
  | Fun of string * term
  | App of term * term
  | Int of int
  | Add of term * term

type value =
  | VInt of int
  | VClosure of string * term * (string * value) list

let rec eval env = function
  | Int n -> VInt n
  | Var x -> List.assoc x env
  | Fun (x, body) -> VClosure (x, body, env)
  | Add (a, b) -> (
      match (eval env a, eval env b) with
      | VInt x, VInt y -> VInt (x + y)
      | _ -> failwith "numbers expected")
  | App (f, a) -> (
      match eval env f with
      | VClosure (x, body, saved) -> eval ((x, eval env a) :: saved) body
      | VInt _ -> failwith "not a function")

let () =
  let double = Fun ("x", Add (Var "x", Var "x")) in
  match eval [] (App (double, Int 21)) with
  | VInt n -> Printf.printf "%d\n" n
  | VClosure _ -> print_endline "<fun>"
