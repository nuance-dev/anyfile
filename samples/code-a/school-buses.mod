# Send as few buses as possible and leave nobody at the stop.
set STOPS;
set BUSES;

param pupils {STOPS} integer >= 0;
param seats {BUSES} integer > 0;
param rent {BUSES} >= 0;

var Uses {BUSES} binary;
var Rides {s in STOPS, b in BUSES} integer >= 0;

minimize Rent:
    sum {b in BUSES} rent[b] * Uses[b];

subject to Everyone {s in STOPS}:
    sum {b in BUSES} Rides[s,b] = pupils[s];

subject to Seats {b in BUSES}:
    sum {s in STOPS} Rides[s,b] <= seats[b] * Uses[b];

data;

set STOPS := bridge church mill;
set BUSES := big small;
param pupils := bridge 18  church 25  mill 9;
param:  seats rent :=
  big     48   310
  small   16   140 ;
