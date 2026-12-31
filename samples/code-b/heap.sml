(* A leftist heap, and a sort built on it *)
signature ORD = sig
  type t
  val leq : t * t -> bool
end

functor Heap (O : ORD) = struct
  datatype heap = E | T of int * O.t * heap * heap

  fun rank E = 0
    | rank (T (r, _, _, _)) = r

  fun make (x, a, b) =
    if rank a >= rank b then T (rank b + 1, x, a, b) else T (rank a + 1, x, b, a)

  fun merge (h, E) = h
    | merge (E, h) = h
    | merge (h as T (_, x, a, b), k as T (_, y, c, d)) =
        if O.leq (x, y) then make (x, a, merge (b, k)) else make (y, c, merge (h, d))

  fun insert (x, h) = merge (T (1, x, E, E), h)

  fun drain E = []
    | drain (T (_, x, a, b)) = x :: drain (merge (a, b))

  val sort = drain o foldl insert E
end

structure IntHeap = Heap (struct type t = int val leq = op <= end)

val () = app (fn n => print (Int.toString n ^ " ")) (IntHeap.sort [5, 3, 9, 1, 7])
