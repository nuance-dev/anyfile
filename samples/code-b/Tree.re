type tree('a) =
  | Leaf
  | Node(tree('a), 'a, tree('a));

let rec insert = (x, t) =>
  switch (t) {
  | Leaf => Node(Leaf, x, Leaf)
  | Node(l, v, r) when x < v => Node(insert(x, l), v, r)
  | Node(l, v, r) when x > v => Node(l, v, insert(x, r))
  | same => same
  };

let rec toList =
  fun
  | Leaf => []
  | Node(l, v, r) => toList(l) @ [v, ...toList(r)];

[5, 3, 8, 1, 4]
|> List.fold_left((t, x) => insert(x, t), Leaf)
|> toList
|> List.iter(x => print_endline(string_of_int(x)));
