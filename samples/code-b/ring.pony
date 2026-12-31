"""
Passes a message around a ring of actors.
"""
actor Node
  let _env: Env
  let _id: USize
  var _next: (Node | None) = None

  new create(env: Env, id: USize) =>
    _env = env
    _id = id

  be connect(next: Node) =>
    _next = next

  be pass(hops: USize) =>
    if hops == 0 then
      _env.out.print("Stopped at node " + _id.string())
    else
      match _next
      | let n: Node => n.pass(hops - 1)
      end
    end

actor Main
  new create(env: Env) =>
    let first = Node(env, 0)
    var last = first
    for i in USize(1).range(1, 100) do
      let node = Node(env, i)
      last.connect(node)
      last = node
    end
    last.connect(first)
    first.pass(12345)
