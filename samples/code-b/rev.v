(** Reversing a list twice gives the list back. *)
Require Import List.
Import ListNotations.

Section Reverse.
  Variable A : Type.

  Fixpoint rev (l : list A) : list A :=
    match l with
    | [] => []
    | x :: xs => rev xs ++ [x]
    end.

  Lemma rev_app : forall l1 l2 : list A,
    rev (l1 ++ l2) = rev l2 ++ rev l1.
  Proof.
    induction l1 as [| x xs IH]; intros l2; simpl.
    - rewrite app_nil_r. reflexivity.
    - rewrite IH, app_assoc. reflexivity.
  Qed.

  Theorem rev_involutive : forall l : list A, rev (rev l) = l.
  Proof.
    induction l as [| x xs IH]; simpl.
    - reflexivity.
    - rewrite rev_app, IH. reflexivity.
  Qed.
End Reverse.
