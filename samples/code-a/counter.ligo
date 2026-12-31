// A counter that anyone can turn
module Counter is {
  type storage is int
  type return is list (operation) * storage

  const limit : int = 1_000

  function add (const a : int; const b : int) : int is a + b

  [@entry]
  function increment (const by : int; var store : storage) : return is {
    if by <= 0 then failwith ("Only forwards");
    store := add (store, by);
    if store > limit then store := 0 else skip;
  } with ((nil : list (operation)), store)

  [@entry]
  function reset (const _ : unit; const _ : storage) : return is
    ((nil : list (operation)), 0)

  [@view]
  function get (const _ : unit; const store : storage) : int is store
}
