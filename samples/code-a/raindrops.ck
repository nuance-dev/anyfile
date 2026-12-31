// Raindrops on a tin roof: a pentatonic scale, in time.
SinOsc drop => ADSR env => JCRev room => Pan2 place => dac;
0.15 => room.mix;
env.set(2::ms, 120::ms, 0.0, 10::ms);

[0, 2, 4, 7, 9] @=> int scale[];
120::ms => dur beat;

fun void drone() {
    TriOsc low => LPF filter => dac;
    0.05 => low.gain;
    Std.mtof(36) => low.freq;
    while (true) {
        400 + 200 * Math.sin(now / second) => filter.freq;
        10::ms => now;
    }
}
spork ~ drone();

while (true) {
    scale[Math.random2(0, 4)] + 12 * Math.random2(5, 7) => Std.mtof => drop.freq;
    Math.random2f(0.05, 0.25) => drop.gain;
    Math.random2f(-1, 1) => place.pan;
    env.keyOn();
    Math.random2(1, 3) * beat => now;
}
