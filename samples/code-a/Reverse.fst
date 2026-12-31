module Reverse

open FStar.List.Tot

(* Reversing twice gives the list back, and the machine agrees. *)
let rec snoc (#a: Type) (l: list a) (x: a) : list a =
  match l with
  | [] -> [x]
  | h :: t -> h :: snoc t x

let rec rev (#a: Type) (l: list a) : list a =
  match l with
  | [] -> []
  | h :: t -> snoc (rev t) h

val rev_snoc: #a: Type -> l: list a -> x: a -> Lemma (rev (snoc l x) == x :: rev l)
let rec rev_snoc #a l x =
  match l with
  | [] -> ()
  | _ :: t -> rev_snoc t x

val rev_involutive: #a: Type -> l: list a -> Lemma (rev (rev l) == l)
let rec rev_involutive #a l =
  match l with
  | [] -> ()
  | h :: t ->
    rev_involutive t;
    rev_snoc (rev t) h
