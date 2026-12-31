// Rain on a tin roof: a few drops, a wash of noise, and a slow chord underneath.
(
SynthDef(\drop, { |out = 0, freq = 1800, amp = 0.1, pan = 0|
    var env = EnvGen.kr(Env.perc(0.001, 0.12), doneAction: Done.freeSelf);
    var sig = SinOsc.ar(freq * XLine.kr(1.4, 1, 0.03)) * env * amp;
    Out.ar(out, Pan2.ar(sig, pan));
}).add;

SynthDef(\wash, { |out = 0, amp = 0.05|
    var sig = HPF.ar(PinkNoise.ar(amp ! 2), 900 + LFNoise1.kr(0.2).range(0, 1400));
    Out.ar(out, sig * EnvGen.kr(Env.linen(4, 20, 6), doneAction: Done.freeSelf));
}).add;
)

(
Synth(\wash);
Pbind(
    \instrument, \drop,
    \freq, Pexprand(900, 4200, 200),
    \dur, Pexprand(0.02, 0.4, inf),
    \amp, Pwhite(0.02, 0.12),
    \pan, Pwhite(-1.0, 1.0)
).play;
)
