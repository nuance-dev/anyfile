type vote = Yes | No

type storage = {
  yes : nat;
  no : nat;
  voters : address set;
  closes : timestamp;
}

type result = operation list * storage

[@entry]
let cast (v : vote) (s : storage) : result =
  let me = Tezos.get_sender () in
  let () = assert_with_error (Tezos.get_now () < s.closes) "The vote is over" in
  let () = assert_with_error (not Set.mem me s.voters) "You have voted" in
  let s = { s with voters = Set.add me s.voters } in
  match v with
  | Yes -> [], { s with yes = s.yes + 1n }
  | No  -> [], { s with no = s.no + 1n }

[@view]
let passed (() : unit) (s : storage) : bool = s.yes > s.no
