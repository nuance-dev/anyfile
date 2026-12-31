# The shortest round trip through a few cities
set V := { read "tour.dat" as "<1s>" comment "#" };
set E := { <i,j> in V * V with i < j };
set P[] := powerset(V);
set K := indexset(P);

param px[V] := read "tour.dat" as "<1s> 2n" comment "#";
param py[V] := read "tour.dat" as "<1s> 3n" comment "#";

defnumb dist(a,b) := sqrt((px[a]-px[b])^2 + (py[a]-py[b])^2);

var x[E] binary;

minimize length: sum <i,j> in E : dist(i,j) * x[i,j];

subto two_connected: forall <v> in V do
   (sum <v,j> in E : x[v,j]) + (sum <i,v> in E : x[i,v]) == 2;

subto no_subtour: forall <k> in K with card(P[k]) > 2 and card(P[k]) < card(V) - 2 do
   sum <i,j> in E with <i> in P[k] and <j> in P[k] : x[i,j] <= card(P[k]) - 1;
