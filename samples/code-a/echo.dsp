declare name "Tape echo";
declare author "Example";

import("stdfaust.lib");

time     = hslider("Time [unit:ms]", 350, 20, 1000, 1) * ma.SR / 1000 : si.smoo;
feedback = hslider("Feedback", 0.45, 0, 0.95, 0.01) : si.smoo;
tone     = hslider("Tone [unit:Hz][scale:log]", 3000, 200, 12000, 1) : si.smoo;
mix      = hslider("Mix", 0.35, 0, 1, 0.01) : si.smoo;

// A tape wobbles a little.
wobble = os.osc(0.7) * 12;

echo = + ~ (de.fdelay(ma.SR, time + wobble) : fi.lowpass(1, tone) : *(feedback));

process = _ <: (_ * (1 - mix)), (echo * mix) :> _ <: _, _;
