// Every pixel on whatever core is free.
use Time;

config const width = 78, height = 32, limit = 200;
const pixels = {0..#height, 0..#width};
var steps: [pixels] int;
var clock: stopwatch;

clock.start();
forall (y, x) in pixels {
  const c = (x * 3.0 / width - 2.2) + (y * 2.4 / height - 1.2) * 1.0i;
  var z = 0.0 + 0.0i;
  while steps[y, x] < limit && abs(z) < 2 {
    z = z * z + c;
    steps[y, x] += 1;
  }
}
clock.stop();

const shades = " .:-=+*#%@";
for y in 0..#height {
  for x in 0..#width do
    write(shades[steps[y, x] * (shades.size - 1) / limit]);
  writeln();
}
writeln("on ", here.maxTaskPar, " cores: ", clock.elapsed(), " s");
