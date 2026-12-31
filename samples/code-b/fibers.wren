// Two fibers take turns
class Tree {
  construct leaf(value) { _value = value }
  construct node(left, value, right) {
    _left = left
    _value = value
    _right = right
  }

  walk() {
    if (_left != null) _left.walk()
    Fiber.yield(_value)
    if (_right != null) _right.walk()
  }

  +(other) { Tree.node(this, null, other) }
}

var a = Tree.node(Tree.leaf(1), 2, Tree.leaf(3))
var b = Tree.node(Tree.leaf(1), 2, Tree.node(Tree.leaf(3), 4, null))

var same = Fn.new {|x, y|
  var fx = Fiber.new { x.walk() }
  var fy = Fiber.new { y.walk() }
  while (true) {
    var vx = fx.call()
    var vy = fy.call()
    if (vx != vy) return false
    if (fx.isDone && fy.isDone) return true
  }
}

System.print("Same fringe: %(same.call(a, b))")
System.print((1..5).map {|n| n * n }.toList)
