# Adds a big tree of numbers, in parallel, without asking.

type Tree:
  Node { ~left, ~right }
  Leaf { value }

def build(depth):
  bend d = 0, n = 1:
    when d < depth:
      tree = Tree/Node { left: fork(d + 1, n * 2), right: fork(d + 1, n * 2 + 1) }
    else:
      tree = Tree/Leaf { value: n }
  return tree

def total(tree):
  fold tree:
    case Tree/Node:
      return tree.left + tree.right
    case Tree/Leaf:
      return tree.value

def main():
  return total(build(16))
