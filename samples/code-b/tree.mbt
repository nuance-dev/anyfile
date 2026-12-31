///| A binary search tree
enum Tree {
  Empty
  Node(Tree, Int, Tree)
}

///|
fn insert(self : Tree, x : Int) -> Tree {
  match self {
    Empty => Node(Empty, x, Empty)
    Node(l, v, r) =>
      if x < v {
        Node(l.insert(x), v, r)
      } else if x > v {
        Node(l, v, r.insert(x))
      } else {
        self
      }
  }
}

///|
fn sum(self : Tree) -> Int {
  match self {
    Empty => 0
    Node(l, v, r) => l.sum() + v + r.sum()
  }
}

///|
fn main {
  let t = [5, 2, 8, 1, 9].fold(init=Tree::Empty, fn(t, x) { t.insert(x) })
  println("sum = \{t.sum()}")
}
