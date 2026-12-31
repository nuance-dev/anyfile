# nauty graph encodings

These are original synthetic graphs, released under the repository's MIT licence.
They were packed directly from vertex pairs using the
[graph6, sparse6 and digraph6 specification](https://users.cecs.anu.edu.au/~bdm/data/formats.txt).
No external graph collection or nauty code was used.

- `bridges.g6` has two triangles connected through vertex 3 and a leaf at 7.
- `relay.d6` has a six-vertex directed cycle, a return arc from 1 to 0,
  a shortcut from 1 to 4 and a loop at 3.
- `switch.s6` starts with four edges on eight vertices. Its incremental
  record removes 1–2 and adds 2–3 and 6–7. A fresh five-vertex graph
  follows with two copies of 0–1, one 1–3 edge and a loop at 3.
